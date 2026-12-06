export const BOOKING_VERSION = 1;
export const BOOKING_TIMEOUT = 10000;
export const BOOKING_MAX_NIGHTS = 60;
export const requestLabel = 'Продолжить бронирование';
export const waitlistLabel = 'Встать в лист ожидания';
export const tariffFields = ['weekday', 'friday', 'saturday'];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const priceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const rubles = value => `${priceFormat.format(value)} ₽`;
export const bookingDate = value => dateFormat.format(new Date(`${value}T00:00:00Z`));

export function configuredTariffs(value) {
  return Boolean(value && tariffFields.every(key => {
    const rate = value[key];
    return (typeof rate === 'number' || (typeof rate === 'string' && rate.trim())) &&
      Number.isFinite(Number(rate)) && Number(rate) >= 0 && Number(rate) <= 1_000_000;
  }));
}

export function envelope(action, data = {}) {
  return { type: `site-booking:${action}`, version: BOOKING_VERSION, ...data };
}

export function validSelection(selection) {
  return selection && typeof selection.arrival === 'string' && typeof selection.departure === 'string' &&
    datePattern.test(selection.arrival) && datePattern.test(selection.departure) &&
    selection.arrival < selection.departure && Number.isInteger(selection.guests) &&
    selection.guests >= 1 && selection.guests <= 30;
}

export function sameSelection(first, second) {
  return validSelection(first) && validSelection(second) &&
    first.arrival === second.arrival && first.departure === second.departure && first.guests === second.guests;
}

const amount = value => Number.isFinite(value) && value >= 0;
export function validBreakdown(price) {
  return price && ['nights', 'includedGuests', 'extraGuests', 'extraGuestRate', 'base', 'extra', 'discount', 'total']
    .every(key => amount(price[key])) && Number.isInteger(price.nights) && price.nights >= 1 &&
    Array.isArray(price.daily) && price.daily.length === price.nights &&
    price.daily.every(day => day && datePattern.test(day.date) && amount(day.base) && amount(day.extra));
}

export function validQuote(quote, revision, selection) {
  return quote?.version === BOOKING_VERSION && quote.revision === revision && quote.ready === true &&
    ['request', 'waitlist'].includes(quote.mode) && sameSelection(quote.selection, selection) && validBreakdown(quote.breakdown);
}

export function fallbackUrl(href, selection) {
  const url = new URL(href, location.href);
  for (const key of ['arrival', 'departure', 'guests']) {
    if (selection[key]) url.searchParams.set(key, selection[key]);
    else url.searchParams.delete(key);
  }
  return url.href;
}

function priceRow(label, value, total = false) {
  const pair = document.createElement('div');
  const description = document.createElement('dt');
  const price = document.createElement('dd');
  description.textContent = label;
  price.textContent = value;
  pair.toggleAttribute('data-total', total);
  pair.append(description, price);
  return pair;
}

export function showBreakdown(container, price, { showTotal = true } = {}) {
  container.hidden = !price;
  container.replaceChildren();
  if (!price) return;
  const rows = document.createElement('dl');
  const nightLabel = price.nights === 1 ? '' : ` · ${price.nights} ноч.`;
  rows.append(priceRow(`Аренда дома${nightLabel}`, rubles(price.base)));
  rows.append(priceRow(`До ${price.includedGuests} гостей включено`, ''));
  if (price.extraGuests > 0) {
    const multiplier = price.nights === 1 ? '' : ` × ${price.nights} ноч.`;
    rows.append(priceRow(`Дополнительные гости · ${price.extraGuests} × ${rubles(price.extraGuestRate)}${multiplier}`, rubles(price.extra)));
  }
  if (price.discount > 0) rows.append(priceRow('Скидка за первую бронь по приглашению', `−${rubles(price.discount)}`));
  if (showTotal) rows.append(priceRow('Итого', rubles(price.total), true));
  container.append(rows);
  if (price.nights <= 1) return;
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const nightly = document.createElement('dl');
  summary.textContent = 'Стоимость по ночам';
  for (const day of price.daily) {
    const total = day.extra ? `${rubles(day.base)} + ${rubles(day.extra)}` : rubles(day.base);
    nightly.append(priceRow(bookingDate(day.date), total));
  }
  details.append(summary, nightly);
  container.append(details);
}
