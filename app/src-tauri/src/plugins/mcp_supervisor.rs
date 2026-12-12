use parking_lot::Mutex;
use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::{Component, Path};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};
use sysinfo::{Pid, ProcessesToUpdate, System};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command as TokioCommand;
use uuid::Uuid;

use crate::storage::DatabaseManager;
use crate::supervisor::job_object::Win32JobSupervisor;

pub const LSP_JOB_MEMORY_LIMIT_MB: u64 = 2048;
pub const AUX_JOB_MEMORY_LIMIT_MB: u64 = 1024;
pub const MAX_SKILL_TOKENS_BUDGET: u32 = 2000;
pub const MCP_CALL_TIMEOUT_SECS: u64 = 10;
pub const CRASH_LOOP_THRESHOLD: usize = 3;
pub const CRASH_LOOP_WINDOW_SECS: u64 = 60;
pub const ERR_NON_STDIO_MCP_BLOCKED: &str = "ERR_NON_STDIO_MCP_BLOCKED";
pub const ERR_MCP_UNSAFE_COMMAND: &str = "ERR_MCP_UNSAFE_COMMAND";

const CREATE_NO_WINDOW_FLAG: u32 = 0x0800_0000;
const FORBIDDEN_SHELL_CHARS: &[char] = &['&', '|', ';', '>', '<', '`', '$', '^', '"', '\''];
const FORBIDDEN_SCRIPT_EXTS: &[&str] = &[".bat", ".cmd", ".vbs", ".ps1"];
const FORBIDDEN_INTERPRETERS: &[&str] = &[
    "powershell",
    "powershell.exe",
    "pwsh",
    "pwsh.exe",
    "wscript",
    "wscript.exe",
    "cscript",
    "cscript.exe",
    "mshta",
    "mshta.exe",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSkillRecord {
    pub id: String,
    pub name: String,
    pub trigger_symbol: String,
    pub target_agent: String,
    pub system_prompt: String,
    pub rules: Vec<String>,
    pub max_tokens_budget: u32,
    pub is_enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertAiSkillRequest {
    pub id: Option<String>,
    pub name: String,
    pub trigger_symbol: String,
    pub target_agent: String,
    pub system_prompt: String,
    pub rules: Vec<String>,
    pub max_tokens_budget: u32,
    pub is_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolDefinition {
    pub id: String,
    pub server_id: String,
    pub tool_name: String,
    pub description: String,
    pub parameters_schema: serde_json::Value,
    pub is_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerRecord {
    pub id: String,
    pub name: String,
    pub transport_type: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: HashMap<String, String>,
    pub is_active: bool,
    pub pid: Option<u32>,
    pub tools: Vec<McpToolDefinition>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupervisedProcessInfo {
    pub pid: u32,
    pub name: String,
    pub process_type: String,
    pub memory_rss_mb: f32,
    pub memory_limit_mb: u32,
    pub cpu_percent: f32,
    pub uptime_seconds: u64,
    pub restart_count: u32,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterMcpServerRequest {
    pub server_id: Option<String>,
    pub name: String,
    pub transport_type: Option<String>,
    pub command: String,
    pub args: Vec<String>,
    pub env: HashMap<String, String>,
    pub tools: Option<Vec<McpToolDefinition>>,
}

#[derive(Debug, Clone)]
pub struct SpawnSupervisedProcessRequest {
    pub id: String,
    pub name: String,
    pub process_type: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: HashMap<String, String>,
}

#[derive(Debug, Clone)]
pub struct StdioRpcCallParams<'a> {
    pub command: &'a str,
    pub args: &'a [String],
    pub env: &'a HashMap<String, String>,
    pub request_line: &'a str,
}

struct ManagedProcessEntry {
    id: String,
    pid: u32,
    name: String,
    process_type: String,
    command: String,
    args: Vec<String>,
    env: HashMap<String, String>,
    child: Option<Child>,
    started_at: Instant,
    restart_count: u32,
    crash_timestamps: Vec<Instant>,
    status: String,
}

struct RawMcpServerRow {
    id: String,
    name: String,
    transport_type: String,
    command: String,
    args: Vec<String>,
    env: HashMap<String, String>,
    is_active: bool,
    pid: Option<u32>,
}

type McpToolTarget = (String, Vec<String>, HashMap<String, String>, String);

/// Manages worker processes (`lsp`, `dap`, `mcp`) across two dedicated Win32 JobObject pools:
/// - `Job_Workers_LSP` (<= 2048 MB, `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`)
/// - `Job_Workers_Aux` (<= 1024 MB, `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`)
///
/// Does NOT touch `Job_Core_Inference` (`llama-server.exe` & ConPTY).
pub struct WorkerProcessSupervisor {
    lsp_job: Arc<Win32JobSupervisor>,
    aux_job: Arc<Win32JobSupervisor>,
    processes: Mutex<HashMap<u32, ManagedProcessEntry>>,
    system: Mutex<System>,
}

/// Enforces Air-Gapped Rule-01: MCP servers are strictly limited to `stdio` transport.
pub fn validate_mcp_transport(transport_type: &str) -> Result<(), String> {
    if transport_type.trim().eq_ignore_ascii_case("stdio") {
        return Ok(());
    }
    Err(format!(
        "{ERR_NON_STDIO_MCP_BLOCKED}: Only 'stdio' transport is allowed in Air-Gapped mode, got '{transport_type}'"
    ))
}

/// Validates an MCP executable command against shell injection, UNC/URL schemes,
/// path traversal (`..`), and forbidden script/shell interpreters.
pub fn validate_mcp_command(command: &str) -> Result<(), String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err(format!(
            "{ERR_MCP_UNSAFE_COMMAND}: Command must not be empty"
        ));
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() || FORBIDDEN_SHELL_CHARS.contains(&c))
    {
        return Err(format!(
            "{ERR_MCP_UNSAFE_COMMAND}: Command contains control or shell metacharacters"
        ));
    }
    if trimmed.contains("://") || trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err(format!(
            "{ERR_MCP_UNSAFE_COMMAND}: URL schemes and UNC paths are forbidden"
        ));
    }

    let path = Path::new(trimmed);
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(format!(
            "{ERR_MCP_UNSAFE_COMMAND}: Parent directory traversal ('..') is forbidden"
        ));
    }

    let lower_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(trimmed)
        .to_lowercase();
    let is_forbidden_ext = FORBIDDEN_SCRIPT_EXTS
        .iter()
        .any(|ext| lower_name.ends_with(ext));
    let is_forbidden_bin = FORBIDDEN_INTERPRETERS.contains(&lower_name.as_str());
    if is_forbidden_ext || is_forbidden_bin {
        return Err(format!(
            "{ERR_MCP_UNSAFE_COMMAND}: Script or shell interpreter '{lower_name}' is forbidden"
        ));
    }

    if (trimmed.contains('\\') || trimmed.contains('/')) && !path.is_file() {
        return Err(format!(
            "{ERR_MCP_UNSAFE_COMMAND}: Specified executable path does not exist as a file"
        ));
    }
    Ok(())
}

/// Builds a JSON-RPC 2.0 `tools/call` payload for Stdio MCP servers.
pub fn create_mcp_call_request(
    request_id: u64,
    tool_name: &str,
    arguments: serde_json::Value,
) -> serde_json::Value {
    serde_json::json!({
        "jsonrpc": "2.0",
        "id": request_id,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": arguments
        }
    })
}

