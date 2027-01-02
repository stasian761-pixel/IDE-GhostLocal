use std::collections::{BTreeSet, HashSet};
use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

use crate::commands::subagents::ChatHistoryMessage;
use crate::storage::DatabaseManager;

const WORKING_MEMORY_THRESHOLD: usize = 8;

static FILE_PATH_REGEX: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"\b([a-zA-Z0-9_\-./\\]+\.(?:md|rs|ts|tsx|js|jsx|py|json|toml|css|html|sql|yaml|yml))\b",
    )
    .ok()
});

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

/// Removes all `<think>...</think>` reasoning blocks, unclosed `<think>...` tails,
/// and stray leading `... </think>` fragments so internal thoughts never pollute memory.
fn strip_think_blocks(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open_idx) = rest.find("<think>") {
        result.push_str(&rest[..open_idx]);
        let after_open = &rest[open_idx + "<think>".len()..];
        match after_open.find("</think>") {
            Some(close_idx) => rest = &after_open[close_idx + "</think>".len()..],
            None => {
                rest = "";
                break;
            }
        }
    }
    result.push_str(rest);
    if let Some(close_idx) = result.rfind("</think>") {
        return result[close_idx + "</think>".len()..].to_string();
    }
    result
}

fn normalize_inline_whitespace(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn extract_mentioned_files(history: &[ChatHistoryMessage]) -> Vec<String> {
    let Some(file_re) = FILE_PATH_REGEX.as_ref() else {
        return Vec::new();
    };
    let mut mentioned_files = BTreeSet::new();
    for msg in history.iter().rev() {
        let visible = strip_think_blocks(&msg.content);
        for cap in file_re.captures_iter(&visible) {
            let Some(m) = cap.get(1) else {
                continue;
            };
            mentioned_files.insert(m.as_str().to_string());
            if mentioned_files.len() >= 8 {
                return mentioned_files.into_iter().collect();
            }
        }
    }
    mentioned_files.into_iter().collect()
}

fn extract_substantive_user_goals(
    history: &[ChatHistoryMessage],
) -> (Option<String>, Option<String>) {
    let extract_clean = |msg: &ChatHistoryMessage| -> Option<String> {
        if msg.role != "user" {
            return None;
        }
        let cleaned = normalize_inline_whitespace(&strip_think_blocks(&msg.content));
        (cleaned.chars().count() >= 12).then_some(cleaned)
    };

    let first_raw = history.iter().find_map(extract_clean);
    let latest_raw = history.iter().rev().find_map(extract_clean);

    let latest_distinct = match (&first_raw, &latest_raw) {
        (Some(first), Some(latest)) if first.to_lowercase() != latest.to_lowercase() => {
            Some(truncate_clean(latest, 220))
        }
        _ => None,
    };

    (
        first_raw.map(|goal| truncate_clean(&goal, 220)),
        latest_distinct,
    )
}

/// Builds a compact Working Memory anchor from conversation history when it exceeds 8 turns:
/// - Main user goal (plus latest substantive focus when the topic shifted)
/// - Mentioned target files (strictly excluding paths inside `<think>` reasoning blocks)
/// - Rolling summary of older turns (> 8 messages)
pub fn build_working_memory_anchor(history: &[ChatHistoryMessage]) -> Option<String> {
    if history.len() <= WORKING_MEMORY_THRESHOLD {
        return None;
    }

    let (first_goal, latest_focus) = extract_substantive_user_goals(history);
    let mentioned_files = extract_mentioned_files(history);

    let mut lines = vec!["[ПАМЯТЬ ТЕКУЩЕЙ ЗАДАЧИ И ПЛАНА — НЕ ТЕРЯЙ КОНТЕКСТ!]".to_string()];
    if let Some(goal) = first_goal {
        lines.push(format!("- Главная цель диалога: {goal}"));
    }
    if let Some(focus) = latest_focus {
        lines.push(format!("- Актуальный фокус последнего запроса: {focus}"));
    }
    if !mentioned_files.is_empty() {
        let joined = mentioned_files.join(", ");
        lines.push(format!("- Целевые файлы в работе: {joined}"));
    }
    let older_count = history.len() - WORKING_MEMORY_THRESHOLD;
    lines.push(format!(
        "- Ранее в этой сессии было ещё {older_count} сообщений; опирайся на цель и файлы выше."
    ));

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

fn load_project_context_section(project_path: Option<&str>) -> Option<String> {
    let root = project_path?;
    let ctx_file = Path::new(root)
        .join(".agents")
        .join("rules")
        .join("project-context.md");
    let raw = fs::read_to_string(ctx_file).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(format!(
        "Контекст проекта (.agents/rules/project-context.md):\n{}",
        truncate_clean(trimmed, 600)
    ))
}

fn is_few_shot_exemplar_title(title: &str) -> bool {
    let upper = title.trim().to_uppercase();
    upper.starts_with("EXAMPLE:") || upper.starts_with("FEW-SHOT:") || upper.starts_with("ПРИМЕР:")
}

struct LearnedRuleRow<'a> {
    title: &'a str,
    instruction: &'a str,
    priority: &'a str,
}

#[derive(Default)]
struct LearnedRulesAccumulator {
    seen_titles: HashSet<String>,
    rule_lines: Vec<String>,
    few_shot_lines: Vec<String>,
}

fn push_learned_rule_entry(acc: &mut LearnedRulesAccumulator, row: LearnedRuleRow<'_>) {
    let title_trimmed = row.title.trim();
    let instr_trimmed = row.instruction.trim();
    if title_trimmed.is_empty()
        || instr_trimmed.is_empty()
        || !acc.seen_titles.insert(title_trimmed.to_lowercase())
    {
        return;
    }
    if is_few_shot_exemplar_title(title_trimmed) && acc.few_shot_lines.len() < 3 {
        acc.few_shot_lines.push(format!(
            "- {title_trimmed}: {}",
            truncate_clean(instr_trimmed, 260)
        ));
    } else if !is_few_shot_exemplar_title(title_trimmed) && acc.rule_lines.len() < 6 {
        acc.rule_lines.push(format!(
            "- [{}] {title_trimmed}: {}",
            row.priority,
            truncate_clean(instr_trimmed, 160)
        ));
    }
}

/// Loads active project-scoped `learned_rules` strictly from `project.db`.
/// Global cross-chat memory lives in `user_behavioral_memories` and is injected separately.
fn query_project_learned_rules(db: &DatabaseManager) -> (Vec<String>, Vec<String>) {
    let mut acc = LearnedRulesAccumulator::default();
    let Ok(conn) = db.get_project_conn() else {
        return (acc.rule_lines, acc.few_shot_lines);
    };

    const QUERY_SQL: &str = "\
        SELECT \
            CASE WHEN TRIM(COALESCE(title, '')) != '' THEN title ELSE trigger_pattern END, \
            CASE WHEN TRIM(COALESCE(instruction, '')) != '' THEN instruction ELSE rule_text END, \
            COALESCE(NULLIF(TRIM(priority), ''), 'PREFERRED') \
        FROM learned_rules \
        WHERE deleted_at IS NULL AND is_active = 1 AND COALESCE(is_enabled, 1) = 1 \
        ORDER BY CASE COALESCE(priority, 'PREFERRED') WHEN 'STRICT' THEN 0 ELSE 1 END, updated_at DESC \
        LIMIT 10";

    let Ok(mut stmt) = conn.prepare(QUERY_SQL) else {
        return (acc.rule_lines, acc.few_shot_lines);
    };
    let Ok(rows) = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
        ))
    }) else {
        return (acc.rule_lines, acc.few_shot_lines);
    };

    for (title, instruction, priority) in rows.flatten() {
        push_learned_rule_entry(
            &mut acc,
            LearnedRuleRow {
                title: &title,
                instruction: &instruction,
                priority: &priority,
            },
        );
    }

    (acc.rule_lines, acc.few_shot_lines)
}

