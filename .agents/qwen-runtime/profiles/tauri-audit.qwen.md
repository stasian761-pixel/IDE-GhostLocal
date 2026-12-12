# SKILL: tauri-audit
TRIGGER: Статический аудит конфигурации, безопасности, прав capabilities, CSP и параметров сборки десктопного приложения Tauri v2 в LocalGhost IDE. Выполняет проверку tauri.conf.json, Cargo.toml, отсутствия уязвимостей в IPC/Capabilities, корректности frameless-окон, системного трея и готовности к релизной сборке (TASK-001, TASK-042). Вызывается командами /tauri-audit, /audit-tauri.

## INSTRUCTIONS
# Навык: Статический аудит и верификация Tauri v2 (`tauri-audit`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE
> **Статус:** Обязательный инструмент контроля качества (Quality Gate)
> **Команды вызова:** `/tauri-audit`, `/audit-tauri`
> **Основной скрипт:** [`scripts/audit/tauri_audit.py`](file:///k:/New%20project%20IDE/scripts/audit/tauri_audit.py)
> **Тест аудитора:** [`scripts/audit/test_tauri_audit.py`](file:///k:/New%20project%20IDE/scripts/audit/test_tauri_audit.py)

## 1. Назначение и контекст применения

Навык **`tauri-audit`** обеспечивает независимый автоматизированный аудит нативной оболочки Tauri v2, конфигурационных файлов и политик безопасности перед коммитом изменений и финальной сборкой дистрибутива.

### Когда активируется навык:
1. **При изменении нативной конфигурации:** правки в `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, директории `src-tauri/capabilities/*.json`.
2. **В конвейере субагента «Ревьюер» (`reviewer`):** обязательный шаг статического анализа при ревью задач, затрагивающих нативное ядро.
3. **В фазе 0 ([TASK-001](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-001-tauri-core-shell.md)):** инициализация ядра, трея, CSP и флагов жизненного цикла окон.
4. **В фазе 6 ([TASK-042](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-042-packaged-app-release-verification.md)):** Release Gate перед созданием инсталлятора NSIS и тестированием на чистой машине.

## 2. Запуск аудита

Для запуска полной проверки выполните команду в корне проекта:

```bash
python scripts/audit/tauri_audit.py .
```

Прогон регрессионных тестов самого аудитора:
```bash
python scripts/audit/test_tauri_audit.py
```

## 3. Проверяемые инварианты (Audit Checks)

| Категория | Проверка | Критерий сбоя (FAIL / WARN) |
| :--- | :--- | :--- |
| **Структура проекта** | Наличие `src-tauri/Cargo.toml` и `tauri.conf.json` | `FAIL` если файлы отсутствуют или поврежден JSON |
| **Зависимости Tauri** | Декларация крейта `tauri` и профиля `[profile.release]` | `FAIL` если крейт отсутствует; `WARN` если нет LTO |
| **Версионный паритет** | Соответствие мажорных версий `@tauri-apps/api` и `@tauri-apps/cli` | `FAIL` при несовпадении версий в `package.json` |
| **Сетевая безопасность** | CSP (Content Security Policy) в `tauri.conf.json` | `FAIL` если CSP отсутствует; `WARN` при наличии wildcard `*` (нарушение Air-Gapped Shield) |

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
