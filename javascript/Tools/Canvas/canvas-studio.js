
/* PhotoCook — Canvas Studio */
window.PhotoCookCanvas = (() => {
    'use strict';

    let panel = null;
    let initialized = false;
    let activeView = 'home';
    let selectedPresetSection = 0;

    let recentColors = ['#ffffff', '#000000', '#808080'];

    const presets = [
        '#ffffff', '#000000', '#f3f4f6', '#d1d5db',
        '#ef4444', '#f97316', '#eab308', '#22c55e',
        '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'
    ];

    const getCanvasLayer = () =>
        window.PhotoCookLayerManager?.getLayers?.()
            ?.find(layer => layer.isCanvas);

    function refreshCanvas() {
        window.PhotoCookInteraction?.redrawCanvas?.();
        window.PhotoCookLayers?.refresh?.();
    }

    function beginCanvasHistory(label) {
        window.PhotoCookHistory?.beginTransaction?.(label);
    }

    function commitCanvasHistory() {
        window.PhotoCookHistory?.commitTransaction?.();
    }

    function runCanvasHistory(label, callback) {
        const history = window.PhotoCookHistory;

        if (history?.run) {
            return history.run(label, callback);
        }

        return callback();
    }

    function getConfig() {
        const layer = getCanvasLayer();

        if (!layer) return null;

        if (!layer.backgroundConfig) {
            layer.backgroundConfig = {
                type: 'solid',
                color: layer.background || '#ffffff',
                opacity: 100
            };
        }

        if (layer.backgroundConfig.opacity === undefined) {
            layer.backgroundConfig.opacity = 100;
        }

        return layer.backgroundConfig;
    }

    function updateBackground(config) {
        const layer = getCanvasLayer();
        if (!layer || !config) return;

        const previousConfig = layer.backgroundConfig || {};

        config = {
            ...config,
            opacity: config.opacity ?? previousConfig.opacity ?? 100
        };

        if (config.type === 'solid') {
            layer.background = config.color || '#ffffff';
        }

        layer.backgroundConfig = config;

        refreshCanvas();
        updateBackgroundInfo();
    }

    function addRecentColor(color) {
        recentColors = [
            color,
            ...recentColors.filter(item => item !== color)
        ].slice(0, 8);
    }

    function close() {
        if (!panel) return false;

        panel.classList.remove('is-minimized');

        panel.style.position = '';
        panel.style.transform = '';
        panel.style.margin = '';
        panel.style.left = '';
        panel.style.top = '';

        const minimizeButton = panel.querySelector('#pc-canvas-minimize');

        minimizeButton.textContent = '−';
        minimizeButton.title = 'Minimize Canvas Studio';
        minimizeButton.setAttribute('aria-label', 'Minimize Canvas Studio');

        panel.classList.remove('open');
        panel.querySelectorAll('.pc-canvas-view').forEach(view => {
            view.classList.remove('active');
        });

        const toggle = document.getElementById('canvas-toggle');

        if (toggle) {
            toggle.classList.remove('active');
            toggle.setAttribute('aria-expanded', 'false');
        }

        activeView = 'home';
        return true;
    }

    function minimize() {
        if (!panel) return;

        const canvas = document.getElementById('canvas');
        const rect = canvas?.getBoundingClientRect();

        panel.classList.add('is-minimized');
        panel.classList.add('open');

        // Move the floating window to the document body.
        if (panel.parentElement !== document.body) {
            document.body.appendChild(panel);
        }

        panel.style.position = 'fixed';
        panel.style.transform = 'none';
        panel.style.margin = '0';
        panel.style.left = `${Math.max(8, (rect?.right || window.innerWidth) - 190)}px`;
        panel.style.top = `${Math.max(8, (rect?.top || 100) + 12)}px`;

        const minimizeButton = panel.querySelector('#pc-canvas-minimize');

        minimizeButton.textContent = '+';
        minimizeButton.title = 'Restore Canvas Studio';
        minimizeButton.setAttribute('aria-label', 'Restore Canvas Studio');

        const toggle = document.getElementById('canvas-toggle');

        if (toggle) {
            toggle.classList.remove('active');
            toggle.setAttribute('aria-expanded', 'false');
        }
    }

    function restore() {
        if (!panel) return;

        panel.classList.remove('is-minimized');

        panel.style.position = '';
        panel.style.transform = '';
        panel.style.margin = '';
        panel.style.left = '';
        panel.style.top = '';

        const minimizeButton = panel.querySelector('#pc-canvas-minimize');

        minimizeButton.textContent = '−';
        minimizeButton.title = 'Minimize Canvas Studio';
        minimizeButton.setAttribute('aria-label', 'Minimize Canvas Studio');

        panel.classList.add('open');

        const toggle = document.getElementById('canvas-toggle');

        if (toggle) {
            toggle.classList.add('active');
            toggle.setAttribute('aria-expanded', 'true');
        }
    }

    function open() {
        if (!panel) return;

        window.PhotoCookLayers?.close?.();

        panel.classList.add('open');

        const toggle = document.getElementById('canvas-toggle');

        if (toggle) {
            toggle.classList.add('active');
            toggle.setAttribute('aria-expanded', 'true');
        }

        showView(activeView);
        updateBackgroundInfo();
    }

    function toggle() {
        if (panel?.classList.contains('is-minimized')) {
            restore();
        } else if (panel?.classList.contains('open')) {
            close();
        } else {
            open();
        }
    }


    function showView(view) {
        if (!panel) return false;

        activeView = view;

        panel.querySelectorAll('.pc-canvas-view').forEach(element => {
            element.classList.toggle(
                'active',
                element.dataset.view === view
            );
        });

        const title = panel.querySelector('#pc-canvas-title');
        const subtitle = panel.querySelector('#pc-canvas-subtitle');
        const back = panel.querySelector('#pc-canvas-back');

        const titles = {
            home: ['Canvas', 'Customize your background'],
            solid: ['Solid Colors', 'Choose a background color'],
            gradient: ['Gradients', 'Customize your gradient'],
            divided: ['Canvas Divide', 'Choose a preset layout'],
            image: ['Replace Canvas', 'Use an image as your background'],
        };

        title.textContent = titles[view][0];
        subtitle.textContent = titles[view][1];

        back.hidden = view === 'home';

        if (view === 'divided') {
            const presetConfig = getPresetConfig();
            const editor = panel.querySelector('#pc-preset-editor');

            if (presetConfig) {
                selectedPresetSection = Math.min(
                    selectedPresetSection,
                    presetConfig.sections.length - 1
                );

                if (editor) editor.hidden = false;

                renderPresetSectionEditor();

                panel.querySelectorAll('[data-preset]').forEach(button => {
                    button.classList.toggle(
                        'active',
                        button.dataset.preset === presetConfig.layout
                    );
                });
            } else if (editor) {
                editor.hidden = true;
            }
        }

        return true;
    }


    function createPanel() {
        if (panel) return panel;

        panel = document.createElement('section');
        panel.id = 'pc-canvas-panel';
        panel.className = 'pc-canvas-panel';

        panel.innerHTML = `
            <div class="pc-canvas-header">
                <button type="button" id="pc-canvas-back"
                    class="pc-canvas-back" hidden
                    aria-label="Back">←</button>

                <div class="pc-canvas-heading">
                    <h3 id="pc-canvas-title">Canvas</h3>
                    <p id="pc-canvas-subtitle">Customize your background</p>
                </div>

                <div class="pc-canvas-window-controls">
                    <button type="button" id="pc-canvas-minimize"
                        class="pc-canvas-minimize"
                        title="Minimize Canvas Studio"
                        aria-label="Minimize Canvas Studio">−</button>

                    <button type="button" id="pc-canvas-close"
                        class="pc-canvas-close"
                        title="Close Canvas Studio"
                        aria-label="Close Canvas Studio">×</button>
                </div>
            </div>

            <div class="pc-canvas-size">
                <span id="pc-canvas-dimensions">Canvas</span>
            </div>

            <!-- HOME -->
            <div class="pc-canvas-view active" data-view="home">
                <div class="pc-canvas-options">
                    <button class="pc-canvas-option" data-open="solid">
                        <span class="pc-canvas-preview solid-preview"></span>
                        <span>Solid Colors</span>
                    </button>

                    <button class="pc-canvas-option" data-open="gradient">
                        <span class="pc-canvas-preview gradient-preview"></span>
                        <span>Gradients</span>
                    </button>

                    <button class="pc-canvas-option" data-open="divided">
                        <span class="pc-canvas-preview divided-preview"></span>
                        <span>Divided Canvas</span>
                    </button>

                    <button class="pc-canvas-option" data-open="image">
                        <span class="pc-canvas-preview image-preview"></span>
                        <span>Replace Canvas</span>
                    </button>
                </div>

                <div class="pc-canvas-current">
                    <small>Current background</small>
                    <strong id="pc-canvas-current">Solid · #ffffff</strong>
                </div>

                <button type="button" class="pc-canvas-reset"
                    id="pc-canvas-reset">Reset Background</button>
            </div>

            <!-- SOLID COLORS -->
            <div class="pc-canvas-view" data-view="solid">
                <label class="pc-canvas-label">Preset colors</label>
                <div class="pc-canvas-color-grid" id="pc-canvas-presets"></div>

                <label class="pc-canvas-label">Custom color</label>
                <div class="pc-canvas-color-input">
                    <input type="color" id="pc-canvas-color" value="#ffffff">
                    <input type="text" id="pc-canvas-hex"
                        value="#ffffff" maxlength="7"
                        placeholder="#FFFFFF">
                </div>

                <label class="pc-canvas-label">Recent colors</label>
                <div class="pc-canvas-color-grid"
                    id="pc-canvas-recents"></div>
            </div>

            <!-- GRADIENT -->
            <div class="pc-canvas-view" data-view="gradient">
                <label class="pc-canvas-label">Gradient type</label>
                <div class="pc-canvas-segment">
                    <button type="button" data-gradient="linear"
                        class="active">Linear</button>
                    <button type="button" data-gradient="radial">Radial</button>
                </div>

                <label class="pc-canvas-label">Color stops</label>
                <div class="pc-canvas-gradient-stops">
                    <div>
                        <span>Color 1</span>
                        <input type="color" id="pc-gradient-color-1"
                            value="#3b82f6">
                    </div>
                    <div>
                        <span>Color 2</span>
                        <input type="color" id="pc-gradient-color-2"
                            value="#8b5cf6">
                    </div>
                </div>

                <div id="pc-gradient-angle-wrap">
                    <label class="pc-canvas-label" for="pc-gradient-angle">
                        Angle <strong id="pc-gradient-angle-value">90°</strong>
                    </label>
                    <input type="range" id="pc-gradient-angle"
                        min="0" max="360" value="90">
                </div>
            </div>

<!-- CANVAS DIVIDE -->
<div class="pc-canvas-view" data-view="divided">

    <!-- PRESETS SECTION -->
    <div class="pc-divide-content active"
        data-divide-content="presets">

        <div class="pc-divide-section-heading">
            Preset layouts
        </div>

        <div class="pc-divide-preset-grid">

            <button type="button" class="pc-divide-preset"
                data-preset="2-vertical">

                <span class="pc-divide-preset-preview">
                    <span></span><span></span>
                </span>

                <span>2 Sections</span>
            </button>


            <button type="button" class="pc-divide-preset"
                data-preset="3-vertical">

                <span class="pc-divide-preset-preview">
                    <span></span><span></span><span></span>
                </span>

                <span>3 Sections</span>
            </button>


            <button type="button" class="pc-divide-preset"
                data-preset="4-grid">

                <span class="pc-divide-preset-preview grid-4">
                    <span></span><span></span>
                    <span></span><span></span>
                </span>

                <span>4 Sections</span>
            </button>


            <button type="button" class="pc-divide-preset"
                data-preset="3-horizontal">

                <span class="pc-divide-preset-preview horizontal-3">
                    <span></span><span></span><span></span>
                </span>

                <span>3 Horizontal</span>
            </button>


            <button type="button" class="pc-divide-preset"
                data-preset="6-grid">

                <span class="pc-divide-preset-preview grid-6">
                    <span></span><span></span>
                    <span></span><span></span>
                    <span></span><span></span>
                </span>

                <span>6 Sections</span>
            </button>


            <button type="button" class="pc-divide-preset"
                data-preset="9-grid">

                <span class="pc-divide-preset-preview grid-9">
                    ${Array.from({length: 9}, () => '<span></span>').join('')}
                </span>

                <span>9 Sections</span>
            </button>


        </div>

            <!-- PRESET SECTION EDITOR -->
            <div id="pc-preset-editor" hidden>

                <div class="pc-divide-section-heading">
                    Select section
                </div>

                <div id="pc-preset-section-list"></div>

                <div class="pc-divide-section-heading">
                    Section fill
                </div>

                <div class="pc-canvas-segment">
                    <button type="button" data-preset-fill="solid" class="active">Color</button>
                    <button type="button" data-preset-fill="gradient">Gradient</button>
                    <button type="button" data-preset-fill="image">Image</button>
                </div>

                <div id="pc-preset-solid-controls">
                    <label class="pc-canvas-label">Section color</label>
                    <input type="color" id="pc-preset-solid-color" value="#3b82f6">
                </div>

                <div id="pc-preset-gradient-controls" hidden>
                    <label class="pc-canvas-label">Gradient colors</label>
                    <div class="pc-canvas-gradient-stops">
                        <div>
                            <span>Color 1</span>
                            <input type="color" id="pc-preset-gradient-1" value="#3b82f6">
                        </div>
                        <div>
                            <span>Color 2</span>
                            <input type="color" id="pc-preset-gradient-2" value="#8b5cf6">
                        </div>
                    </div>

                    <label class="pc-canvas-label">
                        Angle <strong id="pc-preset-gradient-angle-value">90°</strong>
                    </label>
                    <input type="range" id="pc-preset-gradient-angle"
                        min="0" max="360" value="90">
                </div>

                <div id="pc-preset-image-controls" hidden>
                    <label class="pc-canvas-upload" for="pc-preset-image-file">
                        <span>＋</span>
                        <strong>Replace section with image</strong>
                        <small>Choose an image from your device</small>
                    </label>

                    <input type="file" id="pc-preset-image-file"
                        accept="image/*" hidden>

                    <div class="pc-canvas-segment">
                        <button type="button" data-preset-fit="cover" class="active">Fill</button>
                        <button type="button" data-preset-fit="contain">Fit</button>
                    </div>

                    <button type="button" id="pc-preset-image-delete"
                        class="pc-canvas-reset pc-preset-image-delete" hidden>
                        Delete Section Image
                    </button>
                </div>

                <div class="pc-divide-section-heading">
                    Section opacity
                </div>

                <label class="pc-canvas-label">
                    Opacity
                    <strong id="pc-preset-section-opacity-value">100%</strong>
                </label>

                <input type="range"
                    id="pc-preset-section-opacity"
                    min="0"
                    max="100"
                    value="100">

                <div class="pc-divide-section-heading">
                    Section borders
                </div>

                <label class="pc-canvas-label">
                    Border width
                    <strong id="pc-preset-border-width-value">8 px</strong>
                </label>
                <input type="range" id="pc-preset-border-width"
                    min="0" max="40" value="8">

                <label class="pc-canvas-label">Border color</label>
                <input type="color" id="pc-preset-border-color" value="#ffffff">

            </div>

            </div>
                

            </div>

            <!-- IMAGE -->
            <div class="pc-canvas-view" data-view="image">
                <label class="pc-canvas-upload" for="pc-canvas-image-file">
                    <span>＋</span>
                    <strong>Choose background image</strong>
                    <small>Upload an image from your device</small>
                </label>

                <input type="file" id="pc-canvas-image-file"
                    accept="image/*" hidden>

                <div id="pc-canvas-image-settings" hidden>
                    <label class="pc-canvas-label">Image fitting</label>
                    <div class="pc-canvas-segment">
                        <button type="button" data-fit="cover"
                            class="active">Fill</button>
                        <button type="button" data-fit="contain">Fit</button>
                    </div>
                    <p class="pc-canvas-help">
                        Fill covers the entire canvas. Fit shows the complete
                        image and may leave empty space.
                    </p>
                </div>
            </div>
        `;

        const controls = document.getElementById('canvas-zoom-controls');

        if (controls?.parentElement) {
            controls.parentElement.appendChild(panel);
        } else {
            document.body.appendChild(panel);
        }

        bindEvents();
        buildPresets();

        return panel;
    }

    function buildPresets() {
        const container = panel.querySelector('#pc-canvas-presets');

        container.innerHTML = presets.map(color => `
            <button type="button" class="pc-canvas-swatch"
                data-color="${color}" title="${color}"
                style="background:${color}"></button>
        `).join('');

        renderRecentColors();
    }

    function renderRecentColors() {
        const container = panel.querySelector('#pc-canvas-recents');

        container.innerHTML = recentColors.map(color => `
            <button type="button" class="pc-canvas-swatch"
                data-color="${color}" title="${color}"
                style="background:${color}"></button>
        `).join('');
    }

    function applySolidColor(color) {
        if (!/^#[0-9a-f]{6}$/i.test(color)) return;

        addRecentColor(color);
        renderRecentColors();

        panel.querySelector('#pc-canvas-color').value = color;
        panel.querySelector('#pc-canvas-hex').value = color;

        updateBackground({
            type: 'solid',
            color
        });
    }

    function buildSectionColors(count) {
        const container = panel.querySelector('#pc-canvas-section-colors');

        const colors = ['#3b82f6', '#8b5cf6', '#ec4899', '#f97316'];

        container.innerHTML = Array.from({ length: count }, (_, index) => `
            <div class="pc-canvas-section-color">
                <span>Section ${index + 1}</span>
                <input type="color" data-section-color="${index}"
                    value="${colors[index]}">
            </div>
        `).join('');

        updateDividedBackground();
    }

    function updateDividedBackground() {
        const direction = panel.querySelector(
            '[data-direction].active'
        )?.dataset.direction || 'vertical';

        const colors = [
            ...panel.querySelectorAll('[data-section-color]')
        ].map(input => ({
            color: input.value
        }));

        updateBackground({
            type: 'divided',
            direction,
            sections: colors
        });
    }


    function createPresetLayout(layout) {
        const counts = {
            '2-vertical': 2,
            '3-vertical': 3,
            '4-grid': 4,
            '3-horizontal': 3,
            '6-grid': 6,
            '9-grid': 9
        };

        const count = counts[layout];
        if (!count) return;

        selectedPresetSection = 0;

        const colors = [
            '#3b82f6', '#8b5cf6', '#ec4899',
            '#f97316', '#22c55e', '#06b6d4',
            '#eab308', '#ef4444', '#64748b'
        ];

        updateBackground({
            type: 'preset-divided',
            layout,
            borderWidth: 8,
            borderColor: '#ffffff',
            sections: Array.from({ length: count }, (_, index) => ({
                id: index + 1,
                opacity: 100,
                fill: {
                    type: 'solid',
                    color: colors[index % colors.length]
                }
            }))
        });

        const editor = panel.querySelector('#pc-preset-editor');
        if (editor) editor.hidden = false;

        renderPresetSectionEditor();
    }

    function getPresetConfig() {
        const config = getConfig();
        return config?.type === 'preset-divided' ? config : null;
    }

    function renderPresetSectionEditor() {
        const config = getPresetConfig();
        if (!config || !panel) return;

        const list = panel.querySelector('#pc-preset-section-list');
        const editor = panel.querySelector('#pc-preset-editor');

        if (!list || !editor) return;

        editor.hidden = false;

        list.innerHTML = config.sections.map((section, index) => `
            <button type="button"
                class="pc-preset-section-button ${index === selectedPresetSection ? 'active' : ''}"
                data-preset-section="${index}">
                Section ${index + 1}
            </button>
        `).join('');

        const section = config.sections[selectedPresetSection];
        if (!section) return;

        const fill = section.fill || { type: 'solid', color: '#ffffff' };
        const sectionImage = (
            window.PhotoCookLayerManager?.getLayers?.() || []
        ).some(layer =>
            layer.isSectionImage &&
            String(layer.sectionId) === String(section.id)
        );

        const deleteImageButton = panel.querySelector(
            '#pc-preset-image-delete'
        );

        if (deleteImageButton) {
            deleteImageButton.hidden = !sectionImage;
        }

        const sectionOpacity = Math.max(
            0,
            Math.min(100, Number(section.opacity ?? 100))
        );

        panel.querySelector('#pc-preset-section-opacity').value =
            sectionOpacity;

        panel.querySelector('#pc-preset-section-opacity-value').textContent =
            `${sectionOpacity}%`;

        panel.querySelectorAll('[data-preset-fill]').forEach(button => {
            button.classList.toggle('active', button.dataset.presetFill === fill.type);
        });

        panel.querySelector('#pc-preset-solid-controls').hidden =
            fill.type !== 'solid';

        panel.querySelector('#pc-preset-gradient-controls').hidden =
            fill.type !== 'gradient';

        panel.querySelector('#pc-preset-image-controls').hidden =
            fill.type !== 'image';

        if (fill.type === 'solid') {
            panel.querySelector('#pc-preset-solid-color').value =
                fill.color || '#ffffff';
        }

        if (fill.type === 'gradient') {
            panel.querySelector('#pc-preset-gradient-1').value =
                fill.color1 || '#3b82f6';

            panel.querySelector('#pc-preset-gradient-2').value =
                fill.color2 || '#8b5cf6';

            panel.querySelector('#pc-preset-gradient-angle').value =
                fill.angle ?? 90;

            panel.querySelector('#pc-preset-gradient-angle-value').textContent =
                `${fill.angle ?? 90}°`;
        }

        panel.querySelectorAll('[data-preset-fit]').forEach(button => {
            button.classList.toggle(
                'active',
                button.dataset.presetFit === (fill.fit || 'cover')
            );
        });

        panel.querySelector('#pc-preset-border-width').value =
            config.borderWidth ?? 8;

        panel.querySelector('#pc-preset-border-width-value').textContent =
            `${config.borderWidth ?? 8} px`;

        panel.querySelector('#pc-preset-border-color').value =
            config.borderColor || '#ffffff';
    }

    function updateSelectedPresetFill(fill) {
        const config = getPresetConfig();
        if (!config || !config.sections[selectedPresetSection]) return;

        config.sections[selectedPresetSection].fill = fill;

        updateBackground(config);
        renderPresetSectionEditor();
    }

    function setPresetFillType(type) {
        const config = getPresetConfig();
        if (!config || !config.sections[selectedPresetSection]) return;

        const current = config.sections[selectedPresetSection].fill || {};

        if (type === 'solid') {
            updateSelectedPresetFill({
                type: 'solid',
                color: current.color || '#3b82f6'
            });
        } else if (type === 'gradient') {
            updateSelectedPresetFill({
                type: 'gradient',
                color1: current.color1 || '#3b82f6',
                color2: current.color2 || '#8b5cf6',
                angle: current.angle ?? 90
            });
        } else if (type === 'image') {
            updateSelectedPresetFill({
                type: 'image',
                image: current.image || null,
                fit: current.fit || 'cover'
            });
        }
    }


    function loadPresetSectionImage(file) {
        if (!file || !file.type.startsWith('image/')) return;

        const config = getPresetConfig();
        const section = config?.sections?.[selectedPresetSection];

        if (!section) return;

        // Capture the target section before asynchronous image loading.
        const sectionId = section.id;
        const fit = section.fill?.fit === 'contain' ? 'contain' : 'cover';

        const reader = new FileReader();

        reader.onload = () => {
            const image = new Image();

            image.onload = () => {
                const currentConfig = getPresetConfig();

                if (!currentConfig) return;

                const sectionIndex = currentConfig.sections.findIndex(
                    item => String(item.id) === String(sectionId)
                );

                if (sectionIndex < 0) return;

                const canvas = document.getElementById('canvas');

                if (!canvas || !canvas.width || !canvas.height) {
                    console.error('[PhotoCook Canvas] Canvas dimensions unavailable.');
                    return;
                }

                const layouts = {
                    '2-vertical': [2, 1],
                    '3-vertical': [3, 1],
                    '4-grid': [2, 2],
                    '3-horizontal': [1, 3],
                    '6-grid': [3, 2],
                    '9-grid': [3, 3]
                };

                const [columns, rows] =
                    layouts[currentConfig.layout] || [2, 1];

                const cellWidth = canvas.width / columns;
                const cellHeight = canvas.height / rows;

                const borderWidth = Math.max(
                    0,
                    Math.min(100, Number(currentConfig.borderWidth) || 0)
                );

                const inset = borderWidth / 2;

                const column = sectionIndex % columns;
                const row = Math.floor(sectionIndex / columns);

                const sectionRect = {
                    x: column * cellWidth + inset,
                    y: row * cellHeight + inset,
                    width: Math.max(1, cellWidth - borderWidth),
                    height: Math.max(1, cellHeight - borderWidth)
                };

                const layerManager = window.PhotoCookLayerManager;

                if (!layerManager?.addSectionImageLayer) {
                    console.error('[PhotoCook Canvas] Section image layer support is unavailable.');
                    return;
                }

                               runCanvasHistory('Canvas: Replace section image', () => {
                    // Remove previous image layers assigned to this section.
                    const existingLayers = layerManager.getLayers() || [];

                    existingLayers
                        .filter(layer =>
                            layer.isSectionImage &&
                            String(layer.sectionId) === String(sectionId)
                        )
                        .forEach(layer => layerManager.removeLayer(layer));

                    // Keep a normal fill underneath the image layer.
                    currentConfig.sections[sectionIndex].fill = {
                        type: 'solid',
                        color: '#ffffff'
                    };

                    updateBackground(currentConfig);

                    const newLayer = layerManager.addSectionImageLayer(
                        image,
                        canvas.width,
                        canvas.height,
                        sectionId,
                        sectionRect,
                        fit
                    );

                    if (!newLayer) {
                        throw new Error(
                            'Could not add the preset section image layer.'
                        );
                    }

                    refreshCanvas();
                    renderPresetSectionEditor();
                });
            };

            image.onerror = () => {
                alert('Could not load this section image.');
            };

            image.src = reader.result;
        };

        reader.readAsDataURL(file);
    }



    function updateGradient() {
        const gradientType = panel.querySelector(
            '[data-gradient].active'
        )?.dataset.gradient || 'linear';

        const color1 = panel.querySelector('#pc-gradient-color-1').value;
        const color2 = panel.querySelector('#pc-gradient-color-2').value;
        const angle = Number(
            panel.querySelector('#pc-gradient-angle').value
        );

        panel.querySelector('#pc-gradient-angle-value').textContent =
            `${angle}°`;

        panel.querySelector('#pc-gradient-angle-wrap').hidden =
            gradientType === 'radial';

        updateBackground({
            type: 'gradient',
            gradientType,
            angle,
            colors: [
                { color: color1, position: 0 },
                { color: color2, position: 100 }
            ]
        });
    }

    function loadBackgroundImage(file) {
        if (!file || !file.type.startsWith('image/')) return;

        const reader = new FileReader();

        reader.onload = () => {
            const image = new Image();

            image.onload = () => {
                runCanvasHistory('Canvas: Replace background image', () => {
                    updateBackground({
                        type: 'image',
                        image,
                        fit: 'cover'
                    });

                    panel.querySelector(
                        '#pc-canvas-image-settings'
                    ).hidden = false;
                });
            };

            image.onerror = () => {
                alert('Could not load this background image.');
            };

            image.src = reader.result;
        };

        reader.readAsDataURL(file);
    }

    function showDividerWarning() {
        const warning = panel?.querySelector('#pc-divider-warning');

        if (warning) {
            warning.hidden = false;
            warning.textContent =
                `There are ${window.PhotoCookDivider.getUnfinishedCount()} unfinished divider line(s). ` +
                'Connect their endpoints or erase them before leaving Custom Divide.';
        }

        alert(
            'Custom Divide cannot be closed yet.\n\n' +
            'Some divider lines are unfinished. Connect their endpoints ' +
            'or erase them. Lines will not be automatically completed.'
        );
    }

    function switchDivideTab(tab) {
        if (!panel) return;

        activeDivideTab = tab;

        if (tab === 'presets') {
            window.PhotoCookDivider?.stop?.();
        }

        else if (tab === 'custom' && activeView === 'divided') {
            window.PhotoCookDivider?.start?.();
        }

        // Update tab buttons.
        panel.querySelectorAll('[data-divide-tab]').forEach(button => {
            button.classList.toggle(
                'active',
                button.dataset.divideTab === tab
            );
        });

        // Show only the selected section.
        panel.querySelectorAll('[data-divide-content]').forEach(content => {
            content.classList.toggle(
                'active',
                content.dataset.divideContent === tab
            );
        });

                // Restore preset editor when reopening the Presets tab.
        if (tab === 'presets') {
            const config = getPresetConfig();
            const editor = panel.querySelector('#pc-preset-editor');

            if (config && editor) {
                editor.hidden = false;

                const sectionCount = config.sections?.length || 0;

                if (selectedPresetSection >= sectionCount) {
                    selectedPresetSection = 0;
                }

                renderPresetSectionEditor();

                panel.querySelectorAll('[data-preset]').forEach(button => {
                    button.classList.toggle(
                        'active',
                        button.dataset.preset === config.layout
                    );
                });
            } else if (editor) {
                editor.hidden = true;
            }
        }
    }

    function getSelectedCustomRegion() {
        const divider = window.PhotoCookDivider;
        const selectedId = divider?.getSelectedRegionId?.();

        if (selectedId == null) return null;

        return (divider.getRegions?.() || []).find(
            region => Number(region.id) === Number(selectedId)
        ) || null;
    }


    function renderCustomRegionEditor() {
        if (!panel) return;

        const editor = panel.querySelector('#pc-divider-region-editor');
        const divider = window.PhotoCookDivider;
        const region = getSelectedCustomRegion();

        if (!editor) return;

        if (!divider || !region) {
            editor.hidden = true;
            editor.style.display = 'none';

            selectedCustomRegionId = null;
            customPendingFillType = null;
            return;
        }

        if (Number(selectedCustomRegionId) !== Number(region.id)) {
            selectedCustomRegionId = region.id;
            customPendingFillType = null;
        }

        editor.hidden = false;
        editor.style.display = 'block';

        const fill = region.fill || {
            type: 'solid',
            color: region.color || '#ffffff'
        };

        const visibleFillType = customPendingFillType || fill.type || 'solid';

        // Keep all three fill tool buttons visible.
        panel.querySelectorAll('[data-custom-fill]').forEach(button => {
            button.classList.toggle(
                'active',
                button.dataset.customFill === visibleFillType
            );
        });

        // Show only the settings belonging to the selected fill tool.
        const controls = {
            solid: panel.querySelector('#pc-custom-solid-controls'),
            gradient: panel.querySelector('#pc-custom-gradient-controls'),
            image: panel.querySelector('#pc-custom-image-controls')
        };

        Object.entries(controls).forEach(([type, element]) => {
            if (!element) return;

            const visible = type === visibleFillType;

            element.hidden = !visible;
            element.style.display = visible ? 'block' : 'none';
        });

        if (fill.type === 'solid') {
            panel.querySelector('#pc-custom-solid-color').value =
                fill.color || region.color || '#3b82f6';
        }

        if (fill.type === 'gradient') {
            panel.querySelector('#pc-custom-gradient-1').value =
                fill.color1 || '#3b82f6';

            panel.querySelector('#pc-custom-gradient-2').value =
                fill.color2 || '#8b5cf6';

            const angle = Number.isFinite(Number(fill.angle))
                ? Number(fill.angle)
                : 90;

            panel.querySelector('#pc-custom-gradient-angle').value = angle;

            panel.querySelector('#pc-custom-gradient-angle-value').textContent =
                `${angle}°`;
        }

        panel.querySelectorAll('[data-custom-fit]').forEach(button => {
            button.classList.toggle(
                'active',
                button.dataset.customFit === (fill.fit || 'cover')
            );
        });

        // Border settings remain visible.
        const border = divider.getBorderSettings?.() || {
            width: 8,
            color: '#000000'
        };

        const borderWidth = Math.max(
            0,
            Math.min(40, Number(border.width) || 0)
        );

        panel.querySelector('#pc-custom-border-width').value = borderWidth;

        panel.querySelector('#pc-custom-border-width-value').textContent =
            `${borderWidth} px`;

        panel.querySelector('#pc-custom-border-color').value =
            border.color || '#000000';
    }


    function setCustomFillType(type) {
        const region = getSelectedCustomRegion();
        const divider = window.PhotoCookDivider;

        if (!region || !divider) return;

        const current = region.fill || {
            type: 'solid',
            color: region.color || '#3b82f6'
        };

        if (type === 'image' && !current.image) {
            customPendingFillType = 'image';
            renderCustomRegionEditor();
            return;
        }

        customPendingFillType = null;

        let fill;

        if (type === 'solid') {
            fill = {
                type: 'solid',
                color: current.color || region.color || '#3b82f6'
            };
        } else if (type === 'gradient') {
            fill = {
                type: 'gradient',
                color1: current.color1 || '#3b82f6',
                color2: current.color2 || '#8b5cf6',
                angle: Number.isFinite(Number(current.angle))
                    ? Number(current.angle)
                    : 90
            };
        } else if (type === 'image') {
            fill = {
                ...current,
                type: 'image',
                fit: current.fit || 'cover'
            };
        } else {
            return;
        }

        divider.setRegionFill(region.id, fill);
        renderCustomRegionEditor();
    }



    function loadCustomRegionImage(file) {
        if (!file || !file.type.startsWith('image/')) return;

        const divider = window.PhotoCookDivider;
        const layerManager = window.PhotoCookLayerManager;
        const region = getSelectedCustomRegion();

        if (!divider || !layerManager || !region) return;

        // Remember the selected region before asynchronous loading.
        const targetRegionId = Number(region.id);

        const currentFill = region.fill || {};
        const fit = currentFill.fit === 'contain' ? 'contain' : 'cover';

        const reader = new FileReader();

        reader.onload = () => {
            if (typeof reader.result !== 'string') return;

            const image = new Image();

            image.onload = () => {
                const canvas = document.getElementById('canvas');

                if (!canvas || !canvas.width || !canvas.height) {
                    console.error('[PhotoCook Canvas] Canvas dimensions unavailable.');
                    return;
                }

                // Retrieve the original irregular section geometry.
                const geometry = divider.getRegionGeometry?.(targetRegionId);

                if (!geometry?.bounds || !geometry?.maskCanvas) {
                    console.error('[PhotoCook Canvas] Custom section geometry unavailable.');
                    alert('Could not find the selected section. Please select it again.');
                    return;
                }

                // Create a new independent image layer clipped to this section.
                const newLayer = layerManager.addCustomSectionImageLayer(
                    image,
                    canvas.width,
                    canvas.height,
                    targetRegionId,
                    geometry,
                    fit
                );

                if (!newLayer) {
                    console.error('[PhotoCook Canvas] Could not create custom section image layer.');
                    return;
                }

                const previousLayers = layerManager.getLayers().filter(layer =>
                    layer !== newLayer &&
                    layer.isCustomSectionImage &&
                    Number(layer.customRegionId) === targetRegionId
                );

                previousLayers.forEach(layer => {
                    layerManager.removeLayer(layer);
                });

                // Keep a normal section fill underneath the independent image.
                divider.setRegionFill(targetRegionId, {
                    type: 'solid',
                    color: region.color || '#ffffff'
                });

                customPendingFillType = null;

                refreshCanvas();
                refreshDividerUI();
            };

            image.onerror = () => {
                alert('Could not load this section image.');
            };

            image.src = reader.result;
        };

        reader.onerror = () => {
            alert('Could not read this section image.');
        };

        reader.readAsDataURL(file);
    }

    function enableMinimizedDragging() {
        const header = panel.querySelector('.pc-canvas-header');

        let dragging = false;
        let startX = 0;
        let startY = 0;
        let startLeft = 0;
        let startTop = 0;

        header.addEventListener('pointerdown', event => {
            if (!panel.classList.contains('is-minimized')) return;

            if (event.target.closest('button')) return;

            dragging = true;

            const rect = panel.getBoundingClientRect();

            startX = event.clientX;
            startY = event.clientY;
            startLeft = rect.left;
            startTop = rect.top;

            header.setPointerCapture(event.pointerId);
            header.style.cursor = 'grabbing';

            event.preventDefault();
        });

        header.addEventListener('pointermove', event => {
            if (!dragging) return;

            const width = panel.offsetWidth;
            const height = panel.offsetHeight;

            const left = Math.max(
                0,
                Math.min(
                    window.innerWidth - width,
                    startLeft + event.clientX - startX
                )
            );

            const top = Math.max(
                0,
                Math.min(
                    window.innerHeight - height,
                    startTop + event.clientY - startY
                )
            );

            panel.style.left = `${left}px`;
            panel.style.top = `${top}px`;
        });

        const stopDragging = () => {
            dragging = false;
            header.style.cursor = '';
        };

        header.addEventListener('pointerup', stopDragging);
        header.addEventListener('pointercancel', stopDragging);
    }

    function bindEvents() {
        // Minimize Canvas Studio.
        panel.querySelector('#pc-canvas-minimize')
            .addEventListener('click', () => {
                if (panel.classList.contains('is-minimized')) {
                    restore();
                } else {
                    minimize();
                }
            });

        panel.querySelector('#pc-canvas-close')
            .addEventListener('click', close);

        enableMinimizedDragging();

        panel.querySelector('#pc-canvas-back')
            .addEventListener('click', () => showView('home'));

        panel.querySelectorAll('[data-open]').forEach(button => {
            button.addEventListener('click', () => {
                showView(button.dataset.open);
            });
        });

        // Solid colors.
        panel.querySelector('#pc-canvas-presets')
            .addEventListener('click', event => {
                const button = event.target.closest('[data-color]');
                if (button) applySolidColor(button.dataset.color);
            });

        panel.querySelector('#pc-canvas-recents')
            .addEventListener('click', event => {
                const button = event.target.closest('[data-color]');
                if (button) applySolidColor(button.dataset.color);
            });

        panel.querySelector('#pc-canvas-color')
            .addEventListener('input', event => {
                applySolidColor(event.target.value);
            });

        panel.querySelector('#pc-canvas-hex')
            .addEventListener('change', event => {
                let value = event.target.value.trim();

                if (/^[0-9a-f]{6}$/i.test(value)) {
                    value = '#' + value;
                }

                if (/^#[0-9a-f]{6}$/i.test(value)) {
                    applySolidColor(value);
                } else {
                    event.target.value =
                        panel.querySelector('#pc-canvas-color').value;
                }
            });

        // Background gradients.
        panel.querySelectorAll('[data-gradient]').forEach(button => {
            button.addEventListener('click', () => {
                panel.querySelectorAll('[data-gradient]').forEach(item => {
                    item.classList.toggle('active', item === button);
                });

                updateGradient();
            });
        });

        panel.querySelectorAll(
            '#pc-gradient-color-1, #pc-gradient-color-2, #pc-gradient-angle'
        ).forEach(input => {
            input.addEventListener('input', updateGradient);
        });

        // Background image.
        panel.querySelector('#pc-canvas-image-file')
            .addEventListener('change', event => {
                loadBackgroundImage(event.target.files?.[0]);
            });

        panel.querySelectorAll('[data-fit]').forEach(button => {
            button.addEventListener('click', () => {
                panel.querySelectorAll('[data-fit]').forEach(item => {
                    item.classList.toggle('active', item === button);
                });

                const config = getConfig();
                if (config?.type !== 'image') return;

                updateBackground({
                    ...config,
                    fit: button.dataset.fit
                });
            });
        });

        // Delete uploaded preset section image.
        panel.querySelector('#pc-preset-image-delete')
            .addEventListener('click', () => {
                const config = getPresetConfig();
                const section = config?.sections?.[selectedPresetSection];

                if (!section) return;

                if (removePresetSectionImage(section.id)) {
                    renderPresetSectionEditor();
                    refreshCanvas();
                }
            });

        // Preset layouts.
        panel.querySelectorAll('[data-preset]').forEach(button => {
            button.addEventListener('click', () => {
                const layout = button.dataset.preset;
                const config = getPresetConfig();

                if (config && config.layout === layout) {
                    const editor = panel.querySelector('#pc-preset-editor');

                    editor.hidden = false;
                    renderPresetSectionEditor();
                } else {
                    createPresetLayout(layout);
                }

                panel.querySelectorAll('[data-preset]').forEach(item => {
                    item.classList.toggle(
                        'active',
                        item.dataset.preset === layout
                    );
                });
            });
        });

        // Select a preset section.
        panel.querySelector('#pc-preset-section-list')
            .addEventListener('click', event => {
                const button = event.target.closest('[data-preset-section]');
                if (!button) return;

                selectedPresetSection = Number(button.dataset.presetSection);
                renderPresetSectionEditor();
            });

        // Preset section fill type.
        panel.querySelectorAll('[data-preset-fill]').forEach(button => {
            button.addEventListener('click', () => {
                setPresetFillType(button.dataset.presetFill);
            });
        });

        // Preset section solid color.
        panel.querySelector('#pc-preset-solid-color')
            .addEventListener('input', event => {
                updateSelectedPresetFill({
                    type: 'solid',
                    color: event.target.value
                });
            });

        // Preset section gradient.
        const updatePresetGradient = () => {
            const angle = Number(
                panel.querySelector('#pc-preset-gradient-angle').value
            );

            panel.querySelector('#pc-preset-gradient-angle-value').textContent =
                `${angle}°`;

            updateSelectedPresetFill({
                type: 'gradient',
                color1: panel.querySelector('#pc-preset-gradient-1').value,
                color2: panel.querySelector('#pc-preset-gradient-2').value,
                angle
            });
        };

        panel.querySelectorAll(
            '#pc-preset-gradient-1, #pc-preset-gradient-2, #pc-preset-gradient-angle'
        ).forEach(input => {
            input.addEventListener('input', updatePresetGradient);
        });

        // Preset section image.
        panel.querySelector('#pc-preset-image-file')
            .addEventListener('change', event => {
                loadPresetSectionImage(event.target.files?.[0]);
                event.target.value = '';
            });

        // Preset section image fitting.
        panel.querySelectorAll('[data-preset-fit]').forEach(button => {
            button.addEventListener('click', () => {
                const config = getPresetConfig();
                const section = config?.sections[selectedPresetSection];

                if (!section || section.fill?.type !== 'image') return;

                updateSelectedPresetFill({
                    ...section.fill,
                    fit: button.dataset.presetFit
                });
            });
        });

        // Preset section opacity.
        panel.querySelector('#pc-preset-section-opacity')
            .addEventListener('input', event => {
                const config = getPresetConfig();
                const section = config?.sections?.[selectedPresetSection];

                if (!section) return;

                section.opacity = Math.max(
                    0,
                    Math.min(100, Number(event.target.value))
                );

                panel.querySelector(
                    '#pc-preset-section-opacity-value'
                ).textContent = `${section.opacity}%`;

                updateBackground(config);
            });

        // Preset section border width.
        panel.querySelector('#pc-preset-border-width')
            .addEventListener('input', event => {
                const config = getPresetConfig();
                if (!config) return;

                config.borderWidth = Number(event.target.value);

                panel.querySelector('#pc-preset-border-width-value').textContent =
                    `${config.borderWidth} px`;

                updateBackground(config);
            });

        // Preset section border color.
        panel.querySelector('#pc-preset-border-color')
            .addEventListener('input', event => {
                const config = getPresetConfig();
                if (!config) return;

                config.borderColor = event.target.value;
                updateBackground(config);
            });

        // Reset background.
        panel.querySelector('#pc-canvas-reset')
            .addEventListener('click', () => {
                updateBackground({
                    type: 'solid',
                    color: '#ffffff'
                });

                showView('home');
            });

        // ----------------------------------------
        // CENTRALIZED UNDO / REDO
        // ----------------------------------------

        // Start a transaction before a control changes the canvas.
        panel.addEventListener('pointerdown', event => {
            const control = event.target.closest(
                'button, input:not([type="file"])'
            );

            if (!control || !panel.contains(control)) return;

            beginCanvasHistory('Canvas Studio');
        });

        // Also support keyboard interaction.
        panel.addEventListener('keydown', event => {
            const control = event.target.closest(
                'button, input:not([type="file"])'
            );

            if (!control || !panel.contains(control)) return;

            beginCanvasHistory('Canvas Studio');
        });

        // Buttons finish their transaction after their click handler.
        panel.addEventListener('click', event => {
            if (event.target.closest('button')) {
                commitCanvasHistory();
            }
        });

        // Sliders and color inputs finish after their final value changes.
        panel.addEventListener('change', event => {
            if (
                event.target.matches(
                    'input:not([type="file"])'
                )
            ) {
                commitCanvasHistory();
            }
        });
    }

    function updateBackgroundInfo() {
        if (!panel) return;

        const config = getConfig();
        const current = panel.querySelector('#pc-canvas-current');

        if (!current) return;

        if (!config) {
            current.textContent = 'Solid · #ffffff';
            return;
        }

        switch (config.type) {
            case 'solid':
                current.textContent = `Solid · ${config.color || '#ffffff'}`;
                break;

            case 'gradient':
                current.textContent = 'Gradient background';
                break;

            case 'image':
                current.textContent = 'Image background';
                break;

            case 'preset-divided':
                current.textContent =
                    `Divided Canvas · ${config.sections?.length || 0} sections`;
                break;

            case 'divided':
                current.textContent = 'Divided Canvas';
                break;

            case 'transparent':
                current.textContent = 'Transparent background';
                break;

            default:
                current.textContent = 'Custom background';
        }
    }

    function removePresetSectionImage(sectionId) {
        const layers = window.PhotoCookLayerManager?.getLayers?.() || [];

        const imageLayer = layers.find(layer =>
            layer.isSectionImage &&
            String(layer.sectionId) === String(sectionId)
        );

        if (!imageLayer) return false;

        const removed = window.PhotoCookLayerManager.removeLayer(imageLayer);

        if (removed) {
            window.PhotoCookInteraction?.redrawCanvas?.();
            renderPresetSectionEditor();
        }

        return removed;
    }

    function updateDimensions() {
        const canvas = document.getElementById('canvas');
        if (!canvas || !panel) return;

        panel.querySelector('#pc-canvas-dimensions').textContent =
            `${canvas.width} × ${canvas.height}`;
    }

    function init() {
        if (initialized) return;

        createPanel();

        const toggleButton = document.getElementById('canvas-toggle');

        if (toggleButton) {
            toggleButton.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                toggle();
            });
        }

        updateDimensions();
        updateBackgroundInfo();

        initialized = true;
    }

    return {
        init,
        open,
        close,
        toggle,
        refresh: updateBackgroundInfo
    };
})();
