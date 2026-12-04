export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

let active;
let savedScroll;

function report(error) {
  console.warn('OFF EXPERIENCE overlay', error);
}

export function focusWithoutScroll(element) {
  try { element?.focus({ preventScroll: true }); }
  catch { element?.focus(); }
}

function lock() {
  savedScroll = window.scrollY;
  document.documentElement.style.setProperty('--overlay-scroll', -savedScroll + 'px');
  document.documentElement.classList.add('overlay-open');
  document.dispatchEvent(new CustomEvent('view:overlay', { detail: true }));
}

function unlock() {
  if (savedScroll == null) return;
  const y = savedScroll;
  savedScroll = null;
  document.documentElement.classList.remove('overlay-open');
  document.documentElement.style.removeProperty('--overlay-scroll');
  window.scrollTo({ top: y, behavior: 'instant' });
  document.dispatchEvent(new CustomEvent('view:overlay', { detail: false }));
}

export function dialogController(dialog, panel, engine, { section, variant, onOpen, beforeClose, onClose }) {
  let closing;
  let fallback = false;
  let opener;
  let backdrop;
  let backgrounds = [];
  const controller = {
    open, close,
    get isOpen() { return dialog.hasAttribute('open'); },
    get isClosing() { return Boolean(closing); },
  };

  function open(source = document.activeElement) {
    if (active === controller) return true;
    if (active) return false;
    opener = source;
    try {
      dialog.showModal();
    } catch {
      fallback = true;
      backdrop = document.createElement('div');
      backdrop.className = 'dialog-fallback-backdrop';
      backdrop.addEventListener('click', () => void close());
      dialog.before(backdrop);
      backgrounds = Array.from(document.body.children).filter(node =>
        node.matches('main, header, footer') && !node.hasAttribute('inert'));
      for (const node of backgrounds) node.setAttribute('inert', '');
      dialog.setAttribute('data-dialog-fallback', '');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('open', '');
    }
    active = controller;
    lock();
    try { engine.panel(panel, section, true, variant); } catch (error) { report(error); }
    try { onOpen?.(); } catch (error) { report(error); }
    return true;
  }

  function finish(restoreFocus, reason) {
    if (active !== controller) return;
    active = null;
    try {
      if (!fallback && dialog.open) dialog.close();
    } catch (error) {
      report(error);
    } finally {
      dialog.removeAttribute('open');
      dialog.removeAttribute('data-dialog-fallback');
      fallback = false;
      backdrop?.remove();
      backdrop = null;
      for (const node of backgrounds) node.removeAttribute('inert');
      backgrounds = [];
      unlock();
      if (restoreFocus) focusWithoutScroll(opener);
      opener = null;
      try { onClose?.(reason); } catch (error) { report(error); }
    }
  }

  function close({ immediate = false, restoreFocus = true, reason } = {}) {
    if (active !== controller) return Promise.resolve();
    if (immediate) {
      const pending = closing;
      closing = null;
      pending?.cancel();
      finish(restoreFocus, reason);
      return Promise.resolve();
    }
    if (closing) return closing.done;
    let cancel;
    let timeout;
    const canceled = new Promise(resolve => { cancel = resolve; });
    const cycle = { cancel };
    closing = cycle;
    cycle.done = Promise.resolve().then(async () => {
      if (closing !== cycle) return;
      try {
        try {
          for (const animation of dialog.getAnimations?.({ subtree: true }) || []) animation.cancel();
        } catch (error) { report(error); }
        const effect = beforeClose ? beforeClose() : engine.finished(engine.panel(panel, section, false, variant));
        await Promise.race([effect, canceled, new Promise(resolve => { timeout = setTimeout(resolve, 950); })]);
      } catch (error) {
        report(error);
      } finally {
        clearTimeout(timeout);
        if (closing === cycle) {
          closing = null;
          finish(restoreFocus, reason);
        }
      }
    });
    return cycle.done;
  }

  dialog.addEventListener('cancel', event => { event.preventDefault(); void close(); });
  dialog.addEventListener('close', () => {
    if (!dialog.hasAttribute('open')) void close({ immediate: true });
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) void close();
  });
  dialog.addEventListener('keydown', event => {
    if (!fallback) return;
    if (event.key === 'Escape') { event.preventDefault(); void close(); }
    if (event.key === 'Tab') {
      const stops = $$('a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), iframe:not([tabindex="-1"]), [tabindex="0"]', dialog)
        .filter(element => element.getClientRects().length);
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault();
        focusWithoutScroll(event.shiftKey ? last : first);
      }
    }
  });
  return controller;
}

window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  if (active && !active.isOpen) void active.close({ immediate: true });
  if (!active) unlock();
});
