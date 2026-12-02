// Settings, slideshow builder, about and onboarding dialogs.

import { app, hasMedia, monitors, playbackText, selectedMonitor } from './state.js';
import {
  ACCENTS, DEFAULT_ACCENT, UI_SCALES, applyAppearance, call, clear, fileName, h, icon, invoke, isNewerVersion,
  openModal, range, segmented, toast, toggle,
} from './ui.js';
import { ensureThumbnails, offThumbnails, thumbUrl } from './thumbs.js';

const CHANGELOG = [
  ['Windows preview', [
    'Lumina Studio comes to Windows: video, GIF, image and slideshow wallpapers on every display, behind your desktop icons.',
    'Pauses automatically behind maximized or fullscreen apps, on lock, when the display is off, and in battery saver.',
    'The preview is drawn by the same renderer as the desktop, so what you stage is what you get.',
    'Wallpapers on a drive that is unplugged stay in your library and return with the drive.',
  ]],
  ['0.4.3', ['Gray accent is actually gray.']],
  ['0.4.2', ['Simpler Adjust column.', 'Clearer performance tips.']],
  ['0.4.1', ['Previews show the real crop.', 'Cleaner preview chrome.']],
  ['0.4.0', ['Waveform music widget.', 'Shuffle and shared scrubbing.', 'Playback health warnings.']],
];

async function saveSettings(patch) {
  const settings = { ...app.snapshot.data.settings, ...patch };
  app.snapshot.data.settings = settings;
  applyAppearance(settings.ui);
  await call('set_settings', { settings });
}

function saveUi(patch) {
  return saveSettings({ ui: { ...app.snapshot.data.settings.ui, ...patch } });
}

function settingRow(label, help, control) {
  return h('div.setting', h('div.col.grow', h('label', label), help ? h('div.small.muted', help) : null), control);
}

function section(title, ...children) {
  return h('section.settings-section', h('h3', title), children);
}

// ---- settings ------------------------------------------------------------------

export function openSettings() {
  const dialog = openModal({ title: 'Settings', width: '31rem', body: h('div') });
  const render = () => {
    const s = app.snapshot.data.settings;
    const ui = s.ui || {};
    const set = (patch) => saveSettings(patch).then(render);
    const setUi = (patch) => saveUi(patch).then(render);
    clear(
      dialog.body,
      section(
        'Appearance',
        h('div.field', h('label', 'Theme'), segmented([['system', 'Match System'], ['light', 'Light'], ['dark', 'Dark']], ui.theme || 'system', (v) => setUi({ theme: v }))),
        h('div.small.muted', "Controls Lumina's windows, not the wallpaper itself."),
        h(
          'div.field',
          h('label', 'Accent Color'),
          h(
            'div.swatches',
            ACCENTS.map(([key, label, color]) =>
              h('button.swatch', {
                title: label,
                'aria-label': label,
                'aria-pressed': String((ui.accent || DEFAULT_ACCENT) === key),
                style: { background: color },
                onclick: () => setUi({ accent: key }),
              }),
            ),
          ),
        ),
        h(
          'div.field',
          h('label', 'Interface Size'),
          h(
            'div.scale-tiles',
            UI_SCALES.map(([key, label, , hint]) =>
              h('button.tile', { 'aria-pressed': String((ui.scale || 'standard') === key), onclick: () => setUi({ scale: key }) }, h('strong', label), h('span.small.muted', hint)),
            ),
          ),
        ),
      ),
      section(
        'General',
        settingRow('Launch at sign-in', 'Start Lumina in the tray when you sign in to Windows.',
          toggle(app.snapshot.autostart, async (v) => {
            await call('set_autostart', { enabled: v });
            app.snapshot.autostart = v;
            render();
          }, { label: 'Launch at sign-in' })),
        settingRow('Sync playback across displays', 'Keeps displays showing the same looping video in step.',
          toggle(s.syncPlaybackAcrossDisplays, (v) => set({ syncPlaybackAcrossDisplays: v }), { label: 'Sync playback across displays' })),
        settingRow('Restart all displays together', 'Starts every wallpaper from the beginning at the same moment.',
          h('button.btn', { onclick: () => call('restart_in_sync').then(() => toast('Displays restarted in sync')) }, 'Sync now')),
        settingRow('Check for updates automatically', 'Asks GitHub once at launch whether a newer release exists. Nothing is downloaded.',
          toggle(s.autoCheckUpdates, (v) => set({ autoCheckUpdates: v }), { label: 'Check for updates automatically' })),
      ),
      section(
        'Battery & Performance',
        h('div.field', h('label', 'Pause when a display is covered'),
          segmented([['never', 'Never'], ['fullscreen', 'Fullscreen apps'], ['maximized', 'Maximized or fullscreen']], s.pauseWhenCovered, (v) => set({ pauseWhenCovered: v }))),
        h('div.small.muted', 'A wallpaper nobody can see costs nothing when it is paused. Each display is judged on its own.'),
        settingRow('Pause in battery saver', 'Stops playback while Windows battery saver is on.',
          toggle(s.pauseOnBatterySaver, (v) => set({ pauseOnBatterySaver: v }), { label: 'Pause in battery saver' })),
        settingRow('Pause on battery power', 'Stops playback whenever the PC is unplugged.',
          toggle(s.pauseOnBattery, (v) => set({ pauseOnBattery: v }), { label: 'Pause on battery power' })),
        settingRow('Pause in remote desktop sessions', 'Video over a remote connection is slow and wasteful.',
          toggle(s.pauseOnRemoteSession, (v) => set({ pauseOnRemoteSession: v }), { label: 'Pause in remote desktop sessions' })),
      ),
      section(
        'About',
        settingRow(`Lumina ${app.snapshot.version}`, 'Version, status and changelog.', h('button.btn', { onclick: openAbout }, 'Version & Status')),
        settingRow('Updates', 'Opens the release page in your browser if there is one.',
          h('button.btn', { onclick: () => checkForUpdates(true) }, 'Check for Updates')),
      ),
    );
  };
  render();
}

