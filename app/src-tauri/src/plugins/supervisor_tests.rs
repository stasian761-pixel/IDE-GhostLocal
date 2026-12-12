use std::collections::HashMap;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::CloseHandle;
use windows_sys::Win32::System::Threading::{
    GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
};

use crate::plugins::mcp_supervisor::{
    create_mcp_call_request, delete_ai_skill, evaluate_crash_circuit_breaker,
    execute_stdio_rpc_call_with_timeout, list_ai_skills, parse_mcp_json_rpc_response,
    toggle_ai_skill, upsert_ai_skill, validate_mcp_command, validate_mcp_transport,
    McpToolDefinition, RegisterMcpServerRequest, SpawnSupervisedProcessRequest, StdioRpcCallParams,
    UpsertAiSkillRequest, WorkerProcessSupervisor, AUX_JOB_MEMORY_LIMIT_MB, ERR_MCP_UNSAFE_COMMAND,
    ERR_NON_STDIO_MCP_BLOCKED, LSP_JOB_MEMORY_LIMIT_MB,
};
use crate::storage::migrations::apply_global_migrations;
use crate::storage::DatabaseManager;
use crate::supervisor::job_object::Win32JobSupervisor;

const STILL_ACTIVE: u32 = 259;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn is_process_alive(pid: u32) -> bool {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code);
        CloseHandle(handle);
        ok != 0 && exit_code == STILL_ACTIVE
    }
}

