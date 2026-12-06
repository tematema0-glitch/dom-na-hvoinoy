// Run against an isolated server with a future calendar block.
// Set OFF_QA_URL, OFF_QA_PHONE and OFF_QA_PASSWORD for the fixture server.
// Usage: node qa/off-experience.mjs chromium|webkit
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const { chromium, webkit, devices } = await import(process.env.OFF_QA_PLAYWRIGHT || 'playwright');
const base = new URL(process.env.OFF_QA_URL || 'http://127.0.0.1:3105');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'QA requires an isolated local server');
const mode = process.argv[2] || 'chromium';
const browser = mode === 'webkit'
  ? await webkit.launch({ executablePath: process.env.OFF_QA_WEBKIT })
  : await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const artifacts = process.env.OFF_QA_OUTPUT;
if (artifacts) await mkdir(artifacts, { recursive: true });
const route = '/?view=off-experience&ref=QATEST&utm_source=stabilization';
const iphone = { ...devices['iPhone 13'], deviceScaleFactor: 1 };
const errors = [];
let submissionAttempts = 0;
const fixtureNow = new Date('2026-12-06T12:00:00Z');

const shot = async (page, name) => {
  if (artifacts) await page.screenshot({ path: artifacts + '/' + mode + '-' + name + '.png' });
};
const log = message => console.log(mode, message);
const moduleReady = page => page.locator('[data-gallery-tabs]:not([hidden])').waitFor();
const close = async (page, selector, dialog) => {
  await page.locator(selector).tap();
  await page.locator(dialog).waitFor({ state: 'hidden' });
};
const scrollTo = (page, top) => page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), top);

async function context(options = {}, requestHandler) {
  const ctx = await browser.newContext({ ...iphone, ...options });
  if (process.env.OFF_QA_PHONE) {
    const login = await ctx.request.post(new URL('/api/admin/login', base).href, { data: {
      phone: process.env.OFF_QA_PHONE, password: process.env.OFF_QA_PASSWORD,
    } });
    assert.equal(login.status(), 200, await login.text());
  }
  await ctx.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== base.origin) return route.fulfill({ status: 204 });
    if (req.method() === 'POST' && url.pathname === '/api/bookings') {
      submissionAttempts++;
      return route.abort();
    }
    return requestHandler ? requestHandler(route, url) : route.continue();
  });
  return ctx;
}

async function createPage(ctx) {
  const page = await ctx.newPage();
  await page.clock.setFixedTime(fixtureNow);
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  return page;
}

async function showMonth(page, date) {
  const matches = page.locator(`[data-date="${date}"]`);
  for (let month = 0; month < 13 && !(await matches.count()); month++) {
    await page.locator('[data-month-next]').tap();
  }
  await matches.waitFor();
}

async function swipe(ctx, page, selector) {
  const viewer = page.locator(selector);
  if (mode === 'chromium') {
    const cdp = await ctx.newCDPSession(page);
    const bounds = await viewer.boundingBox();
    const viewport = page.viewportSize();
    const y = Math.round((Math.max(0, bounds.y) + Math.min(viewport.height, bounds.y + bounds.height)) / 2);
    const start = Math.round(Math.min(viewport.width - 12, bounds.x + bounds.width * .8));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start, y }] });
    for (let step = 1; step <= 6; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start - step * 26, y }] });
      await page.waitForTimeout(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    // Playwright WebKit exposes native taps, but no native swipe API.
    // Dispatch the browser's TouchEvent sequence through the visible swipe target.
    await viewer.evaluate(node => {
      for (const [type, clientX] of [['touchstart', 280], ['touchend', 70]]) {
        const touch = { identifier: 5, target: node, clientX, clientY: 160 };
        const event = new Event(type, { bubbles: true });
        Object.defineProperties(event, {
          changedTouches: { value: [touch] },
          touches: { value: type === 'touchstart' ? [touch] : [] },
        });
        node.dispatchEvent(event);
      }
    });
  }
}

