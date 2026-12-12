use std::fs::{self, File};
use std::io::{Cursor, Read};
use std::path::{Component, Path, PathBuf};
use std::time::Instant;

use tar::{Archive, Builder, EntryType, Header};

use crate::storage::DatabaseManager;

use super::models::{ProjectInitFlags, ProjectTemplateMetadata, UnpackTemplateResult};
use super::path_validator::{
    is_forbidden_system_path, is_valid_project_name, is_win32_reserved_name,
};

/// Maximum allowed uncompressed size when unpacking a `tar.zst` project template (100 MiB).
pub const MAX_TEMPLATE_UNCOMPRESSED_BYTES: u64 = 100 * 1024 * 1024;

type TemplateFileEntry = (&'static str, &'static str);

struct TemplateSpec<'a> {
    id: &'a str,
    display_name: &'a str,
    description: &'a str,
    category: &'a str,
    stack_tags: &'a [&'a str],
    icon: &'a str,
    default_entry_file: &'a str,
}

const TEMPLATE_SPECS: &[TemplateSpec<'static>] = &[
    TemplateSpec {
        id: "react-vite",
        display_name: "React 19 + Vite + Tailwind v4",
        description:
            "Современное SPA-приложение на React 19, Vite и Vitest для быстрой оффлайн-разработки.",
        category: "web",
        stack_tags: &["React 19", "Vite", "Tailwind v4", "Vitest"],
        icon: "atom",
        default_entry_file: "src/App.tsx",
    },
    TemplateSpec {
        id: "tauri-desktop",
        display_name: "Tauri v2 Desktop (Rust + React)",
        description: "Нативное десктопное приложение Tauri v2 с Rust-ядром, React 19 и тестами.",
        category: "desktop",
        stack_tags: &["Tauri v2", "Rust", "React 19", "Vitest"],
        icon: "monitor",
        default_entry_file: "src/App.tsx",
    },
    TemplateSpec {
        id: "rust-cli",
        display_name: "Rust CLI Application",
        description:
            "Консольная утилита на Rust 2021 с модульной структурой и встроенными cargo test.",
        category: "rust",
        stack_tags: &["Rust 2021", "CLI", "cargo test"],
        icon: "terminal",
        default_entry_file: "src/main.rs",
    },
    TemplateSpec {
        id: "python-fastapi",
        display_name: "Python FastAPI Service",
        description: "Локальный REST-сервис на FastAPI с типизацией Pydantic и автотестами pytest.",
        category: "python",
        stack_tags: &["Python 3.12", "FastAPI", "pytest"],
        icon: "server",
        default_entry_file: "app/main.py",
    },
    TemplateSpec {
        id: "python-ai",
        display_name: "Python Local AI Pipeline",
        description:
            "Автономный AI-пайплайн для локального инференса (127.0.0.1) с pytest smoke-тестами.",
        category: "python",
        stack_tags: &["Python 3.12", "Local LLM", "pytest"],
        icon: "sparkles",
        default_entry_file: "src/pipeline.py",
    },
    TemplateSpec {
        id: "nodejs-ts",
        display_name: "Node.js + TypeScript 5",
        description: "Строгий TypeScript 5 сервис под Node.js без any и с готовыми тестами Vitest.",
        category: "web",
        stack_tags: &["Node.js", "TypeScript 5", "Vitest"],
        icon: "hexagon",
        default_entry_file: "src/index.ts",
    },
    TemplateSpec {
        id: "vue3-vite",
        display_name: "Vue 3 + Vite + TypeScript",
        description: "Реактивное приложение на Vue 3 Composition API, TypeScript и Vitest.",
        category: "web",
        stack_tags: &["Vue 3", "Vite", "TypeScript", "Vitest"],
        icon: "layers",
        default_entry_file: "src/App.vue",
    },
    TemplateSpec {
        id: "blank",
        display_name: "Blank Offline Workspace",
        description: "Чистый каркас проекта LocalGhost IDE с базовым README и smoke-тестом Vitest.",
        category: "blank",
        stack_tags: &["Minimal", "Offline", "Vitest"],
        icon: "folder",
        default_entry_file: "README.md",
    },
];

