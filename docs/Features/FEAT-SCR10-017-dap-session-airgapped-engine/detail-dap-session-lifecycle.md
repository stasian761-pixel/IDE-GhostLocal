# [FEAT-SCR10-017-SUB] Жизненный цикл сессий DAP и протокол сетевой изоляции

> Родительская фича: [← FEAT-SCR10-017: Движок управления сессиями DAP и изоляцией отладки](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация нативного слоя управления процессами отладки по протоколу **Debug Adapter Protocol (DAP)** в ядре **Tauri v2 (Rust)**, алгоритмов безопасного перехвата сетевых портов, изоляции петлевого интерфейса `127.0.0.1` под защитой **Local Ghost Shield**, схемы конфигурационного файла `.localghost/launch.json` и межпроцессного взаимодействия (IPC) для экрана [SCR-10](../../Screens/SCR-10-debugger-gui.md).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Персистентное хранилище профилей: реляционная таблица `debug_launch_configs` базы `<project_root>\.localghost\project.db` (DDL 08) с DPAPI-шифрованием переменных окружения `env_json` (`CryptProtectData`), зеркалируемая в файл `.localghost/launch.json`.
  - Команда пользователя: запуск (`F5`), остановка (`Shift+F5`), перезапуск (`Ctrl+Shift+F5`).
  - Сигналы готовности дочернего процесса (stdio-потоки, сокет `127.0.0.1:9229`).
- **Выходные данные (Outputs):**
  - Обновленные записи в таблице `debug_launch_configs` SQLite `project.db`.
  - Структурированные события `debug:session_state_change` в шину React.
  - Двусторонний асинхронный поток JSON-RPC сообщений DAP между IDE и отладочным адаптером.
  - Изолированный PID процесса в составе Win32 Job Object для гарантированного предотвращения зомби-процессов.

---

## 3. Сквозной флоу и жизненный цикл DAP-сессии

### Сценарий старта и рукопожатия (Handshake Protocol):
1. **Чтение конфигурации:** Пользователь выбирает профиль (например, *«Debug Vitest Tests»*). Rust-бэкенд валидирует параметры `runtimeExecutable`, `args` и `cwd`.
2. **Проверка петлевого порта:** Модуль `PortAllocator` сканирует диапазон `9229..9299` на петлевом адресе `127.0.0.1` и резервирует свободный порт.
3. **Генерация сессионного токена (`DAP_HANDSHAKE_NONCE`):** По стандарту NFR [security.md#L43-54](../../Develop/Non%20Functional%20Requirement/security.md#L43) ядро Rust генерирует криптографический одноразовый токен (32 байта / 64 hex, TTL 15 секунд) через `ring::rand::SystemRandom`. Попытка подключения к порту отладки без валидного nonce сбрасывается.
4. **Создание изоляционного Job Object:** Дочерний процесс отладки помещается в Win32 `JobObject` пула `job_workers_aux` с флагом `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` и жестким лимитом RAM **1024 МБ (1 ГБ)** (`JOB_OBJECT_LIMIT_PROCESS_MEMORY` / `JOB_OBJECT_LIMIT_JOB_MEMORY`). При превышении лимита отлаживаемый процесс аварийно завершается без ущерба для IDE.
5. **Спавн отладочного процесса:** Дочерний процесс запускается в изолированном контексте с флагом `--inspect-brk=127.0.0.1:{port}`.
6. **DAP Initialize Handshake:**
   - Отправка DAP-запроса `initialize` с передачей `handshakeNonce` и возможностями IDE (supportsConditionalBreakpoints, supportsHitConditionalBreakpoints).
   - Получение ответа от адаптера с картой возможностей.
   - Отправка запроса `launch` или `attach`.
   - Регистрация существующих брейкпоинтов через `setBreakpoints` ([FEAT-SCR10-018](../FEAT-SCR10-018-breakpoint-stepping-controller/README.md)).
   - Завершающий запрос `configurationDone`.
7. **Переход в состояние Running:** Снятие начальной паузы и уведомление UI об активной сессии.

### ASCII-диаграмма жизненного цикла DAP и изоляции Shield:
```text
┌────────────────────────────────────────────────────────┐
│ Пользователь: Выбор профиля + Нажатие клавиши F5       │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ ⚙ Rust Tauri Backend: Валидация launch.json            │
│ • Проверка локальных путей и аргументов запуска        │
│ • Сканирование свободных портов на 127.0.0.1 (9229+)   │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ 🛡️ Local Ghost Shield: Проверка сетевого контура      │
│ Запрет привязки к 0.0.0.0 или внешним сетевым картам   │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ ⚙ Win32 API: Создание Job Object (лимит 1024 МБ RAM)  │
│ node.exe --inspect-brk=127.0.0.1:9229 vitest.mjs       │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ ⏳ DAP Handshake (JSON-RPC stdio/TCP):                 │
│ 1. IDE -> Adapter: initialize                          │
│ 2. Adapter -> IDE: initialized response                │
│ 3. IDE -> Adapter: setBreakpoints / setExceptionBkp    │
│ 4. IDE -> Adapter: configurationDone                   │
└───────────────────────────┬────────────────────────────┘
                            │
                            ▼
┌────────────────────────────────────────────────────────┐
│ 🟢 Сессия активна: Реактивное обновление UI [SCR-10]   │
│ Тулбар F5/F10/F11 активен, REPL открыт, Shield: 100%   │
└────────────────────────────────────────────────────────┘
```

---

## 4. Спецификация контрактов и структур данных (TypeScript / Rust DTO)

### Контракт состояния сессии отладки:
```typescript
export type DapSessionStatus = 
  | 'idle' 
  | 'validating' 
  | 'launching' 
  | 'running' 
  | 'paused' 
  | 'restarting' 
  | 'terminated' 
  | 'error';

export interface DapSessionDescriptor {
  readonly sessionId: string;
  readonly name: string;
  readonly type: 'node' | 'python' | 'lldb';
  readonly pid: number;
  readonly port: number;
  readonly loopbackHost: '127.0.0.1';
  readonly handshakeNonce: string; // Одноразовый криптографический токен DAP_HANDSHAKE_NONCE (TTL 15c)
  readonly status: DapSessionStatus;
  readonly startTime: number;
}
```

### Спецификация профиля запуска `launch.json`:
```typescript
export interface LaunchConfiguration {
  readonly version: '0.2.0';
  readonly configurations: Array<{
    name: string;
    type: 'node' | 'python' | 'lldb' | 'gdb';
    request: 'launch' | 'attach';
    program?: string;
    runtimeExecutable?: string;
    runtimeArgs?: string[];
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
    console?: 'internalConsole' | 'integratedTerminal' | 'externalTerminal';
    skipFiles?: string[];
    autoAttachChildProcesses?: boolean;
  }>;
}
```

---

## 5. Обработка сбоев и механизм чистого перезапуска (Recovery Protocol)

1. **Гарантированное уничтожение зависших процессов:** При нажатии `Shift+F5` или аварийном падении Rust вызывает `TerminateJobObject(hJob, 1)`. Это исключает ситуации, когда зомби-процесс продолжает удерживать порт `9229` или нагружать процессор Intel Xeon E5-2630 v4.
2. **Автоматический ретрай порта:** Если порт `9229` оказался занят сторонним приложением, отладчик прозрачно инкрементирует номер (`9230`, `9231`...) и перезапускает команду с обновленным флагом.
3. **Отсутствие адаптера:** При коде возврата `ADAPTER_NOT_FOUND` интерфейс не падает в пустой экран, а отображает информационный баннер со ссылкой на оффлайн-менеджер расширений [SCR-12](../../Screens/SCR-12-plugin-manager.md).
