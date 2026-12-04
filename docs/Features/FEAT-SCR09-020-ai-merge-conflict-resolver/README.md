# [FEAT-SCR09-020] Интеллектуальный трехпанельный резолвер конфликтов слияния (AI 3-Way Merge & Conflict Resolver)

> **Статус / Status:** ✅ DEV_VERIFIED (V1 MVP)  
> **Навигационная цепочка:** [SCR-09: Git GUI](../../Screens/SCR-09-git-gui-panel.md) → **FEAT-SCR09-020** → [FEAT-SCR02-007: Split Diff Viewer](../FEAT-SCR02-007-split-diff-viewer/README.md) → [SCR-02: Monaco Workspace](../../Screens/SCR-02-main-workspace.md)  
> **Трассировка / Traceability:** REQ-GIT-004 (AI Intent Merge & 3-Way Conflict Resolution) / [SCR-09](../../Screens/SCR-09-git-gui-panel.md) / [IDEA.md](../../Idea/IDEA.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Ручное разрешение конфликтов слияния (Merge Conflicts) — один из самых стрессовых процессов: разработчики тратят до 30–60 минут на один инцидент, а выбор простого «Принять текущие» или «Принять входящие» в 34% случаев случайно затирает критическую логику другой ветки, приводя к сломанным сборкам.
* **Идеальный Конечный Результат (IFR / ИКР):** При возникновении конфликта система мгновенно активирует эргономичный 3-Way Merge Editor с кнопкой `[ ✨ Разрешить конфликт через AI ]`. Локальная нейросеть анализирует намерения обеих веток, объединяет логику в бесконфликтный результирующий код с пояснением решения, и в фоне запускает прогон тестов Vitest для доказательства работоспособности.

---

## 2. Связанные экраны (Screens)

- [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md) — активация режима 3-Way Merge Editor (раздел 3.3 спецификации экрана).
- [SCR-02: Главное рабочее пространство IDE](../../Screens/SCR-02-main-workspace.md) — двухпанельный Monaco Diff и запуск тестовых раннеров.
- [SCR-04: Панель истории чекпоинтов и отката](../../Screens/SCR-04-checkpoint-history.md) — фиксация состояния до начала слияния для возможности безопасного отката (`git merge --abort`).

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-09: Git GUI Panel](../../Screens/SCR-09-git-gui-panel.md) и убедиться в наличии обратной ссылки на FEAT-020 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик, вливающий изменения из ветки коллеги,  
> **I want to** видеть четкое сопоставление конфликтных блоков «Текущая ветка (OURS)» vs «Входящая ветка (THEIRS)»,  
> **So that** сразу понимать, какие строки пересекаются.  

> **As a** инженер, ценящий время,  
> **I want to** нажать «Разрешить через AI» для сложных конфликтов,  
> **So that** локальная модель объединила обе функции без синтаксических ошибок за 2 секунды.  

> **As a** QA / ведущий разработчик,  
> **I want to** перед завершением слияния автоматически запустить тесты Vitest прямо из окна конфликтов,  
> **So that** гарантировать отсутствие скрытых поломок в объединенном коде.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [x] **AC-1 (Производительность / Скорость):** Загрузка 3-панельного редактора конфликта занимает $\le 20$ мс; локальный AI-резолвинг одного блока — $\le 1.8$ с на AMD RX 580.
- [x] **AC-2 (100% Offline-First / Автономность):** Парсинг маркеров слияния (`<<<<<<<`, `=======`, `>>>>>>>`) и AI-синтез происходят 100% локально; отправка результата слияния на удалённый сервер проходит строго через контролируемый шлюз `prepareRemoteSync('push')` (Air-Gapped Consent + Pre-Push Secret Shield).
- [x] **AC-3 (Кнопки быстрого выбора и авто-финализация merge-коммита):** Доступны стандартные действия `[ 👈 Принять OURS ]`, `[ 👉 Принять THEIRS ]`, `[ 🤲 Принять оба ]`; после разрешения последнего конфликта автоматически создаётся 2-родительский merge-коммит (`finalize_resolved_merge_commit` + `collect_merge_head_commits` в `git_merge.rs`) и репозиторий переходит в чистое состояние `RepositoryState::Clean`.
- [x] **AC-4 (Интеллектуальное объяснение и пост-merge публикация):** При AI-разрешении система выводит карточку с обоснованием; в `GitMergePopover` доступна кнопка **«Слить и отправить в GitHub»** / **«Слить и Push»**, а в статус-баннере `GitStagingPanel` (`lastMergeReadyToPush`) — кнопка **«Отправить в GitHub»**.
- [x] **AC-5 (Верификация тестами):** Кнопка `[ 🧪 Запустить тесты (Vitest) ]` запускает тесты затронутых файлов и сообщает результат до финализации.