fn make_meta(spec: &TemplateSpec<'_>) -> ProjectTemplateMetadata {
    ProjectTemplateMetadata {
        id: spec.id.to_string(),
        name: spec.id.to_string(),
        display_name: spec.display_name.to_string(),
        description: spec.description.to_string(),
        category: spec.category.to_string(),
        stack_tags: spec.stack_tags.iter().map(|s| (*s).to_string()).collect(),
        icon: spec.icon.to_string(),
        archive_path: format!("resources/templates/{}.tar.zst", spec.id),
        default_entry_file: spec.default_entry_file.to_string(),
        has_preconfigured_tests: true,
    }
}

/// Returns the catalog of 8 built-in offline project templates.
pub fn get_available_templates() -> Vec<ProjectTemplateMetadata> {
    TEMPLATE_SPECS.iter().map(make_meta).collect()
}

fn react_vite_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "package.json",
            "{\n  \"name\": \"{{PROJECT_NAME}}\",\n  \"private\": true,\n  \"version\": \"0.1.0\",\n  \"type\": \"module\",\n  \"scripts\": {\n    \"dev\": \"vite\",\n    \"build\": \"vite build\",\n    \"test\": \"vitest run\"\n  }\n}\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first React 19 + Vite + Tailwind v4 project initialized by LocalGhost IDE.\n",
        ),
        (
            "index.html",
            "<!doctype html>\n<html lang=\"ru\">\n  <head><meta charset=\"UTF-8\" /><title>{{PROJECT_NAME}}</title></head>\n  <body><div id=\"root\"></div><script type=\"module\" src=\"/src/App.tsx\"></script></body>\n</html>\n",
        ),
        (
            "src/App.tsx",
            "export function App(): string {\n  return '{{PROJECT_NAME}} ready';\n}\n",
        ),
        (
            "src/__tests__/App.test.tsx",
            "import { describe, expect, it } from 'vitest';\nimport { App } from '../App';\n\ndescribe('{{PROJECT_NAME}} smoke', () => {\n  it('renders project greeting', () => {\n    expect(App()).toContain('{{PROJECT_NAME}}');\n  });\n});\n",
        ),
    ]
}

fn tauri_desktop_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "package.json",
            "{\n  \"name\": \"{{PROJECT_NAME}}\",\n  \"private\": true,\n  \"version\": \"0.1.0\",\n  \"type\": \"module\",\n  \"scripts\": {\n    \"dev\": \"vite\",\n    \"test\": \"vitest run\"\n  }\n}\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first Tauri v2 Desktop workspace initialized by LocalGhost IDE.\n",
        ),
        (
            "src-tauri/Cargo.toml",
            "[package]\nname = \"{{PROJECT_NAME}}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
        ),
        (
            "src-tauri/src/lib.rs",
            "pub fn app_banner() -> &'static str {\n    \"{{PROJECT_NAME}}\"\n}\n\n#[cfg(test)]\nmod tests {\n    use super::*;\n    #[test]\n    fn smoke_banner() {\n        assert_eq!(app_banner(), \"{{PROJECT_NAME}}\");\n    }\n}\n",
        ),
        (
            "src/App.tsx",
            "export function App(): string {\n  return '{{PROJECT_NAME}} desktop';\n}\n",
        ),
        (
            "src/__tests__/App.test.tsx",
            "import { describe, expect, it } from 'vitest';\nimport { App } from '../App';\n\ndescribe('{{PROJECT_NAME}} desktop smoke', () => {\n  it('returns desktop banner', () => {\n    expect(App()).toContain('{{PROJECT_NAME}}');\n  });\n});\n",
        ),
    ]
}

fn rust_cli_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "Cargo.toml",
            "[package]\nname = \"{{PROJECT_NAME}}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first Rust CLI project initialized by LocalGhost IDE.\n",
        ),
        (
            "src/main.rs",
            "fn greeting() -> &'static str {\n    \"{{PROJECT_NAME}} CLI ready\"\n}\n\nfn main() {\n    println!(\"{}\", greeting());\n}\n\n#[cfg(test)]\nmod tests {\n    use super::*;\n    #[test]\n    fn smoke_cli_greeting() {\n        assert!(greeting().contains(\"{{PROJECT_NAME}}\"));\n    }\n}\n",
        ),
    ]
}

