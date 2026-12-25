
/* FriedPhoto — Curves Processing Engine */
window.PhotoCookCurvesProcessor = (() => {
    'use strict';

    const cache = new WeakMap();

    const identityCurve = [
        { x: 0, y: 0 },
        { x: 255, y: 255 }
    ];

    const channels = ['RGB', 'Red', 'Green', 'Blue'];

    function clonePoints(points) {
        return (Array.isArray(points) && points.length >= 2
            ? points
            : identityCurve
        ).map(point => ({
            x: Math.max(0, Math.min(255, Number(point.x) || 0)),
            y: Math.max(0, Math.min(255, Number(point.y) || 0))
        })).sort((a, b) => a.x - b.x);
    }

    function createDefaultConfig() {
        return {
            RGB: clonePoints(identityCurve),
            Red: clonePoints(identityCurve),
            Green: clonePoints(identityCurve),
            Blue: clonePoints(identityCurve)
        };
    }

    function cloneConfig(config) {
        const result = createDefaultConfig();

        if (!config) return result;

        channels.forEach(channel => {
            result[channel] = clonePoints(config[channel]);
        });

        return result;
    }

    function getCurveConfig(layer) {
        if (!layer.curvesConfig) {
            layer.curvesConfig = createDefaultConfig();
        }

        layer.curvesConfig = cloneConfig(layer.curvesConfig);

        return layer.curvesConfig;
    }

    function getRegionRecords(layer) {
        if (!Array.isArray(layer.regionCurves)) {
            layer.regionCurves = [];
        }

        return layer.regionCurves;
    }

    function getRegionRecord(layer, mask, create = false) {
        if (!layer || !mask) return null;

        const records = getRegionRecords(layer);

        let record = records.find(item =>
            item.mask &&
            item.mask.length === mask.length &&
            item.mask.every((value, index) => value === mask[index])
        );

        if (!record && create) {
            record = {
                mask: new Uint8Array(mask),
                curvesConfig: createDefaultConfig(),
                revision: 0
            };

            records.push(record);
        }

        return record || null;
    }

    function createLUT(points) {
        const sorted = clonePoints(points);
        const lut = new Uint8ClampedArray(256);

        for (let value = 0; value < 256; value++) {
            let left = sorted[0];
            let right = sorted[sorted.length - 1];

            for (let i = 0; i < sorted.length - 1; i++) {
                if (
                    value >= sorted[i].x &&
                    value <= sorted[i + 1].x
                ) {
                    left = sorted[i];
                    right = sorted[i + 1];
                    break;
                }
            }

            const distance = right.x - left.x;

            const amount = distance === 0
                ? 0
                : (value - left.x) / distance;

            const output = left.y +
                (right.y - left.y) * amount;

            lut[value] = Math.round(
                Math.max(0, Math.min(255, output))
            );
        }

        return lut;
    }

    function getImageSize(image) {
        return {
            width: image?.naturalWidth ||
                image?.videoWidth ||
                image?.width || 0,

            height: image?.naturalHeight ||
                image?.videoHeight ||
                image?.height || 0
        };
    }

    function hasAdjustment(config) {
        if (!config) return false;

        return channels.some(channel => {
            const points = config[channel];

            return points.length !== 2 ||
                points[0].x !== 0 ||
                points[0].y !== 0 ||
                points[1].x !== 255 ||
                points[1].y !== 255;
        });
    }

    function processPixels(sourceData, config) {
        const pixels = sourceData.data;

        const rgbLUT = createLUT(config.RGB);
        const redLUT = createLUT(config.Red);
        const greenLUT = createLUT(config.Green);
        const blueLUT = createLUT(config.Blue);

        for (let i = 0; i < pixels.length; i += 4) {
            pixels[i] = redLUT[rgbLUT[pixels[i]]];
            pixels[i + 1] = greenLUT[rgbLUT[pixels[i + 1]]];
            pixels[i + 2] = blueLUT[rgbLUT[pixels[i + 2]]];
        }

        return sourceData;
    }

    function setCurve(layer, channel, points) {
        if (!layer || !channels.includes(channel)) return;

        const config = getCurveConfig(layer);

        config[channel] = clonePoints(points);

        layer.curvesRevision =
            (layer.curvesRevision || 0) + 1;

        invalidate(layer);
    }

    function setRegionCurve(layer, mask, channel, points) {
        if (!layer || !mask || !channels.includes(channel)) return;

        const record = getRegionRecord(layer, mask, true);

        record.curvesConfig[channel] = clonePoints(points);
        record.revision++;

        layer.regionCurvesRevision =
            (layer.regionCurvesRevision || 0) + 1;

        invalidate(layer);
    }

    function getCurves(layer, mask = null) {
        if (!layer) return null;

        const config = mask
            ? getRegionRecord(layer, mask)?.curvesConfig
            : getCurveConfig(layer);

        if (!config) return null;

        return cloneConfig(config);
    }

    function getRegionCurves(layer, mask, create = false) {
        if (!layer || !mask) return null;

        const record = getRegionRecord(layer, mask, create);

        return record
            ? cloneConfig(record.curvesConfig)
            : null;
    }

    function reset(layer, mask = null) {
        if (!layer) return;

        if (mask) {
            const record = getRegionRecord(layer, mask, false);

            if (!record) return;

            record.curvesConfig = createDefaultConfig();
            record.revision++;

            layer.regionCurvesRevision =
                (layer.regionCurvesRevision || 0) + 1;
        } else {
            layer.curvesConfig = createDefaultConfig();

            layer.curvesRevision =
                (layer.curvesRevision || 0) + 1;
        }

        invalidate(layer);
    }

    function createProcessedCanvas(inputImage, config, width, height) {
        const canvas = document.createElement('canvas');

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d', {
            willReadFrequently: true
        });

        if (!ctx) return null;

        ctx.drawImage(inputImage, 0, 0, width, height);

        const imageData = ctx.getImageData(
            0, 0, width, height
        );

        processPixels(imageData, config);

        ctx.putImageData(imageData, 0, 0);

        return canvas;
    }

    function createOriginalCanvas(inputImage, width, height) {
        const canvas = document.createElement('canvas');

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');

        if (!ctx) return null;

        ctx.drawImage(inputImage, 0, 0, width, height);

        return canvas;
    }

    function getRegionRevision(layer) {
        return getRegionRecords(layer).map(record =>
            record.revision || 0
        ).join(',');
    }

    function getProcessedImage(layer, inputImage) {
        if (!layer || !inputImage) return inputImage;

        const globalConfig = getCurveConfig(layer);
        const regionRecords = getRegionRecords(layer);

        const globalHasAdjustment = hasAdjustment(globalConfig);

        const validRegions = regionRecords.filter(record =>
            record.mask &&
            record.mask.length > 0 &&
            record.curvesConfig
        );

        const regionalHasAdjustment = validRegions.some(record =>
            hasAdjustment(record.curvesConfig)
        );

        if (!globalHasAdjustment && !regionalHasAdjustment) {
            return inputImage;
        }

        const { width, height } = getImageSize(inputImage);

        if (!width || !height) return inputImage;

        const revision = layer.curvesRevision || 0;
        const regionRevision = getRegionRevision(layer);

        const previous = cache.get(layer);

        if (
            previous &&
            previous.input === inputImage &&
            previous.revision === revision &&
            previous.regionRevision === regionRevision &&
            previous.width === width &&
            previous.height === height
        ) {
            return previous.canvas;
        }

        try {
            const originalCanvas = createOriginalCanvas(
                inputImage,
                width,
                height
            );

            if (!originalCanvas) return inputImage;

            const outputCanvas = globalHasAdjustment
                ? createProcessedCanvas(
                    inputImage,
                    globalConfig,
                    width,
                    height
                )
                : createOriginalCanvas(
                    inputImage,
                    width,
                    height
                );

            if (!outputCanvas) return inputImage;

            const outputCtx = outputCanvas.getContext('2d', {
                willReadFrequently: true
            });

            const originalCtx = originalCanvas.getContext('2d', {
                willReadFrequently: true
            });

            if (!outputCtx || !originalCtx) return inputImage;

            const outputData = outputCtx.getImageData(
                0, 0, width, height
            );

            const originalData = originalCtx.getImageData(
                0, 0, width, height
            );

            const outputPixels = outputData.data;
            const originalPixels = originalData.data;

            // STEP 1: Protect every saved regional area from global curves.
            // The union mask preserves the original pixels in those areas.
            if (globalHasAdjustment && validRegions.length) {
                const exclusionMask = new Uint8Array(width * height);

                validRegions.forEach(record => {
                    if (record.mask.length !== width * height) return;

                    for (let i = 0; i < exclusionMask.length; i++) {
                        exclusionMask[i] = Math.max(
                            exclusionMask[i],
                            record.mask[i]
                        );
                    }
                });

                for (let pixel = 0; pixel < exclusionMask.length; pixel++) {
                    const amount = exclusionMask[pixel] / 255;

                    if (amount <= 0) continue;

                    const i = pixel * 4;

                    outputPixels[i] = Math.round(
                        outputPixels[i] +
                        (originalPixels[i] - outputPixels[i]) * amount
                    );

                    outputPixels[i + 1] = Math.round(
                        outputPixels[i + 1] +
                        (originalPixels[i + 1] - outputPixels[i + 1]) * amount
                    );

                    outputPixels[i + 2] = Math.round(
                        outputPixels[i + 2] +
                        (originalPixels[i + 2] - outputPixels[i + 2]) * amount
                    );
                }
            }

            // STEP 2: Apply each regional curve independently.
            // Even identity curves are composited to protect that region
            // from the global curve.
            for (const record of validRegions) {
                const mask = record.mask;

                if (mask.length !== width * height) continue;

                const regionCanvas = hasAdjustment(record.curvesConfig)
                    ? createProcessedCanvas(
                        inputImage,
                        record.curvesConfig,
                        width,
                        height
                    )
                    : originalCanvas;

                if (!regionCanvas) continue;

                const regionCtx = regionCanvas.getContext('2d', {
                    willReadFrequently: true
                });

                if (!regionCtx) continue;

                const regionData = regionCtx.getImageData(
                    0, 0, width, height
                );

                const regionPixels = regionData.data;

                for (let pixel = 0; pixel < mask.length; pixel++) {
                    const amount = mask[pixel] / 255;

                    if (amount <= 0) continue;

                    const i = pixel * 4;

                    outputPixels[i] = Math.round(
                        outputPixels[i] +
                        (regionPixels[i] - outputPixels[i]) * amount
                    );

                    outputPixels[i + 1] = Math.round(
                        outputPixels[i + 1] +
                        (regionPixels[i + 1] - outputPixels[i + 1]) * amount
                    );

                    outputPixels[i + 2] = Math.round(
                        outputPixels[i + 2] +
                        (regionPixels[i + 2] - outputPixels[i + 2]) * amount
                    );
                }
            }

            outputCtx.putImageData(outputData, 0, 0);

            cache.set(layer, {
                input: inputImage,
                revision,
                regionRevision,
                width,
                height,
                canvas: outputCanvas
            });

            return outputCanvas;

        } catch (error) {
            console.error(
                '[FriedPhoto Curves] Processing failed:',
                error
            );

            return inputImage;
        }
    }

    function invalidate(layer) {
        if (layer) cache.delete(layer);
    }

    return {
        setCurve,
        setRegionCurve,
        getCurves,
        getRegionCurves,
        getProcessedImage,
        reset,
        invalidate
    };
})();
