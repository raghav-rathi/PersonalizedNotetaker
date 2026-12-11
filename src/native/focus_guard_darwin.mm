// JS API:
//   start(callback) -> boolean   tap runs on its own thread; callback gets plain event objects on the JS thread
//   stop() -> boolean
//   setBounds(x, y, width, height)   overlay bounds in screen points, as BrowserWindow.getBounds() gives them
//   setMouseCapture(bool), setKeyCapture(bool), setCopyCapture(bool)

#include <node_api.h>

#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>

#include <algorithm>
#include <atomic>
#include <bitset>
#include <chrono>
#include <future>
#include <mutex>
#include <string>
#include <thread>

namespace {

enum class Kind { MouseDown, MouseUp, MouseMove, MouseLeave, MouseWheel, KeyDown, OutsideClick };

struct TapEvent {
    Kind kind;
    bool rightButton = false;
    double x = 0, y = 0;
    int clickCount = 1;
    bool leftDown = false, rightDown = false;
    double deltaX = 0, deltaY = 0;
    bool isPrecise = false;
    int keyCode = 0;
    std::u16string text;
    bool isRepeat = false;
    bool shift = false, ctrl = false, alt = false, meta = false;
};

struct Bounds {
    double x = 0, y = 0, width = 0, height = 0;
    bool contains(CGPoint p) const { return width > 0 && p.x >= x && p.x < x + width && p.y >= y && p.y < y + height; }
};

std::mutex boundsMutex;
Bounds overlayBounds;

std::atomic<bool> interceptMouse{false};
std::atomic<bool> interceptKeys{false};
std::atomic<bool> interceptCopy{false};
std::atomic<bool> pressOwnedByOverlay{false};
std::atomic<bool> hoverInside{false};
std::chrono::steady_clock::time_point lastHoverEmit{};

std::atomic<int> swallowedCount{0};
std::mutex swallowedMutex;
std::bitset<256> swallowedKeys;

// The keyboard layout is read on the JS (main) thread: Text Input Source calls are main-thread only.
std::mutex layoutMutex;
CFDataRef keyboardLayout = nullptr;

napi_threadsafe_function tsfn = nullptr;
std::thread tapThread;
CFRunLoopRef tapRunLoop = nullptr;
CFMachPortRef tapPort = nullptr;

void refreshKeyboardLayout() {
    TISInputSourceRef source = TISCopyCurrentKeyboardLayoutInputSource();
    CFDataRef data = nullptr;
    if (source) {
        data = (CFDataRef)TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData);
        if (data) CFRetain(data);
        CFRelease(source);
    }
    std::lock_guard<std::mutex> lock(layoutMutex);
    if (keyboardLayout) CFRelease(keyboardLayout);
    keyboardLayout = data;
}

std::u16string keyText(CGEventRef event, int keyCode, CGEventFlags flags) {
    if (flags & (kCGEventFlagMaskCommand | kCGEventFlagMaskControl)) return u"";
    UniChar chars[8];
    UniCharCount length = 0;
    CGEventKeyboardGetUnicodeString(event, 8, &length, chars);
    if (length > 0) return std::u16string(reinterpret_cast<const char16_t *>(chars), length);

    std::lock_guard<std::mutex> lock(layoutMutex);
    if (!keyboardLayout) return u"";
    UInt32 deadKeyState = 0;
    UInt32 modifierState = 0;
    if (flags & kCGEventFlagMaskShift) modifierState |= shiftKey >> 8;
    if (flags & kCGEventFlagMaskAlphaShift) modifierState |= alphaLock >> 8;
    if (flags & kCGEventFlagMaskAlternate) modifierState |= optionKey >> 8;
    OSStatus status = UCKeyTranslate((const UCKeyboardLayout *)CFDataGetBytePtr(keyboardLayout), (UInt16)keyCode, kUCKeyActionDown,
                                     modifierState, LMGetKbdType(), kUCKeyTranslateNoDeadKeysBit, &deadKeyState, 8, &length, chars);
    return status == noErr ? std::u16string(reinterpret_cast<const char16_t *>(chars), length) : u"";
}

void emit(TapEvent *event) {
    if (!tsfn || napi_call_threadsafe_function(tsfn, event, napi_tsfn_nonblocking) != napi_ok) delete event;
}