/// Parses a single-line JSON-RPC 2.0 response from a Stdio MCP server stdout.
pub fn parse_mcp_json_rpc_response(raw_line: &str) -> Result<serde_json::Value, String> {
    let trimmed = raw_line.trim();
    if trimmed.is_empty() {
        return Err("MCP_EMPTY_RESPONSE: Stdio server returned empty output".to_string());
    }

    let parsed: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("MCP_INVALID_JSON_RPC: Failed to parse JSON: {e}"))?;

    let version = parsed
        .get("jsonrpc")
        .and_then(serde_json::Value::as_str)
        .unwrap_or_default();
    if version != "2.0" {
        return Err(format!(
            "MCP_INVALID_JSON_RPC_VERSION: Expected '2.0', got '{version}'"
        ));
    }

    if let Some(err_obj) = parsed.get("error") {
        return Err(format!("MCP_JSON_RPC_ERROR: {err_obj}"));
    }

    parsed
        .get("result")
        .cloned()
        .ok_or_else(|| "MCP_INVALID_RESPONSE: Missing 'result' field".to_string())
}

/// Evaluates restart circuit breaker: returns `true` (blocked) if `>= 3` crashes occurred within 60s.
pub fn evaluate_crash_circuit_breaker(crash_timestamps: &mut Vec<Instant>, now: Instant) -> bool {
    let window = Duration::from_secs(CRASH_LOOP_WINDOW_SECS);
    crash_timestamps.retain(|ts| now.saturating_duration_since(*ts) <= window);
    crash_timestamps.push(now);
    crash_timestamps.len() >= CRASH_LOOP_THRESHOLD
}