---

## 5. Состояния интерфейса (States Matrix)

- **Conflict Detected (Конфликт активен):** Янтарная шапка окна, счетчик `Осталось конфликтов: X из Y`, навигация `[ ◀ Пред. ] [ След. ▶ ]`.
- **AI Resolving (Инференс):** Анимация синтеза в результирующей панели Monaco, блокировка кнопок до завершения стриминга.
- **Resolved Block (Блок урегулирован):** Маркеры слияния удалены, блок подсвечивается мягким зеленым контуром.
- **All Resolved (Все конфликты сняты):** Кнопка `[ ✅ Пометить как разрешенный (git add) ]` становится активной.
- **Aborting (Отмена):** Нажатие `[ ❌ Прервать слияние ]` чисто откатывает репозиторий через `git merge --abort`.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Защита от неполного слияния и авто-финализация merge-коммита:** Запрещено выполнять `git add` или коммит, пока в файле остается хотя бы один неразрешенный маркер `<<<<<<<`. Как только снят последний конфликт в индексе, `finalize_resolved_merge_commit` + `collect_merge_head_commits` (`git_merge.rs`) автоматически фиксируют 2-родительский merge-коммит (`HEAD` + `MERGE_HEAD`) и очищают состояние репозитория (`RepositoryState::Clean`).
2. **Публикация слияния в GitHub через Air-Gapped Consent:** В `GitMergePopover` при наличии remote отображается кнопка **«Слить и отправить в GitHub»** / **«Слить и Push»**, а после чистого слияния или завершения последнего конфликта (`lastMergeReadyToPush`) в зелёном статус-баннере `GitStagingPanel` появляется кнопка **«Отправить в GitHub»** — обе открывают шлюз `prepareRemoteSync('push')` (Air-Gapped Consent + Pre-Push Secret Shield).
3. **Атомарный бэкап и эргономика переходов:** Перед стартом слияния создается чекпоинт `PRE_MERGE_STATE` в [SCR-04](../../Screens/SCR-04-checkpoint-history.md); для навигации между конфликтами доступны хоткеи `Alt+N` / `Alt+P`.

> 📄 *Полная спецификация алгоритма разрешения конфликтов, системного промпта AI-Merge и валидатора маркеров:* [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Команда Tauri | Спецификация |
|---|---|---|---|
| Слияние веток (FF / 3-Way) | Tauri Command `cmd_git_merge_branch` | `libgit2::Repository::merge` (`git_merge.rs`) | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |
| Чтение данных конфликта файла | Tauri Command `cmd_git_get_conflict_data` | Извлечение Base / Ours / Theirs из индекса | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |
| Выбор варианта блока конфликта | Tauri Command `cmd_git_resolve_conflict_hunk` | `apply_hunk_choice` (`ours` / `theirs` / `base`) | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |
| Разрешение конфликта через AI | Tauri Command `cmd_git_ai_resolve_conflict` | Local `llama-server` (Vulkan RX 580) | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |
| Верификация слияния тестами | Tauri Command `cmd_git_verify_merge_tests` | Локальный запуск тестового раннера | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |
| Завершение конфликта и авто-коммит | Tauri Command `cmd_git_complete_conflict_resolution` | `git2::Index::add_path` + `finalize_resolved_merge_commit` | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |
| Прервать слияние | Tauri Command `cmd_git_abort_merge` | `libgit2::Repository::cleanup_state` + `checkout_head` | [→ detail-merge-conflict-resolution-flow.md](./detail-merge-conflict-resolution-flow.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Модуль стейджинга [FEAT-SCR09-017](../FEAT-SCR09-017-native-git-staging-manager/README.md), двухпанельный diff [FEAT-SCR02-007](../FEAT-SCR02-007-split-diff-viewer/README.md), локальный инференс [SCR-05](../../Screens/SCR-05-hardware-auto-tuner.md).
- **Влияет на:** [SCR-02: Monaco Workspace](../../Screens/SCR-02-main-workspace.md), историю коммитов.

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** Встроенный парсер `git2` извлекает 3 версии файла (Base, Ours, Theirs) без необходимости создания временных файлов на диске.
- ❓ **Open Question:** Нужна ли возможность автоматического разрешения тривиальных конфликтов (например, когда разные ветки добавили импорты в алфавитном порядке) без клика пользователя.
