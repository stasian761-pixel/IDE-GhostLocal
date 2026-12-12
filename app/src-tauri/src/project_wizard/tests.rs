use std::fs;
use std::path::Path;
use std::time::Instant;

use tar::{Builder, EntryType, Header};

use super::models::{ProjectInitFlags, ValidatePathRequest};
use super::path_validator::{
    is_forbidden_system_path, is_valid_project_name, resolve_collision_name, validate_project_path,
};
use super::templates::{
    build_template_tar_zst, get_available_templates, unpack_project_template,
    unpack_tar_zst_safely, unpack_tar_zst_with_limit,
};

fn build_raw_tar_zst_with_path(raw_path: &str, payload: &[u8]) -> Vec<u8> {
    let mut tar_bytes = Vec::new();
    let mut header = [0u8; 512];
    let path_bytes = raw_path.as_bytes();
    header[..path_bytes.len()].copy_from_slice(path_bytes);
    header[100..108].copy_from_slice(b"0000644\0");
    header[108..116].copy_from_slice(b"0000000\0");
    header[116..124].copy_from_slice(b"0000000\0");
    let size_octal = format!("{:011o}\0", payload.len());
    header[124..136].copy_from_slice(size_octal.as_bytes());
    header[136..148].copy_from_slice(b"00000000000\0");
    header[148..156].copy_from_slice(b"        ");
    header[156] = b'0';
    header[257..263].copy_from_slice(b"ustar\0");
    header[263..265].copy_from_slice(b"00");
    let checksum: u32 = header.iter().map(|&b| b as u32).sum();
    let cksum_str = format!("{checksum:06o}\0 ");
    header[148..156].copy_from_slice(cksum_str.as_bytes());

    tar_bytes.extend_from_slice(&header);
    tar_bytes.extend_from_slice(payload);
    let remainder = payload.len() % 512;
    if remainder != 0 {
        tar_bytes.extend(std::iter::repeat_n(0u8, 512 - remainder));
    }
    tar_bytes.extend(std::iter::repeat_n(0u8, 1024));

    zstd::stream::encode_all(tar_bytes.as_slice(), 3).unwrap()
}

fn build_symlink_tar_zst() -> Vec<u8> {
    let encoder = zstd::stream::write::Encoder::new(Vec::new(), 3).unwrap();
    let mut builder = Builder::new(encoder);
    let mut header = Header::new_gnu();
    header.set_entry_type(EntryType::Symlink);
    header.set_size(0);
    header.set_mode(0o777);
    header.set_cksum();
    builder
        .append_link(&mut header, "evil_link", "C:\\Windows\\System32\\cmd.exe")
        .unwrap();
    let encoder = builder.into_inner().unwrap();
    encoder.finish().unwrap()
}

#[test]
fn test_win32_reserved_names_and_invalid_chars_rejected() {
    for reserved in [
        "CON", "con.tar", "aux", "AUX.json", "NUL", "PRN", "COM1", "com9.txt", "LPT1", "LPT9",
    ] {
        assert!(
            !is_valid_project_name(reserved),
            "Expected Win32 reserved name '{reserved}' to be rejected"
        );
    }

    for invalid in [
        "",
        "../evil",
        "bad name",
        "bad/name",
        ".hidden",
        "trailing.",
        "a..b",
        "проект",
        &"a".repeat(101),
    ] {
        assert!(
            !is_valid_project_name(invalid),
            "Expected invalid name '{invalid}' to be rejected"
        );
    }

    for valid in ["my-cool-app", "app_v1.2", "console-app", "com10"] {
        assert!(
            is_valid_project_name(valid),
            "Expected valid name '{valid}' to be accepted"
        );
    }

    let res = validate_project_path(&ValidatePathRequest {
        parent_directory: r"D:\Projects".to_string(),
        project_name: "con.tar".to_string(),
    });
    assert!(!res.is_valid);
    assert_eq!(res.error_code.as_deref(), Some("RESERVED_WIN32_NAME"));
}

#[test]
fn test_template_archive_includes_rich_stack_architecture_roadmap_and_ai_rules() {
    let archive = build_template_tar_zst("vue3-vite", "my-local-app").expect("build archive");
    let temp = tempfile::tempdir().expect("tempdir");
    let files = unpack_tar_zst_safely(&archive, temp.path()).expect("unpack archive");

    for expected in [
        "README.md",
        "docs/STACK.md",
        "docs/ARCHITECTURE.md",
        "docs/ROADMAP.md",
        ".agents/rules/project-context.md",
    ] {
        assert!(
            files.contains(&expected.to_string()),
            "Missing rich starter doc '{expected}' in unpacked template"
        );
    }

    let stack_md = std::fs::read_to_string(temp.path().join("docs/STACK.md")).expect("read STACK");
    assert!(stack_md.contains("my-local-app"));
    assert!(stack_md.contains("Vue 3"));
}

#[test]
fn test_forbidden_system_paths_rejected() {
    for forbidden in [
        r"C:\",
        r"D:\",
        r"C:\Windows",
        r"C:\\Windows",
        r"C:\.\Windows",
        r"C:\Windows\System32",
        r"C:\Program Files",
        r"C:\.\Program Files",
        r"C:\Program Files (x86)\MyApp",
        r"C:\ProgramData",
        r"\\server\share",
        r"D:\Projects\..\Windows",
    ] {
        assert!(
            is_forbidden_system_path(Path::new(forbidden)),
            "Expected forbidden path '{forbidden}' to be rejected"
        );
    }

    let res = validate_project_path(&ValidatePathRequest {
        parent_directory: r"C:\Windows".to_string(),
        project_name: "my-app".to_string(),
    });
    assert!(!res.is_valid);
    assert_eq!(res.error_code.as_deref(), Some("FORBIDDEN_SYSTEM_PATH"));
}