fn validate_skill_request(req: &UpsertAiSkillRequest) -> Result<(), String> {
    if req.name.trim().is_empty() {
        return Err("ERR_SKILL_INVALID_NAME: Skill name must not be empty".to_string());
    }

    let trigger = req.trigger_symbol.trim();
    if !trigger.starts_with('/') || trigger.len() < 2 || trigger.contains(char::is_whitespace) {
        return Err(format!(
            "ERR_SKILL_INVALID_TRIGGER: Trigger must start with '/' without spaces, got '{trigger}'"
        ));
    }

    if !matches!(req.target_agent.as_str(), "coder" | "reviewer" | "both") {
        return Err(format!(
            "ERR_SKILL_INVALID_AGENT: Target agent must be 'coder', 'reviewer', or 'both', got '{}'",
            req.target_agent
        ));
    }

    if req.max_tokens_budget == 0 || req.max_tokens_budget > MAX_SKILL_TOKENS_BUDGET {
        return Err(format!(
            "ERR_SKILL_TOKEN_BUDGET_EXCEEDED: Token budget must be in 1..={MAX_SKILL_TOKENS_BUDGET}, got {}",
            req.max_tokens_budget
        ));
    }

    Ok(())
}

fn map_ai_skill_row(row: &Row<'_>) -> rusqlite::Result<AiSkillRecord> {
    let rules_json: String = row.get(5)?;
    let rules: Vec<String> = serde_json::from_str(&rules_json).unwrap_or_default();
    let max_tokens_i64: i64 = row.get(6)?;
    let is_enabled_i64: i64 = row.get(7)?;

    Ok(AiSkillRecord {
        id: row.get(0)?,
        name: row.get(1)?,
        trigger_symbol: row.get(2)?,
        target_agent: row.get(3)?,
        system_prompt: row.get(4)?,
        rules,
        max_tokens_budget: max_tokens_i64.clamp(0, u32::MAX as i64) as u32,
        is_enabled: is_enabled_i64 != 0,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

fn fetch_ai_skill_by_id(conn: &Connection, skill_id: &str) -> Result<AiSkillRecord, String> {
    conn.query_row(
        "SELECT id, name, slug, target_agent, system_prompt, rules_json,
                max_tokens_budget, is_enabled, created_at, updated_at
         FROM ai_skills
         WHERE id = ?1 AND deleted_at IS NULL",
        [skill_id],
        map_ai_skill_row,
    )
    .map_err(|e| format!("AI_SKILL_FETCH_FAILED: {e}"))
}

/// Lists all active (non-deleted) AI skill orchestration bindings from `app_state.db`.
pub fn list_ai_skills(db: &DatabaseManager) -> Result<Vec<AiSkillRecord>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, name, slug, target_agent, system_prompt, rules_json,
                    max_tokens_budget, is_enabled, created_at, updated_at
             FROM ai_skills
             WHERE deleted_at IS NULL
             ORDER BY updated_at DESC, name ASC",
        )
        .map_err(|e| format!("AI_SKILLS_QUERY_FAILED: {e}"))?;

    let rows = stmt
        .query_map([], map_ai_skill_row)
        .map_err(|e| format!("AI_SKILLS_MAP_FAILED: {e}"))?;

    let mut skills = Vec::new();
    for item in rows {
        skills.push(item.map_err(|e| format!("AI_SKILLS_ROW_ERROR: {e}"))?);
    }
    Ok(skills)
}

fn update_ai_skill_row(
    conn: &Connection,
    skill_id: &str,
    req: &UpsertAiSkillRequest,
    rules_json: &str,
) -> Result<(), String> {
    let trigger = req.trigger_symbol.trim();
    let is_enabled_int = i32::from(req.is_enabled.unwrap_or(true));
    conn.execute(
        "UPDATE ai_skills
         SET name = ?1, slug = ?2, target_agent = ?3, system_prompt = ?4,
             rules_json = ?5, max_tokens_budget = ?6, is_enabled = ?7,
             updated_at = datetime('now')
         WHERE id = ?8 AND deleted_at IS NULL",
        params![
            req.name.trim(),
            trigger,
            req.target_agent,
            req.system_prompt,
            rules_json,
            req.max_tokens_budget as i64,
            is_enabled_int,
            skill_id
        ],
    )
    .map_err(|e| format!("AI_SKILL_UPDATE_FAILED: {e}"))?;
    Ok(())
}

fn insert_ai_skill_row(
    conn: &Connection,
    skill_id: &str,
    req: &UpsertAiSkillRequest,
    rules_json: &str,
) -> Result<(), String> {
    let trigger = req.trigger_symbol.trim();
    let is_enabled_int = i32::from(req.is_enabled.unwrap_or(true));
    conn.execute(
        "INSERT INTO ai_skills (
            id, name, slug, system_prompt, is_enabled,
            target_agent, max_tokens_budget, rules_json
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            skill_id,
            req.name.trim(),
            trigger,
            req.system_prompt,
            is_enabled_int,
            req.target_agent,
            req.max_tokens_budget as i64,
            rules_json
        ],
    )
    .map_err(|e| format!("AI_SKILL_INSERT_FAILED: {e}"))?;
    Ok(())
}

