import { DEFAULTS, motionLimits, normalize, validateMotionConfig } from './public/off-experience/js/config.js';
import { readFile } from 'node:fs/promises';

const motionKey = 'visual:off-motion';
const studioKey = 'visual:off-motion-studio';
const settingsKey = 'visual:site-theme';
const offTemplate = new URL('./themes/off-experience/index.html', import.meta.url);
const historyLimit = 20;

export const classicTheme = 'classic';
export const newTheme = 'new';

export async function readTheme(pool) {
  if (!pool) return classicTheme;
  const { rows } = await pool.query('SELECT value FROM settings WHERE key=$1', [settingsKey]);
  return rows[0]?.value === newTheme ? newTheme : classicTheme;
}

const motionDefaults = Object.fromEntries(['intensity', 'speed', 'reverse', 'parallax']
  .map(key => [key, DEFAULTS.global[key]]));

export function validateMotion(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { intensity, speed, reverse, parallax } = value;
  if (!Number.isInteger(intensity) || !Number.isInteger(speed) ||
      intensity < motionLimits.intensity[0] || intensity > motionLimits.intensity[1] ||
      speed < motionLimits.speed[0] || speed > motionLimits.speed[1] ||
      typeof reverse !== 'boolean' || typeof parallax !== 'boolean') return null;
  return { intensity, speed, reverse, parallax };
}

function legacyFields(config) {
  return Object.fromEntries(Object.keys(motionDefaults).map(key => [key, config.global[key]]));
}

function initialMotion(legacy) {
  return normalize(legacy ? { global: legacy } : DEFAULTS);
}

function storedMotion(value, legacy) {
  return validateMotionConfig(value) || initialMotion(validateMotion(legacy));
}

export async function readAppearance(pool) {
  if (!pool) return { theme: classicTheme, motion: initialMotion() };
  const { rows } = await pool.query(
    "SELECT key, CASE WHEN key=$1 THEN value->'published' ELSE value END AS value FROM settings WHERE key IN ($1,$2,$3)",
    [studioKey, settingsKey, motionKey],
  );
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  const theme = values.get(settingsKey) === newTheme ? newTheme : classicTheme;
  return {
    theme,
    motion: theme === newTheme ? storedMotion(values.get(studioKey), values.get(motionKey)) : null,
  };
}

export async function readMotionStudio(pool) {
  const { rows } = pool
    ? await pool.query('SELECT key,value FROM settings WHERE key IN ($1,$2)', [studioKey, motionKey])
    : { rows: [] };
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  const state = values.get(studioKey);
  return {
    published: storedMotion(state?.published, values.get(motionKey)),
    draft: validateMotionConfig(state?.draft),
    revision: state?.revision ?? 0,
    versions: Array.isArray(state?.versions) ? state.versions : [],
  };
}

export async function readMotionPreview(pool, draft) {
  if (draft) {
    const state = await readMotionStudio(pool);
    return state.draft || state.published;
  }
  if (!pool) return initialMotion();
  const { rows } = await pool.query(
    "SELECT key, CASE WHEN key=$1 THEN value->'published' ELSE value END AS value FROM settings WHERE key IN ($1,$2)",
    [studioKey, motionKey],
  );
  const values = new Map(rows.map(({ key, value }) => [key, value]));
  return storedMotion(values.get(studioKey), values.get(motionKey));
}

function publishedVersion(state, settings, message) {
  const date = new Date().toISOString();
  const versions = state.versions.length
    ? state.versions
    : [{ id: 'initial', date, message: 'До первой публикации', settings: state.published }];
  const version = { id: String(state.revision + 1), date, message, settings };
  return { ...state, published: settings, versions: [version, ...versions].slice(0, historyLimit) };
}

async function writeStudio(pool, previousRevision, state) {
  if (!pool) throw new Error('Database is unavailable');
  const next = { ...state, revision: previousRevision + 1 };
  const result = await pool.query(
    `INSERT INTO settings (key,value)
      SELECT $1,$2::jsonb WHERE $3::bigint=0 OR EXISTS (SELECT 1 FROM settings WHERE key=$1)
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()
      WHERE COALESCE((settings.value->>'revision')::bigint,0)=$3::bigint`,
    [studioKey, JSON.stringify(next), previousRevision],
  );
  return result.rowCount ? next : null;
}

function validWrite(req) {
  const origin = req.get('Origin');
  return req.get('X-Requested-With') === 'XMLHttpRequest' && req.is('application/json') &&
    (!origin || sameHost(origin, req.get('Host')));
}

