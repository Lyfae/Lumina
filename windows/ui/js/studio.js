// Lumina Studio, "The Hang": the window is a gallery wall. Each display hangs on it
// as a framed work at its true relative size with a wall label underneath. The
// Library is a tray along the bottom and Adjust is a sheet that opens on request.

import { WallpaperRenderer, computeLayout, fileUrl, isFullCrop } from './renderer.js';
import { centeredCrop, fitCropToAspect, moveCrop, normalisedAspect, resizeCrop } from './crop.js';
import {
  ADJUSTMENT_KEYS, FULL_CROP, app, applied, defaultAssignment, hasMedia, isDirty, loadDraft,
  monitors, playbackText, reconcileSelection, selectMonitor,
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

// Adjust starts closed every time: the wall is the first thing you see.
app.adjustOpen = false;
app.libraryOpen = false;

// ---- layout shell --------------------------------------------------------------

function buildShell() {
  el.musicLabel = h('span.truncate', 'Music');
  el.musicChip = h('button.btn.ghost.music-chip', { 'aria-haspopup': 'dialog', 'aria-expanded': 'false', title: 'Ambient music', onclick: toggleMusic }, icon('music'), el.musicLabel);
  el.pauseBtn = h('button.btn.ghost', { onclick: togglePauseAll });
  el.music = h('div.music', { hidden: true, role: 'dialog', 'aria-label': 'Ambient music' });
  el.top = h(
    'header.topbar',
    h('h1.title', 'Lumina Studio'),
    el.musicChip,
    el.pauseBtn,
    h('button.icon-btn', { title: 'About Lumina', onclick: openAbout }, icon('info')),
    h('button.icon-btn', { title: 'Settings', onclick: openSettings }, icon('settings')),
    el.music,
  );
  el.banner = h('div.banners');

  el.pieces = h('div.pieces');
  el.minis = h('div.minis', { hidden: true, role: 'group', 'aria-label': 'Other displays' });
  el.previewBox = h('div.preview-box', { hidden: true });
  el.preview = h('div.preview-surface', { role: 'img', 'aria-label': 'Wallpaper preview' });
  el.cropLayer = h('div.crop-layer', { hidden: true });
  el.previewEmpty = h('div.preview-empty');
  el.previewNote = h('div.preview-note', { hidden: true });
  el.previewBox.append(el.preview, el.cropLayer, el.previewEmpty, el.previewNote);
  el.wall = h('div.wall', { role: 'group', 'aria-label': 'Your displays' }, el.pieces, el.previewBox, el.minis);

  el.tray = h('section.tray', { 'aria-label': 'Library' });
  el.adjust = h('aside.adjust', { 'aria-label': 'Adjust', hidden: true });
  root.append(el.top, el.banner, h('main', h('div.wall-col', el.wall, el.tray), el.adjust));

  renderer = new WallpaperRenderer(el.preview, { preview: true });
  new ResizeObserver(layoutWall).observe(el.wall);
}

function toggleMusic(force) {
  const open = typeof force === 'boolean' ? force : el.music.hidden;
  el.music.hidden = !open;
  el.musicChip.setAttribute('aria-expanded', String(open));
}

function onMusicSummary({ title, playing }) {
  el.musicLabel.textContent = title || 'Music';
  el.musicChip.classList.toggle('playing', playing);
  el.musicChip.title = title ? `${playing ? 'Playing' : 'Paused'}: ${title}` : 'Ambient music';
}

// ---- top bar and banners -------------------------------------------------------

function renderTop() {
  const status = app.snapshot.status;
  const live = Object.keys(app.snapshot.data.assignments).filter((id) => monitors().some((m) => m.id === id));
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

function usesPath(assignment, path) {
  if (!assignment) return false;
  const lower = path.toLowerCase();
  if (assignment.filePath?.toLowerCase() === lower) return true;
  return (assignment.slideshowItems || []).some((p) => p.toLowerCase() === lower);
}

function liveOn(path) {
  return monitors().filter((m) => usesPath(applied(m.id), path));
}

/// True when removing `path` would leave this display with no wallpaper.
function wouldClearDisplay(path, monitor) {
  const a = applied(monitor.id);
  if (!a) return false;
  const lower = path.toLowerCase();
  if (a.filePath?.toLowerCase() === lower) return true;
  const slides = a.slideshowItems || [];
  return slides.length === 1 && slides[0].toLowerCase() === lower;
}

function renderLibrary() {
  el.tray.classList.toggle('open', app.libraryOpen);
  const count = app.snapshot.data.library.length;
  const expand = () => {
    app.libraryOpen = !app.libraryOpen;
    renderLibrary();
    // The wall gives up space to the open tray by showing only the selected display.
    renderWall();
    renderActions();
  };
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
    el.tray,
    h(
      'div.tray-side',
      h(
        'div.tray-head',
        h('h2.title', 'Library'),
        h('span.count', `${count} ${count === 1 ? 'wallpaper' : 'wallpapers'}`),
        h('button.icon-btn', { title: app.libraryOpen ? 'Collapse library' : 'Show the whole library', 'aria-expanded': String(app.libraryOpen), onclick: expand }, icon(app.libraryOpen ? 'down' : 'up')),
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
      h('button.btn', { onclick: addToLibrary }, icon('plus'), 'Add to Library'),
    ),
    el.grid,
  );
  renderGrid();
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
      state = emptyState('No favorites yet', 'Star wallpapers to find them quickly here.', showAll);
    } else {
      state = emptyState('Nothing matches this filter', 'Show all wallpapers or add more media.', showAll);
    }
    clear(el.grid, state);
    return;
  }
  clear(
    el.grid,
    h('button.add-tile', { type: 'button', onclick: addToLibrary, title: 'Add to Library' }, icon('plus'), 'Add'),
    items.map(renderCard),
  );
  ensureThumbnails(items.filter((i) => !i.missing), updateThumb);
}

