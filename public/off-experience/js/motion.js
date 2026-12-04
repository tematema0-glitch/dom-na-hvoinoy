import { imageReady, sectionProfile } from './config.js';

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

export function photoFrames(name, direction, amount) {
  const translate = translation(direction, 55 * amount);
  const origin = { left: '12% 50%', right: '88% 50%', up: '50% 85%', down: '50% 15%' }[direction];
  switch (name) {
    case 'diagonal': return [{ clipPath: diagonal(direction, amount), transform: translate }, { clipPath: full, transform: 'none' }];
    case 'strip': return [{ clipPath: 'inset(' + 47 * amount + '% 0% ' + 47 * amount + '% 0%)', transform: translate + ' scaleY(1.11)' }, { clipPath: noMask, transform: 'none' }];
    case 'layered': return [{ clipPath: diagonal(direction, amount * .78), opacity: .55, transform: translate + ' scale(' + (1 + .13 * amount) + ')'  }, { clipPath: full, opacity: 1, transform: 'none' }];
    case 'zoom': return [{ transform: translation(direction, 19 * amount) + ' scale(' + (1 + .24 * amount) + ')', transformOrigin: origin, opacity: 1 - .22 * amount }, { transform: 'none', opacity: 1 }];
    case 'shutters': return [{ clipPath: 'inset(0% ' + 48 * amount + '% 0% ' + 48 * amount + '%)', transform: translate + ' scaleX(1.14)' }, { clipPath: noMask, transform: 'none' }];
    case 'iris': return [{ clipPath: 'circle(' + (70 - 64 * amount) + '% at ' + origin + ')' }, { clipPath: 'circle(130% at ' + origin + ')' }];
    case 'rise': return [{ clipPath: 'inset(' + 64 * amount + '% 0% 0% 0%)', transform: translate, opacity: .78 }, { clipPath: noMask, transform: 'none', opacity: 1 }];
    case 'exposure': return [{ filter: 'brightness(' + (1 - .65 * amount) + ') saturate(.38)', transform: translation(direction, 13 * amount) }, { filter: 'brightness(1) saturate(1)', transform: 'none' }];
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
    case 'drift': return [{ opacity: .28, transform: translation(direction, 45 * amount) }, { opacity: 1, transform: 'none' }];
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
  const lines = Array.from(heading.children);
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
const photoDuration = duration => clamp(duration * 1.35, 1000, 1400);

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
    return sectionProfile(this.settings, id, photo ?? node?.dataset?.asset);
  }

  update(settings, { replay = false } = {}) {
    this.settings = settings;
    const { global, hero } = settings;
    const device = this.mobile.matches ? global.mobile : global.desktop;
    this.strength = global.enabled && !this.reduced.matches ? global.intensity * device / 10000 : 0;
    this.enabled = this.strength > 0 && typeof Element.prototype.animate === 'function';
    this.transitions = this.enabled && global.transitions;
    this.interactive = this.enabled && global.cursor && this.pointer.matches;
    this.root.style.setProperty('--accent', global.accent);
    this.root.style.setProperty('--hero-dark', hero.dark / 100);
    this.root.style.setProperty('--motion-strength', this.strength);
    this.root.style.setProperty('--ui-time', (this.enabled ? Math.round(330 * this.strength * 100 / global.speed) : 0) + 'ms');
    this.root.classList.toggle('motion-off', !this.enabled);
    this.root.classList.toggle('cursor-off', !this.interactive);
    this.root.classList.toggle('scroll-off', !global.scroll);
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
    const shift = this.enabled && this.settings.global.parallax && profile.parallaxOn && this.settings.global.scroll ? profile.parallax / 100 : 0;
    node.style.setProperty('--photo-zoom', 1 + Math.max((profile.scale - 100) / 100, shift * .11) * this.strength);
    if (profile.mask === 'design') node.style.removeProperty('--photo-mask');
    else node.style.setProperty('--photo-mask', mediaMasks[profile.mask]);
  }

  styleHero(node) {
    if (!node) return;
    const profile = this.profile('hero', node.dataset.asset);
    const padding = this.enabled && this.settings.global.scroll && this.settings.global.parallax && profile.parallaxOn ? .11 * profile.parallax / 100 : 0;
    const base = this.mobile.matches ? [48, 32] : [50, 47];
    const { hero } = this.settings;
    const x = this.mobile.matches ? hero.mobileX : hero.desktopX;
    const y = this.mobile.matches ? hero.mobileY : hero.desktopY;
    const shiftX = (base[0] - x) * .11;
    const shiftY = (base[1] - y) * .11;
    node.style.setProperty('--reframe-x', shiftX + '%');
    node.style.setProperty('--reframe-y', shiftY + '%');
    const cropZoom = Math.max(Math.abs(shiftX), Math.abs(shiftY)) / 44;
    node.style.setProperty('--hero-zoom', 1 + cropZoom + Math.max((profile.scale - 100) / 100, padding) * this.strength);
    node.style.clipPath = mediaMasks[profile.mask] || '';
  }

  play(node, frames, profile, { duration = 1, delay = 0, easing = ease, decorative = false } = {}) {
    if (!node?.animate || !this.enabled || !frames.length) return null;
    const speed = decorative ? this.settings.global.speed / 100 : 1;
    const time = Math.max(90, Math.min(1900, profile.duration * duration * (decorative ? 1.35 : 1) / speed));
    const offset = ((profile.delay || 0) + delay) / speed;
    try {
      const animation = node.animate(frames, { duration: time, delay: offset, easing, fill: 'backwards' });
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
      { transform: 'translateX(' + (from + to) * .5 + '%)', opacity: .6 * this.strength * multiplier, offset: .44 },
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
    if (!this.enabled || !profile.accentOn) return;
    const layer = this.flashLayer(node);
    const animation = this.play(layer, this.flashFrames(profile, multiplier), profile, { duration: .72, decorative: true });
    this.finished(animation).then(() => layer.remove());
  }

  transition(node, container, profile, mode, direction = profile.direction) {
    if (!this.transitions || !profile.transitionOn || mode === 'none') return null;
    if (mode === 'lime') this.flash(container, { ...profile, direction });
    return this.play(node, transitionFrames(mode, direction, this.strength), profile, { duration: 1.08, decorative: true });
  }

  showHero(section, frame, { intro = true } = {}) {
    const profile = this.profile('hero', frame?.dataset.asset);
    this.styleHero(frame);
    if (!this.enabled) return;
    if (frame && profile.photoOn && profile.photo !== 'none') {
      const picture = frame.querySelector('picture');
      const image = picture?.querySelector('img');
      if (image) imageReady(image).then(() => {
        if (!frame.isConnected || !this.enabled || !image.naturalWidth) return;
        // A dim view stays behind the aperture while the photo moves.
        const plate = document.createElement('span');
        plate.className = 'hero-photo-plate';
        plate.style.backgroundImage = 'url(' + JSON.stringify(image.currentSrc || image.src) + ')';
        frame.prepend(plate);
        const animation = this.play(picture, photoFrames(profile.photo, profile.direction, this.strength * .84), profile, { decorative: true });
        if (profile.photo === 'layered') this.flash(frame, profile, .6);
        this.finished(animation).then(() => plate.remove());
      }).catch(() => {});
    }
    if (!intro) return;
    if (profile.headingOn) {
      section.querySelectorAll('[data-hero-line]').forEach((line, index) => {
        this.play(line, titleFrames(profile.heading, profile.direction, this.strength), profile, { delay: 130 + index * 108, duration: .82, decorative: true });
      });
      if (profile.accentOn && profile.heading !== 'none') {
        const word = section.querySelector('.accent.line');
        this.play(word, [{ clipPath: diagonal('left', this.strength), filter: 'brightness(1.9)' }, { clipPath: 'polygon(-4% -11%,107% -11%,107% 116%,-4% 116%)', filter: 'brightness(1)' }], profile, { delay: 213, duration: .95, decorative: true });
      }
    }
    if (profile.copyOn) {
      section.querySelectorAll('[data-intro]').forEach((node, index) => {
        this.play(node, [{ opacity: .15, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], profile, { delay: 80 + index * 140, duration: .66, decorative: true });
      });
      this.play(document.querySelector('[data-navigation]'), [{ opacity: .1, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], profile, { duration: .62, decorative: true });
    }
  }

  buildTracks() {
    for (const track of this.tracks) {
      track.animation?.cancel();
      track.layer?.remove();
    }
    this.tracks.length = 0;
    if (!this.enabled || !this.settings.global.scroll) return;
    const register = (node, anchor, frames, duration, { delay = 0, layer = null, image = null } = {}) => {
      if (!frames.length) return;
      this.tracks.push({
        node, anchor, frames, duration, delay, image, layer, animation: null, current: null,
        range: null, top: 0, height: 0, target: 0,
      });
    };
    const amount = this.strength;
    for (const media of this.media) {
      const profile = this.profile(media);
      const choice = media.dataset.media || profile.photo;
      if (!profile.photoOn || choice === 'none') continue;
      const duration = photoDuration(profile.duration);
      const image = media.querySelector('img');
      const trackNode = media.querySelector('.media-reveal') || media;
      register(trackNode, media, photoFrames(choice, profile.direction, amount), duration, { image });
      if (choice === 'layered' && profile.accentOn) {
        const layer = this.flashLayer(media);
        register(layer, media, this.flashFrames(profile, .55), duration, { image, layer });
      }
    }
    for (const section of this.sections) {
      if (section.dataset.motionSection === 'hero') continue;
      const profile = this.profile(section);
      const copyArea = section.querySelector('.welcome-copy, .chapter-copy, .wide-heading, .fireside-copy, .booking-copy, .footer-message');
      if (copyArea && this.transitions && profile.transitionOn && profile.transition !== 'none') {
        const frames = profile.transition === 'lime'
          ? [{ opacity: .64, transform: translation(profile.direction, 24 * amount) }, { opacity: 1, transform: 'none' }]
          : transitionFrames(profile.transition, profile.direction, amount);
        register(copyArea, copyArea, frames, photoDuration(profile.duration));
      }
      if (profile.headingOn && profile.heading !== 'none') {
        for (const heading of section.querySelectorAll('[data-heading]')) {
          headingParts(heading, profile.heading).forEach((part, index) => {
            register(part, part, titleFrames(profile.heading, profile.direction, amount),
              clamp(profile.duration * 1.2, 850, 1200), { delay: Math.min(index, 4) * 120 });
          });
        }
      }
      if (profile.copyOn) {
        for (const copy of section.querySelectorAll('[data-copy]')) {
          register(copy, copy, [
            { clipPath: 'inset(0% ' + 80 * amount + '% 0% 0%)', opacity: .55 },
            { clipPath: noMask, opacity: 1 },
          ], 930, { delay: 120 });
        }
        section.querySelectorAll('[data-stagger]').forEach((part, index) => {
          register(part, part, [{ opacity: .15, transform: 'translateY(' + 28 * amount + 'px)' }, { opacity: 1, transform: 'none' }],
            930, { delay: (index % 3) * 110 });
        });
      }
      if (profile.accentOn) {
        for (const slash of section.querySelectorAll('[data-slash]')) {
          const angled = slash.classList.contains('slash');
          const hidden = angled ? 'polygon(62% 0,100% 0,100% 0,62% 0)' : 'inset(0% 0% 100% 0%)';
          const visible = angled ? getComputedStyle(slash).clipPath : noMask;
          register(slash, slash, [
            { opacity: 0, clipPath: hidden, transform: 'scaleY(.38)' },
            { opacity: 1, clipPath: visible, transform: 'none' },
          ], 950);
        }
        for (const edge of section.querySelectorAll('[data-boundary]')) {
          register(edge, edge, [{ transform: 'scaleY(.12) scaleX(.84)' }, { transform: 'none' }], 1200);
        }
      }
    }
  }

  measure(scroll, height) {
    // Neutralize transforms in the same frame as measuring so the projected range never follows its animated element.
    for (const track of this.tracks) if (track.animation) track.animation.currentTime = track.duration;
    const end = Math.max(0, document.documentElement.scrollHeight - innerHeight);
    for (const track of this.tracks) {
      const bounds = track.anchor.getBoundingClientRect();
      track.top = bounds.top + scroll;
      track.height = bounds.height;
      track.range = activationRange(track.top, bounds.height, height, end);
    }
    for (const item of this.parallax) {
      const bounds = item.node.getBoundingClientRect();
      item.top = bounds.top + scroll;
      item.height = bounds.height;
      item.asset = null;
    }
    for (const track of this.tracks) if (track.animation) track.animation.currentTime = track.current * track.duration;
    this.needsMeasure = false;
  }

  advance(track, scroll, height, elapsed) {
    const margin = height * .7;
    const top = track.top - scroll;
    const near = top < height + margin && top + track.height > -margin;
    const { start, distance } = track.range;
    const stagger = Math.min(.34, track.delay / track.duration);
    let target = clamp(((scroll - start) / distance - stagger) / (1 - stagger), 0, 1);
    if (scroll < start) target = 0;
    if (!this.settings.global.reverse) {
      target = Math.max(track.target, target);
    }
    track.target = target;
    if (!near) {
      if (track.animation) {
        track.animation.cancel();
        track.animation = null;
      }
      track.current = null;
      return false;
    }
    if (track.image && !track.image.naturalWidth) return false;
    if (!track.animation) {
      try {
        track.animation = track.node.animate(track.frames, { duration: track.duration, easing: ease, fill: 'both' });
        track.animation.pause();
        Promise.resolve(track.animation.finished).catch(() => {});
      } catch {
        track.animation = null;
        return false;
      }
      track.current = target;
    }
    // After a large jump, a visible element must settle before it can leave a hole in the viewport.
    const duration = top < height * .35 && target > track.current + .5 ? track.duration * .35 : track.duration;
    const next = approachProgress(track.current, target, elapsed, duration * 100 / this.settings.global.speed);
    track.current = next;
    track.animation.currentTime = next * track.duration;
    return next !== target;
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
      const { global } = this.settings;
      if (this.needsMeasure) this.measure(layoutScroll, height);
      const elapsed = this.lastFrame ? clamp(now - this.lastFrame, 1, 34) : 16;
      this.lastFrame = now;
      let moving = false;
      for (const track of this.tracks) if (this.advance(track, scroll, height, elapsed)) moving = true;
      for (const item of this.parallax) {
        const top = item.top - scroll;
        const asset = item.hero ? item.node.querySelector('[data-hero-frame] + .hero-shade')?.previousElementSibling?.dataset.asset : item.node.dataset.asset;
        if (item.asset !== asset || !item.profile) {
          item.asset = asset;
          item.profile = this.profile(item.node, asset);
        }
        const active = this.enabled && global.scroll && global.parallax && item.profile.parallaxOn;
        const fraction = item.hero ? clamp(-top / Math.max(1, item.height), 0, 1)
          : clamp((height * .5 - top - item.height * .5) / (height * .65), -1, 1);
        const amplitude = Math.min(item.hero ? 46 : 53, item.height * .115);
        const shift = active ? Math.round(fraction * amplitude * this.strength * item.profile.parallax) / 100 : 0;
        if (shift !== item.value && (top < height * 1.2 && top + item.height > -height * .2 || !active)) {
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
    if (!this.transitions || !profile.transitionOn || profile.transition === 'none') return null;
    const mask = variant === 'menu'
      ? [{ clipPath: 'polygon(0 0,100% 0,100% 4%,0 27%)' }, { clipPath: full }]
      : [{ opacity: .25, transform: 'translateY(25px) scale(.975)' }, { opacity: 1, transform: 'none' }];
    const frames = entering ? mask : variant === 'menu' ? [...mask].reverse() : [{ opacity: 1 }, { opacity: 0 }];
    return this.play(node, frames, profile, { duration: (entering ? 350 : 210) / profile.duration, easing: settle });
  }

  calendar(node, direction) {
    const profile = this.profile('booking');
    if (!this.transitions || !profile.transitionOn || profile.transition === 'none') return;
    this.play(node, transitionFrames(profile.transition, direction, this.strength), profile, { duration: 270 / profile.duration });
  }
}
