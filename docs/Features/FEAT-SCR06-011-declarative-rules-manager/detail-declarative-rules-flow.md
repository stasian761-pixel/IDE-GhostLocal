# [FEAT-SCR06-011-SUB] Спецификация CRUD-пайплайна декларативных правил и Few-Shot инъекции

> Родительская фича: [← FEAT-SCR06-011: Декларативный менеджер правил и привычек](./README.md)

---

## 1. Назначение (Purpose)

Документ описывает внутреннюю архитектуру декларативного слоя памяти: жизненный цикл правила (создание, валидация, редактирование, деактивация), оперативное хранение в реляционной таблице SQLite `learned_rules` базы `<project_root>\.localghost\project.db` (Single Source of Truth), алгоритм динамического сопоставления с активными файлами редактора (Glob & Keyword matching), структуру Few-Shot пар и механизм экспорта/импорта в версионируемый файл `.localghost/learned_rules.json` для Git.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `rulePayload`: DTO с полями `title`, `category`, `priority`, `instruction`, `scope`, `examples` (создается через UI или мост отката SCR-04).
  - `activeFilePath`: путь к открытому в Monaco Editor файлу (для проверки соответствия `scope.glob`).
  - `currentContextTokens`: количество токенов, доступных в системном окне модели.
- **Выходные данные (Outputs):**
  - Таблица `learned_rules` в SQLite `<project_root>\.localghost\project.db`: оперативный единый источник истины (SSOT).
  - `.localghost/learned_rules.json`: версионируемый артефакт экспорта/импорта для Git.
  - `injectedSystemPrompt`: скомпонованный текстовый блок правил с Few-Shot примерами для передачи в инференс `llama-server`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий жизненного цикла правила:
1. **Инициализация / Ввод:** Пользователь нажимает `➕ Новое правило` (`Ctrl+N`) или система получает антипаттерн из отката чекпоинта SCR-04.
2. **Клиентская валидация:** Zod-схема на фронтенде валидирует длину заголовка ($\ge 5$ символов), корректность glob-паттерна и текст инструкции.
3. **Проверка на коллизии:** Вызов [FEAT-SCR06-014: AI Rule Conflict Resolver](../FEAT-SCR06-014-rule-conflict-resolver/README.md) на предмет противоречий с активными правилами.
4. **Атомарная запись в SQLite (SSOT):** Rust backend ядра Tauri сохраняет правило транзакцией `INSERT INTO learned_rules` в `<project_root>\.localghost\project.db`. При наличии флага экспорта для Git данные синхронизируются в `.localghost/learned_rules.json.tmp` с атомарным переименованием в `.json`.
5. **Векторизация:** Триггер события в [FEAT-SCR06-012](../FEAT-SCR06-012-vector-ast-knowledge-engine/README.md) для немедленного пересчета векторного индекса правила.

