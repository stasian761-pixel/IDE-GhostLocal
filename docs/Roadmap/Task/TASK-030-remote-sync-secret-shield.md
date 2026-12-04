# TASK-030: Сетевой шлюз удаленной синхронизации Git (Fetch, Pull, Push) с пре-коммит сканером секретов (защита от утечки токенов, паролей, приватных ключей) и ручным подтверждением исходящего трафика

> **Статус:** ✅ DONE (Road Map 3.0 / Phase 4)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-09: Панель контроля версий Git GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md), [SCR-01: Экран приветствия](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-07: Модальное окно настроек](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md)  
> **Связанные фичи:** [FEAT-SCR09-021: Сетевой шлюз синхронизации и Pre-Commit сканер секретов](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3: Local Ghost Shield (Zero Leaks, 100% Air-Gapped Integrity)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/air-gapped-shield-skill.md](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-030-remote-sync-secret-shield.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Случайная утечка API-ключей (OpenAI, Anthropic, AWS, GitHub), токенов доступа, паролей от БД и приватных RSA-ключей в публичные Git-репозитории происходит в 15% проектов и наносит колоссальный финансовый и репутационный ущерб. При этом традиционные среды разработки постоянно поддерживают фоновые телеметрические сетевые соединения, делая невозможным подтверждение строгого режима Air-Gapped в закрытых корпоративных сетях (SecOps).

### Формула Идеального Конечного Результата (ИКР / IFR)
Ядро IDE в режиме 100% Air-Gapped держит все внешние сетевые сокеты закрытыми (разрешен только локальный петлевой сокет `127.0.0.1` для sidecar-инференса), перед каждым коммитом за $\le 15$ мс сканирует весь staged diff на регулярные выражения секретов и энтропию Шеннона, жестко блокируя коммит при риске утечки. Любые сетевые команды (`Fetch`, `Pull`, `Push`) требуют ручного подтверждения в модальном окне с указанием целевого хоста и немедленно закрывают сокет сразу по завершении передачи.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** Разработчик случайно скопировал токен OpenAI `sk-proj-abc123...` в файл `src/config.ts` и добавил его в индекс `git add`.
- **When:** Пользователь нажимает «Зафиксировать коммит» или инициирует Push.
- **Then:** Система мгновенно ($\le 12$ мс) блокирует операцию, всплывает красный алерт: *«[🛡️ Shield Block] Обнаружен секрет: OpenAI API Key (строка 14). Коммит заблокирован»*, а при отправке чистого кода на удаленный Git (`Push`) всплывает диалог подтверждения с хостом `github.com`, после подтверждения отправляются коммиты, и сокет немедленно гасится со статусом `100% Air-Gapped Local`.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-SHIELD-003` | Pre-Commit сканер секретов и сетевой шлюз синхронизации | Must | [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md) |
| `REQ-SHIELD-PATTERNS` | Реестр паттернов детекции секретов и расчет энтропии | Must | [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) |
| `REQ-NFR-SECRET-SPEED` | Скорость проверки диффа $\le 15$ мс | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |
| `REQ-NFR-AIRGAP-PORT` | Закрытие сетевых сокетов после Git-операции $\le 500$ мс | Must | [privacy-and-compliance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/privacy-and-compliance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Tauri Core)

#### Крейты и зависимости:
- `git2` — выполнение защищенных операций `Fetch`, `Pull`, `Push` с явным предоставлением SSH-ключей / HTTPS-учетных данных.
- `regex` — скомпилированный набор преднастроенных сигнатур секретов (OpenAI, AWS, GitHub, JWT, Private Keys, Slack, Discord).
- `tokio` — управление жизненным циклом сетевого соединения с принудительным `drop()` сокета после завершения.

#### Структуры данных:
```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretDetectionViolation {
    pub file_path: String,
    pub line_number: usize,
    pub secret_type: String, // e.g. "OpenAI Key", "AWS Secret Key", "Private RSA Key"
    pub masked_snippet: String, // e.g. "sk-proj-****...****"
    pub entropy_score: f32,
    pub suggestion: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreCommitShieldResult {
    pub is_allowed: bool,
    pub violations: Vec<SecretDetectionViolation>,
    pub scan_time_micros: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteSyncConfirmation {
    pub remote_name: String, // "origin"
    pub remote_url: String,  // "git@github.com:user/project.git"
    pub target_branch: String,
    pub outgoing_commits_count: usize,
    pub payload_bytes_estimate: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncOperationResult {
    pub success: bool,
    pub operation: String, // "push" | "pull" | "fetch"
    pub transferred_bytes: usize,
    pub error_message: Option<String>,
}
```

#### Tauri IPC Команды (`src-tauri/src/commands/secret_shield.rs`):
```rust
#[tauri::command]
pub async fn cmd_shield_scan_staged_diff(
    project_id: String,
) -> Result<PreCommitShieldResult, String>;

#[tauri::command]
pub async fn cmd_shield_prepare_remote_sync(
    project_id: String,
    operation: String, // "push" | "pull" | "fetch"
) -> Result<RemoteSyncConfirmation, String>;

#[tauri::command]
pub async fn cmd_shield_execute_remote_sync(
    project_id: String,
    operation: String,
    confirmed: bool,
) -> Result<SyncOperationResult, String>;
```

#### Алгоритм проверки секретов и энтропии Шеннона:
1. Регулярные выражения сигнатур:
   - OpenAI / Anthropic: `sk-[a-zA-Z0-9]{20,}`
   - GitHub Token: `(ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{36}`
   - AWS Access Key: `AKIA[0-9A-Z]{16}`
   - RSA / OpenSSH Private Key: `-----BEGIN [A-Z ]+PRIVATE KEY-----`
   - Generic Password / Secret Assignment: `(?i)(password|secret|token|api_key)\s*[:=]\s*['"][^'"]{8,}['"]`
2. Формула энтропии Шеннона для подозрительных строк:
   $$H(X) = -\sum_{i=1}^{n} P(x_i) \log_2 P(x_i)$$
   Если длина строки $> 24$ символов и $H(X) > 4.5$ бит/символ, строка маркируется как потенциальный высокоэнтропийный криптографический ключ.

---

### 3.2. Frontend Layer (React 19 & Zustand)

#### Компоненты UI:
- `SecretLeakAlertModal` (`src/components/shield/SecretLeakAlertModal.tsx`): Красное модальное окно блокировки коммита с подсветкой подозрительных строк и кнопкой `[ 🛡️ Исключить файл через .gitignore ]`.
- `RemoteSyncConfirmationModal` (`src/components/shield/RemoteSyncConfirmationModal.tsx`): Окно контроля сетевого шлюза: целевой хост, объем передачи, кнопка `[ Разрешить однократное подключение ]` с таймером автоотмены.
- `ShieldStatusIndicator` (`src/components/shield/ShieldStatusIndicator.tsx`): Виджет в строке состояния (`🟢 Air-Gapped Isolated` $\to$ `🟡 Sync in progress` $\to$ `🟢 Air-Gapped Isolated`).

#### Zustand Store (`src/stores/secretShieldStore.ts`):
```typescript
interface SecretShieldState {
  isAirGappedActive: boolean;
  activeViolations: SecretDetectionViolation[];
  pendingSync: RemoteSyncConfirmation | null;
  isSyncing: boolean;

  scanStagedDiff: (projectId: string) => Promise<PreCommitShieldResult>;
  requestRemoteSync: (projectId: string, op: 'push' | 'pull' | 'fetch') => Promise<void>;
  confirmRemoteSync: (projectId: string) => Promise<SyncOperationResult>;
  cancelRemoteSync: () => void;
}
```

---

### 3.3. Data & Storage
- Белый список доверенных хостов Git сохраняется в локальной конфигурации проекта `project.db`.
- Все сканирования выполняются на лету над git diff буфером в оперативной памяти (0 записей секретов на диск).

---

### 3.4. Hardware & NFR Constraints
- **Скорость сканирования:** $\le 15$ мс на весь staged diff.
- **Сетевая безопасность:** 0 исходящих сокетов в состоянии ожидания (idle). Все сетевые сессии живут строго время операции Git.
- **CPU:** Сканер запускается в пуле Tokio worker без замедления пользовательского ввода.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Зеленый бейдж Shield в статус-баре (*100% Air-Gapped*) | Работа с кодом, локальный коммит |
| `loading` | Экспресс-сканирование diff перед коммитом ($\le 15$ мс) | Ожидание |
| `partial/streaming` | Передача данных по сети во время активного Push/Pull | Просмотр прогресс-бара байтов |
| `success/ready` | Синхронизация завершена, сокет отключен, щит зеленый | Возврат к коду |
| `empty` | Нет удаленных репозиториев (remotes не настроены) | Кнопка «Добавить remote origin» |
| `validation_error` | В коде обнаружен секрет (коммит заблокирован) | Кнопка «Перейти к строке», «Добавить в .gitignore» |
| `system_error` | Сетевая ошибка удаленного хоста (timeout, host unreachable) | Сообщение об ошибке, закрытие сокета |
| `disabled` | Синхронизация заблокирована в строгом корпоративном режиме | Просмотр политики безопасности |
| `retry` | Повторная попытка синхронизации | Подтверждение подключения |
| `cancel` | Пользователь отклонил модальное окно сетевого шлюза | Немедленная отмена операции, 0 байт отправлено |
| `recovery` | Автоматический откат незавершенного push при разрыве связи | Проверка целостности ссылок Git |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты (Rust & Vitest)
- **Rust `tests/secret_scanner_test.rs`:**
  - Тест детекции OpenAI API ключей (`sk-proj-...`).
  - Тест детекции приватных RSA/SSH ключей.
  - Тест вычисления энтропии Шеннона на случайных строках base64.
  - Проверка исключения ложноположительных срабатываний на тестовых моках.
- **Vitest `src/stores/secretShieldStore.test.ts`:**
  - Тест блокировки выполнения коммита при наличии нарушений в сторе.

### 5.2. Интеграционные тесты
- Проверка реального прерывания `cmd_git_commit` при попытке закоммитить `.env` файл.
- Проверка подтверждения сетевого шлюза: сетевой вызов не выполняется без передачи флага `confirmed: true`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [x] **AC-1:** Сканирование diff на наличие секретов выполняется за $\le 15$ мс.
- [x] **AC-2:** При наличии в diff токенов OpenAI, AWS или приватных ключей коммит жестко блокируется с выводом номера строки.
- [x] **AC-3:** Команды Push/Pull/Fetch вызывают модальное окно подтверждения с указанием URL репозитория.
- [x] **AC-4:** Сразу по завершении синхронизации сетевой сокет закрывается, и восстанавливается статус полной изоляции.
- [x] **AC-5:** До явного подтверждения пользователя ни один байт не передается во внешнюю сеть.

### 5.4. Требования к Evidence Ledger
```bash
# Команды проверки
cargo test --package localghost-core --test secret_shield_test -- --nocapture
# running 8 tests
# test test_mask_secret_snippet ... ok
# test test_check_sensitive_filename ... ok
# test test_shannon_entropy_calculation ... ok
# test test_scan_line_for_token_patterns ... ok
# test test_scan_staged_diff_blocks_env_file ... ok
# test test_scan_staged_diff_blocks_openai_key ... ok
# test test_scan_staged_diff_clean_workspace ... ok
# test test_remote_sync_preparation_and_consent_enforcement ... ok
# test result: ok. 8 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.08s

npx vitest run src/components/git/SecretShieldAlertModal.test.tsx src/components/git/RemoteSyncConsentModal.test.tsx src/stores/gitStore.test.ts
# ✓ src/stores/gitStore.test.ts (39 tests)
# ✓ src/components/git/SecretShieldAlertModal.test.tsx (4 tests)
# ✓ src/components/git/RemoteSyncConsentModal.test.tsx (5 tests)
# Test Files  3 passed (3)
#      Tests  48 passed (48)
```

---

## 6. Definition of Done (DoD)

- [x] Реализован сканер секретов на Rust (regex + Shannon entropy).
- [x] Разработан сетевой шлюз контролируемой Git-синхронизации (Fetch/Pull/Push).
- [x] Внедрены модальные окна `SecretShieldAlertModal` и `RemoteSyncConsentModal`.
- [x] Доказано соблюдение NFR: время проверки $\le 15$ мс, немедленное закрытие сокетов.
- [x] Все тесты пройдены, документация [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md) синхронизирована.
- [x] Статус задачи переведен в `DONE`.
