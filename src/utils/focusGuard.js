const { ipcMain, systemPreferences } = require('electron');
const { createFocusGuardState, reduceFocusGuardState, deriveFocusGuardEffects, translateMacKeyEvent } = require('./focusGuardState');

let nativeTap = null;
let nativeLoadAttempted = false;
let tapRunning = false;
let mainWindow = null;
let state = createFocusGuardState();
let cachedBounds = null;
let heldMousePress = null;
let dragAnchor = null;
let resizeAnchor = null;
let markAltChordUsed = () => {};
let onResizeMove = () => {};
let onResizeEnd = () => {};
let ipcRegistered = false;

function loadNativeTap() {
    if (nativeLoadAttempted) return nativeTap;
    nativeLoadAttempted = true;
    if (process.platform !== 'darwin') return null;
    try {
        nativeTap = require('../native/focus_guard_darwin.node');
    } catch (error) {
        console.warn('Focus guard addon unavailable (run npm run build:native:mac); clicking the overlay will blur other apps:', error.message);
    }
    return nativeTap;
}

function isAccessibilityTrusted() {
    try {
        return systemPreferences.isTrustedAccessibilityClient(false);
    } catch {
        return false;
    }
}

function isFocusGuardSupported() {
    return process.platform === 'darwin' && Boolean(loadNativeTap());
}

function canStartFocusGuardOnLaunch() {
    return isFocusGuardSupported() && isAccessibilityTrusted();
}

