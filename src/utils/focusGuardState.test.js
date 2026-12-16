const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFocusGuardState, reduceFocusGuardState, deriveFocusGuardEffects, translateMacKeyEvent } = require('./focusGuardState');

const effectsAfter = (...actions) => deriveFocusGuardEffects(actions.reduce(reduceFocusGuardState, createFocusGuardState()));
const TAP = { type: 'TAP_AVAILABLE' };
const SHOWN = { type: 'WINDOW_VISIBILITY', visible: true };
const HIDDEN = { type: 'WINDOW_VISIBILITY', visible: false };
const typing = active => ({ type: 'TEXT_INPUT_ACTIVE', active });
const selecting = active => ({ type: 'SELECTION_ACTIVE', active });
const clickThrough = enabled => ({ type: 'CLICK_THROUGH', enabled });

test('without the native tap the window takes the mouse itself and nothing is captured', () => {
    const fx = effectsAfter(SHOWN, typing(true), selecting(true));
    assert.equal(fx.active, false);
    assert.equal(fx.ignoreMouseEvents, false);
    assert.equal(fx.tapCaptureMouse, false);
    assert.equal(fx.tapCaptureKeys, false);
    assert.equal(fx.tapCaptureCopy, false);
});

test('without the native tap, click-through still forwards the mouse as before', () => {
    const fx = effectsAfter(SHOWN, clickThrough(true));
    assert.equal(fx.ignoreMouseEvents, true);
    assert.equal(fx.forwardMouseEvents, true);
    assert.equal(effectsAfter(SHOWN, clickThrough(true), clickThrough(false)).ignoreMouseEvents, false);
});

test('a visible overlay with the tap ignores the mouse and takes its clicks through the tap', () => {
    const fx = effectsAfter(TAP, SHOWN);
    assert.equal(fx.active, true);
    assert.equal(fx.ignoreMouseEvents, true);
    assert.equal(fx.forwardMouseEvents, false);
    assert.equal(fx.tapCaptureMouse, true);
    assert.equal(fx.tapCaptureKeys, false);
});

test('keys are captured only while a text field in the overlay is focused', () => {
    assert.equal(effectsAfter(TAP, SHOWN, typing(true)).tapCaptureKeys, true);
    assert.equal(effectsAfter(TAP, SHOWN, typing(true), typing(false)).tapCaptureKeys, false);
});

test('copy is captured for selected text, and typing takes over from it', () => {
    assert.equal(effectsAfter(TAP, SHOWN, selecting(true)).tapCaptureCopy, true);
    const whileTyping = effectsAfter(TAP, SHOWN, selecting(true), typing(true));
    assert.equal(whileTyping.tapCaptureKeys, true);
    assert.equal(whileTyping.tapCaptureCopy, false);
});

test('a click outside the overlay hands keys and copy back to the other app', () => {
    const fx = effectsAfter(TAP, SHOWN, typing(true), selecting(true), { type: 'OUTSIDE_CLICK' });
    assert.equal(fx.tapCaptureKeys, false);
    assert.equal(fx.tapCaptureCopy, false);
    assert.equal(fx.tapCaptureMouse, true);
});

test('hiding the overlay releases everything and does not re-arm keys when it comes back', () => {
    const hidden = effectsAfter(TAP, SHOWN, typing(true), selecting(true), HIDDEN);
    assert.equal(hidden.tapCaptureMouse, false);
    assert.equal(hidden.tapCaptureKeys, false);
    assert.equal(hidden.tapCaptureCopy, false);
    const shownAgain = effectsAfter(TAP, SHOWN, typing(true), selecting(true), HIDDEN, SHOWN);
    assert.equal(shownAgain.tapCaptureMouse, true);
    assert.equal(shownAgain.tapCaptureKeys, false);
    assert.equal(shownAgain.tapCaptureCopy, false);
});

test('click-through lets every mouse event fall through to the app below and captures nothing', () => {
    const fx = effectsAfter(TAP, SHOWN, typing(true), clickThrough(true));
    assert.equal(fx.ignoreMouseEvents, true);
    assert.equal(fx.forwardMouseEvents, true);
    assert.equal(fx.tapCaptureMouse, false);
    assert.equal(fx.tapCaptureKeys, false);
    assert.equal(effectsAfter(TAP, SHOWN, clickThrough(true), typing(true)).tapCaptureKeys, false);
});

