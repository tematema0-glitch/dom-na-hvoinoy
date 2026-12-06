// Run only on an isolated local server, with Playwright available.
// OFF_QA_URL=http://127.0.0.1:3000 OFF_QA_PHONE=... OFF_QA_PASSWORD=... node qa/signature.mjs smoke|capture|perf|api [chromium|webkit]
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = new URL(process.env.OFF_QA_URL || 'http://127.0.0.1:3000');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use the isolated fixture server');
const baseSnapshot = process.env.OFF_QA_BASELINE === '1';
const output = process.env.OFF_QA_OUTPUT || '/tmp/off-signature-qa';
const command = process.argv[2] || 'smoke';
const engine = process.argv[3] || 'chromium';
const auth = { phone: process.env.OFF_QA_PHONE, password: process.env.OFF_QA_PASSWORD };
const studioApi = '/api/admin/site-appearance/motion-studio';
const route = '/?view=off-experience&ref=QATEST&utm_source=signature-qa';
const fixtureCases = [
  { arrival: '2026-12-30', departure: '2026-12-31', mode: 'request', total: 36000, base: 33000 },
  { arrival: '2026-12-27', departure: '2026-12-29', mode: 'waitlist', total: 72000, base: 66000 },
  { arrival: '2026-12-30', departure: '2027-01-01', mode: 'waitlist', total: 59000, base: 53000 },
];
const url = value => new URL(value, base).href;
const saveReport = (name, value) => writeFile(path.join(output, `${name}.json`), JSON.stringify(value, null, 2) + '\n');
const { chromium, webkit, devices, request } = await import(process.env.OFF_QA_PLAYWRIGHT || 'playwright');
const target = engine === 'webkit' ? webkit : chromium;
const phone = { ...devices['iPhone 13'], deviceScaleFactor: 1 };
await mkdir(output, { recursive: true });

async function login(context) {
  if (baseSnapshot) return;
  assert.ok(auth.phone && auth.password, 'Set isolated fixture owner credentials');
  const response = await context.post(url('/api/admin/login'), { data: auth });
  assert.equal(response.status(), 200, await response.text());
}

async function readStudio(client) {
  const response = await client.get(url(studioApi));
  assert.equal(response.status(), 200, await response.text());
  return response.json();
}

