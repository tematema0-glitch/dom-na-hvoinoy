export const PHOTOS = {
  facade: { name: 'Дом на Хвойной', alt: 'Двухэтажный дом на Хвойной со стороны сада', group: 'house', focus: 34, size: [1290, 1713] },
  entry: { name: 'Вход в дом', alt: 'Крыльцо, входная дверь и окна первого этажа', group: 'house', focus: 45, size: [1290, 1669] },
  living: { name: 'Гостиная', alt: 'Гостиная с камином и большим диваном', group: 'common', focus: 62, size: [1290, 933] },
  dining: { name: 'Накрытый стол', alt: 'Накрытый обеденный стол с бокалами', group: 'common', focus: 64, size: [1290, 1620] },
  fireplace: { name: 'Камин', alt: 'Камин с подсветкой и экран над ним', group: 'common', focus: 64, size: [1290, 1670] },
  sauna: { name: 'Сауна', alt: 'Деревянная парная с подсветкой', group: 'rest', focus: 55, size: [1290, 1663] },
  bedroom: { name: 'Спальня с двуспальной кроватью', alt: 'Спальня с двуспальной кроватью и светильниками', group: 'rest', focus: 58, size: [1290, 1662] },
  'bedroom-two': { name: 'Спальня у окна', alt: 'Спальня с кроватью рядом с окном', group: 'rest', focus: 59, size: [1290, 1661] },
  'bedroom-three': { name: 'Спальня на втором этаже', alt: 'Светлая спальня со скошенным потолком', group: 'rest', focus: 50, size: [1290, 1676] },
  garden: { name: 'Беседка и двор', alt: 'Крытая беседка с дорожкой в саду', group: 'house', focus: 53, size: [1290, 1676] },
  kitchen: { name: 'Кухня', alt: 'Кухонная зона с рабочими поверхностями', group: 'common', focus: 58, size: [1290, 1658] },
  karaoke: { name: 'Караоке', alt: 'Колонка и экран с цветной подсветкой', group: 'common', focus: 58, size: [1290, 1665] },
  stairs: { name: 'Лестница', alt: 'Лестница с тёмными перилами на второй этаж', group: 'common', focus: 49, size: [1290, 1666] },
  bathroom: { name: 'Ванная', alt: 'Раковина и круглое зеркало в ванной', group: 'rest', focus: 47, size: [1290, 1676] },
};

export const SECTIONS = {
  hero: { name: 'Первый экран', photos: null },
  entrance: { name: 'Вход', photos: ['entry'] },
  living: { name: 'Гостиная', photos: ['living'] },
  dining: { name: 'Столовая', photos: ['dining'] },
  fireplace: { name: 'Камин', photos: ['fireplace'] },
  sauna: { name: 'Сауна', photos: ['sauna'] },
  bedrooms: { name: 'Спальни', photos: ['bedroom', 'bedroom-two'] },
  outdoors: { name: 'Территория', photos: ['garden'] },
  gallery: { name: 'Галерея', photos: Object.keys(PHOTOS) },
  booking: { name: 'Бронирование', photos: ['entry'] },
  footer: { name: 'Футер', photos: ['facade'] },
};

export const REVEALS = {
  diagonal: 'Диагональный срез',
  strip: 'Раскрытие из полосы',
  layered: 'Послойное раскрытие',
  zoom: 'Наплыв внутри рамки',
  shutters: 'Вертикальные створки',
  iris: 'Круговая апертура',
  rise: 'Подъём кадра',
  exposure: 'Проявление света',
  none: 'Без появления',
};
export const TITLES = { lines: 'По строкам', words: 'По словам', mask: 'Диагональная маска', drift: 'Сдвиг и проявление', none: 'Без анимации' };
export const TRANSITIONS = { lime: 'Лаймовый проход', crossfade: 'Растворение', slide: 'Сдвиг кадра', diagonal: 'Диагональная смена', none: 'Мгновенно' };
export const MASKS = { design: 'Как в макете', rectangle: 'Прямоугольник', bevel: 'Скошенные углы', diagonal: 'Диагональ', frame: 'Внутренняя рамка' };
export const DIRECTIONS = { left: 'Слева', right: 'Справа', up: 'Снизу', down: 'Сверху' };
export const PRESETS = ['STATIC', 'SMOOTH', 'CINEMATIC', 'OFF EXPERIENCE', 'CUSTOM'];

const profile = {
  photo: 'diagonal', transition: 'lime', heading: 'lines', duration: 760, delay: 0,
  direction: 'left', parallax: 33, scale: 106, mask: 'design', repeat: false,
  photoOn: true, headingOn: true, transitionOn: true, parallaxOn: true, accentOn: true, copyOn: true,
};

