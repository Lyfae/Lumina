// Pure-logic checks for the UI code. Run: node checks/logic.mjs
import assert from 'node:assert/strict';

globalThis.window = { __TAURI__: { core: {}, event: {} }, matchMedia: () => ({ matches: true, addEventListener() {} }) };
const crop = await import('../ui/js/crop.js');
const { computeLayout, isFullCrop } = await import('../ui/js/renderer.js');
const { isNewerVersion, formatTime, fileName, baseName, accentPair, accentOnLight, accentOnDark, contrast, ACCENTS } = await import('../ui/js/ui.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const inside = (r) => {
  assert.ok(r.x >= -1e-9 && r.y >= -1e-9, 'origin inside');
  assert.ok(r.x + r.width <= 1 + 1e-9 && r.y + r.height <= 1 + 1e-9, 'extent inside');
};
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok  ', name); };

test('max crop matches the display shape', () => {
  // 16:9 source on a 16:9 display: whole frame. On a 9:16 display: a tall strip.
  const k1 = crop.normalisedAspect(1920, 1080, 16 / 9);
  near(k1, 1);
  assert.deepEqual(crop.maxCrop(k1), { width: 1, height: 1 });
  const k2 = crop.normalisedAspect(1920, 1080, 9 / 16);
  const m = crop.maxCrop(k2);
  near(m.height, 1);
  near((m.width * 1920) / (m.height * 1080), 9 / 16);
});

test('moving into an edge never changes the size', () => {
  const r = { x: 0.5, y: 0.5, width: 0.4, height: 0.3 };
  for (const [dx, dy] of [[5, 0], [-5, 0], [0, 5], [0, -5], [3, 3], [-3, -3]]) {
    const moved = crop.moveCrop(r, dx, dy);
    near(moved.width, 0.4);
    near(moved.height, 0.3);
    inside(moved);
  }
});

test('resizing keeps the opposite corner fixed and stays inside', () => {
  const k = 1.5;
  const r = { x: 0.3, y: 0.3, width: 0.3, height: 0.2 };
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    for (const [px, py] of [[-4, -4], [4, 4], [0.5, 0.5], [0.31, 0.31], [2, -2], [-2, 2]]) {
      const out = crop.resizeCrop(r, corner, px, py, k);
      inside(out);
      near(out.width / out.height, k, 1e-9);
      const ax = corner.includes('w') ? r.x + r.width : r.x;
      const ay = corner.includes('n') ? r.y + r.height : r.y;
      const ox = corner.includes('w') ? out.x + out.width : out.x;
      const oy = corner.includes('n') ? out.y + out.height : out.y;
      near(ox, ax);
      near(oy, ay);
      assert.ok(out.width >= crop.MIN_CROP - 1e-9 && out.height >= crop.MIN_CROP - 1e-9, 'not below minimum');
    }
  }
});

test('a saved crop is refitted to a different display shape', () => {
  for (const k of [0.3, 1, 2.4]) {
    const out = crop.fitCropToAspect({ x: 0.6, y: 0.6, width: 0.4, height: 0.4 }, k);
    inside(out);
    near(out.width / out.height, k, 1e-9);
  }
  inside(crop.fitCropToAspect(null, 1.2));
  inside(crop.centeredCrop(0.5));
});

test('layout: fill covers, fit is contained, stretch matches the box', () => {
  const full = { x: 0, y: 0, width: 1, height: 1 };
  const fill = computeLayout(1000, 1000, 1920, 1080, full, 'fill').frame;
  assert.ok(fill.w >= 1000 - 1e-6 && fill.h >= 1000 - 1e-6);
  near(fill.w / fill.h, 16 / 9, 1e-6);
  const fit = computeLayout(1000, 1000, 1920, 1080, full, 'fit').frame;
  assert.ok(fit.w <= 1000 + 1e-6 && fit.h <= 1000 + 1e-6);
  near(fit.x, 0); near(fit.y, (1000 - fit.h) / 2);
  const stretch = computeLayout(1000, 500, 1920, 1080, full, 'stretch').frame;
  assert.deepEqual(stretch, { x: 0, y: 0, w: 1000, h: 500 });
});

test('layout: a half crop doubles the media and offsets it', () => {
  // Right half of a 1600x800 source on an 800x800 box.
  const { frame, media } = computeLayout(800, 800, 1600, 800, { x: 0.5, y: 0, width: 0.5, height: 1 }, 'fill');
  assert.deepEqual(frame, { x: 0, y: 0, w: 800, h: 800 });
  near(media.w, 1600); near(media.h, 800); near(media.x, -800); near(media.y, 0);
});

test('layout tolerates unknown sizes', () => {
  const out = computeLayout(0, 0, 0, 0, null, 'fill');
  assert.ok(Number.isFinite(out.frame.w) && Number.isFinite(out.media.w));
  assert.ok(isFullCrop(null) && isFullCrop({ x: 0, y: 0, width: 1, height: 1 }) && !isFullCrop({ x: 0.1, y: 0, width: 0.9, height: 1 }));
});

test('version comparison', () => {
  assert.ok(isNewerVersion('0.2.0', '0.1.0'));
  assert.ok(isNewerVersion('0.10.0', '0.9.0'));
  assert.ok(isNewerVersion('v1.0', '0.9.9'));
  assert.ok(!isNewerVersion('0.4.3', '0.4.3'));
  assert.ok(!isNewerVersion('0.4.2', '0.4.3'));
  assert.ok(!isNewerVersion('1.0.0-rc1', '0.4.3'), 'pre-releases never count');
  assert.ok(!isNewerVersion('latest', '0.4.3'));
  assert.ok(!isNewerVersion('', '0.4.3'));
});

test('formatting helpers', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(75.9), '1:15');
  assert.equal(formatTime(NaN), '0:00');
  assert.equal(fileName(String.raw`C:\a\b.c.mp4`), 'b.c.mp4');
  assert.equal(baseName('C:/a/b.c.mp4'), 'b.c');
});

test('every accent gives readable text on filled controls', () => {
  for (const [key, , hex] of ACCENTS) {
    const { fill, ink } = accentPair(hex);
    assert.ok(contrast(fill, ink) >= 4.5, `${key}: ${contrast(fill, ink).toFixed(2)}`);
    // As text: on every daylight surface (wall, chrome, tray) and every night one.
    for (const surface of ['#dde4de', '#f3f5f1', '#c5cfc8']) {
      assert.ok(contrast(accentOnLight(hex), surface) >= 4.5, `${key} on light ${surface}`);
    }
    for (const surface of ['#16302c', '#1e423c', '#10241f', '#0c1b19']) {
      assert.ok(contrast(accentOnDark(hex), surface) >= 4.5, `${key} on dark ${surface}`);
    }
  }
});

console.log(`\n${n} checks passed`);
