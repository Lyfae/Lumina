//! Application core: shared state, wallpaper surface lifecycle, and the fan-out of
//! state changes to the windows.
//!
//! Threading rules, which the rest of the code relies on:
//! * Window creation and destruction happen only on the main thread (`sync_walls`).
//! * No lock is ever held across a window operation or an event emit. WebView2
//!   creation pumps messages, so anything else would invite re-entrancy deadlocks.
//! * Lock order, when both are needed: `data` before `rt`.

use crate::desktop::{self, DesktopHost};
use crate::model::{AppData, Assignment, LibraryItem, MediaType};
use crate::monitors::{MonitorInfo, Rect};
use crate::policy::{self, Playback};
use crate::store;
use crate::system::{SysEvent, SystemState};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// Every webview shares one browser process group, and WebView2 requires identical
/// arguments for all of them. The autoplay switch lets wallpapers with sound start
/// without a click; the disabled features are Tauri's defaults.
#[cfg(not(debug_assertions))]
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";
/// Debug builds also open a local DevTools port so the UI can be driven by the
/// checks in `checks/`. Never present in release builds.
#[cfg(debug_assertions)]
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --remote-debugging-port=9223";

pub const STUDIO_LABEL: &str = "studio";
pub const WIDGET_LABEL: &str = "widget";

#[derive(Clone, Debug)]
pub struct Wall {
    pub label: String,
    pub hwnd: isize,
    pub bounds: Rect,
}

#[derive(Default)]
pub struct Runtime {
    pub monitors: Vec<MonitorInfo>,
    pub system: SystemState,
    pub user_paused: bool,
    pub host: Option<DesktopHost>,
    /// Monitor id -> live wallpaper surface.
    pub walls: HashMap<String, Wall>,
    /// Last playback decision sent per monitor.
    pub playback: BTreeMap<String, Playback>,
    /// Monitor id -> problem reported by its surface (load failure, stalling).
    pub health: BTreeMap<String, String>,
    /// Lower-cased absolute paths the user has explicitly handed to Lumina.
    pub authorized: HashSet<String>,
    pub generation: u64,
    /// Wall-clock origin (Unix ms) that synced displays derive their position from.
    pub sync_epoch_ms: u64,
}

pub struct Core {
    pub data_path: PathBuf,
    pub thumbs_dir: PathBuf,
    pub data: Mutex<AppData>,
    pub rt: Mutex<Runtime>,
    /// True while at least one wallpaper is live; gates the coverage sampler.
    pub sampling: Arc<AtomicBool>,
    syncing: AtomicBool,
    resync: AtomicBool,
    last_repair_ms: std::sync::atomic::AtomicU64,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    // A panic elsewhere must not take the wallpaper engine down with it.
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub system: SystemState,
    pub user_paused: bool,
    pub playback: BTreeMap<String, Playback>,
    pub health: BTreeMap<String, String>,
    pub sync_epoch_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub version: String,
    pub monitors: Vec<MonitorInfo>,
    pub data: AppData,
    pub status: Status,
    pub autostart: bool,
}

/// What a wallpaper surface needs to render.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WallState {
    pub monitor_id: String,
    pub assignment: Option<Assignment>,
    pub playback: Playback,
    pub sync: bool,
    pub sync_epoch_ms: u64,
}

impl Core {
    pub fn new(data_path: PathBuf, thumbs_dir: PathBuf) -> Core {
        let mut data = store::load(&data_path);
        // Like the macOS app: only wallpapers marked "Keep on startup" come back.
        data.assignments.retain(|_, a| a.keep_on_startup && a.has_media());
        Core {
            data_path,
            thumbs_dir,
            data: Mutex::new(data),
            rt: Mutex::new(Runtime { sync_epoch_ms: now_ms(), ..Runtime::default() }),
            sampling: Arc::new(AtomicBool::new(false)),
            syncing: AtomicBool::new(false),
            resync: AtomicBool::new(false),
            last_repair_ms: std::sync::atomic::AtomicU64::new(0),
        }
    }

