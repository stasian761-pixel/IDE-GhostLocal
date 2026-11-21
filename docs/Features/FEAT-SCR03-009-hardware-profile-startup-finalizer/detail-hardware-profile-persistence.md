# [FEAT-SCR03-009-SUB] Детальная спецификация генератора профиля и финализатора старта

> Родительская фича: [← FEAT-SCR03-009 Генератор аппаратного профиля и финализатор старта](./README.md)  
> Экран: [SCR-03: Мастер первичной настройки (Шаг 5)](../../Screens/SCR-03-setup-wizard-screen.md)

---

## 1. Назначение (Purpose)
Специфицирует структуру и схему файла конфигурации `hardware_profile.json`, протокол атомарной записи на файловую систему Windows, фиксацию завершения мастера в локальной базе данных SQLite, а также архитектуру диспетчера маршрутизации при переходе к разработке.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Данные GPU и CPU (из [FEAT-SCR03-006](../FEAT-SCR03-006-hardware-audit-engine-validator/README.md)).
  - Параметры выбранной модели и квантования (из [FEAT-SCR03-007](../FEAT-SCR03-007-model-selector-vram-calculator/README.md)).
  - Результаты Smoke-бенчмарка (из [FEAT-SCR03-008](../FEAT-SCR03-008-inference-smoke-benchmark/README.md)).
  - Выбранное пользователем действие старта (`'welcome' | 'open_folder' | 'create_project' | 'tuner'`).
- **Выходные данные (Outputs):**
  - Записанный файл `%APPDATA%\LocalGhost\hardware_profile.json`.
  - Запись в таблице SQLite `app_settings` (`wizard_completed = 1`).
  - Системное событие `wizard-finished` и навигация в [SCR-01](../../Screens/SCR-01-welcome-screen.md), [SCR-02](../../Screens/SCR-02-main-workspace.md) или [SCR-13](../../Screens/SCR-13-project-wizard.md).

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### ASCII-диаграмма сохранения профиля и диспетчеризации старта:
```text
┌─────────────────────────────────┐
│ Завершение Шага 4 (Тест OK)     │
└───────────────┬─────────────────┘
                │
                ▼
┌─────────────────────────────────┐
│ Сборка объекта HardwareProfile  │
└───────────────┬─────────────────┘
                │
                ▼
┌─────────────────────────────────┐
│ ⚙ Атомарная запись на диск      │ ──> Запись в .tmp -> rename в hardware_profile.json
└───────────────┬─────────────────┘
                │
                ▼
┌─────────────────────────────────┐
│ ⚙ SQLite: wizard_completed = 1  │ ──> UPDATE app_settings WHERE key = 'wizard'
└───────────────┬─────────────────┘
                │
                ▼
┌─────────────────────────────────┐
│ Отображение Шага 5 (Итоги)      │
└───────────────┬─────────────────┘
                │
     < Выбор действия юзером >
                │
   ┌────────────┼───────────────────────────┐
   │            │                           │
   ▼            ▼                           ▼
[Лаунчер]   [Открыть папку]             [Новый проект]
   │            │ (диалог выбора)           │
   │            ▼                           │
   │        [SCR-02: Workspace]             │
   │                                        │
   ▼                                        ▼
[SCR-01: Welcome]                       [SCR-13: Project Wizard]
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Протокол атомарной записи на диск (Atomic Write Protocol)
Во избежание повреждения конфигурационного файла при внезапном сбое питания или падении процесса:
1. Конфигурация сериализуется в JSON-строку с форматированием (отступы 2 пробела).
2. Создается временный файл `%APPDATA%\LocalGhost\hardware_profile.json.tmp`.
3. Данные записываются во временный файл и сбрасываются на физический накопитель через системный вызов `std::fs::File::sync_all()`.
4. Временный файл атомарно замещает целевой через `std::fs::rename()`.

### 4.2. Обновление таблиц аппаратных профилей и настроек SQLite
В базе данных `app_state.db` выполняются канонические запросы в таблицы `hardware_profiles` (DDL-05) и `app_settings` (DDL-01):
```sql
-- Обновление утвержденного профиля железа в SQLite app_state.db (таблица hardware_profiles)
INSERT INTO hardware_profiles (
    id, user_id, gpu_name, profile_name, gpu_vram_total_mb, gpu_vram_usable_mb,
    ram_total_mb, cpu_threads, cpu_has_avx2, custom_ngl, context_window,
    batch_size, ubatch_size, is_active, created_at, updated_at
) VALUES (
    gen_random_uuid(), :user_id, 'AMD Radeon RX 580', 'RX 580 8GB + Xeon 24GB (Vulkan)',
    8192, 7300, 24576, 20, 1, 28, 16384, 512, 256, 1,
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
) ON CONFLICT (user_id, profile_name) DO UPDATE SET
    gpu_vram_usable_mb = 7300,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

