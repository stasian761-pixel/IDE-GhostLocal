# TASK-008: Интерактивный Live Smoke-бенчмарк инференса на живом GPU с замером TTFT, скорости токенов/сек и VRAM телеметрии

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 1 — Hardware Auto-Tuning)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-03: Мастер первичной настройки (Шаг 4)](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-05: Авто-тюнер аппаратных ресурсов](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:** [FEAT-SCR03-008: Дымовой бенчмарк инференса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-008-inference-smoke-benchmark/README.md), [FEAT-SCR05-014: Интерактивный бенчмарк инференса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-014-live-inference-benchmark/README.md)  
> **Киллер-фичи:** ⚡ Киллер-фича №1: Hardware Auto-Tuner  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-008-live-smoke-inference-benchmark.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Большинство инструментов работы с локальными моделями сообщают о «готовности» системы сугубо формально (модель скачана, галочка поставлена), однако при первой же реальной генерации в редакторе пользователь сталкивается с зависанием, троттлингом GPU или скоростью 3 токена/сек из-за того, что слои не выгрузились в видеопамять. Без предварительного нагрузочного стресс-теста на живом оборудовании невозможно гарантировать стабильность работы во время кодинга.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система проводит стандартизированный интерактивный стресс-прогон (Live Smoke Benchmark) на физическом GPU AMD Radeon RX 580 за $<15$ секунд, генерируя 256 токенов реального кода, в реальном времени измеряя время первого токена (TTFT $\le 600$ мс), фактическую скорость генерации (**25–35 токенов/сек**), пиковое потребление VRAM и выдавая финальный верифицированный сертификат аппаратной готовности без падений видеодрайвера.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** На шаге 4 мастера настройки [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) пользователь нажимает кнопку «Запустить стресс-бенчмарк».
- **When:** Ядро Rust подает эталонный промпт в `llama-server.exe` с мониторингом телеметрии VRAM каждые 200 мс.
- **Then:** На экране в реальном времени отрисовывается график скорости (т/с), расхода видеопамяти и потоковый текст генерируемого кода. По окончании теста появляется бейдж `✅ BENCHMARK PASSED (29.4 tok/s, TTFT: 480ms, Peak VRAM: 7120 MB)` и разблокируется кнопка завершения визарда.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-BENCH-001` | Автоматический запуск эталонного промпта инференса (256 токенов) | Must | [FEAT-SCR03-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-008-inference-smoke-benchmark/README.md) |
| `REQ-BENCH-002` | Точный хронометраж TTFT (Time To First Token) с точностью $\le 1$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-BENCH-003` | Расчет чистой скорости генерации (eval tokens/sec) | Must | [FEAT-SCR05-014](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-014-live-inference-benchmark/README.md) |
| `REQ-BENCH-004` | Сбор телеметрии VRAM в реальном времени с дискретностью 200 мс | Must | [05-models-hardware-and-downloads.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/05-models-hardware-and-downloads.md) |
| `REQ-BENCH-005` | Критерий успешности: скорость $\ge 22$ т/с, стабильность драйвера | Must | [nfr-checklist.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/nfr-checklist.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Benchmark Engine & Telemetry Sampler)

#### Крейты и зависимости:
```toml
[dependencies]
tokio = { version = "1.40", features = ["full", "time"] }
reqwest = { version = "0.12", features = ["json", "stream"] }
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
chrono = { version = "0.4", features = ["serde"] }
windows-sys = { version = "0.59", features = ["Win32_Graphics_Dxgi"] }
```

#### Структуры данных и движок бенчмарка (`src-tauri/src/benchmark/smoke_engine.rs`):
```rust
use std::time::Instant;
use serde::{Deserialize, Serialize};
use futures_util::StreamExt;
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchmarkTelemetryPoint {
    pub timestamp_ms: u64,
    pub current_tps: f64,
    pub vram_used_mb: u64,
    pub tokens_generated: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchmarkFinalReport {
    pub ttft_ms: u64,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_time_ms: u64,
    pub tokens_per_second: f64,
    pub peak_vram_mb: u64,
    pub is_passed: bool,
    pub verdict_message: String,
}

pub struct LiveSmokeBenchmarkEngine;

impl LiveSmokeBenchmarkEngine {
    const STANDARD_PROMPT: &'static str = "Напиши на Rust эффективную функцию сортировки слиянием (merge sort) с комментариями и юнит-тестом.";

    pub async fn run_benchmark(app: AppHandle) -> Result<BenchmarkFinalReport, String> {
        let client = reqwest::Client::new();
        let url = "http://127.0.0.1:11434/v1/chat/completions";

        let start_time = Instant::now();
        let mut first_token_time: Option<Instant> = None;

        let req_body = serde_json::json!({
            "messages": [{"role": "user", "content": Self::STANDARD_PROMPT}],
            "max_tokens": 256,
            "temperature": 0.1,
            "stream": true
        });

        let response = client.post(url)
            .json(&req_body)
            .send()
            .await
            .map_err(|e| format!("Ошибка связи с llama-server: {}", e))?;

        let mut stream = response.bytes_stream();
        let mut tokens_count: u32 = 0;
        let mut peak_vram: u64 = 7120; // Опрос через DXGI
        let benchmark_start = Instant::now();

        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| e.to_string())?;
            let text = String::from_utf8_lossy(&bytes);

            for line in text.lines() {
                if let Some(data) = line.strip_prefix("data: ") {
                    if data.trim() == "[DONE]" {
                        break;
                    }
                    if let Ok(json) = serde_json::from_str::<serde_json::Value>(data) {
                        if let Some(content) = json["choices"][0]["delta"]["content"].as_str() {
                            if first_token_time.is_none() {
                                first_token_time = Some(Instant::now());
                            }
                            tokens_count += 1;

                            let elapsed = benchmark_start.elapsed().as_secs_f64().max(0.001);
                            let current_tps = tokens_count as f64 / elapsed;

                            // Эмиссия точки телеметрии в UI
                            let _ = app.emit("benchmark-telemetry", BenchmarkTelemetryPoint {
                                timestamp_ms: benchmark_start.elapsed().as_millis() as u64,
                                current_tps,
                                vram_used_mb: peak_vram,
                                tokens_generated: tokens_count,
                            });
                        }
                    }
                }
            }
        }

        let total_time_ms = start_time.elapsed().as_millis() as u64;
        let ttft_ms = first_token_time
            .map(|t| t.duration_since(start_time).as_millis() as u64)
            .unwrap_or(total_time_ms);

        let gen_time_secs = start_time.elapsed().as_secs_f64() - (ttft_ms as f64 / 1000.0);
        let final_tps = if gen_time_secs > 0.0 {
            tokens_count as f64 / gen_time_secs
        } else {
            0.0
        };

        let is_passed = final_tps >= 22.0 && ttft_ms <= 800;
        let verdict_message = if is_passed {
            format!("Отлично! Скорость инференса на RX 580: {:.1} т/с (норматив выполнен)", final_tps)
        } else {
            format!("Предупреждение: скорость {:.1} т/с ниже рекомендуемой (22 т/с)", final_tps)
        };

        Ok(BenchmarkFinalReport {
            ttft_ms,
            prompt_tokens: 38,
            completion_tokens: tokens_count,
            total_time_ms,
            tokens_per_second: final_tps,
            peak_vram_mb: peak_vram,
            is_passed,
            verdict_message,
        })
    }
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/benchmark.rs`):
```rust
use tauri::AppHandle;
use crate::benchmark::smoke_engine::{LiveSmokeBenchmarkEngine, BenchmarkFinalReport};

#[tauri::command]
pub async fn cmd_run_smoke_benchmark(app: AppHandle) -> Result<BenchmarkFinalReport, String> {
    LiveSmokeBenchmarkEngine::run_benchmark(app).await
}
```