const sectionProfiles = {
  hero: { photo: 'layered', heading: 'lines', duration: 850, parallax: 35, scale: 103 },
  entrance: { photo: 'diagonal', heading: 'mask', direction: 'left' },
  living: { photo: 'strip', heading: 'lines', duration: 850, parallax: 42 },
  dining: { photo: 'zoom', direction: 'up', heading: 'words', scale: 108 },
  fireplace: { photo: 'exposure', direction: 'up', heading: 'drift', duration: 950, scale: 110 },
  sauna: { photo: 'shutters', direction: 'right', heading: 'mask', parallax: 26 },
  bedrooms: { photo: 'iris', direction: 'up', heading: 'words', parallax: 30 },
  outdoors: { photo: 'rise', direction: 'up', heading: 'lines', scale: 109 },
  gallery: { photo: 'diagonal', heading: 'mask', duration: 610, direction: 'right' },
  booking: { photo: 'diagonal', heading: 'words', direction: 'right', transition: 'slide', parallax: 19 },
  footer: { photo: 'layered', heading: 'lines', direction: 'left', duration: 950, parallax: 18 },
};

export const motionLimits = { intensity: [0, 100], speed: [70, 135] };

export const DEFAULTS = {
  theme: 'off', preset: 'OFF EXPERIENCE',
  global: { enabled: true, intensity: 86, speed: 100, desktop: 100, mobile: 78, reverse: true, parallax: true, scroll: true, cursor: true, transitions: true, accent: '#DFFF36' },
  hero: { photos: ['facade', 'entry', 'living', 'dining'], duration: 7800, transition: 'lime', dark: 84, desktopX: 50, desktopY: 47, mobileX: 48, mobileY: 32, align: 'left' },
  sections: Object.fromEntries(Object.entries(sectionProfiles).map(([key, values]) => [key, { ...profile, ...values }])),
  photoEffects: {},
};

export const STORE_KEY = 'dom-na-hvoinoy:off-experience:v1';
export const clone = value => JSON.parse(JSON.stringify(value));
const bound = (value, fallback, min, max) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const choice = (value, options, fallback) => Object.hasOwn(options, value) ? value : fallback;

function normalizeProfile(values = {}, fallback = profile) {
  return {
    photo: choice(values?.photo, REVEALS, fallback.photo),
    transition: choice(values?.transition, TRANSITIONS, fallback.transition),
    heading: choice(values?.heading, TITLES, fallback.heading),
    direction: choice(values?.direction, DIRECTIONS, fallback.direction),
    mask: choice(values?.mask, MASKS, fallback.mask),
    duration: bound(values?.duration, fallback.duration, 200, 1600),
    delay: bound(values?.delay, fallback.delay, 0, 500),
    parallax: bound(values?.parallax, fallback.parallax, 0, 100),
    scale: bound(values?.scale, fallback.scale, 100, 128),
    ...Object.fromEntries(['repeat', 'photoOn', 'headingOn', 'transitionOn', 'parallaxOn', 'accentOn', 'copyOn'].map(key => [key, bool(values?.[key], fallback[key])])),
  };
}

export function normalize(input) {
  const original = DEFAULTS;
  const data = input && typeof input === 'object' ? input : {};
  const global = data.global;
  const hero = data.hero;
  const accent = typeof global?.accent === 'string' && /^#[\da-f]{6}$/i.test(global.accent) ? global.accent : original.global.accent;
  const selected = Array.isArray(hero?.photos) ? Array.from(new Set(hero.photos.filter(id => Object.hasOwn(PHOTOS, id)))).slice(0, 8) : [];
  const sections = Object.fromEntries(Object.keys(SECTIONS).map(id => [id, normalizeProfile(data.sections?.[id], original.sections[id])]));
  const photoEffects = {};
  for (const [key, value] of Object.entries(data.photoEffects ?? {})) {
    const [section, photo, extra] = key.split(':');
    if (extra === undefined && Object.hasOwn(sections, section) && Object.hasOwn(PHOTOS, photo)) {
      const base = sections[section];
      const normalized = normalizeProfile({ ...base, ...value }, base);
      photoEffects[key] = Object.fromEntries(Object.keys(normalized).filter(field => Object.hasOwn(value ?? {}, field)).map(field => [field, normalized[field]]));
    }
  }
  return {
    theme: data.theme === 'original' ? 'original' : 'off',
    preset: PRESETS.includes(data.preset) ? data.preset : original.preset,
    global: {
      enabled: bool(global?.enabled, original.global.enabled),
      intensity: bound(global?.intensity, original.global.intensity, 0, 100),
      speed: bound(global?.speed, original.global.speed, 50, 200),
      desktop: bound(global?.desktop, original.global.desktop, 0, 100),
      mobile: bound(global?.mobile, original.global.mobile, 0, 100),
      reverse: bool(global.reverse, DEFAULTS.global.reverse),
      reverse: bool(global?.reverse, original.global.reverse),
      parallax: bool(global?.parallax, original.global.parallax),
      scroll: bool(global?.scroll, original.global.scroll),
      cursor: bool(global?.cursor, original.global.cursor),
      transitions: bool(global?.transitions, original.global.transitions),
      accent,
    },
    hero: {
      photos: selected.length ? selected : [...original.hero.photos],
      duration: bound(hero?.duration, original.hero.duration, 2800, 18000),
      transition: choice(hero?.transition, TRANSITIONS, original.hero.transition),
      dark: bound(hero?.dark, original.hero.dark, 0, 100),
      desktopX: bound(hero?.desktopX, original.hero.desktopX, 0, 100),
      desktopY: bound(hero?.desktopY, original.hero.desktopY, 0, 100),
      mobileX: bound(hero?.mobileX, original.hero.mobileX, 0, 100),
      mobileY: bound(hero?.mobileY, original.hero.mobileY, 0, 100),
      align: ['left', 'center', 'right'].includes(hero?.align) ? hero.align : original.hero.align,
    },
    sections, photoEffects,
  };
}

