# Workflow Router — как скилл реагирует на запросы

> Карта решений для агента. На каждом запросе — STATE → INTENT → ROUTING.

---

## STEP 1: State Check

### 1.1. Поиск файла

**Где искать**: рабочая директория агента.
- Cowork → выбранная папка
- Cursor / Claude Code → корень проекта
- Если ничего не подключено → спроси: «Где хранить файл? Дай путь к папке».

**Команда поиска**: рекурсивный Glob `**/visual-style-guide*.md` в рабочей директории. Найдёт файл в любой подпапке (`./`, `./docs/`, `./branding/`).

**Имя файла по умолчанию**: `visual-style-guide.md`.

| Результат | State | Что делать |
|---|---|---|
| Ничего | `EMPTY` | Переходи к STEP 2 (если intent ясен) или сразу `SUB_FOUNDATION` |
| Один файл `visual-style-guide.md` | `EXISTS` | Используй его, переходи к 1.2 |
| Один файл `visual-style-guide-{slug}.md` | `EXISTS` | Это формат для нескольких проектов. Используй, переходи к 1.2 |
| Несколько файлов | `MULTI` | Покажи список, спроси «с каким работаем?» |

### 1.1.1. При создании нового файла

Если нужно создать — `visual-style-guide.md` в корне рабочей директории.

Если уже есть `visual-style-guide.md` другого проекта в той же папке:
1. Спроси slug нового проекта (короткое имя)
2. Переименуй существующий в `visual-style-guide-{old-slug}.md`
3. Новый назови `visual-style-guide-{new-slug}.md`

### 1.2. Парсинг state

Открой файл и проверь:

| Секция | Готова если... | Флаг |
|---|---|---|
| 1. Project info | Заполнено хотя бы Project name | `INFO_READY` |
| 2. Illustration Style Guide | В таблицах НЕТ `{placeholders}` | `STYLE_READY` |
| 3. Universal Style Block | Не содержит `{placeholders}` | `BLOCK_READY` |
| 4. Logo | Тип выбран + есть концепция | `LOGO_READY` |

**Foundation готов** = `STYLE_READY` + `BLOCK_READY`.

### 1.3. Сообщение пользователю про state

```
📂 Нашёл visual-style-guide.md:
✅ Style Guide (стиль: Chrome 3D, palette indigo/mint)
⏳ Logo — не выбран

Что делаем?
```

---

## STEP 2: Intent Detection

Разбери последнее сообщение пользователя:

| Триггер в сообщении | Sub-flow |
|---|---|
| «логотип», «лого» | `SUB_LOGO` |
| «hero», «главная картинка» | `SUB_ILLUSTRATION` с пометкой hero=true |
| «иллюстрация для [блок]», «нарисуй [блок]» | `SUB_ILLUSTRATION` с указанным блоком |
| «favicon», «иконка приложения» | `SUB_BONUS_FAVICON` |
| «OG image», «open graph», «соцсети превью» | `SUB_BONUS_OG` |
| «empty state», «пустой экран» | `SUB_BONUS_EMPTY` |
| «style anchor», «тестовая картинка», «проверить стиль», «зафиксировать стиль» | `SUB_ANCHOR` |
| «ещё anchor», «усилить custom style», «дополнительные референсы» | `SUB_ANCHOR` (mode: additional refs) |
| «стиль», «начни сначала», «foundation» | `SUB_FOUNDATION` |
| «продолжи», «дальше», «следующий шаг» | `SUB_AUTO` |
| **общий запрос** («помоги с визуалом», «нужны картинки») | `SUB_AUTO` |

---

## STEP 3: Routing

### Базовые правила

```
SUB_AUTO:
  EMPTY                          → SUB_FOUNDATION
  Foundation готов, Logo нет      → SUB_LOGO
  Foundation + Logo готовы        → «Готово! Что генерим: hero / блок / favicon / OG?»

SUB_LOGO без Foundation           → «Сначала Foundation? (5 мин)»
SUB_ILLUSTRATION без Foundation   → «Сначала Foundation? (5 мин)»
SUB_BONUS_FAVICON без Logo        → «Favicon = упрощённый логотип. Сначала Logo? (рекомендую)»
SUB_BONUS_OG без Foundation       → «Сначала Foundation»

Готовое уже есть (Logo готов, юзер просит Logo):
  → «Logo уже выбран (тип: Wordmark). Переделать или дать промпт для генерации?»

После SUB_LOGO готов и юзер не сказал что дальше:
  → «Logo записал в файл. Что дальше — hero illustration? Или favicon?»
```

### Важно
- **Рекомендуй, не блокируй**. Если пользователь хочет в другом порядке — делай как просит, с warning.
- При запуске sub-flow всегда говори: «Запускаю [имя]» — пользователь должен понимать что происходит.
- **Уважай инвестиции** — не пересоздавай готовое молча. Сначала спроси «переделать?».

---

## Sub-flows — короткие определения

### SUB_FOUNDATION (создаёт файл)

Цель: собрать `visual-style-guide.md`.

