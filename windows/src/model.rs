//! Persisted data model. Field names match the macOS app's `MonitorAssignment` so the
//! two code bases stay readable side by side.
//!
//! Everything arriving from the UI passes through `sanitize` before it is stored or
//! sent to a wallpaper surface: numbers are forced finite and into range, so a bad
//! value can never reach the renderer or the state file.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

pub const VIDEO_EXTENSIONS: &[&str] = &["mp4", "m4v", "mov", "webm", "mkv"];
pub const ANIMATED_EXTENSIONS: &[&str] = &["gif"];
pub const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "bmp", "webp", "avif"];
pub const AUDIO_EXTENSIONS: &[&str] = &["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus"];

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum MediaType {
    #[default]
    Unknown,
    Image,
    AnimatedImage,
    Video,
}

impl MediaType {
    pub fn from_path(path: &Path) -> MediaType {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        let ext = ext.as_str();
        if VIDEO_EXTENSIONS.contains(&ext) {
            MediaType::Video
        } else if ANIMATED_EXTENSIONS.contains(&ext) {
            MediaType::AnimatedImage
        } else if IMAGE_EXTENSIONS.contains(&ext) {
            MediaType::Image
        } else {
            MediaType::Unknown
        }
    }
}

pub fn is_audio_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Scaling {
    Fit,
    #[default]
    Fill,
    Stretch,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum LoopMode {
    #[default]
    Loop,
    Once,
    Bounce,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum FadeEasing {
    Linear,
    EaseIn,
    #[default]
    EaseInOut,
    EaseOut,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum SlideshowTransition {
    #[default]
    Fade,
    Cut,
}

/// Normalised crop rectangle, origin top-left. (0,0,1,1) means no crop.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct CropRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Default for CropRect {
    fn default() -> Self {
        CropRect { x: 0.0, y: 0.0, width: 1.0, height: 1.0 }
    }
}

pub const MIN_CROP: f64 = 0.05;

impl CropRect {
    fn sanitize(&mut self) {
        let full = CropRect::default();
        if ![self.x, self.y, self.width, self.height].iter().all(|v| v.is_finite()) {
            *self = full;
            return;
        }
        self.width = self.width.clamp(MIN_CROP, 1.0);
        self.height = self.height.clamp(MIN_CROP, 1.0);
        self.x = self.x.clamp(0.0, 1.0 - self.width);
        self.y = self.y.clamp(0.0, 1.0 - self.height);
    }
}

fn clamp_or(value: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Assignment {
    pub schema_version: u32,
    pub monitor_identifier: String,
    pub file_path: Option<String>,
    pub media_type: MediaType,
    pub scaling: Scaling,
    /// -0.5 (darker) ..= 0.5 (lighter)
    pub brightness: f64,
    pub opacity: f64,
    /// 0 = grayscale, 1 = normal, 2 = vivid
    pub saturation: f64,
    /// Degrees, -180 ..= 180
    pub hue: f64,
    /// 0 = muted, 1 = full
    pub audio_volume: f64,
    pub grayscale: bool,
    pub loop_mode: LoopMode,
    pub crop_rect: CropRect,
    /// Normalised (0..=1) position of the frame to freeze on.
    pub video_frame_time: Option<f64>,
    pub use_static_video_frame: bool,
    pub playback_speed: f64,
    pub loop_fade_enabled: bool,
    /// Seconds, fade-out plus fade-in.
    pub loop_fade_duration: f64,
    pub loop_fade_easing: FadeEasing,
    pub crossfade_duration: f64,
    pub crossfade_easing: FadeEasing,
    pub slideshow_items: Vec<String>,
    pub slideshow_interval: f64,
    pub slideshow_transition: SlideshowTransition,
    pub slideshow_ken_burns_enabled: bool,
    pub keep_on_startup: bool,
    pub is_enabled: bool,
}

impl Default for Assignment {
    fn default() -> Self {
        Assignment {
            schema_version: 1,
            monitor_identifier: String::new(),
            file_path: None,
            media_type: MediaType::Unknown,
            scaling: Scaling::Fill,
            brightness: 0.0,
            opacity: 1.0,
            saturation: 1.0,
            hue: 0.0,
            audio_volume: 0.0,
            grayscale: false,
            loop_mode: LoopMode::Loop,
            crop_rect: CropRect::default(),
            video_frame_time: None,
            use_static_video_frame: false,
            playback_speed: 1.0,
            loop_fade_enabled: false,
            loop_fade_duration: 1.5,
            loop_fade_easing: FadeEasing::EaseInOut,
            crossfade_duration: 0.35,
            crossfade_easing: FadeEasing::EaseInOut,
            slideshow_items: Vec::new(),
            slideshow_interval: 10.0,
            slideshow_transition: SlideshowTransition::Fade,
            slideshow_ken_burns_enabled: true,
            keep_on_startup: false,
            is_enabled: true,
        }
    }
}

pub const MAX_SLIDESHOW_ITEMS: usize = 500;

impl Assignment {
    pub fn has_media(&self) -> bool {
        self.file_path.is_some() || !self.slideshow_items.is_empty()
    }

    pub fn is_slideshow(&self) -> bool {
        !self.slideshow_items.is_empty()
    }

    /// Forces every field into its valid range. The media type is always derived
    /// from the file extension, never trusted from the caller.
    pub fn sanitize(&mut self) {
        self.schema_version = 1;
        self.brightness = clamp_or(self.brightness, -0.5, 0.5, 0.0);
        self.opacity = clamp_or(self.opacity, 0.0, 1.0, 1.0);
        self.saturation = clamp_or(self.saturation, 0.0, 2.0, 1.0);
        self.hue = clamp_or(self.hue, -180.0, 180.0, 0.0);
        self.audio_volume = clamp_or(self.audio_volume, 0.0, 1.0, 0.0);
        self.playback_speed = clamp_or(self.playback_speed, 0.25, 4.0, 1.0);
        self.loop_fade_duration = clamp_or(self.loop_fade_duration, 0.2, 6.0, 1.5);
        self.crossfade_duration = clamp_or(self.crossfade_duration, 0.0, 3.0, 0.35);
        self.slideshow_interval = clamp_or(self.slideshow_interval, 2.0, 3600.0, 10.0);
        self.video_frame_time = self
            .video_frame_time
            .filter(|t| t.is_finite())
            .map(|t| t.clamp(0.0, 1.0));
        if self.video_frame_time.is_none() {
            self.use_static_video_frame = false;
        }
        self.crop_rect.sanitize();
        self.slideshow_items.truncate(MAX_SLIDESHOW_ITEMS);
        self.media_type = match &self.file_path {
            Some(path) => MediaType::from_path(Path::new(path)),
            None => MediaType::Unknown,
        };
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct LibraryItem {
    /// Absolute path; also the item's identity.
    pub path: String,
    pub media_type: MediaType,
    pub favorite: bool,
    /// Unix seconds.
    pub added_at: u64,
    /// Not persisted: set only on the copy sent to the UI.
    #[serde(skip_deserializing, skip_serializing_if = "std::ops::Not::not")]
    pub missing: bool,
}

impl Default for LibraryItem {
    fn default() -> Self {
        LibraryItem {
            path: String::new(),
            media_type: MediaType::Unknown,
            favorite: false,
            added_at: 0,
            missing: false,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum CoverPolicy {
    /// Keep playing whatever is in front.
    Never,
    /// Pause only under a fullscreen app.
    Fullscreen,
    /// Pause under a maximized or fullscreen app.
    #[default]
    Maximized,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub sync_playback_across_displays: bool,
    pub auto_check_updates: bool,
    pub pause_when_covered: CoverPolicy,
    pub pause_on_battery_saver: bool,
    pub pause_on_battery: bool,
    pub pause_on_remote_session: bool,
    pub has_shown_onboarding: bool,
    pub last_shown_changelog_version: String,
    /// Presentation preferences owned by the UI (theme, accent, scale).
    pub ui: serde_json::Map<String, serde_json::Value>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            sync_playback_across_displays: false,
            auto_check_updates: true,
            pause_when_covered: CoverPolicy::Maximized,
            pause_on_battery_saver: true,
            pause_on_battery: false,
            pause_on_remote_session: true,
            has_shown_onboarding: false,
            last_shown_changelog_version: String::new(),
            ui: serde_json::Map::new(),
        }
    }
}

pub const MAX_UI_PREFS_BYTES: usize = 8 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Music {
    pub tracks: Vec<String>,
    pub current: Option<String>,
    pub volume: f64,
    /// Repeat the current track.
    pub loops: bool,
    pub shuffle: bool,
    pub favorites: Vec<String>,
}

impl Default for Music {
    fn default() -> Self {
        Music {
            tracks: Vec::new(),
            current: None,
            volume: 0.5,
            loops: true,
            shuffle: false,
            favorites: Vec::new(),
        }
    }
}

impl Music {
    pub fn sanitize(&mut self) {
        self.volume = clamp_or(self.volume, 0.0, 1.0, 0.5);
        let mut seen = std::collections::HashSet::new();
        self.tracks.retain(|t| seen.insert(t.to_lowercase()));
        self.current = self.current.take().and_then(|current| {
            self.tracks.iter().find(|t| t.eq_ignore_ascii_case(&current)).cloned()
        });
        let mut seen_fav = std::collections::HashSet::new();
        self.favorites = self
            .favorites
            .iter()
            .filter_map(|f| self.tracks.iter().find(|t| t.eq_ignore_ascii_case(f)).cloned())
            .filter(|f| seen_fav.insert(f.to_lowercase()))
            .collect();
    }
}

/// The whole persisted state: one file, written atomically.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppData {
    pub version: u32,
    pub settings: Settings,
    pub library: Vec<LibraryItem>,
    /// Monitor id -> applied wallpaper.
    pub assignments: BTreeMap<String, Assignment>,
    pub music: Music,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn media_type_from_extension() {
        for (name, expected) in [
            ("a.mp4", MediaType::Video),
            ("a.MOV", MediaType::Video),
            ("a.webm", MediaType::Video),
            ("a.gif", MediaType::AnimatedImage),
            ("a.png", MediaType::Image),
            ("a.JPG", MediaType::Image),
            ("a.exe", MediaType::Unknown),
            ("noext", MediaType::Unknown),
        ] {
            assert_eq!(MediaType::from_path(Path::new(name)), expected, "{name}");
        }
    }

    #[test]
    fn record_with_only_identifier_decodes_with_defaults() {
        let a: Assignment = serde_json::from_str(r#"{"monitorIdentifier":"m"}"#).unwrap();
        assert_eq!(a.monitor_identifier, "m");
        assert_eq!(a.scaling, Scaling::Fill);
        assert_eq!(a.opacity, 1.0);
        assert_eq!(a.crop_rect, CropRect::default());
        assert!(a.slideshow_ken_burns_enabled);
        assert!(!a.has_media());
    }

    #[test]
    fn assignment_round_trips() {
        let mut a = Assignment::default();
        a.monitor_identifier = "m".into();
        a.scaling = Scaling::Fit;
        a.opacity = 0.4;
        a.loop_fade_easing = FadeEasing::EaseOut;
        a.slideshow_items = vec!["C:\\a.png".into(), "C:\\b.png".into()];
        a.slideshow_ken_burns_enabled = false;
        let json = serde_json::to_string(&a).unwrap();
        assert!(json.contains("\"slideshowKenBurnsEnabled\":false"));
        assert_eq!(serde_json::from_str::<Assignment>(&json).unwrap(), a);
    }

    #[test]
    fn sanitize_clamps_and_rejects_non_finite() {
        let mut a = Assignment::default();
        a.brightness = 9.0;
        a.opacity = f64::NAN;
        a.playback_speed = -1.0;
        a.hue = f64::INFINITY;
        a.crop_rect = CropRect { x: 0.9, y: -3.0, width: 0.5, height: 0.0 };
        a.video_frame_time = Some(7.0);
        a.use_static_video_frame = true;
        a.file_path = Some("C:\\x\\clip.mp4".into());
        a.media_type = MediaType::Image; // lies are corrected
        a.sanitize();
        assert_eq!(a.brightness, 0.5);
        assert_eq!(a.opacity, 1.0);
        assert_eq!(a.playback_speed, 0.25);
        assert_eq!(a.hue, 0.0);
        assert_eq!(a.crop_rect, CropRect { x: 0.5, y: 0.0, width: 0.5, height: MIN_CROP });
        assert_eq!(a.video_frame_time, Some(1.0));
        assert_eq!(a.media_type, MediaType::Video);

        a.crop_rect.x = f64::NAN;
        a.video_frame_time = None;
        a.sanitize();
        assert_eq!(a.crop_rect, CropRect::default());
        assert!(!a.use_static_video_frame);
    }

    #[test]
    fn music_volume_zero_survives_and_tracks_dedupe() {
        let mut m = Music { volume: 0.0, ..Music::default() };
        m.tracks = vec!["C:\\a.mp3".into(), "c:\\A.MP3".into(), "C:\\b.mp3".into()];
        m.current = Some("C:\\gone.mp3".into());
        m.sanitize();
        assert_eq!(m.volume, 0.0);
        assert_eq!(m.tracks.len(), 2);
        assert_eq!(m.current, None);
        let json = serde_json::to_string(&m).unwrap();
        assert_eq!(serde_json::from_str::<Music>(&json).unwrap().volume, 0.0);
    }

    #[test]
    fn music_sanitize_matches_current_and_favorites_case_insensitively() {
        let mut m = Music {
            tracks: vec!["C:\\Music\\Track.mp3".into()],
            current: Some("c:\\music\\track.mp3".into()),
            favorites: vec!["C:\\MUSIC\\TRACK.MP3".into(), "C:\\other.mp3".into()],
            ..Music::default()
        };
        m.sanitize();
        assert_eq!(m.current.as_deref(), Some("C:\\Music\\Track.mp3"));
        assert_eq!(m.favorites, vec!["C:\\Music\\Track.mp3".to_string()]);
    }
}
