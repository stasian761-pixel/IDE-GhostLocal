---
name: win32-sidecar-supervisor
description: >-
  Управление дочерними процессами Windows, Win32 JobObject и супервизия llama-server Vulkan в LocalGhost IDE.
  Используй ВСЕГДА при реализации или отладке запуска/остановки процессов (llama-server, PTY, LSP, DAP),
  настройке флагов JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, мониторинге VRAM/RAM через sysinfo,
  генерации сессионного токена 127.0.0.1, атомарном откате MoveFileExW и защите от процессов-зомби.
  Команды вызова: /sidecar, /win32-job.
---

# Навык: Win32 Job Supervisor & Native Process Lifecycle (`win32-sidecar-supervisor`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Связанные регламенты:**  
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)  
> - ⚙️ [09-rust-core-systems-rules.md](file:///k:/New%20project%20IDE/Rules/09-rust-core-systems-rules.md)  
> - 🛡️ [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md)  
> **Команды вызова:** `/sidecar`, `/win32-job`  
> **Целевое железо:** AMD Radeon RX 580 (8GB VRAM) + Intel Xeon E5-2630 v4 (AVX2)

---

## 1. Назначение и контекст применения

Навык **`win32-sidecar-supervisor`** обеспечивает отказоустойчивое управление жизненным циклом внешних процессов операционной системы Windows в системном ядре Tauri v2 (Rust Core). Он гарантирует предотвращение зависания процессов-зомби в Диспетчере задач, соблюдение бюджета видеопамяти AMD RX 580 ($\le 7500$ МБ) и безопасную сетевую петлю `127.0.0.1`.

### Когда активировать:
- Реализация или правка сервиса запуска `llama-server.exe` (Vulkan Build).
- Интеграция с Win32 `JobObject` через крейт `windows-sys`.
- Управление процессами PTY-терминалов (`portable-pty`), серверов LSP и DAP.
- Реализация атомарной замены файлов при откате чекпоинтов через `MoveFileExW`.
- Мониторинг VRAM/RAM через `sysinfo` раз в 1 секунду.

---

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
            let res = AssignProcessToJobObject(self.job_handle, process_handle);
            if res == 0 {
                return Err("Не удалось привязать процесс к JobObject".into());
            }
            Ok(())
        }
    }
}

impl Drop for JobSupervisor {
    fn drop(&mut self) {
        if !self.job_handle.is_null() && self.job_handle != INVALID_HANDLE_VALUE {
            unsafe { CloseHandle(self.job_handle) };
        }
    }
}
```

### Шаг 2. Запуск llama-server.exe на петлевом сокете
Формирование безопасной команды запуска:
- Привязка strictly к `127.0.0.1`.
- Случайный порт и генерация 32-байтного шестнадцатеричного токена авторизации.
- Оффлоад всех слоев на GPU RX 580 (`-ngl 99`, `--flash-attn`, `--cache-type-k/v q8_0`).

```rust
let token = hex::encode(rand::random::<[u8; 16]>());
let mut cmd = std::process::Command::new(sidecar_path);
cmd.args(&[
    "--model", model_path.to_str().unwrap(),
    "--n-gpu-layers", "99",
    "--threads", "10",
    "--ctx-size", "16384",
    "--flash-attn",
    "--cache-type-k", "q8_0",
    "--cache-type-v", "q8_0",
    "--host", "127.0.0.1",
    "--port", &port.to_string(),
    "--api-key", &token,
]);
```

### Шаг 3. Атомарный откат файлов через MoveFileExW
Гарантия неразрывности файловых транзакций без повреждения исходников:

```rust
use windows_sys::Win32::Storage::FileSystem::{
    MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
};

pub fn atomic_replace_file(src: &Path, dst: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    let src_w: Vec<u16> = src.as_os_str().encode_wide().chain(Some(0)).collect();
    let dst_w: Vec<u16> = dst.as_os_str().encode_wide().chain(Some(0)).collect();

    let flags = MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH;
    let success = unsafe { MoveFileExW(src_w.as_ptr(), dst_w.as_ptr(), flags) };

    if success == 0 {
        Err(format!("Сбой MoveFileExW: код ошибки {}", std::io::Error::last_os_error()))
    } else {
        Ok(())
    }
}
```

---

## 3. Чеклист проверки перед закрытием задачи

- [ ] Все дочерние процессы привязаны к `JobSupervisor` с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
- [ ] Закрытие IDE приводит к немедленному исчезновению `llama-server.exe` из Диспетчера задач Windows.
- [ ] Опрос VRAM через `sysinfo` не вызывает утечки дескрипторов.
- [ ] Замена файлов производится через `MoveFileExW` с `MOVEFILE_WRITE_THROUGH`.
- [ ] Ни один процесс не слушает сокет `0.0.0.0`.
