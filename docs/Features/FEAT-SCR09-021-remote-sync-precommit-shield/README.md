# [FEAT-SCR09-021] Сетевой шлюз удаленной синхронизации и Pre-Commit сканер секретов (Air-Gapped Remote Sync & Pre-Commit Shield)

> **Статус / Status:** ✅ DEV_VERIFIED (V1 MVP)  
> **Навигационная цепочка:** [SCR-09: Git GUI](../../Screens/SCR-09-git-gui-panel.md) → **FEAT-SCR09-021** → [SCR-01: Welcome](../../Screens/SCR-01-welcome-screen.md) / [SCR-07: Settings](../../Screens/SCR-07-settings-modal.md)  
> **Трассировка / Traceability:** REQ-SHIELD-003 (Pre-Commit Secret Guard & Controlled Sync Gateway) / [SCR-09](../../Screens/SCR-09-git-gui-panel.md) / [IDEA.md](../../Idea/IDEA.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Случайное попадание приватных ключей, токенов API (OpenAI, AWS, GitHub) и файлов `.env` в публичные Git-репозитории происходит в 15% проектов и приводит к колоссальным убыткам и утечкам. При этом фоновая телеметрия и скрытые сетевые запросы традиционных IDE нарушают строгий режим Air-Gapped и соглашения о коммерческой тайне (NDA).
* **Идеальный Конечный Результат (IFR / ИКР):** Перед каждым коммитом фоновый сканер ядра за < 15 мс проверяет весь staged diff на энтропию и шаблоны секретов, блокируя коммит при наличии утечек. А любые сетевые операции (`push`, `pull`, `fetch`) проходят через контролируемый шлюз Air-Gapped Shield с обязательным подтверждением целевого хоста и мгновенным закрытием внешних сокетов сразу после завершения передачи.

---

## 2. Связанные экраны (Screens)

- [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md) — кнопки Push/Pull/Fetch, предупреждения Pre-Commit Shield и модальное окно подтверждения сети.
- [SCR-01: Экран приветствия](../../Screens/SCR-01-welcome-screen.md) — глобальный индикатор Air-Gapped Shield ([FEAT-SCR01-004](../FEAT-SCR01-004-air-gapped-shield-widget/README.md)).
- [SCR-07: Модальное окно настроек IDE](../../Screens/SCR-07-settings-modal.md) — настройка белого списка удаленных хостов и правил детектора секретов.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-09: Git GUI Panel](../../Screens/SCR-09-git-gui-panel.md) и убедиться в наличии обратной ссылки на FEAT-021 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик, случайно добавивший файл `.env` в коммит,  
> **I want to** получить блокировку коммита с понятным предупреждением до записи в историю Git,  
> **So that** исключить утечку паролей от базы данных и секретных ключей.  

> **As a** офицер безопасности (SecOps) в закрытом контуре,  
> **I want to** чтобы IDE не имела фоновых сетевых подключений во внешнюю сеть,  
> **So that** гарантировать соблюдение политики 100% Air-Gapped изоляции.  

