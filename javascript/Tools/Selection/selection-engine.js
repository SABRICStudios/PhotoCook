
/* PhotoCook — Selection Engine */
(() => {
    'use strict';

    if (window.PhotoCookSelectionEngine) return;

    const masks = new Map();
    const baseMasks = new Map();
    const revisions = new WeakMap();
    const featherRadii = new WeakMap();
    const stateTools = new Map();
    const activeAreas = new WeakMap();

    /* ----------------------------------------
       CENTRALIZED UNDO / REDO SUPPORT
    ---------------------------------------- */

    const HISTORY_STATE_KEY = '__photoCookSelectionState';

    function saveHistoryState(layer) {
        if (!layer || typeof layer !== 'object') return;

        const baseMask = baseMasks.get(layer);

        if (!baseMask) {
            delete layer[HISTORY_STATE_KEY];
            return;
        }

        const dimensions = getDimensions(layer);

        if (!dimensions) return;

        layer[HISTORY_STATE_KEY] = {
            version: 1,
            width: dimensions.width,
            height: dimensions.height,
            baseMask: new Uint8Array(baseMask),
            featherRadius: getFeatherRadius(layer)
        };
    }

    function restoreHistoryState(layer) {
        if (!layer || typeof layer !== 'object') return;

        const state = layer[HISTORY_STATE_KEY];
        const dimensions = getDimensions(layer);

        activeAreas.delete(layer);

        if (
            !state ||
            !dimensions ||
            state.version !== 1 ||
            state.width !== dimensions.width ||
            state.height !== dimensions.height ||
            !(state.baseMask instanceof Uint8Array) ||
            state.baseMask.length !== dimensions.width * dimensions.height
        ) {
            masks.delete(layer);
            baseMasks.delete(layer);
            featherRadii.delete(layer);

            updateRevision(layer);
            dispatchChange(layer, null, 'history-restore');
            return;
        }

        const baseMask = new Uint8Array(state.baseMask);
        const featherRadius = Math.max(
            0,
            Math.min(100, Number(state.featherRadius) || 0)
        );

        baseMasks.set(layer, baseMask);
        featherRadii.set(layer, featherRadius);

        const displayMask = buildDisplayMask(
            layer,
            baseMask,
            featherRadius
        );

        if (!displayMask) {
            masks.delete(layer);
            baseMasks.delete(layer);
            featherRadii.delete(layer);

            updateRevision(layer);
            dispatchChange(layer, null, 'history-restore');
            return;
        }

        masks.set(layer, displayMask);

        updateRevision(layer);
        dispatchChange(layer, displayMask, 'history-restore');
    }

    // History restores layer properties before dispatching this event.
    window.addEventListener(
        'photocook:history:restored',
        () => {
            const layers =
                window.PhotoCookLayerManager?.getLayers?.() || [];

            layers.forEach(restoreHistoryState);

            window.PhotoCookSelectionInteraction?.requestRedraw?.();
            window.PhotoCookInteraction?.redrawCanvas?.();
        }
    );

    const VALID_OPERATIONS = new Set([
        'new',
        'add',
        'subtract',
        'intersect'
    ]);

    function isValidLayer(layer) {
        return Boolean(
            layer &&
            typeof layer === 'object' &&
            layer.type !== 'text' &&
            layer.img
        );
    }

    function getDimensions(layer) {
        if (!isValidLayer(layer)) return null;

        const img = layer.img;

        const width = Math.floor(
            img.naturalWidth || img.videoWidth || img.width || 0
        );

        const height = Math.floor(
            img.naturalHeight || img.videoHeight || img.height || 0
        );

        if (
            !Number.isSafeInteger(width) ||
            !Number.isSafeInteger(height) ||
            width <= 0 ||
            height <= 0 ||
            !Number.isSafeInteger(width * height)
        ) {
            return null;
        }

        return { width, height };
    }

    function getRevision(layer) {
        return revisions.get(layer) || 0;
    }

    function updateRevision(layer) {
        if (!layer || typeof layer !== 'object') return 0;

        const revision = getRevision(layer) + 1;
        revisions.set(layer, revision);

        return revision;
    }

    function dispatchChange(layer, mask, operation) {
        window.dispatchEvent(new CustomEvent(
            'photocook:selection:changed',
            {
                detail: {
                    layer,
                    mask,
                    operation,
                    revision: getRevision(layer)
                }
            }
        ));

        // Refresh the Selected Areas list only when the selection changes.
        if (
            ![
                'tool-open',
                'tool-close',
                'feather',
                'stateswapped'
            ].includes(operation)
        ) {
            window.dispatchEvent(new CustomEvent(
                'photocook:selection:areaschanged',
                {
                    detail: {
                        layer,
                        operation,
                        revision: getRevision(layer)
                    }
                }
            ));
        }
    }

    function getMask(layer) {
        const mask = masks.get(layer);
        return mask ? new Uint8Array(mask) : null;
    }

    function isToolActive() {
        return Boolean(
            window.PhotoCookSelectionInteraction?.active
        );
    }


    // Returns a copy of the current selection for regional adjustments.
// A selection is usable for a new adjustment only while the tool is open.
    function getAdjustmentMask(layer) {
        if (!isToolActive()) return null;

        const mask = masks.get(layer);

        if (!mask || !hasSelection(layer)) return null;

        return new Uint8Array(mask);
    }

    function notifyToolStateChange(layer, active) {
        if (!layer || !masks.has(layer)) return;

        updateRevision(layer);

        dispatchChange(
            layer,
            masks.get(layer),
            active ? 'tool-open' : 'tool-close'
        );
    }

    // Always returns the original, unfeathered selection.
    function getBaseMask(layer) {
        const mask = baseMasks.get(layer);
        return mask ? new Uint8Array(mask) : null;
    }

    // Detect connected selected regions without storing duplicate masks.
    function getAreas(layer) {
        const dimensions = getDimensions(layer);
        const sourceMask = baseMasks.get(layer);

        if (!dimensions || !sourceMask) return [];

        const { width, height } = dimensions;
        const total = width * height;

        // Temporary working copy; the actual selection is never modified.
        const working = new Uint8Array(sourceMask);
        const areas = [];

        for (let seed = 0; seed < total; seed++) {
            if (working[seed] === 0) continue;

            const queue = [seed];
            working[seed] = 0;

            let minX = width;
            let minY = height;
            let maxX = -1;
            let maxY = -1;
            let pixelCount = 0;

            for (let cursor = 0; cursor < queue.length; cursor++) {
                const index = queue[cursor];
                const x = index % width;
                const y = Math.floor(index / width);

                pixelCount++;

                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);

                // Eight-direction connectivity.
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (dx === 0 && dy === 0) continue;

                        const nx = x + dx;
                        const ny = y + dy;

                        if (
                            nx < 0 ||
                            ny < 0 ||
                            nx >= width ||
                            ny >= height
                        ) {
                            continue;
                        }

                        const nextIndex = ny * width + nx;

                        if (working[nextIndex] === 0) continue;

                        working[nextIndex] = 0;
                        queue.push(nextIndex);
                    }
                }
            }

            areas.push({
                id: seed,
                number: areas.length + 1,
                x: minX,
                y: minY,
                width: maxX - minX + 1,
                height: maxY - minY + 1,
                pixels: pixelCount
            });
        }

        return areas;
    }

    // Set the active connected area using its seed pixel ID.
    function setActiveArea(layer, areaId) {
        const areas = getAreas(layer);
        const id = Number(areaId);

        const area = areas.find(item => item.id === id);

        if (!area) return false;

        activeAreas.set(layer, id);

        window.dispatchEvent(
            new CustomEvent('photocook:selection:activeareachanged', {
                detail: {
                    layer,
                    area,
                    areaId: id
                }
            })
        );

        return true;
    }

    // Get the currently active area information.
    function getActiveArea(layer) {
        if (!layer || !activeAreas.has(layer)) return null;

        const id = activeAreas.get(layer);

        return getAreas(layer).find(area => area.id === id) || null;
    }

    // Build an isolated mask for one connected area, including its
    // complete feathered edge outside the original selection boundary.
    function buildConnectedAreaMask(layer, seed) {
        const dimensions = getDimensions(layer);
        const sourceMask = baseMasks.get(layer);

        if (!dimensions || !sourceMask) return null;

        const { width, height } = dimensions;
        const total = width * height;

        if (
            !Number.isInteger(seed) ||
            seed < 0 ||
            seed >= total ||
            sourceMask[seed] === 0
        ) {
            return null;
        }

        const componentMask = new Uint8Array(total);
        const visited = new Uint8Array(total);
        const queue = [seed];

        visited[seed] = 1;

        for (let cursor = 0; cursor < queue.length; cursor++) {
            const index = queue[cursor];

            componentMask[index] = sourceMask[index];

            const x = index % width;
            const y = Math.floor(index / width);

            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;

                    const nx = x + dx;
                    const ny = y + dy;

                    if (
                        nx < 0 || nx >= width ||
                        ny < 0 || ny >= height
                    ) {
                        continue;
                    }

                    const next = ny * width + nx;

                    if (
                        sourceMask[next] === 0 ||
                        visited[next]
                    ) {
                        continue;
                    }

                    visited[next] = 1;
                    queue.push(next);
                }
            }
        }

        const featheredMask = buildDisplayMask(
            layer,
            componentMask,
            getFeatherRadius(layer)
        );

        return featheredMask
            ? { componentMask, featheredMask, visited }
            : null;
    }

    function getActiveAreaMask(layer) {
        const area = getActiveArea(layer);

        if (!area) return null;

        const result = buildConnectedAreaMask(layer, area.id);

        return result
            ? result.featheredMask
            : null;
    }

    function clearActiveArea(layer) {
        if (!layer || !activeAreas.has(layer)) return false;

        const previousId = activeAreas.get(layer);
        activeAreas.delete(layer);

        window.dispatchEvent(
            new CustomEvent('photocook:selection:activeareachanged', {
                detail: {
                    layer,
                    area: null,
                    areaId: null,
                    previousAreaId: previousId
                }
            })
        );

        return true;
    }

    function removeArea(layer, areaId) {
        const dimensions = getDimensions(layer);
        const sourceMask = baseMasks.get(layer);

        if (
            !dimensions ||
            !sourceMask ||
            !Number.isInteger(Number(areaId))
        ) {
            return false;
        }

        const seed = Number(areaId);

        const areaData = buildConnectedAreaMask(layer, seed);

        if (!areaData) return false;

        const { visited, featheredMask } = areaData;

        // Remove only the original connected component.
        for (let i = 0; i < sourceMask.length; i++) {
            if (visited[i]) {
                sourceMask[i] = 0;
            }
        }

        baseMasks.set(layer, sourceMask);

        // Send the complete isolated feathered mask to regional tools.
        window.dispatchEvent(
            new CustomEvent('photocook:selection:areadeleting', {
                detail: {
                    layer,
                    areaId: seed,
                    mask: featheredMask,
                    width: dimensions.width,
                    height: dimensions.height
                }
            })
        );

        return updateDisplayMask(layer, 'area-remove');
    }

    function getFeatherRadius(layer) {
        return featherRadii.get(layer) || 0;
    }

    function buildDisplayMask(layer, baseMask, radius) {
        if (!baseMask) return null;

        const amount = Math.max(
            0,
            Math.min(100, Number(radius) || 0)
        );

        if (amount === 0) {
            return new Uint8Array(baseMask);
        }

        const operations = window.PhotoCookSelectionOperations;

        if (typeof operations?.feather !== 'function') {
            console.error(
                'PhotoCook Selection: Feather operation unavailable.'
            );
            return null;
        }

        const dimensions = getDimensions(layer);
        if (!dimensions) return null;

        const result = operations.feather(
            baseMask,
            dimensions.width,
            dimensions.height,
            amount
        );

        if (
            !(result instanceof Uint8Array) ||
            result.length !== baseMask.length
        ) {
            console.error(
                'PhotoCook Selection: Feather operation returned an invalid mask.'
            );
            return null;
        }

        return result;
    }

    function updateDisplayMask(layer, operation) {
        const baseMask = baseMasks.get(layer);
        if (!baseMask) return false;

        const result = buildDisplayMask(
            layer,
            baseMask,
            getFeatherRadius(layer)
        );

        if (!result) return false;

        masks.set(layer, result);
        saveHistoryState(layer);

        // Clear the active area if its seed was removed.
        if (activeAreas.has(layer)) {
            const activeId = activeAreas.get(layer);
            const baseMask = baseMasks.get(layer);

            if (
                !baseMask ||
                activeId < 0 ||
                activeId >= baseMask.length ||
                baseMask[activeId] === 0
            ) {
                clearActiveArea(layer);
            }
        }

        updateRevision(layer);
        dispatchChange(layer, result, operation);

        return true;
    }

    function createMask(layer, fill = 0) {
        const dimensions = getDimensions(layer);
        if (!dimensions) return null;

        const { width, height } = dimensions;
        const mask = new Uint8Array(width * height);

        const fillValue = Number.isFinite(fill)
            ? Math.max(0, Math.min(255, Math.round(fill)))
            : 0;

        if (fillValue > 0) {
            mask.fill(fillValue);
        }

        baseMasks.set(layer, new Uint8Array(mask));

        const result = buildDisplayMask(
            layer,
            mask,
            getFeatherRadius(layer)
        );

        if (!result) {
            baseMasks.delete(layer);
            return null;
        }

        masks.set(layer, result);
        saveHistoryState(layer);

        updateRevision(layer);
        dispatchChange(layer, result, 'create');

        return new Uint8Array(result);
    }

    function setMask(layer, mask) {
        const dimensions = getDimensions(layer);

        if (
            !dimensions ||
            !(mask instanceof Uint8Array)
        ) {
            return false;
        }

        const { width, height } = dimensions;

        if (mask.length !== width * height) {
            console.warn(
                'PhotoCook Selection: Mask dimensions do not match the image.'
            );
            return false;
        }

        baseMasks.set(layer, new Uint8Array(mask));

        return updateDisplayMask(layer, 'set');
    }

    function applyMask(layer, incomingMask, operation = 'new') {
        const dimensions = getDimensions(layer);

        if (
            !dimensions ||
            !(incomingMask instanceof Uint8Array) ||
            !VALID_OPERATIONS.has(operation)
        ) {
            return false;
        }

        const { width, height } = dimensions;
        const total = width * height;

        if (incomingMask.length !== total) {
            console.warn(
                'PhotoCook Selection: Incoming mask dimensions do not match the image.'
            );
            return false;
        }

        // Selection operations always work from the sharp base mask.
        const currentMask = baseMasks.get(layer);
        const result = new Uint8Array(total);

        if (operation === 'new' || !currentMask) {
            result.set(incomingMask);
        } else {
            for (let i = 0; i < total; i++) {
                const current = currentMask[i];
                const incoming = incomingMask[i];

                switch (operation) {
                    case 'add':
                        result[i] = Math.round(
                            current + incoming -
                            (current * incoming / 255)
                        );
                        break;

                    case 'subtract':
                        result[i] = Math.round(
                            current * (255 - incoming) / 255
                        );
                        break;

                    case 'intersect':
                        result[i] = Math.round(
                            current * incoming / 255
                        );
                        break;
                }
            }
        }

        baseMasks.set(layer, result);

        return updateDisplayMask(layer, operation);
    }

    function featherSelection(layer, radius) {
        if (!getDimensions(layer)) return false;

        const baseMask = baseMasks.get(layer);
        if (!baseMask) return false;

        const amount = Math.max(
            0,
            Math.min(100, Number(radius) || 0)
        );

        featherRadii.set(layer, amount);

        return updateDisplayMask(layer, 'feather');
    }

    function hasSelection(layer) {
        const mask = getMask(layer);
        if (!mask) return false;

        for (let i = 0; i < mask.length; i++) {
            if (mask[i] > 0) return true;
        }

        return false;
    }

    function getSelectionBounds(layer) {
        const mask = getMask(layer);
        const dimensions = getDimensions(layer);

        if (!mask || !dimensions) return null;

        const { width, height } = dimensions;

        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;

        for (let y = 0; y < height; y++) {
            const rowOffset = y * width;

            for (let x = 0; x < width; x++) {
                if (mask[rowOffset + x] === 0) continue;

                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }

        if (maxX < 0) return null;

        return {
            x: minX,
            y: minY,
            width: maxX - minX + 1,
            height: maxY - minY + 1
        };
    }

    function getSelectionInfo(layer) {
        const dimensions = getDimensions(layer);
        const mask = getMask(layer);

        if (!dimensions || !mask || !hasSelection(layer)) {
            return null;
        }

        return {
            mask,
            width: dimensions.width,
            height: dimensions.height,
            bounds: getSelectionBounds(layer),
            revision: getRevision(layer)
        };
    }


    // Find separate connected regions in the unfeathered selection mask.
    // Diagonal contact also counts as connected.
    function getConnectedAreas(layer) {
        const dimensions = getDimensions(layer);
        const mask = baseMasks.get(layer);

        if (!dimensions || !mask) return [];

        const { width, height } = dimensions;
        const total = width * height;
        const visited = new Uint8Array(total);
        const stack = new Int32Array(total);
        const areas = [];

        for (let start = 0; start < total; start++) {
            if (mask[start] === 0 || visited[start]) continue;

            let top = 0;
            stack[top++] = start;
            visited[start] = 1;

            const startX = start % width;
            const startY = Math.floor(start / width);

            let minX = startX;
            let maxX = startX;
            let minY = startY;
            let maxY = startY;
            let pixelCount = 0;

            while (top > 0) {
                const index = stack[--top];
                const x = index % width;
                const y = Math.floor(index / width);

                pixelCount++;

                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);

                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (dx === 0 && dy === 0) continue;

                        const nx = x + dx;
                        const ny = y + dy;

                        if (
                            nx < 0 || nx >= width ||
                            ny < 0 || ny >= height
                        ) continue;

                        const next = ny * width + nx;

                        if (mask[next] === 0 || visited[next]) continue;

                        visited[next] = 1;
                        stack[top++] = next;
                    }
                }
            }

            areas.push({
                id: `area-${start}`,
                seedIndex: start,
                pixelCount,
                bounds: {
                    x: minX,
                    y: minY,
                    width: maxX - minX + 1,
                    height: maxY - minY + 1
                }
            });
        }

        return areas;
    }

    // Remove one complete connected region using its seed pixel.
    function removeConnectedArea(layer, seedIndex) {
        const dimensions = getDimensions(layer);
        const currentMask = baseMasks.get(layer);

        if (
            !dimensions ||
            !currentMask ||
            !Number.isInteger(seedIndex) ||
            seedIndex < 0 ||
            seedIndex >= currentMask.length ||
            currentMask[seedIndex] === 0
        ) {
            return false;
        }

        const { width, height } = dimensions;
        const result = new Uint8Array(currentMask);
        const stack = new Int32Array(result.length);
        let top = 0;

        stack[top++] = seedIndex;
        result[seedIndex] = 0;

        while (top > 0) {
            const index = stack[--top];
            const x = index % width;
            const y = Math.floor(index / width);

            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;

                    const nx = x + dx;
                    const ny = y + dy;

                    if (
                        nx < 0 || nx >= width ||
                        ny < 0 || ny >= height
                    ) continue;

                    const next = ny * width + nx;

                    if (result[next] === 0) continue;

                    result[next] = 0;
                    stack[top++] = next;
                }
            }
        }

        baseMasks.set(layer, result);

        return updateDisplayMask(layer, 'remove-area');
    }


    function registerStateTool(toolName, handler) {
        if (
            typeof toolName !== 'string' ||
            !toolName.trim() ||
            !handler ||
            typeof handler.swap !== 'function'
        ) {
            console.warn(
                'PhotoCook Selection: Invalid state tool registration.',
                toolName
            );

            return false;
        }

        stateTools.set(toolName, handler);

        return true;
    }

    function unregisterStateTool(toolName) {
        return stateTools.delete(toolName);
    }

    // Swap the effective editing states of the selected area and global area.
    // The selection mask itself is never modified by this operation.
    function swapEditingStates(layer) {
        if (!isValidLayer(layer)) {
            return {
                success: false,
                swapped: [],
                failed: []
            };
        }

        const selectionInfo = getSelectionInfo(layer);

        if (!selectionInfo) {
            return {
                success: false,
                swapped: [],
                failed: []
            };
        }

        const swapped = [];
        const failed = [];

        for (const [toolName, handler] of stateTools) {
            try {
                const result = handler.swap(layer, selectionInfo);

                if (result === true) {
                    swapped.push(toolName);
                } else {
                    failed.push(toolName);
                }
            } catch (error) {
                console.error(
                    `PhotoCook Selection: ${toolName} state swap failed.`,
                    error
                );

                failed.push(toolName);
            }
        }

        if (swapped.length > 0) {
            updateRevision(layer);

            window.dispatchEvent(
                new CustomEvent('photocook:selection:stateswapped', {
                    detail: {
                        layer,
                        tools: [...swapped],
                        failed: [...failed],
                        selectionInfo
                    }
                })
            );

            dispatchChange(
                layer,
                masks.get(layer),
                'stateswapped'
            );
        }

        return {
            success: swapped.length > 0 && failed.length === 0,
            swapped,
            failed
        };
    }

    function invert(layer) {
        if (!getDimensions(layer)) return false;

        const currentMask = baseMasks.get(layer);

        if (!currentMask) {
            return Boolean(createMask(layer, 255));
        }

        const inverted = new Uint8Array(currentMask.length);

        for (let i = 0; i < currentMask.length; i++) {
            inverted[i] = 255 - currentMask[i];
        }

        baseMasks.set(layer, inverted);

        return updateDisplayMask(layer, 'invert');
    }

    function clear(layer) {
        if (!layer || typeof layer !== 'object') return false;

        const existed = masks.has(layer);

        if (!existed) return false;

        masks.delete(layer);
        baseMasks.delete(layer);
        featherRadii.delete(layer);

        delete layer[HISTORY_STATE_KEY];

        clearActiveArea(layer);


        updateRevision(layer);
        dispatchChange(layer, null, 'clear');

        return true;
    }

    function clearAll() {
        const affectedLayers = Array.from(masks.keys());

        affectedLayers.forEach(layer => {
            masks.delete(layer);
            baseMasks.delete(layer);
            featherRadii.delete(layer);

            delete layer[HISTORY_STATE_KEY];
            

            updateRevision(layer);
            dispatchChange(layer, null, 'clear');
        });

        window.dispatchEvent(
            new CustomEvent('photocook:selection:cleared')
        );
    }

    function destroyLayer(layer) {
        return clear(layer);
    }

    document.addEventListener(
        'photocook:selection:blendchange',
        event => {
            const interaction = window.PhotoCookSelectionInteraction;
            const layer = interaction?.getSelectedLayer?.();

            if (!layer) return;

            const feather = Math.max(
                0,
                Math.min(100, Number(event.detail?.feather) || 0)
            );

            if (
                !baseMasks.has(layer) ||
                feather === getFeatherRadius(layer)
            ) {
                return;
            }

            let changed = false;

            const applyFeather = () => {
                changed = featherSelection(layer, feather);
            };

            const history = window.PhotoCookHistory;

            if (history?.run) {
                history.run('Blend Selection Edge', applyFeather);
            } else {
                applyFeather();
            }

            if (changed) {
                interaction?.requestRedraw?.();
                window.PhotoCookInteraction?.redrawCanvas?.();
            }
        }
    );

    window.PhotoCookSelectionEngine = {
        getDimensions,
        getMask,
        getBaseMask,
        getAreas,
        removeArea,
        setActiveArea,
        getActiveArea,
        getActiveAreaMask,
        clearActiveArea,
        getRevision,
        getSelectionInfo,
        getConnectedAreas,
        removeConnectedArea,
        getFeatherRadius,
        createMask,
        setMask,
        applyMask,
        hasSelection,
        getSelectionBounds,
        featherSelection,
        registerStateTool,
        unregisterStateTool,
        swapEditingStates,
        invert,
        clear,
        clearAll,
        getAdjustmentMask,
        notifyToolStateChange,
        destroyLayer
    };
})();
