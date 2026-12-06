import {
  applyPreset, DEFAULTS, DIRECTIONS, MASKS, MOTION_CONTROLS, normalize, PHASES, PHOTOS,
  PRESETS, REVEALS, SCHEMA_VERSION, SECTIONS, TITLES, TRANSITIONS, validateMotionConfig,
} from './off-experience/js/config.js';
import { STUDIO_CHANNEL, STUDIO_VERSION } from './off-experience/js/studio-protocol.js';

const endpoint = '/api/admin/site-appearance/motion-studio';
const presets = {
  'OFF SIGNATURE': 'Диагональ кадра переходит в заголовок и ведёт к следующей сцене.',
  CINEMATIC: 'Широкие фазы, свет и глубина с короткими паузами после раскрытия.',
  DYNAMIC: 'Встречные направления и быстрый переход между фотографией и текстом.',
  LIGHT: 'Мягкий свет, короткие фазы и небольшая глубина.',
  STATIC: 'Статичные композиции и мгновенные переходы.',
  CUSTOM: 'Индивидуальные настройки композиции.',
  SMOOTH: 'Совместимый профиль лёгкого движения.',
  'OFF EXPERIENCE': 'Совместимый профиль движения OFF EXPERIENCE.',
};
const sectionOrder = ['hero', 'living', 'entrance', 'dining', 'fireplace', 'sauna', 'bedrooms', 'outdoors', 'gallery', 'booking', 'footer'];
const sectionFields = {
  photo: { label: 'Раскрытие фото', options: REVEALS },
  heading: { label: 'Раскрытие заголовка', options: TITLES },
  transition: { label: 'Переход', options: TRANSITIONS },
  direction: { label: 'Направление', options: DIRECTIONS },
  mask: { label: 'Маска фото', options: MASKS },
  parallax: { label: 'Глубина фото, %', min: 0, max: 100 },
  scale: { label: 'Масштаб фото, %', min: 100, max: 128 },
  duration: { label: 'Ритм раскрытия, мс', min: 200, max: 1800 },
  delay: { label: 'Задержка сцены, мс', min: 0, max: 500 },
  photoOn: { label: 'Движение фото' },
  headingOn: { label: 'Движение заголовка' },
  transitionOn: { label: 'Переходы' },
  accentOn: { label: 'Графический акцент' },
  backgroundOn: { label: 'Движение фона' },
  controlsOn: { label: 'Движение элементов управления' },
  copyOn: { label: 'Движение текста' },
  parallaxOn: { label: 'Параллакс фото' },
};
const globalFields = {
  enabled: { label: 'Motion Engine' },
  desktop: { label: 'Интенсивность на компьютере, %', min: 0, max: 100 },
  mobile: { label: 'Интенсивность на телефоне, %', min: 0, max: 100 },
  parallax: { label: 'Параллакс' },
  scroll: { label: 'Движение при прокрутке' },
  cursor: { label: 'Отклик на курсор' },
  transitions: { label: 'Переходы' },
  accent: { label: 'Цвет акцента', type: 'color' },
  ...MOTION_CONTROLS,
};
const heroFields = {
  duration: { label: 'Интервал кадров, мс', min: 2800, max: 18000, step: 100 },
  transition: { label: 'Монтаж кадров', options: TRANSITIONS },
  dark: { label: 'Затемнение, %', min: 0, max: 100 },
  desktopX: { label: 'Кадр по X на компьютере, %', min: 0, max: 100 },
  desktopY: { label: 'Кадр по Y на компьютере, %', min: 0, max: 100 },
  mobileX: { label: 'Кадр по X на телефоне, %', min: 0, max: 100 },
  mobileY: { label: 'Кадр по Y на телефоне, %', min: 0, max: 100 },
  align: { label: 'Выравнивание', options: { left: 'Слева', center: 'По центру', right: 'Справа' } },
};
const dateFormatter = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
const labelOptions = options => Array.isArray(options) ? Object.fromEntries(options.map(id => [id, id])) : options;
const own = (value, key) => Object.hasOwn(value ?? {}, key);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, action, primary = false) {
  const control = el('button', label);
  control.type = 'button';
  if (primary) control.dataset.primary = '';
  control.addEventListener('click', action);
  return control;
}

