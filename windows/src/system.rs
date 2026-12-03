//! System watcher: one hidden window on its own thread that turns Windows
//! notifications into a small `SystemState` the playback policy is computed from.
//!
//! Event driven where Windows offers events (session lock, display power, shell
//! restart, display changes, resume from sleep). Window coverage has no cheap global
//! event, so it is sampled once a second while at least one wallpaper is live; the
//! sample is a single `EnumWindows` pass and costs well under a millisecond.

use crate::monitors::{self, MonitorInfo, Rect};
use serde::Serialize;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::mem::size_of;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use windows::core::{w, BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Power::{
    GetSystemPowerStatus, RegisterPowerSettingNotification, POWERBROADCAST_SETTING,
    SYSTEM_POWER_STATUS,
};
use windows::Win32::System::RemoteDesktop::WTSRegisterSessionNotification;
use windows::Win32::System::SystemServices::GUID_CONSOLE_DISPLAY_STATE;
use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, EnumWindows, GetClassNameW, GetMessageW,
    GetSystemMetrics, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic,
    IsWindowVisible, IsZoomed, RegisterClassW, RegisterWindowMessageW, SetTimer,
    TranslateMessage, DEVICE_NOTIFY_WINDOW_HANDLE, GWL_EXSTYLE, MSG, SM_REMOTESESSION,
    WINDOW_EX_STYLE, WM_DISPLAYCHANGE, WM_POWERBROADCAST, WM_SETTINGCHANGE, WM_TIMER,
    WM_WTSSESSION_CHANGE, WNDCLASSW, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    WS_POPUP,
};

const TIMER_SAMPLE: usize = 1;
const TIMER_DISPLAYS: usize = 2;
const SAMPLE_MS: u32 = 1000;
const DISPLAY_SETTLE_MS: u32 = 700;
/// A cover must be seen on this many consecutive samples before it pauses playback,
/// so Alt+Tab, Task View and window animations do not cause a pause/resume flicker.
const COVER_CONFIRM_SAMPLES: u8 = 2;

