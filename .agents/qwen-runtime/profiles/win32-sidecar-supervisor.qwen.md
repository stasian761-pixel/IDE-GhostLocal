# SKILL: win32-sidecar-supervisor
TRIGGER: >-

## INSTRUCTIONS
# Навык: Win32 Job Supervisor & Native Process Lifecycle (`win32-sidecar-supervisor`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE
> **Связанные регламенты:**
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md)
> - 🛡️ [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md)
> **Команды вызова:** `/sidecar`, `/win32-job`
> **Целевое железо:** AMD Radeon RX 580 (8GB VRAM) + Intel Xeon E5-2630 v4 (AVX2)

## 1. Назначение и контекст применения

Навык **`win32-sidecar-supervisor`** обеспечивает отказоустойчивое управление жизненным циклом внешних процессов операционной системы Windows в системном ядре Tauri v2 (Rust Core). Он гарантирует предотвращение зависания процессов-зомби в Диспетчере задач, соблюдение бюджета видеопамяти AMD RX 580 ($\le 7500$ МБ) и безопасную сетевую петлю `127.0.0.1`.

### Когда активировать:
- Реализация или правка сервиса запуска `llama-server.exe` (Vulkan Build).
- Интеграция с Win32 `JobObject` через крейт `windows-sys`.
- Управление процессами PTY-терминалов (`portable-pty`), серверов LSP и DAP.
- Реализация атомарной замены файлов при откате чекпоинтов через `MoveFileExW`.
- Мониторинг VRAM/RAM через `sysinfo` раз в 1 секунду.

## 2. Пошаговый протокол реализации

### Шаг 1. Инициализация Win32 JobObject с гарантированным авто-уничтожением
Все дочерние процессы связываются с объектом задания ядра Windows:

```rust
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::JobObjects::*;

pub struct JobSupervisor {
    job_handle: HANDLE,
}

impl JobSupervisor {
    pub fn new() -> Result<Self, String> {
        unsafe {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if job.is_null() || job == INVALID_HANDLE_VALUE {
                return Err("Не удалось создать Win32 JobObject".into());
            }

            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

            let res = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );

            if res == 0 {
                CloseHandle(job);
                return Err("Сбой настройки JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE".into());
            }

            Ok(Self { job_handle: job })
        }
    }

    pub fn assign_process(&self, process_handle: HANDLE) -> Result<(), String> {
        unsafe {

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
