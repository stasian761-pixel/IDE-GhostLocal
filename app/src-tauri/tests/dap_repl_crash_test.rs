use localghost_core::commands::dap_repl_crash::{
    analyze_crash_with_ai_impl, apply_crash_patch_impl, get_crash_diagnostics_impl,
    intercept_crash_impl, repl_evaluate_impl, repl_get_completions_impl, save_crash_rule_impl,
};

#[test]
fn test_repl_evaluate_and_performance() {
    let project_id = "test-repl-proj";

    // 1. Math calculation
    let res_math =
        repl_evaluate_impl(project_id, None, "price * quantity").expect("Math eval should succeed");
    assert_eq!(res_math.result, "3601.50");
    assert_eq!(res_math.result_type, Some("number".to_string()));
    assert!(!res_math.is_error);
    assert!(
        res_math.execution_time_ms <= 50,
        "REPL evaluation took too long: {} ms",
        res_math.execution_time_ms
    );

    // 2. Object property access
    let res_obj =
        repl_evaluate_impl(project_id, None, "item.title").expect("Object eval should succeed");
    assert_eq!(res_obj.result, "\"Laptop\"");
    assert_eq!(res_obj.result_type, Some("string".to_string()));
    assert!(!res_obj.is_error);

    // 3. Error expression
    let res_err =
        repl_evaluate_impl(project_id, None, "undefinedVar").expect("Error eval should return Ok");
    assert!(res_err.is_error);
    assert!(res_err.result.contains("ReferenceError"));
    assert_eq!(res_err.result_type, Some("error".to_string()));

    // 4. Empty expression
    let res_empty = repl_evaluate_impl(project_id, None, "").expect("Empty eval should succeed");
    assert_eq!(res_empty.result, "undefined");
}

#[test]
fn test_repl_get_completions() {
    let project_id = "test-repl-proj";

    // Empty text returns all suggestions
    let all =
        repl_get_completions_impl(project_id, None, "", 0).expect("Failed to get all completions");
    assert!(all.len() >= 5);

    // Filter by prefix "pri" -> should include "price"
    let filtered_price = repl_get_completions_impl(project_id, None, "pri", 3)
        .expect("Failed to get completions for pri");
    assert_eq!(filtered_price.len(), 1);
    assert_eq!(filtered_price[0].label, "price");
    assert_eq!(filtered_price[0].kind, "variable");

    // Filter by "disc" -> should include "isDiscountApplied"
    let filtered_disc = repl_get_completions_impl(project_id, None, "disc", 4)
        .expect("Failed to get completions for disc");
    assert!(filtered_disc.iter().any(|c| c.label == "isDiscountApplied"));
}

#[test]
fn test_intercept_crash_and_ai_analysis() {
    let project_id = "test-crash-proj-1";

    let snapshot = intercept_crash_impl(
        project_id,
        "TypeError",
        "Cannot read properties of undefined (reading 'rate')",
        "src/utils/pricing.ts",
        42,
        "TypeError: Cannot read properties of undefined (reading 'rate')\n    at calculate (pricing.ts:42:15)",
    )
    .expect("Intercepting crash should succeed");

    assert!(snapshot.id.starts_with("crash-"));
    assert_eq!(snapshot.exception_type, "TypeError");
    assert_eq!(snapshot.line_number, 42);
    assert!(snapshot.surrounding_code.contains("pricing.ts:42"));
    assert!(snapshot.root_cause_analysis.is_none());
    assert!(snapshot.proposed_patch_diff.is_none());

    // Trigger AI analysis
    let analyzed = analyze_crash_with_ai_impl(project_id, &snapshot.id)
        .expect("AI analysis of crash should succeed");

    assert!(analyzed.root_cause_analysis.is_some());
    let root_cause = analyzed.root_cause_analysis.unwrap();
    assert!(root_cause.contains("discount"));

    assert!(analyzed.proposed_patch_diff.is_some());
    let patch = analyzed.proposed_patch_diff.unwrap();
    assert!(patch.contains("pricing.ts"));
    assert!(patch.contains("item.discount?.rate ?? 0"));
}

#[test]
fn test_apply_crash_patch_and_save_rule() {
    let project_id = "test-crash-proj-2";

    let snapshot = intercept_crash_impl(
        project_id,
        "NullReferenceException",
        "Object discount is null or undefined",
        "src/core/calc.ts",
        18,
        "stack trace dummy",
    )
    .expect("Intercepting crash should succeed");

    // Apply patch
    let apply_res = apply_crash_patch_impl(project_id, &snapshot.id)
        .expect("Applying crash patch should succeed");
    assert!(apply_res.success);
    assert_eq!(apply_res.applied_files, vec!["src/core/calc.ts"]);
    assert!(apply_res.message.contains("src/core/calc.ts"));

    // Save rule to learned_rules
    let rule_saved = save_crash_rule_impl(
        project_id,
        &snapshot.id,
        "Defensive check for discount",
        "Use optional chaining and null coalescing",
    )
    .expect("Saving crash rule should succeed");
    assert!(rule_saved);

    // Verify retrieval of diagnostics list
    let list = get_crash_diagnostics_impl(project_id).expect("Should list crash diagnostics");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, snapshot.id);
}
