# [FEAT-SCR06-016-SUB] Спецификация парсеров внешних конфигураций, правил слияния и Git-шлюза

> Родительская фича: [← FEAT-SCR06-016: Шлюз импорта, экспорта и командной синхронизации правил](./README.md)

---

## 1. Назначение (Purpose)

Документ описывает логику синтаксического разбора неструктурированных файлов конфигураций сторонних ассистентов (`.cursorrules`, `CLAUDE.md`, `AGENTS.md`), механизм семантической классификации извлеченных инструкций по 5 категориям LocalGhost IDE, стратегию разрешения коллизий при слиянии и интеграцию с локальным Git-клиентом.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Путь к файлу на диске или перетаскиваемый буфер (Drag & Drop).
  - Пользовательский выбор стратегии слияния (`merge_skip`, `merge_overwrite`, `merge_keep_both`).
- **Выходные данные (Outputs):**
  - Записи в таблице `learned_rules` базы `<project_root>\.localghost\project.db` (Single Source of Truth).
  - Экспортированный манифест `.localghost/learned_rules.json` для Git.
  - Приватный манифест `.localghost/learned_rules.local.json` (при наличии локальных правил).
  - Стейдж-индекс Git для коммита в [SCR-09](../../Screens/SCR-09-git-gui-panel.md).

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий импорта:
1. **Захват файла:** Пользователь нажимает `[ 📥 Импорт .cursorrules ]` или перетаскивает файл в окно.
2. **Парсинг структуры:** Парсер разбивает Markdown/текст по блокам заголовков (`#`, `##`), буллетам (`*`, `-`) или нумерованным спискам.
3. **Автоклассификация:** Эвристический классификатор определяет категорию (`code-style`, `architecture`, `testing-nfr`, `security-offline`) по ключевым словам.
4. **Модальное окно предпросмотра:** Разработчик отмечает нужные правила чекбоксами и при необходимости корректирует приоритеты.
5. **Слияние и персистентность (SQLite SSOT):** Выбранные правила транзакционно записываются в таблицу `learned_rules` базы `<project_root>\.localghost\project.db` (при конфликтах ключей применяется выбранная стратегия `merge_*`), генерируется экспортный файл `.localghost/learned_rules.json` и запускается векторизация через [FEAT-SCR06-012](../FEAT-SCR06-012-vector-ast-knowledge-engine/README.md).

### ASCII-диаграмма конвейера импорта и Git-экспорта:
```text
┌─────────────────────────────────┐
│ Внешний файл (.cursorrules,     │
│ AGENTS.md, CLAUDE.md)           │
└────────────────┬────────────────┘
                 │
                 ▼
┌─────────────────────────────────┐
│ 📄 Markdown / Text Chunker      │ ──► Нарезка по секциям и заголовкам
└────────────────┬────────────────┘
                 │
                 ▼
┌─────────────────────────────────┐
│ 🏷️ Эвристический классификатор  │ ──► Назначение категории и приоритета:
│ (keywords: test, strict, type)  │     [Код], [Архитектура], [Тесты]...
└────────────────┬────────────────┘
                 │
                 ▼
┌─────────────────────────────────────────────────────────────┐
│ 👁️ Диалог предпросмотра импорта:                             │
│ [x] "Запрет 'any' в TypeScript"            [🔴 STRICT]      │
│ [x] "Форматирование через Biome"           [🟡 PREFERRED]   │
│ [ ] "Устаревший стиль классов"             [⚪ Пропустить]  │
│                                                             │
│       [ 📥 Импортировать выбранное (2) ]  [ ❌ Отмена ]      │
└─────────────────────────────┬───────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ 💾 Запись в SQLite project.db (таблица learned_rules - SSOT)│
│ ➔ Экспорт снапшота в .localghost/learned_rules.json        │
└─────────────────────────────┬───────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ 🌿 Экспорт в SCR-09 Git GUI:                                │
│ git add .localghost/learned_rules.json                      │
│ commit: "build(rules): sync adaptive memory rules"          │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

1. **Правила эвристического сопоставления категорий:**
   - Слова `test`, `vitest`, `jest`, `assert`, `coverage` $\rightarrow$ категория `testing-nfr`.
   - Слова `security`, `token`, `secret`, `offline`, `air-gapped` $\rightarrow$ категория `security-offline`.
   - Слова `architecture`, `store`, `zustand`, `folder`, `model` $\rightarrow$ категория `architecture`.
   - Слова `type`, `interface`, `any`, `const`, `eslint`, `biome` $\rightarrow$ категория `code-style`.
2. **Изоляция приватных правил:**
   - Если разработчик устанавливает флаг `private: true`, правило отсекается от основного манифеста и пишется в `.localghost/learned_rules.local.json`.
   - В `.gitignore` автоматически добавляется запись:
     ```text
     # LocalGhost IDE Private Rules
     .localghost/*.local.json
     ```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript интерфейс предпросмотра импорта:
```typescript
export interface ParsedExternalRule {
  tempId: string;
  rawText: string;
  suggestedTitle: string;
  suggestedCategory: 'architecture' | 'code-style' | 'antipattern-rollback' | 'testing-nfr' | 'security-offline';
  suggestedPriority: 'STRICT' | 'PREFERRED' | 'ADVISORY';
  suggestedGlob: string;
  isDuplicate: boolean;
  duplicateOfRuleId?: string;
  selectedForImport: boolean;
}

export interface ImportPreviewPayload {
  sourceFileName: string;
  totalParsed: number;
  duplicatesCount: number;
  rules: ParsedExternalRule[];
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код ошибки | Причина | Реакция интерфейса | Восстановление |
|---|---|---|---|
| `ERR_PARSE_EMPTY` | Файл пуст или содержит только пробелы | Тост «Файл не содержит правил» | Выбор другого файла |
| `ERR_UNSUPPORTED_FORMAT` | Попытка импортировать бинарный файл | Алерт «Неподдерживаемый формат» | Подсказка поддерживаемых форматов |
| `ERR_GIT_INDEX_LOCKED` | Git index заблокирован (index.lock) | Уведомление с кнопкой «Повторить» | Снятие лока после завершения внешнего git-процесса |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Файл с одним гигантским абзацем без списков):** Парсер делит текст по переносам строк и знакам препинания на отдельные законченные предложения.
- **Кейс 2 (Циклическое включение):** Если импортируемый файл содержит ссылки на другие файлы, парсер читает только текущий файл без рекурсивного обхода файловой системы.
