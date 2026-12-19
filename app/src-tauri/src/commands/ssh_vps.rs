use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::process::Command;
use uuid::Uuid;

use crate::commands::subagents::censor_secrets;
use crate::model_hub::dpapi::{protect_secret_dpapi, unprotect_secret_dpapi};
use crate::storage::db_manager::DatabaseManager;
use crate::supervisor::configure_hidden_tokio_command;

const SSH_CREDENTIAL_SERVICE: &str = "ssh_vps";

/// SSH VPS server profile exposed to the frontend (NEVER contains plaintext passwords).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshVpsProfile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub auth_mode: String, // "key" | "password"
    pub key_path: Option<String>,
    pub has_password: bool,
    pub allow_agent_ssh: bool,
    pub notes: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Payload for creating or updating an SSH VPS profile.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshVpsSaveRequest {
    pub id: Option<String>,
    pub name: String,
    pub host: String,
    pub port: Option<u16>,
    pub username: String,
    pub auth_mode: String,
    pub key_path: Option<String>,
    pub password: Option<String>,
    pub allow_agent_ssh: bool,
    pub notes: Option<String>,
}

/// Result of executing or testing an SSH command on a remote VPS.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshExecResult {
    pub success: bool,
    pub profile_name: String,
    pub host: String,
    pub command: String,
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub latency_ms: u64,
    pub requires_approval: bool,
    pub risk_reason: Option<String>,
}

/// Safety classification for SSH commands requested by the local AI agent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SshCommandSafety {
    SafeReadOnly,
    RequiresApproval(String),
}

/// Ensures the `ssh_vps_profiles` table exists in the global SQLite database.
pub fn ensure_ssh_profiles_table(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS ssh_vps_profiles (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            host TEXT NOT NULL,
            port INTEGER NOT NULL DEFAULT 22,
            username TEXT NOT NULL,
            auth_mode TEXT NOT NULL DEFAULT 'key',
            key_path TEXT,
            allow_agent_ssh INTEGER NOT NULL DEFAULT 0,
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            deleted_at TEXT
        );",
    )
    .map_err(|e| format!("Не удалось инициализировать таблицу ssh_vps_profiles: {e}"))
}

/// Validates host/username inputs against option injection (e.g. `-oProxyCommand=...`).
fn validate_ssh_field(label: &str, value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("Поле '{label}' не может быть пустым"));
    }
    if trimmed.starts_with('-') {
        return Err(format!("Поле '{label}' не может начинаться с '-'"));
    }
    if trimmed
        .chars()
        .any(|c| c.is_whitespace() || c == '\0' || c == ';')
    {
        return Err(format!("Поле '{label}' содержит недопустимые символы"));
    }
    Ok(trimmed.to_string())
}

