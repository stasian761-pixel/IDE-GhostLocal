use localghost_core::commands::diff_viewer::{
    apply_selected_hunks_impl, compute_hunks_impl, DiffChangeTag,
};

#[test]
fn test_compute_hunks_identical_content() {
    let content = "fn main() {\n    println!(\"Hello world\");\n}\n";
    let res = compute_hunks_impl(content, content, "src/main.rs");

    assert_eq!(res.file_path, "src/main.rs");
    assert_eq!(res.total_additions, 0);
    assert_eq!(res.total_deletions, 0);
    assert!(res.hunks.is_empty());
}

#[test]
fn test_compute_hunks_basic_diff() {
    let old = "line 1\nline 2\nline 3\n";
    let new = "line 1\nline 2 modified\nline 3\nline 4\n";

    let res = compute_hunks_impl(old, new, "test.txt");

    assert_eq!(res.file_path, "test.txt");
    assert_eq!(res.total_deletions, 1);
    assert_eq!(res.total_additions, 2);
    assert!(!res.hunks.is_empty());

    let hunk = &res.hunks[0];
    assert_eq!(hunk.id, "hunk-1");
    // Verify changes exist in hunk
    let deleted = hunk.lines.iter().find(|l| l.tag == DiffChangeTag::Delete);
    assert!(deleted.is_some());
    assert_eq!(deleted.unwrap().content, "line 2");

    let inserted = hunk
        .lines
        .iter()
        .filter(|l| l.tag == DiffChangeTag::Insert)
        .count();
    assert_eq!(inserted, 2);
}

#[test]
fn test_intra_line_differences() {
    let old = "let total_sum = compute(a, b);";
    let new = "let total_sum = calculate(a, b);";

    let res = compute_hunks_impl(old, new, "test.rs");

    assert_eq!(res.hunks.len(), 1);
    let hunk = &res.hunks[0];

    let del_line = hunk
        .lines
        .iter()
        .find(|l| l.tag == DiffChangeTag::Delete)
        .unwrap();
    let ins_line = hunk
        .lines
        .iter()
        .find(|l| l.tag == DiffChangeTag::Insert)
        .unwrap();

    // Check intra-line sub_chunks
    assert!(!del_line.sub_chunks.is_empty());
    assert!(!ins_line.sub_chunks.is_empty());

    let del_word = del_line
        .sub_chunks
        .iter()
        .find(|sc| sc.text.contains("compute"));
    assert!(del_word.is_some());
    assert_eq!(del_word.unwrap().tag, DiffChangeTag::Delete);

    let ins_word = ins_line
        .sub_chunks
        .iter()
        .find(|sc| sc.text.contains("calculate"));
    assert!(ins_word.is_some());
    assert_eq!(ins_word.unwrap().tag, DiffChangeTag::Insert);
}

#[test]
fn test_apply_selected_hunks_selective_cherry_pick() {
    let original = "fn a() {\n    return 1;\n}\n\n// Spacer\n// Spacer\n// Spacer\n// Spacer\nfn b() {\n    return 2;\n}\n";
    let modified = "fn a() {\n    return 10;\n}\n\n// Spacer\n// Spacer\n// Spacer\n// Spacer\nfn b() {\n    return 20;\n}\n";

    let diff = compute_hunks_impl(original, modified, "math.rs");
    assert_eq!(
        diff.hunks.len(),
        2,
        "Expected 2 separate hunks due to spacer lines"
    );

    // Case 1: Accept hunk-1 only
    let merged_hunk1 =
        apply_selected_hunks_impl(original, modified, &["hunk-1".to_string()]).unwrap();
    assert!(
        merged_hunk1.contains("return 10;"),
        "hunk-1 changes should be applied"
    );
    assert!(
        merged_hunk1.contains("return 2;"),
        "hunk-2 changes should NOT be applied"
    );

    // Case 2: Accept hunk-2 only
    let merged_hunk2 =
        apply_selected_hunks_impl(original, modified, &["hunk-2".to_string()]).unwrap();
    assert!(
        merged_hunk2.contains("return 1;"),
        "hunk-1 changes should NOT be applied"
    );
    assert!(
        merged_hunk2.contains("return 20;"),
        "hunk-2 changes should be applied"
    );

    // Case 3: Accept none
    let merged_none = apply_selected_hunks_impl(original, modified, &[]).unwrap();
    assert_eq!(merged_none, original);

    // Case 4: Accept both
    let merged_all = apply_selected_hunks_impl(
        original,
        modified,
        &["hunk-1".to_string(), "hunk-2".to_string()],
    )
    .unwrap();
    assert_eq!(merged_all, modified);
}

#[test]
fn test_apply_selected_hunks_crlf_preservation() {
    let original = "line 1\r\nline 2\r\nline 3\r\n";
    let modified = "line 1\r\nline 2 modified\r\nline 3\r\n";

    let merged = apply_selected_hunks_impl(original, modified, &["hunk-1".to_string()]).unwrap();
    assert!(merged.contains("\r\n"), "Should preserve CRLF line endings");
    assert_eq!(merged, modified);
}
