pub mod job_object;

/// Win32 `CREATE_NO_WINDOW` process creation flag (`0x0800_0000`).
/// Prevents background CLI subprocesses (`git`, `cmd`, `ssh`, `python`, sidecars)
/// from flashing a black console window in packaged Windows GUI builds.
pub const WIN32_CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Configures a `std::process::Command` so it spawns without a console window on Windows.
pub fn configure_hidden_std_command(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(WIN32_CREATE_NO_WINDOW);
    }
    cmd
}

/// Configures a `tokio::process::Command` so it spawns without a console window on Windows.
pub fn configure_hidden_tokio_command(
    cmd: &mut tokio::process::Command,
) -> &mut tokio::process::Command {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(WIN32_CREATE_NO_WINDOW);
    }
    cmd
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_win32_create_no_window_constant() {
        assert_eq!(WIN32_CREATE_NO_WINDOW, 0x0800_0000);
    }

    #[test]
    fn test_configure_hidden_std_command_executes_cleanly() {
        #[cfg(target_os = "windows")]
        let mut cmd = {
            let mut c = std::process::Command::new("cmd.exe");
            c.args(["/C", "echo ok"]);
            c
        };
        #[cfg(not(target_os = "windows"))]
        let mut cmd = {
            let mut c = std::process::Command::new("sh");
            c.args(["-c", "echo ok"]);
            c
        };

        let output = configure_hidden_std_command(&mut cmd)
            .output()
            .expect("hidden std command must execute cleanly");
        assert!(output.status.success());
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "ok");
    }

    #[tokio::test]
    async fn test_configure_hidden_tokio_command_executes_cleanly() {
        #[cfg(target_os = "windows")]
        let mut cmd = {
            let mut c = tokio::process::Command::new("cmd.exe");
            c.args(["/C", "echo ok"]);
            c
        };
        #[cfg(not(target_os = "windows"))]
        let mut cmd = {
            let mut c = tokio::process::Command::new("sh");
            c.args(["-c", "echo ok"]);
            c
        };

        let output = configure_hidden_tokio_command(&mut cmd)
            .output()
            .await
            .expect("hidden tokio command must execute cleanly");
        assert!(output.status.success());
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "ok");
    }
}