async function writeStudio(client, data, status = 200) {
  const response = await client.put(url(studioApi), { data, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  assert.equal(response.status(), status, await response.text());
  return response.json();
}

async function apiSuite() {
  assert.equal(process.env.OFF_QA_ALLOW_FIXTURE_WRITES, '1', 'Opt in to synthetic writes on the fixture server');
  const owner = await request.newContext();
  const publicClient = await request.newContext();
  const results = [];
  const timestamp = Date.now();
  const bookingNonce = timestamp.toString(36);
  const fixturePhone = offset => `70000${String((timestamp + offset) % 1_000_000).padStart(6, '0')}`;
  try {
    assert.equal((await publicClient.get(url(studioApi))).status(), 401);
    const denied = await publicClient.get(url('/?view=off-experience&studio=1'), { maxRedirects: 0 });
    assert.ok([302, 303, 401, 403].includes(denied.status()), `unauthenticated preview returned ${denied.status()}`);
    assert.match(denied.headers()['cache-control'], /no-store/);
    assert.match(denied.headers()['x-robots-tag'], /noindex/);
    assert.doesNotMatch(await denied.text(), /data-motion-settings/);
    await login(owner);
    const allowed = await owner.get(url('/?view=off-experience&studio=1'));
    assert.equal(allowed.status(), 200);
    assert.match(allowed.headers()['cache-control'], /no-store/);
    assert.match(await allowed.text(), /data-motion-settings/);
    const themeUrl = url('/api/admin/site-appearance');
    const initialTheme = await (await owner.get(themeUrl)).json();
    let studio = await readStudio(owner);
    const original = studio.published;
    const draft = { ...original, global: {
      ...original.global, intensity: original.global.intensity === 80 ? 81 : 80,
      reverseTiming: true, reverseDelay: 120, reverseSmoothing: 43, reverseEasing: 'cinema',
    } };
    const revision = studio.revision;
    studio = await writeStudio(owner, { action: 'save', revision, settings: draft });
    assert.equal(studio.draft.global.intensity, draft.global.intensity);
    assert.equal(studio.draft.global.reverseDelay, 120);
    assert.equal(studio.draft.global.reverseEasing, 'cinema');
    assert.equal(studio.published.global.intensity, original.global.intensity);
    await writeStudio(owner, { action: 'save', revision, settings: draft }, 409);
    studio = await writeStudio(owner, { action: 'publish', revision: studio.revision });
    assert.equal(studio.published.global.intensity, draft.global.intensity);
    assert.equal(studio.draft, null);
    const versionToRestore = studio.versions.find(version => version.settings?.global?.intensity === original.global.intensity);
    if (versionToRestore) {
      studio = await writeStudio(owner, { action: 'rollback', revision: studio.revision, versionId: versionToRestore.id });
    } else {
      studio = await writeStudio(owner, { action: 'publish', revision: studio.revision, settings: original });
      const initialVersion = studio.versions.find(version => version.settings?.global?.intensity === original.global.intensity);
      assert.ok(initialVersion);
      studio = await writeStudio(owner, { action: 'rollback', revision: studio.revision, versionId: initialVersion.id });
    }
    assert.equal(studio.published.global.intensity, original.global.intensity);
    assert.deepEqual(await (await owner.get(themeUrl)).json(), initialTheme);
    results.push({ test: 'owner authentication, private headers, save, conflict, publish, rollback, theme unchanged', passed: true });

    for (const [index, item] of fixtureCases.entries()) {
      const selection = { arrival: item.arrival, departure: item.departure, guests: 15 };
      const quoteResponse = await publicClient.post(url('/api/booking-quote'), {
        data: { version: 1, revision: index + 10, selection },
      });
      assert.equal(quoteResponse.status(), 200, await quoteResponse.text());
      const quote = await quoteResponse.json();
      assert.equal(quote.revision, index + 10);
      assert.deepEqual(quote.selection, selection);
      assert.equal(quote.mode, item.mode);
      assert.equal(quote.breakdown.total, item.total);
      assert.equal(quote.breakdown.base, item.base);
      assert.equal(quote.breakdown.extra, quote.breakdown.nights * 3000);
      assert.equal(quote.breakdown.daily.length, quote.breakdown.nights);
      const bookingResponse = await publicClient.post(url('/api/bookings'), { data: {
        ...selection, name: 'QA Fixture', phone: fixturePhone(index), requestKey: `signature-qa-${bookingNonce}-${index}`,
      } });
      assert.equal(bookingResponse.status(), 201, await bookingResponse.text());
      const booking = await bookingResponse.json();
      assert.equal(booking.total, item.total);
      assert.equal(booking.status, item.mode);
      assert.deepEqual(booking.breakdown, quote.breakdown);
      results.push({ fixture: selection, quote: quote.breakdown, status: booking.status });
    }
    const referralPhone = fixturePhone(5);
    for (const [index, [total, discount]] of [[34000, 2000], [36000, 0]].entries()) {
      const item = fixtureCases[0];
      const response = await publicClient.post(url('/api/bookings'), { data: {
        arrival: item.arrival, departure: item.departure, guests: 15, name: 'QA Fixture Referral',
        phone: referralPhone, code: 'QATEST', requestKey: `signature-qa-${bookingNonce}-ref-${index}`,
      } });
      assert.equal(response.status(), 201, await response.text());
      const booking = await response.json();
      assert.equal(booking.total, total);
      assert.equal(booking.breakdown.discount, discount);
      results.push({ test: `referral ${index ? 'repeat' : 'first'}`, total, discount, status: booking.status });
      if (!index) {
        for (const data of [{ action: 'bookingStatus', status: 'confirmed' }, { action: 'releaseDates' }]) {
          const update = await owner.post(url('/api/club'), { data: { ...data, id: booking.id } });
          assert.equal(update.status(), 200, await update.text());
        }
      }
    }
    await owner.post(url('/api/admin/logout'));
    assert.equal((await owner.get(url(studioApi))).status(), 401);
    assert.equal((await owner.get(url(route))).status(), 401);
    await saveReport('api', results);
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await owner.dispose();
    await publicClient.dispose();
  }
}

async function browserContext(browser, options = {}, handler) {
  const context = await browser.newContext(options);
  await login(context.request);
  await context.route('**/*', route => {
    const request = route.request();
    const requestUrl = new URL(request.url());
    if (requestUrl.origin !== base.origin) return route.fulfill({ status: 204 });
    assert.ok(!(requestUrl.pathname === '/api/bookings' && request.method() !== 'GET'), 'UI QA must not submit bookings');
    return handler ? handler(route, requestUrl) : route.continue();
  });
  return context;
}

async function ready(page, location = route, freezeDate = !baseSnapshot) {
  if (freezeDate) await page.clock.setFixedTime(new Date('2026-12-06T12:00:00Z'));
  const response = await page.goto(url(location), { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200);
  await page.locator('[data-gallery-tabs]:not([hidden])').waitFor({ timeout: 10000 });
}

async function smoke(browser) {
  const report = [];
  const issues = [];
  const listen = page => page.on('pageerror', error => issues.push(error.message));
  for (const width of [320, 375, 390, 402, 430, 768, 1440]) {
    const height = width >= 768 ? 900 : 844;
    const context = await browserContext(browser, width < 768 ? { ...phone, viewport: { width, height } } : { viewport: { width, height } });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    listen(page);
    try {
      await ready(page);
      await page.locator('.hero-cta').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `horizontal overflow at ${width}px`);
      const menu = page.locator('[data-menu]');
      if (await menu.isVisible()) {
        for (let index = 0; index < (width === 390 ? 10 : 1); index++) {
          await menu.click();
          await page.locator('#mobile-menu[open]').waitFor();
          await page.locator('[data-menu-close]').click();
          await page.locator('#mobile-menu').waitFor({ state: 'hidden' });
        }
      }
      await page.locator('.hero-cta').click();
      await page.locator('#booking-dialog[open]').waitFor();
      await page.locator('[data-book-close]').click();
      await page.locator('#booking-dialog').waitFor({ state: 'hidden' });
      await page.locator('[data-gallery-main]').click();
      await page.locator('#gallery-dialog[open] img').first().waitFor();
      await page.goBack();
      await page.locator('#gallery-dialog').waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `horizontal overflow after interactions at ${width}px`);
      if (width === 390) {
        await page.locator('.stay-details > summary').click();
        await page.locator('[data-stay-rates]').waitFor();
        const tariffs = await page.locator('[data-tariff]').allTextContents();
        assert.deepEqual(tariffs.map(priceNumber), [20000, 25000, 30000]);
        await page.locator('.stay-details > summary').click();
        await calendarCases(page);
      }
      await page.setViewportSize({ width: height, height: width });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `horizontal overflow after rotation at ${width}px`);
      report.push({ width, height, passed: true });
    } catch (error) {
      report.push({ width, height, passed: false, error: error.message });
      await page.screenshot({ path: path.join(output, `${engine}-failure-${width}.png`) }).catch(() => {});
    } finally {
      await context.close();
    }
  }
  const failureTypes = ['availability', 'pricing', 'frame', 'reduced-motion', 'no-javascript', 'slow', 'stale-quote'];
  for (const failure of failureTypes) {
    const handler = async (route, requestUrl) => {
      if (failure === 'availability' && requestUrl.pathname === '/api/availability' ||
          failure === 'pricing' && requestUrl.pathname === '/api/pricing' ||
          failure === 'frame' && requestUrl.searchParams.get('view') === 'booking') return route.fulfill({ status: 503, body: '{}' });
      if (failure === 'slow' && ['/api/availability', '/api/booking-quote'].includes(requestUrl.pathname)) {
        await new Promise(resolve => setTimeout(resolve, 750));
      }
      if (failure === 'stale-quote' && requestUrl.pathname === '/api/booking-quote' &&
          route.request().postDataJSON().selection.guests === 14) {
        await new Promise(resolve => setTimeout(resolve, 700));
      }
      return route.continue();
    };
    const context = await browserContext(browser, { ...phone, javaScriptEnabled: failure !== 'no-javascript', reducedMotion: failure === 'reduced-motion' ? 'reduce' : 'no-preference' }, handler);
    const page = await context.newPage();
    page.setDefaultTimeout(16000);
    listen(page);
    try {
      if (failure === 'no-javascript') {
        await page.goto(url(route), { waitUntil: 'domcontentloaded' });
        await page.locator('.hero-cta').click();
        const fallback = new URL(page.url());
        assert.equal(fallback.searchParams.get('view'), 'classic');
        assert.equal(fallback.searchParams.get('ref'), 'QATEST');
        assert.equal(fallback.hash, '#booking');
      } else if (failure === 'pricing') {
        await ready(page);
        await page.locator('.stay-details > summary').click();
        await page.getByText('Тарифы временно недоступны.', { exact: true }).waitFor();
        assert.equal(await page.locator('[data-stay-rates]').isVisible(), false);
        await page.locator('.booking-copy [data-book]').click();
        await page.locator('#booking-dialog[open]').waitFor();
      } else {
        await ready(page);
        await page.locator('.hero-cta').click();
        if (failure === 'reduced-motion') {
          assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
        } else if (failure === 'slow') {
          await page.locator('.calendar-day:enabled').first().waitFor();
        } else if (failure === 'stale-quote') {
          await selectFixture(page, fixtureCases[0]);
          const delayed = page.waitForRequest(request => new URL(request.url()).pathname === '/api/booking-quote' &&
            request.postDataJSON().selection.guests === 14);
          await page.locator('[data-guests]').selectOption('14');
          await delayed;
          await page.locator('[data-guests]').selectOption('16');
          await page.waitForFunction(() => Number(document.querySelector('[data-price]').textContent.replace(/\D/g, '')) === 37000);
          await page.waitForTimeout(800);
          assert.equal(priceNumber(await page.locator('[data-price]').textContent()), 37000);
        } else {
          if (failure === 'frame') {
            await page.locator('.calendar-day:enabled').first().waitFor();
            await dateButton(page, '2026-12-30').click();
            await dateButton(page, '2026-12-31').click();
            await page.locator('[data-guests]').selectOption('15');
          } else {
            assert.equal(await page.locator('.calendar-day:enabled').count(), 0);
            await page.locator('.calendar-day[data-unknown]').first().waitFor();
          }
          const fallback = page.locator('[data-booking-fallback] a');
          await fallback.waitFor();
          const href = new URL(await fallback.getAttribute('href'), base);
          assert.equal(href.searchParams.get('ref'), 'QATEST');
          assert.equal(href.searchParams.get('utm_source'), 'signature-qa');
          assert.equal(href.hash, '#booking');
          if (failure === 'frame') {
            assert.equal(href.searchParams.get('arrival'), '2026-12-30');
            assert.equal(href.searchParams.get('departure'), '2026-12-31');
            assert.equal(href.searchParams.get('guests'), '15');
          }
        }
      }
      report.push({ scenario: failure, passed: true });
    } catch (error) {
      report.push({ scenario: failure, passed: false, error: error.message });
    } finally {
      await context.close();
    }
  }
  await saveReport(`${engine}-smoke`, { engine, browser: browser.version(), report, issues });
  console.log(JSON.stringify({ engine, report, issues }, null, 2));
  assert.ok(report.every(result => result.passed), 'One or more smoke checks failed');
  assert.deepEqual(issues, []);
}

