use std::collections::BTreeSet;
use std::sync::Arc;

use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::storage::DatabaseManager;

const MAX_ACTION_RULES: usize = 6;
const MAX_POSITIVE_EXPERIENCES: usize = 3;
const MAX_EXAMPLE_RESPONSE_CHARS: usize = 360;
const MAX_MEMORY_BLOCK_CHARS: usize = 1500;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UserBehavioralMemoryDto {
    pub id: String,
    pub kind: String,
    pub trigger_context: String,
    pub behavior_rule: String,
    pub example_response: Option<String>,
    pub keywords: Vec<String>,
    pub confidence_score: f64,
    pub used_count: i64,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveUserMemoryInput {
    pub kind: String,
    pub trigger_context: String,
    pub behavior_rule: String,
    pub example_response: Option<String>,
    pub keywords: Option<Vec<String>>,
}

/// Truncates a string cleanly on UTF-8 character boundaries.
fn truncate_chars(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let head: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{head}…")
    } else {
        head
    }
}

/// Removes `<think>...</think>` reasoning blocks (including unclosed ones) and truncates cleanly.
pub fn strip_think_tags_and_truncate(text: &str, max_chars: usize) -> String {
    let cleaned = if let Some(close_idx) = text.rfind("</think>") {
        text[close_idx + "</think>".len()..].trim()
    } else if let Some(open_idx) = text.find("<think>") {
        text[..open_idx].trim()
    } else {
        text.trim()
    };
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate_chars(&collapsed, max_chars)
}

/// Extracts normalized lowercase keywords (>= 3 chars, deduplicated) for relevance scoring.
fn extract_keywords(text: &str) -> Vec<String> {
    const STOP_WORDS: &[&str] = &[
        "это",
        "как",
        "что",
        "для",
        "при",
        "или",
        "если",
        "когда",
        "меня",
        "тебя",
        "значит",
        "надо",
        "просто",
        "понял",
        "кивни",
        "действие",
        "запомни",
        "будущее",
        "всегда",
        "делай",
        "отвечай",
        "такая",
        "такое",
        "говоришь",
        "говорю",
    ];
    let mut set = BTreeSet::new();
    for raw in text.split(|c: char| !c.is_alphanumeric() && c != '-') {
        let word = raw.trim_matches('-').to_lowercase();
        if word.chars().count() < 3 {
            continue;
        }
        if STOP_WORDS.contains(&word.as_str()) {
            continue;
        }
        set.insert(word);
        if set.len() >= 16 {
            break;
        }
    }
    set.into_iter().collect()
}

/// Simple stem prefix (first 5 chars for longer words) so Russian inflections match
/// (e.g. "погода" <-> "погоду", "новосибирск" <-> "новосибирске").
fn word_stem(word: &str) -> String {
    let char_count = word.chars().count();
    let take_len = if char_count >= 7 {
        5
    } else if char_count >= 5 {
        4
    } else {
        char_count
    };
    word.chars().take(take_len).collect()
}

/// Checks if a lowercase phrase contains a target token on word boundaries.
fn contains_phrase_bounded(lower: &str, phrase: &str) -> bool {
    let mut search_from = 0;
    while let Some(rel_idx) = lower[search_from..].find(phrase) {
        let start = search_from + rel_idx;
        let end = start + phrase.len();
        let left_ok = lower[..start]
            .chars()
            .next_back()
            .is_none_or(|c| !c.is_alphanumeric());
        let right_ok = lower[end..]
            .chars()
            .next()
            .is_none_or(|c| !c.is_alphanumeric());
        if left_ok && right_ok {
            return true;
        }
        search_from = end;
    }
    false
}

/// Detects explicit positive user feedback ("Красавчик!", "Отлично!", "То что надо", etc.)
/// while rejecting negated or negative statements.
pub fn detect_positive_feedback(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }

    const NEGATIVE_MARKERS: &[&str] = &[
        "не отлично",
        "не супер",
        "не идеально",
        "не молодец",
        "не красавчик",
        "не то что надо",
        "плохо",
        "ужасно",
        "отстой",
        "неправильно",
        "не так",
        "не то",
    ];
    if NEGATIVE_MARKERS
        .iter()
        .any(|m| contains_phrase_bounded(&lower, m))
    {
        return false;
    }

    const POSITIVE_MARKERS: &[&str] = &[
        "красавчик",
        "отлично",
        "супер",
        "то что надо",
        "именно так",
        "молодец",
        "идеально",
        "вот так и делай",
        "четко",
        "чётко",
        "браво",
    ];
    POSITIVE_MARKERS
        .iter()
        .any(|m| contains_phrase_bounded(&lower, m))
}