export function registerAppearanceRoutes(app, pool, requireAdmin) {
  const route = '/api/admin/site-appearance';

  app.get(route, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireAdmin(req, res)) return;
    try {
      res.json({ theme: await readTheme(pool) });
    } catch (error) {
      console.error('Site appearance read failed', error.code || error.name);
      res.status(503).json({ error: 'Не удалось прочитать оформление сайта.' });
    }
  });

  app.put(route, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireAdmin(req, res)) return;
    if (!validWrite(req)) {
      return res.status(403).json({ error: 'Недопустимый источник запроса.' });
    }
    const theme = req.body?.theme;
    if (theme !== classicTheme && theme !== newTheme) {
      return res.status(400).json({ error: 'Выберите классическое или новое оформление.' });
    }
    try {
      await pool.query(
        'INSERT INTO settings (key,value) VALUES ($1,$2::jsonb) ' +
        'ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',
        [settingsKey, JSON.stringify(theme)],
      );
      res.json({ theme });
    } catch (error) {
      console.error('Site appearance save failed', error.code || error.name);
      res.status(503).json({ error: 'Не удалось сохранить оформление сайта.' });
    }
  });

  app.get(route + '/motion', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireAdmin(req, res)) return;
    try {
      res.json({ motion: legacyFields(await readMotionPreview(pool)), defaults: motionDefaults, limits: motionLimits });
    } catch (error) {
      console.error('Motion settings read failed', error.code || error.name);
      res.status(503).json({ error: 'Не удалось прочитать настройки движения.' });
    }
  });

  app.put(route + '/motion', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireAdmin(req, res)) return;
    if (!validWrite(req)) return res.status(403).json({ error: 'Недопустимый источник запроса.' });
    const motion = req.body?.reset === true ? motionDefaults : validateMotion(req.body?.motion);
    if (!motion) return res.status(400).json({ error: 'Проверьте диапазоны настроек движения.' });
    try {
      const state = await readMotionStudio(pool);
      const settings = normalize({ ...state.published, global: { ...state.published.global, ...motion } });
      const updated = await writeStudio(pool, state.revision, publishedVersion(state, settings, 'Обновление общих параметров'));
      if (!updated) return res.status(409).json({ error: 'Настройки изменились. Обновите страницу.' });
      res.json({ motion, defaults: motionDefaults, limits: motionLimits });
    } catch (error) {
      console.error('Motion settings save failed', error.code || error.name);
      res.status(503).json({ error: 'Не удалось сохранить настройки движения.' });
    }
  });

  app.get(route + '/motion-studio', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireAdmin(req, res)) return;
    try {
      res.json(await readMotionStudio(pool));
    } catch (error) {
      console.error('Motion Studio read failed', error.code || error.name);
      res.status(503).json({ error: 'Не удалось прочитать Motion Studio.' });
    }
  });

  app.put(route + '/motion-studio', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireAdmin(req, res)) return;
    if (!validWrite(req)) return res.status(403).json({ error: 'Недопустимый источник запроса.' });
    const { action, revision, versionId, settings: input } = req.body ?? {};
    if (!['save', 'publish', 'rollback'].includes(action) || !Number.isSafeInteger(revision) || revision < 0) {
      return res.status(400).json({ error: 'Проверьте действие и ревизию Motion Studio.' });
    }
    const settings = validateMotionConfig(input);
    if ((input !== undefined || action === 'save') && !settings) {
      return res.status(400).json({ error: 'Настройки не соответствуют схеме Motion Studio.' });
    }
    try {
      const state = await readMotionStudio(pool);
      const conflict = () => res.status(409).json({ error: 'Настройки изменились в другой вкладке. Загрузите свежую версию.' });
      if (state.revision !== revision) return conflict();
      let next;
      if (action === 'save') {
        next = { ...state, draft: settings };
      } else if (action === 'publish') {
        const published = settings || state.draft;
        if (!published) return res.status(400).json({ error: 'Сохраните черновик перед публикацией.' });
        next = publishedVersion({ ...state, draft: null }, published, 'Публикация');
      } else {
        const version = state.versions.find(item => item.id === versionId);
        const restored = validateMotionConfig(version?.settings);
        if (!restored) return res.status(404).json({ error: 'Версия не найдена.' });
        next = publishedVersion(state, restored, 'Откат к версии ' + version.id);
      }
      const updated = await writeStudio(pool, revision, next);
      if (!updated) return conflict();
      res.json(updated);
    } catch (error) {
      console.error('Motion Studio write failed', error.code || error.name);
      res.status(503).json({ error: 'Не удалось сохранить Motion Studio.' });
    }
  });
}

