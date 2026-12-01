// The wallpaper renderer. One class draws both the live desktop surface and the
// Studio preview, so the preview cannot drift from what is applied.
//
// Layer stack inside the container (bottom to top):
//   container (black)
//     .lr-stage     user opacity + colour filter (applies to every kind of media)
//       .lr-fade    loop-fade / end-of-video fade (kept separate from user opacity)
//         .lr-layer one per media item; two exist only during a crossfade
//           .lr-frame  the on-screen box for the (cropped) source
//             <video> / <img> / <canvas>
//     .lr-tint      brightness: black or white veil above everything
//
// Rules the renderer keeps, each of which was a bug class in the macOS engine:
//   * A frozen frame is never started by a policy, speed or sync change.
//   * Paused means paused for every media type, including at load time.
//   * Changing one setting never resets another; settings are re-applied from the
//     assignment as a whole.
//   * Brightness, opacity and colour apply to slideshows too.
//   * Nothing from the previous media survives a switch or a clear.

const EASING = {
  linear: 'linear',
  easeIn: 'ease-in',
  easeInOut: 'ease-in-out',
  easeOut: 'ease-out',
};

const DEFAULT_CROP = { x: 0, y: 0, width: 1, height: 1 };
const STALL_REPORT_MS = 5000;
const SYNC_CHECK_MS = 3000;
const SYNC_TOLERANCE_S = 0.15;
const LOOP_POLL_MS = 50;

// Ken Burns moves. Translation is a fraction of the frame size and never exceeds
// (scale - 1) / 2 at either end, so an edge can never be uncovered.
const KEN_BURNS = [
  { from: { s: 1.06, x: -0.03, y: 0 }, to: { s: 1.14, x: 0.03, y: 0 } },
  { from: { s: 1.06, x: 0, y: -0.03 }, to: { s: 1.12, x: 0, y: 0.03 } },
  { from: { s: 1.07, x: 0.03, y: 0.015 }, to: { s: 1.13, x: -0.03, y: -0.015 } },
  { from: { s: 1.13, x: 0.025, y: -0.015 }, to: { s: 1.05, x: -0.025, y: 0.015 } },
];

export function fileUrl(path) {
  return window.__TAURI__.core.convertFileSrc(path);
}

export function isFullCrop(c) {
  return (
    !c ||
    c.width < 0.001 ||
    c.height < 0.001 ||
    (Math.abs(c.x) < 0.001 &&
      Math.abs(c.y) < 0.001 &&
      Math.abs(c.width - 1) < 0.001 &&
      Math.abs(c.height - 1) < 0.001)
  );
}

/// Where the cropped source lands inside a container. Pure, so it is unit-testable.
/// Returns the frame box (the visible region of the source) and the media box (the
/// whole source, positioned relative to the frame), in container pixels.
export function computeLayout(containerW, containerH, naturalW, naturalH, crop, scaling) {
  const c = isFullCrop(crop) ? DEFAULT_CROP : crop;
  const cw = containerW;
  const ch = containerH;
  if (!(cw > 0 && ch > 0 && naturalW > 0 && naturalH > 0)) {
    return { frame: { x: 0, y: 0, w: cw || 0, h: ch || 0 }, media: { x: 0, y: 0, w: cw || 0, h: ch || 0 } };
  }
  const srcAspect = (naturalW * c.width) / (naturalH * c.height);
  const boxAspect = cw / ch;
  let fw = cw;
  let fh = ch;
  if (scaling === 'fit') {
    if (srcAspect > boxAspect) fh = cw / srcAspect;
    else fw = ch * srcAspect;
  } else if (scaling !== 'stretch') {
    // fill
    if (srcAspect > boxAspect) fw = ch * srcAspect;
    else fh = cw / srcAspect;
  }
  const frame = { x: (cw - fw) / 2, y: (ch - fh) / 2, w: fw, h: fh };
  const mw = fw / c.width;
  const mh = fh / c.height;
  return { frame, media: { x: -c.x * mw, y: -c.y * mh, w: mw, h: mh } };
}

