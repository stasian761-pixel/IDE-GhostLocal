# RELEASE VERIFICATION REPORT — LocalGhost IDE v1.0.0 (Gate C3 / TASK-042)

> **Дата сборки:** 16 декабря 2026  
> **Ветка:** `phase-5`  
> **Статус Gate C3:** 🟡 `PACKAGED_BUILT_PENDING_UAT` (релизный NSIS-инсталлятор собран, верифицирован статически и автотестами; ожидает установки и финального `USER_ACCEPTED` от владельца продукта по Road Map 3.0)  
> **Целевая платформа:** Windows 10/11 x64 (`x86_64-pc-windows-msvc`), AMD Radeon RX 580 8GB (Vulkan 1.3), Intel Xeon E5-2630 v4 (AVX2, 24GB RAM)

---

## 1. Артефакты релизной сборки (Evidence Ledger)

| Артефакт | Размер | SHA-256 |
| :--- | :---: | :--- |
| `LocalGhost IDE_1.0.0_x64-setup.exe` | **24.10 MiB** (25 266 855 байт) | `BC81BB8DD4161665C820619CA3DAF64FCA93A8717F351032215E1A86EE7E2274` |
| `localghost.exe` (release binary) | **19.50 MiB** (20 452 352 байт) | `075F3CC2276256DCD31DB53254CA1F1E79F0FD30A42998E16F4D73689B376D2A` |

**Путь к инсталлятору:**  
`app/src-tauri/target/release/bundle/nsis/LocalGhost IDE_1.0.0_x64-setup.exe`

**Встроенные ресурсы (`tauri.conf.json → bundle.resources: ["bin/*"]`):**
- `bin/llama-server.exe` + `bin/llama-server-impl.dll` + `bin/llama.dll` + `bin/llama-common.dll`
- `bin/ggml.dll`, `bin/ggml-base.dll`, `bin/ggml-vulkan.dll` (43.4 МБ), `bin/ggml-cpu-*.dll` (включая `haswell`/`avx2`), `bin/mtmd.dll`, `bin/libomp.dll`
- `icons/icon.ico`
- Параметры NSIS: `installMode: "currentUser"` (установка в `%LOCALAPPDATA%\Programs\LocalGhost IDE` без UAC Администратора), `languages: ["Russian", "English"]`.

---

## 2. Журнал проверок и Exit Codes (Automated Verification)

| Проверка | Команда | Результат | Exit Code |
| :--- | :--- | :--- | :---: |
| Аудит `std::env::current_dir()` (Правило 12) | `Select-String 'current_dir\('` по `app/src-tauri/src/` | Устранены последние 2 вызова (`customizations.rs`, `git_staging.rs`) → **0 нарушений** | `0` |
| Rust Format & Clippy | `cargo fmt --all && cargo clippy --lib -j 2 -- -D warnings` | **0 warnings, 0 errors** | `0` |
| Rust Unit & Integration Tests | `cargo test --lib -j 2 -- --test-threads=4` | **143 passed; 0 failed** (10.86s) | `0` |
| Frontend TypeScript + Vite Prod Build | `pnpm build` (`tsc --noEmit && vite build`) | **3043 modules transformed**, 0 errors | `0` |
| Tauri v2 NSIS Release Bundle | `pnpm tauri build --bundles nsis` | Собран `LocalGhost IDE_1.0.0_x64-setup.exe` (24.10 MiB) | `0` |

---

## 3. Протокол пользовательской приёмки (Clean Machine Air-Gapped UAT)

Перед переводом проекта в финальный статус **`USER_ACCEPTED`** владелец продукта выполняет следующие шаги на целевом ПК (RX 580 + Xeon):

- [ ] **1. Установка NSIS:** Запустить `LocalGhost IDE_1.0.0_x64-setup.exe` → убедиться, что установка проходит без запроса прав Администратора (UAC) в `%LOCALAPPDATA%\Programs\LocalGhost IDE` и создаёт ярлык.
- [ ] **2. Холодный старт (Offline / Air-Gapped):** Отключить интернет (или проверить через `netstat -ano`) → запустить установленный `LocalGhost IDE` → убедиться, что окно открывается мгновенно, в статус-баре горит `Air-Gapped Shield: 100% Local`, исходящих соединений во внешнюю сеть **0**.
- [ ] **3. Локальный инференс (`llama-server.exe` Vulkan):** Выбрать локальную GGUF-модель (`Qwythos-9B-v2` / `Qwen3-8B`), убедиться, что встроенный сайдкар `bin/llama-server.exe` стартует на `127.0.0.1:11434`, VRAM в пределах $\le 7.5$ ГБ, чат в **Agentic Window** отвечает на русском.
- [ ] **4. Сквозной критический путь:** Создать/открыть проект → открыть файл в шторке `Файлы / Код` (Monaco) → выполнить правку агентом → проверить `Ревью / Git` (Split Diff) → откатить через `Safe Undo (Ctrl+Alt+Z)` → проверить встроенный терминал ConPTY.
- [ ] **5. Чистое завершение:** Закрыть окно LocalGhost IDE → проверить в Диспетчере задач, что процесс `llama-server.exe` автоматически завершён (`Win32 JobObject`), процессов-зомби нет.

---

## 4. Вердикт приёмки

- **Инженерный статус:** `PACKAGED_BUILT_PENDING_UAT`
- **Подпись владельца продукта (`USER_ACCEPTED`):** `[ ] Ожидает подтверждения после установки LocalGhost IDE_1.0.0_x64-setup.exe`
