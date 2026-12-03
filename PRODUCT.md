# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Desk enthusiasts: people with one or more monitors who curate how their desktop looks. They open Lumina Studio in short sessions at their own desk to choose, frame and tune a wallpaper for each display, then close it and leave the wallpaper running for days. (Confirmed by the owner.)

## Product Purpose

Lumina turns each display into its own live canvas: a video, GIF, still image or photo slideshow playing behind the desktop icons, with optional ambient music. Studio is where a wallpaper is picked, previewed, adjusted and applied. Success is a desktop that looks the way the user wants with a few minutes of effort, and playback that costs nothing when nobody can see it.

## Positioning

Free, local, no account, no store. Every display is configured independently, and nothing reaches the desktop until the user applies it: what the preview shows is what the desktop gets, because one renderer draws both.

## Operating Context

- Lives in the menu bar (macOS) or notification area (Windows); Studio is opened on demand.
- The user's own files: videos, GIFs, images, audio tracks on local or external drives.
- Typical desks have two or more displays with different sizes, orientations and scaling.
- Studio sits on top of the very desktop it is changing; the result is judged by looking past the window at the wallpaper.

## Capabilities and Constraints

- Per-display wallpapers: video, animated GIF, still image, photo slideshow (fade or cut, optional Ken Burns motion).
- Staged adjustments, applied on demand: scaling (Fit, Fill, Stretch), crop locked to the display's shape, brightness, opacity, saturation, hue, grayscale; for video also speed, loop mode (Loop, Play Once, Bounce), fade at loop point, start position, freeze on a frame, volume.
- Keep on startup (pin), Clear, Revert, Reset Adjustments.
- Library with search, type filters and favourites; add by picker or drag and drop.
- Ambient music: queue, shuffle, repeat, floating widget with waveform scrubber.
- Automatic pausing: covered by a maximized or fullscreen app, lock, display off, battery saver, on battery, remote session; plus a manual Pause all.
- Settings: theme (system, light, dark), accent colour, interface size, launch at sign-in, sync playback, update check.
- Every current capability must stay reachable after any redesign. (Confirmed by the owner.)
- The Windows UI is HTML, CSS and plain JavaScript modules inside WebView2 with a strict content security policy: no inline script or style, no remote assets, so fonts and images must ship with the app.

## Brand Commitments

- Name: Lumina; the app surface is Lumina Studio.
- The existing app icon stays.
- The nine accent colour choices stay: Gray, Ocean, Aurora, Blossom, Ember, Sunset, Gold, Forest, Teal.
- The Windows build should read as the same product as the macOS app: same feature names and the same pick, preview, adjust, apply flow. Layout and visual style are open. (The owner chose both "Mac app parity" and "nothing is sacred"; recorded here as: vocabulary and flow are kept, structure and look are not.)

## Evidence on Hand

- A working Windows build with the full feature set (`windows/`), driven by end-to-end checks.
- The macOS source and its design tokens (`Sources/Lumina/Views/LuminaDesignSystem.swift`).
- App icon: `Sources/Lumina/Resources/Icons/LuminaAppIcon.png`.
- No real user wallpapers ship with the repo. Screenshots and demonstrations must use synthetic media and say so.
- No testimonials, user counts or benchmarks exist; none may be invented.

## Product Principles

1. The wallpaper is the subject. The interface exists to frame it and should give way to it.
2. Preview first: nothing changes on the desktop until the user says so.
3. Every display is its own canvas, chosen and tuned independently.
4. A wallpaper nobody can see should cost nothing.
5. Local and private: the user's files stay on the user's machine.

## Owner's critique of the first Windows UI

Recorded as product input for the redesign: it looks generic, the three-column structure with a music bar is wrong, too much is visible at once, and the wallpapers do not lead.
