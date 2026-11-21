# Security Requirements: LocalGhost IDE

> **Статус документа:** ✅ Утверждено (Архитектурный стандарт Gate C1 / ADR-SEC-001)  
> **Раздел:** `docs/Develop/Non Functional Requirement/`  
> **Стек:** Tauri v2 (Rust 1.82+) + React 19 + TypeScript 5.6+ + llama-server (Vulkan AMD RX 580) + SQLite 3 WAL (`rusqlite` + `sqlite-vec`) + Monaco Editor Core  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция (Киллер-фича №3: Local Ghost Shield)  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Спецификация технического стека и системного ядра  
> - 🗄️ [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Спецификация базы данных  
> - 🛡️ [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) — Виджет Air-Gapped Shield  
> - 🛡️ [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md) — Pre-Commit Secret Shield  
> - 🛡️ [FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md) — Оффлайн-установщик VSIX и аудит Shield  
> - 🛡️ [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) — Защитный шлюз загрузки Model Hub  

---

## 1. Аутентификация и локальный контроль доступа

### 1.1. Локальный профиль и Zero-Auth
- **Принцип работы:** LocalGhost IDE функционирует как локальное однопользовательское десктопное приложение. При запуске не требуется ввод паролей, email или SMS (Zero-Auth).
- **Холодный старт:** Доступ к редактору и коду осуществляется мгновенно ($<800$ мс).
- **Идентификация пользователя:** Учетная запись инициализируется на основе локального идентификатора пользователя Windows (Windows SID / `USERNAME`), сохраняется в таблице `users` глобальной базы `%APPDATA%\LocalGhost\app_state.db` с фиксированным локальным UUID.

### 1.2. Сессионный токен защиты локального инференса (`LOCAL_SECRET`)
- **Проблема безопасности:** Процесс `llama-server.exe` открывает локальный HTTP/SSE порт на интерфейсе `127.0.0.1`. Без защиты любой сторонний непривилегированный процесс или скрипт в операционной системе Windows мог бы отправлять запросы к порту инференса, перехватывать ответы или совершать DoS-атаку на видеокарту.
- **Архитектурный стандарт:**
  1. При каждом запуске среды ядро Tauri на Rust генерирует криптографически стойкий случайный токен `LOCAL_SECRET` длиной **32 байта (256 бит)**, кодируемый в hex-строку (64 символа):
     ```rust
     use ring::rand::{SecureRandom, SystemRandom};

     pub fn generate_local_secret() -> Result<String, ring::error::Unspecified> {
         let rng = SystemRandom::new();
         let mut bytes = [0u8; 32];
         rng.fill(&mut bytes)?;
         Ok(hex::encode(bytes))
     }
     ```
  2. Токен передается дочернему процессу `llama-server.exe` исключительно через защищенный аргумент запуска `--api-key <LOCAL_SECRET>`.
  3. Все HTTP/SSE вызовы из фронтенда или Tauri IPC к инференсу обязаны включать заголовок `Authorization: Bearer <LOCAL_SECRET>`.
  4. Запросы без заголовка или с неверным токеном немедленно сбрасываются локальным сервером со статусом **401 Unauthorized**.
  5. Токен хранится исключительно в оперативной памяти процесса Rust и уничтожается при завершении работы IDE. Запрещено сохранять `LOCAL_SECRET` в открытом виде на жесткий диск.

### 1.3. One-time токены и nonces
Для внутренних транзакций взаимодействия с внешними подсистемами (сессии отладчика DAP, аутентификация MCP-инструментов, Pre-Commit скан Git) применяются одноразовые криптографические токены (nonces):
- Генерация: `ring::rand::SystemRandom` (32 случайных байта).
- Проверка: строгое соответствие сохраненному значению в оперативной памяти с флагом однократного использования (`used_at`).
- Повторное использование или несовпадение nonces влечет немедленный сброс соединения без детализации ошибки.

#### Рекомендуемые TTL локальных токенов:

| Тип токена / Nonce | Назначение | TTL | Место валидации |
|:---|:---|:---|:---|
| `LOCAL_SECRET` | Сессия инференса `llama-server` | До закрытия IDE | `127.0.0.1:<PORT>` |
| `DAP_HANDSHAKE_NONCE` | Авторизация клиента в сессии отладки DAP | 15 секунд | Rust DAP Server IPC |
| `GATEWAY_DOWNLOAD_SESSION` | Временный токен сессии докачки с Hugging Face | 2 часа | Model Hub Gateway ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)) |
| `PRECOMMIT_SCAN_TOKEN` | Токен разрешения коммита после Pre-Commit аудита | 60 секунд | Native Git Manager ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)) |
| `EXTENSION_AUDIT_NONCE` | Токен подтверждения установки VSIX с предупреждением (только для child_process без сети) | 5 минут | Extension Manager ([FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md)) |

