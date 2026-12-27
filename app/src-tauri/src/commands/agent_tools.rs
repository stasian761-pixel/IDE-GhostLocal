use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Structured file-system action extracted from the local LLM's Turbo response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AgentToolCall {
    WriteFile {
        path: String,
        content: String,
    },
    EditFile {
        path: String,
        search: String,
        replace: String,
    },
    CreateSkill {
        name: String,
        description: String,
        content: String,
        scope: String,
    },
    CreateDir {
        path: String,
    },
    MoveFile {
        from: String,
        to: String,
    },
    DeleteFile {
        path: String,
    },
}

/// Execution outcome for a single autonomous agent file action.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentActionResult {
    pub action: String,
    pub relative_path: String,
    pub absolute_path: String,
    pub bytes_written: usize,
    pub success: bool,
    pub requires_approval: bool,
    pub risk_warning: Option<String>,
    pub safe_alternatives: Vec<String>,
    pub message: String,
}

/// Risk classification for actions touching critical infrastructure or causing irreversible changes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CriticalActionWarning {
    pub reason: String,
    pub safe_alternatives: Vec<String>,
}

/// Returns `Some(CriticalActionWarning)` if the action deletes a file or overwrites
/// an existing critical infrastructure / configuration / database / rule file.
pub fn classify_critical_risk(
    project_root: &Path,
    call: &AgentToolCall,
) -> Option<CriticalActionWarning> {
    match call {
        AgentToolCall::DeleteFile { path } => Some(CriticalActionWarning {
            reason: format!(
                "НЕОБРАТИМОЕ УДАЛЕНИЕ файла `{path}` — может нарушить работу проекта или привести к потере данных"
            ),
            safe_alternatives: vec![
                format!("Создать защитный чекпоинт (снимок) перед удалением `{path}`"),
                format!("Переименовать `{path}` в `{path}.bak` или переместить в папку `archive/` вместо удаления"),
                "Выполнить удаление вручную после проверки зависимостей и импортов".to_string(),
            ],
        }),
        AgentToolCall::WriteFile { path, .. } | AgentToolCall::EditFile { path, .. } => {
            let abs = resolve_safe_workspace_path(project_root, path).ok()?;
            if !abs.is_file() {
                return None;
            }
            if is_critical_infrastructure_path(path) {
                return Some(CriticalActionWarning {
                    reason: format!(
                        "КРИТИЧЕСКАЯ ИНФРАСТРУКТУРА: перезапись существующего файла `{path}` может сломать сборку, конфигурацию, БД или безопасность проекта"
                    ),
                    safe_alternatives: vec![
                        format!("Создать защитный чекпоинт (снимок) перед изменением `{path}`"),
                        format!("Записать предлагаемый вариант рядом как `{path}.draft` и сравнить в Monaco Split Diff"),
                        "Переключиться в режим «👥 Код + Ревью» для поэтапного ревью и безопасного применения правок".to_string(),
                    ],
                });
            }
            None
        }
        AgentToolCall::MoveFile { from, .. } => {
            if is_critical_infrastructure_path(from) {
                return Some(CriticalActionWarning {
                    reason: format!(
                        "КРИТИЧЕСКАЯ ИНФРАСТРУКТУРА: перемещение/переименование `{from}` может сломать проект"
                    ),
                    safe_alternatives: vec![
                        format!("Создать защитный чекпоинт перед переименованием `{from}`"),
                    ],
                });
            }
            None
        }
        AgentToolCall::CreateDir { .. } | AgentToolCall::CreateSkill { .. } => None,
    }
}

fn is_critical_infrastructure_path(rel_path: &str) -> bool {
    let normalized = rel_path.trim().replace('\\', "/").to_ascii_lowercase();
    let file_name = normalized.rsplit('/').next().unwrap_or(&normalized);

    const CRITICAL_FILENAMES: &[&str] = &[
        "package.json",
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "cargo.toml",
        "cargo.lock",
        "tauri.conf.json",
        "tsconfig.json",
        "vite.config.ts",
        "vite.config.js",
        "dockerfile",
        "docker-compose.yml",
        "docker-compose.yaml",
        ".gitignore",
        "makefile",
        "build.rs",
        "migrations.rs",
    ];
    if CRITICAL_FILENAMES.contains(&file_name) {
        return true;
    }

    if file_name.starts_with(".env")
        || file_name.ends_with(".db")
        || file_name.ends_with(".sqlite")
        || file_name.ends_with(".sqlite3")
        || file_name.ends_with(".sql")
        || file_name.ends_with(".key")
        || file_name.ends_with(".pem")
    {
        return true;
    }

    normalized.starts_with("rules/")
        || (normalized.starts_with(".agents/") && !normalized.starts_with(".agents/skills/"))
        || normalized.starts_with(".github/workflows/")
        || normalized.contains("/migrations/")
}

/// Lists top-level entries of the open project so the local LLM knows the workspace context.
pub fn summarize_workspace_files(project_root: &Path, max_entries: usize) -> String {
    let Ok(entries) = fs::read_dir(project_root) else {
        return String::new();
    };
    let mut names: Vec<String> = entries
        .filter_map(|e| e.ok())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name == "node_modules" || name == "target" {
                return None;
            }
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            Some(if is_dir { format!("{name}/") } else { name })
        })
        .collect();
    names.sort();
    names.truncate(max_entries);
    names.join(", ")
}

fn collect_directory_tree_entries(
    root: &Path,
    dir: &Path,
    depth: usize,
    max_depth: usize,
    max_entries: usize,
    out: &mut Vec<String>,
) {
    if depth > max_depth || out.len() >= max_entries {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut children: Vec<(String, PathBuf, bool)> = entries
        .filter_map(|e| e.ok())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || should_skip_walk_dir(&name) {
                return None;
            }
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            Some((name, entry.path(), is_dir))
        })
        .collect();
    children.sort_by(|a, b| a.0.cmp(&b.0));

    for (_name, path, is_dir) in children {
        if out.len() >= max_entries {
            break;
        }
        let rel = path
            .strip_prefix(root)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");
        if is_dir {
            if depth < max_depth {
                let before = out.len();
                collect_directory_tree_entries(root, &path, depth + 1, max_depth, max_entries, out);
                if out.len() == before && out.len() < max_entries {
                    out.push(format!("{rel}/"));
                }
            } else {
                out.push(format!("{rel}/"));
            }
        } else {
            out.push(rel);
        }
    }
}

/// Recursively builds a sorted comma-separated tree of relative paths up to `max_depth`
/// (skipping `.git`, `node_modules`, `target`, and hidden dot-entries) so the agent sees nested files.
pub fn summarize_directory_tree(root: &Path, max_depth: usize, max_entries: usize) -> String {
    if max_entries == 0 || !root.is_dir() {
        return String::new();
    }
    let mut out = Vec::new();
    collect_directory_tree_entries(root, root, 0, max_depth, max_entries, &mut out);
    out.sort();
    out.truncate(max_entries);
    out.join(", ")
}

/// Read-only inspection tool calls emitted by the local LLM during ReAct reasoning.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadOnlyToolCall {
    ReadFile {
        path: String,
    },
    ReadFileLines {
        path: String,
        start_line: usize,
        end_line: usize,
    },
    GrepSearch {
        pattern: String,
        glob: Option<String>,
    },
    ListDir {
        path: String,
    },
    SshExec {
        profile: String,
        cmd: String,
    },
    WebSearch {
        query: String,
    },
    WebFetch {
        url: String,
    },
    RunCommand {
        cmd: String,
    },
}

/// Parses `<read_file>`, `<list_dir>`, `<ssh_exec>`, `<web_search>`, `<web_fetch>`,
/// and `<run_command>` inspection tags from the LLM output.
pub fn parse_read_only_tool_calls(response_text: &str) -> Vec<ReadOnlyToolCall> {
    let mut calls = Vec::new();
    if let Ok(re_read) = Regex::new(r#"(?is)<read_file\s+path=["']([^"']+)["']\s*/?>"#) {
        for cap in re_read.captures_iter(response_text) {
            if let Some(p) = cap.get(1) {
                calls.push(ReadOnlyToolCall::ReadFile {
                    path: p.as_str().trim().to_string(),
                });
            }
        }
    }
    if let Ok(re_lines) = Regex::new(r#"(?is)<read_file_lines\s+([^>]+?)\s*/?>"#) {
        for cap in re_lines.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                if let Some(path) =
                    extract_xml_attr(a, "path").or_else(|| extract_xml_attr(a, "file_path"))
                {
                    let start_line = extract_xml_attr(a, "start")
                        .or_else(|| extract_xml_attr(a, "start_line"))
                        .and_then(|s| s.parse::<usize>().ok())
                        .unwrap_or(1)
                        .max(1);
                    let end_line = extract_xml_attr(a, "end")
                        .or_else(|| extract_xml_attr(a, "end_line"))
                        .and_then(|s| s.parse::<usize>().ok())
                        .unwrap_or(start_line + 80)
                        .max(start_line);
                    calls.push(ReadOnlyToolCall::ReadFileLines {
                        path,
                        start_line,
                        end_line,
                    });
                }
            }
        }
    }
    if let Ok(re_grep) = Regex::new(r#"(?is)<grep_search\s+([^>]+?)\s*/?>"#) {
        for cap in re_grep.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                if let Some(pattern) =
                    extract_xml_attr(a, "pattern").or_else(|| extract_xml_attr(a, "query"))
                {
                    let glob = extract_xml_attr(a, "glob").or_else(|| extract_xml_attr(a, "ext"));
                    calls.push(ReadOnlyToolCall::GrepSearch { pattern, glob });
                }
            }
        }
    }
    if let Ok(re_list) = Regex::new(r#"(?is)<list_dir\s+path=["']([^"']+)["']\s*/?>"#) {
        for cap in re_list.captures_iter(response_text) {
            if let Some(p) = cap.get(1) {
                calls.push(ReadOnlyToolCall::ListDir {
                    path: p.as_str().trim().to_string(),
                });
            }
        }
    }
    if let Ok(re_ssh) = Regex::new(r#"(?is)<ssh_exec\s+([^>]+?)\s*/?>"#) {
        for cap in re_ssh.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                let profile = extract_xml_attr(a, "profile")
                    .or_else(|| extract_xml_attr(a, "host"))
                    .unwrap_or_default();
                let cmd = extract_xml_attr(a, "cmd")
                    .or_else(|| extract_xml_attr(a, "command"))
                    .unwrap_or_default();
                if !profile.is_empty() && !cmd.is_empty() {
                    calls.push(ReadOnlyToolCall::SshExec { profile, cmd });
                }
            }
        }
    }
    if let Ok(re_ws) = Regex::new(r#"(?is)<web_search\s+([^>]+?)\s*/?>"#) {
        for cap in re_ws.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                if let Some(query) =
                    extract_xml_attr(a, "query").or_else(|| extract_xml_attr(a, "q"))
                {
                    calls.push(ReadOnlyToolCall::WebSearch { query });
                }
            }
        }
    }
    if let Ok(re_wf) = Regex::new(r#"(?is)<web_fetch\s+([^>]+?)\s*/?>"#) {
        for cap in re_wf.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                if let Some(url) = extract_xml_attr(a, "url") {
                    calls.push(ReadOnlyToolCall::WebFetch { url });
                }
            }
        }
    }
    if let Ok(re_cmd) = Regex::new(r#"(?is)<run_command\s+([^>]+?)\s*/?>"#) {
        for cap in re_cmd.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                if let Some(cmd) =
                    extract_xml_attr(a, "cmd").or_else(|| extract_xml_attr(a, "command"))
                {
                    calls.push(ReadOnlyToolCall::RunCommand { cmd });
                }
            }
        }
    }
    calls.truncate(4);
    calls
}

const FORBIDDEN_READ_SEGMENTS: &[&str] = &[
    "c:/windows",
    "c:/program files",
    "c:/programdata",
    "/.ssh",
    "/.gnupg",
    "/.aws",
    "/appdata/local/google",
    "/appdata/roaming/mozilla",
    "/.env",
    "/.git",
    "id_rsa",
    "id_ed25519",
    ".pem",
    ".key",
];

