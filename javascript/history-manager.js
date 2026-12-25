
/* FriedPhoto — Centralized History Manager */
window.PhotoCookHistory = (() => {
    'use strict';

    const MAX_HISTORY = 30;

    let undoStack = [];
    let redoStack = [];
    let activeTransaction = null;
    let initialized = false;

    /* ----------------------------------------
       VALUE CLONING
    ---------------------------------------- */

    function isReferenceObject(value) {
        if (!value || typeof value !== 'object') return false;

        return (
            (typeof HTMLImageElement !== 'undefined' &&
                value instanceof HTMLImageElement) ||
            (typeof HTMLCanvasElement !== 'undefined' &&
                value instanceof HTMLCanvasElement) ||
            (typeof HTMLVideoElement !== 'undefined' &&
                value instanceof HTMLVideoElement) ||
            (typeof ImageBitmap !== 'undefined' &&
                value instanceof ImageBitmap) ||
            (typeof Element !== 'undefined' &&
                value instanceof Element)
        );
    }

    function cloneValue(value) {
        if (value === null || typeof value !== 'object') {
            return value;
        }

        if (isReferenceObject(value)) return value;

        if (value instanceof Date) {
            return new Date(value.getTime());
        }

        if (value instanceof ArrayBuffer) {
            return value.slice(0);
        }

        if (typeof ImageData !== 'undefined' && value instanceof ImageData) {
            return new ImageData(
                new Uint8ClampedArray(value.data),
                value.width,
                value.height
            );
        }

        if (ArrayBuffer.isView(value)) {
            if (value instanceof DataView) {
                return new DataView(value.buffer.slice(0));
            }

            return new value.constructor(value);
        }

        if (Array.isArray(value)) {
            return value.map(cloneValue);
        }

        if (value instanceof Map) {
            return new Map(
                [...value.entries()].map(([key, item]) => [
                    cloneValue(key),
                    cloneValue(item)
                ])
            );
        }

        if (value instanceof Set) {
            return new Set([...value].map(cloneValue));
        }

        const prototype = Object.getPrototypeOf(value);

        if (prototype !== Object.prototype && prototype !== null) {
            return value;
        }

        const result = {};

        Object.keys(value).forEach(key => {
            result[key] = cloneValue(value[key]);
        });

        return result;
    }

    /* ----------------------------------------
       STATE COMPARISON
    ---------------------------------------- */

    function equalValue(a, b) {
        if (Object.is(a, b)) return true;

        if (
            a === null ||
            b === null ||
            typeof a !== 'object' ||
            typeof b !== 'object'
        ) {
            return false;
        }

        if (a.constructor !== b.constructor) return false;

        if (
            typeof ImageData !== 'undefined' &&
            a instanceof ImageData
        ) {
            if (a.width !== b.width || a.height !== b.height) {
                return false;
            }

            return equalValue(a.data, b.data);
        }

        if (ArrayBuffer.isView(a)) {
            if (a.byteLength !== b.byteLength) return false;

            const first = new Uint8Array(
                a.buffer,
                a.byteOffset,
                a.byteLength
            );

            const second = new Uint8Array(
                b.buffer,
                b.byteOffset,
                b.byteLength
            );

            return first.every((value, index) => value === second[index]);
        }

        if (a instanceof ArrayBuffer) {
            return equalValue(
                new Uint8Array(a),
                new Uint8Array(b)
            );
        }

        if (a instanceof Date) {
            return a.getTime() === b.getTime();
        }

        if (a instanceof Map) {
            if (a.size !== b.size) return false;

            for (const [key, value] of a) {
                if (!b.has(key) || !equalValue(value, b.get(key))) {
                    return false;
                }
            }

            return true;
        }

        if (a instanceof Set) {
            if (a.size !== b.size) return false;

            for (const value of a) {
                if (!b.has(value)) return false;
            }

            return true;
        }

        if (Array.isArray(a)) {
            return (
                a.length === b.length &&
                a.every((value, index) => equalValue(value, b[index]))
            );
        }

        const keysA = Object.keys(a);
        const keysB = Object.keys(b);

        if (keysA.length !== keysB.length) return false;

        return keysA.every(key =>
            Object.prototype.hasOwnProperty.call(b, key) &&
            equalValue(a[key], b[key])
        );
    }

    function statesEqual(a, b) {
        if (!a || !b) return false;

        if (a.layers.length !== b.layers.length) return false;

        return a.layers.every((item, index) => {
            const other = b.layers[index];

            return (
                item.reference === other.reference &&
                equalValue(item.properties, other.properties)
            );
        });
    }

    /* ----------------------------------------
       SNAPSHOTS
    ---------------------------------------- */

    function captureState() {
        const manager = window.PhotoCookLayerManager;

        if (!manager) return null;

        const layers = manager.getLayers();

        return {
            layers: layers.map(layer => ({
                reference: layer,
                properties: Object.keys(layer).reduce((result, key) => {
                    result[key] = cloneValue(layer[key]);
                    return result;
                }, {})
            }))
        };
    }

    function restoreState(snapshot) {
        const manager = window.PhotoCookLayerManager;

        if (!snapshot || !manager) return false;

        if (typeof manager.restoreLayers !== 'function') {
            console.error(
                '[PhotoCook History] LayerManager.restoreLayers() is missing.'
            );
            return false;
        }

        snapshot.layers.forEach(item => {
            const layer = item.reference;
            const properties = item.properties;

            Object.keys(layer).forEach(key => {
                if (!Object.prototype.hasOwnProperty.call(properties, key)) {
                    delete layer[key];
                }
            });

            Object.keys(properties).forEach(key => {
                layer[key] = cloneValue(properties[key]);
            });

            layer.handleBounds = null;
        });

        const restored = manager.restoreLayers(
            snapshot.layers.map(item => item.reference)
        );

        if (restored === false) return false;

        window.PhotoCookEngine?.clearBGPreview();

        if (window.PhotoCookInteraction?.redrawCanvas) {
            window.PhotoCookInteraction.redrawCanvas();
        } else {
            window.PhotoCookEngine?.render?.();
        }

        // Notify tools that the layer state has been restored.
        window.dispatchEvent(
            new CustomEvent("photocook:history:restored")
        );

        return true;
    }

    /* ----------------------------------------
       UI
    ---------------------------------------- */

    function notifyHistoryChanged() {
        const canUndo = undoStack.length > 0;
        const canRedo = redoStack.length > 0;

        const undoButton = document.getElementById('undo-btn');
        const redoButton = document.getElementById('redo-btn');

        if (undoButton) undoButton.disabled = !canUndo;
        if (redoButton) redoButton.disabled = !canRedo;

        window.dispatchEvent(
            new CustomEvent('photocook:history:change', {
                detail: { canUndo, canRedo }
            })
        );
    }

    /* ----------------------------------------
       TRANSACTIONS
    ---------------------------------------- */

    function beginTransaction(label = 'Edit') {
        if (activeTransaction) return false;

        const before = captureState();

        if (!before) return false;

        activeTransaction = {
            label,
            before
        };

        return true;
    }

    function commitTransaction() {
        if (!activeTransaction) return false;

        const transaction = activeTransaction;
        const after = captureState();

        activeTransaction = null;

        if (!after) return false;

        // Ignore operations that did not actually change anything.
        // DEBUG: Check whether this operation changed the layer state.
        const unchanged = statesEqual(transaction.before, after);

        console.log("[History Debug]", {
            label: transaction.label,
            changed: !unchanged,
            beforeMask: transaction.before.layers.map(
                item => !!item.properties.bgMask
            ),
            afterMask: after.layers.map(
                item => !!item.properties.bgMask
            )
        });

        if (unchanged) {
            return false;
        }

        undoStack.push({
            label: transaction.label,
            before: transaction.before,
            after
        });

        if (undoStack.length > MAX_HISTORY) {
            undoStack.shift();
        }

        redoStack = [];

        notifyHistoryChanged();

        return true;
    }

    function cancelTransaction() {
        if (!activeTransaction) return false;

        const transaction = activeTransaction;
        activeTransaction = null;

        restoreState(transaction.before);

        notifyHistoryChanged();

        return true;
    }

    /* ----------------------------------------
       UNDO / REDO
    ---------------------------------------- */

    function undo() {
        // If an edit is still in progress, cancel that edit first.
        if (activeTransaction) {
            return cancelTransaction();
        }

        const entry = undoStack[undoStack.length - 1];

        if (!entry) return false;

        if (!restoreState(entry.before)) return false;

        undoStack.pop();
        redoStack.push(entry);

        notifyHistoryChanged();

        return true;
    }

    function redo() {
        if (activeTransaction) return false;

        const entry = redoStack[redoStack.length - 1];

        if (!entry) return false;

        if (!restoreState(entry.after)) return false;

        redoStack.pop();
        undoStack.push(entry);

        notifyHistoryChanged();

        return true;
    }

    function canUndo() {
        return undoStack.length > 0;
    }

    function canRedo() {
        return redoStack.length > 0;
    }

    /* ----------------------------------------
       CLEAR HISTORY
    ---------------------------------------- */

    function clear() {
        activeTransaction = null;
        undoStack = [];
        redoStack = [];

        notifyHistoryChanged();
    }

    /* ----------------------------------------
       AUTOMATIC TRANSACTIONS
    ---------------------------------------- */

    function run(label, callback) {
        if (typeof callback !== 'function') return false;

        // Never allow a button action to take over an active drag.
        if (!beginTransaction(label)) {
            return false;
        }

        try {
            const result = callback();

            // Support asynchronous editing operations.
            if (result && typeof result.then === 'function') {
                return result.then(value => {
                    commitTransaction();
                    return value;
                }).catch(error => {
                    cancelTransaction();
                    throw error;
                });
            }

            commitTransaction();

            return result;

        } catch (error) {
            cancelTransaction();
            throw error;
        }
    }

    /* ----------------------------------------
       INITIALIZATION
    ---------------------------------------- */

    function init() {
        if (initialized) return;

        initialized = true;

        document.getElementById('undo-btn')
            ?.addEventListener('click', undo);

        document.getElementById('redo-btn')
            ?.addEventListener('click', redo);

        document.addEventListener('keydown', event => {
            if (!(event.ctrlKey || event.metaKey)) return;

            const key = event.key.toLowerCase();
            const target = event.target;

            const isEditing =
                target instanceof HTMLInputElement ||
                target instanceof HTMLTextAreaElement ||
                target instanceof HTMLSelectElement ||
                target?.isContentEditable;

            if (isEditing) return;

            if (key === 'z') {
                event.preventDefault();

                if (event.shiftKey) {
                    redo();
                } else {
                    undo();
                }

            } else if (key === 'y') {
                event.preventDefault();
                redo();
            }
        });

        notifyHistoryChanged();
    }

    return {
        init,
        beginTransaction,
        commitTransaction,
        cancelTransaction,
        run,
        undo,
        redo,
        canUndo,
        canRedo,
        clear
    };
})();
