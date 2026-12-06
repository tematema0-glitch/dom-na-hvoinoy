import { dateRangeInclusive } from '/date-price-range.js';
import { $, dialogController, focusWithoutScroll } from './dialog.js';
import { embedBooking } from './booking-embed.js';
import { BOOKING_MAX_NIGHTS, BOOKING_TIMEOUT, configuredTariffs, fallbackUrl, requestLabel, rubles,
  showBreakdown, tariffFields, waitlistLabel } from './booking-contract.js';

const dayMs = 86400000;
const iso = date => date.toISOString().slice(0, 10);
const fromIso = date => new Date(date + 'T00:00:00Z');
const formatDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'full', timeZone: 'UTC' });
const formatMonth = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = new Intl.PluralRules('ru-RU');

function connectStayTariffs() {
  const details = $('.stay-details');
  if (!details) return;
  const list = $('[data-stay-rates]', details);
  const status = $('[data-stay-rates-status]', details);
  if (!list || !status) return;
  let request;
  async function refresh() {
    request?.abort();
    if (!details.open) return;
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;
    const timeout = setTimeout(() => controller.abort('timeout'), BOOKING_TIMEOUT);
    list.hidden = true;
    status.textContent = 'Загружаем актуальные тарифы…';
    try {
      const response = await fetch('/api/pricing', { cache: 'no-store', signal });
      if (!response.ok) throw new Error(`Pricing HTTP ${response.status}`);
      const rates = await response.json();
      if (signal.aborted) return;
      if (!configuredTariffs(rates)) throw new Error('Invalid pricing');
      for (const key of tariffFields) $(`[data-tariff="${key}"]`, list).textContent = rubles(Number(rates[key]));
      list.hidden = false;
      status.textContent = 'На отдельные даты действуют специальные тарифы. Доплаты видны при расчёте.';
    } catch (error) {
      if (signal.aborted && signal.reason !== 'timeout') return;
      console.warn('OFF EXPERIENCE pricing', error);
      status.textContent = 'Тарифы временно недоступны.';
    } finally {
      clearTimeout(timeout);
    }
  }
  details.addEventListener('toggle', refresh);
  if (details.open) void refresh();
}