/// Classifies an SSH command into `SafeReadOnly` (autonomous read-only diagnostics)
/// or `RequiresApproval` (mutating, destructive, or chained shell commands).
pub fn classify_ssh_command_safety(raw_cmd: &str) -> SshCommandSafety {
    let cmd = raw_cmd.trim();
    if cmd.is_empty() {
        return SshCommandSafety::RequiresApproval("Пустая команда".to_string());
    }

    // Block shell metacharacters, command chaining, redirections, subshells, and newlines
    const FORBIDDEN_TOKENS: &[&str] = &[";", "&&", "||", ">", "<", "$(", "`", "\n", "\r"];
    for tok in FORBIDDEN_TOKENS {
        if cmd.contains(tok) {
            return SshCommandSafety::RequiresApproval(format!(
                "Обнаружен управляющий оператор оболочки `{tok}` — требуется подтверждение пользователя"
            ));
        }
    }

    // Split by single pipe `|` and validate every pipeline stage
    let stages: Vec<&str> = cmd.split('|').map(str::trim).collect();
    if stages.iter().any(|s| s.is_empty()) {
        return SshCommandSafety::RequiresApproval("Некорректный конвейер команд".to_string());
    }

    for (idx, stage) in stages.iter().enumerate() {
        let lower = stage.to_ascii_lowercase();
        let mut parts = lower.split_whitespace();
        let Some(bin) = parts.next() else {
            return SshCommandSafety::RequiresApproval("Пустой сегмент команды".to_string());
        };
        let second = parts.next().unwrap_or("");

        // Pipe filter stages (after first stage) allow only pure read-only filters
        if idx > 0 {
            const SAFE_FILTERS: &[&str] = &[
                "grep", "egrep", "fgrep", "head", "tail", "wc", "sort", "uniq", "cut", "tr", "awk",
            ];
            if !SAFE_FILTERS.contains(&bin) {
                return SshCommandSafety::RequiresApproval(format!(
                    "Команда `{bin}` в конвейере не входит в read-only whitelist"
                ));
            }
            continue;
        }

        // First stage: strictly whitelisted diagnostic / inspection commands
        let is_safe = match bin {
            "ls" | "ll" | "pwd" | "whoami" | "id" | "hostname" | "uname" | "uptime" | "date"
            | "df" | "du" | "free" | "ps" | "ss" | "netstat" | "cat" | "head" | "tail" | "grep"
            | "egrep" | "wc" | "stat" | "file" | "which" | "env" | "echo" => true,
            "top" => lower.contains("-b"),
            "find" => !lower.contains("-delete") && !lower.contains("-exec"),
            "ip" => matches!(second, "a" | "addr" | "r" | "route" | "link" | "-br"),
            "journalctl" => !lower.contains("--vacuum") && !lower.contains("--rotate"),
            "systemctl" => matches!(second, "status" | "is-active" | "is-enabled" | "list-units"),
            "docker" => matches!(
                second,
                "ps" | "logs" | "stats" | "inspect" | "images" | "version"
            ),
            "nginx" => second == "-t" || second == "-v",
            "wg" => second == "show",
            "xray" => second == "version",
            _ => false,
        };

        if !is_safe {
            return SshCommandSafety::RequiresApproval(format!(
                "Команда `{bin}` может изменять состояние сервера — требуется подтверждение пользователя"
            ));
        }
    }

    SshCommandSafety::SafeReadOnly
}

fn has_stored_password(conn: &Connection, profile_id: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM app_credentials WHERE service_name = ?1 AND account_key = ?2 AND deleted_at IS NULL LIMIT 1",
        params![SSH_CREDENTIAL_SERVICE, profile_id],
        |_| Ok(true),
    )
    .unwrap_or(false)
}

fn save_profile_password_dpapi(
    conn: &Connection,
    profile_id: &str,
    plaintext: &str,
) -> Result<(), String> {
    let encrypted = protect_secret_dpapi(plaintext)?;
    let existing_id: Option<String> = conn
        .query_row(
            "SELECT id FROM app_credentials WHERE service_name = ?1 AND account_key = ?2 LIMIT 1",
            params![SSH_CREDENTIAL_SERVICE, profile_id],
            |row| row.get(0),
        )
        .ok();

    if let Some(cred_id) = existing_id {
        conn.execute(
            "UPDATE app_credentials SET encrypted_secret = ?1, updated_at = datetime('now'), deleted_at = NULL WHERE id = ?2",
            params![encrypted, cred_id],
        )
        .map_err(|e| format!("Ошибка обновления DPAPI пароля SSH: {e}"))?;
    } else {
        conn.execute(
            "INSERT INTO app_credentials (id, service_name, account_key, encrypted_secret, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, datetime('now'), datetime('now'))",
            params![Uuid::new_v4().to_string(), SSH_CREDENTIAL_SERVICE, profile_id, encrypted],
        )
        .map_err(|e| format!("Ошибка сохранения DPAPI пароля SSH: {e}"))?;
    }
    Ok(())
}

fn load_profile_password_dpapi(
    conn: &Connection,
    profile_id: &str,
) -> Result<Option<String>, String> {
    let blob: Option<Vec<u8>> = conn
        .query_row(
            "SELECT encrypted_secret FROM app_credentials WHERE service_name = ?1 AND account_key = ?2 AND deleted_at IS NULL LIMIT 1",
            params![SSH_CREDENTIAL_SERVICE, profile_id],
            |row| row.get(0),
        )
        .ok();
    match blob {
        Some(bytes) => unprotect_secret_dpapi(&bytes).map(Some),
        None => Ok(None),
    }
}

