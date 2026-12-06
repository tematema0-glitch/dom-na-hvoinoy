import { PHOTOS, SCHEMA_VERSION, SECTIONS, validateMotionConfig } from './config.js';
import { STUDIO_CHANNEL, STUDIO_VERSION } from './studio-protocol.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const ranges = [['forward', 'Вход', '#dfff36'], ['reverse', 'Назад', '#a8ddff'], ['exit', 'Выход', '#ffb39e']];
const instant = top => window.scrollTo({ top, behavior: 'instant' });

export function installStudioPreview(engine, applySettings, replayIntro, selectAsset) {
  const parentWindow = window.parent;
  if (parentWindow === window) return;
  let section = 'hero';
  let linked = false;
  let playbackRange = 'entry';
  let ruler = false;
  let frame = 0;
  let reportAt = 0;
  let lastPercent = -1;
  let lastRuler;
  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483645;overflow:clip;display:none';
  document.body.append(overlay);

  function post(type, data = {}) {
    parentWindow.postMessage({ channel: STUDIO_CHANNEL, version: STUDIO_VERSION, type, ...data }, location.origin);
  }

  function inspect() {
    const nativeViewport = window.visualViewport?.height || window.innerHeight;
    const measurement = engine.inspection?.();
    const viewport = measurement?.viewport || nativeViewport;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const fallback = () => {
      const selector = 'section[data-motion-section], footer[data-motion-section]';
      return [...document.querySelectorAll(selector)].map(node => {
        const box = node.getBoundingClientRect();
        const id = node.dataset.motionSection;
        const height = box.height;
        const top = box.top + window.scrollY;
        const start = clamp(top - viewport * .9, 0, max);
        const end = clamp(top - viewport * .12, start, max);
        return { id, top, height, forward: [start, end], reverse: [end, start], exit: [top + height * .32, top + height] };
      });
    };
    let groups = measurement?.groups?.length ? measurement.groups : fallback();
    if (!groups.some(group => group.id === section)) groups = fallback();
    let index = groups.findIndex(group => group.id === section);
    if (section === 'living') index = groups.findIndex(group => group.id === 'living' && group.top > viewport * 1.5 && group.height > viewport * .35);
    if (section === 'gallery') index = groups.findLastIndex(group => group.id === 'gallery');
    const group = groups[index] || groups.find(item => item.id === section) || groups[0];
    if (!group) return null;
    const groupIndex = groups.indexOf(group);
    const next = linked && groups.slice(groupIndex + 1).find(item => item.id !== section);
    const entryStart = Math.min(...group.forward, ...group.reverse);
    const entryEnd = section === 'hero' ? viewport * .8 : Math.max(...group.forward, ...group.reverse);
    const first = playbackRange === 'exit' && group.exit ? group.exit[0] : entryStart;
    const last = next ? Math.max(...next.forward) : playbackRange !== 'entry' && group.exit ? group.exit[1] : entryEnd;
    const fallbackEnd = Math.min(max, first + viewport * .4);
    const start = clamp(first, 0, max);
    const end = clamp(Math.max(first + 1, last === first ? fallbackEnd : last), start, max);
    return { viewport, group, start, end };
  }

  function draw(measurement) {
    overlay.style.display = ruler ? 'block' : 'none';
    if (!ruler || !measurement) return;
    const { viewport, group } = measurement;
    const key = JSON.stringify([viewport, ...ranges.map(([range]) => group[range]), group.top]);
    if (key === lastRuler) return;
    lastRuler = key;
    const fragment = document.createDocumentFragment();
    for (const [index, [range, caption, ink]] of ranges.entries()) {
      const points = group[range];
      if (!points) continue;
      points.forEach((point, edge) => {
        const marker = document.createElement('span');
        const position = clamp((group.top - point) / viewport * 100, 4, 95);
        const side = index * 16;
        marker.style.cssText = `position:absolute;inset:auto ${side}% auto 0;top:${position}%;border-top:1px dashed ${ink};color:${ink};text-shadow:0 1px 3px #000;white-space:nowrap;line-height:1`;
        const label = document.createElement('span');
        label.style.cssText = 'position:absolute;right:4px;padding:3px 4px;background:#171a19;font:600 10px sans-serif';
        label.textContent = `${caption} ${edge + 1} · ${Math.round(point)} px`;
        marker.append(label);
        fragment.append(marker);
      });
    }
    overlay.replaceChildren(fragment);
  }

  function report({ force = false } = {}) {
    const now = performance.now();
    if (!force && now - reportAt < 100) return;
    reportAt = now;
    const measure = inspect();
    if (!measure) return;
    const percent = clamp((window.scrollY - measure.start) / Math.max(1, measure.end - measure.start) * 100, 0, 100);
    if (force || Math.abs(percent - lastPercent) >= .5) post('progress', { position: percent });
    lastPercent = percent;
    draw(measure);
  }

  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function play(direction, speed) {
    pause();
    const measure = inspect();
    if (!measure) return;
    const { start, end } = measure;
    if (section === 'hero' && playbackRange === 'entry' && !linked && direction > 0) replayIntro();
    const begin = clamp(window.scrollY, start, end);
    const target = direction > 0 ? end : start;
    const initial = Math.abs(begin - target) < 3 ? (direction > 0 ? start : end) : begin;
    if (initial !== window.scrollY) instant(initial);
    const rate = [0.5, 1, 2].includes(speed) ? speed : 1;
    const duration = clamp(Math.abs(target - initial) * 2.45, 600, 6500) / rate;
    let started;
    const step = now => {
      started ??= now;
      const progress = clamp((now - started) / duration, 0, 1);
      instant(initial + (target - initial) * progress);
      if (progress < 1) frame = requestAnimationFrame(step);
      else {
        frame = 0;
        report({ force: true });
      }
    };
    frame = requestAnimationFrame(step);
  }

  window.addEventListener('message', event => {
    const data = event.data;
    if (event.origin !== location.origin || event.source !== parentWindow ||
      data?.channel !== STUDIO_CHANNEL || data.version !== STUDIO_VERSION) return;
    if (data.type === 'apply' && data.settings?.schemaVersion === SCHEMA_VERSION) {
      const settings = validateMotionConfig(data.settings);
      if (!settings) return;
      applySettings(settings);
    }
    if (data.type === 'target' && Object.hasOwn(SECTIONS, data.section)) {
      pause();
      section = data.section;
      if (typeof data.linked === 'boolean') linked = data.linked;
      if (['entry', 'exit', 'through'].includes(data.playbackRange)) playbackRange = data.playbackRange;
      ruler = data.ruler === true;
      const range = inspect();
      instant(section === 'hero' && playbackRange === 'entry' ? 0 : (linked || playbackRange !== 'entry' ? range?.start : range?.end) || 0);
      report({ force: true });
    }
    if (data.type === 'asset' && data.section === section && Object.hasOwn(PHOTOS, data.photo)) {
      selectAsset(section, data.photo);
      const shot = [...document.querySelectorAll('[data-media][data-asset]')].find(node =>
        node.dataset.asset === data.photo && node.closest('[data-motion-section]')?.dataset.motionSection === section);
      if (shot) {
        const box = shot.getBoundingClientRect();
        instant(window.scrollY + box.top - window.innerHeight * .17);
      }
    }
    if (data.type === 'play' && (data.direction === 1 || data.direction === -1)) play(data.direction, data.speed);
    if (data.type === 'pause') pause();
    if (data.type === 'seek' && Number.isFinite(data.position)) {
      pause();
      const measure = inspect();
      if (measure) instant(measure.start + (measure.end - measure.start) * clamp(data.position, 0, 100) / 100);
      report({ force: true });
    }
    if (data.type === 'intro') {
      pause();
      instant(0);
      replayIntro();
      report({ force: true });
    }
    if (data.type === 'ruler') {
      ruler = data.enabled === true;
      draw(inspect());
    }
  });
  window.addEventListener('wheel', pause, { passive: true });
  window.addEventListener('touchstart', pause, { passive: true });
  window.addEventListener('scroll', () => report(), { passive: true });
  window.addEventListener('resize', () => report({ force: true }), { passive: true });
  window.addEventListener('pageshow', () => post('ready'));
  post('ready');
}
