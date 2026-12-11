
/* PhotoCook — Layer Manager + Shared Working Image Pipeline */
window.PhotoCookLayerManager = (() => {
    'use strict';

    const MAX_WORKING_DIMENSION = 2048;
    let imageLayers = [];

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
    }

    function clearLayerSelection(layer) {
        window.PhotoCookSelectionEngine?.destroyLayer?.(layer);
    }

    function getLayers() {
        return imageLayers;
    }

    function notifyLayersChanged() {
        document.dispatchEvent(
            new CustomEvent('photocook:layers:refresh')
        );
    }

    function addLayer(sourceImage, canvasWidth, canvasHeight) {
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

    function getSelectedLayer() {
        return imageLayers.find(layer => layer.isSelected) || null;
    }

    function deselectAll() {
        imageLayers.forEach(layer => {
            layer.isSelected = false;
        });
    }

    /*
     * Replace the image content of the selected layer.
     * This is for operations that genuinely create a new base image.
     * Crop/export handling will be connected separately so a crop can
     * be rendered from the original source rather than the preview.
     */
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

    function removeLayer(targetLayer) {
        const index = imageLayers.indexOf(targetLayer);
        if (index === -1) return false;

        clearLayerSelection(targetLayer);
        invalidateProcessors(targetLayer);

        imageLayers.splice(index, 1);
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
        imageLayers.forEach(layer => {
            clearLayerSelection(layer);
            invalidateProcessors(layer);
        });

        imageLayers = [];
        notifyLayersChanged();
    }

    return {
        MAX_WORKING_DIMENSION,
        getLayers,
        addLayer,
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
        clearLayers
    };
})();