/// Lists all non-deleted SSH VPS profiles from global SQLite DB.
pub fn list_ssh_profiles_internal(db: &DatabaseManager) -> Result<Vec<SshVpsProfile>, String> {
    let conn = db.get_global_conn()?;
    ensure_ssh_profiles_table(&conn)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, name, host, port, username, auth_mode, key_path, allow_agent_ssh, notes, created_at, updated_at
             FROM ssh_vps_profiles
             WHERE deleted_at IS NULL
             ORDER BY name ASC",
        )
        .map_err(|e| format!("Ошибка чтения профилей SSH: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let id: String = row.get(0)?;
            Ok(SshVpsProfile {
                id,
                name: row.get(1)?,
                host: row.get(2)?,
                port: row.get::<_, i64>(3)? as u16,
                username: row.get(4)?,
                auth_mode: row.get(5)?,
                key_path: row.get(6)?,
                has_password: false,
                allow_agent_ssh: row.get::<_, i64>(7)? == 1,
                notes: row.get(8)?,
                created_at: row.get(9)?,
                updated_at: row.get(10)?,
            })
        })
        .map_err(|e| format!("Ошибка выборки профилей SSH: {e}"))?;

    let mut out = Vec::new();
    for mut p in rows.flatten() {
        p.has_password = has_stored_password(&conn, &p.id);
        out.push(p);
    }
    Ok(out)
}

/// Builds a concise prompt context block listing configured VPS profiles (NEVER secrets!).
pub fn build_ssh_profiles_context_block(db: &DatabaseManager) -> Option<String> {
    let profiles = list_ssh_profiles_internal(db).ok()?;
    let active: Vec<&SshVpsProfile> = profiles.iter().filter(|p| p.allow_agent_ssh).collect();
    if active.is_empty() {
        return None;
    }
    let lines: Vec<String> = active
        .iter()
        .map(|p| {
            let note = if p.notes.trim().is_empty() {
                String::new()
            } else {
                format!(" — {}", p.notes.trim())
            };
            format!(
                "- `{}` ({}@{}:{}{note})",
                p.name, p.username, p.host, p.port
            )
        })
        .collect();
    Some(format!(
        "[ДОСТУПНЫЕ VPS СЕРВЕРЫ (SSH GATEWAY РАЗРЕШЁН)]\n{}\nДля выполнения read-only диагностики используй тег: `<ssh_exec profile=\"имя_профиля\" cmd=\"команда\" />`",
        lines.join("\n")
    ))
}

