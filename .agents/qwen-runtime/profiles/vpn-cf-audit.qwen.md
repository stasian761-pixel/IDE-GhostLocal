# SKILL: vpn-cf-audit
TRIGGER: >-

## INSTRUCTIONS
# 🛡️ VPN, Happ & Cloudflare Full-Chain Infrastructure Audit (`vpn-cf-audit`)

Специализированный инженерный скилл для глубокой сквозной диагностики сетевой цепочки:
**Клиент Happ (Windows Wintun) → Провайдерский ТСПУ/DPI → Cloudflare Edge/Tunnel → Сервер VPS Xray (132.243.29.40) → Cloudflare WARP Outbound → Google Gemini / Antigravity IDE**.

> ⛔ **ГЛАВНЫЙ ИНВАРИАНТ СКИЛЛА (ZERO DOWNTIME):**
> **ВСЕ ПРОЦЕССЫ, ТЕСТЫ, СУБАГЕНТНЫЕ ЗАДАЧИ И ПРОВЕРКИ ПРОИСХОДЯТ СТРОГО БЕЗ ОТКЛЮЧЕНИЯ HAPP.**
> Категорически запрещено останавливать процесс `Happ.exe`, выключать сетевой адаптер `happ-xray` или сбрасывать маршруты. Разрыв туннеля уничтожает сессию Antigravity IDE и активирует гео-блокировку Google Gemini!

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

## 2. 4-Итерационная модель субагентов

Сквозная проверка цепочки декомпозируется на 4 независимые итерации, выполняемые субагентами:

```
[Пользовательский вызов /vpn-verify]
                    │
                    ▼
┌────────────────────────────────────────────────────────┐

[TRUNCATED_FOR_QWEN_BUDGET: Read references/ on demand via read_file.]
