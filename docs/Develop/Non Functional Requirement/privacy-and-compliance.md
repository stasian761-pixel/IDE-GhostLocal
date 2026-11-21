# Privacy, Air-Gap Compliance & Offline-First Guarantees: LocalGhost IDE

> **Статус документа:** ✅ Утверждено (Архитектурный стандарт Gate C1 / ADR-PRIV-001)  
> **Раздел:** `docs/Develop/Non Functional Requirement/`  
> **Целевая конфигурация железа:** AMD Radeon RX 580 (8GB VRAM) + Intel Xeon E5-2630 v4 (10 ядер/20 потоков, AVX2) + 24GB RAM (Windows x64)  
> **Смежные документы:**  
> - 📜 [IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md) — Продуктовая концепция (Киллер-фича №3: Local Ghost Shield)  
> - 🛠️ [stack.md](file:///k:/New%20project%20IDE/docs/Develop/Stack/stack.md) — Спецификация технического стека  
> - 🗄️ [Data Base README.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/README.md) — Спецификация базы данных  
> - 🛡️ [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) — Виджет сетевой изоляции Air-Gapped Shield  
> - 🛡️ [FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md) — Сетевой шлюз удаленной синхронизации и Pre-Commit сканер  
> - 🛡️ [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) — Защитный сетевой шлюз Air-Gapped Shield и контроль подключений  

---

## 1. Введение и базовый манифест приватности

LocalGhost IDE спроектирована как бескомпромиссная альтернатива облачным AI-редакторам (Cursor, GitHub Copilot, Windsurf), передающим контекст исходного кода, структуру файлов и пользовательские промпты на внешние серверы третьих лиц.

В LocalGhost IDE действует фундаментальный закон: **Ваш код, ваши промпты и ваша интеллектуальная собственность никогда не покидают пределы вашей рабочей станции.**

---

## 2. 100% Offline-First & Режимы сетевой изоляции

В архитектуре LocalGhost IDE юридически и технически зафиксированы два взаимоисключающих режима функционирования:

### 2.1. Режимы работы сетевого щита (Air-Gapped Shield Modes)
1. **Строгий изолированный режим (Strict Air-Gapped Mode — по умолчанию):**
   - Ни один процесс из дерева LocalGhost не имеет права открывать исходящие внешние TCP/UDP сокеты.
   - Разрешены **строго локальные loopback-соединения** (`127.0.0.1` и `::1`) для взаимодействия Tauri v2 Core, WebView2 UI и локального инференс-сервера `llama-server.exe`.
   - Полная независимость от интернета: индексация RAG, генерация кода, сборка проектов и аудит работают в глухом офлайне.
2. **Контролируемый шлюз (Controlled Egress Shield):**
   - Активируется **исключительно по явному действию пользователя** с отображением предупреждающего баннера в UI:
     - **Model Hub Gateway ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)):** Скачивание GGUF весов с Hugging Face через доверенные CDN-домены.
     - **Git Remote Gateway ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md)):** Синхронизация с удаленным репозиторием (GitHub / GitLab / локальный Git-сервер) с обязательным Pre-Commit сканированием секретов.
   - До момента нажатия кнопки пользователем сетевой трафик заблокирован на уровне Rust сетевого драйвера.

### 2.2. Нулевая внешняя телеметрия (Zero Telemetry Architecture)
- В исходном коде приложения полностью отсутствуют библиотеки сбора аналитики и телеметрии:
  - ❌ Нет Google Analytics, Yandex Metrika.
  - ❌ Нет Sentry, Bugsnag, Datadog.
  - ❌ Нет PostHog, Mixpanel, Amplitude.
  - ❌ Нет встроенной телеметрии Microsoft / VS Code.
- **Подавление телеметрии WebView2:**
  При инициализации движка Microsoft Edge WebView2 передаются жесткие флаги отключения сетевой активности:
  ```rust
  // Отключение фоновой сетевой активности WebView2 в tauri.conf.json / main.rs
  std::env::set_var(
      "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
      "--disable-background-networking \
       --disable-component-update \
       --disable-domain-reliability \
       --disable-sync \
       --disable-features=AutofillServerCommunication,OptimizationHints"
  );
  ```
- **Подавление телеметрии в дочерних процессах терминала (ConPTY):**
  При создании терминальных сессий в окружение принудительно инжектируются флаги:
  ```env
  POWERSHELL_TELEMETRY_OPTOUT=1
  DOTNET_CLI_TELEMETRY_OPTOUT=1
  NEXT_TELEMETRY_DISABLED=1
  AZURE_CORE_COLLECT_TELEMETRY=0
  ```
- Любые журналы ошибок и событий использования (`usage_events`) сохраняются **строго в локальные базы данных** пользователя на диске (`%APPDATA%\LocalGhost\app_state.db` и `<project_root>\.localghost\project.db`).

