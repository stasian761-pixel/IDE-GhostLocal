use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use parking_lot::{Mutex, RwLock};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize, SlavePty};
use tauri::{AppHandle, Emitter};
use tracing::warn;

use crate::supervisor::job_object::Win32JobSupervisor;

/// Detects the best available shell on Windows (pwsh -> powershell -> cmd).
pub fn detect_shell() -> String {
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join("pwsh.exe");
            if candidate.is_file() {
                return candidate.to_string_lossy().to_string();
            }
        }
    }

    if let Ok(system_root) = std::env::var("SystemRoot") {
        let ps_path = std::path::Path::new(&system_root)
            .join("System32")
            .join("WindowsPowerShell")
            .join("v1.0")
            .join("powershell.exe");
        if ps_path.is_file() {
            return ps_path.to_string_lossy().to_string();
        }
    }

    std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string())
}

pub struct PtySession {
    session_id: String,
    master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    slave: Arc<Mutex<Option<Box<dyn SlavePty + Send>>>>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    child: Arc<Mutex<Option<Box<dyn Child + Send + Sync>>>>,
    is_running: Arc<AtomicBool>,
}

impl PtySession {
    pub fn spawn_with_output_callback<F>(
        session_id: String,
        working_dir: Option<String>,
        shell_override: Option<String>,
        cols: u16,
        rows: u16,
        _supervisor: Option<Arc<Win32JobSupervisor>>,
        on_output: F,
    ) -> Result<Self, String>
    where
        F: Fn(String) + Send + 'static,
    {
        let pty_system = native_pty_system();
        let safe_cols = cols.max(10);
        let safe_rows = rows.max(2);

        let pair = pty_system
            .openpty(PtySize {
                rows: safe_rows,
                cols: safe_cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to create ConPTY pair: {e}"))?;

        let shell_path = shell_override.unwrap_or_else(detect_shell);
        let mut cmd = CommandBuilder::new(&shell_path);

        let lower_shell = shell_path.to_lowercase();
        if lower_shell.contains("powershell") || lower_shell.contains("pwsh") {
            cmd.arg("-NoProfile");
            cmd.arg("-NoLogo");
        }

        if let Some(ref dir) = working_dir {
            if std::path::Path::new(dir).is_dir() {
                cmd.cwd(dir);
            }
        }

        // Force UTF-8 environment and xterm-256color terminal capability
        cmd.env("TERM", "xterm-256color");
        cmd.env("PYTHONIOENCODING", "utf-8");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to spawn shell '{shell_path}': {e}"))?;

        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to get PTY writer: {e}"))?;

        let is_running = Arc::new(AtomicBool::new(true));
        let running_clone = is_running.clone();

        std::thread::spawn(move || {
            let mut reader = reader;
            let mut buf = [0u8; 4096];
            while running_clone.load(Ordering::Relaxed) {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let text = String::from_utf8_lossy(&buf[..n]).to_string();
                        on_output(text);
                    }
                    Err(e) => {
                        if running_clone.load(Ordering::Relaxed) {
                            warn!("ConPTY reader read error: {e}");
                        }
                        break;
                    }
                }
            }
            running_clone.store(false, Ordering::Relaxed);
        });

        Ok(Self {
            session_id,
            master: Arc::new(Mutex::new(pair.master)),
            slave: Arc::new(Mutex::new(Some(pair.slave))),
            writer: Arc::new(Mutex::new(writer)),
            child: Arc::new(Mutex::new(Some(child))),
            is_running,
        })
    }

    pub fn spawn_tauri(
        app: AppHandle,
        session_id: String,
        working_dir: Option<String>,
        cols: u16,
        rows: u16,
        supervisor: Option<Arc<Win32JobSupervisor>>,
    ) -> Result<Self, String> {
        let sess_id = session_id.clone();
        Self::spawn_with_output_callback(
            session_id,
            working_dir,
            None,
            cols,
            rows,
            supervisor,
            move |text| {
                let event_name = format!("pty-output-{}", sess_id);
                let _ = app.emit(&event_name, text);
            },
        )
    }

    pub fn write_input(&self, data: &[u8]) -> Result<(), String> {
        let mut writer = self.writer.lock();
        writer
            .write_all(data)
            .map_err(|e| format!("Failed to write to terminal: {e}"))?;
        writer
            .flush()
            .map_err(|e| format!("Failed to flush terminal: {e}"))
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        let safe_cols = cols.max(10);
        let safe_rows = rows.max(2);
        let master = self.master.lock();
        master
            .resize(PtySize {
                rows: safe_rows,
                cols: safe_cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to resize PTY: {e}"))
    }

    pub fn is_alive(&self) -> bool {
        self.is_running.load(Ordering::Relaxed)
    }

    pub fn session_id(&self) -> &str {
        &self.session_id
    }

    pub fn terminate(&self) {
        self.is_running.store(false, Ordering::Relaxed);
        if let Some(mut child) = self.child.lock().take() {
            let _ = child.kill();
        }
        self.slave.lock().take();
    }
}

impl Drop for PtySession {
    fn drop(&mut self) {
        self.terminate();
    }
}

pub struct TerminalManager {
    sessions: RwLock<HashMap<String, Arc<PtySession>>>,
    supervisor: Option<Arc<Win32JobSupervisor>>,
}

impl TerminalManager {
    pub fn new(supervisor: Option<Arc<Win32JobSupervisor>>) -> Self {
        Self {
            sessions: RwLock::new(HashMap::new()),
            supervisor,
        }
    }

    pub fn spawn(
        &self,
        app: AppHandle,
        session_id: String,
        working_dir: Option<String>,
        cols: u16,
        rows: u16,
    ) -> Result<(), String> {
        // If session already exists, terminate old one first
        self.close(&session_id);

        let session = PtySession::spawn_tauri(
            app,
            session_id.clone(),
            working_dir,
            cols,
            rows,
            self.supervisor.clone(),
        )?;

        self.sessions.write().insert(session_id, Arc::new(session));
        Ok(())
    }

    pub fn write_input(&self, session_id: &str, data: &[u8]) -> Result<(), String> {
        let session = {
            let lock = self.sessions.read();
            lock.get(session_id).cloned()
        };
        match session {
            Some(sess) => sess.write_input(data),
            None => Err(format!("Terminal session '{session_id}' not found")),
        }
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let session = {
            let lock = self.sessions.read();
            lock.get(session_id).cloned()
        };
        match session {
            Some(sess) => sess.resize(cols, rows),
            None => Err(format!("Terminal session '{session_id}' not found")),
        }
    }

    pub fn close(&self, session_id: &str) {
        if let Some(session) = self.sessions.write().remove(session_id) {
            session.terminate();
        }
    }

    pub fn has_session(&self, session_id: &str) -> bool {
        self.sessions.read().contains_key(session_id)
    }

    pub fn active_sessions(&self) -> Vec<String> {
        self.sessions.read().keys().cloned().collect()
    }
}
