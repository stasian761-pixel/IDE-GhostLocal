---
name: tauri-packager
description: >-
  Сборка релизных пакетов, бандлинг сайдкаров и верификация дистрибутива по Road Map 3.0 (Gate C3) в LocalGhost IDE.
  Используй ВСЕГДА при подготовке релиза (TASK-042, FEAT-SCR13-026), настройке tauri.conf.json под NSIS,
  встраивании llama-server.exe и sqlite-vec.dll, ликвидации относительных путей std::env::current_dir(),
  проверке чистой установки на тестовой машине и верификации отсутствия внешней сетевой телеметрии в релизе.
  Команды вызова: /packager, /release-verify.
---

# Навык: Релизная упаковка & Packaged Verification Gate C3 (`tauri-packager`)

> **Проект:** LocalGhost IDE — 100% Offline-First AI-IDE  
> **Связанные регламенты:**  
> - 📦 [12-packaged-release-invariants.md](file:///k:/New%20project%20IDE/Rules/12-packaged-release-invariants.md)  
> - 🛡️ [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md)  
> - ⚡ [02-hardware-budget-sidecar-rules.md](file:///k:/New%20project%20IDE/Rules/02-hardware-budget-sidecar-rules.md)  
> - 🔍 [tauri-audit](file:///k:/New%20project%20IDE/Skills/tauri-audit/SKILL.md)  
> **Команды вызова:** `/packager`, `/release-verify`  
> **Целевой формат:** NSIS Installer (`.exe`), Windows x64 (MSVC)

---

## 1. Назначение и контекст применения

Навык **`tauri-packager`** обеспечивает автоматизацию сборки финального дистрибутива десктопного приложения LocalGhost IDE, упаковку внешних бинарных модулей (Sidecars), динамических библиотек (`sqlite-vec.dll`, `vulkan-1.dll`) и проведение приемочного тестирования по нормам **Road Map 3.0 Gate C3 (Packaged Verification)**.

### Главный инвариант:
Работа в dev-режиме (`cargo tauri dev`) не доказывает работу в релизе. Статус `RELEASED` разрешается выставлять только после установки и сквозного прогона сценария в изолированной чистой среде Windows без инструментов разработчика.

---

## 2. Пошаговый протокол реализации

### Шаг 1. Конфигурация манифеста сборщика `tauri.conf.json`
В секции `bundle` объявляются все нативные компоненты:

```json
{
  "bundle": {
    "active": true,
    "targets": ["nsis"],
    "icon": ["icons/icon.ico"],
    "resources": [
      "binaries/llama-server.exe",
      "binaries/sqlite-vec.dll",
      "templates/*"
    ],
    "windows": {
      "nsis": {
        "installMode": "currentUser",
        "deleteDataOnUninstall": false,
        "displayLanguageSelector": false
      },
      "wix": null
    }
  }
}
```

### Шаг 2. Аудит путей в релизном бинарнике
Проверка запрета на использование относительных путей:
- Запрещен `std::env::current_dir()`.
- Все пути к ресурсам приложения резолвятся через `app.path().resolve_resource(...)`.
- Все пользовательские базы данных и логи пишутся в `app.path().app_data_dir()` и `app.path().app_local_data_dir()`.

### Шаг 3. Запуск чистой сборки релиза
Команда генерации подписанного установщика:

```bash
# 1. Сборка фронтенда и нативного ядра
npm run build
cargo tauri build --target x86_64-pc-windows-msvc

# 2. Проверка полученного артефакта
# src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/LocalGhost-Setup.exe
```

### Шаг 4. Чеклист Clean Machine Audit (Gate C3)
Установщик запускается в чистой тестовой машине Windows 10/11 x64:

```text
┌────────────────────────────────────────────────────────────────────────┐
│                   ПРОТОКОЛ ПРИЕМОЧНОГО ТЕСТИРОВАНИЯ                    │
├────────────────────────────────────────────────────────────────────────┤
│ 1. [ ] Установка проходит в %LOCALAPPDATA%\Programs\LocalGhost         │
│ 2. [ ] Ярлык на рабочем столе и в меню «Пуск» создан корректно         │
│ 3. [ ] Приложение стартует без запроса UAC Администратора              │
│ 4. [ ] WebView2 Runtime: корректно подхватывается системный рантайм    │
│ 5. [ ] Мониторинг сети Wireshark: 0 исходящих пакетов в интернет        │
│ 6. [ ] llama-server Vulkan запускается и подключается к 127.0.0.1       │
│ 7. [ ] Чекпоинты и проектные базы создаются в .localghost/             │
│ 8. [ ] Полная деинсталляция через Windows Settings удаляет все файлы   │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Чеклист проверки перед закрытием задачи

- [ ] В `tauri.conf.json` включены `llama-server.exe` и `sqlite-vec.dll`.
- [ ] Сборка `cargo tauri build` завершилась с кодом `0`.
- [ ] Размер NSIS установщика укладывается в допустимый бюджет.
- [ ] Проверен запуск установленного `.exe` вне директории исходников проекта.
- [ ] Отработан сценарий корректной деинсталляции.
