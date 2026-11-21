# TASK-010: Менеджер локального модельного ряда, регистрация весов GGUF и горячая смена (Hot-Swap) активной модели без перезапуска IDE

> **Статус:** 📋 SPECIFICATION_READY (Road Map 3.0 / Phase 1 — Hardware Auto-Tuning)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-05: Авто-тюнер аппаратных ресурсов](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) (Селектор модели в статус-баре), [SCR-11: Каталог локальных моделей](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md)  
> **Связанные фичи:** [FEAT-SCR05-013: Менеджер модельного ряда и Hot-Swap](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-013-model-registry-hot-swap/README.md), [FEAT-SCR11-028: Диспетчер VRAM Fit Hot-Swap](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md)  
> **Киллер-фичи:** ⚡ Киллер-фича №1: Hardware Auto-Tuner, Zero Downtime Hot-Swap  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-010-model-registry-hot-swap.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
При разработке сложных проектов разработчику требуется переключаться между разными моделями в зависимости от решаемой задачи: для быстрого автокомплита в редакторе оптимальна легковесная и быстрая модель 7B, а для сложного рефакторинга архитектуры или генерации тестов требуется более глубокая модель 14B. В существующих оффлайн-инструментах смена модели требует либо полного закрытия и перезапуска IDE, либо ожидания до 30–60 секунд с потерей открытых вкладок и контекста сессии. Если переключение происходит с ошибкой, старая модель остается «висеть» в VRAM, блокируя загрузку новой и вызывая Out-Of-Memory.

### Формула Идеального Конечного Результата (ИКР / IFR)
Система выполняет горячую смену (Hot-Swap) активной модели прямо из статусной строки IDE или настроек за время $\le 4.0$ секунд: корректно завершает активный запрос, полностью выгружает веса старой модели из VRAM карты AMD RX 580, очищает буферы видеопамяти до базового уровня DWM ($<600$ МБ) и запускает новую GGUF-модель с предварительно рассчитанными параметрами оффлоада, не прерывая работу редактора кода и не требуя перезапуска приложения.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик пишет код в [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), активна модель `Qwen2.5-Coder-7B`.
- **When:** Пользователь кликает по названию модели в нижнем статус-баре и выбирает `Qwen2.5-Coder-14B-Instruct (Q4_K_M)`.
- **Then:** В статус-баре появляется анимированная плашка `«Горячая смена модели (выгрузка VRAM -> загрузка 14B)...»`, ядро Rust безопасно завершает предыдущий процесс `llama-server`, проверяет освобождение VRAM, стартует процесс с флагами гибридного оффлоада (16 слоев на GPU, 32 на CPU), опрашивает `/health` и через 3.2 секунды отображает бейдж `✅ Активна: Qwen 2.5 14B`, при этом все вкладки файлов и история чата остаются нетронутыми.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-HOTSWAP-001` | Менеджер регистрации локальных GGUF-моделей в SQLite | Must | [FEAT-SCR05-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-013-model-registry-hot-swap/README.md) |
| `REQ-HOTSWAP-002` | Механизм грациозной выгрузки старой модели и очистки VRAM | Must | [FEAT-SCR05-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-015-sidecar-supervisor-recovery/README.md) |
| `REQ-HOTSWAP-003` | Время полной горячей смены модели (Hot-Swap) $\le 4.0$ с | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-HOTSWAP-004` | Селектор модели в статус-баре с индикацией статуса | Should | [SCR-02-main-workspace.md](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md) |
| `REQ-HOTSWAP-005` | Предотвращение утечки VRAM между перезапусками процесса | Must | [reliability.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/reliability.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Hot-Swap Dispatcher & Model Registry)

#### Крейты и зависимости:
```toml
[dependencies]
tokio = { version = "1.40", features = ["full", "sync"] }
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
uuid = { version = "1.10", features = ["v4"] }
chrono = { version = "0.4", features = ["serde"] }
thiserror = "1.0"
tracing = "0.1"
```

