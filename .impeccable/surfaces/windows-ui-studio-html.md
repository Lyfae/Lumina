---
version: 1
slug: "windows-ui-studio-html"
primary_target: "windows/ui/studio.html"
related_targets: []
---

# Lumina Studio (Windows) — surface brief

Scope: `windows/ui/studio.html`, the Studio window. Visitor mode: Operate.

Audience and job: a desk enthusiast, at their own desk in the evening, choosing and tuning a wallpaper for each display in a short session. Task path: choose a display, stage a wallpaper from the Library, adjust if wanted, Apply to Wallpaper.

Constraints: every existing capability stays reachable; feature names and the pick, preview, adjust, apply flow match the macOS app; the app icon and nine accent colours stay; no remote assets (strict CSP), so type is the system stack.

Owner's critique of the previous UI: generic, wrong structure (three columns plus music bar), too busy, wallpapers do not lead.

## Direction contract

THESIS: The Hang. Your displays hang on a gallery wall at their true relative size and arrangement, each with a wall label saying what is on view. Refuses the category default of a thumbnail grid beside a permanent properties panel.

OWN-WORLD: A painted gallery wall, deep green (#16302C, lit to #1E423C near the works), near-black frames (#0A1513) with a soft drop shadow, and wall labels set as lettering straight on the wall, with no card behind them (the owner asked for the bone label cards to go after seeing the first build). The user's accent colour is the picture light: selection ring and primary action only. Small radii, no cards on the wall, no decoration that is not a frame or its lettering. System UI type; tabular figures on labels.

STORY: The visitor sees their own desk as a wall of framed works, understands at once what each display is showing and whether it is playing, clicks a frame, picks a wallpaper from the Library tray, sees it staged in the frame, and applies it.

FIRST VIEWPORT: Slim header (name left; music, Pause all, About, Settings right). The wall fills the window: one frame per display, scaled together, selected frame ringed in the accent and showing the live preview. Under each frame its label as wall lettering: title, display line, media line, state line; under the selected label sit Apply to Wallpaper, Adjust, Crop and More as quiet buttons, only Apply in the accent. Along the bottom a dark Library tray of edge-to-edge thumbnails with search and filters; it expands upward to a full grid. Adjust is a sheet from the right, closed by default.

FORM: Gallery hang and wall labels; position 1 on the ordered grounded list (shown as the pick, chosen by the owner). seed:f9152f4c721b555d

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature move: the wall elevation at true relative scale with wall labels whose state line changes in place (On view, Paused with the reason, Staged).

Unresolved: none.