#[test]
fn test_collision_detection_and_auto_suffix_generation() {
    let temp = tempfile::tempdir().unwrap();
    let parent = temp.path();

    // Non-empty directory triggers collision and suggests `-2`.
    fs::create_dir(parent.join("project")).unwrap();
    fs::write(parent.join("project").join("file.txt"), "hello").unwrap();

    let suggested = resolve_collision_name(parent, "project");
    assert_eq!(suggested.as_deref(), Some("project-2"));

    let res = validate_project_path(&ValidatePathRequest {
        parent_directory: parent.to_string_lossy().to_string(),
        project_name: "project".to_string(),
    });
    assert!(!res.is_valid);
    assert!(res.is_collision);
    assert_eq!(res.file_count_in_target, 1);
    assert_eq!(res.error_code.as_deref(), Some("ALREADY_EXISTS_NOT_EMPTY"));
    assert_eq!(res.suggested_resolved_name.as_deref(), Some("project-2"));

    // Directory containing only `.git` and `.DS_Store` is treated as empty (no collision).
    let git_only_dir = parent.join("git-only-app");
    fs::create_dir_all(git_only_dir.join(".git")).unwrap();
    fs::write(git_only_dir.join(".DS_Store"), "").unwrap();

    let git_res = validate_project_path(&ValidatePathRequest {
        parent_directory: parent.to_string_lossy().to_string(),
        project_name: "git-only-app".to_string(),
    });
    assert!(git_res.is_valid);
    assert!(!git_res.is_collision);
    assert_eq!(git_res.file_count_in_target, 0);
}

#[test]
fn test_all_8_offline_templates_pack_and_unpack_under_200ms() {
    let templates = get_available_templates();
    assert_eq!(templates.len(), 8);

    let temp = tempfile::tempdir().unwrap();
    for meta in &templates {
        assert!(meta.has_preconfigured_tests);
        let project_name = format!("demo-{}", meta.id);
        let target_dir = temp.path().join(&project_name);

        let archive = build_template_tar_zst(&meta.id, &project_name).unwrap();
        assert!(!archive.is_empty());

        let start = Instant::now();
        let files = unpack_tar_zst_safely(&archive, &target_dir).unwrap();
        let elapsed_ms = start.elapsed().as_millis();

        #[cfg(debug_assertions)]
        let max_unpack_ms: u128 = 2500;
        #[cfg(not(debug_assertions))]
        let max_unpack_ms: u128 = 200;

        assert!(
            elapsed_ms <= max_unpack_ms,
            "Template '{}' unpack took {} ms (> {} ms)",
            meta.id,
            elapsed_ms,
            max_unpack_ms
        );
        assert!(!files.is_empty(), "Template '{}' created no files", meta.id);
        assert!(
            target_dir.join(&meta.default_entry_file).exists(),
            "Template '{}' missing default entry file '{}'",
            meta.id,
            meta.default_entry_file
        );

        let readme = fs::read_to_string(target_dir.join("README.md")).unwrap();
        assert!(
            readme.contains(&project_name),
            "Template '{}' README.md did not substitute {{{{PROJECT_NAME}}}}",
            meta.id
        );
        assert!(!readme.contains("{{PROJECT_NAME}}"));

        let has_test_file = files
            .iter()
            .any(|f| f.contains("test") || f.ends_with("main.rs") || f.ends_with("lib.rs"));
        assert!(
            has_test_file,
            "Template '{}' missing preconfigured test file",
            meta.id
        );
    }

    // Verify unpack_project_template initializes `.localghost/project.db` when adaptive memory is enabled.
    let full_target = temp.path().join("full-adaptive-app");
    let result = unpack_project_template(
        "react-vite",
        &full_target,
        "full-adaptive-app",
        &ProjectInitFlags::default(),
    )
    .unwrap();
    assert!(result.adaptive_memory_initialized);
    assert!(full_target.join(".localghost").join("project.db").exists());
    assert!(full_target.join("package.json").exists());
}

#[test]
fn test_tar_zst_path_traversal_and_symlink_blocked() {
    let temp = tempfile::tempdir().unwrap();
    let target_dir = temp.path().join("safe-target");

    let traversal_archive = build_raw_tar_zst_with_path("../evil.txt", b"pwned");
    let err = unpack_tar_zst_safely(&traversal_archive, &target_dir).unwrap_err();
    assert!(
        err.contains("PATH_TRAVERSAL_BLOCKED"),
        "Expected PATH_TRAVERSAL_BLOCKED, got: {err}"
    );
    assert!(!temp.path().join("evil.txt").exists());

    let symlink_archive = build_symlink_tar_zst();
    let sym_err = unpack_tar_zst_safely(&symlink_archive, &target_dir).unwrap_err();
    assert!(
        sym_err.contains("UNSAFE_ARCHIVE_ENTRY_TYPE"),
        "Expected UNSAFE_ARCHIVE_ENTRY_TYPE, got: {sym_err}"
    );
}

#[test]
fn test_tar_zst_zip_bomb_limit_and_partial_file_cleanup() {
    let temp = tempfile::tempdir().unwrap();
    let target_dir = temp.path().join("bomb-target");
    let payload = vec![b'A'; 4096];
    let archive = build_raw_tar_zst_with_path("bomb.bin", &payload);

    let err = unpack_tar_zst_with_limit(&archive, &target_dir, 512).unwrap_err();
    assert!(
        err.contains("ARCHIVE_SIZE_LIMIT_EXCEEDED"),
        "Expected ARCHIVE_SIZE_LIMIT_EXCEEDED, got: {err}"
    );
    assert!(
        !target_dir.join("bomb.bin").exists(),
        "Partially written file must be removed after Zip-Bomb rejection on Windows"
    );
}
