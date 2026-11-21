# [FEAT-SCR01-004-SUB] Архитектура сокет-файрвола и виджета Air-Gapped Shield

> Родительская фича: [← FEAT-SCR01-004: Виджет сетевой изоляции Air-Gapped Shield](./README.md)

---

## 1. Назначение (Purpose)
Детальная техническая спецификация сокет-файрвола ядра Tauri v2 (Rust), алгоритмов фильтрации исходящего трафика для гарантии 100% Offline-First изоляции, структуры данных телеметрии сетевой безопасности и протокола оповещения пользователя в интерфейсе [SCR-01](../../Screens/SCR-01-welcome-screen.md).

---

## 2. Входы и выходы (Inputs / Outputs)

- **Входные данные (Inputs):**
  - Запросы на открытие TCP/UDP сокетов от внутренних подсистем приложения и плагинов.
  - Порт локального сайдкара `llama-server.exe` (по умолчанию `127.0.0.1:8080`).
- **Выходные данные (Outputs):**
  - `ShieldStatus`: `{ isAirGapped: boolean, blockedAttempts: number, localEndpoint: string, activeAlert: boolean }`.
  - Системное событие `shield:socket_blocked`: `{ remoteAddr: string, processName: string, timestamp: number }`.
  - Побочный эффект: блокировка несанкционированных вызовов `connect()` с возвратом `std::io::ErrorKind::PermissionDenied`.

---

## 3. Сквозной флоу и логика переходов (Flow & Transitions)

### Пошаговый сценарий сетевой фильтрации:
1. **Инициализация ядра:** При старте Rust Core инициализирует сетевой фильтр `ShieldFirewall`.
2. **Перехват сетевого вызова:** Любой запрос на установку соединения проверяется на соответствие белому списку (`127.0.0.1` / `localhost`).
3. **Ветвление:**
   - *Адрес 127.0.0.1:* Соединение разрешается, трафик инференса поступает в сайдкар.
   - *Внешний адрес (напр. api.openai.com, telemetr):* Сокет немедленно сбрасывается (`RST`), счетчик блокировок инкрементируется, в UI отсылается событие тревоги.
4. **Реакция UI:** Бейдж в шапке окна [SCR-01](../../Screens/SCR-01-welcome-screen.md) кратковременно пульсирует янтарным цветом с показом всплывающего уведомления безопасности.

### ASCII-диаграмма фильтрации сетевого трафика:
```text
┌────────────────────────┐
│ Сетевой запрос из IDE  │
│ (Fetch / Socket / HTTP)│
└───────────┬────────────┘
            │
            ▼
┌────────────────────────┐
│ ⚙ Shield Firewall      │
│ Перехват в Rust Core   │
└───────────┬────────────┘
            │
            ▼
   < IP == 127.0.0.1? >──────────[НЕТ]──────────→ ┌──────────────────────────┐
            │                                     │ ⛔ Сброс соединения      │
          [ДА]                                    │ (Permission Denied)      │
            │                                     └─────────────┬────────────┘
            ▼                                                   │
┌────────────────────────┐                                      ▼
│ 🟢 Разрешить сокет:    │                               ┌──────────────────────────┐
│ Доступ к llama-server  │                               │ ⚠️ Событие тревоги в UI   │
└────────────────────────┘                               │ Пульсация бейджа Shield  │
                                                         └──────────────────────────┘
```

---

## 4. Специфичные бизнес-правила и алгоритмы (Detailed Rules)

### 4.1. Белый список разрешенных сетевых интерфейсов (Network Whitelist):
```rust
pub fn is_allowed_endpoint(ip: &std::net::IpAddr) -> bool {
    ip.is_loopback() // Разрешены строго 127.0.0.1 и ::1
}
```

### 4.2. Исключения для двух контролируемых шлюзов (Controlled Gateways):
1. **Model Hub Gateway ([SCR-11](../../Screens/SCR-11-model-hub.md) / [FEAT-SCR11-024](../FEAT-SCR11-024-air-gapped-download-gateway/README.md)):** Доступ во внешнюю сеть к доменам `huggingface.co` и доверенным CDN разрешается **только временно** при явном нажатии пользователем кнопки скачивания модели.
2. **Git Remote Gateway ([SCR-09](../../Screens/SCR-09-git-gui-panel.md) / [FEAT-SCR09-021](../FEAT-SCR09-021-remote-sync-precommit-shield/README.md)):** Доступ к удаленному Git-репозиторию разрешается **только временно** при явных командах пользователя `git push`, `git fetch`, `git pull`.
- В момент активности любого из двух шлюзов бейдж Shield переключается в состояние `Controlled Gateway`, явно уведомляя пользователя о расходе сетевого трафика.
- После завершения операции шлюз немедленно защелкивается обратно в режим 100% изоляции (`Air-Gapped`). Все остальные подсистемы (инференс AI, Monaco, LSP, RAG) всегда остаются заблокированными на loopback `127.0.0.1`.

---

## 5. Схемы данных и контракты API (API Contracts & Schemas)

### TypeScript DTO контракты:
```typescript
export interface ShieldStatusPayload {
  isAirGapped: boolean;        // true
  allowedHost: string;          // "127.0.0.1:8080"
  blockedAttemptsCount: number; // 0
  activeGateway: boolean;       // false (true только при активной загрузке модели или git push/fetch)
  activeGatewayType: 'model_hub' | 'git_remote' | null; // тип активного контролируемого шлюза
}

export interface BlockedSocketEvent {
  targetAddress: string;       // "198.51.100.24:443"
  sourceComponent: string;     // "untrusted_extension_v1"
  timestamp: number;           // UNIX ms
}
```

### Tauri Rust Command:
```rust
#[tauri::command]
pub async fn get_shield_status() -> Result<ShieldStatusPayload, String>;

#[tauri::command]
pub async fn reset_blocked_counter() -> Result<(), String>;
```

---

## 6. Обработка ошибок и сценарии восстановления (Error Handling & Recovery)

| Код / Тип события | Причина возникновения | Реакция интерфейса (UI) | Сценарий восстановления |
|---|---|---|---|
| `SHIELD_SOCKET_BLOCKED` | Плагин или скрипт попытался связаться с облаком | Бейдж пульсирует оранжевым цветом | Клик по бейджу показывает подробный лог заблокированного адреса |
| `ERR_LOOPBACK_BIND_FAILED` | Другой системный сервис занял loopback-сокет | Красный алерт в шапке окна | Автоматический выбор альтернативного локального порта |

---

## 7. Пограничные случаи (Edge Cases)

- **Кейс 1 (DNS утечки / DNS Leaks):** Приложению запрещено вызывать резолвинг доменных имен через системный DNS-клиент Windows во время штатной работы. Все обращения к сайдкару используют литеральный IP `127.0.0.1`, исключая любые DNS-пакеты в локальную сеть.
- **Кейс 2 (Windows WSL/Hyper-V мосты):** Виртуальные сетевые адаптеры с серыми IP-адресами (`192.168.x.x`, `172.16.x.x`) также блокируются политикой Shield.
