---
name: Lumina Studio
description: Your displays, hung on a gallery wall at true relative size, each with a wall label saying what is on view.
colors:
  # The accent. Gold is the default of nine fixed, user-selectable hues.
  primary: "#f2cc2e"
  primary-ink: "#0b0b0f"
  primary-daylight: "#615212"
  accent-gray: "#8c8c8c"
  accent-ocean: "#2e87f2"
  accent-aurora: "#9959f2"
  accent-blossom: "#f24d99"
  accent-ember: "#e63838"
  accent-sunset: "#f28c2e"
  accent-gold: "#f2cc2e"
  accent-forest: "#38c761"
  accent-teal: "#33b3b8"
  # The wall and its chrome, at night (base) and by daylight (-light).
  wall: "#16302c"
  wall-lit: "#1e423c"
  tray: "#0c1b19"
  chrome: "#10241f"
  raised: "#22463f"
  text: "#f2eee6"
  text-2: "#b9c7c2"
  text-3: "#9fb1ab"
  border: "rgba(242, 238, 230, 0.16)"
  border-strong: "rgba(242, 238, 230, 0.3)"
  fill: "rgba(242, 238, 230, 0.08)"
  fill-hover: "rgba(242, 238, 230, 0.15)"
  ok: "#7bd3a8"
  warn: "#f0b45a"
  danger: "#ff8f85"
  pin: "#f2cc2e"
  wall-light: "#dde4de"
  wall-lit-light: "#ebefea"
  tray-light: "#c5cfc8"
  chrome-light: "#f3f5f1"
  raised-light: "#ffffff"
  text-light: "#16211f"
  text-2-light: "#46544f"
  text-3-light: "#465350"
  border-light: "rgba(22, 33, 31, 0.16)"
  border-strong-light: "rgba(22, 33, 31, 0.32)"
  fill-light: "rgba(22, 33, 31, 0.06)"
  fill-hover-light: "rgba(22, 33, 31, 0.11)"
  ok-light: "#17694f"
  warn-light: "#8f4310"
  danger-light: "#b3261e"
  pin-light: "#7a5b00"
  # Frames: near-black in both themes.
  frame: "#0a1513"
  frame-fill: "#0f211e"
  frame-ink: "#9fb1ab"
  frame-light: "#17211f"
  frame-fill-light: "#26332f"
  frame-ink-light: "#b9c7c2"
typography:
  headline:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.005em"
  subtitle:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.35
  body:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.35
  control:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.35
  label:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
  caption:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.35
    fontFeature: "'tnum'"
  badge:
    fontFamily: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.35
  mono:
    fontFamily: "'Cascadia Mono', Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  hang: "2px"
  sm: "0.1875rem"
  md: "0.25rem"
  lg: "0.375rem"
  full: "50%"
spacing:
  s-1: "0.25rem"
  s-2: "0.5rem"
  s-3: "0.75rem"
  s-4: "1rem"
  s-5: "1.5rem"
  s-6: "2rem"
components:
  frame:
    backgroundColor: "{colors.frame-fill}"
    textColor: "{colors.frame-ink}"
    rounded: "{rounded.hang}"
  wall-label:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    typography: "{typography.title}"
    width: "max-content"
  button:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0.4rem 0.85rem"
    height: "1.75rem"
  button-hover:
    backgroundColor: "{colors.fill-hover}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0.4rem 0.85rem"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.text-2}"
    rounded: "{rounded.sm}"
    size: "2rem"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.text-2}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0.25rem 0.7rem"
  chip-selected:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
  segmented:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.text-2}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "2px"
  segmented-selected:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
  switch:
    backgroundColor: "{colors.fill-hover}"
    rounded: "1rem"
    width: "2.25rem"
    height: "1.25rem"
  switch-on:
    backgroundColor: "{colors.primary}"
  search-field:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "0.45rem 0.7rem"
  tray:
    backgroundColor: "{colors.tray}"
    textColor: "{colors.text}"
    padding: "0.75rem 1.5rem"
    height: "9.75rem"
  adjust-sheet:
    backgroundColor: "{colors.chrome}"
    textColor: "{colors.text}"
    padding: "1rem 1rem 1.5rem"
    width: "clamp(17.5rem, 25vw, 21rem)"
  banner:
    backgroundColor: "{colors.chrome}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "0.5rem 0.75rem"
  modal:
    backgroundColor: "{colors.chrome}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    width: "min(92vw, 30rem)"
  menu:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "0.3rem"
  live-badge:
    backgroundColor: "#f2eee6"
    textColor: "#16211f"
    typography: "{typography.badge}"
    rounded: "{rounded.hang}"
    padding: "0.05rem 0.35rem"
