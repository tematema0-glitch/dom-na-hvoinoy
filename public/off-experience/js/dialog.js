export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function syncOverlay() {
  const open = Boolean($('dialog[open]'));
  document.documentElement.classList.toggle('overlay-open', open);
  document.dispatchEvent(new CustomEvent('view:overlay', { detail: open }));
}

export function dialogController(dialog, panel, engine, { section, variant, onOpen, beforeClose, onClose }) {
  let closing = null;
  const open = () => {
    if (dialog.open) return false;
    dialog.showModal();
    syncOverlay();
    engine.panel(panel, section, true, variant);
    onOpen?.();
    return true;
  };
  const close = () => {
    if (!dialog.open) return Promise.resolve();
    closing ??= (async () => {
      for (const animation of dialog.getAnimations({ subtree: true })) animation.cancel();
      let fallback;
      try {
        const motion = beforeClose ? beforeClose() : engine.finished(engine.panel(panel, section, false, variant));
        await Promise.race([motion, new Promise(resolve => { fallback = setTimeout(resolve, 900); })]);
      } finally {
        clearTimeout(fallback);
      }
      dialog.close();
      syncOverlay();
      onClose?.();
      closing = null;
    })();
    return closing;
  };
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) close();
  });
  return { open, close, get isClosing() { return !!closing; } };
}