export function makeBooking(engine) {
  connectStayTariffs();
  const element = $('#booking-dialog');
  const panel = $('[data-book-panel]', element);
  const datesPanel = $('[data-book-dates]', panel);
  const dialogTitle = $('#calendar-title', panel);
  const back = $('[data-booking-back]', panel);
  const monthLabel = $('[data-month]', panel);
  const grid = $('[data-calendar]', panel);
  const status = $('[data-calendar-status]', panel);
  const price = $('[data-price]', panel);
  const breakdown = $('[data-price-breakdown]', panel);
  const proceedLabel = $('[data-book-confirm] span', panel);
  const guests = $('[data-guests]', panel);
  const proceed = $('[data-book-confirm]', panel);
  const fallback = $('[data-booking-fallback]', panel);
  const errorMessage = $('[data-booking-error]', fallback);
  const classicLink = $('a', fallback);
  const classicHref = classicLink.href;
  const frameHolder = $('[data-booking-frame]', panel);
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
  let availability = 'loading';
  let calendarRequest;
  let formFailed = false;

  const bridge = embedBooking(frameHolder, {
    onQuote: showQuote,
    onReady() { formFailed = false; showError(); },
    onBack: showDates,
    onError() {
      formFailed = true;
      showDates();
      showError();
    },
  });
  const dialog = dialogController(element, panel, engine, {
    section: 'booking', variant: 'calendar',
    onOpen() { fitViewport(); },
    onClose() {
      calendarRequest?.abort();
      bridge.visible(false);
      element.removeAttribute('data-booking-keyboard');
    },
  });

  function showError() {
    fallback.hidden = availability !== 'failed' && !formFailed;
    errorMessage.textContent = availability === 'failed'
      ? 'Не удалось получить занятость. Доступность дат пока неизвестна.'
      : 'Форма или расчёт стоимости не загрузились.';
  }

  function nights(from, to) {
    if (!from || !to || from >= to) return [];
    try {
      return dateRangeInclusive(from, iso(new Date(+fromIso(to) - dayMs)), BOOKING_MAX_NIGHTS);
    } catch {
      return [];
    }
  }

  function occupied(date) {
    return ranges.some(interval => date >= interval.arrival && date < interval.departure);
  }

  function describe() {
    if (availability === 'loading') return 'Проверяем занятость…';
    if (availability === 'failed') return 'Даты пока недоступны для выбора.';
    if (!start) return 'Выберите день заезда.';
    if (!end) return 'Заезд ' + formatDate.format(fromIso(start)) + '. Выберите выезд.';
    const selected = nights(start, end);
    const count = selected.length;
    const word = { one: 'ночь', few: 'ночи', many: 'ночей', other: 'ночей' }[plural.select(count)];
    const range = formatDate.format(fromIso(start)) + ' — ' + formatDate.format(fromIso(end));
    const waiting = quote ? quote.mode === 'waitlist' : selected.some(occupied);
    const mode = waiting ? '. Есть занятые даты. Выбран лист ожидания.' : '';
    const checkout = occupied(end) ? `${waiting ? '' : '.'} Ночь после выезда занята.` : '';
    return range + ' · ' + count + ' ' + word + mode + checkout;
  }

  function render(focusDate = null) {
    const selected = nights(start, end);
    grid.setAttribute('aria-busy', String(availability === 'loading'));
    prev.disabled = +month <= +firstMonth;
    next.disabled = +month >= +lastMonth;
    monthLabel.textContent = formatMonth.format(month);
    const offset = (month.getUTCDay() + 6) % 7;
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    const fragment = document.createDocumentFragment();
    const cells = Math.ceil((offset + last) / 7) * 7;
    for (let index = 0; index < cells; index++) {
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
      const past = value < earliest;
      const unknown = !past && availability !== 'ready';
      const busy = !past && !unknown && occupied(value);
      const inRange = selected.includes(value);
      const arrival = value === start;
      const departure = value === end;
      button.disabled = past || unknown;
      button.toggleAttribute('data-past', past);
      button.toggleAttribute('data-unknown', unknown);
      button.toggleAttribute('data-occupied', busy);
      button.toggleAttribute('data-arrival', arrival);
      button.toggleAttribute('data-departure', departure);
      button.toggleAttribute('data-range', inRange && !arrival);
      button.toggleAttribute('data-occupied-in-range', busy && inRange);
      button.toggleAttribute('data-occupied-after-departure', busy && departure);
      const nightLabel = past ? 'дата прошла' : unknown ? 'доступность неизвестна' :
        busy ? (departure ? 'ночь после выезда занята' : 'ночь занята') : 'ночь свободна';
      const selectionLabel = arrival ? ', заезд' : departure ? ', выезд' : inRange ? ', в выбранном диапазоне' : '';
      button.setAttribute('aria-label', `${longDate.format(time)}, ${nightLabel}${selectionLabel}`);
      button.setAttribute('aria-pressed', String(arrival || departure));
      fragment.append(button);
    }
    grid.replaceChildren(fragment);
    if (focusDate) grid.querySelector('[data-date="' + focusDate + '"]')?.focus({ preventScroll: true });
    status.textContent = describe();
  }

  function showQuote(result) {
    const previous = quote?.breakdown.total;
    quote = availability === 'ready' ? result : null;
    price.textContent = quote ? rubles(quote.breakdown.total) : '—';
    proceed.disabled = !quote || !bridge.ready;
    const waitlist = quote ? quote.mode === 'waitlist' : nights(start, end).some(occupied);
    proceedLabel.textContent = waitlist ? waitlistLabel : requestLabel;
    status.textContent = describe();
    showBreakdown(breakdown, quote?.breakdown, { showTotal: false });
    if (quote && quote.breakdown.total !== previous) {
      try {
        const profile = engine.profile('booking');
        if (engine.transitions && profile.transitionOn && profile.transition !== 'none') {
          engine.play(price, [{ opacity: .05, transform: 'translateY(8px) scale(.92)' }, { opacity: 1, transform: 'none' }], profile, { duration: .54 });
        }
      } catch (error) {
        console.warn('OFF EXPERIENCE quote motion', error);
      }
    }
  }

  function updateRange() {
    showQuote(null);
    const selection = { arrival: start || '', departure: end || '', guests: Number(guests.value) };
    classicLink.href = fallbackUrl(classicHref, selection);
    bridge.range(selection);
  }

  function choose(date) {
    if (availability !== 'ready') return;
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
    try { engine.calendar(grid, step > 0 ? 'right' : 'left'); }
    catch (error) { console.warn('OFF EXPERIENCE calendar motion', error); }
  }

  async function refreshAvailability() {
    calendarRequest?.abort();
    const request = new AbortController();
    calendarRequest = request;
    availability = 'loading';
    render();
    showQuote(null);
    showError();
    const timer = setTimeout(() => request.abort('timeout'), 10000);
    try {
      const response = await fetch('/api/availability', { cache: 'no-store', signal: request.signal });
      if (!response.ok) throw new Error('Не удалось обновить занятость.');
      const data = await response.json();
      const valid = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
      if (!Array.isArray(data.ranges) || !data.ranges.every(range => range && valid(range.arrival) &&
          valid(range.departure) && range.arrival < range.departure)) throw new Error('Некорректные данные занятости.');
      if (request !== calendarRequest || request.signal.aborted) return;
      ranges = data.ranges;
      availability = 'ready';
      updateRange();
    } catch {
      if (request !== calendarRequest || (request.signal.aborted && request.signal.reason !== 'timeout')) return;
      availability = 'failed';
    } finally {
      clearTimeout(timer);
      if (request === calendarRequest && element.open) {
        render(document.activeElement?.dataset.date);
        showError();
      }
    }
  }

  function showDates() {
    if (!element.open) return;
    const restoreFocus = datesPanel.hidden;
    datesPanel.hidden = false;
    dialogTitle.textContent = 'Выбрать даты';
    back.hidden = true;
    bridge.visible(false);
    if (restoreFocus) {
      element.scrollTop = 0;
      focusWithoutScroll(grid.querySelector('[aria-pressed="true"]') || next);
    }
    updateRange();
  }

  function showForm() {
    if (!quote || !bridge.ready) return;
    datesPanel.hidden = true;
    dialogTitle.textContent = 'Данные гостя';
    back.hidden = false;
    bridge.visible(true);
    element.scrollTop = 0;
    focusWithoutScroll(back);
    try { engine.panel(frameHolder, 'booking', true, 'calendar'); }
    catch (error) { console.warn('OFF EXPERIENCE form motion', error); }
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
  $('[data-booking-retry]', fallback).addEventListener('click', () => {
    if (formFailed) {
      formFailed = false;
      bridge.load();
    }
    if (availability === 'failed') void refreshAvailability();
    showError();
  });
  $('[data-book-close]', element).addEventListener('click', () => dialog.close());
  function fitViewport() {
    const viewport = window.visualViewport;
    if (!element.open || !viewport) return;
    const keyboard = viewport.scale <= 1.05 && innerHeight - viewport.height > 115;
    element.toggleAttribute('data-booking-keyboard', keyboard);
    if (keyboard) {
      element.style.setProperty('--booking-viewport-top', viewport.offsetTop + 'px');
      element.style.setProperty('--booking-viewport-height', viewport.height + 'px');
    }
  }

  window.visualViewport?.addEventListener('resize', fitViewport, { passive: true });
  window.visualViewport?.addEventListener('scroll', fitViewport, { passive: true });
  window.addEventListener('pageshow', event => {
    if (event.persisted && element.open && !datesPanel.hidden) void refreshAvailability();
    fitViewport();
  });
  render();
  return {
    open(source) {
      try {
        if (!dialog.open(source)) return false;
        bridge.load();
        showDates();
        void refreshAvailability();
        focusWithoutScroll($('[data-book-close]', element));
        return true;
      } catch (error) {
        console.warn('OFF EXPERIENCE calendar', error);
        void dialog.close({ immediate: true });
        return false;
      }
    },
  };
}