TapEvent *mouseEvent(Kind kind, CGPoint location, CGEventFlags flags) {
    auto *event = new TapEvent();
    event->kind = kind;
    event->x = location.x;
    event->y = location.y;
    event->shift = flags & kCGEventFlagMaskShift;
    event->ctrl = flags & kCGEventFlagMaskControl;
    event->alt = flags & kCGEventFlagMaskAlternate;
    event->meta = flags & kCGEventFlagMaskCommand;
    return event;
}

bool isGlobalShortcut(int keyCode, bool ctrl, bool alt, bool meta) {
    if (ctrl || (meta && alt)) return true;
    bool arrow = keyCode == kVK_LeftArrow || keyCode == kVK_RightArrow || keyCode == kVK_DownArrow || keyCode == kVK_UpArrow;
    if (alt && arrow) return true;
    if (!meta) return false;
    switch (keyCode) {
        case kVK_ANSI_A:
        case kVK_ANSI_Z:
        case kVK_ANSI_X:
        case kVK_ANSI_C:
        case kVK_ANSI_V:
        case kVK_Delete:
        case kVK_ForwardDelete:
            return false;
        default:
            return !arrow;
    }
}

CGEventRef handleKey(CGEventType type, CGEventRef event) {
    int keyCode = (int)CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode);
    if (keyCode < 0 || keyCode > 255) return event;
    if (type == kCGEventKeyUp) {
        if (swallowedCount.load() == 0) return event;
        std::lock_guard<std::mutex> lock(swallowedMutex);
        if (!swallowedKeys.test(keyCode)) return event;
        swallowedKeys.reset(keyCode);
        swallowedCount.fetch_sub(1);
        return nullptr;
    }

    bool keysOn = interceptKeys.load();
    bool copyOn = interceptCopy.load();
    if (!keysOn && !copyOn) return event;

    CGEventFlags flags = CGEventGetFlags(event);
    bool shift = flags & kCGEventFlagMaskShift;
    bool ctrl = flags & kCGEventFlagMaskControl;
    bool alt = flags & kCGEventFlagMaskAlternate;
    bool meta = flags & kCGEventFlagMaskCommand;

    bool capture = keysOn ? !isGlobalShortcut(keyCode, ctrl, alt, meta) : (keyCode == kVK_ANSI_C && meta && !ctrl && !alt && !shift);
    if (!capture) return event;

    {
        std::lock_guard<std::mutex> lock(swallowedMutex);
        if (!swallowedKeys.test(keyCode)) {
            swallowedKeys.set(keyCode);
            swallowedCount.fetch_add(1);
        }
    }
    auto *out = new TapEvent();
    out->kind = Kind::KeyDown;
    out->keyCode = keyCode;
    out->text = keyText(event, keyCode, flags);
    out->isRepeat = CGEventGetIntegerValueField(event, kCGKeyboardEventAutorepeat) != 0;
    out->shift = shift;
    out->ctrl = ctrl;
    out->alt = alt;
    out->meta = meta;
    emit(out);
    return nullptr;
}

CGEventRef swallowTypingModifiers(CGEventRef event) {
    int keyCode = (int)CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode);
    CGEventFlags mask;
    switch (keyCode) {
        case kVK_Shift:
        case kVK_RightShift:
            mask = kCGEventFlagMaskShift;
            break;
        case kVK_Control:
        case kVK_RightControl:
            mask = kCGEventFlagMaskControl;
            break;
        default:
            return event;
    }
    bool pressed = CGEventGetFlags(event) & mask;
    if (pressed) {
        if (!interceptKeys.load()) return event;
        std::lock_guard<std::mutex> lock(swallowedMutex);
        if (!swallowedKeys.test(keyCode)) {
            swallowedKeys.set(keyCode);
            swallowedCount.fetch_add(1);
        }
        return nullptr;
    }
    if (swallowedCount.load() == 0) return event;
    std::lock_guard<std::mutex> lock(swallowedMutex);
    if (!swallowedKeys.test(keyCode)) return event;
    swallowedKeys.reset(keyCode);
    swallowedCount.fetch_sub(1);
    return nullptr;
}