function select(options, selected, update) {
  const control = el('select');
  for (const [value, label] of Object.entries(labelOptions(options))) {
    const option = el('option', label);
    option.value = value;
    control.append(option);
  }
  control.value = selected;
  control.addEventListener('change', () => update(control.value));
  return control;
}

function labelFor(title, input) {
  const label = el('label');
  input.setAttribute('aria-label', title);
  label.append(el('span', title), input);
  return label;
}

function field({ label, type, min, max, step = 1, options }, value, update) {
  if (options) return labelFor(label, select(options, value, update));
  const input = el('input');
  input.type = type || (Number.isFinite(min) ? 'number' : 'checkbox');
  if (input.type === 'checkbox') input.checked = value === true;
  else input.value = value ?? '';
  if (input.type === 'number') Object.assign(input, { min, max, step });
  input.addEventListener('change', () => {
    if (input.type === 'checkbox') update(input.checked);
    else if (input.type === 'number') {
      if (!Number.isFinite(input.valueAsNumber)) input.valueAsNumber = value ?? min;
      input.valueAsNumber = clamp(Math.round(input.valueAsNumber), min, max);
      update(input.valueAsNumber);
    } else update(input.value);
  });
  return labelFor(label, input);
}

function panel(title, ...children) {
  const box = el('fieldset', null, 'studio-panel');
  box.append(el('legend', title), ...children);
  return box;
}

function fields(descriptors, values, update) {
  const grid = el('div', null, 'studio-fields');
  for (const [key, description] of Object.entries(descriptors)) {
    grid.append(field(description, values[key], value => update(key, value)));
  }
  return grid;
}

function overrides(descriptors, values, defaults, update) {
  const grid = el('div', null, 'studio-fields');
  for (const [key, description] of Object.entries(descriptors)) {
    const overridden = own(values, key);
    const item = el('div');
    const checkbox = el('input');
    checkbox.type = 'checkbox';
    checkbox.checked = overridden;
    checkbox.dataset.studioFocus = 'override-' + key;
    checkbox.addEventListener('change', () => update(key, checkbox.checked ? defaults[key] : undefined, true));
    const name = overridden ? 'Переопределение' : 'Наследуется';
    item.append(labelFor(name + ' · ' + description.label, checkbox));
    if (overridden) item.append(field(description, values[key], value => update(key, value, false)));
    grid.append(item);
  }
  return grid;
}