fn has_forbidden_read_segment(normalized_slash_path: &str) -> bool {
    let lower = normalized_slash_path.to_lowercase();
    FORBIDDEN_READ_SEGMENTS.iter().any(|s| lower.contains(s))
}

/// Returns `true` when `path` is a safe non-system, non-secret local directory for read-only access.
/// Strictly blocks filesystem/drive roots (e.g. `C:\`, `D:\`, `/`).
pub fn is_safe_external_read_dir(path: &Path) -> bool {
    if path.parent().is_none() {
        return false;
    }
    let norm = path
        .to_string_lossy()
        .trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string();
    let unprefixed = norm.strip_prefix("//?/").unwrap_or(&norm);
    if unprefixed.len() <= 2
        || unprefixed.contains('\0')
        || unprefixed.contains("..")
        || has_forbidden_read_segment(unprefixed)
    {
        return false;
    }
    path.is_dir()
}

/// Resolves a path for READ-ONLY inspection:
/// 1) Inside `project_root` via `resolve_safe_workspace_path`, OR
/// 2) Explicit external local file/folder path (strictly blocking system & secret directories!).
pub fn resolve_safe_read_path(project_root: &Path, raw_path: &str) -> Result<PathBuf, String> {
    if let Ok(inside) = resolve_safe_workspace_path(project_root, raw_path) {
        return Ok(inside);
    }
    let trimmed = raw_path.trim().replace('\\', "/");
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.contains("..") {
        return Err(format!(
            "PATH_TRAVERSAL_BLOCKED: недопустимый путь чтения '{raw_path}'"
        ));
    }
    let is_windows_abs = trimmed.len() >= 3
        && trimmed.as_bytes()[0].is_ascii_alphabetic()
        && trimmed.as_bytes()[1] == b':'
        && trimmed.as_bytes()[2] == b'/';
    if !is_windows_abs {
        return Err(format!(
            "PATH_TRAVERSAL_BLOCKED: выход за пределы проекта запрещён ('{raw_path}')"
        ));
    }
    if has_forbidden_read_segment(&trimmed) {
        return Err(format!(
            "SECURITY_BLOCKED: чтение системных или секретных файлов запрещено ('{raw_path}')"
        ));
    }
    Ok(PathBuf::from(raw_path.trim()))
}

/// Resolves a path for READ-ONLY inspection across `project_root` and attached `extra_read_roots`:
/// 1) Tries `resolve_safe_workspace_path(project_root, raw_path)` — returns it if it exists.
/// 2) Tries each root in `extra_read_roots` — returns the first match that exists on disk.
/// 3) Falls back to `resolve_safe_read_path(project_root, raw_path)`.
pub fn resolve_safe_read_path_with_roots(
    project_root: &Path,
    extra_read_roots: &[PathBuf],
    raw_path: &str,
) -> Result<PathBuf, String> {
    if let Ok(inside) = resolve_safe_workspace_path(project_root, raw_path) {
        if inside.exists() {
            return Ok(inside);
        }
    }
    for extra_root in extra_read_roots {
        if let Ok(inside_extra) = resolve_safe_workspace_path(extra_root, raw_path) {
            let norm = inside_extra.to_string_lossy().replace('\\', "/");
            let unprefixed = norm.strip_prefix("//?/").unwrap_or(&norm);
            if has_forbidden_read_segment(unprefixed) {
                return Err(format!(
                    "SECURITY_BLOCKED: чтение системных или секретных файлов запрещено ('{raw_path}')"
                ));
            }
            if inside_extra.exists() {
                return Ok(inside_extra);
            }
        }
    }
    resolve_safe_read_path(project_root, raw_path)
}

/// Classifies whether a local shell command is safe to execute autonomously in `project_root`.
pub fn is_safe_local_command(raw_cmd: &str) -> Result<(), String> {
    let cmd = raw_cmd.trim();
    if cmd.is_empty() {
        return Err("Пустая команда".to_string());
    }
    const FORBIDDEN_OPS: &[&str] = &[";", "&&", "||", "|", ">", "<", "$(", "`", "\n", "\r"];
    for op in FORBIDDEN_OPS {
        if cmd.contains(op) {
            return Err(format!(
                "Команда содержит управляющий оператор `{op}` — требуется ручной запуск в терминале"
            ));
        }
    }
    let lower = cmd.to_ascii_lowercase();
    let mut parts = lower.split_whitespace();
    let bin = parts.next().unwrap_or("");
    let second = parts.next().unwrap_or("");
    let allowed = match bin {
        "python" | "python3" | "py" | "pytest" | "node" | "dir" | "ls" | "pwd" | "echo"
        | "where" | "whoami" | "rustc" => true,
        "git" => matches!(
            second,
            "status" | "log" | "diff" | "branch" | "show" | "tag"
        ),
        "cargo" => matches!(second, "check" | "test" | "clippy" | "fmt" | "--version"),
        "npm" => matches!(second, "test" | "run" | "--version"),
        "npx" => matches!(second, "vitest" | "tsc" | "biome"),
        "pip" => matches!(second, "list" | "show" | "--version"),
        _ => false,
    };
    if !allowed {
        return Err(format!(
            "Команда `{bin}` не входит в безопасный список автозапуска — запустите её вручную в терминале"
        ));
    }
    Ok(())
}

/// Executes a whitelisted local command inside `project_root` with a 15-second timeout.
pub async fn execute_safe_local_command(project_root: &Path, raw_cmd: &str) -> String {
    if let Err(reason) = is_safe_local_command(raw_cmd) {
        return format!("[КОМАНДА ОСТАНОВЛЕНА `{raw_cmd}`]: {reason}");
    }
    let mut cmd = tokio::process::Command::new("cmd.exe");
    cmd.args(["/C", raw_cmd.trim()])
        .current_dir(project_root)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(0x08000000);
    }

    match tokio::time::timeout(std::time::Duration::from_secs(15), cmd.output()).await {
        Ok(Ok(out)) => {
            let code = out.status.code().unwrap_or(-1);
            let stdout: String =
                crate::commands::subagents::censor_secrets(&String::from_utf8_lossy(&out.stdout))
                    .chars()
                    .take(2400)
                    .collect();
            let stderr: String =
                crate::commands::subagents::censor_secrets(&String::from_utf8_lossy(&out.stderr))
                    .chars()
                    .take(1000)
                    .collect();
            format!(
                "[РЕЗУЛЬТАТ КОМАНДЫ `{raw_cmd}` | exit={code}]\nSTDOUT:\n```\n{stdout}\n```{}{}",
                if stderr.is_empty() {
                    ""
                } else {
                    "\nSTDERR:\n```\n"
                },
                if stderr.is_empty() {
                    String::new()
                } else {
                    format!("{stderr}\n```")
                }
            )
        }
        Ok(Err(e)) => format!("[ОШИБКА ЗАПУСКА `{raw_cmd}`]: {e}"),
        Err(_) => format!("[ТАЙМАУТ КОМАНДЫ (15с) `{raw_cmd}`]"),
    }
}

/// Executes read-only filesystem inspection calls (`<read_file>`, `<read_file_lines>`,
/// `<list_dir>`, `<grep_search>`) across `project_root` and attached `extra_read_roots`.
pub fn execute_read_only_tool_calls_with_roots(
    project_root: &Path,
    extra_read_roots: &[PathBuf],
    calls: &[ReadOnlyToolCall],
) -> String {
    let mut blocks = Vec::new();
    for call in calls {
        match call {
            ReadOnlyToolCall::ReadFile { path } => {
                match resolve_safe_read_path_with_roots(project_root, extra_read_roots, path) {
                    Ok(abs) if abs.is_file() => match fs::read_to_string(&abs) {
                        Ok(content) => {
                            let safe = crate::commands::subagents::censor_secrets(&content);
                            let mut chars = safe.chars();
                            let truncated: String = chars.by_ref().take(3200).collect();
                            let suffix = if chars.next().is_some() {
                                "\n... [файл обрезан до 3200 символов]"
                            } else {
                                ""
                            };
                            blocks.push(format!(
                                "[СОДЕРЖИМОЕ ФАЙЛА `{path}`]:\n```\n{truncated}{suffix}\n```"
                            ));
                        }
                        Err(e) => blocks.push(format!("[ОШИБКА ЧТЕНИЯ `{path}`]: {e}")),
                    },
                    Ok(_) => blocks.push(format!("[ФАЙЛ `{path}` НЕ НАЙДЕН]")),
                    Err(e) => blocks.push(format!("[ДОСТУП ЗАПРЕЩЁН `{path}`]: {e}")),
                }
            }
            ReadOnlyToolCall::ReadFileLines {
                path,
                start_line,
                end_line,
            } => match resolve_safe_read_path_with_roots(project_root, extra_read_roots, path) {
                Ok(abs) if abs.is_file() => match fs::read_to_string(&abs) {
                    Ok(content) => {
                        let safe = crate::commands::subagents::censor_secrets(&content);
                        let lines: Vec<&str> = safe.lines().collect();
                        let total_lines = lines.len();
                        let s_idx = start_line.saturating_sub(1).min(total_lines);
                        let capped_end = (*end_line).min(start_line.saturating_add(199));
                        let e_idx = capped_end.min(total_lines);
                        let mut numbered = String::new();
                        for (offset, line) in lines[s_idx..e_idx].iter().enumerate() {
                            let line_no = s_idx + offset + 1;
                            let entry = format!("L{line_no}: {line}\n");
                            if numbered.len() + entry.len() > 3600 {
                                numbered.push_str("... [достигнут лимит 3600 символов]\n");
                                break;
                            }
                            numbered.push_str(&entry);
                        }
                        blocks.push(format!(
                            "[СТРОКИ {}-{} из {} ФАЙЛА `{path}`]:\n```\n{}\n```",
                            s_idx + 1,
                            e_idx,
                            total_lines,
                            numbered.trim_end()
                        ));
                    }
                    Err(e) => blocks.push(format!("[ОШИБКА ЧТЕНИЯ `{path}`]: {e}")),
                },
                Ok(_) => blocks.push(format!("[ФАЙЛ `{path}` НЕ НАЙДЕН]")),
                Err(e) => blocks.push(format!("[ДОСТУП ЗАПРЕЩЁН `{path}`]: {e}")),
            },
            ReadOnlyToolCall::GrepSearch { pattern, glob } => {
                blocks.push(execute_grep_search_with_roots(
                    project_root,
                    extra_read_roots,
                    pattern,
                    glob.as_deref(),
                ));
            }
            ReadOnlyToolCall::ListDir { path } => {
                let target_res = if is_project_root_alias(project_root, path) {
                    Ok(project_root.to_path_buf())
                } else {
                    resolve_safe_read_path_with_roots(project_root, extra_read_roots, path)
                };
                match target_res {
                    Ok(abs) if abs.is_dir() => {
                        let listing = summarize_directory_tree(&abs, 2, 60);
                        blocks.push(format!(
                            "[СОДЕРЖИМОЕ ПАПКИ `{path}`]: {}",
                            if listing.is_empty() {
                                "(пусто)"
                            } else {
                                &listing
                            }
                        ));
                    }
                    Ok(_) => blocks.push(format!("[ПАПКА `{path}` НЕ НАЙДЕНА]")),
                    Err(e) => blocks.push(format!("[ДОСТУП ЗАПРЕЩЁН `{path}`]: {e}")),
                }
            }
            ReadOnlyToolCall::SshExec { .. }
            | ReadOnlyToolCall::WebSearch { .. }
            | ReadOnlyToolCall::WebFetch { .. }
            | ReadOnlyToolCall::RunCommand { .. } => {
                // Handled asynchronously in `subagents.rs` ReAct loop
            }
        }
    }
    blocks.join("\n\n")
}

