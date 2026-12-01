// Lumina Studio: library, display picker, live preview, crop tool, adjustments.

import { WallpaperRenderer, computeLayout, fileUrl, isFullCrop } from './renderer.js';
import { centeredCrop, fitCropToAspect, moveCrop, normalisedAspect, resizeCrop } from './crop.js';
import {
  ADJUSTMENT_KEYS, FULL_CROP, app, applied, defaultAssignment, hasMedia, isDirty, loadDraft,
  mediaTypeOf, monitorLabel, monitors, playbackText, reconcileSelection, selectMonitor,
  selectedMonitor,
} from './state.js';
import {
  applyAppearance, call, clear, confirmDialog, fileName, h, icon, invoke, openMenu, range,
  segmented, tauriEvent, toast, toggle,
} from './ui.js';
import { ensureThumbnails, thumbUrl } from './thumbs.js';
import { openAbout, openOnboarding, openSettings, openSlideshow, checkForUpdates } from './dialogs.js';
import { mountMusic } from './music.js';

const root = document.getElementById('app');
const el = {};
let renderer = null;

// ---- layout shell --------------------------------------------------------------

function buildShell() {
  el.status = h('span.pill');
  el.pauseBtn = h('button.btn', { onclick: togglePauseAll });
  el.top = h(
    'header.topbar',
    h('div.brand-tile', h('img', { src: 'assets/app-icon.png', alt: '' })),
    h('div.col', h('h1.title', 'Lumina Studio'), h('div.small.muted', 'Live wallpapers')),
    h('div.grow'),
    el.status,
    el.pauseBtn,
    h('button.icon-btn', { title: 'About Lumina', onclick: openAbout }, icon('info')),
    h('button.icon-btn', { title: 'Settings', onclick: openSettings }, icon('settings')),
  );
  el.banner = h('div.banners');
  el.library = h('aside.library', { 'aria-label': 'Library' });
  el.displays = h('div.displays', { role: 'group', 'aria-label': 'Displays' });
  el.previewBox = h('div.preview-box');
  el.preview = h('div.preview-surface', { role: 'img', 'aria-label': 'Wallpaper preview' });
  el.cropLayer = h('div.crop-layer', { hidden: true });
  el.previewEmpty = h('div.preview-empty');
  el.previewNote = h('div.preview-note', { hidden: true });
  el.previewBox.append(el.preview, el.cropLayer, el.previewEmpty, el.previewNote);
  el.previewWrap = h('div.preview-wrap', el.previewBox);
  el.cropBar = h('div.crop-bar', { hidden: true });
  el.adjust = h('aside.adjust', { 'aria-label': 'Adjustments' });
  el.actions = h('div.actions');
  el.music = h('footer.music', { 'aria-label': 'Ambient music' });
  root.append(
    el.top,
    el.banner,
    h(
      'main',
      el.library,
      h(
        'section.config',
        el.displays,
        h('div.work', h('div.stage-col', el.previewWrap, el.cropBar), el.adjust),
        el.actions,
      ),
    ),
    el.music,
  );
  renderer = new WallpaperRenderer(el.preview, { preview: true });
  new ResizeObserver(sizePreview).observe(el.previewWrap);
}

// ---- top bar and banners -------------------------------------------------------

function renderTop() {
  const status = app.snapshot.status;
  const live = Object.keys(app.snapshot.data.assignments).filter((id) => monitors().some((m) => m.id === id));
  const playback = status.playback[app.selectedMonitor];
  const hasLive = !!applied();
  let text = 'No wallpaper on this display';
  let kind = '';
  if (hasLive) {
    text = playbackText(playback);
    kind = playback?.paused ? 'warn' : 'ok';
  }
  el.status.className = `pill ${kind}`;
  clear(el.status, hasLive ? h('span.dot') : null, text);
  clear(el.pauseBtn, icon(status.userPaused ? 'play' : 'pause'), status.userPaused ? 'Resume all' : 'Pause all');
  el.pauseBtn.disabled = live.length === 0;
  el.pauseBtn.title = status.userPaused ? 'Resume every wallpaper' : 'Pause every wallpaper';
}

function togglePauseAll() {
  call('set_user_paused', { paused: !app.snapshot.status.userPaused });
}

function renderBanners() {
  const banners = [];
  for (const [id, problem] of Object.entries(app.snapshot.status.health || {})) {
    const monitor = monitors().find((m) => m.id === id);
    banners.push(
      h(
        'div.banner.warn',
        icon('warning'),
        h('div.grow', h('strong', monitor ? `Display ${monitor.index + 1}: ` : ''), problem),
      ),
    );
  }
  if (app.update) {
    banners.push(
      h(
        'div.banner',
        icon('info'),
        h('div.grow', `Lumina ${app.update.version} is available. You are on ${app.snapshot.version}.`),
        h('button.btn', { onclick: () => call('open_external', { target: 'releases' }) }, 'View release'),
        h('button.icon-btn', { title: 'Dismiss', onclick: () => { app.update = null; renderBanners(); } }, icon('close')),
      ),
    );
  }
  clear(el.banner, banners);
}

