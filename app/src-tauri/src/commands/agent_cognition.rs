use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use regex::Regex;

use crate::commands::subagents::ChatHistoryMessage;
use crate::storage::DatabaseManager;

/// Converts QWERTY English keyboard layout characters into Russian ЙЦУКЕН.
/// Example: `"Lf"` -> `"Да"`, `"jr"` -> `"ок"`, `"gj[fkb"` -> `"поехали"`.
pub fn decode_en_to_ru_layout(input: &str) -> String {
    const EN: &str = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`QWERTYUIOP{}ASDFGHJKL:\"ZXCVBNM<>~";
    const RU: &str = "йцукенгшщзхъфывапролджэячсмитьбюёЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮЁ";

    let en_chars: Vec<char> = EN.chars().collect();
    let ru_chars: Vec<char> = RU.chars().collect();

    input
        .chars()
        .map(|ch| {
            en_chars
                .iter()
                .position(|&c| c == ch)
                .and_then(|idx| ru_chars.get(idx).copied())
                .unwrap_or(ch)
        })
        .collect()
}

/// Detects accidental English-layout Russian short replies (e.g. `Lf` = `Да`, `jr` = `ок`, `gj[fkb` = `поехали`)
/// so the agent never loses track of the active plan after a keyboard-layout typo.
pub fn recover_layout_typo(
    prompt: &str,
    history: &[ChatHistoryMessage],
) -> (String, Option<String>) {
    let trimmed = prompt.trim();
    if trimmed.is_empty() || trimmed.len() > 28 {
        return (trimmed.to_string(), None);
    }

    // Only apply when there is an ongoing conversation and the input has ASCII letters without Cyrillic
    let has_assistant = history.iter().any(|m| m.role == "assistant");
    let has_cyrillic = trimmed
        .chars()
        .any(|c| ('А'..='я').contains(&c) || c == 'ё' || c == 'Ё');
    let has_ascii_alpha = trimmed.chars().any(|c| c.is_ascii_alphabetic());
    if !has_assistant || has_cyrillic || !has_ascii_alpha {
        return (trimmed.to_string(), None);
    }

    // Keep real English words untouched
    let lower_en = trimmed.to_ascii_lowercase();
    if matches!(
        lower_en.as_str(),
        "ok" | "yes" | "no" | "go" | "hi" | "hello" | "approve" | "proceed" | "done" | "stop"
    ) {
        return (trimmed.to_string(), None);
    }

    let decoded = decode_en_to_ru_layout(trimmed);
    let decoded_lower = decoded.trim().to_lowercase();

    const KNOWN_RU_REPLIES: &[&str] = &[
        "да",
        "да!",
        "ок",
        "ок!",
        "нет",
        "давай",
        "делай",
        "поехали",
        "продолжай",
        "продолжаем",
        "согласен",
        "утверждаю",
        "подтверждаю",
        "создавай",
        "хорошо",
        "ладно",
        "го",
        "приступай",
        "выполняй",
    ];

    if KNOWN_RU_REPLIES.iter().any(|&w| decoded_lower == w) {
        let note = format!(
            "(Примечание: пользователь ввёл «{trimmed}» на английской раскладке, имея в виду «{decoded}»)"
        );
        return (decoded, Some(note));
    }

    (trimmed.to_string(), None)
}

fn truncate_clean(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let head: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{head}…")
    } else {
        head
    }
}

/// Builds a compact Working Memory anchor from conversation history:
/// - Main user goal
/// - Mentioned target files
/// - Latest proposed plan / question from the assistant
/// - Rolling summary of older turns (> 12 messages)
pub fn build_working_memory_anchor(history: &[ChatHistoryMessage]) -> Option<String> {
    if history.is_empty() {
        return None;
    }

    let first_substantive_user = history
        .iter()
        .find(|m| m.role == "user" && m.content.trim().chars().count() >= 12)
        .map(|m| truncate_clean(m.content.trim(), 220));

    let last_assistant = history
        .iter()
        .rev()
        .find(|m| m.role == "assistant" && !m.content.trim().is_empty())
        .map(|m| {
            // Strip <think>...</think> from anchor so only the visible plan/question stays
            let cleaned = Regex::new(r"(?s)<think>.*?</think>")
                .ok()
                .map(|re| re.replace_all(m.content.trim(), "").to_string())
                .unwrap_or_else(|| m.content.trim().to_string());
            truncate_clean(cleaned.trim(), 420)
        });

    let mut mentioned_files = BTreeSet::new();
    if let Ok(file_re) = Regex::new(
        r"\b([a-zA-Z0-9_\-./\\]+\.(?:md|rs|ts|tsx|js|jsx|py|json|toml|css|html|sql|yaml|yml))\b",
    ) {
        for msg in history {
            for cap in file_re.captures_iter(&msg.content) {
                if let Some(m) = cap.get(1) {
                    mentioned_files.insert(m.as_str().to_string());
                    if mentioned_files.len() >= 8 {
                        break;
                    }
                }
            }
        }
    }

    let mut lines = vec!["[ПАМЯТЬ ТЕКУЩЕЙ ЗАДАЧИ И ПЛАНА — НЕ ТЕРЯЙ КОНТЕКСТ!]".to_string()];
    if let Some(goal) = first_substantive_user {
        lines.push(format!("- Главная цель диалога: {goal}"));
    }
    if !mentioned_files.is_empty() {
        let joined = mentioned_files.into_iter().collect::<Vec<_>>().join(", ");
        lines.push(format!("- Целевые файлы в работе: {joined}"));
    }
    if let Some(plan) = last_assistant {
        lines.push(format!("- Последний ответ/план агента: {plan}"));
    }
    if history.len() > 12 {
        let older_count = history.len() - 12;
        lines.push(format!(
            "- Ранее в этой сессии было ещё {older_count} сообщений; опирайся на цель и файлы выше."
        ));
    }

    if lines.len() <= 1 {
        None
    } else {
        Some(lines.join("\n"))
    }
}

const DEFAULT_SENIOR_FEW_SHOT_EXEMPLARS: &str = "\
Эталонные примеры поведения (Few-Shot — следуй этому стилю):\n\
- Пример 1 (Переименование + правка): Пользователь: «Переименуй README.md в Stack.md и расширь раздел вопросов» -> Агент: сразу выводит `<move_file path=\"README.md\" to_path=\"Stack.md\" />` и `<write_file path=\"Stack.md\">[полный глубокий документ 6+ разделов]</write_file>`, затем кратко пишет итог и предлагает 1 конкретный следующий шаг.\n\
- Пример 2 (Детальный скилл/ТЗ): Пользователь: «Создай детальный скилл выбора стека» -> Агент: выбирает осмысленное имя (`stack-architect.md`), НЕ использует имя вызванной команды, раскрывает каждый раздел с конкретными чеклистами, критериями и примерами.";

/// Automatically collects active learned rules, `.agents/rules/project-context.md`,
/// and Few-Shot behavioral exemplars from SQLite so the agent gets smarter over time.
pub fn collect_adaptive_memory_context(
    db: &DatabaseManager,
    project_path: Option<&str>,
) -> Option<String> {
    let mut sections: Vec<String> = Vec::new();

    // 1. Project context rule file (.agents/rules/project-context.md) if present
    if let Some(root) = project_path {
        let ctx_file = Path::new(root)
            .join(".agents")
            .join("rules")
            .join("project-context.md");
        if let Ok(raw) = fs::read_to_string(ctx_file) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                sections.push(format!(
                    "Контекст проекта (.agents/rules/project-context.md):\n{}",
                    truncate_clean(trimmed, 600)
                ));
            }
        }
    }

    // 2. Active learned rules & user-defined Few-Shot exemplars from SQLite (project + global, deduplicated)
    let mut rule_lines = Vec::new();
    let mut few_shot_lines = Vec::new();
    let mut seen_titles = std::collections::HashSet::new();
    let query_sql = "SELECT title, instruction, priority FROM learned_rules \
         WHERE deleted_at IS NULL AND is_active = 1 \
         ORDER BY CASE priority WHEN 'STRICT' THEN 0 ELSE 1 END, updated_at DESC LIMIT 10";

    for conn in [db.get_project_conn(), db.get_global_conn()]
        .into_iter()
        .flatten()
    {
        if let Ok(mut stmt) = conn.prepare(query_sql) {
            let rows = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            });
            if let Ok(iter) = rows {
                for (title, instruction, priority) in iter.flatten() {
                    if !seen_titles.insert(title.to_ascii_lowercase()) {
                        continue;
                    }
                    let upper_title = title.trim().to_uppercase();
                    let is_exemplar = upper_title.starts_with("EXAMPLE:")
                        || upper_title.starts_with("FEW-SHOT:")
                        || upper_title.starts_with("ПРИМЕР:");
                    if is_exemplar {
                        if few_shot_lines.len() < 3 {
                            few_shot_lines
                                .push(format!("- {title}: {}", truncate_clean(&instruction, 260)));
                        }
                    } else if rule_lines.len() < 6 {
                        rule_lines.push(format!(
                            "- [{priority}] {title}: {}",
                            truncate_clean(&instruction, 160)
                        ));
                    }
                }
            }
        }
    }
    if !rule_lines.is_empty() {
        sections.push(format!(
            "Активные правила Базы знаний:\n{}",
            rule_lines.join("\n")
        ));
    }
    if !few_shot_lines.is_empty() {
        sections.push(format!(
            "Пользовательские эталоны поведения (Few-Shot):\n{}",
            few_shot_lines.join("\n")
        ));
    } else {
        sections.push(DEFAULT_SENIOR_FEW_SHOT_EXEMPLARS.to_string());
    }

    Some(format!(
        "[АДАПТИВНАЯ ПАМЯТЬ, ПРАВИЛА И FEW-SHOT ЭТАЛОНЫ]\n{}",
        truncate_clean(&sections.join("\n\n"), 2200)
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_recover_layout_typo_converts_lf_to_da_after_plan() {
        let history = vec![ChatHistoryMessage {
            role: "assistant".to_string(),
            content: "План действий: 1. Открыть skill-creator.md. Продолжаем?".to_string(),
        }];

        let (recovered, note) = recover_layout_typo("Lf", &history);
        assert_eq!(recovered, "Да");
        assert!(note.is_some());

        let (recovered2, _) = recover_layout_typo("gjt[fkb", &history);
        assert_eq!(recovered2, "поехали");

        // Real English words stay untouched
        let (english, eng_note) = recover_layout_typo("ok", &history);
        assert_eq!(english, "ok");
        assert!(eng_note.is_none());
    }

    #[test]
    fn test_working_memory_anchor_preserves_goal_files_and_plan() {
        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Давай расширим skill-creator.md правилами по Rust и Tauri".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "<think>Нужен план</think>\nПлан действий: 1. Прочитать skill-creator.md. Продолжаем?".to_string(),
            },
        ];

        let anchor = build_working_memory_anchor(&history).expect("anchor must be built");
        assert!(anchor.contains("skill-creator.md"));
        assert!(anchor.contains("Главная цель диалога"));
        assert!(!anchor.contains("<think>"));
    }

    #[test]
    fn test_collect_adaptive_memory_injects_default_and_custom_few_shot_exemplars() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("db init");

        // Without custom rules, default Senior Few-Shot exemplars are injected
        let mem_default = collect_adaptive_memory_context(&db, None).expect("default memory");
        assert!(mem_default.contains("Эталонные примеры поведения (Few-Shot"));
        assert!(mem_default.contains("<move_file"));

        // With custom EXAMPLE: rule in SQLite, user-defined Few-Shot replaces default
        if let Ok(conn) = db.get_global_conn() {
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS learned_rules (\
                    id TEXT PRIMARY KEY, \
                    title TEXT NOT NULL, \
                    instruction TEXT NOT NULL, \
                    priority TEXT NOT NULL, \
                    is_active INTEGER NOT NULL DEFAULT 1, \
                    created_at TEXT NOT NULL, \
                    updated_at TEXT NOT NULL, \
                    deleted_at TEXT\
                );",
            )
            .expect("create learned_rules table");
            conn.execute(
                "INSERT INTO learned_rules (id, title, instruction, priority, is_active, created_at, updated_at) \
                 VALUES ('r1', 'EXAMPLE: Глубокий скилл', 'Всегда добавляй раздел Риски и 3 примера кода', 'STRICT', 1, datetime('now'), datetime('now'))",
                [],
            )
            .expect("insert example");
        }
        let mem_custom = collect_adaptive_memory_context(&db, None).expect("custom memory");
        assert!(mem_custom.contains("Пользовательские эталоны поведения (Few-Shot)"));
        assert!(mem_custom.contains("Глубокий скилл"));
    }
}
