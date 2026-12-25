
/* PhotoCook — Layers Panel */
window.PhotoCookLayers = (() => {
    'use strict';

    let panel = null;
    let list = null;
    let initialized = false;
    let draggedLayer = null;

    const manager = () => window.PhotoCookLayerManager;
    const getLayers = () => manager()?.getLayers?.() || [];

    /* ----------------------------------------
       UTILITIES
    ---------------------------------------- */

    function getLayerName(layer, index) {
        if (layer.name) return layer.name;

        return layer.type === 'text'
            ? `Text ${index + 1}`
            : `Image ${index + 1}`;
    }

    function getSelectedLayer() {
        return manager()?.getSelectedLayer?.() ||
            getLayers().find(layer => layer.isSelected) ||
            null;
    }

    function redrawCanvas() {
        if (typeof window.PhotoCookInteraction?.redrawCanvas === 'function') {
            window.PhotoCookInteraction.redrawCanvas();
        } else {
            window.PhotoCookEngine?.render?.();
        }
    }

    function createButton(label, title, onClick) {
        const button = document.createElement('button');

        button.type = 'button';
        button.className = 'pc-layer-action';
        button.textContent = label;
        button.title = title;
        button.setAttribute('aria-label', title);

        button.addEventListener('click', event => {
            event.stopPropagation();
            onClick(event);
        });

        return button;
    }

    /* ----------------------------------------
       THUMBNAILS
    ---------------------------------------- */

    function getThumbnail(layer) {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;

        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#252525';
        ctx.fillRect(0, 0, 64, 64);

        try {
            if (layer.isCanvas) {
                ctx.fillStyle = layer.background || '#ffffff';
                ctx.fillRect(5, 5, 54, 54);

                ctx.strokeStyle = '#555555';
                ctx.lineWidth = 1;
                ctx.strokeRect(5, 5, 54, 54);

                ctx.fillStyle = '#777777';
                ctx.font = 'bold 10px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('CANVAS', 32, 32);

            } else if (layer.type === 'text') {
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 10px Arial';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';

                ctx.fillText(
                    String(layer.text || 'Text').slice(0, 18),
                    32,
                    32,
                    56
                );
            } else if (layer.img) {
                const image = layer.img;

                const width =
                    image.naturalWidth ||
                    image.videoWidth ||
                    image.width;

                const height =
                    image.naturalHeight ||
                    image.videoHeight ||
                    image.height;

                if (width > 0 && height > 0) {
                    const scale = Math.min(56 / width, 56 / height);
                    const w = width * scale;
                    const h = height * scale;

                    ctx.drawImage(
                        image,
                        (64 - w) / 2,
                        (64 - h) / 2,
                        w,
                        h
                    );
                }
            }
        } catch (error) {
            console.warn(
                '[PhotoCook Layers] Thumbnail unavailable:',
                error
            );
        }

        return canvas.toDataURL('image/png');
    }

    /* ----------------------------------------
       PANEL OPEN / CLOSE
    ---------------------------------------- */

    function setOpen(open) {
        if (!panel) return;

        // Keep Canvas Studio and Layers mutually exclusive.
        if (open) {
            window.PhotoCookCanvas?.close?.();
        }

        const toggle = document.getElementById('layers-toggle');

        panel.classList.toggle('open', open);

        if (toggle) {
            toggle.classList.toggle('active', open);
            toggle.setAttribute('aria-expanded', String(open));
        }
    }

    function togglePanel() {
        if (!panel) return;

        setOpen(!panel.classList.contains('open'));
    }

    function toggleMinimize() {
        if (!panel) return;

        const minimized = panel.classList.toggle('minimized');
        const button = panel.querySelector('.pc-layers-minimize');

        if (button) {
            button.textContent = minimized ? '+' : '−';
            button.title = minimized ? 'Expand layers' : 'Minimize layers';
            button.setAttribute('aria-label', button.title);
            button.setAttribute('aria-expanded', String(!minimized));
        }
    }

    function bindToggle() {
        const toggle = document.getElementById('layers-toggle');

        if (!toggle) {
            console.error('[PhotoCook Layers] #layers-toggle was not found.');
            return;
        }

        toggle.addEventListener('click', togglePanel);
        toggle.setAttribute('aria-expanded', 'false');
    }

    /* ----------------------------------------
       LAYER SELECTION
    ---------------------------------------- */

    function selectLayer(layer) {
        if (!layer || layer.visible === false) return;

        getLayers().forEach(item => {
            item.isSelected = item === layer;

            if (item !== layer) {
                item.handleBounds = null;
            }
        });

        render();
        redrawCanvas();
    }

    /* ----------------------------------------
       RENAME
    ---------------------------------------- */

    function renameLayer(layer, input) {
        const value = input.value.trim();

        if (!value) {
            input.value = layer.name || 'Layer';
            return;
        }

        if (value === (layer.name || '')) {
            input.blur();
            return;
        }

        window.PhotoCookHistory?.run('Rename layer', () => {
            layer.name = value;
        });

        input.blur();
        render();
    }

    /* ----------------------------------------
       DUPLICATE
    ---------------------------------------- */

    function cloneValue(value) {
        if (value === null || typeof value !== 'object') {
            return value;
        }

        if (
            value instanceof HTMLImageElement ||
            value instanceof HTMLCanvasElement ||
            value instanceof HTMLVideoElement ||
            (typeof ImageBitmap !== 'undefined' &&
                value instanceof ImageBitmap)
        ) {
            return value;
        }

        if (typeof ImageData !== 'undefined' && value instanceof ImageData) {
            return new ImageData(
                new Uint8ClampedArray(value.data),
                value.width,
                value.height
            );
        }

        if (ArrayBuffer.isView(value)) {
            return new value.constructor(value);
        }

        if (value instanceof ArrayBuffer) {
            return value.slice(0);
        }

        if (Array.isArray(value)) {
            return value.map(cloneValue);
        }

        const prototype = Object.getPrototypeOf(value);

        if (prototype === Object.prototype || prototype === null) {
            const copy = {};

            Object.keys(value).forEach(key => {
                copy[key] = cloneValue(value[key]);
            });

            return copy;
        }

        return value;
    }

    function duplicateLayer(layer) {
        if (!layer || layer.isCanvas) return;

        const layers = getLayers();
        const index = layers.indexOf(layer);

        if (index < 0) return;

        window.PhotoCookHistory?.run('Duplicate layer', () => {
            const duplicate = cloneValue(layer);

            layers.forEach(item => {
                item.isSelected = false;
                item.handleBounds = null;
            });

            duplicate.isSelected = true;
            duplicate.handleBounds = null;
            duplicate.name = `${layer.name || getLayerName(layer, index)} copy`;

            layers.splice(index + 1, 0, duplicate);
        });

        render();
        redrawCanvas();
    }

    /* ----------------------------------------
       DELETE
    ---------------------------------------- */

    function deleteLayer(layer) {
        if (!layer || layer.isCanvas) return;

        const layers = getLayers();
        const index = layers.indexOf(layer);

        if (index < 0) return;

        if (typeof manager()?.removeLayer !== 'function') {
            console.error(
                '[PhotoCook Layers] removeLayer() is unavailable.'
            );
            return;
        }

        window.PhotoCookHistory?.run('Delete layer', () => {
            manager().removeLayer(layer);

            const remaining = getLayers();

            if (remaining.length) {
                const next = remaining[
                    Math.min(index, remaining.length - 1)
                ];

                selectLayer(next);
            }
        });

        render();
        redrawCanvas();
    }

    /* ----------------------------------------
       VISIBILITY
    ---------------------------------------- */

    function toggleVisibility(layer) {
        if (!layer || layer.isCanvas) return;

        window.PhotoCookHistory?.run('Toggle layer visibility', () => {
            layer.visible = layer.visible === false;

            if (!layer.visible) {
                layer.isSelected = false;
                layer.handleBounds = null;
            }
        });

        render();
        redrawCanvas();
    }

    /* ----------------------------------------
       LOCK
    ---------------------------------------- */

    function toggleLock(layer) {
        if (!layer) return;

        window.PhotoCookHistory?.run('Toggle layer lock', () => {
            layer.locked = !layer.locked;
        });

        render();
        redrawCanvas();
    }

    /* ----------------------------------------
       REORDER
    ---------------------------------------- */


    function moveLayerToPosition(layer, targetLayer, placeBelow) {
        const layers = getLayers();

        if (!layer || !targetLayer) return;
        if (layer.isCanvas || targetLayer.isCanvas) return;

        const from = layers.indexOf(layer);
        const targetIndex = layers.indexOf(targetLayer);

        if (from < 0 || targetIndex < 0 || from === targetIndex) {
            return;
        }

        window.PhotoCookHistory?.run('Reorder layers', () => {
            layers.splice(from, 1);

            const newTargetIndex = layers.indexOf(targetLayer);

            const insertIndex = placeBelow
                ? newTargetIndex
                : newTargetIndex + 1;

            layers.splice(Math.max(1, insertIndex), 0, layer);
        });

        render();
        redrawCanvas();
    }
    
    let dragState = null;


    function clearDragIndicators() {
        if (!list) return;

        list.querySelectorAll(
            '.dragging, .drag-over-top, .drag-over-bottom'
        ).forEach(row => {
            row.classList.remove(
                'dragging',
                'drag-over-top',
                'drag-over-bottom'
            );
        });
    }

    function handleDragMove(event) {
        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        const dx = event.clientX - dragState.startX;
        const dy = event.clientY - dragState.startY;

        if (!dragState.started && Math.hypot(dx, dy) < 6) {
            return;
        }

        dragState.started = true;
        event.preventDefault();

        dragState.row.classList.add('dragging');

        clearDragIndicatorsExceptSource();

        const element = document.elementFromPoint(
            event.clientX,
            event.clientY
        );

        const targetRow = element?.closest('.pc-layer-row');

        if (!targetRow || !list.contains(targetRow)) {
            dragState.target = null;
            return;
        }

        const targetLayer = targetRow._photoCookLayer;

        if (!targetLayer || targetLayer === dragState.layer) {
            dragState.target = null;
            return;
        }

        const rect = targetRow.getBoundingClientRect();

        const placeBelow =
            event.clientY > rect.top + rect.height / 2;

        dragState.target = targetLayer;
        dragState.placeBelow = placeBelow;

        targetRow.classList.toggle('drag-over-top', !placeBelow);
        targetRow.classList.toggle('drag-over-bottom', placeBelow);
    }

    function clearDragIndicatorsExceptSource() {
        list.querySelectorAll(
            '.drag-over-top, .drag-over-bottom'
        ).forEach(row => {
            row.classList.remove(
                'drag-over-top',
                'drag-over-bottom'
            );
        });
    }

    function handleDragEnd(event) {
        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        const state = dragState;
        dragState = null;

        clearDragIndicators();

        if (!state.started || !state.target) return;

        moveLayerToPosition(
            state.layer,
            state.target,
            state.placeBelow
        );
    }

    function handleDragCancel() {
        if (!dragState) return;

        dragState = null;
        clearDragIndicators();
    }

    function bindDragEvents() {
        if (!list) return;

        window.addEventListener('pointermove', handleDragMove, {
            passive: false,
            capture: true
        });

        window.addEventListener('pointerup', handleDragEnd, true);

        window.addEventListener('pointercancel', handleDragCancel, true);
    }


    /* ----------------------------------------
       LAYER ROW
    ---------------------------------------- */

    function createLayerRow(layer, index) {
        const row = document.createElement('div');

        row.className = 'pc-layer-row';
        row.dataset.layerIndex = index;
        if (layer.isCanvas) {
            row.classList.add('pc-canvas-layer');
        }

        // Keep a direct reference to the layer.
        // This avoids relying on indexes that can change after reordering.
        row._photoCookLayer = layer;

        if (layer.isSelected) row.classList.add('selected');
        if (layer.visible === false) row.classList.add('hidden-layer');
        if (layer.locked) row.classList.add('locked-layer');

        // Drag handle
        const dragHandle = document.createElement('span');

        dragHandle.className = 'pc-layer-drag-handle';
        dragHandle.textContent = '⠿';
        dragHandle.title = 'Drag to reorder';
        dragHandle.setAttribute('aria-label', 'Drag to reorder');
        dragHandle.style.touchAction = 'none';
        dragHandle.style.userSelect = 'none';

        if (layer.isCanvas) {
            dragHandle.style.visibility = 'hidden';
            dragHandle.style.pointerEvents = 'none';
        }

        // Start pointer-based dragging.
        dragHandle.addEventListener('pointerdown', event => {
            if (event.pointerType === 'mouse' && event.button !== 0) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            if (dragState) {
                clearDragIndicators();
                dragState = null;
            }

            if (layer.isCanvas) return;

            dragState = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                row,
                layer,
                target: null,
                placeBelow: false,
                started: false
            };
        });

        // Clicking the handle must not select the layer.
        dragHandle.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
        });

        // Thumbnail
        const thumbnail = document.createElement('img');

        thumbnail.className = 'pc-layer-thumbnail';
        thumbnail.src = getThumbnail(layer);
        thumbnail.alt = '';

        // Layer details
        const details = document.createElement('div');
        details.className = 'pc-layer-details';

        const nameInput = document.createElement('input');

        nameInput.className = 'pc-layer-name';
        nameInput.type = 'text';
        nameInput.value = getLayerName(layer, index);
        nameInput.title = layer.isCanvas ? 'Canvas layer' : 'Rename layer';
        nameInput.maxLength = 60;

        if (layer.isCanvas) {
            nameInput.readOnly = true;
            nameInput.classList.add('pc-canvas-layer-name');
        }

        nameInput.addEventListener('click', event => {
            event.stopPropagation();
        });

        nameInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                renameLayer(layer, nameInput);
                nameInput.blur();
            }
        });

        nameInput.addEventListener('blur', () => {
            if (layer.name !== nameInput.value.trim()) {
                renameLayer(layer, nameInput);
            }
        });

        details.appendChild(nameInput);

    // Layer controls
        const controls = document.createElement('div');
        controls.className = 'pc-layer-controls';

        const visibilityButton = createButton(
            layer.visible === false ? '○' : '●',
            layer.visible === false ? 'Show layer' : 'Hide layer',
            () => toggleVisibility(layer)
        );

        controls.appendChild(visibilityButton);

        if (!layer.isCanvas) {
            const lockButton = createButton(
                layer.locked ? '🔒' : '🔓',
                layer.locked ? 'Unlock layer' : 'Lock layer',
                () => toggleLock(layer)
            );

            const deleteButton = createButton(
                '×',
                'Delete layer',
                () => deleteLayer(layer)
            );

            controls.append(lockButton, deleteButton);
        }

        row.append(
            dragHandle,
            thumbnail,
            details,
            controls
        );

        // Select layer when clicking anywhere except the drag handle
        // or the existing controls.
        row.addEventListener('click', () => {
            selectLayer(layer);
        });

        return row;
    }
    
    /* ----------------------------------------
       RENDER
    ---------------------------------------- */

    function render() {
        if (!list) return;

        list.replaceChildren();

        const layers = getLayers();

        const count = document.getElementById('pc-layers-count');

        if (count) {
            count.textContent = String(layers.length);
        }

        if (!layers.length) {
            const empty = document.createElement('div');

            empty.className = 'pc-layers-empty';
            empty.textContent = 'No layers yet';

            list.appendChild(empty);
            return;
        }

        // Topmost layer appears first.
        [...layers].reverse().forEach((layer, reversedIndex) => {
            const index = layers.length - 1 - reversedIndex;

            list.appendChild(createLayerRow(layer, index));
        });
    }

    /* ----------------------------------------
       ADD IMAGE
    ---------------------------------------- */

    function addLayer() {
        const addImageButton = document.getElementById('add-img');

        if (addImageButton) {
            addImageButton.click();
        } else {
            console.warn(
                '[PhotoCook Layers] Existing Add Image control was not found.'
            );
        }
    }

    /* ----------------------------------------
       CREATE PANEL
    ---------------------------------------- */

    function createPanel() {
        const zoomControls = document.getElementById('canvas-zoom-controls');

        if (!zoomControls) {
            console.error(
                '[PhotoCook Layers] #canvas-zoom-controls was not found.'
            );
            return;
        }

        panel = document.createElement('section');
        panel.id = 'layers-panel';
        panel.className = 'pc-layers-panel';

        // Header
        const header = document.createElement('div');
        header.className = 'pc-layers-header';

        const title = document.createElement('span');
        title.textContent = 'Layers';

        const count = document.createElement('span');
        count.className = 'pc-layers-count';
        count.id = 'pc-layers-count';

        const minimizeButton = createButton(
            '−',
            'Close layers panel',
            () => setOpen(false)
        );

        minimizeButton.classList.add('pc-layers-minimize');
        minimizeButton.setAttribute('aria-expanded', 'true');

        header.append(title, count, minimizeButton);

        // Layer list
        list = document.createElement('div');
        list.className = 'pc-layers-list';

        // Footer actions
        const footer = document.createElement('div');
        footer.className = 'pc-layers-footer';

        footer.append(
            createButton('+', 'Add image layer', addLayer),

        );

        panel.append(header, list, footer);

        zoomControls.insertAdjacentElement('afterend', panel);
    }

    function protectCanvasInteractions() {
        const elements = [
            panel,
            document.getElementById('layers-toggle')
        ].filter(Boolean);

        elements.forEach(element => {
            [
                'pointerdown',
                'mousedown',
                'touchstart',
                'pointermove',
                'touchmove'
            ].forEach(eventName => {
                element.addEventListener(eventName, event => {
                    event.stopPropagation();
                });
            });
        });
    }

    /* ----------------------------------------
       INITIALIZATION
    ---------------------------------------- */

    function init() {
        if (initialized) return;

        if (!manager()) {
            console.error(
                '[PhotoCook Layers] Layer Manager is not loaded.'
            );
            return;
        }

        createPanel();

        if (!panel) return;

        bindToggle();
        protectCanvasInteractions();
        bindDragEvents();

        initialized = true;

        render();

        // Listen for layer changes from other editor modules.
        document.addEventListener('photocook:layers:refresh', render);
        document.addEventListener('photocook:layer:added', render);
        document.addEventListener('photocook:layer:removed', render);
    }

    return {
        init,
        refresh: render,
        open: () => setOpen(true),
        close: () => setOpen(false),
        toggle: togglePanel,
        selectLayer,
        duplicateLayer,
        deleteLayer
    };
})();

document.addEventListener('DOMContentLoaded', () => {
    window.PhotoCookLayers.init();
});