function sameHost(origin, host) {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function preserveClassicView(req) {
  return ['admin', 'club', 'classic', 'booking'].includes(req.query.view);
}

function classicBookingUrl(requestUrl = '/') {
  const url = new URL(requestUrl, 'https://local.invalid');
  url.searchParams.set('view', 'classic');
  url.searchParams.delete('book');
  return ('/?' + url.searchParams + '#booking').replaceAll('&', '&amp;');
}

export async function renderNewTheme(classicHtml, { requestUrl, motion, preview = false } = {}) {
  const head = classicHtml.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] || '';
  const metadata = (head.match(/<title\b[^>]*>[\s\S]*?<\/title>|<meta\b[^>]*>|<link\b[^>]*\brel="canonical"[^>]*>/gi) || [])
    .filter(tag => !/^<meta\b[^>]*(?:\bcharset=|\bname="(?:viewport|theme-color)")/i.test(tag));
  const structured = classicHtml.match(/<script\b[^>]*\btype="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi) || [];
  const analytics = (classicHtml.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [])
    .filter(script => script.includes('mc.yandex.ru/metrika/tag.js'));
  const noScriptAnalytics = (classicHtml.match(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi) || [])
    .filter(tag => tag.includes('mc.yandex.ru/watch/'));
  const template = await readFile(offTemplate, 'utf8');
  return template
    .replaceAll('<!--CLASSIC_BOOKING_URL-->', classicBookingUrl(requestUrl))
    .replace('<!--MOTION_SETTINGS-->', () => JSON.stringify(
      validateMotionConfig(motion) || validateMotion(motion) || initialMotion(),
    ).replaceAll('<', '\\u003c'))
    .replace('<!--SITE_METADATA-->', () => [...metadata.filter(tag => !preview || !/\bname="robots"/i.test(tag)), ...structured, ...(preview ? ['<meta name="robots" content="noindex, nofollow">'] : analytics)].join('\n  '))
    .replace('<!--SITE_ANALYTICS_NOSCRIPT-->', () => preview ? '' : noScriptAnalytics.join('\n  '));
}

export function renderPreviewLogin() {
  return `<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Доступ владельца · OFF EXPERIENCE</title>
<style>html{background:#191a17;color:#f5f2e8;font:1rem/1.5 system-ui}main{max-width:36rem;margin:14vh auto;padding:1.75rem}a{color:#dfff36}a:focus-visible{outline:2px solid currentColor;outline-offset:4px}</style>
</head><body><main>
<h1>Предпросмотр для владельца</h1>
<p>Войдите в кабинет владельца, затем снова откройте OFF EXPERIENCE из раздела «Оформление сайта».</p>
<a href="/?view=admin" target="_top">Войти в кабинет владельца</a>
</main></body></html>`;
}

// The booking frame shares the public booking API and has no classic page shell.
export function renderBookingView(_classicHtml, requestUrl) {
  const fallback = classicBookingUrl(requestUrl);
  return `<!doctype html>
<html lang="ru" class="off-booking-form">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Бронирование дома на Хвойной</title>
  <link rel="stylesheet" href="/off-experience/booking-prices.css">
  <link rel="stylesheet" href="/off-experience/booking-form.css">
  <script type="module" src="/off-experience/js/booking-form.js"></script>
</head>
<body>
  <main>
    <form id="booking" aria-labelledby="booking-mode" hidden>
      <h2 data-booking-mode id="booking-mode">Заявка на бронирование</h2>
      <div class="booking-stay"><p data-booking-summary></p><p data-booking-guests></p></div>
      <div class="booking-fields">
        <label>Ваше имя<input name="name" required minlength="2" maxlength="80" autocomplete="given-name" placeholder="Как к вам обращаться"></label>
        <label>Телефон для связи<input name="phone" required maxlength="30" type="tel" autocomplete="tel" placeholder="+7 900 000-00-00"></label>
      </div>
      <label>Код друга <span>необязательно</span><input name="code" maxlength="80" autocapitalize="characters" autocomplete="off"></label>
      <p class="booking-note">Скидку проверим при отправке.</p>
      <label hidden aria-hidden="true">Ваш сайт<input name="website" tabindex="-1" autocomplete="off"></label>
      <details class="booking-conditions booking-form-prices"><summary>Детализация <strong data-form-total></strong></summary>
        <div class="price-breakdown" data-price-breakdown></div>
      </details>
      <button type="submit" disabled>Отправить заявку</button>
      <p class="booking-note">Оплата не списывается. Даты и стоимость подтвердит владелец.</p>
      <details class="booking-conditions"><summary>Условия бронирования</summary>
        <p>Предоплата 10 000 ₽ закрепляет даты и входит в стоимость проживания. При заселении вносится возвратный залог 10 000 ₽. Его возвращают после выезда и проверки дома.</p>
      </details>
    </form>
    <section class="booking-receipt" data-booking-receipt tabindex="-1" hidden>
      <h2></h2><p></p><div class="price-breakdown" data-price-breakdown></div>
    </section>
    <p data-booking-error role="alert"></p>
    <p class="booking-fallback"><a data-classic-booking href="${fallback}" target="_top">Открыть классическую форму</a></p>
  </main>
</body>
</html>`;
}
