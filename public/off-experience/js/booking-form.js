import {
  BOOKING_TIMEOUT, BOOKING_VERSION, bookingDate, envelope, fallbackUrl, rubles,
  showBreakdown, validBreakdown, validQuote, validSelection, waitlistLabel,
} from './booking-contract.js';

const embedded = window.parent !== window;
const form = document.querySelector('#booking');
const error = document.querySelector('[data-booking-error]');
const fallback = document.querySelector('[data-classic-booking]');
const summary = document.querySelector('[data-booking-summary]');
const guestCount = document.querySelector('[data-booking-guests]');
const total = document.querySelector('[data-form-total]');
const mode = document.querySelector('[data-booking-mode]');
const detail = document.querySelector('[data-price-breakdown]');
const submit = form.querySelector('button[type="submit"]');
const receipt = document.querySelector('[data-booking-receipt]');
const initialRef = new URLSearchParams(location.search).get('ref') || '';
let revision = -1;
let request;
let quote;
let requestKey;
let submitting = false;
let attempt = 0;

function notify(action, data) {
  if (embedded) window.parent.postMessage(envelope(action, data), location.origin);
}

function renderForm(nextQuote) {
  quote = nextQuote;
  form.hidden = !quote;
  submit.disabled = submitting || !quote;
  if (!quote) return;
  summary.textContent = `${bookingDate(quote.selection.arrival)} · 16:00 → ${bookingDate(quote.selection.departure)} · 12:00`;
  if (guestCount) guestCount.textContent = `Гостей — ${quote.selection.guests}`;
  if (total) total.textContent = rubles(quote.breakdown.total);
  mode.textContent = quote.mode === 'waitlist' ? 'Лист ожидания' : 'Заявка на бронирование';
  submit.textContent = quote.mode === 'waitlist' ? waitlistLabel : 'Отправить заявку';
  showBreakdown(detail, quote.breakdown);
}

async function getQuote(selection, requestedRevision) {
  const controller = new AbortController();
  request = controller;
  const timer = setTimeout(() => controller.abort('timeout'), BOOKING_TIMEOUT);
  try {
    const response = await fetch('/api/booking-quote', {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: BOOKING_VERSION, revision: requestedRevision, selection }),
    });
    if (!response.ok) throw new Error(`Booking quote HTTP ${response.status}`);
    const result = await response.json();
    if (requestedRevision !== revision || controller.signal.aborted) return;
    if (!validQuote(result, revision, selection)) throw new Error('Invalid booking quote');
    renderForm(result);
    notify('quote', result);
  } catch (cause) {
    if (requestedRevision !== revision || (controller.signal.aborted && controller.signal.reason !== 'timeout')) return;
    console.warn('OFF EXPERIENCE booking quote', cause);
    error.textContent = 'Не удалось рассчитать стоимость. Попробуйте ещё раз или откройте классическую форму.';
    notify('unavailable', { revision });
  } finally {
    clearTimeout(timer);
  }
}

window.addEventListener('message', event => {
  if (!embedded || event.origin !== location.origin || event.source !== window.parent) return;
  const message = event.data;
  if (message?.version !== BOOKING_VERSION || message.type !== 'site-booking:range' ||
      !Number.isSafeInteger(message.revision) || message.revision <= revision || !message.selection) return;
  revision = message.revision;
  request?.abort();
  error.textContent = '';
  receipt.hidden = true;
  renderForm(null);
  fallback.href = fallbackUrl(fallback.href, message.selection);
  if (validSelection(message.selection)) void getQuote(message.selection, revision);
});

function newRequestKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!quote || submitting) return;
  const submittedRevision = revision;
  const submission = ++attempt;
  const fields = Object.fromEntries(new FormData(form));
  requestKey ??= newRequestKey();
  submitting = true;
  error.textContent = '';
  submit.disabled = true;
  submit.textContent = 'Отправляем…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BOOKING_TIMEOUT + 5000);
  try {
    const response = await fetch('/api/bookings', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ ...fields, ...quote.selection, requestKey }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (!['request', 'waitlist'].includes(result.status) || !Number.isFinite(result.total)) {
      throw new Error('Не удалось получить подтверждение заявки.');
    }
    requestKey = null;
    if (submittedRevision !== revision) return;
    form.hidden = true;
    receipt.hidden = false;
    receipt.querySelector('h2').textContent = result.status === 'waitlist' ? 'Вы в листе ожидания' : 'Заявка принята';
    receipt.querySelector('p').textContent = `Стоимость по заявке — ${rubles(result.total)}. Мы свяжемся с вами.`;
    if (validBreakdown(result.breakdown)) showBreakdown(receipt.querySelector('[data-price-breakdown]'), result.breakdown);
    receipt.focus();
    form.reset();
    form.elements.code.value = initialRef;
    quote = null;
  } catch (cause) {
    if (submittedRevision === revision) {
      error.textContent = cause.name === 'AbortError'
        ? 'Связь прервалась. Проверьте соединение и повторите отправку.'
        : (cause.message || 'Не удалось отправить заявку. Попробуйте ещё раз.');
    }
  } finally {
    clearTimeout(timer);
    if (attempt === submission) {
      submitting = false;
      if (quote) renderForm(quote);
    }
  }
});

form.elements.code.value = initialRef;
form.elements.code.addEventListener('input', () => {
  const url = new URL(fallback.href);
  const code = form.elements.code.value.trim();
  if (code) url.searchParams.set('ref', code);
  else url.searchParams.delete('ref');
  fallback.href = url.href;
});
if (embedded) {
  notify('ready', { ready: true });
} else {
  const params = new URLSearchParams(location.search);
  const selection = { arrival: params.get('arrival'), departure: params.get('departure'), guests: Number(params.get('guests')) };
  if (validSelection(selection)) void getQuote(selection, ++revision);
}

document.addEventListener('keydown', event => {
  if (embedded && event.key === 'Escape' && !event.defaultPrevented) {
    event.preventDefault();
    notify('back', { revision });
  }
});