// ---- library -------------------------------------------------------------------

const FILTERS = [
  ['all', 'All'],
  ['video', 'Video'],
  ['image', 'Image'],
  ['animatedImage', 'GIF'],
  ['starred', 'Starred'],
];
const BADGES = { video: 'Video', animatedImage: 'GIF', image: 'Image' };

function visibleItems() {
  const q = app.query.trim().toLowerCase();
  return app.snapshot.data.library
    .filter((item) => {
      if (app.filter === 'starred' && !item.favorite) return false;
      if (app.filter !== 'all' && app.filter !== 'starred' && item.mediaType !== app.filter) return false;
      return !q || fileName(item.path).toLowerCase().includes(q);
    })
    .sort((a, b) => fileName(a.path).localeCompare(fileName(b.path), undefined, { sensitivity: 'base' }));
}

function liveOn(path) {
  const lower = path.toLowerCase();
  return monitors().filter((m) => applied(m.id)?.filePath?.toLowerCase() === lower);
}

function renderLibrary() {
  el.library.classList.toggle('collapsed', app.libraryCollapsed);
  const count = app.snapshot.data.library.length;
  const collapse = () => {
    app.libraryCollapsed = !app.libraryCollapsed;
    localStorage.setItem('lumina.libraryCollapsed', app.libraryCollapsed ? '1' : '0');
    renderLibrary();
  };
  if (app.libraryCollapsed) {
    clear(
      el.library,
      h('button.icon-btn', { title: 'Show library', onclick: collapse }, icon('chevronRight')),
      h('div.rail-label', `Library · ${count}`),
    );
    return;
  }

  const search = h('input.search', {
    type: 'search',
    placeholder: 'Search library…',
    value: app.query,
    'aria-label': 'Search library',
    oninput: (e) => {
      app.query = e.target.value;
      renderGrid();
    },
  });
  el.grid = h('div.grid');
  clear(
    el.library,
    h(
      'div.lib-head',
      h('button.icon-btn', { title: 'Hide library', onclick: collapse }, icon('chevronLeft')),
      h('div.col.grow', h('h2.title', 'Library'), h('div.small.muted', 'Click to preview, double-click to apply')),
      h('span.pill', String(count)),
    ),
    search,
    h(
      'div.chips',
      FILTERS.map(([key, label]) =>
        // Favourites are marked with a star everywhere else, so the filter is one too.
        key === 'starred'
          ? h('button.chip.icon-chip', { title: 'Starred', 'aria-label': 'Starred', 'aria-pressed': String(app.filter === key), onclick: () => { app.filter = key; renderLibrary(); } }, icon('star', app.filter === key ? 'fill' : ''))
          : h('button.chip', { 'aria-pressed': String(app.filter === key), onclick: () => { app.filter = key; renderLibrary(); } }, label),
      ),
    ),
    el.grid,
    h('button.btn.block', { onclick: addToLibrary }, icon('plus'), 'Add to Library'),
  );
  renderGrid();
}

function emptyState(title, subtitle, action) {
  return h('div.empty', h('div.empty-title', title), h('div.muted', subtitle), action);
}

function renderGrid() {
  if (!el.grid) return;
  const items = visibleItems();
  if (!items.length) {
    const total = app.snapshot.data.library.length;
    const showAll = h('button.btn', { onclick: () => { app.filter = 'all'; app.query = ''; renderLibrary(); } }, 'Show All');
    let state;
    if (!total) {
      state = emptyState('Your library is empty', 'Add videos, GIFs, or images, or drop files anywhere on this window.',
        h('button.btn.primary', { onclick: addToLibrary }, 'Add to Library'));
    } else if (app.query.trim()) {
      state = emptyState(`No results for "${app.query.trim()}"`, 'Try a different search, or clear it to see everything.',
        h('button.btn', { onclick: () => { app.query = ''; renderLibrary(); } }, 'Clear Search'));
    } else if (app.filter === 'starred') {
      state = emptyState('No favorites yet', 'Star wallpapers in the grid to find them quickly here.', showAll);
    } else {
      state = emptyState('Nothing matches this filter', 'Show all wallpapers or add more media.', showAll);
    }
    clear(el.grid, state);
    return;
  }
  clear(el.grid, items.map(renderCard));
  ensureThumbnails(items.filter((i) => !i.missing), updateThumb);
}

