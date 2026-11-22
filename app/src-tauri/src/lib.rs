use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
    Manager,
};

pub mod benchmark;
pub mod commands;
pub mod hardware;
pub mod inference;
pub mod security;
pub mod storage;
pub mod supervisor;
pub mod telemetry;
pub mod terminal;

use commands::app_lifecycle::{cmd_get_app_info, cmd_minimize_to_tray, cmd_quit_application};
use commands::benchmark::cmd_run_smoke_benchmark;
use commands::checkpoint_timeline::{
    cmd_checkpoints_delete_single, cmd_checkpoints_get_page, cmd_checkpoints_get_storage_stats,
    cmd_checkpoints_run_retention_prune, cmd_checkpoints_toggle_pin,
};
use commands::diff_viewer::{
    cmd_diff_apply_full, cmd_diff_apply_selected_hunks, cmd_diff_compute_hunks,
};
use commands::fs_workspace::{
    cmd_dialog_pick_files, cmd_dialog_pick_folder, cmd_fs_create_file, cmd_fs_delete_path,
    cmd_fs_get_directory_tree, cmd_fs_read_file, cmd_fs_rename_path, cmd_fs_write_file_atomic,
};
use commands::hardware::cmd_run_hardware_audit;
use commands::inference::{
    cmd_get_sidecar_status, cmd_inference_stream, cmd_start_sidecar, cmd_stop_sidecar,
};
use commands::inline_agent::{
    cmd_inline_abort_generation, cmd_inline_resolve_context_files, cmd_inline_start_generation,
};
use commands::models::{
    cmd_delete_registered_model, cmd_get_registered_models, cmd_switch_active_model,
    cmd_unload_active_model,
};
use commands::shield::{
    cmd_get_shield_status, cmd_request_network_consent, cmd_validate_network_request,
};
use commands::snapshot_rollback::{
    cmd_checkpoint_create, cmd_checkpoint_get_details, cmd_checkpoint_list,
    cmd_checkpoint_rollback_instant, cmd_checkpoint_rollback_single_file,
};
use commands::storage::{cmd_get_db_stats, cmd_init_project_db};
use commands::subagents::{
    cmd_pipeline_abort, cmd_pipeline_run_headless_tests, cmd_pipeline_start,
};
use commands::telemetry_bridge::{
    cmd_bridge_delete_learned_rule, cmd_bridge_export_to_git_commit,
    cmd_bridge_generate_unified_patch, cmd_bridge_get_learned_rules, cmd_bridge_save_error_rule,
    cmd_telemetry_get_current,
};
use commands::terminal::{
    cmd_pty_kill, cmd_pty_resize, cmd_pty_spawn, cmd_pty_write, cmd_terminal_close,
    cmd_terminal_get_active, cmd_terminal_resize, cmd_terminal_spawn, cmd_terminal_write,
};
use commands::vram::{
    cmd_calculate_vram_fit, cmd_get_model_presets, cmd_save_model_inference_profile,
};
use commands::welcome::{
    cmd_welcome_get_air_gapped_status, cmd_welcome_get_hardware_status,
    cmd_welcome_get_recent_projects, cmd_welcome_open_folder_dialog,
    cmd_welcome_select_project, cmd_welcome_remove_recent, cmd_welcome_toggle_pin,
};
use commands::wizard::{
    cmd_check_wizard_completed, cmd_finalize_setup_wizard, cmd_load_hardware_profile,
};
use inference::hot_swap::ModelHotSwapDispatcher;
use inference::sidecar::{LlamaServerConfig, LlamaSidecarSupervisor};
use security::AirGappedNetworkShield;
use storage::DatabaseManager;
use supervisor::job_object::Win32JobSupervisor;
use terminal::TerminalManager;

