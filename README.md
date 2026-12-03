<p align="center">
  <img src="Sources/Lumina/Resources/Icons/LuminaAppIcon.png" width="160" height="160" alt="Lumina Studio">
</p>

<h1 align="center">Lumina Studio</h1>

<p align="center">
  <strong>Live wallpapers for Mac and Windows — every display, your way.</strong>
</p>

<p align="center">
  <a href="https://github.com/Lyfae/Lumina/releases/latest"><img src="https://img.shields.io/github/v/release/Lyfae/Lumina?color=3b82f6&label=Download" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/macOS-15%2B-1e293b" alt="macOS 15+">
  <img src="https://img.shields.io/badge/Windows-11-1e293b" alt="Windows 11">
  <img src="https://img.shields.io/badge/license-MIT-22c55e" alt="MIT License">
</p>

<p align="center">
  <a href="https://github.com/Lyfae/Lumina/releases/latest"><strong>Download for Mac →</strong></a>
  &nbsp;·&nbsp;
  <a href="windows/README.md"><strong>Build for Windows →</strong></a>
</p>

---

Lumina lives in your menu bar (Mac) or notification area (Windows) and turns each display into its own canvas. Drop in a video, GIF, or photo slideshow, preview it live, then apply when it looks right — with ambient music and battery-smart playback that knows when to pause.

No subscription. No account. Just your wallpapers.

---

## Install

### Mac

1. Download **[Lumina from Releases](https://github.com/Lyfae/Lumina/releases/latest)** (`Lumina-x.y.z.dmg`)
2. Open the DMG and drag **Lumina** into **Applications**
3. Open Lumina — you’ll see it in the menu bar (no Dock icon)

**First launch tip:** if macOS blocks the app, right-click **Lumina** → **Open**, or allow it under **System Settings → Privacy & Security**.

### Windows

There is no Windows download yet; it is built from source. You need Windows 11 and [Rust](https://rustup.rs) 1.87 or later with the MSVC toolchain.

```powershell
git clone https://github.com/Lyfae/Lumina.git
cd Lumina\windows
cargo build --release
```

Run `target\release\Lumina.exe`. Lumina appears in the notification area; click its icon to open Studio. Details, limits and what has been tested are in the [Windows README](windows/README.md).

---

## Get started

1. Click the Lumina icon in the menu bar (Mac) or notification area (Windows) to open **Lumina Studio**
2. Pick a display
3. Add a video, GIF, or image to your library
4. Click a thumbnail to preview it
5. Adjust crop, brightness, speed, and effects
6. Click **Apply to Wallpaper**. On Windows this step is required: a thumbnail click only stages the preview, and nothing reaches the desktop until you Apply.

**Handy extras**

- **Keep on startup** — restore that wallpaper after reboot  
- **Music Widget** — floating mini-player with a scrubbable waveform  
- On Mac: `⌘M` opens Studio, `⌘⇧M` opens the Music Widget, and minimizing Studio can show the widget automatically (toggle in Settings)  

---

## What you can do

**Wallpapers**
- Video, animated GIF, and still images on every monitor
- Independent crop, speed, volume, and effects per display
- Preview first, then apply — nothing goes live until you say so

**Editing**
- Brightness, color, opacity, and crop with a live preview
- Slideshows with fade or cut, plus optional Ken Burns motion

**Music**
- Ambient tracks in the background while you work

**Power-aware**
- Mac: pauses on Low Power Mode, under thermal pressure, or in a fullscreen app, and warns you if a wallpaper is too heavy for smooth playback
- Windows: pauses a display that is covered by a maximized or fullscreen app, and when the PC is locked, the display is off, or battery saver is on

---

## Mac and Windows

The two apps are separate code bases that share one product design: the same feature names and the same pick, preview, adjust, apply flow. The Mac app is native Swift (`Sources/Lumina`). The Windows app is Rust with a WebView2 interface ([`windows/`](windows/README.md)); its Studio is laid out as a gallery wall, with each display hung as a framed work at its true relative size.

A few things differ on Windows today: clicking a library item only stages it in the preview (nothing reaches the desktop until Apply), video formats are limited to what WebView2 can decode (H.264 MP4 and VP9 WebM are tested), and there is no installer or signed release yet. The full list is in the [Windows README](windows/README.md#differences-from-the-macos-app).

---

## Requirements

- **Mac:** macOS 15 Sequoia or later; Apple Silicon recommended for the current release builds  
- **Windows:** Windows 11 (developed and tested on one Windows 11 machine with two displays; Windows 10 is untested)  

---

## Questions & changes

Want help or an idea considered? Reach out to me ([@Lyfae](https://github.com/Lyfae)).

Prefer to change the code yourself? Fork the repo and open a pull request.

Release notes are on the [Releases](https://github.com/Lyfae/Lumina/releases) page and in **Settings → Version & Status** inside the app.

---

## License

[MIT](LICENSE) — free to use and share.
