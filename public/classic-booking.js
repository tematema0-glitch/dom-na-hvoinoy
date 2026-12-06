import { BOOKING_MAX_NIGHTS, BOOKING_TIMEOUT, BOOKING_VERSION, bookingDate, rubles as money,
  validQuote, validSelection } from './off-experience/js/booking-contract.js';

export { money };

const baseFields = ['weekday', 'friday', 'saturday'];
const emptyTariffs = { weekday: '', friday: '', saturday: '', dates: {} };
export function configuredTariffs(value) {
  return Boolean(value && baseFields.every(key => {
    const rate = value[key];
    return (typeof rate === 'number' || (typeof rate === 'string' && rate.trim())) &&
      Number.isFinite(Number(rate)) && Number(rate) >= 0 && Number(rate) <= 1_000_000;
  }));
}

export function unconfiguredTariffs() {
  return { ...emptyTariffs, dates: {} };
}

function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? value : '';
}

export function bookingFields(search) {
  const query = new URLSearchParams(search);
  const arrival = calendarDate(query.get('arrival'));
  const departure = calendarDate(query.get('departure'));
  const guests = Number(query.get('guests'));
  return {
    view: query.get('view'),
    arrival,
    departure: !arrival || departure > arrival ? departure : '',
    guests: Number.isInteger(guests) && guests >= 1 && guests <= 30 ? guests : null,
    referral: query.get('ref') || '',
  };
}

export function useClassicTariffs(react, fetcher) {
  const [tariffs, setTariffs] = react.useState(null);
  const [status, setStatus] = react.useState('loading');
  const [retry, setRetry] = react.useState(0);
  react.useEffect(() => {
    let controller;
    async function refresh() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetcher('/api/pricing', { signal: request.signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Tariffs unavailable');
        const current = await response.json();
        if (!configuredTariffs(current)) throw new Error('Invalid tariff data');
        if (request.signal.aborted) return;
        setTariffs(current);
        setStatus('ready');
      } catch {
        if (request.signal.aborted) return;
        setTariffs(null);
        setStatus('unavailable');
      }
    }
    void refresh();
    window.addEventListener('prices-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      controller?.abort();
      window.removeEventListener('prices-updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [fetcher, retry]);
  return [tariffs, status, () => { setStatus('loading'); setRetry(value => value + 1); }];
}

export async function fetchClassicQuote(fetcher, selection, revision, signal) {
  const response = await fetcher('/api/booking-quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: BOOKING_VERSION, revision, selection }),
    signal,
  });
  if (!response.ok) throw new Error('Quote unavailable');
  const quote = await response.json();
  if (!validQuote(quote, revision, selection)) throw new Error('Quote did not match the booking selection');
  return quote;
}

export function useClassicQuote(react, fetcher, arrival, departure, guests) {
  const selection = { arrival, departure, guests };
  const nights = (Date.parse(`${departure}T00:00:00Z`) - Date.parse(`${arrival}T00:00:00Z`)) / 86_400_000;
  const selectionReady = validSelection(selection) && calendarDate(arrival) && calendarDate(departure) &&
    nights <= BOOKING_MAX_NIGHTS;
  const key = selectionReady ? `${arrival}/${departure}/${guests}` : '';
  const [result, setResult] = react.useState(null);
  const [retry, setRetry] = react.useState(0);
  const revision = react.useRef(0);
  react.useEffect(() => {
    if (!key) return;
    let controller;
    let fetchDelay;
    let deadline;
    function refresh() {
      controller?.abort();
      clearTimeout(fetchDelay);
      clearTimeout(deadline);
      const request = new AbortController();
      controller = request;
      const current = ++revision.current;
      setResult(null);
      fetchDelay = setTimeout(async () => {
        const timeout = setTimeout(() => {
          setResult({ key, quote: null, status: 'unavailable' });
          request.abort();
        }, BOOKING_TIMEOUT);
        deadline = timeout;
        try {
          const currentSelection = { arrival, departure, guests };
          const quote = await fetchClassicQuote(fetcher, currentSelection, current, request.signal);
          if (!request.signal.aborted) setResult({ key, quote, status: 'ready' });
        } catch {
          if (!request.signal.aborted) setResult({ key, quote: null, status: 'unavailable' });
        } finally {
          clearTimeout(timeout);
        }
      }, 120);
    }
    refresh();
    window.addEventListener('prices-updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(fetchDelay);
      clearTimeout(deadline);
      controller?.abort();
      window.removeEventListener('prices-updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [fetcher, key, arrival, departure, guests, retry]);
  const current = result?.key === key ? result : null;
  const status = current?.status || (key ? 'loading' : arrival && departure ? 'invalid' : 'idle');
  return [current?.quote || null, status, () => {
    setResult(null);
    setRetry(value => value + 1);
  }];
}

export function classicReady() {
  document[Symbol.for('hvoinaya.classic.ready')] = true;
  document.dispatchEvent(new Event('hvoinaya:classic-ready'));
}

export function classicQuoteDetails(react, quote) {
  const h = react.createElement;
  const { breakdown, mode } = quote;
  const rows = [
    h('span', { key: 'rent-label' }, `Аренда дома · ${breakdown.nights} ноч.`),
    h('span', { key: 'rent' }, money(breakdown.base)),
    h('span', { key: 'included', style: { gridColumn: '1 / -1' } }, `До ${breakdown.includedGuests} гостей включено`),
  ];
  if (breakdown.extraGuests > 0) {
    rows.push(
      h('span', { key: 'extras-label' }, `Дополнительные гости: ${breakdown.extraGuests} × ${money(breakdown.extraGuestRate)} × ${breakdown.nights} ноч.`),
      h('span', { key: 'extras' }, money(breakdown.extra)),
    );
  }
  if (breakdown.discount > 0) {
    rows.push(
      h('span', { key: 'discount-label' }, 'Скидка по приглашению'),
      h('span', { key: 'discount' }, `−${money(breakdown.discount)}`),
    );
  }
  rows.push(
    h('strong', { key: 'total-label' }, 'Итого'),
    h('strong', { key: 'total' }, money(breakdown.total)),
  );
  return h(react.Fragment, null,
    mode === 'waitlist' && h('p', { className: 'calendar-message calendar-warning', role: 'status' },
      'В диапазоне есть занятые ночи. Вы можете встать в лист ожидания.'),
    h('div', { className: 'price-detail', 'aria-live': 'polite' }, rows),
    breakdown.daily?.length > 1 && h('details', { className: 'classic-daily-rates' },
      h('summary', null, 'Стоимость по ночам'),
      h('dl', null, breakdown.daily.map(night => h('div', { key: night.date },
        h('dt', null, bookingDate(night.date)),
        h('dd', null, money(night.base + night.extra)),
      ))),
    ),
  );
}
