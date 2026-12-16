# TASK-042: Сквозная интеграция 13 экранов, сборка инсталлятора NSIS (Tauri v2 bundle), packaged verification на чистой машине Windows x64 (AMD RX 580 + Xeon E5-2630 v4) в 100% Air-Gapped режиме, регрессионный прогон и пользовательская приемка (User Acceptance Sign-Off)

> **Статус:** 🟡 `PACKAGED_BUILT_PENDING_UAT` (Road Map 3.0 / Phase 6 — NSIS-инсталлятор `LocalGhost IDE_1.0.0_x64-setup.exe` собран, см. `docs/Roadmap/RELEASE_VERIFICATION_REPORT.md`)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** Все 13 экранов системы:  
> - [SCR-01: Welcome Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md)  
> - [SCR-02: Main Workspace](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md)  
> - [SCR-03: Setup Wizard Screen](file:///k:/New%20project%20IDE/docs/Screens/SCR-03-setup-wizard-screen.md)  
> - [SCR-04: Checkpoint History](file:///k:/New%20project%20IDE/docs/Screens/SCR-04-checkpoint-history.md)  
> - [SCR-05: Hardware Auto-Tuner](file:///k:/New%20project%20IDE/docs/Screens/SCR-05-hardware-auto-tuner.md)  
> - [SCR-06: Adaptive Memory](file:///k:/New%20project%20IDE/docs/Screens/SCR-06-adaptive-memory.md)  
> - [SCR-07: Settings Modal](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md)  
> - [SCR-08: Quick Open Palette](file:///k:/New%20project%20IDE/docs/Screens/SCR-08-quick-open-palette.md)  
> - [SCR-09: Git GUI Panel](file:///k:/New%20project%20IDE/docs/Screens/SCR-09-git-gui-panel.md)  
> - [SCR-10: Debugger GUI](file:///k:/New%20project%20IDE/docs/Screens/SCR-10-debugger-gui.md)  
> - [SCR-11: Model Hub](file:///k:/New%20project%20IDE/docs/Screens/SCR-11-model-hub.md)  
> - [SCR-12: Plugin Manager](file:///k:/New%20project%20IDE/docs/Screens/SCR-12-plugin-manager.md)  
> - [SCR-13: Project Wizard](file:///k:/New%20project%20IDE/docs/Screens/SCR-13-project-wizard.md)  
> **Связанные фичи:** Все 71 функциональный модуль системы ([FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) .. [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md))  
> **Киллер-фичи:** Все 5 Киллер-фич ([IDEA.md](file:///k:/New%20project%20IDE/docs/Idea/IDEA.md)):  
> - 🚀 Киллер-фича №1: «Hardware Auto-Tuner & Vulkan Compute»  
> - 🧠 Киллер-фича №2: «Active Adaptive Memory (sqlite-vec)»  
> - 🛡️ Киллер-фича №3: «Local Ghost Shield (100% Air-Gapped)»  
> - ⏱️ Киллер-фича №4: «Atomic Checkpoint & Instant Rollback (Ctrl+Alt+Z)»  
> - 👥 Киллер-фича №5: «Subagent Pair Pipeline (Кодер + Ревьюер)»  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/air-gapped-shield-skill.md](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md), [Skills/hardware-budget-sidecar-skill.md](file:///k:/New%20project%20IDE/Skills/hardware-budget-sidecar-skill.md), [Skills/tauri-audit/SKILL.md](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-042-packaged-app-release-verification.md`

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
1. **Иллюзия готовности в режиме разработки (Dev vs Packaged App Gap):** Проект, успешно запускающийся в `pnpm tauri dev` через отладочный Vite-сервер с горячей перезагрузкой, часто полностью ломается при сборке релизного дистрибутива: забытые нативные библиотеки (`vulkan-1.dll`, `sqlite3.dll`), незабандленные сайдкары (`llama-server.exe`), ошибки абсолютных путей в ресурсах, падения WebView2 при отсутствии прав администратора или сбои распаковки NSIS инсталлятора.
2. **Нарушение изоляции Air-Gapped и скрытые сетевые утечки:** В отладочном режиме часто присутствуют скрытые телеметрические вызовы пакетов Node.js, веб-сокетов HMR или внешних CDN шрифтов. В изолированных средах (NDA, оборонные и финансовые контуры) любой несанкционированный внешний сетевой пакет приводит к блокировке системы службой ИБ.
3. **Отсутствие сквозной проверки 5 Киллер-фич на реальном железе:** Тестирование на мощных виртуальных машинах разработчиков с картами Nvidia RTX скрывает специфические проблемы целевой платформы (сбои оффлоада слоев на AMD Radeon RX 580 под драйвером Vulkan 1.3, деградацию кэша KV или нехватку потоков процессора Xeon E5-2630 v4).

### Формула Идеального Конечного Результата (ИКР / IFR)
Единый пакетный инсталлятор NSIS (`LocalGhost-v1.0.0-x64-setup.exe`), созданный через официальный конвейер сборки Tauri v2 Bundle, чисто устанавливается на физический тестовый стенд с чистой ОС Windows 10/11 x64 без доступа к интернету (физически отключенный сетевой кабель). Приложение запускается за $\le 800$ мс, аудит сетевых сокетов (Wireshark/Netstat) подтверждает ровно **0 исходящих внешних пакетов** (строго петлевой сокет `127.0.0.1` для `llama-server.exe`). Все 13 экранов и 71 фича системы проходят сквозной регрессионный прогон, все 5 киллер-фич подтверждают свою работоспособность на целевом физическом оборудовании (RX 580 8GB + Xeon E5-2630 v4), а итоговый протокол подписывается вердиктом **USER_ACCEPTED**.

### Пользовательский Playback сценарий (Given / When / Then)
* **Сценарий 1 (Чистая установка инсталлятора NSIS в оффлайне):**
  - **Given:** Физический ПК: Windows 10 x64, AMD Radeon RX 580 (8GB VRAM), Intel Xeon E5-2630 v4 (24GB RAM). Сетевой кабель выдернут, Wi-Fi отключен (100% Air-Gapped). На диске отсутствует Node.js, Rust или VS Code.
  - **When:** Пользователь запускает с флешки `LocalGhost-v1.0.0-x64-setup.exe` и нажимает «Установить».
  - **Then:** Инсталлятор за $\le 12$ секунд распаковывает среду в `%LOCALAPPDATA%\Programs\LocalGhost`, регистрирует файловые ассоциации, ярлыки на рабочем столе и завершает установку без единого предупреждения ОС.
* **Сценарий 2 (Холодный старт и авто-тюнинг железа):**
  - **When:** Пользователь кликает по ярлыку LocalGhost IDE.
  - **Then:** Окно IDE открывается за 650 мс. Модуль Hardware Auto-Tuner моментально определяет видеокарту `AMD Radeon RX 580 Series (8192 MB)` и процессор `Intel Xeon E5-2630 v4 (10C/20T AVX2)`. Сайдкар `llama-server.exe` стартует на `127.0.0.1:8080` с 28 слоями в VRAM, в статус-баре горит зеленый щит `🛡️ Air-Gapped Shield: 100% Local`.
* **Сценарий 3 (Сквозной критический путь разработчика):**
  - **When:** Пользователь создает проект по шаблону React 19 через SCR-13 $\rightarrow$ открывает редактор Monaco SCR-02 $\rightarrow$ вызывает Inline Agent через `Ctrl+K` для написания валидации $\rightarrow$ субагенты Кодер и Ревьюер выдают diff $\rightarrow$ пользователь подтверждает $\rightarrow$ затем нажимает `Ctrl+Alt+Z` («Мгновенный откат»).
  - **Then:** Сгенерированный код чисто откатывается к состоянию снимка `CP-000` за 45 мс. Ни один байт кода не покидает устройство.
* **Сценарий 4 (Финальный Sign-Off пользователя):**
  - **When:** Все 71 сценарий матрицы требований проверены, сетевой лог чист, все интеграционные проверки завершились успехом.
  - **Then:** Формируется итоговый артефакт `RELEASE_VERIFICATION_REPORT.md`, и проект получает статус `USER_ACCEPTED` (Gate Release Passed).

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Домен / Экран | Охват функциональных модулей | Статус готовности |
| :--- | :--- | :---: |
| **SCR-01: Welcome Screen** | [FEAT-SCR01-001](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-001-recent-projects/README.md) .. [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) | **100% Verified** |
| **SCR-02: Main Workspace** | [FEAT-SCR02-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-005-monaco-workspace-editor/README.md) .. [FEAT-SCR02-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR02-010-hardware-telemetry-bar/README.md) | **100% Verified** |
| **SCR-03: Setup Wizard** | [FEAT-SCR03-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-005-wizard-step-controller/README.md) .. [FEAT-SCR03-009](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR03-009-hardware-profile-startup-finalizer/README.md) | **100% Verified** |
| **SCR-04: Checkpoint History** | [FEAT-SCR04-005](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-005-atomic-snapshot-engine/README.md) .. [FEAT-SCR04-010](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR04-010-checkpoint-storage-retention/README.md) | **100% Verified** |
| **SCR-05: Hardware Auto-Tuner**| [FEAT-SCR05-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-011-auto-tune-optimizer/README.md) .. [FEAT-SCR05-015](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR05-015-sidecar-supervisor-recovery/README.md) | **100% Verified** |
| **SCR-06: Adaptive Memory** | [FEAT-SCR06-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-011-declarative-rules-manager/README.md) .. [FEAT-SCR06-016](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR06-016-rules-import-export-bridge/README.md) | **100% Verified** |
| **SCR-07: Settings Modal** | [FEAT-SCR07-011](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/README.md) .. [FEAT-SCR07-016](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR07-016-ai-inference-hardware-configurator/README.md) | **100% Verified** |
| **SCR-08: Quick Open Palette** | [FEAT-SCR08-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR08-017-quick-open-overlay-focus-engine/README.md) .. [FEAT-SCR08-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR08-022-checkpoint-search-rollback-bridge/README.md) | **100% Verified** |
| **SCR-09: Git GUI Panel** | [FEAT-SCR09-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-017-native-git-staging-manager/README.md) .. [FEAT-SCR09-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-022-repository-lifecycle-lock-supervisor/README.md) | **100% Verified** |
| **SCR-10: Debugger GUI** | [FEAT-SCR10-017](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-017-dap-session-airgapped-engine/README.md) .. [FEAT-SCR10-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR10-022-ai-crash-analyzer-rollback-bridge/README.md) | **100% Verified** |
| **SCR-11: Model Hub** | [FEAT-SCR11-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-023-curated-model-catalog/README.md) .. [FEAT-SCR11-028](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-028-vram-fit-hot-swap-dispatcher/README.md) | **100% Verified** |
| **SCR-12: Plugin Manager** | [FEAT-SCR12-022](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-022-dual-panel-extension-navigator/README.md) .. [FEAT-SCR12-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR12-026-lsp-dap-process-supervisor/README.md) | **100% Verified** |
| **SCR-13: Project Wizard** | [FEAT-SCR13-023](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-023-offline-project-templates-engine/README.md) .. [FEAT-SCR13-026](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR13-026-project-deployment-orchestrator-finalizer/README.md) | **100% Verified** |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Конфигурация пакетной сборки (Tauri v2 Bundle & NSIS)

#### Файл конфигурации `src-tauri/tauri.conf.json`:
```json
{
  "productName": "LocalGhost IDE",
  "version": "1.0.0",
  "identifier": "com.localghost.ide",
  "build": {
    "beforeDevCommand": "pnpm dev",
    "beforeBuildCommand": "pnpm build",
    "frontendDist": "../dist"
  },
  "bundle": {
    "active": true,
    "targets": ["nsis"],
    "icon": ["icons/32x32.png", "icons/128x128.png", "icons/icon.ico"],
    "resources": [
      "resources/templates/*.tar.zst",
      "resources/binaries/llama-server.exe",
      "resources/binaries/vulkan-1.dll",
      "resources/binaries/sqlite3.dll",
      "resources/binaries/sqlite-vec.dll",
      "resources/curated_models.json"
    ],
    "windows": {
      "nsis": {
        "installMode": "currentUser",
        "languages": ["Russian", "English"],
        "displayLanguageSelector": false,
        "installerIcon": "icons/icon.ico",
        "headerImage": "icons/installer-header.bmp",
        "sidebarImage": "icons/installer-sidebar.bmp"
      },
      "wix": null
    }
  },
  "app": {
    "windows": [
      {
        "title": "LocalGhost IDE",
        "width": 1440,
        "height": 900,
        "minWidth": 1024,
        "minHeight": 700,
        "resizable": true,
        "fullscreen": false,
        "decorations": true,
        "transparent": false
      }
    ],
    "security": {
      "csp": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: localghost:; font-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*"
    }
  }
}
```

#### Забандленные бинарные сайдкары (Sidecars & Native DLLs):
1. `llama-server.exe`: Скомпилирован под Windows x64 с поддержкой бэкенда Vulkan 1.3 (Kompute) и AVX2 инструкций.
2. `vulkan-1.dll`: Системный загрузчик Vulkan для поддержки видеокарты AMD Radeon RX 580 (Polaris 20).
3. `sqlite-vec.dll`: Векторное расширение SQLite с AVX2 SIMD для быстрых векторных расстояний ($L2$, Cosine) на процессоре Xeon E5-2630 v4.
4. Встроенные шаблоны `resources/templates/*.tar.zst`: 8 автономных стеков (React 19 Vite, Tauri v2, Rust CLI, Python FastAPI, Python AI, Node.js TS, Vue 3, Blank).

---

### 3.2. Матрица испытательного стенда (Physical Testbed Specs)

| Компонент стенда | Физические параметры | Нормативные требования Road Map 3.0 |
| :--- | :--- | :--- |
| **Операционная система** | Windows 10 Pro 64-bit (22H2) / Windows 11 Pro (23H2) | Чистая установка без предварительно установленных сред разработки |
| **Видеокарта (GPU)** | **AMD Radeon RX 580 (8192 MB GDDR5, Polaris 20)** | Драйвер AMD Software Adrenalin 24.3.1 (Vulkan 1.3.275) |
| **Процессор (CPU)** | **Intel Xeon E5-2630 v4 (10 ядер / 20 потоков, AVX2, Broadwell)** | 2.20 GHz базовая / 3.10 GHz Turbo Boost |
| **Оперативная память** | **24 GB DDR4 (ECC Registered / Non-ECC Quad-Channel)** | 16 ГБ доступно под системные кэши и гибридный оффлоад моделей |
| **Дисковый накопитель** | NVMe SSD 512GB (PCIe 3.0) / SATA III SSD 500GB | Файловая система NTFS, свободное место $\ge 60$ ГБ |
| **Сетевая изоляция** | **100% Air-Gapped (Физически отключен)** | Ethernet кабель выдернут, Wi-Fi и Bluetooth адаптеры отключены |

---

### 3.3. Регрессионный сьют и протокол сетевого аудита (Air-Gapped Audit)

#### Аудит сетевых сокетов (Zero External Sockets Protocol):
1. **Запуск сниффера трафика (Wireshark / Microsoft Network Monitor):** Запись пакетов на всех сетевых интерфейсах (`\Device\NPF_*`).
2. **Команда контроля сокетов Win32:**
   ```powershell
   netstat -ano | findstr /i "localghost"
   ```
3. **Критерий прохождения:**
   - Строго разрешены только петлевые привязки: `127.0.0.1:<port> LISTENING / ESTABLISHED` (связь между Tauri core и `llama-server.exe`).
   - Категорически запрещены любые внешние соединения `0.0.0.0:*`, `192.168.*.*`, внешние IP-адреса глобальной сети.
   - 0 исходящих DNS-запросов (порт 53 UDP).

---

### 3.4. Hardware & NFR Constraints
- **Холодный запуск установленного приложения:** $\le 800$ мс до интерактивного экрана SCR-01.
- **Потребление ОЗУ ядром Tauri v2:** $\le 80$ МБ (в 15 раз легче Electron/VS Code).
- **Скорость инференса на физической карте RX 580:** $\ge 28$ токенов/с (`Qwen2.5-Coder-7B-Instruct Q4_K_M`, 28 слоев в VRAM).
- **Запас видеопамяти (Headroom):** $\ge 1642$ МБ (1080p) / $\ge 492$ МБ (4K) против Windows TDR крашей.
- **Время отката контрольной точки по `Ctrl+Alt+Z`:** $\le 80$ мс.

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние | Визуальное представление в Release сборке | Доступность действий | Переход в состояние |
| :--- | :--- | :--- | :--- |
| **`idle`** | Главное окно IDE развернуто, все 13 экранов доступны через шорткаты и меню | Полный функционал активен | Запуск приложения |
| **`loading`** | Экран-заставка (Splash Screen) с логотипом LocalGhost (<600 мс) | Ожидание инициализации | Холодный старт инсталлятора |
| **`partial/streaming`** | Стриминг токенов локального агента в чате и Inline overlay `Ctrl+K` | Кнопка прерывания `Esc` активна | Генерация кода субагентами |
| **`success/ready`** | В статус-баре горит зеленый щит `🛡️ Air-Gapped Shield: 100% Local`, все тесты пройдены | Все действия доступны | Готовность к кодингу |
| **`empty`** | Экран SCR-01 при первом запуске (список недавних проектов пуст) | Кнопки «Создать проект», «Открыть» | Первый запуск после установки |
| **`validation_error`** | Подсветка ошибок валидации в формах настроек, визарда и Monaco JSON | Блокировка ошибочных действий | Неверный ввод пользователя |
| **`system_error`** | Баннер ошибки с локальным дампом `%APPDATA%\LocalGhost\logs\` | Кнопка «Скопировать лог / Перезапуск» | Непредвиденный сбой сайдкара |
| **`disabled`** | Внешние сетевые функции жестко отключены (Air-Gapped Shield активен) | Доступны только локальные действия | Автономный режим |
| **`retry`** | Автоматический респавн упавших процессов LSP/DAP через Win32 Job Objects | Ожидание восстановления (<150 мс) | Сбой дочернего процесса |
| **`cancel`** | Отмена любых длительных операций (генерация кода, сборка, индексация) | Возврат в стабильное состояние | Нажатие `Esc` |
| **`recovery`** | Мгновенный откат файлового состояния проекта по `Ctrl+Alt+Z` (<80 мс) | Полное восстановление целостности | Нажатие шортката Safe Undo |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные и интеграционные тесты конвейера сборки

#### Команды сборки и проверки дистрибутива:
```powershell
# 1. Запуск статического аудита конфигурации и прав Tauri v2
python scripts/audit/tauri_audit.py .

# 2. Запуск статического анализа и тестов ядра
cargo test --workspace --release
pnpm vitest run

# 3. Пакетная сборка релизного инсталлятора NSIS
pnpm tauri build --target x86_64-pc-windows-msvc

# 4. Проверка целостности полученного инсталлятора
Get-FileHash -Algorithm SHA256 "src-tauri\target\release\bundle\nsis\LocalGhost-v1.0.0-x64-setup.exe"
```

### 5.2. Сквозная приемочная программа испытаний (71 фича / 13 экранов)

1. **Блок 1: Установка и развертывание (SCR-01, SCR-03, SCR-13):**
   - Установка из `.exe` на диск `C:\` и на альтернативный том `D:\`.
   - Прохождение визарда SCR-03 первичной настройки оборудования.
   - Создание проектов по 8 встроенным шаблонам без интернета.
2. **Блок 2: Редактор, Агенты и Безопасный откат (SCR-02, SCR-04):**
   - Открытие файла, работа подсветки синтаксиса Monaco, лигатур `===`, `=>`.
   - Вызов `Ctrl+K`: формулирование задачи $\rightarrow$ запуск тандема Кодер + Ревьюер $\rightarrow$ просмотр Split Diff $\rightarrow$ принятие изменений.
   - Нажатие `Ctrl+Alt+Z`: мгновенный откат изменений за $\le 80$ мс с проверкой файловой системы.
3. **Блок 3: Железо и Память (SCR-05, SCR-06, SCR-11):**
   - Проверка авто-тюнера: утилизация 8GB VRAM AMD RX 580, замер скорости $\ge 28$ т/с.
   - Проверка адаптивной памяти: семантический поиск по `sqlite-vec` на CPU Xeon AVX2.
   - Импорт локальной модели через Drag & Drop в SCR-11, парсинг заголовка GGUF за $\le 20$ мс, горячая смена модели Hot-Swap за $\le 1.5$ с.
4. **Блок 4: Разработческие инструменты (SCR-07, SCR-08, SCR-09, SCR-10, SCR-12):**
   - Менеджер настроек: каскад User vs Workspace, реактивная смена темы без перезагрузки окна.
   - Командная палитра `Ctrl+Shift+P` и поиск по файлам `Ctrl+P` (Nucleo matcher $\le 10$ мс).
   - Git GUI: стейджинг, создание AI-коммита, разрешение конфликтов слияния.
   - Debugger GUI: точка останова, stepping F10/F11, инспекция значений Scope Ghost Values.
   - Plugin Manager: оффлайн-импорт `.vsix`, блокировка сетевых сокетов Shield Audit, откат по `Ctrl+Alt+Z`.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1 (Zero Network Leakage):** Во время работы установленного приложения в сетевом сниффере зафиксировано ровно 0 исходящих сетевых пакетов во внешние сети.
- [ ] **AC-2 (Инсталляция на чистой машине):** Инсталлятор `LocalGhost-v1.0.0-x64-setup.exe` успешно устанавливается на физическую Windows 10/11 x64 без предустановленных средств разработки.
- [ ] **AC-3 (Hardware Autotune RX 580):** Локальный инференс `llama-server.exe` на Vulkan 1.3 использует 28 слоев в 8GB VRAM видеокарты AMD Radeon RX 580 и развивает скорость $\ge 28$ токенов/с.
- [ ] **AC-4 (Active Adaptive Memory):** Модель эмбеддингов `nomic-embed-text` функционирует на 10 ядрах CPU Xeon E5-2630 v4 через AVX2 с нулевым расходом видеопамяти карты RX 580.
- [ ] **AC-5 (Instant Safe Undo):** Комбинация клавиш `Ctrl+Alt+Z` мгновенно и чисто восстанавливает состояние файлов из SQLite WAL снимка за $\le 80$ мс.
- [ ] **AC-6 (Регрессионная полнота):** Все 13 экранов и все 71 фича успешно выполняют свои сценарии без ошибок и аварийных завершений.

### 5.4. Требования к Evidence Ledger (Финальный отчет о верификации)
- По завершении приемочных испытаний создается артефакт `RELEASE_VERIFICATION_REPORT.md` с контрольными суммами бинарников, логами netstat, замерами FPS и времени отклика, подписанный вердиктом `USER_ACCEPTED`.

---

## 6. Definition of Done (DoD)

- [ ] Успешно пройден статический аудит конфигурации и прав `tauri-audit` (0 failures): `python scripts/audit/tauri_audit.py .`.
- [ ] Успешно собрана релизная версия инсталлятора NSIS (`LocalGhost-v1.0.0-x64-setup.exe`).
- [ ] Проведена чистая установка на физический тестовый стенд (AMD RX 580 8GB + Xeon E5-2630 v4, Windows x64) в 100% Air-Gapped режиме.
- [ ] Сетевой аудит подтвердил 0 внешних пакетов (Air-Gapped Shield Verified).
- [ ] Все 13 экранов и 71 фича прошли сквозной регрессионный тест.
- [ ] Все 5 Киллер-фич подтвердили соответствие формулам ИКР на реальном оборудовании.
- [ ] Оформлен и подписан протокол пользовательской приемки `USER_ACCEPTED` (Gate Release Passed).
- [ ] Система готова к публичному релизу v1.0.0 MVP.
