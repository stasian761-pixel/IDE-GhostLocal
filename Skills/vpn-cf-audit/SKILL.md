---
name: vpn-cf-audit
description: >-
  Полная сквозная проверка и диагностика всей цепочки VPN-сервера (VPS 132.243.29.40), настроек интерфейса Happ (Wintun happ-xray, DNS, MTU, TLS Fragment) и инфраструктуры Cloudflare (Tunnel, CDN, WARP WireGuard).
  Используй этот скилл ВСЕГДА и БЕЗ ИСКЛЮЧЕНИЙ, когда пользователь вызывает команды /vpn-verify, /check-vpn, /vpn-audit, /happ-cf-audit или просит проверить, протестировать, отладить VPN, сервер 132.243.29.40, настройки Happ, Cloudflare, прохождение пингов, таймауты, маршрутизацию трафика, а также при проблемах с доступом к Google Gemini или стримингом в Antigravity.
  ГЛАВНЫЙ ИНВАРИАНТ СКИЛЛА: все диагностические процедуры, синтетические тесты и проверки выполняются СТРОГО БЕЗ ОТКЛЮЧЕНИЯ И БЕЗ ПЕРЕЗАПУСКА КЛИЕНТА HAPP.
---

# 🛡️ VPN, Happ & Cloudflare Full-Chain Infrastructure Audit (`vpn-cf-audit`)

Специализированный инженерный скилл для глубокой сквозной диагностики сетевой цепочки:
**Клиент Happ (Windows Wintun) → Провайдерский ТСПУ/DPI → Cloudflare Edge/Tunnel → Сервер VPS Xray (132.243.29.40) → Cloudflare WARP Outbound → Google Gemini / Antigravity IDE**.

> ⛔ **ГЛАВНЫЙ ИНВАРИАНТ СКИЛЛА (ZERO DOWNTIME):**  
> **ВСЕ ПРОЦЕССЫ, ТЕСТЫ, СУБАГЕНТНЫЕ ЗАДАЧИ И ПРОВЕРКИ ПРОИСХОДЯТ СТРОГО БЕЗ ОТКЛЮЧЕНИЯ HAPP.**  
> Категорически запрещено останавливать процесс `Happ.exe`, выключать сетевой адаптер `happ-xray` или сбрасывать маршруты. Разрыв туннеля уничтожает сессию Antigravity IDE и активирует гео-блокировку Google Gemini!

---

## 1. Архитектура и связанные ресурсы скилла

Скилл организован по стандарту прогрессивного раскрытия (Progressive Disclosure):

* **Спецификация команды вызова:** [`command.md`](./command.md) — регламент команды `/vpn-verify` и алиасов `/check-vpn`, `/vpn-audit`.
* **Архитектура 4 итераций:** [`references/chain_architecture.md`](./references/chain_architecture.md) — сквозная схема и распределение ролей субагентов.
* **Матрица первопричин («Что могло пойти не так»):** [`references/failure_matrix_rca.md`](./references/failure_matrix_rca.md) — каталог из 20+ типовых аварийных сценариев (521, 522, 524, MTU drop, DNS leak, Reality handshake timeout) и их готовые решения.
* **Инженерные правила Gemini & Antigravity:** [`references/gemini_antigravity_rules.md`](./references/gemini_antigravity_rules.md) — таймаут 100с в Cloudflare, MTU 1280 для потока, ALPN `h2`, селективный роутинг в WARP.
* **Руководство по клиенту Happ:** [`references/happ_configuration_guide.md`](./references/happ_configuration_guide.md) — настройка Wintun, защита от утечек DNS, TLS Fragment.
* **Инфраструктура Cloudflare:** [`references/cloudflare_setup_guide.md`](./references/cloudflare_setup_guide.md) — Quick Tunnel vs Named Tunnel, режим Full Strict, Orange/Grey cloud.
* **Исполняемые скрипты диагностики:**
  * [`scripts/test_traffic_chain.py`](./scripts/test_traffic_chain.py) — живой синтетический зонд проверки всей цепочки (DNS, TCP, TLS Reality, Gemini, SSE endurance).
  * [`scripts/verify_vps.py`](./scripts/verify_vps.py) — прямой SSH-аудит сервера `132.243.29.40` через Paramiko (Xray, Cloudflared, порты, BBR, sysctl).
  * [`scripts/evidence_ledger.py`](./scripts/evidence_ledger.py) — сбор результатов в таблицу Road Map 3.0 Evidence Ledger.
* **Тестовый набор (Evals):** [`evals/evals.json`](./evals/evals.json) — верификационные тесты скилла.

---

## 2. 4-Итерационная модель субагентов

Сквозная проверка цепочки декомпозируется на 4 независимые итерации, выполняемые субагентами:

```
[Пользовательский вызов /vpn-verify]
                    │
                    ▼
┌────────────────────────────────────────────────────────┐
│ ИТЕРАЦИЯ 1: Клиентский контур (Happ Client Subagent)   │
│ • Проверка статуса сетевого адаптера happ-xray (Up)   │
│ • Проверка MTU интерфейса (норма: 1280-1420)           │
│ • Проверка утечки DNS (не допустить 77.88.8.8)         │
│ • Синтаксис и целостность базы subs.db                 │
└────────────────────────────┬───────────────────────────┘
                             │
                             ▼
┌────────────────────────────────────────────────────────┐
│ ИТЕРАЦИЯ 2: Транзит и Cloudflare (CF Edge Subagent)    │
│ • Резолвинг независимых DoH (1.1.1.1 / 8.8.8.8)        │
│ • Пинг и латентность до Anycast шлюзов Cloudflare      │
│ • Проверка активности Quick Tunnel (*.trycloudflare)   │
│ • Контроль режима шифрования (Full vs Full Strict)     │
└────────────────────────────┬───────────────────────────┘
                             │
                             ▼
┌────────────────────────────────────────────────────────┐
│ ИТЕРАЦИЯ 3: Сервер VPS (VPS Core Subagent)             │
│ • Прямой SSH-коннект к 132.243.29.40:22 (Paramiko)    │
│ • Проверка статуса xray, cloudflared, hysteria, tuic  │
│ • Аудит портов: 443 (Reality), 2053 (XHTTP), 8080 (WS) │
│ • Проверка ядра: BBR включен, net.ipv4.ip_forward=1    │
│ • Валидация Reality Dest (yahoo.com:443)               │
└────────────────────────────┬───────────────────────────┘
                             │
                             ▼
┌────────────────────────────────────────────────────────┐
│ ИТЕРАЦИЯ 4: Выходной узел & AI (AI Egress Subagent)    │
│ • Проверка Cloudflare WARP на VPS (WireGuard)          │
│ • Геолокация Egress IP (loc != RU, BY, IR)             │
│ • Тестовый запрос к generativelanguage.googleapis.com  │
│ • Стресс-тест удержания SSE потока (10-60 секунд)      │
│ • Согласование ALPN h2 (мультиплексирование HTTP/2)    │
└────────────────────────────────────────────────────────┘
```

---

## 3. Инженерные параметры и критические требования

### 3.1. Параметры доступа к инфраструктуре
* **IP VPS:** `132.243.29.40`
* **Пользователь SSH:** `root`
* **Пароль SSH:** `Passtemp1234`
* **Порты на VPS:**
  * `22/tcp`: SSH Management
  * `443/tcp`: VLESS + XTLS-rprx-vision + Reality (Dest: `yahoo.com:443`, SNI: `yahoo.com, gateway.icloud.com, dl.google.com`)
  * `2053/tcp`: VLESS + XHTTP + Reality (Dest: `eh.vk.com:443`, Path: `/xhttp-vless`)
  * `8080/tcp`: VLESS + WebSocket plain (Path: `/vibe-vless`, проксируется в Cloudflare Tunnel)
  * `443/udp`: Hysteria2 (QUIC)
  * `8446/udp`: TUIC Server

### 3.2. Что пользователь мог не учесть для Gemini и Antigravity
1. **Cloudflare 100s Idle Drop:** При работе через Cloudflare WebSocket соединение рвется ровно через 100 секунд молчания. Требуется `tcpKeepAliveInterval: 15` в `sockopt` либо использование прямого VLESS-Reality 443 для IDE.
2. **MTU 1280 в WireGuard WARP:** Если на клиенте MTU равен 1500, стриминг длинного кода в Antigravity будет зависать на середине из-за молчаливого сброса фрагментированных пакетов.
3. **Утечка DNS на Яндекс `77.88.8.8`:** В логах Happ зафиксировано использование `77.88.8.8`. Это опасно, так как запросы `*.googleapis.com` уходят незашифрованными к провайдеру РФ и фильтруются ТСПУ. Обязателен переход на Remote DoH (`1.1.1.1`).
4. **Согласование ALPN `h2`:** Для Gemini API критически важен HTTP/2. Reality обязан согласовывать `ALPN: h2`.
5. **Разделение Оранжевого и Серого облака Cloudflare:** VLESS-Reality порт 443 **НЕЛЬЗЯ** проксировать через Cloudflare CDN (Orange Cloud), только Grey Cloud (DNS only). Через Orange Cloud работает только WebSocket (порт 8080).

---

## 4. Сценарий выполнения аудита

При запуске команды `/vpn-verify` агент выполняет следующие шаги:

1. **Шаг 1: Живой синтетический зонд (БЕЗ ОТКЛЮЧЕНИЯ HAPP)**
   ```powershell
   python "k:\New project IDE\.agents\skills\vpn-cf-audit\scripts\test_traffic_chain.py"
   ```
   *Замеряет:* DNS резолвинг, TCP-хэндшейки до 443/2053/8080, TLS 1.3 Reality хэндшейк с `yahoo.com`, доступность `generativelanguage.googleapis.com`, стабильность потока.

2. **Шаг 2: Удаленный SSH-аудит сервера VPS**
   ```powershell
   python "k:\New project IDE\.agents\skills\vpn-cf-audit\scripts\verify_vps.py"
   ```
   *Проверяет:* демоны `xray`, `cloudflared`, порты, BBR, sysctl, routing в `server_config.json`, текущий URL `*.trycloudflare.com`.

3. **Шаг 3: Сопоставление с матрицей отказов (RCA)**
   Если выявлен статус `FAIL` или `WARN` — агент обращается к [`references/failure_matrix_rca.md`](./references/failure_matrix_rca.md) и выдает точную техническую причину с готовой командой устранения.

4. **Шаг 4: Формирование Evidence Ledger**
   Формируется сводный отчет в формате Markdown Evidence Ledger с кликабельными ссылками на конфигурационные файлы и журналы.
