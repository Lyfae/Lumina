// Studio's shared state and the rules for the staged ("draft") wallpaper.
//
// `app.snapshot` is the backend's truth. `app.draft` is what the user is editing for
// the selected display; nothing in it reaches the desktop until Apply.

export const app = {
  snapshot: null,
  selectedMonitor: localStorage.getItem('lumina.selectedMonitor') || '',
  draft: null,
  filter: 'all',
  query: '',
  cropMode: false,
  adjustOpen: localStorage.getItem('lumina.adjustOpen') !== '0',
  libraryCollapsed: localStorage.getItem('lumina.libraryCollapsed') === '1',
  music: { ready: false, playing: false, path: null, position: 0, duration: 0 },
  update: null, // { version } when a newer Windows release exists
};

export const FULL_CROP = Object.freeze({ x: 0, y: 0, width: 1, height: 1 });

/// Mirrors `Assignment::default()` in the backend.
export function defaultAssignment(monitorId) {
  return {
    schemaVersion: 1,
    monitorIdentifier: monitorId,
    filePath: null,
    mediaType: 'unknown',
    scaling: 'fill',
    brightness: 0,
    opacity: 1,
    saturation: 1,
    hue: 0,
    audioVolume: 0,
    grayscale: false,
    loopMode: 'loop',
    cropRect: { ...FULL_CROP },
    videoFrameTime: null,
    useStaticVideoFrame: false,
    playbackSpeed: 1,
    loopFadeEnabled: false,
    loopFadeDuration: 1.5,
    loopFadeEasing: 'easeInOut',
    crossfadeDuration: 0.35,
    crossfadeEasing: 'easeInOut',
    slideshowItems: [],
    slideshowInterval: 10,
    slideshowTransition: 'fade',
    slideshowKenBurnsEnabled: true,
    keepOnStartup: false,
    isEnabled: true,
  };
}

/// The adjustment fields "Reset Adjustments" restores (media and pin are kept).
export const ADJUSTMENT_KEYS = [
  'scaling', 'brightness', 'opacity', 'saturation', 'hue', 'audioVolume', 'grayscale',
  'loopMode', 'cropRect', 'videoFrameTime', 'useStaticVideoFrame', 'playbackSpeed',
  'loopFadeEnabled', 'loopFadeDuration', 'loopFadeEasing',
];

export function monitors() {
  return app.snapshot?.monitors || [];
}

export function selectedMonitor() {
  return monitors().find((m) => m.id === app.selectedMonitor) || null;
}

export function applied(monitorId = app.selectedMonitor) {
  return app.snapshot?.data.assignments[monitorId] || null;
}

export function hasMedia(a) {
  return !!(a && (a.filePath || a.slideshowItems?.length));
}

export function mediaTypeOf(path) {
  const ext = String(path || '').split('.').pop().toLowerCase();
  if (['mp4', 'm4v', 'mov', 'webm', 'mkv'].includes(ext)) return 'video';
  if (ext === 'gif') return 'animatedImage';
  if (['png', 'jpg', 'jpeg', 'bmp', 'webp', 'avif'].includes(ext)) return 'image';
  return 'unknown';
}

function canonical(value) {
  if (typeof value === 'number') return Math.round(value * 1000) / 1000;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
    return out;
  }
  return value ?? null;
}

/// True when two assignments would look the same on the desktop (0.001 tolerance).
export function sameAssignment(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function isDirty() {
  if (!app.draft) return false;
  const current = applied();
  if (!current) return hasMedia(app.draft);
  return !sameAssignment(app.draft, current);
}

/// Resets the draft to what is live on the selected display.
export function loadDraft() {
  const monitor = selectedMonitor();
  if (!monitor) {
    app.draft = null;
    return;
  }
  const current = applied(monitor.id);
  app.draft = structuredClone(current || defaultAssignment(monitor.id));
  app.draft.monitorIdentifier = monitor.id;
}

/// Chooses a valid selected display after the monitor list changes.
export function reconcileSelection() {
  const list = monitors();
  if (!list.some((m) => m.id === app.selectedMonitor)) {
    app.selectedMonitor = list[0]?.id || '';
    app.draft = null;
  }
  if (!app.draft) loadDraft();
}

export function selectMonitor(id) {
  app.selectedMonitor = id;
  localStorage.setItem('lumina.selectedMonitor', id);
  app.cropMode = false;
  loadDraft();
}

export function monitorLabel(monitor) {
  return `${monitor.index + 1} · ${monitor.name}`;
}

export const PAUSE_REASONS = {
  user: 'Paused by you',
  locked: 'Paused: screen locked',
  displayOff: 'Paused: display off',
  batterySaver: 'Paused: battery saver',
  battery: 'Paused: on battery',
  remoteSession: 'Paused: remote session',
  fullscreen: 'Paused: fullscreen app',
  maximized: 'Paused: covered by a window',
};

export function playbackText(playback) {
  if (!playback?.paused) return 'Playing';
  const base = PAUSE_REASONS[playback.reason] || 'Paused';
  return playback.detail ? `${base} (${playback.detail})` : base;
}