/// Executes read-only filesystem inspection calls (`<read_file>`, `<list_dir>`) inside `project_root`.
pub fn execute_read_only_tool_calls(project_root: &Path, calls: &[ReadOnlyToolCall]) -> String {
    execute_read_only_tool_calls_with_roots(project_root, &[], calls)
}

/// Formats a concise Russian live-activity status string for the UI chat feed
/// describing the read-only inspection tools being executed in the current ReAct step.
pub fn format_read_only_tool_status(calls: &[ReadOnlyToolCall]) -> String {
    if calls.is_empty() {
        return String::new();
    }
    let parts: Vec<String> = calls
        .iter()
        .take(3)
        .map(|call| match call {
            ReadOnlyToolCall::ListDir { path } => format!("📂 Читаю папку: {path}"),
            ReadOnlyToolCall::ReadFile { path } => format!("📄 Читаю файл: {path}"),
            ReadOnlyToolCall::ReadFileLines {
                path,
                start_line,
                end_line,
            } => format!("📄 Читаю файл: {path} (строки {start_line}–{end_line})"),
            ReadOnlyToolCall::GrepSearch { pattern, .. } => {
                format!("🔍 Ищу по проекту: {pattern}")
            }
            ReadOnlyToolCall::WebSearch { query } => format!("🌐 Веб-поиск: {query}"),
            ReadOnlyToolCall::WebFetch { url } => format!("🌐 Загружаю страницу: {url}"),
            ReadOnlyToolCall::RunCommand { cmd } => format!("⚡ Выполняю команду: {cmd}"),
            ReadOnlyToolCall::SshExec { profile, cmd } => format!("🖥️ SSH ({profile}): {cmd}"),
        })
        .collect();
    let joined = parts.join(" • ");
    if calls.len() > 3 {
        format!("{joined} (+{})", calls.len() - 3)
    } else {
        joined
    }
}

/// Autonomous global memory entry emitted by the LLM via `<remember ... />` or `<remember ...>...</remember>`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RememberToolCall {
    pub kind: String,
    pub trigger_context: String,
    pub behavior_rule: String,
}

fn normalize_remember_kind(raw: Option<String>) -> String {
    match raw.as_deref().map(str::trim) {
        Some("action_rule") => "action_rule".to_string(),
        Some("successful_pattern") => "successful_pattern".to_string(),
        Some("learned_fact") => "learned_fact".to_string(),
        _ => "learned_fact".to_string(),
    }
}

const MAX_REMEMBER_TRIGGER_CHARS: usize = 80;
const MAX_REMEMBER_RULE_CHARS: usize = 300;

fn truncate_chars_utf8(text: &str, max_chars: usize) -> String {
    text.trim().chars().take(max_chars).collect()
}

fn build_remember_call(attrs: &str, body_override: Option<&str>) -> Option<RememberToolCall> {
    let raw_rule = body_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or_else(|| extract_xml_attr(attrs, "rule"))
        .unwrap_or_default();
    let behavior_rule = truncate_chars_utf8(&raw_rule, MAX_REMEMBER_RULE_CHARS);
    if behavior_rule.is_empty() {
        return None;
    }
    let raw_trigger = extract_xml_attr(attrs, "trigger")
        .or_else(|| extract_xml_attr(attrs, "trigger_context"))
        .unwrap_or_else(|| "общее".to_string());
    let trigger_context = truncate_chars_utf8(&raw_trigger, MAX_REMEMBER_TRIGGER_CHARS);
    let kind = normalize_remember_kind(extract_xml_attr(attrs, "kind"));
    Some(RememberToolCall {
        kind,
        trigger_context,
        behavior_rule,
    })
}

/// Parses autonomous `<remember trigger="..." rule="..." kind="action_rule|learned_fact|successful_pattern" />`
/// and paired `<remember trigger="..." kind="...">rule</remember>` tags from the visible portion of an LLM reply.
/// Preserves document order, caps at 3 tags per turn, and ignores empty `behavior_rule` entries.
pub fn parse_remember_tool_calls(response_text: &str) -> Vec<RememberToolCall> {
    let visible = match response_text.rfind("</think>") {
        Some(idx) => &response_text[idx + "</think>".len()..],
        None => response_text,
    };

    let mut indexed_calls: Vec<(usize, RememberToolCall)> = Vec::new();
    let mut matched_ranges: Vec<(usize, usize)> = Vec::new();

    if let Ok(re_self) = Regex::new(r#"(?is)<remember\s+((?:"[^"]*"|'[^']*'|[^>"'])+?)\s*/>"#) {
        for cap in re_self.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            matched_ranges.push((full.start(), full.end()));
            if let Some(call) = build_remember_call(attrs.as_str(), None) {
                indexed_calls.push((full.start(), call));
            }
        }
    }

    if let Ok(re_paired) = Regex::new(
        r#"(?is)<remember\s+((?:"[^"]*"|'[^']*'|[^>"'/]|/+[^>"'/])+)>([\s\S]*?)</remember>"#,
    ) {
        for cap in re_paired.captures_iter(visible) {
            let (Some(full), Some(attrs), Some(body)) = (cap.get(0), cap.get(1), cap.get(2)) else {
                continue;
            };
            if is_inside_ranges(full.start(), &matched_ranges) {
                continue;
            }
            if let Some(call) = build_remember_call(attrs.as_str(), Some(body.as_str())) {
                indexed_calls.push((full.start(), call));
            }
        }
    }

    indexed_calls.sort_by_key(|(pos, _)| *pos);
    indexed_calls
        .into_iter()
        .take(3)
        .map(|(_, call)| call)
        .collect()
}

/// Returns `true` when `reply` contains visible user-facing text after stripping
/// `<think>...</think>` blocks, read-only tool XML tags, `<remember>` tags, and separators (`---`).
pub fn has_visible_reply_text(reply: &str) -> bool {
    let mut cleaned = reply.to_string();
    if let Ok(re_think) = Regex::new(r"(?is)<think>.*?</think>") {
        cleaned = re_think.replace_all(&cleaned, "").into_owned();
    }
    if let Some(last_close) = cleaned.rfind("</think>") {
        cleaned = cleaned[last_close + "</think>".len()..].to_string();
    }
    if let Ok(re_open_think) = Regex::new(r"(?is)<think>.*$") {
        cleaned = re_open_think.replace_all(&cleaned, "").into_owned();
    }
    if let Ok(re_rem_self) = Regex::new(r#"(?is)<remember\s+(?:"[^"]*"|'[^']*'|[^>"'])*?/>"#) {
        cleaned = re_rem_self.replace_all(&cleaned, "").into_owned();
    }
    if let Ok(re_rem_paired) =
        Regex::new(r#"(?is)<remember\s+(?:"[^"]*"|'[^']*'|[^>"'/]|/+[^>"'/])*>[\s\S]*?</remember>"#)
    {
        cleaned = re_rem_paired.replace_all(&cleaned, "").into_owned();
    }
    if let Ok(re_tools) = Regex::new(
        r"(?is)<(?:read_file|read_file_lines|list_dir|grep_search|web_search|web_fetch|run_command|ssh_exec)\s+[^>]*?/?>",
    ) {
        cleaned = re_tools.replace_all(&cleaned, "").into_owned();
    }
    cleaned.lines().any(|line| {
        let trimmed = line.trim();
        !trimmed.is_empty() && !trimmed.chars().all(|c| c == '-')
    })
}

fn should_skip_walk_dir(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | ".next"
            | "__pycache__"
            | ".venv"
            | "venv"
            | ".localghost_snapshots"
    )
}

fn matches_simple_glob(file_name: &str, glob: &str) -> bool {
    let g = glob.trim().to_ascii_lowercase();
    if g.is_empty() || g == "*" {
        return true;
    }
    let f = file_name.to_ascii_lowercase();
    if let Some(ext) = g.strip_prefix("*.") {
        return f.ends_with(&format!(".{ext}"));
    }
    f.contains(g.trim_matches('*'))
}

fn collect_workspace_files(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    max_files: usize,
    out: &mut Vec<PathBuf>,
) {
    if depth > max_depth || out.len() >= max_files {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|x| x.path())).collect();
    paths.sort();
    for p in paths {
        if out.len() >= max_files {
            break;
        }
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or_default();
        if p.is_dir() {
            if !should_skip_walk_dir(name) {
                collect_workspace_files(&p, depth + 1, max_depth, max_files, out);
            }
        } else if p.is_file() {
            out.push(p);
        }
    }
}

/// Fast bounded grep across `project_root` and attached `extra_read_roots`
/// (up to 25 matches, skipping binary/ignored dirs).
pub fn execute_grep_search_with_roots(
    project_root: &Path,
    extra_read_roots: &[PathBuf],
    pattern: &str,
    glob: Option<&str>,
) -> String {
    let clean_pat = pattern.trim();
    if clean_pat.is_empty() {
        return "[GREP]: пустой поисковый запрос".to_string();
    }
    let re = Regex::new(&format!("(?i){}", regex::escape(clean_pat))).ok();
    let mut search_roots: Vec<&Path> = Vec::new();
    if project_root.is_dir() {
        search_roots.push(project_root);
    }
    for extra in extra_read_roots {
        if extra.is_dir() && extra.as_path() != project_root {
            search_roots.push(extra.as_path());
        }
    }

    let mut matches: Vec<String> = Vec::new();
    for root in search_roots {
        if matches.len() >= 25 {
            break;
        }
        let mut files = Vec::new();
        collect_workspace_files(root, 0, 5, 400, &mut files);

        for file in files {
            if matches.len() >= 25 {
                break;
            }
            let file_name = file.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if let Some(g) = glob {
                if !matches_simple_glob(file_name, g) {
                    continue;
                }
            }
            if fs::metadata(&file).map(|m| m.len()).unwrap_or(u64::MAX) > 256 * 1024 {
                continue;
            }
            let Ok(content) = fs::read_to_string(&file) else {
                continue;
            };
            let rel = file
                .strip_prefix(root)
                .unwrap_or(&file)
                .to_string_lossy()
                .replace('\\', "/");

            for (idx, line) in content.lines().enumerate() {
                let hit = match &re {
                    Some(r) => r.is_match(line),
                    None => line.to_lowercase().contains(&clean_pat.to_lowercase()),
                };
                if hit {
                    let safe_line = crate::commands::subagents::censor_secrets(line.trim());
                    let clipped: String = safe_line.chars().take(160).collect();
                    matches.push(format!("{rel}:{}: {clipped}", idx + 1));
                    if matches.len() >= 25 {
                        break;
                    }
                }
            }
        }
    }

    if matches.is_empty() {
        format!("[GREP `{clean_pat}`]: совпадений не найдено")
    } else {
        format!(
            "[GREP `{clean_pat}` ({} совп.)]:\n```\n{}\n```",
            matches.len(),
            matches.join("\n")
        )
    }
}

/// Fast bounded grep across `project_root` (up to 25 matches, skipping binary/ignored dirs).
pub fn execute_grep_search(project_root: &Path, pattern: &str, glob: Option<&str>) -> String {
    execute_grep_search_with_roots(project_root, &[], pattern, glob)
}