/// Creates or updates an AI skill orchestration binding in `ai_skills`.
pub fn upsert_ai_skill(
    db: &DatabaseManager,
    req: UpsertAiSkillRequest,
) -> Result<AiSkillRecord, String> {
    validate_skill_request(&req)?;

    let conn = db.get_global_conn()?;
    let skill_id = req
        .id
        .clone()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let rules_json = serde_json::to_string(&req.rules)
        .map_err(|e| format!("AI_SKILL_RULES_SERIALIZE_FAILED: {e}"))?;

    let exists: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM ai_skills WHERE id = ?1 AND deleted_at IS NULL)",
            [&skill_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("AI_SKILL_EXISTS_CHECK_FAILED: {e}"))?;

    if exists {
        update_ai_skill_row(&conn, &skill_id, &req, &rules_json)?;
    } else {
        insert_ai_skill_row(&conn, &skill_id, &req, &rules_json)?;
    }

    fetch_ai_skill_by_id(&conn, &skill_id)
}

/// Toggles an AI skill's enabled state.
pub fn toggle_ai_skill(db: &DatabaseManager, skill_id: &str, enabled: bool) -> Result<(), String> {
    let conn = db.get_global_conn()?;
    let updated = conn
        .execute(
            "UPDATE ai_skills
             SET is_enabled = ?1, updated_at = datetime('now')
             WHERE id = ?2 AND deleted_at IS NULL",
            params![i32::from(enabled), skill_id],
        )
        .map_err(|e| format!("AI_SKILL_TOGGLE_FAILED: {e}"))?;

    if updated == 0 {
        return Err(format!("AI_SKILL_NOT_FOUND: No active skill '{skill_id}'"));
    }
    Ok(())
}

/// Soft-deletes an AI skill by setting `deleted_at` and disabling it.
pub fn delete_ai_skill(db: &DatabaseManager, skill_id: &str) -> Result<(), String> {
    let conn = db.get_global_conn()?;
    let updated = conn
        .execute(
            "UPDATE ai_skills
             SET deleted_at = datetime('now'), is_enabled = 0, updated_at = datetime('now')
             WHERE id = ?1 AND deleted_at IS NULL",
            [skill_id],
        )
        .map_err(|e| format!("AI_SKILL_DELETE_FAILED: {e}"))?;

    if updated == 0 {
        return Err(format!("AI_SKILL_NOT_FOUND: No active skill '{skill_id}'"));
    }
    Ok(())
}

fn load_tools_for_server(
    conn: &Connection,
    server_id: &str,
) -> Result<Vec<McpToolDefinition>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, server_id, tool_name, COALESCE(description, ''), input_schema_json, is_enabled
             FROM mcp_tools
             WHERE server_id = ?1 AND deleted_at IS NULL
             ORDER BY tool_name ASC",
        )
        .map_err(|e| format!("MCP_TOOLS_QUERY_FAILED: {e}"))?;

    let rows = stmt
        .query_map([server_id], |row| {
            let schema_raw: String = row.get(4)?;
            let schema =
                serde_json::from_str(&schema_raw).unwrap_or_else(|_| serde_json::json!({}));
            let enabled_int: i64 = row.get(5)?;
            Ok(McpToolDefinition {
                id: row.get(0)?,
                server_id: row.get(1)?,
                tool_name: row.get(2)?,
                description: row.get(3)?,
                parameters_schema: schema,
                is_enabled: enabled_int != 0,
            })
        })
        .map_err(|e| format!("MCP_TOOLS_MAP_FAILED: {e}"))?;

    let mut tools = Vec::new();
    for row in rows {
        tools.push(row.map_err(|e| format!("MCP_TOOLS_ROW_ERROR: {e}"))?);
    }
    Ok(tools)
}

fn map_mcp_server_row(row: &Row<'_>) -> rusqlite::Result<RawMcpServerRow> {
    let args_raw: String = row.get(4)?;
    let env_raw: String = row.get(5)?;
    let is_active_int: i64 = row.get(6)?;
    let pid_opt: Option<i64> = row.get(7)?;
    Ok(RawMcpServerRow {
        id: row.get(0)?,
        name: row.get(1)?,
        transport_type: row.get(2)?,
        command: row.get(3)?,
        args: serde_json::from_str(&args_raw).unwrap_or_default(),
        env: serde_json::from_str(&env_raw).unwrap_or_default(),
        is_active: is_active_int != 0,
        pid: pid_opt.and_then(|p| u32::try_from(p).ok()),
    })
}

