use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use uuid::Uuid;

use crate::storage::db_manager::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RuleCategory {
    Architecture,
    CodeStyle,
    AntipatternRollback,
    TestingNfr,
    SecurityOffline,
}

impl RuleCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            RuleCategory::Architecture => "architecture",
            RuleCategory::CodeStyle => "code_style",
            RuleCategory::AntipatternRollback => "antipattern_rollback",
            RuleCategory::TestingNfr => "testing_nfr",
            RuleCategory::SecurityOffline => "security_offline",
        }
    }

    pub fn from_str_loose(s: &str) -> Self {
        let lower = s.to_lowercase();
        if lower.contains("architecture") || lower.contains("архитектура") {
            RuleCategory::Architecture
        } else if lower.contains("security")
            || lower.contains("безопасность")
            || lower.contains("offline")
            || lower.contains("shield")
        {
            RuleCategory::SecurityOffline
        } else if lower.contains("antipattern")
            || lower.contains("антипаттерн")
            || lower.contains("rollback")
            || lower.contains("откат")
        {
            RuleCategory::AntipatternRollback
        } else if lower.contains("testing")
            || lower.contains("тестирование")
            || lower.contains("nfr")
        {
            RuleCategory::TestingNfr
        } else {
            RuleCategory::CodeStyle
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum RulePriority {
    Strict,
    Preferred,
    Advisory,
}

impl RulePriority {
    pub fn as_str(&self) -> &'static str {
        match self {
            RulePriority::Strict => "STRICT",
            RulePriority::Preferred => "PREFERRED",
            RulePriority::Advisory => "ADVISORY",
        }
    }

    pub fn from_str_loose(s: &str) -> Self {
        match s.to_uppercase().as_str() {
            "STRICT" | "СТРОГОЕ" | "СТРОГИЙ" => RulePriority::Strict,
            "PREFERRED" | "ЖЕЛАТЕЛЬНОЕ" => RulePriority::Preferred,
            "ADVISORY" | "РЕКОМЕНДАТЕЛЬНОЕ" => RulePriority::Advisory,
            _ => RulePriority::Preferred,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RuleSourceType {
    Manual,
    ImportedCursorrules,
    ImportedClaude,
    AutoLearnedRollback,
    PluginSkill,
}

impl RuleSourceType {
    pub fn as_str(&self) -> &'static str {
        match self {
            RuleSourceType::Manual => "manual",
            RuleSourceType::ImportedCursorrules => "imported_cursorrules",
            RuleSourceType::ImportedClaude => "imported_claude",
            RuleSourceType::AutoLearnedRollback => "auto_learned_rollback",
            RuleSourceType::PluginSkill => "plugin_skill",
        }
    }

    pub fn from_str_loose(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "imported_cursorrules" | "cursorrules" => RuleSourceType::ImportedCursorrules,
            "imported_claude" | "claude" => RuleSourceType::ImportedClaude,
            "auto_learned_rollback" | "rollback" => RuleSourceType::AutoLearnedRollback,
            "plugin_skill" | "skill" => RuleSourceType::PluginSkill,
            _ => RuleSourceType::Manual,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearnedRule {
    pub id: String,
    pub project_id: String,
    pub user_id: String,
    pub rule_code: String,
    pub title: String,
    pub category: RuleCategory,
    pub priority: RulePriority,
    pub instruction: String,
    pub scope_glob: String,
    pub scope_keywords_json: Vec<String>,
    pub examples_bad: Option<String>,
    pub examples_good: Option<String>,
    pub is_enabled: bool,
    pub is_private: bool,
    pub source_type: RuleSourceType,
    pub skill_id: Option<String>,
    pub revision: i32,
    pub content_hash: Option<String>,
    pub git_commit_sha: Option<String>,
    pub applied_count: i32,
    pub rollback_count: i32,
    pub utility_score: f64,
    pub is_stale: bool,
    pub last_applied_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseCursorrulesResult {
    pub total_parsed: usize,
    pub imported_rules: Vec<LearnedRule>,
    pub syntax_warnings: Vec<String>,
}

/// Helper to compute sha256 of rule content
pub fn compute_rule_hash(title: &str, instruction: &str, scope_glob: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(title.as_bytes());
    hasher.update(b"|");
    hasher.update(instruction.as_bytes());
    hasher.update(b"|");
    hasher.update(scope_glob.as_bytes());
    hex::encode(hasher.finalize())
}

/// Ensure database table schema is extended to hold rich rule fields
pub fn ensure_rules_schema(conn: &rusqlite::Connection) -> Result<(), rusqlite::Error> {
    // Add columns if they do not exist (gracefully ignore duplicates)
    let columns = [
        "ALTER TABLE learned_rules ADD COLUMN rule_code TEXT DEFAULT ''",
        "ALTER TABLE learned_rules ADD COLUMN title TEXT DEFAULT ''",
        "ALTER TABLE learned_rules ADD COLUMN priority TEXT DEFAULT 'PREFERRED'",
        "ALTER TABLE learned_rules ADD COLUMN instruction TEXT DEFAULT ''",
        "ALTER TABLE learned_rules ADD COLUMN scope_glob TEXT DEFAULT '**/*'",
        "ALTER TABLE learned_rules ADD COLUMN scope_keywords_json TEXT DEFAULT '[]'",
        "ALTER TABLE learned_rules ADD COLUMN examples_bad TEXT",
        "ALTER TABLE learned_rules ADD COLUMN examples_good TEXT",
        "ALTER TABLE learned_rules ADD COLUMN is_enabled INTEGER DEFAULT 1",
        "ALTER TABLE learned_rules ADD COLUMN is_private INTEGER DEFAULT 0",
        "ALTER TABLE learned_rules ADD COLUMN source_type TEXT DEFAULT 'manual'",
        "ALTER TABLE learned_rules ADD COLUMN skill_id TEXT",
        "ALTER TABLE learned_rules ADD COLUMN revision INTEGER DEFAULT 1",
        "ALTER TABLE learned_rules ADD COLUMN content_hash TEXT",
        "ALTER TABLE learned_rules ADD COLUMN git_commit_sha TEXT",
        "ALTER TABLE learned_rules ADD COLUMN applied_count INTEGER DEFAULT 0",
        "ALTER TABLE learned_rules ADD COLUMN rollback_count INTEGER DEFAULT 0",
        "ALTER TABLE learned_rules ADD COLUMN utility_score REAL DEFAULT 1.0",
        "ALTER TABLE learned_rules ADD COLUMN is_stale INTEGER DEFAULT 0",
        "ALTER TABLE learned_rules ADD COLUMN last_applied_at TEXT",
    ];

    for col_sql in &columns {
        let _ = conn.execute(col_sql, []);
    }
    Ok(())
}

/// Atomically sync non-private learned rules to `.localghost/learned_rules.json`
pub fn sync_rules_to_file(project_dir: &Path, rules: &[LearnedRule]) -> Result<(), String> {
    let localghost_dir = project_dir.join(".localghost");
    if let Err(e) = std::fs::create_dir_all(&localghost_dir) {
        return Err(format!("Не удалось создать директорию .localghost: {e}"));
    }

    // Filter out private rules
    let public_rules: Vec<&LearnedRule> = rules.iter().filter(|r| !r.is_private).collect();
    let json_content = match serde_json::to_string_pretty(&public_rules) {
        Ok(j) => j,
        Err(e) => return Err(format!("Ошибка сериализации правил: {e}")),
    };

    let target_file = localghost_dir.join("learned_rules.json");
    let temp_file = localghost_dir.join("learned_rules.json.tmp");

    if let Err(e) = std::fs::write(&temp_file, json_content.as_bytes()) {
        return Err(format!("Ошибка записи временного файла правил: {e}"));
    }

    if let Err(_e) = std::fs::rename(&temp_file, &target_file) {
        // Fallback for Windows cross-device move
        if let Err(copy_err) = std::fs::copy(&temp_file, &target_file) {
            let _ = std::fs::remove_file(&temp_file);
            return Err(format!("Ошибка сохранения learned_rules.json: {copy_err}"));
        }
        let _ = std::fs::remove_file(&temp_file);
    }

    Ok(())
}

/// Parse `.cursorrules` raw text into structured rules
pub fn parse_cursorrules_content(content: &str, project_id: &str) -> ParseCursorrulesResult {
    let mut imported = Vec::new();
    let mut warnings = Vec::new();
    let mut rule_counter = 1;

    // Split by markdown headers (# or ##) or double newlines with bullet points
    let lines: Vec<&str> = content.lines().collect();
    let mut current_title = String::new();
    let mut current_body = Vec::new();
    let mut current_priority = RulePriority::Preferred;
    let mut current_category = RuleCategory::Architecture;

    let flush_rule = |title: &mut String,
                      body: &mut Vec<&str>,
                      prio: &mut RulePriority,
                      cat: &mut RuleCategory,
                      counter: &mut usize,
                      imported: &mut Vec<LearnedRule>| {
        let text = body.join("\n").trim().to_string();
        if !text.is_empty() || !title.is_empty() {
            let final_title = if title.is_empty() {
                format!("Правило #RUL-{:03}", *counter)
            } else {
                title.clone()
            };

            let rule_code = format!("RUL-{:03}", *counter);
            let now = chrono::Utc::now().to_rfc3339();
            let hash = compute_rule_hash(&final_title, &text, "**/*");

            imported.push(LearnedRule {
                id: Uuid::new_v4().to_string(),
                project_id: project_id.to_string(),
                user_id: "local_user".to_string(),
                rule_code,
                title: final_title,
                category: cat.clone(),
                priority: prio.clone(),
                instruction: text,
                scope_glob: "**/*".to_string(),
                scope_keywords_json: vec![],
                examples_bad: None,
                examples_good: None,
                is_enabled: true,
                is_private: false,
                source_type: RuleSourceType::ImportedCursorrules,
                skill_id: None,
                revision: 1,
                content_hash: Some(hash),
                git_commit_sha: None,
                applied_count: 0,
                rollback_count: 0,
                utility_score: 1.0,
                is_stale: false,
                last_applied_at: None,
                created_at: now.clone(),
                updated_at: now,
            });
            *counter += 1;
        }
        title.clear();
        body.clear();
        *prio = RulePriority::Preferred;
        *cat = RuleCategory::Architecture;
    };

    for line in lines {
        let trimmed = line.trim();
        if trimmed.starts_with("# ") || trimmed.starts_with("## ") {
            flush_rule(
                &mut current_title,
                &mut current_body,
                &mut current_priority,
                &mut current_category,
                &mut rule_counter,
                &mut imported,
            );
            current_title = trimmed.trim_start_matches('#').trim().to_string();
            // Detect priority keywords in title
            if current_title.to_lowercase().contains("strict")
                || current_title.to_lowercase().contains("запрет")
                || current_title.to_lowercase().contains("никогда")
            {
                current_priority = RulePriority::Strict;
            } else if current_title.to_lowercase().contains("advisory")
                || current_title.to_lowercase().contains("совет")
            {
                current_priority = RulePriority::Advisory;
            }
            // Detect category
            current_category = RuleCategory::from_str_loose(&current_title);
        } else if trimmed.starts_with("- [ ] ")
            || trimmed.starts_with("- [x] ")
            || trimmed.starts_with("- ")
            || trimmed.starts_with("* ")
        {
            if current_title.is_empty() {
                let bullet_text = trimmed
                    .trim_start_matches("- [ ] ")
                    .trim_start_matches("- [x] ")
                    .trim_start_matches("- ")
                    .trim_start_matches("* ")
                    .trim();
                if !bullet_text.is_empty() {
                    let mut temp_title = bullet_text.chars().take(60).collect::<String>();
                    if bullet_text.len() > 60 {
                        temp_title.push_str("...");
                    }
                    flush_rule(
                        &mut current_title,
                        &mut current_body,
                        &mut current_priority,
                        &mut current_category,
                        &mut rule_counter,
                        &mut imported,
                    );
                    current_title = temp_title;
                    current_body.push(bullet_text);
                    continue;
                }
            }
            current_body.push(trimmed);
        } else if !trimmed.is_empty() {
            current_body.push(trimmed);
        }
    }

    flush_rule(
        &mut current_title,
        &mut current_body,
        &mut current_priority,
        &mut current_category,
        &mut rule_counter,
        &mut imported,
    );

    if imported.is_empty() {
        warnings.push("Файл .cursorrules не содержит распознанных правил или пуст.".to_string());
    }

    let total = imported.len();
    ParseCursorrulesResult {
        total_parsed: total,
        imported_rules: imported,
        syntax_warnings: warnings,
    }
}

// ============================================================================
// Tauri IPC Commands
// ============================================================================

#[tauri::command]
pub async fn cmd_rules_list(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    category_filter: Option<String>,
    search_query: Option<String>,
) -> Result<Vec<LearnedRule>, String> {
    let conn = db_manager.get_project_conn()?;
    let _ = ensure_rules_schema(&conn);

    let mut sql = "SELECT id, rule_category, rule_text, trigger_pattern, confidence_score,
                          is_active, upvotes, downvotes, created_at, updated_at,
                          COALESCE(rule_code, '') as rule_code,
                          COALESCE(title, '') as title,
                          COALESCE(priority, 'PREFERRED') as priority,
                          COALESCE(instruction, '') as instruction,
                          COALESCE(scope_glob, '**/*') as scope_glob,
                          COALESCE(scope_keywords_json, '[]') as scope_keywords_json,
                          examples_bad, examples_good,
                          COALESCE(is_enabled, 1) as is_enabled,
                          COALESCE(is_private, 0) as is_private,
                          COALESCE(source_type, 'manual') as source_type,
                          skill_id,
                          COALESCE(revision, 1) as revision,
                          content_hash, git_commit_sha,
                          COALESCE(applied_count, 0) as applied_count,
                          COALESCE(rollback_count, 0) as rollback_count,
                          COALESCE(utility_score, 1.0) as utility_score,
                          COALESCE(is_stale, 0) as is_stale,
                          last_applied_at
                   FROM learned_rules
                   WHERE deleted_at IS NULL"
        .to_string();

    let mut params: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    if let Some(cat) = category_filter {
        if !cat.is_empty() && cat != "all" {
            sql.push_str(" AND rule_category = ?");
            params.push(Box::new(cat));
        }
    }

    if let Some(query) = search_query {
        if !query.trim().is_empty() {
            let pattern = format!("%{}%", query.trim().to_lowercase());
            sql.push_str(" AND (lower(title) LIKE ? OR lower(instruction) LIKE ? OR lower(rule_text) LIKE ?)");
            params.push(Box::new(pattern.clone()));
            params.push(Box::new(pattern.clone()));
            params.push(Box::new(pattern));
        }
    }

    sql.push_str(" ORDER BY is_enabled DESC, utility_score DESC, updated_at DESC");

    let params_slice: Vec<&dyn rusqlite::ToSql> = params.iter().map(|p| p.as_ref()).collect();
    let mut stmt = conn
        .prepare(&sql)
        .map_err(|e| format!("Query prepare error: {e}"))?;

    let rows = stmt
        .query_map(params_slice.as_slice(), |row| {
            let id: String = row.get(0)?;
            let raw_cat: String = row.get(1)?;
            let rule_text: String = row.get(2)?;
            let _trigger: String = row.get(3)?;
            let _conf: f64 = row.get(4)?;
            let _is_active: i64 = row.get(5)?;
            let _up: i64 = row.get(6)?;
            let _down: i64 = row.get(7)?;
            let created_at: String = row.get(8)?;
            let updated_at: String = row.get(9)?;
            let rule_code: String = row.get(10)?;
            let title: String = row.get(11)?;
            let raw_priority: String = row.get(12)?;
            let instruction: String = row.get(13)?;
            let scope_glob: String = row.get(14)?;
            let keywords_json: String = row.get(15)?;
            let examples_bad: Option<String> = row.get(16)?;
            let examples_good: Option<String> = row.get(17)?;
            let is_enabled: i64 = row.get(18)?;
            let is_private: i64 = row.get(19)?;
            let raw_source: String = row.get(20)?;
            let skill_id: Option<String> = row.get(21)?;
            let revision: i32 = row.get(22)?;
            let content_hash: Option<String> = row.get(23)?;
            let git_commit_sha: Option<String> = row.get(24)?;
            let applied_count: i32 = row.get(25)?;
            let rollback_count: i32 = row.get(26)?;
            let utility_score: f64 = row.get(27)?;
            let is_stale: i64 = row.get(28)?;
            let last_applied_at: Option<String> = row.get(29)?;

            let keywords = serde_json::from_str(&keywords_json).unwrap_or_default();
            let final_title = if title.is_empty() {
                rule_text.chars().take(40).collect::<String>()
            } else {
                title
            };
            let final_instruction = if instruction.is_empty() {
                rule_text
            } else {
                instruction
            };

            Ok(LearnedRule {
                id,
                project_id: project_id.clone(),
                user_id: "local_user".to_string(),
                rule_code,
                title: final_title,
                category: RuleCategory::from_str_loose(&raw_cat),
                priority: RulePriority::from_str_loose(&raw_priority),
                instruction: final_instruction,
                scope_glob,
                scope_keywords_json: keywords,
                examples_bad,
                examples_good,
                is_enabled: is_enabled != 0,
                is_private: is_private != 0,
                source_type: RuleSourceType::from_str_loose(&raw_source),
                skill_id,
                revision,
                content_hash,
                git_commit_sha,
                applied_count,
                rollback_count,
                utility_score,
                is_stale: is_stale != 0,
                last_applied_at,
                created_at,
                updated_at,
            })
        })
        .map_err(|e| format!("Query map error: {e}"))?;

    let mut rules = Vec::new();
    for rule in rows.flatten() {
        rules.push(rule);
    }

    Ok(rules)
}

#[tauri::command]
pub async fn cmd_rules_create(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    mut rule: LearnedRule,
) -> Result<LearnedRule, String> {
    let conn = db_manager.get_project_conn()?;
    let _ = ensure_rules_schema(&conn);

    if rule.id.trim().is_empty() {
        rule.id = Uuid::new_v4().to_string();
    }
    let now = chrono::Utc::now().to_rfc3339();
    rule.created_at = now.clone();
    rule.updated_at = now;
    rule.content_hash = Some(compute_rule_hash(
        &rule.title,
        &rule.instruction,
        &rule.scope_glob,
    ));

    let keywords_json =
        serde_json::to_string(&rule.scope_keywords_json).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        "INSERT INTO learned_rules (
            id, rule_category, rule_text, trigger_pattern, confidence_score,
            is_active, upvotes, downvotes, created_at, updated_at,
            rule_code, title, priority, instruction, scope_glob,
            scope_keywords_json, examples_bad, examples_good,
            is_enabled, is_private, source_type, skill_id, revision,
            content_hash, git_commit_sha, applied_count, rollback_count,
            utility_score, is_stale, last_applied_at
        ) VALUES (
            ?1, ?2, ?3, ?4, ?5,
            ?6, ?7, ?8, ?9, ?10,
            ?11, ?12, ?13, ?14, ?15,
            ?16, ?17, ?18,
            ?19, ?20, ?21, ?22, ?23,
            ?24, ?25, ?26, ?27,
            ?28, ?29, ?30
        )",
        rusqlite::params![
            rule.id,
            rule.category.as_str(),
            rule.instruction,
            rule.scope_glob,
            rule.utility_score,
            if rule.is_enabled { 1 } else { 0 },
            0,
            0,
            rule.created_at,
            rule.updated_at,
            rule.rule_code,
            rule.title,
            rule.priority.as_str(),
            rule.instruction,
            rule.scope_glob,
            keywords_json,
            rule.examples_bad,
            rule.examples_good,
            if rule.is_enabled { 1 } else { 0 },
            if rule.is_private { 1 } else { 0 },
            rule.source_type.as_str(),
            rule.skill_id,
            rule.revision,
            rule.content_hash,
            rule.git_commit_sha,
            rule.applied_count,
            rule.rollback_count,
            rule.utility_score,
            if rule.is_stale { 1 } else { 0 },
            rule.last_applied_at
        ],
    )
    .map_err(|e| format!("Insert error: {e}"))?;

    // Auto-sync file if project path is available
    if let Some(active_dir) = db_manager.active_project_dir() {
        if let Ok(all_rules) = cmd_rules_list(db_manager, project_id, None, None).await {
            let _ = sync_rules_to_file(&active_dir, &all_rules);
        }
    }

    Ok(rule)
}

#[tauri::command]
pub async fn cmd_rules_update(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    mut rule: LearnedRule,
) -> Result<LearnedRule, String> {
    let conn = db_manager.get_project_conn()?;
    let _ = ensure_rules_schema(&conn);

    rule.updated_at = chrono::Utc::now().to_rfc3339();
    rule.revision += 1;
    rule.content_hash = Some(compute_rule_hash(
        &rule.title,
        &rule.instruction,
        &rule.scope_glob,
    ));
    let keywords_json =
        serde_json::to_string(&rule.scope_keywords_json).unwrap_or_else(|_| "[]".to_string());

    conn.execute(
        "UPDATE learned_rules SET
            rule_category = ?1,
            rule_text = ?2,
            trigger_pattern = ?3,
            confidence_score = ?4,
            is_active = ?5,
            updated_at = ?6,
            rule_code = ?7,
            title = ?8,
            priority = ?9,
            instruction = ?10,
            scope_glob = ?11,
            scope_keywords_json = ?12,
            examples_bad = ?13,
            examples_good = ?14,
            is_enabled = ?15,
            is_private = ?16,
            source_type = ?17,
            skill_id = ?18,
            revision = ?19,
            content_hash = ?20,
            applied_count = ?21,
            rollback_count = ?22,
            utility_score = ?23,
            is_stale = ?24,
            last_applied_at = ?25
         WHERE id = ?26 AND deleted_at IS NULL",
        rusqlite::params![
            rule.category.as_str(),
            rule.instruction,
            rule.scope_glob,
            rule.utility_score,
            if rule.is_enabled { 1 } else { 0 },
            rule.updated_at,
            rule.rule_code,
            rule.title,
            rule.priority.as_str(),
            rule.instruction,
            rule.scope_glob,
            keywords_json,
            rule.examples_bad,
            rule.examples_good,
            if rule.is_enabled { 1 } else { 0 },
            if rule.is_private { 1 } else { 0 },
            rule.source_type.as_str(),
            rule.skill_id,
            rule.revision,
            rule.content_hash,
            rule.applied_count,
            rule.rollback_count,
            rule.utility_score,
            if rule.is_stale { 1 } else { 0 },
            rule.last_applied_at,
            rule.id
        ],
    )
    .map_err(|e| format!("Update error: {e}"))?;

    if let Some(active_dir) = db_manager.active_project_dir() {
        if let Ok(all_rules) = cmd_rules_list(db_manager, project_id, None, None).await {
            let _ = sync_rules_to_file(&active_dir, &all_rules);
        }
    }

    Ok(rule)
}

#[tauri::command]
pub async fn cmd_rules_toggle(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    rule_id: String,
    is_enabled: bool,
) -> Result<bool, String> {
    let conn = db_manager.get_project_conn()?;
    let _ = ensure_rules_schema(&conn);

    let val = if is_enabled { 1 } else { 0 };
    let now = chrono::Utc::now().to_rfc3339();

    conn.execute(
        "UPDATE learned_rules SET is_enabled = ?1, is_active = ?1, updated_at = ?2 WHERE id = ?3 AND deleted_at IS NULL",
        rusqlite::params![val, now, rule_id],
    )
    .map_err(|e| format!("Toggle error: {e}"))?;

    if let Some(active_dir) = db_manager.active_project_dir() {
        if let Ok(all_rules) = cmd_rules_list(db_manager, project_id, None, None).await {
            let _ = sync_rules_to_file(&active_dir, &all_rules);
        }
    }

    Ok(is_enabled)
}

#[tauri::command]
pub async fn cmd_rules_delete(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    rule_id: String,
    soft_delete: bool,
) -> Result<bool, String> {
    let conn = db_manager.get_project_conn()?;

    if soft_delete {
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE learned_rules SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
            rusqlite::params![now, rule_id],
        )
        .map_err(|e| format!("Soft delete error: {e}"))?;
    } else {
        conn.execute(
            "DELETE FROM learned_rules WHERE id = ?1",
            rusqlite::params![rule_id],
        )
        .map_err(|e| format!("Hard delete error: {e}"))?;
    }

    if let Some(active_dir) = db_manager.active_project_dir() {
        if let Ok(all_rules) = cmd_rules_list(db_manager, project_id, None, None).await {
            let _ = sync_rules_to_file(&active_dir, &all_rules);
        }
    }

    Ok(true)
}

#[tauri::command]
pub async fn cmd_rules_parse_cursorrules(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    file_path: Option<String>,
) -> Result<ParseCursorrulesResult, String> {
    let path = match file_path {
        Some(p) => PathBuf::from(p),
        None => {
            if let Some(active_dir) = db_manager.active_project_dir() {
                active_dir.join(".cursorrules")
            } else {
                return Err(
                    "Активный проект не открыт и путь к .cursorrules не передан".to_string()
                );
            }
        }
    };

    if !path.exists() {
        return Err(format!(
            "Файл .cursorrules не найден по пути: {}",
            path.display()
        ));
    }

    let content = std::fs::read_to_string(&path)
        .map_err(|e| format!("Ошибка чтения файла {}: {e}", path.display()))?;

    let parse_result = parse_cursorrules_content(&content, &project_id);
    Ok(parse_result)
}

#[tauri::command]
pub async fn cmd_rules_export_json(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
) -> Result<String, String> {
    let rules = cmd_rules_list(db_manager.clone(), project_id, None, None).await?;
    let active_dir = db_manager
        .active_project_dir()
        .ok_or_else(|| "Активный проект не подключен".to_string())?;

    sync_rules_to_file(&active_dir, &rules)?;

    let target_file = active_dir.join(".localghost").join("learned_rules.json");
    Ok(target_file.to_string_lossy().to_string())
}
