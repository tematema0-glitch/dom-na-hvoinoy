import { readFile } from 'node:fs/promises';

const settingsKey = 'visual:site-theme';
const offTemplate = new URL('./themes/off-experience/index.html', import.meta.url);

export const classicTheme = 'classic';
export const newTheme = 'new';

export async function readTheme(pool) {
  if (!pool) return classicTheme;
  const { rows } = await pool.query('SELECT value FROM settings WHERE key=$1', [settingsKey]);
  return rows[0]?.value === newTheme ? newTheme : classicTheme;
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
    const origin = req.get('Origin');
    if (req.get('X-Requested-With') !== 'XMLHttpRequest' || !req.is('application/json') ||
        (origin && !sameHost(origin, req.get('Host')))) {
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

export async function renderNewTheme(classicHtml) {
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
    .replace('<!--SITE_METADATA-->', () => [...metadata, ...structured, ...analytics].join('\n  '))
    .replace('<!--SITE_ANALYTICS_NOSCRIPT-->', () => noScriptAnalytics.join('\n  '));
}

// The frame mounts the existing booking component. It does not hydrate the classic page.
export function renderBookingView(classicHtml) {
  const cleanPath = pattern => classicHtml.match(pattern)?.[0];
  const framework = cleanPath(/\/_next\/static\/chunks\/framework-[\w-]+\.js/u);
  const component = cleanPath(/\/_next\/static\/chunks\/club-[\w-]+\.js/u);
  const telegram = cleanPath(/\/_next\/static\/chunks\/telegram-bridge-[\w-]+\.js/u);
  const stylesheet = cleanPath(/\/_next\/static\/css\/index\.[\w-]+\.css/u);
  if (!framework || !component || !telegram || !stylesheet) throw new Error('Booking assets are unavailable');
  return `<!doctype html>
<html lang="ru" class="off-booking-form">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Бронирование дома на Хвойной</title>
  <link rel="stylesheet" href="${stylesheet}">
  <link rel="stylesheet" href="/booking-payment-info.css">
  <link rel="stylesheet" href="/off-experience/booking-form.css">
  <script type="module" src="/off-experience/js/booking-form.js"></script>
  <script type="module" src="/guest-cabinet.js"></script>
  <script type="module" src="/booking-payment-info.js"></script>
</head>
<body>
  <main data-booking-app data-framework="${framework}" data-component="${component}" data-telegram="${telegram}"></main>
  <noscript><a href="/?view=classic#booking">Открыть форму бронирования</a></noscript>
</body>
</html>`;
}
