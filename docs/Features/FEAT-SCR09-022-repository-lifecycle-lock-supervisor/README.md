# [FEAT-SCR09-022] Менеджер жизненного цикла репозитория и аварийного восстановления (Repository Lifecycle & Lock Supervisor)

> **Статус / Status:** Approved for V1 MVP  
> **Навигационная цепочка:** [SCR-01: Welcome](../../Screens/SCR-01-welcome-screen.md) / [SCR-13: Project Wizard](../../Screens/SCR-13-project-wizard.md) → [SCR-09: Git GUI](../../Screens/SCR-09-git-gui-panel.md) → **FEAT-SCR09-022**  
> **Трассировка / Traceability:** REQ-GIT-005 (Repository Initialization, Index Lock Recovery & Detached HEAD) / [SCR-09](../../Screens/SCR-09-git-gui-panel.md) / [Road Map 3.0](../../../AGENTS.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Открытие проектов без репозитория требует ручной настройки `git init` и составления `.gitignore`, где пропуск папки `node_modules` или `.env` ломает весь проект. Кроме того, аварийные сбои терминала оставляют «зависшие» замки `.git/index.lock`, парализуя работу с непонятными для новичков ошибками, а режим Detached HEAD приводит к случайной потере коммитов в 22% случаев.
* **Идеальный Конечный Результат (IFR / ИКР):** Если репозиторий отсутствует, система в 1 клик инициализирует чистый Git-проект с преднастроенным стековым `.gitignore` и директорией правил `.localghost/`. При обнаружении зависшего замка `index.lock` ядро проверяет PID процесса и в 1 клик предлагает безопасное снятие блокировки, а в режиме Detached HEAD автоматически предлагает создать именованную ветку.

---

## 2. Связанные экраны (Screens)

- [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md) — состояния «Репозиторий не инициализирован», «Сбой блокировки index.lock» и «Detached HEAD» (разделы 4.4, 4.6).
- [SCR-01: Экран приветствия](../../Screens/SCR-01-welcome-screen.md) — клонирование и первичное открытие папок.
- [SCR-13: Мастер создания проекта](../../Screens/SCR-13-project-wizard.md) — генерация нового проекта с флагом `git_init = true`.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-09: Git GUI Panel](../../Screens/SCR-09-git-gui-panel.md) и убедиться в наличии обратной ссылки на FEAT-022 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик, открывший новую папку с кодом,  
> **I want to** нажать одну кнопку «Инициализировать Git» с готовым `.gitignore` для React/Tauri,  
> **So that** сразу начать отслеживать изменения без терминальных манипуляций.  

> **As a** инженер, столкнувшийся с зависшей блокировкой после падения IDE,  
> **I want to** видеть понятную кнопку «Снять блокировку index.lock»,  
> **So that** продолжить работу за 1 секунду без поиска скрытых файлов в проводнике Windows.  

> **As a** программист, переключившийся на старый тег или коммит,  
> **I want to** получить понятное объяснение режима Detached HEAD с кнопкой «Создать ветку здесь»,  
> **So that** не потерять сделанные изменения при последующих переключениях.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [ ] **AC-1 (Производительность / Скорость):** Инициализация репозитория и запись `.gitignore` занимает $\le 40$ мс.
- [ ] **AC-2 (100% Offline-First / Автономность):** Все процедуры инициализации и восстановления целостности выполняются локально.
- [ ] **AC-3 (Автогенерация шаблонов .gitignore):** Встроенные шаблоны для Node.js/Vite, Rust/Tauri, Python, исключающие артефакты сборки и системные файлы ОС.
- [ ] **AC-4 (Автодетекция и снятие index.lock):** При обнаружении замка `.git/index.lock` старше 15 секунд (по NFR reliability.md#L42) ядро проверяет активность процесса. Если процесс мертв, активируется кнопка `[ 🛠️ Удалить lock ]` с интерактивным диалогом в UI.
- [ ] **AC-5 (Безопасность Detached HEAD):** Визуальный баннер информирует пользователя о нахождении вне ветки и предлагает в 1 клик зафиксировать состояние в новую ветку.

---

## 5. Состояния интерфейса (States Matrix)

- **Not Initialized (Нет Git):** Приветственная карточка с кнопкой `[ 🌿 Инициализировать репозиторий ]` и чекбоксами шаблонов.
- **Lock Error (Заблокировано):** Красная карточка с пояснением: *«Обнаружен .git/index.lock. Процесс-владелец не активен»* и кнопкой разблокировки.
- **Detached HEAD (Отвязано):** Предупреждающий бейдж в шапке `⚠️ HEAD отвязан от ветки`, кнопка `[ 🌿 Создать ветку тут ]`.
- **Corrupted Refs (Битые ссылки):** Предложение запустить локальное восстановление через `git prune / fsck`.
- **Ready / Initialized:** Полнофункциональный штатный режим панели контроля версий.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Создание структуры .localghost:** При вызове `git init` автоматически создается директория `.localghost/` с файлом `learned_rules.json` для поддержки адаптивной памяти [SCR-06](../../Screens/SCR-06-adaptive-memory.md).
2. **Безопасное удаление lock:** Запрещено удалять `.git/index.lock`, если процесс, создавший его, все еще активен (предотвращение повреждения базы Git).
3. **Сохранение кодировки:** Файл `.gitignore` всегда создается в кодировке UTF-8 с окончаниями строк LF.

> 📄 *Полная спецификация алгоритма инициализации, снятия блокировок и шаблонов .gitignore:* [→ detail-repo-lifecycle-recovery-flow.md](./detail-repo-lifecycle-recovery-flow.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Команда Tauri | Спецификация |
|---|---|---|---|
| Инициализация репозитория | Tauri Command `git_init_repository` | `libgit2::Repository::init` | [→ detail-repo-lifecycle-recovery-flow.md](./detail-repo-lifecycle-recovery-flow.md) |
| Проверка и снятие lock-файла | Tauri Command `git_resolve_stale_lock` | Rust Win32 Process Check + File Remove | [→ detail-repo-lifecycle-recovery-flow.md](./detail-repo-lifecycle-recovery-flow.md) |
| Создание ветки из Detached HEAD| Tauri Command `git_create_branch_from_head` | `libgit2::Repository::branch` | [→ detail-repo-lifecycle-recovery-flow.md](./detail-repo-lifecycle-recovery-flow.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Локальная файловая система, нативный Rust Core (`libgit2`).
- **Влияет на:** Все фичи контроля версий ([FEAT-SCR09-017](../FEAT-SCR09-017-native-git-staging-manager/README.md) .. [FEAT-SCR09-021](../FEAT-SCR09-021-remote-sync-precommit-shield/README.md)), [SCR-01](../../Screens/SCR-01-welcome-screen.md), [SCR-13](../../Screens/SCR-13-project-wizard.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** Windows API `OpenProcess` с флагом `PROCESS_QUERY_LIMITED_INFORMATION` позволяет корректно определить завершенность процесса, создавшего `index.lock`.
- ❓ **Open Question:** Нужно ли автоматически проверять наличие Git LFS при инициализации проектов с медиафайлами.