fn upsert_mcp_server_tx(
    tx: &rusqlite::Transaction<'_>,
    server_id: &str,
    req: &RegisterMcpServerRequest,
) -> Result<(), String> {
    let args_json =
        serde_json::to_string(&req.args).map_err(|e| format!("MCP_ARGS_SERIALIZE_FAILED: {e}"))?;
    let env_json =
        serde_json::to_string(&req.env).map_err(|e| format!("MCP_ENV_SERIALIZE_FAILED: {e}"))?;
    tx.execute(
        "INSERT INTO mcp_servers (id, name, command, args_json, env_json, is_active, transport_type, pid)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, 'stdio', NULL)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            command = excluded.command,
            args_json = excluded.args_json,
            env_json = excluded.env_json,
            transport_type = 'stdio',
            is_active = 1,
            deleted_at = NULL,
            updated_at = datetime('now')",
        params![server_id, req.name.trim(), req.command.trim(), args_json, env_json],
    )
    .map_err(|e| format!("MCP_SERVER_UPSERT_FAILED: {e}"))?;
    Ok(())
}

fn upsert_mcp_tools_tx(
    tx: &rusqlite::Transaction<'_>,
    server_id: &str,
    tools: Vec<McpToolDefinition>,
) -> Result<Vec<McpToolDefinition>, String> {
    let mut saved_tools = Vec::with_capacity(tools.len());
    for tool in tools {
        let tool_id = if tool.id.trim().is_empty() {
            Uuid::new_v4().to_string()
        } else {
            tool.id.clone()
        };
        let schema_json = serde_json::to_string(&tool.parameters_schema)
            .map_err(|e| format!("MCP_TOOL_SCHEMA_SERIALIZE_FAILED: {e}"))?;
        tx.execute(
            "INSERT INTO mcp_tools (id, server_id, tool_name, description, input_schema_json, is_enabled)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
                tool_name = excluded.tool_name,
                description = excluded.description,
                input_schema_json = excluded.input_schema_json,
                is_enabled = excluded.is_enabled,
                deleted_at = NULL,
                updated_at = datetime('now')",
            params![
                tool_id,
                server_id,
                tool.tool_name,
                tool.description,
                schema_json,
                i32::from(tool.is_enabled)
            ],
        )
        .map_err(|e| format!("MCP_TOOL_UPSERT_FAILED: {e}"))?;

        saved_tools.push(McpToolDefinition {
            id: tool_id,
            server_id: server_id.to_string(),
            tool_name: tool.tool_name,
            description: tool.description,
            parameters_schema: tool.parameters_schema,
            is_enabled: tool.is_enabled,
        });
    }
    Ok(saved_tools)
}

fn resolve_mcp_tool_server(db: &DatabaseManager, tool_name: &str) -> Result<McpToolTarget, String> {
    let conn = db.get_global_conn()?;
    conn.query_row(
        "SELECT s.command, s.args_json, s.env_json, s.transport_type
         FROM mcp_tools t
         INNER JOIN mcp_servers s ON s.id = t.server_id
         WHERE t.tool_name = ?1
           AND t.deleted_at IS NULL
           AND t.is_enabled = 1
           AND s.deleted_at IS NULL
           AND s.is_active = 1
         LIMIT 1",
        [tool_name],
        |row| {
            let cmd: String = row.get(0)?;
            let args_raw: String = row.get(1)?;
            let env_raw: String = row.get(2)?;
            let transport: String = row.get(3)?;
            Ok((
                cmd,
                serde_json::from_str::<Vec<String>>(&args_raw).unwrap_or_default(),
                serde_json::from_str::<HashMap<String, String>>(&env_raw).unwrap_or_default(),
                transport,
            ))
        },
    )
    .map_err(|e| format!("MCP_TOOL_NOT_FOUND: Tool '{tool_name}' not found: {e}"))
}

fn spawn_attached_child(
    command: &str,
    args: &[String],
    env: &HashMap<String, String>,
    job: &Win32JobSupervisor,
) -> Result<Child, String> {
    let mut cmd = Command::new(command);
    cmd.args(args)
        .envs(env)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW_FLAG);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("PROCESS_SPAWN_FAILED: Failed to spawn '{command}': {e}"))?;

    if let Err(err) = job.assign_process(child.as_raw_handle()) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("JOB_OBJECT_ASSIGN_FAILED: {err}"));
    }

    Ok(child)
}