fn python_fastapi_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "pyproject.toml",
            "[project]\nname = \"{{PROJECT_NAME}}\"\nversion = \"0.1.0\"\nrequires-python = \">=3.12\"\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first Python FastAPI service initialized by LocalGhost IDE.\n",
        ),
        (
            "app/main.py",
            "def health_status() -> dict[str, str]:\n    return {\"service\": \"{{PROJECT_NAME}}\", \"status\": \"ok\"}\n",
        ),
        (
            "tests/test_main.py",
            "from app.main import health_status\n\n\ndef test_health_status() -> None:\n    result = health_status()\n    assert result[\"service\"] == \"{{PROJECT_NAME}}\"\n    assert result[\"status\"] == \"ok\"\n",
        ),
    ]
}

fn python_ai_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "pyproject.toml",
            "[project]\nname = \"{{PROJECT_NAME}}\"\nversion = \"0.1.0\"\nrequires-python = \">=3.12\"\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first Local AI Python pipeline initialized by LocalGhost IDE.\n",
        ),
        (
            "src/pipeline.py",
            "LOCAL_ENDPOINT = \"http://127.0.0.1:8080\"\n\n\ndef build_prompt(task: str) -> str:\n    return f\"[{{PROJECT_NAME}}] {task.strip()}\"\n",
        ),
        (
            "tests/test_pipeline.py",
            "from src.pipeline import LOCAL_ENDPOINT, build_prompt\n\n\ndef test_local_pipeline_smoke() -> None:\n    assert LOCAL_ENDPOINT.startswith(\"http://127.0.0.1\")\n    assert \"{{PROJECT_NAME}}\" in build_prompt(\"analyze\")\n",
        ),
    ]
}

fn nodejs_ts_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "package.json",
            "{\n  \"name\": \"{{PROJECT_NAME}}\",\n  \"private\": true,\n  \"version\": \"0.1.0\",\n  \"type\": \"module\",\n  \"scripts\": {\n    \"test\": \"vitest run\"\n  }\n}\n",
        ),
        (
            "tsconfig.json",
            "{\n  \"compilerOptions\": {\n    \"target\": \"ES2022\",\n    \"module\": \"NodeNext\",\n    \"strict\": true\n  }\n}\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first Node.js + TypeScript 5 workspace initialized by LocalGhost IDE.\n",
        ),
        (
            "src/index.ts",
            "export function serviceName(): string {\n  return '{{PROJECT_NAME}}';\n}\n",
        ),
        (
            "src/__tests__/index.test.ts",
            "import { describe, expect, it } from 'vitest';\nimport { serviceName } from '../index';\n\ndescribe('{{PROJECT_NAME}} smoke', () => {\n  it('returns service name', () => {\n    expect(serviceName()).toBe('{{PROJECT_NAME}}');\n  });\n});\n",
        ),
    ]
}

fn vue3_vite_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "package.json",
            "{\n  \"name\": \"{{PROJECT_NAME}}\",\n  \"private\": true,\n  \"version\": \"0.1.0\",\n  \"type\": \"module\",\n  \"scripts\": {\n    \"dev\": \"vite\",\n    \"test\": \"vitest run\"\n  }\n}\n",
        ),
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nOffline-first Vue 3 + Vite + TypeScript workspace initialized by LocalGhost IDE.\n",
        ),
        (
            "src/App.vue",
            "<script setup lang=\"ts\">\nconst title = '{{PROJECT_NAME}}';\n</script>\n<template><main>{{ title }}</main></template>\n",
        ),
        (
            "src/__tests__/App.test.ts",
            "import { describe, expect, it } from 'vitest';\n\ndescribe('{{PROJECT_NAME}} vue smoke', () => {\n  it('exposes project title', () => {\n    expect('{{PROJECT_NAME}}'.length).toBeGreaterThan(0);\n  });\n});\n",
        ),
    ]
}