function emptyState(title, subtitle, action) {
  return h('div.empty', h('div.col', h('div.empty-title', title), h('div.muted', subtitle)), action);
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
  // A frame on the wall may have been waiting for this thumbnail.
  if (monitors().some((m) => m.id !== app.selectedMonitor && posterPath(applied(m.id)) === path)) renderWall();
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
  const clearing = live.filter((m) => wouldClearDisplay(item.path, m));
  const inSlideshow = live.filter((m) => !wouldClearDisplay(item.path, m));
  const displays = (list) => list.map((m) => m.index + 1).join(', ');
  let message = `"${fileName(item.path)}" will be removed from Lumina. The file itself is not deleted.`;
  if (clearing.length) {
    message = `"${fileName(item.path)}" is the wallpaper on display ${displays(clearing)}. Removing it also clears it there. The file itself is not deleted.`;
    if (inSlideshow.length) {
      message += ` It is also in the slideshow on display ${displays(inSlideshow)}.`;
    }
  } else if (inSlideshow.length) {
    message = `"${fileName(item.path)}" is in the slideshow on display ${displays(inSlideshow)}. Removing it takes it off that slideshow. The file itself is not deleted.`;
  }
  const ok = await confirmDialog({
    title: 'Remove from Library?',
    message,
    confirmLabel: 'Remove',
    danger: true,
  });
  if (!ok) return;
  if (app.draft) {
    if (app.draft.filePath?.toLowerCase() === item.path.toLowerCase()) {
      app.draft.filePath = null;
      app.draft.mediaType = 'unknown';
    }
    app.draft.slideshowItems = (app.draft.slideshowItems || []).filter(
      (p) => p.toLowerCase() !== item.path.toLowerCase(),
    );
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

// ---- the wall ------------------------------------------------------------------

const KIND = { video: 'Video', animatedImage: 'GIF', image: 'Image' };

/// While a display is being adjusted or cropped, or the Library is open, the wall
/// shows only that display and the others shrink to small buttons.
function focusMode() {
  return app.adjustOpen || app.cropMode || app.libraryOpen;
}

function posterPath(a) {
  if (!hasMedia(a)) return null;
  return a.slideshowItems?.length ? a.slideshowItems[0] : a.filePath;
}

function mediaTitle(a) {
  if (!hasMedia(a)) return 'Nothing on view';
  const n = a.slideshowItems.length;
  if (n) return `Slideshow of ${n} image${n === 1 ? '' : 's'}`;
  return fileName(a.filePath);
}

/// The settings that differ from their defaults, as short phrases for the label.
function adjustmentSummary(a) {
  const out = [];
  const pct = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
  if (a.slideshowItems.length) {
    out.push(`${a.slideshowInterval}s each`, a.slideshowTransition === 'cut' ? 'Cut' : 'Fade');
    if (a.slideshowKenBurnsEnabled) out.push('Ken Burns');
  } else {
    out.push({ fit: 'Fit', fill: 'Fill', stretch: 'Stretch' }[a.scaling] || 'Fill');
    if (!isFullCrop(a.cropRect)) out.push('Cropped');
  }
  if (Math.abs(a.brightness) > 0.001) out.push(`Brightness ${pct(a.brightness)}`);
  if (a.opacity < 0.999) out.push(`Opacity ${Math.round(a.opacity * 100)}%`);
  if (a.grayscale) out.push('Grayscale');
  else if (Math.abs(a.saturation - 1) > 0.01) out.push(`Saturation ${a.saturation.toFixed(2)}`);
  if (Math.abs(a.hue) > 0.5) out.push(`Hue ${a.hue > 0 ? '+' : ''}${Math.round(a.hue)}°`);
  if (a.mediaType === 'video' && !a.slideshowItems.length) {
    if (a.useStaticVideoFrame) out.push('Frozen frame');
    else {
      if (Math.abs(a.playbackSpeed - 1) > 0.001) out.push(`${a.playbackSpeed.toFixed(2)}x`);
      if (a.loopMode !== 'loop') out.push(a.loopMode === 'once' ? 'Play Once' : 'Bounce');
    }
    if (a.audioVolume >= 0.01) out.push(`Volume ${Math.round(a.audioVolume * 100)}%`);
  }
  return out;
}

function renderLabel(monitor, a, staged, selected = false) {
  const live = applied(monitor.id);
  const media = hasMedia(a);
  const kind = !media ? null : a.slideshowItems.length ? 'Slideshow' : KIND[a.mediaType] || 'Media';
  let state = null;
  if (staged) state = h('div.label-state.staged', 'Staged', h('span.detail', ' · not on the desktop yet'));
  else if (live) {
    const playback = app.snapshot.status.playback[monitor.id];
    // A surface that reported a problem is not "on view", whatever the policy says.
    const problem = app.snapshot.status.health?.[monitor.id];
    // A still image has nothing to pause: it is on view whenever it is applied.
    const moving = live.slideshowItems.length > 0 || live.mediaType !== 'image';
    if (problem) state = h('div.label-state.paused', 'Not playing', h('span.detail', ` · ${problem}`));
    else if (playback?.paused && moving) state = h('div.label-state.paused', playbackText(playback));
    else state = h('div.label-state.on', 'On view');
  }
  return h(
    'div.label',
    h('div.label-title', a?.keepOnStartup && media ? icon('pin') : null, h('span.truncate', mediaTitle(a))),
    h('div.label-line.truncate', `Display ${monitor.index + 1} · ${monitor.name} · ${monitor.bounds.width} × ${monitor.bounds.height}`),
    media ? h('div.label-line.truncate', [kind, ...adjustmentSummary(a)].join(' · ')) : null,
    state,
    selected ? h('div.label-actions', { role: 'group', 'aria-label': `Actions for display ${monitor.index + 1}` }, app.cropMode ? cropActions() : labelActions()) : null,
  );
}

let applying = false;

/// The actions for the selected display, set under its wall label.
function labelActions() {
  const d = app.draft;
  const live = applied();
  const dirty = isDirty();
  const media = hasMedia(d);
  // One primary action at most. When there is nothing to apply the slot states
  // where things stand instead of showing a dead button.
  let lead = null;
  if (media && dirty) {
    lead = h('button.btn.primary.apply', { disabled: applying, onclick: applyDraft, title: 'Apply to Wallpaper (Ctrl+Enter)' },
      applying ? h('span.spinner') : icon('check'), applying ? 'Applying…' : 'Apply to Wallpaper');
  } else if (media) {
    lead = h('div.apply-state.ok', { role: 'status' }, icon('check'), 'Up to date');
  }

  const more = [];
  if (dirty && live) more.push({ label: 'Revert to what is on the desktop', action: () => { loadDraft(); exitCrop(); renderAll(); } });
  if (media) {
    more.push({ label: 'Reset Adjustments', action: resetAdjustments });
    more.push({ label: d.keepOnStartup ? 'Stop keeping on startup' : 'Keep on startup', action: () => setKeepOnStartup(!d.keepOnStartup) });
  }
  more.push({ label: d.slideshowItems.length ? 'Configure Slideshow…' : 'Create Slideshow…', action: () => openSlideshow(renderAll) });
  if (live) more.push('-', { label: 'Clear this display', danger: true, action: clearDisplay });

  return [
    lead,
    media ? h('button.btn', { 'aria-pressed': String(app.adjustOpen), 'aria-expanded': String(app.adjustOpen), onclick: toggleAdjust }, icon('sliders'), 'Adjust') : null,
    canCrop() ? h('button.btn', { onclick: enterCrop }, icon('crop'), isFullCrop(d.cropRect) ? 'Crop' : 'Edit Crop') : null,
    // A menu with a single entry is just a button.
    more.length === 1
      ? h('button.btn', { onclick: more[0].action }, icon('slides'), more[0].label)
      : h('button.btn', {
          'aria-haspopup': 'menu',
          title: 'More actions for this display',
          onclick: (e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            openMenu(rect.left, rect.bottom + 4, more);
          },
        }, 'More'),
  ];
}

function renderPiece(monitor) {
  const selected = monitor.id === app.selectedMonitor;
  const a = selected ? app.draft : applied(monitor.id);
  const staged = selected && isDirty();
  const frame = h('div.frame');
  if (!selected) {
    // A still of what is on that display; an empty frame is simply empty.
    const url = thumbUrl(posterPath(a) || '');
    if (url && url !== 'fail') frame.append(h('img', { src: url, alt: '', draggable: false }));
    else if (hasMedia(a)) frame.append(h('span.vacant', mediaTitle(a)));
  }
  // The frame is the button that selects a display; the label beside it holds
  // that display's own buttons, so neither nests inside the other.
  return h(
    `div.piece${selected ? '.selected' : ''}${staged ? '.staged' : ''}`,
    { dataset: { monitor: monitor.id } },
    h(
      'button.hang',
      {
        type: 'button',
        'aria-pressed': String(selected),
        'aria-label': `Display ${monitor.index + 1}, ${monitor.name}: ${mediaTitle(a)}`,
        onclick: () => switchDisplay(monitor.id),
      },
      frame,
    ),
    renderLabel(monitor, a, staged, selected),
  );
}

function renderWall() {
  const all = monitors();
  if (!all.length) {
    clear(el.pieces, h('div.empty', h('div.col', h('div.empty-title', 'No displays detected'), h('div.muted', 'Connect a display to get started.'))));
    el.previewBox.hidden = true;
    el.minis.hidden = true;
    return;
  }
  const focus = focusMode();
  const shown = focus ? all.filter((m) => m.id === app.selectedMonitor) : all;
  clear(el.pieces, shown.map(renderPiece));

  const others = focus ? all.filter((m) => m.id !== app.selectedMonitor) : [];
  el.minis.hidden = !others.length;
  clear(
    el.minis,
    others.map((m) => {
      const url = thumbUrl(posterPath(applied(m.id)) || '');
      const mini = h('span.mini-frame');
      if (url && url !== 'fail') mini.style.backgroundImage = `url("${url}")`;
      return h('button.mini', { type: 'button', title: `Switch to display ${m.index + 1}`, onclick: () => switchDisplay(m.id) }, mini, `Display ${m.index + 1}`);
    }),
  );

  // Frames of the other displays show a still of what is on them.
  const posters = all
    .filter((m) => m.id !== app.selectedMonitor)
    .map((m) => posterPath(applied(m.id)))
    .filter(Boolean)
    .map((path) => app.snapshot.data.library.find((i) => i.path === path))
    .filter((item) => item && !item.missing);
  if (posters.length) ensureThumbnails(posters, updateThumb);
  layoutWall();
}

/// Places every frame on the wall. Displays keep their real arrangement and
/// relative size; one scale fits them all into the space left after their labels.
/// Labels sit on one line under each row of frames and never overlap each other.
/// The live preview is laid over the selected frame.
function layoutWall() {
  const pieces = [...el.pieces.querySelectorAll('.piece')];
  const all = monitors();
  const shown = pieces.map((piece) => all.find((m) => m.id === piece.dataset.monitor)).filter(Boolean);
  const wallW = el.wall.clientWidth;
  const wallH = el.wall.clientHeight;
  if (!shown.length || shown.length !== pieces.length || wallW <= 0 || wallH <= 0) {
    el.previewBox.hidden = true;
    return;
  }
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const padX = 2 * rem;
  const padTop = (el.minis.hidden ? 1.25 : 3.5) * rem;
  const padBottom = 1.25 * rem;
  const gap = 0.75 * rem; // half the space between neighbouring frames
  const border = 0.5 * rem;
  const labelGap = 1.6 * rem; // wall between a frame (and its ring) and the label

  const labels = pieces.map((piece) => piece.querySelector('.label'));
  for (const label of labels) label.style.transform = '';
  // Labels have their own width, so their height does not depend on the frames.
  const labelH = Math.max(...labels.map((label) => label.offsetHeight)) + labelGap;

  const minX = Math.min(...shown.map((m) => m.bounds.x));
  const minY = Math.min(...shown.map((m) => m.bounds.y));
  const totalW = Math.max(...shown.map((m) => m.bounds.x + m.bounds.width)) - minX;
  const totalH = Math.max(...shown.map((m) => m.bounds.y + m.bounds.height)) - minY;
  // A display that sits below another needs room for the upper one's label.
  const tier = (m) => shown.filter((o) => o !== m && o.bounds.y + o.bounds.height <= m.bounds.y + 8).length;
  const tiers = Math.max(...shown.map(tier)) + 1;

  // On a short wall with a single display (the Library is open in a small window),
  // the label goes beside the frame instead of under it, so the frame keeps its size.
  const beside = shown.length === 1 && wallH - padTop - padBottom - labelH < 9 * rem;
  const besideW = beside ? labels[0].offsetWidth + labelGap : 0;

  const availW = wallW - 2 * padX - besideW;
  const availH = wallH - padTop - padBottom - (beside ? 0 : tiers * labelH);
  const scale = Math.max(0.01, Math.min(availW / totalW, availH / totalH));
  const offsetX = (wallW - besideW - totalW * scale) / 2;
  const offsetY = padTop + Math.max(0, (availH - totalH * scale) / 2);

  let selectedRect = null;
  const placed = pieces.map((piece, index) => {
    const m = shown[index];
    const x = Math.round(offsetX + (m.bounds.x - minX) * scale + gap);
    const y = Math.round(offsetY + (m.bounds.y - minY) * scale + tier(m) * labelH + gap);
    const w = Math.round(Math.max(48, m.bounds.width * scale - 2 * gap));
    const frameH = Math.round(Math.max(28, m.bounds.height * scale - 2 * gap));
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    piece.style.width = `${w}px`;
    piece.querySelector('.frame').style.height = `${frameH}px`;
    if (m.id === app.selectedMonitor) {
      selectedRect = { x: x + border, y: y + border, w: w - 2 * border, h: frameH - 2 * border };
    }
    return { piece, label: labels[index], tier: tier(m), x, bottom: y + frameH };
  });

  // Per row of frames: put the labels on one line below the lowest frame, then
  // nudge them sideways so they stay on the wall and clear of each other.
  if (beside) {
    const p = placed[0];
    const frame = p.piece.querySelector('.frame');
    const naturalTop = p.piece.offsetTop + p.label.offsetTop;
    p.label.style.transform = `translate(${Math.round(frame.offsetWidth + labelGap)}px, ${Math.round(p.piece.offsetTop - naturalTop)}px)`;
  }
  for (let t = 0; t < tiers && !beside; t++) {
    const row = placed.filter((p) => p.tier === t).sort((a, b) => a.x - b.x);
    if (!row.length) continue;
    const line = Math.max(...row.map((p) => p.bottom)) + labelGap;
    const space = 0.75 * rem;
    const xs = row.map((p) => p.x);
    for (let i = 1; i < row.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + row[i - 1].label.offsetWidth + space);
    let limit = wallW - padX / 2;
    for (let i = row.length - 1; i >= 0; i--) {
      xs[i] = Math.min(xs[i], limit - row[i].label.offsetWidth);
      limit = xs[i] - space;
    }
    row.forEach((p, i) => {
      const dx = Math.max(padX / 2, xs[i]) - p.x;
      const naturalTop = p.piece.offsetTop + p.label.offsetTop;
      p.label.style.transform = `translate(${Math.round(dx)}px, ${Math.round(line - naturalTop)}px)`;
    });
  }

  el.previewBox.hidden = !selectedRect;
  if (selectedRect) {
    el.previewBox.style.left = `${selectedRect.x}px`;
    el.previewBox.style.top = `${selectedRect.y}px`;
    el.previewBox.style.width = `${selectedRect.w}px`;
    el.previewBox.style.height = `${selectedRect.h}px`;
  }
  if (app.cropMode) drawCrop();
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


function previewAssignment() {
  const d = app.draft;
  if (!hasMedia(d)) return null;
  // Crop mode shows the whole source so the rectangle can be placed on it.
  if (app.cropMode) return { ...d, cropRect: { ...FULL_CROP }, scaling: 'fit' };
  return d;
}

function renderPreview() {
  const d = app.draft;
  renderer.setAssignment(previewAssignment());
  renderer.setPaused(document.hidden);
  const empty = !hasMedia(d);
  el.previewEmpty.hidden = !empty;
  if (empty) {
    clear(el.previewEmpty, icon('image', 'big'), h('div', 'Pick a wallpaper from the Library below.'));
  }
  const slides = d?.slideshowItems?.length || 0;
  el.previewNote.hidden = !slides;
  if (slides) clear(el.previewNote, icon('slides'), `Slideshow · ${slides} image${slides === 1 ? '' : 's'}`);
  el.previewBox.classList.toggle('cropping', app.cropMode);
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
  renderConfig();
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
  el.previewBox.classList.remove('cropping');
  cropGeometry = null;
}

/// Crop mode swaps the selected label's actions for the crop actions.
function renderCropBar() {
  renderActions();
}

function cropActions() {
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
  return [
    h('button.btn.primary', { onclick: () => { exitCrop(); renderConfig(); } }, icon('check'), 'Done'),
    h('button.btn', { onclick: resetCrop }, 'Reset'),
    h('button.btn', { onclick: removeCrop }, 'Remove Crop'),
    h('div.label-hint', 'Drag to move, corners to resize. The shape matches this display.'),
  ];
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
  sections.unshift(h('div.sheet-head', h('h2.title', 'Adjust'), h('button.icon-btn', { title: 'Close Adjust', onclick: toggleAdjust }, icon('close'))));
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
  renderWall();
  renderActions();
}

/// Called after any staged edit: refresh the preview and the Apply button only.
function draftChanged() {
  renderer.setAssignment(previewAssignment());
  renderActions();
}

// ---- action bar ----------------------------------------------------------------

/// Redraws the selected display's label (its state line and its actions) after
/// anything that changes what is staged. Re-lays the wall only if the label grew
/// or shrank, so dragging a slider never moves the frame.
function renderActions() {
  const monitor = selectedMonitor();
  const piece = el.pieces.querySelector('.piece.selected');
  if (!piece || !monitor) return;
  const dirty = isDirty();
  piece.classList.toggle('staged', dirty);
  const old = piece.querySelector('.label');
  const before = old?.offsetHeight || 0;
  const next = renderLabel(monitor, app.draft, dirty, true);
  if (old) old.replaceWith(next);
  else piece.append(next);
  if (Math.abs(next.offsetHeight - before) > 1) layoutWall();
}

function toggleAdjust() {
  app.adjustOpen = !app.adjustOpen;
  renderAdjust();
  renderWall();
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
  renderWall();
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
  mountMusic(el.music, onMusicSummary);

  await tauriEvent.listen('state', (e) => onSnapshot(e.payload));
  await tauriEvent.listen('status', (e) => {
    if (!app.snapshot) return;
    app.snapshot.status = e.payload;
    renderTop();
    renderBanners();
    renderWall();
    renderActions();
  });
  await tauriEvent.listen('library:added', (e) => reportAdd(e.payload));
  await tauriEvent.listen('library:error', (e) => toast(String(e.payload || 'Could not add files'), 'error'));

  document.addEventListener('visibilitychange', () => renderer.setPaused(document.hidden));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('.scrim')) {
      if (!el.music.hidden) toggleMusic(false);
      else if (app.cropMode) {
        exitCrop();
        renderConfig();
      } else if (app.adjustOpen) toggleAdjust();
    }
    if (e.key === 'Enter' && e.ctrlKey && isDirty() && !document.querySelector('.scrim')) applyDraft();
  });
  // Clicking anywhere else closes the music popover.
  document.addEventListener('mousedown', (e) => {
    if (!el.music.hidden && !el.music.contains(e.target) && !el.musicChip.contains(e.target)) toggleMusic(false);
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
