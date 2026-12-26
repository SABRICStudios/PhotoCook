
/* PhotoCook — AI Background Remover Tool */
window.PhotoCookBGRemover = (() => {
    "use strict";

    let panel = null;
    let activeLayer = null;
    let pending = null;
    let processing = false;
    let activeMode = "manual";
    let brushInitialized = false;
    let resetPending = false;
    let manualMinimized = false;
    let floatingPosition = null;
    let floatingDrag = null;

    const $ = id => document.getElementById(id);

    function setStatus(message, progress = null, error = false) {
        const status = $("bg-tb-status");

        if (!status) return;

        status.textContent = message;
        status.classList.toggle("error", error);
    }

    function getSelectedImage() {
        const layer = window.PhotoCookLayerManager?.getSelectedLayer();
        return layer?.img && layer.type !== "text" ? layer : null;
    }

    function updateButtons() {
        const ready = !!pending && !processing;

        $("bg-tb-apply").disabled = processing || (!pending && !resetPending);
        $("bg-tb-cancel").disabled = processing;
        $("bg-tb-reset").disabled = processing ||
            (!pending && !activeLayer?.bgMask && !resetPending);
    }

    function createPanel() {
        panel = document.createElement("section");
        panel.id = "bg-sub-toolbar";
        panel.hidden = true;


    panel.innerHTML = `
        <div class="bg-tb-header">
            <div>
                <h3>BACKGROUND REMOVER</h3>
                <p>Manual background editing</p>
            </div>
            <div class="bg-tb-window-actions">
                <button id="bg-tb-minimize" type="button" title="Minimize" hidden>−</button>
                <button id="bg-tb-close" type="button" aria-label="Close">×</button>
            </div>
        </div>
        <div id="bg-tb-window-body">

        <div class="bg-tb-content">


                <p class="bg-tb-manual-hint">
                    Erase or restore the background directly on the main canvas.
                </p>

                <div id="bg-tb-brush-controls" hidden>
                    <div class="bg-brush-modes">
                        <button id="bg-brush-erase" type="button">Erase</button>
                        <button id="bg-brush-restore" type="button">Restore</button>
                    </div>

                    <label>
                        Size <output id="bg-brush-size-value">30</output>
                        <input id="bg-brush-size" type="range" min="1" max="150" value="30">
                    </label>

                    <label>
                        Hardness <output id="bg-brush-hardness-value">80%</output>
                        <input id="bg-brush-hardness" type="range" min="0" max="100" value="80">
                    </label>

                    <label>
                        Opacity <output id="bg-brush-opacity-value">100%</output>
                        <input id="bg-brush-opacity" type="range" min="0" max="100" value="100">
                    </label>
                </div>

            <div class="bg-tb-status-area" aria-live="polite">
                <span id="bg-tb-status">Ready</span>
                <progress id="bg-tb-progress" max="100" hidden></progress>
            </div>
        </div>

        <div class="bg-tb-actions">
            <button id="bg-tb-reset" type="button">Reset</button>
            <button id="bg-tb-cancel" type="button">Close</button>
            <button id="bg-tb-apply" type="button">Apply</button>
        </div>
        </div>
    `;


        document.body.appendChild(panel);

        $("bg-tb-minimize").addEventListener("click", toggleManualMinimize);
        initManualDragging();
        $("bg-tb-close").addEventListener("click", close);
        $("bg-tb-cancel").addEventListener("click", close);
        $("bg-tb-apply").addEventListener("click", apply);
        $("bg-tb-reset").addEventListener("click", reset);
        $("bg-brush-erase").addEventListener("click", () => updateBrushMode("erase"));
        $("bg-brush-restore").addEventListener("click", () => updateBrushMode("restore"));

        ["size", "hardness", "opacity"].forEach(name => {
            const input = $(`bg-brush-${name}`);
            const output = $(`bg-brush-${name}-value`);

            input.addEventListener("input", () => {
                PhotoCookBGBrush.configure({ [name]: Number(input.value) });
                output.textContent = input.value + (name === "size" ? "" : "%");
            });
        });
    }


function redrawPendingMask() {
    if (!activeLayer || !pending) return;
    window.PhotoCookEngine?.setBGPreview(activeLayer, pending);
}

function stopCanvasBrush() {
    window.PhotoCookBGBrush?.detach();
    window.PhotoCookInteraction?.setBGBrushEditing?.(false);
}

function cloneMask(data) {
    if (!data) return null;

    return {
        mask: new Uint8Array(data.mask),
        width: data.width,
        height: data.height
    };
}

function saveMaskToHistory(mask, label, beforeMask = null) {
    if (!activeLayer) return false;

    const layer = activeLayer;
    const layers = window.PhotoCookLayerManager?.getLayers() || [];

    if (!layers.includes(layer)) return false;

    const save = () => {
        if (mask) {
            layer.bgMask = cloneMask(mask);
        } else {
            delete layer.bgMask;
        }
    };

    if (window.PhotoCookHistory) {
        const result = window.PhotoCookHistory.run(label, save);

        if (result === false) {
            if (beforeMask) {
                pending = cloneMask(beforeMask);
                window.PhotoCookBGBrush?.setMask(pending);
                redrawPendingMask();
            }

            setStatus("Finish the current edit before changing the background mask.", null, true);
            return false;
        }
    } else {
        save();
    }

    window.PhotoCookInteraction?.redrawCanvas?.();
    return true;
}

    function refreshBrushFromLayer() {
        if (!activeLayer) return;

        const image = activeLayer.img;
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;

        const source = activeLayer.bgMask || {
            mask: new Uint8Array(width * height).fill(255),
            width,
            height
        };

        pending = cloneMask(source);

        // Reload the exact restored mask into the brush.
        window.PhotoCookBGBrush?.setMask(pending);
        brushInitialized = true;
        resetPending = false;

        // Make the restored layer mask authoritative.
        window.PhotoCookEngine?.clearBGPreview();
        window.PhotoCookEngine?.setBGPreview(activeLayer, pending);


        updateButtons();
    }

    window.addEventListener("photocook:history:restored", () => {
        if (!activeLayer || activeMode !== "manual") return;

        refreshBrushFromLayer();
    });

    function startCanvasBrush() {
        const brush = window.PhotoCookBGBrush;
        const canvas = $("canvas");
        const controls = $("bg-tb-brush-controls");

        if (!brush || !canvas || !activeLayer || !pending) {
            console.error("[PhotoCook BG] Manual brush initialization failed.", {
                brushAvailable: !!brush,
                canvasAvailable: !!canvas,
                layerAvailable: !!activeLayer,
                maskAvailable: !!pending
            });
            return;
        }

        // Show controls immediately.
        controls.hidden = false;

        if (!brushInitialized) {
            brush.setMask(pending);
            brushInitialized = true;
        }

        window.PhotoCookInteraction?.setBGBrushEditing?.(true);

        try {
            brush.attach(
                canvas,
                maskData => {
                    pending = cloneMask(maskData);
                    updateButtons();
                    redrawPendingMask();
                },
                activeLayer,
                stroke => {
                    pending = cloneMask(stroke.after);

                    const beforeMask = {
                        mask: new Uint8Array(stroke.before),
                        width: stroke.after.width,
                        height: stroke.after.height
                    };

                    const saved = saveMaskToHistory(
                        stroke.after,
                        "Background brush stroke",
                        beforeMask
                    );

                    if (saved) {

                        updateButtons();
                    }
                }
            );

            redrawPendingMask();

        } catch (error) {
            console.error("[PhotoCook BG] Manual brush attachment failed:", error);
            setStatus(error.message || "Unable to initialize manual brush.", null, true);
            window.PhotoCookInteraction?.setBGBrushEditing?.(false);
        }
    }

    function discardPendingPreview() {
        stopCanvasBrush();
        window.PhotoCookEngine?.clearBGPreview();
    }


    function updateManualWindow() {
    const manual = activeMode === "manual";

    panel.classList.toggle("bg-floating-manual", manual);
    panel.classList.toggle("bg-minimized", manual && manualMinimized);

    $("bg-tb-minimize").hidden = !manual;
    $("bg-tb-window-body").hidden = manual && manualMinimized;
    $("bg-tb-minimize").textContent = manualMinimized ? "□" : "−";

    if (manual) {
        const workspace = $("canvas-workspace")?.getBoundingClientRect();
        const width = Math.min(320, window.innerWidth - 20);

        panel.style.width = `${width}px`;

        if (!floatingPosition) {
            floatingPosition = {
                x: Math.max(10, (workspace?.right || window.innerWidth) - width - 20),
                y: Math.max(10, (workspace?.top || 70) + 65)
            };
        }

        panel.style.left = `${floatingPosition.x}px`;
        panel.style.top = `${floatingPosition.y}px`;
    } else {
        panel.style.left = "";
        panel.style.top = "";
        panel.style.width = "";
    }
}

function toggleManualMinimize() {
    if (activeMode !== "manual") return;
    manualMinimized = !manualMinimized;
    updateManualWindow();
}

function initManualDragging() {
    const header = panel.querySelector(".bg-tb-header");

    header.addEventListener("pointerdown", e => {
        if (activeMode !== "manual" || e.button !== 0 ||
            e.target.closest("button")) return;

        e.preventDefault();
        e.stopPropagation();

        floatingDrag = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY
        };

        header.setPointerCapture(e.pointerId);
    });

    header.addEventListener("pointermove", e => {
        if (!floatingDrag || e.pointerId !== floatingDrag.id) return;

        const dx = e.clientX - floatingDrag.x;
        const dy = e.clientY - floatingDrag.y;
        const rect = panel.getBoundingClientRect();

        floatingPosition = {
            x: Math.max(0, Math.min(window.innerWidth - rect.width,
                (floatingPosition?.x ?? rect.left) + dx)),
            y: Math.max(0, Math.min(window.innerHeight - rect.height,
                (floatingPosition?.y ?? rect.top) + dy))
        };

        floatingDrag.x = e.clientX;
        floatingDrag.y = e.clientY;

        panel.style.left = `${floatingPosition.x}px`;
        panel.style.top = `${floatingPosition.y}px`;
    });

    const stopDragging = () => { floatingDrag = null; };
    header.addEventListener("pointerup", stopDragging);
    header.addEventListener("pointercancel", stopDragging);
}

    function updateBrushMode(mode) {
        const brush = window.PhotoCookBGBrush;
        brush.configure({ mode });

        $("bg-brush-erase").classList.toggle("active", mode === "erase");
        $("bg-brush-restore").classList.toggle("active", mode === "restore");
    }

    

    function ensureManualMask() {
        if (!activeLayer?.img || !window.PhotoCookBGMask) return false;
        if (pending) return true;

        const image = activeLayer.img;
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;

        if (!width || !height) return false;

        pending = {
            mask: new Uint8Array(width * height).fill(255),
            width,
            height
        };

        brushInitialized = false;
        resetPending = false;
        return true;
    }

    function initializeBrush() {
        if (!pending || !activeLayer) return;

        stopCanvasBrush();

        const brush = window.PhotoCookBGBrush;
        if (!brush) return;

        brush.setMask(pending);
        brushInitialized = true;

        updateBrushMode("erase");
        startCanvasBrush();
    }

    function open() {
        if (processing) return;

        window.PhotoCookMarquee?.cancel();
        window.PhotoCookToolState?.open("bg-remover");

        stopCanvasBrush();
        window.PhotoCookBGBrush?.destroy();
        window.PhotoCookEngine?.clearBGPreview();

        activeLayer = getSelectedImage();
        pending = null;
        brushInitialized = false;
        resetPending = false;

        activeMode = "manual";
        manualMinimized = false;
        floatingPosition = null;

        panel.hidden = false;
        updateManualWindow();

        if (!activeLayer) {
            setStatus("Select an image layer first.", null, true);
            updateButtons();
            return;
        }

        if (activeLayer.bgMask) {
            pending = cloneMask(activeLayer.bgMask);
        }

        ensureManualMask();
        initializeBrush();

        setStatus(
            activeLayer.bgMask
                ? "Existing background mask loaded."
                : "Paint on the image using Erase or Restore."
        );

        updateButtons();
    }


    function close() {
        if (processing) return;

        discardPendingPreview();
        window.PhotoCookBGBrush?.destroy();

        brushInitialized = false;
        resetPending = false;
        pending = null;
        activeLayer = null;

        $("bg-tb-brush-controls").hidden = true;
        panel.hidden = true;

        if (window.PhotoCookToolState?.activeTool === "bg-remover") {
            window.PhotoCookToolState.close();
        }
    }


    function apply() {
        if (processing || !activeLayer) return;

        const layers = window.PhotoCookLayerManager?.getLayers() || [];

        if (!layers.includes(activeLayer)) {
            setStatus("The selected layer no longer exists.", null, true);
            return;
        }

        close();
    }

    function reset() {
        if (processing || !activeLayer) return;

        const image = activeLayer.img;
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;

        if (!width || !height) {
            setStatus("Invalid image dimensions.", null, true);
            return;
        }

        const previousMask = cloneMask(activeLayer.bgMask);

        pending = {
            mask: new Uint8Array(width * height).fill(255),
            width,
            height
        };

        if (!saveMaskToHistory(
            null,
            "Reset background mask",
            previousMask
        )) {
            return;
        }

        window.PhotoCookBGBrush?.setMask(pending);
        brushInitialized = true;
        resetPending = false;


        startCanvasBrush();

        setStatus("Background mask reset.");
        updateButtons();
    }


    function init(buttonId = "bg-remover") {
        const button = $(buttonId);

        if (!button) {
            console.warn("[PhotoCook BG] Toolbar button not found.");
            return;
        }

        if (panel) return;

        createPanel();

        button.addEventListener("click", () => {
            if (panel.hidden) open();
            else close();
        });

        updateButtons();
    }

    return Object.freeze({
        init,
        open,
        close,
        isOpen: () => Boolean(panel && !panel.hidden),
        getPendingMask: () => pending
    });
})();