fn blank_files() -> Vec<TemplateFileEntry> {
    vec![
        (
            "README.md",
            "# {{PROJECT_NAME}}\n\nBlank offline-first workspace initialized by LocalGhost IDE.\n",
        ),
        (
            "package.json",
            "{\n  \"name\": \"{{PROJECT_NAME}}\",\n  \"private\": true,\n  \"version\": \"0.1.0\",\n  \"scripts\": {\n    \"test\": \"vitest run\"\n  }\n}\n",
        ),
        (
            "tests/smoke.test.ts",
            "import { describe, expect, it } from 'vitest';\n\ndescribe('{{PROJECT_NAME}} smoke', () => {\n  it('passes baseline assertion', () => {\n    expect('{{PROJECT_NAME}}').toBeTruthy();\n  });\n});\n",
        ),
    ]
}

fn template_files(template_id: &str) -> Option<Vec<TemplateFileEntry>> {
    match template_id {
        "react-vite" => Some(react_vite_files()),
        "tauri-desktop" => Some(tauri_desktop_files()),
        "rust-cli" => Some(rust_cli_files()),
        "python-fastapi" => Some(python_fastapi_files()),
        "python-ai" => Some(python_ai_files()),
        "nodejs-ts" => Some(nodejs_ts_files()),
        "vue3-vite" => Some(vue3_vite_files()),
        "blank" => Some(blank_files()),
        _ => None,
    }
}

