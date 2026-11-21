---
name: hardware-budget-sidecar
description: >-
  Активирует Регламент-02: Аппаратный бюджет и Sidecar Lifecycle для LocalGhost IDE.
  Используй ВСЕГДА, когда работа касается запуска llama-server, параметров инференса, VRAM-бюджета,
  CPU-флагов (AVX2/AVX-512), Win32 JobObject, мониторинга sysinfo или горячей замены модели.
  Команда вызова: /hardware или /hw-budget.
---

# Навык: Аппаратный бюджет и Sidecar Lifecycle

> **Правило-источник:** [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)  
> **Команда вызова:** `/hardware`, `/hw-budget`  
> **Проект:** LocalGhost IDE — Tauri v2 + Rust + llama-server (Vulkan AMD RX 580)

---

## Когда активировать

- Реализация или изменение запуска/остановки `llama-server.exe`
- Настройка параметров инференса: `-ngl`, `--threads`, `--ctx-size`, `--cache-type-k/v`
- Конфигурация Win32 `JobObject` для управления дочерними процессами
- Работа с крейтами `sysinfo`, `windows-sys`, `portable-pty`
- Реализация Hardware Auto-Tuner (экран SCR-05)
- Горячая замена (Hot-Swap) GGUF модели
- Написание тестов производительности или ресурсопотребления

---

## Пошаговый протокол для агента

### Шаг 1. Верификация VRAM-бюджета

```
РАСЧЕТ VRAM (Лимит: 7 500 МБ, буфер: >= 692 МБ)

VRAM_DWM       = ~450 МБ   (резерв DWM Windows + дисплейный буфер)
VRAM_WEIGHTS   = выбрать:
                 Qwen2.5-7B  Q4_K_M = ~4 400 МБ
                 Qwen2.5-7B  Q5_K_M = ~5 150 МБ  <-- целевая
                 Qwen2.5-14B Q4_K_M = ~8 400 МБ  <-- требует CPU-offload
VRAM_KV_CACHE  = ~1 400 МБ  (16k ctx, q8_0, flash-attn)
VRAM_COMPUTE   = ~500 МБ   (Vulkan Compute буферы)

ИТОГО <= 7 500 МБ, буфер >= 692 МБ

Если превышение --> снизить ctx_size или переключиться на Q4_K_M
```

### Шаг 2. Эталонная команда запуска

```bash
llama-server.exe \
  --model ".localghost/models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf" \
  --n-gpu-layers 99 \
  --threads 10 \
  --ctx-size 16384 \
  --flash-attn \
  --cache-type-k q8_0 \
  --cache-type-v q8_0 \
  --host 127.0.0.1 \
  --port <RANDOM_PORT> \
  --api-key <SESSION_TOKEN>
```

### Шаг 3. Запрет AVX-512 в Cargo config

```toml
# .cargo/config.toml
[build]
rustflags = ["-C", "target-feature=+avx2,+fma"]

# ЗАПРЕЩЕНО:
# rustflags = ["-C", "target-feature=+avx512f"]  <- BLOCKER на Xeon E5-2630v4
```

### Шаг 4. Win32 JobObject (псевдокод Rust)

```rust
use windows_sys::Win32::System::JobObjects::*;

let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
// Флаг: убивать дочерние процессы при закрытии IDE
let limit = JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    BasicLimitInformation: JOBOBJECT_BASIC_LIMIT_INFORMATION {
        LimitFlags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        ..Default::default()
    },
    ..Default::default()
};
unsafe { SetInformationJobObject(job, JobObjectExtendedLimitInformation, ...) };
unsafe { AssignProcessToJobObject(job, child_handle) };
```

### Шаг 5. Health-check перед переключением UI в Ready

```rust
let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
loop {
    if tokio::time::Instant::now() > deadline {
        return Err(AppError::SidecarTimeout);
    }
    if let Ok(r) = client.get(format!("http://127.0.0.1:{port}/health")).send().await {
        if r.status().is_success() { break; }
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
}
// Только теперь: emit("model-ready", ...)
```

### Шаг 6. Checklist перед DONE

- [ ] Суммарный VRAM-бюджет <= 7 500 МБ, буфер >= 692 МБ
- [ ] Флаг `-ngl 99` установлен для 7B модели
- [ ] `--host 127.0.0.1` (не `0.0.0.0`)
- [ ] AVX-512 отсутствует в флагах компиляции
- [ ] Процесс добавлен в Win32 `JobObject`
- [ ] `llama-server.exe` не присутствует в Task Manager после закрытия IDE
- [ ] Health-check пройден перед emit события `model-ready`
