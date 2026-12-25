
/* PhotoCook — Layer Manager + Shared Working Image Pipeline */
window.PhotoCookLayerManager = (() => {
    'use strict';

    const MAX_WORKING_DIMENSION = 2048;
    let imageLayers = [];
    let canvasWidth = 0;
    let canvasHeight = 0;

    function getImageSize(image) {
        return {
            width: image?.naturalWidth || image?.videoWidth || image?.width || 0,
            height: image?.naturalHeight || image?.videoHeight || image?.height || 0
        };
    }

    function createWorkingImage(source, maxDimension = MAX_WORKING_DIMENSION) {
        if (!source) return null;

        const { width, height } = getImageSize(source);
        if (!width || !height) return null;

        const scale = Math.min(1, maxDimension / Math.max(width, height));
        const workingWidth = Math.max(1, Math.round(width * scale));
        const workingHeight = Math.max(1, Math.round(height * scale));

        // Avoid creating another canvas when the source already fits.
        if (workingWidth === width && workingHeight === height) {
            return source;
        }

        const canvas = document.createElement('canvas');
        canvas.width = workingWidth;
        canvas.height = workingHeight;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('Unable to create the PhotoCook working image.');
        }

        ctx.drawImage(source, 0, 0, workingWidth, workingHeight);

        return canvas;
    }

    function invalidateProcessors(layer) {
        window.PhotoCookAdjustProcessor?.invalidate?.(layer);
        window.PhotoCookFilterProcessor?.invalidate?.(layer);
        window.PhotoCookColorGradingProcessor?.invalidate?.(layer);
        window.PhotoCookCurvesProcessor?.invalidate?.(layer);
    }

    function clearLayerSelection(layer) {
        window.PhotoCookSelectionEngine?.destroyLayer?.(layer);
    }

    function getLayers() {
        return imageLayers;
    }

    function ensureCanvasLayer(width, height) {
        let canvasLayer = imageLayers.find(layer => layer.isCanvas);

        if (canvasLayer) {
            canvasLayer.width = width;
            canvasLayer.height = height;

            if (!canvasLayer.backgroundConfig) {
                canvasLayer.backgroundConfig = {
                    type: 'solid',
                    color: canvasLayer.background || '#ffffff'
                };
            }

            
            canvasWidth = width;
            canvasHeight = height;
            return canvasLayer;
        }

        canvasLayer = {
            type: 'canvas',
            isCanvas: true,
            name: 'Canvas',

            x: 0,
            y: 0,
            width,
            height,

            background: '#ffffff',
            backgroundConfig: {
                type: 'solid',
                color: '#ffffff'
            },
            visible: true,
            locked: true,
            isSelected: false,
            

            handleBounds: null
        };

        // Canvas must always be the bottommost layer.
        imageLayers.unshift(canvasLayer);

        canvasWidth = width;
        canvasHeight = height;

        notifyLayersChanged();

        return canvasLayer;
    }

    function notifyLayersChanged() {
        document.dispatchEvent(
            new CustomEvent('photocook:layers:refresh')
        );
    }

    function addLayerInternal(sourceImage, canvasWidth, canvasHeight) {
        if (!sourceImage) return null;

        
        const originalSize = getImageSize(sourceImage);
        if (!originalSize.width || !originalSize.height) return null;

        let workingImage;

        try {
            workingImage = createWorkingImage(sourceImage);
        } catch (error) {
            console.error('[PhotoCook] Working image creation failed:', error);
            return null;
        }

        if (!workingImage) return null;

        const workingSize = getImageSize(workingImage);
        const scale = Math.min(
            canvasWidth / workingSize.width,
            canvasHeight / workingSize.height
        );

        const drawWidth = workingSize.width * scale;
        const drawHeight = workingSize.height * scale;
        const x = (canvasWidth - drawWidth) / 2;
        const y = (canvasHeight - drawHeight) / 2;

        imageLayers.forEach(layer => {
            layer.isSelected = false;
        });

        const newLayer = {
            // Editing and preview use this capped image.
            img: workingImage,

            // Keep the untouched source for full-resolution export.
            originalImg: sourceImage,

            originalWidth: originalSize.width,
            originalHeight: originalSize.height,
            workingWidth: workingSize.width,
            workingHeight: workingSize.height,
            workingScale: workingSize.width / originalSize.width,

            x,
            y,
            width: drawWidth,
            height: drawHeight,
            isSelected: true,
            handleBounds: null,

            imageRevision: 1,
            filterRevision: 0,

            adjustments: {},
            regionAdjustments: [],

            filters: [],
            activeFilter: 'none',
            filterIntensity: 100,
            regionFilters: [],

            colorGrading: {},
            regionColorGrading: []
        };

        imageLayers.push(newLayer);
        notifyLayersChanged();

        return newLayer;
    }

    function addLayer(sourceImage, canvasWidth, canvasHeight) {
        const history = window.PhotoCookHistory;

        if (!history) {
            return addLayerInternal(
                sourceImage,
                canvasWidth,
                canvasHeight
            );
        }

        const started = history.beginTransaction('Add Image');

        if (!started) {
            console.warn(
                '[PhotoCook History] Could not start Add Image transaction. Another transaction is active.'
            );

            return addLayerInternal(
                sourceImage,
                canvasWidth,
                canvasHeight
            );
        }

        try {
            const layer = addLayerInternal(
                sourceImage,
                canvasWidth,
                canvasHeight
            );

            if (layer) {
                history.commitTransaction();
            } else {
                history.cancelTransaction();
            }

            return layer;

        } catch (error) {
            history.cancelTransaction();
            throw error;
        }
    }


    function addSectionImageLayer(sourceImage, canvasWidth, canvasHeight, sectionId, sectionRect, fit = 'cover') {
        if (!sourceImage || !sectionRect) {
            console.error('[PhotoCook Layers] Missing section image or section rectangle.');
            return null;
        }

        const originalSize = getImageSize(sourceImage);

        if (!originalSize.width || !originalSize.height) {
            console.error('[PhotoCook Layers] Invalid section image dimensions.');
            return null;
        }

        ensureCanvasLayer(canvasWidth, canvasHeight);

        const workingImage = createWorkingImage(sourceImage);

        const workingSize = getImageSize(workingImage);

        if (!workingSize.width || !workingSize.height) {
            console.error('[PhotoCook Layers] Could not create working image.');
            return null;
        }

        const sectionWidth = sectionRect.width;
        const sectionHeight = sectionRect.height;

        if (sectionWidth <= 0 || sectionHeight <= 0) {
            console.error('[PhotoCook Layers] Invalid section dimensions.');
            return null;
        }

        const normalizedFit = fit === 'contain' ? 'contain' : 'cover';

        const scaleX = sectionWidth / workingSize.width;
        const scaleY = sectionHeight / workingSize.height;

        const displayScale = normalizedFit === 'cover'
            ? Math.max(scaleX, scaleY)
            : Math.min(scaleX, scaleY);

        const displayWidth = workingSize.width * displayScale;
        const displayHeight = workingSize.height * displayScale;

        // Deselect existing layers.
        imageLayers.forEach(layer => {
            layer.isSelected = false;
            layer.handleBounds = null;
        });

        const layer = {
            id: 'section-image-' + Date.now() + '-' + imageLayers.length,

            img: workingImage,
            originalImg: sourceImage,

            originalWidth: originalSize.width,
            originalHeight: originalSize.height,

            workingWidth: workingSize.width,
            workingHeight: workingSize.height,

            workingScale: workingSize.width / originalSize.width,

            x: sectionRect.x + (sectionWidth - displayWidth) / 2,
            y: sectionRect.y + (sectionHeight - displayHeight) / 2,

            width: displayWidth,
            height: displayHeight,

            rotation: 0,

            isSelected: true,
            isSectionImage: true,
            sectionId: sectionId,

            sectionFit: normalizedFit,
            sectionZoom: 1,
            sectionOffsetX: 0,
            sectionOffsetY: 0,

            handleBounds: null,

            imageRevision: 1,
            filterRevision: 0,

            adjustments: {},
            regionAdjustments: [],

            filters: [],
            activeFilter: 'none',
            filterIntensity: 100,
            regionFilters: [],

            colorGrading: {},
            regionColorGrading: []
        };

        imageLayers.push(layer);

        notifyLayersChanged();

        return layer;
    }

    function getSelectedLayer() {
        return imageLayers.find(layer => layer.isSelected) || null;
    }

    function deselectAll() {
        imageLayers.forEach(layer => {
            layer.isSelected = false;
        });
    }

    function updateSelectedLayerImage(newSource, newWidth, newHeight) {
        const layer = getSelectedLayer();
        if (!layer || !newSource) return false;

        const oldSize = getImageSize(layer.img);
        const newSize = getImageSize(newSource);

        if (!newSize.width || !newSize.height) return false;

        let workingImage;

        try {
            workingImage = createWorkingImage(newSource);
        } catch (error) {
            console.error('[PhotoCook] Working image update failed:', error);
            return false;
        }

        if (!workingImage) return false;

        // The image content has changed, so old pixel selections are invalid.
        clearLayerSelection(layer);

        layer.originalImg = newSource;
        layer.img = workingImage;

        layer.originalWidth = newSize.width;
        layer.originalHeight = newSize.height;

        const workingSize = getImageSize(workingImage);
        layer.workingWidth = workingSize.width;
        layer.workingHeight = workingSize.height;
        layer.workingScale = workingSize.width / newSize.width;

        if (Number.isFinite(newWidth) && newWidth > 0) {
            layer.width = newWidth;
        }

        if (Number.isFinite(newHeight) && newHeight > 0) {
            layer.height = newHeight;
        }

        layer.imageRevision = (layer.imageRevision || 0) + 1;

        invalidateProcessors(layer);

        return true;
    }

    function getOriginalImage(layer) {
        return layer?.originalImg || layer?.img || null;
    }

    function getWorkingImage(layer) {
        return layer?.img || null;
    }

    function addTextLayer(textConfig, canvasWidth, canvasHeight) {
        if (!textConfig) return null;

        imageLayers.forEach(layer => {
            layer.isSelected = false;
        });

        const tempCanvas = document.createElement('canvas');
        const tempCtx = tempCanvas.getContext('2d');

        const fontSize = textConfig.fontSize || 48;
        const fontFamily = textConfig.fontFamily || 'Arial';

        tempCtx.font = `${fontSize}px ${fontFamily}`;

        const textMetrics = tempCtx.measureText(
            textConfig.text || 'Your paragraph text'
        );

        const textWidth = textMetrics.width;
        const textHeight = fontSize;

        textConfig.x = (canvasWidth / 2) - (textWidth / 2);
        textConfig.y = (canvasHeight / 2) - (textHeight / 2);
        textConfig.width = textWidth;
        textConfig.height = textHeight;
        textConfig.isSelected = true;

        imageLayers.push(textConfig);
        notifyLayersChanged();

        return textConfig;
    }

    function duplicateLayer(targetLayer) {
        if (
            !targetLayer ||
            targetLayer.isCanvas ||
            !targetLayer.img ||
            targetLayer.type === 'text' ||
            targetLayer.isSectionImage
        ) {
            return null;
        }

        // Deselect existing layers.
        imageLayers.forEach(layer => {
            layer.isSelected = false;
        });

        // Create an independent copy of the layer's settings.
        const duplicatedLayer = {
            ...targetLayer,

            id: 'image-copy-' + Date.now() + '-' + imageLayers.length,

            x: targetLayer.x + 30,
            y: targetLayer.y + 30,

            isSelected: true,

            handleBounds: null,
            deleteBounds: null,
            editBounds: null,
            resizeBounds: null,
            rotateBounds: null,

            // Keep the same image sources, but independent editing settings.
            adjustments: { ...(targetLayer.adjustments || {}) },
            regionAdjustments: structuredClone(targetLayer.regionAdjustments || []),

            filters: structuredClone(targetLayer.filters || []),
            regionFilters: structuredClone(targetLayer.regionFilters || []),

            colorGrading: { ...(targetLayer.colorGrading || {}) },
            regionColorGrading: structuredClone(targetLayer.regionColorGrading || []),

            imageRevision: 1,
            filterRevision: 0
        };

        imageLayers.push(duplicatedLayer);

        notifyLayersChanged();

        return duplicatedLayer;
    }

    function removeLayer(targetLayer) {
        if (!targetLayer || targetLayer.isCanvas) return false;

        const index = imageLayers.indexOf(targetLayer);
        if (index === -1) return false;

        clearLayerSelection(targetLayer);
        invalidateProcessors(targetLayer);

        imageLayers.splice(index, 1);
        notifyLayersChanged();

        return true;
    }

    function restoreLayers(restoredLayers) {
        if (!Array.isArray(restoredLayers)) return false;

        // Clean up layers that are being removed by the restoration.
        imageLayers.forEach(layer => {
            if (!restoredLayers.includes(layer)) {
                clearLayerSelection(layer);
                invalidateProcessors(layer);
            }
        });

        // Restore the exact layer references and ordering.
        imageLayers = [...restoredLayers];

        // Restore the manager's internal canvas dimensions.
        const canvasLayer = imageLayers.find(layer => layer.isCanvas);

        if (canvasLayer) {
            canvasWidth = canvasLayer.width || 0;
            canvasHeight = canvasLayer.height || 0;
        }

        // Reset derived handles and invalidate cached processing.
        imageLayers.forEach(layer => {
            layer.handleBounds = null;
            invalidateProcessors(layer);
        });

        notifyLayersChanged();

        return true;
    }

    function getSelectedLayerAdjustments() {
        const layer = getSelectedLayer();
        if (!layer || !layer.img) return null;

        return { ...(layer.adjustments || {}) };
    }

    function updateSelectedLayerAdjustments(newAdjustments) {
        const layer = getSelectedLayer();

        if (
            !layer ||
            !layer.img ||
            !newAdjustments ||
            typeof newAdjustments !== 'object'
        ) {
            return false;
        }

        layer.adjustments = {
            ...(layer.adjustments || {}),
            ...newAdjustments
        };

        invalidateProcessors(layer);
        return true;
    }

    function resetSelectedLayerAdjustments() {
        const layer = getSelectedLayer();
        if (!layer || !layer.img) return false;

        layer.adjustments = {};
        invalidateProcessors(layer);
        return true;
    }

    function clearLayers() {
        finishTextHistory();
        
        imageLayers.forEach(layer => {
            clearLayerSelection(layer);
            invalidateProcessors(layer);
        });

        imageLayers = [];

        if (canvasWidth && canvasHeight) {
            ensureCanvasLayer(canvasWidth, canvasHeight);
        }

        notifyLayersChanged();
    }

    return {
        MAX_WORKING_DIMENSION,
        getLayers,
        ensureCanvasLayer,
        addLayer,
        addSectionImageLayer,
        addTextLayer,
        getSelectedLayer,
        deselectAll,
        updateSelectedLayerImage,
        getSelectedLayerAdjustments,
        updateSelectedLayerAdjustments,
        resetSelectedLayerAdjustments,
        getOriginalImage,
        getWorkingImage,
        createWorkingImage,
        removeLayer,
        duplicateLayer,
        restoreLayers,
        clearLayers,
        notifyLayersChanged
    };
})();