#### Структуры данных и диспетчер смены модели (`src-tauri/src/inference/hot_swap.rs`):
```rust
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::Mutex;
use serde::{Deserialize, Serialize};
use crate::inference::sidecar::{LlamaSidecarSupervisor, LlamaServerConfig};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisteredModel {
    pub id: String,
    pub model_code: String,
    pub display_name: String,
    pub file_path: String,
    pub file_size_mb: u64,
    pub quant_type: String,
    pub total_layers: u32,
    pub default_offload_layers: u32,
    pub default_ctx_size: u32,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HotSwapProgressEvent {
    pub stage: HotSwapStage,
    pub elapsed_ms: u64,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum HotSwapStage {
    DrainingRequests,
    TerminatingPrevious,
    VerifyingVramClean,
    SpawningNewModel,
    HealthCheckReady,
    Failed,
}

pub struct ModelHotSwapDispatcher {
    supervisor: Arc<LlamaSidecarSupervisor>,
    active_model_id: Arc<Mutex<Option<String>>>,
}

impl ModelHotSwapDispatcher {
    pub fn new(supervisor: Arc<LlamaSidecarSupervisor>) -> Self {
        Self {
            supervisor,
            active_model_id: Arc::new(Mutex::new(None)),
        }
    }

    pub async fn execute_hot_swap(
        &self,
        new_model: RegisteredModel,
        threads: u32,
    ) -> Result<u64, String> {
        let start = Instant::now();

        // 1. Остановка текущей модели и освобождение VRAM
        self.supervisor.terminate_sidecar().await;

        // 2. Пауза для сброса буферов видеодрайвера AMD Adrenalin
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;

        // 3. Формирование новой конфигурации запуска
        let new_config = LlamaServerConfig {
            binary_path: "bin/llama-server.exe".into(),
            model_path: new_model.file_path,
            host: "127.0.0.1".into(),
            port: 11434,
            n_gpu_layers: new_model.default_offload_layers,
            ctx_size: new_model.default_ctx_size,
            batch_size: 512,
            threads,
            cache_type_k: "q8_0".into(),
            cache_type_v: "q8_0".into(),
        };

        // 4. Запуск нового процесса с ожиданием health
        self.supervisor.update_config_and_spawn(new_config).await?;

        let mut lock = self.active_model_id.lock().await;
        *lock = Some(new_model.id);

        let total_time_ms = start.elapsed().as_millis() as u64;
        Ok(total_time_ms)
    }
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/models.rs`):
```rust
use tauri::{AppHandle, State, Emitter};
use crate::inference::hot_swap::{ModelHotSwapDispatcher, RegisteredModel};
use crate::storage::db_manager::DatabaseManager;

#[tauri::command]
pub async fn cmd_get_registered_models(
    db: State<'_, DatabaseManager>,
) -> Result<Vec<RegisteredModel>, String> {
    let conn = db.get_global_conn()?;
    let mut stmt = conn.prepare("
        SELECT id, model_code, display_name, file_path, file_size_mb, 
               quant_type, total_layers, default_n_gpu_layers, default_ctx_size, is_active
        FROM model_registry
        WHERE deleted_at IS NULL
        ORDER BY display_name ASC
    ").map_err(|e| e.to_string())?;

    let rows = stmt.query_map([], |row| {
        Ok(RegisteredModel {
            id: row.get(0)?,
            model_code: row.get(1)?,
            display_name: row.get(2)?,
            file_path: row.get(3)?,
            file_size_mb: row.get(4)?,
            quant_type: row.get(5)?,
            total_layers: row.get(6)?,
            default_offload_layers: row.get(7)?,
            default_ctx_size: row.get(8)?,
            is_active: row.get::<_, i32>(9)? == 1,
        })
    }).map_err(|e| e.to_string())?;

    let mut result = Vec::new();
    for r in rows {
        result.push(r.map_err(|e| e.to_string())?);
    }
    Ok(result)
}

#[tauri::command]
pub async fn cmd_switch_active_model(
    app: AppHandle,
    dispatcher: State<'_, ModelHotSwapDispatcher>,
    db: State<'_, DatabaseManager>,
    model_id: String,
) -> Result<u64, String> {
    let models = cmd_get_registered_models(db.clone()).await?;
    let target = models.into_iter().find(|m| m.id == model_id)
        .ok_or_else(|| "Модель не найдена в реестре".to_string())?;

    // Выполнение Hot-Swap
    let duration_ms = dispatcher.execute_hot_swap(target.clone(), 10).await?;

    // Обновление active статуса в SQLite
    let conn = db.get_global_conn()?;
    conn.execute("UPDATE model_registry SET is_active = 0 WHERE is_active = 1;", [])
        .map_err(|e| e.to_string())?;
    conn.execute("UPDATE model_registry SET is_active = 1, updated_at = datetime('now') WHERE id = ?1;", [&model_id])
        .map_err(|e| e.to_string())?;

    // Уведомление UI о завершении смены
    app.emit("model-hot-swapped", serde_json::json!({
        "model_id": model_id,
        "display_name": target.display_name,
        "duration_ms": duration_ms
    })).map_err(|e| e.to_string())?;

    Ok(duration_ms)
}
```