/// Executes a command on a configured SSH profile via Windows OpenSSH (`ssh.exe`).
pub async fn execute_ssh_command_internal(
    db: &DatabaseManager,
    profile_ref: &str,
    command: &str,
    force_approved: bool,
) -> Result<SshExecResult, String> {
    let profiles = list_ssh_profiles_internal(db)?;
    let query_lower = profile_ref.trim().to_ascii_lowercase();
    let profile = profiles
        .into_iter()
        .find(|p| {
            p.id.eq_ignore_ascii_case(&query_lower)
                || p.name.eq_ignore_ascii_case(&query_lower)
                || p.host.eq_ignore_ascii_case(&query_lower)
        })
        .ok_or_else(|| format!("SSH-профиль '{profile_ref}' не найден в списке VPS"))?;

    if !force_approved && !profile.allow_agent_ssh {
        return Ok(SshExecResult {
            success: false,
            profile_name: profile.name,
            host: profile.host,
            command: command.to_string(),
            exit_code: -1,
            stdout: String::new(),
            stderr: String::new(),
            latency_ms: 0,
            requires_approval: true,
            risk_reason: Some(
                "Доступ AI-агента к этому VPS выключен (Air-Gapped Shield). Включите «Разрешить агенту SSH» в окне VPS / SSH-серверы.".to_string(),
            ),
        });
    }

    if !force_approved {
        if let SshCommandSafety::RequiresApproval(reason) = classify_ssh_command_safety(command) {
            return Ok(SshExecResult {
                success: false,
                profile_name: profile.name,
                host: profile.host,
                command: command.to_string(),
                exit_code: -1,
                stdout: String::new(),
                stderr: String::new(),
                latency_ms: 0,
                requires_approval: true,
                risk_reason: Some(reason),
            });
        }
    }

    let start = Instant::now();
    let mut cmd = Command::new("ssh");
    cmd.args([
        "-o",
        "ConnectTimeout=8",
        "-o",
        "StrictHostKeyChecking=accept-new",
        "-p",
        &profile.port.to_string(),
    ]);

    // Temporary askpass helper if password mode is configured (cleaned up automatically on drop)
    let _askpass_dir: Option<tempfile::TempDir> = if profile.auth_mode == "password" {
        let conn = db.get_global_conn()?;
        let maybe_pwd = load_profile_password_dpapi(&conn, &profile.id)?;
        if let Some(pwd) = maybe_pwd {
            let dir = tempfile::tempdir().map_err(|e| format!("tempdir error: {e}"))?;
            let script = dir.path().join("askpass.cmd");
            let escaped = pwd.replace('%', "%%");
            std::fs::write(&script, format!("@echo off\r\necho {escaped}\r\n"))
                .map_err(|e| format!("askpass write error: {e}"))?;
            cmd.env("SSH_ASKPASS", &script)
                .env("SSH_ASKPASS_REQUIRE", "force")
                .env("DISPLAY", "1");
            Some(dir)
        } else {
            cmd.args(["-o", "BatchMode=yes"]);
            None
        }
    } else {
        cmd.args(["-o", "BatchMode=yes"]);
        if let Some(ref kp) = profile.key_path {
            if !kp.trim().is_empty() {
                cmd.args(["-i", kp.trim()]);
            }
        }
        None
    };

    let target = format!("{}@{}", profile.username, profile.host);
    cmd.arg(&target)
        .arg(command)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    configure_hidden_tokio_command(&mut cmd);

    let output = tokio::time::timeout(Duration::from_secs(15), cmd.output())
        .await
        .map_err(|_| {
            format!(
                "Таймаут SSH-команды (15с) на {}:{}",
                profile.host, profile.port
            )
        })?
        .map_err(|e| format!("Не удалось запустить системный ssh.exe: {e}"))?;

    let latency_ms = start.elapsed().as_millis() as u64;
    let exit_code = output.status.code().unwrap_or(-1);
    let stdout = censor_secrets(&String::from_utf8_lossy(&output.stdout));
    let stderr = censor_secrets(&String::from_utf8_lossy(&output.stderr));

    // Audit log in SQLite (Air-Gapped Shield compliance)
    if let Ok(conn) = db.get_global_conn() {
        let _ = conn.execute(
            "INSERT INTO network_audit_log (id, domain, method, status_code, bytes_transferred, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'))",
            params![
                Uuid::new_v4().to_string(),
                format!("ssh://{}:{}", profile.host, profile.port),
                "SSH_EXEC",
                if output.status.success() { 200i64 } else { 500i64 },
                (stdout.len() + stderr.len()) as i64
            ],
        );
    }

    Ok(SshExecResult {
        success: output.status.success(),
        profile_name: profile.name,
        host: profile.host,
        command: command.to_string(),
        exit_code,
        stdout: stdout.chars().take(3200).collect(),
        stderr: stderr.chars().take(1200).collect(),
        latency_ms,
        requires_approval: false,
        risk_reason: None,
    })
}

#[tauri::command]
pub async fn cmd_ssh_list_profiles(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<SshVpsProfile>, String> {
    list_ssh_profiles_internal(&db_manager)
}

#[tauri::command]
pub async fn cmd_ssh_save_profile(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    payload: SshVpsSaveRequest,
) -> Result<SshVpsProfile, String> {
    let name = payload.name.trim().to_string();
    if name.is_empty() {
        return Err("Название профиля VPS не может быть пустым".to_string());
    }
    let host = validate_ssh_field("Host / IP", &payload.host)?;
    let username = validate_ssh_field("Username", &payload.username)?;
    let port = payload.port.unwrap_or(22).max(1);
    let auth_mode = if payload.auth_mode == "password" {
        "password".to_string()
    } else {
        "key".to_string()
    };
    let key_path = payload
        .key_path
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty());
    let notes = payload.notes.unwrap_or_default().trim().to_string();

    let conn = db_manager.get_global_conn()?;
    ensure_ssh_profiles_table(&conn)?;

    let id = payload
        .id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());

    conn.execute(
        "INSERT INTO ssh_vps_profiles (id, name, host, port, username, auth_mode, key_path, allow_agent_ssh, notes, created_at, updated_at, deleted_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, datetime('now'), datetime('now'), NULL)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           host = excluded.host,
           port = excluded.port,
           username = excluded.username,
           auth_mode = excluded.auth_mode,
           key_path = excluded.key_path,
           allow_agent_ssh = excluded.allow_agent_ssh,
           notes = excluded.notes,
           updated_at = datetime('now'),
           deleted_at = NULL",
        params![
            id,
            name,
            host,
            port as i64,
            username,
            auth_mode,
            key_path,
            if payload.allow_agent_ssh { 1i64 } else { 0i64 },
            notes
        ],
    )
    .map_err(|e| format!("Не удалось сохранить SSH-профиль: {e}"))?;

    if let Some(pwd) = payload.password.filter(|p| !p.is_empty()) {
        save_profile_password_dpapi(&conn, &id, &pwd)?;
    }

    let profiles = list_ssh_profiles_internal(&db_manager)?;
    profiles
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "Сохранённый профиль не найден".to_string())
}

