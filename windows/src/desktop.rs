//! Placing a window in the desktop layer: behind every app window and behind the
//! desktop icons, in front of the static Windows wallpaper.
//!
//! Windows has no public API for this. The shell's own structure is used instead:
//! sending the undocumented message 0x052C to `Progman` makes Explorer create a
//! `WorkerW` window that sits between the wallpaper and the icon list. Where that
//! `WorkerW` lives depends on the Windows build:
//!
//! * Windows 11 24H2 and later: it is a *child* of `Progman`, next to
//!   `SHELLDLL_DefView` (the icons). Verified on build 26300.
//! * Earlier builds: `SHELLDLL_DefView` moves into a top-level `WorkerW`, and the
//!   host is the *next* top-level `WorkerW` after it.
//!
//! If neither shape is found we fall back to `Progman` itself and push the window to
//! the bottom of its children, which keeps it under the icons on older shells.
//!
//! The host belongs to Explorer. When Explorer restarts, the host and every child of
//! it (including our windows) are destroyed, so callers must check `is_alive` and
//! rebuild.

use crate::monitors::Rect;
use windows::core::{w, BOOL};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::MapWindowPoints;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, FindWindowW, GetAncestor, GetWindowLongPtrW, IsWindow,
    SendMessageTimeoutW, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow, GA_PARENT,
    GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM, HWND_TOP, SMTO_NORMAL, SWP_FRAMECHANGED,
    SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_SHOWNOACTIVATE, WS_CAPTION, WS_CHILD, WS_EX_APPWINDOW,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU,
    WS_THICKFRAME, WS_VISIBLE,
};

const SPAWN_WORKERW: u32 = 0x052C;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DesktopHost {
    /// Raw HWND of the window our wallpaper surfaces are parented to.
    pub hwnd: isize,
    /// True when the host is `Progman` itself and children must be kept at the bottom.
    pub fallback: bool,
}

fn hwnd(raw: isize) -> HWND {
    HWND(raw as *mut core::ffi::c_void)
}

pub fn is_alive(raw: isize) -> bool {
    raw != 0 && unsafe { IsWindow(Some(hwnd(raw))).as_bool() }
}

struct ClassicSearch {
    host: Option<HWND>,
}

unsafe extern "system" fn classic_enum_proc(top: HWND, lparam: LPARAM) -> BOOL {
    let search = &mut *(lparam.0 as *mut ClassicSearch);
    if FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None).is_ok() {
        // The wallpaper host is the next top-level WorkerW after the one holding the icons.
        if let Ok(worker) = FindWindowExW(None, Some(top), w!("WorkerW"), None) {
            search.host = Some(worker);
        }
        return BOOL(0);
    }
    BOOL(1)
}

/// Locates (creating if needed) the shell window to parent wallpaper surfaces to.
pub fn find_host() -> Option<DesktopHost> {
    unsafe {
        let progman = FindWindowW(w!("Progman"), None).ok()?;

        // Ask Explorer to create the WorkerW layer. Harmless if it already exists.
        let mut result = 0usize;
        let _ = SendMessageTimeoutW(
            progman,
            SPAWN_WORKERW,
            WPARAM(0xD),
            LPARAM(1),
            SMTO_NORMAL,
            1000,
            Some(&mut result),
        );

        // Windows 11 24H2+: WorkerW is a child of Progman.
        if let Ok(worker) = FindWindowExW(Some(progman), None, w!("WorkerW"), None) {
            return Some(DesktopHost { hwnd: worker.0 as isize, fallback: false });
        }

        // Earlier builds: top-level WorkerW that follows the one hosting the icons.
        let mut search = ClassicSearch { host: None };
        let _ = EnumWindows(Some(classic_enum_proc), LPARAM(&mut search as *mut _ as isize));
        if let Some(worker) = search.host {
            return Some(DesktopHost { hwnd: worker.0 as isize, fallback: false });
        }

        Some(DesktopHost { hwnd: progman.0 as isize, fallback: true })
    }
}

/// Re-parents `window` into the desktop host and sizes it to `bounds`
/// (physical pixels, virtual-screen coordinates).
pub fn attach(window: isize, host: DesktopHost, bounds: Rect) -> Result<(), String> {
    let window = hwnd(window);
    let host_hwnd = hwnd(host.hwnd);
    unsafe {
        // Turn the top-level window into a plain child: no frame, never activated,
        // never in the taskbar or Alt+Tab.
        let style = GetWindowLongPtrW(window, GWL_STYLE) as u32;
        let strip = WS_POPUP.0
            | WS_CAPTION.0
            | WS_THICKFRAME.0
            | WS_SYSMENU.0
            | WS_MINIMIZEBOX.0
            | WS_MAXIMIZEBOX.0;
        let style = (style & !strip) | WS_CHILD.0 | WS_VISIBLE.0;
        SetWindowLongPtrW(window, GWL_STYLE, style as isize);

        let ex = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
        let ex = (ex & !WS_EX_APPWINDOW.0) | WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0;
        SetWindowLongPtrW(window, GWL_EXSTYLE, ex as isize);

        SetParent(window, Some(host_hwnd)).map_err(|e| format!("SetParent failed: {e}"))?;
    }
    position(window.0 as isize, host, bounds)?;
    unsafe {
        let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
    }
    Ok(())
}

/// Moves an already attached window to `bounds` (virtual-screen coordinates).
pub fn position(window: isize, host: DesktopHost, bounds: Rect) -> Result<(), String> {
    let window = hwnd(window);
    let host_hwnd = hwnd(host.hwnd);
    unsafe {
        // Child coordinates are relative to the host's client area, whose origin is the
        // top-left of the virtual screen (which is negative when a monitor sits left of
        // or above the primary one).
        let mut origin = [POINT { x: bounds.x, y: bounds.y }];
        MapWindowPoints(None, Some(host_hwnd), &mut origin);
        let insert_after = if host.fallback { HWND_BOTTOM } else { HWND_TOP };
        SetWindowPos(
            window,
            Some(insert_after),
            origin[0].x,
            origin[0].y,
            bounds.width,
            bounds.height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
        )
        .map_err(|e| format!("SetWindowPos failed: {e}"))
    }
}

/// True when `window` still exists and is still a child of `host`.
pub fn is_attached(window: isize, host: DesktopHost) -> bool {
    if !is_alive(window) || !is_alive(host.hwnd) {
        return false;
    }
    unsafe { GetAncestor(hwnd(window), GA_PARENT).0 as isize == host.hwnd }
}
