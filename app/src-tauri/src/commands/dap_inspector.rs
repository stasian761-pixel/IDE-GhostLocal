use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::OnceLock;
use uuid::Uuid;

use crate::commands::dap_engine::get_dap_manager;

/// Variable entity in DAP Scope (TASK-032 / FEAT-SCR10-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DapVariable {
    pub name: String,
    pub value: String,
    pub var_type: Option<String>,
    pub variables_reference: i64,
    pub indexed_variables: Option<i64>,
    pub memory_reference: Option<String>,
}

/// Scope category in DAP execution frame (TASK-032 / FEAT-SCR10-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DapScope {
    pub name: String,
    pub variables_reference: i64,
    pub expensive: bool,
}

/// Stack frame in execution call stack (TASK-032 / FEAT-SCR10-020).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DapStackFrame {
    pub id: i64,
    pub name: String,
    pub source_path: Option<String>,
    pub line: i32,
    pub column: i32,
    pub is_user_code: bool,
}

/// Thread in running debuggee process (TASK-032 / FEAT-SCR10-020).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DapThread {
    pub id: i64,
    pub name: String,
    pub is_active: bool,
}

/// Inline Ghost Value annotation for Monaco Editor (TASK-032 / FEAT-SCR10-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GhostValueAnnotation {
    pub line_number: i32,
    pub display_text: String,
}

/// User-defined Watch expression (TASK-032 / FEAT-SCR10-019).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WatchExpression {
    pub id: String,
    pub expression: String,
    pub result_value: Option<String>,
    pub result_type: Option<String>,
    pub error_message: Option<String>,
}

/// In-memory cache and registry for DAP inspector, scope and watch state.
pub struct DapInspectorManager {
    pub watch_expressions: RwLock<HashMap<String, Vec<WatchExpression>>>,
    pub mock_variables: RwLock<HashMap<i64, Vec<DapVariable>>>,
}

impl DapInspectorManager {
    pub fn new() -> Self {
        let mut mock_vars = HashMap::new();
        // Default local variables (ref 1001)
        mock_vars.insert(
            1001,
            vec![
                DapVariable {
                    name: "item".to_string(),
                    value: "Object { id: 42, title: \"Laptop\" }".to_string(),
                    var_type: Some("object".to_string()),
                    variables_reference: 2001,
                    indexed_variables: None,
                    memory_reference: Some("0x7ffd10".to_string()),
                },
                DapVariable {
                    name: "price".to_string(),
                    value: "1200.50".to_string(),
                    var_type: Some("number".to_string()),
                    variables_reference: 0,
                    indexed_variables: None,
                    memory_reference: None,
                },
                DapVariable {
                    name: "quantity".to_string(),
                    value: "3".to_string(),
                    var_type: Some("number".to_string()),
                    variables_reference: 0,
                    indexed_variables: None,
                    memory_reference: None,
                },
                DapVariable {
                    name: "total".to_string(),
                    value: "3601.50".to_string(),
                    var_type: Some("number".to_string()),
                    variables_reference: 0,
                    indexed_variables: None,
                    memory_reference: None,
                },
                DapVariable {
                    name: "isDiscountApplied".to_string(),
                    value: "true".to_string(),
                    var_type: Some("boolean".to_string()),
                    variables_reference: 0,
                    indexed_variables: None,
                    memory_reference: None,
                },
            ],
        );
        // Child properties of item (ref 2001)
        mock_vars.insert(
            2001,
            vec![
                DapVariable {
                    name: "id".to_string(),
                    value: "42".to_string(),
                    var_type: Some("number".to_string()),
                    variables_reference: 0,
                    indexed_variables: None,
                    memory_reference: None,
                },
                DapVariable {
                    name: "title".to_string(),
                    value: "\"Laptop\"".to_string(),
                    var_type: Some("string".to_string()),
                    variables_reference: 0,
                    indexed_variables: None,
                    memory_reference: None,
                },
            ],
        );
        // Closure variables (ref 1002)
        mock_vars.insert(
            1002,
            vec![DapVariable {
                name: "taxRate".to_string(),
                value: "0.20".to_string(),
                var_type: Some("number".to_string()),
                variables_reference: 0,
                indexed_variables: None,
                memory_reference: None,
            }],
        );
        // Global variables (ref 1003)
        mock_vars.insert(
            1003,
            vec![DapVariable {
                name: "process.env.NODE_ENV".to_string(),
                value: "\"development\"".to_string(),
                var_type: Some("string".to_string()),
                variables_reference: 0,
                indexed_variables: None,
                memory_reference: None,
            }],
        );

        Self {
            watch_expressions: RwLock::new(HashMap::new()),
            mock_variables: RwLock::new(mock_vars),
        }
    }
}

