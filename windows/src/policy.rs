//! Playback policy: a pure function from (settings, system state, user intent) to
//! "should this monitor's wallpaper be playing, and if not, why".

use crate::model::{CoverPolicy, Settings};
use crate::system::{CoverKind, SystemState};
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Playback {
    pub paused: bool,
    /// Machine-readable reason: user, locked, displayOff, batterySaver, battery,
    /// remoteSession, fullscreen, maximized.
    pub reason: Option<String>,
    /// Extra detail for the status readout (the covering app, for example).
    pub detail: Option<String>,
}

impl Playback {
    fn paused(reason: &str, detail: Option<String>) -> Playback {
        Playback { paused: true, reason: Some(reason.to_string()), detail }
    }
}

pub fn evaluate(
    settings: &Settings,
    system: &SystemState,
    user_paused: bool,
    monitor_id: &str,
) -> Playback {
    // Ordered from "nobody can see it" to "the user would rather save power".
    if system.locked {
        return Playback::paused("locked", None);
    }
    if system.display_off {
        return Playback::paused("displayOff", None);
    }
    if user_paused {
        return Playback::paused("user", None);
    }
    if settings.pause_on_remote_session && system.remote_session {
        return Playback::paused("remoteSession", None);
    }
    if settings.pause_on_battery_saver && system.battery_saver {
        return Playback::paused("batterySaver", None);
    }
    if settings.pause_on_battery && system.on_battery {
        return Playback::paused("battery", None);
    }
    if let Some(cover) = system.covered.get(monitor_id) {
        let applies = match settings.pause_when_covered {
            CoverPolicy::Never => false,
            CoverPolicy::Fullscreen => cover.kind == CoverKind::Fullscreen,
            CoverPolicy::Maximized => true,
        };
        if applies {
            let reason = match cover.kind {
                CoverKind::Fullscreen => "fullscreen",
                CoverKind::Maximized => "maximized",
            };
            let detail = (!cover.app.is_empty()).then(|| cover.app.clone());
            return Playback::paused(reason, detail);
        }
    }
    Playback::default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::Cover;

    fn covered(kind: CoverKind) -> SystemState {
        let mut s = SystemState::default();
        s.covered.insert("m1".into(), Cover { kind, app: "game.exe".into() });
        s
    }

    #[test]
    fn plays_by_default() {
        let p = evaluate(&Settings::default(), &SystemState::default(), false, "m1");
        assert!(!p.paused);
    }

    #[test]
    fn cover_only_pauses_the_covered_monitor() {
        let s = covered(CoverKind::Maximized);
        let settings = Settings::default();
        assert_eq!(evaluate(&settings, &s, false, "m1").reason.as_deref(), Some("maximized"));
        assert!(!evaluate(&settings, &s, false, "m2").paused);
    }

    #[test]
    fn cover_policy_levels() {
        let mut settings = Settings::default();
        settings.pause_when_covered = CoverPolicy::Fullscreen;
        assert!(!evaluate(&settings, &covered(CoverKind::Maximized), false, "m1").paused);
        assert!(evaluate(&settings, &covered(CoverKind::Fullscreen), false, "m1").paused);
        settings.pause_when_covered = CoverPolicy::Never;
        assert!(!evaluate(&settings, &covered(CoverKind::Fullscreen), false, "m1").paused);
    }

    #[test]
    fn power_settings_are_respected() {
        let mut system = SystemState::default();
        system.on_battery = true;
        let mut settings = Settings::default();
        assert!(!evaluate(&settings, &system, false, "m1").paused, "battery alone is off by default");
        settings.pause_on_battery = true;
        assert_eq!(evaluate(&settings, &system, false, "m1").reason.as_deref(), Some("battery"));
        system.battery_saver = true;
        assert_eq!(evaluate(&settings, &system, false, "m1").reason.as_deref(), Some("batterySaver"));
        settings.pause_on_battery_saver = false;
        settings.pause_on_battery = false;
        assert!(!evaluate(&settings, &system, false, "m1").paused);
    }

    #[test]
    fn lock_wins_over_everything() {
        let mut system = covered(CoverKind::Fullscreen);
        system.locked = true;
        assert_eq!(evaluate(&Settings::default(), &system, true, "m1").reason.as_deref(), Some("locked"));
    }
}
