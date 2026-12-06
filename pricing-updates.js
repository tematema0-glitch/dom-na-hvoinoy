import { dateRangeInclusive, checkedNightlyPrice, changeDatePrices } from './public/date-price-range.js';

import { validPricing, validTariff } from './booking-pricing.js';
function error(message) { return Object.assign(new Error(message), { status:400 }); }


// All pricing edits serialize on the same settings row so a bulk change cannot
// overwrite another owner's single-date or weekday update from a second session.
export async function handlePricingAction(pool, input) {
  const x = input || {};
  let transform;
  if (x.action === 'setPrices') {
    if (![x.weekday, x.friday, x.saturday].every(validTariff)) throw error('Invalid base prices');
    const weekday = Number(x.weekday), friday = Number(x.friday), saturday = Number(x.saturday);
    transform = current => ({...current,weekday,friday,saturday});
  } else if (x.action === 'setDatePrice') {
    let dates;
    try { dates = dateRangeInclusive(x.date,x.date); } catch { throw error('Invalid calendar date'); }
    if (!validTariff(x.price)) throw error('Invalid nightly price');
    const price = Number(x.price);
    transform = current => changeDatePrices(current,dates,price);
  } else if (x.action === 'removeDatePrice') {
    let dates;
    try { dates = dateRangeInclusive(x.date,x.date); } catch { throw error('Invalid calendar date'); }
    transform = current => changeDatePrices(current,dates);
  } else if (x.action === 'setDatePricesRange' || x.action === 'removeDatePricesRange') {
    let dates;
    try { dates = dateRangeInclusive(x.from,x.to); } catch { throw error('Invalid range (maximum 366 nights)'); }
    if (x.action === 'setDatePricesRange') {
      let price;
      try { price = checkedNightlyPrice(x.price); } catch { throw error('Invalid nightly price'); }
      transform = current => changeDatePrices(current,dates,price);
    } else {
      transform = current => changeDatePrices(current,dates);
    }
  } else {
    throw error('Unknown pricing action');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("INSERT INTO settings(key,value) VALUES('pricing',$1) ON CONFLICT(key) DO NOTHING",[{}]);
    const stored = await client.query("SELECT value FROM settings WHERE key='pricing' FOR UPDATE");
    const current = stored.rows[0]?.value || {};
    const next = transform(current);
    if (!validPricing(next)) throw error('Сначала сохраните обычные тарифы');
    await client.query("UPDATE settings SET value=$1,updated_at=now() WHERE key='pricing'",[next]);
    await client.query('COMMIT');
    return { ok:true };
  } catch (cause) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw cause;
  } finally {
    client.release();
  }
}
