# TASK-019: Аппаратный статус-бар (телеметрия RX 580 VRAM, RAM, т/с, щит, статус Git) и мост фиксации ошибок агента в базу знаний при откате чекпоинта

> **Статус:** ✅ IMPLEMENTED (Road Map 3.0 / Phase 2)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-04: Панель истории чекпоинтов и отката](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md), [SCR-05: Автотюнер аппаратных ресурсов](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md), [SCR-06: База знаний и адаптивная память](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md), [SCR-09: Панель контроля версий Git](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md)  
> **Связанные фичи:**  
> - [FEAT-SCR02-010: Аппаратный статус-бар и телеметрия инференса](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/README.md)  
> - [FEAT-SCR04-009: Мост обучения на ошибках и экспорта в Git](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-009-error-learning-git-bridge/README.md)  
> **Киллер-фичи:** Синергия Киллер-фичи №1 (Shield), Киллер-фичи №2 (Active Memory) и Киллер-фичи №4 (Checkpoints)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/design-system/SKILL.md](file:///k:/New%20project%20IDE/Skills/design-system/SKILL.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-019-telemetry-bar-error-bridge.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Аппаратная слепота:** Разработчики, эксплуатирующие локальные квантованные нейросети на потребительских GPU (AMD Radeon RX 580 8GB), не имеют непрерывного визуального контроля за остатком видеопамяти и скоростью генерации. Переполнение VRAM приводит к зависанию оконного менеджера Windows DWM (черный экран) или аварийному завершению процесса.
2. **Амнезия ошибок:** При откате некорректного кода нейросети разработчик теряет контекст сбоя. В следующем запросе модель с высокой вероятностью повторяет ту же архитектурную ошибку, заставляя человека ходить по кругу.

### Формула Идеального Конечного Результата (ИКР / IFR)
1. Компактная статусная строка высотой 26 px в реальном времени с нагрузкой на CPU $\le 0.2\%$ отображает VRAM RX 580 с цветовым предупреждением (>7000 МБ для 1080p / >6600 МБ для 4K), сглаженную скорость генерации (т/с), статус сетевой изоляции Air-Gapped Shield и Git-ветку с переходом к настройкам в 1 клик.
2. При откате любого кода, сгенерированного AI, система за $<200$ мс предлагает зафиксировать антипаттерн в таблице `learned_rules` (`project.db`) с векторизацией в `sqlite-vec`, предотвращая рецидив ошибки, а также позволяет экспортировать удачный снимок в Git-коммит или `.patch`.

### Пользовательский Playback сценарий (Given / When / Then)
- **Сценарий А (Телеметрия):**
  - **Given:** В IDE идет активный стриминг ответа локальной модели Qwen 2.5 Coder 7B.
  - **When:** Пользователь бросает взгляд на статус-бар внизу экрана.
  - **Then:** Виджет отображает `⚡ 31.8 t/s`, индикатор VRAM окрашен в спокойный изумрудный цвет `VRAM: 5.4 / 8.0 ГБ (67%)`, бейдж `🛡️ 100% Local (0 B/s)` подтверждает изоляцию, а клик по VRAM мгновенно открывает экран калибровки [SCR-05](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md).
- **Сценарий Б (Мост ошибок):**
  - **Given:** Разработчик нажал `Ctrl+Alt+Z` и откатил изменения AI-агента.
  - **When:** Откат успешно завершен за $<80$ мс.
  - **Then:** Появляется диалог: *«Обучить интеллект на этой ошибке?»*. Разработчик выбирает пресет *«Нарушена строгая типизация (any запрещен)»* и нажимает «Запомнить правило». Система за $\le 180$ мс сохраняет правило в `learned_rules.json`, индексирует эмбеддинг через `sqlite-vec` на CPU AVX2 и подтверждает добавление в системный контекст `@rules`.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-BAR-001` | Нижний аппаратный статус-бар фиксированной высоты 26 px | Must | [FEAT-SCR02-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/README.md) |
| `REQ-BAR-002` | Опрос метрик VRAM RX 580 (Vulkan 1.3), RAM и скорости инференса (т/с) с нагрузкой $\le 0.2\%$ CPU | Must | [detail-hardware-telemetry-bar.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/detail-hardware-telemetry-bar.md) |
| `REQ-BAR-003` | Индикатор сетевой изоляции Air-Gapped Shield (`100% Local / 0 B/s`) | Must | [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) |
| `REQ-BRG-001` | Автоматический диалог фиксации правила при откате снимка автора `AI_AGENT` | Must | [FEAT-SCR04-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-009-error-learning-git-bridge/README.md) |
| `REQ-BRG-002` | Запись антипаттерна в `learned_rules` и векторизация `sqlite-vec` $\le 200$ мс | Must | [detail-rules-git-bridge-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-009-error-learning-git-bridge/detail-rules-git-bridge-flow.md) |
| `REQ-BRG-003` | Экспорт чекпоинта в Git-коммит (Staging `git add` + Commit) и генерация unified `.patch` | Should | [detail-rules-git-bridge-flow.md](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-009-error-learning-git-bridge/detail-rules-git-bridge-flow.md) |
| `REQ-NFR-PERF` | Нагрузка на CPU таймера телеметрии $\le 0.2\%$, обновление координат каретки $\le 16$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `sysinfo` — опрос системной памяти RAM и загрузки процессора Xeon E5-2630 v4.
- `ash` / `vulkano` — опрос расширения `VK_EXT_memory_budget` для точного получения свободного и занятого пула видеопамяти AMD Radeon RX 580 без лагов графики.
- `rusqlite` — выполнение вставок в `learned_rules` и чтение Zstd-дельта блоков для экспорта в Git.
- `git2` (libgit2) — добавление файлов в индекс Git и формирование коммита.

#### Rust-структуры:
```rust
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LiveTelemetryDto {
    pub vram_used_mb: u64,
    pub vram_total_mb: u64,
    pub vram_warning_threshold_mb: u64,
    pub is_vram_critical: bool,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub tokens_per_second_ema: f32,
    pub is_generating: bool,
    pub air_gapped_shield_ok: bool,
    pub git_branch: Option<String>,
    pub git_dirty_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateRuleFromErrorPayload {
    pub project_id: Uuid,
    pub checkpoint_id: Uuid,
    pub rule_title: String,
    pub anti_pattern_instruction: String,
    pub examples_bad: Option<String>,
    pub examples_good: Option<String>,
    pub category: String, // "antipattern-rollback"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportGitCommitPayload {
    pub project_id: Uuid,
    pub checkpoint_id: Uuid,
    pub commit_message: String,
    pub author_name: String,
    pub author_email: String,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/telemetry_bridge.rs`):
```rust
#[tauri::command]
pub async fn cmd_telemetry_get_current() -> Result<LiveTelemetryDto, String>;

#[tauri::command]
pub async fn cmd_bridge_save_error_rule(
    payload: CreateRuleFromErrorPayload
) -> Result<Uuid, String>;

#[tauri::command]
pub async fn cmd_bridge_export_to_git_commit(
    payload: ExportGitCommitPayload
) -> Result<String, String>; // возвращает git commit sha

#[tauri::command]
pub async fn cmd_bridge_generate_unified_patch(
    project_id: String,
    checkpoint_id: String,
) -> Result<String, String>; // возвращает unified diff текст
```

#### Асинхронный таймер телеметрии (Tokio Background Loop):
```rust
// Выполняется с интервалом 1000 мс в Tokio worker thread
pub async fn run_telemetry_loop(app_handle: tauri::AppHandle) {
    let mut interval = tokio::time::interval(tokio::time::Duration::from_millis(1000));
    loop {
        interval.tick().await;
        let metrics = query_hardware_and_git().await;
        let _ = app_handle.emit("telemetry-tick", metrics);
    }
}
```

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Дерево компонентов:
- `WorkspaceStatusBar.tsx` (`src/components/layout/WorkspaceStatusBar.tsx`): Нижняя панель высотой 26 px с грид-разметкой (левая секция — Git и Shield, центр — каретка и язык, правая — VRAM, скорость инференса и статус AI).
- `VramIndicatorWidget.tsx`: Виджет видеопамяти с прогресс-баром:
  - Зеленый: $< 6500$ МБ
  - Янтарный: $6500–7200$ МБ (предупреждение)
  - Красный: $> 7200$ МБ (опасность OOM)
- `InferenceSpeedWidget.tsx`: Динамический бейдж `⚡ 32.4 t/s` со сглаживанием EMA при генерации.
- `AirGappedShieldBadge.tsx`: Зеленый щит `🛡️ 100% Local`, клик открывает отчет о сокетах.
- `PostRollbackLearnModal.tsx`: Всплывающее окно после отката с радио-кнопками типовых антипаттернов и полем ввода правила.

#### Zustand Store (`src/stores/telemetryStore.ts`):
```typescript
interface TelemetryState {
  vramUsedMb: number;
  vramTotalMb: number;
  isVramWarning: boolean;
  tokensPerSecEma: number;
  isGenerating: boolean;
  shieldOk: boolean;
  gitBranch: string | null;
  editorCursor: { line: number; column: number };
  activeLanguage: string;

  setCursorPosition: (line: number, column: number) => void;
  setActiveLanguage: (lang: string) => void;
  updateFromTelemetryTick: (dto: LiveTelemetryDto) => void;
  openHardwareAutoTuner: () => void;
  openGitPanel: () => void;
}
```

---

### 3.3. Data & Storage (SQLite DDL)

Регистрация выученного правила в `<project_root>\.localghost\project.db`:
```sql
-- Добавление правила антипаттерна при откате
INSERT INTO learned_rules (
    id, project_id, user_id, rule_code, title, category, priority,
    instruction, examples_bad, examples_good, source_type, created_at
) VALUES (
    $id, $project_id, $user_id, $code, $title, 'antipattern-rollback', 'STRICT',
    $instruction, $examples_bad, $examples_good, 'auto_learned_rollback', datetime('now')
);

-- Запись события обучения в usage_events
INSERT INTO usage_events (
    id, user_id, project_id, event_type, status, created_at
) VALUES (
    $id, $user_id, $project_id, 'diff_review', 'done', datetime('now')
);
```

---

### 3.4. Hardware & NFR Constraints
- **Нагрузка на CPU:** Опрос метрик раз в секунду потребляет $\le 0.15\%$ CPU Intel Xeon E5-2630 v4.
- **Порог VRAM:** При превышении 7000 МБ для 1080p (или 6600 МБ для 4K) интерфейс предупреждает разработчика за 500 мс до риска OOM.
- **Векторизация правила:** Векторизация антипаттерна через `sqlite-vec` и `nomic-embed-text` занимает $\le 180$ мс на CPU AVX2.
- **Обновление каретки:** Координаты строки и колонки (`Ln 42, Col 12`) обновляются через легковесный эвент Monaco с дебаунсом 16 мс.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Статус-бар в штатном режиме, зеленый маркер `🟢 Ready`, нагрузка VRAM в норме | Клик по виджетам, переход в SCR-05, SCR-09 |
| `loading` | Первичная инициализация соединения с драйвером Vulkan при старте IDE | Отображение серых бейджей телеметрии ($\le 100$ мс) |
| `partial/streaming` | Идет активный инференс модели: бейдж `⚡ 32.1 t/s` мерцает синим | Контроль скорости и расхода видеопамяти |
| `success/ready` | Правило об ошибке сохранено в базу знаний; бейдж `🧠 Правило добавлено в @rules` | Продолжение редактирования |
| `empty` | Git-репозиторий не инициализирован в проекте | Виджет Git отображает бейдж `Git: Отсутствует` (клик предлагает `git init`) |
| `validation_error` | Попытка сохранить правило обучения с пустым описанием ошибки | Подсветка поля ввода красной рамкой |
| `system_error` | Локальный AI сайдкар аварийно завершился | Красный индикатор `🔴 AI Engine Offline` с кнопкой «Перезапустить» |
| `disabled` | Мост Git-коммита заблокирован при наличии неразрешенных merge-конфликтов | Отображение замка на кнопке создания коммита |
| `retry` | Автоматический перезапуск фонового опросника телеметрии при сбое Vulkan API | Переинициализация через 1000 мс |
| `cancel` | Пользователь закрыл диалог обучения на ошибке кнопкой «Пропустить» | Возврат в редактор без фиксации правила |
| `recovery` | VRAM близка к лимиту (>7200 МБ) | Янтарная пульсация и предложение в 1 клик выгрузить KV-кэш |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/telemetry_bridge_test.rs`:**
  - Тест корректности выборки VRAM через Vulkan `VK_EXT_memory_budget`.
  - Тест генерации унифицированного diff-патча для чекпоинта (`cmd_bridge_generate_unified_patch`).
  - Тест создания коммита в Git через `libgit2`.
- **Vitest `src/stores/telemetryStore.test.ts`:**
  - Тест экспоненциального сглаживания скорости токенов (EMA).
  - Тест смены флага `isVramWarning` при превышении порога 7000 МБ.

### 5.2. Интеграционные тесты
- Сквозной цикл: выполнение отката AI-снимка $\to$ вызов моста `cmd_bridge_save_error_rule` $\to$ проверка появления записи в `learned_rules` $\to$ проверка доступности правила в системном контексте `@rules`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Фоновый цикл опроса телеметрии потребляет не более 0.2% CPU Intel Xeon E5-2630 v4.
- [x] **AC-2:** Показания VRAM точно соответствуют физическому расходу видеопамяти AMD Radeon RX 580.
- [x] **AC-3:** Виджет Air-Gapped Shield подтверждает статус `100% Local (0 B/s)` без внешних сетевых вызовов.
- [x] **AC-4:** После отката сгенерированного AI кода диалог обучения появляется за время $\le 50$ мс.
- [x] **AC-5:** Сохранение правила об ошибке в базу знаний и его векторизация завершается за время $\le 200$ мс.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test -j 2 --test telemetry_bridge_test
# test result: ok. 4 passed; 0 failed; finished in 1.80s

npm test -- --run
# Test Files  39 passed (39)
# Tests  230 passed (230)
```

---

## 6. Definition of Done (DoD)

- [x] Нижний аппаратный статус-бар высотой 26 px (`WorkspaceStatusBar.tsx`) сверстан и интегрирован в `MainWorkspace`.
- [x] Rust-бэкенд транслирует телеметрию железа и статус Git-ветки через команду `cmd_telemetry_get_current`.
- [x] Мост обучения на ошибках (`PostRollbackLearnModal.tsx`) интегрирован с доменом контрольных точек и базой знаний `learned_rules`.
- [x] Экспорт снимков в Git-коммиты (`cmd_bridge_export_to_git_commit`) и unified `.patch` (`cmd_bridge_generate_unified_patch`) реализован и протестирован.
- [x] 100% тестов пройдены, артефакты занесены в Evidence Ledger.