> **As a** инженер, отправляющий код в корпоративный GitLab,  
> **I want to** видеть точный хост и объем передаваемых данных в модальном окне подтверждения Push,  
> **So that** полностью контролировать сетевой трафик приложения.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [x] **AC-1 (Производительность / Скорость):** Сканирование staged diff на наличие секретов занимает $\le 15$ мс на коммит любого размера.
- [x] **AC-2 (100% Offline-First / Автономность):** До явного нажатия пользователем кнопок Push/Push All/Pull/Fetch и подтверждения `consentGiven === true` приложение не открывает ни одного исходящего сетевого соединения во внешнюю сеть; прямые обращения к `api.github.com` отсутствуют.
- [x] **AC-3 (Двухуровневая блокировка утечек секретов — Pre-Commit & Pre-Push):** При обнаружении шаблонов `sk-`, `ghp_`, `BEGIN RSA PRIVATE KEY`, `AKIA` или файлов `.env` фиксация коммита блокируется на этапе Pre-Commit, а отправка исходящих коммитов по всем выбранным веткам блокируется на этапе Pre-Push с ошибкой `PRE_PUSH_SECRET_LEAK`.
- [x] **AC-4 (Контролируемый шлюз Remote Sync, `Push -u` и `Push All`):** При выполнении `push` (`git push --porcelain --set-upstream`), `push_all` (`git push --porcelain --set-upstream --all` — «Отправить все ветки»), `pull` и `fetch` всплывает модальный диалог Shield с указанием целевого URL, бейджем `GitHub`, списком отправляемых веток (`branchesToPush`), индикатором привязки upstream (`-u`) и переключателем «Текущая ветка (-u) / Все локальные ветки».
- [x] **AC-5 (Безопасная авторизация GitHub через системный GCM):** Авторизация в GitHub выполняется через системный `git` + **Git Credential Manager (GCM)** на Windows в браузере ОС (`CREATE_NO_WINDOW`, `GIT_TERMINAL_PROMPT=0`) — LocalGhost IDE не запрашивает, не видит и не хранит персональные токены пользователя.
- [x] **AC-6 (Атомарное закрытие сокета):** Сразу после завершения команды синхронизации сетевой сокет закрывается, в статус-баре возвращается статус `100% Local`.

---

## 5. Состояния интерфейса (States Matrix)

- **Shield Idle (Зеленый щит):** Изоляция активна, все сетевые порты кроме `127.0.0.1` закрыты.
- **Scanning Diff (Проверка секретов):** Микро-пауза (<15 мс) при нажатии `[ ✓ Зафиксировать ]`.
- **Secret Detected (Утечка заблокирована):** Красный алерт с указанием файла и строки, кнопка `[ 🛡️ Добавить в .gitignore ]`.
- **Sync Confirmation (Шлюз сети):** Модальное окно: *«Разрешить исходящее подключение к github.com?»* с тайм-аутом отмены.
- **Sync In Progress (Передача данных):** Индикатор прогресса в строке состояния (`↑ 120 КБ / ↓ 45 КБ`).
- **Sync Complete (Шлюз закрыт):** Сокет отключен, возврат в состояние полной локальной изоляции.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Правило нулевой самодеятельности:** Запрещены любые автоматические `git fetch` по таймеру (фоновый опрос изменений категорически запрещен архитектурой и исключен из настроек).
2. **Шаблоны детекции и Pre-Push ревизия:** Включают регулярные выражения для API-ключей и расчет энтропии Шенона для строк длиной $>20$ символов. Перед `push` и `push_all` проверяются диффы всех еще не отправленных коммитов (`PRE_PUSH_SECRET_LEAK`), а также наличие хотя бы одного коммита в репозитории.
3. **Интеграция с GitHub, быстрая публикация и управление Remotes (Upsert):** Подключение существующего репозитория поддерживает `https://`, `ssh://`, `git@` и существующие локальные пути, блокируя небезопасный `http://` для `github.com`. Повторное сохранение `origin` обновляет его URL (`remote_set_url`), а учетные данные управляются средствами ОС Windows (**Git Credential Manager**). Для неинициализированной папки в `GitInitWorkspaceView` доступен сквозной сценарий `initAndPublishToGithub` (инициализация Git → стейджинг → Pre-Commit Secret Shield → первый коммит → подключение `origin` → открытие шлюза `push -u`).
4. **Отправка результата слияния веток через шлюз Shield:** Поддерживается отправка результата слияния в GitHub напрямую из `GitMergePopover` (**«Слить и отправить в GitHub»**) и из пост-merge статус-баннера `GitStagingPanel` (**«Отправить в GitHub»**) через тот же контролируемый шлюз `RemoteSyncConsentModal` (`prepareRemoteSync('push')` + Pre-Push Secret Shield).
5. **Диагностика несовпадения формата хешей SHA-1 / SHA-256:** При ошибке `git push` вида `does not support this repository's hash algorithm` функция `format_git_cli_error` (`secret_shield.rs`) формирует понятное русскоязычное пояснение о несовпадении формата Git (SHA-1 vs SHA-256) с рекомендацией создать репозиторий на GitHub в формате SHA-1.
6. **Белый список хостов и персистентность:** В [SCR-07](../../Screens/SCR-07-settings-modal.md) можно зафиксировать доверенные IP/домены. Настройки сканирования, список разрешенных remotes и кастомные regex-шаблоны персистируются в таблице `git_project_configs` базы `project.db` (DDL-01: `precommit_scan_enabled`, `whitelisted_hosts_json`, `custom_secret_regex_json`).