const dateButton = (page, date) => page.locator(`[data-date="${date}"]`);
const priceNumber = text => Number(text.replace(/\D/g, ''));
async function selectFixture(page, item) {
  await page.locator('.calendar-day:enabled').first().waitFor();
  await dateButton(page, item.arrival).click();
  if (item.departure === '2027-01-01' && !(await dateButton(page, item.departure).count())) {
    await page.locator('[data-month-next]').click();
  }
  await dateButton(page, item.departure).click();
  await page.locator('[data-guests]').selectOption('15');
  await page.waitForFunction(total => Number(document.querySelector('[data-price]').textContent.replace(/\D/g, '')) === total, item.total);
}

async function calendarCases(page) {
  for (const item of fixtureCases) {
    await page.locator('.hero-cta').click();
    await selectFixture(page, item);
    const confirm = page.locator('[data-book-confirm]');
    if (item.mode === 'waitlist') assert.match(await confirm.textContent(), /лист ожидания/i);
    if (item === fixtureCases[0]) assert.notEqual(await dateButton(page, '2026-12-31').getAttribute('data-occupied-after-departure'), null);
    if (item === fixtureCases[1]) assert.notEqual(await dateButton(page, '2026-12-28').getAttribute('data-occupied-in-range'), null);
    if (item !== fixtureCases[0]) {
      const daily = page.locator('[data-book-dates] [data-price-breakdown] details');
      await daily.locator('summary').click();
      assert.equal(await daily.locator('dd').count(), 2);
      const dailyTotal = text => text.split('+').reduce((total, value) => total + priceNumber(value), 0);
      assert.equal(dailyTotal(await daily.locator('dd').first().innerText()), 36000);
      assert.equal(dailyTotal(await daily.locator('dd').last().innerText()), item === fixtureCases[1] ? 36000 : 23000);
      await daily.locator('summary').click();
    }
    await confirm.click();
    const form = page.frameLocator('[data-booking-frame] iframe').locator('#booking');
    await form.waitFor();
    const summary = await form.locator('[data-booking-summary]').innerText();
    assert.match(summary, new RegExp(Number(item.arrival.slice(-2)) + ' '));
    assert.equal(priceNumber(await form.locator('[data-form-total]').innerText()), item.total);
    await form.locator('.booking-form-prices > summary').click();
    const detail = form.locator('[data-price-breakdown]');
    assert.match(await detail.innerText(), /3.*1\s?000/);
    assert.ok((await detail.innerText()).replace(/\D/g, '').includes(String(item.total)));
    await form.locator('.booking-form-prices > summary').click();
    if (item.mode === 'waitlist') assert.match(await form.locator('[type=submit]').innerText(), /лист ожидания/i);
    if (item === fixtureCases[0]) {
      const classic = new URL(await page.frameLocator('[data-booking-frame] iframe').locator('[data-classic-booking]').getAttribute('href'), base);
      assert.equal(classic.searchParams.get('ref'), 'QATEST');
      assert.equal(classic.searchParams.get('utm_source'), 'signature-qa');
      const fallback = await page.context().newPage();
      try {
        await fallback.goto(classic.href);
        await fallback.waitForFunction(arrival => document.querySelector('#booking input[type=date]')?.value === arrival, item.arrival);
        const dates = fallback.locator('#booking input[type=date]');
        assert.equal(await dates.first().inputValue(), item.arrival);
        assert.equal(await dates.last().inputValue(), item.departure);
        assert.equal(await fallback.locator('#booking input[type=number]').inputValue(), '15');
      } finally {
        await fallback.close();
      }
    }
    const field = form.locator('[name=name]');
    await field.click();
    assert.equal(await field.evaluate(node => node === document.activeElement), true);
    await page.locator('[data-booking-back]').click();
    await page.locator('[data-book-close]').click();
    await page.locator('#booking-dialog').waitFor({ state: 'hidden' });
    await page.reload();
    await page.locator('[data-gallery-tabs]:not([hidden])').waitFor();
  }
}