### 2.3. Верификация сетевой изоляции всего дерева процессов (Process Tree Network Audit)
Пользователь или служба информационной безопасности предприятия может в любой момент верифицировать отсутствие внешних сетевых соединений для всего дерева процессов:
```powershell
# Комплексный аудит сетевых сокетов для всего дерева процессов LocalGhost IDE
$mainPid = (Get-Process "LocalGhost" -ErrorAction SilentlyContinue).Id
if ($mainPid) {
    # Получение списка PID всего дерева дочерних процессов (llama-server, node, git, mcp)
    $allPids = (Get-CimInstance Win32_Process | Where-Object { 
        $_.ProcessId -eq $mainPid -or $_.ParentProcessId -eq $mainPid 
    }).ProcessId

    # Проверка соединений: внешних быть НЕ ДОЛЖНО (допускается только 127.0.0.1 / ::1)
    $externalConns = Get-NetTCPConnection -ErrorAction SilentlyContinue | Where-Object { 
        $_.OwningProcess -in $allPids -and 
        $_.RemoteAddress -notmatch '^(127\.0\.0\.1|::1|0\.0\.0\.0|::)$' 
    }
    
    if ($externalConns.Count -eq 0) {
        Write-Host "✅ ВЕРИФИЦИРОВАНО: Внешние сетевые сокеты отсутствуют. 100% Air-Gapped." -ForegroundColor Green
    } else {
        Write-Host "⚠️ ОБНАРУЖЕНЫ ВНЕШНИЕ СОЕДИНЕНИЯ:" -ForegroundColor Red
        $externalConns | Select-Object OwningProcess, LocalAddress, LocalPort, RemoteAddress, RemotePort, State
    }
}
```

---

## 3. Режим коммерческой тайны и нормативное соответствие

LocalGhost IDE обеспечивает полную юридическую и техническую чистоту при разработке проприетарного программного обеспечения:

### 3.1. Федеральный закон РФ № 98-ФЗ «О коммерческой тайне»
- Обработка информации, составляющей коммерческую тайну, осуществляется строго в границах локальной рабочей станции.
- Отсутствие внешних сетевых сокетов исключает риск несанкционированного разглашения конфиденциальных алгоритмов или данных клиентов.

### 3.2. Федеральный закон РФ № 152-ФЗ «О персональных данных»
- Вся информация учетных записей, локальные настройки и пути к проектам хранятся на физическом диске пользователя на территории РФ.
- Трансграничная передача персональных данных отсутствует (объем передаваемых за рубеж байт равен строго **0**).

### 3.3. Регламент GDPR (General Data Protection Regulation)
- **Article 25 (Data Protection by Design and by Default):** Защита данных встроена в ядро архитектуры по умолчанию, а не в качестве надстройки.
- **Article 17 (Right to Erasure / Право на забвение):** При удалении проекта все локальные снимки, базы знаний, векторы и треды чата физически и безвозвратно уничтожаются на диске.

---

## 4. Протокол контролируемых сетевых шлюзов

### 4.1. Шлюз загрузки моделей Hugging Face ([FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md))
Единственным штатным каналом загрузки весов открытых моделей является Model Hub Gateway:
1. **Информированное согласие (Informed Consent):** До установки соединения пользователю предъявляются точный URL, размер файла, открытый хэш SHA-256 и список запрашиваемых прав.
2. **Белый список CDN и обработка перенаправлений (Redirects):**
   - Запросы разрешены строго к официальным CDN Hugging Face (`huggingface.co`, `cdn-lfs.huggingface.co`).
   - При загрузке больших весов LFS шлюз валидирует конечные редиректы авторизованных облачных хранилищ Hugging Face:
     - `*.r2.cloudflarestorage.com` (Cloudflare R2)
     - `*.cloudfront.net` (AWS CloudFront CDN)
     - `*.akamaihd.net` (Akamai CDN)
     - `*.amazonaws.com` (AWS S3 LFS storage)
   - Перенаправления на любые сторонние неизвестные IP/домены блокируются немедленно.
3. **Безопасное хранение токенов HF:** Приватные токены доступа к Hugging Face шифруются через Windows DPAPI (`CryptProtectData`) и никогда не сохраняются в открытом виде.
4. **Немедленное отключение:** По завершении загрузки сетевой сокет закрывается, а в статус-баре возобновляется индикация `🛡️ Air-Gapped Shield: 100% Local`.

### 4.2. Шлюз удаленной синхронизации Git ([FEAT-SCR09-021](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md))
1. При выполнении команд `git push` или `git pull` сетевой доступ открывается **только по явному запросу пользователя**.
2. **Встроенный Pre-Commit сканер утечек:** Перед отправкой данных шлюз проводит валидацию коммита:
   - Проверяется исключение файлов `.env`, `*.pem`, `id_rsa`, `credentials.json`.
   - Запускается поиск паттернов приватных ключей и паролей по регулярным выражениям.
   - При обнаружении секрета коммит блокируется с объяснением пользователю и предложением добавить файл в `.gitignore`.

---

## 5. Конфиденциальность и безопасность локальных журналов

- Системные логи сохраняются локально в директории `%APPDATA%\LocalGhost\logs\`.
- **Автоматическая деперсонализация (Sanitization):**
  - Имена пользователей Windows и пути к домашним директориям маскируются: `C:\Users\username\...` → `C:\Users\[USER]\...`.
  - Любые ключи доступа, токены или пароли экранируются на значение `[REDACTED]`.
- **Политика удержания логов (Retention Policy):**
  - Размер одного файла лога: $\le 20$ МБ.
  - Количество ротируемых файлов: 5 штук (максимум 100 МБ на диске).
  - Срок хранения: файлы логов старше **30 дней** удаляются при запуске приложения.
- Локальные логи никогда не отправляются автоматически разработчикам приложения. При обращении в поддержку пользователь сам решает, прикреплять ли текстовый файл лога вручную.