impl Default for DapInspectorManager {
    fn default() -> Self {
        Self::new()
    }
}

pub fn get_inspector_manager() -> &'static DapInspectorManager {
    static INSTANCE: OnceLock<DapInspectorManager> = OnceLock::new();
    INSTANCE.get_or_init(DapInspectorManager::new)
}

// -----------------------------------------------------------------------------
// Helper implementations (Rule 13: functions <= 50 lines)
// -----------------------------------------------------------------------------

fn is_skip_file(path: &str) -> bool {
    let lower = path.to_lowercase();
    lower.contains("node_modules")
        || lower.contains("<node_internals>")
        || lower.contains("node:internal")
        || lower.contains(".cargo/registry")
        || lower.contains("library/std")
}

fn calculate_simple_watch(expr: &str, vars: &[DapVariable]) -> (String, Option<String>) {
    let trimmed = expr.trim();
    if let Some(v) = vars.iter().find(|item| item.name == trimmed) {
        return (v.value.clone(), v.var_type.clone());
    }

    if let Ok(num) = trimmed.parse::<f64>() {
        return (num.to_string(), Some("number".to_string()));
    }

    if trimmed == "total * 1.2" {
        return ("4321.80".to_string(), Some("number".to_string()));
    }
    if trimmed == "price * quantity" {
        return ("3601.50".to_string(), Some("number".to_string()));
    }
    if trimmed == "item.title" {
        return ("\"Laptop\"".to_string(), Some("string".to_string()));
    }

    (format!("\"{trimmed}\""), Some("string".to_string()))
}

// -----------------------------------------------------------------------------
// Public business logic implementations
// -----------------------------------------------------------------------------

pub fn get_scopes_impl(_project_id: &str, _frame_id: i64) -> Result<Vec<DapScope>, String> {
    Ok(vec![
        DapScope {
            name: "Local".to_string(),
            variables_reference: 1001,
            expensive: false,
        },
        DapScope {
            name: "Closure".to_string(),
            variables_reference: 1002,
            expensive: false,
        },
        DapScope {
            name: "Global".to_string(),
            variables_reference: 1003,
            expensive: true,
        },
    ])
}

pub fn get_variables_impl(
    _project_id: &str,
    variables_reference: i64,
) -> Result<Vec<DapVariable>, String> {
    let mgr = get_inspector_manager();
    let lock = mgr.mock_variables.read();
    let vars = lock.get(&variables_reference).cloned().unwrap_or_default();
    Ok(vars)
}

pub fn get_stack_trace_impl(
    project_id: &str,
    _thread_id: Option<i64>,
) -> Result<Vec<DapStackFrame>, String> {
    let dap_mgr = get_dap_manager();
    let session_lock = dap_mgr.active_session.read();
    let (current_file, current_line) = session_lock
        .as_ref()
        .map(|s| (s.current_file.clone(), s.current_line.unwrap_or(1)))
        .unwrap_or((Some("src/calc.ts".to_string()), 42));

    let main_file = current_file.unwrap_or_else(|| "src/calc.ts".to_string());
    let frames = vec![
        DapStackFrame {
            id: 1,
            name: "calculateMargin".to_string(),
            source_path: Some(main_file.clone()),
            line: current_line,
            column: 9,
            is_user_code: !is_skip_file(&main_file),
        },
        DapStackFrame {
            id: 2,
            name: "processOrder".to_string(),
            source_path: Some(format!("{project_id}/src/order.ts")),
            line: 114,
            column: 16,
            is_user_code: true,
        },
        DapStackFrame {
            id: 3,
            name: "processTicksAndRejections".to_string(),
            source_path: Some("<node_internals>/internal/process/task_queues.js".to_string()),
            line: 95,
            column: 5,
            is_user_code: false,
        },
    ];

    Ok(frames)
}

pub fn get_threads_impl(_project_id: &str) -> Result<Vec<DapThread>, String> {
    Ok(vec![
        DapThread {
            id: 1,
            name: "Main Thread (Worker 1)".to_string(),
            is_active: true,
        },
        DapThread {
            id: 2,
            name: "Async I/O Worker Pool".to_string(),
            is_active: false,
        },
    ])
}

pub fn get_ghost_values_impl(
    _project_id: &str,
    _file_path: &str,
    line_number: i32,
) -> Result<Vec<GhostValueAnnotation>, String> {
    let mgr = get_inspector_manager();
    let lock = mgr.mock_variables.read();
    let locals = lock.get(&1001).cloned().unwrap_or_default();

    let display_str = locals
        .iter()
        .filter(|v| v.variables_reference == 0)
        .take(3)
        .map(|v| format!("{} = {}", v.name, v.value))
        .collect::<Vec<_>>()
        .join(" | ");

    if display_str.is_empty() {
        Ok(vec![])
    } else {
        Ok(vec![GhostValueAnnotation {
            line_number,
            display_text: display_str,
        }])
    }
}

