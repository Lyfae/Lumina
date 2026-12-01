# macOS code review (static)

Found by reading the Swift source on a Windows machine. **Nothing here was compiled or
run**, so each item is a reading-based finding, not a reproduced failure. The findings
come from three review passes over the source; R1, H1, H9, H10 and H12 were then
re-read line by line against the code and hold as described. The rest have not had
that second check. Paths are under
`Sources/Lumina/`. `VR` = `WallpaperEngine/VideoRenderer.swift`,
`SE` = `WallpaperEngine/SlideshowEngine.swift`, `MDP` = `Views/MonitorDetailPanel.swift`.

## Fixed

Five findings have been fixed in the source. The fixes were written and re-read on
Windows and **have not been compiled or run**; build and try them on a Mac before
releasing.

| # | Fix |
|---|---|
| R1 | `Package.swift` declares the test target only when `Tests/LuminaTests` exists, so a fresh clone builds and a checkout that has the tests still runs them. |
| H1 | `AssignmentStore` and `AmbientAudioManager` keep entries whose files are unreachable at launch and write them back on every save, instead of erasing them. They reappear when the drive does. |
| H9 | Ken Burns start and end scales raised so the pan never exceeds the overhang the zoom provides (`\|pan\| <= scale - 1`). |
| H10 | `loadTrack` stops the outgoing player and sets `isPlaying = false`, so selecting another track while one plays starts the new one. |
| H12 | A saved music volume of 0 is restored as 0; the 50% default applies only when nothing was ever saved. |

## Build and repo

| # | Where | Problem |
|---|---|---|
| R1 | `Package.swift:58-62`, `.gitignore:28` | `LuminaTests` target points at `Tests/LuminaTests`, but `Tests/` is ignored and absent. A fresh clone is expected to fail at manifest load, breaking `swift build` too. Remove the target or track the tests. |
| R2 | `README.md` | `[MIT](LICENSE)` and the MIT badge point at a file that is not tracked. |
| R3 | `.gitignore` | `scripts/`, `build`, `run`, `docs/` are ignored, so the Info.plist, version stamp, app bundle and DMG cannot be reproduced from a clone. |
| R4 | `Resources/` | No Swift code loads any bundled image. All 28 icon files and `OnboardingHeader.jpg` are unreferenced (only `LuminaAppIcon.png` is used, by the README). |
| R5 | README vs code | "Nothing goes live until you say so" is false: clicking a library thumbnail applies it to the desktop immediately. |
| R6 | dead code | `StoredAssignment.swift`, `FullscreenDetector` (set to nil at `main.swift:255`), `MonitorLayoutView`/`PhysicalSetupWindowView`, `AssignmentStore.validateAndRepair`/`resetAll`, `WallpaperPersistence.saveLastVideo`/`restoreLastVideo`, crossfade model fields. |

## High severity

| # | Where | Problem | What the user sees |
|---|---|---|---|
| H1 | `AssignmentStore.swift:116-133,147-152`; `AmbientAudioManager.swift:146-150,183` | Entries whose file is missing at launch are dropped from memory; the next save rewrites the whole bucket without them. | Launch with an external drive unplugged, add one item: every wallpaper and track on that drive is gone permanently. |
| H2 | `VR:568-610,323-325`; `main.swift:613-622` | `applyPolicy(.normal)` and `setPlaybackSpeed` set a positive rate without checking static-frame hold, bounce direction or occlusion. Policy is re-applied 0.5 s after every app switch. | A frozen still starts playing and parks on the last frame; a reversing bounce flips forward; a speed change resumes a covered display. |
| H3 | `main.swift:631-648,717-737`; `VR:472-478` | `syncAllRenderers` starts every loaded video, including paused, occluded and frozen ones, and seeks unrelated videos to renderer 0's time. Runs at launch after restore. Same URL at different speeds re-syncs every 3 s forever. | Sync overrides Low Power pauses and chosen start frames. |
| H4 | `VR:644-659` → `cleanup()` `VR:831-877`; `main.swift:452-456` | Changing loop mode rebuilds the player and resets brightness overlay, volume, opacity, colour and static frame. On restore `setLoopMode` runs last. | Any Play Once / Bounce wallpaper loses brightness and audio on every launch. Leaving "once" after it ended leaves a black display. |
| H5 | `SE:53-63,97-100,238-240,305-307` | Teardown cancels the pending removal of the outgoing slide, which stays above the video and image layers. | Changing media within 1.5 s of a slide change leaves a stale still covering the new wallpaper. |
| H6 | `VR:517-542` | `clear()` leaves the brightness overlay in place. | A cleared display with positive brightness is grey, not black. |
| H7 | `VR:763-776`, `SE:214/280` | Brightness overlay sits under the next slide; opacity and colour target the hidden image layer. | Adjustments do not apply to slideshows. |
| H8 | `VR:1250,1302,312` | GIF speed is captured before the assignment's speed is applied; `setPlaybackSpeed` returns early with no player. | GIFs play at the previous media's speed and never update live. |
| H9 | `SE:339-363` | Ken Burns at scale 1.0 with a 2-2.5% translation uncovers an edge strip. Pan must be limited to (scale − 1)/2. | Black edge for about a third of each slide. |
| H10 | `AmbientAudioManager.swift:374-401`; `WallpaperManagerView.swift:974-977` | `loadTrack` swaps the player without resetting `isPlaying`, so the caller's `if !isPlaying { play() }` is skipped. | Tapping another queue track while music plays: silence, frozen 0:00, play needs two presses. Same for Add Track. |
| H11 | `AmbientAudioManager.swift:628-631,368-371` | A failed `loadTrack` keeps the old player; `play()` replays the previous track and retries the broken file at every track end. | One missing track blocks the queue. |
| H12 | `AmbientAudioManager.swift:90-91` | Saved volume 0 is treated as unset. | A muted player comes back at 50% on relaunch. |
| H13 | `MDP:1034-1037,439,447` | After "Preview fade", `previewOpacity` stays set on top of the opacity already passed in. | With Opacity 50% the preview shows 25% from then on. |
| H14 | `MDP:1047` | Reset Adjustments clears static-frame state locally; Apply never writes it and change detection ignores it. | Desktop stays frozen while the UI says "video playing from…". |
| H15 | `MDP:218` | Slideshow sheet `onDismiss` reloads values. | Open the sheet, press Cancel: all unapplied crop and effect edits vanish. |
| H16 | `MDP:126-131` | "Use as still" says "Your crop is applied" though crop is only staged. | False confirmation. |
| H17 | `CropRectangle.swift:322-331,307-315` | Edge clamping changes the crop size. | Moving the crop into an edge shrinks it; dragging a top/left handle past the edge moves the opposite corner. |
| H18 | `MDP:977`; `WallpaperManagerStore.swift:89-94` | Clear button is keyed on `assignedVideoName`, which is nil for slideshow-only displays and when "Remember last wallpapers" is off. | Clear disappears while a wallpaper is live. |

