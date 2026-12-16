use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct CustomizationItem {
    pub id: String,
    pub name: String,
    pub command: String, // e.g. "/dev-doc-guide"
    pub scope: String,   // "Built In" | "Workspace" | "Global"
    pub kind: String,    // "skill" | "rule" | "agent"
    pub description: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct CustomizationFileDetails {
    pub path: String,
    pub title: String,
    pub content: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct CustomizationsRegistry {
    pub skills_and_rules: Vec<CustomizationItem>,
    pub custom_agents: Vec<CustomizationItem>,
    pub plugins_count: usize,
}

#[derive(Clone, Debug)]
pub struct ResolvedCustomization {
    pub command: String,
    pub name: String,
    pub kind: String,
    pub content: String,
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let head: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{head}\n... [обрезано для экономии контекста]")
    } else {
        head
    }
}

/// Locates a compiled `.agents/qwen-runtime/profiles/<skill>.qwen.md` profile if deployed.
pub fn find_compiled_qwen_profile(skill_name: &str, project_path: Option<&str>) -> Option<PathBuf> {
    let file_name = format!("{skill_name}.qwen.md");
    if let Some(proj) = project_path {
        let candidate = Path::new(proj)
            .join(".agents")
            .join("qwen-runtime")
            .join("profiles")
            .join(&file_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    if let Some(ide_root) = find_ide_root() {
        let candidate = ide_root
            .join(".agents")
            .join("qwen-runtime")
            .join("profiles")
            .join(&file_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// Resolves any `/skill`, `/subagent`, or `@rules` invoked in a user prompt
/// by loading the real `.md` / `SKILL.md` instructions from disk.
pub async fn resolve_invoked_customizations(
    prompt: &str,
    project_path: Option<&str>,
) -> Vec<ResolvedCustomization> {
    let mut slash_tokens: Vec<String> = Vec::new();
    for word in prompt.split_whitespace() {
        let trimmed = word.trim_matches(|c: char| {
            matches!(
                c,
                ',' | '.' | '!' | '?' | ':' | ';' | '(' | ')' | '"' | '\''
            )
        });
        if let Some(cmd) = trimmed.strip_prefix('/') {
            if !cmd.is_empty()
                && cmd
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                slash_tokens.push(cmd.to_ascii_lowercase());
            }
        }
    }
    let lower_prompt = prompt.to_ascii_lowercase();
    let wants_rules = lower_prompt.contains("@rules");
    let mut specific_rule_queries: Vec<String> = Vec::new();
    for word in lower_prompt.split_whitespace() {
        if let Some(rest) = word.strip_prefix("@rules:") {
            let cleaned =
                rest.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_');
            if !cleaned.is_empty() {
                specific_rule_queries.push(cleaned.to_string());
            }
        }
    }
    if slash_tokens.is_empty() && !wants_rules {
        return Vec::new();
    }

    let Ok(registry) = cmd_customizations_list(project_path.map(ToString::to_string)).await else {
        return Vec::new();
    };

    const MAX_TOTAL_CUSTOMIZATION_CHARS: usize = 3600;
    const MAX_PER_SKILL_CHARS: usize = 2200;
    const MAX_PER_RULE_CHARS: usize = 800;

    let mut resolved = Vec::new();
    let mut seen_paths = std::collections::HashSet::new();
    let mut total_chars = 0usize;

    let all_items = registry
        .skills_and_rules
        .iter()
        .chain(registry.custom_agents.iter());

    for token in &slash_tokens {
        if total_chars >= MAX_TOTAL_CUSTOMIZATION_CHARS {
            break;
        }
        let cmd_with_slash = format!("/{token}");
        for item in all_items.clone() {
            let item_cmd = item.command.to_ascii_lowercase();
            let item_name = item.name.to_ascii_lowercase();
            if item_cmd == cmd_with_slash || item_name == *token {
                if seen_paths.insert(item.path.clone()) {
                    // Prefer compiled token-budget-safe Qwen profile if available
                    let compiled_profile = find_compiled_qwen_profile(&item.name, project_path);
                    let content_opt = compiled_profile
                        .and_then(|p| fs::read_to_string(p).ok())
                        .or_else(|| fs::read_to_string(&item.path).ok());
                    if let Some(raw) = content_opt {
                        let remaining = MAX_TOTAL_CUSTOMIZATION_CHARS.saturating_sub(total_chars);
                        let cap = MAX_PER_SKILL_CHARS.min(remaining);
                        if cap >= 200 {
                            let content = truncate_chars(&raw, cap);
                            total_chars += content.chars().count();
                            resolved.push(ResolvedCustomization {
                                command: item.command.clone(),
                                name: item.name.clone(),
                                kind: item.kind.clone(),
                                content,
                            });
                        }
                    }
                }
                break;
            }
        }
    }

    if wants_rules {
        let mut added_rules = 0usize;
        for item in registry
            .skills_and_rules
            .iter()
            .filter(|i| i.kind == "rule")
        {
            if added_rules >= 3 || total_chars >= MAX_TOTAL_CUSTOMIZATION_CHARS {
                break;
            }
            let matches_specific = specific_rule_queries.is_empty()
                || specific_rule_queries
                    .iter()
                    .any(|q| item.name.to_ascii_lowercase().contains(q));
            if !matches_specific {
                continue;
            }
            if seen_paths.insert(item.path.clone()) {
                if let Ok(raw) = fs::read_to_string(&item.path) {
                    let remaining = MAX_TOTAL_CUSTOMIZATION_CHARS.saturating_sub(total_chars);
                    let cap = MAX_PER_RULE_CHARS.min(remaining);
                    if cap >= 200 {
                        let content = truncate_chars(&raw, cap);
                        total_chars += content.chars().count();
                        resolved.push(ResolvedCustomization {
                            command: "@rules:".to_string(),
                            name: item.name.clone(),
                            kind: "rule".to_string(),
                            content,
                        });
                        added_rules += 1;
                    }
                }
            }
        }
    }

    resolved
}

/// Helper to parse YAML frontmatter from a markdown string
fn parse_frontmatter(content: &str) -> (Option<String>, Option<String>) {
    let mut name = None;
    let mut description: Option<String> = None;

    if content.starts_with("---") {
        let parts: Vec<&str> = content.splitn(3, "---").collect();
        if parts.len() >= 3 {
            let yaml_block = parts[1];
            let mut in_multiline_desc = false;
            let mut desc_lines: Vec<&str> = Vec::new();

            for line in yaml_block.lines() {
                let trimmed = line.trim();
                if let Some(val) = trimmed.strip_prefix("name:") {
                    in_multiline_desc = false;
                    name = Some(val.trim().trim_matches('"').trim_matches('\'').to_string());
                } else if let Some(val) = trimmed.strip_prefix("description:") {
                    let val_trimmed = val.trim().trim_matches('"').trim_matches('\'');
                    if val_trimmed == ">-"
                        || val_trimmed == ">"
                        || val_trimmed == "|"
                        || val_trimmed == "|-"
                        || val_trimmed.is_empty()
                    {
                        in_multiline_desc = true;
                        desc_lines.clear();
                    } else {
                        in_multiline_desc = false;
                        description = Some(val_trimmed.to_string());
                    }
                } else if in_multiline_desc {
                    if line.starts_with(' ') || line.starts_with('\t') {
                        let text = line.trim();
                        if !text.is_empty() {
                            desc_lines.push(text);
                        }
                    } else if !trimmed.is_empty() {
                        in_multiline_desc = false;
                    }
                }
            }

            if !desc_lines.is_empty() {
                let joined = desc_lines.join(" ");
                let mut char_iter = joined.chars();
                let truncated: String = char_iter.by_ref().take(180).collect();
                if char_iter.next().is_some() {
                    description = Some(format!("{}...", truncated));
                } else {
                    description = Some(truncated);
                }
            }
        }
    }

    let clean_desc = match description {
        Some(s) => {
            let t = s.trim();
            if !t.is_empty() && t != ">" && t != ">-" && t != "|" && t != "|-" {
                Some(t.to_string())
            } else {
                None
            }
        }
        None => None,
    };

    (name, clean_desc)
}

/// Helper to extract first non-empty header or description from markdown
fn extract_markdown_summary(content: &str, default_title: &str) -> (String, String) {
    let mut title = default_title.to_string();
    let mut description = String::new();

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("# ") && title == default_title {
            title = trimmed.trim_start_matches("# ").trim().to_string();
        } else if !trimmed.is_empty()
            && !trimmed.starts_with('#')
            && !trimmed.starts_with("---")
            && !trimmed.starts_with('>')
            && description.is_empty()
        {
            let mut char_iter = trimmed.chars();
            let truncated: String = char_iter.by_ref().take(130).collect();
            if char_iter.next().is_some() {
                description = format!("{}...", truncated);
            } else {
                description = truncated;
            }
            break;
        }
    }

    if description.is_empty() {
        description = format!("Инструкция и регламент {}", title);
    }

    (title, description)
}

fn scan_skills_dir(base_dir: &Path, scope: &str, items: &mut Vec<CustomizationItem>) {
    if !base_dir.exists() || !base_dir.is_dir() {
        return;
    }

    if let Ok(entries) = fs::read_dir(base_dir) {
        for entry in entries.flatten() {
            let skill_dir = entry.path();
            if skill_dir.is_dir() {
                let skill_file = skill_dir.join("SKILL.md");
                if skill_file.exists() && skill_file.is_file() {
                    let dir_name = skill_dir
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string();
                    if let Ok(content) = fs::read_to_string(&skill_file) {
                        let (fm_name, fm_desc) = parse_frontmatter(&content);
                        let (_md_title, md_desc) = extract_markdown_summary(&content, &dir_name);

                        let name = fm_name.unwrap_or(dir_name.clone());
                        let desc = fm_desc.filter(|s| !s.trim().is_empty()).unwrap_or(md_desc);
                        let command = format!("/{}", name);

                        items.push(CustomizationItem {
                            id: format!("skill-{}", name),
                            name,
                            command,
                            scope: scope.to_string(),
                            kind: "skill".to_string(),
                            description: desc,
                            path: skill_file.to_string_lossy().to_string(),
                        });
                    }
                }
            }
        }
    }
}

fn scan_rules_dir(rules_dir: &Path, scope: &str, items: &mut Vec<CustomizationItem>) {
    if !rules_dir.exists() || !rules_dir.is_dir() {
        return;
    }

    if let Ok(entries) = fs::read_dir(rules_dir) {
        for entry in entries.flatten() {
            let file_path = entry.path();
            if file_path.is_file() && file_path.extension().is_some_and(|ext| ext == "md") {
                let file_name = file_path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();
                if file_name == "README.md" {
                    continue;
                }
                if let Ok(content) = fs::read_to_string(&file_path) {
                    let (title, desc) = extract_markdown_summary(&content, &file_name);
                    items.push(CustomizationItem {
                        id: format!("rule-{}", file_name),
                        name: file_name.clone(),
                        command: format!("rule:{}", file_name.replace(".md", "")),
                        scope: scope.to_string(),
                        kind: "rule".to_string(),
                        description: format!("{}: {}", title, desc),
                        path: file_path.to_string_lossy().to_string(),
                    });
                }
            }
        }
    }
}

fn scan_agents_dir(agents_dir: &Path, items: &mut Vec<CustomizationItem>) {
    if !agents_dir.exists() || !agents_dir.is_dir() {
        return;
    }

    if let Ok(entries) = fs::read_dir(agents_dir) {
        for entry in entries.flatten() {
            let file_path = entry.path();
            if file_path.is_file() && file_path.extension().is_some_and(|ext| ext == "md") {
                let file_name = file_path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();
                if file_name == "README.md" {
                    continue;
                }
                let agent_name = file_name.replace(".md", "");
                if let Ok(content) = fs::read_to_string(&file_path) {
                    let (title, desc) = extract_markdown_summary(&content, &agent_name);
                    items.push(CustomizationItem {
                        id: format!("agent-{}", agent_name),
                        name: agent_name.clone(),
                        command: format!("/{}", agent_name),
                        scope: "Workspace".to_string(),
                        kind: "agent".to_string(),
                        description: format!("{} — {}", title, desc),
                        path: file_path.to_string_lossy().to_string(),
                    });
                }
            }
        }
    }
}

/// Locates the base LocalGhost IDE root containing core Rules and Subagents (Rule 12: no `current_dir()`).
pub fn find_ide_root() -> Option<PathBuf> {
    // 1. Search upwards from current_exe (works for both dev target/debug and packaged NSIS install)
    if let Ok(exe) = std::env::current_exe() {
        let mut p = exe.as_path();
        loop {
            if p.join("Rules").exists()
                && (p.join("Subagents").exists() || p.join(".agents").exists())
            {
                return Some(p.to_path_buf());
            }
            match p.parent() {
                Some(parent) => p = parent,
                None => break,
            }
        }
    }
    // 2. User AppData LocalGhost folder for packaged builds
    if let Ok(appdata) = std::env::var("APPDATA") {
        let app_root = PathBuf::from(appdata).join("LocalGhost");
        if app_root.join(".agents").exists() || app_root.join("Rules").exists() {
            return Some(app_root);
        }
    }
    // 3. Direct path in local dev environment
    let dev_root = PathBuf::from(r"k:\New project IDE");
    if dev_root.exists() && dev_root.join("Rules").exists() {
        return Some(dev_root);
    }
    None
}

#[tauri::command]
pub async fn cmd_customizations_list(
    project_path: Option<String>,
) -> Result<CustomizationsRegistry, String> {
    let mut skills_and_rules = Vec::new();
    let mut custom_agents = Vec::new();

    // 1. Scan IDE Built In rules, skills, and subagents (Always present in any workspace!)
    if let Some(ide_root) = find_ide_root() {
        // Built In Rules
        scan_rules_dir(&ide_root.join("Rules"), "Built In", &mut skills_and_rules);
        scan_rules_dir(
            &ide_root.join(".agents").join("rules"),
            "Built In",
            &mut skills_and_rules,
        );

        // Built In Skills
        scan_skills_dir(
            &ide_root.join(".agents").join("skills"),
            "Built In",
            &mut skills_and_rules,
        );
        scan_skills_dir(&ide_root.join("Skills"), "Built In", &mut skills_and_rules);

        // Built In Subagents
        scan_agents_dir(&ide_root.join("Subagents"), &mut custom_agents);
    }

    // 2. Scan Global User Skills and Rules (e.g. C:\Users\<User>\.gemini\...)
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let home_path = PathBuf::from(home);

        // Global GEMINI.md
        let global_gemini = home_path.join(".gemini").join("GEMINI.md");
        if global_gemini.exists() && global_gemini.is_file() {
            if let Ok(content) = fs::read_to_string(&global_gemini) {
                let (title, desc) = extract_markdown_summary(&content, "GEMINI.md");
                skills_and_rules.push(CustomizationItem {
                    id: "global-gemini".to_string(),
                    name: global_gemini.to_string_lossy().to_string(),
                    command: global_gemini.to_string_lossy().to_string(),
                    scope: "Global".to_string(),
                    kind: "rule".to_string(),
                    description: format!("{}: {}", title, desc),
                    path: global_gemini.to_string_lossy().to_string(),
                });
            }
        }

        // Global built-in skills from .gemini/antigravity/builtin/skills
        let global_skills = home_path
            .join(".gemini")
            .join("antigravity")
            .join("builtin")
            .join("skills");
        if global_skills.exists() {
            scan_skills_dir(&global_skills, "Built In", &mut skills_and_rules);
        }
    }

    // 3. Scan Workspace (Current Project) if specified and distinct
    if let Some(ref p) = project_path {
        let ws_path = PathBuf::from(p);
        let ide_root = find_ide_root();
        let is_distinct = ide_root.map(|ir| ir != ws_path).unwrap_or(true);

        if is_distinct && ws_path.exists() {
            // Workspace Skills
            scan_skills_dir(
                &ws_path.join(".agents").join("skills"),
                "Workspace",
                &mut skills_and_rules,
            );
            scan_skills_dir(&ws_path.join("Skills"), "Workspace", &mut skills_and_rules);

            // Workspace Rules
            scan_rules_dir(&ws_path.join("Rules"), "Workspace", &mut skills_and_rules);
            scan_rules_dir(
                &ws_path.join(".agents").join("rules"),
                "Workspace",
                &mut skills_and_rules,
            );

            // Workspace Special Rules
            for special in &["GEMINI.md", "AGENTS.md", ".cursorrules"] {
                let sp = ws_path.join(special);
                if sp.exists() && sp.is_file() {
                    if let Ok(content) = fs::read_to_string(&sp) {
                        let (title, desc) = extract_markdown_summary(&content, special);
                        skills_and_rules.push(CustomizationItem {
                            id: format!("ws-rule-{}", special),
                            name: special.to_string(),
                            command: format!("rule:{}", special),
                            scope: "Workspace".to_string(),
                            kind: "rule".to_string(),
                            description: format!("{}: {}", title, desc),
                            path: sp.to_string_lossy().to_string(),
                        });
                    }
                }
            }

            // Workspace Subagents
            scan_agents_dir(&ws_path.join("Subagents"), &mut custom_agents);
        }
    }

    // Sort and deduplicate (Workspace takes precedence over Built In)
    skills_and_rules.sort_by(|a, b| {
        let a_prio = if a.scope == "Workspace" {
            0
        } else if a.scope == "Built In" {
            1
        } else {
            2
        };
        let b_prio = if b.scope == "Workspace" {
            0
        } else if b.scope == "Built In" {
            1
        } else {
            2
        };
        a_prio.cmp(&b_prio).then_with(|| a.name.cmp(&b.name))
    });
    skills_and_rules
        .dedup_by(|a, b| a.name.to_lowercase() == b.name.to_lowercase() || a.command == b.command);

    custom_agents.sort_by(|a, b| a.name.cmp(&b.name));
    custom_agents.dedup_by(|a, b| a.name.to_lowercase() == b.name.to_lowercase());

    Ok(CustomizationsRegistry {
        skills_and_rules,
        custom_agents,
        plugins_count: 0,
    })
}

#[tauri::command]
pub async fn cmd_customization_read_file(
    file_path: String,
) -> Result<CustomizationFileDetails, String> {
    let path = Path::new(&file_path);
    if !path.exists() {
        return Err(format!("Файл не найден: {}", file_path));
    }

    let content = fs::read_to_string(path)
        .map_err(|e| format!("Ошибка чтения файла {}: {}", file_path, e))?;

    let file_name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string();
    let (title, _) = extract_markdown_summary(&content, &file_name);

    Ok(CustomizationFileDetails {
        path: file_path,
        title,
        content,
    })
}

#[tauri::command]
pub async fn cmd_customization_save_skill(
    project_path: Option<String>,
    skill_name: String,
    description: String,
    instructions: String,
) -> Result<CustomizationItem, String> {
    let clean_name = skill_name
        .trim()
        .trim_start_matches('/')
        .to_lowercase()
        .replace(' ', "-")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect::<String>();

    if clean_name.is_empty() {
        return Err("Имя скилла не может быть пустым".to_string());
    }

    let root = match project_path {
        Some(ref p) if !p.trim().is_empty() => PathBuf::from(p),
        _ => find_ide_root()
            .or_else(|| {
                std::env::var("APPDATA")
                    .ok()
                    .map(|a| PathBuf::from(a).join("LocalGhost"))
            })
            .or_else(|| {
                std::env::current_exe()
                    .ok()
                    .and_then(|e| e.parent().map(PathBuf::from))
            })
            .unwrap_or_else(std::env::temp_dir),
    };

    // Target path: .agents/skills/<clean_name>/SKILL.md
    let target_dir = root.join(".agents").join("skills").join(&clean_name);
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Не удалось создать директорию скилла: {}", e))?;

    let target_file = target_dir.join("SKILL.md");

    let clean_desc = description.trim();
    let final_desc = if clean_desc.is_empty() {
        format!("Скилл для автоматизации задачи: {}", clean_name)
    } else {
        clean_desc.to_string()
    };

    let body = if instructions.trim().contains("## ") {
        instructions.trim().to_string()
    } else {
        format!(
            r#"## Сводка навыка (Summary)
- **Назначение:** {}
- **Входные параметры:** Текст пользовательского запроса и файлы рабочего пространства (@file)
- **Ожидаемый результат:** Качественное пошаговое выполнение задачи с тестами

## Инструкции для ИИ-агента

{}"#,
            final_desc,
            instructions.trim()
        )
    };

    let content = format!(
        r#"---
name: {}
description: >-
  {}
---

# {}

> **Команда вызова:** `/{}`  
> **Статус:** ✅ Активен  

{}
"#,
        clean_name, final_desc, clean_name, clean_name, body
    );

    fs::write(&target_file, content)
        .map_err(|e| format!("Не удалось сохранить файл SKILL.md: {}", e))?;

    let command = format!("/{}", clean_name);

    Ok(CustomizationItem {
        id: format!("skill-{}", clean_name),
        name: clean_name,
        command,
        scope: "Workspace".to_string(),
        kind: "skill".to_string(),
        description: final_desc,
        path: target_file.to_string_lossy().to_string(),
    })
}