---

# Design System: Lumina Studio

## Overview

**Creative North Star: "The Hang"**

The Studio window is a painted gallery wall at night. Every display on the desk hangs on it as a framed work, at its true relative size and in its real arrangement, with a wall label underneath that says what is on view. The label is lettering set straight on the wall, like vinyl wall text in a gallery: no card and no box. The wallpaper is the subject; everything else is wall, frame or lettering. The user's accent colour is the picture light: it rings the work being hung and fills the one action that puts it on the desktop.

The window has four fixed regions and nothing else: a slim header (name left; Music, Pause all, About, Settings right), the wall, a dark Library tray along the bottom that expands upward into a grid, and an Adjust sheet that slides in from the right only when asked for. Density is low on the wall and tight inside controls. A display's actions sit under its own label, not in a separate toolbar.

The system runs inside a WebView2 desktop window under a strict content security policy: no remote assets, so type is the system UI stack and icons are inline SVG paths. Every size is in rem and the root font size is multiplied by the Interface Size setting (0.92, 1.0, 1.06 or 1.22), so the whole interface scales as one. A dark theme (the wall at night) and a light theme (the same wall by daylight) both ship.

**Key Characteristics:**
- Displays as framed works at one shared scale; a label under each.
- Labels are lettering on the wall, with no ground of their own.
- One user-chosen accent hue, plus a fixed pin gold for kept and favourite marks.
- Near-square corners; round shapes only for knobs, swatches and small marks.
- Flat chrome; shadow only under hung frames and transient overlays.
- State is always worded as well as coloured: "On view", "Paused by you", "Staged · not on the desktop yet".

## Colors

A deep green wall, near-black frames, warm off-white lettering, and a single accent that the user picks.

### Primary
- **Picture Light** (`primary`, default Gold): the accent. Nine fixed choices: Gray, Ocean, Aurora, Blossom, Ember, Sunset, Gold, Forest, Teal (`accent-*`). The raw hue is the picture light itself: the selection ring around the selected frame and the selected library thumbnail.
- **Picture Light Fill and Ink** (`primary` / `primary-ink` for Gold): filled accent controls (primary button, selected chip, selected segment, switch when on, tick, music art tile) use a derived fill with a derived text colour. Bright hues (Sunset, Gold, Forest, Teal) keep the pure hue with near-black ink; deep hues (Gray, Ocean, Aurora, Blossom, Ember) are darkened to 80% and take white ink.
- **Picture Light by Daylight** (`primary-daylight`, shown for Gold): the accent darkened in 5% steps until it reaches 4.5:1 on the daylight tray, the darkest light surface. In the light theme it is the accent for text and icons (the "Staged" state word, the current queue row, active icons) and for lines and fills on chrome (focus outlines, the filled part of a slider, selected tile and strip borders, the waveform, the caret, text selection). At night those same roles use the raw hue.

### Neutral
- **Gallery Green** (`wall`, `wall-lit`): the wall. A vertical wash that starts at `wall` under the header, peaks at `wall-lit` 30% of the way down, where the works hang, and returns to `wall` by 82%. The header sits on plain `wall`, so the two meet without a seam.
- **Tray Black-Green** (`tray`): the Library tray, the darkest surface in the dark theme.
- **Chrome Green** (`chrome`): the Adjust sheet, modals, banners, the music popover and the floating music widget.
- **Raised Green** (`raised`): menus and toasts.
- **Frame Black** (`frame`, `frame-fill`, `frame-ink`): the frame moulding, the empty opening inside it, and text shown inside an empty frame. Frames stay near-black in the light theme.
- **Wall Text** (`text`, `text-2`, `text-3`): primary, secondary and faint text on wall, tray and chrome. Wall labels are set in `text` with `text-2` detail lines.
- **Hairlines and Fills** (`border`, `border-strong`, `fill`, `fill-hover`): translucent off-white (dark theme) or translucent ink (light theme), so controls tint whatever surface they sit on.
- **State words** (`ok`, `warn`): "On view" and the "Up to date" tick take `ok`; "Paused" and a warning banner's icon and border take `warn`. Each has a darker daylight form.
- **Danger** (`danger`): destructive button and menu text, an error toast's border, error lines.
- **Pin Gold** (`pin`): the Keep on startup marker, on a wall label and on the pin card. A fixed gold, independent of the chosen accent, darkened by daylight (`pin-light`).

Media overlays are fixed colours in both themes, because they sit on the user's media and not on a themed surface: the type badge, thumbnail name scrim, preview note and crop mask are white on translucent black; the "On N" badge is dark ink on warm off-white; the favourite star is bright gold on a dark scrim.

