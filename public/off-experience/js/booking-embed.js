import { BOOKING_TIMEOUT, BOOKING_VERSION, envelope, validQuote, validSelection } from './booking-contract.js';

const timeoutMs = BOOKING_TIMEOUT + 2000;
const telegramHash = /(?:^#|&)tgWebAppData=/.test(location.hash) ? location.hash : '';

function bookingUrl() {
  const url = new URL(location.href);
  url.searchParams.set('view', 'booking');
  url.searchParams.delete('book');
  url.hash = telegramHash;
  return url;
}

export function embedBooking(holder, { onQuote, onReady, onBack, onError }) {
  let frame;
  let ready = false;
  let revision = 0;
  let selection = {};
  let deadline;

  function fail() {
    clearTimeout(deadline);
    ready = false;
    frame?.remove();
    frame = null;
    onQuote(null);
    onError();
  }

  function send() {
    if (!ready) return;
    clearTimeout(deadline);
    frame.contentWindow.postMessage(envelope('range', { revision, selection }), location.origin);
    if (validSelection(selection)) deadline = setTimeout(fail, timeoutMs);
  }

  window.addEventListener('message', event => {
    if (!frame || event.origin !== location.origin || event.source !== frame.contentWindow) return;
    const message = event.data;
    if (message?.version !== BOOKING_VERSION) return;
    switch (message.type) {
      case 'site-booking:ready':
        if (ready || message.ready !== true) return;
        clearTimeout(deadline);
        ready = true;
        onReady();
        send();
        break;
      case 'site-booking:quote':
        if (!ready || !validQuote(message, revision, selection)) return;
        clearTimeout(deadline);
        onQuote(message);
        break;
      case 'site-booking:unavailable':
        if (message.revision === revision) fail();
        break;
      case 'site-booking:back':
        if (ready && message.revision === revision) onBack();
        break;
    }
  });

  function load() {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.title = 'Форма бронирования дома';
    frame.src = bookingUrl().href;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    frame.addEventListener('error', fail, { once: true });
    holder.append(frame);
    deadline = setTimeout(fail, timeoutMs);
  }

  function range(next) {
    selection = next;
    revision++;
    send();
  }

  function visible(show) {
    holder.toggleAttribute('data-visible', show);
    frame?.setAttribute('aria-hidden', String(!show));
    if (frame) frame.tabIndex = show ? 0 : -1;
  }

  return { load, range, visible, get ready() { return ready; } };
}