try {
  const ctx = await context();
  const page = await createPage(ctx);
  const availability = await ctx.request.get(new URL('/api/availability', base).href);
  const { ranges } = await availability.json();
  const fixture = ranges.find(item => item.arrival === '2026-12-28') || ranges.at(-1);
  assert.ok(fixture, 'Seed the isolated calendar block for this test');
  await page.goto(new URL(route, base).href);
  await moduleReady(page);
  if (artifacts) {
    await shot(page, 'hero-intro');
    await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.hero-cta')).opacity) > .99 &&
      !document.querySelector('.hero-photo-plate'));
    await shot(page, 'hero');
  }
  assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex, nofollow');

  const menu = page.locator('[data-menu]');
  await menu.tap();
  await page.locator('#mobile-menu[open]').waitFor();
  await shot(page, 'menu');
  const menuTop = await page.evaluate(() => scrollY);
  if (mode === 'chromium') await page.mouse.wheel(0, 530);
  assert.equal(await page.evaluate(() => scrollY), menuTop);
  await close(page, '[data-menu-close]', '#mobile-menu');
  for (let repeat = 0; repeat < 10; repeat++) {
    await menu.tap();
    await page.locator('#mobile-menu[open]').waitFor();
    await close(page, '[data-menu-close]', '#mobile-menu');
  }
  await menu.tap();
  await page.locator('#mobile-menu a[href="#about"]').tap();
  await page.waitForFunction(() => Math.abs(document.getElementById('about').getBoundingClientRect().top) < 4);
  assert.equal(await page.locator('#mobile-menu').isVisible(), false);
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');

  await page.locator('.hero-cta').tap();
  await page.locator('#booking-dialog[open]').waitFor();
  await close(page, '[data-book-close]', '#booking-dialog');
  for (const link of ['.booking-copy [data-book]', ':is(.footer-bar, .footer-information) [data-book]']) {
    await page.locator(link).tap();
    await page.locator('#booking-dialog[open]').waitFor();
    await close(page, '[data-book-close]', '#booking-dialog');
  }
  await scrollTo(page, 0);
  await menu.tap();
  await page.locator('#mobile-menu [data-book]').tap();
  const cal = page.locator('#booking-dialog[open]');
  await cal.waitFor();
  assert.equal(await page.locator('#mobile-menu').isVisible(), false);
  await showMonth(page, fixture.arrival);
  const occupied = page.locator('[data-date="' + fixture.arrival + '"][data-occupied]');
  await occupied.waitFor();
  assert.ok(await page.locator('.calendar-day:enabled:not([data-occupied])').count());
  await page.waitForFunction(() => document.querySelector('[data-calendar]').getAttribute('aria-busy') === 'false');
  const iframe = page.locator('[data-booking-frame] iframe');
  assert.equal(new URL(await iframe.getAttribute('src')).searchParams.get('ref'), 'QATEST');
  assert.equal(new URL(await iframe.getAttribute('src')).searchParams.get('utm_source'), 'stabilization');
  const select = async () => {
    await page.locator('[data-date="' + fixture.arrival + '"]').tap();
    await showMonth(page, fixture.departure);
    await page.locator('[data-date="' + fixture.departure + '"]').tap();
  };
  await select();
  assert.match(await page.locator('[data-calendar-status]').textContent(), /занятые даты/);
  await page.waitForFunction(() => !document.querySelector('[data-book-confirm]').disabled);
  const quote = await page.locator('[data-price]').textContent();
  assert.match(quote, /₽/);
  await page.locator('[data-guests]').selectOption('14');
  await page.waitForFunction(quote => {
    const value = document.querySelector('[data-price]').textContent;
    return value.includes('₽') && value !== quote;
  }, quote);
  await shot(page, 'calendar');
  await page.locator('[data-book-confirm]').tap();
  const form = page.frameLocator('[data-booking-frame] iframe');
  const formatDay = date => new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
  assert.equal(await form.locator('[data-booking-summary]').textContent(),
    `${formatDay(fixture.arrival)} · 16:00 → ${formatDay(fixture.departure)} · 12:00`);
  assert.match(await form.locator('[data-booking-mode]').textContent(), /Лист ожидания/);
  assert.match(await form.locator('#booking [data-price-breakdown]').textContent(), /2 × 1.000 ₽/u);
  assert.equal((await form.locator('#booking [data-total] dd').textContent()).trim(),
    (await page.locator('[data-price]').textContent()).trim());
  assert.equal(await form.locator('[name=code]').inputValue(), 'QATEST');
  const classicFromFrame = new URL(await form.locator('[data-classic-booking]').getAttribute('href'), base);
  assert.equal(classicFromFrame.searchParams.get('arrival'), fixture.arrival);
  assert.equal(classicFromFrame.searchParams.get('departure'), fixture.departure);
  assert.equal(classicFromFrame.searchParams.get('guests'), '14');
  assert.equal(classicFromFrame.searchParams.get('ref'), 'QATEST');
  assert.equal(classicFromFrame.searchParams.get('utm_source'), 'stabilization');
  const firstName = form.locator('#booking input[autocomplete="given-name"]');
  await firstName.tap();
  assert.equal(await firstName.evaluate(node => document.activeElement === node), true);
  const submit = form.getByRole('button', { name: 'Встать в лист ожидания' });
  await submit.scrollIntoViewIfNeeded();
  assert.equal(await submit.isVisible(), true);
  await shot(page, 'booking-form');
  await page.locator('[data-booking-back]').tap();
  await page.locator('[data-book-dates]').waitFor();
  assert.equal(await page.locator('[data-date="' + fixture.arrival + '"]').getAttribute('aria-pressed'), 'true');
  await close(page, '[data-book-close]', '#booking-dialog');
  log('clean cache, 11 menu cycles, section link, all mobile booking links, database occupancy, waitlist, real price, transfer, focus/scroll and return OK');

  const triggers = page.locator('main [data-gallery-open], footer [data-gallery-open]');
  const triggerCount = await triggers.count();
  assert.ok(triggerCount >= 14);
  for (let index = 0; index < triggerCount; index++) {
    await triggers.nth(index).scrollIntoViewIfNeeded();
    await page.evaluate(() => document.addEventListener('click', () => {
      window.qaGalleryClickY = scrollY;
    }, { capture: true, once: true }));
    await triggers.nth(index).tap();
    const top = await page.evaluate(() => window.qaGalleryClickY);
    await page.locator('#gallery-dialog[open] .lightbox-image img:not([aria-hidden])').waitFor();
    await close(page, '[data-lightbox-close]', '#gallery-dialog');
    await page.waitForFunction(top => !history.state?.offGallery && Math.abs(scrollY - top) < 4, top);
    const restored = await page.evaluate(() => scrollY);
    assert.ok(Math.abs(restored - top) < 4, 'gallery scroll restore for trigger ' + index + ': ' + top + ' → ' + restored);
    assert.equal(new URL(page.url()).pathname, '/');
  }
  await page.locator('[data-gallery-main]').tap();
  const frame = page.locator('#gallery-dialog .lightbox-image img:not([aria-hidden])');
  await frame.waitFor();
  await page.waitForFunction(() => !document.querySelector('.flip-image'));
  const count = await page.locator('[data-lightbox-count]').textContent();
  await swipe(ctx, page, '[data-lightbox-layers]');
  await page.waitForFunction(count => document.querySelector('[data-lightbox-count]').textContent !== count, count);
  await shot(page, 'gallery');
  await page.goBack();
  await page.locator('#gallery-dialog').waitFor({ state: 'hidden' });
  assert.equal(new URL(page.url()).pathname, '/');
  const allPhotos = new Set();
  await page.locator('[data-gallery-main]').tap();
  for (let index = 0; index < 14; index++) {
    await page.waitForFunction(index => Number(document.querySelector('[data-lightbox-count]').textContent.split('/')[0]) === index + 1 &&
      document.querySelector('[data-lightbox-layers] img')?.naturalWidth > 0, index);
    allPhotos.add(await page.locator('[data-lightbox-caption]').textContent());
    if (index !== 13) await page.locator('[data-lightbox-next]').tap();
  }
  assert.equal(allPhotos.size, 14);
  await close(page, '[data-lightbox-close]', '#gallery-dialog');
  log(triggerCount + ' gallery triggers, all 14 photographs, swipe, browser Back and restored scroll OK');

  const position = await page.locator('.fireside-media').evaluate(node => {
    node.querySelector('img').loading = 'eager';
    const rect = node.getBoundingClientRect();
    return { top: rect.top + scrollY, height: rect.height, viewport: innerHeight };
  });
  const effect = '.fireside-media .media-reveal';
  const progress = () => page.locator(effect).evaluate(node => {
    const filter = getComputedStyle(node).filter;
    return { filter, saturation: Number(filter.match(/saturate\(([\d.]+)\)/)?.[1] ?? 1) };
  });
  const fullyVisible = position.top + position.height / 2 - position.viewport / 2;
  const halfVisible = position.top + position.height / 2 - position.viewport;
  await scrollTo(page, fullyVisible);
  await page.waitForTimeout(650);
  const revealed = await progress();
  await scrollTo(page, halfVisible);
  await page.waitForTimeout(650);
  const reversed = await progress();
  assert.ok(reversed.saturation < revealed.saturation - .08, JSON.stringify({ revealed, reversed }));
  log(`fireplace at half visibility on reverse: ${reversed.filter}; settled: ${revealed.filter}`);
  await shot(page, 'motion-midway');
  await scrollTo(page, fullyVisible);
  await page.waitForTimeout(650);
  assert.ok((await progress()).saturation > reversed.saturation + .08);
  await scrollTo(page, 100000);
  await page.waitForTimeout(400);
  assert.ok(await page.locator('.footer-photo img').evaluate(node => node.naturalWidth > 0));
  for (let step = 0; step < 9; step++) {
    await scrollTo(page, step % 2 ? 0 : 100000);
    await page.waitForTimeout(38);
  }
  assert.ok(await page.evaluate(() => document.getAnimations().length < 65));
  log('element-local start, intermediate filter and progress, mid-effect reversal, replay, fast jump, bounded active animations OK');
  await ctx.close();

  const variants = [
    { name: 'degraded APIs', prepare: ctx => ctx.addInitScript(() => {
      window.ResizeObserver = undefined;
      window.IntersectionObserver = undefined;
      HTMLDialogElement.prototype.showModal = undefined;
      Element.prototype.animate = undefined;
      Element.prototype.getAnimations = undefined;
      HTMLImageElement.prototype.decode = undefined;
    }) },
    { name: 'exception during closing', prepare: ctx => ctx.addInitScript(() => {
      HTMLDialogElement.prototype.getAnimations = () => { throw new Error('Injected close failure'); };
    }) },
    { name: 'failed motion import', handler: (route, url) =>
      url.pathname.endsWith('/motion.js') ? route.fulfill({ status: 500, body: '' }) : route.continue() },
    { name: 'slow loads', handler: async (route, url) => {
      if (url.pathname === '/api/availability' || url.searchParams.get('view') === 'booking' || url.pathname.endsWith('facade-1280.webp')) {
        await new Promise(resolve => setTimeout(resolve, 650));
      }
      return route.continue();
    } },
  ];
  for (const { name, handler, prepare } of variants) {
    const env = await context({}, handler);
    if (prepare) await prepare(env);
    const p = await createPage(env);
    await p.goto(new URL(route, base).href, { waitUntil: 'domcontentloaded' });
    await p.locator('[data-menu]').tap();
    await p.locator('#mobile-menu[open]').waitFor();
    await close(p, '[data-menu-close]', '#mobile-menu');
    await p.locator('.hero-cta').tap();
    await p.locator('#booking-dialog[open]').waitFor();
    await p.waitForFunction(() => document.querySelector('.calendar-day:enabled'));
    await close(p, '[data-book-close]', '#booking-dialog');
    await moduleReady(p);
    await p.locator('[data-gallery-main]').tap();
    await p.locator('#gallery-dialog img').first().waitFor();
    await close(p, '[data-lightbox-close]', '#gallery-dialog');
    log(name + ': isolated menu, gallery and booking OK');
    await env.close();
  }

  let failAvailability = true;
  let failFrame = true;
  const unavailable = await context({}, (r, url) => {
    if ((failAvailability && url.pathname === '/api/availability') ||
        (failFrame && url.searchParams.get('view') === 'booking')) return r.fulfill({ status: 503, body: '{}' });
    return r.continue();
  });
  const bad = await createPage(unavailable);
  await bad.goto(new URL(route, base).href);
  await bad.locator('.hero-cta').tap();
  await bad.locator('[data-booking-fallback]').waitFor();
  assert.equal(await bad.locator('.calendar-day:enabled').count(), 0);
  assert.match(await bad.locator('[data-booking-error]').textContent(), /занятость/);
  const fallback = bad.locator('[data-booking-fallback] a');
  const fallbackUrl = new URL(await fallback.getAttribute('href'), base);
  assert.equal(fallbackUrl.searchParams.get('ref'), 'QATEST');
  assert.equal(fallbackUrl.searchParams.get('utm_source'), 'stabilization');
  assert.equal(fallbackUrl.searchParams.get('view'), 'classic');
  assert.equal(fallbackUrl.hash, '#booking');
  await shot(bad, 'availability-failure');
  failAvailability = false;
  await bad.locator('[data-booking-retry]').tap();
  await bad.waitForFunction(() => document.querySelector('.calendar-day:enabled'));
  await bad.locator('[data-booking-fallback]').waitFor({ timeout: 16000 });
  assert.match(await bad.locator('[data-booking-error]').textContent(), /Форма/);
  failFrame = false;
  await bad.locator('[data-booking-retry]').tap();
  await showMonth(bad, fixture.arrival);
  await bad.locator('[data-date="' + fixture.arrival + '"]').tap();
  await showMonth(bad, fixture.departure);
  await bad.locator('[data-date="' + fixture.departure + '"]').tap();
  await bad.waitForFunction(() => !document.querySelector('[data-book-confirm]').disabled);
  await unavailable.close();
  log('HTTP failures, unavailable dates, Classic fallback, availability retry, frame retry and quote recovery OK');

  const noJs = await context({}, (r, url) => url.pathname.endsWith('/site.js') ? r.abort() : r.continue());
  const noJsPage = await noJs.newPage();
  await noJsPage.goto(new URL(route, base).href);
  await noJsPage.locator('.hero-cta').tap();
  await noJsPage.locator('.stay-hero').waitFor();
  assert.equal(new URL(noJsPage.url()).searchParams.get('ref'), 'QATEST');
  assert.equal(new URL(noJsPage.url()).hash, '#booking');
  log('aborted JavaScript entry followed rendered Classic booking link with referral OK');
  await noJs.close();

  for (const width of [375, 414, 440]) {
    const env = await context({ viewport: { width, height: 820 }, reducedMotion: 'reduce' });
    const small = await createPage(env);
    await small.goto(new URL(route, base).href);
    for (let reload = 0; reload < 2; reload++) await small.reload();
    await moduleReady(small);
    assert.equal(await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await small.evaluate(() => document.getAnimations().length), 0);
    await small.locator('[data-menu]').tap();
    await small.setViewportSize({ width, height: 690 });
    await small.setViewportSize({ width: 820, height: width });
    await close(small, '[data-menu-close]', '#mobile-menu');
    await small.setViewportSize({ width, height: 820 });
    await small.locator('.hero-cta').tap();
    await small.locator('#booking-dialog[open]').waitFor();
    await close(small, '[data-book-close]', '#booking-dialog');
    await env.close();
  }
  log('375, 390, 414 and 440 CSS px, reloads, resized viewport, landscape and reduced motion OK');
  assert.equal(submissionAttempts, 0);
  assert.deepEqual(errors, []);
  log('zero booking submissions, zero uncaught JavaScript errors in OFF EXPERIENCE');
} finally {
  await browser.close();
}
