const app = document.querySelector('[data-booking-app]');
const embedded = window.parent !== window;

function notify(type) {
  if (embedded) window.parent.postMessage({ type }, location.origin);
}

let ready = false;
function checkReady() {
  if (ready || !document.querySelector('#booking .guest-calendar')) return;
  ready = true;
  observer.disconnect();
  notify('site-booking:ready');
}

const observer = new MutationObserver(checkReady);
observer.observe(app, { childList: true, subtree: true });

async function mount() {
  const [framework, club, telegram] = await Promise.all([
    import(app.dataset.framework),
    import(app.dataset.component),
    import(app.dataset.telegram),
  ]);
  const react = framework.i();
  const client = framework.t();
  try {
    if (embedded && window.parent.location.origin === location.origin && typeof window.parent.ym === 'function') {
      window.ym = (...args) => window.parent.ym(...args);
    }
  } catch {
    // The form still works without access to the parent window's analytics.
  }
  client.createRoot(app).render(react.createElement(
    react.Fragment,
    null,
    react.createElement(telegram.TelegramBridge),
    react.createElement(club.default),
  ));
}

mount().catch(error => {
  console.error('Existing booking form could not be mounted', error);
  notify('site-booking:unavailable');
  const link = document.createElement('a');
  link.href = '/?view=classic#booking';
  link.target = '_top';
  link.textContent = 'Открыть форму бронирования';
  app.append(link);
});

setTimeout(() => {
  if (!ready) notify('site-booking:unavailable');
}, 7200);

document.addEventListener('keydown', event => {
  if (embedded && event.key === 'Escape' && !document.querySelector('[role="dialog"][data-state="open"]')) {
    event.preventDefault();
    notify('site-booking:back');
  }
});
