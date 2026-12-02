// Studio flows driven through the real UI (clicks, keys, dialogs), not backend calls.
//
//   same setup as e2e.mjs, with a library that already holds the make_media.py files
//   node checks/ui-flows.mjs
//
// Uses the last display in Studio's list for anything that reaches the desktop
// (set LUMINA_TEST_DISPLAYS=<n> to choose), and clears what it applied.

import { connect, sleep } from './cdp.mjs';

const s = await connect('studio.html');
const inv = (cmd, args = {}) => s.eval(`window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const js = (expr) => s.eval(expr);
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(ok ? 'PASS' : 'FAIL', name, extra === '' ? '' : typeof extra === 'string' ? extra : JSON.stringify(extra)); };
const q = JSON.stringify;

await js(`(window.__errs = [], window.addEventListener('error', e => window.__errs.push(String(e.message))), window.addEventListener('unhandledrejection', e => window.__errs.push('rejection: ' + String(e.reason?.message || e.reason))), 1)`);
const click = (sel, text = '') => js(`(() => { const el = [...document.querySelectorAll(${q(sel)})].find(e => e.textContent.includes(${q(text)})); if (!el) return 'MISSING ' + ${q(sel + ' ' + text)}; el.click(); return 'ok'; })()`);
const card = (name) => `[...document.querySelectorAll('.card')].find(c => c.querySelector('.name').textContent === ${q(name)})`;
const esc = () => js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
const label = () => js(`document.querySelector('.piece.selected .label')?.innerText.replace(/\\n/g, ' | ')`);
const menu = async (item) => { await click('.label-actions .btn', 'More'); await sleep(200); const r = await click('.menu button', item); await sleep(500); return r; };
const setRange = (aria, value) => js(`(() => { const r = document.querySelector('input[aria-label=${q(aria)}]'); if (!r) return 'MISSING'; r.value = ${value}; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);

await js(`[...document.querySelectorAll('.modal-foot button')].find(b => b.textContent.includes('Get Started'))?.click()`);
let st = await inv('get_state');
const wanted = Number(process.env.LUMINA_TEST_DISPLAYS || st.monitors.length);
const display = st.monitors[wanted - 1];
const other = st.monitors.find((m) => m.id !== display.id);
for (const m of st.monitors) await inv('clear_monitor', { monitorId: m.id });
const names = st.data.library.map((i) => i.path.split(/[\\/]/).pop());
for (const need of ['clip.webm', 'sunset.png', 'tall.jpg', 'violet.webp']) {
  if (!names.includes(need)) { console.error(`library is missing ${need}; add the make_media.py files first`); process.exit(2); }
}
const selectDisplay = (m) => js(`([...document.querySelectorAll('.hang, .mini')].find(b => (b.getAttribute('aria-label') || b.textContent).includes(${q(m.name)}) || b.textContent.includes('Display ${'${'}${m.index + 1}}')), 1)`);
await js(`([...document.querySelectorAll('.hang')].find(b => b.getAttribute('aria-label').includes(${q(display.name)})).click(), 1)`);
await sleep(500);

// ---- library: search, filters, favourites ----
await js(`(() => { const i = document.querySelector('.search'); i.value = 'sun'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
await sleep(200);
check('search narrows the library', (await js(`[...document.querySelectorAll('.card .name')].map(n => n.textContent)`)).join() === 'sunset.png');
await js(`(() => { const i = document.querySelector('.search'); i.value = 'zzzz'; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
await sleep(200);
check('search with no match explains itself', (await js(`document.querySelector('.grid .empty')?.innerText || ''`)).includes('No results for "zzzz"'));
await click('.grid .btn', 'Clear Search');
await sleep(200);
await click('.chip', 'Video');
await sleep(200);
const videoOnly = await js(`[...document.querySelectorAll('.card .badge:not(.live)')].map(b => b.textContent)`);
check('Video filter shows only videos', videoOnly.length > 0 && videoOnly.every((b) => b === 'Video'), videoOnly);
await click('.chip', 'All');
await sleep(200);
const favBefore = (await inv('get_state')).data.library.find((i) => i.path.endsWith('sunset.png')).favorite;
await js(`(${card('sunset.png')}.querySelector('.star').click(), 1)`);
await sleep(500);
const favAfter = (await inv('get_state')).data.library.find((i) => i.path.endsWith('sunset.png')).favorite;
check('star toggles a favourite', favAfter === !favBefore);
if (!favAfter) { await js(`(${card('sunset.png')}.querySelector('.star').click(), 1)`); await sleep(400); }
await js(`(document.querySelector('.chip.icon-chip').click(), 1)`);
await sleep(200);
check('Starred filter shows the favourite', (await js(`[...document.querySelectorAll('.card .name')].map(n => n.textContent)`)).includes('sunset.png'));
await click('.chip', 'All');
await sleep(200);

// ---- stage, apply, state line ----
await js(`(${card('sunset.png')}.querySelector('.card-main').click(), 1)`);
await sleep(700);
check('clicking a card stages it', (await label()).includes('Staged'), await label());
check('nothing reached the desktop yet', !(await inv('get_state')).data.assignments[display.id]);
await click('.label-actions .btn', 'Apply to Wallpaper');
await sleep(2500);
st = await inv('get_state');
check('Apply puts it on the desktop', st.data.assignments[display.id]?.filePath.endsWith('sunset.png'));
check('label leaves the staged state', !(await label()).includes('Staged') && (await label()).includes('Up to date'), await label());
check('a still image reads On view even when the display is covered', (await label()).includes('On view'), await label());
check('the card shows where it is live', (await js(`${card('sunset.png')}.querySelector('.badge.live')?.textContent`)) === `On ${display.index + 1}`);

// ---- adjust, revert, reset ----
await click('.label-actions .btn', 'Adjust');
await sleep(600);
check('Adjust opens as a sheet', await js(`!document.querySelector('.adjust').hidden`));
await setRange('Brightness', -0.3);
await sleep(300);
check('an edit shows on the label and stages', (await label()).includes('Brightness -30%') && (await label()).includes('Staged'), await label());
check('Revert is offered and undoes it', (await menu('Revert')) === 'ok' && !(await label()).includes('Brightness'), await label());
await setRange('Saturation', 1.6);
await click('.label-actions .btn', 'Apply to Wallpaper');
await sleep(1500);
check('an adjustment is applied', Math.abs((await inv('get_state')).data.assignments[display.id].saturation - 1.6) < 0.01);
await menu('Reset Adjustments');
check('Reset Adjustments stages the defaults', !(await label()).includes('Saturation') && (await label()).includes('Staged'), await label());
await click('.label-actions .btn', 'Apply to Wallpaper');
await sleep(1500);
await esc();
await sleep(400);
check('Escape closes Adjust', await js(`document.querySelector('.adjust').hidden`));

// ---- keep on startup ----
await menu('Keep on startup');
await sleep(700);
check('Keep on startup saves at once', (await inv('get_state')).data.assignments[display.id]?.keepOnStartup === true);
check('the label shows the pin', await js(`!!document.querySelector('.piece.selected .label-title svg')`));
await menu('Stop keeping on startup');
await sleep(700);
check('and can be turned off', (await inv('get_state')).data.assignments[display.id]?.keepOnStartup === false);

// ---- unapplied changes are protected when switching display ----
if (other) {
  await js(`(${card('violet.webp')}.querySelector('.card-main').click(), 1)`);
  await sleep(500);
  await js(`([...document.querySelectorAll('.hang')].find(b => b.getAttribute('aria-label').includes(${q(other.name)})).click(), 1)`);
  await sleep(500);
  check('switching display with staged changes asks first', (await js(`document.querySelector('.modal')?.getAttribute('aria-label')`)) === 'Discard unapplied changes?');
  await click('.modal-foot .btn', 'Cancel');
  await sleep(400);
  check('Cancel keeps the display and the staged wallpaper', (await label()).includes('violet.webp') && (await label()).includes('Staged'), await label());
  await js(`([...document.querySelectorAll('.hang')].find(b => b.getAttribute('aria-label').includes(${q(other.name)})).click(), 1)`);
  await sleep(400);
  await click('.modal-foot .btn', 'Discard');
  await sleep(600);
  check('Discard switches to the other display', (await label()).includes(other.name), await label());
  await js(`([...document.querySelectorAll('.hang')].find(b => b.getAttribute('aria-label').includes(${q(display.name)})).click(), 1)`);
  await sleep(600);
  check('coming back shows what is really on the desktop', (await label()).includes('sunset.png') && !(await label()).includes('Staged'), await label());
}

// ---- double-click applies immediately ----
await js(`(${card('tall.jpg')}.querySelector('.card-main').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), 1)`);
await sleep(2200);
check('double-click applies at once', (await inv('get_state')).data.assignments[display.id]?.filePath.endsWith('tall.jpg'));

// ---- crop from the keyboard ----
await click('.label-actions .btn', 'Crop');
await sleep(1600);
const crop0 = await js(`(() => { const r = document.querySelector('.crop-rect'); if (!r) return null; r.focus(); return r.style.left; })()`);
await js(`(() => { const r = document.querySelector('.crop-rect'); for (let i = 0; i < 3; i++) r.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); return 1; })()`);
await sleep(200);
const crop1 = await js(`document.querySelector('.crop-rect')?.style.left`);
check('arrow keys move the crop', crop0 != null && crop0 !== crop1, [crop0, crop1]);
await click('.label-actions .btn', 'Done');
await sleep(400);
await click('.label-actions .btn', 'Apply to Wallpaper');
await sleep(1500);
const cr = (await inv('get_state')).data.assignments[display.id]?.cropRect;
check('the crop is applied and stays inside the image', cr && cr.width < 0.999 && cr.x >= 0 && cr.y >= 0 && cr.x + cr.width <= 1.0001 && cr.y + cr.height <= 1.0001, cr);
check('label says Cropped and offers Edit Crop', (await label()).includes('Cropped') && (await label()).includes('Edit Crop'), await label());

// ---- slideshow through its dialog ----
await menu('Create Slideshow');
await sleep(600);
check('the slideshow dialog opened', (await js(`document.querySelector('.modal')?.getAttribute('aria-label') || ''`)).startsWith('Slideshow'));
await js(`([...document.querySelectorAll('.strip-item')].forEach(b => b.click()), 1)`);
await sleep(500);
const queued = await js(`document.querySelectorAll('.queue-row').length`);
check('library images can be queued', queued === 3, `rows=${queued}`);
await click('.modal-foot .btn', 'Save & Play');
await sleep(2500);
st = await inv('get_state');
check('Save & Play applies the slideshow', st.data.assignments[display.id]?.slideshowItems.length === 3 && !st.data.assignments[display.id].filePath);
check('label names the slideshow', (await label()).includes('Slideshow of 3 images'), await label());
check('no crop is offered for a slideshow', !(await label()).includes('Crop'));
await menu('Configure Slideshow');
await sleep(500);
await click('.modal-body .btn', 'Clear All');
await sleep(300);
await click('.modal-foot .btn', 'Clear Slideshow');
await sleep(1800);
check('clearing the slideshow clears the display', !(await inv('get_state')).data.assignments[display.id]);
check('label says so, with the one remaining action as a plain button', (await label()).includes('Nothing on view') && (await label()).includes('Create Slideshow') && !(await label()).includes('More'), await label());

// ---- removing a live item asks, then clears the display ----
await js(`(${card('violet.webp')}.querySelector('.card-main').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), 1)`);
await sleep(2200);
await js(`(${card('violet.webp')}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 })), 1)`);
await sleep(250);
await click('.menu button', 'Remove from Library');
await sleep(400);
const warning = await js(`document.querySelector('.modal-body')?.innerText || ''`);
check('removing a live wallpaper warns that it clears the display', warning.includes(`display ${display.index + 1}`) && warning.includes('not deleted'), warning);
await click('.modal-foot .btn', 'Cancel');
await sleep(300);
check('Cancel removes nothing', (await inv('get_state')).data.library.some((i) => i.path.endsWith('violet.webp')));

// ---- regression: adding media after the Slideshow dialog was used must not hang Studio ----
// (A listener left behind by the closed dialog once looped forever on the next thumbnail.)
const sample = st.data.library.find((i) => i.path.endsWith('sunset.png')).path;
const extra = sample.slice(0, sample.length - 'sunset.png'.length) + 'loop.gif';
await inv('remove_media', { path: extra });
await sleep(300);
const before = await js(`document.querySelectorAll('.card').length`);
await inv('add_media', { paths: [extra] });
const alive = await Promise.race([sleep(2500).then(() => js(`document.querySelectorAll('.card').length`)), sleep(9000).then(() => 'HUNG')]);
check('Studio stays responsive when media is added after using the Slideshow dialog', alive === before + 1, `cards ${before} -> ${alive}`);
if (alive !== 'HUNG') await inv('remove_media', { path: extra });

for (const m of st.monitors) await inv('clear_monitor', { monitorId: m.id });
const errs = await js('window.__errs');
check('no script errors during the run', errs.length === 0, errs);
console.log(`\n${pass} passed, ${fail} failed`);
s.close();
process.exit(fail ? 1 : 0);
