import { normalize } from './config.js';
import { $, $$, dialogController, focusWithoutScroll } from './dialog.js';

let savedMotion;
try { savedMotion = JSON.parse($('[data-motion-settings]')?.textContent || '{}'); }
catch { savedMotion = {}; }
let settings = normalize(savedMotion);
const quiet = {
  settings, enabled: false, transitions: false, profile: () => ({}),
  panel() {}, calendar() {}, play() {}, transition() {}, styleMedia() {}, styleHero() {}, showHero() {},
  finished: async animation => { await animation?.finished?.catch(() => {}); },
};
let engine = quiet;
// Interactions hold a stable reference while the decorative engine initializes independently.
const motion = new Proxy(quiet, { get(_, name) {
  const value = engine[name] ?? quiet[name];
  return typeof value === 'function' ? value.bind(engine) : value;
} });

function start(name, load, init) {
  return load().then(init).catch(error => console.warn('OFF EXPERIENCE ' + name, error));
}

const menuButton = $('[data-menu]');
const menuElement = $('#mobile-menu');
const menu = dialogController(menuElement, $('[data-menu-panel]', menuElement), motion, {
  section: 'hero',
  variant: 'menu',
  onOpen() {
    menuButton.setAttribute('aria-expanded', 'true');
    focusWithoutScroll($('[data-menu-close]', menuElement));
    const profile = motion.profile('hero');
    if (!motion.transitions || !profile.transitionOn || profile.transition === 'none') return;
    $$('nav a', menuElement).forEach((link, index) => motion.play(
      link, [{ opacity: .12, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }],
      profile, { duration: .49, delay: 45 + index * 47 },
    ));
  },
  onClose() { menuButton.setAttribute('aria-expanded', 'false'); },
});
menuButton.addEventListener('click', () => menu.open(menuButton));
$('[data-menu-close]', menuElement).addEventListener('click', () => menu.close());
menuElement.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  const target = link && document.getElementById(link.hash.slice(1));
  if (!target) return;
  event.preventDefault();
  void menu.close({ immediate: true, restoreFocus: false });
  history.replaceState(history.state, '', link.hash);
  focusWithoutScroll(target);
  target.scrollIntoView({ behavior: motion.enabled && settings.global.scroll ? 'smooth' : 'instant' });
});

if (/(?:^#|&)tgWebAppData=/.test(location.hash)) {
  for (const link of $$('a[data-owner]')) link.hash = location.hash;
}
void start('booking', () => import('./booking.js'), ({ makeBooking }) => {
  const booking = makeBooking(motion);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-book]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const inMenu = menuElement.contains(link);
    if (inMenu) void menu.close({ immediate: true, restoreFocus: false });
    if (booking.open(inMenu ? menuButton : link)) event.preventDefault();
  });
  if (new URLSearchParams(location.search).get('book') === '1') booking.open();
});
// Loading motion first lets the hero retain its original entrance, even though hero failure is isolated.
const motionReady = start('motion', () => import('./motion.js'), ({ MotionEngine }) => { engine = new MotionEngine(settings); });
let gallery;
void start('gallery', () => import('./gallery.js'), ({ makeGallery }) => { gallery = makeGallery(motion); });
let hero;
const heroReady = start('hero', async () => {
  const module = await import('./hero.js');
  await motionReady;
  return module;
}, ({ makeHero }) => {
  hero = makeHero(motion);
  hero.apply(settings);
});

const query = new URLSearchParams(location.search);
if (window.parent !== window && query.get('view') === 'off-experience' && query.get('studio') === '1') {
  void start('studio', async () => {
    const preview = await import('./studio-preview.js');
    await Promise.all([motionReady, heroReady]);
    return preview;
  }, ({ installStudioPreview }) => installStudioPreview(motion, next => {
    if (JSON.stringify(settings) === JSON.stringify(next)) return;
    settings = next;
    quiet.settings = next;
    engine.update?.(next);
    hero?.apply(next);
  }, () => {
    if (hero?.replayIntro) hero.replayIntro();
    else hero?.apply(settings, { replay: true });
  }, (section, photo) => {
    if (section === 'hero') void hero?.selectAsset(photo);
    if (section === 'gallery') void gallery?.selectAsset(photo);
  }));
}
