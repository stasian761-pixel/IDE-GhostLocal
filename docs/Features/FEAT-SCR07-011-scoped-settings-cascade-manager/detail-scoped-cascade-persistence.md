# [FEAT-SCR07-011-SUB] Детальный протокол двухуровневой конфигурации и атомарной записи

> Родительская фича: [← FEAT-SCR07-011: Двухуровневый менеджер конфигурации](./README.md)

---

## 1. Назначение (Purpose)

Настоящий документ регламентирует внутреннюю архитектуру подсистемы конфигурации LocalGhost IDE: алгоритм глубокого каскадного слияния (Deep Cascade Merge) глобального и проектного скоупов, протокол безопасной атомарной перезаписи файлов на диске под Windows x64, схему валидации Zod и механизм восстановления при повреждении JSON.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `user_settings`: таблица `app_settings` в `%APPDATA%\LocalGhost\app_state.db` (DDL-01) и экспортный файл `settings.json`.
  - `workspace_settings`: таблица `workspace_settings` в `<active_workspace>\.localghost\project.db` (DDL-01) и файл `.localghost/settings.json`.
  - `mutation_payload`: `{ scope: 'user' | 'workspace', key_path: string, value: unknown, is_sensitive?: boolean }`.
- **Выходные данные (Outputs):**
  - `effective_settings`: Итоговый объект объединенных настроек для клиентского Zustand-стора.
  - `scoped_diff`: Метаданные о том, какие ключи переопределены в проекте (`is_overridden: boolean`).
  - `persist_result`: `{ success: boolean, written_bytes: number, hash: string }`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий чтения и применения настроек:
1. **Инициализация ядра:** Rust-сервис проверяет наличие `%APPDATA%\LocalGhost\settings.json`. Если отсутствует — создает из встроенного `default_settings.json`.
2. **Аудит проекта:** Если открыт каталог рабочей области, проверяется `.localghost/settings.json`.
3. **Глубокое слияние (Cascade Merge):** Локальные параметры рекурсивно накладываются на глобальные. Вычисляется карта источников (`origin_map`).
4. **Zod/Serde валидация:** Проверка соответствия типов и числовых диапазонов.
5. **Шифрование чувствительных секретов (Windows DPAPI):** Поля с флагом `is_sensitive = 1` (токены Hugging Face `hf_...`, Git PAT) шифруются через Win32 `CryptProtectData` перед записью в SQLite/диск и расшифровываются `CryptUnprotectData` только in-memory при авторизации запросов. Хранение секретов в открытом виде строго ЗАПРЕЩЕНО.
6. **Трансляция в UI:** Отправка эффективного состояния во фронтенд через событие или возврат вызова `load_effective_settings` (чувствительные ключи маскируются).

