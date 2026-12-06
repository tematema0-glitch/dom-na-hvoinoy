// The React tree owns the server-rendered markup until its first commit.
// These modules may insert gallery, payment, cabinet or owner controls.
const ready = Symbol.for('hvoinaya.classic.ready');
const enhancements = [
  '/house-gallery.js',
  '/guest-cabinet.js',
  '/booking-payment-info.js',
  '/admin-enhancements.js',
  '/admin-price-calendar.js',
  '/admin-availability-calendar.js',
  '/admin-income-dashboard.js',
  '/admin-birthdays.js',
  '/snowfall.js',
  '/admin-snowfall.js',
  '/admin-site-appearance.js',
];

function activateEnhancements() {
  for (const resource of enhancements) {
    void import(resource).catch(error => console.warn(`Classic page enhancement failed (${resource})`, error));
  }
}

if (document[ready]) activateEnhancements();
else document.addEventListener('hvoinaya:classic-ready', activateEnhancements, { once: true });