function renderCard(item) {
  const selected = !app.draft?.slideshowItems?.length && app.draft?.filePath?.toLowerCase() === item.path.toLowerCase();
  const live = liveOn(item.path);
  const name = fileName(item.path);
  const thumb = h('div.thumb', { dataset: { path: item.path } });
  paintThumb(thumb, item);
  const toggleFavorite = () => call('set_favorite', { path: item.path, favorite: !item.favorite });
  // Two sibling buttons (choose, favourite) rather than a button inside a button.
  const main = h(
    'button.card-main',
    {
      type: 'button',
      title: item.path,
      'aria-pressed': String(selected),
      'aria-label': `${name}${item.missing ? ', file missing' : ''}${live.length ? `, on display ${live.map((m) => m.index + 1).join(' and ')}` : ''}`,
      onclick: () => chooseMedia(item),
      ondblclick: () => chooseMedia(item, true),
      onkeydown: (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
          e.preventDefault();
          chooseMedia(item, true);
        }
      },
    },
    thumb,
    h('div.name.truncate', name),
  );
  return h(
    `div.card${selected ? '.selected' : ''}${item.missing ? '.missing' : ''}${item.favorite ? '.fav' : ''}`,
    {
      oncontextmenu: (e) => {
        e.preventDefault();
        openMenu(e.clientX, e.clientY, [
          { label: 'Preview on this display', action: () => chooseMedia(item) },
          { label: 'Set as Wallpaper', action: () => chooseMedia(item, true) },
          { label: item.favorite ? 'Remove from Favorites' : 'Add to Favorites', action: toggleFavorite },
          '-',
          { label: 'Remove from Library', danger: true, action: () => removeFromLibrary(item) },
        ]);
      },
    },
    main,
    h('span.badge', item.missing ? 'Missing' : BADGES[item.mediaType] || ''),
    live.length ? h('span.badge.live', `On ${live.map((m) => m.index + 1).join(', ')}`) : null,
    h(
      'button.icon-btn.star',
      {
        type: 'button',
        title: item.favorite ? 'Remove from favorites' : 'Add to favorites',
        'aria-label': `${item.favorite ? 'Remove' : 'Add'} ${name} ${item.favorite ? 'from' : 'to'} favorites`,
        'aria-pressed': String(!!item.favorite),
        onclick: toggleFavorite,
      },
      icon('star', item.favorite ? 'fill' : ''),
    ),
  );
}

function paintThumb(thumb, item) {
  const url = thumbUrl(item.path);
  if (item.missing) clear(thumb, h('span.faint.small', 'File not found'));
  else if (url === 'fail') clear(thumb, h('span.faint.small', 'No preview'));
  else if (url) clear(thumb, h('img', { src: url, alt: '', draggable: false, loading: 'lazy' }));
  else clear(thumb, h('span.spinner'));
}

function updateThumb(path) {
  const item = app.snapshot.data.library.find((i) => i.path === path);
  for (const thumb of el.grid?.querySelectorAll('.thumb') || []) {
    if (thumb.dataset.path === path && item) paintThumb(thumb, item);
  }
}

async function addToLibrary() {
  const result = await call('pick_media');
  reportAdd(result);
}

function reportAdd(result) {
  if (!result) return;
  if (result.rejected?.length) {
    const first = result.rejected[0];
    const more = result.rejected.length > 1 ? ` (and ${result.rejected.length - 1} more)` : '';
    toast(`${fileName(first.path)}: ${first.reason}${more}. Supported: MP4, MOV, WebM, MKV, GIF, PNG, JPG, WebP, AVIF, BMP.`, 'error');
  } else if (result.added?.length) {
    toast(result.added.length === 1 ? 'Added to library' : `Added ${result.added.length} items`);
  }
}

async function removeFromLibrary(item) {
  const live = liveOn(item.path);
  const ok = await confirmDialog({
    title: 'Remove from Library?',
    message: live.length
      ? `"${fileName(item.path)}" is the wallpaper on display ${live.map((m) => m.index + 1).join(', ')}. Removing it also clears it there. The file itself is not deleted.`
      : `"${fileName(item.path)}" will be removed from Lumina. The file itself is not deleted.`,
    confirmLabel: 'Remove',
    danger: true,
  });
  if (!ok) return;
  if (app.draft?.filePath?.toLowerCase() === item.path.toLowerCase()) {
    app.draft.filePath = null;
    app.draft.mediaType = 'unknown';
  }
  await call('remove_media', { path: item.path });
}

/// Stages a library item on the selected display; with `applyNow` it also goes live.
function chooseMedia(item, applyNow = false) {
  if (item.missing) {
    toast('That file is missing. Reconnect its drive or remove it from the library.', 'error');
    return;
  }
  if (!app.draft) {
    toast('Choose a display first');
    return;
  }
  const changed = app.draft.filePath !== item.path || app.draft.slideshowItems.length > 0;
  if (changed) {
    app.draft.filePath = item.path;
    app.draft.mediaType = item.mediaType;
    app.draft.slideshowItems = [];
    // Frame choices and crop belong to the previous file.
    app.draft.videoFrameTime = null;
    app.draft.useStaticVideoFrame = false;
    app.draft.cropRect = { ...FULL_CROP };
    exitCrop();
  }
  renderGrid();
  renderConfig();
  if (applyNow) applyDraft();
}

