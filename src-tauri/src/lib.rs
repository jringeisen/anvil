mod commands;
mod forge;
mod secrets;
mod site_commands;
mod store;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let store = store::Store::open(&dir.join("anvil.sqlite3"))?;
            app.manage(commands::AppState::new(store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
