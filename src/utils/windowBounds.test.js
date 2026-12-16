const { test } = require('node:test');
const assert = require('node:assert/strict');
const { APP_MIN_WIDTH, APP_MIN_HEIGHT, clampBoundsToWorkArea, resizeBounds, resizeBoundsInWorkArea } = require('./windowBounds');

test('clamps a restored window to the usable display after scaling or monitor removal', () => {
    assert.deepEqual(clampBoundsToWorkArea({ x: 2500, y: -400, width: 1400, height: 1000 }, { x: 0, y: 0, width: 1200, height: 800 }), {
        x: 0,
        y: 0,
        width: 1200,
        height: 800,
    });
});

test('preserves valid negative display coordinates', () => {
    assert.deepEqual(clampBoundsToWorkArea({ x: -1800, y: 50, width: 900, height: 700 }, { x: -1920, y: 0, width: 1920, height: 1040 }), {
        x: -1800,
        y: 50,
        width: 900,
        height: 700,
    });
});

test('dragging the right and bottom edges grows the window from its top-left corner', () => {
    const start = { x: 100, y: 30, width: 850, height: 400 };
    assert.deepEqual(resizeBounds(start, 'right', 50, 999), { x: 100, y: 30, width: 900, height: 400 });
    assert.deepEqual(resizeBounds(start, 'bottom-right', -50, 80), { x: 100, y: 30, width: 800, height: 480 });
});

test('dragging the left edge keeps the right side in place, and the window never gets smaller than the minimum', () => {
    const start = { x: 100, y: 30, width: 850, height: 400 };
    assert.deepEqual(resizeBounds(start, 'left', 50, 0), { x: 150, y: 30, width: 800, height: 400 });
    assert.deepEqual(resizeBounds(start, 'bottom-left', 800, -500), { x: 630, y: 30, width: 320, height: 240 });
});

test('dragging top edges keeps the bottom edge fixed and honors custom minimum dimensions', () => {
    const start = { x: 200, y: 120, width: 900, height: 600 };
    assert.deepEqual(resizeBounds(start, 'top', 0, -40), { x: 200, y: 80, width: 900, height: 640 });
    assert.deepEqual(resizeBounds(start, 'top-left', 500, 300, { minWidth: APP_MIN_WIDTH, minHeight: APP_MIN_HEIGHT }), {
        x: 460,
        y: 240,
        width: APP_MIN_WIDTH,
        height: APP_MIN_HEIGHT,
    });
});

test('dragging any edge past the work area stops at the screen edge without moving the opposite edge', () => {
    const workArea = { x: 0, y: 25, width: 1440, height: 875 };
    const start = { x: 100, y: 80, width: 800, height: 400 };
    assert.deepEqual(resizeBoundsInWorkArea(start, 'left', -300, 0, workArea), { x: 0, y: 80, width: 900, height: 400 });
    assert.deepEqual(resizeBoundsInWorkArea(start, 'right', 900, 0, workArea), { x: 100, y: 80, width: 1340, height: 400 });
    assert.deepEqual(resizeBoundsInWorkArea(start, 'top', 0, -200, workArea), { x: 100, y: 25, width: 800, height: 455 });
    assert.deepEqual(resizeBoundsInWorkArea(start, 'bottom', 0, 900, workArea), { x: 100, y: 80, width: 800, height: 820 });
});
