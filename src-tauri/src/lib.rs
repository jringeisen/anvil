mod commands;
mod forge;
mod resource_commands;
mod search;
mod secrets;
mod server_commands;
mod site_commands;
mod ssh_commands;
mod ssh_identity;
mod terminal;
mod tray;
mod store;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let store = store::Store::open(&dir.join("anvil.sqlite3"))?;
            app.manage(commands::AppState::new(store));
            app.manage(ssh_commands::SshState::new(dir));
            tray::setup(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            tray::show_main_window,
            commands::list_accounts,
            commands::add_account,
            commands::update_account,
            commands::replace_token,
            commands::remove_account,
            commands::list_orgs,
            commands::list_servers,
            commands::get_server,
            commands::list_sites,
            commands::api_request,
            site_commands::get_site,
            site_commands::list_deployments,
            site_commands::deploy_site,
            site_commands::deployment_status,
            site_commands::reset_deployment_status,
            site_commands::deployment_log,
            site_commands::get_deploy_script,
            site_commands::update_deploy_script,
            site_commands::get_environment,
            site_commands::update_environment,
            site_commands::list_site_commands,
            site_commands::run_site_command,
            site_commands::site_command_output,
            server_commands::server_action,
            server_commands::service_action,
            server_commands::server_events,
            server_commands::server_event_output,
            server_commands::php_overview,
            server_commands::install_php,
            server_commands::set_php_default,
            server_commands::list_recipes,
            server_commands::save_recipe,
            server_commands::delete_recipe,
            server_commands::run_recipe,
            server_commands::recipe_runs,
            server_commands::os_update_recipe,
            server_commands::run_os_update,
            resource_commands::server_resources,
            resource_commands::create_server_resource,
            resource_commands::update_server_resource,
            resource_commands::delete_server_resource,
            resource_commands::server_resource_action,
            resource_commands::server_resource_text,
            resource_commands::sync_databases,
            resource_commands::backup_instances,
            resource_commands::run_backup,
            resource_commands::restore_backup,
            resource_commands::delete_backup,
            resource_commands::storage_providers,
            search::search,
            search::rebuild_search_index,
            ssh_commands::ssh_identity,
            ssh_commands::ssh_key_status,
            ssh_commands::authorize_ssh_key,
            ssh_commands::terminal_open,
            ssh_commands::terminal_write,
            ssh_commands::terminal_resize,
            ssh_commands::terminal_close,
            ssh_commands::open_in_terminal_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Clicking the Dock icon brings back a window hidden to the menu bar.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = event {
                tray::show_main(app);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
