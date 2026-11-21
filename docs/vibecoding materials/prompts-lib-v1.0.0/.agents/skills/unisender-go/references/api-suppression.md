# API: suppression/* (списки недоступных адресов)

**Suppression-list** — список адресов, на которые Unisender Go откажется отправлять. Наполняется автоматически:

- `unsubscribed` — клик по ссылке отписки.
- `complained` — нажал "Это спам" (FBL от mail.ru, gmail, и т.д.).
- `unavailable` — много hard_bounce подряд.
- `blocked` — заблокирован администрацией Unisender Go.

Плюс ты можешь вручную добавлять/удалять записи.

## Зачем нужно

- **Проверить адрес перед отправкой.** Например, в форме регистрации — если адрес в suppression, предупреждаем пользователя.
- **Пометить отписавшегося вне Unisender Go.** Например, отписка через свою кнопку "Отписаться" в личном кабинете — продублируй в Unisender Go через `suppression/set` с `cause="unsubscribed"`, чтобы фильтрация работала автоматически.
- **Снять отписку вручную** (например, юзер явно попросил подписать обратно) — `suppression/delete` или `email/subscribe`.

## suppression/set

`POST /ru/transactional/api/v1/suppression/set.json`

### Запрос

```ts
{
  email: string;
  cause: "unsubscribed" | "unavailable";
  // unavailable временно — на 3 суток.
}
```

`cause="complained"` и `cause="blocked"` ставить вручную нельзя — это делает только система.

### Ответ

```json
{ "status": "success" }
```

## suppression/get

`POST /ru/transactional/api/v1/suppression/get.json`

### Запрос

```ts
{ email: string }
```

### Ответ — если запись есть

```json
{
  "status": "success",
  "email": "user@example.com",
  "cause": "unsubscribed",
  "source": "subscriber",
  "created": "2026-05-21 10:00:00"
}
```

`source`:

- `user` — добавил ты (или другой админ) через `suppression/set`.
- `system` — Unisender Go добавил из-за многократных недоставок.
- `subscriber` — сам получатель (нажал отписку или "спам").

### Ответ — если записи нет

HTTP 200 с пустым объектом или с `status="error"`, `code=...` — точное поведение лучше проверить эмпирически и обрабатывать оба варианта.

## suppression/list

`POST /ru/transactional/api/v1/suppression/list.json`

### Запрос (всё опциональное)

```ts
{
  cause?: "unsubscribed" | "complained" | "unavailable" | "blocked";
  source?: "user" | "system" | "subscriber";
  limit?: number;   // макс. 1000
  offset?: number;
}
```

### Ответ

```json
{
  "status": "success",
  "emails": [
    {
      "email": "user1@example.com",
      "cause": "unsubscribed",
      "source": "subscriber",
      "created": "2026-05-21 10:00:00"
    }
  ],
  "total": 1234
}
```

Пагинация — через `limit` + `offset`.

## suppression/delete

`POST /ru/transactional/api/v1/suppression/delete.json`

### Запрос

```ts
{ email: string }
```

Удаляет запись из suppression. Письма этому адресу снова можно отправлять.

⚠️ Дневной лимит сбросов блокировок ограничен (ошибка 906 при превышении). Не злоупотребляй.

## Связанный метод email/subscribe

`POST /ru/transactional/api/v1/email/subscribe.json` — отправляет адресату письмо "Подтвердите подписку" со ссылкой на повторную подписку. После клика — адрес автоматически удаляется из suppression.

Это user-friendly способ снять отписку: вместо принудительного `suppression/delete`, пользователь подтверждает желание.

```ts
{
  message: {
    recipients: [{ email: "user@example.com" }],
    subject: "Подтвердите повторную подписку",
    from_email: "noreply@your-domain.ru",
    body: {
      html: "<a href=\"{{SubscribeUrl}}\">Подтвердить</a>"
    }
  }
}
```

Внутри подставляется специальная переменная `{{SubscribeUrl}}` (или `$SubscribeUrl` для velocity).

## Локальный кэш или живой запрос?

Два подхода:

### A. Живой запрос перед каждой отправкой

```ts
const sup = await unisenderGo.fetch<{ email?: string }>("suppression/get.json", { email });
if (sup.email) { skip(); }
```

Плюсы: всегда актуально, не нужно синхронизировать.
Минусы: +1 RTT на письмо. На больших объёмах — медленно.

### B. Локальный кэш в `EmailSuppression` (Prisma)

Webhook'и обновляют локальную таблицу при `unsubscribed`, `hard_bounced`, `spam`. Перед отправкой — `SELECT FROM EmailSuppression WHERE email = ?`.

Плюсы: быстро.
Минусы: десинхронизация — если кто-то добавил в suppression через UI Unisender Go, локально не знаешь.

**Рекомендация для T3 stack**: B + периодическая синхронизация (`suppression/list` раз в сутки в cron'е). Транзакционные письма с retry — всё равно проходят через `email/send`, который вернёт `failed_emails` если адрес в suppression.

См. модель `EmailSuppression` в `examples/prisma-schema.prisma`.
