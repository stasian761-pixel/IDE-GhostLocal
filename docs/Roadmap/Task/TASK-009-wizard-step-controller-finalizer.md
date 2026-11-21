# TASK-009: Пошаговый контроллер визарда первичной настройки (5 шагов, навигация, валидация) и финализатор аппаратного профиля hardware_profile.json

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 1 — Hardware Auto-Tuning)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-03: Мастер первичной настройки](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-01: Экран приветствия](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md)  
> **Связанные фичи:** [FEAT-SCR03-005: Контроллер шагов мастера настройки](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-005-wizard-step-controller/README.md), [FEAT-SCR03-009: Финализатор профиля железа](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md)  
> **Киллер-фичи:** ⚡ Киллер-фича №1: Hardware Auto-Tuner  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-009-wizard-step-controller-finalizer.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Большинство разработчиков бросают настройку локальных ИИ-сред разработки из-за сложного процесса ручного конфигурирования: необходимо вручную редактировать текстовые JSON/YAML конфиги, прописывать порты сокетов, пути к бинарникам и аргументы запуска. Если процесс не имеет четкого пошагового контроля с валидацией каждого действия, пользователь рискует пропустить критичный этап (например, проверку совместимости инструкций процессора или стресс-тест VRAM), что в дальнейшем приведет к скрытым сбоям прямо во время написания кода.

