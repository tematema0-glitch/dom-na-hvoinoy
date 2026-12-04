import { createImage, imageReady, photoUrl, PHOTOS } from './config.js';
import { $, $$, dialogController, focusWithoutScroll } from './dialog.js';

function displayedImage(rect, width, height) {
  const scale = Math.min(rect.width / width, rect.height / height);
  const w = width * scale;
  const h = height * scale;
  return { left: rect.left + (rect.width - w) / 2, top: rect.top + (rect.height - h) / 2, width: w, height: h };
}

export function makeGallery(engine) {
  const section = $('#gallery');
  const tabs = $('[data-gallery-tabs]', section);
  const marker = $('[data-tab-marker]', section);
  const main = $('[data-gallery-main]', section);
  const media = $('[data-media]', main);
  const layers = $('[data-gallery-layers]', section);
  const thumbs = $('[data-gallery-thumbs]', section);
  const dialogue = $('#gallery-dialog');
  const viewer = $('[data-lightbox-layers]', dialogue);
  const caption = $('[data-gallery-caption]', section);
  const count = $('[data-gallery-count]', section);
  const all = Object.keys(PHOTOS);

  let category = 'all';
  let available = [...all];
  let activeIndex = 0;
  let current = $('img', layers);
  let galleryToken = 0;
  let viewerToken = 0;
  let openSource = null;
  let sourcePhoto = null;
  let openPhotos = [];
  let lightIndex = 0;
  let lightPhoto = null;
  let flight = null;
  let swipe = null;
  let galleryHistory;
  let waitingForBack = false;
  let previousRestoration;
  let returnScroll = 0;
  let nextOpen;
  const photoStatus = $('[data-lightbox-status]', dialogue);
  const hero = $('.hero');

  function trackTab() {
    const selected = tabs.querySelector('[aria-pressed="true"]');
    if (!selected) return;
    marker.style.setProperty('--tab-width', selected.offsetWidth + 'px');
    marker.style.setProperty('--tab-left', selected.offsetLeft + 'px');
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(trackTab).observe(tabs);
  else window.addEventListener('resize', trackTab, { passive: true });

  function renderThumbs() {
    const page = Math.floor(activeIndex / 4) * 4;
    const visible = available.slice(page, page + 4);
    const prevActive = thumbs.contains(document.activeElement) ? document.activeElement.dataset.thumb : '';
    if (visible.join(',') !== thumbs.dataset.visible) {
      thumbs.dataset.visible = visible.join(',');
      thumbs.replaceChildren(...visible.map((id, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gallery-thumb';
        button.dataset.thumb = id;
        button.setAttribute('aria-label', 'Показать — ' + PHOTOS[id].name);
        const image = new Image(400, 480);
        image.loading = 'lazy';
        image.decoding = 'async';
        image.alt = '';
        image.src = photoUrl(id, 400);
        button.append(image);
        button.addEventListener('click', () => showPhoto(page + i));
        return button;
      }));
      if (prevActive) thumbs.querySelector('[data-thumb="' + prevActive + '"]')?.focus({ preventScroll: true });
    }
    $$('button', thumbs).forEach(button => button.setAttribute('aria-current', String(button.dataset.thumb === available[activeIndex])));
  }

  function showLabels() {
    const id = available[activeIndex];
    caption.textContent = PHOTOS[id].name;
    count.textContent = (activeIndex + 1) + ' / ' + available.length;
    main.dataset.galleryOpen = id;
    main.href = photoUrl(id, 1280);
    main.setAttribute('aria-label', 'Увеличить — ' + PHOTOS[id].name);
    media.dataset.asset = id;
    media.style.setProperty('--gallery-focus', PHOTOS[id].focus + '%');
    engine.styleMedia(media);
    renderThumbs();
  }

  async function showPhoto(index, force = false) {
    const wrapped = (index + available.length) % available.length;
    const id = available[wrapped];
    if (!force && activeIndex === wrapped) return;
    const own = ++galleryToken;
    const image = createImage(id, '(max-width: 700px) 100vw, 62vw');
    try { await imageReady(image); }
    catch { return; }
    if (own !== galleryToken) return;
    const direction = index < activeIndex ? 'right' : 'left';
    activeIndex = wrapped;
    const outgoing = current;
    current = image;
    layers.append(image);
    showLabels();
    const profile = engine.profile('gallery', id);
    await engine.finished(engine.transition(image, layers, profile, profile.transition, direction));
    if (outgoing !== current) outgoing.remove();
  }

  function chooseCategory(id) {
    if (category === id) return;
    category = id;
    available = id === 'all' ? [...all] : all.filter(photo => PHOTOS[photo].group === id);
    for (const button of $$('button', tabs)) button.setAttribute('aria-pressed', String(button.dataset.category === id));
    trackTab();
    showPhoto(0, true);
  }

  function fly(source, destination, image, profile, reverse = false) {
    if (!engine.transitions || !profile.transitionOn || profile.transition === 'none' || !source || source.width < 3 || source.height < 3) return null;
    const end = reverse ? source : destination;
    const start = reverse ? destination : source;
    const proxy = new Image();
    proxy.className = 'flip-image';
    proxy.src = image.currentSrc || image.src;
    proxy.alt = '';
    proxy.style.cssText = 'left:' + end.left + 'px;top:' + end.top + 'px;width:' + end.width + 'px;height:' + end.height + 'px;transform-origin:0 0';
    dialogue.append(proxy);
    const frameAt = rect => ({
      left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
    });
    // Object-fit recalculates the crop as the frame moves, keeping the pixels in proportion.
    const animation = engine.play(proxy, [frameAt(start), frameAt(end)], profile, {
      duration: reverse ? .52 : .72, decorative: true,
    });
    engine.finished(animation).then(() => proxy.remove());
    return animation;
  }

  function paintLightbox(id, direction, first = false) {
    const photo = PHOTOS[id];
    const image = createImage(id, '100vw', 1280);
    if (first) image.loading = 'eager';
    const own = ++viewerToken;
    const prior = lightPhoto;
    photoStatus.textContent = '';
    viewer.setAttribute('aria-busy', 'true');
    return imageReady(image).then(async () => {
      if (!dialogue.open || own !== viewerToken) return;
      viewer.removeAttribute('aria-busy');
      lightPhoto = image;
      viewer.append(image);
      $('[data-lightbox-count]', dialogue).textContent = (lightIndex + 1) + ' / ' + openPhotos.length;
      $('[data-lightbox-caption]', dialogue).textContent = photo.name;
      const profile = engine.profile('gallery', id);
      if (first) {
        const bounds = displayedImage(viewer.getBoundingClientRect(), ...photo.size);
        flight = fly(openSource?.getBoundingClientRect(), bounds, image, profile);
        if (flight) image.style.visibility = 'hidden';
        await engine.finished(flight);
        image.style.visibility = '';
      } else {
        await engine.finished(engine.transition(image, viewer, profile, profile.transition, direction));
      }
      if (prior !== lightPhoto) prior?.remove();
    }).catch(() => {
      if (!dialogue.open || own !== viewerToken) return;
      viewer.removeAttribute('aria-busy');
      for (const frame of $$('img', viewer)) frame.remove();
      lightPhoto = null;
      $('[data-lightbox-count]', dialogue).textContent = (lightIndex + 1) + ' / ' + openPhotos.length;
      $('[data-lightbox-caption]', dialogue).textContent = photo.name;
      photoStatus.textContent = 'Фотография не загрузилась. Можно перейти к соседней.';
    });
  }

  const dialog = dialogController(dialogue, null, engine, {
    section: 'gallery',
    async beforeClose() {
      dialogue.toggleAttribute('data-gallery-closing', engine.transitions);
      const same = sourcePhoto === openPhotos[lightIndex];
      const source = openSource?.getBoundingClientRect();
      const eligible = same && source && source.bottom > 0 && source.top < innerHeight;
      if (lightPhoto && eligible) {
        const profile = engine.profile('gallery', sourcePhoto);
        const bounds = displayedImage(viewer.getBoundingClientRect(), ...PHOTOS[sourcePhoto].size);
        flight?.cancel();
        const animation = fly(source, bounds, lightPhoto, profile, true);
        if (animation) lightPhoto.style.visibility = 'hidden';
        await engine.finished(animation);
      } else if (lightPhoto && engine.transitions) {
        await engine.finished(engine.panel(viewer, 'gallery', false, 'gallery'));
      }
    },
    onClose(reason) {
      dialogue.removeAttribute('data-gallery-closing');
      ++viewerToken;
      for (const image of $$('img', viewer)) image.remove();
      viewer.removeAttribute('aria-busy');
      photoStatus.textContent = '';
      flight?.cancel();
      flight = null;
      if (reason !== 'history' && galleryHistory && galleryHistory === history.state?.offGallery) {
        waitingForBack = true;
        history.back();
      } else {
        restoreHistoryScroll();
      }
      galleryHistory = null;
      lightPhoto = null;
      openSource = null;
      sourcePhoto = null;
    },
  });

  function restoreHistoryScroll() {
    if (previousRestoration === undefined) return;
    const y = returnScroll;
    const restoration = previousRestoration;
    previousRestoration = undefined;
    requestAnimationFrame(() => {
      history.scrollRestoration = restoration;
      if (!dialogue.open) window.scrollTo({ top: y, behavior: 'instant' });
      waitingForBack = false;
      if (nextOpen) {
        const { id, source } = nextOpen;
        nextOpen = null;
        open(id, source);
      }
    });
  }

  function open(id, source) {
    if (!Object.hasOwn(PHOTOS, id) || dialogue.open) return false;
    if (waitingForBack) {
      nextOpen = { id, source };
      return true;
    }
    returnScroll = window.scrollY;
    if (!dialog.open(source)) return false;
    openPhotos = source === main ? [...available] : all;
    lightIndex = openPhotos.indexOf(id);
    const sectionImage = source?.closest('section')?.querySelector('[data-media][data-asset="' + id + '"] img');
    const thumb = source?.querySelector('img') || sectionImage || (source?.closest('.hero') && $$('[data-hero-frame] img', hero).at(-1));
    openSource = thumb?.closest('[data-media]') || thumb;
    sourcePhoto = id;
    $('[data-lightbox-count]', dialogue).textContent = (lightIndex + 1) + ' / ' + openPhotos.length;
    $('[data-lightbox-caption]', dialogue).textContent = PHOTOS[id].name;
    focusWithoutScroll($('[data-lightbox-close]', dialogue));
    try {
      galleryHistory = Date.now().toString(36) + '-' + viewerToken;
      previousRestoration = history.scrollRestoration;
      history.scrollRestoration = 'manual';
      history.pushState({ ...history.state, offGallery: galleryHistory }, '', location.href);
    } catch {
      galleryHistory = null;
      restoreHistoryScroll();
    }
    void paintLightbox(id, 'left', true);
    return true;
  }

  window.addEventListener('popstate', () => {
    if (waitingForBack) restoreHistoryScroll();
    if (dialogue.open && galleryHistory && history.state?.offGallery !== galleryHistory) {
      void dialog.close({ reason: 'history' });
    }
  });

  function move(step) {
    if (!dialogue.open || dialog.isClosing) return;
    lightIndex = (lightIndex + step + openPhotos.length) % openPhotos.length;
    paintLightbox(openPhotos[lightIndex], step < 0 ? 'right' : 'left');
  }

  tabs.addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (button) chooseCategory(button.dataset.category);
  });
  $('[data-gallery-prev]', section).addEventListener('click', () => showPhoto(activeIndex - 1));
  $('[data-gallery-next]', section).addEventListener('click', () => showPhoto(activeIndex + 1));
  $('[data-lightbox-close]', dialogue).addEventListener('click', () => dialog.close());
  $('[data-lightbox-prev]', dialogue).addEventListener('click', () => move(-1));
  $('[data-lightbox-next]', dialogue).addEventListener('click', () => move(1));
  dialogue.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
  });
  viewer.addEventListener('touchstart', event => {
    const touch = event.changedTouches[0];
    swipe = event.touches.length === 1 ? [touch.identifier, touch.clientX, touch.clientY] : null;
  }, { passive: true });
  viewer.addEventListener('touchend', event => {
    if (!swipe) return;
    const touch = Array.from(event.changedTouches).find(item => item.identifier === swipe[0]);
    if (!touch) return;
    const x = touch.clientX - swipe[1];
    const y = touch.clientY - swipe[2];
    swipe = null;
    if (Math.abs(x) > 45 && Math.abs(x) > Math.abs(y) * 1.2) move(x > 0 ? -1 : 1);
  }, { passive: true });
  viewer.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });
  for (const photo of $$('[data-media][data-asset]')) {
    if (photo.closest('a') || !PHOTOS[photo.dataset.asset]) continue;
    photo.dataset.galleryOpen = photo.dataset.asset;
    photo.tabIndex = 0;
    photo.setAttribute('role', 'button');
    photo.setAttribute('aria-label', 'Увеличить — ' + PHOTOS[photo.dataset.asset].name);
  }
  const captionLink = $('[data-hero-caption]', hero);
  captionLink.tabIndex = 0;
  captionLink.setAttribute('role', 'button');
  const launch = (event, target) => {
    const source = target.closest('[data-gallery-open]');
    if (source && open(source.dataset.galleryOpen, source)) return true;
    if ((target === hero || target === captionLink || captionLink.contains(target) || target.classList.contains('hero-inner')) &&
        !target.closest('a, button')) {
      const image = $$('[data-hero-frame]', hero).at(-1);
      if (image) return open(image.dataset.asset, target === hero ? null : target);
    }
    return false;
  };
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (launch(event, event.target)) event.preventDefault();
  });
  document.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.getAttribute('role') === 'button' &&
        launch(event, event.target)) event.preventDefault();
  });

  tabs.hidden = false;
  $('[data-gallery-bar]', section).hidden = false;
  showLabels();
  trackTab();
  return { selectAsset(id) {
    if (!available.includes(id)) {
      category = 'all';
      available = [...all];
      for (const button of $$('button', tabs)) button.setAttribute('aria-pressed', String(button.dataset.category === 'all'));
      trackTab();
    }
    const index = available.indexOf(id);
    return index >= 0 ? showPhoto(index, true) : Promise.resolve();
  } };
}