function liveWindow() {
    return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

function dispatch(action) {
    state = reduceFocusGuardState(state, action);
    const effects = deriveFocusGuardEffects(state);
    const win = liveWindow();
    if (win) {
        if (effects.ignoreMouseEvents) win.setIgnoreMouseEvents(true, { forward: effects.forwardMouseEvents });
        else win.setIgnoreMouseEvents(false);
    }
    if (tapRunning) {
        nativeTap.setMouseCapture(effects.tapCaptureMouse);
        nativeTap.setKeyCapture(effects.tapCaptureKeys);
        nativeTap.setCopyCapture(effects.tapCaptureCopy);
    }
    if (!effects.tapCaptureMouse) heldMousePress = dragAnchor = resizeAnchor = null;
}

function setFocusGuardClickThrough(enabled) {
    dispatch({ type: 'CLICK_THROUGH', enabled });
}

function syncFocusGuardBounds() {
    const win = liveWindow();
    if (!win) return;
    cachedBounds = win.getBounds();
    if (tapRunning) nativeTap.setBounds(cachedBounds.x, cachedBounds.y, cachedBounds.width, cachedBounds.height);
}

function modifiersOf(ev) {
    const modifiers = [];
    if (ev.shift) modifiers.push('shift');
    if (ev.ctrl) modifiers.push('control');
    if (ev.alt) modifiers.push('alt');
    if (ev.meta) modifiers.push('meta');
    return modifiers;
}

function forwardMouse(win, ev) {
    const bounds = cachedBounds || win.getBounds();
    const clamp = (value, size) => Math.min(Math.max(Math.round(value), 0), Math.max(size - 1, 0));
    const modifiers = modifiersOf(ev);
    if (ev.leftDown) modifiers.push('leftButtonDown');
    if (ev.rightDown) modifiers.push('rightButtonDown');
    const input = {
        type: ev.type,
        x: clamp(ev.screenX - bounds.x, bounds.width),
        y: clamp(ev.screenY - bounds.y, bounds.height),
        globalX: Math.round(ev.screenX),
        globalY: Math.round(ev.screenY),
        modifiers,
    };
    if (ev.type === 'mouseDown' || ev.type === 'mouseUp') Object.assign(input, { button: ev.button, clickCount: ev.clickCount });
    if (ev.type === 'mouseWheel')
        Object.assign(input, { deltaX: ev.deltaX, deltaY: ev.deltaY, hasPreciseScrollingDeltas: ev.isPrecise, canScroll: true });
    if (ev.type === 'mouseDown') {
        if (ev.alt) markAltChordUsed();
        win.webContents.focus();
    }
    win.webContents.sendInputEvent(input);
}

function forwardKey(win, ev) {
    if (ev.alt) markAltChordUsed();
    const action = translateMacKeyEvent(ev);
    if (!action) return;
    const contents = win.webContents;
    contents.focus();
    if (action.kind === 'editCommand') {
        contents[action.command]();
        return;
    }
    const { keyCode, text, modifiers } = action;
    contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (text) contents.sendInputEvent({ type: 'char', keyCode: text, modifiers });
    contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
}

function startFocusGuardResize(edge) {
    if (!tapRunning || !heldMousePress || !edge) return false;
    dragAnchor = null;
    resizeAnchor = { ...heldMousePress, edge: String(edge) };
    return true;
}

function isFocusGuardResizing() {
    return Boolean(resizeAnchor);
}

function moveWindowWithDrag(win, ev) {
    win.setPosition(
        Math.round(dragAnchor.bounds.x + ev.screenX - dragAnchor.cursor.x),
        Math.round(dragAnchor.bounds.y + ev.screenY - dragAnchor.cursor.y)
    );
    syncFocusGuardBounds();
}

function handleTapEvent(ev) {
    const win = liveWindow();
    if (!win) return;
    if (ev.type === 'keyDown') return forwardKey(win, ev);
    if (ev.type === 'outsideClick') {
        dispatch({ type: 'OUTSIDE_CLICK' });
        win.webContents.send('focus-guard:outside-click');
        return;
    }
    if (ev.type === 'mouseDown') {
        syncFocusGuardBounds();
        heldMousePress = { cursor: { x: ev.screenX, y: ev.screenY }, bounds: cachedBounds };
    }
    if (resizeAnchor && ev.type === 'mouseMove') {
        onResizeMove(win, resizeAnchor.bounds, resizeAnchor.edge, ev.screenX - resizeAnchor.cursor.x, ev.screenY - resizeAnchor.cursor.y);
        return;
    }
    if (dragAnchor && ev.type === 'mouseMove') {
        moveWindowWithDrag(win, ev);
        return;
    }
    if (resizeAnchor && ev.type === 'mouseUp') {
        onResizeMove(win, resizeAnchor.bounds, resizeAnchor.edge, ev.screenX - resizeAnchor.cursor.x, ev.screenY - resizeAnchor.cursor.y);
        resizeAnchor = null;
        heldMousePress = null;
        onResizeEnd(win);
        forwardMouse(win, ev);
        return;
    }
    if (dragAnchor && ev.type === 'mouseUp') moveWindowWithDrag(win, ev);
    if (ev.type === 'mouseUp') heldMousePress = dragAnchor = resizeAnchor = null;
    forwardMouse(win, ev);
}

function startFocusGuard() {
    const win = liveWindow();
    if (tapRunning) return true;
    if (!win) return false;
    let started = false;
    if (isFocusGuardSupported() && isAccessibilityTrusted()) {
        try {
            started = nativeTap.start(handleTapEvent);
        } catch (error) {
            console.warn('Focus guard could not start:', error.message);
        }
    }
    if (!started) {
        if (!win.isFocusable()) win.setFocusable(true);
        return false;
    }
    tapRunning = true;
    win.setFocusable(false);
    syncFocusGuardBounds();
    dispatch({ type: 'TAP_AVAILABLE' });
    win.webContents.send('focus-guard:status', { active: true });
    console.log('Focus guard on: clicks and typing in the overlay keep the app below focused');
    return true;
}

function stopFocusGuard() {
    heldMousePress = dragAnchor = resizeAnchor = null;
    if (!tapRunning) return;
    tapRunning = false;
    try {
        nativeTap.stop();
    } catch (error) {
        console.warn('Focus guard could not stop:', error.message);
    }
    dispatch({ type: 'TAP_UNAVAILABLE' });
    const win = liveWindow();
    if (win) {
        win.setFocusable(true);
        win.webContents.send('focus-guard:status', { active: false });
    }
}

function registerIpc() {
    if (ipcRegistered) return;
    ipcRegistered = true;
    const fromOverlay = event => {
        const win = liveWindow();
        return win && event.sender === win.webContents ? win : null;
    };
    ipcMain.handle('focus-guard:get-status', () => ({ active: state.tapAvailable }));
    ipcMain.on('focus-guard:input-active', (event, active) => {
        const win = fromOverlay(event);
        if (!win) return;
        dispatch({ type: 'TEXT_INPUT_ACTIVE', active: Boolean(active) });
        if (active && tapRunning) win.webContents.focus();
    });
    ipcMain.on('focus-guard:selection-active', (event, active) => {
        if (fromOverlay(event)) dispatch({ type: 'SELECTION_ACTIVE', active: Boolean(active) });
    });
    // -webkit-app-region: drag needs real mouse events, so drag regions move the window from here.
    ipcMain.on('focus-guard:drag-start', event => {
        if (fromOverlay(event) && heldMousePress && !resizeAnchor) dragAnchor = heldMousePress;
    });
    ipcMain.on('focus-guard:drag-end', event => {
        if (fromOverlay(event)) dragAnchor = null;
    });
}

/**
 * @param {Electron.BrowserWindow} win
 * @param {{ markAltChordUsed?: () => void, onResizeMove?: (win: Electron.BrowserWindow, startBounds: {x:number, y:number, width:number, height:number}, edge: string, dx: number, dy: number) => void, onResizeEnd?: (win: Electron.BrowserWindow) => void }} [options]
 */
function attachFocusGuard(win, options = {}) {
    mainWindow = win;
    markAltChordUsed = options.markAltChordUsed || (() => {});
    onResizeMove = options.onResizeMove || (() => {});
    onResizeEnd = options.onResizeEnd || (() => {});
    state = createFocusGuardState();
    cachedBounds = win.getBounds();
    heldMousePress = dragAnchor = resizeAnchor = null;
    dispatch({ type: 'WINDOW_VISIBILITY', visible: win.isVisible() });
    const visibility = visible => () => {
        dispatch({ type: 'WINDOW_VISIBILITY', visible: visible ?? (win.isVisible() && !win.isMinimized()) });
        syncFocusGuardBounds();
    };
    win.on('show', visibility(true));
    win.on('hide', visibility(false));
    win.on('minimize', visibility(false));
    win.on('restore', visibility(null));
    win.on('move', syncFocusGuardBounds);
    win.on('resize', syncFocusGuardBounds);
    win.on('moved', syncFocusGuardBounds);
    win.on('resized', syncFocusGuardBounds);
    win.once('closed', () => {
        if (mainWindow !== win) return;
        stopFocusGuard();
        mainWindow = null;
        cachedBounds = null;
    });
    registerIpc();
}

module.exports = {
    attachFocusGuard,
    canStartFocusGuardOnLaunch,
    isFocusGuardResizing,
    isFocusGuardSupported,
    setFocusGuardClickThrough,
    startFocusGuard,
    startFocusGuardResize,
    stopFocusGuard,
    syncFocusGuardBounds,
};
