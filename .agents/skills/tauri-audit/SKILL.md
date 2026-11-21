---
name: tauri-audit
description: Статический аудит конфигурации, безопасности, прав capabilities, CSP и параметров сборки десктопного приложения Tauri v2 в LocalGhost IDE. Выполняет проверку tauri.conf.json, Cargo.toml, отсутствия уязвимостей в IPC/Capabilities, корректности frameless-окон, системного трея и готовности к релизной сборке (TASK-001, TASK-042). Вызывается командами /tauri-audit, /audit-tauri.
---

# Навык: Статический аудит и верификация Tauri v2 (`tauri-audit`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Статус:** Обязательный инструмент контроля качества (Quality Gate)  
> **Команды вызова:** `/tauri-audit`, `/audit-tauri`  
> **Основной скрипт:** [`scripts/audit/tauri_audit.py`](file:///k:/New%20project%20IDE/scripts/audit/tauri_audit.py)  
> **Тест аудитора:** [`scripts/audit/test_tauri_audit.py`](file:///k:/New%20project%20IDE/scripts/audit/test_tauri_audit.py)  

---

## 1. Назначение и контекст применения

Навык **`tauri-audit`** обеспечивает независимый автоматизированный аудит нативной оболочки Tauri v2, конфигурационных файлов и политик безопасности перед коммитом изменений и финальной сборкой дистрибутива.

### Когда активируется навык:
1. **При изменении нативной конфигурации:** правки в `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, директории `src-tauri/capabilities/*.json`.
2. **В конвейере субагента «Ревьюер» (`reviewer`):** обязательный шаг статического анализа при ревью задач, затрагивающих нативное ядро.
3. **В фазе 0 ([TASK-001](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-001-tauri-core-shell.md)):** инициализация ядра, трея, CSP и флагов жизненного цикла окон.
4. **В фазе 6 ([TASK-042](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-042-packaged-app-release-verification.md)):** Release Gate перед созданием инсталлятора NSIS и тестированием на чистой машине.

---

## 2. Запуск аудита

Для запуска полной проверки выполните команду в корне проекта:

```bash
python scripts/audit/tauri_audit.py .
```

Прогон регрессионных тестов самого аудитора:
```bash
python scripts/audit/test_tauri_audit.py
```

---

## 3. Проверяемые инварианты (Audit Checks)

| Категория | Проверка | Критерий сбоя (FAIL / WARN) |
| :--- | :--- | :--- |
| **Структура проекта** | Наличие `src-tauri/Cargo.toml` и `tauri.conf.json` | `FAIL` если файлы отсутствуют или поврежден JSON |
| **Зависимости Tauri** | Декларация крейта `tauri` и профиля `[profile.release]` | `FAIL` если крейт отсутствует; `WARN` если нет LTO |
| **Версионный паритет** | Соответствие мажорных версий `@tauri-apps/api` и `@tauri-apps/cli` | `FAIL` при несовпадении версий в `package.json` |
| **Сетевая безопасность** | CSP (Content Security Policy) в `tauri.conf.json` | `FAIL` если CSP отсутствует; `WARN` при наличии wildcard `*` (нарушение Air-Gapped Shield) |
| **Права доступа (ACL)** | Файлы `src-tauri/capabilities/*.json` | `WARN` при наличии wildcard окон `*`, разрешений `shell:default` или `shell:allow-execute` |
| **Оконная система** | Свойства `transparent`, `decorations`, `skipTaskbar`, `dragDropEnabled` | `WARN` при конфликтах прозрачности с системными рамками |
| **Rust IPC & Потоки** | Наличие `#[tauri::command]` и изоляция блокирующего I/O | `WARN` если блокирующие вызовы (`std::fs::read`, `.output()`) идут без `tauri::async_runtime::spawn_blocking` |
| **Single Instance** | Порядок регистрации плагина `single_instance` | `WARN` если плагин инициализирован не первым в цепочке `Builder` |

---

## 4. Справочные руководства (References)

В состав навыка входят детальные практические руководства по разработке нативных компонентов:

* 🪟 **[window-lifecycle-and-input.md](file:///k:/New%20project%20IDE/Skills/tauri-audit/references/window-lifecycle-and-input.md)** — управление окнами, кастомные frameless-заголовки, drag-and-drop файлов в редактор Monaco.
* 📥 **[tray-and-popup.md](file:///k:/New%20project%20IDE/Skills/tauri-audit/references/tray-and-popup.md)** — системный трей Windows, минимизация при закрытии, контекстное меню.
* 🛡️ **[security-and-ipc.md](file:///k:/New%20project%20IDE/Skills/tauri-audit/references/security-and-ipc.md)** — изоляция IPC, типобезопасный мост, работа с секретами без утечек.
* 📦 **[configuration-icons-packaging.md](file:///k:/New%20project%20IDE/Skills/tauri-audit/references/configuration-icons-packaging.md)** — подготовка иконок `.ico`/`.png`, настройка NSIS бандлера и упаковка релиза.
