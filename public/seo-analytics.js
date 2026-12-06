// Anonymous engagement goals for the existing Yandex Metrika counter.
(() => {
  const installed = Symbol.for('hvoinaya.analytics.clicks');
  if (document[installed]) return;
  document[installed] = true;

  function goalFor(target) {
    const link = target.closest?.('a[href]');
    const href = link?.getAttribute('href') || '';
    if (href.startsWith('tel:')) return 'phone_click';
    if (/^https?:\/\/(?:wa\.me|api\.whatsapp\.com)\//i.test(href)) return 'whatsapp_click';
    if (target.closest?.('[data-book], [data-booking-cta]')) return 'booking_button_click';
    return null;
  }

  document.addEventListener('click', event => {
    const goal = goalFor(event.target);
    if (!goal || typeof window.ym !== 'function') return;
    try {
      window.ym(114076900, 'reachGoal', goal);
    } catch (error) {
      console.warn('Yandex Metrika goal failed', error);
    }
  }, { capture: true, passive: true });
})();