async fn spawn_stdio_tokio_child(
    command: &str,
    args: &[String],
    env: &HashMap<String, String>,
    aux_job: &Win32JobSupervisor,
) -> Result<tokio::process::Child, String> {
    let mut cmd = TokioCommand::new(command);
    cmd.args(args)
        .envs(env)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(CREATE_NO_WINDOW_FLAG);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("MCP_SPAWN_FAILED: Failed to start '{command}': {e}"))?;

    if let Some(raw_handle) = child.raw_handle() {
        if let Err(err) = aux_job.assign_process(raw_handle) {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err(format!("MCP_JOB_ASSIGN_FAILED: {err}"));
        }
    }
    Ok(child)
}

/// Executes a single Stdio JSON-RPC 2.0 roundtrip with a unified timeout covering
/// both stdin write and stdout read, guaranteeing child termination on any outcome.
pub async fn execute_stdio_rpc_call_with_timeout(
    call: &StdioRpcCallParams<'_>,
    aux_job: &Win32JobSupervisor,
    timeout: Duration,
) -> Result<serde_json::Value, String> {
    let mut child = spawn_stdio_tokio_child(call.command, call.args, call.env, aux_job).await?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| "MCP_STDIN_UNAVAILABLE: Failed to open child stdin".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "MCP_STDOUT_UNAVAILABLE: Failed to open child stdout".to_string())?;

    let payload = format!("{}\n", call.request_line);
    let io_result = tokio::time::timeout(timeout, async {
        stdin
            .write_all(payload.as_bytes())
            .await
            .map_err(|e| format!("MCP_STDIN_WRITE_FAILED: {e}"))?;
        stdin
            .flush()
            .await
            .map_err(|e| format!("MCP_STDIN_FLUSH_FAILED: {e}"))?;
        drop(stdin);

        let mut reader = BufReader::new(stdout);
        let mut response_line = String::new();
        reader
            .read_line(&mut response_line)
            .await
            .map_err(|e| format!("MCP_STDOUT_READ_FAILED: {e}"))?;
        parse_mcp_json_rpc_response(&response_line)
    })
    .await;

    let _ = child.kill().await;
    let _ = child.wait().await;

    match io_result {
        Ok(res) => res,
        Err(_) => Err(format!(
            "MCP_TOOL_TIMEOUT: Stdio MCP server did not respond within {}ms",
            timeout.as_millis()
        )),
    }
}

impl WorkerProcessSupervisor {
    /// Initializes the two worker JobObject pools (`Job_Workers_LSP` 2048 MB, `Job_Workers_Aux` 1024 MB).
    pub fn new() -> Result<Self, String> {
        let lsp_job = Arc::new(Win32JobSupervisor::with_memory_limit_mb(
            LSP_JOB_MEMORY_LIMIT_MB,
        )?);
        let aux_job = Arc::new(Win32JobSupervisor::with_memory_limit_mb(
            AUX_JOB_MEMORY_LIMIT_MB,
        )?);

        Ok(Self {
            lsp_job,
            aux_job,
            processes: Mutex::new(HashMap::new()),
            system: Mutex::new(System::new()),
        })
    }

    pub fn lsp_memory_limit_mb(&self) -> Option<u64> {
        self.lsp_job.memory_limit_mb()
    }

    pub fn aux_memory_limit_mb(&self) -> Option<u64> {
        self.aux_job.memory_limit_mb()
    }

    pub fn aux_job(&self) -> &Win32JobSupervisor {
        &self.aux_job
    }

    fn job_for_process_type(&self, process_type: &str) -> (&Arc<Win32JobSupervisor>, u32) {
        if process_type == "lsp" {
            (&self.lsp_job, LSP_JOB_MEMORY_LIMIT_MB as u32)
        } else {
            (&self.aux_job, AUX_JOB_MEMORY_LIMIT_MB as u32)
        }
    }

