import { BOOKING_MAX_NIGHTS } from './public/off-experience/js/booking-contract.js';

const DAY_MS = 86_400_000;
const INCLUDED_GUESTS = 12;
const EXTRA_GUEST_RATE = 1000;
const REFERRAL_NIGHTLY_DISCOUNT = 2000;

export function validTariff(value) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
    Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1_000_000;
}

export function validPricing(value) {
  const dates = value?.dates ?? {};
  return ['weekday', 'friday', 'saturday'].every(key => validTariff(value?.[key])) &&
    dates && typeof dates === 'object' && !Array.isArray(dates) && Object.values(dates).every(validTariff);
}

export async function readBookingPricing(queryable) {
  const { rows } = await queryable.query("SELECT value FROM settings WHERE key='pricing'");
  const config = rows[0]?.value;
  if (!validPricing(config)) {
    throw Object.assign(new Error('Booking pricing is unavailable'), { status: 503, pricingUnavailable: true });
  }
  return config;
}

export function calculateBookingPrice(arrival, departure, guests, prices, firstReferral = false) {
  const firstNight = Date.parse(`${arrival}T00:00:00Z`);
  const checkout = Date.parse(`${departure}T00:00:00Z`);
  const nights = (checkout - firstNight) / DAY_MS;
  const extraGuests = Math.max(0, guests - INCLUDED_GUESTS);
  const perNightExtra = extraGuests * EXTRA_GUEST_RATE;
  const daily = [];
  let base = 0;
  for (let time = firstNight; time < checkout; time += DAY_MS) {
    const night = new Date(time);
    const date = night.toISOString().slice(0, 10);
    const weekday = night.getUTCDay();
    const rate = Number(prices.dates?.[date] ?? (weekday === 5 ? prices.friday : weekday === 6 ? prices.saturday : prices.weekday));
    base += rate;
    if (nights <= BOOKING_MAX_NIGHTS) daily.push({ date, base: rate, extra: perNightExtra });
  }
  const extra = perNightExtra * nights;
  const discount = firstReferral ? Math.min(base + extra, REFERRAL_NIGHTLY_DISCOUNT * nights) : 0;
  return {
    nights,
    includedGuests: INCLUDED_GUESTS,
    extraGuests,
    extraGuestRate: EXTRA_GUEST_RATE,
    base, extra, discount, total: base + extra - discount, daily,
  };
}

export async function bookingMode(queryable, arrival, departure) {
  const occupied = await queryable.query(`SELECT 1 FROM calendar_blocks WHERE arrival<$2 AND departure>$1
    UNION ALL SELECT 1 FROM bookings WHERE archived=false AND status IN ('confirmed','completed') AND dates_released=false AND arrival<$2 AND departure>$1
    UNION ALL SELECT 1 FROM rewards WHERE kind='stay' AND status IN ('approved','issued') AND date >= $1 AND date < $2
    UNION ALL SELECT 1 FROM avito_calendar_blocks WHERE arrival<$2 AND departure>$1 LIMIT 1`, [arrival, departure]);
  return occupied.rowCount ? 'waitlist' : 'request';
}

export async function bookingReferral(queryable, normalizedPhone, code) {
  const previous = await queryable.query("SELECT EXISTS(SELECT 1 FROM bookings WHERE phone=$1 AND status IN ('confirmed','completed')) AS has_previous,(SELECT referrer FROM bookings WHERE phone=$1 AND status IN ('confirmed','completed') AND referrer IS NOT NULL ORDER BY created_at DESC LIMIT 1) AS referrer", [normalizedPhone]);
  let referrer = previous.rows[0].referrer;
  if (!referrer && code) {
    const { rows } = await queryable.query('SELECT id,phone FROM members WHERE code=$1', [String(code).trim().toUpperCase()]);
    const member = rows[0];
    if (member && member.phone !== normalizedPhone) referrer = member.id;
  }
  return { referrer, firstReferral: !previous.rows[0].has_previous && !!referrer };
}
