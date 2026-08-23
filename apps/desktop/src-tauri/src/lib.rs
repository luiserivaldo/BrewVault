use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};

use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State,
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
    tray::TrayIconBuilder,
};
use tauri_plugin_shell::{
    ShellExt,
    process::{CommandChild, CommandEvent},
};

struct DesktopState {
    child: Mutex<Option<CommandChild>>,
    tray_mode: AtomicBool,
}

#[tauri::command]
fn set_tray_mode(state: State<'_, DesktopState>, enabled: bool) {
    state.tray_mode.store(enabled, Ordering::Relaxed);
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn install_menus(app: &mut tauri::App) -> tauri::Result<()> {
    let select_project = MenuItemBuilder::with_id("select-project", "Select project folder…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let show = MenuItemBuilder::with_id("show", "Show BrewVault").build(app)?;
    let quit = PredefinedMenuItem::quit(app, Some("Quit BrewVault"))?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&select_project)
        .separator()
        .item(&quit)
        .build()?;
    let window = SubmenuBuilder::new(app, "Window").item(&show).build()?;
    let menu = MenuBuilder::new(app).items(&[&file, &window]).build()?;
    app.set_menu(menu)?;

    let tray_menu = MenuBuilder::new(app)
        .items(&[&show, &select_project, &quit])
        .build()?;
    let mut tray = TrayIconBuilder::with_id("brewvault-tray").menu(&tray_menu);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_menu_event(|app, event| match event.id.as_ref() {
        "show" => show_main_window(app),
        "select-project" => {
            show_main_window(app);
            let _ = app.emit("desktop-select-project", ());
        }
        _ => {}
    })
    .build(app)?;
    Ok(())
}

fn start_sidecar(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let resource_dir = app.path().resource_dir()?;
    let app_root = resource_dir.join("resources").join("app");
    let script = app_root.join("desktop-sidecar.mjs");
    let config_dir = app.path().app_config_dir()?;
    let data_dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&config_dir)?;
    std::fs::create_dir_all(&data_dir)?;

    let sidecar = app
        .shell()
        .sidecar("brewvault-node")?
        .arg(script)
        .env("BREWVAULT_RESOURCE_ROOT", &app_root)
        .env("PIPELINE_SOURCES_CONFIG", config_dir.join("sources.json"))
        .env("BREWVAULT_APP_DATA", &data_dir)
        .env("PLAYWRIGHT_BROWSERS_PATH", app_root.join("ms-playwright"));
    let (mut receiver, child) = sidecar.spawn()?;
    app.state::<DesktopState>()
        .child
        .lock()
        .expect("desktop sidecar mutex poisoned")
        .replace(child);

    let app_handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = receiver.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    if let Some(origin) = line.trim().strip_prefix("BREWVAULT_READY=") {
                        if let Ok(url) = origin.parse() {
                            if let Some(window) = app_handle.get_webview_window("main") {
                                let _ = window.navigate(url);
                            }
                        }
                    }
                }
                CommandEvent::Stderr(bytes) => {
                    eprintln!("BrewVault sidecar: {}", String::from_utf8_lossy(&bytes));
                }
                CommandEvent::Error(message) => eprintln!("BrewVault sidecar error: {message}"),
                CommandEvent::Terminated(payload) => {
                    let _ = app_handle.emit("desktop-sidecar-stopped", payload.code);
                }
                _ => {}
            }
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state = DesktopState {
        child: Mutex::new(None),
        tray_mode: AtomicBool::new(false),
    };
    let app = tauri::Builder::default()
        .manage(state)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![set_tray_mode])
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "select-project" => {
                show_main_window(app);
                let _ = app.emit("desktop-select-project", ());
            }
            _ => {}
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window
                    .state::<DesktopState>()
                    .tray_mode
                    .load(Ordering::Relaxed)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            install_menus(app)?;
            start_sidecar(app)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building BrewVault desktop application");

    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            if let Some(child) = handle
                .state::<DesktopState>()
                .child
                .lock()
                .expect("desktop sidecar mutex poisoned")
                .take()
            {
                let _ = child.kill();
            }
        }
    });
}
