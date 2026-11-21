# Регламент 07: Принцип DRY и переиспользование кода (LocalGhost IDE)

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/`  
> **Назначение:** Обязательные стандарты применения принципа DRY (*Don't Repeat Yourself*), Single Source of Truth (SSOT), централизации расчетных модулей, унификации контрактов IPC (Rust ↔ TypeScript), переиспользования компонентов интерфейса и баланса DRY vs KISS (AHA — Avoid Hasty Abstractions).  
> **Смежные документы:**  
> - 📜 [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) — Стандарты качества кода и CI-пайплайн  
> - 📜 [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) — Стандарты разработки TypeScript + Tauri Desktop  
> - 🗄️ [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) — Транзакции SQLite и расчет микродолларов `cost_micros`  
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) — Аппаратные бюджеты RX 580 и телеметрия  
> - 🎨 [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) — Дизайн-система «Bright & Balanced Dark»  
> - 🤖 [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Регламент конвейера «Кодер → Ревьюер»

---

## 1. Архитектурный контекст LocalGhost IDE

LocalGhost IDE построена на гибридной архитектуре: **Rust Core Engine (Tauri v2)** + **TypeScript/React 19 Frontend** + **Двухуровневый SQLite** + **Внешние sidecar-процессы (llama-server, PTY)**.

В такой системе бесконтрольная копипаста кода и структур данных приводит к критическим сбоям:
1. **Расхождение DTO-контрактов:** Изменение структуры в Rust без синхронного обновления фронтенда ведет к скрытым падениям десериализации в рантайме.
2. **Рассинхронизация системных вычислений:** Дублирование формул конвертации памяти (VRAM/RAM), расчет скорости генерации (токены/сек) или микродолларов (`cost_micros`) в разных экранах разрушает доверие пользователя к метрикам.
3. **Ошибки работы с путями Windows:** Разрозненная обработка Win32-путей (`\\?\`, нормализация слэшей) приводит к сбоям атомарных откатов через `MoveFileExW`.

Принцип DRY в LocalGhost IDE гарантирует: **каждый элемент знаний или логики имеет единственное, недвусмысленное и авторитетное представление в системе**.

---

## 2. Единый источник правды (SSOT) для контрактов Rust ↔ TypeScript

### 2.1. Изоляция названий команд и событий IPC
Категорически запрещено использовать «магические строки» в вызовах `invoke()` и `listen()`. Все каналы и команды объявляются в виде строго типизированных констант/enum в едином модуле `src/types/ipc/channels.ts`:

```typescript
// ✅ ПРАВИЛЬНО: Единый реестр IPC-команд
export const IPC_COMMANDS = {
  CHECKPOINT_CREATE: 'checkpoint:create',
  CHECKPOINT_ROLLBACK: 'checkpoint:rollback',
  HARDWARE_GET_TELEMETRY: 'hardware:get_telemetry',
  MODEL_LOAD: 'model:load',
  TERMINAL_SPAWN: 'plugin:pty|spawn',
} as const;

export type IpcCommand = typeof IPC_COMMANDS[keyof typeof IPC_COMMANDS];

// ❌ ЗАПРЕЩЕНО: Магические строки в коде компонентов
await invoke('checkpoint:create', { projectId });
```

### 2.2. Централизованные DTO (Data Transfer Objects)
Все структуры данных, пересекающие границу Tauri IPC, описываются в каталоге `src/types/ipc/` и строго зеркалируют структуры Rust (`serde::Serialize`, `serde::Deserialize`):

* **Запрет инлайн-интерфейсов:** Запрещено объявлять разовые интерфейсы ответов бэкенда внутри файлов React-компонентов.
* **Строгая типизация `invoke`:** Любой вызов IPC обязан явно передавать тип DTO в generic:
  ```typescript
  // ✅ ОБЯЗАТЕЛЬНО:
  import { invoke } from '@tauri-apps/api/core';
  import { IPC_COMMANDS } from '@/types/ipc/channels';
  import type { CheckpointDto, CreateCheckpointPayload } from '@/types/ipc/checkpoint';

  export async function createCheckpoint(payload: CreateCheckpointPayload): Promise<CheckpointDto> {
    return invoke<CheckpointDto>(IPC_COMMANDS.CHECKPOINT_CREATE, payload);
  }
  ```

### 2.3. Схемы валидации Zod как единственный источник типов
Для входящих конфигураций (`settings.json`, `learned_rules.json`, параметры создания проекта) типы TypeScript выводятся **исключительно из схем Zod**:

```typescript
// ✅ ПРАВИЛЬНО: Единая Zod-схема — типы выводятся автоматически
import { z } from 'zod';