/// Builds a compact static RepoMap of exported/top-level symbols (`<= max_chars`, ~350-450 tokens)
/// so the local model sees the codebase skeleton without reading entire files.
pub fn build_compact_repo_map(project_root: &Path, max_chars: usize) -> Option<String> {
    if !project_root.is_dir() || max_chars < 120 {
        return None;
    }
    let mut files = Vec::new();
    collect_workspace_files(project_root, 0, 4, 160, &mut files);

    let mut lines_out: Vec<String> = Vec::new();
    let mut used_chars = 0usize;

    for file in files {
        let ext = file
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !matches!(ext.as_str(), "rs" | "ts" | "tsx" | "js" | "jsx" | "py") {
            continue;
        }
        let fname = file.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if fname.contains(".test.") || fname.contains(".spec.") {
            continue;
        }
        if fs::metadata(&file).map(|m| m.len()).unwrap_or(u64::MAX) > 128 * 1024 {
            continue;
        }
        let Ok(content) = fs::read_to_string(&file) else {
            continue;
        };

        let mut symbols: Vec<String> = Vec::new();
        for raw_line in content.lines() {
            if symbols.len() >= 5 {
                break;
            }
            let t = raw_line.trim();
            let is_symbol = t.starts_with("pub fn ")
                || t.starts_with("pub async fn ")
                || t.starts_with("pub struct ")
                || t.starts_with("pub enum ")
                || t.starts_with("export function ")
                || t.starts_with("export async function ")
                || t.starts_with("export const ")
                || t.starts_with("export interface ")
                || t.starts_with("export type ")
                || t.starts_with("export class ")
                || t.starts_with("def ")
                || t.starts_with("class ");
            if is_symbol {
                let sig = t
                    .split('{')
                    .next()
                    .unwrap_or(t)
                    .split("=>")
                    .next()
                    .unwrap_or(t)
                    .trim();
                let short_sig: String = sig.chars().take(68).collect();
                if !short_sig.is_empty() {
                    symbols.push(short_sig);
                }
            }
        }

        if symbols.is_empty() {
            continue;
        }
        let rel = file
            .strip_prefix(project_root)
            .unwrap_or(&file)
            .to_string_lossy()
            .replace('\\', "/");
        let entry = format!("- {rel}: {}", symbols.join("; "));
        if used_chars + entry.len() + 1 > max_chars {
            break;
        }
        used_chars += entry.len() + 1;
        lines_out.push(entry);
    }

    if lines_out.is_empty() {
        None
    } else {
        Some(format!(
            "[КАРТА СИМВОЛОВ ПРОЕКТА (RepoMap)]:\n{}",
            lines_out.join("\n")
        ))
    }
}