// ---- displays ------------------------------------------------------------------

function renderDisplays() {
  const list = monitors();
  if (!list.length) {
    clear(el.displays, h('div.muted', 'No displays detected.'));
    return;
  }
  clear(
    el.displays,
    list.map((m) => {
      const live = applied(m.id);
      const playback = app.snapshot.status.playback[m.id];
      const state = !live ? 'none' : playback?.paused ? 'paused' : 'live';
      return h(
        `button.display${m.id === app.selectedMonitor ? '.selected' : ''}`,
        {
          title: !live ? 'No wallpaper' : playbackText(playback),
          'aria-pressed': String(m.id === app.selectedMonitor),
          onclick: () => switchDisplay(m.id),
        },
        h('div.display-screen', { style: { aspectRatio: `${m.bounds.width} / ${m.bounds.height}` } }, String(m.index + 1)),
        h(
          'div.col.grow',
          h('div.row', h('strong.truncate', m.name), m.primary ? h('span.pill', 'Main') : null, live?.keepOnStartup ? h('span.pill.pin', icon('pin'), 'Pinned') : null),
          h('div.small.muted.mono', `${m.bounds.width} × ${m.bounds.height}`, m.scale !== 1 ? ` · ${Math.round(m.scale * 100)}%` : ''),
        ),
        h(`span.state.${state}`, { 'aria-hidden': 'true' }),
      );
    }),
  );
}

async function switchDisplay(id) {
  if (id === app.selectedMonitor) return;
  if (isDirty()) {
    const ok = await confirmDialog({
      title: 'Discard unapplied changes?',
      message: 'You have changes on this display that are not applied yet.',
      confirmLabel: 'Discard',
      danger: true,
    });
    if (!ok) return;
  }
  selectMonitor(id);
  renderAll();
}

// ---- preview -------------------------------------------------------------------

function sizePreview() {
  const monitor = selectedMonitor();
  const aspect = monitor ? monitor.bounds.width / monitor.bounds.height : 16 / 9;
  const availW = el.previewWrap.clientWidth;
  const availH = el.previewWrap.clientHeight;
  if (availW <= 0 || availH <= 0) return;
  let w = availW;
  let height = w / aspect;
  if (height > availH) {
    height = availH;
    w = height * aspect;
  }
  el.previewBox.style.width = `${Math.floor(w)}px`;
  el.previewBox.style.height = `${Math.floor(height)}px`;
  if (app.cropMode) drawCrop();
}

function previewAssignment() {
  const d = app.draft;
  if (!hasMedia(d)) return null;
  // Crop mode shows the whole source so the rectangle can be placed on it.
  if (app.cropMode) return { ...d, cropRect: { ...FULL_CROP }, scaling: 'fit' };
  return d;
}

function renderPreview() {
  const monitor = selectedMonitor();
  const d = app.draft;
  renderer.setAssignment(previewAssignment());
  renderer.setPaused(document.hidden);
  const empty = !hasMedia(d);
  el.previewEmpty.hidden = !empty;
  if (empty) {
    clear(
      el.previewEmpty,
      icon(monitor ? 'image' : 'display', 'big'),
      h('div.empty-title', monitor ? 'No wallpaper assigned' : 'No display selected'),
      h('div.muted', monitor ? 'Pick one from the library.' : 'Connect a display to get started.'),
    );
  }
  const slides = d?.slideshowItems?.length || 0;
  el.previewNote.hidden = !slides;
  if (slides) clear(el.previewNote, icon('slides'), `Slideshow · ${slides} image${slides === 1 ? '' : 's'}`);
  sizePreview();
}

// ---- crop tool -----------------------------------------------------------------

let cropGeometry = null; // { frame: {x,y,w,h} of the source inside the preview, k }

function sourceSize() {
  const layer = renderer.layer;
  return layer?.ready && layer.naturalW > 0 ? { w: layer.naturalW, h: layer.naturalH } : null;
}

function canCrop() {
  const d = app.draft;
  return !!d?.filePath && !d.slideshowItems.length;
}

