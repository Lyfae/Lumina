// Studio's music popover: a remote control for the music widget, which owns playback.

import { app } from './state.js';
import {
  baseName, call, clear, confirmDialog, formatTime, h, icon, invoke, paintRange, tauriEvent, toast,
} from './ui.js';

let host;
let onSummary = () => {};
let queueOpen = false;
let widgetStarted = false;
let seeking = false;
const el = {};

function music() {
  return app.snapshot.data.music;
}

/// Makes sure the player exists and is listening, then sends it a command.
async function send(cmd, extra = {}) {
  if (!widgetStarted) {
    await invoke('show_widget', { show: false });
    widgetStarted = true;
  }
  // The widget needs a moment to load the first time; ask until it answers.
  for (let i = 0; i < 40 && !app.music.ready; i++) {
    await tauriEvent.emitTo('widget', 'music:command', { cmd: 'status' });
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!app.music.ready) {
    toast('The music player did not start', 'error');
    return;
  }
  await tauriEvent.emitTo('widget', 'music:command', { cmd, ...extra });
}

async function saveMusic(patch) {
  const next = { ...music(), ...patch };
  app.snapshot.data.music = next;
  await call('set_music', { music: next });
}

async function addTracks() {
  const added = await call('pick_music');
  if (added?.length) {
    toast(added.length === 1 ? 'Track added' : `${added.length} tracks added`);
    // Start playing if nothing was loaded yet.
    if (!app.music.path) send('select', { path: added[0] });
  }
}

