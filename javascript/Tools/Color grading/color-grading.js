
/* PhotoCook — Color Grading | Stage 1: UI & Controls */

window.PhotoCookColorGrading = (() => {
    'use strict';

    const RANGES = {
        Shadows: {
            key: 'shadows',
            label: 'Shadows'
        },
        Midtones: {
            key: 'midtones',
            label: 'Midtones'
        },
        Highlights: {
            key: 'highlights',
            label: 'Highlights'
        }
    };

    const DEFAULT_RANGE = {
        hue: 0,
        saturation: 0,
        luminance: 0
    };

    const DEFAULT_GLOBAL = {
        balance: 0,
        saturation: 0,
        blending: 50
    };

    const RANGE_LIMITS = {
        hue: { min: 0, max: 360, step: 1 },
        saturation: { min: 0, max: 100, step: 1 },
        luminance: { min: -100, max: 100, step: 1 }
    };

    const GLOBAL_LIMITS = {
        balance: { min: -100, max: 100, step: 1 },
        saturation: { min: -100, max: 100, step: 1 },
        blending: { min: 0, max: 100, step: 1 }
    };

    function createDefaultState() {
        return {
            shadows: { ...DEFAULT_RANGE },
            midtones: { ...DEFAULT_RANGE },
            highlights: { ...DEFAULT_RANGE },
            global: { ...DEFAULT_GLOBAL }
        };
    }

    let state = createDefaultState();
    let activeRange = 'Shadows';
    let activeControl = 'range';
    let panel = null;
    let targetLayer = null;
    let initialized = false;
    let onChangeCallback = null;

    let cachedRegionLayer = null;
    let cachedRegionRevision = null;
    let cachedRegionRecord = null;

    const PREVIEW_INTERVAL = 1000 / 30; // Target 30 FPS

    let pendingPreviewFrame = null;
    let lastPreviewTime = 0;
    let wheelPointer = null;

    let gradingHistoryActive = false;

    function beginGradingHistory(label) {
        if (gradingHistoryActive) return;

        const history = window.PhotoCookHistory;

        if (!history?.beginTransaction) return;

        history.beginTransaction(label);
        gradingHistoryActive = true;
    }

    function commitGradingHistory() {
        if (!gradingHistoryActive) return;

        gradingHistoryActive = false;

        window.PhotoCookHistory?.commitTransaction();
    }

    function runGradingHistory(label, callback) {
        const history = window.PhotoCookHistory;

        if (history?.run) {
            return history.run(label, callback);
        }

        return callback();
    }


    function init(buttonId = 'grading', onChange = null) {
        if (initialized) return;

        const button = document.getElementById(buttonId);

        if (!button) {
            console.warn(
                'PhotoCook Color Grading: Toolbar button not found.'
            );
            return;
        }

        onChangeCallback =
            typeof onChange === 'function' ? onChange : null;

        button.addEventListener('click', () => {
            if (panel) close();
            else open();
        });

        window.addEventListener(
            'photocook:selection:changed',
            handleSelectionChanged
        );


        window.addEventListener(
            'photocook:selection:activeareachanged',
            event => {
                if (!targetLayer) return;
                if (event.detail?.layer !== targetLayer) return;

                cachedRegionLayer = null;
                cachedRegionRevision = null;
                cachedRegionRecord = null;

                window.PhotoCookColorGradingProcessor?.invalidate(
                    targetLayer
                );

                if (panel) {
                    const record = getActiveRegionRecord();

                    state = normalizeState(
                        record?.grading,
                        targetLayer.colorGrading
                    );

                    updateInterface();
                }

                window.PhotoCookInteraction?.redrawCanvas();
            }
        );


        window.addEventListener(
            'photocook:selection:areadeleting',
            handleDeletedSelectionArea
        );

        registerSelectionStateTool();

        initialized = true;
    }
    
    function createPanel() {
        const element = document.createElement('div');

        element.id = 'color-grading-sub-toolbar';

        element.innerHTML = `
            <div class="grading-header">
                <div class="grading-heading">
                    <span class="grading-title">COLOR GRADING</span>
                    <span class="grading-subtitle">
                        Control the color of your image
                    </span>
                </div>

                <button
                    class="grading-close-btn"
                    type="button"
                    aria-label="Close Color Grading"
                >×</button>
            </div>

            <div class="grading-navigation">
                <div class="grading-range-tabs" role="tablist">

                    <button
                        type="button"
                        class="grading-range-tab active"
                        data-range="Shadows"
                        aria-selected="true"
                    >
                        Shadows
                    </button>

                    <button
                        type="button"
                        class="grading-range-tab"
                        data-range="Midtones"
                        aria-selected="false"
                    >
                        Midtones
                    </button>

                    <button
                        type="button"
                        class="grading-range-tab"
                        data-range="Highlights"
                        aria-selected="false"
                    >
                        Highlights
                    </button>

                    <button
                        type="button"
                        class="grading-range-tab"
                        data-range="Global"
                        aria-selected="false"
                    >
                        Global
                    </button>

                </div>
            </div>

            <div class="grading-range-content">

                <div class="grading-wheel-grid">

                    ${Object.entries(RANGES).map(([name, config]) => `
                        <div
                            class="grading-wheel-card"
                            data-wheel-range="${name}"
                        >
                            <div class="grading-wheel-heading">
                                <span>${config.label}</span>
                            </div>

                            <div
                                class="grading-wheel"
                                data-wheel="${config.key}"
                                role="slider"
                                tabindex="0"
                                aria-label="${config.label} color wheel"
                                aria-valuemin="0"
                                aria-valuemax="360"
                                aria-valuenow="0"
                            >
                                <div class="grading-wheel-inner">
                                    <div class="grading-wheel-center"></div>
                                </div>

                                <div class="grading-wheel-indicator"></div>
                            </div>

                            <div class="grading-wheel-values">
                                <span class="grading-wheel-hue">H: 0°</span>
                                <span class="grading-wheel-sat">S: 0%</span>
                            </div>
                        </div>
                    `).join('')}

                </div>

                <div class="grading-active-controls">

                    <div class="grading-controls-heading">
                        <span class="grading-controls-title">
                            SHADOWS
                        </span>

                        <button
                            class="grading-reset-range"
                            type="button"
                        >
                            Reset
                        </button>
                    </div>

                    <div class="grading-slider-list"></div>

                </div>

            </div>

            <div class="grading-global-content" hidden>

                <div class="grading-controls-heading">
                    <span class="grading-controls-title">
                        GLOBAL ADJUSTMENTS
                    </span>

                    <button
                        class="grading-reset-global"
                        type="button"
                    >
                        Reset
                    </button>
                </div>

                <div class="grading-slider-list grading-global-sliders"></div>

            </div>

            <div class="grading-footer">

                <button
                    class="grading-reset-all"
                    type="button"
                >
                    ↺ Reset All
                </button>

                <button
                    class="grading-done-btn"
                    type="button"
                >
                    Done
                </button>

            </div>
        `;

        document.body.appendChild(element);

        panel = element;

        bindPanelEvents();
        renderControls();
        updateInterface();

        return element;
    }

    // --------------------------------------------------
    // EVENT BINDING
    // --------------------------------------------------

    function bindPanelEvents() {
        if (!panel) return;

        panel.querySelector('.grading-close-btn')
            .addEventListener('click', close);

        panel.querySelector('.grading-done-btn')
            .addEventListener('click', close);

        panel.querySelector('.grading-reset-range')
            .addEventListener('click', resetActiveRange);

        panel.querySelector('.grading-reset-global')
            .addEventListener('click', resetGlobal);

        panel.querySelector('.grading-reset-all')
            .addEventListener('click', resetAll);

        panel.querySelectorAll('.grading-range-tab')
            .forEach(button => {

                button.addEventListener('click', () => {
                    const range = button.dataset.range;

                    if (range === 'Global') {
                        activeControl = 'global';
                    } else {
                        activeControl = 'range';
                        activeRange = range;
                    }

                    updateInterface();
                });

            });

        panel.querySelectorAll('.grading-wheel')
            .forEach(wheel => {

                wheel.addEventListener(
                    'pointerdown',
                    handleWheelPointerDown
                );

                wheel.addEventListener(
                    'pointermove',
                    handleWheelPointerMove
                );

                wheel.addEventListener(
                    'pointerup',
                    handleWheelPointerUp
                );

                wheel.addEventListener(
                    'pointercancel',
                    handleWheelPointerUp
                );

                wheel.addEventListener(
                    'lostpointercapture',
                    handleWheelPointerUp
                );

                wheel.addEventListener('keydown', event => {
                    handleWheelKeyboard(event, wheel);
                });

            });
    }

    // --------------------------------------------------
    // COLOR WHEEL
    // --------------------------------------------------


    function getWheelCoordinates(event, wheel) {
        const key = wheel.dataset.wheel;
        const rect = wheel.getBoundingClientRect();

        // Mobile: horizontal hue bar.
        if (window.matchMedia('(max-width: 600px)').matches) {
            const position = Math.max(
                0,
                Math.min(1, (event.clientX - rect.left) / rect.width)
            );

            return {
                hue: Math.round(position * 360) % 360,
                saturation: state[key].saturation
            };
        }

        // Desktop: original color wheel.
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        const dx = event.clientX - centerX;
        const dy = event.clientY - centerY;

        const radius = Math.min(rect.width, rect.height) / 2;
        const distance = Math.sqrt(dx * dx + dy * dy);

        let hue = Math.atan2(-dy, dx) * (180 / Math.PI);

        if (hue < 0) hue += 360;

        const saturation = Math.min(
            100,
            (distance / radius) * 100
        );

        return {
            hue: Math.round(hue),
            saturation: Math.round(saturation)
        };
    }


    function handleWheelPointerDown(event) {
        if (event.button !== undefined && event.button !== 0) {
            return;
        }

        beginGradingHistory('Color Grading - Color Wheel');

        const wheel = event.currentTarget;

        

        wheelPointer = {
            id: event.pointerId,
            wheel
        };

        wheel.setPointerCapture(event.pointerId);

        updateFromWheel(event, wheel);
    }

    function handleWheelPointerMove(event) {
        if (!wheelPointer) return;

        if (event.pointerId !== wheelPointer.id) return;

        updateFromWheel(event, wheelPointer.wheel);
    }

    function handleWheelPointerUp(event) {
        if (!wheelPointer) return;

        if (
            event.pointerId !== undefined &&
            event.pointerId !== wheelPointer.id
        ) {
            return;
        }

        wheelPointer = null;

        finishInteraction();
        commitGradingHistory();
    }

    function updateFromWheel(event, wheel) {
        const key = wheel.dataset.wheel;

        const coordinates = getWheelCoordinates(
            event,
            wheel
        );

        const range = getRangeByKey(key);

        if (!range) return;

        state[key].hue = coordinates.hue;
        state[key].saturation = coordinates.saturation;

        activeRange = range;
        activeControl = 'range';

        updateInterface();
        notifyChange();
    }

    function getRangeByKey(key) {
        return Object.keys(RANGES).find(name => {
            return RANGES[name].key === key;
        }) || null;
    }

    function handleWheelKeyboard(event, wheel) {
        const key = wheel.dataset.wheel;
        const range = getRangeByKey(key);

        if (!range) return;

        const values = state[key];

        let changed = false;

        switch (event.key) {
            case 'ArrowRight':
                values.hue = (values.hue + 1) % 360;
                changed = true;
                break;

            case 'ArrowLeft':
                values.hue = (values.hue + 359) % 360;
                changed = true;
                break;

            case 'ArrowUp':
                values.saturation = Math.min(
                    100,
                    values.saturation + 1
                );
                changed = true;
                break;

            case 'ArrowDown':
                values.saturation = Math.max(
                    0,
                    values.saturation - 1
                );
                changed = true;
                break;
        }

        if (!changed) return;

        beginGradingHistory('Color Grading - Keyboard');

        event.preventDefault();

        activeRange = range;
        activeControl = 'range';

        updateInterface();
        notifyChange();
        finishInteraction();
        commitGradingHistory();
    }

    // --------------------------------------------------
    // SLIDERS
    // --------------------------------------------------

    function renderControls() {
        if (!panel) return;

        const rangeContainer = panel.querySelector(
            '.grading-active-controls .grading-slider-list'
        );

        const globalContainer = panel.querySelector(
            '.grading-global-sliders'
        );

        rangeContainer.replaceChildren();
        globalContainer.replaceChildren();

        const rangeControls = [
            {
                key: 'hue',
                label: 'Hue',
                description: 'Color direction'
            },
            {
                key: 'saturation',
                label: 'Saturation',
                description: 'Color intensity'
            },
            {
                key: 'luminance',
                label: 'Luminance',
                description: 'Lightness'
            }
        ];

        rangeControls.forEach(config => {
            rangeContainer.appendChild(
                createSlider(config, 'range')
            );
        });

        const globalControls = [
            {
                key: 'balance',
                label: 'Balance',
                description: 'Tonal balance'
            },
            {
                key: 'saturation',
                label: 'Global Saturation',
                description: 'Overall color intensity'
            },
            {
                key: 'blending',
                label: 'Blending',
                description: 'Tonal transition'
            }
        ];

        globalControls.forEach(config => {
            globalContainer.appendChild(
                createSlider(config, 'global')
            );
        });
    }

    function createSlider(config, type) {
        const wrapper = document.createElement('div');

        wrapper.className = 'grading-slider-row';

        const limits = type === 'global'
            ? GLOBAL_LIMITS[config.key]
            : RANGE_LIMITS[config.key];

        const id = `grading-${type}-${config.key}`;

        wrapper.innerHTML = `
            <div class="grading-slider-heading">

                <label for="${id}">
                    ${config.label}
                </label>

                <output
                    class="grading-slider-output"
                    for="${id}"
                >0</output>

            </div>

            <input
                id="${id}"
                class="grading-slider"
                type="range"
                min="${limits.min}"
                max="${limits.max}"
                step="${limits.step}"
                value="0"
                data-control-type="${type}"
                data-control-key="${config.key}"
            >

        `;

        const slider = wrapper.querySelector('input');
        const output = wrapper.querySelector('output');

        slider.addEventListener('input', () => {
            beginGradingHistory(
                `Color Grading - ${config.label}`
            );
            const value = Number(slider.value);

            if (type === 'global') {
                state.global[config.key] = value;
            } else {
                const key = RANGES[activeRange].key;

                state[key][config.key] = value;
            }

            output.textContent = formatValue(
                config.key,
                value
            );

            updateSliderProgress(slider, limits);

            updateWheelVisuals();

            notifyChange();
        });

        slider.addEventListener('change', () => {
            finishInteraction();
            commitGradingHistory();
        });

        slider.addEventListener('pointerup', () => {
            finishInteraction();
            commitGradingHistory();
        });

        slider.addEventListener('pointercancel', () => {
            finishInteraction();
            commitGradingHistory();
        });

        slider.addEventListener('blur', () => {
            finishInteraction();
            commitGradingHistory();
        });

        return wrapper;
    }

    function formatValue(key, value) {
        if (key === 'hue') return `${Math.round(value)}°`;
        if (key === 'saturation') return `${Math.round(value)}%`;
        if (key === 'luminance') return `${value > 0 ? '+' : ''}${value}`;
        if (key === 'blending') return `${Math.round(value)}%`;

        return `${value > 0 ? '+' : ''}${Math.round(value)}`;
    }

    function updateSliderProgress(slider, limits) {
        const value = Number(slider.value);

        const percent =
            ((value - limits.min) /
                (limits.max - limits.min)) * 100;

        slider.style.setProperty(
            '--grading-progress',
            `${percent}%`
        );
    }

    // --------------------------------------------------
    // INTERFACE UPDATES
    // --------------------------------------------------

    function updateInterface() {
        if (!panel) return;

        panel.querySelectorAll('.grading-range-tab')
            .forEach(button => {

                const active = activeControl === 'global'
                    ? button.dataset.range === 'Global'
                    : button.dataset.range === activeRange;

                button.classList.toggle('active', active);

                button.setAttribute(
                    'aria-selected',
                    String(active)
                );
            });

        const isGlobal = activeControl === 'global';

        panel.querySelector('.grading-range-content')
            .hidden = isGlobal;

        panel.querySelector('.grading-global-content')
            .hidden = !isGlobal;

        const activeControls = panel.querySelector(
            '.grading-active-controls'
        );

        if (activeControls) {
            activeControls.querySelector(
                '.grading-controls-title'
            ).textContent = activeRange.toUpperCase();
        }

        panel.querySelectorAll('.grading-wheel-card')
            .forEach(card => {
                const active =
                    card.dataset.wheelRange === activeRange;

                card.classList.toggle('active', active);
            });

        updateWheelVisuals();
        updateSliders();
    }


    function updateWheelVisuals() {
        if (!panel) return;

        const isMobile = window.matchMedia(
            '(max-width: 600px)'
        ).matches;

        Object.entries(RANGES).forEach(([name, config]) => {
            const values = state[config.key];

            const card = panel.querySelector(
                `[data-wheel-range="${name}"]`
            );

            if (!card) return;

            const wheel = card.querySelector('.grading-wheel');
            const indicator = card.querySelector(
                '.grading-wheel-indicator'
            );

            const hue = values.hue;
            const saturation = values.saturation;

            if (isMobile) {
                // Horizontal hue bar.
                indicator.style.left = `${(hue / 360) * 100}%`;
                indicator.style.top = '50%';
            } else {
                // Original desktop wheel.
                const angle = hue * Math.PI / 180;
                const radius = saturation * 0.42;

                const x = Math.cos(angle) * radius;
                const y = -Math.sin(angle) * radius;

                indicator.style.left = `${50 + x}%`;
                indicator.style.top = `${50 + y}%`;
            }

            wheel.setAttribute('aria-valuenow', String(hue));

            card.querySelector(
                '.grading-wheel-hue'
            ).textContent = `H: ${hue}°`;

            card.querySelector(
                '.grading-wheel-sat'
            ).textContent = `S: ${saturation}%`;
        });
    }


    function updateSliders() {
        if (!panel) return;

        panel.querySelectorAll('.grading-slider')
            .forEach(slider => {

                const type = slider.dataset.controlType;
                const key = slider.dataset.controlKey;

                if (
                    type === 'range' &&
                    activeControl !== 'range'
                ) {
                    return;
                }

                const values = type === 'global'
                    ? state.global
                    : state[RANGES[activeRange].key];

                const value = values[key];

                const limits = type === 'global'
                    ? GLOBAL_LIMITS[key]
                    : RANGE_LIMITS[key];

                slider.value = value;

                slider.parentElement.querySelector(
                    '.grading-slider-output'
                ).textContent = formatValue(key, value);

                updateSliderProgress(slider, limits);
            });
    }

    function getActiveRegionRecord(create = false) {
        if (
            !targetLayer ||
            !window.PhotoCookSelectionInteraction?.active
        ) {
            return null;
        }

        const engine = window.PhotoCookSelectionEngine;

        if (!engine?.getSelectionInfo) return null;

        const info = engine.getSelectionInfo(targetLayer);

        if (!info?.mask || !info.width || !info.height) {
            return null;
        }

        // If a connected area is active, use only that area.
        // Otherwise, use the complete selection.
        const activeArea = engine.getActiveArea?.(targetLayer);

        const mask = activeArea
            ? engine.getActiveAreaMask?.(targetLayer)
            : info.mask;

        if (
            !mask ||
            mask.length !== info.width * info.height
        ) {
            return null;
        }

        const revision = info.revision ??
            engine.getRevision?.(targetLayer);

        if (
            cachedRegionLayer === targetLayer &&
            cachedRegionRevision === revision &&
            (cachedRegionRecord || !create)
        ) {
            return cachedRegionRecord;
        }

        const record = getRegionRecord(
            targetLayer,
            mask,
            create
        );

        cachedRegionLayer = targetLayer;
        cachedRegionRevision = revision;
        cachedRegionRecord = record;

        return record;
    }


    function getRegionRecord(layer, mask, create = false) {
        if (!layer || !mask) return null;

        if (!Array.isArray(layer.regionColorGrading)) {
            layer.regionColorGrading = [];
        }

        let record = layer.regionColorGrading.find(item => {
            if (!item?.mask || item.mask.length !== mask.length) {
                return false;
            }

            for (let i = 0; i < mask.length; i++) {
                if (item.mask[i] !== mask[i]) return false;
            }

            return true;
        });

        if (!record && create) {
            record = {
                mask: new Uint8Array(mask),
                grading: createDefaultState()
            };

            layer.regionColorGrading.push(record);
        }

        return record || null;
    }

    function handleDeletedSelectionArea(event) {
        const detail = event.detail;
        const layer = detail?.layer;
        const deletedMask = detail?.mask;

        if (
            !layer ||
            !deletedMask ||
            !Array.isArray(layer.regionColorGrading)
        ) {
            return;
        }

        let changed = false;

        for (
            let i = layer.regionColorGrading.length - 1;
            i >= 0;
            i--
        ) {
            const record = layer.regionColorGrading[i];

            if (
                !record?.mask ||
                record.mask.length !== deletedMask.length
            ) {
                continue;
            }

            const remainingMask = new Uint8Array(record.mask);
            let remainingPixels = 0;
            let removedPixels = false;

            for (let p = 0; p < remainingMask.length; p++) {
                if (
                    deletedMask[p] > 0 &&
                    remainingMask[p] > 0
                ) {
                    remainingMask[p] = 0;
                    removedPixels = true;
                }

                if (remainingMask[p] > 0) {
                    remainingPixels++;
                }
            }

            if (!removedPixels) continue;

            changed = true;

            if (remainingPixels === 0) {
                layer.regionColorGrading.splice(i, 1);
            } else {
                record.mask = remainingMask;
            }
        }

        if (!changed) return;

        if (cachedRegionLayer === layer) {
            cachedRegionLayer = null;
            cachedRegionRevision = null;
            cachedRegionRecord = null;
        }

        window.PhotoCookColorGradingProcessor?.invalidate(layer);

        if (targetLayer === layer && panel) {
            const record = getActiveRegionRecord();

            state = normalizeState(
                record?.grading,
                layer.colorGrading
            );

            updateInterface();
        }

        window.PhotoCookInteraction?.redrawCanvas();
    }

    function registerSelectionStateTool() {
        const engine = window.PhotoCookSelectionEngine;

        if (!engine?.registerStateTool) {
            console.warn(
                'PhotoCook Color Grading: Selection state manager unavailable.'
            );

            return;
        }

        engine.registerStateTool('grading', {
            swap(layer, selectionInfo) {
                if (
                    !layer ||
                    !selectionInfo?.mask ||
                    !layer.img ||
                    layer.type === 'text'
                ) {
                    return false;
                }

                const record = getRegionRecord(
                    layer,
                    selectionInfo.mask,
                    false
                );

                if (!record) return true;

                const globalState = normalizeState(
                    layer.colorGrading
                );

                const regionalState = normalizeState(
                    record.grading,
                    globalState
                );

                layer.colorGrading = regionalState;
                record.grading = globalState;

                window.PhotoCookColorGradingProcessor?.invalidate(
                    layer
                );

                return true;
            }
        });
    }

    function normalizeState(source, fallback = null) {
        const defaults = fallback
            ? normalizeState(fallback)
            : createDefaultState();

        const result = createDefaultState();

        Object.keys(RANGES).forEach(name => {
            const key = RANGES[name].key;

            result[key] = {
                ...defaults[key],
                ...(source?.[key] || {})
            };
        });

        result.global = {
            ...defaults.global,
            ...(source?.global || {})
        };

        return result;
    }


    function handleSelectionChanged(event) {
        if (!targetLayer) return;

        if (event.detail?.layer !== targetLayer) return;

        cachedRegionLayer = null;
        cachedRegionRevision = null;
        cachedRegionRecord = null;

        window.PhotoCookColorGradingProcessor?.invalidate(
            targetLayer
        );

        if (panel) {
            const record = getActiveRegionRecord();

            state = normalizeState(
                record?.grading,
                targetLayer.colorGrading
            );

            updateInterface();
            notifyChange();
        } else {
            window.PhotoCookInteraction?.redrawCanvas();
        }
    }


    // --------------------------------------------------
    // SAVING STATE
    // --------------------------------------------------

    function saveState() {
        if (
            !targetLayer ||
            !targetLayer.img ||
            targetLayer.type === 'text'
        ) {
            return;
        }

        const record = getActiveRegionRecord(true);

        if (record) {
            record.grading = normalizeState(state);
        } else {
            targetLayer.colorGrading = normalizeState(state);
        }
    }

    function resetActiveRange() {
        if (activeControl !== 'range') return;

        runGradingHistory('Reset Grading Range', () => {
            const key = RANGES[activeRange].key;

            state[key] = { ...DEFAULT_RANGE };

            saveState();

            updateInterface();
            notifyChange();
            finishInteraction();
        });
    }

    function resetGlobal() {
        runGradingHistory('Reset Global Grading', () => {
            state.global = { ...DEFAULT_GLOBAL };

            saveState();

            updateInterface();
            notifyChange();
            finishInteraction();
        });
    }

    function resetAll() {
        runGradingHistory('Reset All Color Grading', () => {
            state = createDefaultState();

            saveState();

            updateInterface();
            notifyChange();
            finishInteraction();
        });
    }
    
    function schedulePreviewRedraw() {
        if (pendingPreviewFrame !== null) return;

        pendingPreviewFrame = requestAnimationFrame(function previewFrame() {
            const now = performance.now();
            const elapsed = now - lastPreviewTime;

            if (elapsed < PREVIEW_INTERVAL) {
                pendingPreviewFrame = requestAnimationFrame(previewFrame);
                return;
            }

            pendingPreviewFrame = null;
            lastPreviewTime = now;

            window.PhotoCookInteraction?.redrawCanvas();
        });
    }

    function notifyChange() {
        saveState();

        if (targetLayer) {
            window.PhotoCookColorGradingProcessor?.invalidate(
                targetLayer
            );
        }

        if (onChangeCallback) {
            onChangeCallback(getValues());
        }

        schedulePreviewRedraw();
    }

    function finishInteraction() {
        if (pendingPreviewFrame !== null) {
            cancelAnimationFrame(pendingPreviewFrame);
            pendingPreviewFrame = null;
        }

        if (!targetLayer) return;

        window.PhotoCookColorGradingProcessor?.setPreviewMode(
            targetLayer,
            false
        );

        // Always render the final value immediately.
        lastPreviewTime = performance.now();

        window.PhotoCookInteraction?.redrawCanvas();
    }

    // --------------------------------------------------
    // OPEN & CLOSE
    // --------------------------------------------------

    function open() {
        if (panel) return;

        const manager = window.PhotoCookLayerManager;
        const layer = manager?.getSelectedLayer();

        if (!layer || !layer.img || layer.type === 'text') {
            console.warn(
                'PhotoCook Color Grading: Select an image layer first.'
            );

            return;
        }

        targetLayer = layer;

        cachedRegionLayer = null;
        cachedRegionRevision = null;
        cachedRegionRecord = null;

        const regionRecord = getActiveRegionRecord();

        state = normalizeState(
            regionRecord?.grading,
            layer.colorGrading
        );

        if (window.PhotoCookCrop?.close) {
            window.PhotoCookCrop.close();
        }

        if (window.PhotoCookText?.close) {
            window.PhotoCookText.close();
        }

        if (window.PhotoCookAdjust?.close) {
            window.PhotoCookAdjust.close();
        }

        if (window.PhotoCookFilter?.close) {
            window.PhotoCookFilter.close();
        }

        createPanel();

        window.PhotoCookToolState?.open('grading');

        document.getElementById('grading')
            ?.classList.add('active');
    }

    function close() {
        if (!panel) return;

        finishInteraction();

        panel.remove();
        panel = null;

        targetLayer = null;

        cachedRegionLayer = null;
        cachedRegionRevision = null;
        cachedRegionRecord = null;

        wheelPointer = null;

        if (
            window.PhotoCookToolState?.activeTool === 'grading'
        ) {
            window.PhotoCookToolState.close();
        }

        document.getElementById('grading')
            ?.classList.remove('active');

        window.PhotoCookInteraction?.redrawCanvas();
    }

    function getValues() {
        return normalizeState(state);
    }

    function setValues(newValues = {}) {
        state = normalizeState(newValues, state);

        saveState();

        updateInterface();
        notifyChange();
    }

    function isOpen() {
        return Boolean(panel);
    }

    return {
        init,
        open,
        close,
        isOpen,
        getValues,
        setValues,
        resetActiveRange,
        resetGlobal,
        resetAll
    };

})();
