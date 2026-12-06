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
export const PRESETS = ['STATIC', 'LIGHT', 'DYNAMIC', 'CINEMATIC', 'OFF SIGNATURE', 'SMOOTH', 'OFF EXPERIENCE', 'CUSTOM'];
export const SCHEMA_VERSION = 2;
export const PHASES = {
  photo: 'Основной кадр', secondary: 'Второй кадр', heading: 'Заголовок', copy: 'Текст',
  accent: 'Графика', background: 'Фон', boundary: 'Граница', controls: 'Управление',
};
export const EASINGS = { soft: 'Мягко', snap: 'Акцент', cinema: 'Кинематографично', linear: 'Равномерно' };
export const MOTION_CONTROLS = {
  enabled: { label: 'Движение включено' },
  intensity: { label: 'Интенсивность', min: 0, max: 100 },
  speed: { label: 'Прямая скорость', min: 50, max: 200 },
  reverse: { label: 'Обратное движение' },
  reverseSpeed: { label: 'Обратная скорость', min: 50, max: 200 },
  reverseIntensity: { label: 'Амплитуда обратного движения', min: 0, max: 100 },
  enterStart: { label: 'Вход · начало', min: 0, max: 40 },
  enterEnd: { label: 'Вход · конец', min: 42, max: 100 },
  reverseStart: { label: 'Обратный вход · начало', min: 45, max: 100 },
  reverseEnd: { label: 'Обратный вход · конец', min: 0, max: 40 },
  exitStart: { label: 'Выход · начало', min: 0, max: 70 },
  exitEnd: { label: 'Выход · конец', min: 72, max: 100 },
  duration: { label: 'Длительность, мс', min: 200, max: 1800 },
  delay: { label: 'Задержка, мс', min: 0, max: 500 },
  smoothing: { label: 'Сглаживание', min: 0, max: 100 },
  easing: { label: 'Кривая движения', options: EASINGS },
  reverseTiming: { label: 'Отдельный тайминг обратного движения' },
  reverseDelay: { label: 'Задержка назад, мс', min: 0, max: 500 },
  reverseSmoothing: { label: 'Сглаживание назад', min: 0, max: 100 },
  reverseEasing: { label: 'Кривая обратного движения', options: EASINGS },
  repeat: { label: 'Повторять после выхода' },
  parallax: { label: 'Параллакс' },
  parallaxAmount: { label: 'Глубина параллакса', min: 0, max: 100 },
  scaleAmount: { label: 'Глубина масштаба', min: 0, max: 100 },
  graphicAmount: { label: 'Графические акценты', min: 0, max: 100 },
  scroll: { label: 'Движение при прокрутке' },
  cursor: { label: 'Отклик на указатель' },
  transitions: { label: 'Переходы между кадрами' },
};

const phase = (start, end) => ({ start, end });
const signaturePhases = {
  photo: phase(0, 76), secondary: phase(24, 94), heading: phase(21, 86), copy: phase(46, 99),
  accent: phase(8, 77), background: phase(0, 86), boundary: phase(0, 47), controls: phase(52, 100),
};
const phases = (base, fields = {}) => ({ ...base, ...fields });
const profileFlags = ['photoOn', 'headingOn', 'transitionOn', 'parallaxOn', 'accentOn', 'copyOn', 'backgroundOn', 'controlsOn'];
const profile = {
  photo: 'diagonal', transition: 'lime', heading: 'lines', duration: 760, delay: 0,
  direction: 'left', parallax: 33, scale: 106, mask: 'design', link: 68, lead: 'photo',
  phases: signaturePhases, dependencies: {}, override: {},
  ...Object.fromEntries(profileFlags.map(key => [key, true])),
};