---

## 2. Авторизация, изоляция процессов и данных

### 2.1. Принцип наименьших привилегий (Least Privilege)
- IDE функционирует со стандартными правами пользователя Windows.
- **Запрет требования прав Администратора:** Приложению категорически запрещено требовать запуск с правами повышенного доступа (UAC Elevation / Run as Administrator) для стандартной работы, компиляции, инференса или установки расширений.

### 2.2. Изоляция процессов через Win32 `JobObject` (Zero Zombie Processes)
- **Проблема безопасности:** При аварийном падении основного процесса IDE, зависании WebView2 или закрытии через «Диспетчер задач» дочерние процессы (`llama-server.exe`, серверы языковых протоколов LSP, адаптеры DAP, дочерние терминалы PowerShell `portable-pty`) могут остаться в памяти Windows в виде «процессов-зомби». Это блокирует порт 8080, захватывает 7.5 ГБ видеопамяти GPU и мешает повторному старту IDE.
- **Нормативное решение:**
  1. При инициализации рантайма Rust Core создает системный объект задания Windows `CreateJobObjectW`.
  2. Включает обязательный флаг ядра Windows `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`:
     ```rust
     use windows_sys::Win32::System::JobObjects::{
         AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject,
         JobObjectExtendedLimitInformation, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
         JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
     };

     pub struct JobPool {
         pub job_terminal: windows_sys::Win32::Foundation::HANDLE,
         pub job_workers_lsp: windows_sys::Win32::Foundation::HANDLE,
         pub job_workers_aux: windows_sys::Win32::Foundation::HANDLE,
         pub job_sidecar: windows_sys::Win32::Foundation::HANDLE,
     }

     pub unsafe fn configure_process_isolation_job_pool() -> Result<JobPool, String> {
         // 1. Job_Terminal: без лимита ОЗУ, чтобы не блокировать тяжелые компиляторы пользователя
         let job_terminal = CreateJobObjectW(std::ptr::null(), std::ptr::null());
         if job_terminal.is_null() {
             return Err("Failed to create Job_Terminal".to_string());
         }
         let mut term_info = std::mem::zeroed::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
         term_info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
         SetInformationJobObject(
             job_terminal,
             JobObjectExtendedLimitInformation,
             &term_info as *const _ as *const std::ffi::c_void,
             std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
         );

         // 2. Job_Workers_LSP: с лимитом ОЗУ 2 ГБ на Language Server (LSP <= 2GB)
         let job_workers_lsp = CreateJobObjectW(std::ptr::null(), std::ptr::null());
         let mut lsp_info = std::mem::zeroed::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
         lsp_info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | windows_sys::Win32::System::JobObjects::JOB_OBJECT_LIMIT_PROCESS_MEMORY;
         lsp_info.ProcessMemoryLimit = 2 * 1024 * 1024 * 1024; // 2 ГБ макс для LSP
         SetInformationJobObject(
             job_workers_lsp,
             JobObjectExtendedLimitInformation,
             &lsp_info as *const _ as *const std::ffi::c_void,
             std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
         );

         // 3. Job_Workers_Aux: с лимитом ОЗУ 1 ГБ на вспомогательные процессы (DAP <= 1GB, MCP <= 1GB)
         let job_workers_aux = CreateJobObjectW(std::ptr::null(), std::ptr::null());
         let mut aux_info = std::mem::zeroed::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
         aux_info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | windows_sys::Win32::System::JobObjects::JOB_OBJECT_LIMIT_PROCESS_MEMORY;
         aux_info.ProcessMemoryLimit = 1 * 1024 * 1024 * 1024; // 1 ГБ макс для DAP и MCP
         SetInformationJobObject(
             job_workers_aux,
             JobObjectExtendedLimitInformation,
             &aux_info as *const _ as *const std::ffi::c_void,
             std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
         );

         // 4. Job_Sidecar: изоляция llama-server.exe
         let job_sidecar = CreateJobObjectW(std::ptr::null(), std::ptr::null());
         let mut sidecar_info = std::mem::zeroed::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
         sidecar_info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
         SetInformationJobObject(
             job_sidecar,
             JobObjectExtendedLimitInformation,
             &sidecar_info as *const _ as *const std::ffi::c_void,
             std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
         );

         Ok(JobPool { job_terminal, job_workers_lsp, job_workers_aux, job_sidecar })
     }
     ```
  3. Все порождаемые дочерние процессы немедленно регистрируются в соответствующем объекте задания через AssignProcessToJobObject: ConPTY терминал в Job_Terminal, процессы LSP в Job_Workers_LSP, воркеры DAP/MCP в Job_Workers_Aux, инференс в Job_Sidecar.
  4. При закрытии, вылете или принудительном завершении основного процесса IDE ядро Windows на системном уровне гарантированно и мгновенно уничтожает всё дерево дочерних процессов с освобождением VRAM и дескрипторов.

