
/* PhotoCook — Superpixel + Graph-Based Subject Selection */
(() => {
    'use strict';

    if (window.PhotoCookSelectionSubject) return;
    
    const CONFIG = {
        maxAnalysisSize: 512,

        // More detailed regions help trace the leaf's outline.
        targetRegions: 1300,

        iterations: 5,
        compactness: 9,

        // Give object boundaries more importance than color.
        boundaryWeight: 0.75,
        colorWeight: 0.25,

        // Lower threshold, combined with softer edge costs below.
        selectionThreshold: 0.62,

        batchSize: 16000
    };

    let imageSource = null;
    let pixels = null;
    let lab = null;
    let edges = null;

    let labels = null;
    let regionCount = 0;
    let graph = null;
    let regionColors = null;

    let imageWidth = 0;
    let imageHeight = 0;
    let analysisWidth = 0;
    let analysisHeight = 0;

    let selectedRegions = null;
    let points = [];

    let busy = false;
    let requestId = 0;

    const yieldToBrowser = () =>
        new Promise(resolve => setTimeout(resolve, 0));

    function getSourceSize(source) {
        const width =
            source.naturalWidth ||
            source.videoWidth ||
            source.width;

        const height =
            source.naturalHeight ||
            source.videoHeight ||
            source.height;

        if (!width || !height) {
            throw new Error('The selected image has invalid dimensions.');
        }

        return { width, height };
    }

    function rgbToLab(r, g, b) {
        function linearize(value) {
            value /= 255;

            return value <= 0.04045
                ? value / 12.92
                : Math.pow((value + 0.055) / 1.055, 2.4);
        }

        r = linearize(r);
        g = linearize(g);
        b = linearize(b);

        let x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
        let y = (r * 0.2126729 + g * 0.7151522 + b * 0.0721750);
        let z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) / 1.08883;

        function transform(value) {
            return value > 0.008856
                ? Math.cbrt(value)
                : 7.787 * value + 16 / 116;
        }

        x = transform(x);
        y = transform(y);
        z = transform(z);

        return [
            116 * y - 16,
            500 * (x - y),
            200 * (y - z)
        ];
    }

    function createImage(source) {
        const size = getSourceSize(source);

        imageWidth = size.width;
        imageHeight = size.height;

        const scale = Math.min(
            1,
            CONFIG.maxAnalysisSize /
                Math.max(size.width, size.height)
        );

        analysisWidth = Math.max(1, Math.round(size.width * scale));
        analysisHeight = Math.max(1, Math.round(size.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = analysisWidth;
        canvas.height = analysisHeight;

        const context = canvas.getContext('2d', {
            willReadFrequently: true
        });

        if (!context) {
            throw new Error('Could not create image processing canvas.');
        }

        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'medium';

        context.drawImage(
            source,
            0,
            0,
            analysisWidth,
            analysisHeight
        );

        pixels = context.getImageData(
            0,
            0,
            analysisWidth,
            analysisHeight
        ).data;
    }

    async function convertToLab(currentRequest) {
        const size = analysisWidth * analysisHeight;

        lab = new Float32Array(size * 3);

        for (let i = 0; i < size; i++) {
            if (currentRequest !== requestId) return false;

            const p = i * 4;
            const color = rgbToLab(
                pixels[p],
                pixels[p + 1],
                pixels[p + 2]
            );

            const j = i * 3;

            lab[j] = color[0];
            lab[j + 1] = color[1];
            lab[j + 2] = color[2];

            if (i > 0 && i % CONFIG.batchSize === 0) {
                await yieldToBrowser();
            }
        }

        return true;
    }

    function calculateEdges() {
        const width = analysisWidth;
        const height = analysisHeight;
        const size = width * height;

        edges = new Float32Array(size);

        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const i = y * width + x;

                const left = (i - 1) * 3;
                const right = (i + 1) * 3;
                const top = (i - width) * 3;
                const bottom = (i + width) * 3;

                const dl = lab[right] - lab[left];
                const da = lab[right + 1] - lab[left + 1];
                const db = lab[right + 2] - lab[left + 2];

                const vl = lab[bottom] - lab[top];
                const va = lab[bottom + 1] - lab[top + 1];
                const vb = lab[bottom + 2] - lab[top + 2];

                const gx = Math.sqrt(dl * dl + da * da + db * db);
                const gy = Math.sqrt(vl * vl + va * va + vb * vb);

                edges[i] = Math.min(
                    255,
                    Math.sqrt(gx * gx + gy * gy) * 0.5
                );
            }
        }
    }

    function colorDistance(a, b) {
        const i = a * 3;
        const j = b * 3;

        const dl = lab[i] - lab[j];
        const da = lab[i + 1] - lab[j + 1];
        const db = lab[i + 2] - lab[j + 2];

        return Math.sqrt(
            dl * dl + da * da + db * db
        );
    }

    function initializeCenters() {
        const width = analysisWidth;
        const height = analysisHeight;
        const size = width * height;

        const target = CONFIG.targetRegions;

        const step = Math.max(
            6,
            Math.sqrt(size / target)
        );

        const centers = [];

        for (let y = step / 2; y < height; y += step) {
            for (let x = step / 2; x < width; x += step) {
                const cx = Math.min(width - 1, Math.round(x));
                const cy = Math.min(height - 1, Math.round(y));

                let best = cy * width + cx;
                let bestGradient = Infinity;

                // Move the seed away from strong edges.
                for (let oy = -1; oy <= 1; oy++) {
                    for (let ox = -1; ox <= 1; ox++) {
                        const px = cx + ox;
                        const py = cy + oy;

                        if (
                            px < 1 || py < 1 ||
                            px >= width - 1 ||
                            py >= height - 1
                        ) continue;

                        const index = py * width + px;

                        if (edges[index] < bestGradient) {
                            bestGradient = edges[index];
                            best = index;
                        }
                    }
                }

                const p = best * 3;

                centers.push({
                    x: best % width,
                    y: Math.floor(best / width),
                    l: lab[p],
                    a: lab[p + 1],
                    b: lab[p + 2]
                });
            }
        }

        return { centers, step };
    }

    async function segmentImage(currentRequest) {
        const width = analysisWidth;
        const height = analysisHeight;
        const size = width * height;

        const initialized = initializeCenters();
        const centers = initialized.centers;
        const step = initialized.step;

        labels = new Int32Array(size);
        const distances = new Float32Array(size);

        const spatialWeight =
            (CONFIG.compactness / step) *
            (CONFIG.compactness / step);

        for (let iteration = 0; iteration < CONFIG.iterations; iteration++) {
            if (currentRequest !== requestId) return false;

            distances.fill(Infinity);
            labels.fill(-1);

            for (let c = 0; c < centers.length; c++) {
                const center = centers[c];

                const minX = Math.max(0, Math.floor(center.x - 2 * step));
                const maxX = Math.min(width - 1, Math.ceil(center.x + 2 * step));
                const minY = Math.max(0, Math.floor(center.y - 2 * step));
                const maxY = Math.min(height - 1, Math.ceil(center.y + 2 * step));

                for (let y = minY; y <= maxY; y++) {
                    for (let x = minX; x <= maxX; x++) {
                        const index = y * width + x;
                        const p = index * 3;

                        const dl = lab[p] - center.l;
                        const da = lab[p + 1] - center.a;
                        const db = lab[p + 2] - center.b;

                        const dx = x - center.x;
                        const dy = y - center.y;

                        const colorDistanceSquared =
                            dl * dl + da * da + db * db;

                        const spatialDistanceSquared =
                            dx * dx + dy * dy;

                        const distance =
                            colorDistanceSquared +
                            spatialDistanceSquared * spatialWeight;

                        if (distance < distances[index]) {
                            distances[index] = distance;
                            labels[index] = c;
                        }
                    }
                }

                if (c > 0 && c % 120 === 0) {
                    if (currentRequest !== requestId) return false;
                    await yieldToBrowser();
                }
            }

            // Update cluster centers.
            const sums = new Float64Array(centers.length * 5);
            const counts = new Uint32Array(centers.length);

            for (let i = 0; i < size; i++) {
                const id = labels[i];

                if (id < 0) continue;

                const p = i * 3;
                const s = id * 5;

                sums[s] += i % width;
                sums[s + 1] += Math.floor(i / width);
                sums[s + 2] += lab[p];
                sums[s + 3] += lab[p + 1];
                sums[s + 4] += lab[p + 2];

                counts[id]++;
            }

            for (let c = 0; c < centers.length; c++) {
                const count = counts[c];
                if (!count) continue;

                const s = c * 5;

                centers[c].x = sums[s] / count;
                centers[c].y = sums[s + 1] / count;
                centers[c].l = sums[s + 2] / count;
                centers[c].a = sums[s + 3] / count;
                centers[c].b = sums[s + 4] / count;
            }

            await yieldToBrowser();
        }

        regionCount = centers.length;
        return currentRequest === requestId;
    }

    function buildRegionGraph() {
        const width = analysisWidth;
        const height = analysisHeight;
        const size = width * height;

        const sums = new Float64Array(regionCount * 3);
        const counts = new Uint32Array(regionCount);

        const adjacency = Array.from(
            { length: regionCount },
            () => new Map()
        );

        for (let i = 0; i < size; i++) {
            const id = labels[i];
            if (id < 0) continue;

            const p = i * 3;
            const s = id * 3;

            sums[s] += lab[p];
            sums[s + 1] += lab[p + 1];
            sums[s + 2] += lab[p + 2];

            counts[id]++;

            const x = i % width;
            const y = Math.floor(i / width);

            if (x < width - 1) {
                addBoundary(i, i + 1);
            }

            if (y < height - 1) {
                addBoundary(i, i + width);
            }
        }

        function addBoundary(a, b) {
            const ra = labels[a];
            const rb = labels[b];

            if (ra === rb || ra < 0 || rb < 0) return;

            const boundaryStrength = Math.min(
                255,
                (edges[a] + edges[b]) * 0.5
            );

            addPair(ra, rb, boundaryStrength);
            addPair(rb, ra, boundaryStrength);
        }

        function addPair(from, to, strength) {
            let entry = adjacency[from].get(to);

            if (!entry) {
                entry = { total: 0, count: 0 };
                adjacency[from].set(to, entry);
            }

            entry.total += strength;
            entry.count++;
        }

        regionColors = new Float32Array(regionCount * 3);

        for (let r = 0; r < regionCount; r++) {
            const count = Math.max(1, counts[r]);
            const s = r * 3;

            regionColors[s] = sums[s] / count;
            regionColors[s + 1] = sums[s + 1] / count;
            regionColors[s + 2] = sums[s + 2] / count;
        }

        graph = Array.from(
            { length: regionCount },
            () => []
        );

        for (let from = 0; from < regionCount; from++) {
            for (const [to, entry] of adjacency[from]) {
                const a = from * 3;
                const b = to * 3;

                const dl = regionColors[a] - regionColors[b];
                const da = regionColors[a + 1] - regionColors[b + 1];
                const db = regionColors[a + 2] - regionColors[b + 2];

                const colorDifference = Math.sqrt(
                    dl * dl + da * da + db * db
                );

                const averageBoundary =
                    entry.total / Math.max(1, entry.count);

                // Both strong boundaries and large color differences
                // make crossing between regions more expensive.
                // Normalize color difference.
                // This is deliberately more tolerant of natural color
                // variations inside the same object.
                const colorBarrier = Math.min(
                    1,
                    colorDifference / 180
                );

                // Normalize edge strength.
                // Strong outer boundaries remain expensive to cross.
                const edgeBarrier = Math.min(
                    1,
                    averageBoundary / 130
                );

                // Reduce the influence of medium-strength edges.
                // This helps selection cross leaf veins, shadows,
                // highlights and texture without ignoring strong outlines.
                const softenedColorBarrier = Math.pow(
                    colorBarrier,
                    1.25
                );

                const softenedEdgeBarrier = Math.pow(
                    edgeBarrier,
                    1.7
                );

                const cost =
                    CONFIG.colorWeight * softenedColorBarrier +
                    CONFIG.boundaryWeight * softenedEdgeBarrier;

                graph[from].push({
                    to,
                    cost
                });
            }
        }
    }

    // Small binary min-heap for graph traversal.
    class MinHeap {
        constructor() {
            this.items = [];
        }

        push(node, cost) {
            const items = this.items;

            items.push({ node, cost });

            let i = items.length - 1;

            while (i > 0) {
                const parent = (i - 1) >> 1;

                if (items[parent].cost <= cost) break;

                items[i] = items[parent];
                i = parent;
            }

            items[i] = { node, cost };
        }

        pop() {
            const items = this.items;

            if (!items.length) return null;

            const first = items[0];
            const last = items.pop();

            if (items.length) {
                let i = 0;

                while (true) {
                    const left = i * 2 + 1;
                    const right = left + 1;

                    if (left >= items.length) break;

                    let smallest = left;

                    if (
                        right < items.length &&
                        items[right].cost < items[left].cost
                    ) {
                        smallest = right;
                    }

                    if (items[smallest].cost >= last.cost) break;

                    items[i] = items[smallest];
                    i = smallest;
                }

                items[i] = last;
            }

            return first;
        }

        get length() {
            return this.items.length;
        }
    }

    async function selectRegions(startX, startY, currentRequest) {
        const index = startY * analysisWidth + startX;
        const startRegion = labels[index];

        if (startRegion < 0) return null;

        const bestCost = new Float32Array(regionCount);
        bestCost.fill(Infinity);

        const selected = new Uint8Array(regionCount);

        const heap = new MinHeap();

        bestCost[startRegion] = 0;
        heap.push(startRegion, 0);

        let processed = 0;

        while (heap.length) {
            if (currentRequest !== requestId) return null;

            const current = heap.pop();
            const id = current.node;

            if (current.cost !== bestCost[id]) continue;
            if (current.cost > CONFIG.selectionThreshold) break;

            selected[id] = 1;

            for (const edge of graph[id]) {
                const nextCost = Math.max(
                    current.cost,
                    edge.cost
                );

                if (
                    nextCost < bestCost[edge.to] &&
                    nextCost <= CONFIG.selectionThreshold
                ) {
                    bestCost[edge.to] = nextCost;
                    heap.push(edge.to, nextCost);
                }
            }

            processed++;

            if (processed % 150 === 0) {
                await yieldToBrowser();
            }
        }

        return selected;
    }


    function applyRegions(regions, label) {
        if (!selectedRegions) {
            selectedRegions = new Uint8Array(regionCount);
        }

        if (label === 1) {
            // A new positive click replaces the previous selection.
            selectedRegions.set(regions);
        } else {
            // A negative click removes the unwanted regions.
            for (let i = 0; i < regionCount; i++) {
                if (regions[i]) {
                    selectedRegions[i] = 0;
                }
            }
        }
    }


    function createFullResolutionMask() {
        const result = new Uint8Array(
            imageWidth * imageHeight
        );

        const scaleX = analysisWidth / imageWidth;
        const scaleY = analysisHeight / imageHeight;

        for (let y = 0; y < imageHeight; y++) {
            const sy = Math.min(
                analysisHeight - 1,
                Math.floor(y * scaleY)
            );

            const sourceRow = sy * analysisWidth;
            const targetRow = y * imageWidth;

            for (let x = 0; x < imageWidth; x++) {
                const sx = Math.min(
                    analysisWidth - 1,
                    Math.floor(x * scaleX)
                );

                const region = labels[sourceRow + sx];

                result[targetRow + x] =
                    region >= 0 && selectedRegions[region]
                        ? 255
                        : 0;
            }
        }

        return result;
    }

    async function load() {
        // Model-free implementation.
        return true;
    }

    async function prepare(source) {
        if (!source) {
            throw new Error('No image was provided.');
        }

        if (busy) {
            throw new Error('PhotoCook is already processing a selection.');
        }

        if (
            source === imageSource &&
            labels &&
            graph &&
            selectedRegions
        ) {
            return {
                width: imageWidth,
                height: imageHeight
            };
        }

        clearImage();

        const currentRequest = requestId;
        busy = true;

        try {
            createImage(source);

            if (currentRequest !== requestId) return null;

            if (!await convertToLab(currentRequest)) return null;

            calculateEdges();

            if (!await segmentImage(currentRequest)) return null;

            if (currentRequest !== requestId) return null;

            buildRegionGraph();

            selectedRegions = new Uint8Array(regionCount);
            imageSource = source;

            console.info(
                `[PhotoCook Subject Selection] Ready: ` +
                `${imageWidth}×${imageHeight}, ` +
                `${regionCount} regions, ` +
                `analysis ${analysisWidth}×${analysisHeight}`
            );

            return {
                width: imageWidth,
                height: imageHeight
            };
        } catch (error) {
            clearImage();

            console.error(
                '[PhotoCook Subject Selection] Preparation failed:',
                error
            );

            throw error;
        } finally {
            busy = false;
        }
    }

    async function addPoint(x, y, label = 1) {
        if (!labels || !graph || !selectedRegions) {
            throw new Error('Prepare an image before selecting an object.');
        }

        if (busy) {
            throw new Error('Wait for the current selection to finish.');
        }

        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            throw new Error('Invalid selection coordinates.');
        }

        if (label !== 0 && label !== 1) {
            throw new Error('Point label must be 1 (include) or 0 (exclude).');
        }

        if (
            x < 0 || y < 0 ||
            x >= imageWidth || y >= imageHeight
        ) {
            throw new Error('Selection point is outside the image.');
        }

        const sx = Math.max(
            0,
            Math.min(
                analysisWidth - 1,
                Math.floor(x * analysisWidth / imageWidth)
            )
        );

        const sy = Math.max(
            0,
            Math.min(
                analysisHeight - 1,
                Math.floor(y * analysisHeight / imageHeight)
            )
        );

        const currentRequest = requestId;
        busy = true;

        try {
            const regions = await selectRegions(
                sx,
                sy,
                currentRequest
            );

            if (!regions || currentRequest !== requestId) {
                return null;
            }

            applyRegions(regions, label);

            points.push({ x, y, label });

            return {
                mask: createFullResolutionMask(),
                width: imageWidth,
                height: imageHeight,
                score: null,
                pointCount: points.length
            };
        } finally {
            busy = false;
        }
    }

    function resetPrompts() {
        points = [];

        if (selectedRegions) {
            selectedRegions.fill(0);
        }
    }

    function clearImage() {
        requestId++;

        imageSource = null;
        pixels = null;
        lab = null;
        edges = null;

        labels = null;
        graph = null;
        regionColors = null;

        regionCount = 0;

        imageWidth = 0;
        imageHeight = 0;
        analysisWidth = 0;
        analysisHeight = 0;

        selectedRegions = null;
        points = [];
    }

    function cancel() {
        requestId++;
        resetPrompts();
    }

    function configure(options = {}) {
        if (Number.isFinite(options.selectionThreshold)) {
            CONFIG.selectionThreshold = Math.max(
                0.05,
                Math.min(1, options.selectionThreshold)
            );
        }

        if (Number.isFinite(options.compactness)) {
            CONFIG.compactness = Math.max(
                1,
                Math.min(40, options.compactness)
            );
        }
    }

    window.PhotoCookSelectionSubject = {
        load,
        prepare,
        addPoint,
        resetPrompts,
        clear: clearImage,
        cancel,
        configure,

        isLoaded: () => Boolean(labels && graph),
        isBusy: () => busy,

        getPointCount: () => points.length,

        getImageSize: () => ({
            width: imageWidth,
            height: imageHeight
        })
    };
})();
