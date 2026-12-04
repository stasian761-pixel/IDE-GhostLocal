# [FEAT-SCR09-017] Нативный менеджер стейджинга и рабочих копий (Native Staging & Working Tree Manager)

> **Статус / Status:** ✅ DEV_VERIFIED (V1 MVP)  
> **Навигационная цепочка:** [SCR-02: Main Workspace](../../Screens/SCR-02-main-workspace.md) → [SCR-09: Git GUI](../../Screens/SCR-09-git-gui-panel.md) → **FEAT-SCR09-017** → [FEAT-SCR09-018: AI Commit Generator](../FEAT-SCR09-018-ai-commit-generator/README.md)  
> **Трассировка / Traceability:** REQ-GIT-001 (Native libgit2 Staging & Safe Discard) / [SCR-09](../../Screens/SCR-09-git-gui-panel.md) / [stack.md](../../Develop/Stack/stack.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Переключение в сторонние Git-клиенты (SourceTree, Fork) или постоянный ввод терминальных команд (`git status`, `git add`, `git restore`) отнимает до 18–25 минут рабочего времени ежедневно. При этом случайный сброс изменений (`git checkout -- .` или Discard) приводит к безвозвратной потере незакоммиченного кода в 14% инцидентов.
* **Идеальный Конечный Результат (IFR / ИКР):** Система нативно на Rust (`libgit2`) обновляет статус 5 000 файлов менее чем за 25 мс, предоставляет мгновенный пофайловый и построчный стейджинг (Hunk Staging), а перед любым сбросом изменений (Discard) автоматически создает спасительный снимок в [SCR-04](../../Screens/SCR-04-checkpoint-history.md), исключая потерю данных на 100%.

---

## 2. Связанные экраны (Screens)

- [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md) — компактная левая панель (`Ctrl+Shift+G`), списки Staged, Changes, Untracked.
- [SCR-02: Главное рабочее пространство IDE](../../Screens/SCR-02-main-workspace.md) — двухпанельный Monaco Diff View для построчного стейджинга строк.
- [SCR-04: Панель истории чекпоинтов и отката](../../Screens/SCR-04-checkpoint-history.md) — создание фонового Safety Snapshot перед операцией Discard.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-09: Git GUI Panel](../../Screens/SCR-09-git-gui-panel.md) и убедиться в наличии обратной ссылки на FEAT-017 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик в процессе кодинга,  
> **I want to** видеть актуальный список измененных файлов без ручного вызова `git status`,  
> **So that** мгновенно оценивать объем правок в реальном времени.  

> **As a** аккуратный инженер,  
> **I want to** индексировать отдельные измененные фрагменты кода (Hunks) прямо из Diff View,  
> **So that** формировать атомарные коммиты без лишних временных правок.  

> **As a** программист, сбрасывающий неудачный эксперимент,  
> **I want to** нажать «Откатить файл» и быть уверенным, что при ошибке смогу восстановить код из чекпоинта,  
> **So that** не бояться случайной потери наработанного кода.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [x] **AC-1 (Производительность / Скорость):** Запрос статуса рабочей копии через `libgit2` занимает $\le 25$ мс на проектах до 5 000 файлов.
- [x] **AC-2 (100% Offline-First / Автономность):** Все операции индексации, веток, checkout, графа, слияния, сброса и инспекции файлов выполняются локально через единый нативный движок `libgit2` (`git_staging.rs`, `git_graph.rs`, `git_ops.rs`, `git_merge.rs`) без сетевых сокетов.
- [x] **AC-3 (Группировка изменений и умный коммит):** Четкое разделение на 3 группы (*Подготовленные*, *Изменения*, *Неотслеживаемые*), авто-стейджинг незафиксированных изменений при нажатии «Коммит» с пустым индексом и автоматическая блокировка чекбокса `Amend` при 0 коммитах (`headCommitSha === null`).
- [x] **AC-4 (Безопасность Discard и читаемые ошибки):** Перед выполнением операции `Discard Changes` система создает резервный снимок в SQLite ([SCR-04](../../Screens/SCR-04-checkpoint-history.md)); баннер ошибок в `GitStagingPanel` отображает длинные сообщения целиком с переносом строк (`break-words`).
- [x] **AC-5 (Построчный стейджинг и точечный Split Diff):** Кнопка `[ Stage Selected Lines ]` в Monaco Diff переносит в индекс только выделенный блок кода; `gitDiffLoader.ts` сравнивает `Index ↔ Workdir` для Unstaged и `HEAD ↔ Index` для Staged.