function recordMetrics() {
  const metrics = { lcp: null, cls: 0, long: [], events: [] };
  window.qaSignatureMetrics = metrics;
  const observe = (type, callback, options = {}) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
    new PerformanceObserver(list => list.getEntries().forEach(callback)).observe({ type, buffered: true, ...options });
  };
  observe('largest-contentful-paint', entry => {
    metrics.lcp = { ms: entry.startTime, tag: entry.element?.tagName, url: entry.url || null };
  });
  let clusterStart = 0;
  let lastShift = 0;
  let clusterScore = 0;
  observe('layout-shift', entry => {
    if (entry.hadRecentInput) return;
    if (entry.startTime - lastShift > 1000 || entry.startTime - clusterStart > 5000) {
      clusterStart = entry.startTime;
      clusterScore = 0;
    }
    lastShift = entry.startTime;
    clusterScore += entry.value;
    metrics.cls = Math.max(metrics.cls, clusterScore);
  });
  observe('longtask', entry => metrics.long.push(entry.duration));
  observe('event', entry => metrics.events.push(entry.duration), { durationThreshold: 16 });
  document.addEventListener('click', event => {
    if (!event.target.closest('.hero-cta')) return;
    const dialog = document.querySelector('#booking-dialog');
    const started = performance.now();
    const observer = new MutationObserver(() => {
      if (!dialog.open) return;
      observer.disconnect();
      requestAnimationFrame(() => { metrics.bookingClickToOpen = performance.now() - started; });
    });
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  }, true);
}