    /// Spawns a supervised worker process (`lsp`, `dap`, or `mcp`) inside the appropriate Win32 JobObject.
    pub fn spawn_supervised_process(
        &self,
        req: SpawnSupervisedProcessRequest,
    ) -> Result<SupervisedProcessInfo, String> {
        if !matches!(req.process_type.as_str(), "lsp" | "dap" | "mcp") {
            return Err(format!(
                "ERR_INVALID_PROCESS_TYPE: Expected 'lsp', 'dap', or 'mcp', got '{}'",
                req.process_type
            ));
        }

        let (job, limit_mb) = self.job_for_process_type(&req.process_type);
        let child = spawn_attached_child(&req.command, &req.args, &req.env, job)?;
        let pid = child.id();

        let entry = ManagedProcessEntry {
            id: req.id,
            pid,
            name: req.name.clone(),
            process_type: req.process_type.clone(),
            command: req.command,
            args: req.args,
            env: req.env,
            child: Some(child),
            started_at: Instant::now(),
            restart_count: 0,
            crash_timestamps: Vec::new(),
            status: "running".to_string(),
        };

        self.processes.lock().insert(pid, entry);

        Ok(SupervisedProcessInfo {
            pid,
            name: req.name,
            process_type: req.process_type,
            memory_rss_mb: 0.0,
            memory_limit_mb: limit_mb,
            cpu_percent: 0.0,
            uptime_seconds: 0,
            restart_count: 0,
            status: "running".to_string(),
        })
    }

    /// Registers a local Stdio MCP server and its declared tools in `app_state.db`.
    pub fn register_stdio_mcp_server(
        &self,
        db: &DatabaseManager,
        req: RegisterMcpServerRequest,
    ) -> Result<McpServerRecord, String> {
        let transport = req.transport_type.as_deref().unwrap_or("stdio");
        validate_mcp_transport(transport)?;
        validate_mcp_command(&req.command)?;

        if req.name.trim().is_empty() {
            return Err("ERR_MCP_INVALID_CONFIG: Server name is required".to_string());
        }

        let server_id = req
            .server_id
            .clone()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let mut conn = db.get_global_conn()?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("MCP_TX_START_FAILED: {e}"))?;

        upsert_mcp_server_tx(&tx, &server_id, &req)?;
        let saved_tools = upsert_mcp_tools_tx(&tx, &server_id, req.tools.unwrap_or_default())?;

        tx.commit()
            .map_err(|e| format!("MCP_TX_COMMIT_FAILED: {e}"))?;