function px(el, box) {
  el.style.left = `${box.x}px`;
  el.style.top = `${box.y}px`;
  el.style.width = `${box.w}px`;
  el.style.height = `${box.h}px`;
}

function div(className) {
  const el = document.createElement('div');
  el.className = className;
  return el;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/// One media item (a video, an image, a GIF, or one slide) and everything attached to it.
class Layer {
  constructor(kind, path) {
    this.kind = kind; // 'video' | 'image' | 'animatedImage' | 'slide'
    this.path = path;
    this.el = div('lr-layer');
    this.frame = div('lr-frame');
    this.el.appendChild(this.frame);
    this.media = null;
    this.naturalW = 0;
    this.naturalH = 0;
    this.ready = false;
    this.animation = null;
    this.frozenCanvas = null;
  }

  dispose() {
    this.animation?.cancel();
    this.animation = null;
    const m = this.media;
    if (m instanceof HTMLVideoElement) {
      // Release the decoder immediately instead of waiting for garbage collection.
      m.pause();
      m.removeAttribute('src');
      m.load();
    } else if (m instanceof HTMLImageElement) {
      m.removeAttribute('src');
    }
    this.el.remove();
    this.media = null;
  }
}

export class WallpaperRenderer {
  /// options.preview: muted, never reports health, ignores cross-display sync.
  /// options.onProblem(text | null): called when playback breaks or recovers.
  constructor(container, options = {}) {
    this.container = container;
    this.preview = !!options.preview;
    this.onProblem = options.onProblem || (() => {});
    container.classList.add('lr-root');

    this.stage = div('lr-stage');
    this.fade = div('lr-fade');
    this.tint = div('lr-tint');
    this.stage.appendChild(this.fade);
    container.append(this.stage, this.tint);

    this.assignment = null;
    this.paused = false;
    this.sync = false;
    this.syncEpochMs = 0;

    this.layer = null; // current (may still be loading)
    this.held = new Set(); // previous media, kept on screen until the new one is ready
    this.outgoing = new Set(); // layers fading out
    this.mediaKey = '';
    this.token = 0; // bumps on every media change; stale async work checks it

    this.timers = new Set();
    this.reverse = null; // bounce: reverse-playback state
    this.loopFadeArmed = true;
    this.ended = false;
    this.lastProblem = null;
    this.stallTimer = 0;

    this.slideIndex = 0;
    this.slideTimer = 0;
    this.slideDueAt = 0;
    this.slideRemaining = 0;

    this.resizeObserver = new ResizeObserver(() => this.relayout());
    this.resizeObserver.observe(container);
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.clearMedia();
    this.stage.remove();
    this.tint.remove();
  }

  // ---- public API ----------------------------------------------------------

  /// Applies a whole assignment (or null to clear). Media is reloaded only when the
  /// source actually changed; everything else is applied in place.
  setAssignment(assignment) {
    const next = assignment && (assignment.filePath || assignment.slideshowItems?.length) ? assignment : null;
    const key = this.keyOf(next);
    const previous = this.assignment;
    this.assignment = next;
    if (key !== this.mediaKey) {
      this.mediaKey = key;
      this.loadMedia();
    } else if (next) {
      this.applySettings(previous);
    }
    this.applyLook();
  }

  setPaused(paused) {
    paused = !!paused;
    if (paused === this.paused) return;
    this.paused = paused;
    this.applyPlayState();
  }

  setSync(sync, epochMs) {
    const changed = this.sync !== !!sync || this.syncEpochMs !== epochMs;
    this.sync = !!sync;
    this.syncEpochMs = epochMs || 0;
    if (changed) this.syncNow();
  }

  /// Restart from the beginning at a shared wall-clock instant.
  restartAt(epochMs) {
    this.syncEpochMs = epochMs;
    const delay = Math.max(0, epochMs - Date.now());
    this.later(() => {
      const video = this.video();
      if (video && !this.isStatic()) {
        this.stopReverse();
        this.ended = false;
        this.fade.style.transition = 'none';
        this.fade.style.opacity = '1';
        video.currentTime = 0;
        this.applyPlayState();
      }
      if (this.isSlideshow()) {
        this.slideIndex = 0;
        this.showSlide(0, true);
      }
    }, delay);
  }

  /// After sleep, a video element can be left stalled; nudge it.
  wake() {
    this.applyPlayState();
    this.syncNow();
  }

  // ---- helpers -------------------------------------------------------------

  keyOf(a) {
    if (!a) return '';
    if (a.slideshowItems?.length) return `slides:${a.slideshowItems.join('|')}`;
    return `file:${a.filePath}`;
  }

  isSlideshow() {
    return !!this.assignment?.slideshowItems?.length;
  }

  isStatic() {
    const a = this.assignment;
    return !!(a && a.useStaticVideoFrame && a.videoFrameTime != null);
  }

  video() {
    const m = this.layer?.media;
    return m instanceof HTMLVideoElement ? m : null;
  }

  speed() {
    return clamp(this.assignment?.playbackSpeed ?? 1, 0.25, 4);
  }

  later(fn, ms) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  cancel(id) {
    clearTimeout(id);
    clearInterval(id);
    this.timers.delete(id);
  }

  report(problem) {
    if (this.preview || problem === this.lastProblem) return;
    this.lastProblem = problem;
    this.onProblem(problem);
  }

  // ---- look (opacity, colour, brightness) ----------------------------------

  applyLook() {
    const a = this.assignment;
    if (!a) {
      // Cleared: nothing may linger, including the brightness veil.
      this.stage.style.opacity = '1';
      this.stage.style.filter = '';
      this.tint.style.background = 'transparent';
      return;
    }
    this.stage.style.opacity = String(clamp(a.opacity ?? 1, 0, 1));
    const filters = [];
    const saturation = a.grayscale ? 0 : clamp(a.saturation ?? 1, 0, 2);
    if (Math.abs(saturation - 1) > 0.01) filters.push(`saturate(${saturation})`);
    const hue = clamp(a.hue ?? 0, -180, 180);
    if (Math.abs(hue) > 0.5) filters.push(`hue-rotate(${hue}deg)`);
    this.stage.style.filter = filters.join(' ');
    const b = clamp(a.brightness ?? 0, -0.5, 0.5);
    if (Math.abs(b) <= 0.001) this.tint.style.background = 'transparent';
    else {
      const alpha = Math.min(1, Math.abs(b) * 2);
      this.tint.style.background = b < 0 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    }
  }

  relayout() {
    for (const layer of [this.layer, ...this.held, ...this.outgoing]) {
      if (layer) this.layoutLayer(layer);
    }
  }

  layoutLayer(layer) {
    if (!layer.media && !layer.frozenCanvas) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const slide = layer.kind === 'slide';
    // Slides always cover the display and ignore crop, as in the macOS app.
    const crop = slide ? DEFAULT_CROP : this.assignment?.cropRect;
    const scaling = slide ? 'fill' : this.assignment?.scaling || 'fill';
    const box = computeLayout(w, h, layer.naturalW, layer.naturalH, crop, scaling);
    px(layer.frame, box.frame);
    for (const child of layer.frame.children) px(child, box.media);
  }

  // ---- media lifecycle -----------------------------------------------------

  clearMedia() {
    this.token++;
    for (const id of this.timers) {
      clearTimeout(id);
      clearInterval(id);
    }
    this.timers.clear();
    this.stopReverse();
    this.slideTimer = 0;
    this.stallTimer = 0;
    this.ended = false;
    this.loopFadeArmed = true;
    for (const layer of [...this.outgoing, ...this.held]) layer.dispose();
    this.outgoing.clear();
    this.held.clear();
    this.layer?.dispose();
    this.layer = null;
    this.fade.style.transition = 'none';
    this.fade.style.opacity = '1';
  }

  /// Fades the current layer out and removes it once `incoming` has taken over.
  retire(layer, seconds) {
    if (!layer) return;
    this.outgoing.add(layer);
    if (layer.media instanceof HTMLVideoElement) layer.media.pause();
    layer.animation?.pause();
    const done = () => {
      this.outgoing.delete(layer);
      layer.dispose();
    };
    if (seconds <= 0) done();
    else this.later(done, seconds * 1000 + 50);
  }

  /// Shows `layer` on top, fading in over `seconds`, and retires what was there.
  present(layer, seconds, easing = 'ease-in-out') {
    const old = [...this.held];
    this.held.clear();
    if (this.layer && this.layer !== layer) old.push(this.layer);
    this.layer = layer;
    layer.ready = true;
    this.layoutLayer(layer);
    if (seconds > 0) {
      layer.el.style.transition = `opacity ${seconds}s ${easing}`;
      // Force a style flush so the transition starts from 0.
      void layer.el.offsetWidth;
    } else {
      layer.el.style.transition = 'none';
    }
    layer.el.style.opacity = '1';
    for (const previous of old) this.retire(previous, seconds);
  }

  /// A load failed: drop the broken layer and whatever was waiting behind it.
  failLoad(layer, problem) {
    layer.dispose();
    if (this.layer === layer) this.layer = null;
    for (const previous of this.held) previous.dispose();
    this.held.clear();
    this.report(problem);
  }

  loadMedia() {
    const a = this.assignment;
    const token = ++this.token;
    // Timers belong to the old media.
    for (const id of this.timers) {
      clearTimeout(id);
      clearInterval(id);
    }
    this.timers.clear();
    // Layers that were mid-fade lose their removal timer above; drop them now so a
    // stale slide can never be left covering the new wallpaper.
    for (const layer of this.outgoing) layer.dispose();
    this.outgoing.clear();
    this.stopReverse();
    this.slideTimer = 0;
    this.stallTimer = 0;
    this.ended = false;
    this.loopFadeArmed = true;
    this.fade.style.transition = 'none';
    this.fade.style.opacity = '1';
    this.report(null);

    // The media that was showing stays up (frozen) until its replacement can be shown;
    // a replacement that never became ready is simply dropped.
    const current = this.layer;
    this.layer = null;
    if (current) {
      if (a && current.ready) {
        if (current.media instanceof HTMLVideoElement) current.media.pause();
        current.animation?.pause();
        this.held.add(current);
      } else {
        current.dispose();
      }
    }
    if (!a) {
      for (const layer of this.held) layer.dispose();
      this.held.clear();
      return;
    }
    if (this.isSlideshow()) {
      this.slideIndex = 0;
      this.showSlide(0, true);
      return;
    }
    const type = a.mediaType;
    if (type === 'video') this.loadVideo(a, token);
    else this.loadImage(a, token, type === 'animatedImage' ? 'animatedImage' : 'image');
  }

  crossfadeSeconds() {
    const a = this.assignment;
    // No fade for the very first frame on an empty surface in preview: feels laggy.
    return clamp(a?.crossfadeDuration ?? 0.35, 0, 3);
  }

  // ---- still images and GIFs ----------------------------------------------

  loadImage(a, token, kind) {
    const layer = new Layer(kind, a.filePath);
    const img = new Image();
    img.decoding = 'async';
    img.draggable = false;
    layer.media = img;
    layer.frame.appendChild(img);
    this.fade.appendChild(layer.el);
    this.layer = layer;
    img.onload = () => {
      if (token !== this.token) return;
      layer.naturalW = img.naturalWidth;
      layer.naturalH = img.naturalHeight;
      this.present(layer, this.crossfadeSeconds(), EASING[a.crossfadeEasing] || 'ease-in-out');
      this.applyPlayState();
      this.report(null);
    };
    img.onerror = () => {
      if (token !== this.token) return;
      this.failLoad(layer, 'This image could not be loaded. The file may have moved or be unsupported.');
    };
    img.src = fileUrl(a.filePath);
  }

  /// A GIF in an <img> cannot be paused, so pausing swaps in a canvas holding the
  /// current frame (which also stops the decoder); resuming swaps the image back.
  freezeGif(layer) {
    if (layer.frozenCanvas || !(layer.media instanceof HTMLImageElement) || !layer.naturalW) return;
    const canvas = document.createElement('canvas');
    // Cap the snapshot so a huge GIF does not allocate a huge bitmap.
    const scale = Math.min(1, 2560 / layer.naturalW);
    canvas.width = Math.max(1, Math.round(layer.naturalW * scale));
    canvas.height = Math.max(1, Math.round(layer.naturalH * scale));
    try {
      canvas.getContext('2d').drawImage(layer.media, 0, 0, canvas.width, canvas.height);
    } catch {
      return;
    }
    layer.frozenCanvas = canvas;
    layer.media.remove();
    layer.media.removeAttribute('src');
    layer.frame.appendChild(canvas);
    this.relayout();
  }

  thawGif(layer) {
    if (!layer.frozenCanvas) return;
    const canvas = layer.frozenCanvas;
    const img = layer.media;
    img.onload = () => {
      canvas.remove();
      this.relayout();
    };
    layer.frozenCanvas = null;
    layer.frame.appendChild(img);
    img.src = fileUrl(layer.path);
    this.relayout();
  }

  // ---- video ---------------------------------------------------------------

  loadVideo(a, token) {
    const layer = new Layer('video', a.filePath);
    const video = document.createElement('video');
    video.muted = true; // set for real in applyAudio once it is the current layer
    video.playsInline = true;
    video.preload = 'auto';
    video.disablePictureInPicture = true;
    video.disableRemotePlayback = true;
    layer.media = video;
    layer.frame.appendChild(video);
    this.fade.appendChild(layer.el);
    this.layer = layer;

    let shown = false;
    const show = () => {
      if (shown || token !== this.token) return;
      shown = true;
      layer.naturalW = video.videoWidth;
      layer.naturalH = video.videoHeight;
      this.present(layer, this.crossfadeSeconds(), EASING[a.crossfadeEasing] || 'ease-in-out');
      this.report(null);
    };

    video.addEventListener('loadedmetadata', () => {
      if (token !== this.token) return;
      layer.naturalW = video.videoWidth;
      layer.naturalH = video.videoHeight;
      const start = this.assignment?.videoFrameTime;
      if (start != null && Number.isFinite(video.duration)) {
        video.currentTime = clamp(start, 0, 1) * Math.max(0, video.duration - 0.05);
      }
      this.applyVideoSettings();
      this.applyPlayState();
      this.syncNow();
    });
    // First decodable frame: safe to reveal (also covers the frozen-frame case).
    video.addEventListener('loadeddata', show);
    video.addEventListener('seeked', () => {
      if (!shown && video.readyState >= 2) show();
      this.onReverseSeeked();
    });
    video.addEventListener('ended', () => this.onVideoEnded(token));
    video.addEventListener('playing', () => {
      this.cancel(this.stallTimer);
      this.stallTimer = 0;
      if (token === this.token) this.report(null);
    });
    const stalled = () => {
      if (token !== this.token || this.paused || this.isStatic() || this.stallTimer) return;
      this.stallTimer = this.later(() => {
        this.stallTimer = 0;
        if (token === this.token && !this.paused && video.readyState < 3) {
          this.report('This wallpaper is stuttering. Try a smaller or lower-resolution video.');
        }
      }, STALL_REPORT_MS);
    };
    video.addEventListener('waiting', stalled);
    video.addEventListener('stalled', stalled);
    video.addEventListener('error', () => {
      if (token !== this.token) return;
      const code = video.error?.code;
      const text =
        code === 4
          ? 'This video format or codec is not supported on this PC.'
          : code === 2
            ? 'The video file could not be read. It may have moved or the drive is offline.'
            : 'This video could not be played.';
      if (shown) this.report(text);
      else this.failLoad(layer, text);
    });

    video.src = fileUrl(a.filePath);

    // Loop fade and bounce need to watch the playhead; one light poll covers both
    // and only does work while a video is actually advancing.
    const poll = setInterval(() => {
      if (token !== this.token) return clearInterval(poll);
      this.pollVideo();
    }, LOOP_POLL_MS);
    this.timers.add(poll);

    const syncCheck = setInterval(() => {
      if (token !== this.token) return clearInterval(syncCheck);
      this.syncNow();
    }, SYNC_CHECK_MS);
    this.timers.add(syncCheck);
  }

  /// Settings that live on the video element. Safe to call at any time.
  applyVideoSettings() {
    const video = this.video();
    const a = this.assignment;
    if (!video || !a) return;
    video.loop = a.loopMode === 'loop' && !this.isStatic();
    // Chromium has no reverse playback; bounce reverses by seeking (see stepReverse).
    video.playbackRate = this.speed();
    video.defaultPlaybackRate = this.speed();
    this.applyAudio();
  }

  applyAudio() {
    const video = this.video();
    if (!video) return;
    const volume = this.preview ? 0 : clamp(this.assignment?.audioVolume ?? 0, 0, 1);
    video.volume = volume;
    video.muted = volume <= 0.001;
  }

  /// Called when the assignment changed but the media did not.
  applySettings(previous) {
    const a = this.assignment;
    if (this.isSlideshow()) {
      const kenBurnsChanged = previous?.slideshowKenBurnsEnabled !== a.slideshowKenBurnsEnabled;
      const timingChanged =
        previous?.slideshowInterval !== a.slideshowInterval ||
        previous?.slideshowTransition !== a.slideshowTransition;
      if (kenBurnsChanged || timingChanged) this.showSlide(this.slideIndex, true);
      return;
    }
    const video = this.video();
    if (video) {
      const frameChanged =
        previous?.videoFrameTime !== a.videoFrameTime ||
        previous?.useStaticVideoFrame !== a.useStaticVideoFrame;
      const modeChanged = previous?.loopMode !== a.loopMode;
      if (modeChanged || frameChanged) {
        // Leaving "play once" after it finished, or leaving bounce mid-reverse.
        this.stopReverse();
        this.ended = false;
        this.fade.style.transition = 'opacity 0.3s ease';
        this.fade.style.opacity = '1';
        this.loopFadeArmed = true;
      }
      if (frameChanged && a.videoFrameTime != null && Number.isFinite(video.duration)) {
        video.currentTime = clamp(a.videoFrameTime, 0, 1) * Math.max(0, video.duration - 0.05);
      }
      if (previous && !previous.loopFadeEnabled !== !a.loopFadeEnabled) {
        this.fade.style.opacity = '1';
        this.loopFadeArmed = true;
      }
      this.applyVideoSettings();
      this.applyPlayState();
      if (previous?.playbackSpeed !== a.playbackSpeed) this.syncNow();
    }
    this.relayout();
  }

  /// The single place that decides whether media is moving.
  applyPlayState() {
    const layer = this.layer;
    if (!layer) return;

    if (this.isSlideshow()) {
      if (this.paused) this.pauseSlides();
      else this.resumeSlides();
      return;
    }
    if (layer.kind === 'animatedImage') {
      if (this.paused) this.freezeGif(layer);
      else this.thawGif(layer);
      return;
    }
    const video = this.video();
    if (!video) return;
    const shouldPlay = !this.paused && !this.isStatic() && !this.ended;
    if (!shouldPlay) {
      video.pause();
      return;
    }
    if (this.reverse) return; // the reverse stepper drives the playhead
    if (video.paused) {
      video.playbackRate = this.speed();
      const attempt = video.play();
      if (attempt) {
        attempt.catch((err) => {
          // Autoplay with sound can be refused; fall back to muted rather than a black screen.
          if (err?.name === 'NotAllowedError' && !video.muted) {
            video.muted = true;
            video.play().catch(() => {});
          }
        });
      }
    }
  }

  onVideoEnded(token) {
    if (token !== this.token) return;
    const a = this.assignment;
    const video = this.video();
    if (!a || !video || this.isStatic()) return;
    if (a.loopMode === 'once') {
      // Fade to black and stay there.
      this.ended = true;
      this.fade.style.transition = 'opacity 0.6s ease-in-out';
      this.fade.style.opacity = '0';
    } else if (a.loopMode === 'bounce') {
      this.startReverse();
    }
  }

  // Bounce: play the video backwards by seeking. Each seek is issued only after the
  // previous one landed, so a heavy file slows down gracefully instead of queueing.
  startReverse() {
    const video = this.video();
    if (!video || !Number.isFinite(video.duration)) return;
    this.reverse = { startedAt: performance.now(), from: video.duration, seeking: false };
    video.pause();
    this.stepReverse();
  }

  stopReverse() {
    this.reverse = null;
  }

  stepReverse() {
    const r = this.reverse;
    const video = this.video();
    if (!r || !video) return;
    if (this.paused) {
      // Hold position; restart the clock from here on resume.
      r.from = video.currentTime;
      r.startedAt = performance.now();
      return;
    }
    const elapsed = (performance.now() - r.startedAt) / 1000;
    const target = r.from - elapsed * this.speed();
    if (target <= 0.05) {
      this.reverse = null;
      video.currentTime = 0;
      this.applyPlayState();
      return;
    }
    r.seeking = true;
    video.currentTime = target;
  }

  onReverseSeeked() {
    if (!this.reverse) return;
    this.reverse.seeking = false;
    requestAnimationFrame(() => this.stepReverse());
  }

  pollVideo() {
    const video = this.video();
    const a = this.assignment;
    if (!video || !a) return;
    if (this.reverse) {
      // Recover if a seek never reported back, and restart after a pause.
      if (!this.reverse.seeking || this.paused) this.stepReverse();
      return;
    }
    if (this.paused || video.paused) return;

    const fadeOn = a.loopFadeEnabled && a.loopMode === 'loop' && !this.isStatic();
    if (!fadeOn || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const half = Math.min((a.loopFadeDuration ?? 1.5) / 2, 0.45 * video.duration);
    if (half < 0.01) return;
    // Use the rate the element is really playing at, so the fade lands on the loop point.
    const wall = half / Math.max(0.25, video.playbackRate || 1);
    const easing = EASING[a.loopFadeEasing] || 'ease-in-out';
    const t = video.currentTime;
    if (this.loopFadeArmed && t >= video.duration - half) {
      this.loopFadeArmed = false;
      this.fade.style.transition = `opacity ${wall}s ${easing}`;
      this.fade.style.opacity = '0';
    } else if (!this.loopFadeArmed && t < half) {
      // Wrapped around: fade back in and re-arm.
      this.loopFadeArmed = true;
      this.fade.style.transition = `opacity ${wall}s ${easing}`;
      this.fade.style.opacity = '1';
    }
  }

  /// Keeps looping videos on different displays in step by deriving the playhead
  /// from a shared wall clock. Never touches paused, frozen or non-looping media.
  syncNow() {
    if (this.preview || !this.sync || this.paused || this.reverse) return;
    const video = this.video();
    const a = this.assignment;
    if (!video || !a || this.isStatic() || a.loopMode !== 'loop') return;
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration < 0.5 || video.seeking) return;
    const elapsed = (Date.now() - this.syncEpochMs) / 1000;
    if (elapsed < 0) return;
    const target = (elapsed * this.speed()) % duration;
    let drift = Math.abs(video.currentTime - target);
    drift = Math.min(drift, duration - drift); // circular distance
    if (drift > SYNC_TOLERANCE_S) video.currentTime = target;
  }

  // ---- slideshow -----------------------------------------------------------

  slideInterval() {
    return Math.max(2, this.assignment?.slideshowInterval ?? 10);
  }

  slideFadeSeconds() {
    if (this.assignment?.slideshowTransition === 'cut') return 0;
    return Math.min(1.5, 0.3 * this.slideInterval());
  }

  /// Shows slide `index`. Tries the following items if one fails to load, and
  /// reports a problem only if none can be shown.
  showSlide(index, immediate, attempts = 0) {
    const a = this.assignment;
    const items = a?.slideshowItems || [];
    const token = this.token;
    this.cancel(this.slideTimer);
    this.slideTimer = 0;
    if (!items.length) return;
    if (attempts >= items.length) {
      this.report('None of the slideshow images could be loaded.');
      return;
    }
    index = ((index % items.length) + items.length) % items.length;
    const path = items[index];
    const img = new Image();
    img.decoding = 'async';
    img.draggable = false;
    img.src = fileUrl(path);
    img
      .decode()
      .then(() => {
        if (token !== this.token) return;
        this.slideIndex = index;
        const layer = new Layer('slide', path);
        layer.media = img;
        layer.naturalW = img.naturalWidth;
        layer.naturalH = img.naturalHeight;
        layer.frame.appendChild(img);
        this.fade.appendChild(layer.el);
        const fade = immediate && !this.layer ? 0.35 : this.slideFadeSeconds();
        this.present(layer, fade);
        this.startKenBurns(layer, index, fade);
        this.report(null);
        if (this.paused) {
          layer.animation?.pause();
          this.slideRemaining = this.slideInterval() * 1000;
        } else {
          this.scheduleNextSlide(this.slideInterval() * 1000);
        }
      })
      .catch(() => {
        if (token !== this.token) return;
        this.showSlide(index + 1, immediate, attempts + 1);
      });
  }

  scheduleNextSlide(ms) {
    this.cancel(this.slideTimer);
    const items = this.assignment?.slideshowItems || [];
    // A single image just keeps its slow motion; there is nothing to advance to.
    if (items.length < 2) {
      this.slideTimer = 0;
      return;
    }
    this.slideDueAt = performance.now() + ms;
    this.slideTimer = this.later(() => {
      this.slideTimer = 0;
      this.showSlide(this.slideIndex + 1, false);
    }, ms);
  }

  startKenBurns(layer, index, fadeSeconds) {
    if (!this.assignment?.slideshowKenBurnsEnabled) return;
    const move = KEN_BURNS[index % KEN_BURNS.length];
    const frame = (k) => `translate(${k.x * 100}%, ${k.y * 100}%) scale(${k.s})`;
    const single = (this.assignment.slideshowItems || []).length < 2;
    layer.animation = layer.frame.animate(
      [{ transform: frame(move.from) }, { transform: frame(move.to) }],
      {
        // Keep moving through the next crossfade so the slide never sits still on screen.
        duration: (this.slideInterval() + fadeSeconds + 1.5) * 1000,
        easing: 'ease-in-out',
        fill: 'both',
        iterations: single ? Infinity : 1,
        direction: single ? 'alternate' : 'normal',
      },
    );
  }

  pauseSlides() {
    if (this.slideTimer) {
      this.slideRemaining = Math.max(100, this.slideDueAt - performance.now());
      this.cancel(this.slideTimer);
      this.slideTimer = 0;
    }
    this.layer?.animation?.pause();
  }

  resumeSlides() {
    const anim = this.layer?.animation;
    if (anim && anim.playState === 'paused') anim.play();
    if (!this.slideTimer && this.layer) {
      this.scheduleNextSlide(this.slideRemaining || this.slideInterval() * 1000);
      this.slideRemaining = 0;
    }
  }
}