const sectionProfiles = {
  hero: { photo: 'layered', heading: 'lines', duration: 750, parallax: 35, scale: 104, link: 92, phases: phases(signaturePhases, { heading: phase(14, 81), accent: phase(0, 62), controls: phase(42, 97) }) },
  entrance: { photo: 'layered', heading: 'mask', direction: 'left', duration: 790, link: -70 },
  living: { photo: 'diagonal', heading: 'lines', duration: 840, parallax: 42, link: 86, phases: phases(signaturePhases, { heading: phase(13, 69), copy: phase(34, 90) }) },
  dining: { photo: 'zoom', direction: 'up', heading: 'words', duration: 580, scale: 108, link: 38, phases: phases(signaturePhases, { heading: phase(10, 78), copy: phase(36, 90) }) },
  fireplace: { photo: 'exposure', direction: 'up', heading: 'drift', duration: 1120, scale: 113, parallax: 52, link: 78, override: { reverseIntensity: 98, reverseStart: 100, smoothing: 22, easing: 'cinema' }, phases: phases(signaturePhases, { photo: phase(0, 92), heading: phase(38, 90), background: phase(0, 98) }) },
  sauna: { photo: 'shutters', direction: 'right', heading: 'drift', duration: 690, parallax: 26, link: -88, phases: phases(signaturePhases, { accent: phase(0, 68), boundary: phase(0, 52), heading: phase(12, 84), copy: phase(48, 99) }) },
  bedrooms: { photo: 'iris', direction: 'left', heading: 'words', parallax: 30, link: 54, phases: phases(signaturePhases, { photo: phase(0, 67), secondary: phase(29, 100), heading: phase(16, 75), copy: phase(37, 91) }) },
  outdoors: { photo: 'strip', direction: 'up', heading: 'lines', scale: 109, duration: 920, link: 82, phases: phases(signaturePhases, { photo: phase(0, 87), secondary: phase(35, 100), heading: phase(25, 88) }) },
  gallery: { photo: 'diagonal', heading: 'mask', duration: 610, direction: 'right', link: -65, phases: phases(signaturePhases, { controls: phase(38, 92) }) },
  booking: { photo: 'diagonal', heading: 'words', direction: 'right', transition: 'slide', parallax: 19, link: 94, duration: 560, phases: phases(signaturePhases, { photo: phase(0, 89), heading: phase(8, 64), controls: phase(31, 82) }) },
  footer: { photo: 'layered', heading: 'lines', direction: 'left', duration: 950, parallax: 18, link: 94, phases: phases(signaturePhases, { heading: phase(33, 85), boundary: phase(0, 87) }) },
};

export const motionLimits = { intensity: [0, 100], speed: [70, 135] };

export const DEFAULTS = {
  schemaVersion: SCHEMA_VERSION,
  theme: 'off', preset: 'OFF SIGNATURE',
  global: {
    enabled: true, intensity: 87, speed: 100, desktop: 100, mobile: 88,
    reverse: true, reverseSpeed: 123, reverseIntensity: 91, enterStart: 3, enterEnd: 85,
    reverseStart: 96, reverseEnd: 2, exitStart: 29, exitEnd: 96,
    duration: 760, delay: 0, easing: 'soft', smoothing: 34, repeat: true,
    reverseTiming: false, reverseDelay: 0, reverseSmoothing: 34, reverseEasing: 'soft',
    parallax: true, parallaxAmount: 83, scaleAmount: 84, graphicAmount: 82,
    scroll: true, cursor: true, transitions: true, accent: '#DFFF36',
    devices: { mobile: {}, desktop: {} },
  },
  hero: { photos: ['facade', 'entry', 'living', 'dining'], duration: 7800, transition: 'lime', dark: 84, desktopX: 50, desktopY: 47, mobileX: 48, mobileY: 32, align: 'left' },
  sections: Object.fromEntries(Object.entries(sectionProfiles).map(([key, values]) => [key, { ...profile, ...values }])),
  photoEffects: {},
};

const clone = value => JSON.parse(JSON.stringify(value));
const bound = (value, fallback, min, max) => typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
const bool = (value, fallback) => typeof value === 'boolean' ? value : fallback;
const choice = (value, options, fallback) => typeof value === 'string' && Object.hasOwn(options, value) ? value : fallback;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const sectionChoices = { photo: REVEALS, transition: TRANSITIONS, heading: TITLES, direction: DIRECTIONS, mask: MASKS, lead: PHASES };
const sectionNumbers = { duration: [200, 1800], delay: [0, 500], parallax: [0, 100], scale: [100, 128], link: [-100, 100] };
const heroNumbers = { duration: [2800, 18000], dark: [0, 100], desktopX: [0, 100], desktopY: [0, 100], mobileX: [0, 100], mobileY: [0, 100] };
const photoFields = new Set(['photo', 'direction', 'mask', 'duration', 'delay', 'parallax', 'scale', 'photoOn', 'parallaxOn', 'accentOn', 'transitionOn', 'transition', 'repeat']);
const color = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

