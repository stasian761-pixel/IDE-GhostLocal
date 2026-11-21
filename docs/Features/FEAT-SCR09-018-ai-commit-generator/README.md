# [FEAT-SCR09-018] Интеллектуальный генератор коммитов Conventional Commits (AI Conventional Commit Generator)

> **Статус / Status:** Approved for V1 MVP  
> **Навигационная цепочка:** [FEAT-SCR09-017: Staging Manager](../FEAT-SCR09-017-native-git-staging-manager/README.md) → **FEAT-SCR09-018** → [SCR-09: Git GUI](../../Screens/SCR-09-git-gui-panel.md) → [SCR-04: Checkpoints](../../Screens/SCR-04-checkpoint-history.md)  
> **Трассировка / Traceability:** REQ-GIT-002 (Local Vulkan AI Commit Synthesis) / [SCR-09](../../Screens/SCR-09-git-gui-panel.md) / [IDEA.md](../../Idea/IDEA.md)  

---

## 1. Концепция и ценность (Concept & Value Proposition — VKP & IFR)

* **Проблема рынка и пользователя (Market Problem):** Ручное формулирование сообщений по стандарту Conventional Commits отнимает от 2 до 5 минут на каждый коммит (Commit Fatigue), либо приводит к «мусорной» истории (*"fix"*, *"wip"*, *"update 3"*). Облачные плагины (Copilot, Cursor) отправляют диффы на внешние серверы, грубо нарушая NDA и корпоративную безопасность.
* **Идеальный Конечный Результат (IFR / ИКР):** По нажатию кнопки `[ ✨ AI Commit ]` (`Ctrl+Alt+C`) локальная нейросеть *Qwen 2.5 Coder 7B* на видеокарте AMD Radeon RX 580 (Vulkan) за 1.1 секунды анализирует staged diff, учитывает правила команды из `learned_rules.json` ([SCR-06](../../Screens/SCR-06-adaptive-memory.md)) и генерирует структурированное сообщение (заголовок $\le 72$ символов + маркированный список) со скоростью 32 токена/сек при 100% оффлайне.

---

## 2. Связанные экраны (Screens)

- [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md) — блок ввода сообщения коммита, кнопка `[ ✨ AI Commit ]` и сплит-кнопка `[ Commit & Push ]`.
- [SCR-06: База знаний и адаптивная память](../../Screens/SCR-06-adaptive-memory.md) — источник соглашений о коммитах и правилах именования скоупов (`learned_rules.json`).
- [SCR-05: Hardware Auto-Tuner & Управление моделями](../../Screens/SCR-05-hardware-auto-tuner.md) — поставщик Vulkan инференса sidecar `llama-server`.

> 🚨 **Обязательное действие:** Открыть файл затронутого экрана [SCR-09: Git GUI Panel](../../Screens/SCR-09-git-gui-panel.md) и убедиться в наличии обратной ссылки на FEAT-018 в секции связанных фич!

---

## 3. Пользовательские истории (User Stories)

> **As a** разработчик, закрывающий задачу,  
> **I want to** сгенерировать точное описание изменений одной горячей клавишей `Ctrl+Alt+C`,  
> **So that** сохранить прозрачную историю проекта без потери времени на ручной ввод.  

> **As a** тимлид команды разработчиков,  
> **I want to** чтобы все коммиты автоматически следовали стандарту `type(scope): subject`,  
> **So that** автоматические чейнджлоги (Changelog) и семантическое версионирование формировались без сбоев.  

> **As a** инженер, работающий с закрытым исходным кодом под NDA,  
> **I want to** чтобы генерация описаний происходила строго локально на моем GPU,  
> **So that** ни один символ рабочего диффа не покинул пределы рабочей станции.  

---

## 4. Критерии приемки (Acceptance Criteria)