export function sectionProfile(settings, section, photo) {
  const base = settings.sections[section] ?? profile;
  return { ...base, ...settings.photoEffects[section + ':' + photo] };
}

export function applyPreset(settings, preset) {
  const next = normalize(settings);
  if (preset === 'CUSTOM') return { ...next, preset };
  next.preset = preset;
  next.sections = clone(DEFAULTS.sections);
  next.photoEffects = {};
  next.global = { ...DEFAULTS.global, accent: next.global.accent };
  next.hero.transition = 'lime';
  if (preset === 'STATIC') {
    next.global.enabled = false;
  }
  if (preset === 'SMOOTH') {
    Object.assign(next.global, { intensity: 39, desktop: 83, mobile: 65, cursor: false, speed: 110 });
    next.hero.transition = 'crossfade';
    for (const section of Object.values(next.sections)) Object.assign(section, { photo: 'exposure', transition: 'crossfade', heading: 'drift', parallax: 12, scale: 103, duration: 540 });
  }
  if (preset === 'CINEMATIC') {
    Object.assign(next.global, { intensity: 71, mobile: 72, cursor: false, speed: 90 });
    next.hero.transition = 'diagonal';
    for (const section of Object.values(next.sections)) Object.assign(section, { duration: 980, transition: 'diagonal', parallax: 47 });
  }
  return next;
}

const emptyState = () => ({ published: normalize(DEFAULTS), draft: null, savedAt: null, versions: [] });
export function readState() {
  try {
    const data = JSON.parse(localStorage.getItem(STORE_KEY));
    if (!data || typeof data !== 'object') return emptyState();
    return {
      published: normalize(data.published),
      draft: data.draft ? normalize(data.draft) : null,
      savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
      versions: Array.isArray(data.versions) ? data.versions.slice(0, 15).filter(version => version?.settings && typeof version.id === 'string').map(version => ({ ...version, settings: normalize(version.settings) })) : [],
    };
  } catch {
    return emptyState();
  }
}

export function writeState(state) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function publishSettings(settings, message = 'Публикация в демо') {
  const state = readState();
  const now = new Date().toISOString();
  const id = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const versions = state.versions.length ? state.versions : [{ id: id(), date: null, message: 'Исходная версия', settings: state.published }];
  const published = normalize(settings);
  return writeState({
    published, draft: published, savedAt: now,
    versions: [{ id: id(), date: now, message, settings: published }, ...versions].slice(0, 15),
  });
}

export function photoUrl(id, width = 768) {
  return new URL('../assets/photos/' + id + '-' + width + '.webp', import.meta.url).href;
}

export function createImage(id, size = '65vw', width = 768) {
  const photo = PHOTOS[id];
  const image = new Image(photo.size[0], photo.size[1]);
  image.alt = photo.alt;
  image.decoding = 'async';
  image.sizes = size;
  image.srcset = [400, 768, 1280].map(w => photoUrl(id, w) + ' ' + w + 'w').join(', ');
  image.src = photoUrl(id, width);
  return image;
}

export async function imageReady(image) {
  if (typeof image.decode === 'function') {
    try { await image.decode(); } catch { /* Some WebViews decode only after insertion. */ }
    if (image.naturalWidth) return;
  }
  if (!image.complete) {
    await new Promise((resolve, reject) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', reject, { once: true });
    });
  }
  if (!image.naturalWidth) throw new Error('Фотография недоступна.');
}
