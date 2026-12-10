
/* PhotoCook — Image Layer Resize Controller */
window.PhotoCookResize = (() => {
    'use strict';

    let active = null;

    const MIN_SIZE = 20;

    function rotatePoint(x, y, angle) {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        return {
            x: x * cos - y * sin,
            y: x * sin + y * cos
        };
    }

    function start(layer, corner, pointer, options = {}) {
        if (!layer || !pointer || !['nw', 'ne', 'sw', 'se'].includes(corner)) {
            return false;
        }

        const sx = corner.includes('w') ? -1 : 1;
        const sy = corner.includes('n') ? -1 : 1;
        const angle = (Number(layer.rotation) || 0) * Math.PI / 180;

        const centerX = layer.x + layer.width / 2;
        const centerY = layer.y + layer.height / 2;

        // The corner diagonally opposite the dragged handle stays fixed.
        const opposite = rotatePoint(
            -sx * layer.width / 2,
            -sy * layer.height / 2,
            angle
        );

        active = {
            layer,
            sx,
            sy,
            angle,
            centerX,
            centerY,
            oppositeX: centerX + opposite.x,
            oppositeY: centerY + opposite.y,
            aspectRatio: layer.width / layer.height,
            lockAspectRatio: options.lockAspectRatio !== false
        };

        return true;
    }

    function update(pointer, options = {}) {
        if (!active || !pointer) return false;

        const {
            layer, sx, sy, angle,
            oppositeX, oppositeY, aspectRatio
        } = active;

        const dx = pointer.x - oppositeX;
        const dy = pointer.y - oppositeY;

        // Convert pointer movement into the layer's unrotated coordinate space.
        const local = rotatePoint(dx, dy, -angle);

        let width = Math.max(MIN_SIZE, sx * local.x);
        let height = Math.max(MIN_SIZE, sy * local.y);

        const lock = options.lockAspectRatio ?? active.lockAspectRatio;

        if (lock && aspectRatio > 0) {
            if (width / height > aspectRatio) {
                height = width / aspectRatio;
            } else {
                width = height * aspectRatio;
            }
        }

        // Calculate the new center from the fixed opposite corner.
        const centerOffset = rotatePoint(
            sx * width / 2,
            sy * height / 2,
            angle
        );

        const centerX = oppositeX + centerOffset.x;
        const centerY = oppositeY + centerOffset.y;

        layer.width = width;
        layer.height = height;
        layer.x = centerX - width / 2;
        layer.y = centerY - height / 2;

        return true;
    }

    function end() {
        active = null;
    }

    function isActive() {
        return Boolean(active);
    }

    return { start, update, end, isActive };
})();