export const ModelConfigSchema = z.object({
  id: z.string().uuid(),
  filePath: z.string().min(1, 'Путь к GGUF не может быть пустым'),
  contextWindow: z.number().int().min(512).max(32768),
  gpuLayers: z.number().int().min(0).max(99),
  threads: z.number().int().min(1).max(32),
});

export type ModelConfig = z.infer<typeof ModelConfigSchema>;
// ❌ ЗАПРЕЩЕНО: дублировать interface ModelConfig вручную!
```

---

## 3. Централизация расчетных модулей и системных утилит

Все повторяющиеся алгоритмы, формулы и нормализации изолируются в чистых модулях без привязки к React и UI-компонентам (`src/core/utils/` на фронтенде и `src-tauri/src/utils/` в ядре Rust).

### 3.1. Реестр обязательных калькуляторов и конвертеров

| Модуль | Экспортируемые функции | Назначение / Инвариант |
| :--- | :--- | :--- |
| **`units/bytes.ts`** | `formatBytes(bytes: number): string`<br>`bytesToMb(bytes: number): number`<br>`bytesToGb(bytes: number): number` | Конвертация памяти VRAM/RAM с шагом $1024$. Запрещены расчеты `bytes / 1024 / 1024` по коду. |
| **`units/currency.ts`** | `formatMicrosToUsd(micros: number): string`<br>`usdToMicros(usd: number): number` | Преобразование микродолларов `cost_micros` ($\$1 = 1\,000\,000$ микродолларов) с защитой от IEEE 754. |
| **`units/metrics.ts`** | `calculateTokensPerSecond(tokens: number, elapsedMs: number): number`<br>`formatDurationMs(ms: number): string` | Единый расчет скорости инференса и таймингов генерации. |
| **`fs/paths.ts`** | `normalizeWin32Path(path: string): string`<br>`isSafeSubpath(parent: string, child: string): boolean` | Приведение путей к формату Windows, обработка `\\?\`, защита от Path Traversal. |
| **`diff/patch.ts`** | `parseUnifiedDiff(diffText: string): DiffSummary`<br>`formatDiffStats(additions: number, deletions: number): string` | Единый парсер diff для отображения изменений кода перед применением. |

### 3.2. Запрет инлайн-математики в компонентах
```typescript
// ❌ ЗАПРЕЩЕНО: Инлайн-расчеты в JSX
const vramGb = (gpuMemoryBytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
const cost = '$' + (costMicros / 1000000).toFixed(4);

// ✅ ОБЯЗАТЕЛЬНО:
import { formatBytes } from '@/core/utils/units/bytes';
import { formatMicrosToUsd } from '@/core/utils/units/currency';

const vramFormatted = formatBytes(gpuMemoryBytes);
const costFormatted = formatMicrosToUsd(costMicros);
```

> [!IMPORTANT]
> Все расчетные модули покрываются модульными тестами на Vitest (TS) и cargo test (Rust) на **100%**. В компонентах используются только готовые протестированные функции.

---

## 4. Архитектура состояния и DAL (Zustand v5)

### 4.1. Унифицированная машина состояний (AsyncState Factory)
Для устранения дублирования шаблонных состояний асинхронных операций используется единое дискриминантное объединение:

```typescript
// src/types/state.ts
export type AsyncState<TData, TError = string> =
  | { status: 'idle'; data: null; error: null }
  | { status: 'loading'; data: TData | null; error: null; progress?: number }
  | { status: 'success'; data: TData; error: null }
  | { status: 'error'; data: TData | null; error: TError; retryable: boolean };
```

### 4.2. Слой доступа к данным (DAL) вместо вызовов IPC из компонентов
React-компоненты **никогда не вызывают `invoke()` напрямую**. Вся работа с бэкендом инкапсулируется в Zustand-сторах либо DAL-сервисах:

```
[React UI Component] ──> [Zustand Store Action] ──> [IPC Service (DAL)] ──> [Tauri IPC (Rust)]
```

### 4.3. Единый обработчик ошибок IPC
Для единообразной обработки сбоев вызовов ядра используется централизованный обработчик:

```typescript
// src/core/utils/errors.ts
import { toast } from 'sonner';

export function handleIpcError(error: unknown, contextMessage: string): string {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[IPC Error] ${contextMessage}:`, error);
  toast.error(`${contextMessage}: ${message}`);
  return message;
}
```

---

## 5. Переиспользование компонентов UI Kit («Bright & Balanced Dark»)

### 5.1. Утилита безопасного слияния классов `cn()`
Все компоненты используют единственный стандартизированный хелпер `cn()` на базе `clsx` + `tailwind-merge`:

```typescript
// src/lib/utils.ts
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```

### 5.2. Реестр базовых компонентов (`src/components/ui/`)
Запрещено переверстывать базовые элементы в различных панелях. В проекте используются общие компоненты из единой директории:
1. **`Button.tsx`** — единая кнопка с поддержкой состояний `default`, `destructive`, `outline`, `ghost`, эргономичная зона клика $\ge 32\text{--}40$ px.
2. **`ConfirmDialog.tsx`** — модальное окно подтверждения деструктивных операций (Rollback чекпоинта, удаление проекта, аварийный останов sidecar).
3. **`StatusBadge.tsx`** — бейдж статуса агента/модели (`idle`, `streaming`, `success`, `error`) со строгой цветовой семантикой.
4. **`ScrollArea.tsx`** — кастомный скроллбар с единым стилем для темной темы.

---

## 6. Баланс DRY vs KISS (Защита от оверинжиниринга / AHA)

Принцип DRY не должен превращаться в слепое создание абстракций, усложняющих чтение кода.

### 6.1. «Правило трех» (Rule of Three)
* **1-й раз:** Код пишется для конкретной задачи.
* **2-й раз:** Похожий код копируется или адаптируется (дублирование допускается, если доменная специфика еще не устоялась).
* **3-й раз:** При появлении **третьего** идентичного случая код обязан быть обобщен и вынесен в общий модуль (`src/core/utils/` или `src/components/ui/`).

### 6.2. Запрет «ложного DRY» (Coupling Trap)
> [!WARNING]
> Если два блока кода выглядят одинаково, но меняются по **разным бизнес-причинам**, их объединение **ЗАПРЕЩЕНО**.
> 
> *Пример:* Парсер конфигурации редактора Monaco и парсер системного профиля пользователя не должны объединяться в один «мега-парсер», даже если их текущие поля частично совпадают.

### 6.3. Запрет компонентов с десятками пропсов
Если UI-компонент требует более 6–8 условных пропсов-флагов (`isSmall`, `isSidebar`, `withExtraPadding`, `hideIconOnMobile`, `customColor`) — это признак ложной абстракции. В таком случае предпочтительнее создать два специализированных компонента на базе общих атомарных примитивов.

---

## 7. Контрольный чеклист проверки DRY для кодера и ревьюера

Перед сдачей задачи и утверждением ревью проверяется:
- [ ] **Нет дублирования DTO:** Типы ответов IPC вынесены в `src/types/ipc/`, а не объявлены инлайн в компонентах.
- [ ] **Нет "магических строк" IPC:** Вызовы используют константы из `IPC_COMMANDS` / `IPC_EVENTS`.
- [ ] **Схемы и типы синхронизированы:** Конфигурации валидируются через Zod, типы выводятся через `z.infer`.
- [ ] **Формулы и конверсии централизованы:** Байты, микродоллары, токены/сек и пути Windows используют модули `src/core/utils/`.
- [ ] **Нет дублирования вычислений в JSX:** Расчеты изолированы в селекторах сторов или чистых функциях.
- [ ] **Все общие утилиты покрыты тестами на 100%:** Vitest для фронтенда, cargo test для Rust.
- [ ] **Соблюдено Rule of Three:** Нет преждевременных абстракций для однократных сценариев.
- [ ] **Базовые элементы интерфейса взяты из `src/components/ui/`:** Нет дублирования стилей кнопок и модалок.
