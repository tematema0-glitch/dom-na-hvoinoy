import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { bookingFields, configuredTariffs, fetchClassicQuote } from '../public/classic-booking.js';

const selection = { arrival: '2026-12-30', departure: '2027-01-01', guests: 15 };
const response = {
  version: 1, revision: 4, selection, ready: true, mode: 'waitlist',
  breakdown: {
    nights: 2, includedGuests: 12, extraGuests: 3, extraGuestRate: 1000, base: 53000,
    extra: 6000, discount: 0, total: 59000,
    daily: [{ date: '2026-12-30', base: 33000, extra: 3000 }, { date: '2026-12-31', base: 20000, extra: 3000 }],
  },
};

test('classic fallback prefills the selected dates, guests and referral', () => {
  const search = '?view=classic&arrival=2026-12-30&departure=2027-01-01&guests=15&ref=HOST&utm_source=fixture';
  assert.deepEqual(bookingFields(search), { view: 'classic', ...selection, referral: 'HOST' });
  assert.deepEqual(bookingFields('?arrival=2026-02-29&departure=2026-04-31&guests=31'),
    { view: null, arrival: '', departure: '', guests: null, referral: '' });
  assert.equal(bookingFields('?arrival=2027-01-02&departure=2027-01-01').departure, '');
});

test('classic requires a valid published tariff configuration', () => {
  assert.equal(configuredTariffs({ weekday: '20000', friday: 25000, saturday: 30000 }), true);
  for (const invalid of [null, {}, { weekday: '', friday: 25000, saturday: 30000 },
    { weekday: 20000, friday: 25000, saturday: 'x' }]) {
    assert.equal(configuredTariffs(invalid), false);
  }
});

test('classic consumes the server quote only for the current dated selection and revision', async () => {
  const fixture = async (url, options) => {
    assert.equal(url, '/api/booking-quote');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { version: 1, revision: 4, selection });
    return { ok: true, json: async () => response };
  };
  assert.deepEqual(await fetchClassicQuote(fixture, selection, 4), response);
  const stale = async () => ({ ok: true, json: async () => ({ ...response, revision: 3 }) });
  await assert.rejects(() => fetchClassicQuote(stale, selection, 4), /did not match/);
  const unavailable = async () => ({ ok: false });
  await assert.rejects(() => fetchClassicQuote(unavailable, selection, 4), /unavailable/);
});

test('classic and OFF booking activations share one analytics listener and one established goal', async () => {
  const source = await readFile(new URL('../public/seo-analytics.js', import.meta.url), 'utf8');
  const listeners = [];
  const goals = [];
  const document = { addEventListener: (type, listener) => { if (type === 'click') listeners.push(listener); } };
  const window = { ym: (...args) => goals.push(args) };
  runInNewContext(source, { document, window });
  runInNewContext(source, { document, window });
  assert.equal(listeners.length, 1);
  const makeTarget = labels => ({ closest: selector => selector.split(', ').some(key => labels.includes(key)) ? {} : null });
  listeners[0]({ target: makeTarget(['[data-book]']) });
  listeners[0]({ target: makeTarget(['[data-booking-cta]']) });
  listeners[0]({ target: makeTarget([]) });
  assert.deepEqual(goals, [[114076900, 'reachGoal', 'booking_button_click'], [114076900, 'reachGoal', 'booking_button_click']]);
});
