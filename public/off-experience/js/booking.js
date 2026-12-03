import { dateRangeInclusive } from '/date-price-range.js';
import { $, dialogController } from './dialog.js';
import { embedBooking } from './booking-embed.js';

const dayMs = 86400000;
const iso = date => date.toISOString().slice(0, 10);
const fromIso = date => new Date(date + 'T00:00:00Z');
const formatDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full', timeZone: 'UTC' });
const formatMonth = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = new Intl.PluralRules('ru-RU');

export function makeBooking(engine) {
  const element = $('#booking-dialog');
  const panel = $('[data-book-panel]', element);
  const datesPanel = $('[data-book-dates]', panel);
  const back = $('[data-booking-back]', panel);
  const monthLabel = $('[data-month]', panel);
  const grid = $('[data-calendar]', panel);
  const status = $('[data-calendar-status]', panel);
  const price = $('[data-price]', panel);
  const guests = $('[data-guests]', panel);
  const proceed = $('[data-book-confirm]', panel);
  const fallback = $('[data-booking-fallback]', panel);
  const ref = new URLSearchParams(location.search).get('ref');
  if (ref) {
    const link = $('a', fallback);
    const url = new URL(link.href);
    url.searchParams.set('ref', ref);
    link.href = url.href;
  }
  const prev = $('[data-month-prev]', panel);
  const next = $('[data-month-next]', panel);
  const localToday = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Yekaterinburg',
  }).formatToParts(new Date());
  const parts = Object.fromEntries(localToday.map(part => [part.type, part.value]));
  const now = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
  const earliest = iso(now);
  const firstMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 13, 1));
  let month = firstMonth;
  let start = null;
  let end = null;
  let quote = null;
  let ranges = [];
  let calendarRequest;

  const bridge = embedBooking($('[data-booking-frame]', panel), {
    onQuote: showQuote,
    onReady() { fallback.hidden = true; },
    onBack: showDates,
    onError() { fallback.hidden = false; },
  });
  const dialog = dialogController(element, panel, engine, { section: 'booking', variant: 'calendar' });

  function nights(from, to) {
    if (!from || !to || from >= to) return [];
    try {
      return dateRangeInclusive(from, iso(new Date(+fromIso(to) - dayMs)), 60);
    } catch {
      return [];
    }
  }

  function occupied(date) {
    return ranges.some(interval => date >= interval.arrival && date < interval.departure);
  }

  function describe() {
    if (!start) return 'Выберите день заезда.';
    if (!end) return 'Заезд ' + formatDate.format(fromIso(start)) + '. Выберите выезд.';
    const selected = nights(start, end);
    const count = selected.length;
    const word = { one: 'ночь', few: 'ночи', many: 'ночей', other: 'ночей' }[plural.select(count)];
    const range = formatDate.format(fromIso(start)) + ' — ' + formatDate.format(fromIso(end));
    return range + ' · ' + count + ' ' + word +
      (selected.some(occupied) ? '. Есть занятые даты. Владелец предложит свободный вариант.' : '');
  }

  function render(focusDate = null) {
    const selected = nights(start, end);
    prev.disabled = +month <= +firstMonth;
    next.disabled = +month >= +lastMonth;
    monthLabel.textContent = formatMonth.format(month);
    const offset = (month.getUTCDay() + 6) % 7;
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < 42; index++) {
      const day = index - offset + 1;
      if (day < 1 || day > last) {
        const blank = document.createElement('span');
        blank.setAttribute('aria-hidden', 'true');
        fragment.append(blank);
        continue;
      }
      const time = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), day));
      const value = iso(time);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-day';
      button.dataset.date = value;
      button.textContent = day;
      button.disabled = value < earliest;
      const busy = occupied(value);
      button.toggleAttribute('data-occupied', busy);
      button.setAttribute('aria-label', longDate.format(time) + (busy ? ', ночь занята' : ''));
      button.setAttribute('aria-pressed', String(value === start || value === end));
      if (selected.includes(value) && value !== start) button.dataset.range = '';
      fragment.append(button);
    }
    grid.replaceChildren(fragment);
    if (focusDate) grid.querySelector('[data-date="' + focusDate + '"]')?.focus({ preventScroll: true });
    status.textContent = describe();
  }

  function showQuote(amount) {
    const previous = quote;
    quote = amount;
    price.textContent = amount || '—';
    proceed.disabled = !quote || !bridge.ready;
    if (amount && amount !== previous) {
      const profile = engine.profile('booking');
      if (engine.transitions && profile.transitionOn && profile.transition !== 'none') {
        engine.play(price, [{ opacity: .05, transform: 'translateY(8px) scale(.92)' }, { opacity: 1, transform: 'none' }], profile, { duration: .54 });
      }
    }
  }

  function updateRange() {
    showQuote(null);
    bridge.range(start, end, guests.value);
  }

  function choose(date) {
    if (!start || end || date <= start) {
      start = date;
      end = null;
    } else {
      if (!nights(start, date).length) {
        status.textContent = 'Выберите период до 60 ночей.';
        return;
      }
      end = date;
    }
    render(date);
    updateRange();
  }

  function moveMonth(step) {
    const candidate = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + step, 1));
    if (candidate < firstMonth || candidate > lastMonth) return;
    month = candidate;
    render();
    engine.calendar(grid, step > 0 ? 'right' : 'left');
  }

  async function refreshAvailability() {
    calendarRequest?.abort();
    calendarRequest = new AbortController();
    try {
      const response = await fetch('/api/availability', { cache: 'no-store', signal: calendarRequest.signal });
      if (!response.ok) throw new Error('Не удалось обновить занятость.');
      const data = await response.json();
      ranges = Array.isArray(data.ranges) ? data.ranges : [];
      render(document.activeElement?.dataset.date);
    } catch (error) {
      if (error.name !== 'AbortError') fallback.hidden = false;
    }
  }

  function showDates() {
    if (!element.open) return;
    const restoreFocus = datesPanel.hidden;
    datesPanel.hidden = false;
    back.hidden = true;
    bridge.visible(false);
    if (restoreFocus) (grid.querySelector('[aria-pressed="true"]') || next).focus({ preventScroll: true });
    updateRange();
  }

  function showForm() {
    if (!quote || !bridge.ready) return;
    datesPanel.hidden = true;
    back.hidden = false;
    engine.panel($('[data-booking-frame]', panel), 'booking', true, 'calendar');
    bridge.visible(true);
  }

  for (let count = 1; count <= 30; count++) {
    guests.add(new Option(String(count), String(count), count === 2, count === 2));
  }
  prev.addEventListener('click', () => moveMonth(-1));
  next.addEventListener('click', () => moveMonth(1));
  grid.addEventListener('click', event => {
    const date = event.target.closest('[data-date]')?.dataset.date;
    if (date) choose(date);
  });
  grid.addEventListener('keydown', event => {
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const offset = offsets[event.key];
    if (!offset || !event.target.dataset.date) return;
    event.preventDefault();
    const date = fromIso(event.target.dataset.date);
    for (let i = 1; i <= 7; i++) {
      const target = iso(new Date(+date + offset * i * dayMs));
      const button = grid.querySelector('[data-date="' + target + '"]:not(:disabled)');
      if (button) { button.focus(); break; }
    }
  });
  guests.addEventListener('change', updateRange);
  proceed.addEventListener('click', showForm);
  back.addEventListener('click', showDates);
  $('[data-book-close]', element).addEventListener('click', dialog.close);
  render();
  return {
    open() {
      if (!dialog.open()) return;
      bridge.load();
      showDates();
      void refreshAvailability();
      $('[data-book-close]', element).focus({ preventScroll: true });
    },
  };
}
