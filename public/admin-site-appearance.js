const panelId = 'owner-site-appearance';
const endpoint = '/api/admin/site-appearance';
const names = { classic: 'Классический', new: 'OFF EXPERIENCE' };

function buildMotionSettings() {
  const form = document.createElement('form');
  const fields = [
    ['intensity', 'Интенсивность', 'number'], ['speed', 'Скорость, %', 'number'],
    ['reverse', 'Движение в обе стороны', 'checkbox'], ['parallax', 'Параллакс', 'checkbox'],
  ];
  const group = document.createElement('fieldset');
  const title = document.createElement('legend');
  title.textContent = 'Motion Engine';
  const grid = document.createElement('div');
  grid.className = 'price-edit-grid';
  group.append(title, grid);
  form.append(group);
  form.style.marginTop = '16px';

  for (const [name, label, type] of fields) {
    const wrapper = document.createElement('label');
    const input = document.createElement('input');
    input.name = name;
    input.type = type;
    input.required = type === 'number';
    wrapper.append(label + ' ', input);
    grid.append(wrapper);
  }
  const actions = document.createElement('div');
  actions.className = 'price-edit-grid';
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'primary';
  save.textContent = 'Сохранить движение';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Рекомендованные настройки';
  const preview = document.createElement('a');
  preview.href = '/?view=off-experience';
  preview.textContent = 'Открыть OFF EXPERIENCE';
  preview.target = '_blank';
  preview.rel = 'noopener';
  actions.append(save, reset, preview);
  group.append(actions);
  const message = document.createElement('p');
  message.setAttribute('role', 'status');
  message.className = 'small';
  form.append(message);

  let loaded = false;
  const controls = Object.fromEntries(fields.map(([name]) => [name, form.elements.namedItem(name)]));

  async function sync(data) {
    group.disabled = true;
    message.textContent = data ? 'Сохраняем настройки движения…' : 'Загружаем настройки движения…';
    try {
      const response = await fetch(endpoint + '/motion', {
        cache: 'no-store',
        ...(data ? {
          method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify(data),
        } : {}),
      });
      const result = await response.json();
      if (!response.ok || !result.motion) throw new Error(result.error);
      for (const [name, input] of Object.entries(controls)) {
        if (input.type === 'checkbox') input.checked = result.motion[name];
        else {
          [input.min, input.max] = result.limits[name];
          input.value = result.motion[name];
        }
      }
      loaded = true;
      message.textContent = data ? 'Настройки движения сохранены.' : '';
    } catch (error) {
      message.textContent = error.message || 'Не удалось загрузить настройки движения.';
      if (!loaded) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.textContent = 'Повторить';
        retry.addEventListener('click', () => void sync(), { once: true });
        message.append(' ', retry);
      }
    } finally {
      group.disabled = !loaded;
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!loaded) return;
    const motion = Object.fromEntries(Object.entries(controls).map(([name, input]) =>
      [name, input.type === 'checkbox' ? input.checked : input.valueAsNumber]));
    void sync({ motion });
  });
  reset.addEventListener('click', () => void sync({ reset: true }));
  void sync();
  return form;
}

function buildPanel() {
  const panel = document.createElement('section');
  panel.id = panelId;
  panel.style.cssText = 'margin-bottom:20px;padding:18px;border:1px solid #ffffff3d;border-radius:12px';
  panel.setAttribute('aria-labelledby', 'owner-site-appearance-title');

  const heading = document.createElement('h2');
  heading.id = 'owner-site-appearance-title';
  heading.textContent = 'Оформление сайта';

  const buttons = document.createElement('div');
  buttons.className = 'price-edit-grid';
  const status = document.createElement('p');
  status.className = 'small';
  status.setAttribute('role', 'status');
  panel.append(heading, buttons, status, buildMotionSettings());

  let theme = null;
  let busy = false;
  const actions = Object.fromEntries(Object.entries(names).map(([value, name]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'primary';
    button.textContent = name;
    button.addEventListener('click', () => void select(value));
    buttons.append(button);
    return [value, button];
  }));

  function refresh(message) {
    status.textContent = message;
    for (const [value, button] of Object.entries(actions)) {
      button.disabled = busy || !theme || value === theme;
      button.setAttribute('aria-pressed', String(value === theme));
    }
  }

  async function load() {
    refresh('Загружаем настройки…');
    try {
      const response = await fetch(endpoint, { cache: 'no-store', credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok || !Object.hasOwn(names, data.theme)) throw new Error(data.error);
      theme = data.theme;
      refresh('Активное оформление — «' + names[theme] + '».');
    } catch (error) {
      refresh(error.message || 'Не удалось прочитать оформление сайта.');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'text-button';
      retry.textContent = 'Повторить';
      retry.addEventListener('click', () => void load(), { once: true });
      status.append(' ', retry);
    }
  }

  async function select(value) {
    if (busy || !theme || value === theme) return;
    if (!window.confirm('Включить оформление «' + names[value] + '» для всех посетителей сайта?')) return;
    busy = true;
    refresh('Сохраняем оформление…');
    let message;
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ theme: value }),
      });
      const data = await response.json();
      if (!response.ok || data.theme !== value) throw new Error(data.error);
      theme = value;
      message = 'Активное оформление — «' + names[theme] + '». Оно применено для всех посетителей.';
    } catch (error) {
      message = error.message || 'Не удалось сохранить оформление сайта.';
    } finally {
      busy = false;
      refresh(message);
    }
  }

  void load();
  return panel;
}

function mount() {
  const calendar = document.querySelector('.owner-calendar');
  const target = calendar?.closest('[data-slot="tabs-content"]') || calendar?.parentElement;
  if (!target || target.querySelector('#' + panelId)) return;
  target.prepend(buildPanel());
}

mount();
new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
