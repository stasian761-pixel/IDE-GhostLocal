use git2::{DiffFormat, Repository, Signature};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::LazyLock;
use std::time::Duration;

static CONVENTIONAL_COMMIT_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"^([a-zA-Z0-9_-]+)(?:\(([^)]+)\))?!?:\s*(.+)$").ok());

static COMMIT_HTTP_CLIENT: LazyLock<Option<reqwest::Client>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .ok()
});
use tauri::{AppHandle, Emitter};

use crate::commands::git_staging::resolve_path_buf;

static GENERATION_CANCEL_FLAG: AtomicBool = AtomicBool::new(false);

/// Request payload for generating commit messages via AI.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateCommitRequest {
    pub project_id: Option<String>,
    pub user_context_hint: Option<String>,
    pub max_tokens: Option<usize>,
}

/// Parsed Conventional Commit message components.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParsedConventionalCommit {
    pub commit_type: String,
    pub scope: Option<String>,
    pub subject: String,
    pub body: Option<String>,
    pub raw_message: String,
    pub header_length: usize,
    pub is_header_valid_length: bool,
}

/// Summary of staged git diff.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffSummary {
    pub files_changed: usize,
    pub insertions: usize,
    pub deletions: usize,
    pub truncated_diff: String,
}

// -----------------------------------------------------------------------------
// Core Pure Implementation Functions (Zero AppHandle, easily unit testable)
// -----------------------------------------------------------------------------

/// Truncates diff text to avoid overflowing prompt context window (Rule 13).
pub fn truncate_diff_text(diff_text: &str, max_chars: usize) -> String {
    let Some((byte_limit, _)) = diff_text.char_indices().nth(max_chars) else {
        return diff_text.to_string();
    };
    let slice = &diff_text[..byte_limit];
    if let Some(pos) = slice.rfind('\n') {
        format!("{}\n\n... [дифф усечен]", &slice[..pos])
    } else {
        format!("{}... [дифф усечен]", slice)
    }
}

/// Parses raw message into structured Conventional Commit format (Rule 13).
pub fn parse_conventional_commit(raw_message: &str) -> ParsedConventionalCommit {
    let trimmed = raw_message.trim();
    let mut lines = trimmed.lines();
    let header = lines.next().unwrap_or("").trim();
    let body_lines: Vec<&str> = lines.collect();
    let body_str = body_lines.join("\n").trim().to_string();
    let body = if body_str.is_empty() {
        None
    } else {
        Some(body_str)
    };

    let header_length = header.chars().count();
    let is_header_valid_length = header_length > 0 && header_length <= 72;

    // Matches standard conventional commits: type(scope): subject or type: subject
    if let Some(caps) = CONVENTIONAL_COMMIT_RE
        .as_ref()
        .and_then(|re| re.captures(header))
    {
        let commit_type = caps
            .get(1)
            .map(|m| m.as_str().to_lowercase())
            .unwrap_or_else(|| "chore".to_string());
        let scope = caps.get(2).map(|m| m.as_str().to_string());
        let subject = caps
            .get(3)
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();

        ParsedConventionalCommit {
            commit_type,
            scope,
            subject,
            body,
            raw_message: trimmed.to_string(),
            header_length,
            is_header_valid_length,
        }
    } else {
        ParsedConventionalCommit {
            commit_type: "chore".to_string(),
            scope: None,
            subject: header.to_string(),
            body,
            raw_message: trimmed.to_string(),
            header_length,
            is_header_valid_length,
        }
    }
}

/// Builds prompt for Qwen 2.5 Coder 7B Conventional Commit generator.
pub fn build_commit_prompt(truncated_diff: &str, hint: Option<&str>) -> String {
    let user_hint = match hint {
        Some(h) if !h.trim().is_empty() => {
            format!("\nДополнительный контекст от разработчика: {}\n", h.trim())
        }
        _ => String::new(),
    };

    format!(
        "Ты — Senior Software Engineer. Твоя задача: сформировать сообщение коммита строго по стандарту Conventional Commits на основе предоставленного staged diff.{hint_block}\n\
        Формат:\n\
        <type>(<scope>): <subject>\n\
        \n\
        - <bullet point 1>\n\
        - <bullet point 2>\n\
        \n\
        Правила:\n\
        1. Заголовок первой строки НЕ БОЛЕЕ 72 символов, только нижний регистр типа, повелительное наклонение, без точки в конце.\n\
        2. Разрешенные типы: feat, fix, refactor, docs, test, chore, perf, style, build, ci.\n\
        3. Не придумывай лишнего, описывай только фактические изменения из diff.\n\
        4. Отвечай ТОЛЬКО текстом сообщения коммита без markdown backticks.\n\
        \n\
        Staged Diff:\n\
        ```diff\n\
        {diff}\n\
        ```",
        hint_block = user_hint,
        diff = truncated_diff
    )
}

