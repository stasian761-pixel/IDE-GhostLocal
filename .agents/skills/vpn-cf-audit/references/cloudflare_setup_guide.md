# Руководство по инфраструктуре Cloudflare для VPN и AI-трафика

Cloudflare в данной инфраструктуре выполняет две важнейшие роли:
1. **Cloudflare Tunnel (`cloudflared`) & CDN Proxy** — маскировка входящего трафика VLESS-WebSocket и обход блокировок IP адреса VPS.
2. **Cloudflare WARP (WireGuard Egress)** — подмена выходного IP на сервере VPS для обхода блокировок Google Gemini и AI-сервисов со стороны Google Trust & Safety.

---

## 1. Правило «Оранжевого» и «Серого» облака (Orange vs Grey Cloud)

> ⚠️ **КРИТИЧЕСКОЕ ПРАВИЛО:**
> * **VLESS-Reality (Порт 443):** Запись в Cloudflare DNS обязана быть **СЕРОЙ (DNS Only / Grey Cloud)**. Cloudflare CDN терминает TLS и проксирует только валидный HTTP/HTTPS. Нестандартный TLS-хэндшейк Reality с маскировкой под чужой SNI будет мгновенно сброшен Cloudflare Edge с ошибкой `10054 / Connection Reset`.
> * **VLESS-WebSocket (Порт 8080) / Cloudflare Tunnel:** Запись обязана быть **ОРАНЖЕВОЙ (Proxied / Orange Cloud)** или идти через туннель `*.trycloudflare.com`. В этом режиме трафик маскируется под легальное обращение к веб-сайту.

---

## 2. Настройки панели управления Cloudflare (Dashboard Settings)

При использовании собственного домена в Cloudflare для проксирования VLESS-WS:

| Раздел настроек | Параметр | Обязательное значение | Почему это важно |
| :--- | :--- | :--- | :--- |
| **SSL/TLS -> Overview** | Encryption Mode | **Full** (не Flexible, не Full Strict) | Flexible передает открытый HTTP до VPS; Full Strict требует доверенный сертификат от Let's Encrypt на VPS. |
| **Network** | WebSockets | **Enabled (Включено)** | Без этого переключение HTTP в WebSocket на пути `/vibe-vless` блокируется. |
| **Network** | gRPC | **Enabled (Включено)** | Требуется, если в Xray настраивается транспорт gRPC. |
| **Network** | 0-RTT Connection Resumption | **Enabled (Включено)** | Снижает задержку повторного подключения на 1 RTT (~40-80 мс). |
| **Security -> WAF -> Bots** | Bot Fight Mode | **Отключить для поддомена VPN** | Автоматические проверки Bot Fight Mode блокируют Xray-клиенты по отпечатку JA3/JA4. |

---

## 3. Cloudflare Tunnel на VPS: Quick Tunnel vs Named Tunnel

### Текущее состояние на VPS `132.243.29.40`:
В службе `cloudflared.service` используется Quick Tunnel:
```bash
/usr/local/bin/cloudflared tunnel --url http://127.0.0.1:8080
```
* **Плюсы:** Работает сразу без домена и без авторизации; трафик к локальному Xray (порт 8080) шифруется через QUIC до датацентра Cloudflare (`lax11`/`lax13`).
* **Минусы:** При перезапуске VPS или разрыве связи Cloudflare генерирует новый случайный адрес вида `https://random-words.trycloudflare.com`, что требует обновления ссылки в клиенте Happ.

### Рекомендованное развитие: Named Tunnel
Создание постоянного туннеля через личный кабинет Cloudflare с привязкой к постоянному поддомену (например, `vpn.my-domain.com`):
```bash
cloudflared tunnel create vpn-tunnel
cloudflared tunnel route dns vpn-tunnel vpn.my-domain.com
```
Это дает неизменный URL и 100% стабильность для подписки Happ.

---

## 4. Конфигурация Cloudflare WARP на VPS (WireGuard Outbound)

В `/root/Xray/server_config.json` выходной шлюз для Gemini настроен через встроенный WireGuard клиент:
```json
{
  "tag": "warp",
  "protocol": "wireguard",
  "settings": {
    "secretKey": "...",
    "address": ["172.16.0.2/32", "2606:4700:110:8296:cc3:8c13:6e5:7e1a/128"],
    "peers": [
      {
        "publicKey": "bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=",
        "endpoint": "162.159.192.5:2408"
      }
    ],
    "reserved": [177, 74, 224],
    "mtu": 1280
  }
}
```
* **Эндпоинт:** `162.159.192.5:2408` — глобальный Anycast шлюз Cloudflare WARP.
* **Reserved bytes:** `[177, 74, 224]` — обязательные идентификаторы клиентской сессии WARP.
* **MTU 1280:** Критически важный параметр, предотвращающий сброс больших пакетов при стриминге в Antigravity.