/// Parses `<write_file ...>`, `<create_dir path="..." />`,
/// and `<delete_file path="..." />` tags from the LLM response.
/// Resilient to real-world local LLM variations:
/// 1) Standard `<write_file path="a.md">body</write_file>`
/// 2) Attribute form `<write_file path="a.md" content="..." />` or unclosed `<write_file path="a.md" content="...`
/// 3) Unclosed body `<write_file path="a.md">body` when the model omits `</write_file>`.
pub fn parse_agent_tool_calls(response_text: &str) -> Vec<AgentToolCall> {
    let mut calls = Vec::new();

    if let Ok(re_dir) =
        Regex::new(r#"(?is)<create_dir\s+(?:path|file_path|dir)=["']([^"']+)["']\s*/?>"#)
    {
        for cap in re_dir.captures_iter(response_text) {
            if let Some(p) = cap.get(1) {
                calls.push(AgentToolCall::CreateDir {
                    path: p.as_str().trim().to_string(),
                });
            }
        }
    }

    let mut matched_ranges: Vec<(usize, usize)> = Vec::new();

    // 1. Standard closed `<write_file path="...">body</write_file>` (without `content=` attribute)
    if let Ok(re_write) = Regex::new(
        r#"(?is)<write_file\s+(?:path|file_path|filename)=["']([^"']+)["']\s*>([\s\S]*?)</write_file>"#,
    ) {
        for cap in re_write.captures_iter(response_text) {
            if let (Some(full), Some(p), Some(body)) = (cap.get(0), cap.get(1), cap.get(2)) {
                matched_ranges.push((full.start(), full.end()));
                calls.push(AgentToolCall::WriteFile {
                    path: p.as_str().trim().to_string(),
                    content: strip_leading_trailing_newline(body.as_str()),
                });
            }
        }
    }

    // 2. Attribute form `<write_file path="..." content="..." />` (including unclosed multi-line)
    if let Ok(re_attr_start) = Regex::new(
        r#"(?is)<write_file\s+(?:path|file_path|filename)=["']([^"']+)["']\s+content=(["'])"#,
    ) {
        for cap in re_attr_start.captures_iter(response_text) {
            let (Some(full), Some(p), Some(quote_m)) = (cap.get(0), cap.get(1), cap.get(2)) else {
                continue;
            };
            if is_inside_ranges(full.start(), &matched_ranges) {
                continue;
            }
            let content_start = full.end();
            let quote_char = quote_m.as_str();
            let rest = &response_text[content_start..];
            let (raw_body, consumed_len) = extract_attr_write_content(rest, quote_char);
            let cleaned = normalize_attr_content(&raw_body);
            if !cleaned.is_empty() {
                matched_ranges.push((full.start(), content_start + consumed_len));
                calls.push(AgentToolCall::WriteFile {
                    path: p.as_str().trim().to_string(),
                    content: cleaned,
                });
            }
        }
    }

    // 3. Unclosed `<write_file path="...">body` fallback (when model omits `</write_file>`)
    if let Ok(re_unclosed) =
        Regex::new(r#"(?is)<write_file\s+(?:path|file_path|filename)=["']([^"']+)["']\s*>"#)
    {
        for cap in re_unclosed.captures_iter(response_text) {
            let (Some(full), Some(p)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            if is_inside_ranges(full.start(), &matched_ranges) {
                continue;
            }
            let rest = &response_text[full.end()..];
            let end_offset = rest
                .find("<write_file")
                .or_else(|| rest.find("<create_dir"))
                .or_else(|| rest.find("<delete_file"))
                .unwrap_or(rest.len());
            let body = strip_leading_trailing_newline(&rest[..end_offset]);
            if !body.is_empty() {
                matched_ranges.push((full.start(), full.end() + end_offset));
                calls.push(AgentToolCall::WriteFile {
                    path: p.as_str().trim().to_string(),
                    content: body,
                });
            }
        }
    }

    if let Ok(re_edit) = Regex::new(
        r#"(?is)<edit_file\s+(?:path|file_path|filename)=["']([^"']+)["']\s*>([\s\S]*?)</edit_file>"#,
    ) {
        for cap in re_edit.captures_iter(response_text) {
            if let (Some(p), Some(body)) = (cap.get(1), cap.get(2)) {
                if let Some((search, replace)) = parse_search_replace_block(body.as_str()) {
                    calls.push(AgentToolCall::EditFile {
                        path: p.as_str().trim().to_string(),
                        search,
                        replace,
                    });
                }
            }
        }
    }

    if let Ok(re_skill) = Regex::new(r#"(?is)<create_skill\s+([^>]+)>([\s\S]*?)</create_skill>"#) {
        for cap in re_skill.captures_iter(response_text) {
            if let (Some(attrs), Some(body)) = (cap.get(1), cap.get(2)) {
                let attrs_str = attrs.as_str();
                let name = extract_xml_attr(attrs_str, "name").unwrap_or_default();
                if !name.is_empty() {
                    let description = extract_xml_attr(attrs_str, "description")
                        .unwrap_or_else(|| format!("Скилл {name}"));
                    let scope = extract_xml_attr(attrs_str, "scope")
                        .unwrap_or_else(|| "global".to_string());
                    calls.push(AgentToolCall::CreateSkill {
                        name,
                        description,
                        content: strip_leading_trailing_newline(body.as_str()),
                        scope,
                    });
                }
            }
        }
    }

    if let Ok(re_move) = Regex::new(r#"(?is)<(?:move_file|rename_file)\s+([^>]+?)\s*/?>"#) {
        for cap in re_move.captures_iter(response_text) {
            if let Some(attrs) = cap.get(1) {
                let a = attrs.as_str();
                let from = extract_xml_attr(a, "from")
                    .or_else(|| extract_xml_attr(a, "path"))
                    .or_else(|| extract_xml_attr(a, "src"))
                    .or_else(|| extract_xml_attr(a, "old_path"))
                    .unwrap_or_default();
                let to = extract_xml_attr(a, "to")
                    .or_else(|| extract_xml_attr(a, "to_path"))
                    .or_else(|| extract_xml_attr(a, "dest"))
                    .or_else(|| extract_xml_attr(a, "new_path"))
                    .unwrap_or_default();
                if !from.is_empty() && !to.is_empty() {
                    calls.push(AgentToolCall::MoveFile { from, to });
                }
            }
        }
    }

    if let Ok(re_del) = Regex::new(
        r#"(?is)<(?:delete_file|delete_dir|remove_file|remove_dir)\s+(?:path|file_path|filename|dir)=["']([^"']+)["']\s*/?>"#,
    ) {
        for cap in re_del.captures_iter(response_text) {
            if let Some(p) = cap.get(1) {
                calls.push(AgentToolCall::DeleteFile {
                    path: p.as_str().trim().to_string(),
                });
            }
        }
    }

    calls
}

fn is_inside_ranges(pos: usize, ranges: &[(usize, usize)]) -> bool {
    ranges.iter().any(|(s, e)| pos >= *s && pos < *e)
}

fn extract_attr_write_content(rest: &str, quote_char: &str) -> (String, usize) {
    let close_patterns = [
        format!("{quote_char}/>"),
        format!("{quote_char} />"),
        format!("{quote_char}></write_file>"),
        format!("{quote_char}>"),
    ];
    for pat in &close_patterns {
        if let Some(idx) = rest.find(pat) {
            return (rest[..idx].to_string(), idx + pat.len());
        }
    }
    // Unclosed attribute: take up to next tool tag or end of response, trimming trailing quote/tag
    let end_idx = rest
        .find("</write_file>")
        .or_else(|| rest.find("<write_file"))
        .unwrap_or(rest.len());
    let raw = rest[..end_idx]
        .trim_end()
        .trim_end_matches("/>")
        .trim_end_matches('>')
        .trim_end_matches(quote_char);
    (raw.to_string(), end_idx)
}

fn normalize_attr_content(raw: &str) -> String {
    let trimmed = strip_leading_trailing_newline(raw);
    // If model emitted single-line escaped `\n`, unescape it cleanly
    if !trimmed.contains('\n') && trimmed.contains("\\n") {
        trimmed
            .replace("\\r\\n", "\n")
            .replace("\\n", "\n")
            .replace("\\t", "\t")
            .replace("\\\"", "\"")
    } else {
        trimmed
    }
}

fn extract_xml_attr(attrs: &str, key: &str) -> Option<String> {
    let pattern = format!(r#"(?i)\b{key}\s*=\s*["']([^"']+)["']"#);
    let re = Regex::new(&pattern).ok()?;
    re.captures(attrs)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string())
        .filter(|s| !s.is_empty())
}

fn is_project_root_alias(project_root: &Path, raw: &str) -> bool {
    let norm = raw.trim().replace('\\', "/");
    let norm_trimmed = norm.trim_end_matches('/');
    if norm_trimmed.is_empty() || norm_trimmed == "." || norm_trimmed == "./" {
        return true;
    }
    let root_norm = project_root
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string();
    if root_norm.is_empty() {
        return false;
    }
    if cfg!(target_os = "windows") {
        norm_trimmed.to_lowercase() == root_norm.to_lowercase()
    } else {
        norm_trimmed == root_norm
    }
}

/// Strips `root_norm` prefix from `trimmed` using segment-by-segment Unicode comparison
/// (case-insensitive on Windows, exact on non-Windows) without slicing UTF-8 byte indices.
fn strip_root_prefix_safe(trimmed: &str, root_norm: &str) -> Option<String> {
    if trimmed.starts_with('/') != root_norm.starts_with('/') {
        return None;
    }
    let root_segs: Vec<&str> = root_norm.split('/').filter(|s| !s.is_empty()).collect();
    let path_segs: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    if root_segs.is_empty() || path_segs.len() <= root_segs.len() {
        return None;
    }
    let matches_prefix = root_segs.iter().zip(path_segs.iter()).all(|(r, p)| {
        if cfg!(target_os = "windows") {
            r.to_lowercase() == p.to_lowercase()
        } else {
            r == p
        }
    });
    if !matches_prefix {
        return None;
    }
    Some(path_segs[root_segs.len()..].join("/"))
}

fn parse_search_replace_block(body: &str) -> Option<(String, String)> {
    let search_marker = "<<<SEARCH";
    let sep_marker = "\n===\n";
    let replace_marker = ">>>REPLACE";
    let s_idx = body.find(search_marker)?;
    let after_search = &body[s_idx + search_marker.len()..];
    let (sep_idx, sep_len) = after_search
        .find("\r\n===\r\n")
        .map(|i| (i, 7))
        .or_else(|| after_search.find(sep_marker).map(|i| (i, 5)))?;
    let search_part = strip_leading_trailing_newline(&after_search[..sep_idx]);
    let after_sep = &after_search[sep_idx + sep_len..];
    let r_idx = after_sep.find(replace_marker).unwrap_or(after_sep.len());
    let replace_part = strip_leading_trailing_newline(&after_sep[..r_idx]);
    if search_part.is_empty() {
        return None;
    }
    Some((search_part, replace_part))
}

fn strip_leading_trailing_newline(raw: &str) -> String {
    let s = raw
        .strip_prefix("\r\n")
        .or_else(|| raw.strip_prefix('\n'))
        .unwrap_or(raw);
    let s = s
        .strip_suffix("\r\n")
        .or_else(|| s.strip_suffix('\n'))
        .unwrap_or(s);
    s.to_string()
}

/// Validates and resolves a path strictly inside `project_root` (Path Traversal Guard).
/// Also safely normalizes an absolute path if (and ONLY if) it starts with `project_root`
/// (e.g. `K:\test-git\skill.md` inside `K:\test-git` -> `skill.md`), while still strictly
/// blocking any path outside `project_root`.
pub fn resolve_safe_workspace_path(project_root: &Path, raw_rel: &str) -> Result<PathBuf, String> {
    let mut trimmed = raw_rel.trim().replace('\\', "/");
    if trimmed.is_empty() {
        return Err("Пустой путь файла".to_string());
    }
    if trimmed.contains('\0') {
        return Err(format!(
            "PATH_TRAVERSAL_BLOCKED: недопустимый символ в пути '{raw_rel}'"
        ));
    }

    // If the model supplied an absolute path pointing inside `project_root`, strip the root prefix.
    // Strip Windows verbatim prefix (`//?/`) if present on either path so canonicalized roots match.
    let trimmed_unprefixed = trimmed.strip_prefix("//?/").unwrap_or(&trimmed);
    if trimmed_unprefixed.len() != trimmed.len() {
        trimmed = trimmed_unprefixed.to_string();
    }
    let root_norm_raw = project_root
        .to_string_lossy()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string();
    let root_norm = root_norm_raw
        .strip_prefix("//?/")
        .unwrap_or(&root_norm_raw)
        .to_string();
    if !root_norm.is_empty() {
        if let Some(stripped) = strip_root_prefix_safe(&trimmed, &root_norm) {
            trimmed = stripped;
        }
    }

    if trimmed.contains(':') || trimmed.starts_with('/') {
        return Err(format!(
            "PATH_TRAVERSAL_BLOCKED: запрещён абсолютный путь или недопустимый символ '{raw_rel}'"
        ));
    }

    let rel_path = Path::new(&trimmed);
    let mut clean = PathBuf::new();
    for comp in rel_path.components() {
        match comp {
            Component::Normal(seg) => {
                if seg == ".git" {
                    return Err("PATH_TRAVERSAL_BLOCKED: изменение .git запрещено".to_string());
                }
                clean.push(seg);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!(
                    "PATH_TRAVERSAL_BLOCKED: выход за пределы проекта запрещён ('{raw_rel}')"
                ));
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("Путь файла не содержит имени".to_string());
    }
    Ok(project_root.join(clean))
}

fn make_result(
    action: &str,
    rel_path: &str,
    abs_path: String,
    bytes_written: usize,
    success: bool,
    message: String,
) -> AgentActionResult {
    AgentActionResult {
        action: action.to_string(),
        relative_path: rel_path.to_string(),
        absolute_path: abs_path,
        bytes_written,
        success,
        requires_approval: false,
        risk_warning: None,
        safe_alternatives: Vec::new(),
        message,
    }
}

fn copy_path_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    if src.is_file() {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(src, dst)?;
    } else if src.is_dir() {
        fs::create_dir_all(dst)?;
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            let name = entry.file_name();
            if name == ".git" || name == ".localghost_snapshots" {
                continue;
            }
            copy_path_recursive(&entry.path(), &dst.join(name))?;
        }
    }
    Ok(())
}

/// Creates a real physical backup snapshot in `.localghost_snapshots/cp_<timestamp>/`
/// for every existing file or folder targeted by destructive/critical actions so the user
/// can always roll back cleanly.
pub fn create_pre_action_snapshot(project_root: &Path, calls: &[AgentToolCall]) -> Option<String> {
    let mut targets: Vec<(PathBuf, PathBuf)> = Vec::new();
    for call in calls {
        let rel = match call {
            AgentToolCall::DeleteFile { path }
            | AgentToolCall::WriteFile { path, .. }
            | AgentToolCall::EditFile { path, .. } => path.as_str(),
            _ => continue,
        };
        if let Ok(abs) = resolve_safe_workspace_path(project_root, rel) {
            if abs.exists() {
                if let Ok(stripped) = abs.strip_prefix(project_root) {
                    targets.push((abs.clone(), stripped.to_path_buf()));
                }
            }
        }
    }
    if targets.is_empty() {
        return None;
    }

    let stamp = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();
    let rel_snap = format!(".localghost_snapshots/cp_{stamp}");
    let snap_root = project_root.join(&rel_snap);
    if fs::create_dir_all(&snap_root).is_err() {
        return None;
    }

    let mut copied_any = false;
    for (abs_src, rel_dst) in targets {
        if copy_path_recursive(&abs_src, &snap_root.join(rel_dst)).is_ok() {
            copied_any = true;
        }
    }

    if copied_any {
        Some(rel_snap)
    } else {
        None
    }
}

/// Executes parsed agent file actions safely inside `project_root`.
/// When `user_confirmed_destructive` is `false`, destructive or critical-infrastructure actions
/// are blocked with `requires_approval = true`.
/// When `user_confirmed_destructive` is `true`, a protective backup snapshot is automatically
/// created first, and then all user-confirmed actions (including file/folder deletions) execute unconditionally.
pub fn execute_agent_tool_calls_with_approval(
    project_root: &Path,
    calls: &[AgentToolCall],
    user_confirmed_destructive: bool,
) -> (Vec<AgentActionResult>, Option<String>) {
    let mut results = Vec::with_capacity(calls.len());
    let has_destructive = calls
        .iter()
        .any(|c| classify_critical_risk(project_root, c).is_some());

    let snapshot_rel = if user_confirmed_destructive && has_destructive {
        create_pre_action_snapshot(project_root, calls)
    } else {
        None
    };

    for call in calls {
        if !user_confirmed_destructive {
            if let Some(warning) = classify_critical_risk(project_root, call) {
                let (action, rel_path) = match call {
                    AgentToolCall::WriteFile { path, .. } => ("write_file", path.as_str()),
                    AgentToolCall::EditFile { path, .. } => ("edit_file", path.as_str()),
                    AgentToolCall::CreateSkill { name, .. } => ("create_skill", name.as_str()),
                    AgentToolCall::MoveFile { from, .. } => ("move_file", from.as_str()),
                    AgentToolCall::DeleteFile { path } => ("delete_file", path.as_str()),
                    AgentToolCall::CreateDir { path } => ("create_dir", path.as_str()),
                };
                results.push(AgentActionResult {
                    action: action.to_string(),
                    relative_path: rel_path.to_string(),
                    absolute_path: String::new(),
                    bytes_written: 0,
                    success: false,
                    requires_approval: true,
                    risk_warning: Some(warning.reason),
                    safe_alternatives: warning.safe_alternatives,
                    message: format!(
                        "Требуется утверждение плана пользователем перед действием над `{rel_path}`"
                    ),
                });
                continue;
            }
        }

        match call {
            AgentToolCall::CreateDir { path } => {
                results.push(exec_create_dir(project_root, path));
            }
            AgentToolCall::MoveFile { from, to } => {
                results.push(exec_move_file(project_root, from, to));
            }
            AgentToolCall::WriteFile { path, content } => {
                results.push(exec_write_file(project_root, path, content));
            }
            AgentToolCall::EditFile {
                path,
                search,
                replace,
            } => {
                results.push(exec_edit_file(project_root, path, search, replace));
            }
            AgentToolCall::CreateSkill {
                name,
                description,
                content,
                scope,
            } => {
                results.push(exec_create_skill(
                    project_root,
                    name,
                    description,
                    content,
                    scope,
                ));
            }
            AgentToolCall::DeleteFile { path } => {
                results.push(exec_delete_file(project_root, path));
            }
        }
    }

    (results, snapshot_rel)
}

/// Backward-compatible wrapper (blocks destructive actions until confirmed).
pub fn execute_agent_tool_calls(
    project_root: &Path,
    calls: &[AgentToolCall],
) -> Vec<AgentActionResult> {
    execute_agent_tool_calls_with_approval(project_root, calls, false).0
}

fn exec_edit_file(
    project_root: &Path,
    rel_path: &str,
    search: &str,
    replace: &str,
) -> AgentActionResult {
    match resolve_safe_workspace_path(project_root, rel_path) {
        Ok(abs) => {
            if !abs.is_file() {
                return make_result(
                    "edit_file",
                    rel_path,
                    abs.to_string_lossy().to_string(),
                    0,
                    false,
                    format!("Файл `{rel_path}` не найден для правки"),
                );
            }
            let Ok(existing) = fs::read_to_string(&abs) else {
                return make_result(
                    "edit_file",
                    rel_path,
                    abs.to_string_lossy().to_string(),
                    0,
                    false,
                    format!("Не удалось прочитать `{rel_path}` для правки"),
                );
            };
            let normalized_existing = existing.replace("\r\n", "\n");
            let normalized_search = search.replace("\r\n", "\n");
            if !normalized_existing.contains(&normalized_search) {
                return make_result(
                    "edit_file",
                    rel_path,
                    abs.to_string_lossy().to_string(),
                    0,
                    false,
                    format!("Фрагмент для замены не найден в `{rel_path}`"),
                );
            }
            let updated = normalized_existing.replacen(&normalized_search, replace, 1);
            match fs::write(&abs, updated.as_bytes()) {
                Ok(()) => make_result(
                    "edit_file",
                    rel_path,
                    abs.to_string_lossy().to_string(),
                    updated.len(),
                    true,
                    format!("Обновлён файл `{rel_path}` ({} байт)", updated.len()),
                ),
                Err(e) => make_result(
                    "edit_file",
                    rel_path,
                    abs.to_string_lossy().to_string(),
                    0,
                    false,
                    format!("Ошибка записи `{rel_path}`: {e}"),
                ),
            }
        }
        Err(e) => make_result("edit_file", rel_path, String::new(), 0, false, e),
    }
}

fn exec_create_skill(
    project_root: &Path,
    name: &str,
    description: &str,
    content: &str,
    scope: &str,
) -> AgentActionResult {
    let clean_name: String = name
        .trim()
        .trim_start_matches('/')
        .to_ascii_lowercase()
        .replace(' ', "-")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean_name.is_empty() {
        return make_result(
            "create_skill",
            name,
            String::new(),
            0,
            false,
            "Некорректное имя скилла".to_string(),
        );
    }

    let is_workspace = scope.eq_ignore_ascii_case("workspace");
    let base_root = if is_workspace {
        project_root.to_path_buf()
    } else {
        crate::commands::customizations::find_ide_root()
            .unwrap_or_else(|| project_root.to_path_buf())
    };

    let skill_dir = base_root.join(".agents").join("skills").join(&clean_name);
    if let Err(e) = fs::create_dir_all(&skill_dir) {
        return make_result(
            "create_skill",
            &clean_name,
            String::new(),
            0,
            false,
            format!("Не удалось создать папку скилла '{clean_name}': {e}"),
        );
    }

    let skill_file = skill_dir.join("SKILL.md");
    let body = content.trim();
    let final_md = if body.starts_with("---") {
        body.to_string()
    } else {
        format!(
            "---\nname: {clean_name}\ndescription: >-\n  {}\n---\n\n# {clean_name}\n\n> **Команда вызова:** `/{clean_name}`\n\n{body}\n",
            description.trim()
        )
    };

    match fs::write(&skill_file, final_md.as_bytes()) {
        Ok(()) => make_result(
            "create_skill",
            &format!(".agents/skills/{clean_name}/SKILL.md"),
            skill_file.to_string_lossy().to_string(),
            final_md.len(),
            true,
            format!(
                "Создан скилл `/{clean_name}` → `{}` ({} байт)",
                skill_file.display(),
                final_md.len()
            ),
        ),
        Err(e) => make_result(
            "create_skill",
            &clean_name,
            skill_file.to_string_lossy().to_string(),
            0,
            false,
            format!("Ошибка сохранения SKILL.md: {e}"),
        ),
    }
}

fn exec_move_file(project_root: &Path, from: &str, to: &str) -> AgentActionResult {
    let from_abs = match resolve_safe_workspace_path(project_root, from) {
        Ok(p) => p,
        Err(e) => return make_result("move_file", from, String::new(), 0, false, e),
    };
    let to_abs = match resolve_safe_workspace_path(project_root, to) {
        Ok(p) => p,
        Err(e) => return make_result("move_file", to, String::new(), 0, false, e),
    };
    if !from_abs.exists() {
        return make_result(
            "move_file",
            from,
            from_abs.to_string_lossy().to_string(),
            0,
            false,
            format!("Исходный файл/папка `{from}` не найден(а)"),
        );
    }
    if let Some(parent) = to_abs.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return make_result(
                "move_file",
                to,
                to_abs.to_string_lossy().to_string(),
                0,
                false,
                format!("Не удалось создать папку для `{to}`: {e}"),
            );
        }
    }
    match fs::rename(&from_abs, &to_abs) {
        Ok(()) => {
            let size = fs::metadata(&to_abs).map(|m| m.len() as usize).unwrap_or(0);
            make_result(
                "move_file",
                to,
                to_abs.to_string_lossy().to_string(),
                size,
                true,
                format!("Переименован файл `{from}` → `{to}`"),
            )
        }
        Err(e) => make_result(
            "move_file",
            to,
            to_abs.to_string_lossy().to_string(),
            0,
            false,
            format!("Ошибка переименования `{from}` → `{to}`: {e}"),
        ),
    }
}