/// Removes trailing confirmation filler like "Если понял кивни!", "понял?", "ок?".
fn strip_trailing_confirmation(text: &str) -> String {
    let mut out = text.trim().to_string();
    let patterns = [
        r"(?i)[\s,.!?]*если\s+понял[а-яё,\s-]*кивни[!?.]*\s*$",
        r"(?i)[\s,.!?]*(?:ты\s+)?понял[а]?\s*[?!.]*\s*$",
        r"(?i)[\s,.!?]*договорились\s*[?!.]*\s*$",
    ];
    for pat in patterns {
        if let Ok(re) = Regex::new(pat) {
            out = re.replace(&out, "").trim().to_string();
        }
    }
    out.trim_end_matches(['.', ',', ';', ':', ' ']).to_string()
}

/// Extracts the clean rule body after an explicit memory trigger phrase.
fn clean_memory_rule_text(prompt: &str) -> String {
    let trimmed = prompt.trim();
    let lower = trimmed.to_lowercase();

    // If the prompt contains "запомни", slice starting from the meaningful instruction after it.
    let raw_rule = if let Some(idx) = lower.find("запомни") {
        let after_char_count = lower[..idx].chars().count();
        let tail: String = trimmed.chars().skip(after_char_count).collect();
        let stripped = Regex::new(
            r"(?i)^запомни(?:\s+(?:это|эту|на\s+будущее|пожалуйста|просто|действие|правило|инструкцию))*[\s,:;-]*",
        )
        .ok()
        .map(|re| re.replace(&tail, "").trim().to_string())
        .unwrap_or(tail);
        if stripped.chars().count() >= 6 {
            stripped
        } else {
            trimmed.to_string()
        }
    } else {
        trimmed.to_string()
    };

    let without_filler = strip_trailing_confirmation(&raw_rule);
    // Normalize "- это значит" -> "—" for concise readable rules
    let normalized = Regex::new(r"(?i)\s*[-—]\s*это\s+значит\s*,?\s*")
        .ok()
        .map(|re| re.replace_all(&without_filler, " — ").to_string())
        .unwrap_or(without_filler);
    // Normalize "г.Новосибирск" -> "г. Новосибирск"
    let normalized = Regex::new(r"(?i)\bг\.([А-ЯЁA-Z])")
        .ok()
        .map(|re| re.replace_all(&normalized, "г. $1").to_string())
        .unwrap_or(normalized);

    truncate_chars(normalized.trim(), 300)
}

/// Infers a compact trigger context string from the user's instruction.
fn infer_trigger_context(lower: &str, cleaned_rule: &str) -> String {
    let has_weather = lower.contains("погод") || lower.contains("прогноз");
    let has_date = lower.contains("текущую дату")
        || lower.contains("текущая дата")
        || lower.contains("календар")
        || lower.contains("сегодняшнюю дату");
    if has_weather && has_date {
        return "погода текущая дата".to_string();
    }
    if has_weather {
        return "погода".to_string();
    }
    if has_date {
        return "текущая дата".to_string();
    }
    if lower.contains("ссылок не надо") || lower.contains("без ссылок") {
        return "формат ответа без ссылок".to_string();
    }
    if lower.contains("мой город") {
        return "город пользователя".to_string();
    }

    let kws = extract_keywords(cleaned_rule);
    if kws.is_empty() {
        "общее правило".to_string()
    } else {
        kws.into_iter().take(4).collect::<Vec<_>>().join(" ")
    }
}

