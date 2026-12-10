
/* PhotoCook — Auto Alignment & Smart Guides */
window.PhotoCookAutoAlign = (() => {
    'use strict';

    // Smaller threshold = weaker positional attraction.
    const POSITION_THRESHOLD = 4;

    const ROTATION_THRESHOLD = 5;
    const ROTATION_INTERVAL = 90;

    const GUIDE_COLOR = '#ff8a00';

    let activeGuides = {
        vertical: false,
        horizontal: false
    };

    function normalizeAngle(angle) {
        return ((angle % 360) + 360) % 360;
    }

    function snapPosition(layer, canvas) {
        if (!layer || !canvas) return false;

        const rect = canvas.getBoundingClientRect();

        if (!rect.width || !rect.height) return false;

        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;

        const thresholdX = POSITION_THRESHOLD * scaleX;
        const thresholdY = POSITION_THRESHOLD * scaleY;

        const canvasCenterX = canvas.width / 2;
        const canvasCenterY = canvas.height / 2;

        const layerCenterX = layer.x + layer.width / 2;
        const layerCenterY = layer.y + layer.height / 2;

        const differenceX = canvasCenterX - layerCenterX;
        const differenceY = canvasCenterY - layerCenterY;

        const vertical = Math.abs(differenceX) <= thresholdX;
        const horizontal = Math.abs(differenceY) <= thresholdY;

        activeGuides = {
            vertical,
            horizontal
        };

        if (vertical) {
            layer.x += differenceX;
        }

        if (horizontal) {
            layer.y += differenceY;
        }

        return vertical || horizontal;
    }

    function snapRotation(rotation) {
        const angle = Number(rotation);

        if (!Number.isFinite(angle)) return 0;

        const nearestAngle =
            Math.round(angle / ROTATION_INTERVAL) * ROTATION_INTERVAL;

        if (Math.abs(angle - nearestAngle) <= ROTATION_THRESHOLD) {
            return normalizeAngle(nearestAngle);
        }

        return angle;
    }

    function renderGuides(ctx, canvas) {
        if (!ctx || !canvas) return;

        const { vertical, horizontal } = activeGuides;

        if (!vertical && !horizontal) return;

        ctx.save();

        ctx.globalAlpha = 1;
        ctx.strokeStyle = GUIDE_COLOR;
        ctx.lineWidth = 3;
        ctx.setLineDash([14, 10]);

        // Vertical center guide.
        if (vertical) {
            const x = canvas.width / 2;

            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, canvas.height);
            ctx.stroke();
        }

        // Horizontal center guide.
        if (horizontal) {
            const y = canvas.height / 2;

            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(canvas.width, y);
            ctx.stroke();
        }

        // Center intersection indicator.
        if (vertical && horizontal) {
            ctx.setLineDash([]);
            ctx.fillStyle = GUIDE_COLOR;

            ctx.beginPath();
            ctx.arc(
                canvas.width / 2,
                canvas.height / 2,
                7,
                0,
                Math.PI * 2
            );
            ctx.fill();
        }

        ctx.restore();
    }

    function reset() {
        activeGuides = {
            vertical: false,
            horizontal: false
        };
    }

    function getGuides() {
        return { ...activeGuides };
    }

    return {
        snapPosition,
        snapRotation,
        renderGuides,
        reset,
        getGuides
    };
})();
