---
name: git2-engine
description: >-
  Нативная интеграция Git через libgit2 (крейт git2), hunk staging, граф коммитов и защита секретов в LocalGhost IDE.
  Используй ВСЕГДА при реализации Git-функционала (SCR-09, FEAT-SCR09-017..021), атомарного стейджинга ханков,
  построения топологического графа веток Revwalk, 3-стороннего слияния (3-Way Merge),
  Pre-Commit сканирования токенов/паролей и предотвращения файловых блокировок index.lock.
  Команды вызова: /git2, /git-engine.
---

# Навык: Нативный движок Git & Интеграция libgit2 (`git2-engine`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Связанные регламенты:**  
> - 🛡️ [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) (Pre-Commit Shield)  
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md)  
> - 🔌 [10-tauri-ipc-contract-rules.md](file:///k:/New%20project%20IDE/Rules/10-tauri-ipc-contract-rules.md)  
> **Команды вызова:** `/git2`, `/git-engine`  
> **Ключевые крейты:** `git2` (^0.19.0), `similar` (^2.6.0), `regex` (^1.11.0)

---

## 1. Назначение и контекст применения

Навык **`git2-engine`** регулирует нативное взаимодействие системного ядра Rust с локальным Git-репозиторием без вызова консольного процесса `git.exe`. Обеспечивает мгновенный отклик ($<25$ мс), частичный стейджинг изменений (Hunk Staging), топологический обход истории коммитов и автоматический перехват утечек учетных данных перед коммитом или отправкой в удаленный репозиторий.

---

## 2. Пошаговый протокол реализации

### Шаг 1. Безопасное открытие репозитория и предотвращение index.lock
Работа с репозиторием защищается от гонок и зависших блокировок:

```rust
use git2::{Repository, StatusOptions, StatusShow};

pub fn get_repository_status(repo_path: &Path) -> Result<Vec<FileGitStatus>, String> {
    let repo = Repository::discover(repo_path)
        .map_err(|e| format!("Репозиторий Git не найден: {}", e))?;

    let mut opts = StatusOptions::new();
    opts.show(StatusShow::IndexAndWorkspace)
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .renames_head_to_index(true);

    let statuses = repo.statuses(Some(&mut opts))
        .map_err(|e| format!("Сбой чтения статусов Git: {}", e))?;

    // Преобразование в легкий DTO для фронтенда (< 20 мс)
    let result = statuses.iter().map(|entry| {
        FileGitStatus {
            path: entry.path().unwrap_or("").to_string(),
            status_flags: entry.status().bits(),
        }
    }).collect();

    Ok(result)
}
```

### Шаг 2. Hunk Staging через крейт similar и git2 Diff
Частичный стейджинг отдельных строк или блоков (ханков):
- Вычисление дельты с помощью `git2::Diff::tree_to_workdir`.
- Применение выбранного патча к индексу через `repo.apply(&diff, git2::ApplyLocation::Index, None)`.

### Шаг 3. Топологический обход графа коммитов (Revwalk)
Рендеринг ветвящегося дерева коммитов в компоненте экрана SCR-09:

```rust
use git2::{Revwalk, Sort};

pub fn build_commit_graph(repo: &Repository, max_count: usize) -> Result<Vec<CommitNodeDto>, String> {
    let mut revwalk = repo.revwalk().map_err(|e| e.to_string())?;
    revwalk.set_sorting(Sort::TOPOLOGICAL | Sort::TIME).map_err(|e| e.to_string())?;
    revwalk.push_head().map_err(|e| e.to_string())?;

    let commits = revwalk
        .take(max_count)
        .filter_map(|oid_res| oid_res.ok())
        .filter_map(|oid| repo.find_commit(oid).ok())
        .map(|commit| CommitNodeDto {
            id: commit.id().to_string(),
            parents: commit.parent_ids().map(|p| p.to_string()).collect(),
            summary: commit.summary().unwrap_or("").to_string(),
            author: commit.author().name().unwrap_or("").to_string(),
            timestamp: commit.time().seconds(),
        })
        .collect();

    Ok(commits)
}
```

### Шаг 4. Pre-Commit Secret Shield (Сканирование утечек)
Перед фиксацией коммита или отправкой (`git push`) ядро сканирует индексированные диффы на наличие секретов регулярными выражениями:
- AWS / Cloud API Keys (`AKIA[0-9A-Z]{16}`)
- GitHub Personal Access Tokens (`ghp_[0-9a-zA-Z]{36}`)
- Приватные RSA/ED25519 ключи (`-----BEGIN OPENSSH PRIVATE KEY-----`)
- Локальные пароли и Bearer токены.
При обнаружении операция прерывается со статусом `BLOCKED` и модальным окном предупреждения.

---

## 3. Чеклист проверки перед закрытием задачи

- [ ] Статус репозитория опрашивается за $<25$ мс без порождения процессов `git.exe`.
- [ ] Отработано удаление зависших `.git/index.lock` при перезапуске сессии.
- [ ] Построение графа коммитов ограничено пейджингом (не более 100 за один чанк).
- [ ] Pre-commit сканер блокирует попытки закомитить API-ключи.
- [ ] Все пути нормализованы под файловую систему Windows (`COLLATE NOCASE`).
