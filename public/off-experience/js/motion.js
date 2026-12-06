import { imageReady, normalize, sectionProfile } from './config.js';

const ease = 'cubic-bezier(.19,.76,.26,1)';
const settle = 'cubic-bezier(.23,1,.32,1)';
const full = 'polygon(0 0,100% 0,100% 100%,0 100%)';
const noMask = 'inset(0% 0% 0% 0%)';
const mediaMasks = {
  rectangle: 'none',
  bevel: 'polygon(8% 0,100% 0,100% 86%,91% 100%,0 100%,0 14%)',
  diagonal: 'polygon(10% 0,100% 0,90% 100%,0 100%)',
  frame: 'inset(3% 4% 3% 4%)',
};

function vector(direction, distance) {
  const directions = { left: [-distance, 0], right: [distance, 0], up: [0, distance], down: [0, -distance] };
  return directions[direction] || directions.left;
}

function translation(direction, distance, unit = 'px') {
  const [x, y] = vector(direction, distance);
  return 'translate3d(' + x + unit + ',' + y + unit + ',0)';
}

function diagonal(direction, amount) {
  const wide = 100 - 94 * amount;
  const narrow = Math.max(0, wide - 24 * amount);
  const reverse = value => 100 - value;
  return 'polygon(' + ({
    left: '0 0,' + narrow + '% 0,' + wide + '% 100%,0 100%',
    right: reverse(wide) + '% 0,100% 0,100% 100%,' + reverse(narrow) + '% 100%',
    down: '0 0,100% 0,100% ' + narrow + '%,0 ' + wide + '%',
    up: '0 ' + reverse(narrow) + '%,100% ' + reverse(wide) + '%,100% 100%,0 100%',
  }[direction] || '0 0,0 0,20% 100%,0 100%') + ')';
}

export function photoFrames(name, direction, amount, scale = 1) {
  const translate = translation(direction, 55 * amount);
  const origin = { left: '12% 50%', right: '88% 50%', up: '50% 85%', down: '50% 15%' }[direction];
  switch (name) {
    case 'diagonal': return [{ clipPath: diagonal(direction, amount), transform: translate }, { clipPath: full, transform: 'none' }];
    case 'strip': return [{ clipPath: 'inset(' + 47 * amount + '% 0% ' + 47 * amount + '% 0%)', transform: translate + ' scaleY(1.11)' }, { clipPath: noMask, transform: 'none' }];
    case 'layered': return [{ clipPath: diagonal(direction, amount * .78), opacity: .55, transform: translate + ' scale(' + (1 + .13 * amount * scale) + ')'  }, { clipPath: full, opacity: 1, transform: 'none' }];
    case 'zoom': return [{ transform: translation(direction, 19 * amount) + ' scale(' + (1 + .24 * amount * scale) + ')', transformOrigin: origin, opacity: 1 - .22 * amount }, { transform: 'none', opacity: 1 }];
    case 'shutters': return [{ clipPath: 'inset(0% ' + 48 * amount + '% 0% ' + 48 * amount + '%)', transform: translate + ' scaleX(1.14)' }, { clipPath: noMask, transform: 'none' }];
    case 'iris': return [{ clipPath: 'circle(' + (70 - 64 * amount) + '% at ' + origin + ')' }, { clipPath: 'circle(130% at ' + origin + ')' }];
    case 'rise': return [{ clipPath: 'inset(' + 64 * amount + '% 0% 0% 0%)', transform: translate, opacity: .78 }, { clipPath: noMask, transform: 'none', opacity: 1 }];
    case 'exposure': return [{ filter: `brightness(${1 - .68 * amount}) saturate(${1 - .75 * amount}) contrast(${1 + .18 * amount})`, transform: translation(direction, 19 * amount) + ` scale(${1 + .11 * amount * scale})` }, { filter: 'brightness(1) saturate(1) contrast(1)', transform: 'none' }];
    default: return [];
  }
}

export function transitionFrames(name, direction, amount) {
  switch (name) {
    case 'diagonal': return [{ clipPath: diagonal(direction, Math.min(1, amount + .22)) }, { clipPath: full }];
    case 'slide': return [{ transform: translation(direction, 17 * amount, '%'), opacity: .08 }, { transform: 'none', opacity: 1 }];
    case 'lime': return [{ clipPath: diagonal(direction, Math.min(1, amount + .1)), opacity: .12 }, { clipPath: full, opacity: 1 }];
    case 'crossfade': return [{ opacity: 0 }, { opacity: 1 }];
    default: return [];
  }
}