- [ ] **AC-1 (Производительность / Скорость):** Время генерации полного сообщения коммита (40–60 токенов) составляет $\le 1.3$ с на GPU AMD Radeon RX 580 (скорость $\ge 30$ т/с).
- [ ] **AC-2 (100% Offline-First / Автономность):** Инференс выполняется через локальный петлевой сокет `127.0.0.1` к `llama-server` с нулевым внешним трафиком.
- [ ] **AC-3 (Формат Conventional Commits):** Заголовок строго соответствует шаблону `type(scope): description` (длина $\le 72$ символов, императивный залог, без точки на конце).
- [ ] **AC-4 (Контекст из адаптивной памяти):** Генератор считывает специфичные для проекта типы скоупов из `.localghost/learned_rules.json` (SCR-06).
- [ ] **AC-5 (Стриминг и отмена):** Текст транслируется в поле ввода в режиме SSE-стриминга; нажатие `Esc` немедленно останавливает генерацию.

---

## 5. Состояния интерфейса (States Matrix)

- **Idle (Ожидание ввода):** Поле ввода пустое или содержит черновик, кнопка `✨ AI Commit` активна.
- **Diff Empty (Stage пуст):** При нажатии кнопки без индексированных файлов система предлагает застейджить все измененные файлы перед анализом.
- **Generating (Стриминг):** Пульсирующий индикатор `✨ AI анализирует diff...`, текст сообщения стримится в реальном времени, кнопка `[ ✕ Отмена ]`.
- **Generated (Готово):** Сообщение заполнено, фокус в поле ввода для ручной корректировки, счетчик символов заголовка горит зеленым (`48 / 72`).
- **Header Overflow (Превышение длины):** Если заголовок $> 72$ символов — счетчик загорается янтарным с предупреждением.
- **Error (Сбой инференса):** Сообщение об ошибке sidecar с кнопкой повтора и логом в статусе.

---

## 6. Бизнес-правила и эргономика (Business Rules & Ergonomics)

1. **Ограничение контекста диффа:** Если размер staged diff превышает 16 000 токенов, алгоритм автоматически отсекает шум (удаляет whitespace-диффы, сжимает локи `package-lock.json`, оставляет только сигнатуры изменений).
2. **История сообщений:** Поле ввода сохраняет историю последних 20 коммитов, доступную по стрелкам `↑` и `↓` при пустом поле.
3. **Хоткей фиксации:** Сочетание клавиш `Ctrl+Enter` выполняет фиксацию коммита (`git commit`), `Ctrl+Shift+Enter` — коммит с последующим пушем.

> 📄 *Полная спецификация системного промпта, алгоритма сжатия диффа и интеграции с llama-server:* [→ detail-ai-commit-generation-pipeline.md](./detail-ai-commit-generation-pipeline.md)

---

## 7. Данные и API (API & Data Model)

| Действие | Метод / Операция | Эндпоинт / Команда Tauri | Спецификация |
|---|---|---|---|
| Генерация описания коммита | Tauri Command `git_generate_ai_commit_message` | Local `llama-server` SSE (`POST /completion`) | [→ detail-ai-commit-generation-pipeline.md](./detail-ai-commit-generation-pipeline.md) |
| Выполнение коммита | Tauri Command `git_create_commit` | `libgit2::Repository::commit` | [→ detail-ai-commit-generation-pipeline.md](./detail-ai-commit-generation-pipeline.md) |
| Запрос истории сообщений | Tauri Command `git_get_commit_history_messages` | SQLite Local History | [→ detail-ai-commit-generation-pipeline.md](./detail-ai-commit-generation-pipeline.md) |

---

## 8. Зависимости (Dependencies)

- **Требует наличия:** Индексированные файлы из [FEAT-SCR09-017](../FEAT-SCR09-017-native-git-staging-manager/README.md), sidecar инференса из [SCR-05](../../Screens/SCR-05-hardware-auto-tuner.md), база правил из [SCR-06](../../Screens/SCR-06-adaptive-memory.md).
- **Влияет на:** Историю Git-репозитория, экспорт снимков в [FEAT-SCR04-009](../FEAT-SCR04-009-error-learning-git-bridge/README.md).

---

## 9. Открытые вопросы и предположения (Assumptions)

- ⚠ **Assumed:** Квантование Q4_K_M модели `Qwen2.5-Coder-7B` (4.40 ГБ весов) обеспечивает идеальное следование синтаксису Conventional Commits без галлюцинаций при минимальном потреблении VRAM.
- ❓ **Open Question:** Добавлять ли опциональный выбор языка генерации коммита (Английский / Русский) в [SCR-07](../../Screens/SCR-07-settings-modal.md).