/// Detects natural-language memory instructions anywhere in the prompt (not only at the start!)
/// and returns `(trigger_context, cleaned_rule)`.
pub fn extract_memory_instruction(prompt: &str) -> Option<(String, String)> {
    let trimmed = prompt.trim();
    if trimmed.chars().count() < 10 {
        return None;
    }
    let lower = trimmed.to_lowercase();

    // Ignore pure meta-questions asking what was remembered
    if lower.contains("что ты запомнил")
        || lower.contains("ты запомнил?")
        || lower.contains("ты запомнил ")
    {
        return None;
    }

    const INSTRUCTION_MARKERS: &[&str] = &[
        "запомни",
        "на будущее",
        "всегда делай",
        "всегда отвечай",
        "ссылок не надо",
        "без ссылок",
        "не давай ссылки",
        "не присылай ссылки",
        "мой город",
    ];

    if !INSTRUCTION_MARKERS
        .iter()
        .any(|m| contains_phrase_bounded(&lower, m))
    {
        return None;
    }

    let cleaned_rule = clean_memory_rule_text(trimmed);
    if cleaned_rule.chars().count() < 6 {
        return None;
    }

    let trigger = infer_trigger_context(&lower, &cleaned_rule);
    Some((trigger, cleaned_rule))
}

fn row_to_memory_dto(row: &rusqlite::Row<'_>) -> rusqlite::Result<UserBehavioralMemoryDto> {
    let keywords_raw: String = row.get(5)?;
    let keywords: Vec<String> = serde_json::from_str(&keywords_raw).unwrap_or_default();
    let is_active_int: i64 = row.get(8)?;
    Ok(UserBehavioralMemoryDto {
        id: row.get(0)?,
        kind: row.get(1)?,
        trigger_context: row.get(2)?,
        behavior_rule: row.get(3)?,
        example_response: row.get(4)?,
        keywords,
        confidence_score: row.get(6)?,
        used_count: row.get(7)?,
        is_active: is_active_int != 0,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

/// Lists all active (non-deleted) global behavioral memories ordered by recency.
pub fn list_active_user_memories(
    db: &DatabaseManager,
) -> Result<Vec<UserBehavioralMemoryDto>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, kind, trigger_context, behavior_rule, example_response,
                    keywords_json, confidence_score, used_count, is_active, created_at, updated_at
             FROM user_behavioral_memories
             WHERE is_active = 1 AND deleted_at IS NULL
             ORDER BY updated_at DESC, confidence_score DESC
             LIMIT 100",
        )
        .map_err(|e| format!("Failed to prepare user_behavioral_memories query: {e}"))?;

    let rows = stmt
        .query_map([], row_to_memory_dto)
        .map_err(|e| format!("Failed to query user_behavioral_memories: {e}"))?;

    let mut items = Vec::new();
    for item in rows {
        items.push(item.map_err(|e| format!("Failed to decode memory row: {e}"))?);
    }
    Ok(items)
}

/// Saves a memory entry into `app_state.db` with Unicode-safe case-insensitive deduplication.
/// If an active entry with the same `kind` and `behavior_rule` already exists, boosts its
/// `confidence_score` and refreshes `updated_at` instead of creating a duplicate.
pub fn save_user_memory_entry(
    db: &DatabaseManager,
    input: SaveUserMemoryInput,
) -> Result<UserBehavioralMemoryDto, String> {
    let kind = if input.kind.trim().is_empty() {
        "action_rule".to_string()
    } else {
        input.kind.trim().to_string()
    };
    let behavior_rule = input.behavior_rule.trim().to_string();
    if behavior_rule.is_empty() {
        return Err("behavior_rule must not be empty".to_string());
    }
    let trigger_context = input.trigger_context.trim().to_string();
    let example_response = input
        .example_response
        .as_deref()
        .map(|s| strip_think_tags_and_truncate(s, MAX_EXAMPLE_RESPONSE_CHARS))
        .filter(|s| !s.is_empty());

    let keywords = match input.keywords {
        Some(kws) if !kws.is_empty() => kws,
        _ => extract_keywords(&format!("{trigger_context} {behavior_rule}")),
    };
    let keywords_json = serde_json::to_string(&keywords).unwrap_or_else(|_| "[]".to_string());

    let existing = list_active_user_memories(db)?;
    let normalized_rule_lower = behavior_rule.to_lowercase();
    let conn = db.get_global_conn()?;

    if let Some(dup) = existing
        .into_iter()
        .find(|m| m.kind == kind && m.behavior_rule.trim().to_lowercase() == normalized_rule_lower)
    {
        let new_confidence = (dup.confidence_score + 0.25).min(5.0);
        conn.execute(
            "UPDATE user_behavioral_memories
             SET confidence_score = ?1,
                 example_response = COALESCE(?2, example_response),
                 keywords_json = ?3,
                 updated_at = datetime('now')
             WHERE id = ?4",
            params![new_confidence, example_response, keywords_json, dup.id],
        )
        .map_err(|e| format!("Failed to update duplicate user memory: {e}"))?;

        return fetch_memory_by_id(&conn, &dup.id);
    }

    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO user_behavioral_memories
            (id, kind, trigger_context, behavior_rule, example_response, keywords_json, confidence_score, used_count, is_active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1.0, 0, 1)",
        params![
            id,
            kind,
            trigger_context,
            behavior_rule,
            example_response,
            keywords_json
        ],
    )
    .map_err(|e| format!("Failed to insert user memory: {e}"))?;

    fetch_memory_by_id(&conn, &id)
}

