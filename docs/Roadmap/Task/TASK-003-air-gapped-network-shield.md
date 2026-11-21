# TASK-003: Аппаратный сокет-файрвол ядра (loopback 127.0.0.1, перехват внешних соединений, consent gate)

> **Статус:** ✅ DEV_VERIFIED / REVIEW_PASSED (Road Map 3.0 / Phase 0 — Security Foundation)  
> **Целевой релиз:** v1.0.0 (MVP)  
> **Связанные экраны:** [SCR-01: Экран приветствия](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md), [SCR-02: Главное рабочее пространство](file:///k:/New%20project%20IDE/docs/Screens/SCR-02-main-workspace.md), [SCR-07: Настройки среды](file:///k:/New%20project%20IDE/docs/Screens/SCR-07-settings-modal.md)  
> **Связанные фичи:** [FEAT-SCR01-004: Виджет Air-Gapped Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md), [FEAT-SCR09-021: Remote Sync Precommit Shield](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/README.md), [FEAT-SCR11-024: Air-Gapped Download Gateway](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md)  
> **Киллер-фичи:** 🛡️ Киллер-фича №3: Local Ghost Shield (Физический экран приватности)  
> **Связанные навыки:** [Skills/dev-doc-guide/SKILL.md](file:///k:/New%20project%20IDE/Skills/dev-doc-guide/SKILL.md), [Skills/air-gapped-shield-skill.md](file:///k:/New%20project%20IDE/Skills/air-gapped-shield-skill.md), [Skills/code-quality-skill.md](file:///k:/New%20project%20IDE/Skills/code-quality-skill.md), [Skills/doc-updater/SKILL.md](file:///k:/New%20project%20IDE/Skills/doc-updater/SKILL.md)  
> **Файлы задачи:** `docs/Roadmap/Task/TASK-003-air-gapped-network-shield.md`  

---

## 1. Назначение и продуктовая ценность (Why & User Impact)

### Проблема пользователя (Market Problem)
Большинство современных редакторов кода и AI-инструментов (VS Code, Cursor, Windsurf, GitHub Copilot) работают как сетевые клиенты, скрытно отсылая во внешние облачные сервисы расширенную телеметрию, дампы стеков, фрагменты исходного кода и метаданные проектов. Это делает их неприменимыми на закрытых предприятиях, в финансовом секторе, при разработке криптографических модулей и в условиях строгих соглашений о неразглашении (NDA). Даже при включении так называемого «приватного режима» разработчик не имеет гарантий, что сторонний плагин или сам редактор не откроет незаметный сокет во внешнюю сеть.

### Формула Идеального Конечного Результата (ИКР / IFR)
Ядро Rust на уровне сетевого стека приложения блокирует любые исходящие и входящие сокеты за пределами петлевого интерфейса `127.0.0.1` (loopback). Приложение физически не может отправить ни одного байта наружу без санкционированного пользователем диалогового подтверждения (Consent Gate). Разрешены строго два изолированных шлюза: Model Hub Gateway (загрузка моделей с Hugging Face) и Git Remote Gateway (`push`/`fetch`), причем каждая попытка несанкционированного доступа плагинов мгновенно пресекается и логируется в базу аудита.

### Пользовательский Playback сценарий (Given / When / Then)
- **Given:** В IDE открыт приватный проект с коммерческой тайной. В статус-баре непрерывно горит зеленый значок `🛡️ Air-Gapped Shield: 100% Local`.
- **When:** Установленный плагин или фоновый процесс пытается выполнить HTTP-запрос на внешний адрес (например, `https://api.telemetry.io`).
- **Then:** Сокет-файрвол ядра Rust перехватывает попытку до установления TCP-соединения, запрос блокируется с кодом `403 Forbidden: Blocked by Local Ghost Shield`, в статус-баре значок щита кратковременно пульсирует янтарным цветом, в базу `app_state.db.extension_audit_logs` записывается факт попытки с указанием стека вызовов, а пользователь получает уведомление об успешной блокировке утечки.

---

## 2. Связанные фичи и матрица требований (Traceability Matrix)

| Requirement ID | Название фичи / Требования | Приоритет | Ссылка на спецификацию |
|:---|:---|:---:|:---|
| `REQ-SHIELD-001` | Блокировка всех исходящих сокетов кроме `127.0.0.1` / `::1` | Must | [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) |
| `REQ-SHIELD-002` | Виджет Air-Gapped Shield в статус-баре с индикацией состояния | Must | [FEAT-SCR01-004](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR01-004-air-gapped-shield-widget/README.md) |
| `REQ-SHIELD-003` | Диалоговый шлюз подтверждения (Consent Gate) для Model Hub | Must | [FEAT-SCR11-024](file:///k:/New%20project%20IDE/docs/Features/FEAT-SCR11-024-air-gapped-download-gateway/README.md) |
| `REQ-SHIELD-004` | Перехват и аудит сетевых обращений расширений и MCP | Must | [06-plugins-and-mcp-tools.md](file:///k:/New%20project%20IDE/docs/Develop/Data%20Base/06-plugins-and-mcp-tools.md) |
| `REQ-SHIELD-005` | Нулевая задержка проверки сокетов ($\le 0.1$ мс) | Must | [performance.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/performance.md) |

---

## 3. Техническая архитектура и компоненты реализации (How)

### 3.1. Rust Backend (Socket Guard & Custom Middleware)

#### Крейты и зависимости:
```toml
[dependencies]
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "stream"] }
tokio = { version = "1.40", features = ["full", "net"] }
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
thiserror = "1.0"
tracing = "0.1"
uuid = { version = "1.10", features = ["v4"] }
```

#### Архитектура Socket Guard (`src-tauri/src/security/network_shield.rs`):
```rust
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::sync::RwLock;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ShieldMode {
    StrictAirGapped,      // 100% блокировка, только 127.0.0.1
    ConsentGatePending,   // Ожидание действия юзера
    AuthorizedSession,    // Временная авторизация для загрузки конкретной модели
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetworkAccessAttempt {
    pub id: Uuid,
    pub timestamp: String,
    pub target_url: String,
    pub target_ip: Option<String>,
    pub source_component: String,
    pub is_allowed: bool,
    pub block_reason: Option<String>,
}

pub struct AirGappedNetworkShield {
    mode: Arc<RwLock<ShieldMode>>,
    allowed_hosts: Arc<RwLock<Vec<String>>>,
    is_telemetry_blocked: AtomicBool,
}

impl AirGappedNetworkShield {
    pub fn new() -> Self {
        Self {
            mode: Arc::new(RwLock::new(ShieldMode::StrictAirGapped)),
            allowed_hosts: Arc::new(RwLock::new(vec![
                "127.0.0.1".into(),
                "localhost".into(),
                "::1".into(),
            ])),
            is_telemetry_blocked: AtomicBool::new(true),
        }
    }

    pub async fn validate_outbound_request(
        &self,
        target_url: &str,
        source: &str,
    ) -> Result<(), NetworkAccessAttempt> {
        let parsed = match url::Url::parse(target_url) {
            Ok(u) => u,
            Err(_) => {
                let attempt = self.create_attempt(target_url, source, false, Some("Invalid URL"));
                return Err(attempt);
            }
        };

        let host = parsed.host_str().unwrap_or("");
        let mode = *self.mode.read().await;

        // Если хост локальный loopback — разрешено всегда
        if host == "127.0.0.1" || host == "localhost" || host == "::1" {
            return Ok(());
        }

        // В строгом режиме — мгновенный отказ
        if mode == ShieldMode::StrictAirGapped {
            let attempt = self.create_attempt(
                target_url,
                source,
                false,
                Some("Air-Gapped Isolation: External network disabled"),
            );
            return Err(attempt);
        }

        // Проверка в списке авторизованных хостов для активного шлюза
        let allowed = self.allowed_hosts.read().await;
        if allowed.contains(&host.to_string()) && mode == ShieldMode::AuthorizedSession {
            return Ok(());
        }

        let attempt = self.create_attempt(
            target_url,
            source,
            false,
            Some("Destination not permitted in current security profile"),
        );
        Err(attempt)
    }

    fn create_attempt(
        &self,
        url: &str,
        source: &str,
        is_allowed: bool,
        reason: Option<&str>,
    ) -> NetworkAccessAttempt {
        NetworkAccessAttempt {
            id: Uuid::new_v4(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            target_url: url.to_string(),
            target_ip: None,
            source_component: source.to_string(),
            is_allowed,
            block_reason: reason.map(ToString::to_string),
        }
    }
}
```

#### Tauri IPC Команды сетевого щита (`src-tauri/src/commands/shield.rs`):
```rust
use tauri::{AppHandle, State, Emitter};
use crate::security::network_shield::{AirGappedNetworkShield, ShieldMode, NetworkAccessAttempt};

#[derive(serde::Serialize)]
pub struct ShieldStatusDto {
    pub mode: ShieldMode,
    pub is_loopback_only: bool,
    pub total_blocked_requests: u64,
}

#[tauri::command]
pub async fn cmd_get_shield_status(
    shield: State<'_, AirGappedNetworkShield>,
) -> Result<ShieldStatusDto, String> {
    Ok(ShieldStatusDto {
        mode: ShieldMode::StrictAirGapped,
        is_loopback_only: true,
        total_blocked_requests: 0,
    })
}

#[tauri::command]
pub async fn cmd_request_network_consent(
    app: AppHandle,
    shield: State<'_, AirGappedNetworkShield>,
    target_domain: String,
    purpose: String,
) -> Result<bool, String> {
    // Вызов диалога явного согласия пользователя
    app.emit("shield-consent-required", serde_json::json!({
        "domain": target_domain,
        "purpose": purpose
    })).map_err(|e| e.to_string())?;
    
    Ok(false) // По умолчанию отклонено до явного подтверждения
}
```

---

### 3.2. Frontend Layer (React 19 & Status Bar Shield)

#### Компонент виджета в строке состояния (`src/components/shield/AirGappedShieldWidget.tsx`):
```tsx
import React, { useState, useEffect } from 'react';
import { ShieldCheck, ShieldAlert, Lock } from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';

export const AirGappedShieldWidget: React.FC = () => {
  const [isAlert, setIsAlert] = useState(false);
  const [blockedCount, setBlockedCount] = useState(0);

  useEffect(() => {
    const unlisten = listen('shield-blocked-event', (event) => {
      setIsAlert(true);
      setBlockedCount((c) => c + 1);
      setTimeout(() => setIsAlert(false), 3000);
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  return (
    <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-slate-900/90 border border-slate-800 text-xs select-none">
      {isAlert ? (
        <ShieldAlert className="w-4 h-4 text-amber-400 animate-pulse" />
      ) : (
        <ShieldCheck className="w-4 h-4 text-emerald-400" />
      )}

      <span className={isAlert ? 'text-amber-300 font-medium' : 'text-slate-300'}>
        Air-Gapped Shield: {isAlert ? 'Попытка заблокирована' : '100% Local'}
      </span>

      {blockedCount > 0 && (
        <span className="px-1.5 py-0.2 rounded-full bg-slate-800 text-[10px] text-amber-400 font-mono">
          {blockedCount}
        </span>
      )}
    </div>
  );
};
```

---

### 3.3. Data & Storage
Журнал событий аудита безопасности сохраняется в таблице `extension_audit_logs` базы `app_state.db`:
```sql
CREATE TABLE IF NOT EXISTS extension_audit_logs (
    id TEXT PRIMARY KEY,
    extension_id TEXT,
    event_type TEXT NOT NULL CHECK (event_type IN ('network_attempt', 'fs_read', 'fs_write', 'process_spawn')),
    target_resource TEXT NOT NULL,
    action_taken TEXT NOT NULL CHECK (action_taken IN ('blocked', 'allowed_by_user', 'quarantined')),
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_event_type ON extension_audit_logs(event_type, created_at);
```

---

### 3.4. Hardware & NFR Constraints
- **Задержка:** Проверка адреса сокета в Rust $\le 0.1$ мс на поток благодаря сопоставлению IP-адресов в памяти без DNS-резолвинга в сеть.
- **Потребление ресурсов:** 0% CPU в режиме покоя.
- **Приоритет безопасности:** При любых сомнениях или невалидных URL сокет безусловно блокируется (`Fail-Closed` архитектура).

---

## 4. Матрица состояний UI (UI State Matrix)

| Состояние UI | Описание визуального представления | Доступные действия пользователя |
|:---|:---|:---|
| `idle` | Зеленый щит `🛡️ 100% Local`, все сокеты замкнуты на 127.0.0.1 | Клик для открытия модалки журнала аудита |
| `loading` | Проверка сетевых адаптеров при старте IDE | Ожидание |
| `partial/streaming` | Активна сессия скачивания весов из доверенного CDN | Просмотр прогресса, кнопка «Прервать и изолировать» |
| `success/ready` | Загрузка весов завершена, шлюз моментально закрыт | Возврат в строго изолированный режим |
| `empty` | Журнал заблокированных сетевых событий пуст | Информационная надпись «Утечек не обнаружено» |
| `validation_error` | Попытка плагина обратиться по недопустимому URL | Запись в аудит, отказ в доступе |
| `system_error` | Сбой драйвера виртуального адаптера | Уведомление «Аппаратный файрвол активен в аварийном режиме» |
| `disabled` | Режим Shield отключен быть не может (заблокировано политикой безопасности) | Действие недоступно |
| `retry` | Повторная попытка сетевого рукопожатия с локальным llama-server | Автоматический перезапуск loopback-сокета |
| `cancel` | Пользователь отклонил Consent Gate на открытие внешнего шлюза | Немедленное закрытие внешнего порта |
| `recovery` | Сброс сетевых разрешений при перезапуске приложения | Автоматический возврат к `StrictAirGapped` |

---

## 5. План тестирования и критерии приемки (Verification & Evidence)

### 5.1. Модульные тесты
- **Rust `tests/network_shield_test.rs`:**
  - Разрешение соединений к `http://127.0.0.1:11434` и `http://localhost:8080`.
  - Безусловная блокировка запросов к `http://8.8.8.8`, `https://api.openai.com`, `https://google.com`.
  - Тест генерации структурированного события `NetworkAccessAttempt`.

### 5.2. Интеграционные тесты
- Попытка выполнить сетевой запрос из UI через `window.fetch('https://external-api.com')` в режиме WebView2: перехват запроса, блокировка на уровне IPC/Tauri и фиксация события в логе аудита.

### 5.3. Критерии приемки (Acceptance Criteria)
- [ ] **AC-1:** Все сетевые соединения за пределы `127.0.0.1` / `::1` в штатном режиме блокируются ядром Rust.
- [ ] **AC-2:** Каждая попытка внешнего соединения регистрируется в SQLite таблице `extension_audit_logs`.
- [ ] **AC-3:** Виджет статусной строки корректно отображает статус `100% Local` и кратковременно переходит в режим тревоги при блокировке.
- [ ] **AC-4:** Шлюзы загрузки весов открываются строго по согласию пользователя и закрываются немедленно после завершения задачи.

### 5.4. Требования к Evidence Ledger
```powershell
# Команды проверки
cargo test --package localghost-core --test network_shield_test
# Тест блокировки внешнего сокета
cargo run --bin test_socket_firewall -- "https://api.github.com"
# Ожидаемый вывод:
# [Shield Audit] Intercepted outbound request to https://api.github.com
# [Shield Audit] Action: BLOCKED. Code: 403. Event written to DB. PASSED
```

---

## 6. Definition of Done (DoD)

- [ ] Модуль `AirGappedNetworkShield` внедрен во все сетевые клиенты backend Rust.
- [ ] Реализован React-виджет статус-бара `AirGappedShieldWidget`.
- [ ] База данных `app_state.db` сохраняет события перехвата сетевой активности.
- [ ] Тесты блокировки внешних сокетов успешно пройдены (100% pass).
- [ ] Документация в [SCR-01](file:///k:/New%20project%20IDE/docs/Screens/SCR-01-welcome-screen.md) и [security.md](file:///k:/New%20project%20IDE/docs/Develop/Non%20Functional%20Requirement/security.md) синхронизирована.