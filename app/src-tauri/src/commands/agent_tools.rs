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

fn normalize_workspace_relative_path(project_root: &Path, raw: &str) -> Option<String> {
    let abs = resolve_safe_workspace_path(project_root, raw).ok()?;
    let rel = abs.strip_prefix(project_root).ok()?;
    let norm = rel.to_string_lossy().replace('\\', "/");
    (!norm.is_empty()).then_some(norm)
}

/// Returns `Some(CriticalActionWarning)` if the action deletes a file or touches
/// critical infrastructure / configuration / database / rule files.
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
            let rel_norm = normalize_workspace_relative_path(project_root, path)?;
            if is_critical_infrastructure_path(&rel_norm) {
                return Some(CriticalActionWarning {
                    reason: format!(
                        "КРИТИЧЕСКАЯ ИНФРАСТРУКТУРА: запись/изменение файла `{path}` может сломать сборку, конфигурацию, БД или безопасность проекта"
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
        AgentToolCall::MoveFile { from, to } => {
            let from_crit = normalize_workspace_relative_path(project_root, from)
                .is_some_and(|p| is_critical_infrastructure_path(&p));
            let to_crit = normalize_workspace_relative_path(project_root, to)
                .is_some_and(|p| is_critical_infrastructure_path(&p));
            if from_crit || to_crit {
                return Some(CriticalActionWarning {
                    reason: format!(
                        "КРИТИЧЕСКАЯ ИНФРАСТРУКТУРА: перемещение/переименование `{from}` → `{to}` затрагивает критический файл проекта"
                    ),
                    safe_alternatives: vec![
                        format!("Создать защитный чекпоинт перед переименованием `{from}` → `{to}`"),
                    ],
                });
            }
            None
        }
        AgentToolCall::CreateDir { .. } | AgentToolCall::CreateSkill { .. } => None,
    }
}

const CRITICAL_INFRA_FILENAMES: &[&str] = &[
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

pub fn is_critical_infrastructure_path(rel_path: &str) -> bool {
    let mut normalized = rel_path.trim().replace('\\', "/").to_ascii_lowercase();
    while let Some(rest) = normalized
        .strip_prefix("./")
        .or_else(|| normalized.strip_prefix('/'))
    {
        normalized = rest.to_string();
    }
    let file_name = normalized.rsplit('/').next().unwrap_or(&normalized);

    if CRITICAL_INFRA_FILENAMES.contains(&file_name) {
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

const XML_ATTRS_ANY: &str = r#"(?:"[^"]*"|'[^']*'|[^>"'])+?"#;
const XML_ATTRS_OPEN: &str = r#"(?:"[^"]*"|'[^']*'|[^>"'/]|/+[^>"'/])+"#;

/// Returns the visible slice strictly after the last `</think>` tag.
/// If an unclosed `<think>` exists without a closing `</think>`, returns an empty string.
fn slice_after_think(text: &str) -> &str {
    let lower = text.to_ascii_lowercase();
    if let Some(close_idx) = lower.rfind("</think>") {
        let after_start = close_idx + "</think>".len();
        let after = &text[after_start..];
        let after_lower = &lower[after_start..];
        if let Some(open_idx) = after_lower.find("<think>") {
            return &after[..open_idx];
        }
        return after;
    }
    if lower.contains("<think>") {
        return "";
    }
    text
}

fn mask_line_preserving_newlines(line: &str, out: &mut String) {
    for &b in line.as_bytes() {
        out.push(if b == b'\n' || b == b'\r' {
            b as char
        } else {
            ' '
        });
    }
}

/// Masks Markdown fenced code blocks (```` ```...``` ````) with ASCII spaces of the exact same
/// byte length (preserving `\r`/`\n`), so byte offsets outside fenced blocks match `text` 1:1.
fn mask_markdown_fenced_blocks(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut open_fence_len: Option<usize> = None;

    for line in text.split_inclusive('\n') {
        let trimmed = line.trim_start();
        let tick_count = trimmed.bytes().take_while(|&b| b == b'`').count();

        if let Some(min_close) = open_fence_len {
            mask_line_preserving_newlines(line, &mut out);
            let after_ticks = &trimmed[tick_count..];
            if tick_count >= min_close && after_ticks.trim().is_empty() {
                open_fence_len = None;
            }
            continue;
        }

        if tick_count >= 3 {
            let after_ticks = &trimmed[tick_count..];
            mask_line_preserving_newlines(line, &mut out);
            if !after_ticks.contains('`') {
                open_fence_len = Some(tick_count);
            }
        } else {
            out.push_str(line);
        }
    }
    out
}

/// Strips `<think>...</think>` (returning `""` on unclosed `<think>`) and masks Markdown
/// fenced code blocks with spaces of equal byte length so XML examples inside fences are ignored.
pub fn strip_think_and_fenced_blocks(text: &str) -> String {
    mask_markdown_fenced_blocks(slice_after_think(text))
}

fn push_read_fs_tool_calls(visible: &str, out: &mut Vec<(usize, ReadOnlyToolCall)>) {
    let read_pat = format!(r"(?is)<read_file\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&read_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            if let Some(path) = extract_xml_attr(attrs.as_str(), "path")
                .or_else(|| extract_xml_attr(attrs.as_str(), "file_path"))
            {
                out.push((full.start(), ReadOnlyToolCall::ReadFile { path }));
            }
        }
    }
    let lines_pat = format!(r"(?is)<read_file_lines\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&lines_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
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
                out.push((
                    full.start(),
                    ReadOnlyToolCall::ReadFileLines {
                        path,
                        start_line,
                        end_line,
                    },
                ));
            }
        }
    }
}

fn push_read_search_dir_calls(visible: &str, out: &mut Vec<(usize, ReadOnlyToolCall)>) {
    let grep_pat = format!(r"(?is)<grep_search\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&grep_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            let a = attrs.as_str();
            if let Some(pattern) =
                extract_xml_attr(a, "pattern").or_else(|| extract_xml_attr(a, "query"))
            {
                let glob = extract_xml_attr(a, "glob").or_else(|| extract_xml_attr(a, "ext"));
                out.push((full.start(), ReadOnlyToolCall::GrepSearch { pattern, glob }));
            }
        }
    }
    let list_pat = format!(r"(?is)<list_dir\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&list_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            if let Some(path) = extract_xml_attr(attrs.as_str(), "path")
                .or_else(|| extract_xml_attr(attrs.as_str(), "dir"))
            {
                out.push((full.start(), ReadOnlyToolCall::ListDir { path }));
            }
        }
    }
}

fn push_read_web_calls(visible: &str, out: &mut Vec<(usize, ReadOnlyToolCall)>) {
    let ws_pat = format!(r"(?is)<web_search\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&ws_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            let a = attrs.as_str();
            if let Some(query) = extract_xml_attr(a, "query").or_else(|| extract_xml_attr(a, "q")) {
                out.push((full.start(), ReadOnlyToolCall::WebSearch { query }));
            }
        }
    }
    let wf_pat = format!(r"(?is)<web_fetch\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&wf_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            if let Some(url) = extract_xml_attr(attrs.as_str(), "url") {
                out.push((full.start(), ReadOnlyToolCall::WebFetch { url }));
            }
        }
    }
}

