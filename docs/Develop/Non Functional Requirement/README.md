# Нефункциональные требования: LocalGhost IDE (Non-Functional Requirements)

> **Статус:** ✅ Утверждено (Архитектурный стандарт Gate C1 / ADR-NFR-001)  
> **Дата:** Ноябрь 2026  
> **Раздел:** `docs/Develop/Non Functional Requirement/`  
> **Целевая конфигурация железа:** AMD Radeon RX 580 (8GB VRAM) + Intel Xeon E5-2630 v4 (10C/20T, 24GB RAM, Windows x64)  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция и 5 киллер-фич  
> - 📑 [IMPLEMENTATION_PLAN.md](file:///k:/New%20project%20IDE/docs/Roadmap/Plan/IMPLEMENTATION_PLAN.md) — Генеральный мастер-план разработки  
> - 📋 [Task README.md](file:///k:/New%20project%20IDE/docs/Roadmap/Task/README.md) — Реестр 42 инженерных задач реализации  
> - 🎯 [Skills README.md](file:///k:/New%20project%20IDE/Skills/README.md) — Каталог навыков AI-агентов ([dev-doc-guide](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [doc-updater](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md), [air-gapped-shield](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md), [hardware-budget](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [code-quality](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md))  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Спецификация технического стека и аппаратный бюджет  
> - 🗄️ [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Архитектура базы данных (SQLite WAL + sqlite-vec)  
> - 📦 [Features README.md](file:///k:/New%20project%20IDE/docs/Features/README.md) — Матрица всех 71 фичи системы (FEAT-SCR01-001 .. FEAT-SCR13-026)  
> - 🖥️ [Screens README.md](file:///k:/New%20project%20IDE/docs/Screens/README.md) — Спецификации всех 13 экранов интерфейса  
> - 🛡️ [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов разработки  
> - 📋 [nfr-checklist.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/nfr-checklist.md) — Приемочный чеклист и критерии готовности NFR (Gate C1/C2 Ledger)  

---

## 1. Введение и философия NFR LocalGhost IDE

Настоящий раздел определяет систему **нефункциональных требований (Non-Functional Requirements, NFR)** для настольной автономной среды разработки **LocalGhost IDE**. В отличие от типичных веб-сервисов и SaaS-продуктов, LocalGhost IDE спроектирована как десктопное приложение с жесткими аппаратными ограничениями, функционирующее по строгому нормативу **100% Offline-First & Air-Gapped**.

Требования разработаны на основе эталонной методологии NFR-инжиниринга и развивают стандарты безопасности, производительности, надежности и изоляции данных под архитектуру **Tauri v2 (Rust) + React 19 + llama-server (Vulkan) + SQLite WAL**.

### Ключевые архитектурные инварианты NFR:
1. **100% Air-Gapped изоляция:** Полный запрет на открытие исходящих сетевых сокетов во внешнюю сеть в рабочем контуре. AI-инференс, эмбеддинги, векторная память и отладчик функционируют строго на loopback-интерфейсе `127.0.0.1`. Внешние сетевые каналы строго ограничены 2 санкционированными шлюзами по явному действию пользователя: Model Hub Gateway ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)) и Git Remote Gateway ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)).
2. **Аппаратная оптимизация под целевое железо:** Гарантированная плавная работа (60 FPS UI, 25–35 т/с инференс) на связке GPU **AMD Radeon RX 580 (8GB VRAM)** + CPU **Intel Xeon E5-2630 v4 (10 ядер/20 потоков, AVX2)** + **24GB RAM**.
3. **Безопасность процессов (Zero Zombie Processes):** Все дочерние процессы (`llama-server.exe`, PTY-консоли, LSP-серверы, DAP-адаптеры) изолируются в рамках Win32 `JobObject`. При закрытии или аварийном падении IDE ядро ОС мгновенно уничтожает все дочерние процессы.
4. **Атомарная сохранность кода (Safe Undo & Atomic Writes):** Любая модификация файлов проекта предваряется созданием сжатого Zstd-снимка в SQLite, а физическая запись на диск выполняется атомарно через Win32 `MoveFileExW`.

---

## 2. Сводная матрица нефункциональных требований (NFR Master Matrix)

| Домен NFR | Ключевая метрика | Целевое значение | Механизм обеспечения | Связанные фичи | Детальный документ |
|:---|:---|:---|:---|:---|:---|
| **Безопасность** | Изоляция сетевого трафика | 0 исходящих внешних сокетов (кроме шлюзов) | Rust сокет-файрвол, loopback `127.0.0.1`, локальный Bearer-токен, 2 шлюза | [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md), [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md), [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) | [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) |
| **Безопасность** | Защита от утечки секретов | 100% перехват до `git push` | Регулярный скан коммитов Pre-Commit Shield на ключи и `.env` | [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md) | [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) |
| **Безопасность** | Аудит расширений VSIX | 100% проверка сокетов | Статический парсер пакета VSIX на `net`, `http`, `child_process` | [FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md) | [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) |
| **Производительность** | Холодный старт IDE | $\le 800$ мс | Оболочка Tauri v2 (Rust), нулевой оверхед Node.js/Electron | [FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md), [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| **Производительность** | Скорость генерации кода | $25–35$ токенов/сек | Vulkan Compute backend `llama.cpp` на AMD Radeon RX 580 (8GB) | [FEAT-SCR02-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md), [FEAT-SCR02-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/README.md) | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| **Производительность** | Нечеткий поиск файлов (50k) | $\le 2$ мс | Rust `nucleo-matcher` + RAM-кэш путей с обходом `ignore` | [FEAT-SCR08-018](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR08-018-nucleo-fuzzy-file-matcher/README.md), [SCR-08](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md) | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| **Производительность** | Мгновенный откат файлов | $\le 80$ мс | Win32 API `MoveFileExW` + декомпрессия Zstd Level 3 | [FEAT-SCR04-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md), [SCR-04](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md) | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| **Надёжность** | Предотвращение OOM GPU | $0$ падений драйвера Vulkan | Превентивный расчет VRAM Fit, оффлоад слоев, OOM Shield | [FEAT-SCR05-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-011-auto-tune-optimizer/README.md), [FEAT-SCR05-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-012-vram-overcommit-safeguard/README.md) | [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md) |
| **Надёжность** | Управление дочерними процессами| $0$ зомби-процессов | Win32 `JobObject` с флагом `KILL_ON_JOB_CLOSE` | [FEAT-SCR05-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-015-sidecar-supervisor-recovery/README.md), [FEAT-SCR12-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-026-lsp-dap-process-supervisor/README.md) | [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md) |
| **Надёжность** | Целостность базы данных | ACID без повреждений | SQLite 3 WAL режим, `PRAGMA synchronous = NORMAL` | [Data Base README](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) | [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md) |
| **Ограничения данных**| Квота диска под чекпоинты | $\le 1024$ МБ / 100 снимков | Ротация по ADR-DB-003, Zstd сжатие, флаг `is_pinned` | [FEAT-SCR04-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md) | [data-constraints.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md) |
| **Конфиденциальность**| Телеметрия во внешнюю сеть | 0 байт наружу | Локальные логи `%APPDATA%\LocalGhost\logs\`, 98-ФЗ / 152-ФЗ | [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) | [privacy-and-compliance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/privacy-and-compliance.md) |

---

## 3. Реестр детальных спецификаций раздела

Документация раздела NFR декомпозирована по специализированным инженерным спецификациям:

1. 🔒 **[security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md)** — **Спецификация безопасности и Air-Gapped изоляции:**
   - Аутентификация локального IPC и генерация сессионного токена `LOCAL_SECRET`.
   - Изоляция процессов через Win32 `JobObject` и изоляция MCP-серверов (`stdio`).
   - Сокет-файрвол и белый список шлюза загрузки Hugging Face ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)).
   - Pre-Commit Shield ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)) и статический скан VSIX пакетов ([FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md)).
   - Защита WebView2 (Content Security Policy, запрет `file://`, изоляция DOM).
   - Шифрование локальных секретов (Windows DPAPI) и безопасное удаление данных.

2. ⚡ **[performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md)** — **Спецификация производительности и аппаратного бюджета:**
   - Детальная таблица латентностей операций (SLA / Budgets: старт, поиск, diff, откат, инференс).
   - Аппаратный бюджет VRAM графического процессора AMD Radeon RX 580 (8192 МБ).
   - Аппаратный бюджет оперативной памяти RAM (24 576 МБ).
   - Распараллеливание потоков на 10-ядерном процессоре Intel Xeon E5-2630 v4 (20 потоков, AVX2).
   - Потоковая верификация контрольных сумм SHA-256 (AVX2 SIMD, $\ge 220$ МБ/с на Xeon Broadwell без SHA-NI).

3. 🛡️ **[reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md)** — **Спецификация надёжности, супервизора процессов и отказоустойчивости:**
   - Супервизор процессов Win32 Job Object (защита от утечек дескрипторов и памяти).
   - Превентивная защита от переполнения VRAM (OOM Shield и плавный fallback на CPU).
   - Транзакционная надежность SQLite 3 WAL и автовосстановление при сбоях электропитания.
   - Механизм самовосстановления Git `index.lock` ([FEAT-SCR09-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md)).
   - Автоматический перезапуск упавшего процесса `llama-server.exe` с сохранением контекста.

4. 📦 **[data-constraints.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/data-constraints.md)** — **Спецификация ограничений на данные и политик хранения:**
   - Максимальные размеры файлов (GGUF до 32 ГБ, код Monaco до 10 МБ, VSIX до 150 МБ).
   - Белый список форматов для синтаксического AST-анализа (Tree-Sitter).
   - Политика удержания и автоочистки чекпоинтов (ADR-DB-003: 100 снимков / 1 ГБ).
   - Неприкосновенный щит важных снимков (`is_pinned = 1`).
   - Жизненный цикл сессий Monaco Editor и журнала событий `usage_events`.

5. 👁️ **[privacy-and-compliance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/privacy-and-compliance.md)** — **Спецификация конфиденциальности и 100% Offline-First комплаенса:**
   - Полное отсутствие внешней телеметрии (Zero Analytics: отказ от Google Analytics, Sentry, PostHog).
   - Режим коммерческой тайны (Федеральный закон № 98-ФЗ) и защита NDA.
   - Соблюдение 152-ФЗ и GDPR Art. 25 (Privacy by Design and by Default).
   - Протокол контролируемого шлюза Model Hub с информированным согласием пользователя.

6. 📋 **[nfr-checklist.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/nfr-checklist.md)** — **Практический чеклист контроля нефункциональных требований:**
   - Операционный чеклист приемки Gate C1 / Release Gate по всем 7 доменам NFR.
   - Формат проверки с точными критериями верификации и тестовыми сценариями.

7. 📊 **[GLOBAL_FEATURE_AUDIT_REPORT.md](file:///k:/New%20project%20IDE/docs/Develop/GLOBAL_FEATURE_AUDIT_REPORT.md)** — **Реестр дефектов, конфликтов и архитектурного выравнивания (Issues Ledger):**
   - Полный перечень выявленных и устраненных замечаний по результатам сквозных аудитов (Пакеты 1..8).
   - Traceability и доказательства выполнения требований Road Map 3.0.
