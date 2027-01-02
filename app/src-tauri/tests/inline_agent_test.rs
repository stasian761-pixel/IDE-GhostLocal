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
fn test_parse_inline_sse_lines_preserves_split_chunks() {
    use localghost_core::commands::inline_agent::parse_inline_sse_lines;

    let mut buf = String::from(
        "data: {\"choices\":[{\"delta\":{\"content\":\"let \"}}]}\ndata:{\"choices\":[{\"del",
    );
    let (part1, done1) = parse_inline_sse_lines(&mut buf);
    assert_eq!(part1, vec!["let ".to_string()]);
    assert!(!done1);

    buf.push_str("ta\":{\"content\":\"x = 1;\"}}]}\ndata: [DONE]\n");
    let (part2, done2) = parse_inline_sse_lines(&mut buf);
    assert_eq!(part2, vec!["x = 1;".to_string()]);
    assert!(done2);
}

#[tokio::test]
async fn test_send_inline_completion_request_reports_unreachable_server_honestly() {
    use localghost_core::commands::inline_agent::{
        build_inline_request_body, send_inline_completion_request,
    };

    let req = InlinePromptRequest {
        project_id: None,
        file_path: "calc.ts".to_string(),
        user_prompt: "напиши функцию умножения".to_string(),
        selected_code: String::new(),
        prefix_context: String::new(),
        suffix_context: String::new(),
        mentioned_files: vec![],
        max_tokens: None,
        temperature: None,
    };
    let body = build_inline_request_body("prompt", &req);
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_millis(300))
        .timeout(std::time::Duration::from_secs(1))
        .build()
        .expect("client");

    let err =
        send_inline_completion_request(&client, "http://127.0.0.1:1/v1/chat/completions", &body)
            .await
            .expect_err("unreachable endpoint must return honest Err");
    assert!(err.contains("llama-server"));
}

#[tokio::test]
async fn test_cmd_inline_abort_generation_lifecycle() {
    // Unknown session returns false
    let aborted = cmd_inline_abort_generation("unknown-session-id".to_string())
        .await
        .expect("abort call");
    assert!(!aborted);
}
