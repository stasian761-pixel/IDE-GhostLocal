# Unisender Go — обзор продукта

## Что это

Unisender Go — отдельный продукт компании Unisender, специализирующийся на доставке транзакционных email. Базируется в Сколково, входит в реестр российского ПО. Сайт: https://go.unisender.ru. Документация: https://godocs.unisender.ru.

Не путать с обычным Unisender (массовые рассылки, более ориентирован на маркетологов). Это отдельный продукт с другим личным кабинетом, другим API и другими ключами.

Заявленная доставляемость: **99.9%**. Достигается за счёт:

- Контроля SPF/DKIM/DMARC на доменах клиентов.
- Мониторинга публичных blacklist'ов.
- Реал-тайм мониторинга реакции принимающих серверов.
- Интеграции с FBL (Feedback Loop) у крупных провайдеров: mail.ru, msn.com, outlook.com, hotmail.com, live.com, ukr.net, yahoo.com, aol.com.
- Автоматического добавления ссылки отписки + заголовка `List-Unsubscribe`.

## Два способа отправки

| | Web API | SMTP API |
| --- | --- | --- |
| Скорость | до миллионов писем/час | до 150 000 писем/час (50 параллельных соединений × 3000) |
| Интеграция | сложнее, нужен HTTP-клиент | проще, любая SMTP-библиотека |
| Возможности | полные: подстановки, шаблоны, метаданные, метки, planning, idempotency | базовые + расширенные через MIME-заголовок `X-UNISENDER-GO` (JSON) |
| Endpoint / Host | `https://goapi.unisender.ru/ru/transactional/api/v1` | `smtp.go1.unisender.ru` или `smtp.go2.unisender.ru` |
| Auth | API key в HTTP-заголовке `X-API-KEY` или в JSON-поле `api_key` | SMTP login = `user_id` или `project_id`; password = API key |
| Шифрование | HTTPS обязательно | TLS 1.2+ обязательно (порты 25/465/587) |
| Размер | до 10 МБ запрос | до 10 МБ письмо, до 7 МБ одно вложение |

**Для бэкенда на Node.js всегда выбираем Web API**, кроме случаев "у нас уже всё на nodemailer и менять некогда". SMTP пригождается, когда отправка идёт из легаси-кода / Drupal / WordPress / Bitrix.

## DNS-настройка (обязательно)

Без подтверждённого домена Unisender Go отправит только на адреса этого же домена (защита от спама). На платных тарифах — нужно для нормальной доставляемости (письма с публичных доменов в `From` уходят в спам).

Шаги:

1. Залогиниться в личный кабинет → "Инструменты" → "Домены" → "+ Добавить домен".
2. В DNS-провайдере (Cloudflare, AWS Route53, Reg.ru, Selectel и т.д.) добавить:

   - **SPF** (TXT): обычно `v=spf1 include:_spf.unisender.ru ~all`. Если уже есть SPF — мержить в одну запись.
   - **DKIM** (TXT): запись из ЛК Unisender Go, селектор обычно `mail._domainkey` или специфичный для аккаунта.
   - **MX-CNAME** (для tracking-домена): если используется свой tracking-домен (например, `track.your-domain.ru`), добавить CNAME на Unisender Go.
   - **DMARC** (TXT, опционально): `_dmarc` → `v=DMARC1; p=none; rua=mailto:dmarc@your-domain.ru` для начала.

3. Через 10–15 минут (обычно) нажать "проверить" в ЛК. Если галочки красные — DNS ещё не обновился или запись неточная. До 48 часов — норма.

4. Аналогичный процесс есть через API:

   - `domain/get-dns-records` — какие записи добавить.
   - `domain/validate-verification-record` — проверить TXT.
   - `domain/validate-dkim` — проверить DKIM.
   - `domain/list` — список доменов.
   - `domain/delete` — удалить.

## Тарифы (важно знать при оценке решения)

- **Free**: до 100 писем/день, только на собственные подтверждённые домены. Подходит для разработки/тестов.
- **Стартап 6K** и выше: на любые домены, без ограничений по адресам получателей. Первые 2 месяца "Стартап 6K" — бесплатно после регистрации.
- При превышении квоты на платном тарифе обычно есть платное превышение лимита (overage), но это надо смотреть в условиях конкретного тарифа.
- Дневной лимит увеличивается автоматически при хорошей репутации отправителя ("прогрев"). Резкое увеличение — через техподдержку.

## Sandbox / тестовый домен

Unisender Go даёт тестовые домены (для аккаунта типа `sandbox-XXXX.go.unisender.ru` или похожие) для тестирования отправки без проверки доставляемости. См. документацию `https://godocs.unisender.ru/sandbox-domain`. Полезно в e2e-тестах и dev-окружениях.

## Проекты (мульти-тенант)

Внутри одного аккаунта можно создать **несколько проектов**, у каждого:

- свой API-ключ (`project_api_key`);
- свои домены, статистика, отписки, шаблоны;
- свои настройки webhook'ов;
- свой счётчик лимита (`email_counter`, `email_counter_limit`, `email_counter_mode`).

Используются для мульти-бренда / B2B-SaaS, где каждый клиент — отдельный отправитель.

API:

- `project/create`
- `project/update`
- `project/list`
- `project/delete`

## Структура события письма

Каждое отправленное письмо проходит статусы:

1. **accepted** — принято в Unisender Go.
2. **sent** — отправлено принимающему SMTP-серверу.
3. **delivered** — сервер получателя подтвердил приём.
4. **opened** — отслежен пиксель открытия (если `track_read=1`).
5. **clicked** — отслежен клик по ссылке (если `track_links=1`).
6. **unsubscribed** — клик по ссылке отписки.
7. **subscribed** — отписался → подписался обратно.
8. **soft_bounced** — временная недоставка, повторы 2 суток.
9. **hard_bounced** — окончательно недоставлено.
10. **spam** — пометил как "Это спам" (только для FBL-провайдеров).

Транзитные переходы:
`delivered → opened → clicked → unsubscribed ⇄ subscribed`
`delivered → spam`
`soft_bounced → delivered | hard_bounced`

См. `email-statuses.md` для подробностей.

## Что хранит Unisender Go на своей стороне

- **Suppression-list** (адреса, на которые НЕ нужно слать): автоматически наполняется при `unsubscribed`, `complained` (нажал спам), `hard_bounced`. API: `suppression/get`, `suppression/list`, `suppression/set`, `suppression/delete`.
- **Шаблоны** (`template/set` и т.д.), до 10 000 штук на аккаунт/проект.
- **Метки** (`tag/list`, `tag/delete`), до 10 000 на аккаунт/проект, до 4 меток на письмо.
- **Webhook-конфиги** (`webhook/set` и т.д.).
- **Статистика** (доступна 45 дней через event-dump CSV или вечно — через webhook'и в твою БД).

## Полезные ссылки

- Главная: https://go.unisender.ru
- Документация: https://godocs.unisender.ru
- Web API справочник: https://godocs.unisender.ru/web-api-ref
- История изменений API: https://godocs.unisender.ru/api-changelog
- Тарифы: https://go.unisender.ru/#prices
- Telegram про обновления: https://t.me/UnisenderGoUpdates
- Postman-коллекция: https://godocs.unisender.ru/assets/doc/Integrations/Unisender%20Go%20API%20Methods.postman_collection.json
- Анти-спам политика: https://go.unisender.ru/assets/doc/unisender-go-antispam.pdf

## Текущая версия API

На момент мая 2026: **v1.85**. Поддерживается обратная совместимость, но новые параметры появляются. Смотри `api-changelog`.
