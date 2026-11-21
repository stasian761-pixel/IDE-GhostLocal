# [FEAT-SCR10-022-SUB] Мост экспресс-анализа сбоев ИИ и восстановления проекта

> Родительская фича: [← FEAT-SCR10-022: Интеллектуальный анализатор сбоев ИИ и мост отката](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация моста взаимодействия между нативным перехватчиком исключений DAP, локальным AI-агентом (`Qwen 2.5 Coder 7B` на **AMD Radeon RX 580 Vulkan**), движком мгновенного отката чекпоинтов ([SCR-04](../../Screens/SCR-04-checkpoint-history.md)) и журналом адаптивной памяти ([SCR-06](../../Screens/SCR-06-adaptive-memory.md)) в рамках экрана [SCR-10](../../Screens/SCR-10-debugger-gui.md).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Событие DAP `stopped` с флагом `reason: 'exception'`.
  - Стек ошибки, имя исключения и сообщение (например, `TypeError: Cannot read properties of undefined`).
  - Данные текущего фрейма стека и локальные переменные Scope из [FEAT-SCR10-019](../FEAT-SCR10-019-scope-ghost-values-watch-inspector/README.md).
- **Выходные данные (Outputs):**
  - Очищенный промпт анализа ошибки (`@debug-context`).
  - Сгенерированная карточка анализа в правом AI-чате (Root Cause + Patch proposal).
  - 1-кликовые команды: `rollback_to_checkpoint` (SCR-04), `apply_patch` (Monaco Diff), `rules_add_learned_entry` (SCR-06).

---

## 3. Сквозной флоу перехвата исключения и восстановления

### Пошаговый сценарий при возникновении сбоя (Crash Recovery Flow):
1. **Аппаратный перехват сбоя:** Отладчик фиксирует необработанное исключение. Выполнение приостанавливается до краха процесса.
2. **Сбор моментального слепка рантайма:**
   - Извлекаются координаты строки сбоя (`costCalculator.ts:44:22`).
   - Извлекаются значения локальных переменных (`recipe: { ingredients: [...] }`).
   - Считываются 10 строк окружающего кода.
3. **Формирование промпта для локального Qwen 2.5:**
   - Внутренний шаблонизатор собирает компактный контекст ($\le 1200$ токенов).
   - Запрос направляется на локальный порт `http://127.0.0.1:8080/v1/chat/completions`.
4. **Генерация диагноза и патча:**
   - Модель через Vulkan Compute на RX 580 возвращает анализ первопричины и готовый Unified Diff (холодный prefill $\le 15$ с, теплый TTFT 1.5–3.0 с при контексте ~1200 токенов, скорость 30–34 т/с, общее время ответа 3.0–5.0 с). Диагностическая запись фиксируется в таблице `ai_crash_diagnostics` базы `project.db` (DDL 08).
5. **Отображение панели действий в UI:** В правом чате и на экране ошибки появляются кнопки:
   - `[ ✨ Применить AI-патч ]` — переход в Monaco Split Diff.
   - `[ ⏪ Откатить к чекпоинту ]` — мгновенный возврат файлов за $\le 80$ мс.
   - `[ 🧠 Сохранить в @rules ]` — запись правила в базу знаний.

### ASCII-диаграмма моста обработки сбоя и восстановления:
```text
┌────────────────────────────────────────────────────────┐
│ DAP Event: `stopped` (Reason: Exception / Crash)       │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ ⚙ Сбор слепка рантайма (<50 мс):                       │
│ • Файл и строка ошибки (costCalculator.ts:44)          │
│ • Стек вызовов + Текст исключения (TypeError)          │
│ • Значения Scope (recipe.profitMarginPercent is undef) │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ 🛡️ 100% Local AI Инференс (127.0.0.1:8080):           │
│ AMD Radeon RX 580 (Vulkan 1.3) | Скорость: 32 т/с      │
│ Генерация Root Cause + Diff-патча (3.0–5.0 с, TTFT 1.5–3.0 с) │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ 🐞 Карточка оперативного анализа в UI [SCR-10]:        │
│ Корень: Отсутствует дефолтное значение profitMargin    │
└───────────────────────────┬────────────────────────────┘
                            │
        ┌───────────────────┼───────────────────┐
        │ [ 1 КЛИК ]        │ [ 1 КЛИК ]        │ [ 1 КЛИК ]
        ▼                   ▼                   ▼
┌───────────────┐   ┌───────────────┐   ┌───────────────┐
│ ✨ AI-патч    │   │ ⏪ Откат      │   │ 🧠 В @rules   │
│ Split Diff    │   │ Checkpoint    │   │ Запись в      │
│ просмотр и    │   │ Safe Undo     │   │ learned_rules │
│ наложение     │   │ за < 80 мс    │   │ .json         │
└───────┬───────┘   └───────┬───────┘   └───────┬───────┘
        │                   │                   │
        ▼                   ▼                   ▼
┌───────────────┐   ┌───────────────┐   ┌───────────────┐
│ [FEAT-007]    │   │ [SCR-04]      │   │ [SCR-06]      │
│ Monaco Diff   │   │ Checkpoints   │   │ Adaptive Mem  │
└───────────────┘   └───────────────┘   └───────────────┘
```

---

## 4. Спецификация структур данных и DTO (TypeScript)

### Модель контекста сбоя и ответа анализатора:
```typescript
export interface CrashContextPayload {
  readonly exceptionType: string;
  readonly message: string;
  readonly filePath: string;
  readonly line: number;
  readonly column: number;
  readonly callStack: string[];
  readonly localVariables: Record<string, string>;
  readonly codeSnippet: string;
}

export interface AiCrashAnalysisResponse {
  readonly rootCauseSummary: string;
  readonly detailedExplanation: string;
  readonly suggestedPatch: {
    readonly filePath: string;
    readonly originalCode: string;
    readonly replacementCode: string;
    readonly unifiedDiff: string;
  };
  readonly preventiveRuleProposal: {
    readonly title: string;
    readonly ruleText: string;
    readonly category: 'contracts' | 'safety' | 'typing';
  };
}

/**
 * DTO записи диагностики сбоя для сохранения в SQLite таблице
 * `ai_crash_diagnostics` (база project.db, DDL-08: 08-debugger-dap-and-diagnostics.md)
 */
export interface AiCrashDiagnosticRecord {
  id: string; // UUID v4
  project_id: string;
  user_id: string;
  session_id?: string;
  trace_id?: string;
  error_name: string;
  error_message: string;
  file_path: string;
  line_number: number;
  call_stack_json: string;
  scope_variables_json: string;
  model_version?: string;
  tokens_input: number;
  tokens_output: number;
  cost_micros: number; // 0 для локальной offline модели
  processing_ms: number;
  ai_root_cause_analysis?: string;
  suggested_patch_diff?: string;
  action_taken: 'pending' | 'patch_applied' | 'rolled_back' | 'rule_saved' | 'ignored';
  checkpoint_id?: string;
  learned_rule_id?: string;
  created_at: string;
  updated_at?: string;
}
```

---

## 5. Гарантии безопасности и предотвращение повторных регрессий

1. **Создание Safety Snapshot перед применением патча:** Перед наложением AI-патча система в обязательном порядке создает автоматический снимок файлов `#CHK-AUTO-PATCH` через [FEAT-SCR04-005](../FEAT-SCR04-005-atomic-snapshot-engine/README.md).
2. **Предотвращение повторных ошибок (Adaptive Memory Bridge):** При нажатии кнопки «Сохранить в @rules» правило проходит дедупликацию в [FEAT-SCR06-014](../FEAT-SCR06-014-rule-conflict-resolver/README.md) и индексируется в `sqlite-vec` на CPU AVX2, гарантируя, что локальный агент учтет граничные условия во всех будущих генерациях кода.
3. **Неизменяемость пользовательских данных:** При откате (`Ctrl+Alt+Z`) ни один внешний файл не затрагивается; перезапись осуществляется атомарным методом `MoveFileExW` в операционной системе Windows.
