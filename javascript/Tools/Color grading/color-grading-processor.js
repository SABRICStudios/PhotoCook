
/* PhotoCook — WebGL2 Color Grading Processor */
window.PhotoCookColorGradingProcessor = (() => {
    'use strict';

    const previewLayers = new WeakSet();
    const renderers = new WeakMap();
    const regionMaskCache = new WeakMap();

    const PREVIEW_MAX_SIZE = 512;

    const DEFAULT_STATE = {
        shadows: { hue: 0, saturation: 0, luminance: 0 },
        midtones: { hue: 0, saturation: 0, luminance: 0 },
        highlights: { hue: 0, saturation: 0, luminance: 0 },
        global: {
            balance: 0,
            saturation: 0,
            blending: 50
        }
    };

    const VERTEX_SHADER = `#version 300 es
        in vec2 a_position;
        out vec2 v_uv;

        void main() {
            v_uv = a_position * 0.5 + 0.5;
            gl_Position = vec4(a_position, 0.0, 1.0);
        }
    `;

    const FRAGMENT_SHADER = `#version 300 es
        precision highp float;

        uniform sampler2D u_image;

        uniform vec3 u_shadows;
        uniform vec3 u_midtones;
        uniform vec3 u_highlights;

        uniform float u_balance;
        uniform float u_globalSaturation;
        uniform float u_blending;

        in vec2 v_uv;
        out vec4 outColor;

        vec3 rgbToHsl(vec3 color) {
            float maxC = max(max(color.r, color.g), color.b);
            float minC = min(min(color.r, color.g), color.b);

            float h = 0.0;
            float s = 0.0;
            float l = (maxC + minC) * 0.5;
            float delta = maxC - minC;

            if (delta > 0.00001) {
                s = delta / max(0.00001, 1.0 - abs(2.0 * l - 1.0));

                if (maxC == color.r) {
                    h = mod((color.g - color.b) / delta, 6.0);
                } else if (maxC == color.g) {
                    h = (color.b - color.r) / delta + 2.0;
                } else {
                    h = (color.r - color.g) / delta + 4.0;
                }

                h /= 6.0;
            }

            return vec3(h, s, l);
        }

        vec3 hslToRgb(vec3 hsl) {
            float h = hsl.x;
            float s = clamp(hsl.y, 0.0, 1.0);
            float l = clamp(hsl.z, 0.0, 1.0);

            float c = (1.0 - abs(2.0 * l - 1.0)) * s;
            float x = c * (1.0 - abs(mod(h * 6.0, 2.0) - 1.0));
            float m = l - c * 0.5;

            vec3 rgb;

            if (h < 1.0 / 6.0) {
                rgb = vec3(c, x, 0.0);
            } else if (h < 2.0 / 6.0) {
                rgb = vec3(x, c, 0.0);
            } else if (h < 3.0 / 6.0) {
                rgb = vec3(0.0, c, x);
            } else if (h < 4.0 / 6.0) {
                rgb = vec3(0.0, x, c);
            } else if (h < 5.0 / 6.0) {
                rgb = vec3(x, 0.0, c);
            } else {
                rgb = vec3(c, 0.0, x);
            }

            return rgb + vec3(m);
        }

        vec3 applyWheel(vec3 color, vec3 wheel, float weight) {
            float hue = wheel.x;
            float saturation = wheel.y;
            float luminance = wheel.z;

            if (
                abs(saturation) < 0.0001 &&
                abs(luminance) < 0.0001
            ) {
                return color;
            }

            vec3 hsl = rgbToHsl(color);

            vec3 tint = hslToRgb(
                vec3(hue / 360.0, 1.0, 0.5)
            );

            float amount = clamp(saturation * weight, 0.0, 1.0);

            vec3 graded = mix(
                color,
                color * tint * 1.65,
                amount
            );

            graded += vec3(luminance * weight * 0.25);

            return clamp(graded, 0.0, 1.0);
        }

        vec3 applyGlobalSaturation(vec3 color, float amount) {
            float luminance = dot(
                color,
                vec3(0.299, 0.587, 0.114)
            );

            return clamp(
                mix(
                    vec3(luminance),
                    color,
                    max(0.0, 1.0 + amount)
                ),
                0.0,
                1.0
            );
        }

        void main() {
            vec4 original = texture(u_image, v_uv);
            vec3 color = original.rgb;

            float luminance = dot(
                color,
                vec3(0.299, 0.587, 0.114)
            );

            float shadowsWeight = 1.0 - smoothstep(
                0.05, 0.65, luminance
            );

            float highlightsWeight = smoothstep(
                0.35, 0.95, luminance
            );

            float midtonesWeight = clamp(
                1.0 - shadowsWeight - highlightsWeight,
                0.0,
                1.0
            );

            float balance = clamp(u_balance / 100.0, -1.0, 1.0);

            shadowsWeight = clamp(
                shadowsWeight + max(balance, 0.0) * 0.25,
                0.0,
                1.0
            );

            highlightsWeight = clamp(
                highlightsWeight + max(-balance, 0.0) * 0.25,
                0.0,
                1.0
            );

            vec3 graded = color;

            graded = applyWheel(
                graded,
                u_shadows,
                shadowsWeight
            );

            graded = applyWheel(
                graded,
                u_midtones,
                midtonesWeight
            );

            graded = applyWheel(
                graded,
                u_highlights,
                highlightsWeight
            );

            graded = applyGlobalSaturation(
                graded,
                u_globalSaturation
            );

            // Blend the grading with the original input.
            float blend = clamp(u_blending, 0.0, 1.0);

            vec3 finalColor = mix(color, graded, blend);

            outColor = vec4(
                clamp(finalColor, 0.0, 1.0),
                original.a
            );
        }
    `;

    function finiteNumber(value, fallback = 0) {
        const number = Number(value);
        return Number.isFinite(number) ? number : fallback;
    }

    function cloneState(source) {
        source = source || {};

        const result = {};

        for (const key of ['shadows', 'midtones', 'highlights']) {
            result[key] = {
                hue: finiteNumber(source[key]?.hue),
                saturation: finiteNumber(source[key]?.saturation),
                luminance: finiteNumber(source[key]?.luminance)
            };
        }

        result.global = {
            balance: finiteNumber(source.global?.balance),
            saturation: finiteNumber(source.global?.saturation),
            blending: finiteNumber(source.global?.blending, 50)
        };

        return result;
    }

    function hasChanges(state) {
        if (!state) return false;

        for (const key of ['shadows', 'midtones', 'highlights']) {
            const wheel = state[key];

            if (
                finiteNumber(wheel?.hue) !== 0 ||
                finiteNumber(wheel?.saturation) !== 0 ||
                finiteNumber(wheel?.luminance) !== 0
            ) {
                return true;
            }
        }

        return (
            finiteNumber(state.global?.balance) !== 0 ||
            finiteNumber(state.global?.saturation) !== 0
        );
    }

    function getState(layer) {
        return cloneState(layer?.colorGrading || DEFAULT_STATE);
    }

    function getImageDimensions(image) {
        return {
            width:
                image?.naturalWidth ||
                image?.videoWidth ||
                image?.width ||
                0,

            height:
                image?.naturalHeight ||
                image?.videoHeight ||
                image?.height ||
                0
        };
    }

    function getRenderDimensions(width, height, preview) {
        if (!preview) {
            return { width, height };
        }

        const scale = Math.min(
            1,
            PREVIEW_MAX_SIZE / Math.max(width, height)
        );

        return {
            width: Math.max(1, Math.round(width * scale)),
            height: Math.max(1, Math.round(height * scale))
        };
    }

    function createShader(gl, type, source) {
        const shader = gl.createShader(type);

        gl.shaderSource(shader, source);
        gl.compileShader(shader);

        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const error = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`Color Grading shader error: ${error}`);
        }

        return shader;
    }

    function createProgram(gl) {
        const vertex = createShader(
            gl,
            gl.VERTEX_SHADER,
            VERTEX_SHADER
        );

        const fragment = createShader(
            gl,
            gl.FRAGMENT_SHADER,
            FRAGMENT_SHADER
        );

        const program = gl.createProgram();

        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);

        gl.linkProgram(program);

        gl.deleteShader(vertex);
        gl.deleteShader(fragment);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const error = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(`Color Grading program error: ${error}`);
        }

        return program;
    }

    function createRenderer() {
        const canvas = document.createElement('canvas');

        const gl = canvas.getContext('webgl2', {
            alpha: true,
            premultipliedAlpha: false,
            antialias: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: true
        });

        if (!gl) {
            throw new Error('WebGL2 is not supported on this device.');
        }

        const program = createProgram(gl);
        const vao = gl.createVertexArray();

        gl.bindVertexArray(vao);

        const buffer = gl.createBuffer();

        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([
                -1, -1,
                 1, -1,
                -1,  1,

                -1,  1,
                 1, -1,
                 1,  1
            ]),
            gl.STATIC_DRAW
        );

        const position = gl.getAttribLocation(
            program,
            'a_position'
        );

        gl.enableVertexAttribArray(position);

        gl.vertexAttribPointer(
            position,
            2,
            gl.FLOAT,
            false,
            0,
            0
        );

        const imageTexture = gl.createTexture();

        gl.bindTexture(gl.TEXTURE_2D, imageTexture);

        gl.texParameteri(
            gl.TEXTURE_2D,
            gl.TEXTURE_MIN_FILTER,
            gl.LINEAR
        );

        gl.texParameteri(
            gl.TEXTURE_2D,
            gl.TEXTURE_MAG_FILTER,
            gl.LINEAR
        );

        gl.texParameteri(
            gl.TEXTURE_2D,
            gl.TEXTURE_WRAP_S,
            gl.CLAMP_TO_EDGE
        );

        gl.texParameteri(
            gl.TEXTURE_2D,
            gl.TEXTURE_WRAP_T,
            gl.CLAMP_TO_EDGE
        );

        gl.useProgram(program);

        gl.uniform1i(
            gl.getUniformLocation(program, 'u_image'),
            0
        );

        const locations = {
            shadows: gl.getUniformLocation(program, 'u_shadows'),
            midtones: gl.getUniformLocation(program, 'u_midtones'),
            highlights: gl.getUniformLocation(program, 'u_highlights'),
            balance: gl.getUniformLocation(program, 'u_balance'),
            saturation: gl.getUniformLocation(program, 'u_globalSaturation'),
            blending: gl.getUniformLocation(program, 'u_blending')
        };

        return {
            canvas,
            gl,
            program,
            vao,
            buffer,
            imageTexture,
            locations
        };
    }

    function getRenderer(layer) {
        let renderer = renderers.get(layer);

        if (
            renderer &&
            !renderer.gl.isContextLost()
        ) {
            return renderer;
        }

        renderer = createRenderer();
        renderers.set(layer, renderer);

        return renderer;
    }

    function setWheelUniform(gl, location, values) {
        gl.uniform3f(
            location,
            finiteNumber(values?.hue),
            finiteNumber(values?.saturation) / 100,
            finiteNumber(values?.luminance) / 100
        );
    }

    function renderPass(layer, sourceImage, state, outputWidth, outputHeight) {
        const renderer = getRenderer(layer);
        const gl = renderer.gl;

        if (gl.isContextLost()) {
            throw new Error('WebGL context was lost.');
        }

        const canvas = renderer.canvas;

        if (
            canvas.width !== outputWidth ||
            canvas.height !== outputHeight
        ) {
            canvas.width = outputWidth;
            canvas.height = outputHeight;
        }

        gl.viewport(0, 0, outputWidth, outputHeight);
        gl.disable(gl.BLEND);

        gl.useProgram(renderer.program);
        gl.bindVertexArray(renderer.vao);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, renderer.imageTexture);

        // Upload the source only once per render pass when unchanged.
        // Regional grading uses the same source image for multiple passes.
        if (
            renderer.lastSource !== sourceImage ||
            renderer.lastSourceWidth !== outputWidth ||
            renderer.lastSourceHeight !== outputHeight
        ) {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

            gl.texImage2D(
                gl.TEXTURE_2D,
                0,
                gl.RGBA,
                gl.RGBA,
                gl.UNSIGNED_BYTE,
                sourceImage
            );

            renderer.lastSource = sourceImage;
            renderer.lastSourceWidth = outputWidth;
            renderer.lastSourceHeight = outputHeight;
        }

        setWheelUniform(
            gl,
            renderer.locations.shadows,
            state.shadows
        );

        setWheelUniform(
            gl,
            renderer.locations.midtones,
            state.midtones
        );

        setWheelUniform(
            gl,
            renderer.locations.highlights,
            state.highlights
        );

        gl.uniform1f(
            renderer.locations.balance,
            finiteNumber(state.global?.balance)
        );

        gl.uniform1f(
            renderer.locations.saturation,
            finiteNumber(state.global?.saturation) / 100
        );

        gl.uniform1f(
            renderer.locations.blending,
            finiteNumber(state.global?.blending, 50) / 100
        );

        gl.drawArrays(gl.TRIANGLES, 0, 6);

        // Copy directly from the WebGL canvas.
        // No readPixels or CPU-side pixel conversion.
        const result = document.createElement('canvas');

        result.width = outputWidth;
        result.height = outputHeight;

        const context = result.getContext('2d', {
            alpha: true
        });

        if (!context) {
            throw new Error('Unable to create grading output canvas.');
        }

        context.drawImage(canvas, 0, 0);

        return result;
    }



    function createRegionMaskCanvas(
        mask,
        sourceWidth,
        sourceHeight,
        targetWidth,
        targetHeight
    ) {
        if (
            !(mask instanceof Uint8Array) ||
            mask.length !== sourceWidth * sourceHeight
        ) {
            return null;
        }

        const cacheKey =
            `${sourceWidth}x${sourceHeight}:` +
            `${targetWidth}x${targetHeight}`;

        let cached = regionMaskCache.get(mask);

        if (cached?.has(cacheKey)) {
            return cached.get(cacheKey);
        }

        const maskCanvas = document.createElement('canvas');

        maskCanvas.width = sourceWidth;
        maskCanvas.height = sourceHeight;

        const maskContext = maskCanvas.getContext('2d');

        if (!maskContext) return null;

        const imageData = maskContext.createImageData(
            sourceWidth,
            sourceHeight
        );

        const data = imageData.data;

        for (let i = 0, j = 3; i < mask.length; i++, j += 4) {
            data[j] = mask[i];
        }

        maskContext.putImageData(imageData, 0, 0);

        const resized = document.createElement('canvas');

        resized.width = targetWidth;
        resized.height = targetHeight;

        const resizedContext = resized.getContext('2d');

        if (!resizedContext) return null;

        resizedContext.drawImage(
            maskCanvas,
            0,
            0,
            targetWidth,
            targetHeight
        );

        if (!cached) {
            cached = new Map();
            regionMaskCache.set(mask, cached);
        }

        cached.set(cacheKey, resized);

        return resized;
    }


    function compositeRegion(baseImage, regionalImage, maskCanvas) {
        if (!maskCanvas) return baseImage;

        const result = document.createElement('canvas');

        result.width = baseImage.width;
        result.height = baseImage.height;

        const context = result.getContext('2d');

        if (!context) return baseImage;

        context.drawImage(baseImage, 0, 0);

        const maskedRegion = document.createElement('canvas');

        maskedRegion.width = regionalImage.width;
        maskedRegion.height = regionalImage.height;

        const maskedContext = maskedRegion.getContext('2d');

        if (!maskedContext) return baseImage;

        maskedContext.drawImage(regionalImage, 0, 0);

        maskedContext.globalCompositeOperation = 'destination-in';
        maskedContext.drawImage(
            maskCanvas,
            0,
            0,
            regionalImage.width,
            regionalImage.height
        );

        maskedContext.globalCompositeOperation = 'source-over';

        context.drawImage(maskedRegion, 0, 0);

        return result;
    }

    function getValidRegions(layer, originalWidth, originalHeight) {
        if (!Array.isArray(layer?.regionColorGrading)) {
            return [];
        }

        return layer.regionColorGrading.filter(region =>
            region &&
            region.mask instanceof Uint8Array &&
            region.mask.length === originalWidth * originalHeight &&
            region.grading &&
            typeof region.grading === 'object'
        );
    }

    function draw(layer, sourceImage, preview) {
        const sourceDimensions = getImageDimensions(sourceImage);

        const sourceWidth = sourceDimensions.width;
        const sourceHeight = sourceDimensions.height;

        if (!sourceWidth || !sourceHeight) {
            return sourceImage;
        }

        const originalDimensions = getImageDimensions(layer.img);

        const originalWidth = originalDimensions.width;
        const originalHeight = originalDimensions.height;

        const renderSize = getRenderDimensions(
            sourceWidth,
            sourceHeight,
            preview
        );

        let workingSource = sourceImage;

        if (
            renderSize.width !== sourceWidth ||
            renderSize.height !== sourceHeight
        ) {
            const resized = document.createElement('canvas');

            resized.width = renderSize.width;
            resized.height = renderSize.height;

            const context = resized.getContext('2d');

            if (!context) return sourceImage;

            context.drawImage(
                sourceImage,
                0,
                0,
                renderSize.width,
                renderSize.height
            );

            workingSource = resized;
        }

        const globalState = getState(layer);

        let result = workingSource;

        // STEP 1: Apply global grading.
        if (hasChanges(globalState)) {
            result = renderPass(
                layer,
                workingSource,
                globalState,
                renderSize.width,
                renderSize.height
            );
        }

        // STEP 2: Apply persistent regional grading.
        const regions = getValidRegions(
            layer,
            originalWidth,
            originalHeight
        );

        for (const region of regions) {
            const regionalState = cloneState(region.grading);

            if (!hasChanges(regionalState)) continue;

            const regionalResult = renderPass(
                layer,
                workingSource,
                regionalState,
                renderSize.width,
                renderSize.height
            );

            const maskCanvas = createRegionMaskCanvas(
                region.mask,
                originalWidth,
                originalHeight,
                renderSize.width,
                renderSize.height
            );

            if (!maskCanvas) continue;

            result = compositeRegion(
                result,
                regionalResult,
                maskCanvas
            );
        }

        // STEP 3: Apply the currently active selection preview.
        // The active selection is only previewed if it is not already
        // represented by a saved regional grading record.
        if (window.PhotoCookSelectionInteraction?.active) {
            const activeMask = window.PhotoCookSelectionEngine
                ?.getAdjustmentMask?.(layer);

            if (
                activeMask instanceof Uint8Array &&
                activeMask.length === originalWidth * originalHeight
            ) {
                const alreadySaved = regions.some(region => {
                    if (region.mask.length !== activeMask.length) {
                        return false;
                    }

                    for (let i = 0; i < activeMask.length; i++) {
                        if (region.mask[i] !== activeMask[i]) {
                            return false;
                        }
                    }

                    return true;
                });

                if (!alreadySaved && hasChanges(globalState)) {
                    const maskCanvas = createRegionMaskCanvas(
                        activeMask,
                        originalWidth,
                        originalHeight,
                        renderSize.width,
                        renderSize.height
                    );

                    if (maskCanvas) {
                        // The current UI state is used as the active
                        // selection preview. The saved global result
                        // remains visible outside the selection.
                        const activeResult = renderPass(
                            layer,
                            workingSource,
                            globalState,
                            renderSize.width,
                            renderSize.height
                        );

                        result = compositeRegion(
                            result,
                            activeResult,
                            maskCanvas
                        );
                    }
                }
            }
        }

        return result;
    }

    function getProcessedImage(layer, sourceImage) {
        if (!layer || layer.type === 'text') {
            return sourceImage || layer?.img || null;
        }

        const source = sourceImage || layer.img;

        if (!source) return null;

        const state = getState(layer);
        const regions = Array.isArray(layer.regionColorGrading)
            ? layer.regionColorGrading
            : [];

        const hasRegionalChanges = regions.some(region =>
            region?.grading && hasChanges(cloneState(region.grading))
        );

        if (!hasChanges(state) && !hasRegionalChanges) {
            return source;
        }

        const preview = previewLayers.has(layer);

        try {
            return draw(layer, source, preview);
        } catch (error) {
            console.error(
                'PhotoCook Color Grading: Processing failed.',
                error
            );

            return source;
        }
    }

    function invalidate(layer) {
        if (!layer) return;

        // The processor renders from the latest source and state.
        // No pixel-result cache is retained.
        const renderer = renderers.get(layer);

        if (renderer && renderer.gl.isContextLost()) {
            renderers.delete(layer);
        }
    }

    function setPreviewMode(layer, enabled) {
        if (!layer) return;

        if (enabled) {
            previewLayers.add(layer);
        } else {
            previewLayers.delete(layer);
        }

        invalidate(layer);
    }

    function destroyLayer(layer) {
        if (!layer) return;

        const renderer = renderers.get(layer);

        if (renderer) {
            renderer.lastSource = null;

            renderer.gl.getExtension('WEBGL_lose_context')
                ?.loseContext();

            renderers.delete(layer);
        }

        previewLayers.delete(layer);
    }

    return {
        getProcessedImage,
        invalidate,
        setPreviewMode,
        destroyLayer
    };
})();
