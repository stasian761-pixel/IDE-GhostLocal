use std::collections::BTreeSet;
use std::sync::{Arc, LazyLock};

use chrono::{Datelike, Days, NaiveDate};
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::commands::subagents::ChatHistoryMessage;
use crate::storage::DatabaseManager;

const MAX_ANTI_PATTERNS: usize = 5;
const MAX_ACTION_RULES: usize = 6;
const MAX_LEARNED_FACTS: usize = 4;
const MAX_SUCCESSFUL_PATTERNS: usize = 4;
const MAX_POSITIVE_EXPERIENCES: usize = 3;
const MAX_EXAMPLE_RESPONSE_CHARS: usize = 360;
const MAX_MEMORY_BLOCK_CHARS: usize = 2600;

const RU_MONTHS_GENITIVE: [&str; 12] = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
];

const KNOWN_RU_CITIES: &[(&str, &[&str])] = &[
    (
        "Санкт-Петербург",
        &[
            "санкт-петербурге",
            "санкт-петербурга",
            "санкт-петербургу",
            "санкт-петербургом",
            "санкт-петербург",
            "питере",
            "питера",
            "питер",
        ],
    ),
    (
        "Нижний Новгород",
        &[
            "нижнем новгороде",
            "нижнего новгорода",
            "нижнему новгороду",
            "нижний новгород",
        ],
    ),
    (
        "Ростов-на-Дону",
        &[
            "ростове-на-дону",
            "ростова-на-дону",
            "ростову-на-дону",
            "ростов-на-дону",
        ],
    ),
    (
        "Новосибирск",
        &[
            "новосибирске",
            "новосибирска",
            "новосибирску",
            "новосибирском",
            "новосибирск",
        ],
    ),
    (
        "Москва",
        &["москве", "москвы", "москву", "москвой", "москва"],
    ),
    ("Казань", &["казани", "казанью", "казань"]),
    (
        "Екатеринбург",
        &[
            "екатеринбурге",
            "екатеринбурга",
            "екатеринбургу",
            "екатеринбург",
        ],
    ),
    (
        "Краснодар",
        &["краснодаре", "краснодара", "краснодару", "краснодар"],
    ),
    ("Тюмень", &["тюмени", "тюменью", "тюмень"]),
    ("Пермь", &["перми", "пермью", "пермь"]),
    ("Томск", &["томске", "томска", "томску", "томск"]),
    ("Омск", &["омске", "омска", "омску", "омск"]),
    (
        "Красноярск",
        &["красноярске", "красноярска", "красноярску", "красноярск"],
    ),
    ("Самара", &["самаре", "самары", "самару", "самара"]),
    ("Уфа", &["уфе", "уфы", "уфу", "уфа"]),
    ("Воронеж", &["воронеже", "воронежа", "воронежу", "воронеж"]),
    (
        "Калининград",
        &[
            "калининграде",
            "калининграда",
            "калининграду",
            "калининград",
        ],
    ),
    ("Сочи", &["сочи"]),
    ("Алматы", &["алматы", "алмате", "алма-ате", "алма-аты"]),
    ("Минск", &["минске", "минска", "минску", "минск"]),
    ("Киев", &["киеве", "киева", "киеву", "киев"]),
    ("Иркутск", &["иркутске", "иркутска", "иркутск"]),
    ("Барнаул", &["барнауле", "барнаула", "барнаул"]),
    ("Челябинск", &["челябинске", "челябинска", "челябинск"]),
    ("Волгоград", &["волгограде", "волгограда", "волгоград"]),
    ("Саратов", &["саратове", "саратова", "саратов"]),
    (
        "Владивосток",
        &["владивостоке", "владивостока", "владивосток"],
    ),
    ("Хабаровск", &["хабаровске", "хабаровска", "хабаровск"]),
    ("Астана", &["астане", "астаны", "астана"]),
];

