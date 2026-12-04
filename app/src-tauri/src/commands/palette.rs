use serde::{Deserialize, Serialize};
use std::sync::Arc;

use crate::commands::indexer::detect_language;
use crate::storage::db_manager::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaletteCommandItem {
    pub id: String,
    pub title: String,
    pub category: String, // "IDE", "Terminal", "Git", "Memory", "AI"
    pub shortcut: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaletteAstSymbol {
    pub name: String,
    pub kind: String, // "function", "class", "interface", "type", "method"
    pub line_number: i32,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaletteCheckpointItem {
    pub id: String,
    pub title: String,
    pub file_count: i32,
    pub is_pinned: bool,
    pub trigger_type: String,
    pub created_at: String,
}

// ----------------------------------------------------------------------------
// Built-in IDE Commands and Slash Commands Registry
// ----------------------------------------------------------------------------

pub fn get_builtin_ide_commands() -> Vec<PaletteCommandItem> {
    vec![
        PaletteCommandItem {
            id: "editor.save".to_string(),
            title: "Файл: Сохранить текущий файл".to_string(),
            category: "IDE".to_string(),
            shortcut: Some("Ctrl+S".to_string()),
            description: Some("Записывает изменения на диск и обновляет чекпоинт".to_string()),
        },
        PaletteCommandItem {
            id: "editor.format".to_string(),
            title: "Файл: Форматировать документ".to_string(),
            category: "IDE".to_string(),
            shortcut: Some("Shift+Alt+F".to_string()),
            description: Some("Запускает Biome/Prettier линтер".to_string()),
        },
        PaletteCommandItem {
            id: "memory.open".to_string(),
            title: "Память: Открыть базу знаний и адаптивную память".to_string(),
            category: "Memory".to_string(),
            shortcut: Some("Ctrl+Shift+M".to_string()),
            description: Some(
                "SCR-06: Управление правилами, векторизатор RAG и хроника".to_string(),
            ),
        },
        PaletteCommandItem {
            id: "terminal.toggle".to_string(),
            title: "Терминал: Переключить видимость терминала".to_string(),
            category: "Terminal".to_string(),
            shortcut: Some("Ctrl+`".to_string()),
            description: Some("Открывает или скрывает PTY терминал".to_string()),
        },
        PaletteCommandItem {
            id: "git.toggle".to_string(),
            title: "Git: Открыть панель контроля версий".to_string(),
            category: "Git".to_string(),
            shortcut: Some("Ctrl+Shift+G".to_string()),
            description: Some("SCR-09: Стейджинг ханков, коммиты и граф веток".to_string()),
        },
        PaletteCommandItem {
            id: "checkpoints.open".to_string(),
            title: "Чекпоинты: История машины времени".to_string(),
            category: "Checkpoints".to_string(),
            shortcut: Some("Ctrl+Alt+H".to_string()),
            description: Some("SCR-04: Просмотр и мгновенный откат снимков".to_string()),
        },
        PaletteCommandItem {
            id: "ai.inline".to_string(),
            title: "AI: Вызвать инлайн-генератор в редакторе".to_string(),
            category: "AI".to_string(),
            shortcut: Some("Ctrl+K".to_string()),
            description: Some("SCR-02: Инлайн оверлей с правками по выделенному коду".to_string()),
        },
        PaletteCommandItem {
            id: "pipeline.coder".to_string(),
            title: "Субагент /coder: Запустить кодирование задачи".to_string(),
            category: "Subagent".to_string(),
            shortcut: None,
            description: Some("Запускает Senior Systems & Desktop Coder".to_string()),
        },
        PaletteCommandItem {
            id: "pipeline.reviewer".to_string(),
            title: "Субагент /reviewer: Независимый аудит качества кода".to_string(),
            category: "Subagent".to_string(),
            shortcut: None,
            description: Some("Проводит проверку правил 01-14 и тестов".to_string()),
        },
        PaletteCommandItem {
            id: "pipeline.orchestrator".to_string(),
            title: "Субагент /orchestrator: Сквозная оркестрация фазы".to_string(),
            category: "Subagent".to_string(),
            shortcut: None,
            description: Some("Координирует цикл «Кодер -> Ревьюер» до зеленых тестов".to_string()),
        },
    ]
}

// ----------------------------------------------------------------------------
// AST Symbol Extraction from file content
// ----------------------------------------------------------------------------

pub fn extract_symbols_from_content(content: &str, file_path: &str) -> Vec<PaletteAstSymbol> {
    let mut symbols = Vec::new();
    let lang = detect_language(file_path);

    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        let line_number = (idx + 1) as i32;

        let is_func = match lang {
            "rust" => {
                trimmed.starts_with("pub fn ")
                    || trimmed.starts_with("fn ")
                    || trimmed.starts_with("async fn ")
                    || trimmed.starts_with("pub async fn ")
            }
            "typescript" | "javascript" => {
                trimmed.starts_with("export function ")
                    || trimmed.starts_with("function ")
                    || (trimmed.starts_with("export const ")
                        && (line.contains("=>") || line.contains("function")))
                    || (trimmed.starts_with("const ")
                        && (line.contains("=>") || line.contains("function")))
                    || trimmed.starts_with("async function ")
            }
            "python" => trimmed.starts_with("def ") || trimmed.starts_with("async def "),
            _ => false,
        };

        let is_class = match lang {
            "rust" => {
                trimmed.starts_with("pub struct ")
                    || trimmed.starts_with("struct ")
                    || trimmed.starts_with("pub enum ")
                    || trimmed.starts_with("enum ")
                    || trimmed.starts_with("impl ")
                    || trimmed.starts_with("pub trait ")
                    || trimmed.starts_with("trait ")
            }
            "typescript" | "javascript" => {
                trimmed.starts_with("export class ")
                    || trimmed.starts_with("class ")
                    || trimmed.starts_with("export interface ")
                    || trimmed.starts_with("interface ")
                    || trimmed.starts_with("export type ")
                    || trimmed.starts_with("type ")
            }
            "python" => trimmed.starts_with("class "),
            _ => false,
        };

        if is_func {
            let name = parse_symbol_name(trimmed);
            symbols.push(PaletteAstSymbol {
                name,
                kind: "function".to_string(),
                line_number,
                detail: Some(trimmed.chars().take(60).collect()),
            });
        } else if is_class {
            let name = parse_symbol_name(trimmed);
            symbols.push(PaletteAstSymbol {
                name,
                kind: "class".to_string(),
                line_number,
                detail: Some(trimmed.chars().take(60).collect()),
            });
        }
    }

    symbols
}

fn parse_symbol_name(line: &str) -> String {
    let clean = line
        .replace("export", "")
        .replace("pub", "")
        .replace("async", "")
        .replace("const", "")
        .replace("function", "")
        .replace("fn", "")
        .replace("struct", "")
        .replace("enum", "")
        .replace("trait", "")
        .replace("impl", "")
        .replace("class", "")
        .replace("interface", "")
        .replace("type", "")
        .replace("def", "");

    let parts: Vec<&str> = clean
        .split(|c: char| {
            c == '(' || c == '<' || c == '{' || c == ':' || c == '=' || c.is_whitespace()
        })
        .filter(|s| !s.trim().is_empty())
        .collect();

    parts.first().unwrap_or(&"symbol").trim().to_string()
}

// ----------------------------------------------------------------------------
// Tauri IPC Commands
// ----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_palette_get_available_commands() -> Result<Vec<PaletteCommandItem>, String> {
    Ok(get_builtin_ide_commands())
}