        Ok(McpServerRecord {
            id: server_id,
            name: req.name.trim().to_string(),
            transport_type: "stdio".to_string(),
            command: req.command.trim().to_string(),
            args: req.args,
            env: req.env,
            is_active: true,
            pid: None,
            tools: saved_tools,
        })
    }

    /// Lists all active Stdio MCP servers along with their registered tools.
    pub fn list_mcp_servers_and_tools(
        &self,
        db: &DatabaseManager,
    ) -> Result<Vec<McpServerRecord>, String> {
        let conn = db.get_global_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, transport_type, command, args_json, env_json, is_active, pid
                 FROM mcp_servers
                 WHERE deleted_at IS NULL
                 ORDER BY updated_at DESC, name ASC",
            )
            .map_err(|e| format!("MCP_SERVERS_QUERY_FAILED: {e}"))?;

        let rows = stmt
            .query_map([], map_mcp_server_row)
            .map_err(|e| format!("MCP_SERVERS_MAP_FAILED: {e}"))?;

        let mut records = Vec::new();
        for item in rows {
            let raw = item.map_err(|e| format!("MCP_SERVERS_ROW_ERROR: {e}"))?;
            let tools = load_tools_for_server(&conn, &raw.id)?;
            records.push(McpServerRecord {
                id: raw.id,
                name: raw.name,
                transport_type: raw.transport_type,
                command: raw.command,
                args: raw.args,
                env: raw.env,
                is_active: raw.is_active,
                pid: raw.pid,
                tools,
            });
        }
        Ok(records)
    }

    /// Invokes a registered Stdio MCP tool over `stdin`/`stdout` JSON-RPC 2.0 with a 10s timeout.
    pub async fn invoke_stdio_mcp_tool(
        &self,
        db: Arc<DatabaseManager>,
        tool_name: &str,
        arguments_json: &str,
    ) -> Result<String, String> {
        let arguments: serde_json::Value = serde_json::from_str(arguments_json)
            .map_err(|e| format!("MCP_INVALID_ARGUMENTS_JSON: {e}"))?;

        let tool_owned = tool_name.to_string();
        let (command, args, env, transport_type) =
            tokio::task::spawn_blocking(move || resolve_mcp_tool_server(&db, &tool_owned))
                .await
                .map_err(|e| format!("MCP_RESOLVE_TASK_FAILED: {e}"))??;

        validate_mcp_transport(&transport_type)?;
        validate_mcp_command(&command)?;

        let rpc_request = create_mcp_call_request(1, tool_name, arguments);
        let request_line = serde_json::to_string(&rpc_request)
            .map_err(|e| format!("MCP_REQUEST_SERIALIZE_FAILED: {e}"))?;

        let call_params = StdioRpcCallParams {
            command: &command,
            args: &args,
            env: &env,
            request_line: &request_line,
        };
        let result_val = execute_stdio_rpc_call_with_timeout(
            &call_params,
            &self.aux_job,
            Duration::from_secs(MCP_CALL_TIMEOUT_SECS),
        )
        .await?;

        serde_json::to_string(&result_val).map_err(|e| format!("MCP_RESULT_SERIALIZE_FAILED: {e}"))
    }

    /// Collects live RSS memory and CPU telemetry for all supervised worker processes via `sysinfo`.
    pub fn get_supervised_processes(&self) -> Vec<SupervisedProcessInfo> {
        let mut procs = self.processes.lock();
        let pids: Vec<Pid> = procs.keys().map(|pid| Pid::from_u32(*pid)).collect();

        let mut sys = self.system.lock();
        if !pids.is_empty() {
            sys.refresh_processes(ProcessesToUpdate::Some(&pids));
        }

        let mut result = Vec::with_capacity(procs.len());
        for entry in procs.values_mut() {
            if let Some(child) = entry.child.as_mut() {
                if let Ok(Some(_)) = child.try_wait() {
                    if entry.status == "running" {
                        entry.status = "crashed".to_string();
                    }
                }
            }

            let (memory_rss_mb, cpu_percent) = sys
                .process(Pid::from_u32(entry.pid))
                .map(|p| (p.memory() as f32 / (1024.0 * 1024.0), p.cpu_usage()))
                .unwrap_or((0.0, 0.0));

            let (_, limit_mb) = self.job_for_process_type(&entry.process_type);
            result.push(SupervisedProcessInfo {
                pid: entry.pid,
                name: entry.name.clone(),
                process_type: entry.process_type.clone(),
                memory_rss_mb,
                memory_limit_mb: limit_mb,
                cpu_percent,
                uptime_seconds: entry.started_at.elapsed().as_secs(),
                restart_count: entry.restart_count,
                status: entry.status.clone(),
            });
        }

        result.sort_by_key(|p| p.pid);
        result
    }

    /// Restarts a supervised process inside its JobObject unless blocked by the 3-in-60s circuit breaker.
    pub fn restart_supervised_process(&self, pid: u32) -> Result<SupervisedProcessInfo, String> {
        let mut procs = self.processes.lock();
        let mut entry = procs
            .remove(&pid)
            .ok_or_else(|| format!("SUPERVISED_PROCESS_NOT_FOUND: PID {pid}"))?;

        if evaluate_crash_circuit_breaker(&mut entry.crash_timestamps, Instant::now()) {
            entry.status = "crashLoopBlocked".to_string();
            let old_pid = entry.pid;
            procs.insert(old_pid, entry);
            return Err(format!(
                "ERR_CRASH_LOOP_BLOCKED: Process {old_pid} exceeded {CRASH_LOOP_THRESHOLD} restarts in {CRASH_LOOP_WINDOW_SECS}s"
            ));
        }

        if let Some(mut old_child) = entry.child.take() {
            let _ = old_child.kill();
            let _ = old_child.wait();
        }

        let (job, limit_mb) = self.job_for_process_type(&entry.process_type);
        let new_child = match spawn_attached_child(&entry.command, &entry.args, &entry.env, job) {
            Ok(child) => child,
            Err(err) => {
                entry.status = "crashed".to_string();
                let old_pid = entry.pid;
                procs.insert(old_pid, entry);
                return Err(err);
            }
        };
        let new_pid = new_child.id();

        entry.pid = new_pid;
        entry.child = Some(new_child);
        entry.started_at = Instant::now();
        entry.restart_count = entry.restart_count.saturating_add(1);
        entry.status = "running".to_string();

        let info = SupervisedProcessInfo {
            pid: new_pid,
            name: entry.name.clone(),
            process_type: entry.process_type.clone(),
            memory_rss_mb: 0.0,
            memory_limit_mb: limit_mb,
            cpu_percent: 0.0,
            uptime_seconds: 0,
            restart_count: entry.restart_count,
            status: entry.status.clone(),
        };

        let _ = &entry.id;
        procs.insert(new_pid, entry);
        Ok(info)
    }

    /// Terminates a supervised process and marks it as stopped.
    pub fn kill_supervised_process(&self, pid: u32) -> Result<(), String> {
        let mut procs = self.processes.lock();
        let entry = procs
            .get_mut(&pid)
            .ok_or_else(|| format!("SUPERVISED_PROCESS_NOT_FOUND: PID {pid}"))?;

        if let Some(mut child) = entry.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        entry.status = "stopped".to_string();
        Ok(())
    }
}
