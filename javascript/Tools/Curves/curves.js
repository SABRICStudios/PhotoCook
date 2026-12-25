
/* FriedPhoto — Curves Tool */
window.PhotoCookCurves = (() => {
    'use strict';

    let panel = null;
    let activeChannel = 'RGB';
    let activeLayer = null;
    let points = [];
    let selectedIndex = 1;
    let draggingIndex = null;

    let curvesHistoryActive = false;

    function beginCurvesHistory(label) {
        if (curvesHistoryActive) return;

        const history = window.PhotoCookHistory;

        if (!history?.beginTransaction) return;

        history.beginTransaction(label);
        curvesHistoryActive = true;
    }

    function commitCurvesHistory() {
        if (!curvesHistoryActive) return;

        curvesHistoryActive = false;

        window.PhotoCookHistory?.commitTransaction();
    }

    function runCurvesHistory(label, callback) {
        const history = window.PhotoCookHistory;

        if (history?.run) {
            return history.run(label, callback);
        }

        return callback();
    }

    let selectionChangeListenerRegistered = false;

    const channels = ['RGB', 'Red', 'Green', 'Blue'];

    const channelColors = {
        RGB: '#facc15',
        Red: '#ef4444',
        Green: '#22c55e',
        Blue: '#3b82f6'
    };

    const identityCurve = [
        { x: 0, y: 0 },
        { x: 255, y: 255 }
    ];

    function getSelectedLayer() {
        const layer = window.PhotoCookLayerManager?.getSelectedLayer?.();

        if (!layer || layer.type === 'text' || !layer.img) {
            return null;
        }

        return layer;
    }

    function redrawImage() {
        if (window.PhotoCookInteraction?.redrawCanvas) {
            window.PhotoCookInteraction.redrawCanvas();
        } else {
            window.PhotoCookEngine?.render?.();
        }
    }

    function getActiveSelectionMask(layer = activeLayer) {
        if (!layer) return null;

        if (!window.PhotoCookSelectionInteraction?.active) {
            return null;
        }

        const engine = window.PhotoCookSelectionEngine;

        // If a connected area is active, edit only that area.
        if (engine?.getActiveArea?.(layer) != null) {
            return engine.getActiveAreaMask?.(layer) || null;
        }

        // Otherwise, edit the complete selection.
        return engine?.getAdjustmentMask?.(layer) || null;
    }

    function getCurrentRegionCurves(create = false) {
        if (!activeLayer) return null;

        const mask = getActiveSelectionMask();

        if (!mask) return null;

        return window.PhotoCookCurvesProcessor
            ?.getRegionCurves?.(activeLayer, mask, create) || null;
    }

    function loadChannel() {
        if (!activeLayer) return;

        const regionCurves = getCurrentRegionCurves(false);

        const curves = regionCurves ||
            window.PhotoCookCurvesProcessor?.getCurves?.(activeLayer);

        points = (curves?.[activeChannel] || identityCurve).map(point => ({
            x: point.x,
            y: point.y
        }));

        selectedIndex = Math.min(1, points.length - 1);

        drawGraph();
    }

    function saveCurve() {
        if (!activeLayer) return;

        const mask = getActiveSelectionMask();

        if (mask) {
            window.PhotoCookCurvesProcessor?.setRegionCurve?.(
                activeLayer,
                mask,
                activeChannel,
                points
            );
        } else {
            window.PhotoCookCurvesProcessor?.setCurve?.(
                activeLayer,
                activeChannel,
                points
            );
        }

        redrawImage();
    }

    function resetCurrentChannel() {
        if (!activeLayer) return;

        runCurvesHistory('Reset Curves Channel', () => {
            points = identityCurve.map(point => ({ ...point }));
            selectedIndex = 1;

            saveCurve();
            drawGraph();
        });
    }

    function getSelectionMaskFromInfo(selectionInfo, layer) {
        if (selectionInfo?.mask) {
            return selectionInfo.mask;
        }

        return window.PhotoCookSelectionEngine
            ?.getAdjustmentMask?.(layer) || null;
    }

    function handleSelectionChanged(event) {
        if (!panel || !panel.classList.contains('active')) return;
        if (!activeLayer) return;

        const changedLayer = event?.detail?.layer;

        if (changedLayer && changedLayer !== activeLayer) {
            return;
        }

        loadChannel();
        redrawImage();
    }

    function registerSelectionEvents() {
        if (selectionChangeListenerRegistered) return;

        document.addEventListener(
            'photocook:selection:changed',
            handleSelectionChanged
        );

        document.addEventListener(
            'photocook:selection:activeareachanged',
            handleSelectionChanged
        );

        selectionChangeListenerRegistered = true;
    }

    function createPanel() {
        if (panel) return panel;

        panel = document.createElement('div');
        panel.id = 'curves-sub-toolbar';

        panel.innerHTML = `
            <div class="curves-header">
                <div>
                    <div class="curves-title">Curves</div>
                    <div class="curves-subtitle">
                        Fine-tune brightness, contrast and tones
                    </div>
                </div>

                <button type="button" class="curves-close-btn" aria-label="Close">
                    &times;
                </button>
            </div>

            <div class="curves-channel-selector">
                ${channels.map(channel => `
                    <button
                        type="button"
                        class="curves-channel-btn ${channel === activeChannel ? 'active' : ''}"
                        data-channel="${channel}">
                        ${channel}
                    </button>
                `).join('')}
            </div>

            <div class="curves-content">

                <div class="curves-graph-heading">
                    <span>Adjust curve</span>
                    <span>Click graph to add points</span>
                </div>

                <div class="curves-graph-wrapper">
                    <svg
                        class="curves-graph-svg"
                        viewBox="0 0 255 255"
                        preserveAspectRatio="none">

                        <g class="curves-grid">
                            <path d="
                                M 0 63.75 H 255
                                M 0 127.5 H 255
                                M 0 191.25 H 255
                                M 63.75 0 V 255
                                M 127.5 0 V 255
                                M 191.25 0 V 255
                            "/>
                        </g>

                        <line
                            class="curves-diagonal"
                            x1="0" y1="255"
                            x2="255" y2="0"/>

                        <path class="curves-line" d=""/>

                        <g class="curves-points"></g>
                    </svg>
                </div>

                <div class="curves-axis-labels">
                    <span>Shadows</span>
                    <span>Input</span>
                    <span>Highlights</span>
                </div>

                <div class="curves-point-info">
                    <span>Selected point</span>
                    <span class="curves-point-values"></span>
                </div>

            </div>

            <div class="curves-footer">
                <button class="curves-reset-btn" type="button">
                    Reset Curve
                </button>

                <button class="curves-remove-btn" type="button">
                    Remove Point
                </button>
            </div>
        `;

        document.body.appendChild(panel);
        attachEvents();

        return panel;
    }

    function drawGraph() {
        if (!panel) return;

        const line = panel.querySelector('.curves-line');
        const pointGroup = panel.querySelector('.curves-points');

        const path = [...points]
            .sort((a, b) => a.x - b.x)
            .map((point, index) => {
                return `${index === 0 ? 'M' : 'L'} ${point.x} ${255 - point.y}`;
            })
            .join(' ');

        line.setAttribute('d', path);

        pointGroup.innerHTML = points.map((point, index) => `
            <circle
                class="curves-control-point ${index === selectedIndex ? 'selected' : ''}"
                data-point-index="${index}"
                cx="${point.x}"
                cy="${255 - point.y}"
                r="${index === selectedIndex ? 6 : 5}"/>
        `).join('');

        const curveColor = channelColors[activeChannel] || '#facc15';

        line.style.stroke = curveColor;

        panel.querySelectorAll('.curves-control-point').forEach(point => {
            point.style.fill = curveColor;
        });

        const selected = points[selectedIndex];

        const values = panel.querySelector('.curves-point-values');

        if (selected && values) {
            values.textContent =
                `Input: ${Math.round(selected.x)} · Output: ${Math.round(selected.y)}`;
        }
    }

    function getGraphPosition(event) {
        const svg = panel.querySelector('.curves-graph-svg');
        const rect = svg.getBoundingClientRect();

        return {
            x: Math.max(0, Math.min(
                255,
                (event.clientX - rect.left) / rect.width * 255
            )),
            y: Math.max(0, Math.min(
                255,
                255 - (event.clientY - rect.top) / rect.height * 255
            ))
        };
    }

    function selectChannel(channel) {
        if (!channels.includes(channel)) return;

        activeChannel = channel;

        panel.querySelectorAll('.curves-channel-btn').forEach(button => {
            button.classList.toggle(
                'active',
                button.dataset.channel === channel
            );
        });

        loadChannel();
    }

    function attachEvents() {
        panel.addEventListener('click', event => {
            const channelButton = event.target.closest('.curves-channel-btn');

            if (channelButton) {
                selectChannel(channelButton.dataset.channel);
                return;
            }

            if (event.target.closest('.curves-close-btn')) {
                close();
                return;
            }

            if (event.target.closest('.curves-reset-btn')) {
                resetCurrentChannel();
                return;
            }

            if (event.target.closest('.curves-remove-btn')) {
                if (
                    selectedIndex <= 0 ||
                    selectedIndex >= points.length - 1
                ) {
                    return;
                }

                runCurvesHistory('Remove Curves Point', () => {
                    points.splice(selectedIndex, 1);

                    selectedIndex = Math.max(
                        0,
                        Math.min(selectedIndex - 1, points.length - 1)
                    );

                    saveCurve();
                    drawGraph();
                });
            }
        });

        panel.addEventListener('pointerdown', event => {
            const svg = event.target.closest('.curves-graph-svg');
            if (!svg) return;

            const point = event.target.closest('.curves-control-point');

            if (point) {
                draggingIndex = Number(point.dataset.pointIndex);
                selectedIndex = draggingIndex;

                beginCurvesHistory('Move Curves Point');
            } else  {
                if (points.length >= 8) return;

                const position = getGraphPosition(event);

                if (position.x <= 1 || position.x >= 254) return;

                const sorted = [...points].sort((a, b) => a.x - b.x);

                const previous = sorted.findLast(p => p.x < position.x);
                const next = sorted.find(p => p.x > position.x);

                if (!previous || !next) return;

                if (
                    position.x - previous.x < 2 ||
                    next.x - position.x < 2
                ) {
                    return;
                }

                const newPoint = {
                    x: position.x,
                    y: position.y
                };

                beginCurvesHistory('Add Curves Point');

                points.push(newPoint);
                points.sort((a, b) => a.x - b.x);

                selectedIndex = points.indexOf(newPoint);
                draggingIndex = selectedIndex;

                saveCurve();
            }

            drawGraph();

            panel.setPointerCapture(event.pointerId);
            event.preventDefault();
        });

        panel.addEventListener('pointermove', event => {
            if (draggingIndex === null) return;

            const position = getGraphPosition(event);

            const sorted = [...points].sort((a, b) => a.x - b.x);
            const point = points[draggingIndex];

            if (!point) return;

            const sortedIndex = sorted.indexOf(point);

            if (sortedIndex === 0) {
                point.x = 0;
            } else if (sortedIndex === sorted.length - 1) {
                point.x = 255;
            } else {
                const previous = sorted[sortedIndex - 1];
                const next = sorted[sortedIndex + 1];

                point.x = Math.max(
                    previous.x + 1,
                    Math.min(next.x - 1, position.x)
                );
            }

            point.y = position.y;

            saveCurve();
            drawGraph();
        });

        const stopDragging = () => {
            if (draggingIndex === null) return;

            draggingIndex = null;

            commitCurvesHistory();
        };

        panel.addEventListener('pointerup', stopDragging);
        panel.addEventListener('pointercancel', stopDragging);
        panel.addEventListener('lostpointercapture', stopDragging);
    }

    function open() {
        activeLayer = getSelectedLayer();

        if (!activeLayer) {
            alert('Please select an image layer before opening Curves.');
            return;
        }

        registerSelectionEvents();

        createPanel();
        loadChannel();

        panel.classList.add('active');
    }

    function close() {
        if (!panel) return;

        draggingIndex = null;
        panel.classList.remove('active');

        redrawImage();
    }

    function init() {
        const button = document.getElementById('curves');

        if (button && button.dataset.curvesReady !== 'true') {
            button.dataset.curvesReady = 'true';
            button.addEventListener('click', open);
        }

        registerSelectionEvents();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    return {
        init,
        open,
        close
    };
})();