// ---- updates -------------------------------------------------------------------

/// Asks GitHub for the latest release. Only the version number is read; Lumina never
/// downloads or runs anything. A release counts only if it ships a Windows installer.
export async function checkForUpdates(interactive) {
  try {
    const response = await fetch('https://api.github.com/repos/Lyfae/Lumina/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    const release = await response.json();
    const version = String(release.tag_name || '').replace(/^v/i, '');
    const hasWindowsBuild = (release.assets || []).some((a) => /\.(exe|msi)$/i.test(String(a.name || '')));
    if (hasWindowsBuild && isNewerVersion(version, app.snapshot.version)) {
      app.update = { version };
      if (interactive) toast(`Lumina ${version} is available`);
    } else {
      app.update = null;
      if (interactive) toast("You're up to date");
    }
  } catch (err) {
    if (interactive) toast(`Update check failed: ${err.message}`, 'error');
  }
}

// ---- about ---------------------------------------------------------------------

export function openAbout() {
  const status = app.snapshot.status;
  const lines = monitors().map((m) => {
    const a = app.snapshot.data.assignments[m.id];
    const what = !hasMedia(a) ? 'no wallpaper' : a.slideshowItems.length ? `slideshow (${a.slideshowItems.length})` : fileName(a.filePath);
    const state = hasMedia(a) ? ` · ${playbackText(status.playback[m.id])}` : '';
    return `Display ${m.index + 1}  ${m.bounds.width}×${m.bounds.height} @${Math.round(m.scale * 100)}%  ${what}${state}`;
  });
  const sys = status.system;
  lines.push(
    `Power: ${sys.onBattery ? 'battery' : 'plugged in'}${sys.batterySaver ? ', battery saver on' : ''}`,
    `Library: ${app.snapshot.data.library.length} items · Music: ${app.snapshot.data.music.tracks.length} tracks`,
  );
  openModal({
    title: 'About Lumina',
    width: '34rem',
    body: [
      h('div.about-hero', h('div.brand-tile.big', h('img', { src: 'assets/app-icon.png', alt: '' })),
        h('div.col', h('div.title', 'Lumina Studio'), h('div', { style: { color: 'var(--accent-text)' } }, `Version ${app.snapshot.version} for Windows`),
          h('div.small.muted', 'Live wallpapers for every display. Free, fast, and battery-friendly.'))),
      h('pre.status-card', lines.join('\n')),
      h('h3', 'Changelog'),
      CHANGELOG.map(([version, notes]) => h('div.changelog', h('strong', version), h('ul', notes.map((n) => h('li.muted', n))))),
    ],
    footer: [
      h('button.btn', { onclick: () => call('open_external', { target: 'repo' }) }, 'GitHub'),
      h('button.btn', { onclick: () => call('open_external', { target: 'releases' }) }, 'Releases'),
    ],
  });
}

// ---- onboarding ----------------------------------------------------------------

export function openOnboarding() {
  const done = () => saveSettings({ hasShownOnboarding: true });
  const point = (name, title, text) => h('div.row.onboard-point', icon(name), h('div.col', h('strong', title), h('span.muted', text)));
  const dialog = openModal({
    title: 'Welcome to Lumina Studio',
    width: '30rem',
    onClose: done,
    body: [
      h('p.muted', 'Live wallpapers for Windows: free, battery-aware, and per-display.'),
      point('pause', 'Designed to stay out of the way', 'Playback pauses behind maximized or fullscreen apps, on lock, and in battery saver.'),
      point('sliders', 'You stay in control', 'Stage crop, speed, scaling and effects in the preview, then Apply to Wallpaper when it looks right.'),
      point('display', 'Every display, independently', 'Different wallpapers per monitor, synced playback, or slideshows with Ken Burns motion.'),
      point('pin', 'Keep on startup', 'Turn it on for wallpapers you want back every time Lumina starts.'),
    ],
    footer: [h('button.btn.primary', { onclick: () => dialog.close() }, 'Get Started')],
  });
}

// ---- slideshow -----------------------------------------------------------------

/// Edits the slideshow for the selected display. Works on a copy: Cancel changes
/// nothing, including any other staged adjustments. Save applies immediately.
export function openSlideshow(onDone) {
  const monitor = selectedMonitor();
  const d = app.draft;
  if (!monitor || !d) return;
  const work = {
    items: [...d.slideshowItems],
    interval: Math.max(3, Math.round(d.slideshowInterval || 10)),
    transition: d.slideshowTransition || 'fade',
    kenBurns: d.slideshowKenBurnsEnabled !== false,
  };
  const body = h('div.col', { style: { gap: '1rem' } });
  const footer = h('div.row', { style: { width: '100%' } });
  let open = true;
  const dialog = openModal({
    title: `Slideshow · Display ${monitor.index + 1}`,
    width: '38rem',
    body,
    footer,
    // The dialog listens for thumbnails only while it exists.
    onClose: () => {
      open = false;
      offThumbnails(onThumb);
    },
  });

  const libraryImages = () => app.snapshot.data.library.filter((i) => i.mediaType === 'image' && !i.missing);
  const has = (path) => work.items.some((p) => p.toLowerCase() === path.toLowerCase());
  const thumb = (path) => {
    const url = thumbUrl(path);
    return url && url !== 'fail' ? h('img', { src: url, alt: '', draggable: false }) : h('span');
  };

  const addImages = async () => {
    const added = await call('pick_slideshow_images');
    for (const path of added || []) if (!has(path)) work.items.push(path);
    app.snapshot = await invoke('get_state');
    render();
  };
  const move = (index, delta) => {
    const to = index + delta;
    if (to < 0 || to >= work.items.length) return;
    [work.items[index], work.items[to]] = [work.items[to], work.items[index]];
    render();
  };

  const save = async () => {
    const assignment = {
      ...d,
      slideshowItems: work.items,
      slideshowInterval: work.interval,
      slideshowTransition: work.transition,
      slideshowKenBurnsEnabled: work.kenBurns,
    };
    if (work.items.length) {
      assignment.filePath = null;
      assignment.mediaType = 'unknown';
    }
    if (!hasMedia(assignment)) {
      // Nothing left to show on this display.
      await call('clear_monitor', { monitorId: monitor.id });
    } else {
      await call('apply_assignment', { assignment });
    }
    app.snapshot = await invoke('get_state');
    Object.assign(d, {
      slideshowItems: assignment.slideshowItems,
      slideshowInterval: assignment.slideshowInterval,
      slideshowTransition: assignment.slideshowTransition,
      slideshowKenBurnsEnabled: assignment.slideshowKenBurnsEnabled,
      filePath: assignment.filePath,
      mediaType: assignment.mediaType,
    });
    dialog.close();
    onDone?.();
    toast(work.items.length ? 'Slideshow is playing' : 'Slideshow cleared');
  };

  const onThumb = () => open && render();

  function render() {
    const images = libraryImages();
    ensureThumbnails(images, onThumb);
    const queue = work.items.length
      ? h(
          'div.queue',
          work.items.map((path, index) =>
            h(
              'div.queue-row',
              h('span.mono.faint', String(index + 1)),
              h('div.mini-thumb', thumb(path)),
              h('span.grow.truncate', { title: path }, fileName(path)),
              h('button.icon-btn', { title: 'Move up', disabled: index === 0, onclick: () => move(index, -1) }, icon('up')),
              h('button.icon-btn', { title: 'Move down', disabled: index === work.items.length - 1, onclick: () => move(index, 1) }, icon('down')),
              h('button.icon-btn', { title: 'Remove', onclick: () => { work.items.splice(index, 1); render(); } }, icon('close')),
            ),
          ),
        )
      : h('div.empty.boxed', h('div.empty-title', 'No images yet'), h('div.muted', 'Add images below, or pick them from your library.'),
          h('button.btn.primary', { onclick: addImages }, 'Add Images…'));

    const intervalReadout = h('span.mono.muted', `${work.interval}s per image`);
    clear(
      body,
      h('div.row', h('strong.grow', work.items.length ? `${work.items.length} image${work.items.length === 1 ? '' : 's'}` : 'Queue'),
        work.items.length ? h('button.btn.ghost', { onclick: () => { work.items = []; render(); } }, 'Clear All') : null),
      queue,
      images.length
        ? [
            h('strong', 'From your Library'),
            h(
              'div.strip',
              images.map((item) =>
                h(`button.strip-item${has(item.path) ? '.on' : ''}`, {
                  title: fileName(item.path),
                  'aria-pressed': String(has(item.path)),
                  onclick: () => {
                    if (has(item.path)) work.items = work.items.filter((p) => p.toLowerCase() !== item.path.toLowerCase());
                    else work.items.push(item.path);
                    render();
                  },
                }, thumb(item.path), has(item.path) ? h('span.tick', icon('check')) : null),
              ),
            ),
          ]
        : null,
      h('div.field', h('div.row', h('label.grow', 'Interval'), intervalReadout),
        range({ min: 3, max: 60, step: 1, value: work.interval, label: 'Interval', oninput: (v) => { work.interval = v; intervalReadout.textContent = `${v}s per image`; } })),
      h('div.field', h('label', 'Transition'), segmented([['fade', 'Fade'], ['cut', 'Cut']], work.transition, (v) => { work.transition = v; render(); })),
      h('div.setting', h('div.col.grow', h('label', 'Ken Burns effect'), h('div.small.muted', 'Slow cinematic pan and zoom on each image.')),
        toggle(work.kenBurns, (v) => { work.kenBurns = v; render(); }, { label: 'Ken Burns effect' })),
    );
    const clearing = !work.items.length && d.slideshowItems.length > 0;
    clear(
      footer,
      h('button.btn', { onclick: addImages }, icon('plus'), 'Add Images…'),
      h('div.grow'),
      h('button.btn', { onclick: () => dialog.close() }, 'Cancel'),
      h('button.btn.primary', { disabled: !work.items.length && !clearing, onclick: save }, clearing ? 'Clear Slideshow' : 'Save & Play'),
    );
  }
  render();
}
