/* PhotoCook — Core Processing & Rendering Engine */
window.PhotoCookEngine = (() => {
    'use strict';
 
    let canvasRef = null;
    let ctxRef = null;

    const bgRenderCache = new WeakMap();
    function invalidateBGRenderCache(layer) {
        if (layer) {
            bgRenderCache.delete(layer);
        }
    }
        let bgPreviewLayer = null;
        let bgPreviewMask = null;
        let bgPreviewRevision = 0;

    function setBGPreview(layer, maskData) {
        if (bgPreviewLayer) {
            invalidateBGRenderCache(bgPreviewLayer);
        }

        bgPreviewLayer = layer || null;
        bgPreviewMask = maskData
            ? {
                mask: new Uint8Array(maskData.mask),
                width: maskData.width,
                height: maskData.height
            }
            : null;

        bgPreviewRevision++;

        invalidateBGRenderCache(bgPreviewLayer);

        window.PhotoCookInteraction?.redrawCanvas?.();
    }

        function clearBGPreview() {
            invalidateBGRenderCache(bgPreviewLayer);

            bgPreviewLayer = null;
            bgPreviewMask = null;
            bgPreviewRevision++;

            window.PhotoCookInteraction?.redrawCanvas?.();
        }


    function getMaskedImage(layer, processedImage) {
        const isPreview = layer === bgPreviewLayer && bgPreviewMask;
        const maskData = isPreview ? bgPreviewMask : layer.bgMask;

        if (!maskData || !window.PhotoCookBGMask) {
            return processedImage;
        }

        const { mask, width, height } = maskData;
        const cached = bgRenderCache.get(layer);
        const revision = isPreview ? bgPreviewRevision : 0;

        if (
            cached &&
            cached.image === processedImage &&
            cached.mask === mask &&
            cached.width === width &&
            cached.height === height &&
            cached.revision === revision
        ) {
            return cached.result;
        }

        const result = window.PhotoCookBGMask.apply(
            processedImage,
            mask,
            width,
            height
        );

        bgRenderCache.set(layer, {
            image: processedImage,
            mask,
            width,
            height,
            revision,
            result
        });

        return result;
    }


    function renderCanvasBackground(ctx, layer) {
        const width = canvasRef.width;
        const height = canvasRef.height;

        const config = layer.backgroundConfig || {
            type: 'solid',
            color: layer.background || '#ffffff'
        };

        ctx.save();
        ctx.clearRect(0, 0, width, height);

        // Apply Canvas Studio background transparency.
        const canvasOpacity = Math.max(
            0,
            Math.min(100, Number(config.opacity ?? 100))
        );

        ctx.globalAlpha *= canvasOpacity / 100;

        function getPresetLayout(layout, width, height) {
            const layouts = {
                '2-vertical': [2, 1],
                '3-vertical': [3, 1],
                '4-grid': [2, 2],
                '3-horizontal': [1, 3],
                '6-grid': [3, 2],
                '9-grid': [3, 3]
            };

            const [columns, rows] = layouts[layout] || [2, 1];
            const cellWidth = width / columns;
            const cellHeight = height / rows;

            return {
                columns,
                rows,
                cells: Array.from({ length: columns * rows }, (_, index) => {
                    const column = index % columns;
                    const row = Math.floor(index / columns);

                    return {
                        x: column * cellWidth,
                        y: row * cellHeight,
                        width: cellWidth,
                        height: cellHeight
                    };
                })
            };
        }

        function drawPresetSection(ctx, section, rect) {
            const fill = section?.fill || {
                type: 'solid',
                color: '#ffffff'
            };

            ctx.save();

            const sectionOpacity = Math.max(
                0,
                Math.min(100, Number(section?.opacity ?? 100))
            );

            ctx.globalAlpha *= sectionOpacity / 100;

            ctx.beginPath();
            ctx.rect(rect.x, rect.y, rect.width, rect.height);
            ctx.clip();

            if (fill.type === 'gradient') {
                const color1 = fill.color1 || '#3b82f6';
                const color2 = fill.color2 || '#8b5cf6';
                const angle = (Number(fill.angle) || 90) * Math.PI / 180;

                const dx = Math.cos(angle) * rect.width / 2;
                const dy = Math.sin(angle) * rect.height / 2;

                const gradient = ctx.createLinearGradient(
                    rect.x + rect.width / 2 - dx,
                    rect.y + rect.height / 2 - dy,
                    rect.x + rect.width / 2 + dx,
                    rect.y + rect.height / 2 + dy
                );

                gradient.addColorStop(0, color1);
                gradient.addColorStop(1, color2);

                ctx.fillStyle = gradient;
                ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

            } else if (fill.type === 'image') {
                const image = fill.image;

                if (image && image.complete && image.naturalWidth) {
                    const fit = fill.fit || 'cover';

                    const scale = fit === 'contain'
                        ? Math.min(
                            rect.width / image.naturalWidth,
                            rect.height / image.naturalHeight
                        )
                        : Math.max(
                            rect.width / image.naturalWidth,
                            rect.height / image.naturalHeight
                        );

                    const drawWidth = image.naturalWidth * scale;
                    const drawHeight = image.naturalHeight * scale;

                    ctx.drawImage(
                        image,
                        rect.x + (rect.width - drawWidth) / 2,
                        rect.y + (rect.height - drawHeight) / 2,
                        drawWidth,
                        drawHeight
                    );
                } else {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
                }

            } else {
                ctx.fillStyle = fill.color || '#ffffff';
                ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
            }

            ctx.restore();
        }

        function renderPresetDivided(ctx, config, width, height) {
            const layout = getPresetLayout(config.layout, width, height);
            const sections = config.sections || [];

            layout.cells.forEach((rect, index) => {
                drawPresetSection(ctx, sections[index], rect);
            });

            const borderWidth = Math.max(
                0,
                Math.min(100, Number(config.borderWidth) || 0)
            );

            if (borderWidth > 0) {
                ctx.save();
                ctx.strokeStyle = config.borderColor || '#ffffff';
                ctx.lineWidth = borderWidth;

                for (let column = 1; column < layout.columns; column++) {
                    const x = width * column / layout.columns;

                    ctx.beginPath();
                    ctx.moveTo(x, 0);
                    ctx.lineTo(x, height);
                    ctx.stroke();
                }

                for (let row = 1; row < layout.rows; row++) {
                    const y = height * row / layout.rows;

                    ctx.beginPath();
                    ctx.moveTo(0, y);
                    ctx.lineTo(width, y);
                    ctx.stroke();
                }

                ctx.strokeRect(0, 0, width, height);
                ctx.restore();
            }
        }


        switch (config.type) {
            case 'transparent':
                // Keep the canvas transparent.
                break;

            case 'gradient': {
                const colors = config.colors || [
                    { color: '#ffffff', position: 0 },
                    { color: '#000000', position: 100 }
                ];

                let gradient;

                if (config.gradientType === 'radial') {
                    gradient = ctx.createRadialGradient(
                        width / 2, height / 2, 0,
                        width / 2, height / 2,
                        Math.max(width, height) / 2
                    );
                } else {
                    const angle = (Number(config.angle) || 0) * Math.PI / 180;
                    const dx = Math.cos(angle) * width / 2;
                    const dy = Math.sin(angle) * height / 2;

                    gradient = ctx.createLinearGradient(
                        width / 2 - dx,
                        height / 2 - dy,
                        width / 2 + dx,
                        height / 2 + dy
                    );
                }

                colors.forEach(stop => {
                    gradient.addColorStop(
                        Math.max(0, Math.min(1, Number(stop.position) / 100)),
                        stop.color
                    );
                });

                ctx.fillStyle = gradient;
                ctx.fillRect(0, 0, width, height);
                break;
            }


            case 'preset-divided': {
                renderPresetDivided(ctx, config, width, height);
                break;
            }

            case 'divided': {
                const sections = config.sections || [];
                const direction = config.direction || 'vertical';
                const count = sections.length;

                sections.forEach((section, index) => {
                    ctx.fillStyle = section.color || '#ffffff';

                    if (direction === 'horizontal') {
                        const sectionHeight = height / count;
                        ctx.fillRect(0, index * sectionHeight, width, sectionHeight);
                    } else {
                        const sectionWidth = width / count;
                        ctx.fillRect(index * sectionWidth, 0, sectionWidth, height);
                    }
                });
                break;
            }

            case 'image': {
                const image = config.image;

                if (image && image.complete && image.naturalWidth) {
                    const fit = config.fit || 'cover';
                    const scale = fit === 'contain'
                        ? Math.min(width / image.naturalWidth, height / image.naturalHeight)
                        : Math.max(width / image.naturalWidth, height / image.naturalHeight);

                    const drawWidth = image.naturalWidth * scale;
                    const drawHeight = image.naturalHeight * scale;

                    const x = (width - drawWidth) / 2;
                    const y = (height - drawHeight) / 2;

                    ctx.drawImage(image, x, y, drawWidth, drawHeight);
                }
                break;
            }

            case 'solid':
            default:
                ctx.fillStyle = config.color || layer.background || '#ffffff';
                ctx.fillRect(0, 0, width, height);
                break;
        }

        ctx.restore();
    }

    function init(canvas) {
        canvasRef = canvas;
        ctxRef = canvas.getContext('2d');

        window.PhotoCookLayerManager?.ensureCanvasLayer?.(
            canvas.width,
            canvas.height
        );
    }

    function render(isExporting = false, overlayCallback = null) {
        if (!canvasRef || !ctxRef) return;

        ctxRef.clearRect(0, 0, canvasRef.width, canvasRef.height);

        const layers =
            window.PhotoCookLayerManager?.getLayers?.() || [];

        const canvasLayer = layers.find(layer => layer.isCanvas);

        // 1. Render canvas background first.
        if (canvasLayer && canvasLayer.visible !== false) {
            renderCanvasBackground(ctxRef, canvasLayer);
        }

        // 2. Render image and text layers above the background.
        layers.forEach(layer => {
            if (
                !layer ||
                layer.isCanvas ||
                layer.visible === false
            ) {
                return;
            }

            if (layer.type === 'text') {
                ctxRef.save();

                const fontSize = layer.fontSize || 48;
                const lines = String(layer.text || '').split(/\r\n|\r|\n/);
                const lineHeight =
                    fontSize * 1.2 + (layer.lineSpacing || 0);

                const paddingX = 20;
                const paddingY = 10;

                ctxRef.font =
                    `${layer.isItalic ? 'italic ' : ''}${layer.isBold ? 'bold ' : ''}${fontSize}px "${layer.fontFamily || 'Arial'}"`;

                if ('letterSpacing' in ctxRef) {
                    ctxRef.letterSpacing =
                        `${layer.letterSpacing || 0}px`;
                }

                const textWidth = Math.max(
                    0,
                    ...lines.map(line => ctxRef.measureText(line).width)
                );

                layer.width = Math.max(
                    40,
                    textWidth + paddingX * 2
                );

                layer.height = Math.max(
                    20,
                    fontSize * 1.2 +
                    (lines.length - 1) * lineHeight +
                    paddingY * 2
                );

                layer.textPaddingX = paddingX;
                layer.textPaddingY = paddingY;

                ctxRef.restore();
            }

            drawLayer(ctxRef, layer);
        });

        // 3. Render interaction overlays.
        if (
            !isExporting &&
            typeof overlayCallback === 'function'
        ) {
            overlayCallback(ctxRef);
        }
    }

    function drawTextLabel(ctx, layer, lines, fontSize, lineHeight, paddingX, paddingY, align, textX) {
        if (!layer.labelEnabled || layer.labelPreset === 'none') return;

        const preset = layer.labelPreset || 'rectangle';
        const color = layer.labelColor || '#ffff00';
        const color2 = layer.labelColor2 || '#8b5cf6';
        const pad = Math.max(0, Number(layer.labelPadding ?? 12));
        const radius = Math.max(0, Number(layer.labelRadius ?? 12));
        const opacity = Math.max(0, Math.min(100, Number(layer.labelOpacity ?? 100))) / 100;
        if (opacity <= 0 || !lines.some(line => line.length)) return;

        const widths = lines.map(line => ctx.measureText(line).width);
        const width = Math.max(...widths, 0);
        const textHeight = fontSize * 1.2 + (lines.length - 1) * lineHeight;
        const x = align === 'center' ? textX - width / 2 - pad : align === 'right' ? textX - width - pad : textX - pad;
        const y = paddingY - pad;
        const w = Math.max(1, width + pad * 2);
        const h = Math.max(1, textHeight + pad * 2);
        const r = Math.min(radius, w / 2, h / 2);

        function roundedRect(x, y, w, h, r) {
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
        }

        function polygon(points) {
            ctx.beginPath();
            ctx.moveTo(points[0][0], points[0][1]);
            points.slice(1).forEach(p => ctx.lineTo(p[0], p[1]));
            ctx.closePath();
        }

        ctx.save();
        ctx.globalAlpha *= opacity;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, Math.min(5, fontSize * 0.07));
        ctx.lineJoin = 'round';
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;

        switch (preset) {
            case 'rounded':
                roundedRect(x, y, w, h, r);
                ctx.fill();
                break;

            case 'pill':
                roundedRect(x, y, w, h, h / 2);
                ctx.fill();
                break;

            case 'outline':
                roundedRect(x, y, w, h, r);
                ctx.stroke();
                break;

            case 'underline':
                ctx.fillRect(x, y + h - Math.max(3, fontSize * 0.12), w, Math.max(3, fontSize * 0.12));
                break;

            case 'highlight':
                ctx.fillRect(x, y + h * 0.35, w, h * 0.65);
                break;

            case 'side-accent':
                ctx.save();
                ctx.globalAlpha *= 0.18;
                ctx.fillRect(x, y, w, h);
                ctx.restore();
                ctx.fillRect(x, y, Math.max(4, fontSize * 0.12), h);
                break;

            case 'ribbon': {
                const cut = Math.min(w * 0.12, h * 0.25);
                polygon([[x, y], [x + w, y], [x + w - cut, y + h / 2], [x + w, y + h], [x, y + h], [x + cut, y + h / 2]]);
                ctx.fill();
                break;
            }

            case 'gradient': {
                const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
                gradient.addColorStop(0, color);
                gradient.addColorStop(1, color2);
                ctx.fillStyle = gradient;
                roundedRect(x, y, w, h, r);
                ctx.fill();
                break;
            }

            case 'speech': {
                const tail = Math.min(18, h * 0.3);
                roundedRect(x, y, w, h, r);
                ctx.fill();
                polygon([[x + pad, y + h - 1], [x + pad, y + h + tail], [x + pad + tail, y + h - 1]]);
                ctx.fill();
                break;
            }

            case 'sticker':
                ctx.save();
                ctx.strokeStyle = color2;
                ctx.lineWidth = Math.max(4, fontSize * 0.14);
                roundedRect(x, y, w, h, r);
                ctx.stroke();
                ctx.restore();
                roundedRect(x, y, w, h, r);
                ctx.fill();
                break;

            case 'double-border':
                roundedRect(x, y, w, h, r);
                ctx.stroke();
                ctx.save();
                ctx.lineWidth = Math.max(1, ctx.lineWidth / 2);
                roundedRect(x + 6, y + 6, Math.max(1, w - 12), Math.max(1, h - 12), Math.max(0, r - 6));
                ctx.stroke();
                ctx.restore();
                break;

            case 'neon':
                ctx.save();
                ctx.shadowColor = color;
                ctx.shadowBlur = 12 + fontSize * 0.3;
                ctx.lineWidth = 3;
                roundedRect(x, y, w, h, r);
                ctx.stroke();
                ctx.restore();
                break;

            case 'glass':
                ctx.save();
                ctx.globalAlpha *= 0.25;
                roundedRect(x, y, w, h, r);
                ctx.fill();
                ctx.restore();
                ctx.save();
                ctx.strokeStyle = color2;
                ctx.lineWidth = 1.5;
                roundedRect(x, y, w, h, r);
                ctx.stroke();
                ctx.restore();
                break;

            case 'marker':
                polygon([
                    [x, y + h * 0.25], [x + w, y + h * 0.12],
                    [x + w * 0.97, y + h * 0.9], [x + w * 0.03, y + h]
                ]);
                ctx.fill();
                break;

            case 'slanted': {
                const offset = Math.min(16, w * 0.12);
                polygon([[x + offset, y], [x + w, y], [x + w - offset, y + h], [x, y + h]]);
                ctx.fill();
                break;
            }

            case 'cut-corners': {
                const cut = Math.min(16, w * 0.12, h * 0.25);
                polygon([
                    [x + cut, y], [x + w - cut, y], [x + w, y + cut],
                    [x + w, y + h - cut], [x + w - cut, y + h],
                    [x + cut, y + h], [x, y + h - cut], [x, y + cut]
                ]);
                ctx.fill();
                break;
            }

            case 'bracket': {
                const arm = Math.min(15, w * 0.15);
                ctx.beginPath();
                ctx.moveTo(x + arm, y);
                ctx.lineTo(x, y);
                ctx.lineTo(x, y + h);
                ctx.lineTo(x + arm, y + h);
                ctx.moveTo(x + w - arm, y);
                ctx.lineTo(x + w, y);
                ctx.lineTo(x + w, y + h);
                ctx.lineTo(x + w - arm, y + h);
                ctx.stroke();
                break;
            }

            case 'top-bottom':
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + w, y);
                ctx.moveTo(x, y + h);
                ctx.lineTo(x + w, y + h);
                ctx.stroke();
                break;

            case 'banner': {
                const cut = Math.min(18, w * 0.12);
                polygon([[x, y], [x + w, y], [x + w - cut, y + h / 2], [x + w, y + h], [x, y + h], [x + cut, y + h / 2]]);
                ctx.fill();
                ctx.save();
                ctx.strokeStyle = color2;
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.restore();
                break;
            }

            case 'rectangle':
            default:
                ctx.fillRect(x, y, w, h);
                break;
        }

        ctx.restore();
    }

    function getSectionImageRect(layer) {
        if (!layer?.isSectionImage || layer.sectionId == null) return null;

        const layers = window.PhotoCookLayerManager?.getLayers?.() || [];
        const canvasLayer = layers.find(item => item.isCanvas);

        if (!canvasLayer || !canvasRef) return null;

        const config = canvasLayer.backgroundConfig;
        if (config?.type !== 'preset-divided') return null;

        const layouts = {
            '2-vertical': [2, 1],
            '3-vertical': [3, 1],
            '4-grid': [2, 2],
            '3-horizontal': [1, 3],
            '6-grid': [3, 2],
            '9-grid': [3, 3]
        };

        const [columns, rows] = layouts[config.layout] || [2, 1];
        const sections = config.sections || [];

        const sectionIndex = sections.findIndex(
            section => String(section.id) === String(layer.sectionId)
        );

        if (sectionIndex < 0 || sectionIndex >= columns * rows) return null;

        const cellWidth = canvasRef.width / columns;
        const cellHeight = canvasRef.height / rows;

        const column = sectionIndex % columns;
        const row = Math.floor(sectionIndex / columns);

        const borderWidth = Math.max(
            0,
            Math.min(100, Number(config.borderWidth) || 0)
        );

        const inset = borderWidth / 2;

        return {
            x: column * cellWidth + inset,
            y: row * cellHeight + inset,
            width: Math.max(1, cellWidth - borderWidth),
            height: Math.max(1, cellHeight - borderWidth)
        };
    }
    
    function drawLayer(ctx, layer) {
        if (!layer || layer.visible === false) return;
        ctx.save();

        if (layer.type === 'text') {
            ctx.translate(layer.x, layer.y);
            if (layer.rotation) ctx.rotate(layer.rotation * Math.PI / 180);

            // Apply opacity to the complete text layer.
            ctx.globalAlpha = Math.max(0, Math.min(100, Number(layer.opacity ?? 100))) / 100;

            const fontSize = layer.fontSize || 48;
            const lines = String(layer.text || '').split(/\r\n|\r|\n/);
            const lineHeight = fontSize * 1.2 + (layer.lineSpacing || 0);
            
            const paddingX = layer.textPaddingX ?? 20;
            const paddingY = layer.textPaddingY ?? 10;
            const align = layer.align || 'left';

            ctx.font = `${layer.isItalic ? 'italic ' : ''}${layer.isBold ? 'bold ' : ''}${fontSize}px "${layer.fontFamily || 'Arial'}"`;
            ctx.textBaseline = 'top';
            ctx.textAlign = align;
            ctx.lineJoin = 'round';

            if ('letterSpacing' in ctx) ctx.letterSpacing = `${layer.letterSpacing || 0}px`;

            const textX = align === 'center' ? layer.width / 2 : align === 'right' ? layer.width - paddingX : paddingX;
            const fillColor = layer.fill || '#000000';
            const strokeColor = layer.strokeColor || '#000000';
            const strokeWidth = Number(layer.strokeWidth) || 0;

            // Convert a hex color to RGBA
            function toRGBA(hex, opacity) {
                const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
                if (!match) return hex;

                let value = match[1];
                if (value.length === 3) value = value.split('').map(c => c + c).join('');

                const r = parseInt(value.slice(0, 2), 16);
                const g = parseInt(value.slice(2, 4), 16);
                const b = parseInt(value.slice(4, 6), 16);

                return `rgba(${r}, ${g}, ${b}, ${opacity})`;
            }

            // Shadow settings
            const shadowEnabled = layer.shadowEnabled === true;
            const shadowOpacity = Math.max(0, Math.min(100, Number(layer.shadowOpacity ?? 50))) / 100;
            const shadowColor = toRGBA(layer.shadowColor || '#000000', shadowOpacity);
            const shadowX = Number(layer.shadowOffsetX) || 0;
            const shadowY = Number(layer.shadowOffsetY) || 0;
            const shadowBlur = Math.max(0, Number(layer.shadowBlur) || 0);

            // Glow settings
            const glowEnabled = layer.glowEnabled === true;
            const glowIntensity = Math.max(0, Math.min(100, Number(layer.glowIntensity) || 0)) / 100;
            const glowColor = layer.glowColor || '#8b5cf6';
            const glowType = layer.glowType || 'soft';

            // Draw the label behind all text lines and effects.
            drawTextLabel(ctx, layer, lines, fontSize, lineHeight, paddingX, paddingY, align, textX);

            lines.forEach((line, index) => {
                const textY = paddingY + index * lineHeight;
                if (!line.length) return;

                // 1. Shadow
                if (shadowEnabled && shadowOpacity > 0) {
                    ctx.save();

                    ctx.shadowColor = shadowColor;
                    ctx.shadowOffsetX = shadowX;
                    ctx.shadowOffsetY = shadowY;
                    ctx.shadowBlur = shadowBlur;

                    // Draw the shadow without permanently covering the text
                    ctx.fillStyle = fillColor;
                    ctx.fillText(line, textX, textY);

                    ctx.restore();
                }

                // 2. Glow
                if (glowEnabled && glowIntensity > 0) {
                    ctx.save();

                    ctx.shadowOffsetX = 0;
                    ctx.shadowOffsetY = 0;
                    ctx.shadowColor = glowColor;

                    if (glowType === 'soft') {
                        ctx.shadowBlur = 10 + glowIntensity * 50;
                        ctx.globalAlpha = glowIntensity;
                        ctx.fillStyle = glowColor;
                        ctx.fillText(line, textX, textY);
                    } else if (glowType === 'strong') {
                        ctx.shadowBlur = 10 + glowIntensity * 35;
                        ctx.fillStyle = glowColor;

                        for (let i = 0; i < 3; i++) {
                            ctx.globalAlpha = glowIntensity * 0.65;
                            ctx.fillText(line, textX, textY);
                        }
                    } else if (glowType === 'outline') {
                        ctx.shadowBlur = 5 + glowIntensity * 30;
                        ctx.strokeStyle = glowColor;
                        ctx.lineWidth = Math.max(1, glowIntensity * 8);
                        ctx.globalAlpha = glowIntensity;
                        ctx.strokeText(line, textX, textY);
                    }

                    ctx.restore();
                }

                // 3. Original text and border
                ctx.save();

                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;

                ctx.fillStyle = fillColor;
                ctx.strokeStyle = strokeColor;
                ctx.lineWidth = strokeWidth;

                if (strokeWidth > 0) ctx.strokeText(line, textX, textY);
                ctx.fillText(line, textX, textY);

                ctx.restore();

                // 4. Underline
                if (layer.isUnderline) {
                    ctx.save();

                    const width = ctx.measureText(line).width;
                    const startX = align === 'center' ? textX - width / 2 : align === 'right' ? textX - width : textX;
                    const underlineY = textY + fontSize + 2;

                    ctx.beginPath();
                    ctx.strokeStyle = fillColor;
                    ctx.lineWidth = Math.max(1, fontSize / 15);
                    ctx.moveTo(startX, underlineY);
                    ctx.lineTo(startX + width, underlineY);
                    ctx.stroke();

                    ctx.restore();
                }
            });
        } else {

                let sectionRect = null;

                if (layer.isSectionImage) {
                    sectionRect = getSectionImageRect(layer);

                    if (!sectionRect) {
                        ctx.restore();
                        return;
                    }

                    // Get opacity from the section this image belongs to.
                    const layers = window.PhotoCookLayerManager?.getLayers?.() || [];
                    const canvasLayer = layers.find(item => item.isCanvas);
                    const sections = canvasLayer?.backgroundConfig?.sections || [];

                    const linkedSection = sections.find(
                        section => String(section.id) === String(layer.sectionId)
                    );

                    const sectionOpacity = Math.max(
                        0,
                        Math.min(100, Number(linkedSection?.opacity ?? 100))
                    );

                    ctx.globalAlpha *= sectionOpacity / 100;

                    ctx.beginPath();
                    ctx.rect(
                        sectionRect.x,
                        sectionRect.y,
                        sectionRect.width,
                        sectionRect.height
                    );
                    ctx.clip();

                    const offsetX = Number(layer.sectionOffsetX) || 0;
                    const offsetY = Number(layer.sectionOffsetY) || 0;

                    ctx.translate(
                        layer.x + layer.width / 2 + offsetX,
                        layer.y + layer.height / 2 + offsetY
                    );
                } else {
                    ctx.translate(
                        layer.x + layer.width / 2,
                        layer.y + layer.height / 2
                    );
                }

            if (layer.rotation) {
                ctx.rotate(layer.rotation * Math.PI / 180);
            }

            // Run each processor safely. A failure in one tool must not
            // prevent the remaining layer or canvas from rendering.
            function runProcessor(name, processor, input) {
                if (typeof processor !== 'function') return input;

                try {
                    return processor(input) || input;
                } catch (error) {
                    console.error(`[PhotoCook ${name}] Processing failed:`, error);
                    return input;
                }
            }

            // 1. Adjustments
            const adjustedImage = runProcessor(
                'Adjust',
                image => window.PhotoCookAdjustProcessor?.getProcessedImage?.(layer),
                layer.img
            );


            const filteredImage = runProcessor(
                'Filters',
                image => window.PhotoCookFilterProcessor?.getProcessedImage?.(layer, image),
                adjustedImage
            );

            const gradedImage = runProcessor(
                'Color Grading',
                image => window.PhotoCookColorGradingProcessor?.getProcessedImage?.(layer, image),
                filteredImage
            );

            const curvedImage = runProcessor(
                'Curves',
                image => window.PhotoCookCurvesProcessor?.getProcessedImage?.(layer, image),
                gradedImage
            );

            let finalImage = curvedImage;

            try {
                finalImage = getMaskedImage(layer, curvedImage) || curvedImage;
            } catch (error) {
                console.error('[PhotoCook BG] Mask rendering failed:', error);
                finalImage = curvedImage;
            }
            const canvasFilters = [
                layer.filterString,
                layer.filterPresetString
            ].filter(value =>
                typeof value === 'string' &&
                value.trim() &&
                value.trim() !== 'none'
            );

            ctx.filter = canvasFilters.length
                ? canvasFilters.join(' ')
                : 'none';


                try {
                    if (finalImage) {
                        ctx.drawImage(
                            finalImage,
                            -layer.width / 2,
                            -layer.height / 2,
                            layer.width,
                            layer.height
                        );
                    }
                } catch (error) {
                    console.error('[PhotoCook Engine] Layer drawing failed:', error);
                }
            }

            // Restore canvas state for both text and image layers.
            ctx.restore();
        }




    /**
     * Tool Action: Apply Cropped Image to Active Layer
     */
    function applyCrop(newImg, newWidth, newHeight, targetLayer = null) {
        if (!window.PhotoCookLayerManager) return;

        const layer = targetLayer || window.PhotoCookLayerManager.getSelectedLayer();
        if (!layer || !newImg || newWidth <= 0 || newHeight <= 0) return;

        const oldWidth = layer.width;
        const oldHeight = layer.height;

        const scaleX = newWidth / (layer.img.naturalWidth || layer.img.width);
        const scaleY = newHeight / (layer.img.naturalHeight || layer.img.height);

        layer.img = newImg;
        
        layer.imageRevision = (layer.imageRevision || 0) + 1;

        window.PhotoCookAdjustProcessor?.invalidate?.(layer);
        window.PhotoCookFilterProcessor?.invalidate?.(layer);
        window.PhotoCookColorGradingProcessor?.invalidate?.(layer);
        window.PhotoCookCurvesProcessor?.invalidate?.(layer);

        layer.width = oldWidth * scaleX;
        layer.height = oldHeight * scaleY; 

        layer.x += (oldWidth - layer.width) / 2;
        layer.y += (oldHeight - layer.height) / 2;

        layer.handleBounds = null;

        if (window.PhotoCookInteraction?.redrawCanvas) {
            window.PhotoCookInteraction.redrawCanvas();
        } else {
            render();
        }
    }

    function applyFilterToSelectedLayer(filters = {}) {
        if (!window.PhotoCookLayerManager) return;

        const selectedLayer = window.PhotoCookLayerManager.getSelectedLayer();
        if (!selectedLayer) return;

        const { brightness = 100, contrast = 100, blur = 0, saturate = 100 } = filters;
        
        selectedLayer.filterString = `brightness(${brightness}%) contrast(${contrast}%) blur(${blur}px) saturate(${saturate}%)`;
        render();
    }

    /*Tool Action: Rotate Active Layer by degrees*/
    function rotateSelectedLayer(deg = 90) {
        if (!window.PhotoCookLayerManager) return;

        const selectedLayer = window.PhotoCookLayerManager.getSelectedLayer();
        if (!selectedLayer) return;

        selectedLayer.rotation = ((selectedLayer.rotation || 0) + deg) % 360;
        render();
    }


    /**
     * Render only an image layer for transparent image export.
     * Keeps the original layer object so adjustment/filter caches remain valid.
     */
    function renderImageLayer(layer = null) {
        if (!window.PhotoCookLayerManager) return null;

        const target = layer || window.PhotoCookLayerManager.getSelectedLayer();

        if (!target || target.type === 'text' || !target.img) {
            console.warn('[PhotoCook Export] Select an image layer first.');
            return null;
        }

        const image = target.img;
        const imageWidth = image.naturalWidth || image.videoWidth || image.width;
        const imageHeight = image.naturalHeight || image.videoHeight || image.height;

        if (!imageWidth || !imageHeight || !target.width || !target.height) {
            console.error('[PhotoCook Export] Invalid image dimensions.');
            return null;
        }

        const scaleX = imageWidth / target.width;
        const scaleY = imageHeight / target.height;

        const angle = (Number(target.rotation) || 0) * Math.PI / 180;
        const cos = Math.abs(Math.cos(angle));
        const sin = Math.abs(Math.sin(angle));

        const outputWidth = Math.ceil(
            cos * target.width * scaleX +
            sin * target.height * scaleY
        );

        const outputHeight = Math.ceil(
            sin * target.width * scaleX +
            cos * target.height * scaleY
        );

        const outputCanvas = document.createElement('canvas');
        outputCanvas.width = Math.max(1, outputWidth);
        outputCanvas.height = Math.max(1, outputHeight);

        const outputCtx = outputCanvas.getContext('2d', {
            alpha: true
        });

        if (!outputCtx) return null;

        outputCtx.clearRect(0, 0, outputWidth, outputHeight);
        outputCtx.translate(outputWidth / 2, outputHeight / 2);
        outputCtx.scale(scaleX, scaleY);
        outputCtx.translate(
            -(target.x + target.width / 2),
            -(target.y + target.height / 2)
        );

        drawLayer(outputCtx, target);

        return outputCanvas;
    }


    return {
        init,
        render,
        renderImageLayer,
        applyCrop,
        applyFilterToSelectedLayer,
        rotateSelectedLayer,
        setBGPreview,
        clearBGPreview
    };
})();