### ASCII-диаграмма каскадного слияния и атомарного сохранения:
```text
┌────────────────────────────────┐     ┌───────────────────────────────┐
│ User Scope (%APPDATA%)         │     │ Workspace Scope (.localghost) │
│ settings.json                  │     │ settings.json (Опционален)    │
└───────────────┬────────────────┘     └───────────────┬───────────────┘
                │                                      │
                ▼                                      ▼
       ┌─────────────────┐                    ┌─────────────────┐
       │ ⚙ Чтение и JSON │                    │ ⚙ Чтение и JSON │
       │   парсинг (Rust)│                    │   парсинг (Rust)│
       └────────┬────────┘                    └────────┬────────┘
                │                                      │
                └───────────────┐      ┌───────────────┘
                                ▼      ▼
                     ┌────────────────────────────┐
                     │ 🔀 Deep Cascade Merger     │
                     │ (Workspace overrides User) │
                     └─────────────┬──────────────┘
                                   │
                                   ▼
                     < Валидация Zod/Serde? >───[ошибка]──→ ⚠️ Создать .corrupted.json
                                   │                          и взять дефолты
                                  [да]
                                   │
                     ┌─────────────▼──────────────┐
                     │ 🚀 Effective Zustand Store │
                     │ + Карта переопределений    │
                     └─────────────┬──────────────┘
                                   │
                           [Правка в UI]
                                   │
                                   ▼
                     ┌────────────────────────────┐
                     │ 💾 Запись во временный файл│
                     │    .settings.json.tmp      │
                     └─────────────┬──────────────┘
                                   │
                                   ▼
                     ┌────────────────────────────┐
                     │ 🔒 Win32 MoveFileExW       │
                     │ (Атомарная замена файла)   │
                     └────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Алгоритм глубокого каскадного слияния (Deep Cascade Merge)
1. Базовым объектом является результирующий снимок дефолтных значений IDE.
2. На него накладываются глобальные пользовательские настройки (`User Scope`).
3. При открытом проекте поверх накладываются только явно объявленные ключи из `.localghost/settings.json`.
4. Если пользователь удаляет или сбрасывает проектную настройку, ключ удаляется из `.localghost/settings.json`, и значение реактивно откатывается к глобальному.

### 4.2. Протокол атомарной записи на диске (Windows x64)
Во избежание повреждения конфигурации при сбое питания или падении процесса:
1. Сериализованный JSON записывается в файл `<path>.tmp` в той же директории (гарантия одного тома диска).
2. Выполняется вызов `FlushFileBuffers` для сброса кэша контроллера SSD.
3. Выполняется нативный системный вызов Windows `MoveFileExW` с флагами `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO контракты:
```typescript
export interface AppSettings {
  version: number;
  editor: EditorConfig;
  ai: AiConfig;
  hardware: HardwareConfig;
  security: SecurityConfig;
  checkpoints: CheckpointsConfig;
  memory: MemoryConfig;
  terminal: TerminalConfig;
}

export interface ScopedSettingValue<T> {
  value: T;
  scope: 'user' | 'workspace' | 'default';
  isOverriddenInWorkspace: boolean;
  defaultValue: T;
}

export interface UpdateSettingPayload {
  targetScope: 'user' | 'workspace';
  path: string; // например: "editor.fontSize" или "ai.temperature"
  value: unknown;
}
```

### Tauri Rust Command сигнатуры:
```rust
#[tauri::command]
pub async fn load_effective_settings(
    workspace_path: Option<String>
) -> Result<EffectiveSettingsResponse, String>;

#[tauri::command]
pub async fn save_setting_key(
    target_scope: String,
    workspace_path: Option<String>,
    key_path: String,
    value: serde_json::Value
) -> Result<bool, String>;

#[tauri::command]
pub async fn reset_scope_key(
    target_scope: String,
    workspace_path: Option<String>,
    key_path: String
) -> Result<bool, String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код / Тип ошибки | Причина возникновения | Реакция системы / UI | Сценарий восстановления |
|---|---|---|---|
| `JSON_PARSE_ERROR` | Повреждение файла пользователем в стороннем блокноте | Алерт в шапке окна настроек | Создается копия `.corrupted.json`, подгружаются дефолтные значения |
| `ACCESS_DENIED` | Файл заблокирован антивирусом или открыт монопольно | Тост-уведомление об ошибке прав | Ретрай через 200 мс с экспоненциальной задержкой (до 3 раз) |
| `INVALID_SCHEMA_KEY` | Устаревший или неизвестный параметр после обновления | Логирование предупреждения | Неизвестный ключ сохраняется в секцию `unknown_keys` без падения |
| `DISK_FULL` | На диске C: или целевом томе 0 байт свободного места | Модальное окно ошибки сохранения | Запрет на закрытие окна настроек до освобождения места |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Закрытие проекта во время открытых настроек):** Пользователь закрыл рабочую область → UI мгновенно блокирует вкладку «Рабочая область» и переключается на «Пользовательские (Глобальные)».
- **Кейс 2 (Параллельная правка внешним редактором):** Файл `settings.json` изменен через VS Code → Rust FileWatcher перехватывает событие и обновляет Zustand-стор за <15 мс.
- **Кейс 3 (Сброс к дефолтам):** Пользователь нажимает «Сбросить все настройки» → запрашивается явное подтверждение с созданием резервного снимка текущей конфигурации в `%APPDATA%\LocalGhost\backups\`.
