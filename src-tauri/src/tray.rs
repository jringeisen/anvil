//! Menu-bar icon. Rust creates it with a minimal menu; the frontend replaces the
//! menu with live content (running deploys, clients, search) as state changes.
//! Closing the window hides Anvil to the menu bar so deploys keep being watched.

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{App, AppHandle, Manager, Runtime, WindowEvent};

pub const TRAY_ID: &str = "anvil";

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn setup<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Anvil", true, None::<&str>)?;
    let quit = PredefinedMenuItem::quit(app, Some("Quit Anvil"))?;
    let menu = Menu::with_items(app, &[&open, &quit])?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(Image::from_bytes(include_bytes!("../icons/tray-template.png"))?)
        .tooltip("Anvil")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| {
            if event.id().as_ref() == "open" {
                show_main(app);
            }
        })
        .build(app)?;

    // Close hides to the menu bar; ⌘Q or "Quit Anvil" quits.
    if let Some(w) = app.get_webview_window("main") {
        let win = w.clone();
        w.on_window_event(move |e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = win.hide();
            }
        });
    }
    Ok(())
}

/// Bring the window back from the menu bar (used by tray items built in the frontend).
#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    show_main(&app);
}