fn build_rich_starter_docs(spec: &TemplateSpec<'_>, project_name: &str) -> Vec<(String, String)> {
    let stack_csv = spec.stack_tags.join(", ");
    let stack_bullets = spec
        .stack_tags
        .iter()
        .map(|t| format!("- **{t}**"))
        .collect::<Vec<_>>()
        .join("\n");

    let (install_cmd, dev_cmd, test_cmd) = match spec.category {
        "rust" => ("cargo fetch", "cargo run", "cargo test"),
        "python" => (
            "python -m venv .venv && .venv\\Scripts\\pip install -r requirements.txt",
            "python -m uvicorn app.main:app --reload",
            "pytest",
        ),
        _ => ("pnpm install", "pnpm dev", "pnpm test"),
    };

    let readme = format!(
        "# {project_name}\n\n\
         > **Шаблон:** {display} (`{id}`)  \n\
         > **Стек:** {stack_csv}  \n\
         > **Точка входа:** `{entry}`  \n\
         > **Среда:** LocalGhost IDE (100% Offline-First, Road Map 3.0)\n\n\
         ## 1. Назначение проекта\n\n\
         {desc}\n\n\
         ## 2. Технологический стек\n\n\
         {stack_bullets}\n\n\
         ## 3. Быстрый старт\n\n\
         ```bash\n\
         # Установка зависимостей\n\
         {install_cmd}\n\n\
         # Локальный запуск\n\
         {dev_cmd}\n\n\
         # Прогон автотестов\n\
         {test_cmd}\n\
         ```\n\n\
         ## 4. Документация проекта (Первая итерация)\n\n\
         - [docs/STACK.md](docs/STACK.md) — зафиксированный стек, версии и стандарты качества\n\
         - [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — слоистая архитектура, границы модулей и безопасность\n\
         - [docs/ROADMAP.md](docs/ROADMAP.md) — пошаговый план Итерации 1 → Итерации 2 → Релиза\n\
         - [.agents/rules/project-context.md](.agents/rules/project-context.md) — контекст и правила для локального AI-ассистента\n",
        display = spec.display_name,
        id = spec.id,
        entry = spec.default_entry_file,
        desc = spec.description,
    );

    let stack_md = format!(
        "# Технологический стек — {project_name}\n\n\
         ## Зафиксированные компоненты\n\n\
         | Слой | Технология / Инструмент | Назначение |\n\
         | :--- | :--- | :--- |\n\
         | **Профиль шаблона** | `{display}` | Базовая платформа и структура каталогов |\n\
         | **Ключевой стек** | `{stack_csv}` | Основная логика, сборка и тестирование |\n\
         | **Точка входа** | `{entry}` | Корневой модуль приложения |\n\
         | **Тестирование** | `{test_cmd}` | Обязательная регрессионная проверка (Zero Untested Code) |\n\n\
         ## Инварианты качества\n\n\
         1. **Строгая типизация:** запрещён тип `any` (TS) и `.unwrap()` в production-коде (Rust).\n\
         2. **Offline-First:** все локальные сервисы слушают только `127.0.0.1`; скрытая телеметрия запрещена.\n\
         3. **Модульность:** функции <= 50 строк, вложенность <= 3 уровней, цикломатическая сложность <= 12.\n\
         4. **Тесты:** каждая новая функция покрывается модульным тестом до закрытия задачи.\n",
        display = spec.display_name,
        entry = spec.default_entry_file,
    );

    let arch_md = format!(
        "# Архитектура — {project_name}\n\n\
         ## 1. Общая схема слоёв\n\n\
         ```text\n\
         ┌────────────────────────────────────────────────────────────┐\n\
         │  Presentation / Entry ({entry})                            │\n\
         ├────────────────────────────────────────────────────────────┤\n\
         │  Domain & Business Logic (Чистые функции, валидация, DTO)  │\n\
         ├────────────────────────────────────────────────────────────┤\n\
         │  Data / Storage / External Adapters (Файлы, SQLite, API)   │\n\
         └────────────────────────────────────────────────────────────┘\n\
         ```\n\n\
         ## 2. Границы модулей и правила разработки\n\n\
         - **Точка входа (`{entry}`):** только композиция и инициализация, без тяжёлой бизнес-логики.\n\
         - **Бизнес-логика:** изолированные, детерминированные функции, легко тестируемые через `{test_cmd}`.\n\
         - **Обработка ошибок:** никаких молчаливых `catch {{}}` — все ошибки возвращаются с понятным описанием.\n\
         - **Секреты:** ключи и токены хранятся только в `.env` (в `.gitignore`) и никогда не коммитятся в Git.\n",
        entry = spec.default_entry_file,
    );

    let roadmap_md = format!(
        "# План разработки (Roadmap) — {project_name}\n\n\
         ## Итерация 1: Каркас и сквозной критический путь (MVP)\n\
         - [x] Инициализация проекта по шаблону `{display}` (`{stack_csv}`)\n\
         - [x] Фиксация стартовой документации (`README.md`, `docs/STACK.md`, `docs/ARCHITECTURE.md`)\n\
         - [x] Настройка Git, чекпоинта `CP-000` и базового smoke-теста (`{test_cmd}`)\n\
         - [ ] Описать главный пользовательский сценарий и сущности домена\n\
         - [ ] Реализовать первый вертикальный срез (ввод → логика → вывод) с тестами\n\n\
         ## Итерация 2: Расширение функционала и отказоустойчивость\n\
         - [ ] Добавить обработку граничных состояний (пусто, ошибка, загрузка, отмена)\n\
         - [ ] Провести рефакторинг по DRY и проверить покрытие тестами\n\n\
         ## Gate релиза\n\
         - [ ] Все тесты (`{test_cmd}`) и статические проверки проходят с 0 ошибок\n\
         - [ ] Документация синхронизирована с актуальным кодом\n",
        display = spec.display_name,
    );

    let ai_rules = format!(
        "# Контекст проекта для AI-ассистента — {project_name}\n\n\
         - **Стек:** {stack_csv} (`{display}`)\n\
         - **Точка входа:** `{entry}`\n\
         - **Команда тестов:** `{test_cmd}`\n\
         - **Обязательные правила:**\n\
           1. Перед изменением кода изучить `docs/STACK.md`, `docs/ARCHITECTURE.md` и `docs/ROADMAP.md`.\n\
           2. Любую новую логику сразу сопровождать юнит-тестами (`{test_cmd}`).\n\
           3. После завершения этапа обновлять чеклист в `docs/ROADMAP.md`.\n",
        display = spec.display_name,
        entry = spec.default_entry_file,
    );

    vec![
        ("README.md".to_string(), readme),
        ("docs/STACK.md".to_string(), stack_md),
        ("docs/ARCHITECTURE.md".to_string(), arch_md),
        ("docs/ROADMAP.md".to_string(), roadmap_md),
        (".agents/rules/project-context.md".to_string(), ai_rules),
    ]
}

fn append_tar_entry(
    builder: &mut Builder<zstd::stream::write::Encoder<'static, Vec<u8>>>,
    rel_path: &str,
    content: &str,
) -> Result<(), String> {
    let bytes = content.as_bytes();
    let mut header = Header::new_gnu();
    header.set_size(bytes.len() as u64);
    header.set_mode(0o644);
    header.set_entry_type(EntryType::Regular);
    header.set_cksum();
    builder
        .append_data(&mut header, rel_path, bytes)
        .map_err(|e| format!("TAR_APPEND_FAILED ({rel_path}): {e}"))
}

