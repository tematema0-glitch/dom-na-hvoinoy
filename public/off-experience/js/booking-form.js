const app = document.querySelector('[data-booking-app]');
const embedded = window.parent !== window;
const dateInputs = () => document.querySelectorAll('#booking input[type="date"]');
let ready = false;
let pending;
let settleTimer;
let flushSync = callback => callback();

function notify(type, data) {
  if (embedded) window.parent.postMessage({ type, ...data }, location.origin);
}

function setInput(input, value) {
  if (!input || input.value === value) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function snapshot() {
  const inputs = dateInputs();
  const guests = document.querySelector('#booking input[type="number"]');
  if (inputs.length === 2 && guests) return { arrival: inputs[0], departure: inputs[1], guests };
}

function publish() {
  if (!ready && snapshot()) {
    ready = true;
    notify('site-booking:ready');
  }
  if (!pending) return;
  const { revision, selection } = pending;
  const inputs = snapshot();
  if (!inputs || Object.keys(inputs).some(key => inputs[key].value !== selection[key])) return;
  const amount = document.querySelector('#booking .price-detail strong:last-child')?.textContent.trim();
  if (amount) {
    pending = null;
    clearTimeout(settleTimer);
    notify('site-booking:quote', { revision, amount });
  }
}

const observer = new MutationObserver(publish);
observer.observe(app, { childList: true, characterData: true, subtree: true });

window.addEventListener('message', event => {
  if (!embedded || event.origin !== location.origin || event.source !== window.parent) return;
  const { type, revision, selection } = event.data || {};
  if (type !== 'site-booking:range' || !selection || !Number.isSafeInteger(revision)) return;
  clearTimeout(settleTimer);
  pending = null;
  const inputs = snapshot();
  if (!inputs) return notify('site-booking:unavailable', { revision });
  try {
    // Commit the controls in order. The mounted component owns both validation and the quote.
    for (const key of Object.keys(inputs)) flushSync(() => setInput(inputs[key], selection[key]));
    if (!selection.arrival || !selection.departure) return;
    pending = { revision, selection };
    publish();
    if (pending) settleTimer = setTimeout(() => notify('site-booking:unavailable', { revision }), 10500);
  } catch (error) {
    console.warn('OFF EXPERIENCE booking controls', error);
    notify('site-booking:unavailable', { revision });
  }
});

async function mount() {
  const [framework, club, telegram] = await Promise.all([
    import(app.dataset.framework),
    import(app.dataset.component),
    import(app.dataset.telegram),
  ]);
  const react = framework.i();
  const client = framework.t();
  flushSync = framework.n().flushSync || flushSync;
  try {
    if (embedded && window.parent.location.origin === location.origin && typeof window.parent.ym === 'function') {
      window.ym = (...args) => window.parent.ym(...args);
    }
  } catch {
    // Embedded analytics is optional.
  }
  client.createRoot(app).render(react.createElement(
    react.Fragment,
    null,
    react.createElement(telegram.TelegramBridge),
    react.createElement(club.default),
  ));
}

mount().catch(error => {
  console.warn('OFF EXPERIENCE booking form', error);
  notify('site-booking:unavailable');
  document.querySelector('[data-booking-error]')?.removeAttribute('hidden');
});

document.addEventListener('keydown', event => {
  if (embedded && event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"][data-state="open"]')) {
    event.preventDefault();
    notify('site-booking:back');
  }
});
