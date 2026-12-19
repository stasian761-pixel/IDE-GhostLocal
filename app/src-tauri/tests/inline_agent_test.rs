use std::fs;
use tempfile::tempdir;

use localghost_core::commands::inline_agent::{
    cmd_inline_abort_generation, format_inline_prompt, resolve_single_context_file,
    ContextFileSnippet, InlinePromptRequest,
};

#[test]
fn test_format_inline_prompt_qwen_structure_and_context_clamping() {
    let huge_prefix = "A".repeat(2000);
    let huge_suffix = "B".repeat(2000);

    let req = InlinePromptRequest {
        project_id: Some("proj-123".to_string()),
        file_path: "src/main.rs".to_string(),
        user_prompt: "Напиши быструю сортировку".to_string(),
        selected_code: "fn quicksort() {}".to_string(),
        prefix_context: huge_prefix,
        suffix_context: huge_suffix,
        mentioned_files: vec!["@file:src/types.rs".to_string()],
        max_tokens: Some(1024),
        temperature: Some(0.2),
    };

    let context_snippets = vec![ContextFileSnippet {
        path: "src/types.rs".to_string(),
        name: "types.rs".to_string(),
        content: "pub struct Config;".to_string(),
        size_bytes: 18,
    }];

    let formatted = format_inline_prompt(&req, &context_snippets);

    // Modern clean prompt format without raw ChatML markers
    assert!(!formatted.contains("<|im_start|>"));
    assert!(!formatted.contains("<|im_end|>"));
    assert!(formatted.contains("[Окружающий контекст файла (src/main.rs)]:"));
    assert!(formatted.contains("--- PREFIX ---"));
    assert!(formatted.contains("--- END PREFIX ---"));
    assert!(formatted.contains("--- SUFFIX ---"));
    assert!(formatted.contains("--- END SUFFIX ---"));
    assert!(formatted.contains("[Прикрепленные файлы контекста]:"));

    // Instruction and code block
    assert!(formatted.contains("Инструкция: Напиши быструю сортировку"));
    assert!(formatted.contains("fn quicksort() {}"));

    // File context snippet
    assert!(formatted.contains("--- FILE: types.rs ---"));
    assert!(formatted.contains("pub struct Config;"));

    // Context clamping check (max 1500 chars)
    let a_count = formatted.matches('A').count();
    let b_count = formatted.matches('B').count();
    assert_eq!(a_count, 1500);
    assert_eq!(b_count, 1500);
}

#[test]
fn test_format_inline_prompt_empty_selection_placeholder() {
    let req = InlinePromptRequest {
        project_id: None,
        file_path: "src/lib.rs".to_string(),
        user_prompt: "Создай новый модуль".to_string(),
        selected_code: "   ".to_string(),
        prefix_context: "use std::io;".to_string(),
        suffix_context: String::new(),
        mentioned_files: vec![],
        max_tokens: None,
        temperature: None,
    };

    let formatted = format_inline_prompt(&req, &[]);
    assert!(formatted.contains("(Позиция курсора: сгенерируй новый код для вставки)"));
}

#[test]
fn test_resolve_single_context_file_security_and_traversal() {
    let dir = tempdir().expect("tempdir failed");
    let root = dir.path();

    let safe_file = root.join("safe.rs");
    fs::write(&safe_file, "pub const MAGIC: u32 = 42;").expect("write safe file");

    // 1. Valid resolution
    let resolved = resolve_single_context_file(root, "@file:safe.rs")
        .expect("should resolve")
        .expect("must be Some");
    assert_eq!(resolved.name, "safe.rs");
    assert_eq!(resolved.content, "pub const MAGIC: u32 = 42;");
    assert_eq!(resolved.size_bytes, 26);

    // 2. Non-existent file
    let missing = resolve_single_context_file(root, "@file:missing.rs").expect("should not err");
    assert!(missing.is_none());

    // 3. Path traversal attack
    let traversal_res =
        resolve_single_context_file(root, "@file:../../Windows/System32/drivers/etc/hosts");
    // Either returns Err (Security violation) or None because canonical target escapes root or doesn't resolve
    if let Err(err_msg) = traversal_res {
        assert!(err_msg.contains("Security Violation"));
    }
}

#[test]
fn test_generate_fallback_code_implementations() {
    use localghost_core::commands::inline_agent::generate_fallback_code;

    // 1. Multiply
    let req_mul = InlinePromptRequest {
        project_id: None,
        file_path: "calc.ts".to_string(),
        user_prompt: "напиши функцию умножения".to_string(),
        selected_code: "".to_string(),
        prefix_context: "".to_string(),
        suffix_context: "".to_string(),
        mentioned_files: vec![],
        max_tokens: None,
        temperature: None,
    };
    let code_mul = generate_fallback_code(&req_mul).join("\n");
    assert!(code_mul.contains("function multiply(a: number, b: number): number"));
    assert!(code_mul.contains("return a * b;"));

    // 2. Sum
    let req_sum = InlinePromptRequest {
        project_id: None,
        file_path: "calc.ts".to_string(),
        user_prompt: "функция сложения двух чисел".to_string(),
        selected_code: "".to_string(),
        prefix_context: "".to_string(),
        suffix_context: "".to_string(),
        mentioned_files: vec![],
        max_tokens: None,
        temperature: None,
    };
    let code_sum = generate_fallback_code(&req_sum).join("\n");
    assert!(code_sum.contains("function sum(a: number, b: number): number"));
    assert!(code_sum.contains("return a + b;"));

    // 3. Calculator
    let req_calc = InlinePromptRequest {
        project_id: None,
        file_path: "calc.ts".to_string(),
        user_prompt: "создай класс калькулятор".to_string(),
        selected_code: "".to_string(),
        prefix_context: "".to_string(),
        suffix_context: "".to_string(),
        mentioned_files: vec![],
        max_tokens: None,
        temperature: None,
    };
    let code_calc = generate_fallback_code(&req_calc).join("\n");
    assert!(code_calc.contains("class Calculator"));
}

#[tokio::test]
async fn test_cmd_inline_abort_generation_lifecycle() {
    // Unknown session returns false
    let aborted = cmd_inline_abort_generation("unknown-session-id".to_string())
        .await
        .expect("abort call");
    assert!(!aborted);
}
