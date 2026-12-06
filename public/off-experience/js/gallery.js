import { createImage, imageReady, photoUrl, PHOTOS } from './config.js';
import { $, $$, dialogController, focusWithoutScroll } from './dialog.js';

function displayedImage(rect, width, height) {
  const scale = Math.min(rect.width / width, rect.height / height);
  const w = width * scale;
  const h = height * scale;
  return { left: rect.left + (rect.width - w) / 2, top: rect.top + (rect.height - h) / 2, width: w, height: h };
}

function visibleBox(element) {
  const rect = element?.getBoundingClientRect();
  if (!rect) return null;
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  return {
    left, top,
    width: Math.min(innerWidth, rect.right) - left,
    height: Math.min(innerHeight, rect.bottom) - top,
  };
}

export function makeGallery(engine) {
  const section = $('#gallery');
  const tabs = $('[data-gallery-tabs]', section);
  const categoryButtons = $$('[data-category]', tabs);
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
  let pendingPhoto = null;
  let current = $('img', layers);
  let galleryToken = 0;
  let viewerToken = 0;
  let openSource = null;
  let sourcePhoto = null;
  let openPhotos = [];
  let lightIndex = 0;
  let lightPhoto = null;
  let flight = null;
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

  function renderThumbs(profile) {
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
      if (profile?.transitionOn && profile.transition !== 'none') {
        $$('button', thumbs).forEach((button, index) => {
          engine.play(button, [
            { opacity: .46, clipPath: 'polygon(9% 0,100% 0,100% 62%,80% 100%,0 100%,0 22%)' },
            { opacity: 1, clipPath: 'polygon(0 0,100% 0,100% 100%,100% 100%,0 100%,0 0)' },
          ], profile, { duration: .45, delay: 32 * index, decorative: true });
        });
      }
    }
    $$('button', thumbs).forEach(button => button.setAttribute('aria-current', String(button.dataset.thumb === available[activeIndex])));
  }

  function showLabels(profile) {
    const id = available[activeIndex];
    caption.textContent = PHOTOS[id].name;
    count.textContent = (activeIndex + 1) + ' / ' + available.length;
    main.dataset.galleryOpen = id;
    main.href = photoUrl(id, 1280);
    main.setAttribute('aria-label', 'Увеличить — ' + PHOTOS[id].name);
    media.dataset.asset = id;
    media.style.setProperty('--gallery-focus', PHOTOS[id].focus + '%');
    engine.styleMedia(media);
    renderThumbs(profile);
  }

  async function showPhoto(index, force = false, photos = available, nextCategory = category) {
    if (!photos.length) return;
    const wrapped = (index + photos.length) % photos.length;
    const id = photos[wrapped];
    if (!force && activeIndex === wrapped) {
      if (pendingPhoto) {
        ++galleryToken;
        pendingPhoto = null;
        main.removeAttribute('aria-busy');
      }
      return;
    }
    const own = ++galleryToken;
    pendingPhoto = { wrapped, photos, category: nextCategory };
    main.setAttribute('aria-busy', 'true');
    const image = createImage(id, '(max-width: 700px) 100vw, 62vw');
    try { await imageReady(image); }
    catch {
      if (own === galleryToken) {
        pendingPhoto = null;
        main.removeAttribute('aria-busy');
        caption.textContent = 'Не удалось загрузить фотографию';
      }
      return;
    }
    if (own !== galleryToken) return;
    const categoryChanged = category !== nextCategory;
    const position = id => categoryButtons.findIndex(button => button.dataset.category === id);
    const backwards = categoryChanged ? position(nextCategory) < position(category) : index < activeIndex;
    const direction = backwards ? 'right' : 'left';
    pendingPhoto = null;
    category = nextCategory;
    available = photos;
    activeIndex = wrapped;
    main.removeAttribute('aria-busy');
    if (categoryChanged) {
      for (const button of categoryButtons) button.setAttribute('aria-pressed', String(button.dataset.category === category));
      trackTab();
    }
    const outgoing = current;
    current = image;
    outgoing.setAttribute('aria-hidden', 'true');
    image.style.objectPosition = 'center ' + PHOTOS[id].focus + '%';
    layers.append(image);
    const profile = engine.profile('gallery', id);
    showLabels(profile);
    await engine.finished(engine.transition(image, layers, profile, profile.transition, direction));
    if (outgoing !== current) outgoing.remove();
  }

  function chooseCategory(id) {
    if ((pendingPhoto?.category || category) === id) return;
    const photos = id === 'all' ? all : all.filter(photo => PHOTOS[photo].group === id);
    void showPhoto(0, true, photos, id);
  }

  function changePhoto(step) {
    if (pendingPhoto) {
      const { wrapped, photos, category: chosen } = pendingPhoto;
      void showPhoto(wrapped + step, true, photos, chosen);
    } else {
      void showPhoto(activeIndex + step);
    }
  }

  function fly(source, destination, image, profile, reverse = false) {
    if (!engine.transitions || !profile.transitionOn || profile.transition === 'none' || !source || source.width < 3 || source.height < 3) return null;
    const end = reverse ? source : destination;
    const start = reverse ? destination : source;
    const proxy = new Image();
    proxy.className = 'flip-image';
    proxy.src = image.currentSrc || image.src;
    proxy.alt = '';
    proxy.style.cssText = 'left:' + end.left + 'px;top:' + end.top + 'px;width:' + end.width + 'px;height:' + end.height + 'px';
    dialogue.append(proxy);
    const fit = 'center ' + PHOTOS[openPhotos[lightIndex]].focus + '%';
    const frameAt = (rect, fullscreen) => ({
      left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
      objectPosition: fullscreen ? 'center' : fit,
      clipPath: fullscreen ? 'inset(0)' : 'inset(0 round 2px)',
    });
    // Object-fit recalculates the crop as the frame moves, keeping the pixels in proportion.
    const animation = engine.play(proxy, [frameAt(start, reverse), frameAt(end, !reverse)], profile, {
      duration: reverse ? .52 : .72, decorative: true,
    });
    engine.finished(animation).then(() => proxy.remove());
    return animation;
  }

  function flyIn(image, profile, width, height) {
    const bounds = displayedImage(viewer.getBoundingClientRect(), width, height);
    flight = fly(visibleBox(openSource), bounds, image, profile);
    if (flight) image.style.visibility = 'hidden';
    return engine.finished(flight).then(() => { image.style.visibility = ''; });
  }

  function paintLightbox(id, direction, first = false, sourceImage) {
    const photo = PHOTOS[id];
    const image = createImage(id, '100vw', 1280);
    image.dataset.photo = id;
    if (first) image.loading = 'eager';
    const own = ++viewerToken;
    const profile = engine.profile('gallery', id);
    flight?.cancel();
    flight = null;
    photoStatus.textContent = '';
    viewer.setAttribute('aria-busy', 'true');
    let proxyFlight;
    if (first && sourceImage?.complete && sourceImage.naturalWidth) {
      const { naturalWidth, naturalHeight } = sourceImage;
      const proxy = new Image(naturalWidth, naturalHeight);
      proxy.src = sourceImage.currentSrc || sourceImage.src;
      proxy.alt = photo.alt;
      proxy.dataset.photo = id;
      lightPhoto = proxy;
      viewer.append(proxy);
      proxyFlight = flyIn(proxy, profile, naturalWidth, naturalHeight);
    }
    return imageReady(image).then(async () => {
      await proxyFlight;
      if (!dialogue.open || own !== viewerToken) return;
      viewer.removeAttribute('aria-busy');
      const prior = lightPhoto;
      lightPhoto = image;
      prior?.setAttribute('aria-hidden', 'true');
      viewer.append(image);
      $('[data-lightbox-count]', dialogue).textContent = (lightIndex + 1) + ' / ' + openPhotos.length;
      $('[data-lightbox-caption]', dialogue).textContent = photo.name;
      if (first && !proxyFlight) {
        await flyIn(image, profile, ...photo.size);
      } else {
        const mode = first && proxyFlight && profile.transition !== 'none' ? 'crossfade' : profile.transition;
        await engine.finished(engine.transition(image, viewer, profile, mode, direction));
      }
      if (prior !== lightPhoto) prior?.remove();
    }).catch(() => {
      if (!dialogue.open || own !== viewerToken) return;
      viewer.removeAttribute('aria-busy');
      $('[data-lightbox-count]', dialogue).textContent = (lightIndex + 1) + ' / ' + openPhotos.length;
      $('[data-lightbox-caption]', dialogue).textContent = photo.name;
      photoStatus.textContent = lightPhoto?.dataset.photo === id
        ? 'Доступна уменьшенная фотография.'
        : 'Фотография не загрузилась. Можно перейти к соседней.';
    });
  }

  const dialog = dialogController(dialogue, null, engine, {
    section: 'gallery',
    async beforeClose() {
      dialogue.toggleAttribute('data-gallery-closing', engine.transitions);
      const same = sourcePhoto === openPhotos[lightIndex];
      const target = same ? openSource : $$('button', thumbs).find(button => button.dataset.thumb === openPhotos[lightIndex]);
      const source = visibleBox(target);
      const eligible = source && source.width > 3 && source.height > 3 && lightPhoto?.dataset.photo === openPhotos[lightIndex];
      if (lightPhoto && eligible) {
        const id = lightPhoto.dataset.photo;
        const profile = engine.profile('gallery', id);
        const size = lightPhoto.naturalWidth > 0 ? [lightPhoto.naturalWidth, lightPhoto.naturalHeight] : PHOTOS[id].size;
        const bounds = displayedImage(viewer.getBoundingClientRect(), ...size);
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
    const thumb = source?.querySelector('img') || sectionImage || ((!source || source.closest('.hero')) && $$('[data-hero-frame] img', hero).at(-1));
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
    void paintLightbox(id, 'left', true, thumb);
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
  $('[data-gallery-prev]', section).addEventListener('click', () => changePhoto(-1));
  $('[data-gallery-next]', section).addEventListener('click', () => changePhoto(1));
  $('[data-lightbox-close]', dialogue).addEventListener('click', () => dialog.close());
  $('[data-lightbox-prev]', dialogue).addEventListener('click', () => move(-1));
  $('[data-lightbox-next]', dialogue).addEventListener('click', () => move(1));
  dialogue.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
  });
  function swipePhotos(surface, navigate) {
    let start;
    let preventClickUntil = 0;
    const reset = () => {
      start = null;
      surface.style.removeProperty('--swipe-x');
    };
    const direction = event => {
      if (!start) return;
      const touch = Array.from(event.changedTouches).find(item => item.identifier === start.identifier);
      if (!touch) return;
      return { x: touch.clientX - start.clientX, y: touch.clientY - start.clientY };
    };
    surface.addEventListener('touchstart', event => {
      reset();
      if (event.touches.length === 1) start = event.changedTouches[0];
    }, { passive: true });
    surface.addEventListener('touchmove', event => {
      const gesture = direction(event);
      if (!gesture || !engine.transitions || event.touches.length !== 1) return;
      const { x, y } = gesture;
      if (Math.abs(x) > 12 && Math.abs(x) > 1.3 * Math.abs(y)) {
        surface.style.setProperty('--swipe-x', Math.max(-35, Math.min(35, x * .26)) + 'px');
      }
    }, { passive: true });
    surface.addEventListener('touchend', event => {
      const gesture = direction(event);
      reset();
      if (gesture && Math.abs(gesture.x) > 42 && Math.abs(gesture.x) > 1.25 * Math.abs(gesture.y)) {
        preventClickUntil = performance.now() + 380;
        navigate(gesture.x > 0 ? -1 : 1);
      }
    }, { passive: true });
    surface.addEventListener('touchcancel', reset, { passive: true });
    surface.addEventListener('click', event => {
      if (performance.now() < preventClickUntil) event.preventDefault();
    });
  }
  swipePhotos(viewer, move);
  swipePhotos(main, changePhoto);
  for (const photo of $$('[data-media][data-asset]')) {
    if (photo.closest('a') || !PHOTOS[photo.dataset.asset]) continue;
    photo.dataset.galleryOpen = photo.dataset.asset;
    photo.tabIndex = 0;
    photo.setAttribute('role', 'button');
    photo.setAttribute('aria-label', 'Увеличить — ' + PHOTOS[photo.dataset.asset].name);
  }
  const captionLink = $('[data-hero-caption]', hero);
  captionLink.hidden = false;
  captionLink.addEventListener('click', () => {
    const activeFrame = $$('[data-hero-frame]', hero).at(-1);
    if (activeFrame) open(activeFrame.dataset.asset, captionLink);
  });
  const launch = (event, target) => {
    const source = target.closest('[data-gallery-open]');
    if (source && open(source.dataset.galleryOpen, source)) return true;
    if ((target === hero || target.classList.contains('hero-inner')) &&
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
    const inCategory = available.includes(id);
    const photos = inCategory ? available : all;
    const index = photos.indexOf(id);
    return index >= 0 ? showPhoto(index, true, photos, inCategory ? category : 'all') : Promise.resolve();
  } };
}
