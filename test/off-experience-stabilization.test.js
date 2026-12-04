import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateMotion, renderNewTheme, renderBookingView } from '../site-appearance.js';
import { activationRange, approachProgress, photoFrames } from '../public/off-experience/js/motion.js';

const classic = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

test('Every rendered booking CTA works without the entry script and retains referral and campaign parameters', async () => {
  const requestUrl = '/?view=off-experience&book=1&ref=HOST&campaign=%22%3E%3Cscript%3E';
  const html = await renderNewTheme(classic, { requestUrl, preview: true });
  const links = [...html.matchAll(/<a\b[^>]*\bdata-book(?=[\s>])[^>]*>/g)];
  assert.equal(links.length, 5);
  for (const [link] of links) {
    const href = link.match(/href="([^"]+)"/)[1].replaceAll('&amp;', '&');
    const url = new URL(href, 'https://example.org');
    assert.equal(url.pathname, '/');
    assert.equal(url.searchParams.get('view'), 'classic');
    assert.equal(url.searchParams.get('ref'), 'HOST');
    assert.equal(url.searchParams.get('campaign'), '"><script>');
    assert.equal(url.searchParams.has('book'), false);
    assert.equal(url.hash, '#booking');
  }
  assert.deepEqual(html.match(/<meta name="robots"[^>]*>/g), ['<meta name="robots" content="noindex, nofollow">']);
  assert.match(await renderNewTheme(classic), /<meta name="robots" content="index, follow, max-image-preview:large"\/?>/);
  assert.match(renderBookingView(classic, requestUrl), /view=classic&amp;ref=HOST&amp;campaign=%22%3E%3Cscript%3E#booking/);
});

test('Motion settings store only validated presentation controls', async () => {
  const valid = { intensity: 0, speed: 135, reverse: false, parallax: true };
  assert.deepEqual(validateMotion({ ...valid, calendar: 'skip' }), valid);
  for (const invalid of [null, [], { ...valid, speed: 136 }, { ...valid, speed: 69 },
    { ...valid, intensity: 101 }, { ...valid, intensity: 70.5 }, { ...valid, reverse: 'false' }]) {
    assert.equal(validateMotion(invalid), null);
  }
  const html = await renderNewTheme(classic, { motion: { ...valid, malicious: '</script>' } });
  assert.match(html, /data-motion-settings>\{"intensity":0,"speed":135,"reverse":false,"parallax":true\}<\/script>/);
});

test('Scroll ranges vary by size, and the footer can finish at the last available scroll position', () => {
  const short = activationRange(1150, 40, 800, 3000);
  const tall = activationRange(1150, 680, 800, 3000);
  const footer = activationRange(3400, 500, 800, 2700);
  assert.ok(tall.distance > short.distance);
  assert.ok(tall.start > short.start);
  assert.equal(footer.start + footer.distance, 2700);
});

test('The same progress approaches a new direction from its current value and settles exactly', () => {
  let forward = 0;
  for (let step = 0; step < 16; step++) forward = approachProgress(forward, .8, 16, 1000);
  assert.ok(forward > .5 && forward < .8);
  let reverse = approachProgress(forward, .1, 16, 1000);
  assert.ok(reverse < forward && reverse > .1);
  for (let step = 0; step < 100; step++) reverse = approachProgress(reverse, .1, 16, 1000);
  assert.equal(reverse, .1);
  assert.ok(approachProgress(reverse, .8, 16, 1000) > reverse);
});

test('The eight original photo modes retain distinct start and finish keyframes', () => {
  const modes = ['diagonal', 'layered', 'strip', 'iris', 'shutters', 'exposure', 'zoom', 'rise'];
  const starts = modes.map(mode => {
    const frames = photoFrames(mode, 'left', .75);
    assert.equal(frames.length, 2);
    assert.notDeepEqual(frames[0], frames[1]);
    return JSON.stringify(frames[0]);
  });
  assert.equal(new Set(starts).size, modes.length);
});
