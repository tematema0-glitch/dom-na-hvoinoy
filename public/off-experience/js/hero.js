import { createImage, imageReady, PHOTOS } from './config.js';
import { $, $$ } from './dialog.js';

export function makeHero(engine) {
  const hero = $('.hero');
  const stage = $('[data-hero-stage]', hero);
  const controls = $('[data-hero-controls]', hero);
  const holder = $('[data-hero-steps]', hero);
  const count = $('[data-hero-count]', hero);
  const caption = $('[data-hero-caption]', hero);
  const pause = $('[data-hero-pause]', hero);
  const staticFrame = $('[data-hero-frame]', hero);
  const facade = staticFrame.cloneNode(true);
  const label = (index, items) => String(index + 1).padStart(2, '0') + ' / ' + String(items.length).padStart(2, '0');
  let settings;
  let items = [];
  let index = 0;
  let frame = staticFrame;
  let visible = true;
  let userPaused = false;
  let busy = false;
  let token = 0;
  let timer = 0;
  let remaining = 0;
  let deadline = 0;
  let warmup = 0;

  function addFrame(id) {
    if (id === 'facade') return facade.cloneNode(true);
    const next = document.createElement('div');
    next.className = 'hero-frame';
    next.dataset.heroFrame = '';
    next.dataset.asset = id;
    const picture = document.createElement('picture');
    const image = createImage(id, '100vw', 1280);
    image.alt = '';
    picture.append(image);
    next.append(picture);
    return next;
  }

  function playing() {
    return engine.transitions && engine.profile('hero', frame.dataset.asset).transitionOn
      && settings.hero.transition !== 'none' && items.length > 1 && !userPaused && visible && !document.hidden
      && !document.documentElement.classList.contains('overlay-open');
  }

  function setProgress(reset = false) {
    clearTimeout(timer);
    if (reset) remaining = settings.hero.duration;
    else if (deadline) remaining = Math.max(0, deadline - performance.now());
    deadline = 0;
    const active = playing() && !busy;
    const current = $('[aria-current="true"] .hero-step-track', controls);
    pause.hidden = items.length < 2 || !engine.transitions || !engine.profile('hero', frame.dataset.asset).transitionOn || settings.hero.transition === 'none';
    pause.toggleAttribute('data-paused', userPaused);
    pause.setAttribute('aria-label', userPaused ? 'Возобновить смену кадров' : 'Поставить смену кадров на паузу');
    pause.setAttribute('aria-pressed', String(userPaused));
    holder.style.setProperty('--progress-state', active ? 'running' : 'paused');
    if (!engine.transitions) current?.classList.remove('progressing');
    if (active && current) {
      current.classList.add('progressing');
      deadline = performance.now() + remaining;
      timer = setTimeout(() => select((index + 1) % items.length), remaining);
    }
  }

  function displayIndicators() {
    controls.hidden = items.length < 2;
    count.textContent = label(index, items);
    $$('button', holder).forEach((button, position) => {
      button.setAttribute('aria-current', String(index === position));
      button.toggleAttribute('data-spent', position < index);
      button.firstElementChild.classList.remove('progressing');
    });
    if (index === 0 && items[index] === 'facade') caption.innerHTML = 'Дом<br>на Хвойной';
    else caption.textContent = PHOTOS[items[index]].name;
  }

  async function select(nextIndex, instant = false) {
    if (!items[nextIndex] || nextIndex === index && frame.dataset.asset === items[index] && !busy) return;
    const own = ++token;
    const id = items[nextIndex];
    const next = frame.dataset.asset === id ? frame : addFrame(id);
    busy = true;
    setProgress();
    const image = $('img', next);
    if (next !== frame) {
      try { await imageReady(image); }
      catch {
        if (own !== token) return;
        busy = false;
        setProgress(true);
        return;
      }
    }
    if (own !== token) return;
    const previous = frame;
    const direction = nextIndex < index ? 'right' : 'left';
    frame = next;
    index = nextIndex;
    engine.styleHero(next);
    if (next !== previous) {
      stage.insertBefore(next, $('.hero-shade', stage));
      const profile = engine.profile('hero', id);
      const override = settings.photoEffects['hero:' + id]?.transition;
      const animation = instant ? null : engine.transition(next, stage, profile, override || settings.hero.transition, direction);
      engine.finished(animation).then(() => {
        if (previous !== frame) previous.remove();
      });
    }
    busy = false;
    displayIndicators();
    setProgress(true);
    prefetch();
  }

  function prefetch() {
    clearTimeout(warmup);
    if (!playing()) return;
    warmup = setTimeout(() => {
      const next = items[(index + 1) % items.length];
      if (next) imageReady($('img', addFrame(next))).catch(() => {});
    }, 1400);
  }

  function apply(newSettings, { replay = false } = {}) {
    const listChanged = items.join('|') !== newSettings.hero.photos.join('|');
    settings = newSettings;
    hero.style.setProperty('--slide-interval', settings.hero.duration + 'ms');
    engine.styleHero(frame);
    if (listChanged) {
      const initial = items.length === 0;
      items = settings.hero.photos;
      ++token;
      busy = false;
      index = 0;
      holder.replaceChildren(...items.map((id, position) => {
        const button = document.createElement('button');
        button.className = 'hero-step';
        button.type = 'button';
        button.setAttribute('aria-label', 'Кадр ' + (position + 1) + ' — ' + PHOTOS[id].name);
        const track = document.createElement('span');
        track.className = 'hero-step-track';
        button.append(track);
        button.addEventListener('click', () => select(position));
        return button;
      }));
      displayIndicators();
      if (frame.dataset.asset !== items[0]) select(0, true);
      else if (initial || replay) engine.showHero(hero, frame);
    }
    setProgress(true);
    prefetch();
  }

  pause.addEventListener('click', () => {
    userPaused = !userPaused;
    setProgress();
  });
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      setProgress();
    }, { threshold: .23 }).observe(hero);
  } else {
    window.addEventListener('scroll', () => {
      const next = hero.getBoundingClientRect().bottom > innerHeight * .23;
      if (visible !== next) { visible = next; setProgress(); }
    }, { passive: true });
  }
  window.addEventListener('pageshow', event => { if (event.persisted) setProgress(); });
  document.addEventListener('visibilitychange', () => setProgress());
  document.addEventListener('view:overlay', () => setProgress());
  document.addEventListener('motion:policy', () => setProgress());
  return { apply, selectAsset: id => select(items.indexOf(id), true) };
}