CGEventRef tapCallback(CGEventTapProxy, CGEventType type, CGEventRef event, void *) {
    if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
        if (tapPort) CGEventTapEnable(tapPort, true);
        return event;
    }
    if (type == kCGEventKeyDown || type == kCGEventKeyUp) return handleKey(type, event);
    if (type == kCGEventFlagsChanged) return swallowTypingModifiers(event);

    bool mouse = interceptMouse.load();
    if (!mouse && !pressOwnedByOverlay.load() && !hoverInside.load()) return event;

    CGPoint location = CGEventGetLocation(event);
    CGEventFlags flags = CGEventGetFlags(event);
    bool inside = false;
    if (mouse) {
        std::lock_guard<std::mutex> lock(boundsMutex);
        inside = overlayBounds.contains(location);
    }
    bool right = type == kCGEventRightMouseDown || type == kCGEventRightMouseUp || type == kCGEventRightMouseDragged;

    switch (type) {
        case kCGEventLeftMouseDown:
        case kCGEventRightMouseDown: {
            if (mouse && inside) {
                pressOwnedByOverlay = true;
                TapEvent *out = mouseEvent(Kind::MouseDown, location, flags);
                out->rightButton = right;
                out->clickCount = std::max<int>(1, (int)CGEventGetIntegerValueField(event, kCGMouseEventClickState));
                emit(out);
                return nullptr;
            }
            bool hadKeys = interceptKeys.exchange(false);
            bool hadCopy = interceptCopy.exchange(false);
            if (hadKeys || hadCopy) emit(mouseEvent(Kind::OutsideClick, location, flags));
            return event;
        }
        case kCGEventLeftMouseUp:
        case kCGEventRightMouseUp: {
            if (!pressOwnedByOverlay.exchange(false)) return event;
            TapEvent *out = mouseEvent(Kind::MouseUp, location, flags);
            out->rightButton = right;
            out->clickCount = std::max<int>(1, (int)CGEventGetIntegerValueField(event, kCGMouseEventClickState));
            emit(out);
            return nullptr;
        }
        case kCGEventLeftMouseDragged:
        case kCGEventRightMouseDragged: {
            if (!pressOwnedByOverlay.load()) return event;
            TapEvent *out = mouseEvent(Kind::MouseMove, location, flags);
            out->leftDown = !right;
            out->rightDown = right;
            emit(out);
            return nullptr;
        }
        case kCGEventMouseMoved: {
            if (mouse && inside) {
                auto now = std::chrono::steady_clock::now();
                bool entered = !hoverInside.exchange(true);
                if (entered || now - lastHoverEmit >= std::chrono::milliseconds(16)) {
                    lastHoverEmit = now;
                    emit(mouseEvent(Kind::MouseMove, location, flags));
                }
            } else if (hoverInside.exchange(false)) {
                emit(mouseEvent(Kind::MouseLeave, location, flags));
            }
            return event;
        }
        case kCGEventScrollWheel: {
            if (!(mouse && inside)) return event;
            TapEvent *out = mouseEvent(Kind::MouseWheel, location, flags);
            out->isPrecise = CGEventGetIntegerValueField(event, kCGScrollWheelEventIsContinuous) != 0;
            if (out->isPrecise) {
                out->deltaY = CGEventGetDoubleValueField(event, kCGScrollWheelEventPointDeltaAxis1);
                out->deltaX = CGEventGetDoubleValueField(event, kCGScrollWheelEventPointDeltaAxis2);
            } else {
                // Chromium scrolls 40 px per wheel notch (kScrollbarPixelsPerCocoaTick).
                out->deltaY = CGEventGetDoubleValueField(event, kCGScrollWheelEventDeltaAxis1) * 40;
                out->deltaX = CGEventGetDoubleValueField(event, kCGScrollWheelEventDeltaAxis2) * 40;
            }
            emit(out);
            return nullptr;
        }
        default:
            return event;
    }
}

void setProperty(napi_env env, napi_value object, const char *name, napi_value value) { napi_set_named_property(env, object, name, value); }

void setString(napi_env env, napi_value object, const char *name, const char *value) {
    napi_value v;
    napi_create_string_utf8(env, value, NAPI_AUTO_LENGTH, &v);
    setProperty(env, object, name, v);
}