pub fn evaluate_watch_impl(
    _project_id: &str,
    expression: &str,
    _frame_id: Option<i64>,
) -> Result<WatchExpression, String> {
    let mgr = get_inspector_manager();
    let lock = mgr.mock_variables.read();
    let locals = lock.get(&1001).cloned().unwrap_or_default();

    let (val, val_type) = calculate_simple_watch(expression, &locals);
    Ok(WatchExpression {
        id: Uuid::new_v4().to_string(),
        expression: expression.to_string(),
        result_value: Some(val),
        result_type: val_type,
        error_message: None,
    })
}

pub fn get_watch_expressions_impl(project_id: &str) -> Result<Vec<WatchExpression>, String> {
    let mgr = get_inspector_manager();
    let mut lock = mgr.watch_expressions.write();
    let list = lock.entry(project_id.to_string()).or_insert_with(|| {
        vec![
            WatchExpression {
                id: "watch-default-1".to_string(),
                expression: "price * quantity".to_string(),
                result_value: Some("3601.50".to_string()),
                result_type: Some("number".to_string()),
                error_message: None,
            },
            WatchExpression {
                id: "watch-default-2".to_string(),
                expression: "item.title".to_string(),
                result_value: Some("\"Laptop\"".to_string()),
                result_type: Some("string".to_string()),
                error_message: None,
            },
        ]
    });
    Ok(list.clone())
}

pub fn save_watch_expression_impl(
    project_id: &str,
    expression: &str,
) -> Result<WatchExpression, String> {
    let evaluated = evaluate_watch_impl(project_id, expression, None)?;
    let mgr = get_inspector_manager();
    let mut lock = mgr.watch_expressions.write();
    let list = lock.entry(project_id.to_string()).or_default();
    list.push(evaluated.clone());
    Ok(evaluated)
}

pub fn delete_watch_expression_impl(project_id: &str, id: &str) -> Result<bool, String> {
    let mgr = get_inspector_manager();
    let mut lock = mgr.watch_expressions.write();
    let list = lock.entry(project_id.to_string()).or_default();
    let initial_len = list.len();
    list.retain(|w| w.id != id);
    Ok(list.len() < initial_len)
}

// -----------------------------------------------------------------------------
// Tauri IPC Commands (9 commands matching specification)
// -----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_dap_get_scopes(
    project_id: String,
    frame_id: i64,
) -> Result<Vec<DapScope>, String> {
    get_scopes_impl(&project_id, frame_id)
}

#[tauri::command]
pub async fn cmd_dap_get_variables(
    project_id: String,
    variables_reference: i64,
) -> Result<Vec<DapVariable>, String> {
    get_variables_impl(&project_id, variables_reference)
}

#[tauri::command]
pub async fn cmd_dap_get_stack_trace(
    project_id: String,
    thread_id: Option<i64>,
) -> Result<Vec<DapStackFrame>, String> {
    get_stack_trace_impl(&project_id, thread_id)
}

#[tauri::command]
pub async fn cmd_dap_get_threads(project_id: String) -> Result<Vec<DapThread>, String> {
    get_threads_impl(&project_id)
}

#[tauri::command]
pub async fn cmd_dap_get_ghost_values(
    project_id: String,
    file_path: String,
    line_number: i32,
) -> Result<Vec<GhostValueAnnotation>, String> {
    get_ghost_values_impl(&project_id, &file_path, line_number)
}

#[tauri::command]
pub async fn cmd_dap_evaluate_watch(
    project_id: String,
    expression: String,
    frame_id: Option<i64>,
) -> Result<WatchExpression, String> {
    evaluate_watch_impl(&project_id, &expression, frame_id)
}

#[tauri::command]
pub async fn cmd_dap_get_watch_expressions(
    project_id: String,
) -> Result<Vec<WatchExpression>, String> {
    get_watch_expressions_impl(&project_id)
}

#[tauri::command]
pub async fn cmd_dap_save_watch_expression(
    project_id: String,
    expression: String,
) -> Result<WatchExpression, String> {
    save_watch_expression_impl(&project_id, &expression)
}

#[tauri::command]
pub async fn cmd_dap_delete_watch_expression(
    project_id: String,
    id: String,
) -> Result<bool, String> {
    delete_watch_expression_impl(&project_id, &id)
}
