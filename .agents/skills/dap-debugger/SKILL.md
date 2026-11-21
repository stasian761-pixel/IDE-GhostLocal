---
name: dap-debugger
description: >-
  Протокол Debug Adapter Protocol (DAP), управление сессиями отладки, инспекция Ghost Values и анализ крашей в LocalGhost IDE.
  Используй ВСЕГДА при реализации экрана отладчика (SCR-10, FEAT-SCR10-019..021, TASK-031..033),
  маршалинге JSON-RPC DAP через stdio, установке брейкпоинтов, извлечении стека вызовов и фреймов,
  подсветке значений переменных Ghost Values в Monaco Editor и AI-диагностике аварийных остановов.
  Команды вызова: /dap, /debugger.
---

# Навык: Супервизор отладки & Debug Adapter Protocol (`dap-debugger`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Связанные регламенты:**  
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md) (Win32 JobObject)  
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md) (Dedicated Thread I/O)  
> - 🎨 [11-monaco-xterm-lifecycle-rules.md](file:///k:/New%20project%20IDE/Rules/11-monaco-xterm-lifecycle-rules.md) (Ghost Values)  
> **Команды вызова:** `/dap`, `/debugger`  
> **Спецификация:** DAP Protocol 1.65+ / JSON-RPC 2.0 over Stdio

---

## 1. Назначение и контекст применения

Навык **`dap-debugger`** обеспечивает интеграцию нативного отладочного движка Rust с внешними адаптерами DAP (CodeLLDB для Rust/C++, debugpy для Python, vscode-js-debug для Node.js) без использования тяжелых внешних сред. Гарантирует надежное управление точками останова (Breakpoints), извлечение скоупов переменных для показа призрачных значений (*Ghost Values*) непосредственно в редакторе Monaco и локальный анализ причин краша с помощью встроенной нейросети Qwen2.5-Coder.

---

## 2. Пошаговый протокол реализации

### Шаг 1. Запуск процесса DAP-адаптера под защитой JobObject
Процесс адаптера отладчика порождается через `std::process::Command` со стандартными дескрипторами `Stdio::piped()` и немедленно привязывается к системному `JobSupervisor`:

```rust
let mut child = Command::new(adapter_path)
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| format!("Не удалось запустить DAP адаптер: {}", e))?;

job_supervisor.assign_process(child.as_raw_handle())?;
```

### Шаг 2. Парсинг заголовков и пакетов Content-Length
DAP использует протокол передачи поверх stdio, аналогичный HTTP/LSP:
`Content-Length: <len>\r\n\r\n{"seq":1,"type":"request",...}`

```rust
pub async fn send_dap_request<T: Serialize>(
    writer: &mut tokio::process::ChildStdin,
    seq: u64,
    command: &str,
    args: T,
) -> Result<(), String> {
    let payload = json!({
        "seq": seq,
        "type": "request",
        "command": command,
        "arguments": args,
    });

    let json_bytes = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
    let header = format!("Content-Length: {}\r\n\r\n", json_bytes.len());

    writer.write_all(header.as_bytes()).await.map_err(|e| e.to_string())?;
    writer.write_all(&json_bytes).await.map_err(|e| e.to_string())?;
    writer.flush().await.map_err(|e| e.to_string())?;

    Ok(())
}
```

### Шаг 3. Извлечение Scope Ghost Values для Monaco Editor
При наступлении события `stopped` (остановка на брейкпоинте):
1. Ядро запрашивает `stackTrace` $\rightarrow$ `scopes` $\rightarrow$ `variables`.
2. Значения локальных переменных фильтруются и отправляются через Tauri IPC событием `debug:ghost-values`.
3. Фронтенд накладывает инлайн-декорации Monaco (`deltaDecorations`) тусклым шрифтом цвета OKLCH прямо в конце строк, где объявлены переменные: `let total = 42;  // total: 42`.

### Шаг 4. AI-анализ краша (Crash REPL Analyzer)
Если отладчик фиксирует необработанное исключение (`exception` event):
- Стек фреймов, имя ошибки и локальный контекст функции передаются в локальную модель Qwen2.5-Coder.
- В нижней панели отладки отображается блок объяснения ошибки и кнопка: *«Применить исправление субагентом Кодер»*.

---

## 3. Чеклист проверки перед закрытием задачи

- [ ] Адаптер DAP гарантированно завершается при закрытии IDE (Win32 JobObject).
- [ ] Отработаны сценарии `continue`, `stepIn`, `stepOver`, `stepOut`, `pause`.
- [ ] Точки останова корректно верифицируются и подсвечиваются (`verified: true`).
- [ ] Ghost Values отображаются за время $<50$ мс после остановки программы.
- [ ] Память процесса WebView2 не разрастается при пошаговой отладке в циклах.
