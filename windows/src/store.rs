//! State file handling.
//!
//! * One JSON file, replaced atomically (write temp, flush, rename), with the previous
//!   good copy kept as `.bak`.
//! * Loading is tolerant record by record: one unreadable library item or assignment
//!   is skipped and logged, never the whole file.
//! * Nothing is dropped because a file is missing at load time. A wallpaper on an
//!   unplugged drive stays in the library (flagged missing) and comes back with the drive.

use crate::model::{AppData, Assignment, LibraryItem, Music, Settings};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const CURRENT_VERSION: u32 = 1;

pub fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub fn log(message: &str) {
    eprintln!("[lumina] {message}");
}

/// Verbose tracing of surface and event activity, on when LUMINA_TRACE is set.
pub fn trace(message: &str) {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    if *ON.get_or_init(|| std::env::var_os("LUMINA_TRACE").is_some()) {
        eprintln!("[trace {:>8}] {message}", now_secs() % 100_000);
    }
}

fn backup_path(path: &Path) -> PathBuf {
    path.with_extension("json.bak")
}

/// Decodes whatever can be decoded from a parsed state document.
pub fn decode(root: Value) -> AppData {
    let mut data = AppData { version: CURRENT_VERSION, ..AppData::default() };
    let Value::Object(mut root) = root else { return data };

    if let Some(v) = root.remove("settings") {
        match serde_json::from_value::<Settings>(v) {
            Ok(s) => data.settings = s,
            Err(e) => log(&format!("settings unreadable, using defaults: {e}")),
        }
    }
    if let Some(Value::Array(items)) = root.remove("library") {
        let mut seen = std::collections::HashSet::new();
        for item in items {
            match serde_json::from_value::<LibraryItem>(item) {
                Ok(item) if !item.path.is_empty() => {
                    if seen.insert(item.path.to_lowercase()) {
                        data.library.push(item);
                    }
                }
                Ok(_) => {}
                Err(e) => log(&format!("skipping unreadable library item: {e}")),
            }
        }
    }
    if let Some(Value::Object(map)) = root.remove("assignments") {
        let mut assignments = BTreeMap::new();
        for (monitor, value) in map {
            match serde_json::from_value::<Assignment>(value) {
                Ok(mut a) => {
                    a.monitor_identifier = monitor.clone();
                    a.sanitize();
                    assignments.insert(monitor, a);
                }
                Err(e) => log(&format!("skipping unreadable assignment for {monitor}: {e}")),
            }
        }
        data.assignments = assignments;
    }
    if let Some(v) = root.remove("music") {
        match serde_json::from_value::<Music>(v) {
            Ok(mut m) => {
                m.sanitize();
                data.music = m;
            }
            Err(e) => log(&format!("music state unreadable, using defaults: {e}")),
        }
    }
    data
}

fn read_document(path: &Path) -> Option<Value> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn load(path: &Path) -> AppData {
    if let Some(doc) = read_document(path) {
        return decode(doc);
    }
    if path.exists() {
        // Keep the damaged file for inspection instead of overwriting it.
        let quarantine = path.with_extension(format!("corrupt-{}.json", now_secs()));
        let _ = fs::rename(path, &quarantine);
        log(&format!("state file was unreadable; moved to {}", quarantine.display()));
    }
    if let Some(doc) = read_document(&backup_path(path)) {
        log("restored state from backup");
        return decode(doc);
    }
    AppData { version: CURRENT_VERSION, ..AppData::default() }
}

pub fn save(path: &Path, data: &AppData) -> Result<(), String> {
    let json = serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    {
        let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        file.write_all(&json).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    if path.exists() {
        let _ = fs::copy(path, backup_path(path));
    }
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{MediaType, Scaling};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lumina-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = temp_dir("roundtrip");
        let path = dir.join("state.json");
        let mut data = AppData { version: CURRENT_VERSION, ..AppData::default() };
        data.library.push(LibraryItem {
            path: "Z:\\not-mounted\\clip.mp4".into(),
            media_type: MediaType::Video,
            favorite: true,
            added_at: 5,
            missing: false,
        });
        let mut a = Assignment::default();
        a.monitor_identifier = "mon".into();
        a.file_path = Some("Z:\\not-mounted\\clip.mp4".into());
        a.scaling = Scaling::Fit;
        a.sanitize();
        data.assignments.insert("mon".into(), a);
        data.music.volume = 0.0;

        save(&path, &data).unwrap();
        let loaded = load(&path);
        // The file on the unmounted drive is still there after a load.
        assert_eq!(loaded, data);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn one_bad_record_does_not_lose_the_rest() {
        let doc: Value = serde_json::from_str(
            r#"{
              "library": [
                {"path": "C:\\a.mp4", "mediaType": "video"},
                {"path": "C:\\b.mp4", "mediaType": "hologram"},
                {"path": "C:\\A.MP4", "mediaType": "video"}
              ],
              "assignments": {
                "good": {"filePath": "C:\\a.mp4", "loopMode": "bounce"},
                "bad": {"filePath": "C:\\a.mp4", "loopMode": "sideways"}
              },
              "settings": {"pauseWhenCovered": "unknown-policy"}
            }"#,
        )
        .unwrap();
        let data = decode(doc);
        assert_eq!(data.library.len(), 1, "bad item skipped, duplicate path collapsed");
        assert_eq!(data.assignments.len(), 1);
        assert_eq!(data.assignments["good"].monitor_identifier, "good");
        assert_eq!(data.settings, Settings::default());
    }

    #[test]
    fn corrupt_file_falls_back_to_backup_and_is_quarantined() {
        let dir = temp_dir("corrupt");
        let path = dir.join("state.json");
        let mut data = AppData { version: CURRENT_VERSION, ..AppData::default() };
        data.settings.pause_on_battery = true;
        save(&path, &data).unwrap();
        save(&path, &data).unwrap(); // second save creates the .bak
        fs::write(&path, b"{ not json").unwrap();

        let loaded = load(&path);
        assert!(loaded.settings.pause_on_battery);
        let quarantined = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.file_name().to_string_lossy().contains("corrupt-"));
        assert!(quarantined);
        let _ = fs::remove_dir_all(dir);
    }
}
