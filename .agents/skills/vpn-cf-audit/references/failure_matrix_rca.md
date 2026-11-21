# Матрица отказов и анализ первопричин («Что могло пойти не так?»)

В данном документе собрана исчерпывающая база технических сбоев (Root Cause Analysis, RCA) для всей цепочки: **Клиент Happ → Провайдерский ТСПУ → Cloudflare Edge/Tunnel → Сервер VPS Xray → Cloudflare WARP → Google Gemini / Antigravity**.

---

## 1. Сводная диагностическая таблица отказов

| Симптом / Ошибка | Уровень цепочки | Первопричина (Root Cause) | Влияние на Gemini & Antigravity | Метод устранения (Fix) |
| :--- | :--- | :--- | :--- | :--- |
| **`Connection Timed Out / 10054` на порту 443** | Итерация 2 / 3 | В Cloudflare включен «Оранжевое облако» (Proxied) для записи домена Reality. CDN Cloudflare не понимает протокол Reality и сбрасывает TCP. | Полная блокировка туннеля | Перевести DNS запись в **«Серое облако» (DNS only)** для Reality, либо подключаться по чистому IP `132.243.29.40:443`. |
| **Cloudflare Error `521 Web Server is Down`** | Итерация 2 / 3 | Процесс `xray` упал на сервере, либо не слушает локальный порт `8080`, к которому подключен `cloudflared tunnel`. | Туннель WebSocket через Cloudflare недоступен | Проверить `systemctl status xray` на VPS. Перезапустить службу `systemctl restart xray`. Проверить `ss -tulpn \| grep 8080`. |
| **Cloudflare Error `522 Connection Timed Out`** | Итерация 2 / 3 | Cloudflare Edge не может достучаться до VPS по порту назначения из-за фаервола (UFW/iptables) или сетевой блокировки хостинга. | Сбой проксирования через CDN | Открыть порты в фаерволе VPS: `ufw allow 8080/tcp`, `ufw allow 443/tcp`, `ufw allow 2053/tcp`. |
| **Cloudflare Error `524 A Timeout Occurred` (ровно через 100 сек)** | Итерация 2 / 4 | **Таймаут простоя Cloudflare CDN.** Antigravity генерирует длинный ответ, или Gemini держит SSE-поток без промежуточных TCP-пакетов более 100 секунд. Cloudflare принудительно рвет сокет. | Генерация кода в Antigravity внезапно обрывается на середине файла; чат зависает. | 1. Настроить `tcpKeepAliveInterval: 15` в `streamSettings.sockopt` Xray.<br>2. Использовать прямой VLESS-Reality на порт 443 в обход Cloudflare CDN для длинных сессий IDE.<br>3. Включить периодический ping в WebSocket клиенте. |
| **Cloudflare Error `525 SSL Handshake Failed`** | Итерация 2 | В Cloudflare SSL/TLS установлен режим **Full (Strict)**, а на целевом сервере/порту нет валидного доверенного сертификата (или используется самоподписанный). | Обрыв HTTPS/WSS соединений | 1. Установить в панели Cloudflare режим SSL/TLS: **Full** (не Strict).<br>2. Либо выпустить Cloudflare Origin Certificate и прописать его в Xray. |
| **`Gemini is not supported in your country` / HTTP 403** | Итерация 4 | 1. Трафик к Google уходит через прямой IP VPS (`132.243.29.40`), который хостинг FirstByte определил в базе MaxMind/GeoIP как РФ.<br>2. Утечка IPv6 адреса. | Gemini полностью блокирует запросы; Antigravity переходит в fallback режим | 1. Убедиться, что в `/root/Xray/server_config.json` правила `geosite:google` и `domain:gemini.google` направлены в **`outboundTag: warp`**.<br>2. Проверить статус Cloudflare WARP на VPS. |
| **Google HTTP `429 Too Many Requests` / Непрерывная капча** | Итерация 4 | Egress IP Cloudflare WARP разделяется миллионами пользователей и временно попал под ограничение Google Trust & Safety по частоте запросов. | Задержки, ошибки при генерации кода | 1. Сменить эндпоинт WARP в `server_config.json` или перезапустить WireGuard на сервере для получения нового IPv6/IPv4 пула.<br>2. Использовать чистый выделенный IPv6 туннель для Google AI. |
| **Зависание стриминга токенов Antigravity на больших объемах (MTU Drop)** | Итерация 1 / 4 | **Несоответствие MTU.** При инкапсуляции трафика (Wintun 1500 → Reality TCP → VPS Wireguard WARP MTU 1280) пакеты размером > 1280 байт фрагментируются и молча отбрасываются промежуточными шлюзами без отправки ICMP Fragmentation Needed. | Короткие промпты работают, длинные ответы с кодом зависают навсегда | 1. Установить MTU адаптера `happ-xray` в Windows: `netsh interface ipv4 set subinterface "happ-xray" mtu=1280 store=persistent`.<br>2. В `server_config.json` в секции `warp` строго зафиксировать `"mtu": 1280`. |
| **Утечка DNS (DNS Leak) к провайдеру** | Итерация 1 | В Happ или сетевом адаптере Windows прописан `77.88.8.8` (Яндекс DNS) или DNS локального провайдера. Запросы `generativelanguage.googleapis.com` уходят незашифрованными в открытую сеть РФ. | ТСПУ РКН видит обращение к запрещенному ресурсу и принудительно возвращает `127.0.0.1` или делает RST-инъекцию | 1. В Happ включить **Remote DNS** / **FakeIP** (`dns.queryStrategy: UseIPv4`).<br>2. Заменить DNS в профиле подписки с `77.88.8.8` на безопасный DoH: `https://1.1.1.1/dns-query` или `https://dns.google/dns-query`. |
| **Reality Handshake Failure: `handshake failed: certificate has expired`** | Итерация 3 | Внешний целевой домен маскировки Reality (`dest: "yahoo.com:443"`) обновил SSL-сертификат или сменил шифр, а кэш Xray не синхронизировался. | Клиент Happ не может установить Reality сессию | 1. Проверить доступность маскировочного домена: `openssl s_client -connect yahoo.com:443 -servername yahoo.com`.<br>2. При необходимости заменить `dest` в `server_config.json` на другой стабильный домен (например, `dl.google.com:443` или `gateway.icloud.com:443`). |
| **Блокировка по DPI / ТСПУ (Сигнатура Client Hello)** | Итерация 1 / 2 | Провайдерский ТСПУ анализирует SNI и размер пакетов Client Hello при подключении к зарубежному серверу и выполняет RST сброс TCP-сессии. | Секундные обрывы каждые несколько минут | В настройках клиента Happ активировать **TLS Fragmentation** (`fragment: { length: "10-20", interval: "10-20" }`) для нарезки Client Hello на мелкие пакеты. |
| **Обрыв UDP при использовании Hysteria2 / TUIC** | Итерация 2 / 3 | Российские мобильные операторы и магистральные провайдеры агрессивно троттлят или полностью дропают UDP-трафик на нестандартных портах и UDP 443 (QUIC). | Высокий пинг (>500мс), 80% packet loss в Hysteria2 | Переключить профиль в Happ с Hysteria2/TUIC на **VLESS-Reality TCP** (порт 443) или VLESS-WebSocket через Cloudflare. |