async function performance(browser) {
  assert.equal(engine, 'chromium', 'Performance uses Chromium CDP for repeatable network settings');
  const runs = [];
  for (let sample = 1; sample <= 3; sample++) {
    const context = await browser.newContext(phone);
    try {
      await login(context.request);
      await context.addInitScript(recordMetrics);
      const page = await context.newPage();
      const session = await context.newCDPSession(page);
      await session.send('Network.enable');
      await session.send('Network.setBlockedURLs', { urls: ['https://*/*', 'http://mc.yandex.ru/*'] });
      await session.send('Network.emulateNetworkConditions', {
        offline: false, latency: 40, downloadThroughput: 2_500_000, uploadThroughput: 1_000_000, connectionType: 'wifi',
      });
      for (const cache of ['cold', 'warm']) {
        if (cache === 'warm') await page.goto('about:blank');
        await ready(page, route, false);
        await page.waitForTimeout(1500);
        const metrics = await page.evaluate(() => {
          const navigation = performance.getEntriesByType('navigation')[0];
          const resources = performance.getEntriesByType('resource');
          const sum = (items, field) => items.reduce((total, entry) => total + entry[field], 0);
          return { ...window.qaSignatureMetrics, ttfb: navigation.responseStart, resources: resources.length,
            serverTiming: Object.fromEntries(navigation.serverTiming.map(metric => [metric.name, metric.duration])),
            transferred: sum([navigation, ...resources], 'transferSize'), encoded: sum([navigation, ...resources], 'encodedBodySize') };
        });
        await page.locator('.hero-cta').click();
        await page.locator('#booking-dialog[open]').waitFor();
        await page.waitForTimeout(150);
        const interaction = await page.evaluate(() => ({
          events: window.qaSignatureMetrics.events,
          bookingClickToOpen: window.qaSignatureMetrics.bookingClickToOpen ?? null,
        }));
        runs.push({ sample, cache, ...metrics, ...interaction });
      }
    } finally {
      await context.close();
    }
  }
  const result = { browser: browser.version(), width: 390, height: 664, latencyMs: 40, downloadMbps: 20, uploadMbps: 8, results: runs };
  await saveReport('performance', result);
  console.log(JSON.stringify(result, null, 2));
}