#[tauri::command]
pub async fn cmd_palette_get_symbols(
    file_content: String,
    file_path: String,
) -> Result<Vec<PaletteAstSymbol>, String> {
    Ok(extract_symbols_from_content(&file_content, &file_path))
}

#[tauri::command]
pub async fn cmd_palette_search_checkpoints(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
    query: String,
    limit: usize,
) -> Result<Vec<PaletteCheckpointItem>, String> {
    let conn = db_manager.get_project_conn()?;
    let pattern = format!("%{}%", query.trim().to_lowercase());

    let mut stmt = conn
        .prepare(
            "SELECT id, description, files_changed_count, is_pinned, trigger_type, created_at
             FROM checkpoints
             WHERE deleted_at IS NULL AND (lower(description) LIKE ? OR lower(id) LIKE ?)
             ORDER BY is_pinned DESC, created_at DESC
             LIMIT ?",
        )
        .map_err(|e| format!("Prepare error: {e}"))?;

    let rows = stmt
        .query_map(rusqlite::params![&pattern, &pattern, limit as i64], |row| {
            let id: String = row.get(0)?;
            let description: String = row.get(1)?;
            let files_count: i32 = row.get(2)?;
            let is_pinned: i64 = row.get(3)?;
            let trigger_type: String = row.get(4)?;
            let created_at: String = row.get(5)?;

            Ok(PaletteCheckpointItem {
                id,
                title: description,
                file_count: files_count,
                is_pinned: is_pinned != 0,
                trigger_type,
                created_at,
            })
        })
        .map_err(|e| format!("Query map error: {e}"))?;

    let mut list = Vec::new();
    for r in rows.flatten() {
        list.push(r);
    }

    Ok(list)
}