/// Extracts staged diff from git repository (between HEAD tree and index).
pub fn extract_staged_diff(repo: &Repository) -> Result<DiffSummary, String> {
    let head_tree = repo.head().ok().and_then(|h| h.peel_to_tree().ok());
    let mut diff_opts = git2::DiffOptions::new();
    diff_opts.context_lines(2);

    let diff = repo
        .diff_tree_to_index(head_tree.as_ref(), None, Some(&mut diff_opts))
        .map_err(|e| format!("Ошибка сбора staged diff: {e}"))?;

    let stats = diff
        .stats()
        .map_err(|e| format!("Ошибка расчета статистики diff: {e}"))?;

    if stats.files_changed() == 0 {
        return Err(
            "Нет подготовленных (staged) изменений для создания коммита. Сначала добавьте файлы в индекс [+]".to_string(),
        );
    }

    let mut diff_text = String::new();
    diff.print(DiffFormat::Patch, |_delta, _hunk, line| {
        if let Ok(content) = std::str::from_utf8(line.content()) {
            diff_text.push(line.origin());
            diff_text.push_str(content);
        }
        true
    })
    .map_err(|e| format!("Ошибка форматирования diff: {e}"))?;

    let truncated_diff = truncate_diff_text(&diff_text, 3000);

    Ok(DiffSummary {
        files_changed: stats.files_changed(),
        insertions: stats.insertions(),
        deletions: stats.deletions(),
        truncated_diff,
    })
}

/// Builds the OpenAI-compatible payload for fast Reactive commit message generation.
pub fn build_commit_request_payload(prompt: &str, max_tokens: usize) -> serde_json::Value {
    serde_json::json!({
        "messages": [
            { "role": "system", "content": "You are a concise Conventional Commit generator. Return only the commit message." },
            { "role": "user", "content": prompt }
        ],
        "max_tokens": max_tokens,
        "temperature": 0.1,
        "cache_prompt": true,
        "chat_template_kwargs": {
            "enable_thinking": false
        },
        "stream": false
    })
}

/// Sends inference request to local llama-server sidecar (strictly loopback 127.0.0.1).
pub async fn query_llama_server_commit(
    prompt: &str,
    host: &str,
    port: u16,
    max_tokens: usize,
) -> Result<String, String> {
    let client = COMMIT_HTTP_CLIENT
        .as_ref()
        .ok_or_else(|| "Сбой создания HTTP клиента".to_string())?;

    let url = format!("http://{}:{}/v1/chat/completions", host, port);
    let payload = build_commit_request_payload(prompt, max_tokens);

    let res = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| {
            format!(
                "Локальный сервис llama-server не запущен (http://{host}:{port}). Запустите модель в Hardware Auto-Tuner (SCR-05): {e}"
            )
        })?;

    if !res.status().is_success() {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Ошибка llama-server ({status}): {body}"));
    }

    let json: serde_json::Value = res
        .json()
        .await
        .map_err(|e| format!("Сбой десериализации ответа llama-server: {e}"))?;

    let content = json["choices"][0]["message"]["content"]
        .as_str()
        .or_else(|| json["content"].as_str())
        .ok_or_else(|| "Пустой ответ от llama-server".to_string())?;

    Ok(content.trim().to_string())
}

/// Fallback generator for tests or offline environments when llama-server is not running.
pub fn generate_heuristic_conventional_commit(
    diff: &DiffSummary,
    hint: Option<&str>,
) -> ParsedConventionalCommit {
    let subject = if let Some(h) = hint {
        if !h.trim().is_empty() {
            h.trim().to_string()
        } else {
            format!("update {} files", diff.files_changed)
        }
    } else {
        format!("update {} files", diff.files_changed)
    };

    let header = format!("feat: {}", subject);
    let body = format!(
        "- Modified files count: {}\n- Insertions: +{}, deletions: -{}",
        diff.files_changed, diff.insertions, diff.deletions
    );

    let raw = format!("{}\n\n{}", header, body);
    parse_conventional_commit(&raw)
}

/// Executes git commit or amend on repository.
pub fn execute_git_commit(repo: &Repository, message: &str, amend: bool) -> Result<String, String> {
    let clean_msg = message.trim();
    if clean_msg.is_empty() {
        return Err("Сообщение коммита не может быть пустым".to_string());
    }

    let mut index = repo
        .index()
        .map_err(|e| format!("Ошибка доступа к индексу Git: {e}"))?;
    let tree_oid = index
        .write_tree()
        .map_err(|e| format!("Ошибка записи Git tree: {e}"))?;
    let tree = repo
        .find_tree(tree_oid)
        .map_err(|e| format!("Ошибка поиска Git tree: {e}"))?;

    let sig = match repo.signature() {
        Ok(s) => s,
        Err(_) => Signature::now("LocalGhost Developer", "developer@localghost.internal")
            .map_err(|e| format!("Ошибка создания подписи Git: {e}"))?,
    };

    if amend {
        let head = repo
            .head()
            .map_err(|e| format!("Невозможно выполнить amend: HEAD не найден ({e})"))?;
        let head_commit = head
            .peel_to_commit()
            .map_err(|e| format!("HEAD не указывает на коммит: {e}"))?;

        let new_commit_oid = head_commit
            .amend(
                Some("HEAD"),
                Some(&sig),
                Some(&sig),
                None,
                Some(clean_msg),
                Some(&tree),
            )
            .map_err(|e| format!("Ошибка выполнения git commit --amend: {e}"))?;

        Ok(new_commit_oid.to_string())
    } else {
        let head_commit = repo.head().ok().and_then(|h| h.peel_to_commit().ok());
        let parents: Vec<&git2::Commit> = head_commit.as_ref().map(|c| vec![c]).unwrap_or_default();

        let new_commit_oid = repo
            .commit(Some("HEAD"), &sig, &sig, clean_msg, &tree, &parents)
            .map_err(|e| format!("Ошибка фиксации коммита в Git: {e}"))?;

        Ok(new_commit_oid.to_string())
    }
}