    pub fn data(&self) -> MutexGuard<'_, AppData> {
        lock(&self.data)
    }

    pub fn rt(&self) -> MutexGuard<'_, Runtime> {
        lock(&self.rt)
    }

    pub fn save(&self) {
        let data = self.data().clone();
        if let Err(e) = store::save(&self.data_path, &data) {
            store::log(&format!("could not save state: {e}"));
        }
    }

    // ---- file authorization ------------------------------------------------

    /// Records a path as user-provided and lets the webviews load it. Only called
    /// for files the user picked in a native dialog, dropped on the window, or that
    /// were persisted from such an action.
    pub fn authorize(&self, app: &AppHandle, path: &str) {
        let _ = app.asset_protocol_scope().allow_file(Path::new(path));
        self.rt().authorized.insert(path.to_lowercase());
    }

    pub fn is_authorized(&self, path: &str) -> bool {
        self.rt().authorized.contains(&path.to_lowercase())
    }

    pub fn authorize_persisted(&self, app: &AppHandle) {
        let paths: Vec<String> = {
            let data = self.data();
            data.library
                .iter()
                .map(|i| i.path.clone())
                .chain(data.assignments.values().flat_map(|a| {
                    a.file_path.iter().cloned().chain(a.slideshow_items.iter().cloned())
                }))
                .chain(data.music.tracks.iter().cloned())
                .collect()
        };
        for path in paths {
            self.authorize(app, &path);
        }
        let _ = std::fs::create_dir_all(&self.thumbs_dir);
        let _ = app.asset_protocol_scope().allow_directory(&self.thumbs_dir, false);
    }

    // ---- snapshots ---------------------------------------------------------

    pub fn status(&self) -> Status {
        let rt = self.rt();
        Status {
            system: rt.system.clone(),
            user_paused: rt.user_paused,
            playback: rt.playback.clone(),
            health: rt.health.clone(),
            sync_epoch_ms: rt.sync_epoch_ms,
        }
    }

    pub fn snapshot(&self, app: &AppHandle) -> Snapshot {
        let mut data = self.data().clone();
        for item in &mut data.library {
            item.missing = !Path::new(&item.path).is_file();
        }
        let monitors = self.rt().monitors.clone();
        Snapshot {
            version: app.package_info().version.to_string(),
            monitors,
            data,
            status: self.status(),
            autostart: crate::autostart::is_enabled(),
        }
    }

    pub fn wall_state(&self, label: &str) -> Option<WallState> {
        let (monitor_id, playback, sync_epoch_ms) = {
            let rt = self.rt();
            let (id, _) = rt.walls.iter().find(|(_, w)| w.label == label)?;
            (id.clone(), rt.playback.get(id).cloned().unwrap_or_default(), rt.sync_epoch_ms)
        };
        let data = self.data();
        Some(WallState {
            assignment: data.assignments.get(&monitor_id).cloned(),
            monitor_id,
            playback,
            sync: data.settings.sync_playback_across_displays,
            sync_epoch_ms,
        })
    }

    // ---- change fan-out ----------------------------------------------------

    pub fn emit_state(&self, app: &AppHandle) {
        store::trace("emit_state");
        let _ = app.emit_to(STUDIO_LABEL, "state", self.snapshot(app));
        let _ = app.emit_to(WIDGET_LABEL, "music", self.data().music.clone());
    }

    /// Recomputes the play/pause decision for every monitor and tells the affected
    /// surfaces. Cheap and idempotent; call after anything that could change it.
    pub fn refresh_playback(&self, app: &AppHandle) {
        let settings = self.data().settings.clone();
        let mut changed: Vec<(String, Playback)> = Vec::new();
        let any_change = {
            let mut rt = self.rt();
            let mut next = BTreeMap::new();
            for monitor in &rt.monitors {
                let p = policy::evaluate(&settings, &rt.system, rt.user_paused, &monitor.id);
                if rt.playback.get(&monitor.id) != Some(&p) {
                    if let Some(wall) = rt.walls.get(&monitor.id) {
                        changed.push((wall.label.clone(), p.clone()));
                    }
                }
                next.insert(monitor.id.clone(), p);
            }
            let any = next != rt.playback;
            rt.playback = next;
            any
        };
        for (label, playback) in changed {
            let _ = app.emit_to(label.as_str(), "wallpaper:playback", playback);
        }
        if any_change {
            let _ = app.emit_to(STUDIO_LABEL, "status", self.status());
            crate::update_tray(app);
        }
    }

    /// Sends the current assignment to one monitor's surface, if it has one.
    pub fn push_wall_state(&self, app: &AppHandle, monitor_id: &str) {
        let label = self.rt().walls.get(monitor_id).map(|w| w.label.clone());
        if let Some(label) = label {
            if let Some(state) = self.wall_state(&label) {
                let _ = app.emit_to(label.as_str(), "wallpaper:state", state);
            }
        }
    }

    pub fn push_all_wall_states(&self, app: &AppHandle) {
        let ids: Vec<String> = self.rt().walls.keys().cloned().collect();
        for id in ids {
            self.push_wall_state(app, &id);
        }
    }

    // ---- wallpaper surfaces ------------------------------------------------

    /// Makes the set of wallpaper windows match the assignments and the monitors:
    /// creates missing surfaces, repositions moved ones, destroys stale ones, and
    /// rebuilds everything if the desktop host was replaced (Explorer restart).
    /// Must run on the main thread.
    pub fn sync_walls(&self, app: &AppHandle) {
        if self.syncing.swap(true, Ordering::SeqCst) {
            self.resync.store(true, Ordering::SeqCst);
            return;
        }
        loop {
            self.resync.store(false, Ordering::SeqCst);
            store::trace("sync_walls pass");
            self.sync_walls_once(app);
            if !self.resync.load(Ordering::SeqCst) {
                break;
            }
        }
        self.syncing.store(false, Ordering::SeqCst);
        self.refresh_playback(app);
        crate::update_tray(app);
    }

    fn sync_walls_once(&self, app: &AppHandle) {
        // Which monitors should have a surface right now.
        let wanted: Vec<MonitorInfo> = {
            let data = self.data();
            let rt = self.rt();
            rt.monitors
                .iter()
                .filter(|m| {
                    data.assignments.get(&m.id).is_some_and(|a| a.has_media() && a.is_enabled)
                })
                .cloned()
                .collect()
        };

        // Resolve the desktop host; if it changed, every existing surface is dead.
        let (host, mut stale): (Option<DesktopHost>, Vec<Wall>) = {
            let mut rt = self.rt();
            let host_ok = rt.host.is_some_and(|h| desktop::is_alive(h.hwnd));
            let mut stale = Vec::new();
            if !host_ok {
                // Every surface was a child of the old host; none can be reused.
                stale.extend(rt.walls.drain().map(|(_, w)| w));
                rt.host = if wanted.is_empty() { None } else { desktop::find_host() };
            }
            (rt.host, stale)
        };

        // Drop surfaces for monitors that are gone, no longer assigned, or detached.
        {
            let mut rt = self.rt();
            let ids: Vec<String> = rt.walls.keys().cloned().collect();
            for id in ids {
                let keep = wanted.iter().any(|m| m.id == id)
                    && host.is_some_and(|h| desktop::is_attached(rt.walls[&id].hwnd, h));
                if !keep {
                    if let Some(w) = rt.walls.remove(&id) {
                        stale.push(w);
                    }
                }
            }
        }
        for wall in stale {
            if let Some(window) = app.get_webview_window(&wall.label) {
                let _ = window.destroy();
            }
        }

        if let Some(host) = host {
            for monitor in &wanted {
                let existing = self.rt().walls.get(&monitor.id).cloned();
                match existing {
                    Some(wall) => {
                        if wall.bounds != monitor.bounds {
                            match desktop::position(wall.hwnd, host, monitor.bounds) {
                                Ok(()) => {
                                    if let Some(w) = self.rt().walls.get_mut(&monitor.id) {
                                        w.bounds = monitor.bounds;
                                    }
                                }
                                Err(e) => store::log(&format!("reposition failed: {e}")),
                            }
                        }
                    }
                    None => match self.create_wall(app, host, monitor) {
                        Ok(wall) => {
                            self.rt().walls.insert(monitor.id.clone(), wall);
                            // Covers a surface that asked for its state before it was registered.
                            self.push_wall_state(app, &monitor.id);
                        }
                        Err(e) => {
                            store::log(&format!("could not create surface for {}: {e}", monitor.name));
                            self.rt().health.insert(monitor.id.clone(), e);
                        }
                    },
                }
            }
        }

        let live = {
            let mut rt = self.rt();
            let ids: HashSet<String> = rt.walls.keys().cloned().collect();
            rt.health.retain(|id, _| wanted.iter().any(|m| &m.id == id));
            rt.playback.retain(|id, _| ids.contains(id) || wanted.iter().any(|m| &m.id == id));
            if wanted.is_empty() {
                rt.host = None;
            }
            !rt.walls.is_empty()
        };
        self.sampling.store(live, Ordering::Relaxed);
    }

    fn create_wall(
        &self,
        app: &AppHandle,
        host: DesktopHost,
        monitor: &MonitorInfo,
    ) -> Result<Wall, String> {
        let generation = {
            let mut rt = self.rt();
            rt.generation += 1;
            rt.generation
        };
        let label = format!("wall-{generation}");
        store::trace(&format!("create surface {label} for {}", monitor.name));
        let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("wallpaper.html".into()))
            .title("Lumina Wallpaper")
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .drag_and_drop(false)
            .background_color(tauri::window::Color(0, 0, 0, 255))
            .additional_browser_args(BROWSER_ARGS)
            .build()
            .map_err(|e| format!("window creation failed: {e}"))?;
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
        if let Err(e) = desktop::attach(hwnd, host, monitor.bounds) {
            let _ = window.destroy();
            return Err(e);
        }
        Ok(Wall { label, hwnd, bounds: monitor.bounds })
    }

    /// True when a wanted surface is missing or has been detached from the host
    /// (Explorer restart, failed create). The Progman fallback host alone is not
    /// a reason to rebuild: attached surfaces there stay put until the host
    /// identity actually changes.
    pub fn walls_need_repair(&self) -> bool {
        let data = self.data();
        let rt = self.rt();
        rt.monitors.iter().filter(|m| {
            data.assignments.get(&m.id).is_some_and(|a| a.has_media() && a.is_enabled)
        }).any(|monitor| match (rt.walls.get(&monitor.id), rt.host) {
            (Some(wall), Some(host)) => !desktop::is_attached(wall.hwnd, host),
            _ => true,
        })
    }

    fn has_wanted(&self) -> bool {
        let data = self.data();
        let rt = self.rt();
        rt.monitors.iter().any(|m| {
            data.assignments.get(&m.id).is_some_and(|a| a.has_media() && a.is_enabled)
        })
    }

    fn host_is_fallback(&self) -> bool {
        self.rt().host.is_some_and(|h| h.fallback)
    }

    /// If Explorer has since created a real WorkerW, drop the Progman fallback so
    /// the next sync parents surfaces there. No-op while the host is unchanged.
    fn promote_fallback_host(&self) -> bool {
        let current = match self.rt().host {
            Some(h) if h.fallback => h,
            _ => return false,
        };
        match desktop::find_host() {
            Some(next) if next.hwnd == current.hwnd && next.fallback => false,
            _ => {
                self.rt().host = None;
                true
            }
        }
    }

    /// Repairs are attempted at most this often, so a surface that cannot be created
    /// (for example, no WebView2 runtime) does not turn into a retry storm.
    const REPAIR_INTERVAL_MS: u64 = 3000;

    fn repair_due(&self) -> bool {
        let now = now_ms();
        let last = self.last_repair_ms.load(Ordering::Relaxed);
        if now.saturating_sub(last) < Self::REPAIR_INTERVAL_MS {
            return false;
        }
        self.last_repair_ms.store(now, Ordering::Relaxed);
        true
    }

    // ---- system events -----------------------------------------------------

    pub fn handle_system_event(&self, app: &AppHandle, event: SysEvent) {
        match event {
            SysEvent::State(state) => {
                store::trace(&format!("system state: covered={:?} locked={} display_off={}", state.covered.keys().count(), state.locked, state.display_off));
                self.rt().system = state;
                self.refresh_playback(app);
            }
            SysEvent::Displays(monitors) => {
                store::trace(&format!("displays changed: {}", monitors.len()));
                self.rt().monitors = monitors;
                schedule_sync(app);
                let _ = app.emit_to(STUDIO_LABEL, "state", self.snapshot(app));
            }
            SysEvent::ShellRestarted => {
                store::trace("shell restarted");
                // The host is gone; forget it so the next sync looks it up again.
                self.rt().host = None;
                schedule_sync(app);
            }
            SysEvent::Resumed => {
                let labels: Vec<String> =
                    self.rt().walls.values().map(|w| w.label.clone()).collect();
                for label in labels {
                    let _ = app.emit_to(label.as_str(), "wallpaper:resumed", ());
                }
            }
            SysEvent::Tick => {
                if !self.has_wanted() {
                    // Idle: drop a leftover host and never send 0x052C to Explorer.
                    self.rt().host = None;
                    return;
                }
                let need_repair = self.walls_need_repair();
                let fallback = self.host_is_fallback();
                if !(need_repair || fallback) || !self.repair_due() {
                    return;
                }
                // Re-resolve even during repair so a missing surface can parent
                // onto WorkerW if Explorer has created it since we fell back.
                let promoted = fallback && self.promote_fallback_host();
                if need_repair {
                    store::trace("tick: surfaces need repair");
                    schedule_sync(app);
                } else if promoted {
                    store::trace("tick: desktop host changed");
                    schedule_sync(app);
                }
            }
        }
    }

    // ---- library -----------------------------------------------------------

    /// Adds files to the library. Returns (added paths, rejected (path, reason)).
    pub fn add_media(
        &self,
        app: &AppHandle,
        paths: Vec<PathBuf>,
    ) -> (Vec<String>, Vec<(String, String)>) {
        let mut added = Vec::new();
        let mut rejected = Vec::new();
        for path in paths {
            let display = path.to_string_lossy().to_string();
            if !path.is_absolute() || !path.is_file() {
                rejected.push((display, "Not a file".into()));
                continue;
            }
            let media_type = MediaType::from_path(&path);
            if media_type == MediaType::Unknown {
                rejected.push((display, "Unsupported file type".into()));
                continue;
            }
            self.authorize(app, &display);
            let mut data = self.data();
            if data.library.iter().any(|i| i.path.eq_ignore_ascii_case(&display)) {
                added.push(display); // already there: treat as success, no duplicate
                continue;
            }
            data.library.push(LibraryItem {
                path: display.clone(),
                media_type,
                favorite: false,
                added_at: store::now_secs(),
                missing: false,
            });
            added.push(display);
        }
        if !added.is_empty() {
            self.save();
        }
        (added, rejected)
    }
}

/// Queues a surface sync on the main thread.
///
/// The hop through a worker thread is deliberate. Commands can run on the main
/// thread, inside a webview's message handler, and `run_on_main_thread` runs its
/// closure inline when already there. Creating a WebView2 window from inside
/// another webview's handler deadlocks, so the sync must always arrive as a fresh
/// event-loop task.
pub fn schedule_sync(app: &AppHandle) {
    store::trace("schedule_sync");
    on_main_later(app, |handle| {
        let core = handle.state::<Arc<Core>>();
        core.sync_walls(handle);
    });
}

/// Runs `task` on the main thread as its own event-loop turn, never inline.
/// Anything that creates a window from a command must go through this.
pub fn on_main_later(app: &AppHandle, task: impl FnOnce(&AppHandle) + Send + 'static) {
    let handle = app.clone();
    std::thread::spawn(move || {
        let task_handle = handle.clone();
        let _ = handle.run_on_main_thread(move || task(&task_handle));
    });
}
