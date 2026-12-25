
/* PhotoCook — Interaction Module (Selection Tool Integrated) */
window.PhotoCookInteraction = (() => {
    'use strict';

    let canvasElement = null;
    let canvasViewport = null;
    let canvasWorkspace = null;
    let guideOverlayCanvas = null;
    let guideOverlayCtx = null;

    let isDraggingHandle = false;
    let isDraggingLayer = false;
    let bgBrushEditing = false;
    let activeSectionImageLayer = null;
    let zoomLevel = 1;
    let activeTransformType = null;
    let activeTransformLayer = null;

    // Centralized Undo/Redo tracking
    let interactionHistoryActive = false;
    let interactionHistoryChanged = false;

    function beginInteractionHistory(label) {
        if (interactionHistoryActive) return;

        interactionHistoryActive =
            Boolean(window.PhotoCookHistory?.beginTransaction(label));

        interactionHistoryChanged = false;
    }

    function markInteractionHistoryChanged() {
        if (interactionHistoryActive) {
            interactionHistoryChanged = true;
        }
    }

    function finishInteractionHistory() {
        if (!interactionHistoryActive) return;

        if (interactionHistoryChanged) {
            window.PhotoCookHistory?.commitTransaction();
        } else {
            window.PhotoCookHistory?.cancelTransaction();
        }

        interactionHistoryActive = false;
        interactionHistoryChanged = false;
    }


    const TRANSFORM_HANDLE_RADIUS = 30;
    const ROTATION_HANDLE_OFFSET = 100;
    const MIN_ZOOM = 0.25;
    const MAX_ZOOM = 5;
    const ZOOM_STEP = 0.25;

    let panX = 0;
    let panY = 0;
    let panEnabled = false;
    let isPanning = false;
    let panStartX = 0;
    let panStartY = 0;
    let activePanTouchId = null;
    let activeLayerForHandle = null;
    let dragStartX = 0;
    let dragStartY = 0;

    function isSelectionActive() {
        return Boolean(
            window.PhotoCookSelectionInteraction?.active
        );
    }

    function rotatePoint(x, y, angle) {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        return {
            x: x * cos - y * sin,
            y: x * sin + y * cos
        };
    }

    function getTransformPoints(layer) {
        const angle = (Number(layer.rotation) || 0) * Math.PI / 180;
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;

        function worldPoint(x, y) {
            const point = rotatePoint(x, y, angle);

            return {
                x: cx + point.x,
                y: cy + point.y
            };
        }

        return {
            nw: worldPoint(-layer.width / 2, -layer.height / 2),
            ne: worldPoint(layer.width / 2, -layer.height / 2),
            sw: worldPoint(-layer.width / 2, layer.height / 2),
            se: worldPoint(layer.width / 2, layer.height / 2),

            top: worldPoint(0, -layer.height / 2),

            rotation: worldPoint(
                0,
                -layer.height / 2 - ROTATION_HANDLE_OFFSET
            ),

            bottom: worldPoint(0, layer.height / 2),

            move: worldPoint(
                0,
                layer.height / 2 + 215
            )
        };
    }

    function drawTransformHandle(ctx, point, radius = TRANSFORM_HANDLE_RADIUS) {
        ctx.save();

        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);

        ctx.fillStyle = '#ffffff';
        ctx.fill();

        ctx.lineWidth = 7;
        ctx.strokeStyle = '#2563eb';
        ctx.stroke();

        ctx.restore();
    }


    function createGuideOverlay() {
        if (!canvasElement || !canvasViewport) return;

        if (!guideOverlayCanvas) {
            guideOverlayCanvas = document.createElement('canvas');
            guideOverlayCanvas.id = 'photocook-smart-guides';

            guideOverlayCanvas.style.cssText = `
                position: absolute;
                left: 0;
                top: 0;
                display: block;
                pointer-events: none;
                z-index: 50;
            `;

            canvasViewport.appendChild(guideOverlayCanvas);
            guideOverlayCtx = guideOverlayCanvas.getContext('2d');
        }

        // Match the main canvas drawing resolution.
        guideOverlayCanvas.width = canvasElement.width;
        guideOverlayCanvas.height = canvasElement.height;

        // Match its displayed CSS dimensions.
        guideOverlayCanvas.style.width = canvasElement.style.width;
        guideOverlayCanvas.style.height = canvasElement.style.height;
    }

    function drawSmartGuides() {
        if (!guideOverlayCanvas || !guideOverlayCtx) return;

        const ctx = guideOverlayCtx;
        const guides = window.PhotoCookAutoAlign?.getGuides?.();

        ctx.clearRect(
            0,
            0,
            guideOverlayCanvas.width,
            guideOverlayCanvas.height
        );

        if (!guides || (!guides.vertical && !guides.horizontal)) return;

        ctx.save();

        if (guides.vertical) {
            const x = guideOverlayCanvas.width / 2;

            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, guideOverlayCanvas.height);
            ctx.stroke();
        }

        if (guides.horizontal) {
            const y = guideOverlayCanvas.height / 2;

            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(guideOverlayCanvas.width, y);
            ctx.stroke();
        }
        ctx.restore();
    }


    
    function redrawCanvas(isExporting = false, customOverlayCallback = null) {
        if (!canvasElement) return;

        const imageLayers =
            window.PhotoCookLayerManager?.getLayers() || [];

        if (window.PhotoCookEngine) {
            window.PhotoCookEngine.render(isExporting, targetCtx => {
                const selectionActive = isSelectionActive();

                imageLayers.forEach(layer => {
                    if (
                        layer.isSelected &&
                        layer.visible !== false &&
                        !layer.locked &&
                        !isExporting &&
                        !bgBrushEditing &&
                        !selectionActive

                    ) {
                        if (layer.isSectionImage) {
                            const sectionRect = getSectionRectForLayer(layer);

                            layer.handleBounds = null;
                            layer.resizeBounds = null;
                            layer.rotateBounds = null;

                            if (sectionRect) {
                                targetCtx.save();

                                targetCtx.strokeStyle = '#2563eb';
                                targetCtx.lineWidth = 8;

                                targetCtx.strokeRect(
                                    sectionRect.x,
                                    sectionRect.y,
                                    sectionRect.width,
                                    sectionRect.height
                                );

                                targetCtx.restore();
                            }

                            return;
                        }

                        const handleRadius = 50;


                        let handleX;
                        let handleY;

                        if (layer.type !== 'text') {
                            const points = getTransformPoints(layer);

                            // Rotated image outline.
                            targetCtx.save();

                            targetCtx.translate(
                                layer.x + layer.width / 2,
                                layer.y + layer.height / 2
                            );

                            targetCtx.rotate(
                                (Number(layer.rotation) || 0) * Math.PI / 180
                            );

                            targetCtx.strokeStyle = '#2563eb';
                            targetCtx.lineWidth = 10;

                            targetCtx.strokeRect(
                                -layer.width / 2,
                                -layer.height / 2,
                                layer.width,
                                layer.height
                            );

                            targetCtx.restore();

                            // Single resize handle at bottom-right.
                            const resizePoint = points.se;

                            layer.resizeBounds = {
                                x: resizePoint.x,
                                y: resizePoint.y,
                                radius: TRANSFORM_HANDLE_RADIUS
                            };

                            drawTransformHandle(targetCtx, resizePoint);

                            // Rotation handle and connecting line.
                            layer.rotateBounds = {
                                x: points.rotation.x,
                                y: points.rotation.y,
                                radius: TRANSFORM_HANDLE_RADIUS
                            };

                            targetCtx.beginPath();
                            targetCtx.moveTo(points.top.x, points.top.y);
                            targetCtx.lineTo(points.rotation.x, points.rotation.y);
                            targetCtx.strokeStyle = '#2563eb';
                            targetCtx.lineWidth = 8;
                            targetCtx.stroke();

                            drawTransformHandle(targetCtx, points.rotation);

                            // Copy button at the top-left corner.
                            const copyPoint = points.nw;

                            layer.copyBounds = {
                                x: copyPoint.x,
                                y: copyPoint.y,
                                radius: 45
                            };

                            targetCtx.save();

                            targetCtx.beginPath();
                            targetCtx.arc(
                                copyPoint.x,
                                copyPoint.y,
                                45,
                                0,
                                Math.PI * 2
                            );

                            targetCtx.fillStyle = '#2563eb';
                            targetCtx.fill();

                            targetCtx.strokeStyle = '#ffffff';
                            targetCtx.lineWidth = 5;
                            targetCtx.lineJoin = 'round';

                            // Two overlapping rectangles as the copy icon.
                            targetCtx.strokeRect(
                                copyPoint.x - 13,
                                copyPoint.y - 17,
                                22,
                                25
                            );

                            targetCtx.strokeRect(
                                copyPoint.x - 7,
                                copyPoint.y - 10,
                                22,
                                25
                            );

                            targetCtx.restore();

                            // Keep the existing move handle below the image.
                            handleX = points.move.x;
                            handleY = points.move.y;
                           
                            const deletePoint = points.ne;

                            layer.deleteBounds = {
                                x: deletePoint.x,
                                y: deletePoint.y,
                                radius: 45
                            };

                            targetCtx.save();

                            targetCtx.beginPath();
                            targetCtx.arc(
                                deletePoint.x,
                                deletePoint.y,
                                45,
                                0,
                                Math.PI * 2
                            );

                            targetCtx.fillStyle = '#ef4444';
                            targetCtx.fill();

                            targetCtx.strokeStyle = '#ffffff';
                            targetCtx.lineWidth = 5;
                            targetCtx.lineCap = 'round';

                            targetCtx.beginPath();
                            targetCtx.moveTo(deletePoint.x - 13, deletePoint.y - 13);
                            targetCtx.lineTo(deletePoint.x + 13, deletePoint.y + 13);

                            targetCtx.moveTo(deletePoint.x + 13, deletePoint.y - 13);
                            targetCtx.lineTo(deletePoint.x - 13, deletePoint.y + 13);

                            targetCtx.stroke();
                            targetCtx.restore();

                        } else {
                            // Keep text-layer behavior unchanged.
                            targetCtx.strokeStyle = '#2563eb';
                            targetCtx.lineWidth = 10;

                            targetCtx.strokeRect(
                                layer.x,
                                layer.y,
                                layer.width,
                                layer.height
                            );

                            handleX = layer.x + layer.width / 2;
                            handleY = layer.y + layer.height + 215;

                            layer.resizeBounds = null;
                            layer.rotateBounds = null;
                        }
                            layer.handleBounds = {
                                x: handleX,
                                y: handleY,
                                radius: handleRadius
                            };
                            
                        targetCtx.save();
                        targetCtx.shadowColor = 'rgba(0, 0, 0, 0.25)';
                        targetCtx.shadowBlur = 20;
                        targetCtx.shadowOffsetX = 0;
                        targetCtx.shadowOffsetY = 8;

                        targetCtx.beginPath();
                        targetCtx.arc(
                            handleX,
                            handleY,
                            handleRadius,
                            0,
                            Math.PI * 2
                        );
                        targetCtx.fillStyle = '#ffffff';
                        targetCtx.fill();
                        targetCtx.restore();

                        targetCtx.beginPath();
                        targetCtx.arc(
                            handleX,
                            handleY,
                            handleRadius,
                            0,
                            Math.PI * 2
                        );
                        targetCtx.strokeStyle = '#e2e8f0';
                        targetCtx.lineWidth = 8;
                        targetCtx.stroke();

                        targetCtx.strokeStyle = '#1e293b';
                        targetCtx.lineWidth = 10;
                        targetCtx.lineCap = 'round';
                        targetCtx.lineJoin = 'round';

                        const len = 35;
                        const tip = 12;

                        targetCtx.beginPath();
                        targetCtx.moveTo(handleX, handleY - len);
                        targetCtx.lineTo(handleX, handleY + len);

                        targetCtx.moveTo(handleX - tip, handleY - len + tip);
                        targetCtx.lineTo(handleX, handleY - len);
                        targetCtx.lineTo(handleX + tip, handleY - len + tip);

                        targetCtx.moveTo(handleX - tip, handleY + len - tip);
                        targetCtx.lineTo(handleX, handleY + len);
                        targetCtx.lineTo(handleX + tip, handleY + len - tip);

                        targetCtx.moveTo(handleX - len, handleY);
                        targetCtx.lineTo(handleX + len, handleY);

                        targetCtx.moveTo(handleX - len + tip, handleY - tip);
                        targetCtx.lineTo(handleX - len, handleY);
                        targetCtx.lineTo(handleX - len + tip, handleY + tip);

                        targetCtx.moveTo(handleX + len - tip, handleY - tip);
                        targetCtx.lineTo(handleX + len, handleY);
                        targetCtx.lineTo(handleX + len - tip, handleY + tip);

                        targetCtx.stroke();

                        // Text layer edit and delete controls.
                        if (layer.type === 'text') {
                            const editX = layer.x;
                            const editY = layer.y;
                            const editRadius = 45;

                            layer.editBounds = {
                                x: editX,
                                y: editY,
                                radius: editRadius
                            };

                            targetCtx.save();
                            targetCtx.beginPath();
                            targetCtx.arc(
                                editX,
                                editY,
                                editRadius,
                                0,
                                Math.PI * 2
                            );
                            targetCtx.fillStyle = '#8b5cf6';
                            targetCtx.fill();

                            targetCtx.strokeStyle = '#ffffff';
                            targetCtx.lineWidth = 4;
                            targetCtx.lineCap = 'round';
                            targetCtx.lineJoin = 'round';

                            targetCtx.beginPath();
                            targetCtx.moveTo(editX - 17, editY + 10);
                            targetCtx.lineTo(editX + 10, editY - 17);
                            targetCtx.lineTo(editX + 17, editY - 10);
                            targetCtx.lineTo(editX - 10, editY + 17);
                            targetCtx.closePath();
                            targetCtx.stroke();
                            targetCtx.restore();

                            const deleteX = layer.x + layer.width;
                            const deleteY = layer.y;
                            const deleteRadius = 45;

                            layer.deleteBounds = {
                                x: deleteX,
                                y: deleteY,
                                radius: deleteRadius
                            };

                            targetCtx.save();
                            targetCtx.beginPath();
                            targetCtx.arc(
                                deleteX,
                                deleteY,
                                deleteRadius,
                                0,
                                Math.PI * 2
                            );
                            targetCtx.fillStyle = '#ef4444';
                            targetCtx.fill();

                            targetCtx.strokeStyle = '#ffffff';
                            targetCtx.lineWidth = 5;
                            targetCtx.lineCap = 'round';

                            targetCtx.beginPath();
                            targetCtx.moveTo(deleteX - 15, deleteY - 15);
                            targetCtx.lineTo(deleteX + 15, deleteY + 15);
                            targetCtx.moveTo(deleteX + 15, deleteY - 15);
                            targetCtx.lineTo(deleteX - 15, deleteY + 15);
                            targetCtx.stroke();
                            targetCtx.restore();
                        } else {
                            layer.editBounds = null;
                        }
                        } else {
                            layer.handleBounds = null;
                            layer.deleteBounds = null;
                            layer.editBounds = null;
                            layer.resizeBounds = null;
                            layer.rotateBounds = null;
                            layer.copyBounds = null;
                        }
                });



                // Existing custom overlays.
                if (customOverlayCallback) {
                    customOverlayCallback(targetCtx);
                }


                // Selection boundary and drawing preview.
                if (!isExporting) {
                    window.PhotoCookSelectionInteraction
                        ?.renderOverlay?.(targetCtx);
                }
            });
            if (!isExporting) {
                createGuideOverlay();
                drawSmartGuides();
            }
        }
    }

    function setBGBrushEditing(enabled) {
        bgBrushEditing = Boolean(enabled);

        isDraggingHandle = false;
        isDraggingLayer = false;
        activeLayerForHandle = null;

        redrawCanvas();
        drawSmartGuides();
    }

    function isBGBrushEditing() {
        return bgBrushEditing;
    }

    function isPanEnabled() {
        return panEnabled;
    }

    function getClientCoords(e) {
        if (e.touches?.length > 0) {
            return {
                clientX: e.touches[0].clientX,
                clientY: e.touches[0].clientY
            };
        }

        if (e.changedTouches?.length > 0) {
            return {
                clientX: e.changedTouches[0].clientX,
                clientY: e.changedTouches[0].clientY
            };
        }

        return {
            clientX: e.clientX,
            clientY: e.clientY
        };
    }

    function isEventOnHeaderOrToolbar(target) {
        if (!target || !(target instanceof Element)) return false;

        return Boolean(target.closest(`
            header,
            #toolbar,
            #curves,
            #color-grading,
            #text-sub-toolbar,
            #adjust-sub-toolbar,
            #bg-sub-toolbar,
            #selection-sub-toolbar,
            #resize-sub-toolbar,
            #rotate-sub-toolbar,
            #color-grading-sub-toolbar,
            #filter-sub-toolbar,
            #curves-sub-toolbar,
            #canvas-sub-toolbar,
            .selection-minimize,
            .selection-close,
            .grading-close-btn,
            .curves-close-btn,
            .tool-panel,
            .tool-panel-header
        `));
    }

    function getCanvasMousePos(e, canvas) {
        const coords = getClientCoords(e);
        const rect = canvas.getBoundingClientRect();

        if (!rect.width || !rect.height) return null;

        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;

        return {
            x: (coords.clientX - rect.left) * scaleX,
            y: (coords.clientY - rect.top) * scaleY
        };
    }

    function isPointInsideLayer(pos, layer) {
        if (layer.type === 'text') {
            return (
                pos.x >= layer.x &&
                pos.x <= layer.x + layer.width &&
                pos.y >= layer.y &&
                pos.y <= layer.y + layer.height
            );
        }

        const angle = -(Number(layer.rotation) || 0) * Math.PI / 180;

        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;

        const dx = pos.x - cx;
        const dy = pos.y - cy;

        const localX = dx * Math.cos(angle) - dy * Math.sin(angle);
        const localY = dx * Math.sin(angle) + dy * Math.cos(angle);

        return (
            Math.abs(localX) <= layer.width / 2 &&
            Math.abs(localY) <= layer.height / 2
        );
    }


    function getPresetSectionRects() {
        const layers = window.PhotoCookLayerManager?.getLayers?.() || [];
        const canvasLayer = layers.find(layer => layer.isCanvas);

        const config = canvasLayer?.backgroundConfig;

        if (
            !canvasElement ||
            config?.type !== 'preset-divided'
        ) {
            return [];
        }

        const layouts = {
            '2-vertical': [2, 1],
            '3-vertical': [3, 1],
            '4-grid': [2, 2],
            '3-horizontal': [1, 3],
            '6-grid': [3, 2],
            '9-grid': [3, 3]
        };

        const [columns, rows] = layouts[config.layout] || [2, 1];

        const cellWidth = canvasElement.width / columns;
        const cellHeight = canvasElement.height / rows;

        const borderWidth = Math.max(
            0,
            Math.min(100, Number(config.borderWidth) || 0)
        );

        const inset = borderWidth / 2;

        return (config.sections || []).map((section, index) => {
            const column = index % columns;
            const row = Math.floor(index / columns);

            return {
                id: section.id,
                x: column * cellWidth + inset,
                y: row * cellHeight + inset,
                width: Math.max(0, cellWidth - borderWidth),
                height: Math.max(0, cellHeight - borderWidth)
            };
        });
    }

    function getSectionRectForLayer(layer) {
        if (!layer?.isSectionImage) return null;

        return getPresetSectionRects().find(
            rect => String(rect.id) === String(layer.sectionId)
        ) || null;
    }

    function findSectionAtPosition(pos) {
        return getPresetSectionRects().find(rect =>
            pos.x >= rect.x &&
            pos.x <= rect.x + rect.width &&
            pos.y >= rect.y &&
            pos.y <= rect.y + rect.height
        ) || null;
    }

    function clampSectionImagePosition(layer, rect) {
        if (!layer || !rect) return;

        const minX = rect.x + rect.width - layer.width;
        const maxX = rect.x;
        const minY = rect.y + rect.height - layer.height;
        const maxY = rect.y;

        if (layer.width <= rect.width) {
            layer.x = Math.max(
                rect.x,
                Math.min(layer.x, rect.x + rect.width - layer.width)
            );
        } else {
            layer.x = Math.max(minX, Math.min(layer.x, maxX));
        }

        if (layer.height <= rect.height) {
            layer.y = Math.max(
                rect.y,
                Math.min(layer.y, rect.y + rect.height - layer.height)
            );
        } else {
            layer.y = Math.max(minY, Math.min(layer.y, maxY));
        }
    }

    function fitSectionImageToRect(layer, rect) {
        if (!layer?.img || !rect) return;

        const imageWidth =
            layer.workingWidth ||
            layer.img.naturalWidth ||
            layer.img.width;

        const imageHeight =
            layer.workingHeight ||
            layer.img.naturalHeight ||
            layer.img.height;

        if (!imageWidth || !imageHeight) return;

        const fit = layer.sectionFit === 'contain' ? 'contain' : 'cover';

        const scaleX = rect.width / imageWidth;
        const scaleY = rect.height / imageHeight;

        const baseScale = fit === 'contain'
            ? Math.min(scaleX, scaleY)
            : Math.max(scaleX, scaleY);

        const zoom = Math.max(
            0.2,
            Math.min(5, Number(layer.sectionZoom) || 1)
        );

        layer.width = imageWidth * baseScale * zoom;
        layer.height = imageHeight * baseScale * zoom;

        layer.x = rect.x + (rect.width - layer.width) / 2;
        layer.y = rect.y + (rect.height - layer.height) / 2;

        clampSectionImagePosition(layer, rect);

        layer.handleBounds = null;
        layer.resizeBounds = null;
        layer.rotateBounds = null;
    }


    function findImageLayerAtPosition(pos, layers) {
        for (let i = layers.length - 1; i >= 0; i--) {
            const layer = layers[i];

            if (
                !layer ||
                layer.visible === false ||
                layer.type === 'text' ||
                !layer.img
            ) {
                continue;
            }

            // Preset Divide section-image selection.
            if (layer.isSectionImage) {
                const sectionRect = getSectionRectForLayer(layer);

                if (
                    sectionRect &&
                    pos.x >= sectionRect.x &&
                    pos.x <= sectionRect.x + sectionRect.width &&
                    pos.y >= sectionRect.y &&
                    pos.y <= sectionRect.y + sectionRect.height
                ) {
                    return layer;
                }

                continue;
            }

            // Normal image-layer selection.
            if (
                pos.x >= layer.x &&
                pos.x <= layer.x + layer.width &&
                pos.y >= layer.y &&
                pos.y <= layer.y + layer.height
            ) {
                return layer;
            }
        }

        return null;
    }

    function selectLayerForSelectionTool(layer, layers) {
        if (!layer) return;

        layers.forEach(item => {
            item.isSelected = item === layer;
        });

        isDraggingHandle = false;
        isDraggingLayer = false;
        activeLayerForHandle = null;
    }

    function handleSelectionStart(e, pos, layers) {
        const clickedLayer = findImageLayerAtPosition(pos, layers);

        if (clickedLayer) {
            selectLayerForSelectionTool(clickedLayer, layers);

            const started = window.PhotoCookSelectionInteraction
                ?.handleStart?.(e, pos);

            redrawCanvas();

            return Boolean(started);
        }

        // Do not allow normal layer movement while Selection Tool is active.
        isDraggingHandle = false;
        isDraggingLayer = false;
        activeLayerForHandle = null;

        return true;
    }

    function handleStart(e) {
        if (panEnabled || bgBrushEditing) return;

        if (!canvasElement || !window.PhotoCookLayerManager) return;

        const coords = getClientCoords(e);
        const target =
            document.elementFromPoint(coords.clientX, coords.clientY) ||
            e.target;

        if (isEventOnHeaderOrToolbar(target)) return;

        if (e.type === 'touchstart') {
            e.preventDefault();
        }

        const pos = getCanvasMousePos(e, canvasElement);
        if (!pos) return;

        const imageLayers = window.PhotoCookLayerManager.getLayers();

        // Text action buttons retain their existing behavior.
        const selectedTextLayers = [...imageLayers]
            .reverse()
            .filter(layer =>
                layer.type === 'text' && layer.isSelected && layer.visible !== false
            );

        const deleteLayer = selectedTextLayers.find(layer =>
            layer.deleteBounds &&
            Math.hypot(
                pos.x - layer.deleteBounds.x,
                pos.y - layer.deleteBounds.y
            ) <= layer.deleteBounds.radius
        );

        if (deleteLayer) {
            e.preventDefault();
            e.stopPropagation();

            window.PhotoCookHistory?.run('Delete text layer', () => {
                window.PhotoCookLayerManager.removeLayer(deleteLayer);
            });
            window.PhotoCookText?.onLayerDeleted?.(deleteLayer);

            isDraggingHandle = false;
            isDraggingLayer = false;
            activeLayerForHandle = null;

            redrawCanvas();
            return;
        }

        // Additional Copy button for selected image layers.
        const selectedCopyLayers = [...imageLayers]
            .reverse()
            .filter(layer =>
                layer.type !== 'text' &&
                !layer.isSectionImage &&
                layer.img &&
                layer.isSelected &&
                layer.visible !== false &&
                !layer.locked
            );

        const copyLayer = selectedCopyLayers.find(layer =>
            layer.copyBounds &&
            Math.hypot(
                pos.x - layer.copyBounds.x,
                pos.y - layer.copyBounds.y
            ) <= layer.copyBounds.radius
        );

        if (copyLayer) {
            e.preventDefault();
            e.stopPropagation();

            window.PhotoCookHistory?.run('Duplicate layer', () => {
                window.PhotoCookLayerManager.duplicateLayer(copyLayer);
            });

            isDraggingHandle = false;
            isDraggingLayer = false;
            activeLayerForHandle = null;

            redrawCanvas();
            return;
        }

        const selectedImageLayers = [...imageLayers]
            .reverse()
            .filter(layer =>
                layer.type !== 'text' &&
                !layer.isSectionImage &&
                layer.img &&
                layer.isSelected &&
                layer.visible !== false &&
                !layer.locked
            );

        const imageDeleteLayer = selectedImageLayers.find(layer =>
            layer.deleteBounds &&
            Math.hypot(
                pos.x - layer.deleteBounds.x,
                pos.y - layer.deleteBounds.y
            ) <= layer.deleteBounds.radius
        );

        if (imageDeleteLayer) {
            e.preventDefault();
            e.stopPropagation();

            window.PhotoCookHistory?.run('Delete layer', () => {
                window.PhotoCookLayerManager.removeLayer(imageDeleteLayer);
            });

            isDraggingHandle = false;
            isDraggingLayer = false;
            activeLayerForHandle = null;

            redrawCanvas();
            return;
        }

        const editLayer = selectedTextLayers.find(layer =>
            layer.editBounds &&
            Math.hypot(
                pos.x - layer.editBounds.x,
                pos.y - layer.editBounds.y
            ) <= layer.editBounds.radius
        );

        if (editLayer) {
            e.preventDefault();
            e.stopPropagation();

            isDraggingHandle = false;
            isDraggingLayer = false;
            activeLayerForHandle = null;

            window.PhotoCookText?.selectTextLayer(editLayer);
            return;
        }

        // Selection Tool takes priority over layer movement.

        if (isSelectionActive()) {
            handleSelectionStart(e, pos, imageLayers);
            return;
        }


        // Prioritize text layers over section images.
        let clickedSectionImage = null;

        // First check text layers, from top to bottom.
        let clickedTextLayer = null;

        for (let i = imageLayers.length - 1; i >= 0; i--) {
            const layer = imageLayers[i];

            if (
                !layer ||
                layer.type !== 'text' ||
                layer.visible === false
            ) {
                continue;
            }

            if (isPointInsideLayer(pos, layer)) {
                clickedTextLayer = layer;
                break;
            }
        }


        if (clickedTextLayer) {
            imageLayers.forEach(layer => {
                layer.isSelected = layer === clickedTextLayer;
                layer.handleBounds = null;
            });

            document.dispatchEvent(
                new CustomEvent('photocook:layers:refresh')
            );

            if (clickedTextLayer.locked) {
                redrawCanvas();
                return;
            }

            beginInteractionHistory('Move text layer');

            isDraggingLayer = true;
            dragStartX = pos.x;
            dragStartY = pos.y;

            redrawCanvas();
            return;
        }


        clickedSectionImage = [...imageLayers].reverse().find(layer => {
            if (
                !layer ||
                !layer.isSectionImage ||
                !layer.img ||
                layer.visible === false
            ) {
                return false;
            }

            const rect = getSectionRectForLayer(layer);

            return Boolean(
                rect &&
                pos.x >= rect.x &&
                pos.x <= rect.x + rect.width &&
                pos.y >= rect.y &&
                pos.y <= rect.y + rect.height
            );
        });

        if (clickedSectionImage) {
            imageLayers.forEach(layer => {
                layer.isSelected = layer === clickedSectionImage;
                layer.handleBounds = null;
            });

            document.dispatchEvent(
                new CustomEvent('photocook:layers:refresh')
            );

            if (clickedSectionImage.locked) {
                redrawCanvas();
                return;
            }

            beginInteractionHistory('Move section image');

            activeSectionImageLayer = clickedSectionImage;
            isDraggingLayer = true;
            dragStartX = pos.x;
            dragStartY = pos.y;

            redrawCanvas();
            return;
        }


        const transformLayer = imageLayers.find(layer =>

            layer.isSelected &&
            !layer.locked &&
            layer.type !== 'text' &&
            layer.img
        );

        if (transformLayer) {
            // Rotation handle.
            const rotationBounds = transformLayer.rotateBounds;

            if (
                rotationBounds &&
                Math.hypot(
                    pos.x - rotationBounds.x,
                    pos.y - rotationBounds.y
                ) <= rotationBounds.radius
            ) {
                e.preventDefault();
                e.stopPropagation();

                beginInteractionHistory('Rotate layer');

                activeTransformType = 'rotate';
                activeTransformLayer = transformLayer;

                window.PhotoCookRotate.start(transformLayer, pos);

                return;
            }

           // Single bottom-right resize handle.
            const resizeBounds = transformLayer.resizeBounds;

            if (
                resizeBounds &&
                Math.hypot(
                    pos.x - resizeBounds.x,
                    pos.y - resizeBounds.y
                ) <= resizeBounds.radius
            ) {
                e.preventDefault();
                e.stopPropagation();

                beginInteractionHistory('Resize layer');

                activeTransformType = 'resize';
                activeTransformLayer = transformLayer;

                window.PhotoCookResize.start(
                    transformLayer,
                    'se',
                    pos,
                    { lockAspectRatio: true }
                );

                return;
            }
        }

        // Existing layer move handle.
        const handleLayer = imageLayers.find(layer =>
            layer.isSelected &&
            layer.visible !== false &&
            !layer.locked &&
            layer.handleBounds &&
            Math.hypot(
                pos.x - layer.handleBounds.x,
                pos.y - layer.handleBounds.y
            ) <= layer.handleBounds.radius
        );

        if (handleLayer) {
            beginInteractionHistory('Move layer');

            isDraggingHandle = true;
            activeLayerForHandle = handleLayer;
            dragStartX = pos.x;
            dragStartY = pos.y;
            return;
        }


        let clickedLayer = null;

        // First check text layers.
        for (let i = imageLayers.length - 1; i >= 0; i--) {
            const layer = imageLayers[i];

            if (
                !layer ||
                layer.visible === false ||
                layer.type !== 'text'
            ) {
                continue;
            }

            if (isPointInsideLayer(pos, layer)) {
                clickedLayer = layer;
                break;
            }
        }

        // If no text layer was clicked, check other layers.
        if (!clickedLayer) {
            for (let i = imageLayers.length - 1; i >= 0; i--) {
                const layer = imageLayers[i];

                if (
                    !layer ||
                    layer.visible === false ||
                    layer.type === 'text'
                ) {
                    continue;
                }

                if (isPointInsideLayer(pos, layer)) {
                    clickedLayer = layer;
                    break;
                }
            }
        }

        if (clickedLayer) {
            if (!clickedLayer.isSelected) {
                imageLayers.forEach(layer => {
                    layer.isSelected = layer === clickedLayer;
                });
            }

            if (clickedLayer.locked) {
                isDraggingLayer = false;
                isDraggingHandle = false;
                activeLayerForHandle = null;

                redrawCanvas();
                return;
            }

            beginInteractionHistory(
                clickedLayer.type === 'text'
                    ? 'Move text layer'
                    : 'Move layer'
            );

            isDraggingLayer = true;
            dragStartX = pos.x;
            dragStartY = pos.y;

            redrawCanvas();
        }
    }

    function handleWindowStart(e) {
        if (bgBrushEditing) return;

        if (!canvasElement || !window.PhotoCookLayerManager) return;

        const coords = getClientCoords(e);
        const target =
            document.elementFromPoint(coords.clientX, coords.clientY) ||
            e.target;

        if (isEventOnHeaderOrToolbar(target)) return;

        // Keep the selected layer while the Selection Tool is active.
        if (isSelectionActive()) return;

        // Deselect layers only when clicking outside the canvas.
        if (target && !canvasElement.contains(target)) {
            let needsRedraw = false;

            window.PhotoCookLayerManager.getLayers().forEach(layer => {
                if (layer.isSelected) {
                    layer.isSelected = false;
                    needsRedraw = true;
                }
            });

            if (needsRedraw) redrawCanvas();
        }
    }

    function handleMove(e) {

        if (bgBrushEditing) return;

        // Selection drawing takes priority over layer movement.
        if (isSelectionActive()) {
            const selection = window.PhotoCookSelectionInteraction;

            if (selection?.isDrawing) {
                if (e.type === 'touchmove') {
                    e.preventDefault();
                }

                const pos = getCanvasMousePos(e, canvasElement);
                if (pos) {
                    selection.handleMove(e, pos);
                }

                return;
            }
        }

        if (
            (!activeTransformType && !isDraggingHandle && !isDraggingLayer) ||
            !canvasElement ||
            !window.PhotoCookLayerManager
        ) {
            return;
        }

        if (e.type === 'touchmove') {
            e.preventDefault();
        }

        const pos = getCanvasMousePos(e, canvasElement);
        if (!pos) return;

        // Active image transformation.
        if (activeTransformType && activeTransformLayer) {
            markInteractionHistoryChanged();

            if (activeTransformLayer.locked) {
                handleEnd(e);
                return;
            }
            if (activeTransformType === 'resize') window.PhotoCookResize.update(pos);
            else if (activeTransformType === 'rotate') window.PhotoCookRotate.update(pos);

            window.PhotoCookTransformUI?.sync(activeTransformLayer);

            redrawCanvas();
            return;
        }


        const dx = pos.x - dragStartX;
        const dy = pos.y - dragStartY;

        if (dx !== 0 || dy !== 0) {
            markInteractionHistoryChanged();
        }

        if (activeSectionImageLayer && isDraggingLayer) {
            markInteractionHistoryChanged();

            activeSectionImageLayer.x += dx;
            activeSectionImageLayer.y += dy;

            const sectionRect = getSectionRectForLayer(
                activeSectionImageLayer
            );

            clampSectionImagePosition(
                activeSectionImageLayer,
                sectionRect
            );

            dragStartX = pos.x;
            dragStartY = pos.y;

            redrawCanvas();
            return;
        }

        if (isDraggingHandle && activeLayerForHandle) {
            activeLayerForHandle.x += dx;
            activeLayerForHandle.y += dy;

            // Check positional alignment while moving the layer.
            window.PhotoCookAutoAlign?.snapPosition(
                activeLayerForHandle,
                canvasElement
            );

        } else if (isDraggingLayer) {
            window.PhotoCookLayerManager.getLayers().forEach(layer => {
                if (layer.isSelected && !layer.locked) {
                    layer.x += dx;
                    layer.y += dy;

                    // Check positional alignment while dragging.
                    window.PhotoCookAutoAlign?.snapPosition(
                        layer,
                        canvasElement
                    );
                }
            });
        }

        dragStartX = pos.x;
        dragStartY = pos.y;

        redrawCanvas();
    }


    function handleEnd(e) {

        // Finish Selection Tool drawing.
        if (isSelectionActive()) {
            const selection = window.PhotoCookSelectionInteraction;

            if (selection?.isDrawing) {
                selection.handleEnd(e);
                redrawCanvas();
            }
        }


        if (activeSectionImageLayer) {
            const pos = getCanvasMousePos(e, canvasElement);

            const destination = pos
                ? findSectionAtPosition(pos)
                : null;

            if (
                destination &&
                String(destination.id) !==
                String(activeSectionImageLayer.sectionId)
            ) {
                activeSectionImageLayer.sectionId = destination.id;

                const layers =
                    window.PhotoCookLayerManager?.getLayers?.() || [];

                const canvasLayer =
                    layers.find(layer => layer.isCanvas);

                const sections =
                    canvasLayer?.backgroundConfig?.sections || [];

                const destinationConfig = sections.find(
                    section =>
                        String(section.id) ===
                        String(destination.id)
                );

                activeSectionImageLayer.sectionFit =
                    destinationConfig?.fill?.fit === 'contain'
                        ? 'contain'
                        : 'cover';

                fitSectionImageToRect(
                    activeSectionImageLayer,
                    destination
                );

                window.PhotoCookLayerManager?.notifyLayersChanged?.();
            }
        }

        // End the active image transformation.
        if (activeTransformType === 'resize') {
            window.PhotoCookResize?.end();
        } else if (activeTransformType === 'rotate') {
            window.PhotoCookRotate?.end();
        }

        // Synchronize the Transform UI before clearing the active layer.
        if (activeTransformLayer) {
            window.PhotoCookTransformUI?.sync(activeTransformLayer);
        }

        finishInteractionHistory();

        // Reset interaction state.
        activeTransformType = null;
        activeTransformLayer = null;

        isDraggingHandle = false;
        isDraggingLayer = false;
        activeLayerForHandle = null;
        activeSectionImageLayer = null;

        window.PhotoCookAutoAlign?.reset?.();

        redrawCanvas();
        drawSmartGuides();
    }

    function handleSectionImageWheel(e) {
        if (
            !canvasElement ||
            !window.PhotoCookLayerManager ||
            isSelectionActive()
        ) {
            return;
        }

        const layer = window.PhotoCookLayerManager
            .getLayers()
            .find(item =>
                item.isSectionImage &&
                item.isSelected &&
                item.visible !== false &&
                !item.locked
            );

        if (!layer) return;

        const pos = getCanvasMousePos(e, canvasElement);
        if (!pos) return;

        const rect = getSectionRectForLayer(layer);

        if (
            !rect ||
            pos.x < rect.x ||
            pos.x > rect.x + rect.width ||
            pos.y < rect.y ||
            pos.y > rect.y + rect.height
        ) {
            return;
        }

        e.preventDefault();

        window.PhotoCookHistory?.run('Zoom section image', () => {
            const currentZoom = Number(layer.sectionZoom) || 1;
            const zoomChange = e.deltaY < 0 ? 1.08 : 0.92;

            layer.sectionZoom = Math.max(
                0.2,
                Math.min(5, currentZoom * zoomChange)
            );

            fitSectionImageToRect(layer, rect);
        });

        redrawCanvas();
    }

    function handleDoubleClick(e) {
        if (!isSelectionActive()) return;

        const selection = window.PhotoCookSelectionInteraction;

        if (selection?.mode !== 'polygon') return;

        const pos = getCanvasMousePos(e, canvasElement);
        if (!pos) return;

        e.preventDefault();

        selection.handleDoubleClick(e, pos);
        redrawCanvas();
    }

    function updateViewport() {
        if (!canvasViewport) return;

        canvasViewport.style.transform =
            `translate(${panX}px, ${panY}px) scale(${zoomLevel})`;

        const zoomLabel = document.getElementById('zoom-level');

        if (zoomLabel) {
            zoomLabel.textContent = `${Math.round(zoomLevel * 100)}%`;
        }
    }

    function setZoom(value) {
        zoomLevel = Math.max(
            MIN_ZOOM,
            Math.min(MAX_ZOOM, value)
        );

        updateViewport();
    }

    function setPanMode(enabled) {
        panEnabled = Boolean(enabled);

        isPanning = false;
        activePanTouchId = null;

        handleEnd();

        const button = document.getElementById('pan-toggle');

        button?.classList.toggle('active', panEnabled);
        button?.setAttribute('aria-pressed', String(panEnabled));

        if (canvasViewport) {
            canvasViewport.style.cursor =
                panEnabled ? 'grab' : '';
        }
    }

    function startPan(e) {
        if (!panEnabled || isPanning) return;
        if (e.type === 'mousedown' && e.button !== 0) return;

        const touch = e.changedTouches?.[0];
        const point = touch || e;

        if (!Number.isFinite(point.clientX)) return;

        e.preventDefault();
        e.stopPropagation();

        isPanning = true;
        activePanTouchId = touch ? touch.identifier : null;

        panStartX = point.clientX;
        panStartY = point.clientY;

        canvasViewport.style.cursor = 'grabbing';
    }

    function movePan(e) {
        if (!isPanning) return;

        let point = e;

        if (activePanTouchId !== null) {
            point = Array.from(e.touches || []).find(
                touch => touch.identifier === activePanTouchId
            );

            if (!point) return;
        } else if (e.type !== 'mousemove') {
            return;
        }

        e.preventDefault();

        panX += point.clientX - panStartX;
        panY += point.clientY - panStartY;

        panStartX = point.clientX;
        panStartY = point.clientY;

        updateViewport();
    }

    function endPan(e) {
        if (!isPanning) return;

        if (activePanTouchId !== null && e?.changedTouches) {
            const ended = Array.from(e.changedTouches).some(
                touch => touch.identifier === activePanTouchId
            );

            if (!ended) return;
        }

        isPanning = false;
        activePanTouchId = null;

        if (canvasViewport) {
            canvasViewport.style.cursor =
                panEnabled ? 'grab' : '';
        }
    }

    function initZoomControls() {
        canvasViewport = document.getElementById('canvas-viewport');
        canvasWorkspace = document.getElementById('canvas-workspace');

        if (!canvasViewport || !canvasWorkspace) return;

        document.getElementById('zoom-in')?.addEventListener(
            'click',
            () => setZoom(zoomLevel + ZOOM_STEP)
        );

        document.getElementById('zoom-out')?.addEventListener(
            'click',
            () => setZoom(zoomLevel - ZOOM_STEP)
        );

        document.getElementById('zoom-fit')?.addEventListener(
            'click',
            () => {
                panX = 0;
                panY = 0;
                setZoom(1);
            }
        );

        document.getElementById('pan-toggle')?.addEventListener(
            'click',
            () => setPanMode(!panEnabled)
        );

        canvasViewport.addEventListener('mousedown', startPan);
        canvasViewport.addEventListener(
            'touchstart',
            startPan,
            { passive: false }
        );

        window.addEventListener('mousemove', movePan);
        window.addEventListener('touchmove', movePan, { passive: false });

        window.addEventListener('mouseup', endPan);
        window.addEventListener('touchend', endPan);
        window.addEventListener('touchcancel', endPan);

        updateViewport();
    }

    function init(canvas) {
        if (!canvas || canvasElement === canvas) return;

        canvasElement = canvas;

        initZoomControls();

        function fitCanvasToWorkspace() {
            if (!canvasElement || !canvasWorkspace) return;

            const maxWidth = window.innerWidth * 0.85;
            const maxHeight = window.innerHeight * 0.68;

            const scale = Math.min(
                maxWidth / canvasElement.width,
                maxHeight / canvasElement.height,
                1
            );

            canvasElement.style.width =
                `${canvasElement.width * scale}px`;

            canvasElement.style.height =
                `${canvasElement.height * scale}px`;
        }

        fitCanvasToWorkspace();

        window.addEventListener('resize', fitCanvasToWorkspace);

        isDraggingHandle = false;
        isDraggingLayer = false;

        canvasElement.addEventListener('mousedown', handleStart);
        canvasElement.addEventListener(
            'touchstart',
            handleStart,
            { passive: false }
        );

        canvasElement.addEventListener(
            'dblclick',
            handleDoubleClick
        );

        canvasElement.addEventListener(
            'wheel',
            handleSectionImageWheel,
            { passive: false }
        );

        window.addEventListener('mousedown', handleWindowStart);
        window.addEventListener(
            'touchstart',
            handleWindowStart,
            { passive: false }
        );

        window.addEventListener('mousemove', handleMove);
        window.addEventListener(
            'touchmove',
            handleMove,
            { passive: false }
        );

        window.addEventListener('mouseup', handleEnd);
        window.addEventListener('touchend', handleEnd);
        window.addEventListener('touchcancel', handleEnd);
    }

    return {
        init,
        redrawCanvas,
        setBGBrushEditing,
        isBGBrushEditing,
        setZoom,
        setPanMode,
        isPanEnabled
    };
})();
