# SKILL: deploy-qwen-sync
TRIGGER: Единая slash-команда (/deploy-qwen-sync) для мгновенного внедрения под ключ скилла qwen-agent-sync и сборки runtime-бандла Qwen 2.5 Coder (7B/14B/32B, 16k контекст, RX 580) в текущий проект LocalGhost IDE. Используй ВСЕГДА при вызове /deploy-qwen-sync.

## INSTRUCTIONS
# Команда `/deploy-qwen-sync` (Внедрение Qwen 2.5 Coder Agent Sync под ключ)

> **Команда вызова:** `/deploy-qwen-sync [--target 7b|14b|32b]`
> **Базовый скилл:** [qwen-agent-sync](../qwen-agent-sync/SKILL.md)
> **Скрипт деплоя:** [deploy_qwen_sync.py](../qwen-agent-sync/scripts/deploy_qwen_sync.py)

При вызове `/deploy-qwen-sync` выполни последовательно без лишних вопросов (по умолчанию `--target 7b` для AMD RX 580 8 ГБ VRAM, 16k контекст):

## 1. Проверка и синхронизация файлов скилла
1. Убедись, что папка `.agents/skills/qwen-agent-sync/` и зеркало `Skills/qwen-agent-sync/` существуют и актуальны.
2. Убедись, что `qwen-agent-sync` и `deploy-qwen-sync` зарегистрированы в `AGENTS.md`, `GEMINI.md`, `.agents/skills/README.md` и `Skills/README.md`.

## 2. Сборка runtime-бандла для `llama-server` (`127.0.0.1`)
Запусти единый офлайн-деплойер (Python stdlib, Air-Gapped Shield):

```powershell
python .agents/skills/qwen-agent-sync/scripts/deploy_qwen_sync.py `
  --skills-dir .agents/skills `
  --out-dir .agents/qwen-runtime `
  --target 7b
```

Скрипт автоматически сгенерирует в `.agents/qwen-runtime/`:
- `kernel_prompt.txt` — статичный KV-cache-safe Kernel Prompt (Слой 0);
- `skills_router.txt` — компактный 1-строчный роутер всех скиллов проекта (Слой 1);
- `tool_call.gbnf` — GBNF-грамматику для `llama-server`;
- `runtime_config.json` — параметры сэмплирования, 16k токен-бюджет, `cache_prompt: true` и `static_prefix_sha256`;
- `profiles/*.qwen.md` — скомпилированные под токен-бюджет профили всех скиллов.

## 3. Подключение в код проекта (если присутствует)
Если в репозитории уже есть модуль промпт-билдера или клиента `llama-server` (в `src-tauri/` или `src/`), подключи загрузку `.agents/qwen-runtime/kernel_prompt.txt`, `skills_router.txt`, `tool_call.gbnf` и `runtime_config.json` с сохранением статического префикса в начале `system` prompt.

## 4. Обязательная проверка (Zero Untested Code)
Запусти модульные тесты компилятора и деплойера:

```powershell
python -m unittest discover -s ".agents/skills/qwen-agent-sync/scripts" -p "test_*.py" -v
```

## 5. Формат итогового отчета
Выведи краткий отчет:
- **Сделано:** пути сгенерированных файлов в `.agents/qwen-runtime/` и кол-во скомпилированных скиллов;
- **Проверка:** результат `unittest` (exit code), `static_prefix_tokens_est` и `static_prefix_sha256`;
- **Следующий шаг:** готовность к прогону локальных evals через `http://127.0.0.1:8080/v1/chat/completions`.
