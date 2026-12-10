
/* PhotoCook — Image Layer Rotation Controller */
window.PhotoCookRotate = (() => {
    'use strict';

    let active = null;

    function getAngle(pointer, centerX, centerY) {
        return Math.atan2(
            pointer.y - centerY,
            pointer.x - centerX
        );
    }

    function start(layer, pointer) {
        if (!layer || !pointer) return false;

        const centerX = layer.x + layer.width / 2;
        const centerY = layer.y + layer.height / 2;

        active = {
            layer,
            centerX,
            centerY,
            startPointerAngle: getAngle(
                pointer,
                centerX,
                centerY
            ),
            startRotation: Number(layer.rotation) || 0
        };

        return true;
    }

    function update(pointer) {
        if (!active || !pointer) return false;

        const currentAngle = getAngle(
            pointer,
            active.centerX,
            active.centerY
        );

        let delta =
            currentAngle - active.startPointerAngle;

        // Keep rotation continuous across -180/180.
        if (delta > Math.PI) delta -= Math.PI * 2;
        if (delta < -Math.PI) delta += Math.PI * 2;

        let rotation =
            active.startRotation +
            delta * 180 / Math.PI;

        // Apply 90-degree rotational snapping.
        const autoAlign = window.PhotoCookAutoAlign;

        if (autoAlign?.snapRotation) {
            rotation = autoAlign.snapRotation(rotation);
        }

        active.layer.rotation = rotation;

        return true;
    }

    function end() {
        active = null;
    }

    function isActive() {
        return Boolean(active);
    }

    return {
        start,
        update,
        end,
        isActive
    };
})();