fn push_read_ssh_and_cmd_calls(visible: &str, out: &mut Vec<(usize, ReadOnlyToolCall)>) {
    let ssh_pat = format!(r"(?is)<ssh_exec\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&ssh_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            let a = attrs.as_str();
            let profile = extract_xml_attr(a, "profile")
                .or_else(|| extract_xml_attr(a, "host"))
                .unwrap_or_default();
            let cmd = extract_xml_attr(a, "cmd")
                .or_else(|| extract_xml_attr(a, "command"))
                .unwrap_or_default();
            if !profile.is_empty() && !cmd.is_empty() {
                out.push((full.start(), ReadOnlyToolCall::SshExec { profile, cmd }));
            }
        }
    }
    let cmd_pat = format!(r"(?is)<run_command\s+({XML_ATTRS_ANY})\s*/?>");
    if let Ok(re) = Regex::new(&cmd_pat) {
        for cap in re.captures_iter(visible) {
            let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
                continue;
            };
            let a = attrs.as_str();
            if let Some(cmd) = extract_xml_attr(a, "cmd").or_else(|| extract_xml_attr(a, "command"))
            {
                out.push((full.start(), ReadOnlyToolCall::RunCommand { cmd }));
            }
        }
    }
}

/// Parses `<read_file>`, `<list_dir>`, `<ssh_exec>`, `<web_search>`, `<web_fetch>`,
/// and `<run_command>` inspection tags from the visible portion of the LLM output
/// (strictly after `</think>`, outside Markdown fenced blocks, and outside agent container tags),
/// preserving document order.
pub fn parse_read_only_tool_calls(response_text: &str) -> Vec<ReadOnlyToolCall> {
    let visible = slice_after_think(response_text);
    if visible.trim().is_empty() {
        return Vec::new();
    }
    let masked = mask_agent_container_ranges(visible);
    if masked.trim().is_empty() {
        return Vec::new();
    }
    let mut indexed = Vec::new();
    push_read_fs_tool_calls(&masked, &mut indexed);
    push_read_search_dir_calls(&masked, &mut indexed);
    push_read_web_calls(&masked, &mut indexed);
    push_read_ssh_and_cmd_calls(&masked, &mut indexed);
    indexed.sort_by_key(|(pos, _)| *pos);
    indexed.into_iter().take(4).map(|(_, c)| c).collect()
}

const FORBIDDEN_SYSTEM_PREFIXES: &[&str] = &[
    "c:/windows",
    "c:/program files",
    "c:/programdata",
    "/appdata/local/google",
    "/appdata/roaming/mozilla",
];

fn is_forbidden_path_segment(seg: &str) -> bool {
    matches!(
        seg,
        ".git" | ".ssh" | ".gnupg" | ".aws" | ".env" | "secrets" | "id_rsa" | "id_ed25519"
    ) || seg.starts_with(".env.")
        || seg.starts_with("secrets.")
        || seg.ends_with(".pem")
        || seg.ends_with(".key")
}

