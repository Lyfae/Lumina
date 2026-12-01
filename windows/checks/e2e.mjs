// End-to-end checks against a running debug build of Lumina.
//
//   1. python checks/make_media.py <dir>          (needs opencv-python, pillow, numpy)
//   2. set LUMINA_DATA_DIR=<empty dir>  and run  target/debug/Lumina.exe
//   3. node checks/e2e.mjs <dir>
//
// Set LUMINA_TEST_DISPLAYS to a comma-separated list of display numbers (as shown
// in Studio) to keep the test wallpapers off the others, e.g. LUMINA_TEST_DISPLAYS=2.
// With a single display the two-display checks are skipped.
//
// Drives the real backend and inspects the real wallpaper surfaces over the debug
// DevTools port. Uses a throwaway profile, so your own library is not touched.
// It applies wallpapers to your displays while it runs and clears them at the end.

import { connect, sleep, targets } from './cdp.mjs';

const BS = String.fromCharCode(92);
const mediaDir = (process.argv[2] || '').replaceAll('/', BS);
if (!mediaDir) {
  console.error('usage: node checks/e2e.mjs <media dir from make_media.py>');
  process.exit(2);
}
const s = await connect('studio.html');
const inv = (cmd, args = {}) => s.eval(`window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'PASS' : 'FAIL', name, extra); };

// 0. library intake: supported files are added once, unsupported ones are refused
const files = ['clip.webm', 'loop.gif', 'sunset.png', 'tall.jpg', 'violet.webp', 'notes.txt'].map((f) => mediaDir + BS + f);
const first = await inv('add_media', { paths: files });
const second = await inv('add_media', { paths: files });
check('adds supported media and refuses the rest', first.added.length === 5 && first.rejected.length === 1, JSON.stringify(first.rejected.map((r) => r.reason)));
const count = (await inv('get_state')).data.library.length;
check('adding the same files again does not duplicate them', second.added.length === 5 && count === 5, `library=${count}`);

let st = await inv('get_state');
const wantedDisplays = (process.env.LUMINA_TEST_DISPLAYS || '').split(',').map((n) => Number(n.trim())).filter(Boolean);
const mons = wantedDisplays.length ? wantedDisplays.map((n) => st.monitors[n - 1]).filter(Boolean) : st.monitors;
if (!mons.length) { console.error('no matching displays'); process.exit(2); }
const lib = Object.fromEntries(st.data.library.map((i) => [i.path.split(/[\\/]/).pop(), i.path]));
await inv('set_settings', { settings: { ...st.data.settings, pauseWhenCovered: 'never' } });
await sleep(800);

const wallProbe = `(() => { const v = document.querySelector('.lr-layer:last-child video'); const stage = document.querySelector('.lr-stage'); const tint = document.querySelector('.lr-tint'); return { layers: document.querySelectorAll('.lr-layer').length, videos: document.querySelectorAll('video').length, imgs: document.querySelectorAll('img').length, canvases: document.querySelectorAll('canvas').length, t: v?.currentTime, paused: v?.paused, rate: v?.playbackRate, loop: v?.loop, muted: v?.muted, vol: v?.volume, dur: v?.duration, stageOpacity: stage.style.opacity, filter: stage.style.filter, tint: tint.style.background, fade: document.querySelector('.lr-fade').style.opacity, frame: document.querySelector('.lr-layer:last-child .lr-frame')?.style.cssText, anim: document.getAnimations().map(a => a.playState).join(',') }; })()`;
const wall = async (i = 0) => { const w = await connect('wallpaper.html', i); const r = await w.eval(wallProbe); w.close(); return r; };
const base = (monitor, file, extra = {}) => ({ monitorIdentifier: monitor.id, filePath: file, ...extra });

// 1. applying creates a surface, and it plays when not covered
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm']) });
await sleep(3000);
check('applying a wallpaper creates one surface', (await targets()).filter((t) => t.url.includes('wallpaper.html')).length === 1);
let a = await wall(); await sleep(1000); let b = await wall();
check('video advances when uncovered', !b.paused && b.t !== a.t, JSON.stringify({ a: a.t, b: b.t }));

// 2. user pause / resume
await inv('set_user_paused', { paused: true }); await sleep(500);
a = await wall(); await sleep(700); b = await wall();
check('Pause all stops the video', b.paused && a.t === b.t);
await inv('set_user_paused', { paused: false }); await sleep(700);
b = await wall();
check('Resume restarts it', !b.paused);

// 3. effects applied in place (no reload), sanitized
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { brightness: -0.25, opacity: 0.5, saturation: 1.5, hue: 90, playbackSpeed: 2, audioVolume: 0.3, keepOnStartup: true }) });
await sleep(700); b = await wall();
check('brightness veil', b.tint.includes('0, 0, 0') && b.tint.includes('0.5'), b.tint);
check('opacity + colour', b.stageOpacity === '0.5' && b.filter.includes('saturate(1.5)') && b.filter.includes('hue-rotate(90deg)'), b.filter);
check('speed + volume', b.rate === 2 && Math.abs(b.vol - 0.3) < 1e-6 && b.muted === false, JSON.stringify({ r: b.rate, v: b.vol, m: b.muted }));
check('same media was not reloaded', b.layers === 1 && b.videos === 1);

// 4. out-of-range input is clamped by the backend
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { brightness: 99, playbackSpeed: 1000, opacity: -4, cropRect: { x: 5, y: 5, width: 0, height: 0 } }) });
st = await inv('get_state'); const clamped = st.data.assignments[mons[0].id];
check('backend clamps bad values', clamped.brightness === 0.5 && clamped.playbackSpeed === 4 && clamped.opacity === 0 && clamped.cropRect.width === 0.05, JSON.stringify(clamped.cropRect));

// 5. rejected inputs
const rejects = async (name, assignment) => { try { await inv('apply_assignment', { assignment }); check(name, false, 'was accepted'); } catch (e) { check(name, true, String(e.message).slice(0, 70)); } };
await rejects('file outside the library is refused', base(mons[0], 'C:/Windows/win.ini'));
await rejects('unknown display is refused', { monitorIdentifier: 'nope', filePath: lib['clip.webm'] });
await rejects('video in a slideshow is refused', { monitorIdentifier: mons[0].id, slideshowItems: [lib['clip.webm']] });
try { await inv('open_external', { target: 'https://evil.example' }); check('arbitrary URL is refused', false); } catch { check('arbitrary URL is refused', true); }

// 6. frozen frame is not restarted by policy changes
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { videoFrameTime: 0.5, useStaticVideoFrame: true }) });
await sleep(900);
await inv('set_user_paused', { paused: true }); await inv('set_user_paused', { paused: false }); await sleep(600);
a = await wall(); await sleep(700); b = await wall();
check('frozen frame stays frozen through pause/resume', b.paused && a.t === b.t && Math.abs(b.t - 0.5 * b.dur) < 0.2, JSON.stringify({ t: b.t, dur: b.dur }));
check('look reset to defaults by new assignment', b.tint === 'transparent' && b.stageOpacity === '1' && b.filter === '', JSON.stringify([b.tint, b.stageOpacity, b.filter]));

// 7. play once ends in black, switching back to loop recovers
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { loopMode: 'once', playbackSpeed: 4, videoFrameTime: 0.8 }) });
await sleep(3200); b = await wall();
check('play once fades to black at the end', b.fade === '0', JSON.stringify({ fade: b.fade, t: b.t }));
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { loopMode: 'loop', brightness: 0.2, audioVolume: 0.4 }) });
await sleep(900); b = await wall();
check('leaving play-once recovers and keeps other settings', b.fade === '1' && !b.paused && b.tint.includes('255') && Math.abs(b.vol - 0.4) < 1e-6, JSON.stringify({ fade: b.fade, paused: b.paused, tint: b.tint, vol: b.vol }));

// 8. bounce goes both ways
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { loopMode: 'bounce', playbackSpeed: 4, videoFrameTime: 0.85 }) });
let backward = 0, forward = 0, last = null;
for (let i = 0; i < 16; i++) {
  await sleep(250);
  const now = (await wall()).t;
  if (last != null && now < last - 0.05) backward++;
  if (last != null && now > last + 0.05) forward++;
  last = now;
}
check('bounce plays backwards and forwards', backward >= 2 && forward >= 2, JSON.stringify({ backward, forward }));

// 9. crop + fit layout on the real surface
await inv('apply_assignment', { assignment: base(mons[0], lib['clip.webm'], { cropRect: { x: 0.5, y: 0, width: 0.5, height: 1 }, scaling: 'fit' }) });
await sleep(700); b = await wall();
check('cropped fit letterboxes the half-frame', /left: \d/.test(b.frame) && !b.frame.includes('left: 0px'), b.frame);

// 10. GIF: pause swaps to a frozen canvas, resume swaps back; switching media leaves one layer
await inv('apply_assignment', { assignment: base(mons[0], lib['loop.gif']) });
await sleep(1500); b = await wall();
check('gif shows as one image layer', b.layers === 1 && b.imgs === 1 && b.videos === 0, JSON.stringify(b));
await inv('set_user_paused', { paused: true }); await sleep(500); b = await wall();
check('paused gif is a still canvas', b.canvases === 1 && b.imgs === 0);
await inv('set_user_paused', { paused: false }); await sleep(800); b = await wall();
check('resumed gif animates again', b.canvases === 0 && b.imgs === 1);

// 11. slideshow on the second display (if present), with Ken Burns
if (mons[1]) {
  await inv('apply_assignment', { assignment: { monitorIdentifier: mons[1].id, slideshowItems: [lib['sunset.png'], lib['tall.jpg'], lib['violet.webp']], slideshowInterval: 2, brightness: -0.1 } });
  await sleep(2500);
  const n = (await targets()).filter((t) => t.url.includes('wallpaper.html')).length;
  check('second display gets its own surface', n === 2, `surfaces=${n}`);
  const find = async () => { for (let i = 0; i < n; i++) { const w = await connect('wallpaper.html', i); const r = await w.eval(`({ src: [...document.querySelectorAll('.lr-layer img')].map(i => decodeURIComponent(i.src).split(/[\\\\/]/).pop()), probe: ${wallProbe} })`); w.close(); if (r.probe.videos === 0 && r.src.some((x) => /sunset|tall|violet/.test(x))) return r; } return null; };
  const s1 = await find(); await sleep(2600); const s2 = await find();
  check('slideshow advances', s1 && s2 && s1.src.at(-1) !== s2.src.at(-1), JSON.stringify([s1?.src, s2?.src]));
  check('slideshow has Ken Burns motion and brightness', s2?.probe.anim.includes('running') && s2.probe.tint.includes('0.2'), JSON.stringify([s2?.probe.anim, s2?.probe.tint]));
  await sleep(1800); const s3 = await find();
  check('old slides are removed (no pile-up)', s3 && s3.probe.layers <= 2, `layers=${s3?.probe.layers}`);
  await inv('set_user_paused', { paused: true }); await sleep(400); const p1 = await find(); await sleep(2600); const p2 = await find();
  check('paused slideshow holds its slide and motion', p1 && p2 && p1.src.at(-1) === p2.src.at(-1) && !p2.probe.anim.includes('running'), JSON.stringify([p2?.src, p2?.probe.anim]));
  await inv('set_user_paused', { paused: false });
  await inv('clear_monitor', { monitorId: mons[1].id }); await sleep(1200);
  const left = (await targets()).filter((t) => t.url.includes('wallpaper.html')).length;
  check('clearing a display destroys its surface', left === 1, `surfaces=${left}`);
}

// 12. removing the live file from the library clears the display
await inv('remove_media', { path: lib['loop.gif'] }); await sleep(1200);
st = await inv('get_state');
const leftWalls = (await targets()).filter((t) => t.url.includes('wallpaper.html')).length;
check('removing the live file clears the display', !st.data.assignments[mons[0].id] && leftWalls === 0, `surfaces=${leftWalls}`);

// restore settings
await inv('set_settings', { settings: { ...st.data.settings, pauseWhenCovered: 'maximized' } });
console.log(`\n${pass} passed, ${fail} failed`);
s.close();
process.exit(fail ? 1 : 0);