fn fetch_memory_by_id(
    conn: &rusqlite::Connection,
    id: &str,
) -> Result<UserBehavioralMemoryDto, String> {
    conn.query_row(
        "SELECT id, kind, trigger_context, behavior_rule, example_response,
                keywords_json, confidence_score, used_count, is_active, created_at, updated_at
         FROM user_behavioral_memories
         WHERE id = ?1",
        params![id],
        row_to_memory_dto,
    )
    .map_err(|e| format!("Failed to fetch user memory {id}: {e}"))
}

/// Captures a successful `(user_prompt, assistant_reply)` pair into global memory
/// as a `positive_experience` entry (trimming `<think>` tags and capping length to 360 chars).
pub fn save_positive_experience(
    db: &DatabaseManager,
    user_prompt: &str,
    assistant_reply: &str,
) -> Result<UserBehavioralMemoryDto, String> {
    let clean_prompt = truncate_chars(user_prompt.trim(), 160);
    let clean_reply = strip_think_tags_and_truncate(assistant_reply, MAX_EXAMPLE_RESPONSE_CHARS);
    if clean_reply.is_empty() {
        return Err("Assistant reply is empty after stripping think tags".to_string());
    }
    let trigger_context = truncate_chars(user_prompt.trim(), 100);
    let behavior_rule = format!("Удачный ответ на запрос: {clean_prompt}");

    save_user_memory_entry(
        db,
        SaveUserMemoryInput {
            kind: "positive_experience".to_string(),
            trigger_context,
            behavior_rule,
            example_response: Some(clean_reply),
            keywords: None,
        },
    )
}

/// Soft-deletes a global behavioral memory entry (Regulation 03).
pub fn soft_delete_user_memory(db: &DatabaseManager, id: &str) -> Result<bool, String> {
    let conn = db.get_global_conn()?;
    let affected = conn
        .execute(
            "UPDATE user_behavioral_memories
             SET deleted_at = datetime('now'), is_active = 0, updated_at = datetime('now')
             WHERE id = ?1 AND deleted_at IS NULL",
            params![id],
        )
        .map_err(|e| format!("Failed to soft-delete user memory: {e}"))?;
    Ok(affected > 0)
}

/// Computes relevance score of a memory entry against the current user prompt.
fn score_memory_relevance(
    memory: &UserBehavioralMemoryDto,
    prompt_stems: &BTreeSet<String>,
    recency_rank: usize,
) -> f64 {
    let mem_keywords = if memory.keywords.is_empty() {
        extract_keywords(&format!(
            "{} {}",
            memory.trigger_context, memory.behavior_rule
        ))
    } else {
        memory.keywords.clone()
    };

    let mut overlap = 0usize;
    for kw in &mem_keywords {
        let stem = word_stem(kw);
        if prompt_stems.contains(&stem) {
            overlap += 1;
        }
    }

    let recency_bonus = 1.0 / ((recency_rank as f64) + 1.0);
    (overlap as f64) * 3.0 + memory.confidence_score + recency_bonus
}