## Medium severity

| # | Where | Problem |
|---|---|---|
| M1 | `AssignmentStore.swift:114,145` | The whole dictionary decodes at once; one unknown enum value throws, the bucket loads empty, and the next save overwrites it. |
| M2 | `MDP:663-666`; store `:163-173` | `onChange(of: keepOnStartup)` fires on programmatic loads and creates an empty assignment. Clear on a pinned display leaves a ghost: "Generating preview…" forever. |
| M3 | `UpdateChecker.swift:49-54`; `main.swift:953`; `UpdateAvailableView.swift:116` | Update payload is trusted: no scheme or host check on `browser_download_url`, no checksum, no signature; the DMG is opened. Temp DMGs are never deleted; progress never moves. |
| M4 | `UpdateAvailableView.swift:99-117` | Cancel likely surfaces as `URLError.cancelled`, not `CancellationError`, so "Later" mid-download opens the browser. |
| M5 | `VR:1243-1312,1124-1145`; `SE:86-94` | Loads ignore pause state: GIFs and slideshows start while the policy is paused. |
| M6 | `SE:68` | Setting `frame` on a scaled layer shrinks its bounds: borders after a resolution change. |
| M7 | `VR:734-735` | Loop fade uses user speed, not effective rate: under throttle the fade ends before the loop point. |
| M8 | `VR:804-829` | `layerUsesCoreImageFilters` is never set; saturation/hue layer filters may be no-ops. Needs a check on a Mac. |
| M9 | `PlaybackHealthMonitor.swift:69-71` | Thermal ≥ fair plus any loaded video warns even when playback is paused. |
| M10 | `main.swift:873-877` | Changelog version is written only in the view's own close callback; a title-bar close makes it reappear on every Studio open. |
| M11 | `WallpaperPreview.swift:122-129,410,448` | Stale-result guard compares against its own captured value; switching quickly between two images shows the old one. |
| M12 | `SettingsView.swift:239,425` | Login item is re-registered every time Settings opens; in "requires approval" state it alerts each time. |
| M13 | `MDP:899-953`; `WallpaperManagerWindowController.swift:226-277` | Adjust column: reopening within 0.55 s grows the window twice; closing discards moves/resizes made while open; preview width stays locked. |
| M14 | `WallpaperPreview.swift:332-351` | Preview ignores speed, loop mode and chosen frame although the help text says it matches the desktop. |
| M15 | `MDP:1083-1085` | Frame scrubber time and duration leak between media. |
| M16 | `WallpaperManagerStore.swift:55` vs `:223`; `main.swift:417` | Path identity mismatch (bookmark path vs `filePath`): after a file moves, Remove does nothing and a pinned file is dropped at launch. |

## Low severity

- `AmbientAudioManager.swift:657-661`: finish callback does not check which player finished; a natural end racing Next skips a track.
- `UpdateChecker.swift:72`: `Int(x) ?? 0` turns `1.0.0-rc1` into 1.0.0; a non-numeric tag is silently "up to date"; the `"0.0"` fallback makes unbundled runs always report an update.
- `MediaAccessPolicy.swift:165-167`: unchecking every folder reverts to defaults on relaunch.
- `ThumbnailService.swift:12,47,66`: failures are remembered for the whole session; cache key has no mtime; `totalCostLimit` is inert.
- `VideoCompressor.swift:103,143-148` (hidden feature): partial output from a killed export is reused; cancel allows overlap.
- `VR:593-605`: rate set before `play()` may be reset to 1.0. `VR:1002,1026`: failure observer watches the looper template item.
- `MonitorLayout.swift:25`: `NSScreen.main` is the key-window screen, not the primary.
- `MDP:100-104`: entering Crop before the source aspect resolves locks to 16:9.
- Labels: "Up Next" ignores shuffle (`NowPlayingWidget.swift:157-169`); a type filter with no matches says "Your library is empty" (`WallpaperManagerView.swift:536`); slideshow displays show "Generating preview…" (`ChooseDisplayView.swift:148`).
- `main.swift:1520`: Testing Guide button points at an ignored file via `#filePath`.

## Reviewed and clean

`DesktopWallpaperWindow`, `DisplayScale`, `MonitorInfo`, `PowerManager` priority logic,
`AudioProgressScrubber`, `SplashScreen`, `OnboardingView`, `AboutStatusView`,
`AppearanceManager`, `UIScaleManager`, `SlideshowConfigView`, `Logger`, `AudioMeterModel`.
Timer and observer teardown was correct throughout.