const slug = name => name.toLowerCase().replaceAll(' ', '-');
async function capture(browser) {
  const options = { ...phone, viewport: { width: 390, height: 844 } };
  if (!baseSnapshot) assert.equal(process.env.OFF_QA_ALLOW_FIXTURE_WRITES, '1', 'Capture saves drafts on the isolated fixture');
  const variants = baseSnapshot ? ['Before'] : process.env.OFF_QA_PRESETS?.split(',') ||
    ['OFF SIGNATURE', 'LIGHT', 'DYNAMIC', 'CINEMATIC', 'STATIC', 'CUSTOM', 'SMOOTH', 'OFF EXPERIENCE'];
  const studio = await request.newContext();
  await login(studio);
  const initialDraft = baseSnapshot ? null : (await readStudio(studio)).draft;
  const config = baseSnapshot ? null : await import('../public/off-experience/js/config.js');
  if (config) assert.ok(variants.every(preset => config.PRESETS.includes(preset)), 'Unknown capture preset');
  for (const preset of variants) {
    const capturePath = baseSnapshot ? route : route + '&studio=1';
    if (!baseSnapshot) {
      const state = await readStudio(studio);
      const settings = preset === 'CUSTOM'
        ? config.normalize({ ...config.DEFAULTS, preset, global: { ...config.DEFAULTS.global, intensity: 61 } })
        : config.applyPreset(config.DEFAULTS, preset);
      const saved = await writeStudio(studio, { action: 'save', revision: state.revision, settings });
      assert.equal(saved.draft.preset, preset);
    }
    const viewport = options.viewport;
    const context = await browserContext(browser, { ...options, recordVideo: { dir: output, size: viewport } });
    const page = await context.newPage();
    const video = page.video();
    const name = slug(preset);
    try {
      await ready(page, capturePath);
      if (!baseSnapshot) assert.equal(await page.locator('[data-motion-settings]').evaluate(node => JSON.parse(node.textContent).preset), preset);
      await page.waitForTimeout(1250);
      await page.screenshot({ path: path.join(output, `${name}-hero-390.png`) });
      const scrollEnd = await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
      await page.evaluate(async () => {
        const end = document.scrollingElement.scrollHeight - innerHeight;
        const settings = [{ from: 0, to: end, ms: 14500 }, { from: end, to: 0, ms: 6500 }];
        for (const leg of settings) {
          await new Promise(resolve => {
            const started = performance.now();
            const progress = now => {
              const fraction = Math.min(1, (now - started) / leg.ms);
              const ease = fraction * fraction * (3 - 2 * fraction);
              window.scrollTo({ top: leg.from + (leg.to - leg.from) * ease, behavior: 'instant' });
              if (fraction < 1) requestAnimationFrame(progress); else resolve();
            };
            requestAnimationFrame(progress);
          });
          await new Promise(resolve => setTimeout(resolve, 300));
        }
      });
      assert.ok(scrollEnd > 2000);
      await page.locator('[data-gallery-main]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(320);
      await page.locator('[data-gallery-main]').click();
      await page.locator('#gallery-dialog[open] img').first().waitFor();
      await page.waitForTimeout(480);
      await page.screenshot({ path: path.join(output, `${name}-gallery-390.png`) });
      await page.goBack();
      await page.locator('#gallery-dialog').waitFor({ state: 'hidden' });
      if (baseSnapshot || preset === 'OFF SIGNATURE') {
        await page.locator('.hero-cta').click();
        const booking = page.locator('#booking-dialog[open]');
        await booking.waitFor();
        if (!baseSnapshot) await selectFixture(page, fixtureCases[1]);
        await page.screenshot({ path: path.join(output, `${name}-calendar-390.png`) });
      }
    } finally {
      await context.close();
      if (video) {
        await video.saveAs(path.join(output, `${name}-full-scroll.webm`));
        await video.delete();
      }
    }
    if (baseSnapshot || preset === 'OFF SIGNATURE') {
      const desktop = await browserContext(browser, { viewport: { width: 1440, height: 900 } });
      try {
        const large = await desktop.newPage();
        await ready(large, capturePath);
        await large.waitForTimeout(1250);
        await large.screenshot({ path: path.join(output, `${name}-hero-1440.png`) });
        await large.locator('#fireplace').scrollIntoViewIfNeeded();
        await large.waitForTimeout(900);
        await large.screenshot({ path: path.join(output, `${name}-fireplace-1440.png`) });
      } finally {
        await desktop.close();
      }
    }
    console.log('Captured', preset);
  }
  if (!baseSnapshot) {
    const state = await readStudio(studio);
    await writeStudio(studio, { action: 'save', revision: state.revision, settings: initialDraft || state.published });
  }
  await studio.dispose();
}

if (command === 'api') {
  await apiSuite();
} else {
  const browser = await target.launch(engine === 'chromium' ? {
    executablePath: process.env.OFF_QA_CHROMIUM || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  } : { executablePath: process.env.OFF_QA_WEBKIT || undefined });
  try {
    if (command === 'smoke') await smoke(browser);
    else if (command === 'perf') await performance(browser);
    else if (command === 'capture') await capture(browser);
    else throw new Error(`Unknown QA command ${command}`);
  } finally {
    await browser.close();
  }
}