const NON_CITY_CAPITALIZED_WORDS: &[&str] = &[
    "этом",
    "нём",
    "нем",
    "россии",
    "интернете",
    "сети",
    "чате",
    "январе",
    "феврале",
    "марте",
    "апреле",
    "мае",
    "июне",
    "июле",
    "августе",
    "сентябре",
    "октябре",
    "ноябре",
    "декабре",
    "понедельник",
    "вторник",
    "среду",
    "четверг",
    "пятницу",
    "субботу",
    "воскресенье",
    "формате",
    "таблице",
    "списке",
    "поиске",
    "городе",
    "году",
];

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalCriticReport {
    pub task_domain: String,
    pub user_prompt: String,
    pub agent_reply_excerpt: String,
    pub score_out_of_10: f64,
    pub severity: Option<String>,
    pub failed_actions: Vec<String>,
    pub dead_end_paths: Vec<String>,
    pub required_correction: String,
    pub critic_source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CriticPenaltyResult {
    pub penalized: bool,
    pub effective_severity: String,
    pub penalty_weight: f64,
    pub anti_patterns_recorded: usize,
    pub demoted_patterns: usize,
    pub recorded_ids: Vec<String>,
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

/// Strips `<think>...</think>` reasoning blocks (including unclosed ones) without truncating.
fn strip_think_tags(text: &str) -> &str {
    if let Some(close_idx) = text.rfind("</think>") {
        text[close_idx + "</think>".len()..].trim()
    } else if let Some(open_idx) = text.find("<think>") {
        text[..open_idx].trim()
    } else {
        text.trim()
    }
}

/// Removes `<think>...</think>` reasoning blocks (including unclosed ones) and truncates cleanly.
pub fn strip_think_tags_and_truncate(text: &str, max_chars: usize) -> String {
    let cleaned = strip_think_tags(text);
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
pub(crate) fn word_stem(word: &str) -> String {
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

const NEGATIVE_FEEDBACK_MARKERS: &[&str] = &[
    "не отлично",
    "не супер",
    "не идеально",
    "не молодец",
    "не красавчик",
    "не то что надо",
    "не огонь",
    "не в точку",
    "не годно",
    "не зашло",
    "не пушка",
    "не база",
    "не круто",
    "не отличное решение",
    "плохо",
    "ужасно",
    "отстой",
    "неправильно",
    "не так",
    "не то",
];

const POSITIVE_FEEDBACK_MARKERS: &[&str] = &[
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
    "огонь",
    "в точку",
    "годно",
    "база",
    "зашло",
    "пушка",
    "отличное решение",
    "круто зашло",
];

const MEMORY_INSTRUCTION_MARKERS: &[&str] = &[
    "запомни",
    "на будущее",
    "всегда делай",
    "всегда отвечай",
    "учти, что",
    "учти что",
    "имей в виду",
    "ссылок не надо",
    "без ссылок",
    "не давай ссылки",
    "не присылай ссылки",
    "мой город",
    "мой стек",
    "бери на вооружение",
    "запомни этот паттерн",
    "сохрани этот паттерн",
];

/// Detects explicit positive user feedback ("Красавчик!", "Отлично!", "То что надо", etc.)
/// while rejecting negated or negative statements.
pub fn detect_positive_feedback(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    if NEGATIVE_FEEDBACK_MARKERS
        .iter()
        .any(|m| contains_phrase_bounded(&lower, m))
    {
        return false;
    }
    POSITIVE_FEEDBACK_MARKERS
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

/// Normalizes inflected Russian city names to their nominative form
/// (e.g. "Новосибирске" -> "Новосибирск", "Москве" -> "Москва", "Казани" -> "Казань").
pub fn normalize_ru_city_nominative(raw: &str) -> String {
    let cleaned = raw
        .trim()
        .trim_matches(['.', ',', '!', '?', ';', ':', '"', '\'', '(', ')'])
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if cleaned.is_empty() {
        return String::new();
    }

    let lower = cleaned.to_lowercase();
    for (nominative, forms) in KNOWN_RU_CITIES {
        if forms.contains(&lower.as_str()) {
            return (*nominative).to_string();
        }
    }

    let starts_upper_cyr = cleaned
        .chars()
        .next()
        .is_some_and(|c| ('А'..='Я').contains(&c) || c == 'Ё');
    if starts_upper_cyr && cleaned.chars().count() >= 5 {
        const LOCATIVE_ENDINGS: &[&str] = &["ске", "рге", "де", "не", "ве"];
        if LOCATIVE_ENDINGS.iter().any(|suf| lower.ends_with(suf)) {
            if let Some(stem) = cleaned.strip_suffix('е') {
                return stem.to_string();
            }
        }
    }

    cleaned
}

/// Searches `text` for any known Russian city (case-insensitive, word-bounded).
fn find_known_city_in_text(text: &str) -> Option<String> {
    let lower = text.to_lowercase();
    for (nominative, forms) in KNOWN_RU_CITIES {
        if forms
            .iter()
            .any(|form| contains_phrase_bounded(&lower, form))
        {
            return Some((*nominative).to_string());
        }
    }
    None
}

/// Checks if a single captured word is a plausible capitalized Russian city name.
fn is_valid_city_candidate(candidate: &str) -> bool {
    if candidate.chars().count() < 3 {
        return false;
    }
    let lower = candidate.to_lowercase();
    !NON_CITY_CAPITALIZED_WORDS.contains(&lower.as_str())
}

/// Extracts and normalizes a Russian city name from arbitrary text (rules, queries, history).
/// Supports known cities (case-insensitive) plus capitalized patterns (`г. <Город>`,
/// `город <Город>`, `погода в <Городе>`, `в <Городе>`).
pub fn extract_city_from_text(text: &str) -> Option<String> {
    if let Some(known) = find_known_city_in_text(text) {
        return Some(known);
    }

    let patterns = [
        r"\b[Гг]\.\s*([А-ЯЁ][а-яё-]{2,28})",
        r"\b[Гг]ород[еау]?\s+([А-ЯЁ][а-яё-]{2,28})",
        r"(?i:погод[аеуы]\s+в)\s+([А-ЯЁ][а-яё-]{2,28})",
        r"\b[Вв]\s+([А-ЯЁ][а-яё-]{3,28})",
    ];
    for pat in patterns {
        let Ok(re) = Regex::new(pat) else {
            continue;
        };
        let Some(candidate) = re
            .captures(text)
            .and_then(|caps| caps.get(1))
            .map(|m| m.as_str().trim_matches(['.', ',', '!', '?']))
        else {
            continue;
        };
        if is_valid_city_candidate(candidate) {
            return Some(normalize_ru_city_nominative(candidate));
        }
    }
    None
}

/// Extracts the most recently mentioned city from the last 6 dialog turns (reverse order),
/// ignoring `<think>...</think>` blocks inside assistant replies.
pub fn extract_recent_city_from_history(history: &[ChatHistoryMessage]) -> Option<String> {
    for msg in history.iter().rev().take(6) {
        if msg.role != "user" && msg.role != "assistant" {
            continue;
        }
        let visible = if msg.role == "assistant" {
            match msg.content.rfind("</think>") {
                Some(idx) => &msg.content[idx + "</think>".len()..],
                None => msg.content.as_str(),
            }
        } else {
            msg.content.as_str()
        };
        if let Some(city) = extract_city_from_text(visible) {
            return Some(city);
        }
    }
    None
}

fn has_city_anaphora(lower: &str) -> bool {
    const DIRECT_ANAPHORA: &[&str] = &[
        "именно в этом городе",
        "в этом городе",
        "этом городе",
        "этот город",
    ];
    if DIRECT_ANAPHORA.iter().any(|p| lower.contains(p)) {
        return true;
    }

    const WEATHER_CITY_CTX: &[&str] = &["погод", "прогноз", "город", "температур", "живу"];
    let has_ctx = WEATHER_CITY_CTX.iter().any(|c| lower.contains(c));
    has_ctx
        && (contains_phrase_bounded(lower, "в нём")
            || contains_phrase_bounded(lower, "в нем")
            || contains_phrase_bounded(lower, "там"))
}

/// Replaces demonstrative city pronouns ("именно в этом городе", "в этом городе", "в нём", "там")
/// with the concrete city resolved from recent chat history so SQLite stores an unambiguous rule.
fn resolve_city_anaphora_in_rule(rule: &str, history: &[ChatHistoryMessage]) -> String {
    if extract_city_from_text(rule).is_some() {
        return rule.to_string();
    }
    let lower = rule.to_lowercase();
    if !has_city_anaphora(&lower) {
        return rule.to_string();
    }
    let Some(city) = extract_recent_city_from_history(history) else {
        return rule.to_string();
    };

    let replacements: &[(&str, String)] = &[
        (r"(?i)именно\s+в\s+этом\s+городе", format!("в г. {city}")),
        (r"(?i)в\s+этом\s+городе", format!("в г. {city}")),
        (r"(?i)этом\s+городе", format!("г. {city}")),
        (r"(?i)этот\s+город", format!("г. {city}")),
        (r"(?i)\bв\s+н[её]м\b", format!("в г. {city}")),
        (r"(?i)\bтам\b", format!("в г. {city}")),
    ];

    for (pat, repl) in replacements {
        if let Ok(re) = Regex::new(pat) {
            if re.is_match(rule) {
                return re.replace(rule, repl.as_str()).to_string();
            }
        }
    }
    rule.to_string()
}

const GENERAL_STYLE_INSTRUCTION_MARKERS: &[&str] = &[
    "всегда отвечай",
    "всегда пиши",
    "отвечай кратко",
    "отвечай коротко",
    "пиши кратко",
    "пиши коротко",
    "обращайся ко мне",
    "отвечай без",
    "пиши без",
    "отвечай на ",
    "говори со мной",
    "общайся со мной",
];

fn is_general_style_instruction(lower: &str) -> bool {
    const NARROW_DOMAIN_HINTS: &[&str] = &[
        "погод",
        "прогноз",
        "город",
        "стек",
        "sqlite",
        "rust",
        "react",
        "python",
        "docker",
        "git",
        "vram",
        "rx 580",
        "rx580",
        "llama",
    ];
    if NARROW_DOMAIN_HINTS.iter().any(|hint| lower.contains(hint)) {
        return false;
    }
    GENERAL_STYLE_INSTRUCTION_MARKERS
        .iter()
        .any(|marker| lower.contains(marker))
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
    if lower.contains("мой стек") {
        return "стек пользователя".to_string();
    }
    if is_general_style_instruction(lower) {
        return "стиль общения".to_string();
    }

    let kws = extract_keywords(cleaned_rule);
    if kws.is_empty() {
        "общее правило".to_string()
    } else {
        kws.into_iter().take(4).collect::<Vec<_>>().join(" ")
    }
}

fn infer_memory_kind(lower: &str) -> String {
    if lower.contains("паттерн")
        || lower.contains("бери на вооружение")
        || lower.contains("отличное решение")
    {
        "successful_pattern".to_string()
    } else {
        "action_rule".to_string()
    }
}

/// Detects natural-language memory instructions anywhere in the prompt, resolves city anaphora
/// from `history`, and returns `(kind, trigger_context, cleaned_rule)`.
pub fn extract_memory_instruction_with_history(
    prompt: &str,
    history: &[ChatHistoryMessage],
) -> Option<(String, String, String)> {
    let trimmed = prompt.trim();
    if trimmed.chars().count() < 10 {
        return None;
    }
    let lower = trimmed.to_lowercase();
    if lower.contains("что ты запомнил")
        || lower.contains("ты запомнил?")
        || lower.contains("ты запомнил ")
    {
        return None;
    }
    if !MEMORY_INSTRUCTION_MARKERS
        .iter()
        .any(|m| contains_phrase_bounded(&lower, m))
    {
        return None;
    }

    let raw_rule = clean_memory_rule_text(trimmed);
    let cleaned_rule = resolve_city_anaphora_in_rule(&raw_rule, history);
    if cleaned_rule.chars().count() < 6 {
        return None;
    }

    let kind = infer_memory_kind(&lower);
    let trigger = infer_trigger_context(&lower, &cleaned_rule);
    Some((kind, trigger, cleaned_rule))
}

/// Detects natural-language memory instructions anywhere in the prompt (not only at the start!)
/// and returns `(trigger_context, cleaned_rule)`.
pub fn extract_memory_instruction(prompt: &str) -> Option<(String, String)> {
    extract_memory_instruction_with_history(prompt, &[])
        .map(|(_kind, trigger, rule)| (trigger, rule))
}

/// Returns `true` when the user turn is purely configuring a memory rule (e.g. "Запомни,
/// когда я буду спрашивать погоду...") and NOT simultaneously asking a live web question.
pub fn is_pure_memory_configuration_turn(prompt: &str, history: &[ChatHistoryMessage]) -> bool {
    if extract_memory_instruction_with_history(prompt, history).is_none() {
        return false;
    }
    let lower = prompt.trim().to_lowercase();
    const DIRECT_LIVE_REQUESTS: &[&str] = &[
        "какая сейчас погода",
        "какая погода",
        "какой прогноз",
        "расскажи погоду",
        "расскажи о погоде",
        "скажи погоду",
        "покажи погоду",
        "погода сегодня",
        "погода завтра",
        "погода послезавтра",
        "поищи в интернете",
        "найди в интернете",
        "погугли",
        "загугли",
        "найди информацию",
        "найди статью",
        "какой курс",
        "свежие новости",
        "последние новости",
    ];
    !DIRECT_LIVE_REQUESTS.iter().any(|m| lower.contains(m))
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

/// Normalizes a behavioral rule string for duplicate detection:
/// collapses internal whitespace, trims edge punctuation/spaces, and lowercases (Unicode-safe).
fn normalize_rule_for_dedup(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(['.', ',', '!', '?', ';', ':', ' '])
        .to_lowercase()
}

fn bump_duplicate_memory(
    conn: &rusqlite::Connection,
    dup: &UserBehavioralMemoryDto,
    example_response: Option<&str>,
    keywords_json: &str,
) -> Result<UserBehavioralMemoryDto, String> {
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

    fetch_memory_by_id(conn, &dup.id)
}

struct NewUserMemoryRecord<'a> {
    kind: &'a str,
    trigger_context: &'a str,
    behavior_rule: &'a str,
    example_response: Option<&'a str>,
    keywords_json: &'a str,
}

fn insert_new_user_memory(
    conn: &rusqlite::Connection,
    record: &NewUserMemoryRecord<'_>,
) -> Result<UserBehavioralMemoryDto, String> {
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO user_behavioral_memories
            (id, kind, trigger_context, behavior_rule, example_response, keywords_json, confidence_score, used_count, is_active)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1.0, 0, 1)",
        params![
            id,
            record.kind,
            record.trigger_context,
            record.behavior_rule,
            record.example_response,
            record.keywords_json
        ],
    )
    .map_err(|e| format!("Failed to insert user memory: {e}"))?;

    fetch_memory_by_id(conn, &id)
}

/// Saves a memory entry into `app_state.db` with Unicode-safe, punctuation/whitespace-normalized
/// deduplication. If an active entry with the same `kind` and normalized `behavior_rule` already
/// exists, boosts its `confidence_score` and refreshes `updated_at` instead of creating a duplicate.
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
    let normalized_rule_key = normalize_rule_for_dedup(&behavior_rule);
    let conn = db.get_global_conn()?;

    if let Some(dup) = existing.into_iter().find(|m| {
        m.kind == kind && normalize_rule_for_dedup(&m.behavior_rule) == normalized_rule_key
    }) {
        return bump_duplicate_memory(&conn, &dup, example_response.as_deref(), &keywords_json);
    }

    insert_new_user_memory(
        &conn,
        &NewUserMemoryRecord {
            kind: &kind,
            trigger_context: &trigger_context,
            behavior_rule: &behavior_rule,
            example_response: example_response.as_deref(),
            keywords_json: &keywords_json,
        },
    )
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

const RESEARCH_REMEMBER_TOPIC_MARKERS: &[&str] = &[
    "вывод",
    "итог",
    "на будущее",
    "параметр",
    "результат",
    "главн",
    "ключев",
    "факт",
];

fn should_persist_research_conclusion(user_prompt: &str) -> bool {
    let lower = user_prompt.to_lowercase();
    lower.contains("запомни")
        && RESEARCH_REMEMBER_TOPIC_MARKERS
            .iter()
            .any(|marker| lower.contains(marker))
}

fn is_markdown_table_separator_line(line: &str) -> bool {
    let trimmed = line.trim();
    !trimmed.is_empty()
        && trimmed.contains('-')
        && trimmed
            .chars()
            .all(|c| matches!(c, '|' | '-' | ':' | ' ' | '\t'))
}

fn is_cli_flag_value_token(tok: &str) -> bool {
    !tok.is_empty()
        && tok.len() <= 24
        && !tok.starts_with('-')
        && tok
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-' | '/'))
}

fn try_parse_cli_flag(tokens: &[&str], idx: usize) -> Option<(String, usize)> {
    let tok = tokens.get(idx).copied()?;
    let is_long =
        tok.starts_with("--") && tok.len() >= 4 && tok.as_bytes()[2].is_ascii_alphabetic();
    let is_short = !is_long
        && tok.starts_with('-')
        && (2..=4).contains(&tok.len())
        && tok[1..].bytes().all(|b| b.is_ascii_alphabetic());
    if !is_long && !is_short {
        return None;
    }

    let next_val = tokens
        .get(idx + 1)
        .copied()
        .filter(|next| is_cli_flag_value_token(next));
    match next_val {
        Some(val) => Some((format!("{tok} {val}"), 2)),
        None if is_long => Some((tok.to_string(), 1)),
        None => None,
    }
}

fn extract_cli_flag_snippets(text: &str) -> Vec<String> {
    let tokens: Vec<&str> = text
        .split_whitespace()
        .map(|raw| raw.trim_matches(['`', '*', ',', ';', '(', ')', '[', ']', ':']))
        .filter(|t| !t.is_empty())
        .collect();
    let mut flags = Vec::new();
    let mut seen = BTreeSet::new();
    let mut idx = 0;

    while idx < tokens.len() && flags.len() < 8 {
        if let Some((snippet, step)) = try_parse_cli_flag(&tokens, idx) {
            if seen.insert(snippet.to_ascii_lowercase()) {
                flags.push(snippet);
            }
            idx += step;
        } else {
            idx += 1;
        }
    }
    flags
}

fn build_research_digest_rule(assistant_reply: &str) -> String {
    let visible = strip_think_tags(assistant_reply);
    let cleaned_lines: Vec<String> = visible
        .lines()
        .filter(|line| !is_markdown_table_separator_line(line))
        .map(|line| {
            line.replace(['|', '`', '*', '#'], " ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .filter(|line| !line.is_empty())
        .collect();
    let collapsed = cleaned_lines.join(" ");
    let cli_flags = extract_cli_flag_snippets(&collapsed);

    let head_lower: String = collapsed
        .chars()
        .take(160)
        .collect::<String>()
        .to_lowercase();
    let missing_in_head = cli_flags
        .iter()
        .any(|flag| !head_lower.contains(&flag.to_ascii_lowercase()));

    let digest = if !cli_flags.is_empty() && missing_in_head {
        format!("Ключевые флаги: {}. {collapsed}", cli_flags.join(", "))
    } else {
        collapsed
    };
    truncate_chars(&digest, 300)
}

const SHORT_TECH_TOKENS: &[&str] = &["rx", "fa", "ub", "gb", "9b", "8b", "гб"];

fn is_technical_token_candidate(token: &str) -> bool {
    if SHORT_TECH_TOKENS.contains(&token) {
        return true;
    }
    let has_ascii_tech = token
        .bytes()
        .any(|b| b.is_ascii_alphabetic() || b.is_ascii_digit());
    let has_tech_punct = token.contains('.') || token.contains('_') || token.starts_with('-');
    (has_ascii_tech && token.chars().count() >= 3) || has_tech_punct
}

fn push_technical_token(set: &mut BTreeSet<String>, raw: &str) {
    let trimmed = raw
        .trim_matches(['.', '_'])
        .trim_end_matches('-')
        .to_lowercase();
    if trimmed.is_empty() {
        return;
    }
    if is_technical_token_candidate(&trimmed) {
        set.insert(trimmed.clone());
    }
    if trimmed.contains('.') || trimmed.contains('_') {
        for part in trimmed.split(['.', '_']) {
            if is_technical_token_candidate(part) {
                set.insert(part.to_string());
            }
        }
    }
}

fn extract_technical_tokens(text: &str) -> Vec<String> {
    let mut set = BTreeSet::new();
    for raw in text.split(|c: char| {
        c.is_whitespace()
            || matches!(
                c,
                ',' | ';'
                    | ':'
                    | '('
                    | ')'
                    | '['
                    | ']'
                    | '`'
                    | '*'
                    | '|'
                    | '"'
                    | '\''
                    | '?'
                    | '!'
                    | '/'
            )
    }) {
        push_technical_token(&mut set, raw);
        if set.len() >= 28 {
            break;
        }
    }
    set.into_iter().collect()
}

fn merge_research_keywords(
    prompt_keywords: Vec<String>,
    user_prompt: &str,
    behavior_rule: &str,
) -> Vec<String> {
    let mut merged = BTreeSet::new();
    for kw in prompt_keywords
        .into_iter()
        .chain(extract_keywords(behavior_rule))
        .chain(extract_technical_tokens(&format!(
            "{user_prompt} {behavior_rule}"
        )))
    {
        merged.insert(kw);
        if merged.len() >= 40 {
            break;
        }
    }
    merged.into_iter().collect()
}

/// If the user explicitly asked to remember research findings/conclusions on a web/research turn,
/// and the LLM forgot to emit `<remember>`, extracts a compact `learned_fact` digest from the
/// synthesized reply (preserving CLI flags, numbers, and key technical terms) and persists it.
pub fn persist_research_conclusion_if_requested(
    db: &DatabaseManager,
    user_prompt: &str,
    assistant_reply: &str,
    already_persisted_remember_tags: usize,
) -> bool {
    if already_persisted_remember_tags > 0 || !should_persist_research_conclusion(user_prompt) {
        return false;
    }
    if strip_think_tags_and_truncate(assistant_reply, 1000)
        .chars()
        .count()
        < 60
    {
        return false;
    }

    let prompt_keywords = extract_keywords(user_prompt);
    let trigger_context = if prompt_keywords.is_empty() {
        "вывод исследования".to_string()
    } else {
        prompt_keywords
            .iter()
            .take(5)
            .cloned()
            .collect::<Vec<_>>()
            .join(" ")
    };

    let behavior_rule = build_research_digest_rule(assistant_reply);
    if behavior_rule.is_empty()
        || is_low_quality_autonomous_memory("learned_fact", &trigger_context, &behavior_rule)
    {
        return false;
    }

    let keywords = merge_research_keywords(prompt_keywords, user_prompt, &behavior_rule);
    save_user_memory_entry(
        db,
        SaveUserMemoryInput {
            kind: "learned_fact".to_string(),
            trigger_context,
            behavior_rule,
            example_response: None,
            keywords: Some(keywords),
        },
    )
    .is_ok()
}

fn resolve_critic_penalty_profile(score: f64, severity: Option<&str>) -> (&'static str, f64, f64) {
    let sev_norm = severity
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    if sev_norm.as_deref() == Some("critical") || score < 6.0 {
        ("critical", 4.0, 1.5)
    } else if sev_norm.as_deref() == Some("major") || score < 7.5 {
        ("major", 2.5, 1.0)
    } else {
        ("minor", 1.5, 0.6)
    }
}

fn collect_critic_failure_items(report: &ExternalCriticReport) -> Vec<String> {
    let mut seen = BTreeSet::new();
    let mut items = Vec::new();
    for raw in report
        .failed_actions
        .iter()
        .chain(report.dead_end_paths.iter())
    {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if seen.insert(trimmed.to_lowercase()) {
            items.push(trimmed.to_string());
        }
        if items.len() >= MAX_ANTI_PATTERNS {
            break;
        }
    }
    if items.is_empty() {
        let fallback = if !report.agent_reply_excerpt.trim().is_empty() {
            truncate_chars(report.agent_reply_excerpt.trim(), 100)
        } else if !report.task_domain.trim().is_empty() {
            format!("неудачный подход в задаче {}", report.task_domain.trim())
        } else {
            "ошибочное действие агента".to_string()
        };
        items.push(fallback);
    }
    items
}

fn collect_critic_keywords(report: &ExternalCriticReport, failure: &str) -> Vec<String> {
    let combined = format!(
        "{} {} {} {}",
        report.task_domain, report.user_prompt, failure, report.required_correction
    );
    let mut merged = BTreeSet::new();
    for kw in extract_keywords(&combined)
        .into_iter()
        .chain(extract_technical_tokens(&combined))
    {
        merged.insert(kw);
        if merged.len() >= 40 {
            break;
        }
    }
    merged.into_iter().collect()
}

fn build_anti_pattern_rule(score: f64, severity: &str, failure: &str, correction: &str) -> String {
    let clean_failure = truncate_chars(
        &failure.split_whitespace().collect::<Vec<_>>().join(" "),
        130,
    );
    let clean_corr = if correction.trim().is_empty() {
        "проверь требования и выбери корректный путь".to_string()
    } else {
        truncate_chars(
            &correction.split_whitespace().collect::<Vec<_>>().join(" "),
            240,
        )
    };
    let raw = format!(
        "[ШТРАФ КРИТИКА {score:.1}/10 | {severity}]: НЕ повторяй тупик «{clean_failure}» -> ВМЕСТО ЭТОГО: {clean_corr}"
    );
    truncate_chars(&raw, 420)
}

fn extract_quoted_failure_fragment(rule: &str) -> Option<String> {
    let start = rule.find('«')? + '«'.len_utf8();
    let end = rule[start..].find('»')? + start;
    let slice = rule[start..end].trim().to_lowercase();
    (!slice.is_empty()).then_some(slice)
}

fn is_similar_anti_pattern(
    existing: &UserBehavioralMemoryDto,
    new_rule: &str,
    failure: &str,
) -> bool {
    if existing.kind != "anti_pattern" {
        return false;
    }
    let existing_lower = existing.behavior_rule.trim().to_lowercase();
    if existing_lower == new_rule.trim().to_lowercase() {
        return true;
    }
    let failure_lower = failure
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let existing_quoted = extract_quoted_failure_fragment(&existing.behavior_rule);
    if let Some(quoted) = existing_quoted {
        let exact_match = quoted == failure_lower;
        let substr_match = quoted.chars().count() >= 10
            && failure_lower.chars().count() >= 10
            && (quoted.contains(&failure_lower) || failure_lower.contains(&quoted));
        if exact_match || substr_match {
            return true;
        }
    }
    false
}

struct AntiPatternUpsert<'a> {
    trigger_context: &'a str,
    behavior_rule: &'a str,
    failure: &'a str,
    example_excerpt: Option<&'a str>,
    keywords: &'a [String],
    penalty_weight: f64,
}

fn escalate_existing_anti_pattern(
    conn: &rusqlite::Connection,
    dup: UserBehavioralMemoryDto,
    input: &AntiPatternUpsert<'_>,
) -> Result<String, String> {
    let escalated_conf = (dup.confidence_score + 1.0).min(5.0);
    let mut merged_kws: BTreeSet<String> = dup.keywords.into_iter().collect();
    for kw in input.keywords {
        if merged_kws.len() >= 48 {
            break;
        }
        merged_kws.insert(kw.clone());
    }
    let kws_vec: Vec<String> = merged_kws.into_iter().collect();
    let keywords_json = serde_json::to_string(&kws_vec).unwrap_or_else(|_| "[]".to_string());
    conn.execute(
        "UPDATE user_behavioral_memories
         SET behavior_rule = ?1,
             confidence_score = ?2,
             keywords_json = ?3,
             updated_at = datetime('now')
         WHERE id = ?4",
        params![input.behavior_rule, escalated_conf, keywords_json, dup.id],
    )
    .map_err(|e| format!("Failed to escalate anti_pattern memory: {e}"))?;
    Ok(dup.id)
}

fn insert_new_anti_pattern(
    conn: &rusqlite::Connection,
    input: &AntiPatternUpsert<'_>,
) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let keywords_json = serde_json::to_string(input.keywords).unwrap_or_else(|_| "[]".to_string());
    let example = input
        .example_excerpt
        .map(|s| strip_think_tags_and_truncate(s, MAX_EXAMPLE_RESPONSE_CHARS))
        .filter(|s| !s.is_empty());

    conn.execute(
        "INSERT INTO user_behavioral_memories
            (id, kind, trigger_context, behavior_rule, example_response, keywords_json, confidence_score, used_count, is_active)
         VALUES (?1, 'anti_pattern', ?2, ?3, ?4, ?5, ?6, 0, 1)",
        params![
            id,
            input.trigger_context,
            input.behavior_rule,
            example,
            keywords_json,
            input.penalty_weight
        ],
    )
    .map_err(|e| format!("Failed to insert anti_pattern memory: {e}"))?;
    Ok(id)
}

fn upsert_anti_pattern_entry(
    db: &DatabaseManager,
    input: &AntiPatternUpsert<'_>,
) -> Result<String, String> {
    let existing = list_active_user_memories(db)?;
    let conn = db.get_global_conn()?;
    if let Some(dup) = existing
        .into_iter()
        .find(|m| is_similar_anti_pattern(m, input.behavior_rule, input.failure))
    {
        return escalate_existing_anti_pattern(&conn, dup, input);
    }
    insert_new_anti_pattern(&conn, input)
}

fn collect_demote_target_stems(
    report: &ExternalCriticReport,
) -> (String, BTreeSet<String>, BTreeSet<String>) {
    let domain_lower = report.task_domain.trim().to_lowercase();
    let domain_stems: BTreeSet<String> = extract_keywords(&domain_lower)
        .into_iter()
        .chain(extract_technical_tokens(&domain_lower))
        .map(|w| word_stem(&w))
        .collect();

    let mut failure_text = report.task_domain.clone();
    for item in report
        .failed_actions
        .iter()
        .chain(report.dead_end_paths.iter())
    {
        failure_text.push(' ');
        failure_text.push_str(item);
    }
    let failure_stems: BTreeSet<String> = extract_keywords(&failure_text)
        .into_iter()
        .chain(extract_technical_tokens(&failure_text))
        .map(|w| word_stem(&w))
        .collect();

    (domain_lower, domain_stems, failure_stems)
}

fn memory_conflicts_with_failure(
    mem: &UserBehavioralMemoryDto,
    domain_lower: &str,
    domain_stems: &BTreeSet<String>,
    failure_stems: &BTreeSet<String>,
) -> bool {
    let mem_combined = format!("{} {}", mem.trigger_context, mem.behavior_rule);
    let mem_lower = mem_combined.to_lowercase();
    let mem_stems: BTreeSet<String> = mem
        .keywords
        .iter()
        .cloned()
        .chain(extract_keywords(&mem_combined))
        .chain(extract_technical_tokens(&mem_combined))
        .map(|w| word_stem(&w))
        .collect();

    let overlap = mem_stems.intersection(failure_stems).count();
    if overlap >= 2 {
        return true;
    }
    if domain_lower.chars().count() >= 3 && mem_lower.contains(domain_lower) {
        return true;
    }
    !domain_stems.is_empty() && domain_stems.iter().all(|st| mem_stems.contains(st))
}

fn demote_conflicting_positive_memories(
    db: &DatabaseManager,
    report: &ExternalCriticReport,
    demote_step: f64,
) -> Result<usize, String> {
    let (domain_lower, domain_stems, failure_stems) = collect_demote_target_stems(report);
    if domain_lower.is_empty() && failure_stems.is_empty() {
        return Ok(0);
    }

    let active = list_active_user_memories(db)?;
    let conn = db.get_global_conn()?;
    let mut demoted = 0usize;

    for mem in active {
        if mem.kind != "successful_pattern" && mem.kind != "positive_experience" {
            continue;
        }
        if !memory_conflicts_with_failure(&mem, &domain_lower, &domain_stems, &failure_stems) {
            continue;
        }
        let new_conf = (mem.confidence_score - demote_step).max(0.0);
        let new_active: i64 = if new_conf <= 0.1 { 0 } else { 1 };
        conn.execute(
            "UPDATE user_behavioral_memories
             SET confidence_score = ?1, is_active = ?2, updated_at = datetime('now')
             WHERE id = ?3",
            params![new_conf, new_active, mem.id],
        )
        .map_err(|e| format!("Failed to demote conflicting pattern {}: {e}", mem.id))?;
        demoted += 1;
    }
    Ok(demoted)
}

fn has_no_reported_failures(report: &ExternalCriticReport) -> bool {
    report.failed_actions.iter().all(|s| s.trim().is_empty())
        && report.dead_end_paths.iter().all(|s| s.trim().is_empty())
}

fn resolve_critic_trigger_context(report: &ExternalCriticReport) -> String {
    let raw = if !report.task_domain.trim().is_empty() {
        report.task_domain.trim()
    } else if !report.critic_source.trim().is_empty() {
        report.critic_source.trim()
    } else {
        "штраф критика"
    };
    truncate_chars(raw, 80)
}

fn record_critic_anti_patterns(
    db: &DatabaseManager,
    report: &ExternalCriticReport,
    trigger_context: &str,
    effective_severity: &str,
    penalty_weight: f64,
) -> Result<Vec<String>, String> {
    let failures = collect_critic_failure_items(report);
    let mut recorded_ids = Vec::with_capacity(failures.len());
    for failure in &failures {
        let rule = build_anti_pattern_rule(
            report.score_out_of_10,
            effective_severity,
            failure,
            &report.required_correction,
        );
        let keywords = collect_critic_keywords(report, failure);
        let id = upsert_anti_pattern_entry(
            db,
            &AntiPatternUpsert {
                trigger_context,
                behavior_rule: &rule,
                failure,
                example_excerpt: Some(&report.agent_reply_excerpt),
                keywords: &keywords,
                penalty_weight,
            },
        )?;
        recorded_ids.push(id);
    }
    Ok(recorded_ids)
}

/// Ingests an external or internal critic evaluation report, recording/escalating `anti_pattern`
/// memories and demoting conflicting `successful_pattern` / `positive_experience` entries.
pub fn ingest_external_critic_report(
    db: &DatabaseManager,
    report: ExternalCriticReport,
) -> Result<CriticPenaltyResult, String> {
    if !report.score_out_of_10.is_finite() || !(0.0..=10.0).contains(&report.score_out_of_10) {
        return Err("score_out_of_10 must be a finite number in range 0.0..=10.0".to_string());
    }
    if report.score_out_of_10 >= 8.5 && has_no_reported_failures(&report) {
        return Ok(CriticPenaltyResult {
            penalized: false,
            effective_severity: "none".to_string(),
            penalty_weight: 0.0,
            anti_patterns_recorded: 0,
            demoted_patterns: 0,
            recorded_ids: Vec::new(),
        });
    }

    let (effective_severity, penalty_weight, demote_step) =
        resolve_critic_penalty_profile(report.score_out_of_10, report.severity.as_deref());
    let trigger_context = resolve_critic_trigger_context(&report);
    let recorded_ids = record_critic_anti_patterns(
        db,
        &report,
        &trigger_context,
        effective_severity,
        penalty_weight,
    )?;
    let demoted_patterns = demote_conflicting_positive_memories(db, &report, demote_step)?;
    Ok(CriticPenaltyResult {
        penalized: true,
        effective_severity: effective_severity.to_string(),
        penalty_weight,
        anti_patterns_recorded: recorded_ids.len(),
        demoted_patterns,
        recorded_ids,
    })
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

const EPHEMERAL_API_ERROR_MARKERS: &[&str] = &[
    "tavily key is missing",
    "no_tavily_key",
    "no tavily key",
    "missing tavily key",
    "tavily-ключа нет",
    "ключа tavily нет",
    "нет ключа tavily",
    "api-ключа нет",
    "api ключа нет",
    "api key missing",
    "missing api key",
    "api key is missing",
    "no api key",
    "без ключа tavily",
    "отсутствует ключ tavily",
    "отсутствует api-ключ",
    "отсутствует api ключ",
];

const MEMORY_RECALL_META_MARKERS: &[&str] = &[
    "что ты запомнил",
    "ты запомнил",
    "напомни",
    "что я просил",
    "я тебя просил",
    "в каком городе я просил",
    "какие правила",
    "что у тебя в памяти",
    "мои правила",
    "что ты помнишь",
    "ты помнишь",
    "удачные инженерные паттерны",
    "удачные паттерны",
    "наши паттерны",
];

const UNIVERSAL_ACTION_RULE_PREFIXES: &[&str] = &[
    "общени",
    "общее",
    "общий",
    "общие",
    "стил",
    "формат",
    "ссыл",
    "язык",
    "всегда",
    "ответ",
    "поведен",
    "глобальн",
];

static SPECIFIC_DATE_REGEXES: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    const DATE_PATTERNS: &[&str] = &[
        r"(?:^|[^0-9])(?:(?:0[1-9]|[12][0-9]|3[01])\.(?:0[1-9]|1[0-2])(?:\.(?:19|20)?\d{2})?|[1-9]\.(?:0[1-9]|1[0-2])\.(?:19|20)\d{2})(?:$|[^0-9])",
        r"(?:^|[^0-9])\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])(?:$|[^0-9])",
        r"(?:^|[^a-zа-яё0-9])(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)[\s_-]+(?:0?[1-9]|[12][0-9]|3[01])(?:$|[^0-9])",
        r"(?:^|[^0-9])(?:0?[1-9]|[12][0-9]|3[01])[\s_-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)(?:$|[^a-z])",
        r"(?:^|[^0-9])(?:0?[1-9]|[12][0-9]|3[01])(?:-(?:е|го))?[\s_-]+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)",
    ];
    DATE_PATTERNS
        .iter()
        .filter_map(|pat| Regex::new(pat).ok())
        .collect()
});

fn is_identifier_blob(text: &str) -> bool {
    !text.chars().any(char::is_whitespace) && (text.contains('_') || text.contains('-'))
}

fn count_meaningful_words(text: &str) -> usize {
    text.split_whitespace()
        .filter(|tok| tok.chars().filter(|c| c.is_alphanumeric()).count() >= 2)
        .count()
}

fn has_specific_calendar_date(lower: &str) -> bool {
    SPECIFIC_DATE_REGEXES.iter().any(|re| re.is_match(lower))
}

fn is_ephemeral_dated_weather_fact(kind: &str, combined_lower: &str) -> bool {
    if !kind.trim().eq_ignore_ascii_case("learned_fact") {
        return false;
    }
    const WEATHER_MARKERS: &[&str] = &[
        "погод",
        "прогноз",
        "weather",
        "forecast",
        "осадк",
        "синопт",
        "снегопад",
        "дожд",
        "мороз",
        "облачн",
        "гололед",
        "гололёд",
    ];
    const EPHEMERAL_DAY_MARKERS: &[&str] =
        &["сегодня", "завтра", "послезавтра", "today", "tomorrow"];

    let has_weather = WEATHER_MARKERS.iter().any(|m| combined_lower.contains(m));
    let has_ephemeral_day = has_specific_calendar_date(combined_lower)
        || EPHEMERAL_DAY_MARKERS
            .iter()
            .any(|m| contains_phrase_bounded(combined_lower, m));
    has_weather && has_ephemeral_day
}

/// Rejects low-quality autonomous `<remember>` entries generated by LLMs:
/// - snake_case/kebab-case identifier blobs without whitespace, rules < 8 chars or < 2 meaningful words;
/// - ephemeral API / Tavily key error notes that must never persist globally;
/// - ephemeral single-day dated weather forecasts stored as permanent `learned_fact`.
pub fn is_low_quality_autonomous_memory(
    kind: &str,
    trigger_context: &str,
    behavior_rule: &str,
) -> bool {
    let rule = behavior_rule.trim();
    if rule.chars().count() < 8 || is_identifier_blob(rule) || count_meaningful_words(rule) < 2 {
        return true;
    }

    let combined_lower = format!("{} {}", trigger_context.trim(), rule).to_lowercase();
    if EPHEMERAL_API_ERROR_MARKERS
        .iter()
        .any(|marker| contains_phrase_bounded(&combined_lower, marker))
    {
        return true;
    }

    is_ephemeral_dated_weather_fact(kind, &combined_lower)
}

/// Returns `true` when the prompt explicitly asks to recall remembered rules, facts, or patterns.
pub fn is_memory_recall_meta_prompt(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    !lower.is_empty()
        && MEMORY_RECALL_META_MARKERS
            .iter()
            .any(|marker| lower.contains(marker))
}

fn is_universal_action_rule(memory: &UserBehavioralMemoryDto) -> bool {
    let trigger_lower = memory.trigger_context.trim().to_lowercase();
    if trigger_lower.is_empty() {
        return true;
    }
    trigger_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|tok| !tok.is_empty())
        .any(|tok| {
            tok == "тон"
                || tok.starts_with("тональн")
                || UNIVERSAL_ACTION_RULE_PREFIXES
                    .iter()
                    .any(|prefix| tok.starts_with(prefix))
        })
}

fn is_casual_greeting_prompt(lower: &str) -> bool {
    const GREETING_WORDS: &[&str] = &[
        "привет",
        "прив",
        "здарова",
        "здорова",
        "хай",
        "йоу",
        "салют",
        "ку",
        "хелло",
        "hello",
        "hi",
    ];
    let first_word = lower
        .split(|c: char| !c.is_alphanumeric())
        .find(|w| !w.is_empty())
        .unwrap_or("");
    GREETING_WORDS.contains(&first_word)
        || lower.starts_with("доброе утро")
        || lower.starts_with("добрый день")
        || lower.starts_with("добрый вечер")
}

fn is_elliptical_followup_prompt(prompt: &str) -> bool {
    let lower = prompt.trim().to_lowercase();
    if lower.is_empty() || is_casual_greeting_prompt(&lower) {
        return false;
    }
    const FOLLOWUP_MARKERS: &[&str] = &[
        "завтра",
        "послезавтра",
        "выходн",
        "через ",
        "в нём",
        "в нем",
        "этом городе",
        "про него",
        "про неё",
        "про них",
    ];
    if lower.starts_with("а ")
        || FOLLOWUP_MARKERS.iter().any(|m| lower.contains(m))
        || contains_phrase_bounded(&lower, "там")
        || contains_phrase_bounded(&lower, "туда")
    {
        return true;
    }
    lower.split_whitespace().count() <= 5 && extract_keywords(&lower).len() <= 2
}

fn collect_prompt_stems_with_history(
    current_prompt: &str,
    history: &[ChatHistoryMessage],
) -> BTreeSet<String> {
    let mut stems: BTreeSet<String> = extract_keywords(current_prompt)
        .into_iter()
        .chain(extract_technical_tokens(current_prompt))
        .map(|w| word_stem(&w))
        .collect();
    if !history.is_empty() && is_elliptical_followup_prompt(current_prompt) {
        if let Some(last_user) = history.iter().rev().find(|m| m.role == "user") {
            for kw in extract_keywords(&last_user.content)
                .into_iter()
                .chain(extract_technical_tokens(&last_user.content))
            {
                stems.insert(word_stem(&kw));
            }
        }
    }
    stems
}

fn should_include_memory(
    memory: &UserBehavioralMemoryDto,
    overlap: usize,
    is_meta_recall: bool,
) -> bool {
    match memory.kind.as_str() {
        "anti_pattern" => overlap >= 1 || is_meta_recall,
        "learned_fact" | "successful_pattern" => {
            if is_low_quality_autonomous_memory(
                &memory.kind,
                &memory.trigger_context,
                &memory.behavior_rule,
            ) {
                return false;
            }
            overlap >= 1 || is_meta_recall
        }
        "positive_experience" => overlap >= 1 || is_meta_recall,
        _ => overlap >= 1 || is_meta_recall || is_universal_action_rule(memory),
    }
}

/// Counts distinct overlapping keyword stems between a memory entry and the current prompt.
fn count_memory_stem_overlap(
    memory: &UserBehavioralMemoryDto,
    prompt_stems: &BTreeSet<String>,
) -> usize {
    let mem_keywords = if memory.keywords.is_empty() {
        extract_keywords(&format!(
            "{} {}",
            memory.trigger_context, memory.behavior_rule
        ))
    } else {
        memory.keywords.clone()
    };

    let mut matched_stems = BTreeSet::new();
    for kw in &mem_keywords {
        let stem = word_stem(kw);
        if prompt_stems.contains(&stem) {
            matched_stems.insert(stem);
        }
    }
    matched_stems.len()
}

/// Computes relevance tie-breaker score from precomputed stem overlap, confidence, and recency.
fn score_memory_relevance(
    memory: &UserBehavioralMemoryDto,
    overlap: usize,
    recency_rank: usize,
) -> f64 {
    let recency_bonus = 1.0 / ((recency_rank as f64) + 1.0);
    (overlap as f64) * 3.0 + memory.confidence_score + recency_bonus
}

fn take_top_scored(
    mut items: Vec<(f64, UserBehavioralMemoryDto)>,
    limit: usize,
) -> impl Iterator<Item = UserBehavioralMemoryDto> {
    items.sort_by(|a, b| b.0.total_cmp(&a.0));
    items.into_iter().take(limit).map(|(_, m)| m)
}

/// Retrieves the most relevant active global memories across all chats and projects,
/// optionally augmenting overlap stems from the immediately preceding user turn when
/// `current_prompt` is a short elliptical follow-up (never for greetings or empty history).
pub fn retrieve_relevant_global_memories_with_history(
    db: &DatabaseManager,
    current_prompt: &str,
    history: &[ChatHistoryMessage],
) -> Vec<UserBehavioralMemoryDto> {
    let Ok(all) = list_active_user_memories(db) else {
        return Vec::new();
    };
    if all.is_empty() {
        return Vec::new();
    }

    let prompt_stems = collect_prompt_stems_with_history(current_prompt, history);
    let is_meta_recall = is_memory_recall_meta_prompt(current_prompt);

    let (mut anti_patterns, mut rules, mut facts, mut patterns, mut experiences) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());

    for (idx, item) in all.into_iter().enumerate() {
        let overlap = count_memory_stem_overlap(&item, &prompt_stems);
        if !should_include_memory(&item, overlap, is_meta_recall) {
            continue;
        }
        let score = score_memory_relevance(&item, overlap, idx);
        match item.kind.as_str() {
            "anti_pattern" => anti_patterns.push((score, item)),
            "positive_experience" => experiences.push((score, item)),
            "learned_fact" => facts.push((score, item)),
            "successful_pattern" => patterns.push((score, item)),
            _ => rules.push((score, item)),
        }
    }

    let mut selected = Vec::with_capacity(
        MAX_ANTI_PATTERNS
            + MAX_ACTION_RULES
            + MAX_LEARNED_FACTS
            + MAX_SUCCESSFUL_PATTERNS
            + MAX_POSITIVE_EXPERIENCES,
    );
    selected.extend(take_top_scored(anti_patterns, MAX_ANTI_PATTERNS));
    selected.extend(take_top_scored(rules, MAX_ACTION_RULES));
    selected.extend(take_top_scored(facts, MAX_LEARNED_FACTS));
    selected.extend(take_top_scored(patterns, MAX_SUCCESSFUL_PATTERNS));
    selected.extend(take_top_scored(experiences, MAX_POSITIVE_EXPERIENCES));
    selected
}

/// Retrieves the most relevant active global memories across all chats and projects.
/// Enforces a strict relevance gate (`overlap >= 1` or meta-recall prompt, plus universal
/// style/format `action_rule`s) and filters out low-quality autonomous memories on read.
pub fn retrieve_relevant_global_memories(
    db: &DatabaseManager,
    current_prompt: &str,
) -> Vec<UserBehavioralMemoryDto> {
    retrieve_relevant_global_memories_with_history(db, current_prompt, &[])
}

fn format_memory_section_line(item: &UserBehavioralMemoryDto, include_example: bool) -> String {
    if include_example {
        let example = item
            .example_response
            .as_deref()
            .map(|s| truncate_chars(s, 140))
            .unwrap_or_default();
        return if example.is_empty() {
            format!("- {}\n", truncate_chars(&item.behavior_rule, 140))
        } else {
            format!(
                "- {} -> Эталон: «{}»\n",
                truncate_chars(&item.trigger_context, 60),
                example
            )
        };
    }
    let has_trigger = !item.trigger_context.trim().is_empty();
    let cap = match (item.kind.as_str(), has_trigger) {
        ("anti_pattern", _) => 420,
        ("learned_fact", false) => 300,
        ("learned_fact", true) => 280,
        (_, false) => 180,
        (_, true) => 160,
    };
    if !has_trigger {
        format!("- {}\n", truncate_chars(&item.behavior_rule, cap))
    } else {
        format!(
            "- [{}]: {}\n",
            truncate_chars(&item.trigger_context, 48),
            truncate_chars(&item.behavior_rule, cap)
        )
    }
}

fn append_memory_section(
    out: &mut String,
    header: &str,
    items: &[&UserBehavioralMemoryDto],
    include_example: bool,
) {
    if items.is_empty() {
        return;
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out.push_str(header);
    out.push('\n');
    for item in items {
        let line = format_memory_section_line(item, include_example);
        if out.chars().count() + line.chars().count() > MAX_MEMORY_BLOCK_CHARS {
            break;
        }
        out.push_str(&line);
    }
}

fn take_memories_matching(
    memories: &[UserBehavioralMemoryDto],
    limit: usize,
    predicate: impl Fn(&UserBehavioralMemoryDto) -> bool,
) -> Vec<&UserBehavioralMemoryDto> {
    memories
        .iter()
        .filter(|m| predicate(m))
        .take(limit)
        .collect()
}

/// Formats selected global memories into a compact system-prompt block grouped by category:
/// critic anti-patterns (highest priority), action rules, learned facts, successful patterns,
/// and positive experiences.
pub fn format_global_memory_block(memories: &[UserBehavioralMemoryDto]) -> String {
    if memories.is_empty() {
        return String::new();
    }

    let anti_patterns =
        take_memories_matching(memories, MAX_ANTI_PATTERNS, |m| m.kind == "anti_pattern");
    let rules = take_memories_matching(memories, MAX_ACTION_RULES, |m| {
        !matches!(
            m.kind.as_str(),
            "anti_pattern" | "positive_experience" | "learned_fact" | "successful_pattern"
        )
    });
    let facts = take_memories_matching(memories, MAX_LEARNED_FACTS, |m| m.kind == "learned_fact");
    let patterns = take_memories_matching(memories, MAX_SUCCESSFUL_PATTERNS, |m| {
        m.kind == "successful_pattern"
    });
    let experiences = take_memories_matching(memories, MAX_POSITIVE_EXPERIENCES, |m| {
        m.kind == "positive_experience"
    });

    let mut out = String::new();
    append_memory_section(
        &mut out,
        "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ (НАКАЗАНИЯ КРИТИКА) — НЕ ПОВТОРЯЙ!]",
        &anti_patterns,
        false,
    );
    append_memory_section(
        &mut out,
        "[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]",
        &rules,
        false,
    );
    append_memory_section(&mut out, "[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]", &facts, false);
    append_memory_section(&mut out, "[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]", &patterns, false);
    append_memory_section(
        &mut out,
        "[УДАЧНЫЙ ОПЫТ (ЭТАЛОНЫ ПОВЕДЕНИЯ, КОТОРЫЕ ПОНРАВИЛИСЬ ПОЛЬЗОВАТЕЛЮ)]",
        &experiences,
        true,
    );

    out.trim_end().to_string()
}

/// Extracts the `[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ ...]` section (if present) from a formatted
/// global memory block, stopping before the next `[...]` section header or end of input.
pub fn extract_anti_pattern_section(global_memory_block: &str) -> Option<String> {
    const ANTI_HEADER_PREFIX: &str = "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ";
    let start_idx = global_memory_block.find(ANTI_HEADER_PREFIX)?;
    let tail = &global_memory_block[start_idx..];

    let mut lines = Vec::new();
    for (idx, line) in tail.lines().enumerate() {
        let trimmed = line.trim();
        if idx > 0 && trimmed.starts_with('[') && trimmed.ends_with(']') {
            break;
        }
        lines.push(line);
    }

    let extracted = lines.join("\n").trim().to_string();
    if extracted.lines().count() <= 1 {
        return None;
    }
    Some(extracted)
}

/// Extracts a normalized city name mentioned in a behavioral rule (e.g. "г. Новосибирск",
/// "в Новосибирске"). Lowercase non-city nouns like "в формате" are ignored.
fn extract_city_from_rule(rule_text: &str) -> Option<String> {
    extract_city_from_text(rule_text)
}

/// Formats a `NaiveDate` in Russian long form (e.g. `29 декабря 2026`).
fn format_ru_date_long(date: NaiveDate) -> String {
    let month_idx = (date.month0() as usize).min(RU_MONTHS_GENITIVE.len() - 1);
    format!(
        "{} {} {}",
        date.day(),
        RU_MONTHS_GENITIVE[month_idx],
        date.year()
    )
}

/// Returns a compact Russian calendar anchor for the system/user prompt:
/// `Сегодня: 27 декабря 2026 (27.12.2026); Завтра: 28 декабря 2026; Послезавтра: 29 декабря 2026`.
pub fn format_ru_date_anchor(now: NaiveDate) -> String {
    let today_long = format_ru_date_long(now);
    let today_short = now.format("%d.%m.%Y");
    let tomorrow_long = now
        .checked_add_days(Days::new(1))
        .map(format_ru_date_long)
        .unwrap_or_else(|| today_long.clone());
    let day_after_long = now
        .checked_add_days(Days::new(2))
        .map(format_ru_date_long)
        .unwrap_or_else(|| tomorrow_long.clone());
    format!(
        "Сегодня: {today_long} ({today_short}); Завтра: {tomorrow_long}; Послезавтра: {day_after_long}"
    )
}

fn has_explicit_date_with_year(text: &str) -> bool {
    let has_year = text
        .split(|c: char| !c.is_ascii_digit())
        .filter(|tok| tok.len() == 4)
        .filter_map(|tok| tok.parse::<i32>().ok())
        .any(|y| (1900..=2099).contains(&y));
    if !has_year {
        return false;
    }
    let has_dotted = Regex::new(r"\b\d{1,2}\.\d{1,2}\.\d{4}\b")
        .ok()
        .is_some_and(|re| re.is_match(text));
    if has_dotted {
        return true;
    }
    Regex::new(r"(?i)\b\d{1,2}\s+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)")
        .ok()
        .is_some_and(|re| re.is_match(text))
}

fn replace_in_days_offset(text: &str, now: NaiveDate) -> String {
    let Ok(re_in_days) = Regex::new(r"(?i)(?:\bна\s+)?\bчерез\s+(\d{1,2})\s+д(?:ень|ня|ней)\b")
    else {
        return text.to_string();
    };
    let Some(n) = re_in_days
        .captures(text)
        .and_then(|caps| caps.get(1))
        .and_then(|m| m.as_str().parse::<u64>().ok())
        .filter(|&n| (1..=14).contains(&n))
    else {
        return text.to_string();
    };
    let Some(target) = now.checked_add_days(Days::new(n)) else {
        return text.to_string();
    };
    let repl = format_ru_date_long(target);
    re_in_days.replace(text, repl.as_str()).to_string()
}

/// Replaces relative Russian dates ("сегодня", "завтра", "послезавтра", "через N дня/дней" for 1..=14)
/// with concrete `DD месяца YYYY` dates relative to `now`, unless an explicit date + 4-digit year
/// is already present in `query`.
pub fn resolve_relative_dates_in_query(query: &str, now: NaiveDate) -> String {
    let trimmed = query.trim();
    if trimmed.is_empty() || has_explicit_date_with_year(trimmed) {
        return trimmed.to_string();
    }

    let mut out = replace_in_days_offset(trimmed, now);
    let fixed_offsets: &[(&str, u64)] = &[
        (r"(?i)(?:\bна\s+)?\bпослезавтра\b", 2),
        (r"(?i)(?:\bна\s+)?\bзавтра\b", 1),
        (r"(?i)(?:\bна\s+)?\bсегодня\b", 0),
    ];
    for (pat, offset) in fixed_offsets {
        let Ok(re) = Regex::new(pat) else {
            continue;
        };
        if !re.is_match(&out) {
            continue;
        }
        if let Some(target) = now.checked_add_days(Days::new(*offset)) {
            let repl = format_ru_date_long(target);
            out = re.replace(&out, repl.as_str()).to_string();
        }
    }

    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Strips conversational Russian request prefixes ("расскажи о", "подскажи", "какая сейчас", ...)
/// and normalizes weather noun inflections so search queries are clean and crisp.
fn clean_conversational_query_noise(raw: &str) -> String {
    let mut cleaned = raw.trim().to_string();
    let prefixes = [
        r"(?i)^(?:а\s+)?расскажи\s+мне\s+(?:о|об|про)\s+",
        r"(?i)^(?:а\s+)?расскажи\s+(?:о|об|про)\s+",
        r"(?i)^(?:а\s+)?расскажи\s+",
        r"(?i)^(?:а\s+)?подскажи\s+мне\s+",
        r"(?i)^(?:а\s+)?подскажи\s+",
        r"(?i)^(?:а\s+)?скажи\s+мне\s+",
        r"(?i)^(?:а\s+)?скажи\s+",
        r"(?i)^(?:а\s+)?какая\s+сейчас\s+",
        r"(?i)^(?:а\s+)?какой\s+сейчас\s+",
        r"(?i)^(?:а\s+)?какая\s+",
        r"(?i)^(?:а\s+)?какой\s+",
    ];
    for _ in 0..2 {
        for pat in prefixes {
            if let Ok(re) = Regex::new(pat) {
                cleaned = re.replace(&cleaned, "").trim().to_string();
            }
        }
    }
    if let Ok(re_weather) = Regex::new(r"(?i)\bпогод[еу]\b") {
        cleaned = re_weather.replace_all(&cleaned, "погода").to_string();
    }
    let normalized = cleaned
        .trim_matches(['.', ',', ';', ':', '!', '?'])
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if normalized.is_empty() {
        raw.trim().to_string()
    } else {
        normalized
    }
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

fn insert_city_into_query(query: &str, city: &str) -> String {
    let lower = query.to_lowercase();
    if lower == "погода" {
        return format!("{query} {city}");
    }
    if let Some(rest) = query
        .strip_prefix("погода ")
        .or_else(|| query.strip_prefix("Погода "))
    {
        return format!("погода {city} {rest}");
    }
    format!("{query} {city}")
}

fn resolve_city_from_memory_or_history(
    mem: &UserBehavioralMemoryDto,
    history: &[ChatHistoryMessage],
) -> Option<String> {
    extract_city_from_rule(&mem.behavior_rule).or_else(|| {
        if has_city_anaphora(&mem.behavior_rule.to_lowercase()) {
            extract_recent_city_from_history(history)
        } else {
            None
        }
    })
}

fn has_explicit_city_in_query(query: &str) -> bool {
    if extract_city_from_text(query).is_some() {
        return true;
    }
    let lower = query.to_lowercase();
    const NON_CITY_LOCATIVE: &[&str] = &[
        "списке",
        "поиске",
        "диске",
        "запуске",
        "выпуске",
        "отпуске",
        "маске",
        "доске",
        "краске",
        "полоске",
        "подписке",
        "переписке",
        "записке",
        "пропуске",
        "городе",
        "огороде",
        "торге",
    ];
    let Ok(re) = Regex::new(r"(?i)\bв\s+([а-яё-]{4,28})\b") else {
        return false;
    };
    for caps in re.captures_iter(&lower) {
        let Some(word) = caps.get(1).map(|m| m.as_str()) else {
            continue;
        };
        if NON_CITY_LOCATIVE.contains(&word) {
            continue;
        }
        if word.ends_with("ске")
            || word.ends_with("рге")
            || word.ends_with("граде")
            || word.ends_with("городе")
        {
            return true;
        }
    }
    false
}

fn apply_memory_rule_to_query(
    mem: &UserBehavioralMemoryDto,
    history: &[ChatHistoryMessage],
    enriched: &mut String,
    added_city: &mut bool,
    need_today_date: &mut bool,
) {
    if !*added_city {
        if let Some(city) = resolve_city_from_memory_or_history(mem, history) {
            let city_stem = word_stem(&city.to_lowercase());
            if !enriched.to_lowercase().contains(&city_stem) {
                *enriched = insert_city_into_query(enriched, &city);
            }
            *added_city = true;
        }
    }
    let rule_lower = mem.behavior_rule.to_lowercase();
    if rule_lower.contains("текущую дату")
        || rule_lower.contains("текущая дата")
        || rule_lower.contains("календар")
    {
        *need_today_date = true;
    }
}

/// Enriches a web search query using saved global memories, recent chat history (for legacy
/// unresolved anaphora), and concrete Russian dates relative to `now`.
/// Explicitly mentioned cities in `raw_query` are always respected and never overridden.
pub fn enrich_web_query_with_memories_and_history(
    raw_query: &str,
    memories: &[UserBehavioralMemoryDto],
    history: &[ChatHistoryMessage],
    now: NaiveDate,
) -> String {
    let trimmed = raw_query.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let cleaned = clean_conversational_query_noise(trimmed);
    let mut added_city = has_explicit_city_in_query(&cleaned);
    let mut enriched = resolve_relative_dates_in_query(&cleaned, now);
    let already_has_date = has_explicit_date_with_year(&enriched);

    let query_stems: BTreeSet<String> = extract_keywords(&cleaned)
        .into_iter()
        .map(|w| word_stem(&w))
        .collect();
    let mut need_today_date = false;

    for mem in memories {
        if matches!(mem.kind.as_str(), "positive_experience" | "anti_pattern")
            || !query_matches_memory_topic(&query_stems, mem)
        {
            continue;
        }
        apply_memory_rule_to_query(
            mem,
            history,
            &mut enriched,
            &mut added_city,
            &mut need_today_date,
        );
    }

    if need_today_date && !already_has_date {
        let today = now.format("%d.%m.%Y").to_string();
        if !enriched.contains(&today) {
            enriched.push(' ');
            enriched.push_str(&today);
        }
    }

    enriched
}

/// Enriches a web search query using saved global behavioral memories (backward-compatible wrapper).
pub fn enrich_web_query_with_memories(
    raw_query: &str,
    memories: &[UserBehavioralMemoryDto],
) -> String {
    enrich_web_query_with_memories_and_history(
        raw_query,
        memories,
        &[],
        chrono::Local::now().date_naive(),
    )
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

#[tauri::command]
pub fn cmd_ingest_external_critic_report(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    report: ExternalCriticReport,
) -> Result<CriticPenaltyResult, String> {
    ingest_external_critic_report(&db_manager, report)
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

    #[test]
    fn normalize_ru_city_nominative_handles_known_cases_and_general_endings() {
        let cases = [
            ("Новосибирске", "Новосибирск"),
            ("Новосибирска", "Новосибирск"),
            ("Новосибирску", "Новосибирск"),
            ("Москве", "Москва"),
            ("Москвы", "Москва"),
            ("Санкт-Петербурге", "Санкт-Петербург"),
            ("Санкт-Петербурга", "Санкт-Петербург"),
            ("Казани", "Казань"),
            ("Екатеринбурге", "Екатеринбург"),
            ("Краснодаре", "Краснодар"),
            ("Нижнем Новгороде", "Нижний Новгород"),
            ("Ростове-на-Дону", "Ростов-на-Дону"),
            ("Тюмени", "Тюмень"),
            ("Перми", "Пермь"),
            ("Томске", "Томск"),
            ("Омске", "Омск"),
            ("Красноярске", "Красноярск"),
            ("Самаре", "Самара"),
            ("Уфе", "Уфа"),
            ("Воронеже", "Воронеж"),
            ("Калининграде", "Калининград"),
            ("Сочи", "Сочи"),
            ("Алматы", "Алматы"),
            ("Минске", "Минск"),
            ("Киеве", "Киев"),
            // General capitalized ending rules (-ске/-рге/-де/-не/-ве)
            ("Мурманске", "Мурманск"),
            ("Оренбурге", "Оренбург"),
            ("Белгороде", "Белгород"),
            ("Кургане", "Курган"),
            ("Тамбове", "Тамбов"),
        ];
        for (input, expected) in cases {
            assert_eq!(
                normalize_ru_city_nominative(input),
                expected,
                "failed for {input}"
            );
        }
    }

    #[test]
    fn resolve_relative_dates_and_anchor_format() {
        let now = NaiveDate::from_ymd_opt(2026, 12, 27).expect("valid date");

        assert_eq!(
            format_ru_date_anchor(now),
            "Сегодня: 27 декабря 2026 (27.12.2026); Завтра: 28 декабря 2026; Послезавтра: 29 декабря 2026"
        );
        assert_eq!(
            resolve_relative_dates_in_query("погода сегодня", now),
            "погода 27 декабря 2026"
        );
        assert_eq!(
            resolve_relative_dates_in_query("погода на завтра", now),
            "погода 28 декабря 2026"
        );
        assert_eq!(
            resolve_relative_dates_in_query("погода на послезавтра", now),
            "погода 29 декабря 2026"
        );
        assert_eq!(
            resolve_relative_dates_in_query("погода через 3 дня", now),
            "погода 30 декабря 2026"
        );
        assert_eq!(
            resolve_relative_dates_in_query("погода 29 декабря 2026", now),
            "погода 29 декабря 2026"
        );
    }

    #[test]
    fn four_turn_screenshot_scenario_anaphora_dates_and_other_city_override() {
        let (_dir, db) = create_test_db();
        let now = NaiveDate::from_ymd_opt(2026, 12, 27).expect("valid date");

        // Turn 1: User asks weather in Novosibirsk
        let history_after_t1 = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Какая сегодня погода в Новосибирске?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "<think>Посмотрим Москву или Новосибирск</think>В Новосибирске сегодня -12°C, облачно.".to_string(),
            },
        ];
        assert_eq!(
            extract_recent_city_from_history(&history_after_t1),
            Some("Новосибирск".to_string())
        );

        // Turn 2: Pure memory configuration with demonstrative anaphora ("именно в этом городе")
        let t2_prompt = "Запомни , когда я буду спрашивать погоду ты называешь мне погоду именно в этом городе если я не указал другой город. Понял?";
        assert!(is_pure_memory_configuration_turn(
            t2_prompt,
            &history_after_t1
        ));

        let (kind, trigger, rule) =
            extract_memory_instruction_with_history(t2_prompt, &history_after_t1)
                .expect("should extract rule with resolved city");
        assert_eq!(kind, "action_rule");
        assert_eq!(trigger, "погода");
        assert!(
            rule.contains("в г. Новосибирск"),
            "anaphora must be resolved to concrete city, got: {rule}"
        );
        assert!(
            !rule.to_lowercase().contains("этом городе"),
            "anaphora must be replaced, got: {rule}"
        );

        let saved = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind,
                trigger_context: trigger,
                behavior_rule: rule,
                example_response: None,
                keywords: None,
            },
        )
        .expect("save resolved rule");

        // Turn 3: User asks weather for day after tomorrow without city -> Новосибирск + 29 декабря 2026
        let q_t3 = enrich_web_query_with_memories_and_history(
            "Расскажи о погоде на послезавтра",
            std::slice::from_ref(&saved),
            &history_after_t1,
            now,
        );
        assert_eq!(q_t3, "погода Новосибирск 29 декабря 2026");

        // Turn 4: User specifies another city ("в Казани завтра") -> MUST respect Kazan and NOT add Novosibirsk
        let q_t4 = enrich_web_query_with_memories_and_history(
            "какая погода в казани завтра",
            std::slice::from_ref(&saved),
            &history_after_t1,
            now,
        );
        assert!(q_t4.contains("казани"), "got: {q_t4}");
        assert!(q_t4.contains("28 декабря 2026"), "got: {q_t4}");
        assert!(
            !q_t4.to_lowercase().contains("новосибирск"),
            "must NOT override explicit city Kazan with Novosibirsk: {q_t4}"
        );
    }

    #[test]
    fn legacy_unresolved_anaphora_in_db_falls_back_to_history() {
        let now = NaiveDate::from_ymd_opt(2026, 12, 27).expect("valid date");
        let legacy_mem = UserBehavioralMemoryDto {
            id: "legacy-1".to_string(),
            kind: "action_rule".to_string(),
            trigger_context: "погода".to_string(),
            behavior_rule: "Когда спрашиваю про погоду — показывай погоду именно в этом городе"
                .to_string(),
            example_response: None,
            keywords: vec!["погода".to_string(), "городе".to_string()],
            confidence_score: 1.0,
            used_count: 0,
            is_active: true,
            created_at: String::new(),
            updated_at: String::new(),
        };
        let history = vec![ChatHistoryMessage {
            role: "user".to_string(),
            content: "А какая погода в Томске?".to_string(),
        }];

        let enriched = enrich_web_query_with_memories_and_history(
            "погода на завтра",
            &[legacy_mem],
            &history,
            now,
        );
        assert_eq!(enriched, "погода Томск 28 декабря 2026");
    }

    #[test]
    fn extended_triggers_patterns_positive_feedback_and_memory_sections() {
        // Extended positive feedback + negation guards
        for praise in [
            "Огонь!",
            "В точку!",
            "Годно сделано",
            "База!",
            "Зашло отлично",
            "Пушка!",
            "Отличное решение",
            "Круто зашло",
        ] {
            assert!(
                detect_positive_feedback(praise),
                "expected positive for: {praise}"
            );
        }
        for neg in [
            "Не огонь вообще",
            "Не зашло",
            "Не годно",
            "Не пушка",
            "Не в точку",
        ] {
            assert!(
                !detect_positive_feedback(neg),
                "expected negative guard for: {neg}"
            );
        }

        // Pattern & extended triggers
        let (pat_kind, _trig, pat_rule) = extract_memory_instruction_with_history(
            "Бери на вооружение: для SQLite транзакций используй BEGIN IMMEDIATE",
            &[],
        )
        .expect("pattern trigger");
        assert_eq!(pat_kind, "successful_pattern");
        assert!(pat_rule.contains("BEGIN IMMEDIATE"));

        let (rule_kind, stack_trig, _) = extract_memory_instruction_with_history(
            "Учти, что мой стек — Rust + Tauri + React",
            &[],
        )
        .expect("stack trigger");
        assert_eq!(rule_kind, "action_rule");
        assert_eq!(stack_trig, "стек пользователя");

        // Mixed memory + direct live question is NOT a pure config turn
        assert!(!is_pure_memory_configuration_turn(
            "Запомни, мой город Новосибирск, и какая сейчас погода?",
            &[]
        ));

        // Format sections for action_rule + learned_fact + successful_pattern
        let items = vec![
            UserBehavioralMemoryDto {
                id: "1".to_string(),
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "Показывай погоду в г. Новосибирск".to_string(),
                example_response: None,
                keywords: vec![],
                confidence_score: 1.0,
                used_count: 0,
                is_active: true,
                created_at: String::new(),
                updated_at: String::new(),
            },
            UserBehavioralMemoryDto {
                id: "2".to_string(),
                kind: "learned_fact".to_string(),
                trigger_context: "rx580".to_string(),
                behavior_rule: "Бюджет VRAM на RX 580 <= 7500 МБ".to_string(),
                example_response: None,
                keywords: vec![],
                confidence_score: 1.0,
                used_count: 0,
                is_active: true,
                created_at: String::new(),
                updated_at: String::new(),
            },
            UserBehavioralMemoryDto {
                id: "3".to_string(),
                kind: "successful_pattern".to_string(),
                trigger_context: "sqlite".to_string(),
                behavior_rule: "Используй BEGIN IMMEDIATE вместо FOR UPDATE".to_string(),
                example_response: None,
                keywords: vec![],
                confidence_score: 1.0,
                used_count: 0,
                is_active: true,
                created_at: String::new(),
                updated_at: String::new(),
            },
        ];
        let block = format_global_memory_block(&items);
        assert!(
            block.contains("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]")
        );
        assert!(block.contains("[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]"));
        assert!(block.contains("[УДАЧНЫЕ ПАТТЕРНЫ И ЭТАЛОНЫ]"));
        assert!(block.contains("RX 580"));
        assert!(block.contains("BEGIN IMMEDIATE"));
    }

    #[test]
    fn extract_city_ignores_lowercase_weather_phrase_and_enriches_with_remembered_city() {
        assert_eq!(extract_city_from_text("Какая погода в выходные?"), None);
        assert_eq!(
            extract_city_from_text("Какая погода в Саратове?"),
            Some("Саратов".to_string())
        );

        let memories = vec![UserBehavioralMemoryDto {
            id: "mem-nsk".to_string(),
            kind: "action_rule".to_string(),
            trigger_context: "погода".to_string(),
            behavior_rule: "Когда спрашиваю про погоду — показывай в г. Новосибирск".to_string(),
            example_response: None,
            keywords: vec!["погода".to_string(), "новосибирск".to_string()],
            confidence_score: 1.0,
            used_count: 0,
            is_active: true,
            created_at: String::new(),
            updated_at: String::new(),
        }];
        let today = NaiveDate::from_ymd_opt(2026, 12, 27).expect("valid date");
        let enriched = enrich_web_query_with_memories_and_history(
            "Какая погода в выходные?",
            &memories,
            &[],
            today,
        );
        assert!(
            enriched.contains("Новосибирск"),
            "remembered city must be substituted when phrase has lowercase noun: {enriched}"
        );
    }

    #[test]
    fn persist_research_conclusion_saves_cli_flags_and_recalls_across_chats() {
        let (_dir, db) = create_test_db();
        let prompt = "Найди в интернете актуальные параметры запуска llama.cpp с KV-кэшем q8_0 \
                      на видеокарте 8 ГБ VRAM (AMD RX 580) и запомни главный вывод на будущее.";
        let reply = "<think>Сведу все CLI-флаги из документации.</think>\n\
                     ### Оптимальные параметры llama.cpp для AMD RX 580 (8 ГБ VRAM)\n\
                     Для стабильной работы без OOM на 8 ГБ видеопамяти используйте квантование KV-кэша:\n\
                     | Флаг | Значение | Назначение |\n\
                     |---|---|---|\n\
                     | `--cache-type-k` | `q8_0` | Сжатие K-кэша в 2 раза |\n\
                     | `--cache-type-v` | `q8_0` | Сжатие V-кэша в 2 раза |\n\
                     | `-fa` | `auto` | Flash Attention для квантизованного V-кэша |\n\
                     | `-ub` | `256` | Снижение пикового VRAM буфера |";

        // When explicit <remember> tags already persisted, do NOT create a duplicate
        assert!(!persist_research_conclusion_if_requested(
            &db, prompt, reply, 1
        ));
        assert!(list_active_user_memories(&db)
            .expect("list empty")
            .is_empty());

        // When rem == 0, fallback persists a compact learned_fact preserving CLI flags
        assert!(persist_research_conclusion_if_requested(
            &db, prompt, reply, 0
        ));

        let all = list_active_user_memories(&db).expect("list after persist");
        assert_eq!(all.len(), 1);
        let saved = &all[0];
        assert_eq!(saved.kind, "learned_fact");
        assert!(
            !saved.behavior_rule.contains("<think>") && !saved.behavior_rule.contains("|---|"),
            "digest must strip think tags and table borders: {}",
            saved.behavior_rule
        );
        assert!(
            saved.behavior_rule.contains("--cache-type-k q8_0"),
            "digest must keep --cache-type-k q8_0: {}",
            saved.behavior_rule
        );
        assert!(
            saved.behavior_rule.contains("-fa auto"),
            "digest must keep -fa auto: {}",
            saved.behavior_rule
        );
        assert!(
            saved.keywords.iter().any(|k| k == "llama.cpp")
                && saved.keywords.iter().any(|k| k == "q8_0")
                && saved.keywords.iter().any(|k| k == "vram")
                && saved.keywords.iter().any(|k| k == "rx")
                && saved.keywords.iter().any(|k| k == "580"),
            "keywords must include technical tokens: {:?}",
            saved.keywords
        );

        // Fresh chat recall: query about llama.cpp and 8 GB VRAM must retrieve it
        let recalled = retrieve_relevant_global_memories(
            &db,
            "Напомни, какие параметры запуска llama.cpp ты запомнил для 8 ГБ VRAM и 9B модели?",
        );
        assert_eq!(recalled.len(), 1);
        assert_eq!(recalled[0].id, saved.id);
        let formatted = format_global_memory_block(&recalled);
        assert!(formatted.contains("--cache-type-k q8_0"));
        assert!(formatted.contains("-fa auto"));
    }

    #[test]
    fn low_quality_autonomous_memory_filter_rejects_noise_and_keeps_valid_rules() {
        // Snake/kebab identifier blobs & short rules
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "novosibirsk weather dec 31",
            "synthesize_weather_forecast_conflict_resolution"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "no_tavily_key_forecast",
            "no_tavily_key_forecast"
        ));
        assert!(is_low_quality_autonomous_memory(
            "successful_pattern",
            "short",
            "ok now"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "one word",
            "a b c d e f"
        ));

        // Ephemeral API / Tavily key errors
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "no_tavily_key_forecast",
            "When Tavily key is missing, do not hallucinate forecasts; either return historical normals"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "веб-поиск",
            "Если tavily-ключа нет, используй кэш"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "web",
            "When api key missing fallback to static answer"
        ));

        // Ephemeral single-day dated weather note in learned_fact
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "novosibirsk weather dec 31",
            "In Novosibirsk on Dec 31 temperature is -15C with light snow"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "погода 31 декабря",
            "В Новосибирске 31 декабря ожидается -12 градусов"
        ));

        // Valid technical facts, patterns, and weather action rules must pass
        assert!(!is_low_quality_autonomous_memory(
            "learned_fact",
            "rx580 vram",
            "Потолок VRAM на RX 580: <= 7500 МБ"
        ));
        assert!(!is_low_quality_autonomous_memory(
            "successful_pattern",
            "sqlite",
            "Используй BEGIN IMMEDIATE для транзакций записи"
        ));
        assert!(!is_low_quality_autonomous_memory(
            "action_rule",
            "погода",
            "Когда спрашиваю про погоду — показывай погоду в г. Новосибирск"
        ));
    }

    #[test]
    fn casual_greeting_isolates_memories_and_heals_legacy_garbage_on_read() {
        let (_dir, db) = create_test_db();

        // Seed exact 4 entries from real app_state.db + global style rule + narrow topic rule + valid fact/pattern/experience
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "погода в Новосибирске. Добро?".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save weather rule 1");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "когда я буду спрашивать погоду, называй погоду в г. Новосибирск"
                    .to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save weather rule 2");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "learned_fact".to_string(),
                trigger_context: "novosibirsk weather dec 31".to_string(),
                behavior_rule: "synthesize_weather_forecast_conflict_resolution".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save garbage fact 1");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "learned_fact".to_string(),
                trigger_context: "no_tavily_key_forecast".to_string(),
                behavior_rule: "When Tavily key is missing, do not hallucinate forecasts; either return historical normals".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save garbage fact 2");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "стиль".to_string(),
                behavior_rule: "отвечай кратко и без ссылок".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save global style rule");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "питон".to_string(),
                behavior_rule: "Используй uv для Python-проектов".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save python rule");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "learned_fact".to_string(),
                trigger_context: "rx580 vram".to_string(),
                behavior_rule: "Потолок VRAM на RX 580: <= 7500 МБ".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save valid fact");
        save_positive_experience(&db, "Погода сегодня?", "В Новосибирске -12°C, ясно.")
            .expect("save positive experience");

        // 1. Casual greeting: MUST return ONLY the universal style rule
        let greeting_memories = retrieve_relevant_global_memories(&db, "Привет, бро! Калай?");
        assert_eq!(greeting_memories.len(), 1, "got: {greeting_memories:?}");
        assert_eq!(greeting_memories[0].trigger_context, "стиль");
        let greeting_block = format_global_memory_block(&greeting_memories);
        let lower_block = greeting_block.to_lowercase();
        assert!(!lower_block.contains("novosibirsk"));
        assert!(!lower_block.contains("dec 31"));
        assert!(!lower_block.contains("tavily"));
        assert!(!lower_block.contains("погода"));
        assert!(!lower_block.contains("новосибирск"));
        assert!(!lower_block.contains("питон"));
        assert!(greeting_block.contains("отвечай кратко и без ссылок"));

        // 2. Weather query: retrieves weather action_rules + style rule, filters out garbage learned_facts
        let weather_memories =
            retrieve_relevant_global_memories(&db, "Какая погода на послезавтра?");
        let weather_block = format_global_memory_block(&weather_memories);
        assert!(weather_block.contains("Новосибирск"));
        assert!(weather_block.contains("отвечай кратко и без ссылок"));
        assert!(!weather_block.contains("synthesize_weather_forecast_conflict_resolution"));
        assert!(!weather_block.to_lowercase().contains("tavily"));
        assert!(weather_memories.iter().all(|m| m.kind != "learned_fact"));

        // 3. Meta recall query: recalls legitimate rules & valid facts, still filters garbage
        let recall_memories = retrieve_relevant_global_memories(&db, "Что ты запомнил?");
        let recall_block = format_global_memory_block(&recall_memories);
        assert!(recall_block.contains("Новосибирск"));
        assert!(recall_block.contains("RX 580"));
        assert!(!recall_block.contains("synthesize_weather_forecast_conflict_resolution"));
        assert!(!recall_block.to_lowercase().contains("tavily"));
    }

    #[test]
    fn reviewer_regressions_technical_facts_redis_keys_style_roundtrip_and_followup() {
        // BLOCKER-1: technical temperature / decimal floats must NOT be mistaken for weather dates
        assert!(!is_low_quality_autonomous_memory(
            "learned_fact",
            "qwen3 sampling",
            "Для Qwen3-Coder используй temperature 0.25 и repeat_penalty 1.12"
        ));
        assert!(!is_low_quality_autonomous_memory(
            "learned_fact",
            "rx580 thermal",
            "При температуре RX 580 выше 75.5C снижай частоты"
        ));
        assert!(!has_specific_calendar_date("temperature 0.25 penalty 1.12"));
        assert!(!has_specific_calendar_date("gpu 75.5c python 3.11"));
        assert!(has_specific_calendar_date("погода 31.12.2026"));
        assert!(has_specific_calendar_date("погода 31.12"));
        assert!(has_specific_calendar_date("погода 1.12.2026"));
        assert!(has_specific_calendar_date("forecast 2026-12-31"));

        // BLOCKER-2: Redis / HashMap "ключа нет" must pass, while explicit API key errors are blocked
        assert!(!is_low_quality_autonomous_memory(
            "learned_fact",
            "redis cache",
            "Если ключа нет в кэше Redis, читай из SQLite"
        ));
        assert!(!is_low_quality_autonomous_memory(
            "successful_pattern",
            "rust hashmap",
            "Когда ключа нет в HashMap, используй entry().or_insert()"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "web search",
            "Если api-ключа нет, верни исторические нормы"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "web search",
            "Если api ключа нет, не галлюцинируй прогноз"
        ));

        // MAJOR-1: auto-captured general style instruction gets universal trigger and recalls on greeting
        let (_dir, db) = create_test_db();
        let (kind, trigger, rule) =
            extract_memory_instruction_with_history("Всегда отвечай кратко и по делу", &[])
                .expect("should extract style rule");
        assert_eq!(kind, "action_rule");
        assert_eq!(trigger, "стиль общения");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind,
                trigger_context: trigger,
                behavior_rule: rule,
                example_response: None,
                keywords: None,
            },
        )
        .expect("save auto-captured style rule");

        // MINOR-1: "тонна" / "тоннель" must NOT match universal "тон", while "тональность" MUST
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "тоннель ssh".to_string(),
                behavior_rule: "Используй локальный портфорвардинг SSH".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save tunnel rule");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "тонна груза".to_string(),
                behavior_rule: "Считай вес в килограммах".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save ton rule");
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "Когда спрашиваю про погоду — показывай в г. Новосибирск"
                    .to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save weather rule");

        let on_greeting = retrieve_relevant_global_memories(&db, "Привет, бро! Калай?");
        assert_eq!(on_greeting.len(), 1, "got: {on_greeting:?}");
        assert!(on_greeting[0].behavior_rule.contains("кратко и по делу"));

        // BLOCKER-3: 2-turn elliptical follow-up ("Какая погода сегодня?" -> "А на послезавтра?")
        let history = vec![
            ChatHistoryMessage {
                role: "user".to_string(),
                content: "Какая погода сегодня?".to_string(),
            },
            ChatHistoryMessage {
                role: "assistant".to_string(),
                content: "В Новосибирске сегодня -12°C.".to_string(),
            },
        ];
        let followup =
            retrieve_relevant_global_memories_with_history(&db, "А на послезавтра?", &history);
        assert!(
            followup
                .iter()
                .any(|m| m.behavior_rule.contains("Новосибирск")),
            "follow-up must retrieve weather rule from history context: {followup:?}"
        );
        let greeting_with_hist =
            retrieve_relevant_global_memories_with_history(&db, "Привет, бро! Калай?", &history);
        assert_eq!(greeting_with_hist.len(), 1);
        assert!(!greeting_with_hist
            .iter()
            .any(|m| m.behavior_rule.contains("Новосибирск")));
    }

    #[test]
    fn external_critic_report_records_escalates_demotes_and_isolates_anti_patterns() {
        let (_dir, db) = create_test_db();

        // 1. Validation rejects non-finite and out-of-range scores
        let make_report = |score: f64| ExternalCriticReport {
            task_domain: "sqlite".to_string(),
            user_prompt: "Сделай списание баланса в SQLite".to_string(),
            agent_reply_excerpt: "SELECT balance FROM accounts FOR UPDATE".to_string(),
            score_out_of_10: score,
            severity: None,
            failed_actions: vec!["Использовал SELECT FOR UPDATE в SQLite".to_string()],
            dead_end_paths: vec!["Передавал raw format! в SQL".to_string()],
            required_correction: "Используй BEGIN IMMEDIATE и параметры ?1".to_string(),
            critic_source: "external_eval_judge".to_string(),
        };
        assert!(ingest_external_critic_report(&db, make_report(f64::NAN)).is_err());
        assert!(ingest_external_critic_report(&db, make_report(-0.5)).is_err());
        assert!(ingest_external_critic_report(&db, make_report(10.5)).is_err());

        // 2. High score >= 8.5 with empty failures/dead_end_paths does NOT penalize
        let ok_res = ingest_external_critic_report(
            &db,
            ExternalCriticReport {
                task_domain: "sqlite".to_string(),
                user_prompt: "Ок".to_string(),
                agent_reply_excerpt: "Готово".to_string(),
                score_out_of_10: 9.0,
                severity: None,
                failed_actions: vec![],
                dead_end_paths: vec![],
                required_correction: String::new(),
                critic_source: "external_eval_judge".to_string(),
            },
        )
        .expect("high score report");
        assert!(!ok_res.penalized);
        assert_eq!(ok_res.anti_patterns_recorded, 0);
        assert_eq!(ok_res.demoted_patterns, 0);

        // 3. Seed conflicting successful_pattern + positive_experience AND unrelated pattern
        let conflicting_pat = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "successful_pattern".to_string(),
                trigger_context: "sqlite".to_string(),
                behavior_rule: "Для SQLite используй SELECT FOR UPDATE".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("seed conflicting pattern");
        let unrelated_pat = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "successful_pattern".to_string(),
                trigger_context: "css grid".to_string(),
                behavior_rule: "Используй subgrid для выравнивания карточек".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("seed unrelated pattern");
        save_positive_experience(
            &db,
            "Как делать SQLite блокировки?",
            "Можно использовать SELECT FOR UPDATE в SQLite.",
        )
        .expect("seed conflicting experience");

        // 4. Critical report (< 6.0): records anti_patterns with weight 4.0 and demotes/deactivates conflicts
        let pen1 = ingest_external_critic_report(&db, make_report(4.5)).expect("critical report");
        assert!(pen1.penalized);
        assert_eq!(pen1.effective_severity, "critical");
        assert!((pen1.penalty_weight - 4.0).abs() < 1e-6);
        assert_eq!(pen1.anti_patterns_recorded, 2);
        assert_eq!(pen1.demoted_patterns, 2);

        let active_after_pen1 = list_active_user_memories(&db).expect("list active");
        // Conflicting pattern & experience had confidence 1.0 - 1.5 -> 0.0 <= 0.1 -> deactivated!
        assert!(!active_after_pen1.iter().any(|m| m.id == conflicting_pat.id));
        assert!(active_after_pen1.iter().any(|m| m.id == unrelated_pat.id));
        let first_ap = active_after_pen1
            .iter()
            .find(|m| m.id == pen1.recorded_ids[0])
            .expect("first anti_pattern must exist");
        assert_eq!(first_ap.kind, "anti_pattern");
        assert!((first_ap.confidence_score - 4.0).abs() < 1e-6);
        assert!(first_ap
            .behavior_rule
            .contains("[ШТРАФ КРИТИКА 4.5/10 | critical]"));
        assert!(first_ap.behavior_rule.contains("ВМЕСТО ЭТОГО:"));
        assert!(first_ap.behavior_rule.chars().count() <= 320);

        // 5. Repeat violation escalates confidence_score (4.0 -> 5.0) and deduplicates ID
        let pen2 = ingest_external_critic_report(&db, make_report(3.5)).expect("repeat report");
        assert_eq!(pen2.recorded_ids[0], pen1.recorded_ids[0]);
        let escalated = list_active_user_memories(&db)
            .expect("list after escalate")
            .into_iter()
            .find(|m| m.id == pen1.recorded_ids[0])
            .expect("escalated anti_pattern");
        assert!((escalated.confidence_score - 5.0).abs() < 1e-6);

        // 6. Add global action_rule and verify anti-patterns appear FIRST in relevant prompt & 0 leak on greeting
        save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "стиль".to_string(),
                behavior_rule: "Отвечай кратко и по делу".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("seed style rule");

        let sqlite_mem =
            retrieve_relevant_global_memories(&db, "Напиши транзакцию списания в SQLite");
        assert!(sqlite_mem.iter().any(|m| m.kind == "anti_pattern"));
        let block = format_global_memory_block(&sqlite_mem);
        let ap_pos = block
            .find("[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ (НАКАЗАНИЯ КРИТИКА) — НЕ ПОВТОРЯЙ!]")
            .expect("anti-pattern header must be present");
        let rules_pos = block
            .find("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]")
            .expect("global rules header must be present");
        assert!(
            ap_pos < rules_pos,
            "anti-patterns must appear BEFORE global rules:\n{block}"
        );

        let greeting_mem = retrieve_relevant_global_memories(&db, "Привет, бро!");
        assert!(
            greeting_mem.iter().all(|m| m.kind != "anti_pattern"),
            "casual greeting must NOT leak anti-patterns: {greeting_mem:?}"
        );

        // 7. Regression tests for MAJOR-1, MAJOR-2, MINOR-2
        // MINOR-2: whitespace-only failed_actions / dead_end_paths on score >= 8.5 do NOT penalize
        let blank_ok = ingest_external_critic_report(
            &db,
            ExternalCriticReport {
                task_domain: "sqlite".to_string(),
                user_prompt: "Ок".to_string(),
                agent_reply_excerpt: "Готово".to_string(),
                score_out_of_10: 9.0,
                severity: None,
                failed_actions: vec!["   ".to_string()],
                dead_end_paths: vec!["\t".to_string()],
                required_correction: String::new(),
                critic_source: "external_eval_judge".to_string(),
            },
        )
        .expect("whitespace failures report");
        assert!(!blank_ok.penalized);

        // MAJOR-1: short failure string (< 10 chars) must NOT substring-match an unrelated long anti_pattern
        let short_pen = ingest_external_critic_report(
            &db,
            ExternalCriticReport {
                task_domain: "sqlite".to_string(),
                user_prompt: "SQL".to_string(),
                agent_reply_excerpt: "raw".to_string(),
                score_out_of_10: 5.0,
                severity: None,
                failed_actions: vec!["SQL".to_string()],
                dead_end_paths: vec![],
                required_correction: "Используй ?1".to_string(),
                critic_source: "external_eval_judge".to_string(),
            },
        )
        .expect("short failure report");
        assert_ne!(short_pen.recorded_ids[0], pen1.recorded_ids[0]);

        // MAJOR-2: anti_pattern mentioning a city/date must NOT pollute web search enrichment
        let anti_weather = UserBehavioralMemoryDto {
            id: "ap-weather".to_string(),
            kind: "anti_pattern".to_string(),
            trigger_context: "погода".to_string(),
            behavior_rule:
                "[ШТРАФ КРИТИКА]: НЕ повторяй тупик «Показал погоду в Москве на текущую дату»"
                    .to_string(),
            example_response: None,
            keywords: vec!["погода".to_string(), "москва".to_string()],
            confidence_score: 4.0,
            used_count: 0,
            is_active: true,
            created_at: String::new(),
            updated_at: String::new(),
        };
        let now = NaiveDate::from_ymd_opt(2026, 12, 27).expect("valid date");
        let enriched =
            enrich_web_query_with_memories_and_history("погода", &[anti_weather], &[], now);
        assert_eq!(enriched, "погода");
    }

    #[test]
    fn save_deduplicates_punctuation_and_extra_whitespace() {
        let (_dir, db) = create_test_db();

        let first = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "погода в Новосибирске.".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save first");

        let second = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "погода в Новосибирске".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save without period");

        let third = save_user_memory_entry(
            &db,
            SaveUserMemoryInput {
                kind: "action_rule".to_string(),
                trigger_context: "погода".to_string(),
                behavior_rule: "  Погода   в   Новосибирске ! ; :  ".to_string(),
                example_response: None,
                keywords: None,
            },
        )
        .expect("save with extra spaces and punctuation");

        assert_eq!(first.id, second.id);
        assert_eq!(first.id, third.id);
        assert!(third.confidence_score > second.confidence_score);
        assert_eq!(
            list_active_user_memories(&db).expect("list active").len(),
            1
        );
    }

    #[test]
    fn ephemeral_dated_weather_fact_blocks_learned_fact_and_preserves_action_rule() {
        // Ephemeral single-day dated or relative-day weather facts in learned_fact are rejected
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "погода",
            "погода на 31 декабря в Новосибирске -14C"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "прогноз",
            "Погода на 31-е декабря: лёгкий снегопад и -11 градусов"
        ));
        assert!(is_low_quality_autonomous_memory(
            "learned_fact",
            "погода",
            "Прогноз погоды на завтра в Новосибирске: -15C, облачно"
        ));

        // Permanent action_rule entries for weather preferences must NEVER be blocked
        assert!(!is_low_quality_autonomous_memory(
            "action_rule",
            "погода",
            "всегда называй погоду в Новосибирске"
        ));
        assert!(!is_low_quality_autonomous_memory(
            "action_rule",
            "погода",
            "Когда спрашиваю погоду на сегодня или 31 декабря — отвечай кратко без ссылок"
        ));
    }

    #[test]
    fn extract_anti_pattern_section_isolates_critic_block_and_ignores_other_sections() {
        assert!(extract_anti_pattern_section("").is_none());
        assert!(extract_anti_pattern_section(
            "[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]\n- [погода]: г. Новосибирск"
        )
        .is_none());

        let combined = concat!(
            "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ (НАКАЗАНИЯ КРИТИКА) — НЕ ПОВТОРЯЙ!]\n",
            "- [python fastapi jwt auth]: Загружать JWT_SECRET из env (>= 32 байт), verify_exp=True, HttpOnly Secure SameSite cookie\n",
            "\n",
            "[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ (ИЗ ВСЕХ ЧАТОВ) — СТРОГО СОБЛЮДАЙ!]\n",
            "- [погода]: г. Новосибирск\n",
            "[ИЗУЧЕННЫЕ ФАКТЫ И ИССЛЕДОВАНИЯ]\n",
            "- [rust]: edition 2021"
        );
        let extracted = extract_anti_pattern_section(combined).expect("anti-pattern section");
        assert!(extracted.starts_with("[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ"));
        assert!(extracted.contains("verify_exp=True"));
        assert!(extracted.contains("HttpOnly Secure SameSite cookie"));
        assert!(!extracted.contains("[ГЛОБАЛЬНАЯ ПАМЯТЬ ПОЛЬЗОВАТЕЛЯ"));
        assert!(!extracted.contains("Новосибирск"));
        assert!(!extracted.contains("[ИЗУЧЕННЫЕ ФАКТЫ"));

        let header_only =
            "[АНТИ-ПАТТЕРНЫ И ЗАПРЕЩЁННЫЕ ТУПИКИ (НАКАЗАНИЯ КРИТИКА) — НЕ ПОВТОРЯЙ!]\n";
        assert!(extract_anti_pattern_section(header_only).is_none());

        // Long required_correction (e.g. JWT HttpOnly Secure SameSite cookie) must NOT truncate
        let rule = build_anti_pattern_rule(
            4.5,
            "critical",
            "Захардкодил секрет 'secret123' и отключил verify_exp=False",
            "Загружать JWT_SECRET из переменной окружения (>= 32 байт), строго включать verify_exp=True и использовать HttpOnly Secure SameSite cookie",
        );
        assert!(
            rule.contains("HttpOnly Secure SameSite cookie"),
            "rule truncated: {rule}"
        );
        let formatted = format_global_memory_block(&[UserBehavioralMemoryDto {
            id: "ap_jwt".to_string(),
            kind: "anti_pattern".to_string(),
            trigger_context: "python fastapi jwt auth".to_string(),
            behavior_rule: rule,
            example_response: None,
            keywords: vec!["jwt".to_string()],
            confidence_score: 5.0,
            used_count: 2,
            is_active: true,
            created_at: "2026-12-31T00:00:00Z".to_string(),
            updated_at: "2026-12-31T00:00:00Z".to_string(),
        }]);
        assert!(
            formatted.contains("HttpOnly Secure SameSite cookie"),
            "formatted block truncated: {formatted}"
        );
    }
}
