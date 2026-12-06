import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, normalize } from '../public/off-experience/js/config.js';
import { readAppearance, readMotionPreview, registerAppearanceRoutes, renderPreviewLogin } from '../site-appearance.js';

const route = '/api/admin/site-appearance/motion-studio';

function setup() {
  const rows = new Map([
    ['visual:site-theme', 'classic'],
    ['visual:off-motion', { intensity: 47, speed: 101, reverse: false, parallax: true }],
  ]);
  const routes = new Map();
  const app = {
    get: (path, handler) => routes.set('GET ' + path, handler),
    put: (path, handler) => routes.set('PUT ' + path, handler),
  };
  const pool = {
    async query(sql, params) {
      if (sql.startsWith('SELECT')) {
        return { rows: params.filter(key => rows.has(key)).map(key => ({
          key, value: sql.includes("value->'published'") && key === 'visual:off-motion-studio'
            ? rows.get(key).published
            : rows.get(key),
        })) };
      }
      const [key, value, revision] = params;
      if ((rows.get(key)?.revision ?? 0) !== revision) return { rowCount: 0 };
      rows.set(key, JSON.parse(value));
      return { rowCount: 1 };
    },
  };
  registerAppearanceRoutes(app, pool, (req, res) => {
    if (req.owner) return true;
    res.status(401).json({});
    return false;
  });
  async function send(method, { body, owner = true, origin = 'https://test.example' } = {}) {
    const response = { statusCode: 200, headers: {} };
    const req = {
      body, owner,
      get: key => ({ Origin: origin, Host: 'test.example', 'X-Requested-With': 'XMLHttpRequest' })[key],
      is: mime => mime === 'application/json',
    };
    const res = {
      setHeader: (name, value) => (response.headers[name] = value),
      status: code => { response.statusCode = code; return res; },
      json: data => (response.data = data),
    };
    await routes.get(method + ' ' + route)(req, res);
    return response;
  }
  return { send, pool, rows };
}

test('Motion Studio migrates classic motion settings and keeps draft and published state separate', async () => {
  const { send, pool, rows } = setup();
  const initial = await send('GET');
  assert.equal(initial.data.published.global.intensity, 47);
  assert.equal(initial.data.published.global.reverse, false);
  assert.equal(initial.data.revision, 0);
  assert.equal(initial.headers['Cache-Control'], 'no-store');
  assert.equal((await send('GET', { owner: false })).statusCode, 401);
  const settings = normalize({ ...DEFAULTS, global: { ...DEFAULTS.global, intensity: 61 } });
  const saved = await send('PUT', { body: { action: 'save', revision: 0, settings } });
  assert.equal(saved.data.revision, 1);
  assert.equal(saved.data.draft.global.intensity, 61);
  assert.equal((await readMotionPreview(pool, true)).global.intensity, 61);
  assert.equal((await readMotionPreview(pool, false)).global.intensity, 47);
  assert.deepEqual(await readAppearance(pool), { theme: 'classic', motion: null });
  rows.set('visual:site-theme', 'new');
  const publicAppearance = await readAppearance(pool);
  assert.equal(publicAppearance.theme, 'new');
  assert.equal(publicAppearance.motion.global.intensity, 47);
  rows.set('visual:site-theme', 'classic');
  const published = await send('PUT', { body: { action: 'publish', revision: 1 } });
  assert.equal(published.data.published.global.intensity, 61);
  assert.equal(published.data.draft, null);
  assert.equal(published.data.versions.length, 2);
  assert.equal(rows.get('visual:site-theme'), 'classic');
  const rolledBack = await send('PUT', { body: { action: 'rollback', revision: 2, versionId: 'initial' } });
  assert.equal(rolledBack.data.published.global.intensity, 47);
  assert.equal(rolledBack.data.revision, 3);
  assert.equal(rolledBack.data.versions.length, 3);
});

test('Motion Studio rejects cross-origin writes, invalid settings and lost updates', async () => {
  const { send } = setup();
  const settings = normalize(DEFAULTS);
  const body = { action: 'save', revision: 0, settings };
  assert.equal((await send('PUT', { body, owner: false })).statusCode, 401);
  assert.equal((await send('PUT', { body, origin: 'https://another.example' })).statusCode, 403);
  assert.equal((await send('PUT', { body: { ...body, settings: { ...settings, secret: 'invalid' } } })).statusCode, 400);
  const pending = await Promise.all([send('PUT', { body }), send('PUT', { body })]);
  assert.deepEqual(pending.map(result => result.statusCode).sort(), [200, 409]);
  assert.match(renderPreviewLogin(), /noindex, nofollow/);
  assert.doesNotMatch(renderPreviewLogin(), /data-motion-settings/);
});
