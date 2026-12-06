// Run against an isolated server: OFF_QA_URL=http://127.0.0.1:3105 node qa/classic.mjs chromium|webkit
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const { chromium, webkit } = await import(process.env.OFF_QA_PLAYWRIGHT || 'playwright');
const base = new URL(process.env.OFF_QA_URL || 'http://127.0.0.1:3105');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use a local server for QA');
const engine = process.argv[2] || 'chromium';
const output = process.env.OFF_QA_OUTPUT;
const browser = engine === 'webkit'
  ? await webkit.launch({ executablePath: process.env.OFF_QA_WEBKIT })
  : await chromium.launch({ executablePath: process.env.OFF_QA_CHROMIUM, args: ['--no-sandbox'] });
const selection = { arrival: '2026-12-30', departure: '2027-01-01', guests: 15 };
const bookingPage = new URL('/', base);
bookingPage.search = new URLSearchParams({ view: 'classic', ...selection, ref: 'QATEST', utm_source: 'fixture' });
bookingPage.hash = 'booking';
const breakdown = {
  nights: 2, includedGuests: 12, extraGuests: 3, extraGuestRate: 1000, base: 53000,
  extra: 6000, discount: 0, total: 59000,
  daily: [{ date: '2026-12-30', base: 33000, extra: 3000 }, { date: '2026-12-31', base: 20000, extra: 3000 }],
};
const recorded = [];

try {
  if (output) await mkdir(output, { recursive: true });
  for (const width of [320, 375, 390, 402, 430, 768, 1440]) {
    for (const failure of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      const errors = [];
      let unexpectedSubmission = false;
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== base.origin) return route.fulfill({ status: 204 });
        if (url.pathname === '/api/bookings' && request.method() === 'POST') {
          unexpectedSubmission = true;
          return route.abort();
        }
        if (url.pathname === '/api/booking-quote') {
          if (failure) return route.fulfill({ status: 503, json: { error: 'Fixture unavailable' } });
          const quote = request.postDataJSON();
          assert.deepEqual(quote.selection, selection);
          return route.fulfill({ json: { ...quote, ready: true, mode: 'waitlist', breakdown } });
        }
        if (!url.pathname.startsWith('/api/')) return route.continue();
        const fixtures = {
          '/api/pricing': failure ? null : { weekday: 20000, friday: 25000, saturday: 30000, dates: { '2026-12-30': 33000 } },
          '/api/availability': failure ? null : { ranges: [{ arrival: '2026-12-31', departure: '2027-01-01' }] },
          '/api/club': { isAdmin: false }, '/api/me': { loggedIn: false }, '/api/snowfall': { enabled: false },
        };
        return fixtures[url.pathname]
          ? route.fulfill({ json: fixtures[url.pathname] })
          : route.fulfill({ status: 503, json: { error: 'Fixture unavailable' } });
      });
      await page.goto(bookingPage.href);
      await page.waitForFunction(() => document[Symbol.for('hvoinaya.classic.ready')]);
      await page.locator('#house-photo-gallery').waitFor({ state: 'attached' });
      await page.locator('[data-booking-payment-info]').waitFor({ state: 'attached' });
      const fields = page.locator('#booking input');
      assert.deepEqual(await page.locator('#booking input[type=date]').evaluateAll(inputs => inputs.map(input => input.value)),
        [selection.arrival, selection.departure]);
      assert.equal(await page.locator('#booking input[type=number]').inputValue(), String(selection.guests));
      assert.equal(await fields.nth(5).inputValue(), 'QATEST');
      assert.equal(new URL(page.url()).searchParams.get('utm_source'), 'fixture');
      if (failure) {
        await page.getByText('Тарифы временно недоступны.').waitFor();
        await page.getByText('Не удалось рассчитать стоимость.').waitFor();
        assert.doesNotMatch(await page.locator('.hero-price').textContent(), /\d\s*₽/);
        assert.equal((await page.locator('.tariffs strong').allTextContents()).join(''), '———');
        assert.equal(await page.locator('#booking button.primary').isDisabled(), true);
      } else {
        await page.getByText('Итого', { exact: true }).waitFor();
        assert.match((await page.locator('#booking .price-detail').textContent()).replace(/\s/g, ''), /59000₽/);
        assert.match(await page.locator('#booking button.primary').textContent(), /лист ожидания/);
        await page.evaluate(() => { window.qaGoals = []; window.ym = (...args) => window.qaGoals.push(args); });
        await page.addScriptTag({ url: '/seo-analytics.js' });
        const goal = [114076900, 'reachGoal', 'booking_button_click'];
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await page.locator('.stay-hero [data-booking-cta]').click();
        assert.deepEqual(await page.evaluate(() => window.qaGoals), [goal]);
        // Each CTA must be reachable from the initial viewport independently of the first CTA's smooth scroll.
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await page.locator('header [data-booking-cta]').click();
        assert.deepEqual(await page.evaluate(() => window.qaGoals), [goal, goal]);
        if (output && (width === 390 || width === 1440)) {
          await page.goto(new URL('/?view=classic', base).href);
          await page.locator('.hero-price').getByText(/20\s000/).waitFor();
          await page.screenshot({ path: `${output}/classic-${engine}-${width}.png` });
        }
      }
      assert.deepEqual(errors, []);
      assert.equal(unexpectedSubmission, false);
      recorded.push({ engine, width, scenario: failure ? '503' : 'quote and analytics', passed: true });
      console.log(recorded.at(-1));
      await page.close();
    }
  }
  if (output) await writeFile(`${output}/classic-${engine}.json`, JSON.stringify(recorded, null, 2));
} finally {
  await browser.close();
}