export function buildMotionStudio() {
  const studio = el('details');
  studio.id = 'owner-motion-studio';
  const summary = el('summary', 'Motion Studio');
  const body = el('div', null, 'studio-main');
  const status = el('p', '', 'studio-muted');
  status.setAttribute('role', 'status');
  studio.append(summary, body);
  body.append(status);
  let state;
  let working;
  let dirty = false;
  let mutation = false;
  let currentTab = 'section';
  let section = 'hero';
  let photo;
  let device = 'mobile';
  let previewReady = false;
  let previewTimer;
  let currentPlayback = 0;
  let renderControls;
  let previewFrame;
  let switchSection;
  let switchPreset;
  let presetDescription;
  let rulerToggle;
  let frameStatus;
  let scrubber;
  let scrubStatus;
  let historyList;
  let changedLabel;
  let actionButtons = [];
  let previewButtons = [];

  function announce(message, problem = false) {
    status.textContent = message;
    status.classList.toggle('studio-error', problem);
  }

  function post(type, data = {}) {
    if (previewReady) previewFrame.contentWindow?.postMessage({ channel: STUDIO_CHANNEL, version: STUDIO_VERSION, type, ...data }, location.origin);
  }

  function refreshDirty() {
    if (!changedLabel) return;
    changedLabel.textContent = dirty ? 'Есть несохранённые изменения' : state.draft ? 'Открыт серверный черновик' : 'Открыта опубликованная версия';
  }

  function applyPreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => post('apply', { settings: working }), 110);
  }

  function edit(update, redraw = false) {
    update(working);
    working.preset = 'CUSTOM';
    dirty = true;
    switchPreset.value = 'CUSTOM';
    presetDescription.textContent = presets.CUSTOM;
    if (redraw) {
      const focused = document.activeElement?.dataset.studioFocus;
      renderControls();
      if (focused) studio.querySelector(`[data-studio-focus="${CSS.escape(focused)}"]`)?.focus();
    }
    refreshDirty();
    applyPreview();
  }

  function choosePreset(preset, settings = applyPreset(working, preset)) {
    working = normalize(settings);
    dirty = true;
    switchPreset.value = working.preset;
    presetDescription.textContent = presets[working.preset];
    renderControls();
    refreshDirty();
    post('apply', { settings: working });
  }

  function receive(event) {
    const data = event.data;
    if (event.origin !== location.origin || event.source !== previewFrame?.contentWindow ||
      data?.channel !== STUDIO_CHANNEL || data.version !== STUDIO_VERSION) return;
    if (data.type === 'ready') {
      previewReady = true;
      frameStatus.textContent = 'Предпросмотр готов';
      for (const item of previewButtons) item.disabled = false;
      post('apply', { settings: working });
      post('target', { section, ruler: rulerToggle.checked });
    }
    if (data.type === 'progress' && Number.isFinite(data.position)) {
      currentPlayback = clamp(data.position, 0, 100);
      scrubber.value = Math.round(currentPlayback);
      scrubStatus.value = Math.round(currentPlayback) + ' %';
      studio.style.setProperty('--studio-position', currentPlayback + '%');
    }
  }

  async function request(data) {
    const result = await fetch(endpoint, { cache: 'no-store', credentials: 'same-origin', ...(data ? {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ ...data, revision: state.revision }),
    } : {}) });
    const payload = await result.json();
    if (!result.ok || !payload.published || !Array.isArray(payload.versions) || !Number.isInteger(payload.revision)) {
      const error = new Error(payload.error || 'Не удалось прочитать Motion Studio.');
      error.status = result.status;
      throw error;
    }
    return payload;
  }

  async function persist(action, payload, success) {
    if (mutation) return;
    mutation = true;
    for (const control of actionButtons) control.disabled = true;
    announce('Сохраняем изменения…');
    try {
      const sent = working;
      const snapshot = JSON.stringify(sent);
      state = await request({ action, ...payload });
      if (working === sent && JSON.stringify(working) === snapshot && (action !== 'rollback' || !dirty)) {
        working = normalize(state.draft ?? state.published);
        dirty = false;
        switchPreset.value = working.preset;
        presetDescription.textContent = presets[working.preset];
        renderControls();
        post('apply', { settings: working });
      }
      renderHistory();
      refreshDirty();
      announce(success);
    } catch (error) {
      announce(error.message, true);
      if (error.status === 401) {
        const login = el('a', 'Войти заново');
        login.href = '/?view=admin';
        login.target = '_blank';
        login.rel = 'noopener';
        status.append(' ', login);
      }
      if (error.status === 409) {
        status.append(' ', button('Прочитать новую ревизию', async () => {
          try {
            state = await request();
            dirty = true;
            refreshDirty();
            renderHistory();
            announce('История обновлена. Ваши правки можно сохранить новой ревизией.');
          } catch (refreshError) { announce(refreshError.message, true); }
        }));
      }
    } finally {
      mutation = false;
      for (const control of actionButtons) control.disabled = false;
    }
  }

  function renderHistory() {
    historyList.replaceChildren(...state.versions.map(version => {
      const item = el('li');
      const date = version.date ? new Date(version.date) : null;
      const timestamp = date && Number.isFinite(date.getTime()) ? dateFormatter.format(date) : 'Исходная версия';
      const description = el('span', timestamp + ' · ' + (version.message || version.settings.preset), 'studio-muted');
      const copy = button('В редактор', () => choosePreset(version.settings.preset, version.settings));
      const restore = button('Откатить', () => {
        if (window.confirm('Восстановить опубликованные настройки движения за ' + timestamp + '?')) {
          void persist('rollback', { versionId: version.id }, 'Опубликованные настройки движения восстановлены.');
        }
      });
      const actions = el('div', null, 'studio-bar');
      actions.append(copy, restore);
      item.append(description, actions);
      return item;
    }));
    if (!historyList.children.length) historyList.append(el('li', 'История появится после первой публикации.', 'studio-muted'));
  }

  function phaseTimeline(profile) {
    const timeline = el('div', null, 'studio-timeline');
    const phases = Object.entries(PHASES).sort(([a], [b]) => profile.phases[a].start - profile.phases[b].start);
    for (const [phase, label] of phases) {
      const { start, end } = profile.phases[phase];
      const row = el('div', null, 'studio-timeline-row');
      const name = el('span', label, profile.lead === phase ? 'studio-lead' : '');
      name.id = 'owner-phase-' + phase;
      const rail = el('div', null, 'studio-timeline-rail');
      rail.setAttribute('aria-hidden', 'true');
      const band = el('span', null, 'studio-timeline-band');
      const cursor = el('span', null, 'studio-playhead');
      const from = el('input');
      const to = el('input');
      for (const input of [from, to]) Object.assign(input, { type: 'number', min: 0, max: 100, step: 1 });
      from.max = 98;
      to.min = 2;
      from.setAttribute('aria-label', label + ' — начало фазы, %');
      to.setAttribute('aria-label', label + ' — конец фазы, %');
      const display = (left, right) => {
        from.valueAsNumber = left;
        to.valueAsNumber = right;
        band.style.setProperty('--phase-left', left + '%');
        band.style.setProperty('--phase-width', (right - left) + '%');
      };
      display(start, end);
      const change = (left, right) => {
        display(left, right);
        edit(draft => { draft.sections[section].phases[phase] = { start: left, end: right }; });
      };
      from.addEventListener('change', () => change(clamp(Math.round(from.valueAsNumber) || 0, 0, to.valueAsNumber - 2), to.valueAsNumber));
      to.addEventListener('change', () => change(from.valueAsNumber, clamp(Math.round(to.valueAsNumber) || 100, from.valueAsNumber + 2, 100)));
      let drag;
      band.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        const { left, width } = band.getBoundingClientRect();
        drag = {
          x: event.clientX, start: from.valueAsNumber, end: to.valueAsNumber,
          edge: event.clientX - left < Math.min(7, width / 3) ? 'start' : left + width - event.clientX < Math.min(7, width / 3) ? 'end' : 'both',
        };
        band.setPointerCapture(event.pointerId);
      });
      band.addEventListener('pointermove', event => {
        if (!drag) return;
        const delta = Math.round((event.clientX - drag.x) / rail.clientWidth * 100);
        if (drag.edge === 'start') change(clamp(drag.start + delta, 0, drag.end - 2), drag.end);
        else if (drag.edge === 'end') change(drag.start, clamp(drag.end + delta, drag.start + 2, 100));
        else {
          const move = clamp(delta, -drag.start, 100 - drag.end);
          change(drag.start + move, drag.end + move);
        }
      });
      band.addEventListener('lostpointercapture', () => {
        const moved = drag && drag.start !== from.valueAsNumber;
        drag = null;
        if (moved) renderControls();
      });
      rail.append(band, cursor);
      row.append(name, rail, from, to);
      timeline.append(row);
    }
    return timeline;
  }

  function buildEditor() {
    const editor = el('div', null, 'studio-editor');
    const tabs = el('div', null, 'studio-tabs');
    tabs.setAttribute('aria-label', 'Редакторы движения');
    const area = el('div', null, 'studio-editor');
    const tabButtons = {};
    for (const [id, label] of Object.entries({ global: 'Глобальные', section: 'Секция', photo: 'Фотографии' })) {
      tabButtons[id] = button(label, () => { currentTab = id; renderControls(); });
      tabs.append(tabButtons[id]);
    }
    editor.append(tabs, area);

    function setOverride(target, key, value) {
      if (value === undefined) delete target[key];
      else target[key] = value;
    }

    function globalEditor() {
      const target = working.global.devices?.[device] ?? {};
      const forDevice = overrides(MOTION_CONTROLS, target, working.global, (key, value, redraw) => edit(draft => {
        draft.global.devices ??= {};
        draft.global.devices[device] ??= {};
        setOverride(draft.global.devices[device], key, value);
      }, redraw));
      const chooseDevice = select({ mobile: 'Телефон', desktop: 'Компьютер' }, device, next => { device = next; renderControls(); });
      return [panel('Общий ритм', fields(globalFields, working.global, (key, value) => edit(draft => { draft.global[key] = value; }))),
        panel('Настройки устройства', labelFor('Устройство', chooseDevice), forDevice)];
    }

    function sectionEditor() {
      const profile = working.sections[section];
      const control = {
        lead: { label: 'Ведущий элемент', options: PHASES },
        link: { label: 'Импульс к следующей секции, %', min: -100, max: 100 },
      };
      const chronology = panel('Хореография',
        fields(control, profile, (key, value) => edit(draft => { draft.sections[section][key] = value; }, key === 'lead')),
        el('p', 'Перемещайте полосы по общей шкале. Края полосы и числовые поля меняют начало и конец фазы в процентах.', 'studio-muted'),
        phaseTimeline(profile));
      const scene = panel('Композиция', fields(sectionFields, profile, (key, value) => edit(draft => { draft.sections[section][key] = value; })),
        button('Сбросить секцию', () => edit(draft => {
          const baseline = applyPreset(DEFAULTS, 'OFF SIGNATURE');
          draft.sections[section] = baseline.sections[section];
          if (section === 'hero') draft.hero = baseline.hero;
          for (const key of Object.keys(draft.photoEffects)) if (key.startsWith(section + ':')) delete draft.photoEffects[key];
        }, true)));
      const profileOverride = overrides(MOTION_CONTROLS, profile.override, working.global, (key, value, redraw) => edit(draft => {
        draft.sections[section].override ??= {};
        setOverride(draft.sections[section].override, key, value);
      }, redraw));
      const dependencies = profile.dependencies ?? {};
      function dependsOn(candidate, phase) {
        let current = candidate;
        while (current && current !== phase) current = dependencies[current];
        return current === phase;
      }
      const relations = Object.fromEntries(Object.entries(PHASES).filter(([id]) => id !== profile.lead).map(([id, label]) => [id, {
        label,
        options: { '': 'По своей фазе', ...Object.fromEntries(Object.entries(PHASES).filter(([candidate]) => !dependsOn(candidate, id))) },
      }]));
      const selectedRelations = Object.fromEntries(Object.keys(relations).map(id => [id, dependencies[id] || '']));
      const connect = panel('Зависимости фаз', fields(relations, selectedRelations, (key, value) => edit(draft => {
        const profile = draft.sections[section];
        profile.dependencies ??= {};
        setOverride(profile.dependencies, key, value || undefined);
      }, true)));
      const result = [chronology, connect, scene, panel('Переопределения общего ритма', profileOverride)];
      if (section === 'hero') result.push(panel('Первый экран', fields(heroFields, working.hero, (key, value) => edit(draft => { draft.hero[key] = value; }))));
      return result;
    }

    function photoEditor() {
      const list = section === 'hero' ? working.hero.photos : SECTIONS[section].photos ?? [];
      const container = [];
      if (section === 'hero') {
        const photoList = el('ol', null, 'studio-history');
        working.hero.photos.forEach((id, index) => {
          const item = el('li', PHOTOS[id].name);
          const actions = el('div', null, 'studio-bar');
          const move = delta => edit(draft => {
            [draft.hero.photos[index + delta], draft.hero.photos[index]] = [draft.hero.photos[index], draft.hero.photos[index + delta]];
          }, true);
          const up = button('↑', () => move(-1));
          up.disabled = index === 0;
          up.setAttribute('aria-label', 'Передвинуть кадр «' + PHOTOS[id].name + '» раньше');
          const down = button('↓', () => move(1));
          down.disabled = index === list.length - 1;
          down.setAttribute('aria-label', 'Передвинуть кадр «' + PHOTOS[id].name + '» позже');
          const remove = button('Убрать', () => edit(draft => { draft.hero.photos.splice(index, 1); }, true));
          remove.disabled = list.length === 1;
          actions.append(up, down, remove);
          item.append(actions);
          photoList.append(item);
        });
        const available = Object.entries(PHOTOS).filter(([id]) => !list.includes(id)).map(([id, value]) => [id, value.name]);
        const add = select({ '': 'Выбрать фотографию', ...Object.fromEntries(available) }, '', id => {
          if (id) edit(draft => { draft.hero.photos.push(id); }, true);
        });
        add.disabled = list.length >= 8;
        container.push(panel('Порядок кадров первого экрана', photoList, labelFor('Добавить кадр', add)));
      }
      if (!list.length) return [...container, el('p', 'У этой секции нет отдельных фотографий.', 'studio-muted')];
      if (!list.includes(photo)) [photo] = list;
      const key = section + ':' + photo;
      const choosePhoto = select(Object.fromEntries(list.map(id => [id, PHOTOS[id].name])), photo, next => {
        photo = next;
        renderControls();
        post('asset', { section, photo });
      });
      const descriptions = {
        photo: sectionFields.photo, mask: sectionFields.mask, direction: sectionFields.direction, transition: sectionFields.transition,
        scale: sectionFields.scale, parallax: sectionFields.parallax, duration: sectionFields.duration, delay: sectionFields.delay,
        photoOn: sectionFields.photoOn, transitionOn: sectionFields.transitionOn, parallaxOn: sectionFields.parallaxOn, accentOn: sectionFields.accentOn,
      };
      const profileOverride = overrides(descriptions, working.photoEffects[key], working.sections[section], (fieldName, value, redraw) => edit(draft => {
        draft.photoEffects[key] ??= {};
        setOverride(draft.photoEffects[key], fieldName, value);
        if (!Object.keys(draft.photoEffects[key]).length) delete draft.photoEffects[key];
      }, redraw));
      const show = button('Показать кадр', () => post('asset', { section, photo }));
      return [...container, panel('Переопределения фотографии', labelFor('Фотография', choosePhoto), show, profileOverride)];
    }

    renderControls = () => {
      for (const [id, control] of Object.entries(tabButtons)) control.setAttribute('aria-pressed', String(currentTab === id));
      const editors = { global: globalEditor, section: sectionEditor, photo: photoEditor };
      area.replaceChildren(...editors[currentTab]());
      scrubber.value = Math.round(currentPlayback);
    };
    return editor;
  }

  function buildPreview() {
    const box = el('div', null, 'studio-preview');
    const controls = el('div', null, 'studio-bar');
    const frameShell = el('div', null, 'studio-frame-shell');
    const mobile = button('Телефон', () => setDevice(true));
    const desktop = button('Компьютер', () => setDevice(false));
    function setDevice(isMobile) {
      mobile.setAttribute('aria-pressed', String(isMobile));
      desktop.setAttribute('aria-pressed', String(!isMobile));
      previewFrame.style.width = isMobile ? '390px' : '1280px';
      stageScale();
    }
    function stageScale() {
      const width = Number.parseInt(previewFrame.style.width, 10);
      if (width > 390) {
        const scale = Math.min(1, frameShell.clientWidth / width);
        previewFrame.style.zoom = String(scale || 1);
        previewFrame.style.height = Math.min(1100, 620 / (scale || 1)) + 'px';
      } else {
        previewFrame.style.zoom = '1';
        previewFrame.style.height = '';
        previewFrame.style.maxWidth = '100%';
      }
      if (width > 390) previewFrame.style.removeProperty('max-width');
    }
    controls.append(mobile, desktop);
    frameStatus = el('p', 'Ожидаем соединения с предпросмотром…', 'studio-muted');
    frameStatus.setAttribute('role', 'status');
    previewFrame = el('iframe');
    previewFrame.dataset.studioPreview = '';
    previewFrame.title = 'Предпросмотр черновика OFF EXPERIENCE';
    previewFrame.addEventListener('load', () => {
      window.setTimeout(() => {
        if (!previewReady) frameStatus.textContent = 'Предпросмотр недоступен. Проверьте сессию владельца и обновите окно.';
      }, 2400);
    });
    frameShell.append(previewFrame);
    box.append(el('h3', 'Предпросмотр сайта'), controls);
    const playback = el('div', null, 'studio-bar');
    let playbackSpeed = 1;
    let linked = false;
    let playbackRange = 'entry';
    const chooseRange = select({ entry: 'Раскрытие', exit: 'Выход', through: 'Вся секция' }, playbackRange, value => {
      playbackRange = value;
      post('target', { section, linked, playbackRange, ruler: rulerToggle.checked });
    });
    const speed = select({ '0.5': '0,5×', '1': '1×', '2': '2×' }, '1', value => { playbackSpeed = Number(value); });
    const forward = button('▶ Вперёд', () => { post('apply', { settings: working }); post('play', { direction: 1, speed: playbackSpeed }); });
    const reverse = button('◀ Назад', () => { post('apply', { settings: working }); post('play', { direction: -1, speed: playbackSpeed }); });
    const pause = button('Пауза', () => post('pause'));
    const intro = button('Заставка', () => {
      post('apply', { settings: working });
      post('intro');
    });
    const link = button('Связь со следующей секцией', () => {
      linked = !linked;
      link.setAttribute('aria-pressed', String(linked));
      post('target', { section, linked, playbackRange, ruler: rulerToggle.checked });
    });
    link.setAttribute('aria-pressed', 'false');
    rulerToggle = el('input');
    rulerToggle.type = 'checkbox';
    rulerToggle.addEventListener('change', () => post('ruler', { enabled: rulerToggle.checked }));
    const reload = button('Обновить окно', () => {
      previewReady = false;
      frameStatus.textContent = 'Ожидаем соединения с предпросмотром…';
      for (const control of previewButtons) control.disabled = true;
      previewFrame.src = '/?view=off-experience&studio=1';
    });
    playback.append(forward, reverse, pause, intro, link, labelFor('Темп', speed), labelFor('Диапазон', chooseRange), labelFor('Показать пороги', rulerToggle), reload);
    scrubber = el('input', null, 'studio-scroll');
    Object.assign(scrubber, { type: 'range', min: 0, max: 100, value: 0 });
    scrubStatus = el('output', '0 %');
    scrubber.setAttribute('aria-label', 'Позиция в движении секции');
    scrubber.addEventListener('input', () => post('seek', { position: scrubber.valueAsNumber }));
    previewButtons = [forward, reverse, pause, intro, link, chooseRange, scrubber, rulerToggle];
    for (const control of previewButtons) control.disabled = true;
    switchSection.addEventListener('change', () => post('target', { section, linked, playbackRange, ruler: rulerToggle.checked }));
    box.append(playback, scrubber, scrubStatus, frameStatus, frameShell);
    setDevice(true);
    if (typeof ResizeObserver === 'function') new ResizeObserver(stageScale).observe(frameShell);
    reload.click();
    return box;
  }

  function build() {
    const actions = el('div', null, 'studio-bar');
    const presetsLine = el('div', null, 'studio-bar');
    const layout = el('div', null, 'studio-layout');
    const presetOptions = Object.fromEntries(PRESETS.map(preset => [preset, preset === 'OFF SIGNATURE' ? 'OFF SIGNATURE · рекомендуемый' : preset]));
    switchPreset = select(presetOptions, working.preset, choosePreset);
    switchSection = select(Object.fromEntries(sectionOrder.map(id => [id, SECTIONS[id].name])), section, id => {
      section = id;
      photo = null;
      renderControls();
    });
    presetDescription = el('p', presets[working.preset], 'studio-muted');
    presetsLine.append(labelFor('Пресет', switchPreset), labelFor('Секция', switchSection), presetDescription);
    const save = button('Сохранить черновик', () => void persist('save', { settings: working }, 'Черновик сохранён на сервере.'));
    const publish = button('Опубликовать движение', () => {
      if (window.confirm('Опубликовать эти настройки движения для темы OFF EXPERIENCE?')) {
        void persist('publish', { settings: working }, 'Настройки движения опубликованы.');
      }
    }, true);
    const reset = button('Сбросить всё', () => choosePreset('OFF SIGNATURE', applyPreset(DEFAULTS, 'OFF SIGNATURE')));
    const useSaved = button('Открыть сохранённое', () => {
      working = normalize(state.draft ?? state.published);
      dirty = false;
      switchPreset.value = working.preset;
      presetDescription.textContent = presets[working.preset];
      renderControls();
      refreshDirty();
      post('apply', { settings: working });
    });
    const exportFile = button('Экспорт JSON', () => {
      const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(working, null, 2)], { type: 'application/json' }));
      const link = el('a');
      link.href = objectUrl;
      link.download = 'hvoinaya-motion.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    });
    const file = el('input');
    file.type = 'file';
    file.accept = 'application/json,.json';
    file.hidden = true;
    file.addEventListener('change', async () => {
      try {
        const [picked] = file.files;
        if (!picked) return;
        if (picked.size > 200000) throw new Error('Файл настроек слишком большой.');
        const raw = JSON.parse(await picked.text());
        const data = raw?.settings ?? raw;
        if (!data || !data.global || !data.sections || Array.isArray(data.sections) || !PRESETS.includes(data.preset) ||
            (data.schemaVersion != null && data.schemaVersion !== 1 && data.schemaVersion !== SCHEMA_VERSION) ||
            (data.schemaVersion === SCHEMA_VERSION && !validateMotionConfig(data))) {
          throw new Error('Версия или формат настроек движения не поддерживаются.');
        }
        choosePreset(data.preset, data);
        announce('Настройки из файла открыты в редакторе.');
      } catch (error) { announce(error.message || 'Не удалось прочитать файл.', true); }
      finally { file.value = ''; }
    });
    const upload = button('Импорт JSON', () => file.click());
    changedLabel = el('p', '', 'studio-muted');
    actions.append(save, publish, useSaved, reset, exportFile, upload, file);
    actionButtons = [save, publish];
    layout.append(buildEditor(), buildPreview());
    historyList = el('ul', null, 'studio-history');
    const historyPanel = el('details');
    historyPanel.append(el('summary', 'История публикаций'), historyList);
    body.append(actions, changedLabel, presetsLine, layout, historyPanel);
    renderControls();
    renderHistory();
    refreshDirty();
  }

  async function load() {
    announce('Загружаем настройки движения…');
    try {
      state = await request();
      working = normalize(state.draft ?? state.published);
      build();
      announce('');
      window.addEventListener('message', receive);
    } catch (error) {
      state = null;
      announce(error.message || 'Не удалось открыть Motion Studio.', true);
      status.append(' ', button('Повторить', load));
    }
  }

  studio.addEventListener('toggle', () => {
    if (studio.open && !state && !status.querySelector('button') && !status.textContent) void load();
  });
  return studio;
}