void setNumber(napi_env env, napi_value object, const char *name, double value) {
    napi_value v;
    napi_create_double(env, value, &v);
    setProperty(env, object, name, v);
}

void setBool(napi_env env, napi_value object, const char *name, bool value) {
    napi_value v;
    napi_get_boolean(env, value, &v);
    setProperty(env, object, name, v);
}

const char *kindName(Kind kind) {
    switch (kind) {
        case Kind::MouseDown: return "mouseDown";
        case Kind::MouseUp: return "mouseUp";
        case Kind::MouseMove: return "mouseMove";
        case Kind::MouseLeave: return "mouseLeave";
        case Kind::MouseWheel: return "mouseWheel";
        case Kind::KeyDown: return "keyDown";
        case Kind::OutsideClick: return "outsideClick";
    }
    return "unknown";
}

void callJs(napi_env env, napi_value callback, void *, void *data) {
    auto *event = static_cast<TapEvent *>(data);
    if (env && callback) {
        napi_value object;
        napi_create_object(env, &object);
        setString(env, object, "type", kindName(event->kind));
        setBool(env, object, "shift", event->shift);
        setBool(env, object, "ctrl", event->ctrl);
        setBool(env, object, "alt", event->alt);
        setBool(env, object, "meta", event->meta);
        if (event->kind == Kind::KeyDown) {
            setNumber(env, object, "keyCode", event->keyCode);
            napi_value text;
            napi_create_string_utf16(env, event->text.data(), event->text.size(), &text);
            setProperty(env, object, "text", text);
            setBool(env, object, "isRepeat", event->isRepeat);
        } else {
            setNumber(env, object, "screenX", event->x);
            setNumber(env, object, "screenY", event->y);
        }
        if (event->kind == Kind::MouseDown || event->kind == Kind::MouseUp) {
            setString(env, object, "button", event->rightButton ? "right" : "left");
            setNumber(env, object, "clickCount", event->clickCount);
        }
        if (event->kind == Kind::MouseMove) {
            setBool(env, object, "leftDown", event->leftDown);
            setBool(env, object, "rightDown", event->rightDown);
        }
        if (event->kind == Kind::MouseWheel) {
            setNumber(env, object, "deltaX", event->deltaX);
            setNumber(env, object, "deltaY", event->deltaY);
            setBool(env, object, "isPrecise", event->isPrecise);
        }
        napi_value global;
        napi_get_global(env, &global);
        napi_call_function(env, global, callback, 1, &object, nullptr);
    }
    delete event;
}

napi_value boolValue(napi_env env, bool value) {
    napi_value v;
    napi_get_boolean(env, value, &v);
    return v;
}

void stopTap() {
    interceptMouse = false;
    interceptKeys = false;
    interceptCopy = false;
    pressOwnedByOverlay = false;
    hoverInside = false;
    if (tapRunLoop) {
        CFRunLoopRef rl = tapRunLoop;
        CFRunLoopPerformBlock(rl, kCFRunLoopCommonModes, ^{ CFRunLoopStop(rl); });
        CFRunLoopWakeUp(rl);
    }
    if (tapThread.joinable()) tapThread.join();
    tapRunLoop = nullptr;
    {
        std::lock_guard<std::mutex> lock(swallowedMutex);
        swallowedKeys.reset();
        swallowedCount = 0;
    }
}