function enterCrop() {
  if (!canCrop()) return;
  app.cropMode = true;
  renderPreview();
  renderAdjust();
  // The source size is known once the preview layer has loaded.
  const start = performance.now();
  const wait = () => {
    if (!app.cropMode) return;
    const size = sourceSize();
    if (size) {
      const monitor = selectedMonitor();
      const k = normalisedAspect(size.w, size.h, monitor.bounds.width / monitor.bounds.height);
      app.draft.cropRect = isFullCrop(app.draft.cropRect) ? centeredCrop(k) : fitCropToAspect(app.draft.cropRect, k);
      renderCropBar();
      drawCrop();
      renderActions();
    } else if (performance.now() - start < 8000) {
      requestAnimationFrame(wait);
    } else {
      exitCrop();
      toast('Could not read this file to crop it', 'error');
    }
  };
  wait();
  renderCropBar();
}

function exitCrop() {
  if (!app.cropMode) return;
  app.cropMode = false;
  el.cropLayer.hidden = true;
  el.cropBar.hidden = true;
  cropGeometry = null;
}

function renderCropBar() {
  el.cropBar.hidden = !app.cropMode;
  if (!app.cropMode) return;
  const resetCrop = () => {
    if (!cropGeometry) return;
    app.draft.cropRect = centeredCrop(cropGeometry.k);
    drawCrop();
    renderActions();
  };
  const removeCrop = () => {
    app.draft.cropRect = { ...FULL_CROP };
    exitCrop();
    renderConfig();
  };
  clear(
    el.cropBar,
    h('span.muted.grow.small', 'Drag to move · corners resize · shape matches this display'),
    h('button.btn', { onclick: resetCrop }, 'Reset'),
    h('button.btn', { onclick: removeCrop }, 'Remove Crop'),
    h('button.btn.primary', { onclick: () => { exitCrop(); renderConfig(); } }, icon('check'), 'Done'),
  );
}

function drawCrop() {
  const size = sourceSize();
  const monitor = selectedMonitor();
  if (!app.cropMode || !size || !monitor) return;
  const boxW = el.previewBox.clientWidth;
  const boxH = el.previewBox.clientHeight;
  const frame = computeLayout(boxW, boxH, size.w, size.h, FULL_CROP, 'fit').frame;
  const k = normalisedAspect(size.w, size.h, monitor.bounds.width / monitor.bounds.height);
  cropGeometry = { frame, k };
  const c = app.draft.cropRect;
  const rect = h('div.crop-rect', {
    style: {
      left: `${frame.x + c.x * frame.w}px`,
      top: `${frame.y + c.y * frame.h}px`,
      width: `${c.width * frame.w}px`,
      height: `${c.height * frame.h}px`,
    },
    tabIndex: 0,
    role: 'group',
    'aria-label': 'Crop area. Arrow keys move it, Shift with arrow keys resizes it.',
    onpointerdown: (e) => startCropDrag(e, 'move'),
    onkeydown: nudgeCrop,
  });
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    rect.appendChild(h(`div.crop-handle.${corner}`, { onpointerdown: (e) => startCropDrag(e, corner) }));
  }
  el.cropLayer.hidden = false;
  clear(el.cropLayer, rect);
}

function startCropDrag(event, mode) {
  if (!cropGeometry) return;
  event.preventDefault();
  event.stopPropagation();
  const { frame, k } = cropGeometry;
  const origin = { ...app.draft.cropRect };
  const startX = event.clientX;
  const startY = event.clientY;
  const boxRect = el.previewBox.getBoundingClientRect();
  const target = event.currentTarget;
  target.setPointerCapture(event.pointerId);
  el.cropLayer.classList.add('dragging');
  const onMove = (e) => {
    if (mode === 'move') {
      app.draft.cropRect = moveCrop(origin, (e.clientX - startX) / frame.w, (e.clientY - startY) / frame.h);
    } else {
      const px = (e.clientX - boxRect.left - frame.x) / frame.w;
      const py = (e.clientY - boxRect.top - frame.y) / frame.h;
      app.draft.cropRect = resizeCrop(origin, mode, px, py, k);
    }
    drawCropPosition();
  };
  const onUp = () => {
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', onUp);
    target.removeEventListener('pointercancel', onUp);
    el.cropLayer.classList.remove('dragging');
    renderActions();
  };
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onUp);
}

/// Keyboard control for the crop: arrows move by 1%, Shift+arrows resize from the
/// bottom-right corner.
function nudgeCrop(event) {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!step || !cropGeometry) return;
  event.preventDefault();
  const c = app.draft.cropRect;
  const amount = 0.01;
  if (event.shiftKey) {
    const grow = (step[0] + step[1]) * amount;
    app.draft.cropRect = resizeCrop(c, 'se', c.x + c.width + grow, c.y + c.height + grow / cropGeometry.k, cropGeometry.k);
  } else {
    app.draft.cropRect = moveCrop(c, step[0] * amount, step[1] * amount);
  }
  drawCropPosition();
  renderActions();
}

