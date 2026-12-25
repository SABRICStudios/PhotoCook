(() => {
    "use strict";

    const Processor = () => window.PhotoCookFilterProcessor;

    const FILTER_LIST = [
        ["none", "Original"],
        ["bw", "B&W"],
        ["sepia", "Sepia"],
        ["cyberpunk", "Cyberpunk"],
        ["vintage", "Vintage"],
        ["invert", "Invert"],
        ["warm", "Warm"],
        ["cool", "Cool"],
        ["fade", "Fade"],
        ["dramatic", "Dramatic"],
        ["matte", "Matte"],
        ["golden", "Golden"],
        ["dreamy", "Dreamy"],
        ["teal-orange", "Teal Orange"],
        ["film", "Film"],
        ["vivid", "Vivid"],
        ["soft", "Soft"],
        ["noir", "Noir"]
    ];

    let panel;
    let currentView = "filters";
    let selectedPreset = null;
    let activeLayer = null;
    let intensity = 100;
    let customSelectedFilters = [];
    let customIntensity = 100;
    let customPresetName = ""; 
    let intensityHistoryActive = false;

    const $ = (selector, root = panel) =>
        root?.querySelector(selector);

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);
    }

    function getLayer() {
        return window.PhotoCookLayerManager?.getSelectedLayer?.() ||
            window.selectedLayer ||
            window.editor?.selectedLayer ||
            null;
    }

    function redraw() {
        const engine = window.PhotoCookEngine;

        if (typeof engine?.render === "function") {
            engine.render();
        } else if (typeof engine?.redraw === "function") {
            engine.redraw();
        } else if (typeof window.renderCanvas === "function") {
            window.renderCanvas();
        } else if (typeof window.drawCanvas === "function") {
            window.drawCanvas();
        }
    }

    function finishIntensityPreview() {
        const layer = activeLayer || getLayer();

        if (layer?.filterPreview) {
            layer.filterPreview = false;
            Processor().invalidate(layer);
            redraw();
        }

        if (intensityHistoryActive) {
            intensityHistoryActive = false;
            window.PhotoCookHistory?.commitTransaction();
        }
    }

    function cancelIntensityPreview() {
        const layer = activeLayer || getLayer();

        if (layer?.filterPreview) {
            layer.filterPreview = false;
        }

        if (intensityHistoryActive) {
            intensityHistoryActive = false;
            window.PhotoCookHistory?.cancelTransaction();
        } else if (layer) {
            Processor().invalidate(layer);
            redraw();
        }
    }

    let selectionRefreshBound = false;

    function handleSelectionChanged(event) {
        const changedLayer = event?.detail?.layer;

        if (!changedLayer) return;

        const layer = getLayer();

        if (!layer || layer !== changedLayer) return;

        finishIntensityPreview();

        Processor().invalidate(layer);
        redraw();
    }

    function bindSelectionEvents() {
        if (selectionRefreshBound) return;

        window.addEventListener(
            'photocook:selection:changed',
            handleSelectionChanged
        );

        window.addEventListener(
            'photocook:selection:activeareachanged',
            event => {
                const changedLayer = event?.detail?.layer;
                const layer = getLayer();

                if (!changedLayer || changedLayer !== layer) return;
                finishIntensityPreview();

                Processor().invalidate(layer);
                redraw();

                if (panel?.classList.contains("open")) {
                    render();
                }
            }
        );

        selectionRefreshBound = true;
    }


    function refreshLayer() {
        activeLayer = getLayer();

        if (!activeLayer || !activeLayer.img) return false;

        return true;
    }


    function getActiveRegionSelection(layer) {
        if (!layer) return null;

        // A saved selection is editable regionally only while
        // the Selection tool is open.
        if (!window.PhotoCookSelectionInteraction?.active) {
            return null;
        }

        const engine = window.PhotoCookSelectionEngine;

        if (!engine?.getSelectionInfo) return null;

        const info = engine.getSelectionInfo(layer);

        if (
            !info?.mask ||
            !info.width ||
            !info.height
        ) {
            return null;
        }

        const activeArea = engine.getActiveArea?.(layer);

        // Active area takes priority. If none is active, use
        // the complete selection.
        const mask = activeArea
            ? engine.getActiveAreaMask?.(layer)
            : info.mask;

        if (!mask || mask.length !== info.width * info.height) {
            return null;
        }

        return {
            mask: new Uint8Array(mask),
            width: info.width,
            height: info.height,
            revision: info.revision,
            areaId: activeArea?.id ?? null
        };
    }


    function findMatchingRegionFilter(layer, selection) {
        const regions = Array.isArray(layer.regionFilters)
            ? layer.regionFilters
            : [];

        for (let i = regions.length - 1; i >= 0; i--) {
            const region = regions[i];

            if (
                !region?.mask ||
                region.width !== selection.width ||
                region.height !== selection.height ||
                region.mask.length !== selection.mask.length
            ) {
                continue;
            }

            let matches = true;

            for (let p = 0; p < selection.mask.length; p++) {
                if (region.mask[p] !== selection.mask[p]) {
                    matches = false;
                    break;
                }
            }

            if (matches) return region;
        }

        return null;
    }

    // Remove only the deleted area's pixels from regional Filter masks.
    function handleDeletedSelectionArea(event) {
        const detail = event.detail;
        const layer = detail?.layer;
        const deletedMask = detail?.mask;

        if (
            !layer ||
            !deletedMask ||
            !Array.isArray(layer.regionFilters)
        ) {
            return;
        }

        let changed = false;

        for (let i = layer.regionFilters.length - 1; i >= 0; i--) {
            const region = layer.regionFilters[i];

            if (
                !region?.mask ||
                region.mask.length !== deletedMask.length
            ) {
                continue;
            }

            const remainingMask = new Uint8Array(region.mask);
            let remainingPixels = 0;
            let removedPixels = false;

            for (let p = 0; p < remainingMask.length; p++) {
                if (deletedMask[p] > 0 && remainingMask[p] > 0) {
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
                layer.regionFilters.splice(i, 1);
            } else {
                region.mask = remainingMask;
            }
        }

        if (!changed) return;

        layer.filterPreview = false;
        Processor().invalidate(layer);

        if (activeLayer === layer && panel?.classList.contains("open")) {
            render();
        }

        redraw();
    }

    function cloneFilterData(value) {
        if (Array.isArray(value)) {
            return value.map(cloneFilterData);
        }

        if (value && typeof value === "object") {
            return Object.fromEntries(
                Object.entries(value).map(([key, item]) => [
                    key,
                    cloneFilterData(item)
                ])
            );
        }

        return value;
    }

    // Register Filters with the shared Selection Engine.
    function registerSelectionStateTool() {
        const engine = window.PhotoCookSelectionEngine;

        if (!engine?.registerStateTool) {
            console.warn(
                "[PhotoCook Filter] Selection state manager is unavailable."
            );
            return;
        }

        engine.registerStateTool("filter", {
            swap(layer, selectionInfo) {
                if (
                    !layer ||
                    !selectionInfo?.mask ||
                    !selectionInfo.width ||
                    !selectionInfo.height ||
                    !layer.img
                ) {
                    return false;
                }

                const selection = {
                    mask: selectionInfo.mask,
                    width: selectionInfo.width,
                    height: selectionInfo.height
                };

                const region = findMatchingRegionFilter(
                    layer,
                    selection
                );

                // No regional override means the selected area inherits
                // the global filter state. Both sides are already equal.
                if (!region) return true;

                // Capture the complete global filter state.
                const globalState = {
                    filters: cloneFilterData(layer.filters || []),
                    activeFilter: layer.activeFilter ?? "none",
                    filterIntensity: Number(layer.filterIntensity ?? 100),
                    filterPresetString: layer.filterPresetString ?? "none",
                    filterPresetAdjustments: cloneFilterData(
                        layer.filterPresetAdjustments
                    ),
                    activePresetId: layer.activePresetId ?? null
                };

                // Capture the complete regional filter state.
                const regionalState = {
                    filters: cloneFilterData(region.filters || []),
                    activeFilter: region.activeFilter ??
                        region.filters?.[0] ??
                        "none",
                    intensity: Number(region.intensity ?? 100),
                    adjustments: cloneFilterData(region.adjustments),
                    presetString: region.presetString ?? "none",
                    activePresetId: region.activePresetId ?? null
                };

                // Move the previous regional state to the global area.
                layer.filters = cloneFilterData(regionalState.filters);
                layer.activeFilter = regionalState.activeFilter;
                layer.filterIntensity = regionalState.intensity;
                layer.filterPresetString = regionalState.presetString;
                layer.filterPresetAdjustments = cloneFilterData(
                    regionalState.adjustments
                );
                layer.activePresetId = regionalState.activePresetId;

                // Move the previous global state into this region.
                region.filters = cloneFilterData(globalState.filters);
                region.activeFilter = globalState.activeFilter;
                region.intensity = globalState.filterIntensity;
                region.adjustments = cloneFilterData(
                    globalState.filterPresetAdjustments
                );
                region.presetString = globalState.filterPresetString;
                region.activePresetId = globalState.activePresetId;

                // Refresh the filter processor.
                layer.filterPreview = false;
                Processor().invalidate(layer);

                return true;
            }
        });
    }


    function applyFilterToCurrentTarget(layer, filters, filterIntensity, preset = null) {
        const selection = getActiveRegionSelection(layer);

        if (selection) {
            if (!Array.isArray(layer.regionFilters)) {
                layer.regionFilters = [];
            }

            const existingRegion = findMatchingRegionFilter(
                layer,
                selection
            );

            const regionData = {
                id: existingRegion?.id ||
                    `region-filter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                mask: selection.mask,
                width: selection.width,
                height: selection.height,
                filters: cloneFilterData(filters),
                activeFilter: filters[0] || "none",
                intensity: filterIntensity,
                adjustments: preset?.adjustments
                    ? cloneFilterData(preset.adjustments)
                    : null,
                presetString: preset?.name || "none",
                activePresetId: preset?.id || null
            };

            if (existingRegion) {
                Object.assign(existingRegion, regionData);
            } else {
                layer.regionFilters.push(regionData);
            }

        } else {
            layer.filters = [...filters];
            layer.activeFilter = filters[0] || "none";
            layer.filterIntensity = filterIntensity;

            clearPresetAdjustments(layer);
        }

        Processor().invalidate(layer);
        redraw();
    }

    function clearPresetAdjustments(layer) {
        layer.filterPresetString = "none";
        layer.filterPresetAdjustments = null;
        layer.activePresetId = null;
    }

    function makeFilterString(adjustments = {}) {
        const getValue = (key, fallback) => {
            const value = Number(adjustments[key] ?? fallback);
            return Number.isFinite(value)
                ? Math.max(0, Math.min(300, value))
                : fallback;
        };

        const brightness = getValue("brightness", 100);
        const contrast = getValue("contrast", 100);
        const saturate = getValue("saturate", 100);

        return `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;
    }


    function applySingleFilter(name) {
        finishIntensityPreview();

        if (!refreshLayer()) return;

        const layer = activeLayer;

        const performApply = () => {
            layer.filterPreview = false;

            if (name === "none") {
                const selection = getActiveRegionSelection(layer);

                if (selection) {
                    if (!Array.isArray(layer.regionFilters)) {
                        layer.regionFilters = [];
                    }

                    let region = findMatchingRegionFilter(
                        layer,
                        selection
                    );

                    // Keep a region record to protect this area
                    // from global filters.
                    if (!region) {
                        region = {
                            id: `region-filter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                            mask: selection.mask,
                            width: selection.width,
                            height: selection.height,
                            filters: [],
                            activeFilter: "none",
                            intensity: 100,
                            adjustments: null,
                            presetString: "none",
                            activePresetId: null
                        };

                        layer.regionFilters.push(region);
                    } else {
                        region.filters = [];
                        region.activeFilter = "none";
                        region.intensity = 100;
                        region.adjustments = null;
                        region.presetString = "none";
                        region.activePresetId = null;
                    }

                } else {
                    layer.filters = [];
                    layer.activeFilter = "none";
                    layer.filterIntensity = 100;
                    clearPresetAdjustments(layer);
                }

            } else {
                applyFilterToCurrentTarget(
                    layer,
                    [name],
                    intensity
                );
            }

            Processor().invalidate(layer);
            redraw();
        };

        if (window.PhotoCookHistory) {
            window.PhotoCookHistory.run(
                `Apply ${name === "none" ? "Original" : name} filter`,
                performApply
            );
        } else {
            performApply();
        }

        panel.querySelectorAll(
            ".pc-filter-card[data-filter]"
        ).forEach(card => {
            const selected = card.dataset.filter === name;

            card.classList.toggle("active", selected);
            card.setAttribute("aria-pressed", String(selected));
        });

        renderFilters();
    }


    function applyPreset(preset) {
        finishIntensityPreview();

        if (!refreshLayer() || !preset) return;

        const layer = activeLayer;

        const performApply = () => {
            applyFilterToCurrentTarget(
                layer,
                preset.filters,
                preset.intensity ?? 100,
                preset
            );

            const selection = getActiveRegionSelection(layer);

            if (selection) {
                const region = findMatchingRegionFilter(
                    layer,
                    selection
                );

                if (region) {
                    region.activePresetId = preset.id;
                    region.presetString = preset.name || "none";
                }
            } else {
                layer.activePresetId = preset.id;
            }
        };

        if (window.PhotoCookHistory) {
            window.PhotoCookHistory.run(
                `Apply preset: ${preset.name}`,
                performApply
            );
        } else {
            performApply();
        }

        closePanel();
    }

    function renderHeader() {
        return `
            <div class="pc-filter-header">
                <div class="pc-filter-heading">Filters</div>
                <button class="pc-filter-icon-btn"
                    type="button" data-action="close"
                    aria-label="Close filters">×</button>
            </div>
        `;
    }

    function renderTabs() {
        return `
            <div class="pc-filter-tabs">
                <button class="pc-filter-tab ${currentView === "filters" ? "active" : ""}"
                    data-action="view-filters">Filters</button>
                <button class="pc-filter-tab ${currentView !== "filters" ? "active" : ""}"
                    data-action="view-presets">Presets</button>
            </div>
        `;
    }



    function renderFilters() {
        if (!refreshLayer()) {
            return `
                <div class="pc-filter-content">
                    <div class="pc-filter-empty">
                        Select an image layer to use filters.
                    </div>
                </div>
            `;
        }

        const selection = getActiveRegionSelection(activeLayer);

        const activeRegion = selection
            ? findMatchingRegionFilter(activeLayer, selection)
            : null;

        const filterState = activeRegion
            ? {
                filters: activeRegion.filters || [],
                filterIntensity: activeRegion.intensity ?? 100
            }
            : activeLayer;

        const activeFilters = new Set(
            Processor().getFilterList(filterState).map(item => item.name)
        );

        const activeFilter = activeFilters.size
            ? null
            : "none";

        if (selection) {
            const region = findMatchingRegionFilter(activeLayer, selection);

            intensity = region
                ? Number(region.intensity ?? 100)
                : 100;
        } else {
            intensity = Number(activeLayer.filterIntensity ?? 100);
        }

        const imageSource =
            activeLayer.img.currentSrc ||
            activeLayer.img.src ||
            "";

        const safeSource = escapeHTML(imageSource);

        return `
            <div class="pc-filter-content pc-filter-main-content">
                <div class="pc-filter-section-title">Choose a filter</div>

                <div class="pc-filter-gallery">
                    ${FILTER_LIST.map(([id, name]) => {
                        const isActive = id === "none"
                            ? activeFilter === "none"
                            : activeFilters.has(id);

                        return `
                            <button type="button"
                                class="pc-filter-card ${isActive ? "active" : ""}"
                                data-filter="${id}"
                                aria-pressed="${isActive}">

                                <div class="pc-filter-preview">
                                    <img
                                        src="${safeSource}"
                                        class="pc-filter-preview-image pc-filter-preview-${id.replace(/[^a-z0-9-]/gi, "")}"
                                        alt=""
                                        loading="lazy">
                                </div>

                                <span>${name}</span>
                            </button>
                        `;
                    }).join("")}
                </div>

                <div class="pc-filter-slider-wrap">
                    <div class="pc-filter-slider-heading">
                        <span>Filter intensity</span>
                        <span id="pcFilterIntensityValue">${intensity}%</span>
                    </div>

                    <input
                        class="pc-filter-slider"
                        id="pcFilterIntensity"
                        type="range"
                        min="0"
                        max="100"
                        value="${intensity}">
                </div>
            </div>
        `;
    }



    function renderPresets() {
        const presets = getAllPresets();
        const appliedPresetId = getLayer()?.activePresetId;

        return `
            <div class="pc-filter-content pc-filter-main-content">

                <div class="pc-filter-section-title">
                    Create or choose a preset
                </div>

                <div class="pc-filter-preset-gallery">

                    <button type="button"
                        class="pc-filter-preset-card pc-filter-create-card"
                        data-action="create-custom-preset">

                        <span class="pc-filter-create-icon">+</span>
                        <span class="pc-filter-create-name">Custom Preset</span>
                        <small>Create your own</small>

                    </button>

                    ${presets.map(preset => `
                        <button type="button"
                            class="pc-filter-preset-card ${
                                preset.id === appliedPresetId ||
                                preset.id === selectedPreset?.id
                                    ? "active"
                                    : ""
                            }"
                            data-preset="${escapeHTML(preset.id)}">

                            <span class="pc-filter-preset-card-name">
                                ${escapeHTML(preset.name)}
                            </span>

                            <small>
                                ${preset.filters.map(escapeHTML).join(" · ")}
                            </small>

                            <span class="pc-filter-preset-arrow">›</span>
                        </button>
                    `).join("")}

                </div>

                ${!presets.length ? `
                    <div class="pc-filter-empty">
                        No saved presets yet.
                    </div>
                ` : ""}

            </div>
        `;
    }

    function getAllPresets() {
        const builtins = Processor().getPresets();
        const custom = Processor().getCustomPresets();

        return [...builtins, ...custom];
    }

    function openCustomBuilder() {
        customSelectedFilters = [];
        customIntensity = 100;
        currentView = "custom-builder";
        customPresetName = "";
        selectedPreset = null;
        render();
    }

    function renderCustomBuilder() {
        return `
            <div class="pc-filter-content">
                <button class="pc-filter-secondary"
                    data-action="back-presets">
                    ← Back to presets
                </button>

                <div class="pc-filter-section-title">
                    Select filters to combine
                </div>

                <div class="pc-filter-grid">
                    ${FILTER_LIST.filter(([id]) => id !== "none").map(([id, name]) => `
                        <button type="button"
                            class="pc-filter-card ${customSelectedFilters.includes(id) ? "active" : ""}"
                            data-builder-filter="${id}">
                            <div class="pc-filter-preview">Aa</div>
                            ${name}
                            ${customSelectedFilters.includes(id) ? " ✓" : ""}
                        </button>
                    `).join("")}
                </div>

                <div class="pc-filter-slider-wrap">
                    <div class="pc-filter-slider-heading">
                        <span>Combined filter intensity</span>
                        <span id="pcCustomIntensityValue">${customIntensity}%</span>
                    </div>
                    <input class="pc-filter-slider"
                        id="pcCustomIntensity"
                        type="range"
                        min="0"
                        max="100"
                        value="${customIntensity}">
                </div>

                <div class="pc-filter-name-wrap">
                    <label for="pcCustomPresetName">Preset name</label>
                    <input id="pcCustomPresetName"
                        class="pc-filter-name-input"
                        type="text"
                        maxlength="40"
                        value="${escapeHTML(customPresetName)}"
                        placeholder="Enter preset name">
                </div>

                <div class="pc-filter-selected-count" id="pcCustomSelectedCount">
                    ${customSelectedFilters.length} filters selected
                </div>

                <button class="pc-filter-action"
                    data-action="save-custom-preset">
                    Save & Apply to Image
                </button>
            </div>
        `;
    }

    function saveCustomPreset() {
        if (!refreshLayer()) {
            alert("Select an image layer first.");
            return;
        }

        const name = customPresetName.trim();

        if (!name) {
            alert("Enter a name for your preset.");
            return;
        }

        if (!customSelectedFilters.length) {
            alert("Select at least one filter.");
            return;
        }

        const savedId = Processor().saveCustomPreset({
            name,
            filters: [...customSelectedFilters],
            adjustments: {},
            intensity: customIntensity
        });

        if (!savedId) {
            alert("Could not save this preset.");
            return;
        }

        const savedPreset = Processor().getCustomPresets().find(
            preset => preset.id === savedId
        );

        if (!savedPreset) {
            alert("Preset was saved, but could not be loaded.");
            currentView = "presets";
            render();
            return;
        }

        applyPreset(savedPreset);
    }

    function renderPresetDetail(preset) {
        if (!preset) return renderPresets();

        const adjustments = preset.adjustments || {};

        return `
            <div class="pc-filter-content">
                <button class="pc-filter-secondary"
                    data-action="back-presets">← Back to presets</button>

                <div class="pc-filter-detail-title">${escapeHTML(preset.name)}</div>

                <div class="pc-filter-section-title">Filters used</div>

                <div class="pc-filter-chip-list">
                    ${preset.filters.map(name => `
                        <span class="pc-filter-chip">${escapeHTML(name)}</span>
                    `).join("")}
                </div>

                <div class="pc-filter-section-title">Preset adjustments</div>

                ${Object.entries(adjustments).map(([key, value]) => `
                    <div class="pc-filter-adjustment">
                        <span>${escapeHTML(key)}</span>
                        <span>${escapeHTML(value)}%</span>
                    </div>
                `).join("")}

                <button class="pc-filter-action"
                    data-action="apply-preset"
                    data-preset="${escapeHTML(preset.id)}">
                    Apply preset
                </button>

                ${String(preset.id).startsWith("custom-") ? `
                    <button class="pc-filter-secondary"
                        data-action="delete-preset"
                        data-preset="${escapeHTML(preset.id)}">
                        Delete custom preset
                    </button>
                ` : ""}
            </div>
        `;
    }

    function render() {
        if (!panel) return;

        let content = "";

        if (currentView === "filters") {
            content = renderFilters();
        } else if (currentView === "presets") {
            content = renderPresets();
        } else if (currentView === "preset-detail") {
            content = renderPresetDetail(selectedPreset);
        } else if (currentView === "custom-builder") {
            content = renderCustomBuilder();
        }

        panel.innerHTML =
            renderHeader() +
            (currentView === "preset-detail" || currentView === "custom-builder"
                ? ""
                : renderTabs()) +
            content;
    }

    function openPanel() {
        if (!panel) return;

        panel.classList.add("open");
        currentView = "filters";
        selectedPreset = null;

        const layer = getLayer();
        intensity = layer?.filterIntensity ?? 100;

        render();
    }

    function closePanel() {
        finishIntensityPreview();

        panel?.classList.remove("open");

        document.querySelectorAll(".sub-toolbar.open").forEach(item => {
            item.classList.remove("open");
        });
    }

    function showPresetDetail(id) {
        selectedPreset = getAllPresets().find(
            preset => preset.id === id
        );

        if (!selectedPreset) return;

        currentView = "preset-detail";
        render();
    }

    function saveCurrentPreset() {
        if (!refreshLayer()) {
            alert("Select an image layer first.");
            return;
        }

        const name = prompt("Enter a name for this preset:");
        if (!name || !name.trim()) return;

        const filters = Processor().getFilterList(activeLayer)
            .map(item => item.name);
        if (!filters.length) {
            alert("Apply at least one filter before saving a preset.");
            return;
        }

        const saved = Processor().saveCustomPreset({
            name: name.trim(),
            filters,
            adjustments: activeLayer.filterPresetAdjustments || {},
            intensity: activeLayer.filterIntensity ?? 100
        });

        if (!saved) {
            alert("Could not save this preset.");
            return;
        }

        currentView = "presets";
        render();
    }

    function handleClick(event) {
        const target = event.target.closest(
            "[data-action], [data-filter], [data-preset], [data-builder-filter]"
        );

        if (!target || !panel.contains(target)) return;

        if (target.dataset.builderFilter) {
            const name = target.dataset.builderFilter;

            if (customSelectedFilters.includes(name)) {
                customSelectedFilters = customSelectedFilters.filter(item => item !== name);
            } else {
                customSelectedFilters.push(name);
            }

            render();
            return;
        }

        if (target.dataset.filter) {
            applySingleFilter(target.dataset.filter);
            return;
        }

        if (target.dataset.preset && !target.dataset.action) {
            showPresetDetail(target.dataset.preset);
            return;
        }

        const action = target.dataset.action;

        if (action === "close") {
            closePanel();
        } else if (action === "view-filters") {
            currentView = "filters";
            render();
        } else if (action === "view-presets") {
            currentView = "presets";
            render();
        } else if (action === "back-presets") {
            currentView = "presets";
            render();
        } else if (action === "apply-preset") {
            const preset = getAllPresets().find(
                item => item.id === target.dataset.preset
            );
            applyPreset(preset);
        } else if (action === "create-custom-preset") {
            openCustomBuilder();
        } else if (action === "save-custom-preset") {
            saveCustomPreset();
          } else if (action === "delete-preset") {
            const id = target.dataset.preset;

            if (confirm("Delete this custom preset?")) {
                Processor().deleteCustomPreset(id);
                currentView = "presets";
                selectedPreset = null;
                render();
            }
        }
    }

    function handleInput(event) {
        if (event.target.id === "pcCustomPresetName") {
            customPresetName = event.target.value;
            return;
        }

        if (event.target.id === "pcCustomIntensity") {
            customIntensity = Number(event.target.value);

            const value = $("#pcCustomIntensityValue");
            if (value) value.textContent = `${customIntensity}%`;

            return;
        }

        if (event.target.id !== "pcFilterIntensity") return;

        if (!refreshLayer()) return;

        const layer = activeLayer;
        const selection = getActiveRegionSelection(layer);

        let region = null;

        if (selection) {
            region = findMatchingRegionFilter(layer, selection);

            if (!region) return;
        } else {
            if (!Processor().getFilterList(layer).length) {
                return;
            }
        }

        // Begin only one transaction for the entire slider drag.
        if (
            window.PhotoCookHistory &&
            !intensityHistoryActive
        ) {
            intensityHistoryActive =
                window.PhotoCookHistory.beginTransaction(
                    "Change filter intensity"
                );

            if (!intensityHistoryActive) return;
        }

        intensity = Number(event.target.value);

        const value = $("#pcFilterIntensityValue");
        if (value) value.textContent = `${intensity}%`;

        if (region) {
            region.intensity = intensity;
        } else {
            layer.filterIntensity = intensity;
        }

        // Reduced-resolution preview while moving the slider.
        layer.filterPreview = true;

        Processor().invalidate(layer);
        redraw();
    }

    function createPanel() {
        panel = document.getElementById("photocookFilterPanel");

        if (!panel) {
            panel = document.createElement("div");
            panel.id = "photocookFilterPanel";

            const host =
                document.querySelector(".editor-container") ||
                document.querySelector(".editor-workspace") ||
                document.querySelector("main") ||
                document.body;

            host.appendChild(panel);
        }

        if (panel.dataset.filterEventsBound) return;

        panel.dataset.filterEventsBound = "true";
        panel.addEventListener("click", handleClick);

        panel.addEventListener("pointerup", event => {
            if (event.target.id === "pcFilterIntensity") {
                finishIntensityPreview();
            }
        });

        panel.addEventListener("pointercancel", event => {
            if (event.target.id === "pcFilterIntensity") {
                cancelIntensityPreview();
            }
        });

        panel.addEventListener("change", event => {
            if (event.target.id === "pcFilterIntensity") {
                finishIntensityPreview();
            }
        });
        panel.addEventListener("input", handleInput);
        panel.addEventListener("pointerdown", event => event.stopPropagation());
        panel.addEventListener("mousedown", event => event.stopPropagation());
        panel.addEventListener("touchstart", event => event.stopPropagation(), {
            passive: true
        });
    }

    function init(buttonId = "filter") {
        if (!Processor()) {
            console.error(
                "[PhotoCook Filter] Load filter-processor.js before filter.js."
            );
            return;
        }
        createPanel();
        bindSelectionEvents();

        window.addEventListener(
            "photocook:selection:areadeleting",
            handleDeletedSelectionArea
        );

        registerSelectionStateTool();

        const button = document.getElementById(buttonId + "Btn") ||
            document.getElementById(buttonId);

        if (button && !button.dataset.filterBound) {
            button.dataset.filterBound = "true";

            button.addEventListener("click", () => {
                if (panel.classList.contains("open")) {
                    closePanel();
                } else {
                    openPanel();
                }
            });
        }

        console.log("[PhotoCook Filter] Initialized.");
    }

    window.PhotoCookFilter = {
        init,
        open: openPanel,
        close: closePanel,
        savePreset: openCustomBuilder,
        applyPreset,
        applySingleFilter,
        
    };
})();