INSERT INTO app_settings (id, user_id, setting_key, setting_value_json, scope, created_at, updated_at)
VALUES (
    gen_random_uuid(),
    :user_id,
    'wizard_completed',
    'true',
    'global',
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
)
ON CONFLICT(user_id, setting_key) DO UPDATE SET 
    setting_value_json = 'true',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### Полный формат выходного файла `hardware_profile.json`:
```json
{
  "version": "1.0.0",
  "configured_at": "2026-11-14T20:20:00Z",
  "gpu": {
    "model": "AMD Radeon RX 580 Series",
    "vram_total_mb": 8192,
    "backend": "vulkan",
    "driver_version": "Vulkan 1.3.268",
    "n_gpu_layers": 99
  },
  "cpu": {
    "model": "Intel Xeon E5-2630 v4",
    "cores": 10,
    "threads_total": 20,
    "threads_ai": 8,
    "has_avx2": true
  },
  "model": {
    "active_file": "K:\\New project IDE\\models\\qwen2.5-coder-7b-instruct-q4_k_m.gguf",
    "context_size": 16384,
    "flash_attention": true,
    "kv_quant": "q8_0"
  },
  "benchmark": {
    "ttft_ms": 138,
    "tokens_per_sec": 32.4
  },
  "security": {
    "host": "127.0.0.1",
    "port": 8080,
    "air_gapped": true
  }
}
```

### TypeScript-интерфейс объекта сохранения:
```typescript
export interface HardwareProfilePersistenceDto {
  version: string;
  configuredAt: string;
  gpu: {
    model: string;
    vramTotalMb: number;
    backend: 'vulkan' | 'cpu';
    driverVersion: string;
    nGpuLayers: number;
  };
  cpu: {
    model: string;
    cores: number;
    threadsTotal: number;
    threadsAi: number;
    hasAvx2: boolean;
  };
  model: {
    activeFile: string;
    contextSize: number;
    flashAttention: boolean;
    kvQuant: string;
  };
  benchmark: {
    ttftMs: number;
    tokensPerSec: number;
  };
  security: {
    host: '127.0.0.1';
    port: number;
    airGapped: boolean;
  };
}
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Ошибка | Причина | Поведение интерфейса | Сценарий восстановления |
|---|---|---|---|
| `WRITE_PERMISSION_DENIED` | Запрет на запись в `%APPDATA%` | Алерт с ошибкой прав доступа | Сохранение профиля в локальную папку `userData/` приложения |
| `DISK_SPACE_EXHAUSTED` | Нет свободного места на диске C: | Модальное окно предупреждения | Пользователь освобождает место, клик «Повторить запись» |
| `SQLITE_BUSY` | База данных заблокирована другим процессом | Автоматический ретрай через 50 мс (до 5 попыток) | При неудаче профиль пишется в JSON, флаг SQLite откладывается |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Пользователь выбрал «Сразу открыть папку», но отменил диалог Windows):** Визард остается на Шаге 5, приложение не зависает и не закрывается, пользователь может кликнуть другую кнопку.
- **Кейс 2 (Повторный запуск визарда после сброса настроек):** Если пользователь ранее сбросил профиль через [SCR-07](../../Screens/SCR-07-settings-modal.md), поля мастера предзаполняются текущими данными из старого `hardware_profile.json` для ускорения повторного прохождения.
- **Кейс 3 (Параллельный запуск двух копий IDE):** Приложение контролирует синглтон-блокировку через `tauri-plugin-single-instance`.