### Named Rules
**The Picture Light Rule.** The accent is the only hue the user's choice puts on the chrome. It marks three things: what is selected, what is switched on, and the one primary action. Everything else is green, black or off-white, with one fixed exception: Pin Gold on the Keep on startup marker and the favourite star.

**The Derived Pair Rule.** Never put text on the raw accent, and never use the raw accent as text, line or fill on a daylight surface. Filled controls take the fill and ink pair; accent text takes the accent-text form and accent lines the accent-line form, which resolve to the daylight colour in the light theme; at night accent text resolves to the night form and accent lines to the raw hue. The raw hue is referenced only to define those forms and the ring. Fill, ink and the daylight form are computed in `windows/ui/js/ui.js` to reach 4.5:1 for every one of the nine hues, and `windows/checks/logic.mjs` fails the build if any falls short. At night the accent-text form is the hue lightened until it reaches 4.5:1 on the lit band of the wall (Gold needs no change; Ember and Aurora are lightened noticeably). The check covers the fill and ink pair, the daylight form on wall, chrome and tray, and the night form on wall, lit wall, chrome and tray.

**The Daylight Keyline Rule.** On the light wall the selection ring is separated from the frame by a ring of wall colour and backed by a 3px dark keyline, so a pale accent still reads. The keyline belongs to the frame ring alone; every other accent line switches to the darkened daylight form instead.

## Typography

**Display Font:** none. One family throughout.
**Body Font:** Segoe UI Variable Text (with Segoe UI, system-ui, sans-serif)
**Label/Mono Font:** Cascadia Mono (with Consolas, monospace), for the diagnostics status card only.

**Character:** The platform's own UI face, by constraint: the app ships no remote assets and the content security policy forbids fetching any. Hierarchy comes from a short ramp of six sizes and three weights (400, 600, 700), with a slight negative tracking on the two largest sizes.

### Hierarchy
- **Headline** (700, 1.25rem, 1.2, -0.01em): the product name: in the window header and in the About dialog.
- **Title** (700, 1.0625rem, 1.2, -0.005em): the title line of a wall label (the file name, or "Nothing on view"), the Library and Adjust headings, and modal headings.
- **Subtitle** (700, 0.9375rem): group headings inside the Adjust sheet and Settings, and empty-state titles.
- **Body** (400, 0.8125rem, 1.35): everything else at rest. The page default.
- **Control** (600, 0.8125rem): button text, field labels, toast text.
- **Label** (600, 0.75rem): chips, segmented options, the state line on a wall label (700), thumbnail names.
- **Caption** (400, 0.75rem, tabular figures): the display line and media line on a wall label, the library count, helper text.
- **Badge** (600, 0.6875rem): the media-type and "On N" badges on thumbnails. The floor; nothing is smaller.

### Named Rules
**The Tabular Figures Rule.** Any line that carries numbers which change or line up (resolutions, counts, times, slider read-outs) uses tabular figures.

**The Rem Rule.** Type and control sizes are written in rem so the Interface Size setting scales them together. Pixels are kept for fine details that should not scale: hairlines, the 2px ring and hang corner, the 3px selected border, 4px thumbnail gaps.

## Layout

The window is a column: header, optional banners, then a row holding the wall column (wall above tray) and, when open, the Adjust sheet.

- **Header:** one row, padding 0.75rem 1.5rem 0.5rem. Name left, then ghost buttons and icon buttons right.
- **Wall:** fills all remaining space. Frames are absolutely positioned by script. One scale factor fits the bounding box of all displays into the wall after reserving 2rem side padding, 1.25rem top and bottom, and the height of the tallest label per row; each frame is inset 0.75rem so neighbours have 1.5rem of wall between them. A frame is never smaller than 48 by 28 pixels.
- **Labels:** keep their own width (up to 18rem; the selected one up to 34rem), sit on one line 1.6rem below the lowest frame in their row, and are nudged sideways so they stay on the wall and 0.75rem clear of each other. When a single display is shown and the wall is too short to leave 9rem for the frame above its label, the label moves beside the frame so the frame keeps its size.
- **Focus mode:** while Adjust, Crop or the open Library is up, only the selected display stays on the wall; the others become small switch buttons at the wall's top left.
- **Tray:** 9.75rem tall, a 15rem side column (title, count, search, filter chips) and an edge-to-edge horizontal strip of 16:9 thumbnails with 4px gaps, led by a dashed Add tile. Open, it grows to max(17rem, 100vh - 32rem), the wall goes into focus mode, and the strip becomes a grid of minmax(11rem, 1fr) columns with names beneath.
- **Adjust sheet:** clamp(17.5rem, 25vw, 21rem) wide, groups separated by a hairline with 1.5rem padding above and below, 1rem between fields.
- **Narrow windows** (at or below 1100px, down to the 980px minimum): side padding drops from 1.5rem to 1rem, the tray side column to 13.5rem, the sheet to 17rem.