### 2.3. Изоляция MCP-инструментов (Stdio Transport Shield)
- Модуль расширения AI Skills и MCP-серверов ([FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md)) допускает подключение сторонних серверов MCP.
- **Ограничения безопасности MCP:**
  1. **Транспорт:** Разрешен **строго локальный транспорт `stdio`** (ввод/вывод через анонимные пайпы под контролем ядра Rust). Категорически запрещены протоколы SSE или HTTP по внешним сокетам для сторонних инструментов.
  2. **Песочница процессов (Win32 JobObject):** Процессы серверов MCP подчиняются объекту `Job_Workers_Aux` с ограничением потребления оперативной памяти ($\le 1024$ МБ на процесс) и гарантированным уничтожением при завершении приложения (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`).
  3. **Сетевой контроль (Winsock Shield):** Ввиду того, что стандартный `JobObject` в Windows управляет памятью и процессором, но не фильтрует вызовы сокетов Winsock, изоляция обеспечивается на двух уровнях:
     - Запрет сетевых аргументов в CLI-командах запуска серверов (строго stdio-режим, флаги `--disable-telemetry`, `--offline`, `--no-remote`).
     - Фоновый аудит активности через Win32 API `iphlpapi.dll` (`GetExtendedTcpTable`). При попытке процесса из дочернего дерева открыть внешний сокет немедленно генерируется событие безопасности `SHIELD_SOCKET_BLOCKED`, соединение регистрируется в аудите, а пользователь получает предупреждение в Shield Widget.
  4. **JSON-RPC валидация:** Все входящие и исходящие структуры валидируются по строгим схемам `schemars` до исполнения. Tool call с `danger_level = 'high'` требует обязательного подтверждения пользователя.

### 2.4. Двухуровневая изоляция данных (App State vs Project DB)
В соответствии с утвержденным [ADR-DB-002](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md#8-утвержденные-архитектурные-решения-пользователя-user-sign-off--gate-c1-decisions):
- **Глобальные метаданные (`%APPDATA%\LocalGhost\app_state.db`):** Доступны только ядру приложения, хранят профили, витрину GGUF, историю загрузок и реестр плагинов.
- **Данные проекта (`<project_root>\.localghost\project.db`):** Физически изолированы внутри рабочей папки проекта. При копировании, переносе или удалении каталога проекта все данные (чекпоинты, чаты, эмбеддинги, история отладчика) изолированы от других проектов.
- **Защита от межпроектной утечки:** Все поисковые запросы RAG и векторный поиск `sqlite-vec` осуществляются строго внутри локального файла `.localghost\project.db` открытого проекта.

### 2.5. Защита путей файловой системы (Path Traversal Guard)
- **Нормализация путей:** Все пути, передаваемые через UI или Tauri IPC, подвергаются каноникализации через `dunce::canonicalize` (с корректной обработкой длинных UNC-путей Windows `\\?\`).
- **Проверка границ проекта:** Любая операция чтения или записи обязана проверять, что целевой файл расположен внутри открытого каталога проекта:
  ```rust
  // Правильно: строгая проверка нахождения внутри корня проекта
  pub fn validate_project_path(project_root: &Path, user_path: &Path) -> Result<PathBuf, SecurityError> {
      let canonical_root = dunce::canonicalize(project_root)
          .map_err(|_| SecurityError::InvalidProjectRoot)?;
      let full_path = canonical_root.join(user_path);
      let canonical_target = dunce::canonicalize(&full_path)
          .map_err(|_| SecurityError::PathNotFound)?;

      if !canonical_target.starts_with(&canonical_root) {
          return Err(SecurityError::PathTraversalAttempt);
      }
      Ok(canonical_target)
  }

  // Неправильно: доверять относительному пути из UI
  // std::fs::read(project_root.join(user_relative_path)) // Уязвимо к "..\..\Windows\..."
  ```
- **Windows Collation:** База данных хранит системные пути проектов с модификатором `COLLATE NOCASE` для исключения коллизий нечувствительной к регистру файловой системы NTFS.

---

## 3. Сетевая изоляция и Air-Gapped Shield (Киллер-фича №3)

### 3.1. Сокет-файрвол в ядре Rust
- **Норматив:** Ядру IDE запрещено инициировать исходящие сокеты в глобальную сеть Интернет в стандартном рабочем режиме.
- **Loopback изоляция:** Все внутренние сетевые сервисы (`llama-server.exe`, PTY IPC, локальный DAP-сервер) биндятся **исключительно на интерфейс `127.0.0.1`** (IPv4 Loopback) или `[::1]` (IPv6). Привязка к `0.0.0.0` (ANY) категорически запрещена.
- **Статус Air-Gapped Shield:** В статус-баре непрерывно отображается виджет сетевого щита ([FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md)). При попытке стороннего модуля открыть сокет ядро генерирует предупреждение безопасности `SHIELD_SOCKET_BLOCKED`.

### 3.2. Контролируемый шлюз скачивания моделей (Model Hub Gateway — FEAT-SCR11-024)
Санкционированным исключением №1 из режима 100% изоляции является фоновая докачка GGUF-моделей с Hugging Face по явному запросу пользователя:
1. **Явное согласие (User Consent Gate):** Перед установлением сетевого соединения система отображает модальное окно с описанием: удаленный URL, имя файла, размер загрузки и хэш SHA-256. Соединение открывается только после клика пользователя «Разрешить скачивание».
2. **Белый список хостов и поддержка CDN (Host & CDN Whitelist):** Исходящие запросы разрешены строго к следующим доменам и их проверенным CDN-распределителям с проверкой подписи:
   - `https://huggingface.co`
   - `https://cdn-lfs.huggingface.co`
   - `https://*.huggingface.co`
   - `https://*.r2.cloudflarestorage.com` (Cloudflare R2 LFS storage)
   - `https://*.cloudfront.net` (AWS CloudFront CDN storage)
   - `https://*.akamaihd.net` (Akamai CDN storage)
   - `https://*.amazonaws.com` (AWS S3 LFS storage)
   Разрешены HTTP 302/307 Redirects на указанные CDN-узлы. Все остальные сетевые адреса немедленно блокируются встроенным DNS-валидатором на уровне Rust `reqwest`.
3. **Безопасность TLS и токены доступа:** Проверка сертификатов осуществляется исключительно через системное хранилище Windows (`rustls-native-certs`). При скачивании Gated-моделей (Llama 3, Gemma) пользователь может передать токен `hf_...`, который автоматически шифруется через Windows DPAPI.
4. **Немедленное закрытие:** Сразу по завершении загрузки последнего чанка и подтверждения целостности сетевой пул соединений `reqwest` принудительно закрывается.

### 3.3. Контролируемый шлюз Git Remote Sync (Git Remote Gateway — FEAT-SCR09-021)
Санкционированным исключением №2 из режима изоляции является сетевая синхронизация с удаленными репозиториями (GitHub, GitLab, корпоративные Git-серверы):
1. **Белый список хостов репозитория:** Исходящие соединения (HTTPS:443 / SSH:22) разрешены строго к доменам, явно внесенным в `git_project_configs.whitelisted_hosts_json`.
2. **Pre-Push Modal Gate:** Перед отправкой данных во внешний контур (`git push`) система отображает модальное окно со сводкой коммитов и отчетом Pre-Commit Shield об отсутствии секретов. Пуш блокируется до явного нажатия кнопки «Подтвердить отправку».
3. **Хранение Git Credentials:** Персональные токены (PAT) и пароли шифруются через Windows DPAPI либо делегируются системному Windows Credential Manager (`wincred`). Отключена внешняя телеметрия Git Credential Manager (`credential.telemetry = false`).

### 3.4. Pre-Commit Shield и предотвращение утечки секретов (FEAT-SCR09-021)
Перед выполнением любой операции `git commit` или `git push` модуль [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md) выполняет обязательный регулярный статический скан staged-файлов:
- **Шаблоны поиска:**
  - Приватные RSA/ED25519 ключи (`-----BEGIN PRIVATE KEY-----`).
  - API-ключи облачных провайдеров (OpenAI `sk-...`, AWS Access Keys `AKIA...`, Hugging Face `hf_...`, GitHub `ghp_...`).
  - Файлы окружения `.env`, `.env.local`, `.env.production`.
  - Пароли и токены в конфигурационных файлах (`password:`, `secret:`).
- **Блокировка:** При обнаружении хотя бы одного совпадения операция коммита/пуша немедленно абортируется с отображением заблокированного фрагмента в UI. Для пропуска проверки требуется осознанное действие пользователя (флаг `--no-verify` с подтверждением в диалоговом окне).

### 3.5. Фильтр секретов контекста нейросети (AI Context Secret Filter)
- **Запрет индексации `.env`:** Файлы по маскам `.env*`, `*.pem`, `*.key`, `id_rsa*`, `credentials.json` жестко исключаются из семантической RAG-памяти и автоматического AST-индексирования.
- **Маскирование на лету:** При явной передаче пользователем файла `@.env` в чат или инлайн-ассистент, значения переменных окружения автоматически заменяются регулярным выражением ядра на `[REDACTED]` до отправки промпта в `llama-server`.

### 3.6. Матрица риска инструментов MCP (Human-in-the-Loop)
Для локальных MCP-серверов ([FEAT-SCR12-025](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-025-ai-skills-mcp-manager/README.md)) вводится классификатор опасности `danger_level` в таблице `mcp_tools`:
- `read_only`: Чтение AST, поиск файлов, ТРИЗ-правила — исполняются агентом мгновенно.
- `workspace_mutate`: Запись, изменение или удаление файлов проекта — требуют модального подтверждения пользователя в чате с отображением diff.
- `system_execute`: Запуск сторонних бинарных процессов ОС — строго блокируются до подтверждения пользователем с отображением полной команды запуска.

---

## 4. Хранение файлов, контрольные суммы и атомарность

### 4.1. Потоковая SIMD-верификация SHA-256 (GGUF веса)
- **Проблема безопасности:** Повреждение GGUF-модели объемом 5–15 ГБ при скачивании или умышленная модификация весов злоумышленником может привести к падению инференса, порче видеопамяти или внедрению нежелательного поведения в генерируемый код.
- **Стандарт проверки ([FEAT-SCR11-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-026-sha256-integrity-verifier/README.md)):**
  - Подсчет контрольной суммы производится на лету потоковым образом блоками по 64 КБ с использованием SIMD-инструкций AVX2 на процессоре Xeon Broadwell (`sha2` crate). Скорость проверки: **не менее 220–260 МБ/с** (валидация файла 5.13 ГБ длится 20–25 секунд с отображением процента в UI).
  - Вес модели перемещается из временного файла `.part` в рабочую директорию `models/` **только после 100% совпадения** вычисленного SHA-256 с официальным манифестом.

### 4.2. Тайминг-безопасная проверка контрольных сумм
- Сравнение вычисленного хэша с эталонным выполняется через функцию с постоянным временем выполнения (`subtle::ConstantTimeEq`), что полностью исключает сайд-ченнел атаки по времени (Timing Attacks):
  ```rust
  use subtle::ConstantTimeEq;

  pub fn verify_hash_secure(calculated_hex: &str, expected_hex: &str) -> bool {
      if calculated_hex.len() != expected_hex.len() {
          return false;
      }
      calculated_hex.as_bytes().ct_eq(expected_hex.as_bytes()).into()
  }
  ```

### 4.3. Атомарная замена файлов (Win32 `MoveFileExW`)
- При откате изменений через мгновенный Rollback ([FEAT-SCR04-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-008-atomic-rollback-safe-undo/README.md)) или сохранении отредактированного файла запрещено выполнять прямую перезапись открытого файла на диске (риск потери данных при внезапном сбое питания).
- **Протокол атомарной записи:**
  1. Новое содержимое записывается во временный файл `<target_file>.<uuid>.tmp` в том же каталоге.
  2. Выполняется принудительный сброс дискового буфера `file.sync_all()`.
  3. Вызывается нативная функция Win32 API `MoveFileExW` с флагами `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`:
     ```rust
     use windows_sys::Win32::Storage::FileSystem::{
         MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
     };

     pub unsafe fn atomic_replace_file(src_tmp: &Path, target: &Path) -> Result<(), std::io::Error> {
         let src_wide: Vec<u16> = src_tmp.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
         let target_wide: Vec<u16> = target.as_os_str().encode_wide().chain(std::iter::once(0)).collect();

         let res = MoveFileExW(
             src_wide.as_ptr(),
             target_wide.as_ptr(),
             MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
         );

         if res == 0 {
             Err(std::io::Error::last_os_error())
         } else {
             Ok(())
         }
     }
     ```
  4. Гарантия: файл либо заменяется целиком за одну транзакцию файловой системы NTFS, либо остается в исходном виде. Повреждение или обрезание файла исключено на 100%.

### 4.4. Сжатие и целостность BLOB-снимков (Zstandard Level 3)
- Все снимки файлов чекпоинтов в таблице `checkpoint_files` сжимаются алгоритмом **Zstandard (уровень 3)**.
- Каждый сжатый блок снабжен контрольной суммой CRC32 и полем `sha256_original`. Перед распаковкой и восстановлением файла проверяется целостность хэша распакованных байт.

---

## 5. Валидация входных данных

### 5.1. Валидация IPC-команд
- Все IPC-сообщения между фронтендом WebView2 и ядром Rust Core проходят обязательную двойную валидацию:
  1. На клиенте: валидация DTO через **Zod** до отправки `invoke(...)`.
  2. В ядре Rust: десериализация через **`serde_json`** в строго типизированные Rust-структуры с валидацией инвариантов.
- Запросы с некорректным payload сбрасываются с возвратом типизированной ошибки `IPC_BAD_PAYLOAD` без падения рантайма.

### 5.2. Ограничения на размеры входных данных

| Тип данных | Максимальный размер | Действие при превышении |
|:---|:---|:---|
| Загружаемый GGUF файл | 32 ГБ | Отклонение загрузки, предупреждение о нехватке места |
| Файл кода в Monaco Editor | 10 МБ | Переключение в легковесный режим чтения (Read-Only) без AST-декораций |
| Файл для AST Tree-Sitter разбора | 2 МБ | Исключение из полного AST; построчная regex-индексация |
| Текстовый промпт чата | 128 000 символов (~32k токенов) | Предупреждение и обрезка по границе токенов Qwen2.5 |
| Пакет расширения VSIX | 150 МБ | Блокировка распаковки оффлайн-инсталлером ([FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md)) |
| Имя проекта | 128 символов | Валидация регулярным выражением `^[a-zA-Z0-9_\-\.]+$` |
| Имя ветки Git | 100 символов | Валидация регулярным выражением `^[a-zA-Z0-9_\-\.\/]+$` (по стандарту `git-check-ref-format`) |
| Одиночный Zstd BLOB чекпоинта | 50 МБ | Файлы $>50$ МБ исключаются из снимка или индексируются по хэшу |

### 5.3. Белый список расширений для AST-индексации
- Для предотвращения попыток индексации бинарных файлов, баз данных или системных библиотек, модуль RAG-памяти ([FEAT-SCR06-012](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-012-vector-ast-knowledge-engine/README.md)) обрабатывает **исключительно белый список расширений**:
  - Поддерживаемые языки: `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.rs`, `.go`, `.py`, `.json`, `.md`, `.toml`, `.yaml`, `.yml` (исключая `.sql`).
  - Автоматически игнорируются: каталоги `node_modules/`, `target/`, `.git/`, `.localghost/`, `dist/`, `build/`, а также любые бинарные файлы (`.exe`, `.dll`, `.bin`, `.gguf`, `.iso`, `.png`, `.jpg`).

---

## 6. Защита от перегрузки (Rate Limiting & Throttling)

В локальной среде DoS-атаки выражаются в исчерпании ресурсов графического процессора, зависании шины PCIe или переполнении диска частыми записями.

#### Матрица локального троттлинга:

| Операция / Эндпоинт | Лимит | Окно / Интервал | Механизм защиты |
|:---|:---|:---|:---|
| Генерация токенов LLM (`llama-server`) | **1 активный запрос** | FIFO очередь | Очередь Rust `tokio::sync::Mutex` — предотвращает одновременный запуск двух инференсов на GPU |
| Индексация AST-файлов при сохранении | 1 запуск на файл | **300 мс** | Дебаунсер `notify-debouncer-mini` — сглаживает частые нажатия `Ctrl+S` |
| Опрос аппаратной телеметрии (VRAM/RAM) | 1 запрос | **1000 мс (1 Гц)** | Таймер Rust `tokio::time::interval` — предотвращает нагрузку на шину Direct3D/Vulkan |
| Нечеткий поиск Quick Open (Nucleo) | 1 поиск | **16 мс (60 FPS)** | Дебаунсинг инпута на фронтенде — поиск запускается только в паузах ввода |
| Автоочистка хранилища чекпоинтов | 1 раз | При старте / закрытии | Фоновый `tokio::spawn` с низким приоритетом потока I/O |

---

## 7. Защита интерфейса и WebView2 (Web Attacks Prevention)

### 7.1. Content Security Policy (CSP)
Для контекста отображения интерфейса (Microsoft Edge WebView2 под управлением Tauri) устанавливается бескомпромиссная политика CSP в конфигурации `tauri.conf.json`:
```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: asset:;
font-src 'self' data: asset:;
connect-src 'self' http://127.0.0.1:* ipc:;
object-src 'none';
base-uri 'self';
form-action 'none';
frame-ancestors 'none';
```
- **Запрет `unsafe-eval`:** Запрещено выполнение динамического JavaScript (`eval()`, `new Function()`) в основном потоке интерфейса.
- **Ограничение коннектов:** Разрешены сетевые обращения строго к локальному хосту `http://127.0.0.1:*` и внутреннему протоколу `ipc:`.

### 7.2. Защита от XSS при рендеринге Markdown и чата
- Ответы субагентов «Кодер» и «Ревьюер» ([FEAT-SCR02-008](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-008-subagent-pair-pipeline/README.md)) форматируются с использованием `react-markdown` и Shiki.
- Обязательно включено экранирование HTML-тегов (`rehype-sanitize`). Категорически запрещен рендеринг произвольного пользовательского HTML через `dangerouslySetInnerHTML`.
- Любой исполняемый код отображается исключительно в изолированных блоках подсветки синтаксиса с отключенным исполнением обработчиков событий (`onclick`, `onerror`).

### 7.3. Блокировка небезопасных протоколов
- Протокол `file://` принудительно заблокирован в конфигурации WebView2.
- Доступ к локальным ассетам и иконкам разрешен строго через зарегистрированный кастомный протокол Tauri `asset://` с валидацией прав на чтение целевого файла.
- Контекстное меню браузера по умолчанию отключено. Открытие внешних ссылок через системный браузер разрешено только после проверки URL по белому списку доверенных доменов документации.

### 7.4. Изоляция WebView2 и подавление встроенной телеметрии Edge
WebView2 запускается с жестко заданным флагом окружения `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` для пресечения фонового сбора данных браузерным движком:
```bash
WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--disable-features=msSmartScreenProtection,msEdgePasswordManager,msEdgeCreditCardSave,msEdgeAutofill,msShare,msEdgeVisualSearch,msEdgeShopping --disable-background-networking --disable-component-update --disable-sync --disable-breakpad
```
Это предотвращает отправку хэшей посещаемых файлов в Microsoft SmartScreen, сетевой поиск обновлений компонентов Edge и фоновые краш-репорты.

### 7.5. Подавление телеметрии в PTY / ConPTY
При создании экземпляров псевдотерминала ([FEAT-SCR02-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-009-on-demand-pty-terminal/README.md)) ядро Rust принудительно инжектирует в среду процесса терминала флаги полного отключения телеметрии популярных CLI-инструментов:
```rust
// Инжекция переменных окружения при старте PTY
cmd.env("DO_NOT_TRACK", "1");
cmd.env("POWERSHELL_TELEMETRY_OPTOUT", "1");
cmd.env("DOTNET_CLI_TELEMETRY_OPTOUT", "1");
cmd.env("NPM_CONFIG_UPDATE_NOTIFIER", "false");
cmd.env("NEXT_TELEMETRY_DISABLED", "1");
cmd.env("GOTELEMETRY", "off");
cmd.env("AZURE_CORE_COLLECT_TELEMETRY", "0");
```
Это гарантирует, что даже при ручном запуске пользователем скриптов или компиляторов в терминале они не станут слать анонимную аналитику во внешнюю сеть.

---

## 8. Аудит безопасности расширений VSIX (Киллер-фича №3 / FEAT-SCR12-023)

При установке расширений VSIX через оффлайн-инсталлер ([FEAT-SCR12-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-023-offline-vsix-installer-shield-audit/README.md)) ядро выполняет обязательный статический аудит безопасности в изолированной временной песочнице:

1. **Распаковка в изоляции:** Пакет VSIX распаковывается во временный каталог `%TEMP%\LocalGhost\vsix_quarantine\<uuid>\` с использованием безопасного стриминга `zip`. Исключены атаки типа Zip Slip (проверка отсутствия путей с `../`).
2. **Статический анализ манифеста и скриптов:**
   - Парсинг `extension/package.json` на предмет прав и фоновых процессов.
   - Построчный регулярный скан исходных файлов расширения на предмет вызовов сетевых библиотек Node.js / Electron:
     ```rust
     // Детектор попыток сетевого выхода
     let suspicious_network_patterns = [
         r#"require\s*\(\s*['"]net['"]\s*\)"#,
         r#"require\s*\(\s*['"]http['"]\s*\)"#,
         r#"require\s*\(\s*['"]https['"]\s*\)"#,
         r#"require\s*\(\s*['"]dgram['"]\s*\)"#,
         r#"require\s*\(\s*['"]child_process['"]\s*\)"#,
         r#"fetch\s*\("#,
         r#"WebSocket\s*\("#,
     ];
     ```
3. **Вердикт аудита:**
   - `SHIELD_AUDIT_PASSED`: Плагин является чистым оффлайн-инструментом (тема оформления, сниппеты, локальная подсветка синтаксиса). Разрешена автоматическая активация.
   - `SHIELD_AUDIT_WARNING`: Плагин запрашивает локальные системные команды (`child_process`) без сети. Требуется явное модальное подтверждение пользователя (`REQUIRE_USER_CONFIRMATION`).
   - `SHIELD_AUDIT_REJECT`: Обнаружены сетевые сокеты (`net`, `http`, `https`, `fetch`, `WebSocket`, `dgram`). **Безусловная блокировка установки без возможности обхода пользователем** (лазейка `overrideWarnings` категорически запрещена).
4. **Контрольный снимок безопасности (Safety Checkpoint):** Перед активацией любого расширения создается обязательный предохранительный снимок конфигурации IDE ([FEAT-SCR12-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-024-extension-checkpoint-sentinel-rollback/README.md)) для мгновенного отката в 1 клик при нестабильности.

---

## 9. Секреты и криптографическая защита

### 9.1. Хранение секретов через Windows DPAPI
- Если пользователю требуется сохранить токен доступа (например, приватный токен Hugging Face для скачивания закрытых весов моделей), секрет шифруется с использованием системного механизма **Windows Data Protection API (DPAPI)**:
  - Функция Win32: `CryptProtectData`.
  - Энтропия: связка локального UUID установки и соли.
  - Расшифровка возможна только под учетной записью того же пользователя Windows на той же рабочей станции.
  - Запрещено хранить любые секреты или токены в открытом виде в файлах `settings.json` или базе SQLite.

### 9.2. Маскирование секретов в журналах (Log Redaction)
- Все события, логируемые в локальные файлы `%APPDATA%\LocalGhost\logs\` или базу `usage_events`, проходят через встроенный маскиратор регулярных выражений:
  - Токены `Bearer <token>` заменяются на `Bearer [REDACTED]`.
  - API-ключи, пароли Git и приватные ключи экранируются до записи на диск.

---

## 10. Конфиденциальность данных и 100% Offline-First (NDA Compliance)

### 10.1. Гарантия неприкосновенности коммерческой тайны
- **Полное отсутствие внешних AI-провайдеров:** LocalGhost IDE не интегрируется с облачными API (OpenAI, Anthropic, OpenRouter, Google Cloud).
- **Локальный инференс:** Все веса нейросетей, текстовый контекст, история сообщений, промежуточный код и AST-деревья обрабатываются исключительно на локальном железе пользователя:
  - Инференс: AMD Radeon RX 580 (Vulkan).
  - Эмбеддинги: Intel Xeon E5-2630 v4 (AVX2).
  - Память: локальный файл SQLite WAL на диске пользователя.
- **Юридическая чистота:** Соответствие Федеральному закону РФ № 98-ФЗ «О коммерческой тайне», требованиям строгих соглашений о неразглашении (NDA) и регламенту GDPR Art. 25 (Data Protection by Design and by Default).

---

## 11. Удаление данных и право на забвение

При удалении проекта, очистке истории или сбросе настроек IDE:

1. **Немедленно (Soft Delete):**
   - Установка отметки `deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` в целевой таблице (`projects`, `chat_sessions`, `checkpoints`).
   - Исключение сущности из активного интерфейса и навигации.
2. **Атомарная физическая очистка (По требованию пользователя «Очистить данные проекта»):**
   - Удаление локального файла базы данных `<project_root>\.localghost\project.db` и WAL-файлов.
   - Физическое удаление каталога `.localghost/` с диска.
   - Выполнение команды `VACUUM` в глобальной базе `app_state.db` для полного зануления удаленных страниц диска.
3. **Удаление загруженных моделей:**
   - При удалении GGUF-модели из Model Hub ([FEAT-SCR11-027](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-027-local-model-storage-inspector/README.md)) файл весов физически удаляется с диска, а связанная запись в `model_registry` помечается как удаленная с освобождением дисковой квоты.
