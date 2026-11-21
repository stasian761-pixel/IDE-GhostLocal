# Регламент 06: Стандарты разработки TypeScript + Tauri Desktop (LocalGhost IDE)

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1 — Кодовая часть)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/`  
> **Назначение:** Обязательные стандарты написания чистого кода на TypeScript 5.x, интеграции с Tauri v2 API, реактивного стейт-менеджмента на Zustand v5, линтинга Biome, стилизации Tailwind CSS и обязательного покрытия тестами Vitest + React Testing Library (Zero Untested Code).  
> **Смежные документы:**  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Утвержденный технический стек и версии библиотек  
> - 📜 [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) — Общие стандарты качества и пайплайн CI/CD  
> - 🛡️ [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) — Регламент Air-Gapped сетевой изоляции  
> - 🎨 [05-ui-design-ergonomics-rules.md](file:///k:/New%20project%20IDE/Rules/05-ui-design-ergonomics-rules.md) — Эргономика UI и дизайн-система  
> - 🤖 [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов «Кодер → Ревьюер»  

---

## 1. Project Context & Air-Gapped Invariants

Вы выступаете в роли ведущего разработчика настольных систем на TypeScript, React 19 и Tauri v2 (Rust Core). Проект **LocalGhost IDE** — это автономная среда разработки со встроенным локальным ИИ, функционирующая по строгому стандарту **100% Offline-First**.

### Главные сетевые инварианты фронтенда:
- **Категорический запрет прямых внешних запросов:** Фронтенду строго запрещено выполнять `fetch()`, `XMLHttpRequest` или создавать `WebSocket` к внешним серверам в интернете (никаких облачных телеметрий, аналитик, Sentry, Google Analytics).
- **Единая точка системного взаимодействия — Tauri IPC:** Все операции с файловой системой, локальной БД SQLite, процессами (`llama-server.exe`, PTY-терминалы, LSP/DAP) выполняются **исключительно через Tauri IPC** (`@tauri-apps/api/core`) либо локальные петлевые соединения к `127.0.0.1` с сессионным Bearer-токеном.

---

## 2. Code Style & TypeScript Standards

### 2.1. Базовая типизация и строгий режим
- **Обязателен `strict: true`** в `tsconfig.json` (включая `strictNullChecks`, `noImplicitAny`).
- **Нулевая толерантность к `any`:** Категорически запрещено использовать тип `any`. При работе с неизвестными входящими данными (ответы IPC, JSON-файлы, внешние события) использовать `unknown` с обязательным сужением типов через Type Guards или схемы Zod.
- **Объявления переменных:** Использовать `const` по умолчанию; `let` — строго при необходимости переприсваивания. Использование `var` **категорически запрещено**.
- **Интерфейсы vs Типы:** Использовать `interface` для расширяемых сущностей и доменных моделей; использовать `type` для объединений (unions), пересечений (intersections) и DTO.
- **Неизменяемость (Immutability):** Использовать модификатор `readonly` для массивов и свойств объектов, которые не должны мутировать в рантайме (`readonly string[]`, `Readonly<T>`).
- **Явные типы возврата:** Все экспортируемые функции, хуки, селекторы и асинхронные методы обязаны иметь явный возвращаемый тип.
- **Компактность функций:** Функции бизнес-логики должны быть сфокусированными и компактными (до 30–40 строк). При разрастании логики выносить вспомогательные чистые функции в модули утилит.

### 2.2. Машина состояний через дискриминантные объединения (Discriminated Unions)
Запрещено использовать наборы несвязанных булевых флагов (`isLoading`, `isError`, `isSuccess`), приводящих к несогласованным состояниям интерфейса. Все операции UI, загрузки и фоновые процессы описываются через дискриминантные объединения:

```typescript
// ПРАВИЛЬНО: Строгая машина состояний
export type InferenceState =
  | { status: 'idle' }
  | { status: 'loading_model'; modelId: string; progressPercent: number }
  | { status: 'streaming'; tokensCount: number; currentText: string; cancelFn: () => void }
  | { status: 'success'; fullText: string; tokensPerSecond: number; processingMs: number }
  | { status: 'error'; message: string; errorCode: string; retryable: boolean };