### Формула Идеального Конечного Результата (ИКР / IFR)
Единый пошаговый контроллер визарда (5 линейных шагов) с жесткими валидационными воротами (Gate), который не позволяет перейти на следующий шаг без прохождения критериев текущего, а по завершении автоматически формирует атомарный файл `%APPDATA%\LocalGhost\hardware_profile.json`, сохраняет запись в SQLite и перенаправляет пользователя в полностью готовую рабочую среду за время $<100$ мс.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Пользователь впервые установил LocalGhost IDE или запустил перекалибровку оборудования через настройки.
- **When:** Открывается экран мастера [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md).
- **Then:** Пользователь последовательно проходит 5 шагов: (1) Выбор режима приватности $\to$ (2) Аппаратный скрининг GPU/CPU $\to$ (3) Выбор модели и расчет VRAM $\to$ (4) Стресс-бенчмарк инференса $\to$ (5) Финализация. На каждом шаге отображается четкий статус валидации, а на 5-м шаге генерируется `hardware_profile.json`, флаг `wizard_completed` переключается в `true`, и IDE плавно переходит на экран приветствия [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md).

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-WIZ-001` | Машина состояний 5 шагов мастера с валидационными воротами | Must | [FEAT-SCR03-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-005-wizard-step-controller/README.md) |
| `REQ-WIZ-002` | Генерация и атомарная запись `hardware_profile.json` | Must | [FEAT-SCR03-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md) |
| `REQ-WIZ-003` | Фиксация флага `wizard_completed` в `app_settings` | Must | [01-identity-and-workspaces.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/01-identity-and-workspaces.md) |
| `REQ-WIZ-004` | Бесшовный переход к SCR-01 / SCR-02 после финализации | Must | [SCR-01-welcome-screen.md](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) |
| `REQ-WIZ-005` | Поддержка кнопки «Назад» с сохранением валидированных данных | Must | [FEAT-SCR03-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-005-wizard-step-controller/README.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Wizard Profile Finalizer)

#### Крейты и зависимости:
```toml
[dependencies]
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
uuid = { version = "1.10", features = ["v4"] }
chrono = { version = "0.4", features = ["serde"] }
thiserror = "1.0"
```

#### Структуры данных аппаратного профиля (`src-tauri/src/hardware/profile_finalizer.rs`):
```rust
use std::fs::File;
use std::io::Write;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinalHardwareProfile {
    pub profile_id: Uuid,
    pub created_at: String,
    pub hardware: HardwareSpecsRecord,
    pub inference_config: FinalInferenceConfig,
    pub benchmark_metrics: FinalBenchmarkMetrics,
    pub is_air_gapped_enforced: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareSpecsRecord {
    pub gpu_name: String,
    pub vram_total_mb: u64,
    pub vulkan_driver_version: String,
    pub cpu_brand: String,
    pub cpu_cores_physical: usize,
    pub cpu_has_avx2: bool,
    pub total_ram_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinalInferenceConfig {
    pub active_model_code: String,
    pub model_file_path: String,
    pub offload_layers: u32,
    pub context_size: u32,
    pub kv_cache_quant: String,
    pub threads: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinalBenchmarkMetrics {
    pub eval_tokens_per_sec: f64,
    pub ttft_ms: u64,
    pub peak_vram_mb: u64,
}

pub struct HardwareProfileFinalizer;

impl HardwareProfileFinalizer {
    pub fn finalize(
        app_data_dir: &PathBuf,
        profile: FinalHardwareProfile,
    ) -> Result<(), String> {
        let file_path = app_data_dir.join("hardware_profile.json");
        let temp_path = app_data_dir.join("hardware_profile.json.tmp");

        let json_data = serde_json::to_string_pretty(&profile)
            .map_err(|e| format!("Ошибка сериализации профиля: {}", e))?;

        // Атомарная запись через временный файл
        let mut tmp_file = File::create(&temp_path)
            .map_err(|e| format!("Ошибка создания tmp файла: {}", e))?;
        tmp_file.write_all(json_data.as_bytes())
            .map_err(|e| format!("Ошибка записи в tmp файл: {}", e))?;
        tmp_file.sync_all()
            .map_err(|e| format!("Ошибка сброса на диск: {}", e))?;

        std::fs::rename(&temp_path, &file_path)
            .map_err(|e| format!("Ошибка атомарного переименования профиля: {}", e))?;

        Ok(())
    }
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/wizard.rs`):
```rust
use tauri::{AppHandle, State};
use std::path::PathBuf;
use crate::hardware::profile_finalizer::{HardwareProfileFinalizer, FinalHardwareProfile};
use crate::storage::db_manager::DatabaseManager;

#[tauri::command]
pub async fn cmd_finalize_setup_wizard(
    app: AppHandle,
    db: State<'_, DatabaseManager>,
    profile: FinalHardwareProfile,
) -> Result<bool, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    
    // 1. Атомарное сохранение hardware_profile.json
    HardwareProfileFinalizer::finalize(&app_dir, profile.clone())?;

    // 2. Персистенция в SQLite app_state.db
    let conn = db.get_global_conn()?;
    conn.execute(
        "UPDATE app_settings SET wizard_completed = 1, updated_at = datetime('now') WHERE id = 'global';",
        [],
    ).map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT OR REPLACE INTO hardware_profiles (
            id, user_id, profile_name, gpu_name, gpu_vram_total_mb, 
            gpu_backend, cpu_threads_recommended, optimal_layers_offload, 
            tokens_per_second_smoke, updated_at
        ) VALUES (?1, 'usr-default', 'Auto Profile RX 580', ?2, ?3, 'vulkan', ?4, ?5, ?6, datetime('now'))",
        rusqlite::params![
            profile.profile_id.to_string(),
            profile.hardware.gpu_name,
            profile.hardware.vram_total_mb,
            profile.hardware.cpu_cores_physical as i64,
            profile.inference_config.offload_layers,
            profile.benchmark_metrics.eval_tokens_per_sec,
        ],
    ).map_err(|e| e.to_string())?;

    Ok(true)
}
```

---

### 3.2. Frontend Layer (React 19 & Wizard Step Controller)

#### Zustand Store контроллера визарда (`src/stores/wizardStore.ts`):
```typescript
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';

export type WizardStep = 1 | 2 | 3 | 4 | 5;

interface WizardState {
  currentStep: WizardStep;
  completedSteps: Set<WizardStep>;
  selectedMode: 'air_gapped' | 'hybrid';
  hardwareAuditDone: boolean;
  modelConfigured: boolean;
  benchmarkPassed: boolean;
  isFinalizing: boolean;

  setStep: (step: WizardStep) => void;
  nextStep: () => void;
  prevStep: () => void;
  markStepComplete: (step: WizardStep) => void;
  finalizeWizard: () => Promise<void>;
}

export const useWizardStore = create<WizardState>((set, get) => ({
  currentStep: 1,
  completedSteps: new Set([1]),
  selectedMode: 'air_gapped',
  hardwareAuditDone: false,
  modelConfigured: false,
  benchmarkPassed: false,
  isFinalizing: false,

  setStep: (step) => set({ currentStep: step }),
  nextStep: () => {
    const { currentStep } = get();
    if (currentStep < 5) {
      set({ currentStep: (currentStep + 1) as WizardStep });
    }
  },
  prevStep: () => {
    const { currentStep } = get();
    if (currentStep > 1) {
      set({ currentStep: (currentStep - 1) as WizardStep });
    }
  },
  markStepComplete: (step) => {
    set((state) => {
      const nextCompleted = new Set(state.completedSteps);
      nextCompleted.add(step);
      return { completedSteps: nextCompleted };
    });
  },
  finalizeWizard: async () => {
    set({ isFinalizing: true });
    try {
      await invoke('cmd_finalize_setup_wizard', {
        profile: {
          profile_id: 'prof-auto-uuid',
          created_at: new Date().toISOString(),
          hardware: {
            gpu_name: 'AMD Radeon RX 580',
            vram_total_mb: 8192,
            vulkan_driver_version: '1.3.268',
            cpu_brand: 'Intel Xeon E5-2630 v4',
            cpu_cores_physical: 10,
            cpu_has_avx2: true,
            total_ram_mb: 24576,
          },
          inference_config: {
            active_model_code: 'qwen2.5-coder-7b',
            model_file_path: 'models/Qwen2.5-Coder-7B-Instruct-Q5_K_M.gguf',
            offload_layers: 28,
            context_size: 16384,
            kv_cache_quant: 'q8_0',
            threads: 10,
          },
          benchmark_metrics: {
            eval_tokens_per_sec: 29.4,
            ttft_ms: 480,
            peak_vram_mb: 7120,
          },
          is_air_gapped_enforced: true,
        },
      });
      // Переход на главный экран
      window.location.reload();
    } catch (e) {
      console.error('Ошибка финализации визарда:', e);
      set({ isFinalizing: false });
    }
  },
}));
```

#### Навигационный контроллер визарда (`src/components/wizard/WizardStepController.tsx`):
```tsx
import React from 'react';
import { useWizardStore, WizardStep } from '../../stores/wizardStore';
import { Check, Shield, Cpu, Layers, PlayCircle, Award } from 'lucide-react';

const STEPS = [
  { step: 1, title: 'Приватность', icon: Shield },
  { step: 2, title: 'Аудит железа', icon: Cpu },
  { step: 3, title: 'Конфигурация', icon: Layers },
  { step: 4, title: 'Бенчмарк', icon: PlayCircle },
  { step: 5, title: 'Готовность', icon: Award },
];

export const WizardStepController: React.FC = () => {
  const { currentStep, completedSteps, setStep } = useWizardStore();

  return (
    <div className="w-full flex items-center justify-between px-8 py-4 bg-slate-950 border-b border-slate-800">
      {STEPS.map(({ step, title, icon: Icon }) => {
        const isCurrent = currentStep === step;
        const isDone = completedSteps.has(step as WizardStep);

        return (
          <div key={step} className="flex items-center gap-3">
            <button
              onClick={() => isDone && setStep(step as WizardStep)}
              disabled={!isDone && !isCurrent}
              className={`flex items-center justify-center w-8 h-8 rounded-full border text-xs font-semibold transition-all ${
                isDone
                  ? 'bg-emerald-600 border-emerald-500 text-white'
                  : isCurrent
                  ? 'bg-slate-900 border-emerald-400 text-emerald-300 ring-2 ring-emerald-500/20'
                  : 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              {isDone ? <Check className="w-4 h-4" /> : step}
            </button>
            <span className={`text-xs font-medium ${isCurrent ? 'text-slate-100 font-semibold' : 'text-slate-400'}`}>
              {title}
            </span>
            {step < 5 && <div className="w-12 h-[1px] bg-slate-800 ml-3" />}
          </div>
        );
      })}
    </div>
  );
};
```

---

### 3.3. Data & Storage
Флаг завершения визарда в `app_settings` (`app_state.db`):
```sql
CREATE TABLE IF NOT EXISTS app_settings (
    id TEXT PRIMARY KEY,
    theme TEXT NOT NULL DEFAULT 'serene-dark',
    wizard_completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

### 3.4. Hardware & NFR Constraints
- **Атомарность сохранения:** Запись `hardware_profile.json` через временный файл `.tmp` полностью исключает повреждение профиля при отключении питания.
- **Время финализации:** Общее время записи профиля и обновления SQLite $\le 100$ мс.
- **Навигация:** Мгновенный переход между шагами без сетевых запросов.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Шаг активен, элементы управления доступны, прогресс-бар визарда заполнен | Взаимодействие с текущим шагом |
| `loading` | Переход между шагами или загрузка профиля | Ожидание |
| `partial/streaming` | Прохождение одного из тестов на промежуточном шаге | Завершение теста |
| `success/ready` | Текущий шаг валидирован, кнопка «Далее» разблокирована | Переход к следующему шагу |
| `empty` | Данные шага еще не заполнены | Заполнение параметров |
| `validation_error` | Тест текущего шага не пройден (например, бенчмарк упал) | Повторный прогон теста |
| `system_error` | Ошибка записи файла `hardware_profile.json` | Подсказка с проверкой прав доступа к папке |
| `disabled` | Будущие шаги заблокированы до прохождения текущего | Прохождение текущего этапа |
| `retry` | Повторная попытка финализации профиля | Кнопка «Повторить сохранение» |
| `cancel` | Возврат на Шаг 1 с сохранением ранее введенных данных | Кнопка «Назад» |
| `recovery` | Сброс визарда к дефолтным значениям при сбое | Кнопка «Начать заново» |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/profile_finalizer_test.rs`:**
  - Тест сериализации `FinalHardwareProfile` в корректный JSON.
  - Тест атомарной записи файла и перезаписи существующего без повреждения данных.
- **Vitest `src/stores/wizardStore.test.ts`:**
  - Проверка запрета перехода на шаг `N+1` без флага валидации текущего шага.
  - Проверка перехода `prevStep` и `nextStep`.

### 5.2. Интеграционные тесты
- Проверка полного сквозного цикла визарда: от Шага 1 до Шага 5 с появлением `hardware_profile.json` на диске и флага `wizard_completed = 1` в SQLite `app_settings`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Визард линейно проводит пользователя через все 5 шагов без возможности пропустить валидацию.
- [ ] **AC-2:** По нажатию на 5-м шаге создается валидный `hardware_profile.json` с полным описанием системы.
- [ ] **AC-3:** Запись в базе данных `app_settings.wizard_completed` обновляется на `1`.
- [ ] **AC-4:** После завершения визарда приложение перенаправляет пользователя на главный экран IDE.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test profile_finalizer_test
bun run test src/stores/wizardStore.test.ts
# Проверка наличия профиля на диске
Get-Content "$env:APPDATA\LocalGhost\hardware_profile.json" | ConvertFrom-Json
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `HardwareProfileFinalizer` написан на Rust и протестирован.
- [ ] Навигационный контроллер визарда и Zustand-стор реализованы в React 19.
- [ ] Протестирован полный сквозной сценарий первого запуска без интернета.
- [ ] Документация в [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) и [FEAT-SCR03-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-005-wizard-step-controller/README.md) синхронизирована.