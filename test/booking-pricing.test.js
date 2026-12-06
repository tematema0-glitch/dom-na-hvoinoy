import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingMode, bookingReferral, calculateBookingPrice, readBookingPricing } from '../booking-pricing.js';
import { validQuote } from '../public/off-experience/js/booking-contract.js';

const prices = {
  weekday: 20000, friday: 25000, saturday: 30000,
  dates: Object.fromEntries([27, 28, 29, 30, 31].map(day => [`2026-12-${day}`, day === 31 ? 20000 : 33000])),
};

const blocks = [{ arrival: '2026-12-28', departure: '2026-12-29' }, { arrival: '2026-12-31', departure: '2027-01-01' }];
const availability = { async query(_sql, [arrival, departure]) {
  return { rowCount: blocks.some(block => block.arrival < departure && block.departure > arrival) ? 1 : 0 };
} };

for (const [arrival, departure, base, extra, total, mode] of [
  ['2026-12-30', '2026-12-31', 33000, 3000, 36000, 'request'],
  ['2026-12-27', '2026-12-29', 66000, 6000, 72000, 'waitlist'],
  ['2026-12-30', '2027-01-01', 53000, 6000, 59000, 'waitlist'],
]) {
  test(`December fixture ${arrival} to ${departure}`, async () => {
    const breakdown = calculateBookingPrice(arrival, departure, 15, prices);
    assert.deepEqual({ base: breakdown.base, extra: breakdown.extra, total: breakdown.total }, { base, extra, total });
    assert.equal(breakdown.daily[0].date, arrival);
    assert.equal(breakdown.daily.at(-1).date < departure, true);
    assert.equal(breakdown.daily.reduce((sum, day) => sum + day.base + day.extra, 0), total);
    assert.equal(await bookingMode(availability, arrival, departure), mode);
    const selection = { arrival, departure, guests: 15 };
    const quote = { version: 1, revision: 3, selection, ready: true, mode, breakdown };
    assert.equal(validQuote(quote, 3, selection), true);
    assert.equal(validQuote(quote, 4, selection), false);
    assert.equal(validQuote(quote, 3, { ...selection, guests: 14 }), false);
  });
}

test('booking totals apply the referral discount only after the existing referral rules approve it', async () => {
  const fresh = { referrer: null, has_previous: false };
  const inviter = { id: 'ref', phone: '79010000001' };
  const database = (previous, member = inviter) => ({ async query(sql) {
    return { rows: sql.includes('has_previous') ? [previous] : member ? [member] : [] };
  } });
  const incomingPhone = '79010000002';
  const first = await bookingReferral(database(fresh), incomingPhone, 'friend');
  assert.deepEqual(first, { referrer: 'ref', firstReferral: true });
  assert.deepEqual(await bookingReferral(database(fresh), inviter.phone, 'friend'), { referrer: null, firstReferral: false });
  assert.deepEqual(await bookingReferral(database(fresh, null), incomingPhone, 'absent'), { referrer: null, firstReferral: false });
  const repeat = await bookingReferral(database({ referrer: 'prior-ref', has_previous: true }), incomingPhone, 'friend');
  assert.deepEqual(repeat, { referrer: 'prior-ref', firstReferral: false });
  const projection = calculateBookingPrice('2026-12-30', '2027-01-01', 15, prices);
  const approved = calculateBookingPrice('2026-12-30', '2027-01-01', 15, prices, first.firstReferral);
  assert.equal(approved.discount, 4000);
  assert.equal(approved.total, projection.total - 4000);
  assert.equal(calculateBookingPrice('2026-12-30', '2027-01-01', 15, prices, repeat.firstReferral).discount, 0);
});

test('an empty or incomplete pricing configuration never supplies public rates', async () => {
  for (const value of [undefined, {}, { weekday: 20000, saturday: 30000 }, { ...prices, dates: { '2026-12-31': null } }]) {
    await assert.rejects(readBookingPricing({ async query() { return { rows: [{ value }] }; } }), { status: 503 });
  }
  assert.equal(await readBookingPricing({ async query() { return { rows: [{ value: prices }] }; } }), prices);
});
