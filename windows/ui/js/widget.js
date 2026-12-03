// The music widget. It is also the audio player: Studio's music bar is a remote
// control that sends it commands and mirrors the status it broadcasts. Closing the
// widget only hides it, so playback continues.

import { fileUrl } from './renderer.js';
import {
  applyAppearance, baseName, clear, debounce, formatTime, h, icon, invoke, paintRange, tauriEvent,
} from './ui.js';

const BARS = 48;
const HISTORY_LIMIT = 64;
const STATUS_MS = 500;
// Decoding a track for its waveform holds the whole file in memory for a moment.
// Long ambient mixes skip it and get plain bars instead.
const WAVEFORM_MAX_BYTES = 40 * 1024 * 1024;

const audio = new Audio();
audio.preload = 'auto';

let music = { tracks: [], current: null, volume: 0.5, loops: true, shuffle: false, favorites: [] };
let history = []; // shuffle: tracks already played, for Previous
let loadToken = 0;
let error = null;
let peaks = new Map(); // path -> Float32Array(BARS) | null while loading
let scrubbing = null; // position being dragged to, or null
let statusTimer = 0;
const el = {};

// ---- persistence ---------------------------------------------------------------

const persist = debounce(() => invoke('set_music', { music }).catch(() => {}), 400);

function broadcast() {
  tauriEvent
    .emitTo('studio', 'music:status', {
      ready: true,
      playing: !audio.paused && !audio.ended,
      path: music.current,
      position: audio.currentTime || 0,
      duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      error,
    })
    .catch(() => {});
}

// ---- playback ------------------------------------------------------------------

/// Loads `path` and, if `autoplay`, starts it. If the file cannot be played the
/// player moves on to the next track instead of getting stuck on the broken one.
function load(path, autoplay, attempts = 0) {
  const token = ++loadToken;
  error = null;
  music.current = path || null;
  if (!path) {
    audio.removeAttribute('src');
    audio.load();
    render();
    broadcast();
    return;
  }
  audio.src = fileUrl(path);
  audio.loop = music.loops;
  audio.volume = music.volume;
  audio.onerror = () => {
    if (token !== loadToken) return;
    error = `Could not play ${baseName(path)}`;
    const next = neighbour(1, path);
    if (autoplay && next && next !== path && attempts < music.tracks.length) load(next, true, attempts + 1);
    else {
      render();
      broadcast();
    }
  };
  if (autoplay) audio.play().catch(() => {});
  loadPeaks(path);
  persist();
  render();
  broadcast();
}

function neighbour(delta, from = music.current) {
  const list = music.tracks;
  if (!list.length) return null;
  const index = list.indexOf(from);
  if (index < 0) return list[0];
  return list[(index + delta + list.length) % list.length];
}

function randomOther() {
  const others = music.tracks.filter((t) => t !== music.current);
  return others.length ? others[Math.floor(Math.random() * others.length)] : music.current;
}

function play() {
  if (!music.current) {
    if (!music.tracks.length) return;
    load(music.tracks[0], true);
    return;
  }
  if (audio.ended) audio.currentTime = 0;
  audio.play().catch(() => {});
}

function next(manual = true) {
  if (!music.tracks.length) return;
  if (music.shuffle) {
    if (music.current) history = [...history, music.current].slice(-HISTORY_LIMIT);
    load(randomOther(), true);
    return;
  }
  const index = music.tracks.indexOf(music.current);
  // Reaching the end on its own stops; pressing Next wraps around.
  if (!manual && index === music.tracks.length - 1) {
    render();
    broadcast();
    return;
  }
  load(neighbour(1), true);
}

function previous() {
  if (!music.tracks.length) return;
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (music.shuffle && history.length) {
    const path = history[history.length - 1];
    history = history.slice(0, -1);
    if (music.tracks.includes(path)) return load(path, true);
  }
  load(neighbour(-1), true);
}

function seek(position) {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = Math.min(Math.max(0, position), audio.duration - 0.05);
  }
}

function handleCommand(c) {
  switch (c?.cmd) {
    case 'play': play(); break;
    case 'pause': audio.pause(); break;
    case 'toggle': audio.paused ? play() : audio.pause(); break;
    case 'next': next(true); break;
    case 'prev': previous(); break;
    case 'seek': seek(Number(c.position)); break;
    // Selecting a track always starts it, whether or not something was playing.
    case 'select': if (music.tracks.includes(c.path)) load(c.path, true); break;
    case 'volume':
      music.volume = Math.min(1, Math.max(0, Number(c.value) || 0));
      audio.volume = music.volume;
      persist();
      break;
    case 'shuffle': music.shuffle = !!c.value; history = []; persist(); break;
    case 'loops': music.loops = !!c.value; audio.loop = music.loops; persist(); break;
    case 'status': break;
    default: return;
  }
  render();
  broadcast();
}