function normalizeControls(values, fallback = {}) {
  const controls = {};
  for (const [key, definition] of Object.entries(MOTION_CONTROLS)) {
    const value = typeof definition.min === 'number'
      ? bound(values?.[key], fallback[key], definition.min, definition.max)
      : definition.options ? choice(values?.[key], definition.options, fallback[key]) : bool(values?.[key], fallback[key]);
    if (value !== undefined) controls[key] = value;
  }
  return controls;
}

function normalizePhases(values, fallback) {
  return Object.fromEntries(Object.keys(PHASES).map(key => {
    const defaults = fallback[key] || signaturePhases[key];
    const start = bound(values?.[key]?.start, defaults.start, 0, 98);
    return [key, phase(start, bound(values?.[key]?.end, Math.max(defaults.end, start + 2), start + 2, 100))];
  }));
}

function normalizeDependencies(value) {
  const dependencies = {};
  for (const key of Object.keys(PHASES)) {
    const candidate = value?.[key];
    if (choice(candidate, PHASES) === undefined || candidate === key) continue;
    let next = candidate;
    while (next !== undefined && next !== key) next = dependencies[next];
    if (next !== key) dependencies[key] = candidate;
  }
  return dependencies;
}

function normalizeProfile(values = {}, fallback = profile) {
  return {
    ...Object.fromEntries(Object.entries(sectionChoices).map(([key, choices]) => [key, choice(values?.[key], choices, fallback[key])])),
    ...Object.fromEntries(Object.entries(sectionNumbers).map(([key, [min, max]]) => [key, bound(values?.[key], fallback[key], min, max)])),
    ...Object.fromEntries(profileFlags.map(key => [key, bool(values?.[key], fallback[key])])),
    phases: normalizePhases(values?.phases, fallback.phases),
    dependencies: normalizeDependencies(values?.dependencies ?? fallback.dependencies),
    override: normalizeControls(values?.override ?? fallback.override),
    ...(typeof values?.repeat === 'boolean' ? { repeat: values.repeat } : {}),
  };
}

