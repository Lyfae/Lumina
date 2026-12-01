# Lumina for Windows

The Windows build of Lumina Studio: video, GIF, image and slideshow wallpapers on every
display, behind your desktop icons, with ambient music and playback that pauses itself
when nobody can see it.

The macOS app in `Sources/Lumina` is untouched. This folder is a separate code base
that follows the same product design and data model.

## Requirements

- Windows 11. Developed and tested only on Windows 11 build 26300 (two displays,
  100% and 150% scaling). The code has a path for the older desktop layout used by
  Windows 10 and Windows 11 before 24H2, but that path has not been run.
- WebView2 runtime (preinstalled on Windows 11)
- To build: Rust 1.87+ with the MSVC toolchain. No Node, no .NET.

## Build and run

```powershell
cd windows
cargo run            # debug build
cargo build --release
```

The release executable is `target\release\Lumina.exe`. It is self-contained (the UI is
embedded) and can be copied anywhere.

To produce an installer, use the Tauri CLI: `cargo install tauri-cli --version "^2"`,
then `cargo tauri build`. That writes an NSIS installer under `target\release\bundle`.

Lumina lives in the notification area (system tray). Left-click the icon for Studio;
right-click for Music Widget, Pause Wallpapers and Quit.

## How it works

| Piece | Where | What it does |
|---|---|---|
| Desktop layer | `src/desktop.rs` | Finds Explorer's `WorkerW` window and parents one borderless surface per display into it, so wallpapers sit behind icons and app windows. Handles both the Windows 11 24H2+ layout and the older one. |
| Surfaces | `src/core.rs` | Creates, moves and destroys surfaces to match assignments and monitors. Recreates a surface that disappears (tested by closing one from outside; a real Explorer restart has not been tested). A display with no wallpaper has no surface and costs nothing. |
| System watcher | `src/system.rs` | One hidden window that receives lock, display-power, sleep/resume, display-change and shell-restart notifications, and samples once a second which displays are covered by a maximized or fullscreen app. |
| Playback policy | `src/policy.rs` | Pure function: settings + system state -> play or pause, per display, with a reason shown in Studio. |
| Storage | `src/store.rs`, `src/model.rs` | One JSON file, written atomically with a backup. Tolerant load, record by record. |
| Commands | `src/commands.rs` | The only calls the UI can make. Every one validates its input. |
| Renderer | `ui/js/renderer.js` | Draws a wallpaper with `<video>`/`<img>` and CSS. The same class draws the desktop surface and the Studio preview. |
| Studio | `ui/js/studio.js`, `dialogs.js`, `music.js` | Library, display picker, preview, crop, adjustments, slideshow builder, settings. |
| Music | `ui/js/widget.js` | The floating widget is also the audio player; Studio's music bar is its remote control. |

Data lives in `%APPDATA%\com.lyfae.lumina\state.json`; the thumbnail cache is in
`%LOCALAPPDATA%\com.lyfae.lumina\thumbs`.

## Differences from the macOS app

Deliberate:

- **Preview first, for real.** Clicking a library item stages it in the preview.
  Nothing reaches the desktop until Apply (or a double-click). On macOS a click applies
  immediately.
- **Pause when covered.** Windows has no "fullscreen space", so Lumina pauses a display
  when a maximized or fullscreen window covers it. Configurable: never, fullscreen
  only, or maximized and fullscreen.
- **Crop behaves the same for video and images**, and Fit/Stretch still work with a
  crop. Slideshows get brightness, opacity and colour adjustments too.
- **Start position and "Freeze on this frame"** are ordinary staged adjustments in the
  Adjust column instead of immediate actions inside crop mode.
- **Updates are never downloaded or run by the app.** The check reads the latest
  version number from GitHub and offers to open the release page.
- **No allowed-folders list.** That exists for the macOS sandbox. Here the UI can only
  load files you added through the picker or by dropping them on the window.
- **A real waveform** in the music widget, decoded from the track.

Not available yet:

- **Formats.** Playback uses WebView2's decoders. Tested: H.264 MP4 and VP9 WebM.
  MOV, M4V and MKV are accepted but only play when the codec inside is one WebView2
  supports; if not, Studio shows a message on that display. AVI, WMV, FLV, MPEG-TS,
  HEIC and TIFF are refused at import.
- **GIF speed.** GIFs play at their own speed.
- **Bounce** works by seeking backwards, which costs more CPU than on macOS and can be
  choppy with long-GOP videos.
- **Thermal throttling and performance profiles** (no public thermal state on Windows).
- **Low-power variant files** (`name-low.mp4`), the hidden video compressor, music
  favourites, artwork/metadata, and "show widget when Studio is minimized".

## Not yet tested

These paths are implemented but were not exercised: a real Explorer restart, the
pre-24H2 desktop layout, display connect/disconnect and resolution changes, lock,
display-off, battery saver, sleep/resume, the tray menu, real drag-and-drop onto
Studio, and the Launch at sign-in registry write. Desktop icons were hidden on the
test machine, so "behind the icons" was verified by capturing the desktop layer, not
by seeing icons on top.

## Design

Studio was audited and refined with [Impeccable](https://impeccable.style) (installed
in `.claude/skills/impeccable`). Its rendered-page detector went from 16 findings to 2
whole-page heuristics. What changed:

- The preview leads: side columns flex with the window, giving the preview about 40%
  more width at the default size.
- Adjust is one continuous inspector with a real type scale (20/17/15/13/12) and a
  spacing rhythm (4 inside a field, 16 between fields, 24 around section breaks).
- One primary action. When there is nothing to apply the slot says so instead of
  showing a disabled button.
- Text on filled accent controls reaches 4.5:1 for every accent colour (checked in
  `checks/logic.mjs`). No text under 11px; body text is 12px or more.
- Dialogs hold keyboard focus and return it; the crop rectangle can be moved and
  resized from the keyboard; library cards no longer nest one button in another.

To re-run: start a debug build, then
`.claude/skills/impeccable/scripts/impeccable detect --cdp 9223 --target studio.html --json`.

## Checks

```powershell
cargo test                     # storage, model, policy (14 tests)
node checks/logic.mjs          # crop maths, layout, version compare, accent contrast (10 checks)
```

End-to-end, against a running debug build with a throwaway profile:

```powershell
python checks/make_media.py C:\temp\lumina-media      # needs opencv-python, pillow
$env:LUMINA_DATA_DIR = 'C:\temp\lumina-profile'; cargo run
node checks/e2e.mjs C:\temp\lumina-media              # 31 checks, in another terminal
# $env:LUMINA_TEST_DISPLAYS = '2' keeps the test wallpapers on display 2 only
```

Debug builds open a local DevTools port (127.0.0.1:9223) for these checks. Release
builds do not.

## Security notes

- The UI is bundled and loaded from the app itself. The content security policy allows
  no inline script or style and no remote content; the only network destination is
  `api.github.com` for the update check.
- No shell, file-system or HTTP plugin is exposed to the UI. It can call the commands
  in `src/commands.rs` and nothing else.
- Local files are served to the UI one file at a time, only after you picked or
  dropped them. Paths in commands are checked against that list.
- Launch at sign-in uses the per-user `Run` registry key. No admin rights, no service.