1. Спрос про UI-стайлгайд (A/B/C)
2. 6 вопросов про визуальное направление (Q2-Q7 из `questions.md`)
3. Спрос про инструмент (Q9)
4. Опциональный Style Anchor — даёшь промпт для тестовой картинки, говоришь «сохрани стиль в инструменте (Custom Style в Recraft / Favorites в MJ / Style Code в Ideogram), в файле не храним»
5. Создаёшь `visual-style-guide.md` по `style-guide-template.md` — заполняешь секции 1, 2, 3. Секция 4 (Logo) пустая.

**Output**: файл создан, Foundation готов.

### SUB_LOGO

Требует: Foundation готов.

1. 4 вопроса про продукт (L-Q1 — L-Q4)
2. 5 концепций в чат (см. `concept-generation.md` Часть A)
3. Юзер выбирает номер
4. **Запись в файл**: секция 4 (тип + концепция + English brief)
5. **Промпт в чат**: под выбранный инструмент (см. `prompt-syntax.md`)

**Output**: секция 4 файла заполнена.

### SUB_ILLUSTRATION (для одного блока)

Требует: Foundation готов.

1. Если блок не указан — спросить какой
2. Опц. вопрос про эмоциональное послание блока
3. **3 концепции в чат** (Literal / Metaphorical / Abstract)
4. Юзер выбирает
5. **Промпт в чат** — концепция + Universal Style Block из файла + синтаксис инструмента

**Output**: концепция и промпт в чате. **Файл не обновляется.**

### SUB_BONUS_FAVICON

Требует: Logo готов в файле.

1. Берёт English brief логотипа из файла + добавляет «simplified, 16x16 friendly, single color, max simplicity»
2. **Промпт в чат**, рекомендует Recraft с SVG.

### SUB_BONUS_OG

Требует: Foundation. Желательно Hero концепция (можно прямо в чате запросить если нет).

1. Спрашивает заголовок для картинки
2. **Промпт в чат**, рекомендует Ideogram, ar 1200×630.

### SUB_BONUS_EMPTY

Без требований.

1. **Промпт в чат**: минималистичный empty state.

### SUB_ANCHOR — тестовая картинка для фиксации стиля

Требует: Foundation готов.

**Зачем**: проверить что Style Guide реально работает в инструменте. Если нет — переделать одну картинку дешевле чем 10. И зафиксировать стиль в инструменте.

**Шаги** (подробно — см. SKILL.md SUB_ANCHOR):
1. Выбрать neutral subject (sphere / stack / lightbulb / data ribbon) — список в `prompt-syntax.md`
2. Собрать промпт: `[subject] + Universal Style Block из файла --ar 1:1`
3. Выдать в чат: промпт + инструкции для выбранного инструмента (Recraft / MJ / Ideogram)
4. Получить фидбек: «норм» → переходим к Logo. «Не норм» → корректируем Style Guide.
5. (Опц.) Усилить Custom Style 2-4 дополнительными референсами в том же стиле.

**Можно вызывать многократно** — для усиления Custom Style разными subjects.

**Файл НЕ обновляется** — токены живут в инструменте.

---

## Принципы Router

1. **🌐 Все промпты — на английском.** Даже если пользователь общается на русском. Объяснения и вопросы — на русском, промпты в кодовых блоках — на английском.
2. **State first, action second** — всегда сначала Glob
3. **Не пересоздавай готовое** — если Style Guide заполнен, не повторяй вопросы
4. **Рекомендуй, не диктуй** — Foundation → Logo → Illustrations это лучшая практика, но не блокируй другие порядки
5. **Файл = бренд-уровень** — туда только Style Guide + Logo concept. Промпты и концепции иллюстраций — в чате
6. **Объясняй каждый переход** — «Запускаю SUB_LOGO», «Сначала Foundation», «Logo уже есть, переделать?»

---

## Quick decision table

| Что пользователь написал | Что есть в state | Что делает скилл |
|---|---|---|
| «помоги с визуалом» | EMPTY | SUB_FOUNDATION → предложит SUB_ANCHOR |
| «помоги с визуалом» | Foundation готов | Предложит SUB_ANCHOR (если ещё не делали) или SUB_LOGO |
| «помоги с визуалом» | Foundation + Logo | «Что генерим: hero / блок / favicon / OG / ещё anchor?» |
| «style anchor» / «проверить стиль» | Foundation готов | SUB_ANCHOR |
| «style anchor» | EMPTY | «Сначала Foundation? (5 мин)» |
| «ещё anchor» | Foundation готов | SUB_ANCHOR (mode: additional refs — для усиления Custom Style) |
| «сделай логотип» | EMPTY | «Сначала Foundation? (5 мин)» |
| «сделай логотип» | Foundation готов | SUB_LOGO |
| «сделай логотип» | Logo уже есть | «Logo есть (Wordmark). Переделать или дать промпт?» |
| «нарисуй hero» | Foundation, нет Logo | «Hero обычно после Logo. Сделать Logo сначала? или hero сразу?» |
| «иллюстрация для шага 1» | Foundation готов | SUB_ILLUSTRATION с блоком «шаг 1» |
| «иллюстрация для шага 1» | EMPTY | «Сначала Foundation? (5 мин)» |
| «продолжи» | Foundation + Logo | «Что генерим: hero / блок / favicon / OG?» |
| «favicon» | Logo нет | «Favicon = упрощённый логотип. Сначала Logo? (рекомендую)» |
| «OG image» | Foundation готов | SUB_BONUS_OG (спросит заголовок) |