---

## 2. Пошаговые алгоритмы устранения неполадок

### Сценарий А: Перестал отвечать Google Gemini (HTTP 403 / Region Block)
1. Выполнить команду: `python scripts/test_traffic_chain.py`
2. Если `Egress IP: loc=RU` — проверить роутинг на VPS:
   ```bash
   ssh root@132.243.29.40 "grep -A 10 'domain:gemini.google' /root/Xray/server_config.json"
   ```
3. Убедиться, что `outboundTag` равен `"warp"`.
4. Если WARP отвалился, перезапустить службу Xray:
   ```bash
   ssh root@132.243.29.40 "systemctl restart xray"
   ```

### Сценарий Б: Зависает генерация Antigravity на больших файлах (>200 строк)
1. Проверить MTU интерфейса `happ-xray`:
   ```powershell
   Get-NetIPInterface -InterfaceAlias "happ-xray" | Select-Object InterfaceAlias, NlMtu
   ```
2. Если MTU = 1500, понизить его до безопасного значения:
   ```powershell
   netsh interface ipv4 set subinterface "happ-xray" mtu=1280 store=persistent
   ```
3. Это исключит фрагментацию в туннеле WireGuard WARP.

### Сценарий В: Сброс WebSocket туннеля `trycloudflare.com`
1. При перезапуске VPS адрес `https://*.trycloudflare.com` меняется автоматически.
2. Проверить актуальный URL:
   ```bash
   ssh root@132.243.29.40 "grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' /var/log/cloudflared.log | tail -n 1"
   ```
3. Для постоянной работы рекомендуется настроить **Cloudflare Named Tunnel** (`cloudflared tunnel run <TUNNEL-NAME>`) с собственным постоянным доменом в панели Cloudflare.
