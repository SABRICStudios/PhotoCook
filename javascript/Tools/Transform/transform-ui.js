
/* PhotoCook — Image Resize & Rotate UI */
window.PhotoCookTransformUI = (() => {
    'use strict';

    let activePanel = null;
    let panelElement = null;
    let locked = false;

    const getSelectedImage = () => {
        const layer = window.PhotoCookLayerManager?.getSelectedLayer();

        // Resize and Rotate are strictly image-only.
        return layer && layer.type !== 'text' && layer.img ? layer : null;
    };

    const close = () => {
        panelElement?.remove();
        panelElement = null;
        activePanel = null;

        document.querySelector('#toolbar')?.classList.remove('hidden');
        window.PhotoCookToolState?.close?.();
    };

    function createPanel(type) {
        const layer = getSelectedImage();

        if (!layer) {
            close();
            return;
        }

        close();
        activePanel = type;

        document.querySelector('#toolbar')?.classList.add('hidden');
        window.PhotoCookToolState?.open?.(type);

        panelElement = document.createElement('div');
        panelElement.id = `${type}-sub-toolbar`;
        panelElement.className = 'transform-tb-panel';

        if (type === 'resize') {
            panelElement.innerHTML = `
                <div class="transform-tb-header">
                    <strong>RESIZE IMAGE</strong>
                    <button type="button" data-action="close">Done</button>
                </div>

                <div class="transform-tb-fields">
                    <label>
                        Width
                        <input type="number" data-field="width" min="20" step="1">
                    </label>

                    <button type="button" class="transform-tb-lock" data-action="lock">
                        <span>🔓</span> Free ratio
                    </button>

                    <label>
                        Height
                        <input type="number" data-field="height" min="20" step="1">
                    </label>
                </div>
            `;
        } else {
            panelElement.innerHTML = `
                <div class="transform-tb-header">
                    <strong>ROTATE IMAGE</strong>
                    <button type="button" data-action="close">Done</button>
                </div>

                <div class="transform-tb-rotation">
                    <input type="range" data-field="rotation"
                        min="-180" max="180" step="1">

                    <input type="number" data-field="rotation-value"
                        step="1">
                    <span>°</span>
                </div>

                <div class="transform-tb-presets">
                    <button type="button" data-rotation="0">Reset</button>
                    <button type="button" data-rotation="-90">−90°</button>
                    <button type="button" data-rotation="90">+90°</button>
                    <button type="button" data-rotation="180">180°</button>
                </div>
            `;
        }

        document.body.appendChild(panelElement);
        bindPanelEvents();
        sync(layer);
    }

    function bindPanelEvents() {
        if (!panelElement) return;

        panelElement.addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;

            if (button.dataset.action === 'close') {
                close();
                return;
            }

            if (button.dataset.action === 'lock') {
                locked = !locked;
                button.classList.toggle('active', locked);
                button.innerHTML = locked
                    ? '<span>🔒</span> Lock ratio'
                    : '<span>🔓</span> Free ratio';
                return;
            }

            if (button.dataset.rotation !== undefined) {
                const layer = getSelectedImage();
                if (!layer || activePanel !== 'rotate') return;

                layer.rotation = Number(button.dataset.rotation);
                sync(layer);
                redraw();
            }
        });

        panelElement.addEventListener('input', event => {
            const layer = getSelectedImage();
            if (!layer) return;

            const field = event.target.dataset.field;
            if (!field) return;

            if (activePanel === 'resize') {
                updateSize(layer, field, Number(event.target.value));
            } else if (activePanel === 'rotate') {
                const value = Number(event.target.value);
                if (!Number.isFinite(value)) return;

                layer.rotation = value;
                sync(layer);
                redraw();
            }
        });

        panelElement.addEventListener('change', event => {
            if (event.target.dataset.field === 'width' ||
                event.target.dataset.field === 'height') {
                sync(getSelectedImage());
            }
        });
    }

    function updateSize(layer, field, value) {
        if (!layer || !Number.isFinite(value) || value < 20) return;

        const oldWidth = layer.width;
        const oldHeight = layer.height;
        const centerX = layer.x + oldWidth / 2;
        const centerY = layer.y + oldHeight / 2;
        const ratio = oldWidth / oldHeight;

        let width = oldWidth;
        let height = oldHeight;

        if (field === 'width') {
            width = value;
            height = locked ? width / ratio : oldHeight;
        } else {
            height = value;
            width = locked ? height * ratio : oldWidth;
        }

        layer.width = width;
        layer.height = height;
        layer.x = centerX - width / 2;
        layer.y = centerY - height / 2;

        sync(layer);
        redraw();
    }

    function sync(layer) {
        if (!layer || !panelElement) return;

        if (activePanel === 'resize') {
            const width = panelElement.querySelector('[data-field="width"]');
            const height = panelElement.querySelector('[data-field="height"]');

            if (width) width.value = Math.round(layer.width);
            if (height) height.value = Math.round(layer.height);
        }

        if (activePanel === 'rotate') {
            const rotation = Number(layer.rotation) || 0;
            const slider = panelElement.querySelector('[data-field="rotation"]');
            const input = panelElement.querySelector('[data-field="rotation-value"]');

            if (slider) slider.value = Math.max(-180, Math.min(180, rotation));
            if (input) input.value = Math.round(rotation * 10) / 10;
        }
    }

    function redraw() {
        window.PhotoCookInteraction?.redrawCanvas?.();
    }

    function openResize() {
        if (getSelectedImage()) createPanel('resize');
        else close();
    }

    function openRotate() {
        if (getSelectedImage()) createPanel('rotate');
        else close();
    }

    function getActivePanel() {
        return activePanel;
    }

    return {
        openResize,
        openRotate,
        close,
        sync,
        getActivePanel
    };
})();

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('resize')?.addEventListener('click', () => {
        window.PhotoCookTransformUI.openResize();
    });

    document.getElementById('rotate')?.addEventListener('click', () => {
        window.PhotoCookTransformUI.openRotate();
    });
});