fn exec_create_dir(project_root: &Path, rel_path: &str) -> AgentActionResult {
    match resolve_safe_workspace_path(project_root, rel_path) {
        Ok(abs) => {
            let abs_str = abs.to_string_lossy().to_string();
            match fs::create_dir_all(&abs) {
                Ok(()) => make_result(
                    "create_dir",
                    rel_path,
                    abs_str,
                    0,
                    true,
                    format!("Создана папка `{rel_path}`"),
                ),
                Err(e) => make_result(
                    "create_dir",
                    rel_path,
                    abs_str,
                    0,
                    false,
                    format!("Ошибка создания папки `{rel_path}`: {e}"),
                ),
            }
        }
        Err(err) => make_result("create_dir", rel_path, String::new(), 0, false, err),
    }
}

fn exec_write_file(project_root: &Path, rel_path: &str, content: &str) -> AgentActionResult {
    let abs = match resolve_safe_workspace_path(project_root, rel_path) {
        Ok(p) => p,
        Err(err) => return make_result("write_file", rel_path, String::new(), 0, false, err),
    };
    let abs_str = abs.to_string_lossy().to_string();
    let existed = abs.is_file();

    if let Some(parent) = abs.parent() {
        if let Err(e) = fs::create_dir_all(parent) {
            return make_result(
                "write_file",
                rel_path,
                abs_str,
                0,
                false,
                format!("Не удалось создать папку для `{rel_path}`: {e}"),
            );
        }
    }

    match fs::write(&abs, content.as_bytes()) {
        Ok(()) => {
            let verb = if existed {
                "Обновлён"
            } else {
                "Создан"
            };
            make_result(
                "write_file",
                rel_path,
                abs_str,
                content.len(),
                true,
                format!("{verb} файл `{rel_path}` ({} байт)", content.len()),
            )
        }
        Err(e) => make_result(
            "write_file",
            rel_path,
            abs_str,
            0,
            false,
            format!("Ошибка записи файла `{rel_path}`: {e}"),
        ),
    }
}

fn exec_delete_file(project_root: &Path, rel_path: &str) -> AgentActionResult {
    let abs = match resolve_safe_workspace_path(project_root, rel_path) {
        Ok(p) => p,
        Err(err) => return make_result("delete_file", rel_path, String::new(), 0, false, err),
    };
    let abs_str = abs.to_string_lossy().to_string();

    if abs.is_dir() {
        return match fs::remove_dir_all(&abs) {
            Ok(()) => make_result(
                "delete_file",
                rel_path,
                abs_str,
                0,
                true,
                format!("Удалена папка `{rel_path}`"),
            ),
            Err(e) => make_result(
                "delete_file",
                rel_path,
                abs_str,
                0,
                false,
                format!("Ошибка удаления папки `{rel_path}`: {e}"),
            ),
        };
    }

    if !abs.is_file() {
        return make_result(
            "delete_file",
            rel_path,
            abs_str,
            0,
            false,
            format!("Файл или папка `{rel_path}` не найдены"),
        );
    }

    match fs::remove_file(&abs) {
        Ok(()) => make_result(
            "delete_file",
            rel_path,
            abs_str,
            0,
            true,
            format!("Удалён файл `{rel_path}`"),
        ),
        Err(e) => make_result(
            "delete_file",
            rel_path,
            abs_str,
            0,
            false,
            format!("Ошибка удаления `{rel_path}`: {e}"),
        ),
    }
}