> 📄 *Полная спецификация сигнатур секретов, алгоритма расчета энтропии и сокет-файрвола:* [→ detail-air-gapped-sync-secret-scanner.md](./detail-air-gapped-sync-secret-scanner.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Команда Tauri | Спецификация |
|---|---|---|---|
| Pre-Commit скан staged diff на секреты | Tauri Command `cmd_shield_scan_staged_diff` | Rust `git2::Diff` + Regex + Shannon Entropy (`secret_shield.rs`) | [→ detail-air-gapped-sync-secret-scanner.md](./detail-air-gapped-sync-secret-scanner.md) |
| Подготовка шлюза синхронизации и Pre-Push скан | Tauri Command `cmd_shield_prepare_remote_sync` | Операции `push` / `push_all` / `pull` / `fetch`, расчет `branchesToPush`, `setsUpstream` и `PRE_PUSH_SECRET_LEAK` | [→ detail-air-gapped-sync-secret-scanner.md](./detail-air-gapped-sync-secret-scanner.md) |
| Выполнение контролируемой синхронизации | Tauri Command `cmd_shield_execute_remote_sync` | Строгая проверка `consentGiven == true` + системный `git` + Windows GCM (`CREATE_NO_WINDOW`) | [→ detail-air-gapped-sync-secret-scanner.md](./detail-air-gapped-sync-secret-scanner.md) |
| Чтение списка подключенных remotes | Tauri Command `cmd_git_get_remotes` | `git2::Repository::remotes` + автодетекция `isGithub` (`git_graph.rs`) | [→ SCR-09](../../Screens/SCR-09-git-gui-panel.md) |
| Подключение / обновление remote (Upsert) | Tauri Command `cmd_git_add_remote` | Валидация HTTPS/SSH URL + `remote` / `remote_set_url` (`git_graph.rs`) | [→ SCR-09](../../Screens/SCR-09-git-gui-panel.md) |
| Отключение удаленного репозитория | Tauri Command `cmd_git_remove_remote` | `git2::Repository::remote_delete` (`git_graph.rs`) | [→ SCR-09](../../Screens/SCR-09-git-gui-panel.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Модуль стейджинга [FEAT-SCR09-017](../FEAT-SCR09-017-native-git-staging-manager/README.md), Визуализатор графа и веток [FEAT-SCR09-019](../FEAT-SCR09-019-commit-graph-branch-navigator/README.md), Air-Gapped Shield виджет [FEAT-SCR01-004](../FEAT-SCR01-004-air-gapped-shield-widget/README.md).
- **Влияет на:** Безопасность коммитов, управление удаленными ветками GitHub и сетевой статус IDE.

---

## 9. Открытые вопросы и предположения (Assumptions)

- ✅ **Confirmed:** Авторизация HTTPS (GitHub OAuth в браузере через **Git Credential Manager**) и SSH-ключи (OpenSSH / Pageant на Windows) делегируются установленному системному клиенту `git` без хранения токенов внутри LocalGhost IDE.
- ❓ **Open Question:** Нужно ли предоставлять кнопку «Принудительно закоммитить несмотря на алерт» с обязательным вводом подтверждающей фразы.