/// Builds an in-memory `tar.zst` archive for the requested offline template with `{{PROJECT_NAME}}` substituted.
pub fn build_template_tar_zst(template_id: &str, project_name: &str) -> Result<Vec<u8>, String> {
    let files =
        template_files(template_id).ok_or_else(|| format!("UNKNOWN_TEMPLATE: {template_id}"))?;
    let spec = TEMPLATE_SPECS
        .iter()
        .find(|s| s.id == template_id)
        .ok_or_else(|| format!("UNKNOWN_TEMPLATE: {template_id}"))?;
    let encoder = zstd::stream::write::Encoder::new(Vec::new(), 3)
        .map_err(|e| format!("ZSTD_ENCODER_INIT_FAILED: {e}"))?;
    let mut builder = Builder::new(encoder);

    // Emit template files (skipping minimal README.md which is replaced by rich starter README.md)
    for (rel_path, content_template) in files {
        if rel_path == "README.md" {
            continue;
        }
        let rendered = content_template.replace("{{PROJECT_NAME}}", project_name);
        append_tar_entry(&mut builder, rel_path, &rendered)?;
    }

    // Emit rich first-iteration documentation, stack passport, architecture, roadmap, and AI rules
    for (rel_path, content) in build_rich_starter_docs(spec, project_name) {
        append_tar_entry(&mut builder, &rel_path, &content)?;
    }

    let encoder = builder
        .into_inner()
        .map_err(|e| format!("TAR_FINALIZE_FAILED: {e}"))?;
    encoder
        .finish()
        .map_err(|e| format!("ZSTD_FINISH_FAILED: {e}"))
}

fn sanitize_archive_entry_path(raw_path: &Path) -> Result<PathBuf, String> {
    if raw_path.is_absolute() {
        return Err(format!(
            "PATH_TRAVERSAL_BLOCKED: Absolute path in archive: {}",
            raw_path.display()
        ));
    }
    let mut clean = PathBuf::new();
    for comp in raw_path.components() {
        match comp {
            Component::Normal(seg) => clean.push(seg),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!(
                    "PATH_TRAVERSAL_BLOCKED: Unsafe component in archive path: {}",
                    raw_path.display()
                ));
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err("PATH_TRAVERSAL_BLOCKED: Empty archive entry path".to_string());
    }
    Ok(clean)
}

fn write_regular_entry<R: Read>(
    entry: R,
    dest_path: &Path,
    total_written: &mut u64,
    max_uncompressed_bytes: u64,
) -> Result<(), String> {
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("FS_CREATE_PARENT_FAILED ({}): {e}", parent.display()))?;
    }
    let remaining = max_uncompressed_bytes.saturating_sub(*total_written);
    let mut limited = entry.take(remaining.saturating_add(1));
    let mut out_file = File::create(dest_path)
        .map_err(|e| format!("FS_CREATE_FILE_FAILED ({}): {e}", dest_path.display()))?;
    let written = std::io::copy(&mut limited, &mut out_file)
        .map_err(|e| format!("FS_WRITE_FAILED ({}): {e}", dest_path.display()))?;
    drop(out_file);
    if written > remaining {
        let _ = fs::remove_file(dest_path);
        return Err(format!(
            "ARCHIVE_SIZE_LIMIT_EXCEEDED: Uncompressed payload exceeds {max_uncompressed_bytes} bytes"
        ));
    }
    *total_written = total_written.saturating_add(written);
    Ok(())
}

/// Safely unpacks a `tar.zst` archive into `target_dir` with Path Traversal, Symlink, and 100 MiB Zip-Bomb guards.
pub fn unpack_tar_zst_safely(
    archive_bytes: &[u8],
    target_dir: &Path,
) -> Result<Vec<String>, String> {
    unpack_tar_zst_with_limit(archive_bytes, target_dir, MAX_TEMPLATE_UNCOMPRESSED_BYTES)
}

