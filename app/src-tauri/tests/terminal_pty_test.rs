use localghost_core::supervisor::job_object::Win32JobSupervisor;
use localghost_core::terminal::pty_session::{detect_shell, PtySession};
use localghost_core::terminal::TerminalManager;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[test]
fn test_shell_detection() {
    let shell = detect_shell();
    assert!(!shell.is_empty(), "Detected shell path must not be empty");
    let lower = shell.to_lowercase();
    assert!(
        lower.contains("pwsh") || lower.contains("powershell") || lower.contains("cmd"),
        "Shell should be pwsh, powershell or cmd, got: {shell}"
    );
}

#[test]
fn test_pty_session_lifecycle_and_output() {
    let output_buffer = Arc::new(Mutex::new(Vec::<String>::new()));
    let output_clone = output_buffer.clone();

    let session_id = "test-session-1".to_string();
    let supervisor = Win32JobSupervisor::new().ok().map(Arc::new);

    let session = PtySession::spawn_with_output_callback(
        session_id.clone(),
        None,
        Some("cmd.exe".to_string()),
        80,
        24,
        supervisor,
        move |text| {
            output_clone.lock().unwrap().push(text);
        },
    );

    assert!(
        session.is_ok(),
        "Failed to spawn PTY session: {:?}",
        session.err()
    );
    let session = session.unwrap();
    assert_eq!(session.session_id(), "test-session-1");
    assert!(session.is_alive(), "Session should be alive after spawn");

    // Give the shell a moment to initialize
    std::thread::sleep(Duration::from_millis(500));

    // Send a command to the shell
    let write_res = session.write_input(b"echo LOCALGHOST_PTY_OK\r\n");
    assert!(write_res.is_ok(), "Failed to write input to PTY");

    // Wait up to 5 seconds for output
    let start = Instant::now();
    let mut received_output = false;
    while start.elapsed() < Duration::from_secs(5) {
        {
            let buf = output_buffer.lock().unwrap();
            let full_text = buf.join("");
            if !full_text.is_empty() {
                received_output = true;
                break;
            }
        }
        std::thread::sleep(Duration::from_millis(150));
    }

    assert!(
        received_output,
        "ConPTY did not produce any output within 5 seconds"
    );

    // Test resize
    let resize_res = session.resize(120, 40);
    assert!(resize_res.is_ok(), "Resize failed: {:?}", resize_res.err());

    // Terminate session
    session.terminate();
    assert!(
        !session.is_alive(),
        "Session should be stopped after terminate()"
    );
}

#[test]
fn test_terminal_manager_tracking() {
    let manager = TerminalManager::new(None);
    assert_eq!(manager.active_sessions().len(), 0);
    assert!(!manager.has_session("non-existent"));

    // Writing to non-existent session returns error
    let write_err = manager.write_input("non-existent", b"ls\n");
    assert!(write_err.is_err());
    assert!(write_err.unwrap_err().contains("not found"));

    // Resizing non-existent session returns error
    let resize_err = manager.resize("non-existent", 100, 30);
    assert!(resize_err.is_err());
}

#[test]
fn test_terminal_session_close_and_job_object_cleanup() {
    let supervisor = Win32JobSupervisor::new().ok().map(Arc::new);
    let manager = TerminalManager::new(supervisor);

    assert_eq!(manager.active_sessions().len(), 0);

    // Closing a non-existent session is a safe no-op
    manager.close("unknown-session");
    assert_eq!(manager.active_sessions().len(), 0);
}

