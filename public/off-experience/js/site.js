import { DEFAULTS } from './config.js';
import { MotionEngine } from './motion.js';
import { $, $$, dialogController } from './dialog.js';
import { makeHero } from './hero.js';
import { makeGallery } from './gallery.js';
import { makeBooking } from './booking.js';

const settings = DEFAULTS;
const motion = new MotionEngine(settings);
const hero = makeHero(motion);
hero.apply(settings);
const gallery = makeGallery(motion);
const booking = makeBooking(motion);
const menuButton = $('[data-menu]');
const menuElement = $('#mobile-menu');
const menu = dialogController(menuElement, $('[data-menu-panel]', menuElement), motion, {
  section: 'hero',
  variant: 'menu',
  onOpen() {
    menuButton.setAttribute('aria-expanded', 'true');
    $('[data-menu-close]', menuElement).focus({ preventScroll: true });
    if (motion.transitions) {
      const profile = motion.profile('hero');
      if (!profile.transitionOn || profile.transition === 'none') return;
      $$('nav a', menuElement).forEach((link, index) => motion.play(
        link, [{ opacity: .12, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }],
        profile, { duration: .67, delay: 92 + index * 62 },
      ));
    }
  },
  onClose() { menuButton.setAttribute('aria-expanded', 'false'); },
});

menuButton.addEventListener('click', menu.open);
$('[data-menu-close]', menuElement).addEventListener('click', menu.close);
document.addEventListener('click', async event => {
  const anchor = event.target.closest('[data-book]');
  if (!anchor || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (menuElement.open) await menu.close();
  booking.open();
});
menuElement.addEventListener('click', async event => {
  const link = event.target.closest('a[href^="#"]:not([data-book])');
  if (!link) return;
  event.preventDefault();
  await menu.close();
  const target = document.getElementById(link.hash.slice(1));
  if (!target) return;
  history.replaceState(null, '', link.hash);
  target.scrollIntoView({ behavior: motion.enabled && motion.settings.global.scroll ? 'smooth' : 'instant' });
});


if (new URLSearchParams(location.search).get('book') === '1') booking.open();