/// Retrieves the most relevant active global memories across all chats and projects.
/// Returns up to 6 `action_rule` entries + up to 3 `positive_experience` entries.
pub fn retrieve_relevant_global_memories(
    db: &DatabaseManager,
    current_prompt: &str,
) -> Vec<UserBehavioralMemoryDto> {
    let all = match list_active_user_memories(db) {
        Ok(items) => items,
        Err(_) => return Vec::new(),
    };
    if all.is_empty() {
        return Vec::new();
    }

    let prompt_stems: BTreeSet<String> = extract_keywords(current_prompt)
        .into_iter()
        .map(|w| word_stem(&w))
        .collect();

    let mut rules: Vec<(f64, UserBehavioralMemoryDto)> = Vec::new();
    let mut experiences: Vec<(f64, UserBehavioralMemoryDto)> = Vec::new();

    for (idx, item) in all.into_iter().enumerate() {
        let score = score_memory_relevance(&item, &prompt_stems, idx);
        if item.kind == "positive_experience" {
            experiences.push((score, item));
        } else {
            rules.push((score, item));
        }
    }

    rules.sort_by(|a, b| b.0.total_cmp(&a.0));
    experiences.sort_by(|a, b| b.0.total_cmp(&a.0));

    let mut selected = Vec::with_capacity(MAX_ACTION_RULES + MAX_POSITIVE_EXPERIENCES);
    selected.extend(rules.into_iter().take(MAX_ACTION_RULES).map(|(_, m)| m));
    selected.extend(
        experiences
            .into_iter()
            .take(MAX_POSITIVE_EXPERIENCES)
            .map(|(_, m)| m),
    );
    selected
}

/// Formats selected global memories into a compact system-prompt block (~400 tokens max).
pub fn format_global_memory_block(memories: &[UserBehavioralMemoryDto]) -> String {
    if memories.is_empty() {
        return String::new();
    }

    let rules: Vec<&UserBehavioralMemoryDto> = memories
        .iter()
        .filter(|m| m.kind != "positive_experience")
        .take(MAX_ACTION_RULES)
        .collect();
    let experiences: Vec<&UserBehavioralMemoryDto> = memories
        .iter()
        .filter(|m| m.kind == "positive_experience")
        .take(MAX_POSITIVE_EXPERIENCES)
        .collect();

    let mut out = String::new();
    if !rules.is_empty() {
        out.push_str("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]\n");
        for rule in rules {
            let line = if rule.trigger_context.trim().is_empty() {
                format!("- {}\n", truncate_chars(&rule.behavior_rule, 180))
            } else {
                format!(
                    "- [{}]: {}\n",
                    truncate_chars(&rule.trigger_context, 48),
                    truncate_chars(&rule.behavior_rule, 160)
                )
            };
            if out.chars().count() + line.chars().count() > MAX_MEMORY_BLOCK_CHARS {
                break;
            }
            out.push_str(&line);
        }
    }

    if !experiences.is_empty() {
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str("[УДАЧНЫЙ ОПЫТ (ЭТАЛОНЫ ПОВЕДЕНИЯ, КОТОРЫЕ ПОНРАВИЛИСЬ ПОЛЬЗОВАТЕЛЮ)]\n");
        for exp in experiences {
            let example = exp
                .example_response
                .as_deref()
                .map(|s| truncate_chars(s, 140))
                .unwrap_or_default();
            let line = if example.is_empty() {
                format!("- {}\n", truncate_chars(&exp.behavior_rule, 140))
            } else {
                format!(
                    "- {} -> Эталон: «{}»\n",
                    truncate_chars(&exp.trigger_context, 60),
                    example
                )
            };
            if out.chars().count() + line.chars().count() > MAX_MEMORY_BLOCK_CHARS {
                break;
            }
            out.push_str(&line);
        }
    }

    out.trim_end().to_string()
}

/// Extracts a city name mentioned in a behavioral rule (e.g. "г. Новосибирск", "в Новосибирске").
/// Strictly requires an uppercase Cyrillic initial letter for the city name so lowercase nouns
/// like "в формате" or "в таблице" are never misidentified as cities.
fn extract_city_from_rule(rule_text: &str) -> Option<String> {
    let patterns = [
        r"\b[Гг]\.\s*([А-ЯЁ][а-яё-]{2,28})",
        r"\b[Гг]ород[еа]?\s+([А-ЯЁ][а-яё-]{2,28})",
        r"\b[Вв]\s+([А-ЯЁ][а-яё-]{3,28})",
    ];
    for pat in patterns {
        if let Ok(re) = Regex::new(pat) {
            if let Some(caps) = re.captures(rule_text) {
                if let Some(m) = caps.get(1) {
                    let candidate = m.as_str().trim_matches(['.', ',', '!', '?']);
                    if candidate.chars().count() >= 3 {
                        return Some(candidate.to_string());
                    }
                }
            }
        }
    }
    None
}

/// Checks whether a web query overlaps topically with a saved memory rule.
fn query_matches_memory_topic(
    query_stems: &BTreeSet<String>,
    mem: &UserBehavioralMemoryDto,
) -> bool {
    let mem_words = extract_keywords(&format!("{} {}", mem.trigger_context, mem.behavior_rule));
    mem_words
        .iter()
        .any(|w| query_stems.contains(&word_stem(w)))
}

