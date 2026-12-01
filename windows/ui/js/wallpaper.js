// A desktop wallpaper surface. It asks the backend what to show for its monitor,
// then only reacts to events; it never polls.

import { WallpaperRenderer } from './renderer.js';

const { invoke } = window.__TAURI__.core;
const { getCurrentWebviewWindow } = window.__TAURI__.webviewWindow;
const self = getCurrentWebviewWindow();

const renderer = new WallpaperRenderer(document.getElementById('surface'), {
  onProblem: (problem) => invoke('wallpaper_report', { problem }).catch(() => {}),
});

function apply(state) {
  if (!state) return;
  renderer.setPaused(state.playback?.paused);
  renderer.setSync(state.sync, state.syncEpochMs);
  renderer.setAssignment(state.assignment);
}

// Listen before asking, so an update sent while the first answer is in flight is not lost.
await self.listen('wallpaper:state', (e) => apply(e.payload));
await self.listen('wallpaper:playback', (e) => renderer.setPaused(e.payload?.paused));
await self.listen('wallpaper:restart', (e) => renderer.restartAt(e.payload));
await self.listen('wallpaper:resumed', () => renderer.wake());

// The desktop must stay inert: no context menu, no drag, no selection.
for (const type of ['contextmenu', 'dragstart', 'selectstart']) {
  window.addEventListener(type, (e) => e.preventDefault());
}

apply(await invoke('wallpaper_hello'));
