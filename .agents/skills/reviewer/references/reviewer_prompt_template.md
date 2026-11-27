# Шаблоны промптов для вызова субагента «Ревьюер» (reviewer)

> **Назначение:** Унифицированные шаблоны промптов для родительского агента при вызове `invoke_subagent` по команде `/reviewer` / `/review`.  
> **Инструкция субагента:** [`Subagents/reviewer.md`](file:///k:/New%20project%20IDE/Subagents/reviewer.md)  
> **Роль субагента:** `Senior Code Reviewer & QA Engineer`  

---

## Шаблон 1: Одиночный запуск (Малый объем кода $\le 3$ файлов или $\le 200$ строк)

```markdown
Проведи независимый аудит качества, надежности, безопасности и архитектурного соответствия кода.

Контекст проекта: LocalGhost IDE (100% Offline-First AI-IDE, Road Map 3.0)
Рабочая директория: k:/New project IDE
Инструкция субагента: k:/New project IDE/Subagents/reviewer.md

ВХОДНЫЕ ДАННЫЕ ДЛЯ АУДИТА:
- Пути к файлам / Код:
{{TARGET_FILES_OR_CODE}}

ОБЯЗАТЕЛЬНЫЕ ФОКУСЫ АУДИТА (The 4-Pillar Review Matrix):

1. БЕЗОПАСНОСТЬ И ИЗОЛЯЦИЯ (docs/Develop/Non Functional Requirement/security.md):
   - Проверь сессионный токен LOCAL_SECRET для защиты локального инференса llama-server (256 бит, Bearer заголовок, запрет сохранения в незашифрованном виде на диск).
   - Проверь сетевую изоляцию Air-Gapped Shield: строго 127.0.0.1, никаких внешних fetch(), axios или WebSocket наружу, отсутствие внешней телеметрии.
   - Проверь изоляцию процессов через Win32 JobObject: флаг JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, исключение процессов-зомби при краше или выходе.
   - Проверь Path Traversal Guard: нормализация путей normalizeWin32Path, экранирование \\\\?\\.
   - Проверь отсутствие требований прав Администратора (UAC Elevation) и отсутствие захардкоженных секретов.

2. ПРИНЦИП DRY И ПЕРЕИСПОЛЬЗОВАНИЕ (Rules/07-dry-code-reuse-rules.md):
   - Проверь SSOT для IPC: типизированный реестр IPC_COMMANDS в channels.ts, централизованные DTO в src/types/ipc/.
   - Проверь централизацию вычислений: конвертеры units/bytes.ts, расчет микродолларов cost_micros в units/currency.ts, скорость генерации в units/metrics.ts.
   - Проанализируй: можно ли оптимизировать код по принципу DRY? Вынести повторяющийся код в отдельные компоненты и функции?
   - Проверь лимиты сложности (Правило 13): CC <= 12, длина функций <= 50 строк, глубина вложенности <= 3 уровней.

3. ТЕСТОВОЕ ПОКРЫТИЕ И КАЧЕСТВО (Zero Untested Code):
   - Проверь: для ВСЕХ ли компонентов, сторов, калькуляторов и состояний написаны тесты?
   - Проверь матрицу 5 состояний UI: idle, loading, success, error, empty.
   - Самостоятельно запусти автотесты: npx vitest run и cargo test --all.
   - Убедись в отсутствии фиктивных тестов (Zero Fake Tests, устойчивость к мутациям).

4. СИНХРОНИЗАЦИЯ С ДОКУМЕНТАЦИЕЙ (Single Transaction of Truth):
   - Все ли текущее состояние кода отражено в документации (docs/Screens, docs/Features, docs/Develop/Data Base, NFR)?
   - Какие есть расхождения и несоответствия между кодом и документами?

Сформируй аргументированный вердикт (✅ REVIEW PASSED или ❌ REVIEW FAILED) со ссылками на строки файлов.
```

---

## Шаблон 2: Декомпозиция по архитектурным срезам (Большой объем кода)

### Срез А: Бэкенд, ядро Rust, DAL SQLite и безопасность
```markdown
[Срез 1: Rust Core, DAL SQLite, Tauri IPC & Security Audit]
Рабочая директория: k:/New project IDE
Инструкция субагента: k:/New project IDE/Subagents/reviewer.md

Файлы для аудита:
{{BACKEND_FILES}}

Обязательные проверки:
1. Безопасность по docs/Develop/Non Functional Requirement/security.md:
   - Сессионный токен LOCAL_SECRET (генерация ring SystemRandom, заголовок Bearer, изоляция в памяти).
   - Air-Gapped Shield: строго 127.0.0.1, никаких внешних сокетов.
   - Win32 JobObject: регистрация в JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE.
   - Безопасность путей: Path Traversal Guard, атомарная подмена MoveFileExW.
2. SQLite DAL и транзакции (Правило 03):
   - PRAGMA WAL, foreign_keys = ON, busy_timeout = 5000.
   - Soft Delete (deleted_at), целочисленные cost_micros INTEGER.
   - conn.transaction() для всех составных операций.
3. DRY и SSOT (Правило 07):
   - camelCase сериализация DTO #[serde(rename_all = "camelCase")].
   - Отсутствие дублирования DTO и системных конвертеров.
4. Тесты:
   - cargo clippy --all-targets -- -D warnings
   - cargo test --all (изоляция в tempfile::tempdir() или :memory:).
```

### Срез Б: Фронтенд, Zustand-сторы, React-компоненты и DRY
```markdown
[Срез 2: Frontend Logic, Zustand Stores & UI Components]
Рабочая директория: k:/New project IDE
Инструкция субагента: k:/New project IDE/Subagents/reviewer.md

Файлы для аудита:
{{FRONTEND_FILES}}

Обязательные проверки:
1. Оптимизация и DRY по Rules/07-dry-code-reuse-rules.md:
   - Можно ли оптимизировать код по принципу DRY?
   - Какие фрагменты верстки или логики можно вынести в отдельные компоненты, кастомные хуки или функции?
   - SSOT: вызовы invoke() строго через типизированный IPC_COMMANDS, DTO из src/types/ipc/.
   - Использование калькуляторов units/bytes.ts, units/currency.ts, units/metrics.ts.
2. Производительность и эргономика:
   - Zustand v5: гранулярные селекторы useStore(s => s.field), запрет подписки на весь стор.
   - Виртуализация списков > 100 элементов (@tanstack/react-virtual).
   - Очистка ресурсов: unlisten() в useEffect, dispose() у инстансов Monaco/xterm.
   - Стилизация OKLCH, запрет чистого #000000, 100% фокус Tab (Правило 14 a11y).
3. Лимиты сложности (Правило 13):
   - CC <= 12, длина функций <= 50 строк, глубина вложенности <= 3.
4. Линтеры:
   - npx tsc --noEmit
   - npx @biomejs/biome check ./src
```

### Срез В: Тестовое покрытие и синхронизация с документацией
```markdown
[Срез 3: Test Coverage & Documentation Parity Audit]
Рабочая директория: k:/New project IDE
Инструкция субагента: k:/New project IDE/Subagents/reviewer.md

Файлы для аудита:
{{TEST_AND_DOC_FILES}}

Обязательные проверки:
1. Полнота тестов (Zero Untested Code):
   - Проверены ли ВСЕ компоненты, действия сторов, парсеры и IPC-команды?
   - Покрыты ли ВСЕ 5 состояний UI матрицы: idle, loading, success, error, empty?
   - Запусти vitest run и cargo test --all.
   - Проверь отсутствие фиктивных тестов (Zero Fake Tests, мутационная устойчивость).
2. Синхронизация с документацией (Single Transaction of Truth):
   - Соответствие спецификациям экранов docs/Screens/.
   - Соответствие паспортам фичей docs/Features/.
   - Соответствие схеме базы данных docs/Develop/Data Base/.
   - Соответствие NFR docs/Develop/Non Functional Requirement/.
   - Перечисли все найденные расхождения и устаревшие описания.
```
