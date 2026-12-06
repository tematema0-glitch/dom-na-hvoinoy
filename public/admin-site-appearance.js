import { buildMotionStudio } from './admin-motion-studio.js';

const panelId = 'owner-site-appearance';
const endpoint = '/api/admin/site-appearance';
const names = { classic: 'Классический', new: 'OFF EXPERIENCE' };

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
  const preview = document.createElement('a');
  preview.href = '/?view=off-experience';
  preview.textContent = 'Открыть OFF EXPERIENCE';
  preview.target = '_blank';
  preview.rel = 'noopener';
  panel.append(heading, buttons, status, preview);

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
  if (!document.querySelector('[data-motion-studio-style]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/admin-motion-studio.css';
    style.dataset.motionStudioStyle = '';
    document.head.append(style);
  }
  target.prepend(buildPanel(), buildMotionStudio());
}

mount();
new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