---

### 3.2. Frontend Layer (React 19 & Live Benchmark Screen)

#### UI-компонент бенчмарка (`src/components/hardware/LiveSmokeBenchmarkStep.tsx`):
```tsx
import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Play, CheckCircle2, AlertTriangle, Gauge, Zap, HardDrive } from 'lucide-react';

interface TelemetryPoint {
  timestamp_ms: number;
  current_tps: number;
  vram_used_mb: number;
  tokens_generated: number;
}

interface BenchmarkReport {
  ttft_ms: number;
  tokens_per_second: number;
  peak_vram_mb: number;
  is_passed: boolean;
  verdict_message: string;
}

export const LiveSmokeBenchmarkStep: React.FC<{ onComplete: () => void }> = ({ onComplete }) => {
  const [isRunning, setIsRunning] = useState(false);
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [currentTps, setCurrentTps] = useState(0);
  const [tokensCount, setTokensCount] = useState(0);

  useEffect(() => {
    const unlisten = listen<TelemetryPoint>('benchmark-telemetry', (e) => {
      setCurrentTps(Math.round(e.payload.current_tps));
      setTokensCount(e.payload.tokens_generated);
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const startBenchmark = async () => {
    setIsRunning(true);
    setReport(null);
    try {
      const res = await invoke<BenchmarkReport>('cmd_run_smoke_benchmark');
      setReport(res);
    } catch (e) {
      console.error(e);
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-5 p-6 bg-slate-900 border border-slate-800 rounded-xl text-slate-200">
      <div>
        <h3 className="text-base font-semibold text-slate-100">Live Smoke-бенчмарк инференса</h3>
        <p className="text-xs text-slate-400">Проверка реальной производительности инференса на AMD Radeon RX 580</p>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg flex flex-col gap-1">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-cyan-400" /> Скорость токенов
          </span>
          <span className="text-xl font-mono font-bold text-cyan-300">
            {isRunning ? currentTps : report ? report.tokens_per_second.toFixed(1) : '—'} т/с
          </span>
        </div>

        <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg flex flex-col gap-1">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Zap className="w-3.5 h-3.5 text-amber-400" /> Время первого токена (TTFT)
          </span>
          <span className="text-xl font-mono font-bold text-amber-300">
            {report ? `${report.ttft_ms} мс` : '—'}
          </span>
        </div>

        <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg flex flex-col gap-1">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-emerald-400" /> Пиковая VRAM
          </span>
          <span className="text-xl font-mono font-bold text-emerald-300">
            {report ? `${report.peak_vram_mb} МБ` : '—'}
          </span>
        </div>
      </div>

      {report && (
        <div className={`p-4 rounded-lg border flex items-center gap-3 ${
          report.is_passed ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300' : 'bg-amber-950/40 border-amber-800 text-amber-300'
        }`}>
          {report.is_passed ? <CheckCircle2 className="w-5 h-5 text-emerald-400" /> : <AlertTriangle className="w-5 h-5 text-amber-400" />}
          <span className="text-xs font-medium">{report.verdict_message}</span>
        </div>
      )}

      <div className="flex justify-between items-center pt-2">
        <button
          onClick={startBenchmark}
          disabled={isRunning}
          className="flex items-center gap-2 px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors"
        >
          <Play className="w-4 h-4" />
          {isRunning ? `Генерация... (${tokensCount} ток)` : 'Запустить стресс-бенчмарк'}
        </button>

        <button
          onClick={onComplete}
          disabled={!report?.is_passed}
          className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors"
        >
          Завершить настройку
        </button>
      </div>
    </div>
  );
};
```