function build() {
  el.title = h('div.truncate.m-title');
  el.sub = h('div.small.muted.truncate');
  el.shuffle = h('button.icon-btn', { title: 'Shuffle', onclick: () => { const value = !music().shuffle; saveLocal({ shuffle: value }); send('shuffle', { value }); } }, icon('shuffle'));
  el.repeat = h('button.icon-btn', { title: 'Repeat this track', onclick: () => { const value = !music().loops; saveLocal({ loops: value }); send('loops', { value }); } }, icon('repeat'));
  el.prev = h('button.icon-btn', { title: 'Previous', onclick: () => send('prev') }, icon('prev'));
  el.play = h('button.icon-btn.m-play', { onclick: () => send('toggle') });
  el.next = h('button.icon-btn', { title: 'Next', onclick: () => send('next') }, icon('next'));
  el.elapsed = h('span.small.mono.muted');
  el.total = h('span.small.mono.muted');
  el.scrub = h('input.m-scrub', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': 'Position' });
  el.scrub.addEventListener('input', () => {
    seeking = true;
    paintRange(el.scrub);
    el.elapsed.textContent = formatTime((el.scrub.value / 1000) * app.music.duration);
  });
  el.scrub.addEventListener('change', () => {
    send('seek', { position: (el.scrub.value / 1000) * app.music.duration });
    seeking = false;
  });
  el.volume = h('input.m-volume', { type: 'range', min: 0, max: 1, step: 0.01, 'aria-label': 'Music volume', title: 'Music volume' });
  el.volume.addEventListener('input', () => {
    paintRange(el.volume);
    app.snapshot.data.music.volume = Number(el.volume.value);
    send('volume', { value: Number(el.volume.value) });
  });
  el.queueBtn = h('button.icon-btn', { title: 'Queue', onclick: () => { queueOpen = !queueOpen; render(); } }, icon('list'));
  el.queue = h('div.m-queue', { hidden: true });

  host.append(
    el.queue,
    h('div.m-art', icon('music')),
    h('div.col.m-meta', el.title, el.sub),
    h('div.row.m-transport', el.shuffle, el.repeat, el.prev, el.play, el.next),
    h('div.row.grow.m-timeline', el.elapsed, el.scrub, el.total),
    icon('volume', 'muted'),
    el.volume,
    h('button.btn', { onclick: addTracks }, icon('plus'), 'Add Track'),
    el.queueBtn,
    h('button.icon-btn', { title: 'Show the floating music widget', onclick: () => { widgetStarted = true; invoke('show_widget', { show: true }); } }, icon('widget')),
  );
}

/// The widget persists these itself; mirror them locally so the buttons update at once.
function saveLocal(patch) {
  Object.assign(app.snapshot.data.music, patch);
  render();
}

function render() {
  if (!host || !app.snapshot) return;
  const m = music();
  const status = app.music;
  const current = status.path || m.current;
  onSummary({ title: current ? baseName(current) : null, playing: !!status.playing });
  el.title.textContent = current ? baseName(current) : 'No track selected';
  el.sub.textContent = status.error || (m.tracks.length ? `${m.tracks.length} track${m.tracks.length === 1 ? '' : 's'} in queue` : 'Ambient audio');
  el.sub.classList.toggle('m-error', !!status.error);
  clear(el.play, icon(status.playing ? 'pause' : 'play'));
  el.play.title = status.playing ? 'Pause' : 'Play';
  el.play.disabled = !m.tracks.length;
  const few = m.tracks.length < 2;
  el.shuffle.disabled = few;
  el.prev.disabled = few;
  el.next.disabled = few;
  el.shuffle.classList.toggle('on', m.shuffle);
  el.repeat.classList.toggle('on', m.loops);
  if (!seeking) {
    el.scrub.value = status.duration > 0 ? Math.round((status.position / status.duration) * 1000) : 0;
    paintRange(el.scrub);
    el.elapsed.textContent = formatTime(status.position);
  }
  el.scrub.disabled = !(status.duration > 0);
  el.total.textContent = formatTime(status.duration);
  if (document.activeElement !== el.volume) {
    el.volume.value = m.volume;
    paintRange(el.volume);
  }
  el.queueBtn.classList.toggle('on', queueOpen);
  renderQueue();
}

function renderQueue() {
  el.queue.hidden = !queueOpen;
  if (!queueOpen) return;
  const m = music();
  const current = app.music.path || m.current;
  const move = (index, delta) => {
    const tracks = [...m.tracks];
    const to = index + delta;
    if (to < 0 || to >= tracks.length) return;
    [tracks[index], tracks[to]] = [tracks[to], tracks[index]];
    saveMusic({ tracks });
  };
  const clearAll = async () => {
    const ok = await confirmDialog({
      title: 'Clear music queue?',
      message: 'Removes all tracks from the queue. The files themselves are not deleted.',
      confirmLabel: 'Clear All',
      danger: true,
    });
    if (ok) saveMusic({ tracks: [], current: null });
  };
  clear(
    el.queue,
    h('div.row', h('strong.grow', `Queue · ${m.tracks.length}`),
      m.tracks.length ? h('button.btn.ghost', { onclick: clearAll }, 'Clear All') : null,
      h('button.icon-btn', { title: 'Close queue', onclick: () => { queueOpen = false; render(); } }, icon('close'))),
    m.tracks.length
      ? h(
          'div.m-rows',
          m.tracks.map((path, index) =>
            h(
              `div.m-row${path === current ? '.current' : ''}`,
              { title: path, ondblclick: () => send('select', { path }) },
              h('span.mono.faint', String(index + 1)),
              h('button.icon-btn', { title: 'Play', onclick: () => send('select', { path }) }, icon(path === current && app.music.playing ? 'volume' : 'play')),
              h('span.grow.truncate', baseName(path)),
              h('button.icon-btn', { title: 'Move up', disabled: index === 0, onclick: () => move(index, -1) }, icon('up')),
              h('button.icon-btn', { title: 'Move down', disabled: index === m.tracks.length - 1, onclick: () => move(index, 1) }, icon('down')),
              h('button.icon-btn', { title: 'Remove from queue', onclick: () => saveMusic({ tracks: m.tracks.filter((t) => t !== path) }) }, icon('close')),
            ),
          ),
        )
      : h('div.muted', 'Queue is empty. Add a track to play ambient music while you work.'),
  );
}

/// Builds the music controls inside `target` (Studio's music popover).
/// `summary({ title, playing })` is called whenever the header chip should change.
export async function mountMusic(target, summary) {
  host = target;
  if (summary) onSummary = summary;
  build();
  await tauriEvent.listen('music:status', (e) => {
    app.music = { ...app.music, ...e.payload };
    render();
  });
  await tauriEvent.listen('music', (e) => {
    if (app.snapshot) app.snapshot.data.music = e.payload;
    render();
  });
  render();
  // If the player is already running (Studio was reopened), ask where it is.
  tauriEvent.emitTo('widget', 'music:command', { cmd: 'status' }).catch(() => {});
}
