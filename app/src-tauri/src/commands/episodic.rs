use serde::{Deserialize, Serialize};
use std::sync::Arc;
use uuid::Uuid;

use crate::commands::rules::{cmd_rules_list, sync_rules_to_file, LearnedRule};
use crate::storage::db_manager::DatabaseManager;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicEventDto {
    pub id: String,
    pub event_type: String, // "rule_applied", "rule_rollback", "rule_created", "manual_correction"
    pub rule_id: Option<String>,
    pub rule_title: Option<String>,
    pub source_type: String, // "dialog", "checkpoint_rollback", "editor_diff"
    pub source_ref: Option<String>, // e.g. "#DLG-012", "#CHK-045"
    pub details: String,
    pub utility_delta: i32,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EpisodicEventInput {
    pub event_type: String,
    pub rule_id: Option<String>,
    pub rule_title: Option<String>,
    pub source_type: String,
    pub source_ref: Option<String>,
    pub details: String,
    pub utility_delta: i32,
}

#[derive(Debug, Serialize, Deserialize)]
struct ContextSnapshot {
    rule_id: Option<String>,
    rule_title: Option<String>,
    source_type: String,
    source_ref: Option<String>,
    details: String,
    utility_delta: i32,
}

/// Computes utility score based on applied count and rollback count
pub fn calculate_utility_score(applied: i32, rollback: i32) -> f64 {
    let numerator = (applied - 2 * rollback) as f64;
    let denominator = (applied + rollback + 1) as f64;
    (numerator / denominator).clamp(-2.0, 1.0)
}

/// Checks if a date string is older than 30 days
pub fn check_if_stale(last_applied_or_created: &str) -> bool {
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(last_applied_or_created) {
        let diff = chrono::Utc::now().signed_duration_since(dt.with_timezone(&chrono::Utc));
        return diff.num_days() > 30;
    }
    false
}

// ----------------------------------------------------------------------------
// Tauri IPC Commands
// ----------------------------------------------------------------------------

#[tauri::command]
pub async fn cmd_episodic_get_events(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    _project_id: String,
    limit: usize,
    offset: usize,
) -> Result<Vec<EpisodicEventDto>, String> {
    let conn = db_manager.get_project_conn()?;

    let mut stmt = conn
        .prepare(
            "SELECT id, event_type, context_snapshot_json, COALESCE(correction_text, ''), created_at
             FROM episodic_memory_events
             ORDER BY created_at DESC
             LIMIT ? OFFSET ?",
        )
        .map_err(|e| format!("Prepare error: {e}"))?;

    let rows = stmt
        .query_map(rusqlite::params![limit as i64, offset as i64], |row| {
            let id: String = row.get(0)?;
            let event_type: String = row.get(1)?;
            let snapshot_json: String = row.get(2)?;
            let correction_text: String = row.get(3)?;
            let created_at: String = row.get(4)?;

            let snapshot: ContextSnapshot =
                serde_json::from_str(&snapshot_json).unwrap_or(ContextSnapshot {
                    rule_id: None,
                    rule_title: None,
                    source_type: "manual".to_string(),
                    source_ref: None,
                    details: correction_text,
                    utility_delta: 0,
                });

            Ok(EpisodicEventDto {
                id,
                event_type,
                rule_id: snapshot.rule_id,
                rule_title: snapshot.rule_title,
                source_type: snapshot.source_type,
                source_ref: snapshot.source_ref,
                details: snapshot.details,
                utility_delta: snapshot.utility_delta,
                created_at,
            })
        })
        .map_err(|e| format!("Query map error: {e}"))?;

    let mut events = Vec::new();
    for r in rows.flatten() {
        events.push(r);
    }

    Ok(events)
}

#[tauri::command]
pub async fn cmd_episodic_record_event(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    event: EpisodicEventInput,
) -> Result<EpisodicEventDto, String> {
    let conn = db_manager.get_project_conn()?;
    let event_id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();

    let snapshot = ContextSnapshot {
        rule_id: event.rule_id.clone(),
        rule_title: event.rule_title.clone(),
        source_type: event.source_type.clone(),
        source_ref: event.source_ref.clone(),
        details: event.details.clone(),
        utility_delta: event.utility_delta,
    };
    let snapshot_json = serde_json::to_string(&snapshot).unwrap_or_else(|_| "{}".to_string());

    conn.execute(
        "INSERT INTO episodic_memory_events (id, event_type, context_snapshot_json, correction_text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)",
        rusqlite::params![&event_id, &event.event_type, &snapshot_json, &event.details, &now, &now],
    )
    .map_err(|e| format!("Insert episodic event error: {e}"))?;

    // If event affects a specific rule, update its statistics
    if let Some(rule_id) = &event.rule_id {
        let mut applied_delta = 0;
        let mut rollback_delta = 0;

        if event.event_type == "rule_applied" || event.utility_delta > 0 {
            applied_delta = 1;
        } else if event.event_type == "rule_rollback" || event.utility_delta < 0 {
            rollback_delta = 1;
        }

        // Fetch current applied and rollback
        let stats: Option<(i32, i32)> = conn
            .query_row(
                "SELECT COALESCE(applied_count, 0), COALESCE(rollback_count, 0) FROM learned_rules WHERE id = ?",
                [rule_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .ok();

        if let Some((curr_applied, curr_rollback)) = stats {
            let new_applied = curr_applied + applied_delta;
            let new_rollback = curr_rollback + rollback_delta;
            let new_utility = calculate_utility_score(new_applied, new_rollback);

            let _ = conn.execute(
                "UPDATE learned_rules SET applied_count = ?, rollback_count = ?, utility_score = ?, last_applied_at = ?, updated_at = ?
                 WHERE id = ?",
                rusqlite::params![new_applied, new_rollback, new_utility, &now, &now, rule_id],
            );
        }

        // Auto-sync JSON file
        if let Some(active_dir) = db_manager.active_project_dir() {
            if let Ok(all_rules) = cmd_rules_list(db_manager, project_id, None, None).await {
                let _ = sync_rules_to_file(&active_dir, &all_rules);
            }
        }
    }

    Ok(EpisodicEventDto {
        id: event_id,
        event_type: event.event_type,
        rule_id: event.rule_id,
        rule_title: event.rule_title,
        source_type: event.source_type,
        source_ref: event.source_ref,
        details: event.details,
        utility_delta: event.utility_delta,
        created_at: now,
    })
}

#[tauri::command]
pub async fn cmd_rules_vote(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    rule_id: String,
    is_upvote: bool,
) -> Result<LearnedRule, String> {
    let conn = db_manager.get_project_conn()?;
    let now = chrono::Utc::now().to_rfc3339();

    let sql = if is_upvote {
        "UPDATE learned_rules SET upvotes = upvotes + 1, updated_at = ? WHERE id = ?"
    } else {
        "UPDATE learned_rules SET downvotes = downvotes + 1, updated_at = ? WHERE id = ?"
    };

    conn.execute(sql, rusqlite::params![&now, &rule_id])
        .map_err(|e| format!("Vote error: {e}"))?;

    // Record episodic event
    let event = EpisodicEventInput {
        event_type: if is_upvote {
            "rule_upvoted".to_string()
        } else {
            "rule_downvoted".to_string()
        },
        rule_id: Some(rule_id.clone()),
        rule_title: None,
        source_type: "manual".to_string(),
        source_ref: None,
        details: if is_upvote {
            "Пользователь повысил приоритет правила (+1 upvote)".to_string()
        } else {
            "Пользователь понизил полезность правила (+1 downvote)".to_string()
        },
        utility_delta: if is_upvote { 1 } else { -1 },
    };
    let _ = cmd_episodic_record_event(db_manager.clone(), project_id.clone(), event).await;

    // Fetch updated rule
    let rules = cmd_rules_list(db_manager, project_id, None, None).await?;
    let found = rules
        .into_iter()
        .find(|r| r.id == rule_id)
        .ok_or_else(|| "Правило не найдено".to_string())?;

    Ok(found)
}

#[tauri::command]
pub async fn cmd_rules_sync_git(
    db_manager: tauri::State<'_, Arc<DatabaseManager>>,
    project_id: String,
    commit_message: Option<String>,
) -> Result<String, String> {
    let active_dir = match db_manager.active_project_dir() {
        Some(dir) => dir,
        None => return Err("Активный проект не выбран".to_string()),
    };

    let all_rules = cmd_rules_list(db_manager, project_id, None, None).await?;
    sync_rules_to_file(&active_dir, &all_rules)?;

    let msg =
        commit_message.unwrap_or_else(|| "docs(rules): update learned_rules.json".to_string());
    let path_str = active_dir.join(".localghost").join("learned_rules.json");

    Ok(format!(
        "Правила успешно синхронизированы в файл '{}'. Подготовлено сообщение коммита: '{}'",
        path_str.display(),
        msg
    ))
}
