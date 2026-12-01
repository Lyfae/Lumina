//! Display enumeration.
//!
//! Each monitor gets a stable identifier (the monitor device path from the display
//! configuration API, which survives reboots and cable re-plugs on the same port) plus
//! the friendly name Windows shows in Settings. All rectangles are physical pixels in
//! virtual-screen coordinates; the process is per-monitor DPI aware.

use serde::Serialize;
use std::collections::HashMap;
use std::mem::size_of;
use windows::core::BOOL;
use windows::Win32::Devices::Display::{
    DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig,
    DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME,
    DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO, DISPLAYCONFIG_SOURCE_DEVICE_NAME,
    DISPLAYCONFIG_TARGET_DEVICE_NAME, QDC_ONLY_ACTIVE_PATHS,
};
use windows::Win32::Foundation::{LPARAM, RECT};
use windows::Win32::Graphics::Gdi::{
    EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub fn from_win(r: &RECT) -> Self {
        Rect { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }
    }
    pub fn right(&self) -> i32 {
        self.x + self.width
    }
    pub fn bottom(&self) -> i32 {
        self.y + self.height
    }
    /// True when `self` fully contains `other`, allowing `slack` pixels on every edge.
    pub fn contains(&self, other: &Rect, slack: i32) -> bool {
        self.x <= other.x + slack
            && self.y <= other.y + slack
            && self.right() >= other.right() - slack
            && self.bottom() >= other.bottom() - slack
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    /// Stable identifier used as the key for saved wallpaper assignments.
    pub id: String,
    /// Friendly name, e.g. "LG ULTRAGEAR" or "Display 2".
    pub name: String,
    /// GDI device name, e.g. `\\.\DISPLAY1`.
    pub device: String,
    pub index: usize,
    pub primary: bool,
    pub bounds: Rect,
    pub work_area: Rect,
    pub scale: f64,
}

fn wide_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

/// Maps GDI device name -> (friendly monitor name, monitor device path).
fn display_config_names() -> HashMap<String, (String, String)> {
    let mut out = HashMap::new();
    unsafe {
        let mut path_count = 0u32;
        let mut mode_count = 0u32;
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut path_count, &mut mode_count)
            .is_err()
        {
            return out;
        }
        let mut paths = vec![DISPLAYCONFIG_PATH_INFO::default(); path_count as usize];
        let mut modes = vec![DISPLAYCONFIG_MODE_INFO::default(); mode_count as usize];
        if QueryDisplayConfig(
            QDC_ONLY_ACTIVE_PATHS,
            &mut path_count,
            paths.as_mut_ptr(),
            &mut mode_count,
            modes.as_mut_ptr(),
            None,
        )
        .is_err()
        {
            return out;
        }
        paths.truncate(path_count as usize);

        for path in &paths {
            let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
            source.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
            source.header.size = size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32;
            source.header.adapterId = path.sourceInfo.adapterId;
            source.header.id = path.sourceInfo.id;
            if DisplayConfigGetDeviceInfo(&mut source.header) != 0 {
                continue;
            }

            let mut target = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
            target.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
            target.header.size = size_of::<DISPLAYCONFIG_TARGET_DEVICE_NAME>() as u32;
            target.header.adapterId = path.targetInfo.adapterId;
            target.header.id = path.targetInfo.id;
            if DisplayConfigGetDeviceInfo(&mut target.header) != 0 {
                continue;
            }

            let gdi = wide_to_string(&source.viewGdiDeviceName);
            let friendly = wide_to_string(&target.monitorFriendlyDeviceName);
            let device_path = wide_to_string(&target.monitorDevicePath);
            // Mirrored outputs share one source; keep the first target.
            out.entry(gdi).or_insert((friendly, device_path));
        }
    }
    out
}

unsafe extern "system" fn monitor_enum_proc(
    hmon: HMONITOR,
    _hdc: HDC,
    _rect: *mut RECT,
    lparam: LPARAM,
) -> BOOL {
    let list = &mut *(lparam.0 as *mut Vec<HMONITOR>);
    list.push(hmon);
    BOOL(1)
}

pub fn enumerate() -> Vec<MonitorInfo> {
    let names = display_config_names();
    let mut handles: Vec<HMONITOR> = Vec::new();
    unsafe {
        let _ = EnumDisplayMonitors(
            None,
            None,
            Some(monitor_enum_proc),
            LPARAM(&mut handles as *mut _ as isize),
        );
    }

    let mut monitors: Vec<MonitorInfo> = Vec::new();
    for hmon in handles {
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        let ok = unsafe {
            GetMonitorInfoW(hmon, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO)
        };
        if !ok.as_bool() {
            continue;
        }
        let device = wide_to_string(&info.szDevice);
        let bounds = Rect::from_win(&info.monitorInfo.rcMonitor);
        if bounds.width <= 0 || bounds.height <= 0 {
            continue;
        }
        let work_area = Rect::from_win(&info.monitorInfo.rcWork);
        let primary = info.monitorInfo.dwFlags & 1 != 0; // MONITORINFOF_PRIMARY

        let mut dpi_x = 96u32;
        let mut dpi_y = 96u32;
        unsafe {
            let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y);
        }

        let (friendly, device_path) = names.get(&device).cloned().unwrap_or_default();
        let id = if device_path.is_empty() {
            format!("{}-{}x{}", device, bounds.width, bounds.height)
        } else {
            device_path
        };
        monitors.push(MonitorInfo {
            id,
            name: friendly,
            device,
            index: 0,
            primary,
            bounds,
            work_area,
            scale: dpi_x as f64 / 96.0,
        });
    }

    // Primary first, then left-to-right, top-to-bottom, so "Display 1" is predictable.
    monitors.sort_by(|a, b| {
        b.primary
            .cmp(&a.primary)
            .then(a.bounds.x.cmp(&b.bounds.x))
            .then(a.bounds.y.cmp(&b.bounds.y))
    });

    // Two identical monitors on a dock can report the same path on some drivers; keep ids unique.
    let mut seen: HashMap<String, usize> = HashMap::new();
    for (i, m) in monitors.iter_mut().enumerate() {
        m.index = i;
        if m.name.trim().is_empty() {
            m.name = format!("Display {}", i + 1);
        }
        let n = seen.entry(m.id.clone()).or_insert(0);
        *n += 1;
        if *n > 1 {
            m.id = format!("{}#{}", m.id, n);
        }
    }
    monitors
}