---

### 3.2. Frontend Layer (React 19 & Status Bar Model Switcher)

#### UI-компонент быстрого селектора модели в статус-баре (`src/components/layout/StatusBarModelSwitcher.tsx`):
```tsx
import React, { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Cpu, RotateCw, Check, ChevronUp } from 'lucide-react';

interface ModelItem {
  id: string;
  model_code: string;
  display_name: string;
  quant_type: string;
  is_active: boolean;
}

export const StatusBarModelSwitcher: React.FC = () => {
  const [models, setModels] = useState<ModelItem[]>([]);
  const [activeModel, setActiveModel] = useState<ModelItem | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const fetchModels = async () => {
    try {
      const list = await invoke<ModelItem[]>('cmd_get_registered_models');
      setModels(list);
      const active = list.find((m) => m.is_active) || list[0] || null;
      setActiveModel(active);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchModels();

    const unlisten = listen('model-hot-swapped', () => {
      fetchModels();
      setIsSwitching(false);
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const handleSelectModel = async (model: ModelItem) => {
    if (model.id === activeModel?.id || isSwitching) return;
    setIsSwitching(true);
    setIsOpen(false);
    try {
      await invoke('cmd_switch_active_model', { modelId: model.id });
    } catch (e) {
      console.error('Ошибка горячей смены модели:', e);
      setIsSwitching(false);
    }
  };

  return (
    <div className="relative">
      <button
        onClick={() => !isSwitching && setIsOpen(!isOpen)}
        disabled={isSwitching}
        className="flex items-center gap-1.5 px-2 py-0.5 rounded hover:bg-slate-800 text-xs text-slate-300 font-mono transition-colors"
      >
        {isSwitching ? (
          <RotateCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />
        ) : (
          <Cpu className="w-3.5 h-3.5 text-emerald-400" />
        )}
        <span>{isSwitching ? 'Смена модели...' : activeModel?.display_name || 'Выбрать модель'}</span>
        <ChevronUp className={`w-3 h-3 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute bottom-7 left-0 w-64 bg-slate-900 border border-slate-800 rounded-lg shadow-xl p-1.5 flex flex-col gap-1 z-50">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold px-2 py-1">
            Локальные модели
          </span>
          {models.map((m) => (
            <button
              key={m.id}
              onClick={() => handleSelectModel(m)}
              className="flex items-center justify-between px-2.5 py-1.5 rounded hover:bg-slate-800 text-xs text-left text-slate-200 transition-colors"
            >
              <div className="flex flex-col">
                <span className="font-medium">{m.display_name}</span>
                <span className="text-[10px] text-slate-400 font-mono">{m.quant_type}</span>
              </div>
              {m.is_active && <Check className="w-4 h-4 text-emerald-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
```

---

### 3.3. Data & Storage
Таблица `model_registry` в `%APPDATA%\LocalGhost\app_state.db`:
```sql
CREATE TABLE IF NOT EXISTS model_registry (
    id TEXT PRIMARY KEY,
    model_code TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size_mb INTEGER NOT NULL,
    quant_type TEXT NOT NULL,
    total_layers INTEGER NOT NULL,
    default_n_gpu_layers INTEGER NOT NULL,
    default_ctx_size INTEGER NOT NULL DEFAULT 16384,
    kv_cache_quant TEXT NOT NULL DEFAULT 'q8_0',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT
);
```

---

### 3.4. Hardware & NFR Constraints
- **Длительность Hot-Swap:** Полный цикл выгрузки старого процесса и запуска нового с готовностью `/health` занимает $\le 4.0$ секунд.
- **Очистка VRAM:** Гарантированное освобождение видеопамяти до уровня $<600$ МБ перед спавном нового процесса для полного исключения OOM.
- **Целостность IDE:** Редактор Monaco, открытые вкладки, дерево файлов и терминалы не перезагружаются и не теряют фокус.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Название модели отображается в статус-баре, выпадающий список скрыт | Клик для открытия меню выбора модели |
| `loading` | Чтение списка моделей из SQLite реестра | Ожидание |
| `partial/streaming` | Процесс Hot-Swap активен, спиннер вращается в статус-баре | Блокировка повторного вызова смены модели |
| `success/ready` | Новая модель загружена, бейдж активности обновлен | Продолжение написания кода с новой моделью |
| `empty` | В реестре нет зарегистрированных моделей | Кнопка «Открыть Model Hub для загрузки» |
| `validation_error` | Файл весов выбранной модели удален с диска | Уведомление об ошибке, возврат к старой модели |
| `system_error` | Сбой запуска новой модели (сбой Vulkan) | Автоматический откат к предыдущей рабочей модели |
| `disabled` | Селектор отключен во время активной потоковой генерации | Ожидание завершения генерации или отмена `Esc` |
| `retry` | Повторная попытка запуска при сбое health-чека | Автоповтор через 500 мс |
| `cancel` | Пользователь закрыл меню без выбора | Закрытие попапа |
| `recovery` | Автовосстановление активной модели после перезапуска приложения | Считывание флага `is_active = 1` из SQLite |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/hot_swap_test.rs`:**
  - Тест выгрузки дочернего процесса `kill` и проверка освобождения ресурсов.
  - Тест обновления статусов `is_active` в SQLite.

### 5.2. Интеграционные тесты
- Физический тест Hot-Swap на стенде с AMD Radeon RX 580:
  - Переключение с `Qwen2.5-Coder-7B` на `Qwen2.5-Coder-14B`.
  - Замер времени переключения ($\le 4.0$ с).
  - Контроль показаний видеопамяти до и после переключения.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Горячая смена модели выполняется без перезапуска окна приложения и потери несохраненного кода.
- [ ] **AC-2:** Время между выбором модели и готовностью инференса не превышает 4.0 секунд.
- [ ] **AC-3:** Перед запуском новой модели VRAM полностью очищается до базового уровня ОС.
- [ ] **AC-4:** Текущая активная модель корректно сохраняется в SQLite таблице `model_registry`.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test hot_swap_test
# Запуск сквозного сценария Hot-Swap
cargo run --bin hot_swap_runner -- "qwen2.5-coder-7b" "qwen2.5-coder-14b"
# Ожидаемый вывод:
# [Hot-Swap] Terminating active llama-server... Done (420ms)
# [Hot-Swap] VRAM cleaned: 540 MB used.
# [Hot-Swap] Spawning qwen2.5-coder-14b (16 layers offloaded)...
# [Hot-Swap] Health OK in 2.6s. Total Hot-Swap time: 3.32s. PASSED
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `ModelHotSwapDispatcher` реализован и протестирован в ядре Rust.
- [ ] Селектор модели в строке состояния (`StatusBarModelSwitcher`) интегрирован в экран [SCR-02](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md).
- [ ] Протестирована смена моделей на физической RX 580 со временем $<4.0$ с.
- [ ] Вся документация в [FEAT-SCR05-013](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-013-model-registry-hot-swap/README.md) синхронизирована с кодом.