Spacing is a 4-unit scale (`s-1` to `s-6`): tight inside a control group, generous between groups.

### Named Rules
**The True Scale Rule.** Frames are sized and placed by the displays' real bounds, with one shared scale. Never equalise, reorder or grid them.

**The One Line of Labels Rule.** Labels in a row share a baseline under the lowest frame and never overlap a frame, the ring, or each other.

## Elevation & Depth

Chrome is flat. Depth comes from tone: tray darker than wall, the wall lit at the height of the works. Shadows are kept for two cases: things that hang, and things that are temporarily on top.

### Shadow Vocabulary
- **Hung frame** (`box-shadow: 0 1.4rem 2.2rem -1.1rem var(--frame-shadow)`): a soft drop below each frame, as if lit from above. `--frame-shadow` is rgba(0, 0, 0, 0.75) at night and rgba(22, 33, 31, 0.45) by daylight.
- **Overlay** (`box-shadow: 0 16px 44px rgba(0, 0, 0, 0.6)`; rgba(22, 33, 31, 0.22) by daylight): modal, menu, toast, music popover.
- **Knob** (`box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4)`): slider thumb and switch knob.
- **Scrim** (rgba(0, 0, 0, 0.55) with a 6px backdrop blur): behind a modal only.

### Named Rules
**The Hung, Not Floating Rule.** A surface at rest on the wall, tray or sheet has no shadow. Only a frame, a knob, or an overlay that will be dismissed may cast one.

## Shapes

Near-square. Things that hang or show media have a 2px corner (`hang`): frames, thumbnail badges, the Add tile, the status card. Controls use 0.1875rem (`sm`: buttons, icon buttons, segmented, list and menu rows, the music art tile) or 0.25rem (`md`: chips, search field, banners, menus, toasts, tiles, the pin card, the widget art tile). Modals use 0.375rem (`lg`). Library thumbnails and slideshow strip items are square-cornered and touch at 4px gaps.

Full rounds are reserved for small physical parts: the switch and its knob, the slider track and thumb, accent swatches, the tick, the spinner, and the play button in the music popover and widget.

The frame is a 0.5rem solid moulding around a clipped opening. The selection ring is a 2px accent outline offset 0.4rem from the frame; solid when the frame shows what is on the desktop, dashed when it shows something staged. Dashed lines otherwise mean "empty slot" (the Add tile, a boxed empty state). Borders are 1px hairlines.

## Components

### Frame (signature)
A display, hung. A near-black 0.5rem moulding with a 2px corner, the hung-frame shadow, and the wallpaper filling the opening. Unselected frames show a still of what is on that display, or stay empty. The selected frame carries the picture-light ring and the live preview, which is one persistent element laid over the opening. The whole frame is the button that selects the display; keyboard focus draws a 2px accent-line outline 0.75rem out.

### Wall label (signature)
Lettering set straight on the wall under each frame: no ground, no border, no padding, no shadow. Four lines in fixed order: title in `text` (with the pin icon in Pin Gold when kept on startup), display line (`Display N · name · width × height`) and media line (kind and a `·`-separated summary of non-default adjustments) in `text-2` with tabular figures, then the state line. The state line changes in place: "On view" in `ok`, "Paused…" with its reason in `warn`, "Staged · not on the desktop yet" with the first word in the accent-text form. Under the selected label, 0.75rem down, sits its action row: at most one primary action (Apply to Wallpaper), or the words "Up to date" with an `ok` tick in its place, then Adjust, Crop and More as default buttons. In crop mode the row becomes Done, Reset, Remove Crop and a one-line hint.

### Buttons
- **Shape:** gently squared (0.1875rem), 1.75rem minimum height, padding 0.4rem 0.85rem, weight 600, optional leading 1.125rem stroke icon.
- **Default:** translucent fill with a hairline border. Hover deepens the fill; pressed scales to 0.96; a toggled-on button holds the hover fill with a strong border.
- **Primary:** accent fill with its derived ink, no border; hover brightens by 12%. One per view.
- **Ghost:** transparent until hovered. Used in the header.
- **Danger:** `danger` text on the default or ghost shape.
- **Icon button:** 2rem square, no ground, `text-2` icon that brightens on hover; 1.75rem inside dense rows.
- **Focus:** 2px accent-line outline, 2px offset, on buttons, icon buttons, chips, segmented options, switches, inputs, swatches, tiles, the Add tile, strip items and the display switch buttons (inset on thumbnails). Menu rows highlight with `fill-hover` instead. Disabled is 45% opacity (35 to 40% for icon buttons and inputs).

