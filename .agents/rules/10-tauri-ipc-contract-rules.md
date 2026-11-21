# Регламент 10: Контракт Tauri IPC, протокол DTO и отмена асинхронных задач

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C1)  
> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Раздел:** `Rules/` — Нормативные регламенты проекта  
> **Смежные документы:**  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Спецификация Tauri v2 IPC  
> - 📜 [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) — Стандарты фронтенда TypeScript  
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) — Стандарты ядра Rust  
> - 🔄 [07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md) — Single Source of Truth для DTO  

---

## 1. Фундаментальный принцип

Слой **Tauri IPC** — это единственный авторизованный канал связи между фронтендом (React 19 / WebView2) и системным ядром (Rust Core).  
Любое расхождение типов, неконтролируемые имена полей, отсутствие механизмов отмены или зависшие промисы являются дефектами категории **BLOCKER**.

---

## 2. Единый источник истины (SSOT) и правила DTO

1. **Трансформация кейсинга (CamelCase Protocol):**
   В Rust все структуры DTO обязаны иметь аннотацию `#[serde(rename_all = "camelCase")]`, что обеспечивает естественный вид свойств на стороне TypeScript:

```rust
// Rust Core: src-tauri/src/dto/checkpoint.rs
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointDto {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub created_at: String,
    pub files_count: u32,
    pub is_auto: bool,
}
```

```typescript
// Frontend: src/types/dto/checkpoint.ts
export interface CheckpointDto {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly createdAt: string;
  readonly filesCount: number;
  readonly isAuto: boolean;
}
```

2. **Запрет нетипизированного JSON (`serde_json::Value` / `Record<string, any>`):**
   Каждая команда IPC обязана принимать строго типизированную структуру аргументов и возвращать типизированный результат `Result<T, AppErrorDto>`.

---

## 3. Разделение типов коммуникации: Commands vs Channels

```text
┌────────────────────────────────────────────────────────────────────────┐
│                        ТАВРИ IPC АРХИТЕКТУРА                           │
├───────────────────────────────────┬────────────────────────────────────┤
│ Tauri Commands (invoke)           │ Tauri Channels & Events (Streaming)│
├───────────────────────────────────┼────────────────────────────────────┤
│ • Быстрые запросы (< 100 мс)      │ • Вывод PTY-терминала              │
│ • Чтение/запись настроек          │ • Аппаратный мониторинг раз в 1 с  │
│ • Создание чекпоинта              │ • Потоковый инференс токенов (SSE) │
│ • Запрос дерева файлов            │ • Прогресс скачивания весов модели │
└───────────────────────────────────┴────────────────────────────────────┘
```

1. **Короткие операции (`invoke`):**
   Используются для транзакционных операций с детерминированным временем ответа.
2. **Высокочастотные стримы (`Channel`):**
   Для передачи данных PTY, SSE токенов и аппаратной телеметрии используются `tauri::ipc::Channel<T>` (Tauri v2) или событийно-ориентированная модель `app_handle.emit()`, чтобы исключить накладные расходы на постоянный поллинг.

---

## 4. Протокол отмены задач (Cancellation Protocol)

Любая долгая асинхронная операция (генерация кода локальной нейросетью, AST-индексация проекта, скачивание GGUF-модели, поиск Nucleo по 50 000+ файлам) обязана поддерживать немедленную отмену по инициативе пользователя:

```rust
// Rust Core: Регистрация токена отмены
use tokio_util::sync::CancellationToken;
use std::collections::HashMap;
use std::sync::Arc;
use parking_lot::Mutex;

pub struct TaskManager {
    tokens: Arc<Mutex<HashMap<String, CancellationToken>>>,
}

#[tauri::command]
pub async fn cancel_task(task_id: String, state: tauri::State<'_, AppState>) -> Result<(), String> {
    if let Some(token) = state.task_manager.tokens.lock().remove(&task_id) {
        token.cancel();
    }
    Ok(())
}
```

Фронтенд при размонтировании экрана или нажатии `Esc` / «Стоп» обязан немедленно отправить команду `cancel_task(taskId)`.

---

## 5. Защита файловой системы и валидация путей (Path Traversal Guard)

1. **Канонизация путей:**
   Каждая команда Rust, принимающая относительный или пользовательский путь к файлу, обязана выполнять канонизацию:
   ```rust
   let safe_path = dunce::canonicalize(&target_path)
       .map_err(|_| "Недопустимый путь к файлу")?;
   ```
2. **Проверка границ рабочего пространства (Sandbox Guard):**
   Команда обязана проверять, что целевой путь лежит строго внутри открытой папки проекта (`project_root`), предотвращая чтение или перезапись системных файлов Windows (`C:\Windows`, `System32`):
   ```rust
   if !safe_path.starts_with(&project_root) {
       return Err("Попытка доступа за пределы рабочей директории (Path Traversal)".into());
   }
   ```

---

## 6. Чеклист соответствия IPC-контракту

- [ ] Все структуры DTO в Rust имеют `#[serde(rename_all = "camelCase")]`.
- [ ] TypeScript интерфейсы соответствуют типам Rust с модификатором `readonly`.
- [ ] Для всех операций дольше 500 мс поддержан `CancellationToken`.
- [ ] Ошибки передаются через типизированный `Result<T, AppErrorDto>`.
- [ ] Все входящие пути к файлам валидируются на Path Traversal.
- [ ] На фронтенде слушатели `listen()` очищаются в хуке размонтирования `unlisten()`.