/// Automatically collects active project `learned_rules`, `.agents/rules/project-context.md`,
/// and Few-Shot behavioral exemplars from SQLite so the agent gets smarter over time.
pub fn collect_adaptive_memory_context(
    db: &DatabaseManager,
    project_path: Option<&str>,
) -> Option<String> {
    let mut sections: Vec<String> = Vec::new();

    if let Some(ctx_section) = load_project_context_section(project_path) {
        sections.push(ctx_section);
    }

    let (rule_lines, few_shot_lines) = query_project_learned_rules(db);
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
    fn test_working_memory_anchor_preserves_goal_files_and_skips_short_history() {
        let mut short_history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Давай расширим skill-creator.md правилами по Rust и Tauri".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "<think>Нужен план</think>\nПлан действий: 1. Прочитать skill-creator.md. Продолжаем?".to_string(),
            },
        ];
        for i in 0..6 {
            short_history.push(ChatHistoryMessage {
                role: if i % 2 == 0 { "user" } else { "assistant" }.to_string(),
                content: format!("Короткая реплика #{i}"),
            });
        }
        assert_eq!(short_history.len(), 8);
        assert!(
            build_working_memory_anchor(&short_history).is_none(),
            "history with <= 8 messages must not trigger anchor"
        );

        let mut long_history = short_history;
        for i in 0..2 {
            long_history.push(ChatHistoryMessage {
                role: if i % 2 == 0 { "user" } else { "assistant" }.to_string(),
                content: format!("Промежуточная реплика диалога #{i}"),
            });
        }
        assert_eq!(long_history.len(), 10);

        let anchor = build_working_memory_anchor(&long_history).expect("anchor must be built");
        assert!(anchor.contains("skill-creator.md"));
        assert!(anchor.contains("Главная цель диалога"));
        assert!(anchor.contains("Ранее в этой сессии было ещё 2 сообщений"));
        assert!(!anchor.contains("Последний ответ/план агента"));
        assert!(!anchor.contains("<think>"));
    }

    #[test]
    fn test_working_memory_anchor_strips_think_files_and_tracks_topic_shift() {
        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Оптимизируй модуль indexer.rs для удаления сиротских чанков".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "<think>Возможно стоит посмотреть secret_internal.rs и legacy_dump.sql</think>\nНачинаю с indexer.rs.".to_string(),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Да".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "<think>Незакрытые рассуждения про unclosed_leak.ts и temp_notes.md".to_string(),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Ок".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "secret_prefix.rs </think> visible_middle.rs <think>unclosed_tail.rs".to_string(),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Ок".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "Жду следующий шаг.".to_string(),
            },
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Теперь перейди к sqlite_vec_loader.rs и убери относительные пути".to_string(),
            },
        ];

        let anchor = build_working_memory_anchor(&history).expect("anchor must trigger at 9 turns");
        assert!(anchor.contains("Главная цель диалога: Оптимизируй модуль indexer.rs"));
        assert!(anchor.contains(
            "Актуальный фокус последнего запроса: Теперь перейди к sqlite_vec_loader.rs"
        ));
        assert!(anchor.contains("indexer.rs"));
        assert!(anchor.contains("visible_middle.rs"));
        assert!(anchor.contains("sqlite_vec_loader.rs"));
        assert!(!anchor.contains("secret_prefix.rs"));
        assert!(!anchor.contains("secret_internal.rs"));
        assert!(!anchor.contains("legacy_dump.sql"));
        assert!(!anchor.contains("unclosed_leak.ts"));
        assert!(!anchor.contains("unclosed_tail.rs"));
        assert!(!anchor.contains("temp_notes.md"));

        // When no topic shift occurred (only one substantive user turn), focus line is omitted
        let mut single_topic = history[..8].to_vec();
        single_topic.push(ChatHistoryMessage {
            role: "user".to_string(),
            content: "Ок".to_string(),
        });
        let single_anchor =
            build_working_memory_anchor(&single_topic).expect("single-topic anchor");
        assert!(single_anchor.contains("Главная цель диалога"));
        assert!(!single_anchor.contains("Актуальный фокус последнего запроса"));
    }

    #[test]
    fn test_collect_adaptive_memory_reads_project_learned_rules_on_fresh_db() {
        let app_dir = tempfile::tempdir().expect("app tempdir");
        let project_dir = tempfile::tempdir().expect("project tempdir");
        let db = DatabaseManager::init(app_dir.path().to_path_buf()).expect("db init");
        db.attach_project(project_dir.path())
            .expect("attach fresh project db");

        // Without custom rules, default Senior Few-Shot exemplars are injected
        let mem_default = collect_adaptive_memory_context(&db, None).expect("default memory");
        assert!(mem_default.contains("Эталонные примеры поведения (Few-Shot"));
        assert!(mem_default.contains("<move_file"));

        // Insert project rules directly into fresh project.db WITHOUT opening rules screen
        let conn = db.get_project_conn().expect("project conn");
        conn.execute(
            "INSERT INTO learned_rules \
             (id, rule_category, rule_text, trigger_pattern, title, instruction, priority, is_active, is_enabled) \
             VALUES ('r1', 'code_style', 'No unwrap', '*.rs', 'Запрет unwrap', 'Никогда не используй .unwrap() в prod-коде', 'STRICT', 1, 1)",
            [],
        )
        .expect("insert active project rule");
        conn.execute(
            "INSERT INTO learned_rules \
             (id, rule_category, rule_text, trigger_pattern, title, instruction, priority, is_active, is_enabled) \
             VALUES ('r2', 'architecture', 'Few shot', '**/*', 'EXAMPLE: Глубокий скилл', 'Всегда добавляй раздел Риски и 3 примера кода', 'STRICT', 1, 1)",
            [],
        )
        .expect("insert example rule");
        conn.execute(
            "INSERT INTO learned_rules \
             (id, rule_category, rule_text, trigger_pattern, title, instruction, priority, is_active, is_enabled) \
             VALUES ('r3', 'code_style', 'Disabled', '**/*', 'Отключённое правило', 'Не должно попадать в промпт', 'STRICT', 1, 0)",
            [],
        )
        .expect("insert disabled rule");
        drop(conn);

        let mem_custom = collect_adaptive_memory_context(&db, None).expect("custom memory");
        assert!(mem_custom.contains("Активные правила Базы знаний:"));
        assert!(mem_custom.contains("[STRICT] Запрет unwrap"));
        assert!(mem_custom.contains("Пользовательские эталоны поведения (Few-Shot)"));
        assert!(mem_custom.contains("Глубокий скилл"));
        assert!(!mem_custom.contains("Отключённое правило"));
    }
}