export function normalize(input) {
  const data = object(input) ? input : {};
  const previous = !data.schemaVersion && !data.global && typeof data.intensity === 'number';
  const global = previous ? data : data.global;
  const hero = data.hero;
  const preset = PRESETS.includes(data.preset) ? data.preset : DEFAULTS.preset;
  const defaults = preset !== DEFAULTS.preset && preset !== 'CUSTOM' ? presetSettings(preset) : DEFAULTS;
  const selected = Array.isArray(hero?.photos) ? Array.from(new Set(hero.photos.filter(id => choice(id, PHOTOS)))).slice(0, 8) : [];
  const sections = Object.fromEntries(Object.keys(SECTIONS).map(id => [id, normalizeProfile(data.sections?.[id], defaults.sections[id])]));
  const photoEffects = {};
  for (const [key, value] of Object.entries(object(data.photoEffects) ? data.photoEffects : {})) {
    const [section, photo, extra] = key.split(':');
    if (extra === undefined && photoKey(section, photo) && object(value)) {
      const normalized = normalizeProfile({ ...sections[section], ...value }, sections[section]);
      const fields = Object.keys(normalized).filter(field => photoFields.has(field) && Object.hasOwn(value, field));
      if (fields.length) photoEffects[key] = Object.fromEntries(fields.map(field => [field, normalized[field]]));
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    theme: data.theme === 'original' ? 'original' : 'off', preset,
    global: {
      ...normalizeControls(global, defaults.global),
      desktop: bound(global?.desktop, defaults.global.desktop, 0, 100),
      mobile: bound(global?.mobile, defaults.global.mobile, 0, 100),
      accent: color(global?.accent) ? global.accent : defaults.global.accent,
      devices: Object.fromEntries(['mobile', 'desktop'].map(id => [id, normalizeControls(global?.devices?.[id], defaults.global.devices[id])])),
    },
    hero: {
      photos: selected.length ? selected : [...defaults.hero.photos],
      transition: choice(hero?.transition, TRANSITIONS, defaults.hero.transition),
      ...Object.fromEntries(Object.entries(heroNumbers).map(([key, [min, max]]) => [key, bound(hero?.[key], defaults.hero[key], min, max)])),
      align: ['left', 'center', 'right'].includes(hero?.align) ? hero.align : defaults.hero.align,
    },
    sections, photoEffects,
  };
}

function photoKey(section, photo) {
  return Object.hasOwn(SECTIONS, section) && typeof photo === 'string' && Object.hasOwn(PHOTOS, photo);
}

const number = ([min, max]) => value => Number.isInteger(value) && value >= min && value <= max;
const enumeration = choices => value => typeof value === 'string' && choices.includes(value);
const boolean = value => typeof value === 'boolean';
const shape = (value, fields) => object(value) && Object.entries(value).every(([key, field]) => Object.hasOwn(fields, key) && fields[key](field));
const fieldsAs = (keys, check) => Object.fromEntries(keys.map(key => [key, check]));
const controlChecks = Object.fromEntries(Object.entries(MOTION_CONTROLS).map(([key, { min, max, options }]) => [key, min !== undefined ? number([min, max]) : options ? enumeration(Object.keys(options)) : boolean]));
const checksFor = (values, makeCheck) => Object.fromEntries(Object.entries(values).map(([key, spec]) => [key, makeCheck(spec)]));
const phaseCheck = value => shape(value, { start: number([0, 98]), end: number([2, 100]) }) && Number.isInteger(value.start) && Number.isInteger(value.end) && value.start + 2 <= value.end;
const sectionChecks = {
  ...checksFor(sectionChoices, choices => enumeration(Object.keys(choices))), ...checksFor(sectionNumbers, number),
  ...fieldsAs([...profileFlags, 'repeat'], boolean),
  phases: value => shape(value, fieldsAs(Object.keys(PHASES), phaseCheck)),
  dependencies: value => shape(value, fieldsAs(Object.keys(PHASES), enumeration(Object.keys(PHASES)))) && Object.keys(normalizeDependencies(value)).length === Object.keys(value).length,
  override: value => shape(value, controlChecks),
};
const photoChecks = Object.fromEntries(Object.entries(sectionChecks).filter(([key]) => photoFields.has(key)));

export function validateMotionConfig(input) {
  if (input?.schemaVersion !== SCHEMA_VERSION || !shape(input, {
    schemaVersion: value => value === SCHEMA_VERSION,
    theme: enumeration(['off', 'original']), preset: enumeration(PRESETS),
    global: value => shape(value, {
      ...controlChecks, desktop: number([0, 100]), mobile: number([0, 100]), accent: color,
      devices: devices => shape(devices, fieldsAs(['mobile', 'desktop'], device => shape(device, controlChecks))),
    }),
    hero: value => shape(value, {
      photos: picks => Array.isArray(picks) && picks.length > 0 && picks.length <= 8 && picks.every(id => choice(id, PHOTOS)) && new Set(picks).size === picks.length,
      transition: enumeration(Object.keys(TRANSITIONS)), align: enumeration(['left', 'center', 'right']), ...checksFor(heroNumbers, number),
    }),
    sections: value => shape(value, fieldsAs(Object.keys(SECTIONS), section => shape(section, sectionChecks))),
    photoEffects: value => object(value) && Object.entries(value).every(([key, fields]) => {
      const [section, photo, extra] = key.split(':');
      return extra === undefined && photoKey(section, photo) && shape(fields, photoChecks);
    }),
  })) return null;
  return normalize(input);
}

export function sectionProfile(settings, section, photo, device = 'desktop') {
  const base = settings.sections[section] ?? profile;
  const values = { ...base, ...settings.photoEffects[section + ':' + photo] };
  const controls = { ...settings.global, ...settings.global.devices?.[device], ...base.override };
  return {
    ...values,
    controls,
    duration: base.override?.duration ?? Math.round(values.duration * controls.duration / DEFAULTS.global.duration),
    delay: (values.delay || 0) + controls.delay,
    repeat: values.repeat ?? controls.repeat,
  };
}

function presetSettings(preset) {
  const next = clone(DEFAULTS);
  next.preset = preset;
  if (preset === 'STATIC') {
    next.global.enabled = false;
    next.hero.transition = 'none';
  }
  if (preset === 'LIGHT' || preset === 'SMOOTH') {
    Object.assign(next.global, { intensity: 55, mobile: 86, cursor: false, speed: 129, reverseSpeed: 145, reverseIntensity: 65, enterEnd: 70, smoothing: 22, easing: 'snap', graphicAmount: 42, parallaxAmount: 37, scaleAmount: 55 });
    next.hero.transition = 'crossfade';
    for (const [id, section] of Object.entries(next.sections)) Object.assign(section, {
      photo: id === 'fireplace' ? 'exposure' : id === 'sauna' ? 'shutters' : 'zoom', lead: 'heading',
      transition: 'crossfade', heading: 'drift', parallax: 12, scale: 103, duration: 560, link: 26, override: id === 'fireplace' ? { intensity: 37, reverseIntensity: 49 } : {},
      phases: phases(signaturePhases, { heading: phase(0, 62), photo: phase(14, 82), secondary: phase(22, 89), copy: phase(25, 88), controls: phase(39, 93) }),
    });
  }
  if (preset === 'DYNAMIC') {
    Object.assign(next.global, { intensity: 94, mobile: 88, speed: 126, reverseSpeed: 158, reverseIntensity: 100, reverseStart: 100, enterEnd: 83, easing: 'snap', smoothing: 27, graphicAmount: 96 });
    next.hero.transition = 'lime';
    for (const [index, section] of Object.values(next.sections).entries()) Object.assign(section, {
      photo: ['diagonal', 'strip', 'shutters', 'diagonal'][index % 4], transition: 'lime', heading: 'mask',
      duration: index % 2 ? 600 : 740, direction: index % 2 ? 'right' : 'left', link: index % 2 ? -96 : 96, lead: 'accent', override: {},
      phases: phases(signaturePhases, { accent: phase(0, 74), photo: phase(8, 73), heading: phase(18, 83), copy: phase(46, 97) }),
    });
  }
  if (preset === 'CINEMATIC') {
    Object.assign(next.global, { intensity: 83, mobile: 86, cursor: false, speed: 86, reverseSpeed: 105, reverseIntensity: 94, easing: 'cinema', smoothing: 70, graphicAmount: 50, parallaxAmount: 100, scaleAmount: 100 });
    next.hero.transition = 'diagonal';
    for (const [index, section] of Object.values(next.sections).entries()) Object.assign(section, {
      photo: ['layered', 'diagonal', 'strip', 'zoom', 'exposure', 'shutters', 'iris', 'rise'][index % 8],
      duration: index % 3 ? 1020 : 1210, transition: 'diagonal', parallax: 55, link: 52, lead: 'background', override: {},
      phases: phases(signaturePhases, { background: phase(0, 70), photo: phase(9, 88), secondary: phase(20, 98), heading: phase(29, 91), copy: phase(58, 100), accent: phase(11, 76) }),
    });
  }
  if (preset === 'OFF EXPERIENCE') {
    Object.assign(next.global, { intensity: 86, mobile: 78 });
    Object.assign(next.sections.living, { photo: 'strip' });
    Object.assign(next.sections.outdoors, { photo: 'rise' });
  }
  return next;
}

export function applyPreset(settings, preset) {
  const previous = normalize(settings);
  if (preset === 'CUSTOM') return { ...previous, preset };
  if (!PRESETS.includes(preset)) return previous;
  const next = presetSettings(preset);
  next.theme = previous.theme;
  next.global.accent = previous.global.accent;
  next.hero = { ...previous.hero, transition: next.hero.transition };
  return normalize(next);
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
