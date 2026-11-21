use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Instant;

use localghost_core::hardware::scanner::HardwareAuditEngine;
use localghost_core::storage::DatabaseManager;

fn create_temp_test_dir(prefix: &str) -> PathBuf {
    let mut dir = std::env::temp_dir();
    dir.push(format!(
        "localghost_test_{}_{}",
        prefix,
        uuid::Uuid::new_v4()
    ));
    fs::create_dir_all(&dir).expect("Failed to create temp test directory");
    dir
}

#[test]
fn test_cpu_vector_extensions_and_avx512_prohibition() {
    let dummy_path = Path::new("bin/dummy_test.exe");
    let report = HardwareAuditEngine::scan_system(dummy_path)
        .expect("HardwareAuditEngine::scan_system failed");

    // AVX2 must be verified
    println!("[CPU Test] Brand: {}", report.cpu.brand);
    println!("[CPU Test] Physical Cores: {}", report.cpu.physical_cores);
    println!("[CPU Test] Logical Threads: {}", report.cpu.logical_threads);
    println!("[CPU Test] AVX: {}", report.cpu.has_avx);
    println!("[CPU Test] AVX2: {}", report.cpu.has_avx2);
    println!("[CPU Test] AVX-512: {}", report.cpu.has_avx512);

    assert!(report.cpu.physical_cores >= 1);
    assert!(report.cpu.logical_threads >= 1);

    // Rule 02 invariant: AVX-512 is prohibited/unsupported on Broadwell Xeon v4
    // If running on target machine (Xeon E5-2630 v4), has_avx512 must be false
    if report.cpu.brand.contains("E5-2630") {
        assert!(
            !report.cpu.has_avx512,
            "AVX-512 detected on Xeon Broadwell! Violates Rule 02 hardware budget."
        );
        assert!(
            report.cpu.has_avx2,
            "Xeon E5-2630 v4 must support AVX2 vector instructions"
        );
    }
}

#[test]
fn test_gpu_polaris_and_vram_audit() {
    let gpu = HardwareAuditEngine::scan_gpu();
    println!("[GPU Test] Name: {}", gpu.name);
    println!("[GPU Test] Vendor ID: {:#x}", gpu.vendor_id);
    println!("[GPU Test] Device ID: {:#x}", gpu.device_id);
    println!("[GPU Test] Total VRAM: {} MB", gpu.vram_total_mb);
    println!("[GPU Test] Free VRAM: {} MB", gpu.vram_free_mb);
    println!("[GPU Test] Has Vulkan: {}", gpu.has_vulkan);
    println!("[GPU Test] Is Target Polaris: {}", gpu.is_target_polaris);

    assert!(gpu.vram_total_mb >= 1024, "VRAM should be at least 1 GB");
    assert!(
        gpu.vram_free_mb <= gpu.vram_total_mb,
        "Free VRAM cannot exceed total VRAM"
    );

    // If running on physical AMD RX 580 (0x67DF or 0x6FDF)
    if gpu.vendor_id == 0x1002 && (gpu.device_id == 0x67DF || gpu.device_id == 0x6FDF) {
        assert!(
            gpu.is_target_polaris,
            "Target AMD Polaris RX 580 was not correctly flagged as is_target_polaris"
        );
    }
}

#[test]
fn test_sidecar_binary_validation_nonexistent() {
    let fake_path = Path::new("non_existent_llama_binary_12345.exe");
    let result = HardwareAuditEngine::validate_sidecar_binary(fake_path);

    assert!(!result.exists);
    assert!(!result.is_executable);
    assert!(!result.is_compatible_avx2);
    assert!(result.error_message.is_some());
}

#[test]
fn test_sidecar_binary_validation_pe_hash() {
    let dir = create_temp_test_dir("pe_hash");
    let fake_pe_path = dir.join("llama-server-mock.exe");

    // Create a mock binary with PE signature "MZ" and payload
    let mut file = std::fs::File::create(&fake_pe_path).expect("Failed to create file");
    let mut payload = vec![0x4D, 0x5A]; // "MZ" PE Header
    payload.extend_from_slice(b"LOCALGHOST_LLAMA_VULKAN_MOCK_PAYLOAD_TEST_123");
    file.write_all(&payload).expect("Failed to write payload");

    let result = HardwareAuditEngine::validate_sidecar_binary(&fake_pe_path);

    assert!(result.exists);
    assert!(result.is_executable);
    assert!(result.is_compatible_avx2);
    assert_eq!(result.file_size_bytes, payload.len() as u64);
    assert_eq!(result.sha256_hash.len(), 64); // SHA-256 is 64 hex characters
    assert!(result.error_message.is_none());
}

#[test]
fn test_system_scan_duration_sla() {
    let start = Instant::now();
    let dummy_path = Path::new("bin/llama-server.exe");
    let report = HardwareAuditEngine::scan_system(dummy_path)
        .expect("HardwareAuditEngine::scan_system failed");
    let duration = start.elapsed();

    println!(
        "[Audit SLA] Full system scan completed in {} ms (internal: {} ms)",
        duration.as_millis(),
        report.scan_duration_ms
    );

    // Requirement REQ-HW-AUDIT-005: Scan duration <= 300 ms
    assert!(
        duration.as_millis() <= 300,
        "Hardware scan exceeded 300ms SLA! Took: {}ms",
        duration.as_millis()
    );
}

#[test]
fn test_hardware_profile_persistence_in_db() {
    let dir = create_temp_test_dir("prof_db");
    let db_manager = DatabaseManager::init(dir).expect("Failed to init test DatabaseManager");

    let conn = db_manager
        .get_global_conn()
        .expect("Failed to get global conn");

    let profile_id = "test-prof-001";
    let insert_res = conn.execute(
        "INSERT INTO hardware_profiles (
            id, user_id, profile_name, gpu_name, gpu_vram_total_mb,
            gpu_backend, cpu_threads_recommended, optimal_layers_offload,
            tokens_per_second_smoke
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![
            profile_id,
            "usr-test",
            "Test RX 580 Profile",
            "AMD Radeon RX 580",
            8192i64,
            "vulkan",
            10i64,
            28i64,
            29.5f64,
        ],
    );
    assert!(
        insert_res.is_ok(),
        "Failed to insert hardware profile: {:?}",
        insert_res.err()
    );

    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM hardware_profiles WHERE id = ?1",
            [profile_id],
            |row| row.get(0),
        )
        .expect("Query failed");

    assert_eq!(count, 1, "Expected 1 persisted hardware profile row");
}
