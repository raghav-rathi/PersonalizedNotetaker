/**
 * @typedef {object} FocusGuardState
 * @property {boolean} tapAvailable the native event tap is running
 * @property {boolean} windowVisible
 * @property {boolean} clickThrough the user turned on click-through
 * @property {boolean} textInputActive an editable field in the overlay has focus
 * @property {boolean} selectionActive the overlay has selected text
 */

/**
 * @typedef {{ type: 'TAP_AVAILABLE' } | { type: 'TAP_UNAVAILABLE' } | { type: 'WINDOW_VISIBILITY', visible: boolean }
 *   | { type: 'CLICK_THROUGH', enabled: boolean } | { type: 'TEXT_INPUT_ACTIVE', active: boolean }
 *   | { type: 'SELECTION_ACTIVE', active: boolean } | { type: 'OUTSIDE_CLICK' }} FocusGuardAction
 */

/** @returns {FocusGuardState} */
function createFocusGuardState() {
    return { tapAvailable: false, windowVisible: false, clickThrough: false, textInputActive: false, selectionActive: false };
}

/** @param {FocusGuardState} state */
function canCapture(state) {
    return state.tapAvailable && state.windowVisible && !state.clickThrough;
}

/**
 * @param {FocusGuardState} state
 * @param {FocusGuardAction} action
 * @returns {FocusGuardState}
 */
function reduceFocusGuardState(state, action) {
    let next;
    switch (action.type) {
        case 'TAP_AVAILABLE':
            next = { ...state, tapAvailable: true };
            break;
        case 'TAP_UNAVAILABLE':
            next = { ...state, tapAvailable: false };
            break;
        case 'WINDOW_VISIBILITY':
            next = { ...state, windowVisible: Boolean(action.visible) };
            break;
        case 'CLICK_THROUGH':
            next = { ...state, clickThrough: Boolean(action.enabled) };
            break;
        case 'TEXT_INPUT_ACTIVE':
            next = { ...state, textInputActive: Boolean(action.active) };
            break;
        case 'SELECTION_ACTIVE':
            next = { ...state, selectionActive: Boolean(action.active) };
            break;
        case 'OUTSIDE_CLICK':
            next = { ...state, textInputActive: false, selectionActive: false };
            break;
        default:
            return state;
    }
    if (!canCapture(next)) {
        next.textInputActive = false;
        next.selectionActive = false;
    }
    return next;
}

/** @param {FocusGuardState} state */
function deriveFocusGuardEffects(state) {
    const capturing = canCapture(state);
    return {
        active: state.tapAvailable,
        ignoreMouseEvents: state.clickThrough || (state.tapAvailable && state.windowVisible),
        forwardMouseEvents: state.clickThrough,
        tapCaptureMouse: capturing,
        tapCaptureKeys: capturing && state.textInputActive,
        tapCaptureCopy: capturing && !state.textInputActive && state.selectionActive,
    };
}

// macOS virtual key codes (HIToolbox Events.h) to Electron sendInputEvent key codes. `text` is the character
// Chromium gets as a `char` event, as a real key press would send it.
const SPECIAL_KEYS = new Map([
    [36, { keyCode: 'Return', text: '\r' }],
    [76, { keyCode: 'Return', text: '\r' }],
    [48, { keyCode: 'Tab', text: '\t' }],
    [49, { keyCode: 'Space', text: ' ' }],
    [51, { keyCode: 'Backspace', text: null }],
    [117, { keyCode: 'Delete', text: null }],
    [53, { keyCode: 'Escape', text: null }],
    [123, { keyCode: 'Left', text: null }],
    [124, { keyCode: 'Right', text: null }],
    [125, { keyCode: 'Down', text: null }],
    [126, { keyCode: 'Up', text: null }],
    [115, { keyCode: 'Home', text: null }],
    [119, { keyCode: 'End', text: null }],
    [116, { keyCode: 'PageUp', text: null }],
    [121, { keyCode: 'PageDown', text: null }],
]);

/** @type {Map<number, 'selectAll' | 'copy' | 'cut' | 'paste' | 'undo'>} */
const EDIT_COMMANDS = new Map([
    [0, 'selectAll'],
    [8, 'copy'],
    [7, 'cut'],
    [9, 'paste'],
    [6, 'undo'],
]);

/** Control characters and the 0xF700-0xF8FF function-key range (arrows, F1...) that macOS reports as text. */
function isPrintable(text) {
    if (!text) return false;
    for (const char of text) {
        const code = char.codePointAt(0);
        if (code < 0x20 || code === 0x7f || (code >= 0xf700 && code <= 0xf8ff)) return false;
    }
    return true;
}

/**
 * @typedef {{ keyCode: number, text?: string | null, isRepeat?: boolean, shift?: boolean, ctrl?: boolean, alt?: boolean, meta?: boolean }} MacKeyEvent
 * @typedef {{ kind: 'editCommand', command: 'selectAll' | 'copy' | 'cut' | 'paste' | 'undo' | 'redo' }
 *   | { kind: 'key', keyCode: string, text: string | null, modifiers: string[] }} KeyAction
 */

/**
 * @param {MacKeyEvent} ev a key press the native tap took from the system
 * @returns {KeyAction | null} null when the overlay has no use for the key
 */
function translateMacKeyEvent(ev) {
    if (ev.meta && !ev.ctrl && !ev.alt) {
        if (ev.keyCode === 6 && ev.shift) return { kind: 'editCommand', command: 'redo' };
        const command = EDIT_COMMANDS.get(ev.keyCode);
        if (command) return { kind: 'editCommand', command };
    }
    const modifiers = [];
    if (ev.shift) modifiers.push('shift');
    if (ev.ctrl) modifiers.push('control');
    if (ev.alt) modifiers.push('alt');
    if (ev.meta) modifiers.push('meta');
    if (ev.isRepeat) modifiers.push('isAutoRepeat');

    const special = SPECIAL_KEYS.get(ev.keyCode);
    if (special) return { kind: 'key', keyCode: special.keyCode, text: special.text, modifiers };
    if (!ev.meta && !ev.ctrl && isPrintable(ev.text)) return { kind: 'key', keyCode: ev.text, text: ev.text, modifiers };
    return null;
}

module.exports = {
    createFocusGuardState,
    reduceFocusGuardState,
    deriveFocusGuardEffects,
    translateMacKeyEvent,
};
