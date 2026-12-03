//! The command surface the UI can call. This is the whole trust boundary between the
//! webviews and the system, so every command validates its input:
//!
//! * Paths are only accepted if the user handed them over (native picker or a
//!   native file-drop event), and only with a supported media extension. A
//!   command argument cannot authorize an arbitrary file.
//! * Assignments are sanitized (finite, in range) before being stored or rendered.
//! * Each command checks which window is calling it.
//! * There is no generic "open URL", "read file" or "run" command.

use crate::core::{self, Core, Snapshot, WallState, STUDIO_LABEL, WIDGET_LABEL};
use crate::model::{
    is_audio_path, Assignment, MediaType, Music, Settings, ANIMATED_EXTENSIONS,
    AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, MAX_UI_PREFS_BYTES, VIDEO_EXTENSIONS,
};
use crate::store;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, Window};
use tauri_plugin_dialog::DialogExt;

type CoreState<'a> = State<'a, Arc<Core>>;

fn require_ui(window: &WebviewWindow) -> Result<(), String> {
    match window.label() {
        STUDIO_LABEL | WIDGET_LABEL => Ok(()),
        other => Err(format!("not allowed from window '{other}'")),
    }
}

fn require_wall(window: &WebviewWindow) -> Result<(), String> {
    if window.label().starts_with("wall-") {
        Ok(())
    } else {
        Err("only wallpaper surfaces may call this".into())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rejected {
    path: String,
    reason: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddResult {
    added: Vec<String>,
    rejected: Vec<Rejected>,
}

fn add(app: &AppHandle, core: &Core, paths: Vec<PathBuf>) -> AddResult {
    let (added, rejected) = core.add_media(app, paths);
    core.emit_state(app);
    AddResult {
        added,
        rejected: rejected.into_iter().map(|(path, reason)| Rejected { path, reason }).collect(),
    }
}

/// Ingests files that arrived through a native picker or Tauri's file-drop event.
/// The path list is never taken from a free-form UI command.
fn ingest(app: &AppHandle, core: &Core, paths: Vec<PathBuf>) -> Result<AddResult, String> {
    if paths.len() > 500 {
        return Err("Too many files at once".into());
    }
    Ok(add(app, core, paths))
}

/// Files dropped on Studio. Called from the native window event so the webview
/// cannot invent paths and widen the asset allowlist.
pub(crate) fn handle_studio_drop(window: &Window, paths: Vec<PathBuf>) {
    store::trace("native file drop");
    let Some(core) = window.try_state::<Arc<Core>>() else { return };
    match ingest(window.app_handle(), &core, paths) {
        Ok(result) => {
            let _ = window.emit("library:added", &result);
        }
        Err(message) => {
            let _ = window.emit("library:error", &message);
        }
    }
}

fn pick(
    app: &AppHandle,
    window: &WebviewWindow,
    title: &str,
    filter_name: &str,
    extensions: &[&str],
) -> Vec<PathBuf> {
    app.dialog()
        .file()
        .set_parent(window)
        .set_title(title)
        .add_filter(filter_name, extensions)
        .blocking_pick_files()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .collect()
}

#[tauri::command]
pub fn get_state(app: AppHandle, window: WebviewWindow, core: CoreState) -> Result<Snapshot, String> {
    store::trace("command get_state");
    require_ui(&window)?;
    Ok(core.snapshot(&app))
}

#[tauri::command]
pub async fn pick_media(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState<'_>,
) -> Result<AddResult, String> {
    store::trace("command pick_media");
    require_ui(&window)?;
    let extensions: Vec<&str> = VIDEO_EXTENSIONS
        .iter()
        .chain(ANIMATED_EXTENSIONS)
        .chain(IMAGE_EXTENSIONS)
        .copied()
        .collect();
    let paths = pick(&app, &window, "Add wallpapers to library", "Videos, GIFs and images", &extensions);
    ingest(&app, &core, paths)
}

/// Debug UI checks seed the library with this. Release builds refuse any path
/// list from the webview: dropped files are ingested from the native window
/// event, and picked files from the native dialog.
#[tauri::command]
pub fn add_media(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    paths: Vec<String>,
) -> Result<AddResult, String> {
    store::trace("command add_media");
    require_ui(&window)?;
    #[cfg(not(debug_assertions))]
    {
        let _ = (app, core, paths);
        Err("Files can only be added with the picker or by dropping them on Studio".into())
    }
    #[cfg(debug_assertions)]
    ingest(&app, &core, paths.into_iter().map(PathBuf::from).collect())
}

#[tauri::command]
pub fn remove_media(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    path: String,
) -> Result<(), String> {
    store::trace("command remove_media");
    require_ui(&window)?;
    let mut touched: Vec<String> = Vec::new();
    {
        let mut data = core.data();
        data.library.retain(|i| !i.path.eq_ignore_ascii_case(&path));
        // Any display showing this file loses it; slideshows just lose the one image.
        for (monitor, a) in data.assignments.iter_mut() {
            let before = (a.file_path.clone(), a.slideshow_items.len());
            if a.file_path.as_deref().is_some_and(|p| p.eq_ignore_ascii_case(&path)) {
                a.file_path = None;
                a.sanitize();
            }
            a.slideshow_items.retain(|p| !p.eq_ignore_ascii_case(&path));
            if before != (a.file_path.clone(), a.slideshow_items.len()) {
                touched.push(monitor.clone());
            }
        }
        data.assignments.retain(|_, a| a.has_media());
    }
    core.save();
    for monitor in &touched {
        core.push_wall_state(&app, monitor);
    }
    core::schedule_sync(&app);
    core.emit_state(&app);
    Ok(())
}

#[tauri::command]
pub fn set_favorite(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    path: String,
    favorite: bool,
) -> Result<(), String> {
    store::trace("command set_favorite");
    require_ui(&window)?;
    {
        let mut data = core.data();
        if let Some(item) = data.library.iter_mut().find(|i| i.path.eq_ignore_ascii_case(&path)) {
            item.favorite = favorite;
        }
    }
    core.save();
    core.emit_state(&app);
    Ok(())
}

/// Picks still images for a slideshow. They are added to the library as well.
#[tauri::command]
pub async fn pick_slideshow_images(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState<'_>,
) -> Result<Vec<String>, String> {
    store::trace("command pick_slideshow_images");
    require_ui(&window)?;
    let paths = pick(&app, &window, "Add images to slideshow", "Images", IMAGE_EXTENSIONS);
    Ok(ingest(&app, &core, paths)?.added)
}

fn validate_assignment(core: &Core, a: &Assignment) -> Result<(), String> {
    if !core.rt().monitors.iter().any(|m| m.id == a.monitor_identifier) {
        return Err("That display is no longer connected".into());
    }
    if let Some(path) = &a.file_path {
        if a.media_type == MediaType::Unknown {
            return Err("Unsupported file type".into());
        }
        let in_library =
            core.data().library.iter().any(|i| i.path.eq_ignore_ascii_case(path));
        if !in_library || !core.is_authorized(path) {
            return Err("That file is not in your library".into());
        }
    }
    for item in &a.slideshow_items {
        if MediaType::from_path(Path::new(item)) != MediaType::Image || !core.is_authorized(item) {
            return Err("Slideshows can only use images from your library".into());
        }
    }
    if !a.has_media() {
        return Err("Nothing to apply".into());
    }
    Ok(())
}

/// Matches the renderer's `mediaKey`: settings-only re-applies (Keep on startup,
/// brightness, …) must not look like a recovered wallpaper.
fn media_key(a: &Assignment) -> String {
    if !a.slideshow_items.is_empty() {
        format!("slides:{}", a.slideshow_items.join("|"))
    } else {
        format!("file:{}", a.file_path.as_deref().unwrap_or(""))
    }
}

#[tauri::command]
pub fn apply_assignment(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    mut assignment: Assignment,
) -> Result<(), String> {
    store::trace("command apply_assignment");
    require_ui(&window)?;
    assignment.sanitize();
    validate_assignment(&core, &assignment)?;
    let monitor = assignment.monitor_identifier.clone();
    let same_media = {
        let mut data = core.data();
        let same = data
            .assignments
            .get(&monitor)
            .is_some_and(|prev| media_key(prev) == media_key(&assignment));
        data.assignments.insert(monitor.clone(), assignment);
        same
    };
    // The surface skips loadMedia when the key is unchanged, so a still-broken
    // wallpaper would look recovered if we cleared health here.
    if !same_media {
        core.rt().health.remove(&monitor);
    }
    core.save();
    core.push_wall_state(&app, &monitor);
    core::schedule_sync(&app);
    core.emit_state(&app);
    Ok(())
}

#[tauri::command]
pub fn clear_monitor(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    monitor_id: String,
) -> Result<(), String> {
    store::trace("command clear_monitor");
    require_ui(&window)?;
    core.data().assignments.remove(&monitor_id);
    core.rt().health.remove(&monitor_id);
    core.save();
    core::schedule_sync(&app);
    core.emit_state(&app);
    Ok(())
}

#[tauri::command]
pub fn set_settings(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    settings: Settings,
) -> Result<(), String> {
    store::trace("command set_settings");
    require_ui(&window)?;
    let ui_size = serde_json::to_vec(&settings.ui).map(|v| v.len()).unwrap_or(usize::MAX);
    if ui_size > MAX_UI_PREFS_BYTES || settings.last_shown_changelog_version.len() > 32 {
        return Err("Settings payload too large".into());
    }
    let sync_changed = {
        let mut data = core.data();
        let changed = data.settings.sync_playback_across_displays
            != settings.sync_playback_across_displays;
        data.settings = settings;
        changed
    };
    core.save();
    if sync_changed {
        core.rt().sync_epoch_ms = core::now_ms();
        core.push_all_wall_states(&app);
    }
    core.refresh_playback(&app);
    core.emit_state(&app);
    Ok(())
}

#[tauri::command]
pub fn set_user_paused(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    paused: bool,
) -> Result<(), String> {
    store::trace("command set_user_paused");
    require_ui(&window)?;
    crate::set_user_paused(&app, &core, paused);
    Ok(())
}

/// Restarts every display from the beginning at the same instant.
#[tauri::command]
pub fn restart_in_sync(app: AppHandle, window: WebviewWindow, core: CoreState) -> Result<(), String> {
    store::trace("command restart_in_sync");
    require_ui(&window)?;
    // A short lead so every surface receives the message before the start time.
    core.rt().sync_epoch_ms = core::now_ms() + 150;
    core.push_all_wall_states(&app);
    let labels: Vec<String> = core.rt().walls.values().map(|w| w.label.clone()).collect();
    let epoch = core.rt().sync_epoch_ms;
    for label in labels {
        let _ = tauri::Emitter::emit_to(&app, label.as_str(), "wallpaper:restart", epoch);
    }
    Ok(())
}

#[tauri::command]
pub fn set_autostart(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    enabled: bool,
) -> Result<(), String> {
    store::trace("command set_autostart");
    require_ui(&window)?;
    crate::autostart::set_enabled(enabled)?;
    core.emit_state(&app);
    Ok(())
}

// ---- thumbnails -------------------------------------------------------------

fn fnv1a(text: &str) -> u64 {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in text.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

/// Cache file for a media file. The key includes size and modified time, so a
/// replaced file gets a fresh thumbnail.
fn thumb_file(core: &Core, path: &str) -> Option<PathBuf> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let key = format!("{}|{}|{}", path.to_lowercase(), meta.len(), modified);
    Some(core.thumbs_dir.join(format!("{:016x}.jpg", fnv1a(&key))))
}

/// Returns the cached thumbnail path for each media path, or null when one must be
/// generated (or the file is missing).
#[tauri::command]
pub fn thumbnails(
    window: WebviewWindow,
    core: CoreState,
    paths: Vec<String>,
) -> Result<HashMap<String, Option<String>>, String> {
    store::trace("command thumbnails");
    require_ui(&window)?;
    Ok(paths
        .into_iter()
        .take(2000)
        .map(|path| {
            // Only files the user gave Lumina are looked at.
            let cached = Some(&path)
                .filter(|p| core.is_authorized(p))
                .and_then(|p| thumb_file(&core, p))
                .filter(|f| f.is_file())
                .map(|f| f.to_string_lossy().to_string());
            (path, cached)
        })
        .collect())
}

#[tauri::command]
pub fn save_thumbnail(
    window: WebviewWindow,
    core: CoreState,
    path: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    store::trace("command save_thumbnail");
    require_ui(&window)?;
    if !core.is_authorized(&path) {
        return Err("unknown media file".into());
    }
    let is_jpeg = bytes.len() > 4 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF;
    if !is_jpeg || bytes.len() > 512 * 1024 {
        return Err("thumbnail must be a JPEG under 512 KB".into());
    }
    let file = thumb_file(&core, &path).ok_or("media file is missing")?;
    std::fs::create_dir_all(&core.thumbs_dir).map_err(|e| e.to_string())?;
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().to_string())
}

// ---- music ------------------------------------------------------------------

#[tauri::command]
pub async fn pick_music(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState<'_>,
) -> Result<Vec<String>, String> {
    store::trace("command pick_music");
    require_ui(&window)?;
    let paths = pick(&app, &window, "Add music", "Audio", AUDIO_EXTENSIONS);
    let mut added = Vec::new();
    for path in paths {
        if !path.is_file() || !is_audio_path(&path) {
            continue;
        }
        let text = path.to_string_lossy().to_string();
        core.authorize(&app, &text);
        let mut data = core.data();
        if !data.music.tracks.iter().any(|t| t.eq_ignore_ascii_case(&text)) {
            data.music.tracks.push(text.clone());
        }
        added.push(text);
    }
    if !added.is_empty() {
        core.save();
        core.emit_state(&app);
    }
    Ok(added)
}

/// Stores playlist order, volume, shuffle and repeat. Tracks can be removed or
/// reordered here but never introduced: new files only enter through `pick_music`.
#[tauri::command]
pub fn set_music(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    mut music: Music,
) -> Result<(), String> {
    store::trace("command set_music");
    require_ui(&window)?;
    if music.tracks.iter().any(|t| !core.is_authorized(t) || !is_audio_path(Path::new(t))) {
        return Err("Unknown track in playlist".into());
    }
    music.sanitize();
    core.data().music = music;
    core.save();
    core.emit_state(&app);
    Ok(())
}

/// Makes sure the music widget (the audio player) exists. `show` brings it on screen;
/// without it the widget keeps whatever visibility it has.
#[tauri::command]
pub fn show_widget(app: AppHandle, window: WebviewWindow, show: bool) -> Result<(), String> {
    store::trace("command show_widget");
    require_ui(&window)?;
    core::on_main_later(&app, move |app| crate::ensure_widget(app, show));
    Ok(())
}

/// Hides the widget. Playback continues.
#[tauri::command]
pub fn hide_widget(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    store::trace("command hide_widget");
    require_ui(&window)?;
    if let Some(widget) = tauri::Manager::get_webview_window(&app, WIDGET_LABEL) {
        let _ = widget.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn open_studio(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    store::trace("command open_studio");
    require_ui(&window)?;
    core::on_main_later(&app, crate::open_studio);
    Ok(())
}

// ---- wallpaper surfaces -----------------------------------------------------

#[tauri::command]
pub fn wallpaper_hello(window: WebviewWindow, core: CoreState) -> Result<Option<WallState>, String> {
    store::trace("command wallpaper_hello");
    require_wall(&window)?;
    Ok(core.wall_state(window.label()))
}

/// A surface reports a problem (or `null` once it has recovered).
#[tauri::command]
pub fn wallpaper_report(
    app: AppHandle,
    window: WebviewWindow,
    core: CoreState,
    problem: Option<String>,
) -> Result<(), String> {
    store::trace("command wallpaper_report");
    require_wall(&window)?;
    let monitor = {
        let rt = core.rt();
        rt.walls.iter().find(|(_, w)| w.label == window.label()).map(|(id, _)| id.clone())
    };
    let Some(monitor) = monitor else { return Ok(()) };
    let changed = {
        let mut rt = core.rt();
        match problem {
            Some(text) => {
                let text: String = text.chars().take(200).collect();
                rt.health.insert(monitor, text.clone()) != Some(text)
            }
            None => rt.health.remove(&monitor).is_some(),
        }
    };
    if changed {
        store::log("wallpaper health changed");
        let _ = tauri::Emitter::emit_to(&app, STUDIO_LABEL, "status", core.status());
        crate::update_tray(&app);
    }
    Ok(())
}

// ---- misc -------------------------------------------------------------------

/// Opens one of a fixed set of pages in the default browser. The UI passes a name,
/// never a URL.
#[tauri::command]
pub fn open_external(window: WebviewWindow, target: String) -> Result<(), String> {
    store::trace("command open_external");
    require_ui(&window)?;
    let url = match target.as_str() {
        "releases" => windows::core::w!("https://github.com/Lyfae/Lumina/releases/latest"),
        "repo" => windows::core::w!("https://github.com/Lyfae/Lumina"),
        _ => return Err("unknown link".into()),
    };
    let status = unsafe {
        windows::Win32::UI::Shell::ShellExecuteW(
            None,
            windows::core::w!("open"),
            url,
            None,
            None,
            windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL,
        )
    };
    if status.0 as isize <= 32 {
        return Err("Could not open the page".into());
    }
    Ok(())
}

#[tauri::command]
pub fn quit(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    store::trace("command quit");
    require_ui(&window)?;
    app.exit(0);
    Ok(())
}