---

## 5. Состояния интерфейса (States Matrix)

- **Clean (Чисто):** Рабочая область чиста, список пуст, плашка *«Нет незакоммиченных изменений»*.
- **Dirty (Изменения есть):** Списки с файлами и бейджами `M` (Modified), `A` (Added), `D` (Deleted), `U` (Untracked).
- **Staging / Unstaging (Операция):** Мгновенная оптимистичная анимация перемещения строки (<10 мс).
- **Discard Prompt (Подтверждение сброса):** Предупреждение о сбросе с пометкой *«Создан защитный чекпоинт #CHK-xxx»*.
- **Error (Ошибка доступа):** Файл заблокирован внешним редактором / антивирусом — карточка с повтором.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Мгновенный статус и единый нативный движок `libgit2`:** Все локальные операции статуса, веток, checkout, графа и слияния работают нативно через `git2-rs` (`git_staging.rs`, `git_graph.rs`, `git_ops.rs`, `git_merge.rs`), а сохранение файла по `Ctrl+S` автоматически обновляет статус Git.
2. **Умный коммит и защита `Amend`:** При нажатии «Коммит», когда индекс пуст, но есть файлы в *Изменения* или *Неотслеживаемые*, `CommitMessageInputArea` автоматически стейджит их перед фиксацией. При отсутствии коммитов (`headCommitSha === null`) чекбокс `Amend` автоматически блокируется с подсказкой.
3. **Точечный Split Diff (Index vs HEAD):** `gitDiffLoader.ts` и `cmd_git_get_file_head_content(..., source: "index" | "head")` сравнивают **Index ↔ Диск** для Unstaged-изменений и **HEAD ↔ Index** для Staged-файлов.
4. **Изоляция бинарных файлов и читаемость ошибок:** Файлы размером $> 10$ МБ или бинарные ассеты не рендерятся в текстовый diff; баннер ошибок `GitStagingPanel` поддерживает многострочный перенос без обрезки `truncate`.

> 📄 *Полная спецификация алгоритма стейджинга, интеграции с libgit2 и протокола Safety Discard:* [→ detail-staging-working-tree-flow.md](./detail-staging-working-tree-flow.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Команда Tauri | Спецификация |
|---|---|---|---|
| Получение статуса репозитория | Tauri Command `cmd_git_get_status` | `libgit2::Repository::statuses` | [→ detail-staging-working-tree-flow.md](./detail-staging-working-tree-flow.md) |
| Индексация файла / группы | Tauri Command `cmd_git_stage_paths` | `libgit2::Index::add_path` | [→ detail-staging-working-tree-flow.md](./detail-staging-working-tree-flow.md) |
| Снятие с индекса | Tauri Command `cmd_git_unstage_paths` | `libgit2::Repository::reset_default` | [→ detail-staging-working-tree-flow.md](./detail-staging-working-tree-flow.md) |
| Безопасный откат с чекпоинтом | Tauri Command `cmd_git_safe_discard_path` | SCR-04 Snapshot + `libgit2::checkout` | [→ detail-staging-working-tree-flow.md](./detail-staging-working-tree-flow.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Локальный репозиторий Git, нативный бэкенд Tauri v2 (`libgit2`), база чекпоинтов [FEAT-SCR04-005](../FEAT-SCR04-005-atomic-snapshot-engine/README.md).
- **Влияет на:** [FEAT-SCR09-018: AI Commit Generator](../FEAT-SCR09-018-ai-commit-generator/README.md), [FEAT-SCR02-007: Split Diff Viewer](../FEAT-SCR02-007-split-diff-viewer/README.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** Использование нативной связки `git2-rs` обеспечивает работу без предустановленного в Windows `git.exe`.
- ❓ **Open Question:** Поддерживать ли частичный стейджинг (Stage Hunk) для файлов с конфликтами окончаний строк CRLF/LF.