### Chips
- **Style:** transparent with a hairline border, `text-2`, 0.75rem weight 600, 0.25rem radius. In the tray they tighten to 0.2rem 0.5rem; the favourites filter is an icon-only chip.
- **State:** selected takes the accent fill and ink with no border.

### Segmented control
A full-width track (translucent fill, hairline, 2px inner padding) of equal options. The selected option takes the accent fill and ink.

### Switch and slider
- **Switch:** 2.25 by 1.25rem pill, `fill-hover` when off, accent fill when on, white 1rem knob that slides 1rem in 0.15s.
- **Slider:** 0.3rem track filled with the accent-line colour up to the value, white 0.875rem thumb. The label sits above left, the tabular read-out above right.

### Search field
Full width, translucent fill, hairline, 0.25rem radius, padding 0.45rem 0.7rem; placeholder in `text-2`.

### Library thumbnail
A square-cornered 16:9 image. Media-type badge top left (white on 72% black); "On N" badge bottom right when it is on a display (dark ink on warm off-white); name over a bottom scrim on hover, focus or selection (always shown beneath the image when the tray is open); favourite star top right on hover, bright gold when set. Selected draws a 3px picture-light border inside the image. A missing file drops to 55% opacity.

### Adjust sheet
A chrome-coloured column with a left hairline, entering from the right over 0.24s. A bordered pin card first (Keep on startup, with a switch; its border and icon turn Pin Gold when on), then titled groups divided by hairlines.

### Overlays
- **Modal:** chrome ground, hairline, 0.375rem radius, overlay shadow, head and foot divided by hairlines, 1.5rem body padding; pops in over 0.18s on a blurred scrim. Background content is made inert.
- **Menu:** raised ground, strong hairline, overlay shadow, 0.3rem padding, rows at 0.1875rem; rows highlight with `fill-hover`.
- **Toast:** raised ground, strong hairline, weight 600, centred 5.5rem above the window's bottom edge; an error takes a `danger` border.
- **Banner:** chrome ground with a hairline, 0.25rem radius, between header and wall; a warning takes a `warn` border and icon.
- **Status card:** translucent fill with a hairline, 2px corner, mono type; selectable text.
- **Music popover:** chrome ground, strong hairline, overlay shadow, 24rem wide under the header's Music button.

### Motion
State changes take 0.12 to 0.15s. Entrances use 0.18s (modal, toast), 0.24s (sheet) and 0.28s (tray height) on cubic-bezier(0.22, 1, 0.36, 1). Under reduced motion, slides, scales and the sheet entrance are removed and the spinner slows; colour and opacity changes stay so a control still answers.

## Do's and Don'ts

### Do:
- **Do** hang every display at one shared scale in its real arrangement, with its label on the row line beneath.
- **Do** put a display's actions under its own label, with at most one primary button; when there is nothing to apply, say "Up to date" in that slot.
- **Do** word every state as well as colouring it, and change the state line in place.
- **Do** take filled-accent colours from the derived fill and ink pair, accent text from the accent-text form and accent lines from the accent-line form.
- **Do** set wall labels as plain lettering in the wall text colours, so they follow the theme with the wall.
- **Do** write sizes in rem so Interface Size scales them; keep pixels for fine details that should not scale.
- **Do** keep icons as inline 24-unit stroke paths (1.7 stroke, round caps) in the current text colour; only transport icons are filled.
- **Do** give every interactive element a visible focus state; the house form is a 2px outline at a 2px offset.
- **Do** honour reduced motion by removing movement and keeping colour and opacity feedback.

### Don't:
- **Don't** introduce another chrome hue. Green, black, off-white, the one accent and Pin Gold are the whole palette; `ok`, `warn` and `danger` are for state words, warnings and destructive actions only.
- **Don't** put text directly on a raw accent hue, or use the raw accent for text, lines or fills on a daylight surface; it belongs to the picture-light ring.
- **Don't** put a card, box or panel on the wall. The wall holds frames, their lettering and their buttons.
- **Don't** give a resting surface a shadow, or round a frame or thumbnail beyond 2px.
- **Don't** load a font, image or script from the network; the content security policy forbids it and the type is the system stack for that reason.
- **Don't** equalise frame sizes, reorder displays or lay them out in a grid.
- **Don't** show two primary buttons in one view, or a disabled primary when there is nothing to apply.
