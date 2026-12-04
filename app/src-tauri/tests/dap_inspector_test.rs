use localghost_core::commands::dap_inspector::{
    delete_watch_expression_impl, evaluate_watch_impl, get_ghost_values_impl, get_scopes_impl,
    get_stack_trace_impl, get_threads_impl, get_variables_impl, get_watch_expressions_impl,
    save_watch_expression_impl,
};

#[test]
fn test_get_scopes_and_variables() {
    let project_id = "test-scope-proj";

    // 1. Get Scopes
    let scopes = get_scopes_impl(project_id, 1).expect("Failed to get scopes");
    assert_eq!(scopes.len(), 3, "Expected 3 scopes: Local, Closure, Global");
    assert_eq!(scopes[0].name, "Local");
    assert_eq!(scopes[0].variables_reference, 1001);

    // 2. Get Local Variables (ref 1001)
    let locals = get_variables_impl(project_id, 1001).expect("Failed to get local variables");
    assert!(locals.len() >= 4);

    let price_var = locals.iter().find(|v| v.name == "price");
    assert!(price_var.is_some());
    assert_eq!(price_var.unwrap().value, "1200.50");
    assert_eq!(price_var.unwrap().var_type, Some("number".to_string()));

    let item_var = locals.iter().find(|v| v.name == "item");
    assert!(item_var.is_some());
    assert_eq!(item_var.unwrap().variables_reference, 2001);

    // 3. Get Nested Child Properties of Item (ref 2001)
    let item_children =
        get_variables_impl(project_id, 2001).expect("Failed to get child properties");
    assert_eq!(item_children.len(), 2);
    let title_prop = item_children.iter().find(|c| c.name == "title");
    assert!(title_prop.is_some());
    assert_eq!(title_prop.unwrap().value, "\"Laptop\"");
}

#[test]
fn test_stack_trace_skip_files_filtering() {
    let project_id = "test-stack-proj";

    let frames = get_stack_trace_impl(project_id, None).expect("Failed to get stack trace");
    assert!(frames.len() >= 3);

    // User frame
    let user_frame = frames.iter().find(|f| f.name == "calculateMargin");
    assert!(user_frame.is_some());
    assert!(
        user_frame.unwrap().is_user_code,
        "calculateMargin should be classified as user code"
    );

    // Internal system frame
    let sys_frame = frames
        .iter()
        .find(|f| f.name == "processTicksAndRejections");
    assert!(sys_frame.is_some());
    assert!(
        !sys_frame.unwrap().is_user_code,
        "internal node frame should have is_user_code = false"
    );
}

#[test]
fn test_threads_inspection() {
    let project_id = "test-threads-proj";

    let threads = get_threads_impl(project_id).expect("Failed to get threads");
    assert!(threads.len() >= 2);

    let main_thread = threads.iter().find(|t| t.id == 1);
    assert!(main_thread.is_some());
    assert!(main_thread.unwrap().is_active);
}

#[test]
fn test_ghost_values_generation() {
    let project_id = "test-ghost-proj";

    let annotations =
        get_ghost_values_impl(project_id, "src/calc.ts", 42).expect("Failed to get ghost values");
    assert_eq!(annotations.len(), 1);
    assert_eq!(annotations[0].line_number, 42);
    assert!(
        annotations[0].display_text.contains("price = 1200.50"),
        "Expected display text to contain variable assignment, got: {}",
        annotations[0].display_text
    );
}

#[test]
fn test_watch_expressions_lifecycle() {
    let project_id = "test-watch-proj";

    // 1. Get default list
    let initial = get_watch_expressions_impl(project_id).expect("Failed to get watch expressions");
    assert!(initial.len() >= 2);

    // 2. Evaluate expression
    let eval_result =
        evaluate_watch_impl(project_id, "price * quantity", None).expect("Failed to evaluate");
    assert_eq!(eval_result.result_value, Some("3601.50".to_string()));

    // 3. Save new watch expression
    let saved = save_watch_expression_impl(project_id, "total * 1.2").expect("Failed to save");
    assert_eq!(saved.result_value, Some("4321.80".to_string()));

    let updated_list =
        get_watch_expressions_impl(project_id).expect("Failed to get updated watch list");
    assert!(updated_list.iter().any(|w| w.id == saved.id));

    // 4. Delete watch expression
    let deleted =
        delete_watch_expression_impl(project_id, &saved.id).expect("Failed to delete expression");
    assert!(deleted);

    let final_list =
        get_watch_expressions_impl(project_id).expect("Failed to get final watch list");
    assert!(!final_list.iter().any(|w| w.id == saved.id));
}