/// Moves the existing crop element (keeps pointer capture alive during a drag).
function drawCropPosition() {
  const rect = el.cropLayer.querySelector('.crop-rect');
  if (!rect || !cropGeometry) return;
  const { frame } = cropGeometry;
  const c = app.draft.cropRect;
  rect.style.left = `${frame.x + c.x * frame.w}px`;
  rect.style.top = `${frame.y + c.y * frame.h}px`;
  rect.style.width = `${c.width * frame.w}px`;
  rect.style.height = `${c.height * frame.h}px`;
}

// ---- adjust column -------------------------------------------------------------

const SCALING_HELP = {
  fit: 'The whole picture is visible, with bars where it does not fill the screen.',
  fill: 'Fills the screen. Edges may be cut off.',
  stretch: 'Stretches to the screen. May look distorted.',
};
const LOOP_HELP = {
  loop: 'Plays continuously, restarting from the beginning each time it ends.',
  once: 'Plays once all the way through, then the display goes black.',
  bounce: 'Plays forward, then backward, alternating. Uses more CPU than Loop on Windows.',
};

function group(title, ...children) {
  return h('section.group', title ? h('h3', title) : null, children);
}

/// A labelled slider bound to one draft field. Double-click the label to reset it.
function slider(label, key, { min, max, step, format, fallback }) {
  const readout = h('span.mono.muted', format(app.draft[key] ?? fallback));
  const input = range({
    min, max, step, label,
    value: app.draft[key] ?? fallback,
    valueText: format,
    oninput: (value) => {
      app.draft[key] = value;
      readout.textContent = format(value);
      draftChanged();
    },
  });
  const reset = () => {
    app.draft[key] = fallback;
    renderAdjust();
    draftChanged();
  };
  return h('div.field', h('div.row', h('label.grow', { title: 'Double-click to reset', ondblclick: reset }, label), readout), input);
}

function switchRow(label, key, help, { disabled = false, onAfter } = {}) {
  return h(
    'div.field',
    h(
      'div.row',
      h('div.col.grow', h('label', label), help ? h('div.small.muted', help) : null),
      toggle(app.draft[key], (value) => {
        app.draft[key] = value;
        onAfter?.(value);
        renderAdjust();
        draftChanged();
      }, { disabled, label }),
    ),
  );
}

