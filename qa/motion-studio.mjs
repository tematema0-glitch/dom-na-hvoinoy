import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const base = new URL(process.env.OFF_QA_URL || 'http://127.0.0.1:3000');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Use the local owner fixture');
const { chromium, webkit } = await import(process.env.OFF_QA_PLAYWRIGHT || 'playwright');
const browserName = process.env.OFF_QA_ENGINE === 'webkit' ? 'webkit' : 'chromium';
const browser = await (browserName === 'webkit' ? webkit : chromium).launch(browserName === 'webkit' ? {
  executablePath: process.env.OFF_QA_WEBKIT || undefined,
} : {
  executablePath: process.env.OFF_QA_CHROMIUM || undefined,
  args: ['--no-sandbox'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const host = base.origin;
  await context.route('**/*', route => new URL(route.request().url()).origin === host ? route.continue() : route.abort());
  const login = await context.request.post(new URL('/api/admin/login', base).href, { data: {
    phone: process.env.OFF_QA_OWNER_PHONE, password: process.env.OFF_QA_OWNER_PASSWORD,
  } });
  assert.equal(login.status(), 200, await login.text());

  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.goto(new URL('/?view=admin', base).href);
  const studio = page.locator('#owner-motion-studio');
  await studio.getByText('Motion Studio', { exact: true }).click();
  await studio.getByText('Предпросмотр готов').waitFor();
  const frame = page.frameLocator('[data-studio-preview]');
  await frame.locator('.hero-title').waitFor();
  const preview = page.frames().find(candidate => new URL(candidate.url()).searchParams.get('studio') === '1');
  assert.ok(preview);
  assert.equal(await frame.locator('html').evaluate(() => innerWidth), 390);
  await studio.getByRole('button', { name: 'Компьютер', exact: true }).click();
  assert.equal(await frame.locator('html').evaluate(() => innerWidth), 1280);
  await studio.getByRole('button', { name: 'Телефон', exact: true }).click();
  const presets = studio.getByLabel('Пресет', { exact: true });
  await presets.selectOption('DYNAMIC');
  const sections = studio.getByLabel('Секция', { exact: true });
  await sections.selectOption('fireplace');
  await studio.getByLabel('Показать пороги').check();
  await frame.getByText(/Вход 1/).waitFor({ state: 'attached' });
  const initial = await frame.locator('html').evaluate(() => scrollY);
  assert.ok(initial > 1000);
  await studio.getByRole('button', { name: '◀ Назад' }).click();
  await preview.waitForFunction(initialScroll => scrollY < initialScroll - 2, initial, { polling: 100 });
  await studio.getByRole('button', { name: 'Пауза' }).click();
  await studio.getByRole('button', { name: 'Заставка' }).click();
  await preview.waitForFunction(() => scrollY === 0, undefined, { polling: 100 });
  await sections.selectOption('bedrooms');
  const phase = studio.getByLabel('Второй кадр — начало фазы, %');
  await phase.fill('45');
  await phase.blur();
  assert.equal(await presets.inputValue(), 'CUSTOM');

  if (process.env.OFF_QA_ARTIFACTS) {
    await mkdir(process.env.OFF_QA_ARTIFACTS, { recursive: true });
    await frame.locator('[data-brand-intro]').waitFor({ state: 'hidden' });
    await frame.locator('#bedrooms h2').scrollIntoViewIfNeeded();
    await studio.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo({ top: document.querySelector('#owner-motion-studio').getBoundingClientRect().top + scrollY - 12, behavior: 'instant' }));
    await page.screenshot({path:join(process.env.OFF_QA_ARTIFACTS, `studio-${browserName}.png`)});
  }

  await studio.getByRole('button', { name: 'Фотографии', exact: true }).click();
  await studio.getByLabel('Фотография', { exact: true }).selectOption('bedroom-two');
  await studio.getByRole('button', { name: 'Показать кадр', exact: true }).click();
  await studio.getByRole('button', { name: 'Глобальные', exact: true }).click();
  await studio.getByLabel(/Наследуется · Прямая скорость/).click();
  await studio.getByLabel(/Переопределение · Прямая скорость/).click();
  const exportedFile = page.waitForEvent('download');
  await studio.getByRole('button', { name: 'Экспорт JSON', exact: true }).click();
  const exported = JSON.parse(await readFile(await (await exportedFile).path(), 'utf8'));
  assert.equal(exported.schemaVersion, 2);
  assert.equal(exported.sections.bedrooms.phases.secondary.start, 45);
  exported.global.reverseTiming = true;
  exported.global.reverseDelay = 120;
  await studio.locator('input[type=file]').setInputFiles({
    name: 'motion-fixture.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
  });
  await studio.getByText('Настройки из файла открыты в редакторе.').waitFor();
  assert.equal(await studio.getByLabel('Задержка назад, мс', { exact: true }).inputValue(), '120');
  await studio.getByText('История публикаций', { exact: true }).click();
  const expiredContext = await browser.newContext();
  const privateView = await expiredContext.request.get(new URL('/?view=off-experience&studio=1', base).href);
  assert.equal(privateView.status(), 401);
  assert.match(privateView.headers()['cache-control'], /no-store/);
  assert.match(privateView.headers()['x-robots-tag'], /noindex/);
  assert.doesNotMatch(await privateView.text(), /data-motion-settings/);
  assert.deepEqual(failures, []);
  console.log(`Motion Studio passed on ${browserName}`);
} finally {
  await browser.close();
}
