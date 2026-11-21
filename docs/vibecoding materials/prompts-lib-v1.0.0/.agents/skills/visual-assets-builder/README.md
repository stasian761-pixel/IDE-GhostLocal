# Visual Assets Builder

Скилл для AI-агентов (Claude в Cowork и Cursor), который **собирает готовый пакет визуальных ассетов для лендинга** через интервью с пользователем.

## Что получаешь на выходе

Один markdown-файл `visual-assets-package-<projectname>-<date>.md` со:
- Заполненным **Illustration Style Guide** (18 параметров)
- **Universal Style Block** — повторяемый «хвост» для всех промптов
- **Промптами для серии иллюстраций** — по каждому блоку лендинга, в 4 версиях (универсальный + Midjourney + Recraft + Ideogram)
- **Промптом для логотипа** — 4 разных подхода (Recraft SVG / Ideogram wordmark / Midjourney / LLM SVG-code)
- **Бонус-промптами**: favicon, OG image, empty state
- **Чеклистом дальнейших действий**

## Как пользоваться

Скилл **state-aware** — он понимает что уже сделано и продолжает с нужного места.

### Первый запуск (нет файла пакета)
1. Активируй скилл, напиши «помоги с визуалом»
2. Скилл проводит через Foundation: UI-стайлгайд → 6 вопросов → Style Anchor
3. Дальше переходит к логотипу, потом к иллюстрациям

### Последующие запуски (файл есть)
1. Скилл сам читает `visual-assets-package-*.md` в твоей рабочей директории
2. Показывает текущий state: что готово, что нет
3. Реагирует на твой запрос:
   - «помоги с визуалом» (общий) → автоматически продолжает с нужного места
   - «сделай логотип» → запускает sub-flow логотипа
   - «нарисуй hero» → запускает sub-flow hero
   - «иллюстрация для шага 2» → запускает sub-flow для конкретного блока
   - «favicon» / «OG image» → бонус-ассеты

Скилл **не пересоздаёт готовое** — если логотип уже есть, на «сделай логотип» он спросит «переделать или предложить альтернативу?».

Время от старта до полного пакета: **~10-15 минут с перерывами** (можно делать частями).

---

## Установка

### Cowork

**Вариант A — через .skill-архив (drag & drop):**

1. Скачай файл `visual-assets-builder.skill` из этой папки
2. Перетащи его в Cowork → появится кнопка «Save skill» → нажми
3. Готово. Скилл активируется автоматически когда ты пишешь про иллюстрации/промпты/логотип. Можно также вызвать руками `/visual-assets-builder`

**Вариант B — вручную:**

1. Открой папку скиллов Cowork (зависит от ОС, обычно `~/Library/Application Support/Claude/skills/`)
2. Скопируй туда папку `visual-assets-builder`
3. Перезапусти Cowork

### Cursor (с Claude через MAX / Claude Code)

Cursor нативно не поддерживает Anthropic skills, но Claude в Agent-режиме отлично читает SKILL.md если просто указать на него.

**Вариант A — через AGENTS.md / .cursorrules (для проекта):**

1. Скопируй папку `visual-assets-builder` в корень своего проекта (например, в `.claude/skills/visual-assets-builder/`)
2. Добавь в `AGENTS.md` или `.cursorrules` строку:
   ```
   When user asks about generating visual assets, illustrations, logo prompts, or AI image prompts for landing page — read .claude/skills/visual-assets-builder/SKILL.md and follow its workflow.
   ```
3. В Cursor чате теперь когда ты упомянешь иллюстрации/промпты — Claude сам подхватит скилл.

**Вариант B — разово (без установки):**

В чате Cursor с Claude:
```
@SKILL.md

Следуй инструкциям из этого файла. Начинаем.
```
(где `@SKILL.md` — drag-drop файла `visual-assets-builder/SKILL.md` в чат)

### Claude Code (CLI)

1. Скопируй папку в `~/.claude/skills/visual-assets-builder/`
2. В CLI скилл будет подхватываться автоматически по triggers из description

---

## Структура скилла

```
visual-assets-builder/
├── SKILL.md                          ← главная инструкция (читается агентом)
├── README.md                         ← это файл (для тебя)
└── templates/
    ├── workflow-router.md            ← ⭐ карта решений: state + intent + routing
    ├── concept-generation.md         ← методология концепций (логотип + иллюстрации)
    ├── style-guide-template.md       ← шаблон Illustration Style Guide
    ├── prompt-syntax.md              ← особенности Midjourney / Recraft / Ideogram + style descriptors
    ├── package-template.md           ← структура итогового файла (state-машина)
    └── questions.md                  ← все вопросы с готовыми вариантами
```

## Sub-flows

Скилл состоит из 5 модульных sub-flows, которые Router выбирает по контексту:

- **SUB_FOUNDATION** — одноразовый setup: Style Guide + Style Anchor + consistency-токен
- **SUB_LOGO** — концепции и промпты для логотипа
- **SUB_HERO** — концепция и промпты для hero illustration
- **SUB_ILLUSTRATION** — концепция и промпты для одного блока лендинга
- **SUB_BONUS_*** — favicon / OG image / empty state

## State management

`visual-assets-package-{project}.md` — единый файл-state. Каждый sub-flow обновляет свою секцию. Router читает файл при каждом запуске и понимает что готово.

## Принципы работы скилла

- **Один вопрос за сообщение** — не вали стену текста
- **Всегда даю варианты** — 3-5 готовых опций + возможность «своё»
- **Использую твой UI-стайлгайд** — 40% Illustration Style Guide извлекается из палитры/шрифтов/радиусов
- **Промпты на английском** — AI-генераторы лучше понимают (даже для русских проектов)
- **Слоты для consistency-токенов** — не выдумываю sref-коды; оставляю `[SLOT_FOR_...]` для подстановки после первой генерации

## Когда скилл срабатывает (triggers)

В Cowork/Cursor скилл активируется, если пользователь упомянет:
- «нужны иллюстрации/картинки/визуалы для лендинга»
- «как сделать ассеты в едином стиле»
- «промпты для Midjourney / Recraft / Ideogram / Flux»
- «illustration style guide»
- «логотип для SaaS / лендинга»
- «AI-генерация для сайта»

Или просто вызови вручную: `/visual-assets-builder`

---

## Поддержка / обратная связь

Скилл версия 1.0. Если есть идеи как улучшить — добавь блок «not covered» в SKILL.md или допиши свой `templates/`.
