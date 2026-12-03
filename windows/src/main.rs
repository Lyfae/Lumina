// Lumina for Windows.
//
// A tray app. Each display that has a wallpaper gets one borderless WebView2 surface
// parented into the desktop layer (behind icons and app windows). Lumina Studio and
// the music widget are ordinary windows created on demand; Studio is destroyed when
// closed, so an idle Lumina with no wallpaper holds no webview at all.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod autostart;
mod commands;
mod core;
mod desktop;
mod model;
mod monitors;
mod policy;
mod store;
mod system;

use crate::core::{Core, BROWSER_ARGS, STUDIO_LABEL, WIDGET_LABEL};
use std::sync::Arc;
use tauri::menu::{CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, DragDropEvent, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder,
    WindowEvent, Wry,
};

const TRAY_ID: &str = "lumina-tray";
const DARK: tauri::window::Color = tauri::window::Color(10, 10, 14, 255);

struct TrayItems {
    pause: CheckMenuItem<Wry>,
}

pub fn open_studio(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(STUDIO_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    let builder = WebviewWindowBuilder::new(app, STUDIO_LABEL, WebviewUrl::App("studio.html".into()))
        .title("Lumina Studio")
        .inner_size(1240.0, 820.0)
        .min_inner_size(980.0, 640.0)
        .center()
        .background_color(DARK)
        .additional_browser_args(BROWSER_ARGS);

    // Debug builds can be told where to open Studio ("x,y" in physical pixels), so
    // UI checks can keep their window on one chosen monitor.
    #[cfg(debug_assertions)]
    if let Some((x, y)) = std::env::var("LUMINA_STUDIO_POS").ok().and_then(|v| {
        let (x, y) = v.split_once(',')?;
        Some((x.trim().parse::<i32>().ok()?, y.trim().parse::<i32>().ok()?))
    }) {
        match builder.visible(false).build() {
            Ok(window) => {
                let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
                let _ = window.show();
            }
            Err(e) => store::log(&format!("could not open Studio: {e}")),
        }
        return;
    }

    if let Err(e) = builder.build() {
        store::log(&format!("could not open Studio: {e}"));
    }
}

/// Creates the music widget (which also hosts audio playback) if needed.
/// With `show` false it stays hidden and just plays.
pub fn ensure_widget(app: &AppHandle, show: bool) {
    let window = match app.get_webview_window(WIDGET_LABEL) {
        Some(window) => window,
        None => {
            let (width, height) = (320.0, 176.0);
            let mut builder =
                WebviewWindowBuilder::new(app, WIDGET_LABEL, WebviewUrl::App("widget.html".into()))
                    .title("Lumina Music")
                    .inner_size(width, height)
                    .resizable(false)
                    .decorations(false)
                    .shadow(true)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .visible(false)
                    .background_color(DARK)
                    .additional_browser_args(BROWSER_ARGS);
            // Top-right of the primary display's work area, 20 px in.
            let primary =
                app.state::<Arc<Core>>().rt().monitors.iter().find(|m| m.primary).cloned();
            if let Some(m) = primary {
                let x = (m.work_area.x + m.work_area.width) as f64 / m.scale - width - 20.0;
                let y = m.work_area.y as f64 / m.scale + 20.0;
                builder = builder.position(x, y);
            }
            match builder.build() {
                Ok(window) => window,
                Err(e) => {
                    store::log(&format!("could not open the music widget: {e}"));
                    return;
                }
            }
        }
    };
    if show {
        let _ = window.show();
    }
}

fn toggle_widget(app: &AppHandle) {
    match app.get_webview_window(WIDGET_LABEL) {
        Some(window) if window.is_visible().unwrap_or(false) => {
            let _ = window.hide();
        }
        _ => ensure_widget(app, true),
    }
}

pub fn set_user_paused(app: &AppHandle, core: &Core, paused: bool) {
    core.rt().user_paused = paused;
    core.refresh_playback(app);
    let _ = app.emit_to(STUDIO_LABEL, "status", core.status());
    update_tray(app);
}

/// Refreshes the tray tooltip and the Pause check mark from current state.
pub fn update_tray(app: &AppHandle) {
    let Some(core) = app.try_state::<Arc<Core>>() else { return };
    let (tooltip, user_paused) = {
        let rt = core.rt();
        let live: Vec<_> = rt.walls.keys().collect();
        let tooltip = if live.is_empty() {
            "Lumina - ready (no wallpaper loaded)".to_string()
        } else {
            let paused: Vec<_> = live
                .iter()
                .filter_map(|id| rt.playback.get(*id))
                .filter(|p| p.paused)
                .collect();
            if !rt.health.is_empty() {
                "Lumina - a wallpaper needs attention (open Studio)".to_string()
            } else if paused.len() == live.len() {
                let reason = paused.first().and_then(|p| p.reason.clone()).unwrap_or_default();
                format!("Lumina - paused ({})", reason_label(&reason))
            } else if paused.is_empty() {
                format!("Lumina - playing on {}", plural(live.len()))
            } else {
                format!(
                    "Lumina - playing on {} of {}",
                    live.len() - paused.len(),
                    plural(live.len())
                )
            }
        };
        (tooltip, rt.user_paused)
    };
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip));
    }
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.pause.set_checked(user_paused);
    }
}

