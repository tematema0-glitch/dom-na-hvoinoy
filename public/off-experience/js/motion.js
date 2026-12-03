import { sectionProfile } from './config.js';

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
  image.getAnimations().forEach(animation => animation.cancel());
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

export class MotionEngine {
  constructor(settings) {
    this.root = document.documentElement;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.mobile = matchMedia('(max-width: 700px)');
    this.pointer = matchMedia('(pointer: fine) and (hover: hover)');
    this.sections = Array.from(document.querySelectorAll('[data-motion-section]'));
    this.media = Array.from(document.querySelectorAll('[data-media]'));
    this.parallax = new Set();
    this.active = new Set();
    this.seen = new WeakSet();
    this.currentlyVisible = new Set();
    this.raf = 0;
    this.refresh = () => {
      this.update(this.settings);
      document.dispatchEvent(new Event('motion:policy'));
    };
    for (const query of [this.reduced, this.mobile, this.pointer]) query.addEventListener('change', this.refresh);

    this.observer = new IntersectionObserver(entries => this.onIntersect(entries), { rootMargin: '0px 0px -8% 0px', threshold: 0 });
    this.parallaxObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.parallax.add(entry.target);
        else this.parallax.delete(entry.target);
      }
      this.scheduleScroll();
    }, { rootMargin: '10% 0px' });
    for (const node of [...this.sections, ...this.media]) this.observer.observe(node);
    for (const node of document.querySelectorAll('[data-parallax], .hero')) this.parallaxObserver.observe(node);

    addEventListener('scroll', () => this.scheduleScroll(), { passive: true });
    addEventListener('resize', () => this.scheduleScroll(), { passive: true });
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
    this.enabled = this.strength > 0;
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
    this.scheduleScroll();
    if (replay) this.replayVisible();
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

  play(node, frames, profile, { duration = 1, delay = 0, easing = ease } = {}) {
    if (!node?.animate || !this.enabled || !frames.length) return null;
    const speed = this.settings.global.speed / 100;
    const time = Math.max(90, Math.min(2000, profile.duration * duration / speed));
    const offset = (profile.delay + delay) / speed;
    const animation = node.animate(frames, { duration: time, delay: offset, easing, fill: 'backwards' });
    this.active.add(animation);
    animation.finished.then(() => this.active.delete(animation), () => this.active.delete(animation));
    return animation;
  }

  async finished(animation) {
    if (animation) await animation.finished.catch(() => {});
  }

  slash(node, profile) {
    this.play(node, [{ opacity: 0, clipPath: 'inset(0% 0% 100% 0%)', transform: 'scaleY(.38)' }, { opacity: 1, clipPath: noMask, transform: 'none' }], profile, { duration: .6 });
  }

  photo(node, profile, mode) {
    const target = node.querySelector('.media-reveal') || node;
    const choice = mode || profile.photo;
    if (!profile.photoOn || choice === 'none') return;
    this.play(target, photoFrames(choice, profile.direction, this.strength), profile);
    if (choice === 'layered') this.flash(node, profile, .55);
    const section = node.closest('[data-motion-section]')?.dataset.motionSection;
    const override = this.settings.photoEffects[section + ':' + node.dataset.asset]?.transition;
    if (override && section !== 'gallery') this.transition(node, node, profile, override);
  }

  flash(node, profile, multiplier = 1) {
    if (!this.enabled || !profile.accentOn) return;
    const layer = document.createElement('span');
    layer.style.cssText = 'position:absolute;inset:0;z-index:3;pointer-events:none;background:var(--accent);clip-path:polygon(8% 0,13% 0,5% 100%,0 100%);opacity:0';
    node.append(layer);
    const shift = profile.direction === 'right' ? [102, -26] : [-15, 110];
    const animation = this.play(layer, [
      { transform: 'translateX(' + shift[0] + '%)', opacity: 0 },
      { transform: 'translateX(' + (shift[0] + shift[1]) * .5 + '%)', opacity: .6 * this.strength * multiplier, offset: .44 },
      { transform: 'translateX(' + shift[1] + '%)', opacity: 0 },
    ], profile, { duration: .72 });
    this.finished(animation).then(() => layer.remove());
  }

  transition(node, container, profile, mode, direction = profile.direction) {
    if (!this.transitions || !profile.transitionOn || mode === 'none') return null;
    if (mode === 'lime') this.flash(container, { ...profile, direction });
    return this.play(node, transitionFrames(mode, direction, this.strength), profile, { duration: .84 });
  }

  showHero(section, frame, { intro = true } = {}) {
    const profile = this.profile('hero', frame?.dataset.asset);
    this.styleHero(frame);
    if (!this.enabled) return;
    if (frame && profile.photoOn && profile.photo !== 'none') {
      const picture = frame.querySelector('picture');
      const image = picture?.querySelector('img');
      image?.decode().then(() => {
        if (!frame.isConnected || !this.enabled) return;
        // A dim view stays behind the aperture while the photo moves.
        const plate = document.createElement('span');
        plate.className = 'hero-photo-plate';
        plate.style.backgroundImage = 'url(' + JSON.stringify(image.currentSrc || image.src) + ')';
        frame.prepend(plate);
        const animation = this.play(picture, photoFrames(profile.photo, profile.direction, this.strength * .84), profile);
        if (profile.photo === 'layered') this.flash(frame, profile, .6);
        this.finished(animation).then(() => plate.remove());
      }).catch(() => {});
    }
    if (!intro) return;
    if (profile.headingOn) {
      section.querySelectorAll('[data-hero-line]').forEach((line, index) => {
        this.play(line, titleFrames(profile.heading, profile.direction, this.strength), profile, { delay: 130 + index * 108, duration: .82 });
      });
      if (profile.accentOn && profile.heading !== 'none') {
        const word = section.querySelector('.accent.line');
        this.play(word, [{ clipPath: diagonal('left', this.strength), filter: 'brightness(1.9)' }, { clipPath: 'polygon(-4% -11%,107% -11%,107% 116%,-4% 116%)', filter: 'brightness(1)' }], profile, { delay: 213, duration: .95 });
      }
    }
    if (profile.copyOn) {
      section.querySelectorAll('[data-intro]').forEach((node, index) => {
        this.play(node, [{ opacity: .15, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], profile, { delay: 80 + index * 140, duration: .66 });
      });
      this.play(document.querySelector('[data-navigation]'), [{ opacity: .1, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], profile, { duration: .62 });
    }
  }

  reveal(node) {
    const profile = this.profile(node);
    if (node.hasAttribute('data-media')) {
      const image = node.querySelector('img');
      if (image && !image.complete) {
        image.addEventListener('load', () => {
          if (this.currentlyVisible.has(node) && this.settings.global.scroll) this.photo(node, this.profile(node));
        }, { once: true });
      } else if (!image || image.naturalWidth) this.photo(node, profile);
      return;
    }
    if (node.dataset.motionSection === 'hero') {
      if (profile.repeat) this.showHero(node, Array.from(node.querySelectorAll('[data-hero-frame]')).at(-1));
      return;
    }
    const copyArea = node.querySelector('.welcome-copy, .chapter-copy, .wide-heading, .fireside-copy, .booking-copy, .footer-message');
    if (copyArea && profile.transitionOn && this.transitions && profile.transition !== 'none') {
      const mode = profile.transition;
      const frames = mode === 'lime'
        ? [{ opacity: .64, transform: translation(profile.direction, 24 * this.strength) }, { opacity: 1, transform: 'none' }]
        : transitionFrames(mode, profile.direction, this.strength);
      this.play(copyArea, frames, profile, { duration: .65 });
    }
    if (profile.headingOn && profile.heading !== 'none') {
      for (const heading of node.querySelectorAll('[data-heading]')) {
        headingParts(heading, profile.heading).forEach((part, index) => {
          this.play(part, titleFrames(profile.heading, profile.direction, this.strength), profile, { delay: index * 80, duration: .82 });
        });
      }
    }
    if (profile.copyOn) {
      for (const copy of node.querySelectorAll('[data-copy]')) {
        this.play(copy, [{ clipPath: 'inset(0% ' + 80 * this.strength + '% 0% 0%)', opacity: .55 }, { clipPath: noMask, opacity: 1 }], profile, { delay: 115, duration: .78 });
      }
      node.querySelectorAll('[data-stagger]').forEach((part, index) => {
        this.play(part, [{ opacity: .15, transform: 'translateY(' + 28 * this.strength + 'px)' }, { opacity: 1, transform: 'none' }], profile, { delay: index * 75, duration: .66 });
      });
    }
    if (profile.accentOn) {
      for (const slash of node.querySelectorAll('[data-slash]')) this.slash(slash, profile);
      for (const edge of node.querySelectorAll('[data-boundary]')) this.play(edge, [{ transform: 'scaleY(.12) scaleX(.84)' }, { transform: 'none' }], profile, { duration: 1.02 });
    }
  }

  onIntersect(entries) {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) {
        this.currentlyVisible.delete(target);
        continue;
      }
      this.currentlyVisible.add(target);
      if (!this.enabled || !this.settings.global.scroll) continue;
      if (this.seen.has(target) && !this.profile(target).repeat) continue;
      // Hero has its own startup timeline, independent of observer scheduling.
      if (target.dataset.motionSection !== 'hero' || this.seen.has(target)) this.reveal(target);
      this.seen.add(target);
    }
  }

  replayVisible() {
    if (!this.enabled) return;
    const hero = document.querySelector('.hero');
    if (hero && hero.getBoundingClientRect().bottom > 0) this.showHero(hero, Array.from(hero.querySelectorAll('[data-hero-frame]')).at(-1));
    if (this.settings.global.scroll) for (const node of this.currentlyVisible) {
      if (node !== hero) this.reveal(node);
    }
  }

  scheduleScroll() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      const { global } = this.settings;
      const active = this.enabled && global.scroll && global.parallax;
      const height = innerHeight;
      const pending = Array.from(this.parallax).map(node => {
        const hero = node.classList.contains('hero');
        const current = hero ? Array.from(node.querySelectorAll('[data-hero-frame]')).at(-1) || node.querySelector('[data-hero-frame]') : node;
        const profile = this.profile(node, current?.dataset.asset);
        const rect = node.getBoundingClientRect();
        const fraction = hero ? Math.max(0, Math.min(1, -rect.top / Math.max(1, rect.height)))
          : Math.max(-1, Math.min(1, (height * .5 - rect.top - rect.height * .5) / (height * .65)));
        const amplitude = Math.min(hero ? 46 : 53, rect.height * .115);
        const shift = active && profile.parallaxOn ? fraction * amplitude * this.strength * profile.parallax / 100 : 0;
        return [node, hero ? '--hero-scroll' : '--photo-shift', shift.toFixed(2) + 'px'];
      });
      for (const [node, name, value] of pending) node.style.setProperty(name, value);
    });
  }

  panel(node, section, entering, variant) {
    const profile = this.profile(section);
    if (!this.transitions || !profile.transitionOn || profile.transition === 'none') return null;
    const mask = variant === 'menu'
      ? [{ clipPath: 'polygon(0 0,100% 0,100% 4%,0 27%)' }, { clipPath: full }]
      : [{ opacity: .25, transform: 'translateY(25px) scale(.975)' }, { opacity: 1, transform: 'none' }];
    const frames = entering ? mask : variant === 'menu' ? [...mask].reverse() : [{ opacity: 1 }, { opacity: 0 }];
    return this.play(node, frames, profile, { duration: entering ? .63 : .32, easing: settle });
  }

  calendar(node, direction) {
    const profile = this.profile('booking');
    if (!this.transitions || !profile.transitionOn || profile.transition === 'none') return;
    this.play(node, transitionFrames(profile.transition, direction, this.strength), profile, { duration: .48 });
  }
}
