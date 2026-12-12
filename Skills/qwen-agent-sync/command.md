# Спецификация команд `/deploy-qwen-sync`, `/qwen-sync`, `/qwen-agent` и `/sync-qwen`

> **Команды вызова:**  
> - `/deploy-qwen-sync [--target 7b|14b|32b]` — **единая команда полного внедрения скилла и runtime-бандла в проект**  
> - `/qwen-sync [путь к скиллу или описание задачи]`  
> - `/qwen-agent [режим: kernel | compile | eval]`  
> - `/sync-qwen [путь к скиллу]`  
> **Связанный скилл:** [Qwen 2.5 Coder Agent Sync (SKILL.md)](./SKILL.md)  
> **Назначение:** Синхронизация агентного ядра Antigravity и скиллов `/skill-creator` с локальной моделью Qwen 2.5 Coder (7B/14B/32B) через `llama-server` (`127.0.0.1`).

---

## 1. Синтаксис и примеры вызова

### Единая команда внедрения под ключ в проект:
```text
/deploy-qwen-sync
```
Или с явным выбором размера модели:
```text
/deploy-qwen-sync --target 7b
```
Что делает агент автоматически:
1. Устанавливает/проверяет `qwen-agent-sync` в `.agents/skills/` и `Skills/` + регистрирует в `AGENTS.md`, `GEMINI.md`, `README.md`.
2. Запускает `scripts/deploy_qwen_sync.py` → генерирует `.agents/qwen-runtime/` (`kernel_prompt.txt`, `skills_router.txt`, `tool_call.gbnf`, `runtime_config.json`, `profiles/*.qwen.md`).
3. Прогоняет unit-тесты `scripts/test_*.py`.
4. Подключает runtime-бандл к промпт-билдеру проекта (если в репозитории уже есть клиент `llama-server`).

### Компиляция существующего скилла под Qwen 2.5 Coder (7B, 16k контекст):
```text
/qwen-sync .agents/skills/database-transaction/SKILL.md --target 7b
```

### Сборка системного Kernel Prompt для локального агента IDE:
```text
/qwen-agent kernel --vram 8gb --ctx 16384
```

### Генерация и прогон локальных eval-тестов через `llama-server`:
```text
/qwen-agent eval .agents/skills/qwen-agent-sync/evals/evals.json
```

---

## 2. Алгоритм работы при получении команды

1. **Загрузка контекста:** Проверка целевого профиля модели (`7b` / `14b` / `32b`) и аппаратного бюджета (Регламент 02: RX 580 ≤ 7 500 МБ VRAM, 16k ctx, `q8_0` KV-кэш).
2. **Аудит и сжатие:** Разбор исходного `SKILL.md` на Kernel / Workflow / Reference, перевод прозы в императивные правила + 1 эталонный пример.
3. **Детерминизация инструментов:** Привязка узкого набора инструментов (4–7 шт.), ChatML `<tool_call>` и GBNF-грамматики.
4. **Проверка компилятором:** Запуск `scripts/compile_qwen_skill.py` для валидации токен-бюджета и SHA-256 стабильности префикса KV-кэша.
5. **Офлайн-валидация:** Прогон `evals/evals.json` против локального `llama-server` на `127.0.0.1` и отчет по метрикам качества.