export function titleFrames(name, direction, amount) {
  switch (name) {
    case 'lines': return [{ clipPath: 'inset(0% -5% 99% -5%)', transform: 'translateY(' + (70 + 28 * amount) + '%)' }, { clipPath: 'inset(-12% -5% -20% -5%)', transform: 'none' }];
    case 'words': return [{ opacity: 0, transform: translation(direction, 34 * amount) + ' skewX(-12deg)' }, { opacity: 1, transform: 'none' }];
    case 'mask': return [{ clipPath: diagonal(direction, amount) }, { clipPath: 'polygon(-5% -10%,105% -10%,105% 115%,-5% 115%)' }];
    case 'drift': return [{ opacity: 1 - .68 * amount, transform: translation(direction, 45 * amount) }, { opacity: 1, transform: 'none' }];
    default: return [];
  }
}

export function previewEffect(image, group, id, direction = 'left', amount = .85) {
  const frames = group === 'photo' ? photoFrames(id, direction, amount)
    : group === 'heading' ? titleFrames(id, direction, amount) : transitionFrames(id, direction, amount);
  if (!frames.length || !image.animate) return;
  (image.getAnimations?.() || []).forEach(animation => animation.cancel());
  return image.animate(frames, { duration: 760, easing: ease });
}

function headingParts(heading, kind) {
  const children = Array.from(heading.children);
  const lines = children[0]?.classList.contains('word') ? [] : children;
  if (kind !== 'words') return lines.length ? lines : [heading];
  return (lines.length ? lines : [heading]).flatMap(line => {
    if (line.firstElementChild?.classList.contains('word')) return Array.from(line.children);
    const text = line.textContent.trim();
    const words = text.split(/\s+/u);
    // Keep the accessible name on the heading and leave the visual words wrappable.
    if (!heading.hasAttribute('aria-label')) heading.setAttribute('aria-label', (lines.length ? lines : [heading]).map(part => part.textContent.trim()).join(' '));
    line.replaceChildren();
    return words.map((word, index) => {
      if (index) line.append(' ');
      const span = document.createElement('span');
      span.className = 'word';
      span.textContent = word;
      line.append(span);
      return span;
    });
  });
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = value => value * value * (3 - 2 * value);
const opposite = direction => ({ left: 'right', right: 'left', up: 'down', down: 'up' })[direction];
const cssEasing = { soft: ease, snap: 'cubic-bezier(.15,.83,.3,1)', cinema: 'cubic-bezier(.45,0,.24,1)', linear: 'linear' };
const ramp = (scroll, [start, end]) => clamp((scroll - start) / Math.max(1, end - start), 0, 1);

export function takeDirection(progress, duration, controls, reverse) {
  if (!reverse || !controls.reverseTiming) return progress;
  const delay = Math.min(.44, controls.reverseDelay / duration);
  return Math.min(1, progress / (1 - delay));
}

export function compositionRanges(top, size, viewport, documentEnd, controls, bottom = top + size) {
  const span = clamp(size * .86, viewport * .40, viewport * .84);
  const entry = top - viewport;
  const window = (start, end) => {
    const finish = Math.min(documentEnd, entry + span * end / 100);
    return [Math.min(finish - Math.min(42, span * .18), entry + span * start / 100), finish];
  };
  const forward = window(controls.enterStart, controls.enterEnd);
  const reverse = window(controls.reverseEnd, controls.reverseStart);
  const exitStart = Math.max(forward[1], reverse[1], bottom - viewport * .68 * (1 - controls.exitStart / 100));
  const exitEnd = Math.max(exitStart + 1, bottom - viewport * .68 * (1 - controls.exitEnd / 100));
  return { forward, reverse, exit: [exitStart, exitEnd] };
}

export function phaseFor(profile, role, offset = 0, referenceDuration = profile.duration) {
  const phase = profile.phases[role];
  const timingOffset = Math.min(22, (profile.delay || 0) * 100 / profile.duration) + offset;
  const chainStart = (key, visited = new Set()) => {
    const current = profile.phases[key];
    const leader = profile.dependencies[key];
    if (!leader || visited.has(key)) return current.start;
    visited.add(key);
    return Math.max(current.start, chainStart(leader, visited) + (profile.phases[leader].end - profile.phases[leader].start) * .32);
  };
  const start = clamp(chainStart(role) + timingOffset - (profile.lead === role ? 9 : 0), 0, 97);
  const duration = (phase.end - phase.start) * profile.duration / referenceDuration;
  return [start, clamp(start + duration, start + 3, 100)];
}

export function phaseProgress(value, [start, end], easing, reverse = false) {
  const unit = clamp((value * 100 - start) / (end - start), 0, 1);
  if (easing === 'snap') return reverse ? unit ** 2 : 1 - (1 - unit) ** 2;
  if (easing === 'cinema') return (1 - Math.cos(Math.PI * unit)) / 2;
  return easing === 'linear' ? unit : smooth(unit);
}

function trackFrames(frames, exit) {
  if (!exit) return frames;
  const finalFrame = frames.at(-1);
  return [...frames.map((frame, index) => ({ ...frame, offset: (frame.offset ?? index / (frames.length - 1)) * .5 })),
    { ...finalFrame, ...exit, offset: 1 }];
}

function collapsePolygon(shape, direction) {
  const coordinates = shape.slice(8, -1).split(',').map(point => point.trim().split(/\s+/));
  return 'polygon(' + coordinates.map(([x, y]) => direction === 'up' ? `${x} 100%` : direction === 'down' ? `${x} 0%`
    : direction === 'right' ? `100% ${y}` : `0% ${y}`).join(',') + ')';
}

function accentFrames(node, direction, amount) {
  const shape = getComputedStyle(node).clipPath;
  const visible = shape === 'none' ? noMask : shape;
  const hidden = shape.startsWith('polygon(') ? collapsePolygon(shape, direction) : 'inset(0% 85% 0% 0%)';
  return [
    { clipPath: hidden, transform: translation(direction, 35 * amount) },
    { clipPath: visible, transform: 'none' },
  ];
}

function followDirection(state, target, direction, current) {
  if (state.movement !== direction) {
    state.movement = direction;
    state.turn = current;
  }
  if (state.turn == null) return target;
  return direction > 0 ? Math.max(target, state.turn) : Math.min(target, state.turn);
}

export function activationRange(top, size, viewport, documentEnd) {
  const entered = clamp(size * .18, 14, viewport * .13);
  const distance = clamp(size * .55 + viewport * .19, viewport * .24, viewport * .54);
  const end = Math.min(documentEnd, top - viewport + entered + distance);
  return { start: end - distance, distance };
}

export function approachProgress(current, target, elapsed, duration) {
  if (Math.abs(current - target) < .002) return target;
  return current + (target - current) * -Math.expm1(-elapsed / (duration / 5));
}

export class MotionEngine {
  constructor(settings) {
    this.root = document.documentElement;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.mobile = matchMedia('(max-width: 700px)');
    this.pointer = matchMedia('(pointer: fine) and (hover: hover)');
    this.sections = Array.from(document.querySelectorAll('[data-motion-section]'));
    this.media = Array.from(document.querySelectorAll('[data-media]'));
    this.parallax = Array.from(document.querySelectorAll('[data-parallax], .hero'), node => ({
      node, hero: node.classList.contains('hero'), value: 0, height: 0, top: 0,
    }));
    this.tracks = [];
    this.groups = [];
    this.active = new Set();
    this.raf = 0;
    this.lastFrame = 0;
    this.needsMeasure = true;
    this.refresh = () => {
      this.update(this.settings);
      document.dispatchEvent(new Event('motion:policy'));
    };
    for (const query of [this.reduced, this.mobile, this.pointer]) {
      if (query.addEventListener) query.addEventListener('change', this.refresh);
      else query.addListener?.(this.refresh);
    }

    const wake = () => this.scheduleScroll();
    const measure = () => { this.needsMeasure = true; wake(); };
    addEventListener('scroll', wake, { passive: true });
    addEventListener('resize', measure, { passive: true });
    addEventListener('orientationchange', measure, { passive: true });
    addEventListener('pageshow', measure);
    window.visualViewport?.addEventListener('resize', measure, { passive: true });
    window.visualViewport?.addEventListener('scroll', wake, { passive: true });
    document.addEventListener('load', measure, true);
    document.fonts?.ready.then(measure);
    document.addEventListener('visibilitychange', () => { this.lastFrame = 0; wake(); });
    document.addEventListener('view:overlay', wake);
    if (typeof ResizeObserver === 'function') new ResizeObserver(measure).observe(document.body);

    for (const node of document.querySelectorAll('[data-pointer], .hero')) {
      let frame = 0;
      node.addEventListener('pointermove', event => {
        if (!this.interactive || event.pointerType !== 'mouse') return;
        const x = event.clientX;
        const y = event.clientY;
        if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!this.interactive) return;
          const rect = node.getBoundingClientRect();
          const travel = (node.classList.contains('hero') ? 16 : 12) * this.strength;
          node.style.setProperty('--pointer-x', ((x - rect.left) / rect.width - .5) * travel + 'px');
          node.style.setProperty('--pointer-y', ((y - rect.top) / rect.height - .5) * travel + 'px');
        });
      }, { passive: true });
      node.addEventListener('pointerleave', () => {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        node.style.removeProperty('--pointer-x');
        node.style.removeProperty('--pointer-y');
      });
    }
    this.update(settings);
  }

  profile(node, photo, fallback = 'hero') {
    const id = typeof node === 'string' ? node : node?.closest('[data-motion-section]')?.dataset.motionSection || fallback;
    return sectionProfile(this.settings, id, photo ?? node?.dataset?.asset, this.device);
  }

  amount(profile) {
    return this.enabled && profile.controls.enabled ? profile.controls.intensity * this.settings.global[this.device] / 10000 : 0;
  }

  update(settings, { replay = false } = {}) {
    this.settings = normalize(settings);
    const { global, hero } = this.settings;
    this.device = this.mobile.matches ? 'mobile' : 'desktop';
    const policy = { ...global, ...global.devices[this.device] };
    this.policy = policy;
    this.strength = global.enabled && policy.enabled && !this.reduced.matches ? policy.intensity * global[this.device] / 10000 : 0;
    this.enabled = this.strength > 0 && typeof Element.prototype.animate === 'function';
    this.transitions = this.enabled && policy.transitions;
    this.interactive = this.enabled && policy.cursor && this.pointer.matches;
    this.root.style.setProperty('--accent', global.accent);
    this.root.style.setProperty('--hero-dark', hero.dark / 100);
    this.root.style.setProperty('--motion-strength', this.strength);
    this.root.style.setProperty('--ui-time', (this.enabled ? Math.round(330 * this.strength * 100 / policy.speed) : 0) + 'ms');
    this.root.classList.toggle('motion-off', !this.enabled);
    this.root.classList.toggle('cursor-off', !this.interactive);
    this.root.classList.toggle('scroll-off', !policy.scroll);
    this.root.classList.toggle('transitions-off', !this.transitions);
    for (const field of ['Desktop', 'Mobile']) {
      this.root.style.setProperty('--crop-' + field.toLowerCase() + '-x', hero[field.toLowerCase() + 'X'] + '%');
      this.root.style.setProperty('--crop-' + field.toLowerCase() + '-y', hero[field.toLowerCase() + 'Y'] + '%');
    }
    const heroNode = document.querySelector('.hero');
    if (heroNode) heroNode.dataset.heroAlign = hero.align;
    if (!this.interactive) {
      for (const element of document.querySelectorAll('[data-pointer], .hero')) {
        element.style.removeProperty('--pointer-x');
        element.style.removeProperty('--pointer-y');
      }
    }
    if (!this.enabled || replay) for (const animation of [...this.active]) animation.cancel();
    for (const item of this.parallax) {
      item.value = 0;
      item.node.style.removeProperty(item.hero ? '--hero-scroll' : '--photo-shift');
    }
    for (const node of this.media) this.styleMedia(node);
    for (const node of document.querySelectorAll('[data-hero-frame]')) this.styleHero(node);
    this.buildTracks();
    this.needsMeasure = true;
    this.scheduleScroll();
    if (replay) {
      const hero = document.querySelector('.hero');
      if (hero && hero.getBoundingClientRect().bottom > 0) this.showHero(hero, Array.from(hero.querySelectorAll('[data-hero-frame]')).at(-1));
    }
  }

  styleMedia(node) {
    const profile = this.profile(node);
    const { controls } = profile;
    const shift = controls.parallax && profile.parallaxOn && controls.scroll ? profile.parallax * controls.parallaxAmount / 10000 : 0;
    node.style.setProperty('--photo-zoom', 1 + Math.max((profile.scale - 100) * controls.scaleAmount / 10000, shift * .11) * this.amount(profile));
    if (profile.mask === 'design') node.style.removeProperty('--photo-mask');
    else node.style.setProperty('--photo-mask', mediaMasks[profile.mask]);
  }

  styleHero(node) {
    if (!node) return;
    const profile = this.profile('hero', node.dataset.asset);
    const { controls } = profile;
    const padding = controls.scroll && controls.parallax && profile.parallaxOn ? .11 * profile.parallax * controls.parallaxAmount / 10000 : 0;
    const base = this.mobile.matches ? [48, 32] : [50, 47];
    const { hero } = this.settings;
    const x = this.mobile.matches ? hero.mobileX : hero.desktopX;
    const y = this.mobile.matches ? hero.mobileY : hero.desktopY;
    const shiftX = (base[0] - x) * .11;
    const shiftY = (base[1] - y) * .11;
    node.style.setProperty('--reframe-x', shiftX + '%');
    node.style.setProperty('--reframe-y', shiftY + '%');
    const cropZoom = Math.max(Math.abs(shiftX), Math.abs(shiftY)) / 44;
    node.style.setProperty('--hero-zoom', 1 + cropZoom + Math.max((profile.scale - 100) * controls.scaleAmount / 10000, padding) * this.amount(profile));
    node.style.clipPath = mediaMasks[profile.mask] || '';
  }

  play(node, frames, profile, { duration = 1, delay = 0, easing, decorative = false, reversed = false } = {}) {
    if (!node?.animate || !this.enabled || !profile.controls?.enabled || !frames.length) return null;
    const speed = decorative ? (reversed ? profile.controls.reverseSpeed : profile.controls.speed) / 100 : 1;
    const time = Math.max(90, Math.min(1900, profile.duration * duration * (decorative ? 1.35 : 1) / speed));
    const offset = decorative ? ((profile.delay || 0) + delay) / speed : Math.min(delay, 150);
    try {
      const animation = node.animate(frames, { duration: time, delay: offset, easing: easing ?? cssEasing[profile.controls.easing], fill: 'backwards' });
      this.active.add(animation);
      Promise.resolve(animation.finished).then(() => this.active.delete(animation), () => this.active.delete(animation));
      return animation;
    } catch {
      return null;
    }
  }

  async finished(animation) {
    if (animation) await animation.finished?.catch(() => {});
  }

  flashFrames(profile, multiplier) {
    const [from, to] = profile.direction === 'right' ? [102, -26] : [-15, 110];
    return [
      { transform: 'translateX(' + from + '%)', opacity: 0 },
      { transform: 'translateX(' + (from + to) * .5 + '%)', opacity: .66 * this.amount(profile) * profile.controls.graphicAmount / 100 * multiplier, offset: .44 },
      { transform: 'translateX(' + to + '%)', opacity: 0 },
    ];
  }

  flashLayer(node) {
    const layer = document.createElement('span');
    layer.style.cssText = 'position:absolute;inset:0;z-index:3;pointer-events:none;background:var(--accent);clip-path:polygon(8% 0,13% 0,5% 100%,0 100%);opacity:0';
    node.append(layer);
    return layer;
  }

  flash(node, profile, multiplier = 1) {
    if (!this.amount(profile) || !profile.accentOn || !profile.controls.graphicAmount) return;
    const layer = this.flashLayer(node);
    const animation = this.play(layer, this.flashFrames(profile, multiplier), profile, { duration: .72, decorative: true });
    this.finished(animation).then(() => layer.remove());
  }

  transition(node, container, profile, mode, direction = profile.direction) {
    if (!this.transitions || !profile.controls.transitions || !profile.transitionOn || mode === 'none') return null;
    if (mode === 'lime') this.flash(container, { ...profile, direction });
    return this.play(node, transitionFrames(mode, direction, this.amount(profile)), profile, { duration: 1.08, decorative: true });
  }

  showHero(section, frame, { intro = true, delay = 0, preloader = false } = {}) {
    const profile = this.profile('hero', frame?.dataset.asset);
    this.styleHero(frame);
    const amount = this.amount(profile);
    if (!amount) return;
    const playPhase = (role, node, frames, offset = 0) => {
      const [start, end] = phaseFor(profile, role, offset);
      return this.play(node, frames, profile, {
        delay: delay + start * profile.duration / 100,
        duration: (end - start) / 100,
        decorative: true,
      });
    };
    if (frame && profile.photoOn && profile.photo !== 'none') {
      const picture = frame.querySelector('picture');
      const image = picture?.querySelector('img');
      const reveal = () => {
        if (!frame.isConnected || !this.amount(profile) || !image.naturalWidth) return;
        const plate = document.createElement('span');
        plate.className = 'hero-photo-plate';
        plate.style.backgroundImage = 'url(' + JSON.stringify(image.currentSrc || image.src) + ')';
        frame.prepend(plate);
        const animation = playPhase('photo', picture, photoFrames(profile.photo, profile.direction, amount * .88, profile.controls.scaleAmount / 100));
        if (!preloader && profile.photo === 'layered' && profile.accentOn && profile.controls.graphicAmount) {
          const beam = this.flashLayer(frame);
          this.finished(playPhase('accent', beam, this.flashFrames(profile, .7))).then(() => beam.remove());
        }
        this.finished(animation).then(() => plate.remove());
      };
      if (image?.naturalWidth) reveal();
      else if (image) imageReady(image).then(reveal).catch(() => {});
    }
    if (!intro) return;
    if (profile.accentOn && profile.controls.graphicAmount) {
      const graphic = amount * profile.controls.graphicAmount / 100;
      for (const seam of section.querySelectorAll('[data-motion-accent]')) playPhase('accent', seam, accentFrames(seam, profile.direction, graphic));
    }
    if (profile.headingOn) {
      section.querySelectorAll('[data-hero-line]').forEach((line, index) => {
        playPhase('heading', line, titleFrames(profile.heading, profile.direction, amount), index * 8);
      });
    }
    if (profile.copyOn) {
      section.querySelectorAll('[data-intro]:not([data-book])').forEach((node, index) => {
        playPhase('copy', node, [{ opacity: .46, transform: translation(profile.direction, 14 * amount) }, { opacity: 1, transform: 'none' }], index * 5);
      });
    }
    if (profile.controlsOn) {
      for (const node of [document.querySelector('[data-navigation]'), ...section.querySelectorAll('[data-book]')]) {
        playPhase('controls', node, [{ opacity: .84, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }]);
      }
    }
  }

  buildTracks() {
    for (const track of this.tracks) {
      track.animation?.cancel();
      track.layer?.remove();
    }
    this.tracks = [];
    this.groups = [];
    for (const section of this.sections) {
      for (const key of ['progress', 'exit', 'carry']) section.style.removeProperty('--motion-' + key);
    }
    if (!this.enabled || !this.policy.scroll) return;

    for (const section of this.sections) {
      const id = section.dataset.motionSection;
      const profile = this.profile(section);
      if (!profile.controls.enabled || !profile.controls.scroll) continue;
      const amount = this.amount(profile);
      if (!amount) continue;
      const graphic = amount * profile.controls.graphicAmount / 100;
      const group = { id, section, profile, tracks: [], current: null, target: 0, exit: 0, seen: false, lastPaint: {} };
      this.groups.push(group);
      const register = (role, node, anchor, frames, options = {}) => {
        if (!node || !frames.length) return;
        const settings = options.profile || profile;
        const forward = phaseFor(settings, role, options.offset || 0, profile.duration);
        const handoff = this.transitions && settings.controls.transitions && settings.transitionOn && settings.transition !== 'none';
        const transition = handoff ? options.exit : null;
        const keyframes = trackFrames(frames, transition);
        const track = { group, role, node, anchor, keyframes, forward, duration: settings.duration, ...options, exit: Boolean(transition) };
        group.tracks.push(track);
        this.tracks.push(track);
      };
      if (id === 'hero') continue;

      const mediaInSection = [...section.querySelectorAll('[data-media]')];
      mediaInSection.forEach((media, index) => {
        const artwork = this.profile(media);
        const explicit = this.settings.photoEffects[`${id}:${media.dataset.asset}`]?.photo;
        const effect = explicit || media.dataset.media || artwork.photo;
        if (!artwork.photoOn || effect === 'none') return;
        const secondary = Boolean(index) || media.hasAttribute('data-motion-secondary');
        const role = secondary ? 'secondary' : 'photo';
        const direction = secondary && !this.settings.photoEffects[`${id}:${media.dataset.asset}`]?.direction
          ? opposite(artwork.direction) : artwork.direction;
        const image = media.querySelector('img');
        const node = media.querySelector('.media-reveal') || media;
        const travel = (secondary ? 13 : 26) * amount * Math.max(.22, Math.abs(profile.link) / 100);
        register(role, node, media, photoFrames(effect, direction, this.amount(artwork), artwork.controls.scaleAmount / 100), {
          image, profile: artwork, offset: Math.max(0, index - 1) * 5,
          exit: { transform: translation(opposite(direction), travel) + ' scale(' + (1 + amount * .046 * artwork.controls.scaleAmount / 100) + ')', opacity: 1 - amount * .16 },
        });
        if ((effect === 'layered' || effect === 'shutters' || profile.lead === 'accent') && artwork.accentOn && graphic > 0) {
          const layer = this.flashLayer(media);
          register('accent', layer, media, this.flashFrames({ ...artwork, direction }, secondary ? .43 : .72), { image, layer, offset: secondary ? 14 : 0 });
        }
      });
      if (profile.headingOn && profile.heading !== 'none') {
        for (const heading of section.querySelectorAll('[data-heading]')) {
          headingParts(heading, profile.heading).forEach((part, index) => {
            register('heading', part, heading.parentElement, titleFrames(profile.heading, profile.direction, amount), {
              offset: Math.min(index, 6) * (profile.heading === 'words' ? 3 : 6),
              exit: { transform: translation(opposite(profile.direction), 12 * amount), opacity: 1 - .13 * amount },
            });
          });
        }
      }
      if (profile.copyOn) {
        section.querySelectorAll('[data-copy], [data-stagger]').forEach((part, index) => {
          const distance = Math.min(20 * amount, 14);
          register('copy', part, part.parentElement, [
            { opacity: 1 - .55 * amount, transform: translation(profile.direction, distance) },
            { opacity: 1, transform: 'none' },
          ], { offset: (index % 4) * 4 });
        });
      }
      if (profile.accentOn && graphic > 0) {
        for (const slash of section.querySelectorAll('[data-slash], [data-motion-accent]')) {
          const handoffDirection = profile.link < 0 ? opposite(profile.direction) : profile.direction;
          register('accent', slash, slash.parentElement, accentFrames(slash, handoffDirection, graphic), {
            exit: { transform: translation(opposite(handoffDirection), 38 * graphic) },
          });
        }
        for (const edge of section.querySelectorAll('[data-boundary]')) {
          register('boundary', edge, section, [
            { opacity: 1 - graphic * .38, transform: `scaleY(${1 - graphic * .62})` },
            { opacity: 1, transform: 'none' },
          ], { exit: { transform: `scaleY(${1 - graphic * .21})` } });
        }
      }
      if (profile.backgroundOn) {
        for (const background of section.querySelectorAll('[data-motion-background]')) {
          register('background', background, section, [
            { filter: `brightness(${1 - amount * .48}) saturate(${1 - amount * .32})` },
            { filter: 'brightness(1) saturate(1)' },
          ], { exit: { filter: `brightness(${1 - amount * .29}) saturate(${1 - amount * .13})` } });
        }
      }
      if (profile.controlsOn) {
        for (const control of section.querySelectorAll('[data-motion-controls]')) {
          register('controls', control, control.parentElement, [
            { opacity: 1 - .18 * amount, transform: translation(profile.direction, 7 * amount) },
            { opacity: 1, transform: 'none' },
          ]);
        }
      }
    }
  }

  measure(scroll, height) {
    const documentEnd = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    for (const group of this.groups) {
      const bounds = group.section.getBoundingClientRect();
      group.top = bounds.top + scroll;
      group.height = bounds.height;
      const targets = group.tracks.filter(track => track.role === group.profile.lead).map(track => track.anchor);
      const leader = targets.find(node => node !== group.section);
      const leadBounds = leader?.getBoundingClientRect();
      const leadTop = leadBounds ? clamp(leadBounds.top - bounds.top, 0, height * .18) : 0;
      group.range = compositionRanges(group.top + leadTop, group.height, height, documentEnd, group.profile.controls, group.top + group.height);
      for (const track of group.tracks) {
        const rect = track.anchor.getBoundingClientRect();
        track.top = rect.top + scroll;
        track.height = rect.height;
        const late = track.top - group.top - leadTop;
        // A second screen within a long section plays the same score when it approaches the viewport.
        const nextScreen = late > height * .64 ? Math.floor(late / (height * .64)) * height * .43 : 0;
        track.range = nextScreen
          ? compositionRanges(group.top + leadTop + nextScreen, track.height, height, documentEnd, group.profile.controls, group.top + group.height)
          : group.range;
      }
    }
    for (const item of this.parallax) {
      const bounds = item.node.getBoundingClientRect();
      item.top = bounds.top + scroll;
      item.height = bounds.height;
      item.asset = null;
    }
    this.viewport = height;
    this.documentEnd = documentEnd;
    this.needsMeasure = false;
  }

  inspection() {
    if (this.needsMeasure) this.measure(window.scrollY, window.visualViewport?.height || innerHeight);
    return {
      viewport: this.viewport, documentEnd: this.documentEnd,
      groups: this.groups.map(({ id, top, height, range }) => ({ id, top, height, ...range })),
    };
  }

  advance(track, scroll, height, elapsed, direction) {
    const margin = height * .58;
    const top = track.top - scroll;
    if (top > height + margin || top + track.height < -margin || (track.image && !track.image.naturalWidth)) {
      if (track.current !== undefined) {
        track.animation?.cancel();
        track.current = undefined;
        track.reveal = undefined;
        track.departure = undefined;
        track.movement = undefined;
        track.turn = undefined;
      }
      return false;
    }
    const { profile, group } = track;
    const settings = profile || group.profile;
    const controls = group.profile.controls;
    const reverse = direction < 0 && controls.reverse;
    const separateTiming = reverse && controls.reverseTiming;
    const progress = takeDirection(ramp(scroll, reverse ? track.range.reverse : track.range.forward), settings.duration, controls, reverse);
    let target = phaseProgress(progress, track.forward, separateTiming ? controls.reverseEasing : controls.easing, reverse);
    if (reverse) target = 1 - (1 - target) * controls.reverseIntensity / 100;
    if (!controls.reverse || (group.seen && !settings.repeat)) {
      const next = phaseProgress(ramp(scroll, track.range.forward), track.forward, controls.easing);
      target = Math.max(track.revealed || 0, next);
    }
    target = followDirection(track, target, direction, track.reveal);
    track.revealed = Math.max(track.revealed || 0, target);
    const departure = track.exit ? smooth(ramp(scroll, track.range.exit)) : 0;
    if (target === track.reveal && departure === track.departure) return false;
    if (!track.animation) {
      try {
        track.animation = track.node.animate(track.keyframes, { duration: track.duration, easing: 'linear', fill: 'both' });
        track.animation.pause();
        track.animation.finished.catch(() => {});
      } catch {
        track.animation = null;
        return false;
      }
    } else if (track.current === undefined) {
      track.animation.pause();
      track.animation.finished.catch(() => {});
    }
    const speed = direction < 0 ? controls.reverseSpeed : controls.speed;
    const smoothing = separateTiming ? controls.reverseSmoothing : controls.smoothing;
    const delay = smoothing === 0 ? 0 : (30 + settings.duration * smoothing / 100) * 100 / speed;
    const visible = top < height * .27 && target > (track.reveal ?? target) + .36;
    const reveal = track.reveal === undefined || !delay ? target : approachProgress(track.reveal, target, elapsed, delay * (visible ? .45 : 1));
    const leaving = track.departure === undefined || !delay ? departure : approachProgress(track.departure, departure, elapsed, delay * .68);
    track.reveal = reveal;
    track.departure = leaving;
    track.current = track.exit ? (reveal + leaving) * .5 : reveal;
    track.animation.currentTime = track.current * track.duration;
    return reveal !== target || leaving !== departure;
  }

  scheduleScroll() {
    if (this.raf || document.hidden || this.root.classList.contains('overlay-open')) return;
    this.raf = requestAnimationFrame(now => {
      this.raf = 0;
      if (document.hidden || this.root.classList.contains('overlay-open')) return;
      const viewport = window.visualViewport;
      const layoutScroll = window.scrollY;
      const scroll = layoutScroll + (viewport?.offsetTop || 0);
      const height = viewport?.height || innerHeight;
      if (this.needsMeasure) this.measure(layoutScroll, height);
      const delta = scroll - (this.lastScroll ?? scroll);
      const direction = Math.abs(delta) > .3 ? Math.sign(delta) : this.direction || 1;
      this.direction = direction;
      this.lastScroll = scroll;
      const elapsed = this.lastFrame ? clamp(now - this.lastFrame, 1, 34) : 16;
      this.lastFrame = now;
      let moving = false;
      let previous = null;
      for (const group of this.groups) {
        const { controls } = group.profile;
        const near = group.top - scroll < height * 1.65 && group.top + group.height - scroll > -height * .65;
        if (near) {
          const reversed = direction < 0 && controls.reverse;
          const sample = takeDirection(ramp(scroll, reversed ? group.range.reverse : group.range.forward), group.profile.duration, controls, reversed);
          group.target = reversed ? 1 - (1 - sample) * controls.reverseIntensity / 100 : sample;
          if (!controls.reverse || (group.seen && !group.profile.repeat)) group.target = Math.max(group.current ?? 0, group.target);
          group.target = followDirection(group, group.target, direction, group.current);
          const smoothing = reversed && controls.reverseTiming ? controls.reverseSmoothing : controls.smoothing;
          const time = (40 + group.profile.duration * smoothing / 100) * 100 / (reversed ? controls.reverseSpeed : controls.speed);
          group.current = group.current === null || !smoothing ? group.target : approachProgress(group.current, group.target, elapsed, time);
          group.exit = smooth(ramp(scroll, group.range.exit));
          if (group.current >= .998 && direction > 0) group.seen = true;
          if (group.current !== group.target) moving = true;
          const arrival = Math.sin(Math.PI * smooth(Math.min(1, group.current * 1.15)));
          const relay = previous?.exit && previous.top + previous.height > scroll - height * .18 ? previous.exit : 0;
          const carry = Math.max(arrival, relay * .67) * Math.abs(group.profile.link) / 100 * controls.graphicAmount / 100;
          for (const [key, value] of Object.entries({ progress: group.current, exit: group.exit, carry })) {
            const rounded = Math.round(value * 1000) / 1000;
            if (group.lastPaint[key] === rounded) continue;
            group.lastPaint[key] = rounded;
            group.section.style.setProperty('--motion-' + key, rounded);
          }
        } else {
          group.current = null;
          group.exit = 0;
          group.movement = 0;
          group.turn = null;
        }
        for (const track of group.tracks) if (this.advance(track, scroll, height, elapsed, direction)) moving = true;
        previous = group;
      }
      for (const item of this.parallax) {
        const top = item.top - scroll;
        if (top >= height * 1.25 || top + item.height <= -height * .25) continue;
        const asset = item.hero ? item.node.querySelector('[data-hero-frame] + .hero-shade')?.previousElementSibling?.dataset.asset : item.node.dataset.asset;
        if (item.asset !== asset || !item.profile) {
          item.asset = asset;
          item.profile = this.profile(item.node, asset);
        }
        const { profile } = item;
        const active = this.enabled && profile.controls.enabled && profile.controls.scroll && profile.controls.parallax && profile.parallaxOn;
        const fraction = item.hero ? clamp(-top / Math.max(1, item.height), 0, 1)
          : clamp((height * .5 - top - item.height * .5) / (height * .65), -1, 1);
        const amplitude = Math.min(item.hero ? 46 : 53, item.height * .115);
        const shift = active ? Math.round(fraction * amplitude * this.amount(profile) * profile.parallax * profile.controls.parallaxAmount / 100) / 100 : 0;
        if (shift !== item.value) {
          item.value = shift;
          item.node.style.setProperty(item.hero ? '--hero-scroll' : '--photo-shift', shift + 'px');
        }
      }
      if (moving) this.scheduleScroll();
      else this.lastFrame = 0;
    });
  }

  panel(node, section, entering, variant) {
    const profile = this.profile(section);
    if (!this.transitions || !profile.controls.transitions || !profile.transitionOn || profile.transition === 'none') return null;
    const mask = variant === 'menu'
      ? [{ clipPath: 'polygon(0 0,100% 0,100% 4%,0 27%)' }, { clipPath: full }]
      : [{ opacity: .25, transform: 'translateY(25px) scale(.975)' }, { opacity: 1, transform: 'none' }];
    const frames = entering ? mask : variant === 'menu' ? [...mask].reverse() : [{ opacity: 1 }, { opacity: 0 }];
    return this.play(node, frames, profile, { duration: (entering ? 350 : 210) / profile.duration, easing: settle });
  }

  calendar(node, direction) {
    const profile = this.profile('booking');
    if (!this.transitions || !profile.controls.transitions || !profile.transitionOn || profile.transition === 'none') return;
    this.play(node, transitionFrames(profile.transition, direction, this.amount(profile)), profile, { duration: 270 / profile.duration });
  }
}