function renderAdjust() {
  el.adjust.hidden = !app.adjustOpen;
  if (!app.adjustOpen) return;
  const d = app.draft;
  if (!d) {
    clear(el.adjust, h('div.muted', 'Choose a display to adjust its wallpaper.'));
    return;
  }
  const slideshow = d.slideshowItems.length > 0;
  const type = slideshow ? 'slideshow' : d.mediaType;
  const sections = [];

  sections.push(
    h(
      `section.group.pin-card${d.keepOnStartup ? '.on' : ''}`,
      h(
        'div.row',
        icon('pin'),
        h(
          'div.col.grow',
          h('label', 'Keep on startup'),
          h('div.small.muted', d.keepOnStartup ? 'Restores this wallpaper when Lumina starts.' : 'Stays until you clear it or quit Lumina.'),
        ),
        toggle(d.keepOnStartup, setKeepOnStartup, { label: 'Keep on startup' }),
      ),
    ),
  );

  if (!slideshow) {
    sections.push(
      group(
        'Display',
        h('div.field', h('label', 'Scaling'), segmented([['fit', 'Fit'], ['fill', 'Fill'], ['stretch', 'Stretch']], d.scaling, (v) => { d.scaling = v; renderAdjust(); draftChanged(); })),
        h('div.small.muted', SCALING_HELP[d.scaling]),
        h('button.btn.block', { disabled: !canCrop(), onclick: () => (app.cropMode ? (exitCrop(), renderConfig()) : enterCrop()) }, icon('crop'),
          app.cropMode ? 'Finish Cropping' : isFullCrop(d.cropRect) ? 'Crop…' : 'Edit Crop…'),
      ),
    );
  }

  sections.push(
    group(
      'Visual Effects',
      slider('Brightness', 'brightness', { min: -0.5, max: 0.5, step: 0.05, fallback: 0, format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%` }),
      slider('Opacity', 'opacity', { min: 0, max: 1, step: 0.01, fallback: 1, format: (v) => `${Math.round(v * 100)}%` }),
      slider('Saturation', 'saturation', { min: 0, max: 2, step: 0.05, fallback: 1, format: (v) => v.toFixed(2) }),
      slider('Hue', 'hue', { min: -180, max: 180, step: 1, fallback: 0, format: (v) => `${Math.round(v)}°` }),
      switchRow('Grayscale', 'grayscale'),
    ),
  );

  if (type === 'video') {
    const fadeAllowed = d.loopMode === 'loop' && !d.useStaticVideoFrame;
    const startAt = d.videoFrameTime ?? 0;
    sections.push(
      group(
        'Playback & Looping',
        slider('Playback Speed', 'playbackSpeed', { min: 0.25, max: 4, step: 0.25, fallback: 1, format: (v) => `${v.toFixed(2)}x` }),
        h('div.field', h('label', 'Loop Mode'), segmented([['loop', 'Loop'], ['once', 'Play Once'], ['bounce', 'Bounce']], d.loopMode, (v) => { d.loopMode = v; renderAdjust(); draftChanged(); }, { disabled: d.useStaticVideoFrame })),
        h('div.small.muted', LOOP_HELP[d.loopMode]),
        switchRow('Fade at loop point', 'loopFadeEnabled', fadeAllowed ? 'Fades through black as the video restarts.' : 'Available in Loop mode.', { disabled: !fadeAllowed }),
        d.loopFadeEnabled && fadeAllowed
          ? [
              slider('Fade Duration', 'loopFadeDuration', { min: 0.2, max: 5, step: 0.05, fallback: 1.5, format: (v) => `${Math.round(v * 1000)} ms` }),
              h('div.field', h('label', 'Easing'), segmented([['linear', 'Linear'], ['easeIn', 'In'], ['easeInOut', 'In/Out'], ['easeOut', 'Out']], d.loopFadeEasing, (v) => { d.loopFadeEasing = v; renderAdjust(); draftChanged(); })),
            ]
          : null,
        (() => {
          const readout = h('span.mono.muted', `${Math.round(startAt * 100)}%`);
          return h(
            'div.field',
            h('div.row', h('label.grow', 'Start position'), readout),
            range({
              min: 0, max: 1, step: 0.005, value: startAt, label: 'Start position',
              oninput: (v) => {
                d.videoFrameTime = v > 0 ? v : d.useStaticVideoFrame ? 0 : null;
                readout.textContent = `${Math.round(v * 100)}%`;
                draftChanged();
              },
            }),
          );
        })(),
        switchRow('Freeze on this frame', 'useStaticVideoFrame', 'Shows a still from the video instead of playing it.', {
          onAfter: (on) => {
            if (on && d.videoFrameTime == null) d.videoFrameTime = 0;
            if (!on && d.videoFrameTime === 0) d.videoFrameTime = null;
          },
        }),
        slider('Volume', 'audioVolume', { min: 0, max: 1, step: 0.01, fallback: 0, format: (v) => (v < 0.01 ? 'Muted' : `${Math.round(v * 100)}%`) }),
        h('div.small.muted', 'The preview is always silent.'),
      ),
    );
  } else if (type === 'animatedImage') {
    sections.push(group('Playback', h('div.small.muted', 'GIFs play at their own speed and loop forever.')));
  }

  const summary = slideshow
    ? `${d.slideshowItems.length} image${d.slideshowItems.length === 1 ? '' : 's'} · ${d.slideshowInterval}s · ${d.slideshowTransition === 'cut' ? 'Cut' : 'Fade'}${d.slideshowKenBurnsEnabled ? ' · Ken Burns' : ''}`
    : 'Build an image queue for this display.';
  sections.push(
    group(
      'Slideshow',
      h('div.small.muted', summary),
      h(
        'div.row',
        h('button.btn.grow', { onclick: () => openSlideshow(renderAll) }, icon('slides'), slideshow ? 'Configure…' : 'Create Slideshow…'),
      ),
    ),
  );

  const scroll = el.adjust.scrollTop;
  clear(el.adjust, sections);
  el.adjust.scrollTop = scroll;
}

/// Keep on startup saves immediately when a wallpaper is already live, because it
/// is about the applied wallpaper, not about how it looks.
async function setKeepOnStartup(value) {
  app.draft.keepOnStartup = value;
  const current = applied();
  if (current) {
    await call('apply_assignment', { assignment: { ...current, keepOnStartup: value } });
  }
  renderAdjust();
  renderActions();
  renderDisplays();
}

/// Called after any staged edit: refresh the preview and the Apply button only.
function draftChanged() {
  renderer.setAssignment(previewAssignment());
  renderActions();
}

// ---- action bar ----------------------------------------------------------------

let applying = false;

function renderActions() {
  const d = app.draft;
  const live = applied();
  const dirty = isDirty();
  const media = hasMedia(d);
  // One primary action at most. When there is nothing to apply the slot states
  // where things stand instead of showing a dead button.
  let lead;
  if (media && dirty) {
    lead = h('button.btn.primary.apply', { disabled: applying, onclick: applyDraft, title: 'Apply to Wallpaper (Ctrl+Enter)' },
      applying ? h('span.spinner') : icon('check'), applying ? 'Applying…' : 'Apply to Wallpaper');
  } else if (media) {
    lead = h('div.apply-state.ok', { role: 'status' }, icon('check'), 'Up to date');
  } else {
    lead = h('div.apply-state', { role: 'status' }, 'No wallpaper staged');
  }
  clear(
    el.actions,
    lead,
    dirty && live ? h('button.btn.ghost', { onclick: () => { loadDraft(); exitCrop(); renderAll(); }, title: 'Go back to what is on the desktop' }, 'Revert') : null,
    media ? h('button.btn.ghost', { onclick: resetAdjustments, title: 'Reset crop, effects and playback to defaults' }, 'Reset Adjustments') : null,
    h('div.grow'),
    live ? h('button.btn.ghost.danger', { onclick: clearDisplay, title: 'Remove the wallpaper from this display' }, icon('trash'), 'Clear') : null,
    h('button.btn', { 'aria-pressed': String(app.adjustOpen), 'aria-expanded': String(app.adjustOpen), onclick: toggleAdjust }, icon('sliders'), 'Adjust'),
  );
}

function toggleAdjust() {
  app.adjustOpen = !app.adjustOpen;
  localStorage.setItem('lumina.adjustOpen', app.adjustOpen ? '1' : '0');
  renderAdjust();
  renderActions();
}

async function applyDraft() {
  if (!hasMedia(app.draft) || applying) return;
  exitCrop();
  applying = true;
  renderActions();
  try {
    await call('apply_assignment', { assignment: app.draft });
    // The backend's sanitized copy is now the truth; restage from it.
    app.snapshot = await invoke('get_state');
    loadDraft();
    toast('Wallpaper applied');
  } catch {
    // `call` already told the user what went wrong; keep their staged edits.
  } finally {
    applying = false;
    renderAll();
  }
}

function resetAdjustments() {
  const defaults = defaultAssignment(app.selectedMonitor);
  for (const key of ADJUSTMENT_KEYS) app.draft[key] = structuredClone(defaults[key]);
  exitCrop();
  renderConfig();
}

async function clearDisplay() {
  await call('clear_monitor', { monitorId: app.selectedMonitor });
  app.snapshot = await invoke('get_state');
  exitCrop();
  loadDraft();
  renderAll();
}

// ---- wiring --------------------------------------------------------------------

function renderConfig() {
  renderDisplays();
  renderPreview();
  renderCropBar();
  renderAdjust();
  renderActions();
}

export function renderAll() {
  if (!app.snapshot) return;
  applyAppearance(app.snapshot.data.settings.ui);
  reconcileSelection();
  renderTop();
  renderBanners();
  renderLibrary();
  renderConfig();
}

/// Everything in a snapshot that Studio's main screen is drawn from. Music and
/// live status have their own lighter update paths.
function screenKey(snapshot) {
  if (!snapshot) return '';
  const { library, assignments, settings } = snapshot.data;
  return JSON.stringify([snapshot.monitors, library, assignments, settings, snapshot.autostart]);
}

function onSnapshot(snapshot) {
  if (screenKey(snapshot) === screenKey(app.snapshot)) {
    // Nothing on screen changed (a music or status update): do not rebuild
    // controls the user may be dragging.
    app.snapshot = snapshot;
    renderTop();
    return;
  }
  const wasDirty = isDirty();
  const before = JSON.stringify(applied());
  app.snapshot = snapshot;
  reconcileSelection();
  // Follow backend changes unless the user has edits in progress.
  if (!wasDirty && JSON.stringify(applied()) !== before) loadDraft();
  renderAll();
}

async function start() {
  buildShell();
  app.snapshot = await invoke('get_state');
  reconcileSelection();
  renderAll();
  mountMusic(el.music);

  await tauriEvent.listen('state', (e) => onSnapshot(e.payload));
  await tauriEvent.listen('status', (e) => {
    if (!app.snapshot) return;
    app.snapshot.status = e.payload;
    renderTop();
    renderBanners();
    renderDisplays();
  });
  await tauriEvent.listen('tauri://drag-drop', async (e) => {
    const paths = e.payload?.paths || [];
    if (paths.length) reportAdd(await call('add_media', { paths }));
  });

  document.addEventListener('visibilitychange', () => renderer.setPaused(document.hidden));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && app.cropMode && !document.querySelector('.scrim')) {
      exitCrop();
      renderConfig();
    }
    if (e.key === 'Enter' && e.ctrlKey && isDirty() && !document.querySelector('.scrim')) applyDraft();
  });
  window.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('input')) e.preventDefault();
  });

  // Pick up anything that changed between the first read and the listeners.
  onSnapshot(await invoke('get_state'));

  const settings = app.snapshot.data.settings;
  if (!settings.hasShownOnboarding) openOnboarding();
  if (settings.autoCheckUpdates) setTimeout(() => checkForUpdates(false).then(renderBanners), 3000);
}

start().catch((err) => {
  console.error(err);
  root.append(h('div.fatal', 'Lumina Studio could not start: ', String(err?.message || err)));
});
