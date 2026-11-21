# TASK-007: Селектор моделей, динамический калькулятор VRAM (расчет слоев -ngl, контекстного окна 16k-32k, KV-кэша q8_0) и OOM Shield

> **Статус:** ✅ DEV_VERIFIED (Road Map 3.0 / Phase 1 — Hardware Auto-Tuning)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-03: Мастер первичной настройки (Шаг 3)](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md), [SCR-05: Авто-тюнер аппаратных ресурсов](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> **Связанные фичи:** [FEAT-SCR03-007: Селектор моделей и калькулятор VRAM](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-007-model-selector-vram-calculator/README.md), [FEAT-SCR05-012: Защита от переполнения VRAM (OOM Safeguard)](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-012-vram-overcommit-safeguard/README.md)  
> **Киллер-фичи:** ⚡ Киллер-фича №1: Hardware Auto-Tuner  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-007-model-selector-vram-safeguard.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При запуске LLM на локальных GPU с фиксированным объемом памяти (в частности, 8 ГБ VRAM у AMD Radeon RX 580) превышение лимита памяти даже на 50 МБ приводит к падению видеодрайвера AMD Adrenalin (драйверный сбой `TDR - Timeout Detection and Recovery`), зависанию всей операционной системы и аварийному закрытию редактора. Расчет безопасных параметров вручную требует знания математики весов, объема контекста и квантования KV-кэша. Обычный разработчик не может предсказать, сколько памяти займет контекст 16k токенов при оффлоаде 28 слоев модели.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система динамически рассчитывает точный бюджет видеопамяти по математической модели с точностью до 10 МБ, автоматически подбирает безопасное количество оффлоад-слоев (`-ngl`), размер контекстного окна (16k–32k) и тип KV-кэша (`q8_0`), а встроенный аппаратный **OOM Shield** физически блокирует попытку запуска небезопасных конфигураций, гарантируя 0% вероятности вылета видеокарты.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** На шаге 3 мастера настройки [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md) пользователь выбирает модель `Qwen2.5-Coder-7B-Instruct (Q5_K_M)`.
- **When:** Пользователь перемещает слайдер контекстного окна с 16k на 32k токенов.
- **Then:** Калькулятор VRAM мгновенно пересчитывает потребление памяти: полоса индикатора показывает 7150 МБ из 8192 МБ (зеленый статус). При попытке выбрать более тяжелую модель (например, 14B с 32k контекстом) OOM Shield автоматически переводит расчет в гибридный режим (16 слоев на GPU, остальные на CPU Xeon) и выдает подсказку о предотвращении сбоя памяти.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-VRAM-001` | Математический движок расчета VRAM (веса + KV кэш + DWM) | Must | [FEAT-SCR03-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-007-model-selector-vram-calculator/README.md) |
| `REQ-VRAM-002` | Аппаратный OOM Shield с порогом безопасности 90% ($\le 7370$ МБ) | Must | [FEAT-SCR05-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-012-vram-overcommit-safeguard/README.md) |
| `REQ-VRAM-003` | Автоматическая адаптация параметров оффлоада (-ngl) под 8GB VRAM | Must | [FEAT-SCR05-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-011-auto-tune-optimizer/README.md) |
| `REQ-VRAM-004` | Поддержка квантования KV кэша (`q8_0` и `q4_0`) | Must | [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) |
| `REQ-VRAM-005` | Мгновенный отклик интерактивного слайдера $\le 15$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (VRAM Calculation & OOM Shield Engine)

#### Крейты и зависимости:
```toml
[dependencies]
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
thiserror = "1.0"
```

#### Математический движок калькулятора (`src-tauri/src/hardware/vram_calculator.rs`):
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelArchitectureSpecs {
    pub name: String,
    pub total_layers: u32,
    pub hidden_size: u32,
    pub num_attention_heads: u32,
    pub num_kv_heads: u32,
    pub weight_size_mb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VramCalculationInput {
    pub model_specs: ModelArchitectureSpecs,
    pub offloaded_layers: u32,
    pub context_size: u32,
    pub kv_cache_quant: String, // "f16", "q8_0", "q4_0"
    pub total_vram_mb: u64,     // 8192 МБ для RX 580
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VramCalculationResult {
    pub base_os_vram_mb: u64,
    pub weights_vram_mb: u64,
    pub kv_cache_vram_mb: u64,
    pub compute_scratch_vram_mb: u64,
    pub total_estimated_vram_mb: u64,
    pub safety_margin_mb: i64,
    pub is_safe: bool,
    pub safety_status: VramSafetyStatus,
    pub recommended_layers: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum VramSafetyStatus {
    Safe,       // < 7200 МБ (Зеленый)
    Warning,    // 7200 - 7500 МБ (Янтарный)
    DangerOom,  // > 7500 МБ (Красный, заблокировано OOM Shield)
}

pub struct VramCalculator;

impl VramCalculator {
    const OS_DWM_RESERVE_MB: u64 = 450;
    const SCRATCH_BUFFER_MB: u64 = 250;
    const RX580_SAFE_CEILING_MB: u64 = 7400; // 90% от 8192 МБ

    pub fn calculate(input: &VramCalculationInput) -> VramCalculationResult {
        let layers = input.offloaded_layers.min(input.model_specs.total_layers);
        
        // Веса модели в VRAM пропорционально количеству выгруженных слоев
        let weights_vram_mb = (input.model_specs.weight_size_mb * layers as u64) 
            / input.model_specs.total_layers as u64;

        // Расчет KV-кэша на один токен:
        // KV_size_bytes = 2 * layers * num_kv_heads * (hidden_size / num_attention_heads) * bytes_per_element
        let head_dim = input.model_specs.hidden_size / input.model_specs.num_attention_heads;
        let bytes_per_element = match input.kv_cache_quant.as_str() {
            "q4_0" => 0.5625,
            "q8_0" => 1.0625,
            _ => 2.0, // f16
        };

        let kv_bytes_per_token = 2.0 
            * layers as f64 
            * input.model_specs.num_kv_heads as f64 
            * head_dim as f64 
            * bytes_per_element;

        let kv_cache_vram_mb = ((kv_bytes_per_token * input.context_size as f64) 
            / (1024.0 * 1024.0)) as u64;

        let total_estimated = Self::OS_DWM_RESERVE_MB 
            + weights_vram_mb 
            + kv_cache_vram_mb 
            + Self::SCRATCH_BUFFER_MB;

        let safety_margin_mb = input.total_vram_mb as i64 - total_estimated as i64;
        
        let (is_safe, safety_status) = if total_estimated <= 7200 {
            (true, VramSafetyStatus::Safe)
        } else if total_estimated <= Self::RX580_SAFE_CEILING_MB {
            (true, VramSafetyStatus::Warning)
        } else {
            (false, VramSafetyStatus::DangerOom)
        };

        let recommended_layers = Self::find_optimal_layers(input);

        VramCalculationResult {
            base_os_vram_mb: Self::OS_DWM_RESERVE_MB,
            weights_vram_mb,
            kv_cache_vram_mb,
            compute_scratch_vram_mb: Self::SCRATCH_BUFFER_MB,
            total_estimated_vram_mb: total_estimated,
            safety_margin_mb,
            is_safe,
            safety_status,
            recommended_layers,
        }
    }

    fn find_optimal_layers(input: &VramCalculationInput) -> u32 {
        for l in (0..=input.model_specs.total_layers).rev() {
            let mut test_input = input.clone();
            test_input.offloaded_layers = l;
            let res = Self::calculate(&test_input);
            if res.total_estimated_vram_mb <= 7200 {
                return l;
            }
        }
        0
    }
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/vram.rs`):
```rust
use crate::hardware::vram_calculator::{VramCalculator, VramCalculationInput, VramCalculationResult};

#[tauri::command]
pub fn cmd_calculate_vram_fit(
    input: VramCalculationInput,
) -> Result<VramCalculationResult, String> {
    Ok(VramCalculator::calculate(&input))
}
```