// -----------------------------------------------------------------------------
// Tauri IPC Commands
// -----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_git_generate_commit_message(
    app: AppHandle,
    supervisor: tauri::State<'_, std::sync::Arc<crate::inference::sidecar::LlamaSidecarSupervisor>>,
    project_id: Option<String>,
    hint: Option<String>,
) -> Result<ParsedConventionalCommit, String> {
    GENERATION_CANCEL_FLAG.store(false, Ordering::SeqCst);

    let path = resolve_path_buf(project_id, Some(&app));
    let repo =
        Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;

    let diff_summary = extract_staged_diff(&repo)?;

    if GENERATION_CANCEL_FLAG.load(Ordering::SeqCst) {
        return Err("Генерация сообщения коммита отменена пользователем".to_string());
    }

    let prompt = build_commit_prompt(&diff_summary.truncated_diff, hint.as_deref());
    let (host, port) = supervisor.resolve_live_host_port().await;

    // Query active local llama-server sidecar via LlamaSidecarSupervisor
    match query_llama_server_commit(&prompt, &host, port, 150).await {
        Ok(raw_message) => {
            if GENERATION_CANCEL_FLAG.load(Ordering::SeqCst) {
                return Err("Генерация сообщения коммита отменена пользователем".to_string());
            }
            Ok(parse_conventional_commit(&raw_message))
        }
        Err(sidecar_err) => {
            // If sidecar is offline, provide a graceful fallback so workflow is not interrupted
            let fallback = generate_heuristic_conventional_commit(&diff_summary, hint.as_deref());
            let warning = format!("{sidecar_err}\nИспользован эвристический генератор.");
            let _ = app.emit("git-commit-warning", warning);
            Ok(fallback)
        }
    }
}

#[tauri::command]
pub async fn cmd_git_cancel_commit_generation() -> Result<bool, String> {
    GENERATION_CANCEL_FLAG.store(true, Ordering::SeqCst);
    Ok(true)
}

#[tauri::command]
pub async fn cmd_git_commit(
    app: AppHandle,
    project_id: Option<String>,
    message: String,
    amend: Option<bool>,
) -> Result<String, String> {
    let path = resolve_path_buf(project_id, Some(&app));
    let repo =
        Repository::discover(&path).map_err(|e| format!("Репозиторий Git не найден: {e}"))?;

    execute_git_commit(&repo, &message, amend.unwrap_or(false))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_commit_request_payload_disables_thinking_and_enables_cache() {
        let payload = build_commit_request_payload("diff --git a/x b/x", 150);
        assert_eq!(payload["cache_prompt"], true);
        assert_eq!(payload["chat_template_kwargs"]["enable_thinking"], false);
        assert_eq!(payload["stream"], false);
        assert_eq!(payload["max_tokens"], 150);
    }

    #[test]
    fn test_truncate_diff_text_utf8_cyrillic_over_3000_bytes_never_panics() {
        // 2000 Cyrillic chars = 4000 UTF-8 bytes (> 3000 bytes, <= 3000 chars): must stay intact
        let medium_cyrillic = "Ж".repeat(2000);
        assert!(medium_cyrillic.len() > 3000);
        assert_eq!(truncate_diff_text(&medium_cyrillic, 3000), medium_cyrillic);

        // Single-line 3500 Cyrillic chars = 7000 UTF-8 bytes: must truncate cleanly at 3000 chars
        let long_single_line = "Ф".repeat(3500);
        let truncated_single = truncate_diff_text(&long_single_line, 3000);
        assert!(truncated_single.ends_with("... [дифф усечен]"));
        let prefix = truncated_single
            .strip_suffix("... [дифф усечен]")
            .expect("suffix");
        assert_eq!(prefix.chars().count(), 3000);

        // Multiline Cyrillic diff > 3000 chars: must cut on last newline within 3000 chars
        let line = "+Добавлена проверка безопасности и валидации UTF-8 строк 🚀\n";
        let multiline_diff = line.repeat(80);
        assert!(multiline_diff.len() > 3000);
        assert!(multiline_diff.chars().count() > 3000);
        let truncated_multi = truncate_diff_text(&multiline_diff, 3000);
        assert!(truncated_multi.ends_with("\n\n... [дифф усечен]"));
        let body = truncated_multi
            .strip_suffix("\n\n... [дифф усечен]")
            .expect("multiline suffix");
        assert!(body.chars().count() <= 3000);
        assert!(!body.is_empty());
    }
}