/// The playlist was edited elsewhere (Studio queue, track picker).
function adoptMusic(nextMusic) {
  const wasCurrent = music.current;
  music = { ...music, ...nextMusic, current: music.current };
  audio.volume = music.volume;
  audio.loop = music.loops;
  if (wasCurrent && !music.tracks.includes(wasCurrent)) {
    // The playing track was removed from the queue.
    audio.pause();
    load(null, false);
  } else if (!wasCurrent && nextMusic.current && music.tracks.includes(nextMusic.current)) {
    load(nextMusic.current, false);
  }
  history = history.filter((t) => music.tracks.includes(t));
  render();
  broadcast();
}

// ---- waveform ------------------------------------------------------------------

/// Computes a real waveform for the scrubber by decoding the track once at a low
/// sample rate. On any failure the scrubber falls back to flat bars.
async function loadPeaks(path) {
  if (peaks.has(path)) return;
  peaks.set(path, null);
  try {
    const response = await fetch(fileUrl(path));
    const size = Number(response.headers.get('content-length')) || 0;
    if (!response.ok || size > WAVEFORM_MAX_BYTES) {
      await response.body?.cancel();
      throw new Error('skipped');
    }
    const data = await response.arrayBuffer();
    if (data.byteLength > WAVEFORM_MAX_BYTES) throw new Error('skipped');
    const context = new OfflineAudioContext(1, 1, 8000);
    const buffer = await context.decodeAudioData(data);
    const samples = buffer.getChannelData(0);
    const out = new Float32Array(BARS);
    const per = Math.max(1, Math.floor(samples.length / BARS));
    let max = 0;
    for (let b = 0; b < BARS; b++) {
      let sum = 0;
      const start = b * per;
      const end = Math.min(samples.length, start + per);
      // Sample sparsely: a waveform thumbnail does not need every sample.
      const stride = Math.max(1, Math.floor(per / 2000));
      let n = 0;
      for (let i = start; i < end; i += stride) {
        sum += samples[i] * samples[i];
        n++;
      }
      out[b] = Math.sqrt(sum / Math.max(1, n));
      max = Math.max(max, out[b]);
    }
    for (let b = 0; b < BARS; b++) out[b] = max > 0 ? Math.max(0.08, out[b] / max) : 0.3;
    peaks.set(path, out);
    // Keep the cache small.
    for (const key of peaks.keys()) {
      if (peaks.size <= 8) break;
      if (key !== music.current) peaks.delete(key);
    }
  } catch {
    peaks.delete(path);
  }
  if (path === music.current) renderWave();
}

// ---- UI ------------------------------------------------------------------------

function build() {
  el.title = h('div.w-title.truncate');
  el.subtitle = h('div.small.muted.truncate');
  el.play = h('button.icon-btn.w-play', { onclick: () => handleCommand({ cmd: 'toggle' }) });
  el.wave = h('div.w-wave', { role: 'slider', 'aria-label': 'Position', tabIndex: 0 });
  for (let i = 0; i < BARS; i++) el.wave.appendChild(h('span'));
  el.elapsed = h('span.small.mono.muted', '0:00');
  el.total = h('span.small.mono.muted', '0:00');
  el.shuffle = h('button.icon-btn', { title: 'Shuffle', onclick: () => handleCommand({ cmd: 'shuffle', value: !music.shuffle }) }, icon('shuffle'));
  el.repeat = h('button.icon-btn', { title: 'Repeat this track', onclick: () => handleCommand({ cmd: 'loops', value: !music.loops }) }, icon('repeat'));
  el.prev = h('button.icon-btn', { title: 'Previous', onclick: () => handleCommand({ cmd: 'prev' }) }, icon('prev'));
  el.next = h('button.icon-btn', { title: 'Next', onclick: () => handleCommand({ cmd: 'next' }) }, icon('next'));
  el.volume = h('input', { type: 'range', min: 0, max: 1, step: 0.01, 'aria-label': 'Volume', title: 'Volume' });
  el.volume.addEventListener('input', () => {
    paintRange(el.volume);
    handleCommand({ cmd: 'volume', value: Number(el.volume.value) });
  });

  document.getElementById('widget').append(
    h(
      'div.w-head',
      { 'data-tauri-drag-region': true },
      h('div.w-art', { 'data-tauri-drag-region': true }, icon('music')),
      h('div.col.grow', { 'data-tauri-drag-region': true, style: { pointerEvents: 'none' } }, el.title, el.subtitle),
      el.play,
    ),
    h('div.row', el.elapsed, el.wave, el.total),
    h(
      'div.w-controls',
      el.shuffle,
      el.prev,
      el.next,
      el.repeat,
      el.volume,
      h('button.icon-btn', { title: 'Add music', onclick: () => invoke('pick_music').catch(() => {}) }, icon('plus')),
      h('button.icon-btn', { title: 'Open Lumina Studio', onclick: () => invoke('open_studio').catch(() => {}) }, icon('display')),
      h('button.icon-btn', { title: 'Hide widget (music keeps playing)', onclick: () => invoke('hide_widget').catch(() => {}) }, icon('close')),
    ),
  );

  const positionAt = (event) => {
    const rect = el.wave.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    return fraction * (Number.isFinite(audio.duration) ? audio.duration : 0);
  };
  el.wave.addEventListener('pointerdown', (event) => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    el.wave.setPointerCapture(event.pointerId);
    scrubbing = positionAt(event);
    renderWave();
  });
  el.wave.addEventListener('pointermove', (event) => {
    if (scrubbing == null) return;
    scrubbing = positionAt(event);
    renderWave();
  });
  const release = () => {
    if (scrubbing == null) return;
    seek(scrubbing);
    scrubbing = null;
    renderWave();
    broadcast();
  };
  el.wave.addEventListener('pointerup', release);
  el.wave.addEventListener('pointercancel', () => {
    scrubbing = null;
    renderWave();
  });
  el.wave.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') seek(audio.currentTime + 5);
    if (event.key === 'ArrowLeft') seek(audio.currentTime - 5);
  });
}

