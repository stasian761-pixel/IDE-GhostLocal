# [FEAT-SCR09-021-SUB] Алгоритмы детекции утечек секретов (Pre-Commit Shield) и контролируемый шлюз удаленной синхронизации

> Родительская фича: [← FEAT-SCR09-021 Сетевой шлюз удаленной синхронизации и Pre-Commit сканер секретов](./README.md)  
> Экран: [SCR-09: Панель контроля версий Git GUI](../../Screens/SCR-09-git-gui-panel.md)

---

## 1. Назначение (Purpose)

Документ описывает реализацию двух уровней защиты данных в LocalGhost IDE:
1. **Pre-Commit Secret Scanner:** Автоматический аудит индексированных строк перед формированием Git-коммита для предотвращения утечки токенов, ключей и паролей.
2. **Controlled Remote Sync Gateway:** Политика контролируемых сетевых запросов (Push/Pull/Fetch) с явным модальным подтверждением, аудитом целевых хостов и моментальным разрывом соединений в строгом режиме 100% Air-Gapped.

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - `staged_diff`: unified diff индексированных файлов (`string`).
  - `remote_url`: URL удаленного репозитория Git (`string`, например, `git@github.com:org/repo.git`).
  - `action_type`: тип сетевого действия (`'fetch' | 'pull' | 'push'`).
- **Выходные данные (Outputs):**
  - `ScanSecretVerdict`: вердикт сканера (`clean: boolean`, список найденных секретов `SecretMatch[]`).
  - `SyncResult`: статус завершения сетевой операции (`bytes_transferred`, `status_code`, `duration_ms`).

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий сканирования и коммита:
1. **Попытка коммита:** Пользователь нажимает `[ ✓ Зафиксировать ]` (`Ctrl+Enter`).
2. **Сканирование строк:** Rust Core обходит добавленные строки (`+`). Проверяются сигнатуры и энтропия Шенона.
3. **Развилка:**
   - Если найден секрет → Коммит блокируется, всплывает красный алерт с указанием файла и номера строки.
   - Если чисто → Вызывается `libgit2::commit`, коммит успешно записывается.

### ASCII-диаграмма сканера секретов и шлюза синхронизации:
```text
┌─────────────────────────┐
│ Клик [✓ Зафиксировать]  │
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐     < Найден секрет / .env? >──[да]──→ БЛОКИРОВКА КОММИТА
│ ⚙ Регулярки + Энтропия  │ ──→          │                         [🛡️ В .gitignore]
│   (Шенон > 4.5, <15 мс) │             [нет]
└─────────────────────────┘              ↓
                                ┌─────────────────────────────────┐
                                │ ⚙ libgit2::commit (Успех)       │
                                └────────────────┬────────────────┘
                                                 │
                                                 ▼
┌─────────────────────────┐     ┌─────────────────────────────────┐
│ Запрос [📤 Push / Pull] │ ──→ │ 🛡️ Модальное окно Shield:       │
└─────────────────────────┘     │   "Разрешить сокет к github?"   │
                                └────────────────┬────────────────┘
                                                 │
                                           [Подтверждено]
                                                 ↓
                                ┌─────────────────────────────────┐
                                │ ⚙ Открытие сокета → Передача    │
                                │   → Мгновенное закрытие сокета  │
                                └─────────────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и сигнатуры (Detailed Rules)

### 4.1. Реестр сигнатур секретов:
```rust
pub static SECRET_PATTERNS: &[(&str, &str)] = &[
    ("OPENAI_KEY", r"sk-[a-zA-Z0-9]{20,T3BlbkFJ[a-zA-Z0-9]{20,}"),
    ("GITHUB_TOKEN", r"gh[pousr]_[A-Za-z0-9_]{36,255}"),
    ("RSA_PRIVATE", r"-----BEGIN[ A-Z0-9_-]+PRIVATE KEY-----"),
    ("AWS_KEY", r"AKIA[0-9A-Z]{16}"),
    ("GENERIC_SECRET", r"(?i)(api_key|password|secret|token)\s*[:=]\s*['\"][a-zA-Z0-9_\-]{16,}['\"]"),
];
```

### 4.2. Расчет информационной энтропии Шенона:
Для строк длиннее 20 символов без разделителей рассчитывается энтропия:
$$H(X) = -\sum_{i=1}^{n} P(x_i) \log_2 P(x_i)$$
Если $H(X) > 4.5$ и строка содержит цифры и смешанный регистр, она помечается как `HIGH_ENTROPY_SUSPECT`.

---

## 4.5. Схема хранения в базе данных SQLite (`project.db`, DDL-01)

Конфигурация защиты коммитов и доверенных remotes синхронизируется с канонической таблицей `git_project_configs` (`project.db`, DDL-01):

```sql
CREATE TABLE IF NOT EXISTS git_project_configs (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    remotes_json TEXT NOT NULL DEFAULT '[]', -- Токены авторизации шифруются через Windows DPAPI
    precommit_scan_enabled INTEGER NOT NULL DEFAULT 1,
    entropy_threshold REAL NOT NULL DEFAULT 4.50,
    whitelisted_hosts_json TEXT NOT NULL DEFAULT '[]',
    custom_secret_regex_json TEXT NOT NULL DEFAULT '[]',
    git_author_name TEXT NULL,
    git_author_email TEXT NULL,
    signing_key_id TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_git_project_configs_unique ON git_project_configs (project_id);
```

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript контракты:
```typescript
export interface SecretMatch {
  ruleName: string;
  filePath: string;
  lineNumber: number;
  matchedPreview: string; // "sk-proj-****"
  entropy: number;
}

export interface SecretScanResult {
  hasSecrets: boolean;
  violations: SecretMatch[];
}

export interface RemoteSyncApprovalPayload {
  remoteUrl: string;
  action: 'fetch' | 'pull' | 'push';
  branch: string;
  filesCount: number;
}
```

### Tauri IPC Commands (Rust):
```rust
#[tauri::command]
pub async fn shield_scan_staged_diff(workspace_path: String) -> Result<SecretScanResult, String>;

#[tauri::command]
pub async fn shield_execute_remote_sync(
    workspace_path: String,
    remote_url: String,
    action: String,
    user_confirmed: bool
) -> Result<String, String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код / Тип ошибки | Причина возникновения | Реакция системы / UI | Сценарий восстановления |
|---|---|---|---|
| `PRE_COMMIT_SECRET_LEAK` | В индексе найден незамаскированный секрет | Алерт с кнопкой «Исключить файл» | Добавление файла в `.gitignore` или правка файла |
| `REMOTE_AUTH_FAILED` | Ошибка SSH-ключа или Personal Access Token | Карточка авторизации | Переход в [SCR-07](../../Screens/SCR-07-settings-modal.md) для настройки SSH |
| `NETWORK_HOST_BLOCKED` | Хост отсутствует в белом списке | Предупреждение Shield о блокировке | Пользователь добавляет хост в список разрешенных |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (Тестовые фикстуры и моки):** Если файл находится в папке `fixtures/` или `__tests__/`, энтропийные пороги повышаются, предотвращая ложные срабатывания на моковых строках.
- **Кейс 2 (Разрыв интернет-соединения в середине Push):** Нативный `libgit2` обрабатывает разрыв сокета чисто, восстанавливая локальную ветку в состояние до пуша без рассинхронизации ссылок.
- **Кейс 3 (Попытка закоммитить бинарный файл с секретом):** Бинарники сканируются по расширениям (запрет коммита `.pem`, `.p12`, `.key`, `.kdbx` без специального флага).