#[tauri::command]
pub async fn cmd_ssh_delete_profile(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    profile_id: String,
) -> Result<bool, String> {
    let conn = db_manager.get_global_conn()?;
    ensure_ssh_profiles_table(&conn)?;
    conn.execute(
        "UPDATE ssh_vps_profiles SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ?1",
        params![profile_id],
    )
    .map_err(|e| format!("Ошибка удаления профиля SSH: {e}"))?;
    let _ = conn.execute(
        "UPDATE app_credentials SET deleted_at = datetime('now') WHERE service_name = ?1 AND account_key = ?2",
        params![SSH_CREDENTIAL_SERVICE, profile_id],
    );
    Ok(true)
}

#[tauri::command]
pub async fn cmd_ssh_test_connection(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    profile_id: String,
) -> Result<SshExecResult, String> {
    execute_ssh_command_internal(
        &db_manager,
        &profile_id,
        "echo LOCALGHOST_SSH_OK && uname -a",
        true,
    )
    .await
}

#[tauri::command]
pub async fn cmd_ssh_exec_command(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    profile_ref: String,
    command: String,
    force_approved: Option<bool>,
) -> Result<SshExecResult, String> {
    execute_ssh_command_internal(
        &db_manager,
        &profile_ref,
        &command,
        force_approved.unwrap_or(false),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_ssh_command_safety_allows_readonly_and_blocks_mutations() {
        assert_eq!(
            classify_ssh_command_safety("ls -la /etc/nginx"),
            SshCommandSafety::SafeReadOnly
        );
        assert_eq!(
            classify_ssh_command_safety("systemctl status nginx"),
            SshCommandSafety::SafeReadOnly
        );
        assert_eq!(
            classify_ssh_command_safety("journalctl -u xray -n 30 | grep -i error | tail -n 10"),
            SshCommandSafety::SafeReadOnly
        );
        assert_eq!(
            classify_ssh_command_safety("docker ps"),
            SshCommandSafety::SafeReadOnly
        );

        // Mutating / chained / injection commands MUST require approval!
        assert!(matches!(
            classify_ssh_command_safety("rm -rf /tmp/test"),
            SshCommandSafety::RequiresApproval(_)
        ));
        assert!(matches!(
            classify_ssh_command_safety("systemctl restart nginx"),
            SshCommandSafety::RequiresApproval(_)
        ));
        assert!(matches!(
            classify_ssh_command_safety("ls -la; reboot"),
            SshCommandSafety::RequiresApproval(_)
        ));
        assert!(matches!(
            classify_ssh_command_safety("cat /etc/hosts > /tmp/x"),
            SshCommandSafety::RequiresApproval(_)
        ));
        assert!(matches!(
            classify_ssh_command_safety("echo $(whoami)"),
            SshCommandSafety::RequiresApproval(_)
        ));
    }

    #[test]
    fn test_ssh_profiles_crud_and_context_block_in_tempdir() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("db init");
        let conn = db.get_global_conn().expect("global conn");
        ensure_ssh_profiles_table(&conn).expect("table");

        conn.execute(
            "INSERT INTO ssh_vps_profiles (id, name, host, port, username, auth_mode, allow_agent_ssh, notes)
             VALUES ('vps-1', 'Main VPS', '132.243.29.40', 22, 'root', 'key', 1, 'Production Xray')",
            [],
        )
        .expect("insert");

        let list = list_ssh_profiles_internal(&db).expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].host, "132.243.29.40");
        assert!(list[0].allow_agent_ssh);

        let ctx = build_ssh_profiles_context_block(&db).expect("context block");
        assert!(ctx.contains("Main VPS"));
        assert!(ctx.contains("132.243.29.40"));
        assert!(ctx.contains("<ssh_exec"));
    }
}