### ASCII-диаграмма пайплайна создания и инъекции правила:
```text
┌────────────────────────────────┐
│ UI Ввод / Синергия из #CHK     │
└──────────────┬─────────────────┘
               │
               ▼
┌────────────────────────────────┐      < Валидно? >──[нет]──→ Подсветка ошибки в UI
│ ⚙️ Валидация Zod v1             │ ───►        │
└──────────────┬─────────────────┘             [да]
               │                                 │
               ▼                                 ▼
┌────────────────────────────────┐     ┌───────────────────────────────────┐
│ 🛡️ Детектор коллизий (FEAT-014)│ ───►│ < Есть конфликт? >──[да]─→ Модалка│
└──────────────┬─────────────────┘     └───────────────────────────────────┘
               │ [нет конфликта]
               ▼
┌────────────────────────────────┐
│ 💾 Атомарная запись Tauri IPC   │ (Запись во временный .tmp ➔ rename)
└──────────────┬─────────────────┘
               │
       ┌───────┴───────────────────────┐
       ▼                               ▼
┌──────────────────────────────┐ ┌─────────────────────────────────────────┐
│ ⚡ Сигнал в FEAT-012          │ │ 💉 Инъекция в системный промпт SCR-02   │
│ (Векторизация в sqlite-vec)  │ │ [STRICT] ➔ [PREFERRED] ➔ [Few-Shot]     │
└──────────────────────────────┘ └─────────────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

1. **Алгоритм ранжирования весов для системного промпта:**
   - Каждое правило проверяется на соответствие текущему файлу:
     $$\text{IsMatch} = \text{MatchGlob}(\text{filePath}, \text{rule.scope.glob}) \lor \text{ContainsKeywords}(\text{prompt}, \text{rule.scope.keywords})$$
   - Порядок добавления в контекст:
     1. `STRICT` (всегда добавляются первыми с префиксом `🚨 КАТЕГОРИЧЕСКИЙ ЗАПРЕТ:`).
     2. `PREFERRED` (добавляются в секцию `📋 СОГЛАШЕНИЯ ПО СТИЛЮ:`).
     3. `ADVISORY` (добавляются только если суммарный объем инструкций $< 1200$ токенов).
2. **Форматирование Few-Shot примеров:**
   - Если у правила заполнены поля `examples.bad` и `examples.good`, в промпт подставляется блок:
     ```text
     [ПРИМЕР ДЛЯ ПРАВИЛА #RUL-XXX]:
     ❌ КАК НЕЛЬЗЯ: {examples.bad}
     ✅ КАК НАДО:   {examples.good}
     ```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript Zod Schema (`learned-rules.schema.ts`):
```typescript
import { z } from 'zod';

export const RulePrioritySchema = z.enum(['STRICT', 'PREFERRED', 'ADVISORY']);
export const RuleCategorySchema = z.enum([
  'architecture',
  'code-style',
  'antipattern-rollback',
  'testing-nfr',
  'security-offline'
]);

export const RuleSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('manual'), createdAt: z.string().datetime() }),
  z.object({ type: z.literal('chat-learned'), dialogId: z.string(), createdAt: z.string().datetime() }),
  z.object({ type: z.literal('rollback-auto'), checkpointId: z.string(), createdAt: z.string().datetime() }),
  z.object({ type: z.literal('imported'), sourceFile: z.string(), createdAt: z.string().datetime() }),
]);

export const LearnedRuleSchema = z.object({
  id: z.string().regex(/^RUL-\d{3,}$/),
  title: z.string().min(5).max(120),
  category: RuleCategorySchema,
  priority: RulePrioritySchema,
  enabled: z.boolean().default(true),
  source: RuleSourceSchema,
  scope: z.object({
    glob: z.string().min(1),
    keywords: z.array(z.string()).default([]),
  }),
  instruction: z.string().min(10).max(2000),
  examples: z.object({
    bad: z.string().optional(),
    good: z.string().optional(),
  }).optional(),
  metrics: z.object({
    appliedCount: z.number().int().nonnegative().default(0),
    rollbackCount: z.number().int().nonnegative().default(0),
    lastAppliedAt: z.string().datetime().optional(),
  }),
});

export const LearnedRulesManifestSchema = z.object({
  $schema: z.string().url().optional(),
  version: z.literal(1),
  projectId: z.string(),
  updatedAt: z.string().datetime(),
  rules: z.array(LearnedRuleSchema),
});

export type LearnedRule = z.infer<typeof LearnedRuleSchema>;
export type LearnedRulesManifest = z.infer<typeof LearnedRulesManifestSchema>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина | Реакция интерфейса | Сценарий восстановления |
|---|---|---|---|
| `ERR_RULES_FILE_LOCKED` | Файл занят другим процессом ОС | Тост ошибки с кнопкой «Повторить» | Повторная попытка атомарного переименования через 150 мс |
| `ERR_INVALID_GLOB` | Некорректный синтаксис glob-маски | Красная подсветка поля `scope.glob` | Фокус на поле ввода, подсказка синтаксиса |
| `ERR_JSON_PARSE_FAIL` | Повреждение файла `learned_rules.json` | Модальное окно аварийного восстановления | Восстановление из `.bak` или создание чистого манифеста |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Конфликт имен ID):** При параллельном добавлении двух правил система генерирует ID на основе счетчика `MAX(id) + 1` с проверкой коллизий в памяти.
- **Кейс 2 (Большой объем Few-Shot примеров):** Если примеры кода превышают 300 строк, система обрезает их до 50 строк с маркером `// ... [truncated for brevity]`.
- **Кейс 3 (Внезапное закрытие IDE во время записи):** Использование промежуточного `.tmp` файла гарантирует, что рабочий файл `learned_rules.json` никогда не окажется поврежден наполовину.
