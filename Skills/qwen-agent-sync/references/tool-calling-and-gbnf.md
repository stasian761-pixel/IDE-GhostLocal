# Детерминированный Tool Calling и GBNF для Qwen 2.5 Coder (`llama-server`)

## 1. Нативный формат вызовов Qwen 2.5 (ChatML + `<tool_call>`)

Qwen 2.5 Coder дообучен на формате Hermes / ChatML с тегами `<tool_call>...</tool_call>` и ответом инструмента в `<tool_response>...</tool_response>`. Использование его родного формата дает на 20–35% меньше синтаксических сбоев, чем произвольные форматы вроде `Action: ... Action Input: ...`.

### Пример корректного цикла:
```text
<|im_start|>assistant
<think>
- Задача: проверить лимит VRAM в модуле запуска llama-server.
- Сначала читаю src-tauri/src/sidecar/budget.rs.
</think>
<tool_call>
{"name": "read_file", "arguments": {"path": "src-tauri/src/sidecar/budget.rs", "start_line": 1, "end_line": 80}}
</tool_call><|im_end|>
<|im_start|>user
<tool_response>
{"status": "ok", "lines": "1: const MAX_VRAM_MB: u64 = 7500; ..."}
</tool_response><|im_end|>
```

---

## 2. Ограничение набора инструментов (Dynamic Tool Slicing)

На 7B-моделях точность выбора инструмента резко падает при передаче >8–10 схем одновременно.
Реализуй **динамический срез инструментов** по фазе задачи:

| Фаза агента | Передаваемые инструменты (4–6 шт.) |
| :--- | :--- |
| **Исследование (Inspect)** | `read_file`, `search_code`, `list_dir`, `read_skill` |
| **Редактирование (Edit)** | `read_file`, `edit_file`, `write_file`, `run_command` |
| **Верификация (Verify)** | `run_command`, `read_file`, `ask_user` |
| **Маршрутизация скилла** | Только `select_skill` (с жестким `enum` имен скиллов) |

---

## 3. GBNF-грамматика для `llama-server` (гарантия 100% валидного вывода)

Когда Qwen 2.5 Coder 7B вызывается в режиме маршрутизатора скиллов или строгого выбора действия, передавай `grammar` в `POST http://127.0.0.1:<PORT>/v1/chat/completions` (или `response_format: { type: "json_schema", ... }`).

### GBNF для режима «Мысль + Вызов инструмента ИЛИ Ответ пользователю»:
```gbnf
root        ::= think-block? (tool-call | final-reply)
think-block ::= "<think>\n" [^<]+ "</think>\n"
tool-call   ::= "<tool_call>\n" json-obj "\n</tool_call>"
final-reply ::= [^<] [^\x00]*

json-obj    ::= "{" ws "\"name\"" ws ":" ws tool-name ws "," ws "\"arguments\"" ws ":" ws object ws "}"
tool-name   ::= "\"read_file\"" | "\"edit_file\"" | "\"write_file\"" | "\"run_command\"" | "\"read_skill\"" | "\"ask_user\""

object      ::= "{" ws ( pair ( "," ws pair )* )? "}"
pair        ::= string ws ":" ws value
value       ::= string | number | object | array | "true" | "false" | "null"
array       ::= "[" ws ( value ( "," ws value )* )? "]"
string      ::= "\"" ( [^"\\] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F]{4}) )* "\""
number      ::= "-"? ([0-9] | [1-9][0-9]*) ("." [0-9]+)? ([eE] [+-]? [0-9]+)?
ws          ::= [ \t\n\r]*
```

**Важно:** Включай GBNF на этапе роутинга и структурированного вывода, но оставляй свободный текст для генерации длинного кода внутри `final-reply`, чтобы не замедлять декодирование на RX 580.

---

## 4. Рекомендуемые параметры сэмплирования для `llama-server`

| Режим работы | `temperature` | `top_p` | `min_p` | `repeat_penalty` | `cache_prompt` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Роутинг скилла / JSON Tool Call** | `0.0` | `1.0` | `0.0` | `1.0` | `true` |
| **Кодинг / Рефакторинг / Исправление багов** | `0.15` | `0.9` | `0.05` | `1.05` | `true` |
| **Объяснение архитектуры / Диалог** | `0.3` | `0.9` | `0.05` | `1.08` | `true` |

---

## 5. Устойчивый парсер и авто-восстановление (Tool Repair Loop)

Даже с хорошим промптом 7B-модель иногда допускает 3 типовых сбоя. Обрабатывай их в раннере IDE детерминированно, без падения сессии:

1. **Обертка в Markdown-кодблок** (` ```json\n{...}\n``` ` вместо `<tool_call>`): парсер сначала ищет `<tool_call>`, затем fallback на JSON внутри ` ```json ` с ключами `name` + `arguments`.
2. **Несуществующий путь или ошибка аргументов**: возвращай короткий структурированный `<tool_response>` с полем `hint`:
   `{"status": "error", "error": "FILE_NOT_FOUND", "hint": "Use list_dir or search_code first. Do not guess paths."}`
3. **Зацикливание на одном вызове (Loop Guard)**: если модель вызывает тот же инструмент с теми же аргументами 2 раза подряд — блокируй вызов и верни:
   `{"status": "error", "error": "DUPLICATE_TOOL_CALL", "hint": "You already ran this exact call. Analyze the previous result or ask the user."}`