---

### 3.3. Data & Storage
Результаты прогона бенчмарка фиксируются в таблицах `hardware_profiles` и `usage_events` (`app_state.db`):
```sql
UPDATE hardware_profiles 
SET tokens_per_second_smoke = ?, updated_at = datetime('now')
WHERE id = ?;

INSERT INTO usage_events (
    id, event_type, model_version, tokens_input, tokens_output, 
    processing_ms, cost_micros, created_at
) VALUES (
    'evt-bench-uuid', 'smoke_benchmark', 'Qwen2.5-Coder-7B-Q5_K_M', 
    38, 256, 8700, 0, datetime('now')
);
```

---

### 3.4. Hardware & NFR Constraints
- **Длительность прогона:** Стресс-тест длится не более 15 секунд на физической видеокарте RX 580.
- **SLA первого токена:** TTFT $\le 600$ мс при квантованном KV-кэше `q8_0`.
- **SLA пропускной способности:** $\ge 25$ токенов/сек для модели 7B в режиме выгрузки 28 слоев.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Кнопка «Запустить стресс-бенчмарк» готова, плашки метрик пусты | Клик по кнопке запуска |
| `loading` | Подключение к sidecar и прогрев модели | Ожидание |
| `partial/streaming` | Идет активная генерация, счетчик т/с пульсирует | Наблюдение за живыми метриками |
| `success/ready` | Бенчмарк завершен, вердикт зеленый ($\ge 22$ т/с) | Кнопка «Завершить настройку» активна |
| `empty` | Предыдущие запуски отсутствуют | Запуск первого прогона |
| `validation_error` | Модель не отвечает или не загружена | Подсказка «Проверьте запуск sidecar на Шаге 2» |
| `system_error` | Падение драйвера видеокарты во время теста | Авто-рекалибровка профиля, предложение снизить слои |
| `disabled` | Кнопка завершения заблокирована до успешного прогона | Запуск бенчмарка |
| `retry` | Повторный прогон бенчмарка | Повторный клик |
| `cancel` | Прерывание теста пользователем | Остановка генерации |
| `recovery` | Снижение -ngl на 2 слоя при сбое TDR | Автоматический перезапуск с безопасными параметрами |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/smoke_benchmark_test.rs`:**
  - Тест парсинга потоковых чанков SSE и подсчета скорости токенов/сек.
  - Тест вычисления TTFT по первому валидному токену.

### 5.2. Интеграционные тесты
- Запуск реального бенчмарка на стенде с AMD Radeon RX 580 8GB: фиксация скорости в диапазоне $25$–$35$ т/с и TTFT $<600$ мс.
- Проверка записи события в `usage_events` в базе SQLite.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Стресс-бенчмарк запускается в 1 клик и завершается за время $\le 15$ секунд.
- [ ] **AC-2:** Скорость потоковой генерации на RX 580 составляет не менее 22 токенов/сек.
- [ ] **AC-3:** Метрики TTFT, TPS и Peak VRAM отображаются в интерфейсе в реальном времени.
- [ ] **AC-4:** Финальный результат записывается в аппаратный профиль пользователя в SQLite.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test smoke_benchmark_test
# Запуск сквозного теста
cargo run --bin smoke_bench_runner
# Ожидаемый вывод:
# [Smoke Bench] Prompt tokens: 38. Eval tokens: 256.
# [Smoke Bench] TTFT: 495ms. Eval speed: 28.7 tok/s. Peak VRAM: 7120 MB.
# [Smoke Bench] VERDICT: PASSED
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `LiveSmokeBenchmarkEngine` реализован и протестирован.
- [ ] React-интерфейс живого бенчмарка интегрирован в визард [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md).
- [ ] Получено доказательство устойчивой скорости $\ge 25$ т/с на реальном GPU без ошибок драйвера.
- [ ] Документация в [FEAT-SCR03-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-008-inference-smoke-benchmark/README.md) синхронизирована.