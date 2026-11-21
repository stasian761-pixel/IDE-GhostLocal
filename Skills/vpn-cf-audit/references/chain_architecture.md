# Архитектура цепочки трафика и 4-итерационная модель субагентов

> ⚠️ **ГЛАВНЫЙ ИНВАРИАНТ БЕЗОПАСНОСТИ:** Все диагностические операции, сбор метрик, синтетические тесты и трассировки производятся **СТРОГО БЕЗ ОТКЛЮЧЕНИЯ И БЕЗ ПЕРЕЗАПУСКА КЛИЕНТА HAPP**. Сетевой интерфейс `happ-xray` и процесс `Happ.exe` остаются в непрерывно активном рабочем состоянии. Разрыв соединения уничтожит рабочий контекст IDE Antigravity и заблокирует доступ к Google Gemini!

---

## 1. Сквозная топология цепочки трафика

```mermaid
flowchart TD
    subgraph Client ["💻 ИТЕРАЦИЯ 1: Клиентский контур (Happ Client)"]
        OS["Windows 10/11 OS Network Stack"]
        TUN["Виртуальный адаптер Wintun (happ-xray)"]
        HAPP["Happ.exe (Qt6 GUI + Core)"]
        H_ROUTING["Правила маршрутизации (Direct / Proxy / Block)"]
        H_DNS["DNS Resolver (DoH / FakeIP / Remote DNS)"]
        OS --> TUN --> HAPP --> H_ROUTING
        HAPP --> H_DNS
    end

    subgraph Transit ["☁️ ИТЕРАЦИЯ 2: Транзит и Cloudflare Edge"]
        ISP["Провайдерский DPI / ТСПУ (Фильтрация SNI, блокировка UDP/QUIC)"]
        CF_EDGE["Cloudflare Anycast CDN Edge (104.16.x.x / 172.67.x.x)"]
        CF_TUNNEL["Cloudflare Quick Tunnel (trycloudflare.com)"]
        H_ROUTING -->|"Прямой TCP (VLESS-Reality)"| ISP
        H_ROUTING -->|"WebSocket через CDN"| CF_EDGE
        CF_EDGE --> CF_TUNNEL
    end

    subgraph VPS ["🖥️ ИТЕРАЦИЯ 3: Сервер VPS (132.243.29.40)"]
        SSH["SSH Daemon (Port 22, root)"]
        XRAY["Xray-core (VLESS Inbounds)"]
        P443["Port 443: vless-reality-tcp (dest: yahoo.com)"]
        P2053["Port 2053: vless-reality-xhttp (dest: eh.vk.com)"]
        P8080["Port 8080: vless-ws-plain (Локальный бэкенд туннеля)"]
        P_HYST["Port 443 UDP: Hysteria2 (QUIC)"]
        SYSCTL["Kernel BBR + net.ipv4.ip_forward=1"]
        CF_TUNNEL --> P8080
        ISP --> P443 & P2053 & P_HYST
        P443 & P2053 & P8080 --> XRAY
    end

    subgraph Egress ["🌐 ИТЕРАЦИЯ 4: Выходной узел и Сервисы AI"]
        X_ROUTE["Маршрутизатор Xray (server_config.json)"]
        WARP["WireGuard Outbound: Cloudflare WARP (162.159.192.5:2408)"]
        DIRECT["Freedom Outbound: Прямой выход VPS"]
        GEMINI["Google Gemini API (generativelanguage.googleapis.com)"]
        AGY["Antigravity IDE & AI Services (HTTP/2 SSE Streaming)"]
        PUB_NET["Остальной интернет"]

        XRAY --> X_ROUTE
        X_ROUTE -->|"geosite:google, ai.google.dev, gemini, openai"| WARP
        X_ROUTE -->|"Остальной трафик"| DIRECT
        WARP --> GEMINI & AGY
        DIRECT --> PUB_NET
    end
```

---

## 2. 4-Итерационная модель субагентов

Для полного покрытия цепочки без разрыва связи задача разбивается на 4 изолированных итерации, выполняемых параллельно или последовательно специализированными субагентами:

| Итерация | Роль субагента | Контур ответственности | Ключевые проверки |
| :--- | :--- | :--- | :--- |
| **ИТЕРАЦИЯ 1** | `client-happ-agent` | Клиентское окружение Windows & Happ | • Статус адаптера `happ-xray` (Up, IP 172.19.0.1)<br>• MTU интерфейса (1280-1420)<br>• Утечки DNS (DNS Leaks) и подмена на 77.88.8.8<br>• Синтаксис подписки в `subs.db`<br>• Отсутствие циклов маршрутизации (Routing Loop) |
| **ИТЕРАЦИЯ 2** | `cf-edge-agent` | Транзитная сеть и Cloudflare | • Разрешение DNS через независимые DoH<br>• Задержка до Anycast узлов Cloudflare (RTT, Jitter)<br>• Доступность `*.trycloudflare.com` туннеля<br>• Проверка SSL/TLS режима (Full Strict vs Flexible)<br>• Проверка включения WebSockets и gRPC в CDN |
| **ИТЕРАЦИЯ 3** | `vps-core-agent` | Сервер VPS `132.243.29.40` | • SSH-диагностика через Paramiko без пауз<br>• Статус `xray.service`, `cloudflared.service`, `hysteria`<br>• Открытые сокеты: 443, 2053, 8080, 8446<br>• Активность BBR (`net.ipv4.tcp_congestion_control=bbr`)<br>• Живучесть Reality Dest (`yahoo.com`, `eh.vk.com`) |
| **ИТЕРАЦИЯ 4** | `ai-egress-agent` | Выходной шлюз & Gemini/Antigravity | • Проверка статуса Cloudflare WARP на VPS<br>• Чистота Egress IP (Scamalytics / Fraud Score / ASN)<br>• Проход гео-фильтра Google (`loc != RU, BY, IR`)<br>• Устойчивость SSE/WebSocket потока (>100 сек без CF 524)<br>• Согласование ALPN `h2` для мультиплексирования |

---

## 3. Регламент неразрывного тестирования (Zero-Downtime Test Protocol)

1. **Никаких деструктивных команд**: Запрещено выполнять `netsh interface set interface "happ-xray" disable`, `taskkill /f /im Happ.exe`, `route -f` или перезагружать VPS во время активной сессии.
2. **Параллельные синтетические зонды**: Тесты проводятся через стандартные сокетные вызовы Python `socket.connect`, `ssl.wrap_socket`, `urllib.request` поверх существующего маршрута ОС.
3. **Прямые SSH-запросы**: Запросы к серверу `132.243.29.40` идут напрямую по SSH (Port 22), не завися от состояния проксирования пользовательского трафика.
4. **Мгновенная фиксация метрик**: Результаты каждой итерации протоколируются в [Evidence Ledger](./../scripts/evidence_ledger.py) с таймстемпом и кодом возврата.