// ЗАПРЕЩЕНО: Конфликтующие булевы флаги
export type InferenceStateAntiPattern = {
  isLoading: boolean;
  isStreaming: boolean;
  isError: boolean;
  error: string | null;
};
```

---

## 3. Управление состоянием (Zustand v5)

- **Централизация бизнес-логики в сторах:** Создавать модульные хранилища через `create<T>()`. Все мутации состояния и асинхронные вызовы IPC инкапсулируются внутри экшенов стора, а не размазываются по JSX-компонентам.
- **Гранулярные селекторы:** В компонентах React извлекать данные строго через селекторы (`useWorkspaceStore((state) => state.activeTab)`), предотвращая паразитные перерисовки соседних панелей.
- **Императивная подписка на высокочастотные потоки:** Для потоков данных с высокой частотой обновления (вывод PTY-терминала, аппаратная телеметрия GPU раз в 1 с, посимвольный SSE-стриминг токенов) использовать метод `useStore.subscribe()` вне дерева рендеринга React, обновляя холст xterm или DOM-ноды напрямую.

```typescript
// Пример правильного Zustand-стора для терминала
export const useTerminalStore = create<TerminalStoreState>((set, get) => ({
  sessions: {},
  activeSessionId: null,
  
  createSession: async (cwd: string) => {
    try {
      const sessionId = await invoke<string>('plugin:pty|spawn', { cwd });
      set((state) => ({
        sessions: { ...state.sessions, [sessionId]: { id: sessionId, cwd } },
        activeSessionId: sessionId,
      }));
    } catch (err) {
      set({ lastError: String(err) });
    }
  },
}));
```

---

## 4. Линтинг и форматирование кода (Biome)

- **Единый инструмент качества:** Biome заменяет ESLint и Prettier в проекте LocalGhost IDE.
- **Локальное автоисправление:** Перед коммитом и отправкой на ревью запускать:
  ```bash
  npx @biomejs/biome check --write ./src
  ```
- **Автоматическая сортировка импортов:** Biome автоматически сортирует импорты (`organizeImports`). Ручная сортировка или сторонние плагины не требуются.
- **Строгий режим в CI/Review:** При проверке ревьюером запуск выполняется без флага автоисправления (падение при любом нарушении):
  ```bash
  npx @biomejs/biome ci ./src
  ```
- **Конфигурация `biome.json`:** Включены рекомендуемые правила (`"recommended": true`), запрещен `any`, активированы строгие проверки TypeScript.

---

## 5. Стилизация и дизайн-система (Tailwind CSS)

- **Утилита объединения классов `cn()`:** Всегда использовать связку `clsx` + `twMerge` для безопасного слияния классов и разрешения конфликтов:
  ```typescript
  import { type ClassValue, clsx } from 'clsx';
  import { twMerge } from 'tailwind-merge';

  export function cn(...inputs: ClassValue[]): string {
    return twMerge(clsx(inputs));
  }
  ```
- **Отказ от `@apply`:** Не использовать `@apply` в кастомных CSS-файлах без крайней необходимости; предпочитать утилитарные классы непосредственно в разметке компонентов.
- **Соблюдение дизайн-системы «Bright & Balanced Dark»:**
  - Категорически запрещен чистый черный цвет (`#000000`). Использовать тонированные темные фоны (OKLCH, темно-графитовый `bg-background`).
  - Соблюдать правила матового стекла: `backdrop-blur-md`, тонкие полупрозрачные границы `border-border/40`.
  - Минимальные размеры кликабельных зон тулбаров и интерактивных кнопок: $\ge 32\text{--}40$ px.

---

## 6. Интеграция с Tauri v2 (Rust Core Engine)

- **Вызов команд ядра:** Использовать новый импорт Tauri v2:
  ```typescript
  import { invoke } from '@tauri-apps/api/core';
  ```
- **Типизация результатов команд:** Команды Rust обязаны возвращать `Result<T, String>`. На стороне фронтенда оборачивать вызовы в `try / catch` с обработкой типизированных ошибок:
  ```typescript
  try {
    const checkpoint = await invoke<CheckpointDto>('create_checkpoint', { projectId });
    return checkpoint;
  } catch (err) {
    const errorMsg = typeof err === 'string' ? err : 'Неизвестная ошибка IPC';
    logger.error('Failed to create checkpoint', { error: errorMsg, projectId });
    throw new CheckpointError(errorMsg);
  }
  ```
- **События и очистка слушателей:** Для получения событий из Rust ядра (`listen`) всегда сохранять функцию отписки и вызывать ее при размонтировании компонента (`useEffect cleanup`):
  ```typescript
  useEffect(() => {
    let unlistenFn: (() => void) | undefined;

    async function setupListener() {
      unlistenFn = await listen<TelemetryPayload>('hardware:telemetry', (event) => {
        useHardwareStore.getState().updateTelemetry(event.payload);
      });
    }

    setupListener();

    return () => {
      if (unlistenFn) unlistenFn();
    };
  }, []);
  ```

---

## 7. Тестирование и инвариант Zero Untested Code

### 7.1. Модульное тестирование (Vitest — Обязательно)
- **Принцип «Ни строчки кода без тестов»:** Любая добавленная бизнес-логика, утилита, Zustand-стор или калькулятор обязаны сопровождаться модульными тестами на Vitest (`*.test.ts`).
- **Изоляция и сброс моков:** В блоке `beforeEach` обязательно сбрасывать состояние моков (`vi.clearAllMocks()`).
- **Мокирование Tauri IPC:**
  ```typescript
  import { vi, describe, it, expect, beforeEach } from 'vitest';
  import { invoke } from '@tauri-apps/api/core';

  vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(),
  }));

  describe('Checkpoint Service', () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('должен вызывать команду create_checkpoint с правильным projectId', async () => {
      const mockDto = { id: 'chk-1', name: 'Pre-edit snapshot' };
      vi.mocked(invoke).mockResolvedValueOnce(mockDto);

      const result = await createCheckpoint('proj-123');
      expect(invoke).toHaveBeenCalledWith('create_checkpoint', { projectId: 'proj-123' });
      expect(result.id).toBe('chk-1');
    });
  });
  ```

