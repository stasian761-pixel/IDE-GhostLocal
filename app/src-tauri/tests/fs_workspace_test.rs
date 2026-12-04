use localghost_core::commands::fs_workspace::{
    create_file_impl, delete_path_impl, get_directory_tree_impl, read_file_impl, rename_path_impl,
    write_file_atomic_impl, FileWritePayload,
};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

fn create_temp_test_dir(prefix: &str) -> PathBuf {
    let mut dir = std::env::temp_dir();
    dir.push(format!("localghost_fs_test_{}_{}", prefix, Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("Failed to create temp test directory");
    dir
}

#[test]
fn test_get_directory_tree_filtering_and_sorting() {
    let temp_dir = create_temp_test_dir("tree_filter");

    // Create directories
    let src_dir = temp_dir.join("src");
    let node_modules_dir = temp_dir.join("node_modules");
    let git_dir = temp_dir.join(".git");
    fs::create_dir_all(&src_dir).unwrap();
    fs::create_dir_all(&node_modules_dir).unwrap();
    fs::create_dir_all(&git_dir).unwrap();

    // Create files
    fs::write(src_dir.join("main.rs"), "fn main() {}\n").unwrap();
    fs::write(src_dir.join("lib.rs"), "pub mod api;\n").unwrap();
    fs::write(node_modules_dir.join("package.json"), "{}").unwrap();
    fs::write(git_dir.join("HEAD"), "ref: refs/heads/main").unwrap();
    fs::write(temp_dir.join("Cargo.toml"), "[package]\nname = \"demo\"\n").unwrap();
    fs::write(temp_dir.join("README.md"), "# Demo Project\n").unwrap();

    let tree = get_directory_tree_impl(&temp_dir.to_string_lossy(), Some(5))
        .expect("Failed to read directory tree");

    assert!(tree.is_dir);
    let children = tree.children.expect("Children must be present");

    // Verify excluded directories: node_modules and .git must not appear
    let names: Vec<String> = children.iter().map(|c| c.name.clone()).collect();
    assert!(!names.contains(&"node_modules".to_string()));
    assert!(!names.contains(&".git".to_string()));

    // Directories must come first: 'src' before files
    assert_eq!(children[0].name, "src");
    assert!(children[0].is_dir);

    // Inside 'src', files must be present
    let src_children = children[0].children.as_ref().expect("src children present");
    let src_names: Vec<String> = src_children.iter().map(|c| c.name.clone()).collect();
    assert!(src_names.contains(&"lib.rs".to_string()));
    assert!(src_names.contains(&"main.rs".to_string()));

    let _ = fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_read_file_and_line_endings() {
    let temp_dir = create_temp_test_dir("read_file");

    let crlf_file = temp_dir.join("crlf.txt");
    let lf_file = temp_dir.join("lf.txt");

    fs::write(&crlf_file, "Line 1\r\nLine 2\r\n").unwrap();
    fs::write(&lf_file, "Line 1\nLine 2\n").unwrap();

    let res_crlf = read_file_impl(&crlf_file.to_string_lossy()).expect("Read CRLF failed");
    assert_eq!(res_crlf.line_ending, "CRLF");
    assert!(res_crlf.content.contains("Line 1"));
    assert!(res_crlf.mtime_ms > 0);

    let res_lf = read_file_impl(&lf_file.to_string_lossy()).expect("Read LF failed");
    assert_eq!(res_lf.line_ending, "LF");

    // Missing file must fail
    let err = read_file_impl(&temp_dir.join("not_found.txt").to_string_lossy());
    assert!(err.is_err());

    let _ = fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_write_file_atomic_and_stale_mtime_conflict() {
    let temp_dir = create_temp_test_dir("write_atomic");
    let target_file = temp_dir.join("code.ts");

    // 1. Initial atomic write
    let payload = FileWritePayload {
        file_path: target_file.to_string_lossy().to_string(),
        content: "export const answer = 42;\n".to_string(),
        expected_mtime_ms: None,
    };
    let initial_mtime = write_file_atomic_impl(payload).expect("Initial write failed");
    assert!(initial_mtime > 0);

    // Verify file content on disk
    let read_back = fs::read_to_string(&target_file).expect("File must exist");
    assert_eq!(read_back, "export const answer = 42;\n");

    // 2. Successful subsequent atomic write with matching mtime
    let payload_update = FileWritePayload {
        file_path: target_file.to_string_lossy().to_string(),
        content: "export const answer = 43;\n".to_string(),
        expected_mtime_ms: Some(initial_mtime),
    };
    let updated_mtime = write_file_atomic_impl(payload_update).expect("Update write failed");
    assert!(updated_mtime >= initial_mtime);

    // 3. Stale file conflict: expected_mtime_ms is far in the past
    let stale_payload = FileWritePayload {
        file_path: target_file.to_string_lossy().to_string(),
        content: "export const answer = 999;\n".to_string(),
        expected_mtime_ms: Some(initial_mtime.saturating_sub(5000)),
    };
    let stale_err = write_file_atomic_impl(stale_payload);
    assert!(stale_err.is_err());
    assert!(stale_err.unwrap_err().contains("ERR_STALE_FILE_CONFLICT"));

    let _ = fs::remove_dir_all(&temp_dir);
}

#[test]
fn test_create_rename_and_delete_operations() {
    let temp_dir = create_temp_test_dir("crud_ops");
    let file_path = temp_dir.join("new_component.tsx");
    let renamed_path = temp_dir.join("renamed_component.tsx");

    // 1. Create file
    let created = create_file_impl(&file_path.to_string_lossy(), false).expect("Create failed");
    assert!(created);
    assert!(file_path.exists());

    // 2. Rename file
    let renamed = rename_path_impl(
        &file_path.to_string_lossy(),
        &renamed_path.to_string_lossy(),
    )
    .expect("Rename failed");
    assert!(renamed);
    assert!(!file_path.exists());
    assert!(renamed_path.exists());

    // 3. Delete file
    let deleted = delete_path_impl(&renamed_path.to_string_lossy(), false).expect("Delete failed");
    assert!(deleted);
    assert!(!renamed_path.exists());

    let _ = fs::remove_dir_all(&temp_dir);
}