/// Enriches a web search query using saved global behavioral memories:
/// - Appends city from a matching rule (e.g. "погода" -> "погода Новосибирск ...") if not already present.
/// - Appends today's local date (`DD.MM.YYYY`) if a matching rule mentions "текущую дату" or "календарь".
pub fn enrich_web_query_with_memories(
    raw_query: &str,
    memories: &[UserBehavioralMemoryDto],
) -> String {
    let trimmed = raw_query.trim();
    if trimmed.is_empty() || memories.is_empty() {
        return trimmed.to_string();
    }

    let query_stems: BTreeSet<String> = extract_keywords(trimmed)
        .into_iter()
        .map(|w| word_stem(&w))
        .collect();
    let lower_query = trimmed.to_lowercase();
    let mut enriched = trimmed.to_string();
    let mut need_today_date = false;

    for mem in memories {
        if mem.kind == "positive_experience" {
            continue;
        }
        if !query_matches_memory_topic(&query_stems, mem) {
            continue;
        }

        if let Some(city) = extract_city_from_rule(&mem.behavior_rule) {
            let city_stem = word_stem(&city.to_lowercase());
            if !lower_query.contains(&city_stem) && !enriched.to_lowercase().contains(&city_stem) {
                enriched.push(' ');
                enriched.push_str(&city);
            }
        }

        let rule_lower = mem.behavior_rule.to_lowercase();
        if rule_lower.contains("текущую дату")
            || rule_lower.contains("текущая дата")
            || rule_lower.contains("календар")
        {
            need_today_date = true;
        }
    }

    if need_today_date {
        let today = chrono::Local::now().format("%d.%m.%Y").to_string();
        if !enriched.contains(&today) {
            enriched.push(' ');
            enriched.push_str(&today);
        }
    }

    enriched
}

#[tauri::command]
pub fn cmd_user_memory_list(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
) -> Result<Vec<UserBehavioralMemoryDto>, String> {
    list_active_user_memories(&db_manager)
}

#[tauri::command]
pub fn cmd_user_memory_save(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    input: SaveUserMemoryInput,
) -> Result<UserBehavioralMemoryDto, String> {
    save_user_memory_entry(&db_manager, input)
}

