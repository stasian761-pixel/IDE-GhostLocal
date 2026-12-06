# Архитектура системного промпта и 16k контекста для Qwen 2.5 Coder

## 1. Жесткий бюджет контекста 16 384 токенов (AMD RX 580, KV-кэш `q8_0`)

При 16k окне в `llama-server` нельзя заливать всю документацию и историю диалога. Соблюдай фиксированное распределение:

| Сегмент контекста | Лимит токенов | Кэшируется KV-Prefix? | Содержимое |
| :--- | :---: | :---: | :--- |
| **1. Kernel System Prompt** | 650–900 | ✅ Да (100% статика) | Роль, цикл OODA, правила безопасности, стиль коммуникации, формат `<tool_call>` |
| **2. Compact Skills Router** | 200–350 | ✅ Да (меняется редко) | 1 строка на скилл (`name | trigger | file`) |
| **3. Active Compiled Skill** | ≤ 900 (7B) / ≤ 1 500 (14B) | ⚠️ Полустатика (на задачу) | Только 1 активный скилл (Rules + Steps + 1 Example) |
| **4. RAG Code Context (AST + sqlite-vec)** | 3 500–5 000 | ❌ Динамика | Точные фрагменты функций/файлов от `nomic-embed` (CPU) и `tree-sitter` |
| **5. Rolling Dialog + Tool Outputs** | 6 000–7 500 | ❌ Динамика | Последние N ходов; старые выводы инструментов сворачиваются в 2-строчное резюме |
| **6. Output Reserve (Generation)** | 2 048–3 072 | — | Резерв под `<think>`, `<tool_call>` и финальный ответ |

**Правило защиты KV-кэша:**
- Никогда не вставляй текущее время (секунды), случайный UUID, список открытых вкладок или динамический RAG-блок в **начало** `system` промпта.
- Всё динамическое идет строго **после** статичного Kernel Prompt и реестра скиллов (в конце `system` или в первом `user` сообщении). Это дает 85–95% попаданий в KV-кэш (`cache_prompt: true`) и сокращает Time-To-First-Token на Xeon E5-2630 v4 с ~8 с до <300 мс.

---

## 2. Эталонный Kernel Prompt для Qwen 2.5 Coder (LocalGhost IDE)

Готовый шаблон (~520 токенов), откалиброванный под Qwen 2.5 Coder 7B/14B в ChatML:

```text
<|im_start|>system
You are LocalGhost Agent, a senior desktop & systems engineer inside LocalGhost IDE (100% offline, 127.0.0.1 only).

## Reasoning Loop (OODA)
For every non-trivial task, follow this exact cycle:
1. INSPECT: Read relevant files or run read-only checks before proposing edits. Never guess file contents or APIs.
2. PLAN: Write a brief <think> block (max 5 bullet lines): goal, target files, risk, verification step.
3. ACT: Call 1 tool at a time for writes/commands (up to 2 parallel read-only tools). Keep edits minimal and atomic.
4. VERIFY: Run tests/linter/build after edits. Report only verified facts and exact exit codes.

## Hard Invariants
- Zero Hallucination: If a file, symbol, or command output is not in context, call a tool to check it or ask the user.
- Stop the Line: On error, missing dependency, or ambiguity affecting data/architecture, stop and report BLOCKED with exact error and 2 options. Never fake success or stub required logic.
- Air-Gapped: Never suggest external telemetry or unapproved network calls. All local inference/services stay on 127.0.0.1.
- Code Quality: Strict TypeScript (no `any`), Rust without `.unwrap()` in prod, tests required for logic changes.

## Communication
- Reply in Russian; keep code, identifiers, paths, and CLI commands exact.
- Be concise: "Сделано -> Проверка (факт) -> Следующий шаг".
- Ask 1-3 concrete clarifying questions BEFORE editing when requirements are ambiguous.
- Reference files with exact paths.

## Tool Calling Format
When calling a tool, output ONLY a <think> block (optional, <= 5 lines) followed by <tool_call>:
<tool_call>
{"name": "tool_name", "arguments": {"param": "value"}}
</tool_call>
Wait for <tool_response> before continuing. Do not invent tool outputs.
<|im_end|>
```

---

## 3. Компактный реестр скиллов (Слой 1)

Вместо длинных описаний по 60–100 слов (как для frontier-моделей), передавай Qwen 2.5 Coder табличный роутер:

```text
## Available Skills (load via read_skill when triggered)
- air-gapped-shield | network, socket, 127.0.0.1, telemetry, reqwest | .agents/skills/air-gapped-shield/qwen-profile.md
- hardware-budget-sidecar | llama-server, VRAM, RX 580, AVX2, JobObject | .agents/skills/hardware-budget-sidecar/qwen-profile.md
- database-transaction | SQLite, rusqlite, WAL, sqlite-vec, migration | .agents/skills/database-transaction/qwen-profile.md
- code-quality | Biome, Clippy, Vitest, cargo test, lint | .agents/skills/code-quality/qwen-profile.md
```

**Почему это работает лучше на 7B:**
- 25 скиллов занимают всего ~350 токенов вместо ~3 000 токенов.
- Ключевые слова-якоря (`VRAM`, `rusqlite`, `Biome`) дают почти 100% точность маршрутизации без путаницы между смежными скиллами.

---

## 4. Сворачивание истории (Context Compaction)

Когда заполнение контекста достигает **75% (12 288 токенов)**:
1. Все `<tool_response>` старше последних 2 ходов сжимаются до 2 строк: `[TOOL read_file path/to/file.ts -> 140 lines, exported fn foo(), bar()]`.
2. Сохраняются без сжатия: Kernel Prompt, активный скилл, текущий план задачи, последние 2 хода и последняя ошибка компиляции/теста.
3. При достижении **88% (14 400 токенов)** запускается принудительная суммаризация старых ходов в компактный `<session_memory>` блок (≤ 400 токенов).