fn plural(n: usize) -> String {
    if n == 1 {
        "1 display".into()
    } else {
        format!("{n} displays")
    }
}

fn reason_label(reason: &str) -> &'static str {
    match reason {
        "user" => "by you",
        "locked" => "screen locked",
        "displayOff" => "display off",
        "batterySaver" => "battery saver",
        "battery" => "on battery",
        "remoteSession" => "remote session",
        "fullscreen" => "fullscreen app",
        "maximized" => "covered by a window",
        _ => "paused",
    }
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let studio = MenuItemBuilder::with_id("studio", "Lumina Studio").build(app)?;
    let widget = MenuItemBuilder::with_id("widget", "Music Widget").build(app)?;
    let pause = CheckMenuItemBuilder::with_id("pause", "Pause Wallpapers").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "Quit Lumina").build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&studio)
        .item(&widget)
        .separator()
        .item(&pause)
        .separator()
        .item(&quit)
        .build()?;
    app.manage(TrayItems { pause });

    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("Lumina")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "studio" => open_studio(app),
            "widget" => toggle_widget(app),
            "pause" => {
                let core = app.state::<Arc<Core>>();
                let paused = !core.rt().user_paused;
                set_user_paused(app, &core, paused);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                open_studio(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn main() {
    let autostarted = std::env::args().any(|a| a == autostart::AUTOSTART_FLAG);

    let app = tauri::Builder::default()
        // A second launch just brings Studio forward in the running instance.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| open_studio(app)))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_state,
            commands::pick_media,
            commands::add_media,
            commands::remove_media,
            commands::set_favorite,
            commands::pick_slideshow_images,
            commands::apply_assignment,
            commands::clear_monitor,
            commands::set_settings,
            commands::set_user_paused,
            commands::restart_in_sync,
            commands::set_autostart,
            commands::thumbnails,
            commands::save_thumbnail,
            commands::pick_music,
            commands::set_music,
            commands::show_widget,
            commands::hide_widget,
            commands::open_studio,
            commands::wallpaper_hello,
            commands::wallpaper_report,
            commands::open_external,
            commands::quit,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let mut data_dir = app.path().app_data_dir()?;
            let mut local_dir = app.path().app_local_data_dir()?;
            // Debug builds can be pointed at a throwaway profile for the UI checks.
            #[cfg(debug_assertions)]
            if let Ok(dir) = std::env::var("LUMINA_DATA_DIR") {
                data_dir = std::path::PathBuf::from(&dir);
                local_dir = std::path::PathBuf::from(&dir);
            }
            #[cfg(not(debug_assertions))]
            {
                let _ = (&mut data_dir, &mut local_dir);
            }
            let core = Arc::new(Core::new(data_dir.join("state.json"), local_dir.join("thumbs")));
            core.rt().monitors = monitors::enumerate();
            core.authorize_persisted(&handle);
            app.manage(core.clone());
            build_tray(app)?;

            // The watcher's first event carries the display list, which triggers the
            // first surface sync and restores "Keep on startup" wallpapers.
            let watcher_handle = handle.clone();
            let watcher_core = core.clone();
            system::start(core.sampling.clone(), move |event| {
                watcher_core.handle_system_event(&watcher_handle, event)
            });

            if !autostarted {
                open_studio(&handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the widget only hides it: it is also the audio player.
            if window.label() == WIDGET_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            // Drops are authorized here, from the OS file list, never from a
            // command argument the webview could invent.
            if window.label() == STUDIO_LABEL {
                if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                    commands::handle_studio_drop(window, paths.clone());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while starting Lumina");

    app.run(|_app, event| {
        // Lumina lives in the tray: closing the last window must not quit it.
        // An explicit exit (tray Quit) carries a code and is allowed through.
        if let RunEvent::ExitRequested { api, code, .. } = event {
            if code.is_none() {
                api.prevent_exit();
            }
        }
    });
}