/// Formats executed Turbo agent actions and any Critical Infrastructure Gate warnings as markdown.
pub fn format_actions_summary_md(results: &[AgentActionResult]) -> String {
    if results.is_empty() {
        return String::new();
    }
    let mut out = String::from("\n\n---\n⚡ **Turbo-агент — отчёт по действиям в проекте:**\n");
    for res in results {
        if res.requires_approval {
            out.push_str(&format!(
                "\n🛡️ **ОСТАНОВЛЕНО (требуется ваш план и подтверждение):** `{}`\n",
                res.relative_path
            ));
            if let Some(ref risk) = res.risk_warning {
                out.push_str(&format!("- **⚠️ Риск / необратимое изменение:** {risk}\n"));
            }
            if !res.safe_alternatives.is_empty() {
                out.push_str("- **✅ Безопасные альтернативы:**\n");
                for alt in &res.safe_alternatives {
                    out.push_str(&format!("  - {alt}\n"));
                }
            }
        } else {
            let icon = if res.success { "✅" } else { "❌" };
            out.push_str(&format!("- {icon} {}\n", res.message));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_and_execute_write_file_and_dir_in_tempdir() {
        let dir = tempfile::tempdir().expect("tempdir");
        let llm_output = r#"
Хорошо, создаю файл `hello.py` прямо в проекте!
<create_dir path="scripts" />
<write_file path="hello.py">
print("Привет мир!")
</write_file>
"#;
        let calls = parse_agent_tool_calls(llm_output);
        assert_eq!(calls.len(), 2);

        let results = execute_agent_tool_calls(dir.path(), &calls);
        assert!(results.iter().all(|r| r.success));
        assert!(dir.path().join("scripts").is_dir());
        let written = fs::read_to_string(dir.path().join("hello.py")).expect("read hello.py");
        assert_eq!(written, r#"print("Привет мир!")"#);
    }

    #[test]
    fn test_path_traversal_and_absolute_paths_are_blocked() {
        let dir = tempfile::tempdir().expect("tempdir");
        let calls = vec![
            AgentToolCall::WriteFile {
                path: "../evil.txt".to_string(),
                content: "hack".to_string(),
            },
            AgentToolCall::WriteFile {
                path: "C:\\Windows\\evil.txt".to_string(),
                content: "hack".to_string(),
            },
            AgentToolCall::WriteFile {
                path: ".git/config".to_string(),
                content: "hack".to_string(),
            },
        ];
        let results = execute_agent_tool_calls(dir.path(), &calls);
        assert!(results.iter().all(|r| !r.success));
        assert!(results
            .iter()
            .all(|r| r.message.contains("PATH_TRAVERSAL_BLOCKED")));
    }

    #[test]
    fn test_critical_infrastructure_and_deletes_require_approval_with_safe_alternatives() {
        let dir = tempfile::tempdir().expect("tempdir");
        fs::write(dir.path().join("package.json"), r#"{"name":"safe"}"#).expect("write pkg");
        fs::write(dir.path().join("important.py"), "print(1)").expect("write py");

        let calls = vec![
            AgentToolCall::WriteFile {
                path: "package.json".to_string(),
                content: r#"{"name":"broken"}"#.to_string(),
            },
            AgentToolCall::DeleteFile {
                path: "important.py".to_string(),
            },
        ];

        let results = execute_agent_tool_calls(dir.path(), &calls);
        assert_eq!(results.len(), 2);
        for res in &results {
            assert!(!res.success);
            assert!(res.requires_approval);
            assert!(res.risk_warning.is_some());
            assert!(!res.safe_alternatives.is_empty());
        }

        // Verify neither file was modified or deleted on disk!
        assert_eq!(
            fs::read_to_string(dir.path().join("package.json")).expect("read pkg"),
            r#"{"name":"safe"}"#
        );
        assert!(dir.path().join("important.py").is_file());

        let md = format_actions_summary_md(&results);
        assert!(md.contains("ОСТАНОВЛЕНО"));
        assert!(md.contains("Безопасные альтернативы"));
    }

    #[test]
    fn test_read_only_tool_calls_read_file_and_block_path_traversal() {
        let dir = tempfile::tempdir().expect("tempdir");
        fs::write(dir.path().join("notes.md"), "# Rust + Tauri Rules").expect("write");

        let reply = r#"<read_file path="notes.md" /> <read_file path="../secret.txt" /> <list_dir path="." />"#;
        let calls = parse_read_only_tool_calls(reply);
        assert_eq!(calls.len(), 3);

        let obs = execute_read_only_tool_calls(dir.path(), &calls);
        assert!(obs.contains("# Rust + Tauri Rules"));
        assert!(obs.contains("ДОСТУП ЗАПРЕЩЁН"));
        assert!(obs.contains("notes.md"));
    }

    #[test]
    fn test_parse_write_file_attribute_syntax_and_absolute_path_inside_workspace() {
        let dir = tempfile::tempdir().expect("tempdir");
        let abs_inside = dir.path().join("skill-creator.md");
        let llm_output = format!(
            "Принято.\n<write_file path=\"{}\" content=\"# Skill: Tauri + Rust\n\n## Правила\n- Чистый Markdown",
            abs_inside.display()
        );

        let calls = parse_agent_tool_calls(&llm_output);
        assert_eq!(calls.len(), 1);
        let results = execute_agent_tool_calls(dir.path(), &calls);
        assert_eq!(results.len(), 1);
        assert!(
            results[0].success,
            "expected success, got: {:?}",
            results[0]
        );
        let content = fs::read_to_string(&abs_inside).expect("read created skill");
        assert!(content.contains("# Skill: Tauri + Rust"));
        assert!(content.contains("Чистый Markdown"));
    }

    #[test]
    fn test_list_dir_accepts_exact_project_root_absolute_path_and_edit_file_patches_in_place() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file = dir.path().join("demo.ts");
        fs::write(&file, "export const x = 1;\nexport const y = 2;\n").expect("write demo");

        // Exact project_root path without trailing slash (the exact K:\test-git bug!)
        let list_reply = format!(r#"<list_dir path="{}" />"#, dir.path().display());
        let read_calls = parse_read_only_tool_calls(&list_reply);
        let obs = execute_read_only_tool_calls(dir.path(), &read_calls);
        assert!(obs.contains("demo.ts"), "got: {obs}");
        assert!(!obs.contains("ДОСТУП ЗАПРЕЩЁН"), "got: {obs}");

        // Surgical <edit_file> patch
        let edit_reply = r#"<edit_file path="demo.ts">
<<<SEARCH
export const x = 1;
===
export const x = 42;
>>>REPLACE
</edit_file>"#;
        let calls = parse_agent_tool_calls(edit_reply);
        assert_eq!(calls.len(), 1);
        let results = execute_agent_tool_calls(dir.path(), &calls);
        assert!(results[0].success, "got: {:?}", results[0]);
        let updated = fs::read_to_string(&file).expect("read updated");
        assert_eq!(updated, "export const x = 42;\nexport const y = 2;\n");
    }

    #[test]
    fn test_parse_and_execute_create_skill_registers_skill_md() {
        let dir = tempfile::tempdir().expect("tempdir");
        let llm_output = r#"<create_skill name="Idea-cheker" description="Проверка бизнес-идей" scope="workspace">
## Инструкция
Проверяй идеи по 3 критериям.
</create_skill>"#;
        let calls = parse_agent_tool_calls(llm_output);
        assert_eq!(calls.len(), 1);
        let results = execute_agent_tool_calls(dir.path(), &calls);
        assert!(results[0].success, "got: {:?}", results[0]);
        let expected = dir
            .path()
            .join(".agents")
            .join("skills")
            .join("idea-cheker")
            .join("SKILL.md");
        assert!(expected.is_file());
        let saved = fs::read_to_string(&expected).expect("read SKILL.md");
        assert!(saved.contains("name: idea-cheker"));
        assert!(saved.contains("/idea-cheker"));
        assert!(saved.contains("Проверяй идеи по 3 критериям."));
    }

    #[test]
    fn test_confirmed_deletion_creates_snapshot_and_removes_file_and_dir() {
        let dir = tempfile::tempdir().expect("tempdir");
        fs::write(dir.path().join("skill.md"), "# Test Skill").expect("write skill");
        let sub = dir.path().join("test-git");
        fs::create_dir_all(&sub).expect("mkdir sub");
        fs::write(sub.join("snake.py"), "print('hi')").expect("write snake");

        let reply = r#"<delete_file path="skill.md" /><delete_dir path="test-git" />"#;
        let calls = parse_agent_tool_calls(reply);
        assert_eq!(calls.len(), 2);

        let (results, snap) = execute_agent_tool_calls_with_approval(dir.path(), &calls, true);
        assert!(results.iter().all(|r| r.success), "got: {:?}", results);
        assert!(!dir.path().join("skill.md").exists());
        assert!(!sub.exists());

        let snap_rel = snap.expect("protective snapshot must be created before deletion");
        assert!(dir.path().join(&snap_rel).join("skill.md").is_file());
        assert!(dir
            .path()
            .join(&snap_rel)
            .join("test-git")
            .join("snake.py")
            .is_file());
    }

    #[test]
    fn test_web_shell_and_external_read_tools_parse_and_enforce_safety() {
        let reply = r#"<web_search query="tauri v2 docs" /> <web_fetch url="https://tauri.app" /> <run_command cmd="git status" />"#;
        let calls = parse_read_only_tool_calls(reply);
        assert_eq!(calls.len(), 3);
        assert!(
            matches!(&calls[0], ReadOnlyToolCall::WebSearch { query } if query == "tauri v2 docs")
        );
        assert!(
            matches!(&calls[1], ReadOnlyToolCall::WebFetch { url } if url == "https://tauri.app")
        );
        assert!(matches!(&calls[2], ReadOnlyToolCall::RunCommand { cmd } if cmd == "git status"));

        assert!(is_safe_local_command("git status").is_ok());
        assert!(is_safe_local_command("python --version").is_ok());
        assert!(is_safe_local_command("del /f /q *").is_err());
        assert!(is_safe_local_command("git status && del a").is_err());

        let proj = tempfile::tempdir().expect("proj");
        let ext = tempfile::tempdir().expect("ext");
        let ext_file = ext.path().join("notes.md");
        fs::write(&ext_file, "hello").expect("write");
        assert!(resolve_safe_read_path(proj.path(), &ext_file.to_string_lossy()).is_ok());
        assert!(resolve_safe_read_path(proj.path(), r"C:\Windows\System32\cmd.exe").is_err());
        assert!(resolve_safe_read_path(proj.path(), r"C:\Users\Home\.ssh\id_ed25519").is_err());
    }

    #[test]
    fn test_read_file_lines_grep_search_and_repo_map() {
        let dir = tempfile::tempdir().expect("tempdir");
        let src = dir.path().join("src");
        fs::create_dir_all(&src).expect("mkdir");
        fs::write(
            src.join("math.rs"),
            "pub fn add_numbers(a: i32, b: i32) -> i32 {\n    a + b\n}\n\npub struct Calculator {\n    pub total: i32,\n}\n",
        )
        .expect("write rs");

        let reply = r#"<read_file_lines path="src/math.rs" start="1" end="3" /> <grep_search pattern="Calculator" glob="*.rs" />"#;
        let calls = parse_read_only_tool_calls(reply);
        assert_eq!(calls.len(), 2);

        let obs = execute_read_only_tool_calls(dir.path(), &calls);
        assert!(obs.contains("L1: pub fn add_numbers"));
        assert!(obs.contains("L3: }"));
        assert!(obs.contains("src/math.rs:5: pub struct Calculator"));

        let repo_map = build_compact_repo_map(dir.path(), 1400).expect("repo map");
        assert!(repo_map.contains("src/math.rs"));
        assert!(repo_map.contains("pub fn add_numbers"));
        assert!(repo_map.contains("pub struct Calculator"));
        assert!(repo_map.len() <= 1500);
    }

    #[test]
    fn test_parse_and_execute_move_file_renames_file_safely() {
        let dir = tempfile::tempdir().expect("tempdir");
        let sub = dir.path().join("SKILLS").join("skill-creator");
        fs::create_dir_all(&sub).expect("mkdir");
        fs::write(sub.join("README.md"), "# Stack Skill\nDetail").expect("write");

        let reply = r#"<move_file path="SKILLS/skill-creator/README.md" to_path="SKILLS/skill-creator/Stack.md" />"#;
        let calls = parse_agent_tool_calls(reply);
        assert_eq!(calls.len(), 1);
        assert!(matches!(
            &calls[0],
            AgentToolCall::MoveFile { from, to }
                if from == "SKILLS/skill-creator/README.md" && to == "SKILLS/skill-creator/Stack.md"
        ));

        let (results, _) = execute_agent_tool_calls_with_approval(dir.path(), &calls, false);
        assert_eq!(results.len(), 1);
        assert!(results[0].success, "got: {:?}", results);
        assert!(!sub.join("README.md").exists());
        assert!(sub.join("Stack.md").is_file());
    }

    #[test]
    fn test_parse_web_search_with_optional_tavily_attributes() {
        let reply = r#"
            <web_search query="погода в Москве сегодня" />
            <web_search query="Rust 1.82 changelog" topic="news" search_depth="basic" />
        "#;
        let calls = parse_read_only_tool_calls(reply);
        assert_eq!(calls.len(), 2);
        assert!(matches!(
            &calls[0],
            ReadOnlyToolCall::WebSearch { query } if query == "погода в Москве сегодня"
        ));
        assert!(matches!(
            &calls[1],
            ReadOnlyToolCall::WebSearch { query } if query == "Rust 1.82 changelog"
        ));
    }

    #[test]
    fn test_resolve_safe_workspace_path_allows_in_root_absolute_and_blocks_outside() {
        let root = Path::new(r"C:\Users\Home\demo-app");

        // Absolute path strictly inside project_root is normalized and allowed
        let ok_win = resolve_safe_workspace_path(root, r"C:\Users\Home\demo-app\package.json")
            .expect("in-root Windows absolute path must be allowed");
        assert_eq!(ok_win, root.join("package.json"));

        let ok_nested = resolve_safe_workspace_path(root, r"c:/users/home/demo-app/src/main.ts")
            .expect("case-insensitive in-root path with forward slashes must be allowed");
        assert_eq!(ok_nested, root.join("src").join("main.ts"));

        // Verbatim \\?\ root prefix also matches standard absolute path inside root
        let verbatim_root = Path::new(r"\\?\C:\Users\Home\demo-app");
        let ok_verbatim =
            resolve_safe_workspace_path(verbatim_root, r"C:\Users\Home\demo-app\Cargo.toml")
                .expect("in-root path against verbatim root must be allowed");
        assert_eq!(ok_verbatim, verbatim_root.join("Cargo.toml"));

        // Paths outside project_root (including sibling directory prefix collision) MUST be blocked
        assert!(
            resolve_safe_workspace_path(root, r"C:\Users\Home\demo-app-other\secret.txt").is_err()
        );
        assert!(
            resolve_safe_workspace_path(root, r"C:\Windows\System32\drivers\etc\hosts").is_err()
        );
        assert!(
            resolve_safe_workspace_path(root, r"C:\Users\Home\demo-app\..\secret.txt").is_err()
        );
        assert!(resolve_safe_workspace_path(root, r"../outside.txt").is_err());
    }

    #[test]
    fn test_resolve_safe_workspace_path_cyrillic_and_spaces_case_insensitive_with_strict_guards() {
        let root = Path::new(r"G:\Идеи и MVP\V1 MVP");

        // Exact Cyrillic + spaces path inside root
        let exact = resolve_safe_workspace_path(root, r"G:\Идеи и MVP\V1 MVP\Readme.md")
            .expect("Cyrillic absolute path inside root must be normalized");
        assert_eq!(exact, root.join("Readme.md"));

        // Different Cyrillic case (lower/upper) + forward slashes
        let mixed_case =
            resolve_safe_workspace_path(root, r"g:/идеи и mvp/v1 mvp/Develop/Архитектура.md")
                .expect("case-insensitive Cyrillic in-root path must be normalized");
        assert_eq!(mixed_case, root.join("Develop").join("Архитектура.md"));

        // Strict PATH_TRAVERSAL_BLOCKED for `..`, `.git`, `\0`, `C:\Windows`, sibling prefix
        assert!(
            resolve_safe_workspace_path(root, r"G:\Идеи и MVP\V1 MVP\..\secret.txt")
                .unwrap_err()
                .contains("PATH_TRAVERSAL_BLOCKED")
        );
        assert!(
            resolve_safe_workspace_path(root, r"G:\Идеи и MVP\V1 MVP\.git\config")
                .unwrap_err()
                .contains("PATH_TRAVERSAL_BLOCKED")
        );
        assert!(resolve_safe_workspace_path(root, "Readme\0.md")
            .unwrap_err()
            .contains("PATH_TRAVERSAL_BLOCKED"));
        assert!(
            resolve_safe_workspace_path(root, r"C:\Windows\System32\cmd.exe")
                .unwrap_err()
                .contains("PATH_TRAVERSAL_BLOCKED")
        );
        assert!(
            resolve_safe_workspace_path(root, r"G:\Идеи и MVP\V1 MVP-2\Readme.md")
                .unwrap_err()
                .contains("PATH_TRAVERSAL_BLOCKED")
        );
    }

    #[test]
    fn test_summarize_directory_tree_includes_nested_and_skips_ignored() {
        let dir = tempfile::tempdir().expect("tempdir");
        fs::write(dir.path().join("README.md"), "# MVP").expect("write readme");
        fs::create_dir_all(dir.path().join("Develop")).expect("mkdir Develop");
        fs::write(dir.path().join("Develop").join("arch.md"), "# Arch").expect("write arch");
        fs::create_dir_all(dir.path().join("Screens")).expect("mkdir Screens");
        fs::write(dir.path().join("Screens").join("s1.md"), "# Screen 1").expect("write s1");
        fs::create_dir_all(dir.path().join(".git")).expect("mkdir .git");
        fs::write(dir.path().join(".git").join("HEAD"), "ref: refs/heads/main")
            .expect("write HEAD");
        fs::create_dir_all(dir.path().join("node_modules").join("pkg")).expect("mkdir nm");
        fs::write(
            dir.path().join("node_modules").join("pkg").join("index.js"),
            "",
        )
        .expect("write nm");

        let tree = summarize_directory_tree(dir.path(), 3, 80);
        assert!(tree.contains("README.md"), "got: {tree}");
        assert!(tree.contains("Develop/arch.md"), "got: {tree}");
        assert!(tree.contains("Screens/s1.md"), "got: {tree}");
        assert!(!tree.contains(".git"), "got: {tree}");
        assert!(!tree.contains("node_modules"), "got: {tree}");
    }

    #[test]
    fn test_execute_read_only_tool_calls_with_roots_reads_from_attached_cyrillic_folder() {
        let empty_project = tempfile::tempdir().expect("empty project");
        let attached_base = tempfile::tempdir().expect("attached base");
        let attached_dir = attached_base.path().join("Идеи и MVP").join("V1 MVP");
        fs::create_dir_all(attached_dir.join("Develop")).expect("mkdir Develop");
        fs::create_dir_all(attached_dir.join("Screens")).expect("mkdir Screens");
        fs::write(
            attached_dir.join("Develop").join("arch.md"),
            "# Архитектура V1\nТокен-бюджет: 8192",
        )
        .expect("write arch");
        fs::write(
            attached_dir.join("Screens").join("s1.md"),
            "# Главный экран",
        )
        .expect("write s1");

        let reply = r#"<list_dir path="Screens" /> <read_file path="Develop/arch.md" /> <read_file_lines path="Develop/arch.md" start="1" end="2" /> <grep_search pattern="Токен-бюджет" glob="*.md" />"#;
        let calls = parse_read_only_tool_calls(reply);
        assert_eq!(calls.len(), 4);

        let extra_roots = vec![attached_dir];
        let obs =
            execute_read_only_tool_calls_with_roots(empty_project.path(), &extra_roots, &calls);
        assert!(obs.contains("s1.md"), "list_dir Screens failed: {obs}");
        assert!(
            obs.contains("# Архитектура V1"),
            "read_file Develop/arch.md failed: {obs}"
        );
        assert!(
            obs.contains("L2: Токен-бюджет: 8192"),
            "read_file_lines failed: {obs}"
        );
        assert!(
            obs.contains("Develop/arch.md:2: Токен-бюджет: 8192"),
            "grep_search failed: {obs}"
        );
        assert!(!obs.contains("НЕ НАЙДЕНА"), "got: {obs}");
        assert!(!obs.contains("НЕ НАЙДЕН"), "got: {obs}");
    }

    #[test]
    fn test_extra_read_roots_blocks_drive_roots_and_secret_files() {
        assert!(!is_safe_external_read_dir(Path::new(r"C:\")));
        assert!(!is_safe_external_read_dir(Path::new(r"D:\")));
        assert!(!is_safe_external_read_dir(Path::new("/")));

        let empty_project = tempfile::tempdir().expect("empty project");
        let extra_dir = tempfile::tempdir().expect("extra dir");
        fs::write(extra_dir.path().join(".env"), "API_KEY=secret").expect("write .env");
        fs::create_dir_all(extra_dir.path().join(".ssh")).expect("mkdir .ssh");
        fs::write(extra_dir.path().join(".ssh").join("id_rsa"), "PRIVATE KEY")
            .expect("write id_rsa");
        fs::write(extra_dir.path().join("cert.pem"), "PEM DATA").expect("write cert.pem");

        let extra_roots = vec![extra_dir.path().to_path_buf()];
        for secret_rel in [".env", ".ssh/id_rsa", "cert.pem"] {
            let err =
                resolve_safe_read_path_with_roots(empty_project.path(), &extra_roots, secret_rel)
                    .expect_err(&format!("{secret_rel} must be blocked in extra_read_roots"));
            assert!(
                err.contains("SECURITY_BLOCKED"),
                "expected SECURITY_BLOCKED for {secret_rel}, got: {err}"
            );
        }
    }

    #[test]
    fn test_list_dir_returns_nested_depth_2_files_in_single_call() {
        let proj = tempfile::tempdir().expect("proj");
        let root = proj.path().join("Идеи и MVP");
        let sub = root.join("V1 MVP");
        fs::create_dir_all(&sub).expect("mkdir V1 MVP");
        fs::write(sub.join("README.md"), "# V1 MVP").expect("write README");
        fs::create_dir_all(sub.join("Develop")).expect("mkdir Develop");
        fs::write(sub.join("Develop").join("arch.md"), "# Arch").expect("write arch");

        let calls = vec![ReadOnlyToolCall::ListDir {
            path: root.to_string_lossy().to_string(),
        }];
        let obs = execute_read_only_tool_calls_with_roots(proj.path(), &[], &calls);
        assert!(
            obs.contains("V1 MVP/README.md"),
            "ListDir must include nested depth-1/2 files in one call, got: {obs}"
        );
        assert!(
            obs.contains("V1 MVP/Develop/arch.md"),
            "ListDir must include depth-2 files in one call, got: {obs}"
        );
    }

    #[test]
    fn test_format_read_only_tool_status_all_variants_and_truncation() {
        assert_eq!(format_read_only_tool_status(&[]), "");

        let single_dir = format_read_only_tool_status(&[ReadOnlyToolCall::ListDir {
            path: r"G:\Идеи и MVP".to_string(),
        }]);
        assert_eq!(single_dir, r"📂 Читаю папку: G:\Идеи и MVP");

        let single_file = format_read_only_tool_status(&[ReadOnlyToolCall::ReadFile {
            path: "V1 MVP/README.md".to_string(),
        }]);
        assert_eq!(single_file, "📄 Читаю файл: V1 MVP/README.md");

        let lines_and_grep = format_read_only_tool_status(&[
            ReadOnlyToolCall::ReadFileLines {
                path: "src/main.rs".to_string(),
                start_line: 10,
                end_line: 45,
            },
            ReadOnlyToolCall::GrepSearch {
                pattern: "PipelineStatus".to_string(),
                glob: Some("*.rs".to_string()),
            },
        ]);
        assert_eq!(
            lines_and_grep,
            "📄 Читаю файл: src/main.rs (строки 10–45) • 🔍 Ищу по проекту: PipelineStatus"
        );

        let five_calls = format_read_only_tool_status(&[
            ReadOnlyToolCall::WebSearch {
                query: "rust tauri".to_string(),
            },
            ReadOnlyToolCall::WebFetch {
                url: "https://tauri.app".to_string(),
            },
            ReadOnlyToolCall::RunCommand {
                cmd: "git status".to_string(),
            },
            ReadOnlyToolCall::SshExec {
                profile: "prod".to_string(),
                cmd: "uptime".to_string(),
            },
            ReadOnlyToolCall::ListDir {
                path: "docs".to_string(),
            },
        ]);
        assert_eq!(
            five_calls,
            "🌐 Веб-поиск: rust tauri • 🌐 Загружаю страницу: https://tauri.app • ⚡ Выполняю команду: git status (+2)"
        );

        let ssh_only = format_read_only_tool_status(&[ReadOnlyToolCall::SshExec {
            profile: "vps-1".to_string(),
            cmd: "df -h".to_string(),
        }]);
        assert_eq!(ssh_only, "🖥️ SSH (vps-1): df -h");
    }

    #[test]
    fn test_has_visible_reply_text_detects_empty_think_and_tool_only_replies() {
        assert!(!has_visible_reply_text(""));
        assert!(!has_visible_reply_text("   \n\t  "));
        assert!(!has_visible_reply_text("---\n   \n-----"));
        assert!(!has_visible_reply_text(
            r#"<think>Нужно сначала посмотреть список файлов в папке.</think>
<list_dir path="G:\Идеи и MVP" />"#
        ));
        assert!(!has_visible_reply_text(
            r#"<think>Проверяю файл</think>
<read_file path="V1 MVP/README.md" />
---
<grep_search pattern="MVP" />"#
        ));
        assert!(!has_visible_reply_text(
            "<think>Оборванное размышление без закрывающего тега"
        ));
        assert!(!has_visible_reply_text(
            "Размышление без открывающего тега</think>\n<list_dir path=\"src\" />"
        ));

        assert!(has_visible_reply_text(
            r#"<think>Прочитал папку.</think>
В папке `G:\Идеи и MVP` находятся проекты V1 MVP и заметки."#
        ));
        assert!(has_visible_reply_text("Готово, файлы проанализированы."));
    }

    #[test]
    fn test_parse_remember_tool_calls_self_closing_paired_limit_and_validation() {
        let reply = r#"<think>Пример <remember trigger="ignored" rule="из think" kind="learned_fact" /></think>
Ответил пользователю.
<remember trigger="rx580" rule="Максимум VRAM на RX 580 — 7500 МБ" kind="learned_fact" />
<remember trigger="sqlite" kind="successful_pattern">Используй BEGIN IMMEDIATE вместо FOR UPDATE</remember>
<remember trigger="стиль" rule="Пиши без воды" kind="action_rule" />
<remember trigger="extra" rule="Четвёртый тег должен быть отброшен по лимиту" kind="learned_fact" />
<remember trigger="empty" rule="   " kind="learned_fact" />"#;

        let calls = parse_remember_tool_calls(reply);
        assert_eq!(calls.len(), 3, "must cap at 3 valid tags, got: {calls:?}");

        assert_eq!(
            calls[0],
            RememberToolCall {
                kind: "learned_fact".to_string(),
                trigger_context: "rx580".to_string(),
                behavior_rule: "Максимум VRAM на RX 580 — 7500 МБ".to_string(),
            }
        );
        assert_eq!(
            calls[1],
            RememberToolCall {
                kind: "successful_pattern".to_string(),
                trigger_context: "sqlite".to_string(),
                behavior_rule: "Используй BEGIN IMMEDIATE вместо FOR UPDATE".to_string(),
            }
        );
        assert_eq!(
            calls[2],
            RememberToolCall {
                kind: "action_rule".to_string(),
                trigger_context: "стиль".to_string(),
                behavior_rule: "Пиши без воды".to_string(),
            }
        );

        // Empty body and missing rule attribute are skipped
        let empty_reply = r#"<remember trigger="bad" kind="learned_fact">   </remember>"#;
        assert!(parse_remember_tool_calls(empty_reply).is_empty());
        assert!(!has_visible_reply_text(
            r#"<remember trigger="a" rule="b" kind="learned_fact" />"#
        ));

        // Quotes containing `>` (e.g. `Code -> Test -> Docs`) and UTF-8 safe length caps
        let arrow_reply = r#"<remember trigger="цикл" rule="Code -> Test -> Docs" kind="successful_pattern" />
<remember trigger="plan -> review" kind="successful_pattern">Plan -> Audit -> Code</remember>"#;
        let arrow_calls = parse_remember_tool_calls(arrow_reply);
        assert_eq!(arrow_calls.len(), 2, "got: {arrow_calls:?}");
        assert_eq!(arrow_calls[0].behavior_rule, "Code -> Test -> Docs");
        assert_eq!(arrow_calls[0].kind, "successful_pattern");
        assert_eq!(arrow_calls[1].trigger_context, "plan -> review");
        assert_eq!(arrow_calls[1].behavior_rule, "Plan -> Audit -> Code");
        assert!(!has_visible_reply_text(arrow_reply));

        let long_trigger = "Т".repeat(120);
        let long_rule = "П".repeat(420);
        let long_reply = format!(
            r#"<remember trigger="{long_trigger}" rule="{long_rule}" kind="learned_fact" />"#
        );
        let long_calls = parse_remember_tool_calls(&long_reply);
        assert_eq!(long_calls.len(), 1);
        assert_eq!(
            long_calls[0].trigger_context.chars().count(),
            MAX_REMEMBER_TRIGGER_CHARS
        );
        assert_eq!(
            long_calls[0].behavior_rule.chars().count(),
            MAX_REMEMBER_RULE_CHARS
        );
    }
}