napi_value Start(napi_env env, napi_callback_info info) {
    if (tapThread.joinable()) return boolValue(env, true);
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    napi_valuetype type = napi_undefined;
    if (argc < 1 || napi_typeof(env, argv[0], &type) != napi_ok || type != napi_function) {
        napi_throw_type_error(env, nullptr, "start(callback) needs a function");
        return nullptr;
    }
    napi_value name;
    napi_create_string_utf8(env, "focusGuardTap", NAPI_AUTO_LENGTH, &name);
    if (napi_create_threadsafe_function(env, argv[0], nullptr, name, 0, 1, nullptr, nullptr, nullptr, callJs, &tsfn) != napi_ok) {
        tsfn = nullptr;
        return boolValue(env, false);
    }
    napi_unref_threadsafe_function(env, tsfn);
    refreshKeyboardLayout();

    std::promise<bool> readyPromise;
    auto readyFuture = readyPromise.get_future();
    tapThread = std::thread([p = std::move(readyPromise)]() mutable {
        CGEventMask mask = CGEventMaskBit(kCGEventLeftMouseDown) | CGEventMaskBit(kCGEventLeftMouseUp) | CGEventMaskBit(kCGEventRightMouseDown) |
                           CGEventMaskBit(kCGEventRightMouseUp) | CGEventMaskBit(kCGEventLeftMouseDragged) |
                           CGEventMaskBit(kCGEventRightMouseDragged) | CGEventMaskBit(kCGEventMouseMoved) | CGEventMaskBit(kCGEventScrollWheel) |
                           CGEventMaskBit(kCGEventKeyDown) | CGEventMaskBit(kCGEventKeyUp) | CGEventMaskBit(kCGEventFlagsChanged);
        CFMachPortRef port = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault, mask, tapCallback, nullptr);
        CFRunLoopSourceRef source = port ? CFMachPortCreateRunLoopSource(kCFAllocatorDefault, port, 0) : nullptr;
        if (source) {
            tapPort = port;
            tapRunLoop = CFRunLoopGetCurrent();
            CFRunLoopAddSource(tapRunLoop, source, kCFRunLoopCommonModes);
            CGEventTapEnable(port, true);
        }
        p.set_value(source != nullptr);
        if (source) {
            CFRunLoopRun();
            CGEventTapEnable(port, false);
            CFRunLoopRemoveSource(CFRunLoopGetCurrent(), source, kCFRunLoopCommonModes);
            CFRelease(source);
        }
        tapPort = nullptr;
        if (port) {
            CFMachPortInvalidate(port);
            CFRelease(port);
        }
    });
    bool created = readyFuture.get();
    if (!created) {
        tapThread.join();
        napi_release_threadsafe_function(tsfn, napi_tsfn_abort);
        tsfn = nullptr;
    }
    return boolValue(env, created);
}

napi_value Stop(napi_env env, napi_callback_info) {
    bool wasRunning = tapThread.joinable();
    stopTap();
    if (tsfn) {
        napi_release_threadsafe_function(tsfn, napi_tsfn_abort);
        tsfn = nullptr;
    }
    return boolValue(env, wasRunning);
}

napi_value SetBounds(napi_env env, napi_callback_info info) {
    size_t argc = 4;
    napi_value argv[4];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    double values[4] = {0, 0, 0, 0};
    for (size_t i = 0; i < 4 && i < argc; i++) napi_get_value_double(env, argv[i], &values[i]);
    std::lock_guard<std::mutex> lock(boundsMutex);
    overlayBounds = {values[0], values[1], values[2], values[3]};
    return nullptr;
}

bool firstBool(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    bool value = false;
    if (argc > 0) napi_get_value_bool(env, argv[0], &value);
    return value;
}

napi_value SetMouseCapture(napi_env env, napi_callback_info info) {
    bool enabled = firstBool(env, info);
    interceptMouse = enabled;
    if (!enabled) {
        pressOwnedByOverlay = false;
        hoverInside = false;
    }
    return nullptr;
}

napi_value SetKeyCapture(napi_env env, napi_callback_info info) {
    bool enabled = firstBool(env, info);
    if (enabled && !interceptKeys.load()) refreshKeyboardLayout();
    interceptKeys = enabled;
    return nullptr;
}

napi_value SetCopyCapture(napi_env env, napi_callback_info info) {
    interceptCopy = firstBool(env, info);
    return nullptr;
}

napi_value Init(napi_env env, napi_value exports) {
    napi_property_descriptor properties[] = {
        {"start", nullptr, Start, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"stop", nullptr, Stop, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"setBounds", nullptr, SetBounds, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"setMouseCapture", nullptr, SetMouseCapture, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"setKeyCapture", nullptr, SetKeyCapture, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"setCopyCapture", nullptr, SetCopyCapture, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    };
    napi_define_properties(env, exports, sizeof(properties) / sizeof(properties[0]), properties);
    return exports;
}

}

NAPI_MODULE(focus_guard_darwin, Init)