test('losing the tap puts the window back to taking its own mouse events', () => {
    const fx = effectsAfter(TAP, SHOWN, typing(true), selecting(true), { type: 'TAP_UNAVAILABLE' });
    assert.equal(fx.active, false);
    assert.equal(fx.ignoreMouseEvents, false);
    assert.equal(fx.tapCaptureMouse, false);
    assert.equal(fx.tapCaptureKeys, false);
    assert.equal(fx.tapCaptureCopy, false);
});

test('an unknown action leaves the state as it was', () => {
    const state = reduceFocusGuardState(createFocusGuardState(), TAP);
    assert.equal(reduceFocusGuardState(state, /** @type {any} */ ({ type: 'SOMETHING_ELSE' })), state);
});

test('Cmd+A, C, X, V, Z and Shift+Cmd+Z become the matching edit commands', () => {
    const command = (keyCode, extra = {}) => translateMacKeyEvent({ keyCode, meta: true, ...extra });
    assert.deepEqual(command(0), { kind: 'editCommand', command: 'selectAll' });
    assert.deepEqual(command(8), { kind: 'editCommand', command: 'copy' });
    assert.deepEqual(command(7), { kind: 'editCommand', command: 'cut' });
    assert.deepEqual(command(9), { kind: 'editCommand', command: 'paste' });
    assert.deepEqual(command(6), { kind: 'editCommand', command: 'undo' });
    assert.deepEqual(command(6, { shift: true }), { kind: 'editCommand', command: 'redo' });
});

test('Cmd with Option or Control is not an edit command', () => {
    assert.equal(translateMacKeyEvent({ keyCode: 8, meta: true, alt: true }), null);
    assert.equal(translateMacKeyEvent({ keyCode: 9, meta: true, ctrl: true }), null);
});

test('printable characters are typed as themselves, shift and Option text included', () => {
    assert.deepEqual(translateMacKeyEvent({ keyCode: 0, text: 'a' }), { kind: 'key', keyCode: 'a', text: 'a', modifiers: [] });
    assert.deepEqual(translateMacKeyEvent({ keyCode: 0, text: 'A', shift: true }), { kind: 'key', keyCode: 'A', text: 'A', modifiers: ['shift'] });
    assert.deepEqual(translateMacKeyEvent({ keyCode: 14, text: 'é', alt: true }), { kind: 'key', keyCode: 'é', text: 'é', modifiers: ['alt'] });
});

test('Return types a newline character and named keys go by their Chromium names', () => {
    assert.deepEqual(translateMacKeyEvent({ keyCode: 36, text: '\r' }), { kind: 'key', keyCode: 'Return', text: '\r', modifiers: [] });
    assert.deepEqual(translateMacKeyEvent({ keyCode: 76, text: '\u0003' }), { kind: 'key', keyCode: 'Return', text: '\r', modifiers: [] });
    assert.deepEqual(translateMacKeyEvent({ keyCode: 49, text: ' ' }), { kind: 'key', keyCode: 'Space', text: ' ', modifiers: [] });
    assert.deepEqual(translateMacKeyEvent({ keyCode: 51, text: '\u007f' }), { kind: 'key', keyCode: 'Backspace', text: null, modifiers: [] });
    assert.deepEqual(translateMacKeyEvent({ keyCode: 53, text: '\u001b' }), { kind: 'key', keyCode: 'Escape', text: null, modifiers: [] });
    const names = [117, 48, 123, 124, 125, 126, 115, 119, 116, 121].map(keyCode => translateMacKeyEvent({ keyCode }).keyCode);
    assert.deepEqual(names, ['Delete', 'Tab', 'Left', 'Right', 'Down', 'Up', 'Home', 'End', 'PageUp', 'PageDown']);
});

test('named keys keep their modifiers and auto-repeat', () => {
    assert.deepEqual(translateMacKeyEvent({ keyCode: 123, shift: true, meta: true, isRepeat: true }).modifiers, ['shift', 'meta', 'isAutoRepeat']);
    assert.deepEqual(translateMacKeyEvent({ keyCode: 51, alt: true }).modifiers, ['alt']);
});

test('function keys and other keys without text are dropped', () => {
    assert.equal(translateMacKeyEvent({ keyCode: 122, text: '' }), null);
    assert.equal(translateMacKeyEvent({ keyCode: 122, text: '' }), null);
    assert.equal(translateMacKeyEvent({ keyCode: 1, text: 's', meta: true }), null);
    assert.equal(translateMacKeyEvent({ keyCode: 1, text: 's', ctrl: true }), null);
});