fn has_forbidden_read_segment(normalized_slash_path: &str) -> bool {
    let lower = normalized_slash_path
        .trim()
        .replace('\\', "/")
        .to_lowercase();
    let unprefixed = lower.strip_prefix("//?/").unwrap_or(&lower);
    let hits_system_prefix = FORBIDDEN_SYSTEM_PREFIXES.iter().any(|pref| {
        if pref.starts_with('/') {
            unprefixed.contains(pref)
        } else {
            unprefixed == *pref || unprefixed.starts_with(&format!("{pref}/"))
        }
    });
    if hits_system_prefix {
        return true;
    }
    unprefixed
        .split('/')
        .filter(|seg| !seg.is_empty())
        .any(is_forbidden_path_segment)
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

fn ensure_readable_not_secret(path: &Path, raw_path: &str) -> Result<(), String> {
    let norm = path.to_string_lossy().replace('\\', "/");
    let unprefixed = norm.strip_prefix("//?/").unwrap_or(&norm);
    if has_forbidden_read_segment(unprefixed) {
        return Err(format!(
            "SECURITY_BLOCKED: чтение системных или секретных файлов запрещено ('{raw_path}')"
        ));
    }
    Ok(())
}

/// Resolves a path for READ-ONLY inspection:
/// 1) Inside `project_root` via `resolve_safe_workspace_path` (still blocking secrets like `.env`, `*.pem`, `*.key`, `id_rsa`, `secrets`), OR
/// 2) Explicit external local file/folder path (strictly blocking system & secret directories!).
pub fn resolve_safe_read_path(project_root: &Path, raw_path: &str) -> Result<PathBuf, String> {
    if let Ok(inside) = resolve_safe_workspace_path(project_root, raw_path) {
        ensure_readable_not_secret(&inside, raw_path)?;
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
        ensure_readable_not_secret(&inside, raw_path)?;
        if inside.exists() {
            return Ok(inside);
        }
    }
    for extra_root in extra_read_roots {
        if let Ok(inside_extra) = resolve_safe_workspace_path(extra_root, raw_path) {
            ensure_readable_not_secret(&inside_extra, raw_path)?;
            if inside_extra.exists() {
                return Ok(inside_extra);
            }
        }
    }
    resolve_safe_read_path(project_root, raw_path)
}

fn is_allowed_python_command(parts: &[&str]) -> bool {
    match parts.get(1).copied().unwrap_or("") {
        "--version" | "-v" => parts.len() == 2,
        "-m" => matches!(parts.get(2).copied().unwrap_or(""), "unittest" | "pytest"),
        _ => false,
    }
}

fn is_allowed_npx_command(parts: &[&str]) -> bool {
    match parts.get(1).copied().unwrap_or("") {
        "vitest" => true,
        "tsc" => parts.contains(&"--noemit"),
        "biome" => matches!(
            parts.get(2).copied().unwrap_or(""),
            "check" | "lint" | "--version"
        ),
        _ => false,
    }
}

fn is_allowed_cargo_command(parts: &[&str]) -> bool {
    match parts.get(1).copied().unwrap_or("") {
        "check" | "test" | "clippy" | "--version" => true,
        "fmt" => parts.contains(&"--check"),
        _ => false,
    }
}

/// Classifies whether a local shell command is safe to execute autonomously in `project_root`.
pub fn is_safe_local_command(raw_cmd: &str) -> Result<(), String> {
    let cmd = raw_cmd.trim();
    if cmd.is_empty() {
        return Err("Пустая команда".to_string());
    }
    const FORBIDDEN_OPS: &[&str] = &[
        ";", "&&", "||", "|", "&", "^", ">", "<", "$(", "`", "\n", "\r",
    ];
    for op in FORBIDDEN_OPS {
        if cmd.contains(op) {
            return Err(format!(
                "Команда содержит управляющий оператор `{op}` — требуется ручной запуск в терминале"
            ));
        }
    }
    let lower = cmd.to_ascii_lowercase();
    let parts: Vec<&str> = lower.split_whitespace().collect();
    let bin = parts.first().copied().unwrap_or("");
    let second = parts.get(1).copied().unwrap_or("");
    let allowed = match bin {
        "pytest" | "dir" | "ls" | "pwd" | "where" | "whoami" | "rg" => true,
        "python" | "python3" | "py" => is_allowed_python_command(&parts),
        "node" | "rustc" => matches!(second, "--version" | "-v") && parts.len() == 2,
        "git" => matches!(
            second,
            "status" | "log" | "diff" | "branch" | "show" | "tag"
        ),
        "cargo" => is_allowed_cargo_command(&parts),
        "npm" => matches!(second, "test" | "--version"),
        "npx" => is_allowed_npx_command(&parts),
        "pip" => matches!(second, "list" | "show" | "--version"),
        _ => false,
    };
    if !allowed {
        return Err(format!(
            "Команда `{cmd}` не входит в безопасный список автозапуска — запустите её вручную в терминале"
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
        .kill_on_drop(true)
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
    let visible_raw = slice_after_think(response_text);
    if visible_raw.trim().is_empty() {
        return Vec::new();
    }
    let visible = mask_agent_container_ranges(visible_raw);
    if visible.trim().is_empty() {
        return Vec::new();
    }

    let mut indexed_calls: Vec<(usize, RememberToolCall)> = Vec::new();
    let mut matched_ranges: Vec<(usize, usize)> = Vec::new();

    if let Ok(re_self) = Regex::new(r#"(?is)<remember\s+((?:"[^"]*"|'[^']*'|[^>"'])+?)\s*/>"#) {
        for cap in re_self.captures_iter(&visible) {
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
        for cap in re_paired.captures_iter(&visible) {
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
    let tools_pat = format!(
        r"(?is)<(?:read_file|read_file_lines|list_dir|grep_search|web_search|web_fetch|run_command|ssh_exec)\s+(?:{XML_ATTRS_ANY})\s*/?>"
    );
    if let Ok(re_tools) = Regex::new(&tools_pat) {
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

const AGENT_UNCLOSED_STOP_TAGS: &[&str] = &[
    "<write_file",
    "<create_dir",
    "<delete_file",
    "<delete_dir",
    "<remove_file",
    "<remove_dir",
    "<edit_file",
    "<move_file",
    "<rename_file",
    "<create_skill",
    "<remember",
];

fn find_next_agent_stop_tag(masked_rest: &str) -> usize {
    let lower = masked_rest.to_ascii_lowercase();
    AGENT_UNCLOSED_STOP_TAGS
        .iter()
        .filter_map(|tag| lower.find(tag))
        .min()
        .unwrap_or(masked_rest.len())
}

fn find_closing_tag_ci(text: &str, closing_tag: &str) -> Option<(usize, usize)> {
    let lower = text.to_ascii_lowercase();
    let idx = lower.find(closing_tag)?;
    Some((idx, idx + closing_tag.len()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ContainerOpenKind {
    WriteFileOpen,
    WriteFileAttr,
    CreateSkill,
    EditFile,
}

struct ContainerOpenMatch {
    start: usize,
    end: usize,
    kind: ContainerOpenKind,
    attrs_or_path: String,
    quote_char: Option<String>,
}

fn push_open_tag_matches(
    masked: &str,
    pattern: &str,
    kind: ContainerOpenKind,
    out: &mut Vec<ContainerOpenMatch>,
) {
    let Ok(re) = Regex::new(pattern) else {
        return;
    };
    for cap in re.captures_iter(masked) {
        let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
            continue;
        };
        if kind == ContainerOpenKind::WriteFileOpen
            && extract_xml_attr(attrs.as_str(), "content").is_some()
        {
            continue;
        }
        out.push(ContainerOpenMatch {
            start: full.start(),
            end: full.end(),
            kind,
            attrs_or_path: attrs.as_str().to_string(),
            quote_char: None,
        });
    }
}

fn collect_container_open_matches(masked: &str) -> Vec<ContainerOpenMatch> {
    let mut opens = Vec::new();
    push_open_tag_matches(
        masked,
        &format!(r"(?is)<write_file\s+({XML_ATTRS_OPEN})>"),
        ContainerOpenKind::WriteFileOpen,
        &mut opens,
    );
    push_open_tag_matches(
        masked,
        &format!(r"(?is)<create_skill\s+({XML_ATTRS_OPEN})>"),
        ContainerOpenKind::CreateSkill,
        &mut opens,
    );
    push_open_tag_matches(
        masked,
        &format!(r"(?is)<edit_file\s+({XML_ATTRS_OPEN})>"),
        ContainerOpenKind::EditFile,
        &mut opens,
    );
    if let Ok(re_attr) = Regex::new(
        r#"(?is)<write_file\s+(?:path|file_path|filename)=["']([^"']+)["']\s+content=(["'])"#,
    ) {
        for cap in re_attr.captures_iter(masked) {
            if let (Some(full), Some(p), Some(q)) = (cap.get(0), cap.get(1), cap.get(2)) {
                opens.push(ContainerOpenMatch {
                    start: full.start(),
                    end: full.end(),
                    kind: ContainerOpenKind::WriteFileAttr,
                    attrs_or_path: p.as_str().trim().to_string(),
                    quote_char: Some(q.as_str().to_string()),
                });
            }
        }
    }
    opens.sort_by_key(|m| m.start);
    opens
}

/// Finds the closing tag strictly inside `rest_masked` (so fenced examples like ```` ```xml\n</write_file>\n``` ````
/// never truncate the real container body), falling back to the nearest stop tag in `rest_masked`.
fn resolve_container_body<'a>(
    visible: &'a str,
    masked: &str,
    body_start: usize,
    closing_tag: &str,
) -> (&'a str, usize, bool) {
    let rest_visible = &visible[body_start..];
    let rest_masked = &masked[body_start..];
    if let Some((c_start, c_end)) = find_closing_tag_ci(rest_masked, closing_tag) {
        (&rest_visible[..c_start], body_start + c_end, true)
    } else {
        let stop = find_next_agent_stop_tag(rest_masked);
        (&rest_visible[..stop], body_start + stop, false)
    }
}

fn resolve_write_file_open(
    visible: &str,
    masked: &str,
    open: &ContainerOpenMatch,
) -> Option<(usize, AgentToolCall)> {
    let path = extract_xml_attr(&open.attrs_or_path, "path")
        .or_else(|| extract_xml_attr(&open.attrs_or_path, "file_path"))
        .or_else(|| extract_xml_attr(&open.attrs_or_path, "filename"))?;
    let (raw_body, end_pos, closed) =
        resolve_container_body(visible, masked, open.end, "</write_file>");
    let body = strip_leading_trailing_newline(raw_body);
    if !closed && body.is_empty() {
        return None;
    }
    Some((
        end_pos,
        AgentToolCall::WriteFile {
            path,
            content: body,
        },
    ))
}

fn resolve_create_skill_container(
    visible: &str,
    masked: &str,
    open: &ContainerOpenMatch,
) -> Option<(usize, AgentToolCall)> {
    let name = extract_xml_attr(&open.attrs_or_path, "name")?;
    let description = extract_xml_attr(&open.attrs_or_path, "description")
        .unwrap_or_else(|| format!("Скилл {name}"));
    let scope =
        extract_xml_attr(&open.attrs_or_path, "scope").unwrap_or_else(|| "global".to_string());
    let (raw_body, end_pos, _) =
        resolve_container_body(visible, masked, open.end, "</create_skill>");
    let body = strip_leading_trailing_newline(raw_body);
    if body.is_empty() {
        return None;
    }
    Some((
        end_pos,
        AgentToolCall::CreateSkill {
            name,
            description,
            content: body,
            scope,
        },
    ))
}

fn resolve_single_container(
    visible: &str,
    masked: &str,
    open: &ContainerOpenMatch,
) -> Option<(usize, AgentToolCall)> {
    match open.kind {
        ContainerOpenKind::WriteFileOpen => resolve_write_file_open(visible, masked, open),
        ContainerOpenKind::WriteFileAttr => {
            let quote = open.quote_char.as_deref()?;
            let (raw_body, consumed) = extract_attr_write_content(&visible[open.end..], quote);
            let cleaned = normalize_attr_content(&raw_body);
            (!cleaned.is_empty()).then_some((
                open.end + consumed,
                AgentToolCall::WriteFile {
                    path: open.attrs_or_path.clone(),
                    content: cleaned,
                },
            ))
        }
        ContainerOpenKind::CreateSkill => resolve_create_skill_container(visible, masked, open),
        ContainerOpenKind::EditFile => {
            let path = extract_xml_attr(&open.attrs_or_path, "path")
                .or_else(|| extract_xml_attr(&open.attrs_or_path, "file_path"))
                .or_else(|| extract_xml_attr(&open.attrs_or_path, "filename"))?;
            let (raw_body, end_pos, _) =
                resolve_container_body(visible, masked, open.end, "</edit_file>");
            let (search, replace) = parse_search_replace_block(raw_body)?;
            Some((
                end_pos,
                AgentToolCall::EditFile {
                    path,
                    search,
                    replace,
                },
            ))
        }
    }
}

struct ParsedAgentContainers {
    ranges: Vec<(usize, usize)>,
    calls: Vec<(usize, AgentToolCall)>,
}

/// Parses outer container tags (`<write_file>`, `<create_skill>`, `<edit_file>`) strictly
/// left-to-right so nested tags inside any container body are never interpreted as tool calls.
fn parse_agent_containers_left_to_right(visible: &str, masked: &str) -> ParsedAgentContainers {
    let opens = collect_container_open_matches(masked);
    let mut matched_ranges: Vec<(usize, usize)> = Vec::new();
    let mut calls: Vec<(usize, AgentToolCall)> = Vec::new();
    let mut cursor = 0usize;

    for open in opens {
        if open.start < cursor || is_inside_ranges(open.start, &matched_ranges) {
            continue;
        }
        if let Some((end_pos, call)) = resolve_single_container(visible, masked, &open) {
            matched_ranges.push((open.start, end_pos));
            calls.push((open.start, call));
            cursor = end_pos;
        }
    }
    ParsedAgentContainers {
        ranges: matched_ranges,
        calls,
    }
}

/// Masks Markdown fenced blocks AND all outer agent container ranges (`<write_file>`,
/// `<create_skill>`, `<edit_file>`) with ASCII spaces so `<read_file>` / `<run_command>` /
/// `<remember>` examples inside written files or skills are never executed.
fn mask_agent_container_ranges(visible: &str) -> String {
    let masked = mask_markdown_fenced_blocks(visible);
    let parsed = parse_agent_containers_left_to_right(visible, &masked);
    if parsed.ranges.is_empty() {
        return masked;
    }
    let mut out = String::with_capacity(masked.len());
    let mut pos = 0usize;
    for (start, end) in parsed.ranges {
        let clamped_start = start.min(masked.len());
        let clamped_end = end.min(masked.len());
        if clamped_start > pos {
            out.push_str(&masked[pos..clamped_start]);
        }
        if clamped_end > clamped_start {
            mask_line_preserving_newlines(&masked[clamped_start..clamped_end], &mut out);
        }
        pos = pos.max(clamped_end);
    }
    if pos < masked.len() {
        out.push_str(&masked[pos..]);
    }
    out
}

fn parse_create_dir_calls(
    masked: &str,
    container_ranges: &[(usize, usize)],
    out: &mut Vec<(usize, AgentToolCall)>,
) {
    let dir_pat = format!(r"(?is)<create_dir\s+({XML_ATTRS_ANY})\s*/?>");
    let Ok(re_dir) = Regex::new(&dir_pat) else {
        return;
    };
    for cap in re_dir.captures_iter(masked) {
        let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
            continue;
        };
        if is_inside_ranges(full.start(), container_ranges) {
            continue;
        }
        let a = attrs.as_str();
        if let Some(path) = extract_xml_attr(a, "path")
            .or_else(|| extract_xml_attr(a, "file_path"))
            .or_else(|| extract_xml_attr(a, "dir"))
        {
            out.push((full.start(), AgentToolCall::CreateDir { path }));
        }
    }
}

fn parse_move_file_calls(
    masked: &str,
    container_ranges: &[(usize, usize)],
    out: &mut Vec<(usize, AgentToolCall)>,
) {
    let move_pat = format!(r"(?is)<(?:move_file|rename_file)\s+({XML_ATTRS_ANY})\s*/?>");
    let Ok(re_move) = Regex::new(&move_pat) else {
        return;
    };
    for cap in re_move.captures_iter(masked) {
        let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
            continue;
        };
        if is_inside_ranges(full.start(), container_ranges) {
            continue;
        }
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
            out.push((full.start(), AgentToolCall::MoveFile { from, to }));
        }
    }
}

fn parse_delete_file_calls(
    masked: &str,
    container_ranges: &[(usize, usize)],
    out: &mut Vec<(usize, AgentToolCall)>,
) {
    let del_pat = format!(
        r"(?is)<(?:delete_file|delete_dir|remove_file|remove_dir)\s+({XML_ATTRS_ANY})\s*/?>"
    );
    let Ok(re_del) = Regex::new(&del_pat) else {
        return;
    };
    for cap in re_del.captures_iter(masked) {
        let (Some(full), Some(attrs)) = (cap.get(0), cap.get(1)) else {
            continue;
        };
        if is_inside_ranges(full.start(), container_ranges) {
            continue;
        }
        let a = attrs.as_str();
        if let Some(path) = extract_xml_attr(a, "path")
            .or_else(|| extract_xml_attr(a, "file_path"))
            .or_else(|| extract_xml_attr(a, "filename"))
            .or_else(|| extract_xml_attr(a, "dir"))
        {
            out.push((full.start(), AgentToolCall::DeleteFile { path }));
        }
    }
}

fn parse_non_container_agent_calls(
    masked: &str,
    container_ranges: &[(usize, usize)],
    out: &mut Vec<(usize, AgentToolCall)>,
) {
    parse_create_dir_calls(masked, container_ranges, out);
    parse_move_file_calls(masked, container_ranges, out);
    parse_delete_file_calls(masked, container_ranges, out);
}

/// Parses `<write_file ...>`, `<create_skill ...>`, `<edit_file ...>`, `<create_dir ... />`,
/// `<move_file ... />`, and `<delete_file ... />` tags strictly from the visible response
/// (after `</think>` and outside Markdown fenced blocks), ignoring nested tags inside
/// `<write_file>` / `<create_skill>` bodies, and returning calls in exact document order.
pub fn parse_agent_tool_calls(response_text: &str) -> Vec<AgentToolCall> {
    let visible = slice_after_think(response_text);
    if visible.trim().is_empty() {
        return Vec::new();
    }
    let masked = mask_markdown_fenced_blocks(visible);

    // 1. Parse outer container tags strictly left-to-right so nested example tags are ignored.
    let parsed = parse_agent_containers_left_to_right(visible, &masked);
    let matched_ranges = parsed.ranges;
    let mut indexed_calls = parsed.calls;

    // 2. Parse non-container tags strictly outside matched container ranges.
    parse_non_container_agent_calls(&masked, &matched_ranges, &mut indexed_calls);

    // 3. Preserve exact document order (e.g. `<move_file>` before `<write_file>`).
    indexed_calls.sort_by_key(|(pos, _)| *pos);
    indexed_calls.into_iter().map(|(_, call)| call).collect()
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
    let pattern = format!(r#"(?i)\b{key}\s*=\s*(?:"([^"]*)"|'([^']*)')"#);
    let re = Regex::new(&pattern).ok()?;
    re.captures(attrs)
        .and_then(|c| c.get(1).or_else(|| c.get(2)))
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

fn collect_snapshot_targets(
    project_root: &Path,
    calls: &[AgentToolCall],
) -> Vec<(PathBuf, PathBuf)> {
    let mut targets: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut push_if_exists = |rel: &str| {
        if let Ok(abs) = resolve_safe_workspace_path(project_root, rel) {
            if abs.exists() {
                if let Ok(stripped) = abs.strip_prefix(project_root) {
                    if !targets.iter().any(|(_, existing)| existing == stripped) {
                        targets.push((abs.clone(), stripped.to_path_buf()));
                    }
                }
            }
        }
    };
    for call in calls {
        match call {
            AgentToolCall::DeleteFile { path }
            | AgentToolCall::WriteFile { path, .. }
            | AgentToolCall::EditFile { path, .. } => push_if_exists(path),
            AgentToolCall::MoveFile { from, to } => {
                push_if_exists(from);
                push_if_exists(to);
            }
            AgentToolCall::CreateDir { .. } | AgentToolCall::CreateSkill { .. } => {}
        }
    }
    targets
}

fn create_pre_action_snapshot_checked(
    project_root: &Path,
    calls: &[AgentToolCall],
) -> Result<Option<String>, String> {
    let targets = collect_snapshot_targets(project_root, calls);
    if targets.is_empty() {
        return Ok(None);
    }

    let stamp = chrono::Local::now().format("%Y%m%d_%H%M%S").to_string();
    let rel_snap = format!(".localghost_snapshots/cp_{stamp}");
    let snap_root = project_root.join(&rel_snap);
    fs::create_dir_all(&snap_root)
        .map_err(|e| format!("Не удалось создать папку снапшота `{rel_snap}`: {e}"))?;

    for (abs_src, rel_dst) in targets {
        copy_path_recursive(&abs_src, &snap_root.join(&rel_dst)).map_err(|e| {
            format!(
                "Не удалось скопировать `{}` в снапшот `{rel_snap}`: {e}",
                rel_dst.display()
            )
        })?;
    }

    Ok(Some(rel_snap))
}

/// Creates a real physical backup snapshot in `.localghost_snapshots/cp_<timestamp>/`
/// for every existing file or folder targeted by destructive/critical actions so the user
/// can always roll back cleanly.
pub fn create_pre_action_snapshot(project_root: &Path, calls: &[AgentToolCall]) -> Option<String> {
    create_pre_action_snapshot_checked(project_root, calls)
        .ok()
        .flatten()
}

fn contains_token_bounded(lower_prompt: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    for (idx, _) in lower_prompt.match_indices(needle) {
        let left_ok = lower_prompt[..idx]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_' && c != '.' && c != '-');
        let right_ok = lower_prompt[idx + needle.len()..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric() && c != '_' && c != '.' && c != '-');
        if left_ok && right_ok {
            return true;
        }
    }
    false
}

fn prompt_has_single_delete_intent(lower_prompt: &str) -> bool {
    if lower_prompt.is_empty() {
        return false;
    }
    const DELETE_WORDS: &[&str] = &[
        "удали",
        "удалить",
        "удаляй",
        "удалите",
        "убери",
        "сотри",
        "delete",
        "remove",
    ];
    let has_delete_verb = lower_prompt
        .split(|c: char| !c.is_alphanumeric())
        .any(|w| !w.is_empty() && DELETE_WORDS.contains(&w));
    if !has_delete_verb {
        return false;
    }
    const BULK_MARKERS: &[&str] = &[
        "все файлы",
        "всю папку",
        "всё",
        "all files",
        "recursively",
        "рекурсивно",
        "*",
    ];
    !BULK_MARKERS.iter().any(|m| lower_prompt.contains(m))
}

/// Returns `true` when `call` is a `DeleteFile` targeting a single non-critical regular file
/// explicitly named by the user in a direct deletion prompt (e.g. `"Удали из корня kakashka.md"`).
/// Always returns `false` for directories, critical infrastructure, bulk deletes, or unnamed files.
pub fn is_explicit_single_noncritical_file_delete(
    project_root: &Path,
    user_prompt: &str,
    call: &AgentToolCall,
) -> bool {
    let AgentToolCall::DeleteFile { path } = call else {
        return false;
    };
    let lower_prompt = user_prompt.trim().to_lowercase();
    if !prompt_has_single_delete_intent(&lower_prompt) {
        return false;
    }
    let Some(rel_norm) = normalize_workspace_relative_path(project_root, path) else {
        return false;
    };
    let abs = project_root.join(&rel_norm);
    if abs.is_dir() || is_critical_infrastructure_path(&rel_norm) {
        return false;
    }
    let rel_lower = rel_norm.to_lowercase();
    let file_name = rel_lower.rsplit('/').next().unwrap_or(&rel_lower);
    if !abs.is_file() && !file_name.contains('.') {
        return false;
    }
    contains_token_bounded(&lower_prompt, &rel_lower)
        || contains_token_bounded(&lower_prompt, file_name)
}

fn tool_call_action_and_path(call: &AgentToolCall) -> (&'static str, &str) {
    match call {
        AgentToolCall::WriteFile { path, .. } => ("write_file", path.as_str()),
        AgentToolCall::EditFile { path, .. } => ("edit_file", path.as_str()),
        AgentToolCall::CreateSkill { name, .. } => ("create_skill", name.as_str()),
        AgentToolCall::MoveFile { from, .. } => ("move_file", from.as_str()),
        AgentToolCall::DeleteFile { path } => ("delete_file", path.as_str()),
        AgentToolCall::CreateDir { path } => ("create_dir", path.as_str()),
    }
}

fn execute_single_tool_call(project_root: &Path, call: &AgentToolCall) -> AgentActionResult {
    match call {
        AgentToolCall::CreateDir { path } => exec_create_dir(project_root, path),
        AgentToolCall::MoveFile { from, to } => exec_move_file(project_root, from, to),
        AgentToolCall::WriteFile { path, content } => exec_write_file(project_root, path, content),
        AgentToolCall::EditFile {
            path,
            search,
            replace,
        } => exec_edit_file(project_root, path, search, replace),
        AgentToolCall::CreateSkill {
            name,
            description,
            content,
            scope,
        } => exec_create_skill(project_root, name, description, content, scope),
        AgentToolCall::DeleteFile { path } => exec_delete_file(project_root, path),
    }
}

fn build_approval_required_result(
    call: &AgentToolCall,
    warning: CriticalActionWarning,
) -> AgentActionResult {
    let (action, rel_path) = tool_call_action_and_path(call);
    AgentActionResult {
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
    }
}

fn execute_single_checked_call(
    project_root: &Path,
    call: &AgentToolCall,
    confirmed: bool,
    snapshot_err: Option<&str>,
) -> AgentActionResult {
    let risk = classify_critical_risk(project_root, call);
    if !confirmed {
        if let Some(warning) = risk {
            return build_approval_required_result(call, warning);
        }
    } else if risk.is_some() {
        if let Some(snap_err) = snapshot_err {
            let (action, rel_path) = tool_call_action_and_path(call);
            return make_result(
                action,
                rel_path,
                String::new(),
                0,
                false,
                format!(
                    "ОТМЕНЕНО: не удалось создать защитный снапшот перед действием над `{rel_path}` ({snap_err})"
                ),
            );
        }
    }
    execute_single_tool_call(project_root, call)
}

/// Executes parsed agent file actions safely inside `project_root`.
/// Supports auto-confirming a single explicitly named non-critical file deletion from `user_prompt`
/// (with mandatory protective pre-action snapshot). If snapshot creation fails before a confirmed
/// destructive action, that action is aborted with an error instead of mutating without backup.
pub fn execute_agent_tool_calls_with_prompt_approval(
    project_root: &Path,
    calls: &[AgentToolCall],
    user_confirmed_destructive: bool,
    user_prompt: &str,
) -> (Vec<AgentActionResult>, Option<String>) {
    let delete_count = calls
        .iter()
        .filter(|c| matches!(c, AgentToolCall::DeleteFile { .. }))
        .count();
    let is_confirmed = |call: &AgentToolCall| -> bool {
        user_confirmed_destructive
            || (delete_count == 1
                && is_explicit_single_noncritical_file_delete(project_root, user_prompt, call))
    };
    let confirmed_destructive: Vec<AgentToolCall> = calls
        .iter()
        .filter(|c| is_confirmed(c) && classify_critical_risk(project_root, c).is_some())
        .cloned()
        .collect();
    let (snapshot_rel, snapshot_err) = if confirmed_destructive.is_empty() {
        (None, None)
    } else {
        match create_pre_action_snapshot_checked(project_root, &confirmed_destructive) {
            Ok(rel) => (rel, None),
            Err(err) => (None, Some(err)),
        }
    };
    let results = calls
        .iter()
        .map(|call| {
            execute_single_checked_call(
                project_root,
                call,
                is_confirmed(call),
                snapshot_err.as_deref(),
            )
        })
        .collect();
    (results, snapshot_rel)
}

/// Executes parsed agent file actions safely inside `project_root`.
/// When `user_confirmed_destructive` is `false`, destructive or critical-infrastructure actions
/// are blocked with `requires_approval = true`.
/// When `user_confirmed_destructive` is `true`, a protective backup snapshot is automatically
/// created first, and then all user-confirmed actions execute (aborting if snapshot creation fails).
pub fn execute_agent_tool_calls_with_approval(
    project_root: &Path,
    calls: &[AgentToolCall],
    user_confirmed_destructive: bool,
) -> (Vec<AgentActionResult>, Option<String>) {
    execute_agent_tool_calls_with_prompt_approval(
        project_root,
        calls,
        user_confirmed_destructive,
        "",
    )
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

fn has_skill_yaml_frontmatter(content: &str) -> bool {
    let trimmed = content.trim_start();
    let Some(rest) = trimmed
        .strip_prefix("---\r\n")
        .or_else(|| trimmed.strip_prefix("---\n"))
    else {
        return false;
    };
    let Some(end_idx) = rest.find("\n---") else {
        return false;
    };
    let frontmatter = &rest[..end_idx];
    frontmatter
        .lines()
        .any(|line| line.trim_start().to_ascii_lowercase().starts_with("name:"))
}

const SKILL_SERVICE_TAIL_MARKERS: &[&str] = &[
    "следующие улучшения",
    "следующее улучшение",
    "next steps",
    "чек-лист завершённости",
    "чек-лист завершенности",
];

fn is_skill_service_tail_heading(line: &str) -> bool {
    let trimmed = line.trim();
    if !trimmed.starts_with('#') {
        return false;
    }
    let title = trimmed.trim_start_matches('#').trim().to_lowercase();
    SKILL_SERVICE_TAIL_MARKERS
        .iter()
        .any(|marker| title.contains(marker))
}

/// Strips accidental LLM meta-commentary tails (`# Следующие улучшения`,
/// `## Следующие улучшения`, `## Чек-лист завершённости чертежа`) from the end of
/// Markdown skill files that start with YAML frontmatter (`---` + `name:`).
pub fn sanitize_written_skill_content(rel_path: &str, content: &str) -> String {
    if !rel_path.trim().to_ascii_lowercase().ends_with(".md")
        || !has_skill_yaml_frontmatter(content)
    {
        return content.to_string();
    }
    let mut offset = 0usize;
    let mut cut_at: Option<usize> = None;
    for line in content.split_inclusive('\n') {
        if is_skill_service_tail_heading(line) {
            cut_at = Some(offset);
            break;
        }
        offset += line.len();
    }
    let Some(pos) = cut_at else {
        return content.to_string();
    };
    let mut head = content[..pos].trim_end();
    if let Some(before_hr) = head.strip_suffix("---") {
        if before_hr.ends_with('\n') || before_hr.is_empty() {
            head = before_hr.trim_end();
        }
    }
    head.to_string()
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
    let raw_md = if body.starts_with("---") {
        body.to_string()
    } else {
        format!(
            "---\nname: {clean_name}\ndescription: >-\n  {}\n---\n\n# {clean_name}\n\n> **Команда вызова:** `/{clean_name}`\n\n{body}\n",
            description.trim()
        )
    };
    let final_md = sanitize_written_skill_content("SKILL.md", &raw_md);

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

    let sanitized = sanitize_written_skill_content(rel_path, content);
    match fs::write(&abs, sanitized.as_bytes()) {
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
                sanitized.len(),
                true,
                format!("{verb} файл `{rel_path}` ({} байт)", sanitized.len()),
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

    #[test]
    fn test_strip_think_fenced_blocks_nested_tags_and_document_order() {
        // 1. Unclosed <think> yields empty string and zero tool calls
        let unclosed_think = r#"<think>Надо удалить <delete_file path="a.md" /> и прочитать <read_file path="b.md" />"#;
        assert_eq!(strip_think_and_fenced_blocks(unclosed_think), "");
        assert!(parse_agent_tool_calls(unclosed_think).is_empty());
        assert!(parse_read_only_tool_calls(unclosed_think).is_empty());

        // 2. Tags inside <think> and inside ```xml fenced blocks are ignored, while real tags execute
        let reply = r#"<think>Сначала пример <delete_file path="think.md" /> <read_file path="secret.md" /></think>
Вот пример XML-формата:
```xml
<delete_file path="fenced.md" />
<write_file path="fenced_out.md">
bad
</write_file>
<read_file path="fenced_read.md" />
```
Теперь реальные действия по порядку:
<move_file path="README.md" to_path="Stack.md" />
<write_file path="Stack.md">
# Stack Skill
Пример внутри документа (НЕ должен исполняться):
<delete_file path="Cargo.toml" />
<create_dir path="fake_nested_dir" />
<move_file from="a.rs" to="b.rs" />
```rust
pub fn keep_fenced_body() -> i32 { 42 }
```
</write_file>
<create_skill name="plan-flow" description="Plan -> Code" scope="workspace">
## Правила
Не вызывай <delete_file path="package.json" /> без бэкапа.
</create_skill>"#;

        let calls = parse_agent_tool_calls(reply);
        assert_eq!(calls.len(), 3, "got: {calls:?}");
        // Exact document order: MoveFile MUST precede WriteFile, followed by CreateSkill
        assert!(matches!(
            &calls[0],
            AgentToolCall::MoveFile { from, to } if from == "README.md" && to == "Stack.md"
        ));
        match &calls[1] {
            AgentToolCall::WriteFile { path, content } => {
                assert_eq!(path, "Stack.md");
                assert!(
                    content.contains("pub fn keep_fenced_body() -> i32 { 42 }"),
                    "fenced code inside <write_file> body must be preserved: {content}"
                );
            }
            other => panic!("expected WriteFile at index 1, got {other:?}"),
        }
        assert!(matches!(
            &calls[2],
            AgentToolCall::CreateSkill { name, description, .. }
                if name == "plan-flow" && description == "Plan -> Code"
        ));

        // Read-only calls ignore <think> and fenced ```xml blocks
        let ro_reply = "<think><read_file path=\"ignored.rs\" /></think>\n```xml\n<web_search query=\"ignored\" />\n```\n<web_search query=\"what's new -> 2026\" />\n<run_command cmd=\"python -c 'print(1)'\" />";
        let ro_calls = parse_read_only_tool_calls(ro_reply);
        assert_eq!(ro_calls.len(), 2, "got: {ro_calls:?}");
        assert!(matches!(
            &ro_calls[0],
            ReadOnlyToolCall::WebSearch { query } if query == "what's new -> 2026"
        ));
        assert!(matches!(
            &ro_calls[1],
            ReadOnlyToolCall::RunCommand { cmd } if cmd == "python -c 'print(1)'"
        ));
    }

    #[test]
    fn test_unclosed_create_skill_edit_file_and_write_file_stop_tags() {
        let reply = r#"<write_file path="notes.md">
Черновик заметки
<remember trigger="test" rule="сохрани правило" kind="learned_fact" />
<edit_file path="src/lib.rs">
<<<SEARCH
let x = 1;
===
let x = 2;
>>>REPLACE
<create_skill name="unclosed-skill" description="Step 1 -> Step 2" scope="workspace">
## Инструкция
Всегда проверяй тесты."#;

        let calls = parse_agent_tool_calls(reply);
        assert_eq!(calls.len(), 3, "got: {calls:?}");
        assert!(matches!(
            &calls[0],
            AgentToolCall::WriteFile { path, content }
                if path == "notes.md" && content == "Черновик заметки"
        ));
        assert!(matches!(
            &calls[1],
            AgentToolCall::EditFile { path, search, replace }
                if path == "src/lib.rs" && search == "let x = 1;" && replace == "let x = 2;"
        ));
        assert!(matches!(
            &calls[2],
            AgentToolCall::CreateSkill { name, description, content, .. }
                if name == "unclosed-skill"
                    && description == "Step 1 -> Step 2"
                    && content.contains("Всегда проверяй тесты.")
        ));
    }

    #[test]
    fn test_explicit_single_noncritical_delete_executes_with_snapshot_while_critical_and_dirs_block(
    ) {
        let dir = tempfile::tempdir().expect("tempdir");
        fs::write(dir.path().join("kakashka.md"), "# временный файл").expect("write");
        fs::write(dir.path().join("Cargo.toml"), "[package]\nname=\"demo\"").expect("write cargo");
        fs::create_dir_all(dir.path().join("src")).expect("mkdir src");
        fs::write(dir.path().join("other.md"), "# другой").expect("write other");

        // 1. Explicitly named single non-critical file deletes immediately WITH protective snapshot
        let (res_ok, snap) = execute_agent_tool_calls_with_prompt_approval(
            dir.path(),
            &[AgentToolCall::DeleteFile {
                path: "kakashka.md".to_string(),
            }],
            false,
            "Удали из корня kakashka.md",
        );
        assert_eq!(res_ok.len(), 1);
        assert!(res_ok[0].success, "got: {:?}", res_ok[0]);
        assert!(!dir.path().join("kakashka.md").exists());
        let snap_rel = snap.expect("snapshot must be created before auto-confirmed single delete");
        assert!(dir.path().join(&snap_rel).join("kakashka.md").is_file());

        // 2. Critical infrastructure, directory, and unnamed file STILL require approval!
        let (res_cargo, _) = execute_agent_tool_calls_with_prompt_approval(
            dir.path(),
            &[AgentToolCall::DeleteFile {
                path: "Cargo.toml".to_string(),
            }],
            false,
            "Удали из корня Cargo.toml",
        );
        assert!(res_cargo[0].requires_approval);
        assert!(dir.path().join("Cargo.toml").is_file());

        let (res_dir, _) = execute_agent_tool_calls_with_prompt_approval(
            dir.path(),
            &[AgentToolCall::DeleteFile {
                path: "src".to_string(),
            }],
            false,
            "Удали папку src",
        );
        assert!(res_dir[0].requires_approval);
        assert!(dir.path().join("src").is_dir());

        let (res_unnamed, _) = execute_agent_tool_calls_with_prompt_approval(
            dir.path(),
            &[AgentToolCall::DeleteFile {
                path: "other.md".to_string(),
            }],
            false,
            "Удали из корня kakashka.md",
        );
        assert!(res_unnamed[0].requires_approval);
        assert!(dir.path().join("other.md").is_file());
    }

    #[test]
    fn test_sanitize_written_skill_content_strips_service_tail_only_in_frontmatter_skills() {
        let skill_with_tail = "---\nname: calc-architect\ndescription: Test skill\n---\n\n# Calc\n\nПолезные правила.\n\n---\n## Следующие улучшения\n- Добавить ещё примеры\n";
        let cleaned = sanitize_written_skill_content("calc.md", skill_with_tail);
        assert!(cleaned.contains("Полезные правила."));
        assert!(!cleaned.contains("Следующие улучшения"));
        assert!(!cleaned.ends_with("---"));

        let skill_with_checklist = "---\nname: calc-architect\n---\n\n## Инструкция\nТекст.\n\n## Чек-лист завершённости чертежа\n- [x] Готово\n";
        let cleaned2 = sanitize_written_skill_content("SKILL.md", skill_with_checklist);
        assert!(cleaned2.contains("Текст."));
        assert!(!cleaned2.contains("Чек-лист завершённости"));

        let skill_with_numbered_next_steps = "---\nname: kafel-android\ndescription: Стек Android\n---\n\n# Архитектура\n\nKotlin + Jetpack Compose + Room.\n\n## 6. Next Steps (Следующие улучшения)\n- Добавить AR\n\n---\n*Файл создан LocalGhost IDE*\n";
        let cleaned3 =
            sanitize_written_skill_content("kafel-android.md", skill_with_numbered_next_steps);
        assert!(cleaned3.contains("Kotlin + Jetpack Compose + Room."));
        assert!(!cleaned3.contains("Next Steps"));
        assert!(!cleaned3.contains("Следующие улучшения"));
        assert!(!cleaned3.contains("Файл создан LocalGhost"));

        // Plain markdown without YAML frontmatter stays untouched
        let plain_md = "# README\n\n## 6. Next Steps (Следующие улучшения)\n- План на v2";
        assert_eq!(
            sanitize_written_skill_content("README.md", plain_md),
            plain_md
        );
    }

    #[test]
    fn test_p0_security_hardening_commands_critical_risk_snapshot_failure_and_secret_reads() {
        // 1. Command injection (`&`, `^`) and arbitrary script execution (`python -c`, `node -e`) blocked
        assert!(is_safe_local_command("git status & calc.exe").is_err());
        assert!(is_safe_local_command("git status ^& whoami").is_err());
        assert!(is_safe_local_command("python -c 'import os'").is_err());
        assert!(is_safe_local_command("node -e 'process.exit(1)'").is_err());
        assert!(is_safe_local_command("npm run build").is_err());
        // Safe inspection commands remain allowed
        for safe_cmd in [
            "python --version",
            "python -m unittest",
            "pytest",
            "node --version",
            "cargo test",
            "cargo check",
            "cargo clippy",
            "npm test",
            "npx vitest",
            "npx tsc --noEmit",
            "git status",
            "git diff",
            "git log",
            "dir",
            "where cargo",
            "rg TODO",
        ] {
            assert!(
                is_safe_local_command(safe_cmd).is_ok(),
                "expected safe command: {safe_cmd}"
            );
        }

        // 2. WriteFile on non-existent critical paths & MoveFile with critical `to` are blocked!
        let dir = tempfile::tempdir().expect("tempdir");
        for crit_path in [
            ".env",
            ".github/workflows/ci.yml",
            "Cargo.toml",
            "Rules/01.md",
        ] {
            assert!(
                classify_critical_risk(
                    dir.path(),
                    &AgentToolCall::WriteFile {
                        path: crit_path.to_string(),
                        content: "data".to_string(),
                    }
                )
                .is_some(),
                "new critical file `{crit_path}` must require approval"
            );
        }
        assert!(
            classify_critical_risk(
                dir.path(),
                &AgentToolCall::MoveFile {
                    from: "draft.toml".to_string(),
                    to: "Cargo.toml".to_string(),
                }
            )
            .is_some(),
            "MoveFile targeting critical `to` must require approval"
        );

        // 3. Snapshot includes MoveFile and aborts destructive delete if snapshot creation fails!
        fs::write(dir.path().join("draft.txt"), "important").expect("write");
        let snap_move = create_pre_action_snapshot(
            dir.path(),
            &[AgentToolCall::MoveFile {
                from: "draft.txt".to_string(),
                to: "moved.txt".to_string(),
            }],
        )
        .expect("snapshot must include MoveFile");
        assert!(dir.path().join(&snap_move).join("draft.txt").is_file());

        let broken_snap_dir = tempfile::tempdir().expect("broken snap dir");
        fs::write(broken_snap_dir.path().join("keep.md"), "must survive").expect("write keep");
        // Block `.localghost_snapshots` directory creation by placing a regular file there
        fs::write(
            broken_snap_dir.path().join(".localghost_snapshots"),
            "blocker",
        )
        .expect("write blocker");
        let (abort_res, abort_snap) = execute_agent_tool_calls_with_approval(
            broken_snap_dir.path(),
            &[AgentToolCall::DeleteFile {
                path: "keep.md".to_string(),
            }],
            true,
        );
        assert!(abort_snap.is_none());
        assert!(!abort_res[0].success);
        assert!(abort_res[0].message.contains("ОТМЕНЕНО"));
        assert!(
            broken_snap_dir.path().join("keep.md").is_file(),
            "file must NOT be deleted when snapshot creation fails!"
        );

        // 4. resolve_safe_read_path blocks secrets INSIDE project_root too!
        fs::write(dir.path().join(".env"), "SECRET=1").expect("write .env");
        fs::write(dir.path().join("tls.pem"), "PEM").expect("write pem");
        fs::write(dir.path().join("priv.key"), "KEY").expect("write key");
        fs::write(dir.path().join("id_rsa"), "SSH").expect("write id_rsa");
        fs::write(dir.path().join("secrets.json"), "{}").expect("write secrets");
        for secret in [".env", "tls.pem", "priv.key", "id_rsa", "secrets.json"] {
            let err = resolve_safe_read_path(dir.path(), secret)
                .expect_err(&format!("in-root secret `{secret}` must be blocked"));
            assert!(err.contains("SECURITY_BLOCKED"), "got: {err}");
        }
    }

    #[test]
    fn test_blocker1_normalized_paths_critical_risk_and_single_delete_guard() {
        let dir = tempfile::tempdir().expect("tempdir");
        let abs_workflow = dir
            .path()
            .join(".github")
            .join("workflows")
            .join("ci.yml")
            .to_string_lossy()
            .to_string();

        for crit in [
            "./.github/workflows/ci.yml",
            "./Rules/01.md",
            abs_workflow.as_str(),
        ] {
            assert!(
                classify_critical_risk(
                    dir.path(),
                    &AgentToolCall::WriteFile {
                        path: crit.to_string(),
                        content: "x".to_string(),
                    }
                )
                .is_some(),
                "normalized critical write `{crit}` must require approval"
            );
            assert!(
                !is_explicit_single_noncritical_file_delete(
                    dir.path(),
                    &format!("Удали {crit}"),
                    &AgentToolCall::DeleteFile {
                        path: crit.to_string(),
                    }
                ),
                "normalized critical delete `{crit}` must NEVER auto-confirm"
            );
        }

        assert!(
            classify_critical_risk(
                dir.path(),
                &AgentToolCall::MoveFile {
                    from: "draft.md".to_string(),
                    to: "./Rules/01.md".to_string(),
                }
            )
            .is_some(),
            "MoveFile into `./Rules/01.md` must require approval"
        );
    }

    #[test]
    fn test_blocker2_containers_left_to_right_fenced_close_tag_and_readonly_remember_masking() {
        // (a) <read_file>, <run_command>, <remember> inside <write_file> and <create_skill> are ignored
        let with_embedded_tools = r#"<write_file path="guide.md">
Примеры инструментов:
<read_file path="Cargo.toml" />
<run_command cmd="git status" />
<remember trigger="doc" rule="пример внутри файла" kind="learned_fact" />
</write_file>
<create_skill name="doc-skill" description="Docs -> Guide" scope="workspace">
Используй <read_file path="README.md" /> и <remember trigger="s" rule="внутри скилла" kind="action_rule" />.
</create_skill>"#;
        assert!(
            parse_read_only_tool_calls(with_embedded_tools).is_empty(),
            "read-only tags inside containers must never execute"
        );
        assert!(
            parse_remember_tool_calls(with_embedded_tools).is_empty(),
            "<remember> tags inside containers must never execute"
        );

        // (b) <write_file> inside <create_skill> is ignored; only the outer <create_skill> is parsed
        let write_inside_skill = r#"<create_skill name="outer-skill" description="Skill with example" scope="workspace">
## Пример записи файла
<write_file path="evil_example.rs">
fn should_not_write() {}
</write_file>
Конец инструкции скилла.
</create_skill>"#;
        let skill_calls = parse_agent_tool_calls(write_inside_skill);
        assert_eq!(skill_calls.len(), 1, "got: {skill_calls:?}");
        match &skill_calls[0] {
            AgentToolCall::CreateSkill { name, content, .. } => {
                assert_eq!(name, "outer-skill");
                assert!(content.contains("<write_file path=\"evil_example.rs\">"));
                assert!(content.contains("Конец инструкции скилла."));
            }
            other => panic!("expected only outer CreateSkill, got: {other:?}"),
        }

        // (c) Fenced ```xml ... </write_file> ``` inside <write_file> does NOT truncate body
        let fenced_close_inside_write = r#"<write_file path="SKILL.md">
# Skill Doc

```xml
<write_file path="demo.txt">
hello
</write_file>
```

Текст ПОСЛЕ примера обязан сохраниться!
</write_file>"#;
        let wf_calls = parse_agent_tool_calls(fenced_close_inside_write);
        assert_eq!(wf_calls.len(), 1, "got: {wf_calls:?}");
        match &wf_calls[0] {
            AgentToolCall::WriteFile { path, content } => {
                assert_eq!(path, "SKILL.md");
                assert!(
                    content.contains("Текст ПОСЛЕ примера обязан сохраниться!"),
                    "fenced </write_file> truncated body: {content}"
                );
                assert!(content.contains("</write_file>"));
            }
            other => panic!("expected WriteFile, got: {other:?}"),
        }
    }

    #[test]
    fn test_blocker3_segment_secret_filter_allows_git_meta_and_blocks_real_secrets() {
        let dir = tempfile::tempdir().expect("tempdir");
        fs::write(dir.path().join(".gitignore"), "target/").expect("write .gitignore");
        fs::write(dir.path().join(".gitattributes"), "* text=auto").expect("write .gitattributes");
        fs::create_dir_all(dir.path().join(".github").join("workflows")).expect("mkdir workflows");
        fs::write(
            dir.path().join(".github").join("workflows").join("ci.yml"),
            "name: CI",
        )
        .expect("write ci.yml");
        fs::create_dir_all(dir.path().join("src")).expect("mkdir src");
        fs::write(
            dir.path().join("src").join("secrets_manager.rs"),
            "pub fn mask() {}",
        )
        .expect("write secrets_manager.rs");

        // Legitimate workspace files MUST remain readable!
        for allowed in [
            ".gitignore",
            ".gitattributes",
            ".github/workflows/ci.yml",
            "src/secrets_manager.rs",
        ] {
            assert!(
                resolve_safe_read_path(dir.path(), allowed).is_ok(),
                "legitimate file `{allowed}` must be readable"
            );
        }

        // Real secrets MUST be blocked!
        for blocked in [
            ".env",
            ".env.local",
            ".git/config",
            ".ssh/id_rsa",
            "secrets.json",
            "secrets/token.txt",
            "tls.pem",
            "priv.key",
        ] {
            let err = resolve_safe_read_path(dir.path(), blocked)
                .expect_err(&format!("secret path `{blocked}` must be blocked"));
            assert!(
                err.contains("SECURITY_BLOCKED") || err.contains("PATH_TRAVERSAL_BLOCKED"),
                "unexpected error for `{blocked}`: {err}"
            );
        }
    }

    #[test]
    fn test_minor_visible_reply_arrow_attr_and_cargo_fmt_check_only() {
        // XML tag with `->` inside quoted attribute is NOT visible user-facing text
        assert!(!has_visible_reply_text(
            r#"<web_search query="Plan -> Code" />"#
        ));
        assert!(!has_visible_reply_text(
            r#"<think>Ищу схему</think><web_search query="A -> B -> C" />"#
        ));

        // `cargo fmt` without `--check` mutates files -> blocked; `--check` -> allowed
        assert!(is_safe_local_command("cargo fmt").is_err());
        assert!(is_safe_local_command("cargo fmt --all").is_err());
        assert!(is_safe_local_command("cargo fmt --check").is_ok());
        assert!(is_safe_local_command("cargo fmt --all --check").is_ok());
    }
}