#[tauri::command]
pub fn cmd_user_memory_delete(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    id: String,
) -> Result<bool, String> {
    soft_delete_user_memory(&db_manager, &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_test_db() -> (tempfile::TempDir, DatabaseManager) {
        let dir = tempfile::tempdir().expect("create tempdir");
        let db = DatabaseManager::init(dir.path().to_path_buf()).expect("init DatabaseManager");
        (dir, db)
    }

    #[test]
    fn extract_memory_instruction_captures_weather_city_rule_from_mid_sentence() {
        let prompt = "Красавчик! Запомни это действие, когда спрашиваю про погоду - это значит укажи погоду на текущую дату в г.Новосибирск. Если понял кивни!";
        let extracted = extract_memory_instruction(prompt).expect("should extract memory rule");
        assert!(extracted.0.contains("погода"), "trigger: {}", extracted.0);
        assert!(
            extracted.1.contains("Новосибирск"),
            "rule should contain city: {}",
            extracted.1
        );
        assert!(
            !extracted.1.to_lowercase().contains("кивни"),
            "rule should strip trailing filler: {}",
            extracted.1
        );
    }

    #[test]
    fn extract_memory_instruction_captures_no_links_and_calendar_format() {
        let prompt = "Ссылок не надо, если я говорю на текущую дату это значит, ты проверяешь календарь и говоришь: дата такая-то погода такая-то понял?";
        let extracted = extract_memory_instruction(prompt).expect("should extract format rule");
        assert!(
            extracted.0.contains("погода") && extracted.0.contains("дата"),
            "trigger: {}",
            extracted.0
        );
        assert!(
            extracted.1.contains("Ссылок не надо"),
            "rule should preserve no-links requirement: {}",
            extracted.1
        );
        assert!(
            !extracted.1.to_lowercase().ends_with("понял?"),
            "rule should strip trailing confirmation: {}",
            extracted.1
        );
    }

    #[test]
    fn detect_positive_feedback_handles_praise_and_rejects_negation() {
        assert!(detect_positive_feedback("Красавчик! Именно так!"));
        assert!(detect_positive_feedback("Отлично, то что надо"));
        assert!(detect_positive_feedback("Чётко сработано"));
        assert!(!detect_positive_feedback("Не отлично, переделай"));
        assert!(!detect_positive_feedback("Плохо получилось"));
        assert!(!detect_positive_feedback("Какая погода сегодня?"));
    }

    #[test]
    fn save_deduplicates_and_retrieves_across_chats() {
        let (_dir, db) = create_test_db();

        let first = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "Когда спрашиваю про погоду — укажи погоду в г. Новосибирск"
                    .to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save first");

        // Same rule in different case should deduplicate and bump confidence_score
        let second = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "когда спрашиваю про погоду — укажи погоду в г. новосибирск"
                    .to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save duplicate");

        assert_eq!(first.id, second.id);
        assert!(second.confidence_score > first.confidence_score);

        // Save positive experience with <think> block
        let exp = save_positive_experience(
            &db,
            "Погода сегодня?",
            "<think>Проверю дату и город.</think> 26.12.2026, Новосибирск: -12°C, ясно.",
        )
        .expect("save positive experience");
        assert_eq!(exp.kind, "positive_experience");
        assert!(!exp
            .example_response
            .as_deref()
            .unwrap_or_default()
            .contains("<think>"));

        // Retrieve in a brand new chat session
        let relevant = retrieve_relevant_global_memories(&db, "Подскажи погоду на сегодня");
        assert_eq!(relevant.len(), 2);

        let block = format_global_memory_block(&relevant);
        assert!(
            block.contains("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]")
        );
        assert!(
            block.contains("[УДАЧНЫЙ ОПЫТ (ЭТАЛОНЫ ПОВЕДЕНИЯ, КОТОРЫЕ ПОНРАВИЛИСЬ ПОЛЬЗОВАТЕЛЮ)]")
        );
        assert!(block.contains("Новосибирск"));

        // Soft delete removes it from active retrieval
        let deleted = soft_delete_user_memory(&db, &first.id).expect("soft delete");
        assert!(deleted);
        let remaining = list_active_user_memories(&db).expect("list active");
        assert_eq!(remaining.len(), 1);
    }

    #[test]
    fn enrich_web_query_with_memories_appends_city_and_date() {
        let memories = vec![UserBehavioralMemoryDto {
            id: "m1".to_string(),
            kind: "action_rule".to_string(),
            trigger_context: "погода текущая дата".to_string(),
            behavior_rule:
                "Когда спрашиваю про погоду — укажи погоду на текущую дату в г. Новосибирск"
                    .to_string(),
            example_response: None,
            keywords: vec!["погода".to_string(), "новосибирск".to_string()],
            confidence_score: 1.0,
            used_count: 0,
            is_active: true,
            created_at: String::new(),
            updated_at: String::new(),
        }];

        let enriched = enrich_web_query_with_memories("погода", &memories);
        assert!(
            enriched.contains("Новосибирск"),
            "expected city in enriched query: {enriched}"
        );
        let today = chrono::Local::now().format("%d.%m.%Y").to_string();
        assert!(
            enriched.contains(&today),
            "expected date {today} in enriched query: {enriched}"
        );
    }

    #[test]
    fn enrich_web_query_does_not_treat_lowercase_nouns_as_city() {
        let memories = vec![UserBehavioralMemoryDto {
            id: "m2".to_string(),
            kind: "action_rule".to_string(),
            trigger_context: "погода".to_string(),
            behavior_rule: "Когда спрашиваю про погоду — пиши кратко в формате дата-температура"
                .to_string(),
            example_response: None,
            keywords: vec!["погода".to_string(), "формате".to_string()],
            confidence_score: 1.0,
            used_count: 0,
            is_active: true,
            created_at: String::new(),
            updated_at: String::new(),
        }];

        let enriched = enrich_web_query_with_memories("погода", &memories);
        assert_eq!(enriched, "погода");
        assert!(!enriched.contains("формате"));
    }

    #[test]
    fn extract_memory_instruction_ignores_inflected_zapomnit_questions() {
        assert_eq!(
            extract_memory_instruction("Как запомнить позицию скролла в React?"),
            None
        );
        assert_eq!(
            extract_memory_instruction("Как запомнить токен в localStorage?"),
            None
        );
    }
}
