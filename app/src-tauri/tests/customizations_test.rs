use localghost_core::commands::customizations::{
    cmd_customization_read_file, cmd_customization_save_skill, cmd_customizations_list,
};
use tempfile::tempdir;

#[tokio::test]
async fn test_customizations_list_scans_workspace() {
    let dir = tempdir().expect("Failed to create tempdir");
    let base_path = dir.path();

    // Create a mock skill: .agents/skills/my-super-skill/SKILL.md
    let skill_dir = base_path
        .join(".agents")
        .join("skills")
        .join("my-super-skill");
    std::fs::create_dir_all(&skill_dir).unwrap();
    let skill_content = r#"---
name: my-super-skill
description: "Тестовый скилл для проверки автоматизации"
---
# Super Skill
Инструкция для агента.
"#;
    std::fs::write(skill_dir.join("SKILL.md"), skill_content).unwrap();

    // Create a mock rule: Rules/01-test-rule.md
    let rules_dir = base_path.join("Rules");
    std::fs::create_dir_all(&rules_dir).unwrap();
    std::fs::write(
        rules_dir.join("01-test-rule.md"),
        "# Правило тестирования\nВсе тесты должны быть зелеными.",
    )
    .unwrap();

    // Create a mock agent: Subagents/test-agent.md
    let agents_dir = base_path.join("Subagents");
    std::fs::create_dir_all(&agents_dir).unwrap();
    std::fs::write(
        agents_dir.join("test-agent.md"),
        "# Test Agent\nАвтономный агент проверки.",
    )
    .unwrap();

    let registry = cmd_customizations_list(Some(base_path.to_string_lossy().to_string()))
        .await
        .expect("Failed to list customizations");

    assert!(
        registry
            .skills_and_rules
            .iter()
            .any(|s| s.name == "my-super-skill" && s.command == "/my-super-skill"),
        "my-super-skill not found in registry"
    );

    assert!(
        registry
            .skills_and_rules
            .iter()
            .any(|r| r.name == "01-test-rule.md"),
        "01-test-rule.md not found in registry"
    );

    assert!(
        registry
            .custom_agents
            .iter()
            .any(|a| a.name == "test-agent"),
        "test-agent not found in registry"
    );
}

#[tokio::test]
async fn test_customization_read_file() {
    let dir = tempdir().expect("Failed to create tempdir");
    let file_path = dir.path().join("SKILL.md");
    std::fs::write(
        &file_path,
        "# Тестовый заголовок\nПодробный текст правил для чтения.",
    )
    .unwrap();

    let details = cmd_customization_read_file(file_path.to_string_lossy().to_string())
        .await
        .expect("Failed to read file");

    assert_eq!(details.title, "Тестовый заголовок");
    assert!(details.content.contains("Подробный текст правил"));
}

#[tokio::test]
async fn test_customization_save_skill_creates_file_and_command() {
    let dir = tempdir().expect("Failed to create tempdir");
    let base_path = dir.path().to_string_lossy().to_string();

    let created = cmd_customization_save_skill(
        Some(base_path.clone()),
        "auto-cleaner".to_string(),
        "Автоматическая очистка временных файлов".to_string(),
        "Шаг 1: Найти tmp файлы. Шаг 2: Удалить их.".to_string(),
    )
    .await
    .expect("Failed to save skill");

    assert_eq!(created.name, "auto-cleaner");
    assert_eq!(created.command, "/auto-cleaner");

    let expected_file = dir
        .path()
        .join(".agents")
        .join("skills")
        .join("auto-cleaner")
        .join("SKILL.md");

    assert!(
        expected_file.exists(),
        "Target SKILL.md file must exist on disk"
    );

    let saved_content = std::fs::read_to_string(&expected_file).unwrap();
    assert!(saved_content.contains("name: auto-cleaner"));
    assert!(saved_content.contains("Автоматическая очистка временных файлов"));
    assert!(saved_content.contains("Шаг 1: Найти tmp файлы"));
}

#[tokio::test]
async fn test_customizations_list_parses_multiline_yaml_descriptions() {
    let dir = tempdir().expect("Failed to create tempdir");
    let base_path = dir.path();

    // Create a mock skill with `>-` multiline scalar
    let skill_dir = base_path
        .join(".agents")
        .join("skills")
        .join("multiline-skill");
    std::fs::create_dir_all(&skill_dir).unwrap();
    let skill_content = r#"---
name: multiline-skill
description: >-
  Активирует Регламент-01: Air-Gapped Shield и 100% Offline-First изоляция.
  Используй ВСЕГДА, когда работа касается сетевых вызовов.
---
# Multiline Skill
Контент скилла.
"#;
    std::fs::write(skill_dir.join("SKILL.md"), skill_content).unwrap();

    let registry = cmd_customizations_list(Some(base_path.to_string_lossy().to_string()))
        .await
        .expect("Failed to list customizations");

    let skill = registry
        .skills_and_rules
        .iter()
        .find(|s| s.name == "multiline-skill")
        .expect("multiline-skill not found");

    assert!(
        skill.description.contains("Air-Gapped Shield"),
        "Description must contain multiline text, got: {}",
        skill.description
    );
}