### 7.2. Компонентное тестирование (React Testing Library)
- **Доступные селекторы:** Использовать селекторы, ориентированные на пользователя: `screen.getByRole('button', { name: /создать проект/i })`, `screen.getByText()`. Запрещено злоупотреблять `getByTestId`.
- **Реалистичные действия пользователя:** Использовать `@testing-library/user-event` с настройкой `userEvent.setup()` вместо устаревшего `fireEvent`.
- **Тестирование состояний по матрице UI States:** Для каждого интерактивного компонента обязательны тесты состояний: `idle`, `loading`, `error`, `success`.
- **Асинхронные ожидания:** Использовать `waitFor(() => expect(...).toBeInTheDocument())` при обновлении стейта после кликов.

---

## 8. Обработка ошибок и нотификации

- **Запрет тихого проглатывания ошибок:** Никогда не оставлять пустые блоки `catch {}`. Ошибка обязана быть либо залогирована, либо перевыброшена, либо отображена пользователю.
- **Структурированное логирование:** Логировать ошибки с контекстом операции:
  ```typescript
  console.error('[CheckpointService:Rollback]', {
    checkpointId,
    reason: error instanceof Error ? error.message : String(error),
    timestamp: new Date().toISOString(),
  });
  ```
- **Пользовательские нотификации:** Ошибки уровня интерфейса транслируются пользователю через библиотеку тостов `sonner` (`toast.error('Не удалось создать снимок: диск переполнен')`) или инлайн-баннеры с кнопкой повтора (Retry).
- **Секция `finally` для освобождения ресурсов:** Индикаторы прогресса и блокировки кнопок (`isSubmitting`) обязаны сбрасываться в блоке `finally`.

---

## 9. Валидация данных и схем (Zod)

- **Валидация на системных границах:** Использовать Zod для проверки параметров визардов, данных форм, структуры ответов IPC и конфигурационных файлов (`settings.json`, `learned_rules.json`).
- **Синхронизация типов:** Выводить типы TypeScript напрямую из схем Zod через `z.infer<typeof Schema>` для предотвращения расхождения типов и валидатора.
- **Безопасный парсинг:** Предпочитать метод `.safeParse()`, возвращающий дискриминантный объект `{ success: true, data }` или `{ success: false, error }`, предотвращая непредвиденный выброс исключений в UI:
  ```typescript
  const parseResult = ProjectConfigSchema.safeParse(rawConfig);
  if (!parseResult.success) {
    const errorMessages = parseResult.error.errors.map((e) => e.message).join(', ');
    toast.error(`Ошибка в файле настроек: ${errorMessages}`);
    return;
  }
  // Безопасная работа с валидированными данными
  applyConfig(parseResult.data);
  ```

---

## 10. Очистка ресурсов редактора и терминала (Resource Disposal)

LocalGhost IDE работает с тяжелыми нативными компонентами: **Monaco Editor Core** и **@xterm/xterm Canvas/WebGL**. Для предотвращения утечек памяти:
- **Monaco Editor:** При размонтировании компонентов вкладок и сплит-диффа обязательно вызывать методы уничтожения моделей и инстансов (`editor.dispose()`, `model.dispose()`).
- **Xterm Terminal:** При закрытии вкладки терминала PTY обязательно очищать WebGL-аддон и инстанс терминала:
  ```typescript
  useEffect(() => {
    const term = new Terminal({ ...options });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current!);

    return () => {
      term.dispose(); // Гарантированное освобождение дескрипторов и памяти
    };
  }, []);
  ```

---

## 11. Контрольный чеклист перед сдачей кода (Pre-Review Checklist)

Любая задача кодирования перед отправкой субагенту «Ревьюер» проверяется по чеклисту:
- [ ] Запущен `npx @biomejs/biome check --write ./src` — 0 ошибок, код отформатирован.
- [ ] Запущен `npx tsc --noEmit` — компиляция типов успешна, нет ни одного `any`.
- [ ] Написаны модульные тесты Vitest на всю новую бизнес-логику и сторы (Zero Untested Code).
- [ ] Запущен `npx vitest run` — все тесты **зеленые**.
- [ ] Нет прямых сетевых вызовов `fetch()` в глобальную сеть (строго 100% Offline-First / Air-Gapped).
- [ ] Нет конфликтующих булевых флагов состояния, используются Discriminated Unions.
- [ ] Все вызовы Tauri IPC типизированы через DTO-интерфейсы.
- [ ] Очищены слушатели событий `unlisten()` и инстансы Monaco/xterm.
