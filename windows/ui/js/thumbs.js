// Library thumbnails.
//
// Thumbnails are small JPEGs cached on disk (keyed by path, size and modified time
// in the backend), so the library grid never has to open the original 4K files
// again. Missing ones are generated one at a time to keep the UI responsive.

import { fileUrl } from './renderer.js';
import { invoke } from './ui.js';

const THUMB_WIDTH = 384;
const VIDEO_TIMEOUT_MS = 10000;

const known = new Map(); // path -> url | 'fail'
const queue = [];
const queued = new Set();
let working = false;
const listeners = new Set();
// Iterate over a copy: a listener may subscribe or unsubscribe while being called,
// and changing a Set during forEach can revisit entries without end.
const notify = (path) => {
  for (const fn of [...listeners]) fn(path);
};

/// Stops calling `onReady`. Anything that subscribes for a limited time (a dialog)
/// must call this when it goes away.
export function offThumbnails(onReady) {
  listeners.delete(onReady);
}

export function thumbUrl(path) {
  return known.get(path) || null;
}

/// Resolves cached thumbnails for `items` and queues generation for the rest.
/// `onReady(path)` is called whenever one becomes available (or fails).
export async function ensureThumbnails(items, onReady) {
  listeners.add(onReady);
  const unknown = items.filter((i) => !known.has(i.path) && !queued.has(i.path));
  if (!unknown.length) return;
  let cached = {};
  try {
    cached = await invoke('thumbnails', { paths: unknown.map((i) => i.path) });
  } catch {
    return;
  }
  for (const item of unknown) {
    const file = cached[item.path];
    if (file) {
      known.set(item.path, fileUrl(file));
      notify(item.path);
    } else if (!queued.has(item.path)) {
      queued.add(item.path);
      queue.push(item);
    }
  }
  pump();
}

async function pump() {
  if (working) return;
  working = true;
  while (queue.length) {
    const item = queue.shift();
    try {
      const canvas = item.mediaType === 'video' ? await captureVideo(item.path) : await captureImage(item.path);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
      if (!blob) throw new Error('encode failed');
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      const file = await invoke('save_thumbnail', { path: item.path, bytes });
      known.set(item.path, fileUrl(file));
    } catch {
      // Not cached on disk, so it is retried the next time Studio opens.
      known.set(item.path, 'fail');
    }
    queued.delete(item.path);
    notify(item.path);
  }
  working = false;
}

function draw(source, width, height) {
  const scale = Math.min(1, THUMB_WIDTH / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function captureImage(path) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        resolve(draw(img, img.naturalWidth, img.naturalHeight));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('image load failed'));
    img.src = fileUrl(path);
  });
}

function captureVideo(path) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.preload = 'auto';
    const finish = (fn, value) => {
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('timeout')), VIDEO_TIMEOUT_MS);
    video.onerror = () => finish(reject, new Error('video load failed'));
    video.onloadedmetadata = () => {
      // 15% in avoids the black first frame most clips start with.
      const d = video.duration;
      video.currentTime = Number.isFinite(d) && d > 1 ? d * 0.15 : 0;
    };
    let captured = false;
    const capture = () => {
      if (captured) return;
      captured = true;
      try {
        const canvas = draw(video, video.videoWidth, video.videoHeight);
        finish(resolve, canvas);
      } catch (e) {
        finish(reject, e);
      }
    };
    video.onseeked = () => {
      // `seeked` can fire before the frame is actually on the element, which gives a
      // black thumbnail. Wait for the frame to be presented; fall back after a moment.
      if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(capture);
      setTimeout(capture, 600);
    };
    video.src = fileUrl(path);
  });
}
