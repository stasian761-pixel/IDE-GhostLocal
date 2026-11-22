use localghost_core::commands::subagents::{
    censor_secrets, cmd_pipeline_abort, parse_test_output,
};

#[test]
fn test_censor_secrets_api_keys_and_passwords() {
    let input = r#"
        Configuring environment:
        OPENAI_KEY=sk-abcdef1234567890abcdef1234567890
        GITHUB_TOKEN=ghp_0123456789abcdef0123456789abcdef0123
        GITLAB_TOKEN=glpat-0123456789abcdef0123456789abcdef
        HF_TOKEN=hf_abcdef0123456789abcdef0123456789ab
        AWS_ACCESS_KEY=AKIA1234567890ABCDEF
        password = "SuperSecretPassword123!"
        api_key: 'custom-api-secret-value'
        SAFE_VARIABLE=regular_value_42
    "#;

    let censored = censor_secrets(input);

    assert!(!censored.contains("sk-abcdef1234567890abcdef1234567890"));
    assert!(!censored.contains("ghp_0123456789abcdef0123456789abcdef0123"));
    assert!(!censored.contains("glpat-0123456789abcdef0123456789abcdef"));
    assert!(!censored.contains("hf_abcdef0123456789abcdef0123456789ab"));
    assert!(!censored.contains("AKIA1234567890ABCDEF"));
    assert!(!censored.contains("SuperSecretPassword123!"));
    assert!(!censored.contains("custom-api-secret-value"));

    assert!(censored.contains("[REDACTED]"));
    assert!(censored.contains("SAFE_VARIABLE=regular_value_42"));
}

#[test]
fn test_censor_secrets_private_key_blocks() {
    let input = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0m...\n-----END RSA PRIVATE KEY-----\nother text";
    let censored = censor_secrets(input);

    assert!(!censored.contains("MIIEowIBAAKCAQEA0m..."));
    assert!(censored.contains("[REDACTED_PRIVATE_KEY]"));
    assert!(censored.contains("other text"));
}

#[test]
fn test_parse_test_output_vitest_green() {
    let stdout = r#"
        ✓ src/calc.test.ts (4 tests) 15ms
        Test Files  1 passed (1)
             Tests  4 passed (4)
          Duration  1.25s (transform 20ms, setup 0ms, collect 30ms, tests 15ms)
    "#;

    let report = parse_test_output(stdout, "");

    assert_eq!(report.total_tests, 4);
    assert_eq!(report.passed_tests, 4);
    assert_eq!(report.failed_tests, 0);
    assert_eq!(report.execution_time_ms, 1250);
    assert!(report.error_stack_summary.is_none());
}

#[test]
fn test_parse_test_output_vitest_red() {
    let stdout = r#"
        FAIL src/components/calc.test.tsx > Calculator > adds numbers correctly
        AssertionError: expected 5 to be 4
        Test Files  1 failed (1)
             Tests  1 failed | 3 passed (4)
          Duration  450ms
    "#;

    let report = parse_test_output(stdout, "");

    assert_eq!(report.total_tests, 4);
    assert_eq!(report.passed_tests, 3);
    assert_eq!(report.failed_tests, 1);
    assert_eq!(report.execution_time_ms, 450);
    assert!(report.error_stack_summary.is_some());
    let err_summary = report.error_stack_summary.unwrap();
    assert!(err_summary.contains("FAIL"));
    assert!(err_summary.contains("AssertionError"));
}

#[test]
fn test_parse_test_output_cargo_test() {
    let stdout = r#"
        running 4 tests
        test test_one ... ok
        test test_two ... ok
        test test_three ... ok
        test test_four ... FAILED

        failures:
            test_four

        test result: FAILED. 3 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.45s
    "#;

    let report = parse_test_output(stdout, "");

    assert_eq!(report.total_tests, 4);
    assert_eq!(report.passed_tests, 3);
    assert_eq!(report.failed_tests, 1);
    assert_eq!(report.execution_time_ms, 450);
    assert!(report.error_stack_summary.is_some());
}

#[tokio::test]
async fn test_cmd_pipeline_abort_lifecycle() {
    let non_existent_session = "non-existent-session-id-123".to_string();
    let aborted = cmd_pipeline_abort(non_existent_session).await.unwrap();
    assert!(!aborted);
}

#[test]
fn test_generate_subagent_fallback_code() {
    use localghost_core::commands::subagents::generate_subagent_fallback_code;

    let sum_code = generate_subagent_fallback_code("напиши функцию сложения двух чисел");
    assert!(sum_code.contains("export function sum(a: number, b: number): number"));
    assert!(sum_code.contains("return a + b;"));

    let mul_code = generate_subagent_fallback_code("функция умножения");
    assert!(mul_code.contains("export function multiply(a: number, b: number): number"));
    assert!(mul_code.contains("return a * b;"));

    let calc_code = generate_subagent_fallback_code("создай калькулятор");
    assert!(calc_code.contains("export class Calculator"));
}