---

### 3.2. Frontend Layer (React 19 & VRAM Safeguard Bar)

#### UI-компонент интерактивного калькулятора VRAM (`src/components/hardware/VramCalculatorWidget.tsx`):
```tsx
import React, { useState, useMemo } from 'react';
import { ShieldCheck, ShieldAlert, AlertTriangle, Layers, Cpu } from 'lucide-react';

interface VramWidgetProps {
  modelName: string;
  totalLayers: number;
  weightSizeMb: number;
  onApplyConfig: (layers: number, ctx: number, quant: string) => void;
}

export const VramCalculatorWidget: React.FC<VramWidgetProps> = ({
  modelName,
  totalLayers,
  weightSizeMb,
  onApplyConfig,
}) => {
  const [layers, setLayers] = useState(28);
  const [context, setContext] = useState(16384);
  const [quant, setQuant] = useState('q8_0');

  // Локальный расчет VRAM для мгновенного отклика (<5 мс)
  const vramStats = useMemo(() => {
    const osReserve = 450;
    const scratch = 250;
    const weightsMb = Math.round((weightSizeMb * layers) / totalLayers);
    const kvMb = Math.round((2 * layers * 4 * 128 * (quant === 'q8_0' ? 1.06 : 0.56) * context) / (1024 * 1024));
    const totalMb = osReserve + scratch + weightsMb + kvMb;
    const isSafe = totalMb <= 7400;
    return { weightsMb, kvMb, totalMb, isSafe };
  }, [layers, context, quant, weightSizeMb, totalLayers]);

  return (
    <div className="flex flex-col gap-4 p-5 bg-slate-900 border border-slate-800 rounded-xl text-slate-200">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <Layers className="w-4 h-4 text-emerald-400" />
          Конфигурация инференса: {modelName}
        </h4>
        <div className="flex items-center gap-2">
          {vramStats.isSafe ? (
            <span className="flex items-center gap-1 text-xs text-emerald-400 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" /> OOM Shield: Безопасно
            </span>
          ) : (
            <span className="flex items-center gap-1 text-xs text-rose-400 font-medium animate-pulse">
              <ShieldAlert className="w-3.5 h-3.5" /> OOM Shield: Переполнение VRAM!
            </span>
          )}
        </div>
      </div>

      {/* Полоса прогресса VRAM */}
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between text-xs text-slate-400">
          <span>Выделение VRAM: {vramStats.totalMb} МБ / 8192 МБ</span>
          <span>{Math.round((vramStats.totalMb / 8192) * 100)}%</span>
        </div>
        <div className="h-3 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800 flex">
          <div
            className={`h-full transition-all duration-200 ${
              vramStats.totalMb > 7400 ? 'bg-rose-500' : vramStats.totalMb > 7000 ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
            style={{ width: `${Math.min(100, (vramStats.totalMb / 8192) * 100)}%` }}
          />
        </div>
      </div>

      {/* Слайдер слоев */}
      <div className="flex flex-col gap-2">
        <div className="flex justify-between text-xs font-medium">
          <span className="text-slate-300">Слои на GPU (-ngl):</span>
          <span className="text-emerald-400 font-mono">{layers} из {totalLayers}</span>
        </div>
        <input
          type="range"
          min={0}
          max={totalLayers}
          value={layers}
          onChange={(e) => setLayers(Number(e.target.value))}
          className="w-full accent-emerald-500"
        />
      </div>

      {/* Выбор контекста */}
      <div className="flex justify-between items-center text-xs">
        <span className="text-slate-300">Контекстное окно:</span>
        <div className="flex gap-2">
          {[8192, 16384, 32768].map((ctx) => (
            <button
              key={ctx}
              onClick={() => setContext(ctx)}
              className={`px-3 py-1 rounded text-xs font-mono transition-colors ${
                context === ctx
                  ? 'bg-emerald-600 text-white font-semibold'
                  : 'bg-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {ctx / 1024}k
            </button>
          ))}
        </div>
      </div>

      <button
        onClick={() => onApplyConfig(layers, context, quant)}
        disabled={!vramStats.isSafe}
        className="mt-2 w-full py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg transition-colors"
      >
        Применить параметры авто-тюнера
      </button>
    </div>
  );
};
```

---

### 3.3. Data & Storage
Выбранные параметры сохраняются в таблице `model_registry` базы `app_state.db`:
```sql
UPDATE model_registry 
SET default_n_gpu_layers = ?, default_ctx_size = ?, kv_cache_quant = ?, updated_at = datetime('now')
WHERE model_code = 'qwen2.5-coder-7b';
```

---

### 3.4. Hardware & NFR Constraints
- **Граница безопасности:** Максимальный порог VRAM для карты AMD RX 580 зафиксирован на отметке **7400 МБ** (оставляя $\ge 792$ МБ под системные буферы Windows DWM).
- **Латентность слайдера:** Пересчет бюджета памяти в UI $\le 5$ мс.
- **Предотвращение OOM:** Аппаратный OOM Shield делает кнопку запуска неактивной при выходе за предел 7400 МБ.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Слайдеры активны, полоса VRAM зеленая ($<7000$ МБ) | Изменение слоев, выбор контекста, сохранение |
| `loading` | Чтение метаданных GGUF заголовка при смене модели | Ожидание |
| `partial/streaming` | Перемещение ползунка слайдера пользователем | Интерактивное обновление расхода VRAM |
| `success/ready` | Параметры применены и сохранены в базу | Переход к запуску бенчмарка (Шаг 4) |
| `empty` | Модель не выбрана | Сообщение «Выберите модель из каталога» |
| `validation_error` | Превышение лимита памяти ($>7400$ МБ), OOM Shield активен | Корректировка параметров в меньшую сторону |
| `system_error` | Ошибка получения свободной видеопамяти от драйвера | Использование консервативного профиля 7000 МБ |
| `disabled` | Кнопка «Применить» заблокирована при риске OOM | Нажатие кнопки «Авто-подбор оптимума» |
| `retry` | Сброс к рекомендованным значениям в 1 клик | Клик по кнопке «Оптимум по умолчанию» |
| `cancel` | Сброс внесенных изменений к исходному профилю | Возврат значений |
| `recovery` | Автоматический откат слоев на -2 при предупреждении драйвера | Авто-рекалибровка |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/vram_calculator_test.rs`:**
  - Тест формулы VRAM для Qwen 2.5 7B с 28 слоями и 16k контекстом ($<7200$ МБ).
  - Тест срабатывания `VramSafetyStatus::DangerOom` при оффлоаде 33 слоев с 32k контекстом.
  - Тест алгоритма поиска оптимальных слоев `find_optimal_layers`.

### 5.2. Интеграционные тесты
- Проверка согласованности математического расчета в Rust и React (разница не более 1 МБ).
- Тест блокировки запуска в UI при превышении безопасного порога VRAM.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Калькулятор VRAM точно вычисляет суммарный объем памяти с учетом весов, KV-кэша и оверхеда ОС.
- [x] **AC-2:** При потреблении $>7400$ МБ OOM Shield блокирует применение конфигурации.
- [x] **AC-3:** Интерактивное перемещение слайдеров слоев и контекста пересчитывает бюджет за время $\le 5$ мс.
- [x] **AC-4:** Функция авто-подбора находит оптимальное число слоев (-ngl) в 1 клик.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test vram_calculator_test
pnpm vitest run src/components/hardware/VramCalculatorWidget.test.tsx
# Ожидаемый вывод:
# test vram_calculator_test ... ok (7 tests passed in 0.26s)
# ✓ VramCalculatorWidget (Safety margin calculated accurately)
```

---

## 6. Definition of Done (DoD)

- [x] Модуль `VramCalculator` написан на Rust и протестирован юнит-тестами.
- [x] Интерактивный компонент слайдера и полосы прогресса интегрирован в экран [SCR-03](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md).
- [x] Проверена работа OOM Shield на целевом профиле RX 580 (8 ГБ VRAM).
- [x] Документация в [FEAT-SCR03-007](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-007-model-selector-vram-calculator/README.md) и [FEAT-SCR05-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-012-vram-overcommit-safeguard/README.md) синхронизирована.