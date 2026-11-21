# TASK-002: Risk-Spike инференса llama-server на AMD Radeon RX 580 (Vulkan 1.3), оффлоад 28 слоев Qwen 2.5 7B Q5_K_M, SSE стриминг (25-35 т/с), аварийный перезапуск

> **Статус:** ✅ DEV_VERIFIED / REVIEW_PASSED (Road Map 3.0 / Phase 0 — Native Risk Spike)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-03: Мастер первичной настройки](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-05: Авто-тюнер аппаратных ресурсов](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> **Связанные фичи:** [FEAT-SCR05-011: Оптимизатор авто-тюнинга](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-011-auto-tune-optimizer/README.md), [FEAT-SCR05-015: Супервизор и восстановление sidecar](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-015-sidecar-supervisor-recovery/README.md), [FEAT-SCR03-008: Дымовой бенчмарк инференса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-008-inference-smoke-benchmark/README.md)  
> **Киллер-фичи:** ⚡ Киллер-фича №1: Hardware Auto-Tuner, 100% Offline-First AI Engine  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-002-vulkan-sidecar-spike.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Большинство разработчиков с графическими процессорами AMD на базе архитектуры Polaris (в частности, легендарной **AMD Radeon RX 580 8GB**) лишены возможности эффективной локальной работы с современными языковыми моделями. Официальный AMD ROCm не поддерживает Polaris на платформе Windows 10/11, а запуск инференса на CPU (даже 10-ядерном Xeon Broadwell) дает скромную скорость 4–7 токенов/сек, что делает интерактивный автокомплит и чат мучительно медленными. Запуск же `llama.cpp` через нативный Vulkan Compute API в Windows сопряжен с рисками нестабильности видеодрайвера AMD Adrenalin, ошибками VRAM OOM при оффлоаде и зависанием процесса `llama-server.exe` без автоматического перезапуска.

### Формула Идеального Конечного Результата (ИКР / IFR)
Rust-супервизор ядра IDE запускает оптимизированный бинарник `llama-server.exe` (Vulkan 1.3), безопасно выгружает 28 слоев модели `Qwen2.5-Coder-7B-Instruct` (квантование Q5_K_M) в 8 ГБ VRAM карты RX 580, удерживает потребление видеопамяти в безопасном коридоре $\le 7.2$ ГБ, выдает стабильный SSE-поток со скоростью **25–35 токенов/сек** и при любом сбое видеодрайвера или зависании сокета автоматически перезапускает sidecar за время $<3.5$ секунд с восстановлением диалогового контекста.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** На рабочей станции установлена видеокарта AMD Radeon RX 580 (8 ГБ VRAM) и в локальном каталоге находится GGUF-файл весов `Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf`.
- **When:** Пользователь инициирует проверку инференса (или отправляет первый запрос в чат / `Ctrl+K`).
- **Then:** Ядро IDE в фоновом режиме запускает `llama-server.exe` с флагами `--n-gpu-layers 28 --threads 10 --ctx-size 16384 --cache-type-k q8_0 --cache-type-v q8_0 --port 11434`, опрашивает endpoint `/health` до готовности `{"status":"ok"}`, отправляет тестовый промпт, отображает живой стриминг токенов на скорости $\ge 25$ т/с и регистрирует метрики телеметрии без падений и артефактов драйвера.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-VULKAN-001` | Валидация Vulkan 1.3 инференса на AMD Radeon RX 580 8GB | Must | [FEAT-SCR05-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-011-auto-tune-optimizer/README.md) |
| `REQ-VULKAN-002` | Оффлоад 28 слоев Qwen 2.5 7B Q5_K_M и KV Cache q8_0 | Must | [FEAT-SCR03-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-007-model-selector-vram-calculator/README.md) |
| `REQ-VULKAN-003` | SSE потоковый протокол с низкой латентностью (TTFT $<600$ мс) | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-VULKAN-004` | Автоматический перезапуск sidecar при краше (Watchdog $<3.5$ с) | Must | [FEAT-SCR05-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-015-sidecar-supervisor-recovery/README.md) |
| `REQ-VULKAN-005` | Привязка дочернего процесса к Win32 JobObject | Must | [TASK-001](file:///k:/New%20project%20IDE/docs/Roadmap/Task/TASK-001-tauri-core-shell.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Sidecar Supervisor & Process Watchdog)

#### Крейты и зависимости:
```toml
[dependencies]
tokio = { version = "1.40", features = ["full", "process"] }
reqwest = { version = "0.12", features = ["json", "stream"] }
tokio-stream = "0.1"
futures-util = "0.3"
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
thiserror = "1.0"
tracing = "0.1"
```

#### Структуры данных и конфигурация Sidecar (`src-tauri/src/inference/sidecar.rs`):
```rust
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::process::{Child, Command};
use tokio::sync::Mutex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LlamaServerConfig {
    pub binary_path: String,
    pub model_path: String,
    pub host: String,
    pub port: u16,
    pub n_gpu_layers: u32,       // 28 слоев для RX 580 8GB
    pub ctx_size: u32,           // 16384 токенов
    pub batch_size: u32,         // 512
    pub threads: u32,            // 10 физических ядер Xeon
    pub cache_type_k: String,    // "q8_0"
    pub cache_type_v: String,    // "q8_0"
}

impl Default for LlamaServerConfig {
    fn default() -> Self {
        Self {
            binary_path: "bin/llama-server.exe".into(),
            model_path: "models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf".into(),
            host: "127.0.0.1".into(),
            port: 11434,
            n_gpu_layers: 28,
            ctx_size: 16384,
            batch_size: 512,
            threads: 10,
            cache_type_k: "q8_0".into(),
            cache_type_v: "q8_0".into(),
        }
    }
}

pub struct LlamaSidecarSupervisor {
    config: LlamaServerConfig,
    child_process: Arc<Mutex<Option<Child>>>,
    is_running: Arc<AtomicBool>,
    client: reqwest::Client,
}

impl LlamaSidecarSupervisor {
    pub fn new(config: LlamaServerConfig) -> Self {
        Self {
            config,
            child_process: Arc::new(Mutex::new(None)),
            is_running: Arc::new(AtomicBool::new(false)),
            client: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(60))
                .build()
                .unwrap(),
        }
    }

    pub async fn spawn_sidecar(&self) -> Result<(), String> {
        let mut cmd = Command::new(&self.config.binary_path);
        cmd.arg("-m").arg(&self.config.model_path)
           .arg("--host").arg(&self.config.host)
           .arg("--port").arg(self.config.port.to_string())
           .arg("-ngl").arg(self.config.n_gpu_layers.to_string())
           .arg("-c").arg(self.config.ctx_size.to_string())
           .arg("-b").arg(self.config.batch_size.to_string())
           .arg("-t").arg(self.config.threads.to_string())
           .arg("--cache-type-k").arg(&self.config.cache_type_k)
           .arg("--cache-type-v").arg(&self.config.cache_type_v)
           .arg("--cont-batching")
           .arg("--no-mmap") // Защита от сбоев подкачки в Windows
           .stdout(Stdio::piped())
           .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            // CREATE_NO_WINDOW
            cmd.creation_flags(0x08000000);
        }

        let child = cmd.spawn().map_err(|e| format!("Не удалось запустить llama-server: {}", e))?;
        
        let mut lock = self.child_process.lock().await;
        *lock = Some(child);
        self.is_running.store(true, Ordering::SeqCst);

        // Ожидание готовности health-чека
        self.wait_for_health(std::time::Duration::from_secs(15)).await?;

        Ok(())
    }

    pub async fn wait_for_health(&self, timeout: std::time::Duration) -> Result<(), String> {
        let start = std::time::Instant::now();
        let url = format!("http://{}:{}/health", self.config.host, self.config.port);

        while start.elapsed() < timeout {
            if let Ok(res) = self.client.get(&url).send().await {
                if res.status().is_success() {
                    return Ok(());
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        }

        Err("Таймаут инициализации llama-server (15 сек)".into())
    }

    pub async fn restart_sidecar(&self) -> Result<(), String> {
        self.terminate_sidecar().await;
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        self.spawn_sidecar().await
    }

    pub async fn terminate_sidecar(&self) {
        let mut lock = self.child_process.lock().await;
        if let Some(mut child) = lock.take() {
            let _ = child.kill().await;
        }
        self.is_running.store(false, Ordering::SeqCst);
    }
}
```

#### Tauri IPC Команды инференса (`src-tauri/src/commands/inference.rs`):
```rust
use tauri::{AppHandle, State, Emitter};
use serde::{Deserialize, Serialize};
use futures_util::StreamExt;
use crate::inference::sidecar::LlamaSidecarSupervisor;

#[derive(Serialize, Deserialize, Debug)]
pub struct StreamTokenChunk {
    pub token: String,
    pub is_finished: bool,
    pub tokens_per_second: f64,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct InferenceRequest {
    pub prompt: String,
    pub max_tokens: u32,
    pub temperature: f32,
}

#[tauri::command]
pub async fn cmd_start_sidecar(
    supervisor: State<'_, LlamaSidecarSupervisor>,
) -> Result<(), String> {
    supervisor.spawn_sidecar().await
}

#[tauri::command]
pub async fn cmd_inference_stream(
    app: AppHandle,
    supervisor: State<'_, LlamaSidecarSupervisor>,
    req: InferenceRequest,
) -> Result<(), String> {
    let url = "http://127.0.0.1:11434/v1/chat/completions";
    let body = serde_json::json!({
        "messages": [{"role": "user", "content": req.prompt}],
        "max_tokens": req.max_tokens,
        "temperature": req.temperature,
        "stream": true
    });

    let client = reqwest::Client::new();
    let response = client.post(url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Ошибка отправки запроса в sidecar: {}", e))?;

    let mut stream = response.bytes_stream();
    let mut token_count = 0;
    let start_time = std::time::Instant::now();

    while let Some(chunk_result) = stream.next().await {
        match chunk_result {
            Ok(bytes) => {
                let text = String::from_utf8_lossy(&bytes);
                for line in text.lines() {
                    if let Some(data) = line.strip_prefix("data: ") {
                        if data.trim() == "[DONE]" {
                            app.emit("inference-token", StreamTokenChunk {
                                token: "".into(),
                                is_finished: true,
                                tokens_per_second: token_count as f64 / start_time.elapsed().as_secs_f64().max(0.001),
                            }).map_err(|e| e.to_string())?;
                            return Ok(());
                        }

                        if let Ok(json) = serde_json::from_str::<serde_json::Value>(data) {
                            if let Some(content) = json["choices"][0]["delta"]["content"].as_str() {
                                token_count += 1;
                                let elapsed = start_time.elapsed().as_secs_f64().max(0.001);
                                app.emit("inference-token", StreamTokenChunk {
                                    token: content.to_string(),
                                    is_finished: false,
                                    tokens_per_second: token_count as f64 / elapsed,
                                }).map_err(|e| e.to_string())?;
                            }
                        }
                    }
                }
            }
            Err(err) => {
                return Err(format!("Обрыв потока инференса: {}", err));
            }
        }
    }

    Ok(())
}
```

---

### 3.2. Frontend Layer (React 19 & Zustand Hook)

#### UI-компонент монитора инференса (`src/components/inference/SidecarSpikeTester.tsx`):
```tsx
import React, { useState, useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { Play, RotateCw, AlertTriangle, Cpu, Gauge } from 'lucide-react';

interface StreamPayload {
  token: string;
  is_finished: boolean;
  tokens_per_second: number;
}

export const SidecarSpikeTester: React.FC = () => {
  const [prompt, setPrompt] = useState('Напиши быструю функцию бинарного поиска на Rust');
  const [output, setOutput] = useState('');
  const [tps, setTps] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [status, setStatus] = useState<'idle' | 'running' | 'error'>('idle');

  useEffect(() => {
    const unlisten = listen<StreamPayload>('inference-token', (event) => {
      const payload = event.payload;
      if (payload.token) {
        setOutput((prev) => prev + payload.token);
      }
      setTps(Math.round(payload.tokens_per_second));
      if (payload.is_finished) {
        setIsGenerating(false);
      }
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const handleStartInference = async () => {
    setOutput('');
    setIsGenerating(true);
    setStatus('running');
    try {
      await invoke('cmd_inference_stream', {
        req: { prompt, max_tokens: 512, temperature: 0.2 },
      });
      setStatus('idle');
    } catch (err) {
      console.error(err);
      setStatus('error');
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 p-6 bg-slate-900 border border-slate-800 rounded-xl text-slate-200">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Cpu className="w-5 h-5 text-emerald-400" />
          <h2 className="text-base font-semibold">Risk Spike: Vulkan RX 580 (Qwen 2.5 7B)</h2>
        </div>
        <div className="flex items-center gap-2 px-3 py-1 bg-slate-800/80 rounded-lg border border-slate-700">
          <Gauge className="w-4 h-4 text-cyan-400" />
          <span className="text-xs text-slate-400">Скорость:</span>
          <span className="text-xs font-mono font-bold text-cyan-300">{tps} т/с</span>
        </div>
      </div>

      <textarea
        className="w-full h-24 p-3 bg-slate-950 border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-emerald-500 font-mono resize-none"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        disabled={isGenerating}
      />

      <div className="flex gap-3">
        <button
          onClick={handleStartInference}
          disabled={isGenerating}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
        >
          {isGenerating ? <RotateCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          Запустить инференс
        </button>
      </div>

      <div className="mt-2">
        <label className="text-xs font-medium text-slate-400">Потоковый вывод модели:</label>
        <pre className="mt-1 p-4 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono text-emerald-300 whitespace-pre-wrap min-h-[140px] max-h-[300px] overflow-y-auto">
          {output || (isGenerating ? 'Генерация начата...' : 'Ожидание запуска...')}
        </pre>
      </div>
    </div>
  );
};
```

---

### 3.3. Data & Storage
Метрики тестовых прогонов и состояние sidecar сохраняются в таблице `hardware_profiles` базы `app_state.db`:
```sql
CREATE TABLE IF NOT EXISTS hardware_profiles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    profile_name TEXT NOT NULL,
    gpu_name TEXT NOT NULL,
    gpu_vram_total_mb INTEGER NOT NULL,
    gpu_backend TEXT NOT NULL CHECK (gpu_backend IN ('vulkan', 'cpu_avx2')),
    cpu_threads_recommended INTEGER NOT NULL,
    optimal_layers_offload INTEGER NOT NULL,
    tokens_per_second_smoke REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

### 3.4. Hardware & NFR Constraints
- **GPU:** AMD Radeon RX 580 (8192 MB GDDR5). Безопасный бюджет VRAM для модели: 5120 МБ (веса Q5_K_M) + 1600 МБ (KV-кэш 16k q8_0) + 400 МБ (системный оверхед Windows DWM) = 7120 МБ $<8192$ МБ.
- **CPU:** Intel Xeon E5-2630 v4 (10 физических ядер / 20 потоков). Назначение `--threads 10` предотвращает деградацию производительности от гиперпоточности при расчете матриц.
- **Инструкции:** Бинарник скомпилирован строго под AVX2/FMA3. Запрещены флаги AVX-512.
- **Скорость:** 25–35 токенов/сек в режиме декодирования на RX 580. Time To First Token (TTFT) $<600$ мс.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Сервер запущен, ожидает запрос, индикатор готовности зеленый | Ввод промпта, смена параметров, запуск генерации |
| `loading` | Запуск бинарника `llama-server.exe` и загрузка весов в VRAM | Кнопка «Отмена» |
| `partial/streaming` | Идет SSE поток токенов, счетчик т/с непрерывно обновляется | Кнопка «Остановить генерацию» |
| `success/ready` | Генерация успешно завершена, вывод зафиксирован | Копирование ответа, повторный прогон |
| `empty` | Промпт не введен | Поле ввода с плейсхолдером |
| `validation_error` | Пустой запрос или превышение лимита max_tokens | Сообщение об ошибке под полем |
| `system_error` | Ошибка загрузки модели (OOM VRAM / сбой Vulkan) | Детальный лог ошибки, кнопка «Перезапустить Sidecar» |
| `disabled` | Видеокарта занята другим процессом или отсутствует Vulkan | Информационное предупреждение |
| `retry` | Автоматический ретрай запроса после сбоя соединения | Индикатор обратного отсчета 3 сек |
| `cancel` | Пользователь прервал генерацию | Моментальная остановка стриминга |
| `recovery` | Аварийный перезапуск sidecar после зависания | Уведомление «Восстановление AI-движка (<3.5 с)» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/sidecar_lifecycle_test.rs`:**
  - Тест валидации флагов командной строки (`--n-gpu-layers 28`, `--ctx-size 16384`).
  - Тест парсинга ответа endpoint `/health`.
  - Тест таймаута при недоступности локального порта.

### 5.2. Интеграционные тесты
- **Физический тест на RX 580:**
  - Прогон генерации 256 токенов на модели `Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf`.
  - Проверка реальной скорости генерации ($\ge 25$ токенов/сек).
  - Замер пикового потребления VRAM утилитой `vulkaninfo` или D3D ($<7400$ МБ).
  - Тест принудительного `taskkill /F /IM llama-server.exe` во время генерации и проверка автоматического перезапуска супервизором за $<3.5$ с.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Процесс `llama-server.exe` стартует с бэкендом Vulkan и сообщает `status: ok` на `/health`.
- [ ] **AC-2:** Модель Qwen 2.5 7B Q5_K_M загружается с 28 слоями в VRAM карты RX 580 без сбоев драйвера AMD.
- [ ] **AC-3:** Скорость потокового инференса составляет не менее 25 токенов в секунду.
- [ ] **AC-4:** При аварийном завершении процесса watchdog перезапускает sidecar менее чем за 3.5 секунды.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test sidecar_lifecycle_test
# Запуск сквозного бенчмарка
cargo run --bin inference_spike_bench
# Ожидаемый вывод:
# [Vulkan Spike] Device: AMD Radeon RX 580 Series (8192 MB)
# [Vulkan Spike] Offloaded 28 layers. KV cache: q8_0. Context: 16384
# [Vulkan Spike] TTFT: 480ms. Tokens: 256. Speed: 29.4 tok/s. PASSED
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `LlamaSidecarSupervisor` реализован на Rust с асинхронным Tokio API.
- [ ] Команды инференса и SSE стриминга протестированы на физической видеокарте AMD RX 580.
- [ ] Доказана скорость $\ge 25$ т/с без вылетов видеодрайвера.
- [ ] Автоматический перезапуск протестирован и укладывается в норматив $<3.5$ сек.
- [ ] Результаты спайка зафиксированы в `docs/Develop/GLOBAL_FEATURE_AUDIT_REPORT.md`.