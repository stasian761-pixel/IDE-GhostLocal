use localghost_core::supervisor::job_object::Win32JobSupervisor;
use std::os::windows::io::AsRawHandle;
use std::process::Command;

#[test]
fn test_win32_job_supervisor_creation() {
    let supervisor = Win32JobSupervisor::new();
    assert!(
        supervisor.is_ok(),
        "Win32JobSupervisor should successfully initialize on Windows: {:?}",
        supervisor.err()
    );

    let supervisor = supervisor.expect("supervisor is ok");
    assert!(
        supervisor.is_valid(),
        "Supervisor internal handle must be valid"
    );
}

#[test]
fn test_assign_process_to_job_object() {
    let supervisor = Win32JobSupervisor::new().expect("Failed to create supervisor");

    // Spawn a quick local ping child process
    let mut child = Command::new("ping")
        .args(["127.0.0.1", "-n", "3"])
        .spawn()
        .expect("Failed to spawn test ping process");

    let raw_handle = child.as_raw_handle();
    let assign_res = supervisor.assign_process(raw_handle);

    assert!(
        assign_res.is_ok(),
        "Assigning active child process to job object should succeed: {:?}",
        assign_res.err()
    );

    // Ensure the child process is terminated cleanly
    let _ = child.kill();
    let _ = child.wait();
}

#[test]
fn test_assign_invalid_process_handle() {
    let supervisor = Win32JobSupervisor::new().expect("Failed to create supervisor");
    // Invalid handle (0 / null)
    let invalid_handle = std::ptr::null_mut();
    let assign_res = supervisor.assign_process(invalid_handle);
    assert!(assign_res.is_err(), "Assigning null handle must return Err");
}