function render() {
  const playing = !audio.paused && !audio.ended;
  el.title.textContent = music.current ? baseName(music.current) : 'Nothing playing';
  el.subtitle.textContent = error || (music.tracks.length ? `Lumina Ambient · ${music.tracks.length} track${music.tracks.length === 1 ? '' : 's'}` : 'Add music to get started');
  el.subtitle.classList.toggle('w-error', !!error);
  clear(el.play, icon(playing ? 'pause' : 'play'));
  el.play.title = playing ? 'Pause' : 'Play';
  el.play.disabled = !music.tracks.length;
  el.shuffle.classList.toggle('on', music.shuffle);
  el.repeat.classList.toggle('on', music.loops);
  const few = music.tracks.length < 2;
  el.shuffle.disabled = few;
  el.prev.disabled = few;
  el.next.disabled = few;
  if (document.activeElement !== el.volume) {
    el.volume.value = music.volume;
    paintRange(el.volume);
  }
  renderWave();
  // Position updates are only needed while something is moving.
  if (playing && !statusTimer) {
    statusTimer = setInterval(() => {
      renderWave();
      broadcast();
    }, STATUS_MS);
  } else if (!playing && statusTimer) {
    clearInterval(statusTimer);
    statusTimer = 0;
  }
}

function renderWave() {
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  const position = scrubbing ?? audio.currentTime ?? 0;
  const progress = duration > 0 ? position / duration : 0;
  const shape = peaks.get(music.current);
  const bars = el.wave.children;
  for (let i = 0; i < BARS; i++) {
    const bar = bars[i];
    bar.style.height = `${Math.round((shape ? shape[i] : 0.3) * 100)}%`;
    bar.classList.toggle('played', (i + 0.5) / BARS <= progress);
  }
  el.wave.classList.toggle('paused', audio.paused);
  el.elapsed.textContent = formatTime(position);
  el.total.textContent = formatTime(duration);
  el.wave.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
}

// ---- start ---------------------------------------------------------------------

async function start() {
  build();
  for (const type of ['play', 'pause', 'loadedmetadata', 'seeked']) {
    audio.addEventListener(type, () => {
      render();
      broadcast();
    });
  }
  audio.addEventListener('ended', () => {
    // With repeat on the element loops by itself and never fires `ended`.
    next(false);
  });

  await tauriEvent.listen('music:command', (e) => handleCommand(e.payload));
  await tauriEvent.listen('music', (e) => adoptMusic(e.payload));

  const snapshot = await invoke('get_state');
  applyAppearance(snapshot.data.settings.ui);
  await tauriEvent.listen('state', (e) => applyAppearance(e.payload.data.settings.ui));
  music = { ...music, ...snapshot.data.music };
  audio.volume = music.volume;
  // The last track is loaded but not started: Lumina never makes sound on its own.
  if (music.current && music.tracks.includes(music.current)) load(music.current, false);
  else music.current = null;
  render();
  broadcast();
  window.addEventListener('contextmenu', (e) => e.preventDefault());
}

start();
