use localghost_core::commands::dap_engine::{
    get_breakpoints_impl, get_launch_configs_impl, pause_impl, resume_impl,
    save_launch_config_impl, set_breakpoints_impl, start_dap_session_impl, step_into_impl,
    step_out_impl, step_over_impl, stop_dap_session_impl, BreakpointKind, DapExecutionState,
    DebugAdapterType, DebugBreakpoint, DebugLaunchConfig, DebugRequestType,
};

#[test]
fn test_default_launch_configs_generation() {
    let project_id = "test-proj-defaults";
    let configs = get_launch_configs_impl(project_id).expect("Failed to get launch configs");

    assert!(
        configs.len() >= 2,
        "Expected at least 2 default launch configs, found {}",
        configs.len()
    );

    let has_node = configs
        .iter()
        .any(|c| c.adapter_type == DebugAdapterType::Node);
    let has_lldb = configs
        .iter()
        .any(|c| c.adapter_type == DebugAdapterType::Lldb);

    assert!(has_node, "Expected default Node.js launch config");
    assert!(has_lldb, "Expected default Rust LLDB launch config");
}

#[test]
fn test_dap_session_lifecycle_and_stepping() {
    let project_id = "test-proj-lifecycle";
    let configs = get_launch_configs_impl(project_id).expect("Failed to get launch configs");
    let target_cfg = &configs[0];

    // 1. Start Session
    let start_status =
        start_dap_session_impl(project_id, &target_cfg.id).expect("Failed to start DAP session");
    assert!(start_status.is_active);
    assert!(start_status.memory_used_bytes > 0);
    assert_eq!(start_status.session_name, target_cfg.name);

    // 2. Step Over (F10)
    let initial_line = start_status.current_line.unwrap_or(1);
    let step_status = step_over_impl(project_id).expect("Failed to step over");
    assert_eq!(
        step_status.state,
        DapExecutionState::PausedOnStep,
        "Expected state PausedOnStep"
    );
    assert_eq!(step_status.current_line, Some(initial_line + 1));

    // 3. Step Into (F11)
    let step_into_status = step_into_impl(project_id).expect("Failed to step into");
    assert_eq!(step_into_status.current_line, Some(initial_line + 2));

    // 4. Step Out (Shift+F11)
    let step_out_status = step_out_impl(project_id).expect("Failed to step out");
    assert_eq!(step_out_status.current_line, Some(initial_line + 1));

    // 5. Pause & Resume
    let paused_status = pause_impl(project_id).expect("Failed to pause");
    assert_eq!(paused_status.state, DapExecutionState::PausedOnStep);

    let resumed_status = resume_impl(project_id).expect("Failed to resume");
    assert_eq!(resumed_status.state, DapExecutionState::Running);

    // 6. Stop Session (Shift+F5)
    let stop_result = stop_dap_session_impl(project_id).expect("Failed to stop DAP session");
    assert!(stop_result);
}

#[test]
fn test_breakpoints_management() {
    let project_id = "test-proj-breakpoints";
    let file_path = "src/calculator.rs";

    let bp1 = DebugBreakpoint {
        id: "bp-calc-10".to_string(),
        project_id: project_id.to_string(),
        file_path: file_path.to_string(),
        line_number: 10,
        column_number: None,
        is_enabled: true,
        kind: BreakpointKind::Standard,
        condition_expression: None,
        hit_condition: None,
        log_message: None,
        is_verified: false,
    };

    let bp2 = DebugBreakpoint {
        id: "bp-calc-25".to_string(),
        project_id: project_id.to_string(),
        file_path: file_path.to_string(),
        line_number: 25,
        column_number: None,
        is_enabled: true,
        kind: BreakpointKind::Conditional,
        condition_expression: Some("total > 100".to_string()),
        hit_condition: None,
        log_message: None,
        is_verified: false,
    };

    // Set breakpoints
    let saved = set_breakpoints_impl(project_id, file_path, vec![bp1.clone(), bp2.clone()])
        .expect("Failed to set breakpoints");
    assert_eq!(saved.len(), 2);
    assert!(saved[0].is_verified);
    assert!(saved[1].is_verified);

    // Get breakpoints
    let retrieved = get_breakpoints_impl(project_id).expect("Failed to retrieve breakpoints");
    assert_eq!(retrieved.len(), 2);
    assert!(retrieved.iter().any(|b| b.line_number == 10));
    assert!(retrieved.iter().any(|b| b.line_number == 25));

    // Start session with breakpoints set - should pause on the first breakpoint
    let configs = get_launch_configs_impl(project_id).expect("Failed to get launch configs");
    let session =
        start_dap_session_impl(project_id, &configs[0].id).expect("Failed to start DAP session");
    assert_eq!(session.state, DapExecutionState::PausedOnBreakpoint);
    assert_eq!(session.current_line, Some(10));
    assert_eq!(session.current_file, Some(file_path.to_string()));

    // Cleanup session
    stop_dap_session_impl(project_id).expect("Failed to stop DAP session");
}

#[test]
fn test_save_custom_launch_config() {
    let project_id = "test-proj-custom-config";

    let custom_cfg = DebugLaunchConfig {
        id: "cfg-custom-py".to_string(),
        project_id: project_id.to_string(),
        name: "Custom Python AI Server".to_string(),
        adapter_type: DebugAdapterType::Python,
        request_type: DebugRequestType::Launch,
        program: "server.py".to_string(),
        runtime_executable: Some("python3".to_string()),
        runtime_args: Some(vec!["-u".to_string()]),
        args: Some(vec!["--port=8080".to_string()]),
        cwd: Some("${workspaceFolder}".to_string()),
        port: Some(8080),
    };

    let saved = save_launch_config_impl(project_id, custom_cfg.clone())
        .expect("Failed to save launch config");
    assert_eq!(saved.name, "Custom Python AI Server");

    let all_configs =
        get_launch_configs_impl(project_id).expect("Failed to retrieve launch configs");
    let found = all_configs.iter().find(|c| c.id == "cfg-custom-py");
    assert!(
        found.is_some(),
        "Custom launch config was not found in list"
    );
    assert_eq!(found.unwrap().adapter_type, DebugAdapterType::Python);
}