const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;
const PBT_APMPOWERSTATUSCHANGE: usize = 0x000A;
const PBT_POWERSETTINGCHANGE: usize = 0x8013;
const WTS_SESSION_LOCK: usize = 0x7;
const WTS_SESSION_UNLOCK: usize = 0x8;
const SPI_SETWORKAREA: usize = 0x002F;

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CoverKind {
    Maximized,
    Fullscreen,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Cover {
    pub kind: CoverKind,
    /// Executable name of the covering app, for the status readout.
    pub app: String,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SystemState {
    pub locked: bool,
    pub display_off: bool,
    pub on_battery: bool,
    pub battery_saver: bool,
    pub remote_session: bool,
    /// Monitor id -> what is covering it.
    pub covered: BTreeMap<String, Cover>,
}

pub enum SysEvent {
    /// Explorer restarted: the desktop host and all wallpaper windows are gone.
    ShellRestarted,
    /// Monitor set, geometry, or work area changed.
    Displays(Vec<MonitorInfo>),
    /// The machine resumed from sleep.
    Resumed,
    State(SystemState),
    /// Fired with every sample so the owner can run cheap health checks.
    Tick,
}

struct Watcher {
    callback: Rc<dyn Fn(SysEvent)>,
    monitors: Vec<MonitorInfo>,
    state: SystemState,
    pending: BTreeMap<String, (Cover, u8)>,
    taskbar_created: u32,
    sampling: Arc<AtomicBool>,
}

thread_local! {
    static WATCHER: RefCell<Option<Watcher>> = const { RefCell::new(None) };
}

/// Starts the watcher thread. `sampling` gates the once-a-second coverage sample:
/// keep it false while no wallpaper is live so an idle Lumina does no periodic work
/// beyond one cheap timer message.
pub fn start(sampling: Arc<AtomicBool>, callback: impl Fn(SysEvent) + Send + 'static) {
    std::thread::Builder::new()
        .name("lumina-system".into())
        .spawn(move || run(sampling, Rc::new(callback)))
        .expect("failed to start system watcher thread");
}

fn run(sampling: Arc<AtomicBool>, callback: Rc<dyn Fn(SysEvent)>) {
    unsafe {
        let Ok(module) = GetModuleHandleW(None) else { return };
        let class_name = w!("LuminaSystemWatcher");
        let class = WNDCLASSW {
            lpfnWndProc: Some(wnd_proc),
            hInstance: module.into(),
            lpszClassName: class_name,
            ..Default::default()
        };
        RegisterClassW(&class);

        // A real (never shown) top-level window, not a message-only one: broadcasts
        // such as TaskbarCreated and WM_DISPLAYCHANGE only reach top-level windows.
        let Ok(hwnd) = CreateWindowExW(
            WS_EX_TOOLWINDOW,
            class_name,
            w!("Lumina"),
            WS_POPUP,
            0,
            0,
            0,
            0,
            None,
            None,
            Some(module.into()),
            None,
        ) else {
            return;
        };

        let taskbar_created = RegisterWindowMessageW(w!("TaskbarCreated"));
        let _ = WTSRegisterSessionNotification(hwnd, 0); // NOTIFY_FOR_THIS_SESSION
        let _ = RegisterPowerSettingNotification(
            HANDLE(hwnd.0),
            &GUID_CONSOLE_DISPLAY_STATE,
            DEVICE_NOTIFY_WINDOW_HANDLE,
        );

        let mut state = SystemState::default();
        read_power(&mut state);
        state.remote_session = GetSystemMetrics(SM_REMOTESESSION) != 0;

        let monitors = monitors::enumerate();
        WATCHER.with(|w| {
            *w.borrow_mut() = Some(Watcher {
                callback: callback.clone(),
                monitors: monitors.clone(),
                state: state.clone(),
                pending: BTreeMap::new(),
                taskbar_created,
                sampling,
            });
        });
        callback(SysEvent::Displays(monitors));
        callback(SysEvent::State(state));

        SetTimer(Some(hwnd), TIMER_SAMPLE, SAMPLE_MS, None);

        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

fn read_power(state: &mut SystemState) {
    let mut status = SYSTEM_POWER_STATUS::default();
    if unsafe { GetSystemPowerStatus(&mut status) }.is_ok() {
        // ACLineStatus: 0 = battery, 1 = AC, 255 = unknown (treat as AC).
        state.on_battery = status.ACLineStatus == 0;
        // SystemStatusFlag: 1 = battery saver on.
        state.battery_saver = status.SystemStatusFlag == 1;
    }
}

/// Runs `f` against the watcher, then delivers the events it produced after the
/// borrow is released (the callback must never run while the cell is borrowed).
fn with_watcher(f: impl FnOnce(&mut Watcher, &mut Vec<SysEvent>)) {
    let mut events = Vec::new();
    let callback = WATCHER.with(|w| {
        // A message delivered re-entrantly (while another is being handled) is
        // skipped rather than allowed to panic across the FFI boundary.
        let mut guard = w.try_borrow_mut().ok()?;
        let watcher = guard.as_mut()?;
        f(watcher, &mut events);
        Some(watcher.callback.clone())
    });
    if let Some(callback) = callback {
        for event in events {
            callback(event);
        }
    }
}

fn publish_if_changed(watcher: &mut Watcher, next: SystemState, events: &mut Vec<SysEvent>) {
    if next != watcher.state {
        watcher.state = next.clone();
        events.push(SysEvent::State(next));
    }
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_TIMER if wparam.0 == TIMER_SAMPLE => {
            with_watcher(|watcher, events| {
                let mut next = watcher.state.clone();
                read_power(&mut next);
                next.remote_session = GetSystemMetrics(SM_REMOTESESSION) != 0;
                if watcher.sampling.load(Ordering::Relaxed) && !next.locked && !next.display_off {
                    let seen = sample_covers(&watcher.monitors);
                    next.covered = confirm_covers(&mut watcher.pending, seen);
                } else {
                    watcher.pending.clear();
                    next.covered.clear();
                }
                publish_if_changed(watcher, next, events);
                events.push(SysEvent::Tick);
            });
            LRESULT(0)
        }
        WM_TIMER if wparam.0 == TIMER_DISPLAYS => {
            let _ = windows::Win32::UI::WindowsAndMessaging::KillTimer(Some(hwnd), TIMER_DISPLAYS);
            with_watcher(|watcher, events| {
                let monitors = monitors::enumerate();
                if monitors != watcher.monitors {
                    watcher.monitors = monitors.clone();
                    watcher.pending.clear();
                    events.push(SysEvent::Displays(monitors));
                }
            });
            LRESULT(0)
        }
        WM_DISPLAYCHANGE => {
            // Several of these arrive during one reconfiguration; act once it settles.
            SetTimer(Some(hwnd), TIMER_DISPLAYS, DISPLAY_SETTLE_MS, None);
            LRESULT(0)
        }
        WM_SETTINGCHANGE if wparam.0 == SPI_SETWORKAREA => {
            SetTimer(Some(hwnd), TIMER_DISPLAYS, DISPLAY_SETTLE_MS, None);
            LRESULT(0)
        }
        WM_WTSSESSION_CHANGE => {
            with_watcher(|watcher, events| {
                let mut next = watcher.state.clone();
                match wparam.0 {
                    WTS_SESSION_LOCK => next.locked = true,
                    WTS_SESSION_UNLOCK => next.locked = false,
                    _ => {}
                }
                publish_if_changed(watcher, next, events);
            });
            LRESULT(0)
        }
        WM_POWERBROADCAST => {
            with_watcher(|watcher, events| {
                let mut next = watcher.state.clone();
                match wparam.0 {
                    PBT_POWERSETTINGCHANGE if lparam.0 != 0 => {
                        let setting = &*(lparam.0 as *const POWERBROADCAST_SETTING);
                        if setting.PowerSetting == GUID_CONSOLE_DISPLAY_STATE
                            && setting.DataLength >= 1
                        {
                            // 0 = off, 1 = on, 2 = dimmed.
                            next.display_off = setting.Data[0] == 0;
                        }
                    }
                    PBT_APMPOWERSTATUSCHANGE => read_power(&mut next),
                    PBT_APMRESUMEAUTOMATIC => {
                        read_power(&mut next);
                        events.push(SysEvent::Resumed);
                    }
                    _ => {}
                }
                publish_if_changed(watcher, next, events);
            });
            LRESULT(1)
        }
        _ => {
            let taskbar_created = WATCHER.with(|w| {
                w.try_borrow().ok().and_then(|w| w.as_ref().map(|w| w.taskbar_created)).unwrap_or(0)
            });
            if taskbar_created != 0 && msg == taskbar_created {
                with_watcher(|watcher, events| {
                    watcher.pending.clear();
                    events.push(SysEvent::ShellRestarted);
                });
                return LRESULT(0);
            }
            DefWindowProcW(hwnd, msg, wparam, lparam)
        }
    }
}

/// Requires a cover to persist across samples before reporting it; clearing is immediate.
fn confirm_covers(
    pending: &mut BTreeMap<String, (Cover, u8)>,
    seen: BTreeMap<String, Cover>,
) -> BTreeMap<String, Cover> {
    pending.retain(|id, _| seen.contains_key(id));
    let mut confirmed = BTreeMap::new();
    for (id, cover) in seen {
        let entry = pending.entry(id.clone()).or_insert((cover.clone(), 0));
        entry.0 = cover.clone();
        entry.1 = entry.1.saturating_add(1);
        if entry.1 >= COVER_CONFIRM_SAMPLES {
            confirmed.insert(id, cover);
        }
    }
    confirmed
}

struct CoverScan<'a> {
    monitors: &'a [MonitorInfo],
    found: BTreeMap<String, Cover>,
}

fn class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    String::from_utf16_lossy(&buf[..len.max(0) as usize])
}

fn process_name(hwnd: HWND) -> String {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return String::new();
        }
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return String::new();
        };
        let mut buf = [0u16; 520];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(process);
        if !ok {
            return String::new();
        }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit(['\\', '/']).next().unwrap_or_default().to_string()
    }
}