/// Safely unpacks a `tar.zst` archive into `target_dir` enforcing a custom uncompressed byte limit.
pub fn unpack_tar_zst_with_limit(
    archive_bytes: &[u8],
    target_dir: &Path,
    max_uncompressed_bytes: u64,
) -> Result<Vec<String>, String> {
    fs::create_dir_all(target_dir)
        .map_err(|e| format!("FS_CREATE_TARGET_FAILED ({}): {e}", target_dir.display()))?;

    let decoder = zstd::stream::read::Decoder::new(Cursor::new(archive_bytes))
        .map_err(|e| format!("ZSTD_DECODER_INIT_FAILED: {e}"))?;
    let mut archive = Archive::new(decoder);
    let entries = archive
        .entries()
        .map_err(|e| format!("TAR_READ_ENTRIES_FAILED: {e}"))?;

    let mut total_written = 0u64;
    let mut created_files = Vec::new();

    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("TAR_ENTRY_CORRUPT: {e}"))?;
        let entry_type = entry.header().entry_type();
        if !matches!(entry_type, EntryType::Regular | EntryType::Directory) {
            return Err(format!(
                "UNSAFE_ARCHIVE_ENTRY_TYPE: Blocked non-regular tar entry {:?}",
                entry_type
            ));
        }

        let raw_path = entry
            .path()
            .map_err(|e| format!("TAR_ENTRY_PATH_INVALID: {e}"))?
            .into_owned();
        let rel_path = sanitize_archive_entry_path(&raw_path)?;
        let dest_path = target_dir.join(&rel_path);

        if entry_type == EntryType::Directory {
            fs::create_dir_all(&dest_path)
                .map_err(|e| format!("FS_CREATE_DIR_FAILED ({}): {e}", dest_path.display()))?;
            continue;
        }

        write_regular_entry(
            entry,
            &dest_path,
            &mut total_written,
            max_uncompressed_bytes,
        )?;
        created_files.push(rel_path.to_string_lossy().replace('\\', "/"));
    }

    Ok(created_files)
}

fn validate_unpack_inputs(target_path: &Path, project_name: &str) -> Result<(), String> {
    if is_win32_reserved_name(project_name) {
        return Err(format!(
            "RESERVED_WIN32_NAME: '{project_name}' is a reserved Windows device name"
        ));
    }
    if !is_valid_project_name(project_name) {
        return Err(format!(
            "INVALID_CHARS: '{project_name}' is not a valid project name"
        ));
    }
    if !target_path.is_absolute() {
        return Err("INVALID_TARGET_PATH: Target path must be absolute".to_string());
    }
    if is_forbidden_system_path(target_path) {
        return Err(format!(
            "FORBIDDEN_SYSTEM_PATH: Refusing to unpack into '{}'",
            target_path.display()
        ));
    }
    if let Some(parent) = target_path.parent() {
        if is_forbidden_system_path(parent) {
            return Err(format!(
                "FORBIDDEN_SYSTEM_PATH: Refusing to unpack under '{}'",
                parent.display()
            ));
        }
    }
    Ok(())
}

/// Validates inputs, builds and unpacks an offline `tar.zst` template, and initializes `.localghost/project.db` when requested.
pub fn unpack_project_template(
    template_id: &str,
    target_path: &Path,
    project_name: &str,
    flags: &ProjectInitFlags,
) -> Result<UnpackTemplateResult, String> {
    validate_unpack_inputs(target_path, project_name)?;

    let meta = get_available_templates()
        .into_iter()
        .find(|t| t.id == template_id)
        .ok_or_else(|| format!("UNKNOWN_TEMPLATE: {template_id}"))?;

    let start = Instant::now();
    let archive_bytes = build_template_tar_zst(template_id, project_name)?;
    let files_created = unpack_tar_zst_safely(&archive_bytes, target_path)?;

    let mut adaptive_memory_initialized = false;
    if flags.init_adaptive_memory {
        DatabaseManager::init_project_db(target_path)?;
        adaptive_memory_initialized = true;
    }

    let elapsed_ms = start.elapsed().as_millis() as u64;
    Ok(UnpackTemplateResult {
        template_id: meta.id,
        project_name: project_name.to_string(),
        target_path: target_path.to_string_lossy().to_string(),
        files_created,
        elapsed_ms,
        adaptive_memory_initialized,
        default_entry_file: meta.default_entry_file,
    })
}
