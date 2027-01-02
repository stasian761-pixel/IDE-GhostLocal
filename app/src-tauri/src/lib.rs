use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
use tauri::Manager;

pub mod benchmark;
pub mod commands;
pub mod hardware;
pub mod inference;
pub mod model_hub;
pub mod plugins;
pub mod project_wizard;
pub mod security;
pub mod settings;
pub mod storage;
pub mod supervisor;
pub mod telemetry;
pub mod terminal;

use commands::ai_commit::{
    cmd_git_cancel_commit_generation, cmd_git_commit, cmd_git_generate_commit_message,
};
use commands::app_lifecycle::{cmd_get_app_info, cmd_minimize_to_tray, cmd_quit_application};
use commands::benchmark::cmd_run_smoke_benchmark;
use commands::checkpoint_timeline::{
    cmd_checkpoints_delete_single, cmd_checkpoints_get_page, cmd_checkpoints_get_storage_stats,
    cmd_checkpoints_run_retention_prune, cmd_checkpoints_toggle_pin,
};
use commands::customizations::{
    cmd_customization_read_file, cmd_customization_save_skill, cmd_customizations_list,
};
use commands::dap_engine::{
    cmd_dap_get_breakpoints, cmd_dap_get_launch_configs, cmd_dap_pause, cmd_dap_resume,
    cmd_dap_save_launch_config, cmd_dap_set_breakpoints, cmd_dap_start_session, cmd_dap_step_into,
    cmd_dap_step_out, cmd_dap_step_over, cmd_dap_stop_session,
};
use commands::dap_inspector::{
    cmd_dap_delete_watch_expression, cmd_dap_evaluate_watch, cmd_dap_get_ghost_values,
    cmd_dap_get_scopes, cmd_dap_get_stack_trace, cmd_dap_get_threads, cmd_dap_get_variables,
    cmd_dap_get_watch_expressions, cmd_dap_save_watch_expression,
};
use commands::dap_repl_crash::{
    cmd_dap_analyze_crash_with_ai, cmd_dap_apply_crash_patch, cmd_dap_get_crash_diagnostics,
    cmd_dap_intercept_crash, cmd_dap_repl_evaluate, cmd_dap_repl_get_completions,
    cmd_dap_save_crash_rule,
};
use commands::diff_viewer::{
    cmd_diff_apply_full, cmd_diff_apply_selected_hunks, cmd_diff_compute_hunks,
};
use commands::download::{
    cmd_download_cancel, cmd_download_clear_history, cmd_download_get_tasks, cmd_download_pause,
    cmd_download_resume, cmd_download_start, cmd_download_verify_sha256,
};
use commands::episodic::{
    cmd_episodic_get_events, cmd_episodic_record_event, cmd_rules_sync_git, cmd_rules_vote,
};
use commands::fs_workspace::{
    cmd_dialog_pick_files, cmd_dialog_pick_folder, cmd_fs_create_file, cmd_fs_delete_path,
    cmd_fs_get_directory_tree, cmd_fs_read_file, cmd_fs_rename_path, cmd_fs_write_file_atomic,
};
use commands::gguf::{
    cmd_gguf_calculate_vram_fit, cmd_gguf_import_local_model, cmd_gguf_parse_metadata,
};
use commands::git_graph::{
    cmd_git_add_remote, cmd_git_checkout, cmd_git_create_branch, cmd_git_delete_branch,
    cmd_git_explain_commit, cmd_git_get_branches, cmd_git_get_commit_details,
    cmd_git_get_commit_graph, cmd_git_get_file_head_content, cmd_git_get_remotes,
    cmd_git_remove_remote,
};
use commands::git_merge::{
    cmd_git_abort_merge, cmd_git_ai_resolve_conflict, cmd_git_complete_conflict_resolution,
    cmd_git_get_conflict_data, cmd_git_merge_branch, cmd_git_resolve_conflict_hunk,
    cmd_git_verify_merge_tests,
};
use commands::git_ops::{cmd_git_action, cmd_git_checkout_branch, cmd_git_get_branches_info};
use commands::git_staging::{
    cmd_git_get_status, cmd_git_init_repository, cmd_git_safe_discard_path, cmd_git_stage_hunk,
    cmd_git_stage_paths, cmd_git_unlock_index, cmd_git_unstage_paths,
};
use commands::hardware::cmd_run_hardware_audit;
use commands::indexer::{
    cmd_indexer_get_status, cmd_indexer_pause, cmd_indexer_resume, cmd_indexer_semantic_search,
    cmd_indexer_start, IndexerController,
};
use commands::inference::{
    cmd_get_sidecar_status, cmd_inference_stream, cmd_start_sidecar, cmd_stop_sidecar,
};
use commands::inline_agent::{
    cmd_inline_abort_generation, cmd_inline_resolve_context_files, cmd_inline_start_generation,
};
use commands::lora::{
    cmd_convert_lora_safetensors_to_gguf, cmd_dialog_pick_lora_files, cmd_inspect_peft_lora,
};
use commands::mcp_supervisor::{
    cmd_supervisor_delete_ai_skill, cmd_supervisor_get_ai_skills, cmd_supervisor_get_processes,
    cmd_supervisor_invoke_mcp_tool, cmd_supervisor_kill_process, cmd_supervisor_list_mcp_servers,
    cmd_supervisor_register_mcp_server, cmd_supervisor_restart_process,
    cmd_supervisor_toggle_ai_skill, cmd_supervisor_upsert_ai_skill,
};
use commands::model_hub::{
    cmd_model_hub_clear_audit_log, cmd_model_hub_get_audit_log, cmd_model_hub_get_catalog,
    cmd_model_hub_get_recommendations, cmd_model_hub_has_hf_token, cmd_model_hub_request_consent,
    cmd_model_hub_set_hf_token, cmd_model_hub_submit_consent, cmd_web_gateway_fetch_url,
    cmd_web_gateway_has_tavily_key, cmd_web_gateway_search, cmd_web_gateway_set_tavily_key,
};
use commands::models::{
    cmd_apply_lora_hot_swap, cmd_attach_lora_adapter, cmd_delete_registered_model,
    cmd_get_registered_models, cmd_list_model_loras, cmd_remove_lora_adapter,
    cmd_switch_active_model, cmd_unload_active_model, cmd_update_lora_adapter,
};
use commands::palette::{
    cmd_palette_get_available_commands, cmd_palette_get_symbols, cmd_palette_search_checkpoints,
};
use commands::plugins::{
    cmd_plugins_audit_vsix, cmd_plugins_install_vsix, cmd_plugins_list,
    cmd_plugins_list_checkpoints, cmd_plugins_rollback_checkpoint, cmd_plugins_toggle_enabled,
    cmd_plugins_uninstall,
};
use commands::project_wizard::{
    cmd_project_wizard_abort_ai_kickstart, cmd_project_wizard_cancel_deployment,
    cmd_project_wizard_execute_deployment, cmd_project_wizard_get_templates,
    cmd_project_wizard_start_ai_kickstart, cmd_project_wizard_unpack_template,
    cmd_project_wizard_validate_path,
};
use commands::quick_open::{
    cmd_quick_open_get_mru, cmd_quick_open_match, cmd_quick_open_record_opened,
    cmd_quick_open_refresh_cache, QuickOpenState,
};
use commands::rag_inspector::{
    cmd_rag_estimate_context_budget, cmd_rag_inspect_query, cmd_rules_detect_conflicts,
    cmd_rules_resolve_conflict,
};
use commands::rules::{
    cmd_rules_create, cmd_rules_delete, cmd_rules_export_json, cmd_rules_list,
    cmd_rules_parse_cursorrules, cmd_rules_toggle, cmd_rules_update,
};
use commands::secret_shield::{
    cmd_shield_execute_remote_sync, cmd_shield_prepare_remote_sync, cmd_shield_scan_staged_diff,
};
use commands::settings::{
    cmd_settings_check_keybinding_conflicts, cmd_settings_get_effective,
    cmd_settings_get_json_schema, cmd_settings_get_keybindings, cmd_settings_get_monospace_fonts,
    cmd_settings_reset_key, cmd_settings_save_keybinding, cmd_settings_save_scoped,
};
use commands::shield::{
    cmd_get_shield_status, cmd_request_network_consent, cmd_validate_network_request,
};
use commands::snapshot_rollback::{
    cmd_checkpoint_create, cmd_checkpoint_get_details, cmd_checkpoint_list,
    cmd_checkpoint_rollback_instant, cmd_checkpoint_rollback_single_file,
};
use commands::ssh_vps::{
    cmd_ssh_delete_profile, cmd_ssh_exec_command, cmd_ssh_list_profiles, cmd_ssh_save_profile,
    cmd_ssh_test_connection,
};
use commands::storage::{cmd_get_db_stats, cmd_init_project_db};
use commands::subagents::{
    cmd_pipeline_abort, cmd_pipeline_run_headless_tests, cmd_pipeline_start, cmd_save_pasted_image,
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
use commands::user_memory::{
    cmd_ingest_external_critic_report, cmd_user_memory_delete, cmd_user_memory_list,
    cmd_user_memory_save,
};
use commands::vram::{
    cmd_calculate_vram_fit, cmd_get_model_presets, cmd_save_model_inference_profile,
};
use commands::welcome::{
    cmd_welcome_get_air_gapped_status, cmd_welcome_get_hardware_status,
    cmd_welcome_get_recent_projects, cmd_welcome_open_folder_dialog, cmd_welcome_remove_recent,
    cmd_welcome_select_project, cmd_welcome_toggle_pin,
};
use commands::wizard::{
    cmd_check_wizard_completed, cmd_finalize_setup_wizard, cmd_load_hardware_profile,
};
use inference::hot_swap::ModelHotSwapDispatcher;
use inference::sidecar::{LlamaServerConfig, LlamaSidecarSupervisor};
use model_hub::DownloadManager;
use plugins::WorkerProcessSupervisor;
use project_wizard::DeploymentAbortRegistry;
use security::AirGappedNetworkShield;
use storage::DatabaseManager;
use supervisor::job_object::Win32JobSupervisor;
use terminal::TerminalManager;

pub fn run() {
    telemetry::init_telemetry();
    commands::git_staging::ensure_git_owner_validation_disabled();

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
    let indexer_controller = Arc::new(IndexerController::default());
    let quick_open_state = Arc::new(QuickOpenState::default());
    let download_manager = Arc::new(DownloadManager::new());
    let worker_supervisor = match WorkerProcessSupervisor::new() {
        Ok(sup) => Arc::new(sup),
        Err(err) => {
            eprintln!("[CRITICAL] Failed to initialize WorkerProcessSupervisor: {err}");
            std::process::exit(1);
        }
    };
    let deployment_abort_registry = Arc::new(DeploymentAbortRegistry::new());

    let hot_swap_for_setup = hot_swap_dispatcher.clone();

    let builder = tauri::Builder::default()
        .manage(supervisor)
        .manage(sidecar_supervisor)
        .manage(shield)
        .manage(db_manager)
        .manage(hot_swap_dispatcher)
        .manage(terminal_manager)
        .manage(indexer_controller)
        .manage(quick_open_state)
        .manage(download_manager)
        .manage(worker_supervisor)
        .manage(deployment_abort_registry)
        .setup(move |app| {
            // Auto-Bootstrap local llama-server sidecar for active GGUF model in background (Regulation 02 §4.5)
            let bootstrap_dispatcher = hot_swap_for_setup.clone();
            tauri::async_runtime::spawn(async move {
                match bootstrap_dispatcher.auto_bootstrap_active_model().await {
                    Ok(Some(model_name)) => {
                        tracing::info!("[Auto-Bootstrap] Local model ready: {model_name}");
                    }
                    Ok(None) => {
                        tracing::info!(
                            "[Auto-Bootstrap] No local GGUF file on disk to auto-start yet"
                        );
                    }
                    Err(err) => {
                        tracing::warn!("[Auto-Bootstrap] Background sidecar startup failed: {err}");
                    }
                }
            });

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
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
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
            cmd_list_model_loras,
            cmd_attach_lora_adapter,
            cmd_update_lora_adapter,
            cmd_remove_lora_adapter,
            cmd_apply_lora_hot_swap,
            cmd_inspect_peft_lora,
            cmd_convert_lora_safetensors_to_gguf,
            cmd_dialog_pick_lora_files,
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
            cmd_save_pasted_image,
            cmd_user_memory_list,
            cmd_user_memory_save,
            cmd_user_memory_delete,
            cmd_ingest_external_critic_report,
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
            cmd_git_get_branches_info,
            cmd_git_checkout_branch,
            cmd_git_action,
            // Phase 4: TASK-026 Git Native Staging Manager
            cmd_git_get_status,
            cmd_git_stage_paths,
            cmd_git_unstage_paths,
            cmd_git_stage_hunk,
            cmd_git_safe_discard_path,
            cmd_git_init_repository,
            cmd_git_unlock_index,
            // Phase 4: TASK-027 AI Conventional Commit Generator
            cmd_git_generate_commit_message,
            cmd_git_cancel_commit_generation,
            cmd_git_commit,
            // Phase 4: TASK-028 Git Commit Graph & Branch Navigator
            cmd_git_get_commit_graph,
            cmd_git_get_branches,
            cmd_git_create_branch,
            cmd_git_delete_branch,
            cmd_git_checkout,
            cmd_git_get_commit_details,
            cmd_git_explain_commit,
            cmd_git_get_remotes,
            cmd_git_add_remote,
            cmd_git_remove_remote,
            cmd_git_get_file_head_content,
            // Phase 4: TASK-029 AI Merge Conflict Resolver
            cmd_git_merge_branch,
            cmd_git_get_conflict_data,
            cmd_git_resolve_conflict_hunk,
            cmd_git_ai_resolve_conflict,
            cmd_git_verify_merge_tests,
            cmd_git_complete_conflict_resolution,
            cmd_git_abort_merge,
            // Phase 4: TASK-030 Pre-Commit Secret Shield & Remote Sync Gateway
            cmd_shield_scan_staged_diff,
            cmd_shield_prepare_remote_sync,
            cmd_shield_execute_remote_sync,
            // Phase 4: TASK-031 DAP Session Debugger Engine
            cmd_dap_start_session,
            cmd_dap_stop_session,
            cmd_dap_step_over,
            cmd_dap_step_into,
            cmd_dap_step_out,
            cmd_dap_resume,
            cmd_dap_pause,
            cmd_dap_set_breakpoints,
            cmd_dap_get_breakpoints,
            cmd_dap_get_launch_configs,
            cmd_dap_save_launch_config,
            // Phase 4: TASK-032 DAP Inspector, Scope, Ghost Values & Watch
            cmd_dap_get_scopes,
            cmd_dap_get_variables,
            cmd_dap_get_stack_trace,
            cmd_dap_get_threads,
            cmd_dap_get_ghost_values,
            cmd_dap_evaluate_watch,
            cmd_dap_get_watch_expressions,
            cmd_dap_save_watch_expression,
            cmd_dap_delete_watch_expression,
            // Phase 4: TASK-033 Debug REPL & AI Crash Analyzer
            cmd_dap_repl_evaluate,
            cmd_dap_repl_get_completions,
            cmd_dap_intercept_crash,
            cmd_dap_analyze_crash_with_ai,
            cmd_dap_apply_crash_patch,
            cmd_dap_save_crash_rule,
            cmd_dap_get_crash_diagnostics,
            cmd_rules_list,
            cmd_rules_create,
            cmd_rules_update,
            cmd_rules_toggle,
            cmd_rules_delete,
            cmd_rules_parse_cursorrules,
            cmd_rules_export_json,
            // Phase 3: TASK-021..025 Commands
            cmd_indexer_start,
            cmd_indexer_pause,
            cmd_indexer_resume,
            cmd_indexer_get_status,
            cmd_indexer_semantic_search,
            cmd_rag_inspect_query,
            cmd_rag_estimate_context_budget,
            cmd_rules_detect_conflicts,
            cmd_rules_resolve_conflict,
            cmd_episodic_get_events,
            cmd_episodic_record_event,
            cmd_rules_vote,
            cmd_rules_sync_git,
            cmd_quick_open_match,
            cmd_quick_open_get_mru,
            cmd_quick_open_record_opened,
            cmd_quick_open_refresh_cache,
            cmd_palette_get_available_commands,
            cmd_palette_get_symbols,
            cmd_palette_search_checkpoints,
            // Customizations Hub (Antigravity Reference)
            cmd_customizations_list,
            cmd_customization_read_file,
            cmd_customization_save_skill,
            cmd_ssh_list_profiles,
            cmd_ssh_save_profile,
            cmd_ssh_delete_profile,
            cmd_ssh_test_connection,
            cmd_ssh_exec_command,
            // Phase 5: TASK-034 Scoped Settings Manager & Keybindings
            cmd_settings_get_effective,
            cmd_settings_save_scoped,
            cmd_settings_reset_key,
            cmd_settings_get_json_schema,
            cmd_settings_get_keybindings,
            cmd_settings_save_keybinding,
            cmd_settings_check_keybinding_conflicts,
            cmd_settings_get_monospace_fonts,
            // Phase 5: TASK-035 Model Hub Catalog, Air-Gapped Gateway & Web Reader
            cmd_model_hub_get_catalog,
            cmd_model_hub_get_recommendations,
            cmd_model_hub_request_consent,
            cmd_model_hub_submit_consent,
            cmd_model_hub_set_hf_token,
            cmd_model_hub_has_hf_token,
            cmd_model_hub_get_audit_log,
            cmd_model_hub_clear_audit_log,
            cmd_web_gateway_fetch_url,
            cmd_web_gateway_search,
            cmd_web_gateway_set_tavily_key,
            cmd_web_gateway_has_tavily_key,
            // Phase 5: TASK-036 Resumable 4-Chunk Downloader & Streaming SHA-256 Verifier
            cmd_download_get_tasks,
            cmd_download_start,
            cmd_download_pause,
            cmd_download_resume,
            cmd_download_cancel,
            cmd_download_clear_history,
            cmd_download_verify_sha256,
            // Phase 5: TASK-037 GGUF v2/v3 Binary Header Parser, Local Import & VRAM Fit
            cmd_gguf_parse_metadata,
            cmd_gguf_calculate_vram_fit,
            cmd_gguf_import_local_model,
            // Phase 5: TASK-038 Offline VSIX Installer, Air-Gapped Shield Audit & Sentinel Rollback
            cmd_plugins_list,
            cmd_plugins_audit_vsix,
            cmd_plugins_install_vsix,
            cmd_plugins_toggle_enabled,
            cmd_plugins_uninstall,
            cmd_plugins_rollback_checkpoint,
            cmd_plugins_list_checkpoints,
            // Phase 5: TASK-039 AI Skills Registry, Stdio MCP Manager & 3-Pool Worker Supervisor
            cmd_supervisor_get_ai_skills,
            cmd_supervisor_upsert_ai_skill,
            cmd_supervisor_toggle_ai_skill,
            cmd_supervisor_delete_ai_skill,
            cmd_supervisor_register_mcp_server,
            cmd_supervisor_list_mcp_servers,
            cmd_supervisor_invoke_mcp_tool,
            cmd_supervisor_get_processes,
            cmd_supervisor_restart_process,
            cmd_supervisor_kill_process,
            // Phase 5: TASK-040 Offline Project Templates (tar.zst) & Win32 Path Collision Resolver
            cmd_project_wizard_get_templates,
            cmd_project_wizard_validate_path,
            cmd_project_wizard_unpack_template,
            // Phase 5: TASK-041 AI Project Kickstart & Transactional Deployment Orchestrator
            cmd_project_wizard_start_ai_kickstart,
            cmd_project_wizard_abort_ai_kickstart,
            cmd_project_wizard_execute_deployment,
            cmd_project_wizard_cancel_deployment,
        ]);

    match builder.build(tauri::generate_context!()) {
        Ok(app) => app.run(|_app_handle, _event| {}),
        Err(err) => {
            eprintln!("[FATAL] Error while running LocalGhost IDE core: {err}");
            std::process::exit(1);
        }
    }
}