pub fn run() {
    telemetry::init_telemetry();

    // Initialize Win32 JobObject supervisor
    let supervisor = match Win32JobSupervisor::new() {
        Ok(sup) => Arc::new(sup),
        Err(err) => {
            eprintln!("[CRITICAL] Failed to initialize Win32JobSupervisor: {err}");
            std::process::exit(1);
        }
    };

    // Initialize LlamaSidecarSupervisor attached to Win32JobSupervisor
    let sidecar_supervisor =
        match LlamaSidecarSupervisor::new(LlamaServerConfig::default(), Some(supervisor.clone())) {
            Ok(sup) => Arc::new(sup),
            Err(err) => {
                eprintln!("[CRITICAL] Failed to initialize LlamaSidecarSupervisor: {err}");
                std::process::exit(1);
            }
        };

    let shield = Arc::new(AirGappedNetworkShield::new());

    // Determine AppData directory (%APPDATA%\LocalGhost)
    let app_data_dir = std::env::var("APPDATA")
        .map(|appdata| std::path::PathBuf::from(appdata).join("LocalGhost"))
        .unwrap_or_else(|_| std::path::PathBuf::from("localghost_data"));

    let db_manager = match DatabaseManager::init(app_data_dir) {
        Ok(mgr) => Arc::new(mgr),
        Err(err) => {
            eprintln!("[CRITICAL] Failed to initialize DatabaseManager: {err}");
            std::process::exit(1);
        }
    };

    let hot_swap_dispatcher = Arc::new(ModelHotSwapDispatcher::new(
        sidecar_supervisor.clone(),
        db_manager.clone(),
    ));

    let terminal_manager = Arc::new(TerminalManager::new(Some(supervisor.clone())));

    let builder = tauri::Builder::default()
        .manage(supervisor)
        .manage(sidecar_supervisor)
        .manage(shield)
        .manage(db_manager)
        .manage(hot_swap_dispatcher)
        .manage(terminal_manager)
        .setup(|app| {
            // Build Tray Menu
            let open_item =
                MenuItem::with_id(app, "open", "Открыть LocalGhost", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&open_item, &quit_item])?;

            // Configure Tray Icon defined in tauri.conf.json
            if let Some(tray) = app.tray_by_id("main-tray") {
                let _ = tray.set_menu(Some(tray_menu));
                tray.on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                });
                tray.on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cmd_get_app_info,
            cmd_minimize_to_tray,
            cmd_quit_application,
            cmd_start_sidecar,
            cmd_stop_sidecar,
            cmd_get_sidecar_status,
            cmd_inference_stream,
            cmd_get_shield_status,
            cmd_validate_network_request,
            cmd_request_network_consent,
            cmd_init_project_db,
            cmd_get_db_stats,
            cmd_terminal_spawn,
            cmd_terminal_write,
            cmd_terminal_resize,
            cmd_terminal_close,
            cmd_terminal_get_active,
            cmd_pty_spawn,
            cmd_pty_write,
            cmd_pty_resize,
            cmd_pty_kill,
            cmd_run_hardware_audit,
            cmd_calculate_vram_fit,
            cmd_get_model_presets,
            cmd_save_model_inference_profile,
            cmd_run_smoke_benchmark,
            cmd_finalize_setup_wizard,
            cmd_check_wizard_completed,
            cmd_load_hardware_profile,
            cmd_get_registered_models,
            cmd_switch_active_model,
            cmd_unload_active_model,
            cmd_delete_registered_model,
            cmd_welcome_get_recent_projects,
            cmd_welcome_toggle_pin,
            cmd_welcome_remove_recent,
            cmd_welcome_open_folder_dialog,
            cmd_welcome_select_project,
            cmd_welcome_get_hardware_status,
            cmd_welcome_get_air_gapped_status,
            cmd_dialog_pick_files,
            cmd_dialog_pick_folder,
            cmd_fs_get_directory_tree,
            cmd_fs_read_file,
            cmd_fs_write_file_atomic,
            cmd_fs_create_file,
            cmd_fs_delete_path,
            cmd_fs_rename_path,
            cmd_inline_start_generation,
            cmd_inline_abort_generation,
            cmd_inline_resolve_context_files,
            cmd_diff_compute_hunks,
            cmd_diff_apply_full,
            cmd_diff_apply_selected_hunks,
            cmd_pipeline_start,
            cmd_pipeline_abort,
            cmd_pipeline_run_headless_tests,
            cmd_checkpoint_create,
            cmd_checkpoint_list,
            cmd_checkpoint_get_details,
            cmd_checkpoint_rollback_instant,
            cmd_checkpoint_rollback_single_file,
            cmd_checkpoints_get_page,
            cmd_checkpoints_toggle_pin,
            cmd_checkpoints_get_storage_stats,
            cmd_checkpoints_run_retention_prune,
            cmd_checkpoints_delete_single,
            cmd_telemetry_get_current,
            cmd_bridge_get_learned_rules,
            cmd_bridge_delete_learned_rule,
            cmd_bridge_save_error_rule,
            cmd_bridge_generate_unified_patch,
            cmd_bridge_export_to_git_commit,
        ]);

    match builder.build(tauri::generate_context!()) {
        Ok(app) => app.run(|_app_handle, _event| {}),
        Err(err) => {
            eprintln!("[FATAL] Error while running LocalGhost IDE core: {err}");
            std::process::exit(1);
        }
    }
}
