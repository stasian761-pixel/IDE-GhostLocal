use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use git2::Repository;
use rusqlite::Connection;

use super::kickstart::{
    clean_rollback_directory, execute_deployment_pipeline, generate_kickstart_artifacts,
    validate_generated_artifact, AiKickstartPromptRequest, DeploymentProgressPayload,
    ExecuteDeploymentRequest, GeneratedFileArtifact,
};
use crate::storage::ZstdCompressionEngine;

#[test]
fn test_full_transactional_deployment_success_with_git_cp000_and_rag() {
    let temp_dir = tempfile::tempdir().unwrap();
    let project_path = temp_dir.path().join("bake_cost_app");
    let abort_flag = AtomicBool::new(false);

    let kickstart_req = AiKickstartPromptRequest {
        prompt: "Калькулятор себестоимости десертов".to_string(),
        stack_type: "react-vite".to_string(),
        template_id: "react-vite".to_string(),
        max_tokens: 512,
        temperature: 0.2,
    };
    let generated = generate_kickstart_artifacts(&kickstart_req, None, None, &abort_flag).unwrap();
    assert_eq!(generated.len(), 3);

    let deploy_req = ExecuteDeploymentRequest {
        template_id: "react-vite".to_string(),
        target_path: project_path.to_string_lossy().to_string(),
        project_name: "bake_cost_app".to_string(),
        generated_files: Some(generated),
        init_git: true,
        create_cp000: true,
        init_rag: true,
    };

    let progress_events: Arc<Mutex<Vec<DeploymentProgressPayload>>> =
        Arc::new(Mutex::new(Vec::new()));
    let progress_sink = Arc::clone(&progress_events);

    let summary = execute_deployment_pipeline(&deploy_req, &abort_flag, move |payload| {
        if let Ok(mut guard) = progress_sink.lock() {
            guard.push(payload);
        }
    })
    .unwrap();

    // Verify template and AI artifact files exist
    assert!(project_path.join("package.json").exists());
    assert!(project_path.join("src/App.tsx").exists());
    assert!(project_path.join("src/types/kickstart.ts").exists());
    assert!(project_path
        .join("src/components/KickstartFeature.tsx")
        .exists());
    assert!(project_path
        .join("src/__tests__/KickstartFeature.test.ts")
        .exists());
    assert_eq!(summary.generated_files.len(), 3);
    #[cfg(debug_assertions)]
    let max_deploy_ms: u64 = 5000;
    #[cfg(not(debug_assertions))]
    let max_deploy_ms: u64 = 2000;
    assert!(
        summary.elapsed_total_ms < max_deploy_ms,
        "Deployment exceeded {}ms SLA: {}ms",
        max_deploy_ms,
        summary.elapsed_total_ms
    );

    // Verify Git repository on main branch with Initial Commit
    assert!(project_path.join(".git").exists());
    assert!(!summary.git_commit_hash.is_empty());
    let repo = Repository::open(&project_path).unwrap();
    let head = repo.head().unwrap();
    assert_eq!(head.shorthand(), Some("main"));
    let commit = head.peel_to_commit().unwrap();
    assert_eq!(commit.id().to_string(), summary.git_commit_hash);
    assert_eq!(
        commit.message(),
        Some("feat: initial project setup (LocalGhost IDE)")
    );
    drop(commit);
    drop(head);
    drop(repo);

    // Verify CP-000 in .localghost/project.db and zstd decompression integrity
    let db_path = project_path.join(".localghost").join("project.db");
    assert!(db_path.exists());
    assert_eq!(summary.checkpoint_id, "CP-000");

    let conn = Connection::open(&db_path).unwrap();
    let (trigger_type, is_pinned, tags_json, total_files): (String, i64, String, i64) = conn
        .query_row(
            "SELECT trigger_type, is_pinned, tags_json, total_files FROM checkpoints WHERE id = 'CP-000'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .unwrap();
    assert_eq!(trigger_type, "manual");
    assert_eq!(is_pinned, 1);
    assert_eq!(tags_json, r#"["Initial","CP-000"]"#);
    assert!(total_files >= 8);

    let (cp_files_count, sample_blob): (i64, Vec<u8>) = conn
        .query_row(
            "SELECT (SELECT COUNT(*) FROM checkpoint_files WHERE checkpoint_id = 'CP-000'),
                    compressed_blob
             FROM checkpoint_files
             WHERE checkpoint_id = 'CP-000' AND file_path = 'package.json'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap();
    assert_eq!(cp_files_count, total_files);
    let decompressed = ZstdCompressionEngine::decompress(&sample_blob).unwrap();
    let pkg_text = String::from_utf8(decompressed).unwrap();
    assert!(pkg_text.contains("bake_cost_app"));

    // Verify RAG indexed_files and code_chunks
    let indexed_rows: i64 = conn
        .query_row("SELECT COUNT(*) FROM indexed_files", [], |row| row.get(0))
        .unwrap();
    let chunk_rows: i64 = conn
        .query_row("SELECT COUNT(*) FROM code_chunks", [], |row| row.get(0))
        .unwrap();
    assert!(indexed_rows >= 5);
    assert_eq!(summary.indexed_files_count, indexed_rows as usize);
    assert!(chunk_rows >= 5);

    // Verify progress events reached 100%
    let events = progress_events.lock().unwrap();
    assert!(events
        .iter()
        .any(|e| e.percentage == 100 && e.current_step == 5));
}

#[test]
fn test_deployment_abort_triggers_clean_rollback_and_removes_directory() {
    let temp_dir = tempfile::tempdir().unwrap();
    let project_path = temp_dir.path().join("aborted_project");
    let abort_flag = Arc::new(AtomicBool::new(false));
    let abort_trigger = Arc::clone(&abort_flag);

    let deploy_req = ExecuteDeploymentRequest {
        template_id: "react-vite".to_string(),
        target_path: project_path.to_string_lossy().to_string(),
        project_name: "aborted_project".to_string(),
        generated_files: None,
        init_git: true,
        create_cp000: true,
        init_rag: true,
    };

    // Trigger abort right after Step 1 finishes unpacking so files already exist on disk.
    let err = execute_deployment_pipeline(&deploy_req, &abort_flag, move |payload| {
        if payload.current_step == 1 && payload.percentage == 30 {
            abort_trigger.store(true, Ordering::SeqCst);
        }
    })
    .unwrap_err();

    assert!(
        err.contains("DEPLOYMENT_ABORTED"),
        "Unexpected error: {err}"
    );
    assert!(
        !project_path.exists(),
        "Clean Rollback must completely remove aborted directory"
    );
}

#[test]
fn test_generated_artifact_rejects_path_traversal_and_typescript_any() {
    let traversal = GeneratedFileArtifact {
        relative_path: "../evil.ts".to_string(),
        content: "export const safe = 1;".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    let err_traversal = validate_generated_artifact(&traversal).unwrap_err();
    assert!(err_traversal.contains("PATH_TRAVERSAL_BLOCKED"));

    let backslash_traversal = GeneratedFileArtifact {
        relative_path: r"src\nested\evil.ts".to_string(),
        content: "export const safe = 1;".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    assert!(validate_generated_artifact(&backslash_traversal).is_err());

    let drive_colon = GeneratedFileArtifact {
        relative_path: "C:/evil.ts".to_string(),
        content: "export const safe = 1;".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    assert!(validate_generated_artifact(&drive_colon).is_err());

    let ts_colon_any = GeneratedFileArtifact {
        relative_path: "src/types/bad.ts".to_string(),
        content: "export function broken(input: any): string { return String(input); }".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    let err_any = validate_generated_artifact(&ts_colon_any).unwrap_err();
    assert!(err_any.contains("TYPESCRIPT_ANY_FORBIDDEN"));

    let ts_as_any = GeneratedFileArtifact {
        relative_path: "src/components/Bad.tsx".to_string(),
        content: "export const x = (123 as any);".to_string(),
        file_type: "component".to_string(),
        syntax_valid: true,
    };
    assert!(validate_generated_artifact(&ts_as_any)
        .unwrap_err()
        .contains("TYPESCRIPT_ANY_FORBIDDEN"));

    let ts_record_any = GeneratedFileArtifact {
        relative_path: "src/types/map.ts".to_string(),
        content: "export type Bag = Record<string, any>;".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    assert!(validate_generated_artifact(&ts_record_any)
        .unwrap_err()
        .contains("TYPESCRIPT_ANY_FORBIDDEN"));

    let padded_path = GeneratedFileArtifact {
        relative_path: " src/types/padded.ts ".to_string(),
        content: "export const ok = 1;".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    assert!(validate_generated_artifact(&padded_path)
        .unwrap_err()
        .contains("PATH_TRAVERSAL_BLOCKED"));

    // Words containing "any" as substring (e.g. "company") must NOT false-positive.
    let clean_ts = GeneratedFileArtifact {
        relative_path: "src/types/company.ts".to_string(),
        content: "export interface Company { readonly name: string; }".to_string(),
        file_type: "types".to_string(),
        syntax_valid: true,
    };
    assert!(validate_generated_artifact(&clean_ts).is_ok());
}

#[test]
fn test_kickstart_generates_typed_artifacts_without_any() {
    let abort_flag = AtomicBool::new(false);

    for stack in ["react-vite", "rust-cli", "python-fastapi"] {
        let req = AiKickstartPromptRequest {
            prompt: format!("Analytics module for {stack}"),
            stack_type: stack.to_string(),
            template_id: stack.to_string(),
            max_tokens: 512,
            temperature: 0.2,
        };
        let artifacts = generate_kickstart_artifacts(&req, None, None, &abort_flag).unwrap();
        assert_eq!(artifacts.len(), 3, "Expected 3 artifacts for {stack}");
        assert_eq!(artifacts[0].file_type, "types");
        assert_eq!(artifacts[1].file_type, "component");
        assert_eq!(artifacts[2].file_type, "test");

        for artifact in &artifacts {
            assert!(artifact.syntax_valid);
            assert!(
                validate_generated_artifact(artifact).is_ok(),
                "Artifact {} failed validation for {stack}",
                artifact.relative_path
            );
        }
    }
}

#[test]
fn test_clean_rollback_refuses_forbidden_system_path() {
    let err = clean_rollback_directory(Path::new(r"C:\Windows")).unwrap_err();
    assert!(err.contains("ROLLBACK_BLOCKED_SYSTEM_PATH"));

    let rel_err = clean_rollback_directory(Path::new("relative_dir")).unwrap_err();
    assert!(rel_err.contains("ROLLBACK_BLOCKED_SYSTEM_PATH"));
}

#[test]
fn test_deployment_abort_after_step4_cleans_up_git_and_sqlite_wal() {
    let temp_dir = tempfile::tempdir().unwrap();
    let project_path = temp_dir.path().join("aborted_after_cp000");
    let abort_flag = Arc::new(AtomicBool::new(false));
    let abort_trigger = Arc::clone(&abort_flag);

    let deploy_req = ExecuteDeploymentRequest {
        template_id: "react-vite".to_string(),
        target_path: project_path.to_string_lossy().to_string(),
        project_name: "aborted_after_cp000".to_string(),
        generated_files: None,
        init_git: true,
        create_cp000: true,
        init_rag: true,
    };

    // Abort right after Step 4 completes (both .git and .localghost/project.db WAL exist).
    let err = execute_deployment_pipeline(&deploy_req, &abort_flag, move |payload| {
        if payload.current_step == 4 && payload.percentage == 85 {
            abort_trigger.store(true, Ordering::SeqCst);
        }
    })
    .unwrap_err();

    assert!(
        err.contains("DEPLOYMENT_ABORTED"),
        "Unexpected error: {err}"
    );
    assert!(
        !project_path.exists(),
        "Clean Rollback after Step 4 must remove .git and .localghost/project.db WAL"
    );
}

#[test]
fn test_deployment_rejects_existing_non_empty_directory_without_deleting_it() {
    let temp_dir = tempfile::tempdir().unwrap();
    let existing_dir = temp_dir.path().join("existing_project");
    std::fs::create_dir_all(&existing_dir).unwrap();
    let sentinel_file = existing_dir.join("keep.txt");
    std::fs::write(&sentinel_file, "important user data").unwrap();

    let abort_flag = AtomicBool::new(false);
    let deploy_req = ExecuteDeploymentRequest {
        template_id: "react-vite".to_string(),
        target_path: existing_dir.to_string_lossy().to_string(),
        project_name: "existing_project".to_string(),
        generated_files: None,
        init_git: true,
        create_cp000: true,
        init_rag: true,
    };

    let err = execute_deployment_pipeline(&deploy_req, &abort_flag, |_| {}).unwrap_err();
    assert!(
        err.contains("ALREADY_EXISTS_NOT_EMPTY"),
        "Unexpected error: {err}"
    );
    assert!(
        sentinel_file.exists(),
        "Existing non-empty directory must NEVER be deleted on validation failure"
    );
}