unsafe extern "system" fn cover_enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let scan = &mut *(lparam.0 as *mut CoverScan);
    if scan.found.len() == scan.monitors.len() {
        return BOOL(0); // every monitor already decided
    }
    if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
        return BOOL(1);
    }
    // Cloaked windows (other virtual desktops, suspended store apps) are not on screen.
    let mut cloaked = 0u32;
    let _ = DwmGetWindowAttribute(
        hwnd,
        DWMWA_CLOAKED,
        &mut cloaked as *mut u32 as *mut _,
        size_of::<u32>() as u32,
    );
    if cloaked != 0 {
        return BOOL(1);
    }
    // Click-through layered windows are overlays (GPU/chat overlays, screen tints),
    // which draw over the desktop without hiding it.
    let ex = WINDOW_EX_STYLE(GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32);
    if ex.contains(WS_EX_TRANSPARENT) && ex.contains(WS_EX_LAYERED) {
        return BOOL(1);
    }
    let class = class_name(hwnd);
    if matches!(
        class.as_str(),
        "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "LuminaSystemWatcher"
    ) {
        return BOOL(1);
    }

    let mut rect = RECT::default();
    if DwmGetWindowAttribute(
        hwnd,
        DWMWA_EXTENDED_FRAME_BOUNDS,
        &mut rect as *mut RECT as *mut _,
        size_of::<RECT>() as u32,
    )
    .is_err()
        && GetWindowRect(hwnd, &mut rect).is_err()
    {
        return BOOL(1);
    }
    let bounds = Rect::from_win(&rect);
    if bounds.width <= 0 || bounds.height <= 0 {
        return BOOL(1);
    }

    let zoomed = IsZoomed(hwnd).as_bool();
    let mut app: Option<String> = None;
    for monitor in scan.monitors {
        if scan.found.contains_key(&monitor.id) {
            continue;
        }
        let kind = if bounds.contains(&monitor.bounds, 1) {
            Some(CoverKind::Fullscreen)
        } else if zoomed && bounds.contains(&monitor.work_area, 2) {
            Some(CoverKind::Maximized)
        } else {
            None
        };
        if let Some(kind) = kind {
            let app = app.get_or_insert_with(|| process_name(hwnd)).clone();
            scan.found.insert(monitor.id.clone(), Cover { kind, app });
        }
    }
    BOOL(1)
}

/// One top-to-bottom pass over the visible top-level windows.
fn sample_covers(monitors: &[MonitorInfo]) -> BTreeMap<String, Cover> {
    let mut scan = CoverScan { monitors, found: BTreeMap::new() };
    unsafe {
        let _ = EnumWindows(Some(cover_enum_proc), LPARAM(&mut scan as *mut _ as isize));
    }
    scan.found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cover() -> Cover {
        Cover { kind: CoverKind::Maximized, app: "app.exe".into() }
    }

    #[test]
    fn cover_needs_two_samples_and_clears_at_once() {
        let mut pending = BTreeMap::new();
        let seen = BTreeMap::from([("m1".to_string(), cover())]);
        assert!(confirm_covers(&mut pending, seen.clone()).is_empty());
        assert_eq!(confirm_covers(&mut pending, seen.clone()).len(), 1);
        assert!(confirm_covers(&mut pending, BTreeMap::new()).is_empty());
        // After clearing, the count starts again.
        assert!(confirm_covers(&mut pending, seen).is_empty());
    }
}
