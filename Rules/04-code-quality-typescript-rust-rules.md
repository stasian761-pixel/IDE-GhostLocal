# Регламент 04: Стандарты кода — TypeScript (Frontend) и Rust (Core Engine)

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1)  
> **Проект:** LocalGhost IDE  
> **Смежные документы:**  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Инструменты контроля качества (секция 3.4)  
> - 📜 [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов Кодер → Ревьюер

---

## 1. Инструменты QA и пайплайн запуска

| Уровень | Инструмент | Зона ответственности | Команда |
| :--- | :--- | :--- | :--- |
| **Frontend Линтер** | **Biome ^1.9.0** | TypeScript + React: форматирование, запрет `any`, импорты | `npx @biomejs/biome check --write ./src` |
| **Frontend Тесты** | **Vitest ^3.0.0** | Модульные тесты TS: Zustand-сторы, парсеры, утилиты | `npx vitest run` |
| **Компонентные тесты** | **React Testing Library ^16** + **JSDOM ^25** | Экраны по матрице UI States | `npx vitest run --reporter=verbose` |
| **Rust Линтер** | **Cargo Clippy** | Статический анализ Rust | `cargo clippy --all-targets -- -D warnings` |
| **Rust Форматтер** | **rustfmt** | Единый стиль Rust-кода | `cargo fmt --all` |
| **Rust Тесты** | **cargo test** | Юнит и интеграционные тесты ядра | `cargo test --all` |
| **E2E Десктоп** | **tauri-driver + WebdriverIO** | Сквозные тесты реального окна WebView2 | `cargo tauri-driver & npx wdio run wdio.conf.ts` |

> [!WARNING]
> **Maestro и Playwright категорически запрещены.** Maestro — мобильный тестировщик (Android/iOS), Playwright — браузерный. Ни один не поддерживает нативные Tauri-окна Windows с WebView2. Для E2E десктопного UI используется исключительно `tauri-driver`.

---

## 2. Стандарты TypeScript (Frontend)

### 2.1. Базовая типизация
- **Обязателен `strict: true`** в `tsconfig.json` (`strictNullChecks`, `noImplicitAny`).
- **Полный запрет типа `any`.** При неизвестных данных — `unknown` с сужением через Type Guards или `zod`.
- `const` по умолчанию; `let` — только при переприсваивании; `var` **запрещен**.

### 2.2. Дискриминантные объединения (UI State Machine)
Все состояния экранов и операций — исключительно через Discriminated Unions:

```typescript
// ПРАВИЛЬНО
type AgentState =
  | { status: 'idle' }
  | { status: 'streaming'; tokens: string; cancelFn: () => void }
  | { status: 'success'; content: string; processingMs: number }
  | { status: 'error'; message: string; retryable: boolean }
  | { status: 'cancelled' };

// ЗАПРЕЩЕНО: конфликтующие булевы флаги
type AgentStateBad = {
  isLoading: boolean;
  isError: boolean;
  isDone: boolean;
};
```

### 2.3. Чистые функции и типы возврата
- Функции бизнес-логики — **не более 30 строк**.
- Экспортируемые функции, Zustand-селекторы и DAL-методы — **явные типы возвращаемых значений**.

### 2.4. Запрет несовместимых паттернов
- **Запрещен `fetch()`, `XMLHttpRequest`, `WebSocket`** к внешним URL (нарушение Air-Gapped).
- **Запрещен `axios`** в renderer-процессе (Tauri IPC — единственный канал к Rust).
- **Запрещен `localStorage` / `sessionStorage`** для данных IDE (только SQLite через Tauri IPC).

---

## 3. Стандарты Rust (Core Engine)

### 3.1. Обработка ошибок
**Запрещены `.unwrap()` и `.expect()` в рабочем потоке.** Только `?`-оператор или `match`:

```rust
// ПРАВИЛЬНО
#[tauri::command]
async fn create_checkpoint(
    project_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Checkpoint, String> {
    checkpoint_service::create(&state.db, &project_id)
        .await
        .map_err(|e| e.to_string())
}

// ЗАПРЕЩЕНО
fn read_config() -> Config {
    std::fs::read_to_string("config.json").unwrap() // паника!
}
```

### 3.2. Параллелизм и безопасность
- Мутабельное глобальное состояние — через `Arc<Mutex<T>>` или `Arc<RwLock<T>>`.
- Асинхронные задачи — через `tokio::spawn` без блокировки Tauri event loop.
- Блоки `unsafe` требуют документированного обоснования и code review.

### 3.3. Тестирование Rust-ядра
- Файловые тесты (атомарный откат `MoveFileExW`, zstd-снапшоты) — крейт `tempfile`.
- 100% покрытие ветвей для: парсера GGUF v3, сканера секретов, SHA-256 верификатора.

---

## 4. Обязательный пайплайн перед коммитом

```bash
# 1. Форматирование и линтинг фронтенда
npx @biomejs/biome check --write ./src

# 2. Модульные тесты TypeScript
npx vitest run

# 3. Проверка типов без компиляции
npx tsc --noEmit

# 4. Статический анализ Rust (ошибки = провал)
cargo clippy --all-targets -- -D warnings

# 5. Форматирование Rust
cargo fmt --all --check

# 6. Тесты Rust-ядра
cargo test --all
```

---

## 5. Критерии приемки

- [ ] `npx @biomejs/biome check ./src` — код **0** (нет `any`).
- [ ] `cargo clippy -- -D warnings` — код **0**.
- [ ] `npx vitest run` — все тесты **зеленые**.
- [ ] `cargo test --all` — все тесты **зеленые**.
- [ ] Нет `.unwrap()` вне `#[cfg(test)]`.
- [ ] Нет `fetch()` / `XMLHttpRequest` к внешним URL.
