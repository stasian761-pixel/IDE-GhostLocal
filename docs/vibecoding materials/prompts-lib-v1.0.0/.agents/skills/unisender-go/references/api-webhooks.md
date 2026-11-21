# API: webhook/* + callback format

Webhook'и Unisender Go — единственный способ получать события писем в реальном времени с неограниченным сроком хранения данных. Альтернатива (event-dump CSV) ограничена 45 днями.

## Когда нужен webhook

- Любой проект, где ты ХОЧЕШЬ знать факт доставки, открытия, клика, отписки.
- Триггерные сценарии: "если письмо доставлено — обновить статус заказа", "если ушло в bounce — попробовать SMS".
- Аналитика и BI: складываешь события в свою БД и строишь любые отчёты.

Без webhook'а ты узнаешь только что Unisender Go **принял** письмо к отправке (по `job_id` из `email/send`). Доставлено оно или нет — нет.

## webhook/set — зарегистрировать обработчик

`POST /ru/transactional/api/v1/webhook/set.json`

### Запрос

```ts
{
  url: string;                   // обяз. HTTPS URL обработчика. ASCII only (Punycode для не-ASCII).
  status?: "active" | "disabled" | "stopped";  // по умолч. "active"
  event_format?: "json_post" | "json_post_gzip"; // по умолч. "json_post"
  delivery_info?: 0 | 1;         // 1 = присылать подробности (smtp response, user agent, ip)
  single_event?: 0 | 1;          // 0 = batch (по умолч.), 1 = по одному событию за вызов
  max_parallel?: number;         // макс. параллельных запросов к твоему серверу (до 100)
  events?: {
    spam_block?: ["*"];          // подписка на спам-блоки
    email_status?: Array<        // подписка на статусы
      | "sent"
      | "delivered"
      | "opened"
      | "clicked"
      | "unsubscribed"
      | "subscribed"
      | "soft_bounced"
      | "hard_bounced"
      | "spam"
    >;
  };
}
```

При вызове `webhook/set` Unisender Go проверяет URL: делает GET без параметров, ждёт 200 OK.

### Рекомендуемые настройки

```ts
{
  url: "https://your-app.ru/api/unisender-webhook",
  event_format: "json_post",           // gzip только при больших объёмах
  delivery_info: 1,                    // нужны причины bounce и user agent для opened/clicked
  single_event: 0,                     // batch — меньше нагрузки
  max_parallel: 10,                    // увеличить до 50-100 на высоконагруженных
  events: {
    spam_block: ["*"],
    email_status: [
      "delivered", "opened", "clicked",
      "unsubscribed", "subscribed",
      "soft_bounced", "hard_bounced", "spam",
    ],
  },
}
```

Подписка на `sent` обычно не нужна (его очень много, дублирует `accepted`).

### Ответ

```json
{
  "status": "success",
  "object": {
    "id": 12345,
    "url": "https://your-app.ru/api/unisender-webhook",
    "status": "active",
    "...": "..."
  }
}
```

## callback-format — что прилетит в обработчик

POST с `Content-Type: application/json` (или `application/json; charset=utf-8`, gzip — если выбран gzip формат):

```json
{
  "auth": "8a4e0d...",
  "events_by_user": [
    {
      "user_id": 456,
      "project_id": "6432890213745872",
      "project_name": "MyProject",
      "events": [
        {
          "event_name": "transactional_email_status",
          "event_data": {
            "job_id": "1a3Q2V-0000OZ-S0",
            "metadata": { "key1": "val1", "campaign_id": "welcome" },
            "email": "user@example.com",
            "status": "delivered",
            "event_time": "2026-05-21 15:09:42",
            "url": null,
            "delivery_info": {
              "delivery_status": "ok_delivered",
              "destination_response": "250 OK",
              "user_agent": null,
              "ip": null
            }
          }
        },
        {
          "event_name": "transactional_spam_block",
          "event_data": {
            "block_time": "2026-05-21 14:00:00",
            "block_type": "one_smtp",
            "domain": "yandex.ru",
            "SMTP_blocks_count": 8,
            "domain_status": "blocked"
          }
        }
      ]
    }
  ]
}
```

### Поля верхнего уровня

| Поле | Описание |
| --- | --- |
| `auth` | MD5-хэш тела сообщения, в котором значение `auth` заменено на API-ключ пользователя/проекта. Используется для проверки подписи. |
| `events_by_user` | Массив (всегда один элемент). |
| `events_by_user[].user_id` | ID пользователя Unisender Go. |
| `events_by_user[].project_id` | Если webhook зарегистрирован с project API key — здесь UUID проекта. |
| `events_by_user[].project_name` | То же, имя проекта. |
| `events_by_user[].events` | Массив событий (1 или больше — до 100, если `single_event=0`). |

### event_name = "transactional_email_status"

`event_data`:

| Поле | Описание |
| --- | --- |
| `job_id` | Тот же, что вернул `email/send`. |
| `metadata` | `{ ...recipient.metadata, ...global_metadata }`. Тут лежит `campaign_id` и всё, что ты передал. |
| `email` | Email получателя. |
| `status` | См. `email-statuses.md`. |
| `event_time` | "ГГГГ-ММ-ДД чч:мм:сс" UTC. |
| `url` | URL клика (для `status="clicked"`). |
| `delivery_info` | Объект, есть только если `delivery_info=1` при `webhook/set`. |

`delivery_info`:

- `delivery_status`: внутренний детальный статус (`ok_delivered`, `err_user_unknown`, `err_will_retry`, `err_mailbox_full`, `err_spam_rejected`, `err_blacklisted`, и т.д.). Полный список — в API-доке.
- `destination_response`: ответ SMTP-сервера получателя (полезно при bounce).
- `user_agent`: только для `opened`/`clicked`.
- `ip`: IP получателя — только для `opened`/`clicked`.

### event_name = "transactional_spam_block"

`event_data`:

| Поле | Описание |
| --- | --- |
| `block_time` | "ГГГГ-ММ-ДД чч:мм:сс" UTC. |
| `block_type` | `"one_smtp"` (одиночный SMTP-сервер заблокирован) или `"many_smtp"` (массовая блокировка пула). |
| `domain` | Домен, который заблокировал. |
| `SMTP_blocks_count` | Сколько наших SMTP заблокировано. |
| `domain_status` | `"blocked"` или `"unblocked"`. |

Это **админское** событие — обычно складывается в отдельную таблицу `EmailSpamBlock` и отправляется DevOps-команде на алерт.

## Как проверить подпись `auth`

Алгоритм (из доки):

1. Берёшь **сырое JSON-тело запроса** (точно как пришло, не парсенное).
2. Находишь в нём значение `"auth": "..."` и **заменяешь** на свой API-ключ. То есть JSON-строка трансформируется: было `"auth":"abc..."`, становится `"auth":"YOUR_API_KEY"`. Всё остальное не трогаешь.
3. MD5 (hex) от полученной строки → должен совпасть с присланным `auth`.

```ts
import crypto from "node:crypto";

function verifyAuth(rawBody: string, apiKey: string): boolean {
  // Парсим присланный auth
  const match = rawBody.match(/"auth"\s*:\s*"([^"]+)"/);
  if (!match) return false;
  const sentAuth = match[1];

  // Подменяем
  const replaced = rawBody.replace(/"auth"\s*:\s*"[^"]+"/, `"auth":"${apiKey}"`);
  const expected = crypto.createHash("md5").update(replaced, "utf8").digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(sentAuth, "hex"),
    Buffer.from(expected, "hex"),
  );
}
```

⚠️ Важно: брать именно **сырой** body (`req.text()` в App Router, `rawBody` в Pages Router с отключённым body-parser'ом).

Если используешь project API key — подписывает именно он.

## Поведение при недоступности обработчика

- Если URL не отвечает 200 в течение **3 секунд** — Unisender Go повторяет вызов через 10 минут с инкрементированным `retry_count`.
- Повторы — до **24 часов**.
- Если за 24 часа было ≥10 событий и НИ ОДИН не получил 200 — webhook автоматически переводится в `status="stopped"` и на email из ЛК приходит алерт.
- Поднять обратно: `webhook/set` с тем же URL и `status="active"`.

## webhook/get, list, delete

- `webhook/get` — `{ url: string }` → объект вебхука.
- `webhook/list` — `{}` → массив всех вебхуков аккаунта/проекта.
- `webhook/delete` — `{ url: string }` → 200/200. Можно вместо удаления просто `status="disabled"` — это сохранит конфиг и его можно вернуть.

## Best practices обработчика

1. **Отвечай 200 максимально быстро.** Если запись в БД может занять > 100 мс — клади событие в очередь (Inngest, Trigger.dev, BullMQ, AWS SQS, Cloudflare Queues) и сразу `Response.json({ ok: true })`.

2. **Идемпотентность.** Один и тот же event может прийти повторно (при retry-логике Unisender Go). Дедуплицируй по `(job_id, email, status, event_time)` — это естественный составной ключ.

3. **Проверка подписи.** Без `auth`-проверки твой webhook — публичный endpoint, любой может отправить туда мусор.

4. **Структурное логирование.** Логируй каждое событие с `job_id`, `email`, `status`. При проблемах с доставкой это первое, что смотришь.

5. **Игнорируй неизвестные статусы.** Unisender Go может добавить новые статусы в будущем. Не падай по `default`.

6. **Запиши `delivery_status` отдельно.** В нём вся "почему bounce" информация.

## Минимальный обработчик (App Router)

См. `examples/webhook-handler-app-router.ts`. Pages Router — `examples/webhook-handler-pages-router.ts`.
