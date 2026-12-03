const frameView = 'booking';

function bookingUrl() {
  const url = new URL('/', location.origin);
  const ref = new URLSearchParams(location.search).get('ref');
  url.searchParams.set('view', frameView);
  if (ref) url.searchParams.set('ref', ref);
  if (/(?:^#|&)tgWebAppData=/.test(location.hash)) url.hash = location.hash;
  return url;
}

function setInput(input, value) {
  if (!input || input.value === value) return;
  const win = input.ownerDocument.defaultView;
  const set = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set;
  set.call(input, value);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  input.dispatchEvent(new win.Event('change', { bubbles: true }));
}

export function embedBooking(holder, { onQuote, onReady, onBack, onError }) {
  let frame = null;
  let ready = false;
  let revision = 0;
  let selection = { arrival: '', departure: '', guests: '' };

  function updateQuote(own) {
    if (!ready || own !== revision) return;
    const doc = frame.contentDocument;
    const form = doc?.getElementById('booking');
    const inputs = form?.querySelectorAll('input[type="date"]');
    if (!inputs || inputs.length !== 2) {
      const houseTab = [...doc.querySelectorAll('[role="tab"]')].find(tab => tab.textContent.trim() === 'Снять дом');
      if (houseTab && houseTab.getAttribute('aria-selected') !== 'true') {
        houseTab.click();
        requestAnimationFrame(() => updateQuote(own));
      }
      return;
    }
    setInput(inputs[0], selection.arrival);
    setInput(inputs[1], selection.departure);
    setInput(form.querySelector('input[type="number"]'), selection.guests);
    // The existing form recomputes its React quote after the controlled inputs commit.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (own !== revision) return;
      const amount = form.querySelector('.price-detail strong:last-child')?.textContent?.trim() || null;
      onQuote(selection.arrival && selection.departure ? amount : null);
    }));
  }

  window.addEventListener('message', event => {
    if (!frame || event.origin !== location.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'site-booking:ready') {
      ready = true;
      onReady();
      updateQuote(++revision);
    }
    if (event.data?.type === 'site-booking:unavailable') onError();
    if (event.data?.type === 'site-booking:back') onBack();
  });

  function load() {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.title = 'Действующая форма бронирования дома';
    frame.src = bookingUrl().href;
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');
    holder.append(frame);
    setTimeout(() => { if (!ready) onError(); }, 7500);
  }

  function range(arrival, departure, guests) {
    selection = { arrival: arrival || '', departure: departure || '', guests: String(guests) };
    updateQuote(++revision);
  }

  function visible(show) {
    holder.toggleAttribute('data-visible', show);
    frame?.setAttribute('aria-hidden', String(!show));
    if (frame) frame.tabIndex = show ? 0 : -1;
    if (show) {
      requestAnimationFrame(() => {
        frame?.contentDocument?.querySelector('#booking input[autocomplete="given-name"]')?.focus({ preventScroll: true });
      });
    }
  }

  return { load, range, visible, get ready() { return ready; } };
}
