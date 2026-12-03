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
| Surfaces | `src/core.rs` | Creates, moves and destroys surfaces to match assignments and monitors. Recreates a surface that disappears (tested by closing one from outside and by restarting Explorer: the wallpaper was back and playing within about two seconds). A display with no wallpaper has no surface and costs nothing. |
| System watcher | `src/system.rs` | One hidden window that receives lock, display-power, sleep/resume, display-change and shell-restart notifications, and samples once a second which displays are covered by a maximized or fullscreen app. |
| Playback policy | `src/policy.rs` | Pure function: settings + system state -> play or pause, per display, with a reason shown in Studio. |
| Storage | `src/store.rs`, `src/model.rs` | One JSON file, written atomically with a backup. Tolerant load, record by record. |
| Commands | `src/commands.rs` | The only calls the UI can make. Every one validates its input. |
| Renderer | `ui/js/renderer.js` | Draws a wallpaper with `<video>`/`<img>` and CSS. The same class draws the desktop surface and the Studio preview. |
| Studio | `ui/js/studio.js`, `dialogs.js`, `music.js` | The gallery wall of displays, Library tray, live preview, crop, Adjust sheet, slideshow builder, settings. |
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

## What has been tested, and what has not

Tested on the one development machine (Windows 11 build 26300, two displays):

- Everything in the Checks section below.
- A release build started with no Studio window restores a kept wallpaper and plays it.
- A display pauses while a maximized window covers it.
- Restarting Explorer: the wallpaper surface was rebuilt and playing within about two
  seconds.
- Launch at sign-in writes and removes its registry entry. An actual sign-in was not
  performed.

Implemented but not exercised: the pre-24H2 desktop layout, display connect/disconnect
and resolution changes, lock, display-off, battery saver, sleep/resume, the tray menu,
and real drag-and-drop onto Studio. Resuming after the covering window is restored was
not observed on the desktop. Desktop icons
were hidden on the test machine, so "behind the icons" was verified by capturing the
desktop layer, not by seeing icons on top. No installer has been built or run.

## Design

Studio's look is "The Hang": the window is a gallery wall. Each display hangs on it as
a framed work at its true relative size and arrangement, with its label lettered on
the wall underneath, saying what is on view and whether it is playing. The direction was chosen by the
owner from a set of sketched options produced with [Impeccable](https://impeccable.style)
(installed in `.claude/skills/impeccable`); the design system is recorded in
`DESIGN.md` and the product brief in `PRODUCT.md` at the repository root.

- **The wall leads.** No permanent side panels. The selected display's frame holds the
  live preview; under its label sit Apply to Wallpaper, Adjust, Crop and More.
- **Library** is a tray of edge-to-edge thumbnails along the bottom that expands to a
  full grid. **Adjust** is a sheet from the right, closed until asked for. **Music** is
  a popover in the header. While any of these is open the wall shows only the selected
  display, large, and the others shrink to small buttons.
- **Colour** does jobs: the deep green wall, near-black frames, and the accent as the
  picture light (selection ring and primary action). Text on accent-filled controls,
  and the accent used as text or as a line on light surfaces, reach 4.5:1 for all nine
  accents (checked in `checks/logic.mjs`).
- **Labels state the truth in place:** Staged, On view, or Paused with the reason.
- Dialogs hold keyboard focus and return it; the crop rectangle can be moved and
  resized from the keyboard; no button nests inside another.

To re-run Impeccable's rendered-page detector: start a debug build, then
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
node checks/ui-flows.mjs                              # 39 checks driven through the UI itself (same running build)
# $env:LUMINA_TEST_DISPLAYS = '2' keeps the test wallpapers on display 2 only
```

Debug builds open a local DevTools port (127.0.0.1:9223) for these checks. Release
builds do not. In a debug build, `LUMINA_STUDIO_POS="x,y"` places the Studio window
(physical pixels). In any build, `LUMINA_TRACE=1` prints commands, surface changes and
system events to stderr.

## Security notes

- The UI is bundled and loaded from the app itself. The content security policy allows
  no inline script or style and no remote content; the only network destination is
  `api.github.com` for the update check.
- No shell, file-system or HTTP plugin is exposed to the UI. It can call the commands
  in `src/commands.rs` and nothing else.
- Local files are served to the UI one file at a time, only after you picked or
  dropped them. Paths in commands are checked against that list.
- Launch at sign-in uses the per-user `Run` registry key. No admin rights, no service.
