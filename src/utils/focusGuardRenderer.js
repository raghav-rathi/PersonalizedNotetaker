(() => {
    const { ipcRenderer } = require('electron');

    const NON_TEXT_INPUT_TYPES = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);
    const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'LABEL']);

    let active = false;
    let inputActive = false;
    let selectionActive = false;
    let dragging = false;
    let popover = null;

    function isEditableElement(el) {
        if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
        if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
        return el.tagName === 'INPUT' && !NON_TEXT_INPUT_TYPES.has((el.type || 'text').toLowerCase());
    }

    function getDeepActiveElement() {
        let el = document.activeElement;
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
        return el;
    }

    // Chromium's document selection includes text selected inside shadow roots.
    function getDeepSelectionText() {
        return window.getSelection()?.toString() || '';
    }

    function setInputActive(next) {
        if (next === inputActive) return;
        inputActive = next;
        ipcRenderer.send('focus-guard:input-active', next);
    }

    function setSelectionActive(next) {
        if (next === selectionActive) return;
        selectionActive = next;
        ipcRenderer.send('focus-guard:selection-active', next);
    }

    function releaseTextInput() {
        const el = getDeepActiveElement();
        if (isEditableElement(el)) el.blur();
        setInputActive(false);
    }

    function updateSelection() {
        if (active) setSelectionActive(Boolean(getDeepSelectionText().trim()));
    }

    // -webkit-app-region is inherited, so the target's own value says whether it drags, unless it sits in a control.
    function isDragRegion(path) {
        const elements = path.filter(node => node.nodeType === Node.ELEMENT_NODE);
        if (elements.some(el => INTERACTIVE_TAGS.has(el.tagName))) return false;
        return Boolean(elements[0]) && getComputedStyle(elements[0]).getPropertyValue('-webkit-app-region') === 'drag';
    }

    function closeSelectPopover() {
        popover?.remove();
        popover = null;
    }

    function opaqueThemeColor(name, fallback) {
        const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
        return rgb ? `rgb(${rgb[1]}, ${rgb[2]}, ${rgb[3]})` : value || fallback;
    }

    function openSelectPopover(select) {
        closeSelectPopover();
        const rect = select.getBoundingClientRect();
        const background = opaqueThemeColor('--bg-elevated', '#191919');
        const hover = opaqueThemeColor('--bg-hover', '#1f1f1f');
        const menu = document.createElement('div');
        menu.setAttribute('role', 'listbox');
        Object.assign(menu.style, {
            position: 'fixed',
            zIndex: '2147483647',
            minWidth: `${Math.max(rect.width, 120)}px`,
            maxWidth: `${window.innerWidth - 16}px`,
            overflowY: 'auto',
            padding: '4px',
            background,
            border: '1px solid var(--border, #222222)',
            borderRadius: 'var(--radius-md, 8px)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
            font: `var(--font-size-sm, 13px) var(--font, -apple-system, system-ui, sans-serif)`,
            color: 'var(--text-primary, #f5f5f5)',
        });
        for (const option of Array.from(select.options)) {
            const item = document.createElement('div');
            item.setAttribute('role', 'option');
            item.textContent = option.textContent;
            const selected = option.index === select.selectedIndex;
            Object.assign(item.style, {
                padding: '6px 10px',
                borderRadius: 'var(--radius-sm, 4px)',
                cursor: option.disabled ? 'default' : 'pointer',
                whiteSpace: 'nowrap',
                opacity: option.disabled ? '0.4' : '1',
                background: selected ? hover : 'transparent',
                color: selected ? 'var(--accent, #3b82f6)' : 'inherit',
            });
            if (!option.disabled) {
                item.addEventListener('mouseenter', () => (item.style.background = hover));
                item.addEventListener('mouseleave', () => (item.style.background = selected ? hover : 'transparent'));
                item.addEventListener('click', () => {
                    closeSelectPopover();
                    if (select.selectedIndex === option.index) return;
                    select.selectedIndex = option.index;
                    select.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                    select.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                });
            }
            menu.appendChild(item);
        }
        document.body.appendChild(menu);

        const margin = 8;
        const below = window.innerHeight - rect.bottom - margin;
        const above = rect.top - margin;
        const height = menu.offsetHeight;
        const openUp = height > below && above > below;
        const maxHeight = Math.max(Math.min(height, openUp ? above : below), 80);
        menu.style.maxHeight = `${maxHeight}px`;
        menu.style.top = `${openUp ? Math.max(margin, rect.top - 2 - maxHeight) : Math.min(rect.bottom + 2, window.innerHeight - margin - maxHeight)}px`;
        menu.style.left = `${Math.max(margin, Math.min(rect.left, window.innerWidth - margin - menu.offsetWidth))}px`;
        menu.children[select.selectedIndex]?.scrollIntoView({ block: 'nearest' });
        popover = menu;
    }

    function onMouseDown(e) {
        if (!active) return;
        const path = e.composedPath();
        if (popover) {
            if (path.includes(popover)) return;
            closeSelectPopover();
        }
        // The native <select> menu needs real mouse events.
        const select = path.find(node => node.tagName === 'SELECT');
        if (select) {
            e.preventDefault();
            releaseTextInput();
            if (!select.disabled && e.button === 0) openSelectPopover(select);
            return;
        }
        const target = path[0];
        if (isEditableElement(target)) {
            target.focus();
            setInputActive(true);
            return;
        }
        if (e.button === 0 && isDragRegion(path)) {
            e.preventDefault();
            releaseTextInput();
            dragging = true;
            ipcRenderer.send('focus-guard:drag-start');
            return;
        }
        releaseTextInput();
    }

    function onOutsideClick() {
        closeSelectPopover();
        const el = getDeepActiveElement();
        if (isEditableElement(el)) el.blur();
        window.getSelection()?.removeAllRanges();
        inputActive = false;
        selectionActive = false;
        ipcRenderer.send('focus-guard:input-active', false);
        ipcRenderer.send('focus-guard:selection-active', false);
    }

    function setActive(next) {
        if (next === active) return;
        active = next;
        closeSelectPopover();
        inputActive = false;
        selectionActive = false;
        dragging = false;
        if (next) {
            const el = getDeepActiveElement();
            if (isEditableElement(el)) el.blur();
        }
    }

    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', () => {
        if (dragging) {
            dragging = false;
            ipcRenderer.send('focus-guard:drag-end');
        }
        updateSelection();
    });
    window.addEventListener(
        'focusin',
        e => {
            if (active && isEditableElement(e.composedPath()[0])) setInputActive(true);
        },
        true
    );
    // A focus move between two elements of one shadow root (a button opening the message box) never reaches window as
    // focusin/focusout, so the focused element is also read after every click and key, once handlers have run.
    const syncInputActiveSoon = () => {
        if (!active) return;
        setTimeout(() => {
            if (active) setInputActive(isEditableElement(getDeepActiveElement()));
        });
    };
    window.addEventListener('focusout', syncInputActiveSoon, true);
    window.addEventListener('click', syncInputActiveSoon, true);
    window.addEventListener('keyup', syncInputActiveSoon, true);
    document.addEventListener('selectionchange', updateSelection);
    ipcRenderer.on('focus-guard:status', (_event, status) => setActive(Boolean(status?.active)));
    ipcRenderer.on('focus-guard:outside-click', () => {
        if (active) onOutsideClick();
    });
    ipcRenderer
        .invoke('focus-guard:get-status')
        .then(status => setActive(Boolean(status?.active)))
        .catch(() => {});
})();