#[test]
fn test_stdio_mcp_json_rpc_request_and_response_parsing() {
    let request = create_mcp_call_request(
        42,
        "mcp_sqlite_inspector",
        serde_json::json!({ "table": "ai_skills" }),
    );
    let serialized = serde_json::to_string(&request).expect("serialize request");
    assert!(serialized.contains(r#""jsonrpc":"2.0""#));
    assert!(serialized.contains(r#""id":42"#));
    assert!(serialized.contains(r#""method":"tools/call""#));
    assert!(serialized.contains(r#""name":"mcp_sqlite_inspector""#));

    let ok_line = r#"{"jsonrpc":"2.0","id":42,"result":{"columns":["id","name"]}}"#;
    let parsed = parse_mcp_json_rpc_response(ok_line).expect("parse valid jsonrpc response");
    assert_eq!(parsed["columns"][0], "id");

    let err_line = r#"{"jsonrpc":"2.0","id":42,"error":{"code":-32601,"message":"Not found"}}"#;
    let err = parse_mcp_json_rpc_response(err_line).expect_err("must surface jsonrpc error");
    assert!(err.contains("MCP_JSON_RPC_ERROR"));

    let bad_ver = r#"{"jsonrpc":"1.0","id":42,"result":{}}"#;
    let ver_err = parse_mcp_json_rpc_response(bad_ver).expect_err("must reject jsonrpc 1.0");
    assert!(ver_err.contains("MCP_INVALID_JSON_RPC_VERSION"));
}

#[test]
fn test_job_object_with_memory_limit_kills_child_on_drop() {
    let job = Win32JobSupervisor::with_memory_limit_mb(AUX_JOB_MEMORY_LIMIT_MB)
        .expect("create 1024MB Win32JobSupervisor");
    assert_eq!(job.memory_limit_mb(), Some(1024));
    assert!(job.is_valid());

    let mut cmd = Command::new("cmd.exe");
    cmd.args(["/c", "ping 127.0.0.1 -n 10 > nul"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd.spawn().expect("spawn cmd.exe ping child");
    let pid = child.id();

    job.assign_process(child.as_raw_handle())
        .expect("assign child to JobObject");

    assert!(is_process_alive(pid), "child process must be running");

    drop(job);
    std::thread::sleep(Duration::from_millis(150));
    let _ = child.try_wait();

    assert!(
        !is_process_alive(pid),
        "child process {pid} must be terminated when JobObject is dropped"
    );
}

#[test]
fn test_core_job_supervisor_remains_unlimited_for_llama_server() {
    let core_job = Win32JobSupervisor::new().expect("create core Win32JobSupervisor");
    assert!(core_job.is_valid());
    assert_eq!(
        core_job.memory_limit_mb(),
        None,
        "Job_Core_Inference must remain unlimited for llama-server.exe"
    );

    let zero_err = Win32JobSupervisor::with_memory_limit_mb(0);
    assert!(zero_err.is_err(), "0 MB limit must be rejected");

    let worker_sup = WorkerProcessSupervisor::new().expect("create WorkerProcessSupervisor");
    assert_eq!(
        worker_sup.lsp_memory_limit_mb(),
        Some(LSP_JOB_MEMORY_LIMIT_MB)
    );
    assert_eq!(
        worker_sup.aux_memory_limit_mb(),
        Some(AUX_JOB_MEMORY_LIMIT_MB)
    );
}

#[test]
fn test_ai_skills_crud_and_token_budget_validation() {
    let temp_dir = tempfile::tempdir().expect("create tempdir");
    let db = DatabaseManager::init(temp_dir.path().to_path_buf()).expect("init db");

    let over_budget = upsert_ai_skill(
        &db,
        UpsertAiSkillRequest {
            id: None,
            name: "Too Heavy".to_string(),
            trigger_symbol: "/heavy".to_string(),
            target_agent: "coder".to_string(),
            system_prompt: "Prompt".to_string(),
            rules: vec!["Rule 1".to_string()],
            max_tokens_budget: 2500,
            is_enabled: Some(true),
        },
    );
    assert!(over_budget
        .expect_err("budget > 2000 must fail")
        .contains("ERR_SKILL_TOKEN_BUDGET_EXCEEDED"));

    let bad_trigger = upsert_ai_skill(
        &db,
        UpsertAiSkillRequest {
            id: None,
            name: "Bad Trigger".to_string(),
            trigger_symbol: "@triz".to_string(),
            target_agent: "both".to_string(),
            system_prompt: "Prompt".to_string(),
            rules: vec![],
            max_tokens_budget: 1000,
            is_enabled: Some(true),
        },
    );
    assert!(bad_trigger
        .expect_err("trigger without '/' must fail")
        .contains("ERR_SKILL_INVALID_TRIGGER"));

    let created = upsert_ai_skill(
        &db,
        UpsertAiSkillRequest {
            id: None,
            name: "TRIZ Engineer".to_string(),
            trigger_symbol: "/triz".to_string(),
            target_agent: "both".to_string(),
            system_prompt: "Apply TRIZ IFR analysis".to_string(),
            rules: vec!["Always resolve contradictions".to_string()],
            max_tokens_budget: 1800,
            is_enabled: Some(true),
        },
    )
    .expect("create valid skill");
    assert_eq!(created.trigger_symbol, "/triz");
    assert_eq!(created.max_tokens_budget, 1800);
    assert!(created.is_enabled);

    toggle_ai_skill(&db, &created.id, false).expect("toggle off");
    let listed = list_ai_skills(&db).expect("list skills");
    assert_eq!(listed.len(), 1);
    assert!(!listed[0].is_enabled);

    delete_ai_skill(&db, &created.id).expect("soft delete skill");
    let after_delete = list_ai_skills(&db).expect("list after delete");
    assert!(after_delete.is_empty());
}

#[test]
fn test_validate_mcp_command_blocks_unsafe_inputs() {
    assert!(validate_mcp_command("node").is_ok());
    assert!(validate_mcp_command("python").is_ok());

    let unsafe_commands = [
        "",
        "   ",
        "node\nwhoami",
        "node & calc.exe",
        "node | cat",
        "node; dir",
        "node > out.txt",
        "node < in.txt",
        "node `id`",
        "node $HOME",
        "node ^escape",
        "\"node\"",
        "'node'",
        "http://evil.local/mcp",
        r"\\evil-server\share\mcp.exe",
        "//evil-server/share/mcp.exe",
        r"..\bin\mcp.exe",
        "../bin/mcp.exe",
        "run.bat",
        "run.cmd",
        "script.vbs",
        "script.ps1",
        "powershell",
        "powershell.exe",
        "pwsh",
        "pwsh.exe",
        "wscript",
        "cscript",
        "mshta",
        r"C:\non_existent_localghost_dir\mcp_server.exe",
    ];

    for cmd in unsafe_commands {
        let err = validate_mcp_command(cmd)
            .expect_err(&format!("unsafe command '{cmd}' must be blocked"));
        assert!(
            err.contains(ERR_MCP_UNSAFE_COMMAND),
            "expected {ERR_MCP_UNSAFE_COMMAND} for '{cmd}', got '{err}'"
        );
    }
}

#[test]
fn test_non_stdio_mcp_transport_rejected() {
    assert!(validate_mcp_transport("stdio").is_ok());
    assert!(validate_mcp_transport("STDIO").is_ok());

    for forbidden in ["sse", "http", "https", "ws", "tcp"] {
        let err = validate_mcp_transport(forbidden).expect_err("non-stdio must be blocked");
        assert!(
            err.contains(ERR_NON_STDIO_MCP_BLOCKED),
            "expected {ERR_NON_STDIO_MCP_BLOCKED} for '{forbidden}', got '{err}'"
        );
    }

    let temp_dir = tempfile::tempdir().expect("create tempdir");
    let db = DatabaseManager::init(temp_dir.path().to_path_buf()).expect("init db");
    let supervisor = WorkerProcessSupervisor::new().expect("create supervisor");

    let reg_err = supervisor
        .register_stdio_mcp_server(
            &db,
            RegisterMcpServerRequest {
                server_id: None,
                name: "Remote SSE".to_string(),
                transport_type: Some("sse".to_string()),
                command: "node".to_string(),
                args: vec!["server.js".to_string()],
                env: HashMap::new(),
                tools: None,
            },
        )
        .expect_err("registering sse transport must fail");
    assert!(reg_err.contains(ERR_NON_STDIO_MCP_BLOCKED));

    let ok_reg = supervisor
        .register_stdio_mcp_server(
            &db,
            RegisterMcpServerRequest {
                server_id: Some("srv-sqlite".to_string()),
                name: "Local SQLite Inspector".to_string(),
                transport_type: Some("stdio".to_string()),
                command: "node".to_string(),
                args: vec!["-v".to_string()],
                env: HashMap::new(),
                tools: Some(vec![McpToolDefinition {
                    id: String::new(),
                    server_id: "srv-sqlite".to_string(),
                    tool_name: "inspect_tables".to_string(),
                    description: "Lists SQLite tables".to_string(),
                    parameters_schema: serde_json::json!({"type": "object"}),
                    is_enabled: true,
                }]),
            },
        )
        .expect("register valid stdio mcp server");
    assert_eq!(ok_reg.transport_type, "stdio");
    assert_eq!(ok_reg.tools.len(), 1);

    let servers = supervisor
        .list_mcp_servers_and_tools(&db)
        .expect("list mcp servers");
    assert_eq!(servers.len(), 1);
    assert_eq!(servers[0].tools[0].tool_name, "inspect_tables");
}

#[tokio::test]
async fn test_invoke_stdio_mcp_tool_json_rpc_roundtrip() {
    let temp_dir = tempfile::tempdir().expect("create tempdir");
    let db = Arc::new(DatabaseManager::init(temp_dir.path().to_path_buf()).expect("init db"));
    let supervisor = WorkerProcessSupervisor::new().expect("create supervisor");

    let js_echo_server = concat!(
        "process.stdin.setEncoding('utf8');",
        "let buf='';",
        "process.stdin.on('data',c=>buf+=c);",
        "process.stdin.on('end',()=>{",
        "const req=JSON.parse(buf.trim());",
        "const out={jsonrpc:'2.0',id:req.id,result:{tool:req.params.name,table:req.params.arguments.table}};",
        "process.stdout.write(JSON.stringify(out)+'\\n');",
        "});"
    );

    supervisor
        .register_stdio_mcp_server(
            &db,
            RegisterMcpServerRequest {
                server_id: Some("srv-echo".to_string()),
                name: "Echo Stdio MCP".to_string(),
                transport_type: Some("stdio".to_string()),
                command: "node".to_string(),
                args: vec!["-e".to_string(), js_echo_server.to_string()],
                env: HashMap::new(),
                tools: Some(vec![McpToolDefinition {
                    id: "tool-echo".to_string(),
                    server_id: "srv-echo".to_string(),
                    tool_name: "echo_schema".to_string(),
                    description: "Echoes JSON-RPC tool call over stdio".to_string(),
                    parameters_schema: serde_json::json!({"type": "object"}),
                    is_enabled: true,
                }]),
            },
        )
        .expect("register echo mcp server");

    let response_json = supervisor
        .invoke_stdio_mcp_tool(db, "echo_schema", r#"{"table":"ai_skills"}"#)
        .await
        .expect("invoke stdio mcp tool roundtrip");
    let parsed: serde_json::Value =
        serde_json::from_str(&response_json).expect("parse tool result json");
    assert_eq!(parsed["tool"], "echo_schema");
    assert_eq!(parsed["table"], "ai_skills");
}

#[tokio::test]
async fn test_stdio_rpc_call_timeout_kills_hanging_process() {
    let temp_dir = tempfile::tempdir().expect("create tempdir");
    let pid_file = temp_dir.path().join("hanging_mcp.pid");
    let pid_path_escaped = pid_file.to_string_lossy().replace('\\', "\\\\");

    let js_hang_script = format!(
        "require('fs').writeFileSync('{pid_path_escaped}', String(process.pid)); setTimeout(()=>{{}}, 15000);"
    );

    let supervisor = WorkerProcessSupervisor::new().expect("create supervisor");
    let args = vec!["-e".to_string(), js_hang_script];
    let env = HashMap::new();
    let req_line = r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{}}"#;
    let call_params = StdioRpcCallParams {
        command: "node",
        args: &args,
        env: &env,
        request_line: req_line,
    };

    let err = execute_stdio_rpc_call_with_timeout(
        &call_params,
        supervisor.aux_job(),
        Duration::from_millis(250),
    )
    .await
    .expect_err("hanging mcp process must time out");
    assert!(
        err.contains("MCP_TOOL_TIMEOUT"),
        "got unexpected err: {err}"
    );

    if let Ok(pid_str) = std::fs::read_to_string(&pid_file) {
        if let Ok(pid) = pid_str.trim().parse::<u32>() {
            tokio::time::sleep(Duration::from_millis(100)).await;
            assert!(
                !is_process_alive(pid),
                "timed-out MCP child PID {pid} must be terminated"
            );
        }
    }
}

#[test]
fn test_restart_circuit_breaker_blocks_after_three_crashes_in_60s() {
    let base = Instant::now();
    let mut history = Vec::new();

    assert!(
        !evaluate_crash_circuit_breaker(&mut history, base),
        "1st crash should allow restart"
    );
    assert!(
        !evaluate_crash_circuit_breaker(&mut history, base + Duration::from_secs(10)),
        "2nd crash should allow restart"
    );
    assert!(
        evaluate_crash_circuit_breaker(&mut history, base + Duration::from_secs(20)),
        "3rd crash within 60s must trigger crashLoopBlocked"
    );

    let after_window = base + Duration::from_secs(90);
    assert!(
        !evaluate_crash_circuit_breaker(&mut history, after_window),
        "crash after 60s window expires should allow restart again"
    );

    let supervisor = WorkerProcessSupervisor::new().expect("create supervisor");
    let spawned = supervisor
        .spawn_supervised_process(SpawnSupervisedProcessRequest {
            id: "proc-1".to_string(),
            name: "test-lsp".to_string(),
            process_type: "lsp".to_string(),
            command: "cmd.exe".to_string(),
            args: vec!["/c".to_string(), "ping 127.0.0.1 -n 10 > nul".to_string()],
            env: HashMap::new(),
        })
        .expect("spawn supervised lsp");
    assert_eq!(spawned.memory_limit_mb, LSP_JOB_MEMORY_LIMIT_MB as u32);

    let r1 = supervisor
        .restart_supervised_process(spawned.pid)
        .expect("1st restart succeeds");
    assert_eq!(r1.restart_count, 1);

    let r2 = supervisor
        .restart_supervised_process(r1.pid)
        .expect("2nd restart succeeds");
    assert_eq!(r2.restart_count, 2);

    let r3 = supervisor
        .restart_supervised_process(r2.pid)
        .expect_err("3rd restart within 60s must be blocked");
    assert!(r3.contains("ERR_CRASH_LOOP_BLOCKED"));

    let procs = supervisor.get_supervised_processes();
    let blocked = procs
        .iter()
        .find(|p| p.pid == r2.pid)
        .expect("process entry still tracked");
    assert_eq!(blocked.status, "crashLoopBlocked");

    supervisor
        .kill_supervised_process(r2.pid)
        .expect("cleanup supervised process");
}

#[test]
fn test_migration_v5_is_idempotent() {
    let mut conn = rusqlite::Connection::open_in_memory().expect("open in-memory sqlite");
    apply_global_migrations(&mut conn).expect("first migration run");
    apply_global_migrations(&mut conn).expect("second migration run must be idempotent");

    let v5_recorded: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = 5)",
            [],
            |r| r.get(0),
        )
        .expect("query schema_migrations v5");
    assert!(
        v5_recorded,
        "version 5 must be recorded in schema_migrations"
    );

    let ai_skill_cols: Vec<String> = {
        let mut stmt = conn
            .prepare("PRAGMA table_info(ai_skills)")
            .expect("pragma ai_skills");
        stmt.query_map([], |r| r.get::<_, String>(1))
            .expect("map ai_skills cols")
            .filter_map(Result::ok)
            .collect()
    };
    assert!(ai_skill_cols.contains(&"target_agent".to_string()));
    assert!(ai_skill_cols.contains(&"max_tokens_budget".to_string()));
    assert!(ai_skill_cols.contains(&"rules_json".to_string()));

    let mcp_server_cols: Vec<String> = {
        let mut stmt = conn
            .prepare("PRAGMA table_info(mcp_servers)")
            .expect("pragma mcp_servers");
        stmt.query_map([], |r| r.get::<_, String>(1))
            .expect("map mcp_servers cols")
            .filter_map(Result::ok)
            .collect()
    };
    assert!(mcp_server_cols.contains(&"transport_type".to_string()));
    assert!(mcp_server_cols.contains(&"pid".to_string()));
}
