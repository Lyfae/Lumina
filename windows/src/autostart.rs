//! Launch at sign-in via the per-user Run key. No admin rights, no service, and the
//! entry is visible and switchable in Task Manager > Startup apps.

use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::System::Registry::{
    RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ,
};

const RUN_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const VALUE: PCWSTR = w!("Lumina");
pub const AUTOSTART_FLAG: &str = "--autostart";

fn command_line() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    Some(format!("\"{}\" {}", exe.display(), AUTOSTART_FLAG))
}

pub fn is_enabled() -> bool {
    let mut size = 0u32;
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, RUN_KEY, VALUE, RRF_RT_REG_SZ, None, None, Some(&mut size))
            .is_ok()
            && size > 2
    }
}

pub fn set_enabled(enabled: bool) -> Result<(), String> {
    unsafe {
        if enabled {
            let command = command_line().ok_or("could not resolve the Lumina executable path")?;
            let wide = HSTRING::from(command);
            let bytes = (wide.len() + 1) * 2;
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                RUN_KEY,
                VALUE,
                REG_SZ.0,
                Some(wide.as_ptr() as *const _),
                bytes as u32,
            )
            .ok()
            .map_err(|e| e.to_string())
        } else {
            let result = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN_KEY, VALUE);
            // Already absent counts as success.
            if result.is_ok() || !is_enabled() {
                Ok(())
            } else {
                Err(result.to_hresult().message())
            }
        }
    }
}
