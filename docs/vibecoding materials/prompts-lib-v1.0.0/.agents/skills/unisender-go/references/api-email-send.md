# API: email/send

**Главный метод.** Отправляет одно письмо одному или нескольким получателям (до 500 за вызов).

- **Endpoint**: `POST https://goapi.unisender.ru/ru/transactional/api/v1/email/send.json`
- **Лимиты**: запрос ≤ 10 МБ; до 500 получателей; имя вложения не может содержать `/`.

## Структура запроса (по полям)

Всё лежит внутри объекта `message`.

### Базовые поля письма

| Поле | Тип | Обяз. | Описание |
| --- | --- | --- | --- |
| `recipients` | `Recipient[]` | ✅ | Массив получателей. См. ниже. |
| `subject` | string | ✅ | Тема письма. |
| `body` | `{ html?, plaintext?, amp? }` | ✅ | Тело. Хотя бы одно из `html`/`plaintext` обязательно. |
| `from_email` | string | ✅* | Email отправителя. Обязателен, если не указан `template_id`. |
| `from_name` | string | — | Имя отправителя. |
| `reply_to` | string | — | Email для ответов. |
| `reply_to_name` | string | — | Имя для ответов. |
| `template_id` | UUID | — | UUID шаблона. Если задан — поля из шаблона подставляются вместо пропущенных. |
| `tags` | string[] | — | Метки: до 4, до 50 симв., уникальные. Лимит 10 000 меток на аккаунт. |

### Recipient

```ts
type Recipient = {
  email: string;
  substitutions?: Record<string, string | number>;
  metadata?: Record<string, string>; // до 10 ключей, ключ ≤ 64 симв., значение ≤ 1024 симв.
};
```

Спец-переменная подстановки `to_name`: заполняет имя получателя в SMTP-заголовке `To:` → `Имя <email@x>`. Ограничение — 78 символов.

Подстановки работают в полях: `body.html`, `body.plaintext`, `body.amp`, `subject`, `from_name`, `headers["List-Unsubscribe"]`, `options.unsubscribe_url`.

### Параметры шаблонизатора

| Поле | Тип | Описание |
| --- | --- | --- |
| `template_engine` | `"simple" \| "velocity" \| "liquid" \| "none"` | По умолчанию `"simple"`. См. `template-engines.md`. |
| `global_language` | `"be" \| "de" \| "en" \| "es" \| "fr" \| "it" \| "pl" \| "pt" \| "ru" \| "ua" \| "kz"` | Язык ссылки/страницы отписки. |
| `global_substitutions` | `Record<string, string>` | Подстановки для всех получателей. Если ключ совпадает с `recipient.substitutions[key]` — побеждает recipient'а. |
| `global_metadata` | `Record<string, string>` | Метаданные для всех. До 10 ключей. Спец-ключ `campaign_id` (number/UUID до 128 бит) — для группировки в рассылку. |

### Трекинг

| Поле | Тип | По умолчанию | Описание |
| --- | --- | --- | --- |
| `track_links` | 0/1 | 1 | Трекинг переходов по ссылкам. Чтобы поставить 0, надо запросить разрешение у техподдержки. |
| `track_read` | 0/1 | 1 | Трекинг открытий (через пиксель). Аналогично 0 — через техподдержку. |

### Подавление фильтров suppression

⚠️ Доступно только пользователям, которым техподдержка разрешила отключение ссылки отписки. По умолчанию **не используй**.

| Поле | Тип | Описание |
| --- | --- | --- |
| `bypass_global` | 0/1 | Игнорировать глобальный список недоступности. |
| `bypass_unavailable` | 0/1 | Игнорировать недоступные в текущем аккаунте/проекте. Требует `bypass_global=1`. |
| `bypass_unsubscribed` | 0/1 | Игнорировать отписавшихся. Требует `bypass_global=1`. |
| `bypass_complained` | 0/1 | Игнорировать пожаловавшихся. Требует `bypass_global=1`. |

### Отписка

| Поле | Тип | Описание |
| --- | --- | --- |
| `skip_unsubscribe` | 0/1 | По умолчанию 0 (ссылка отписки добавится). Чтобы поставить 1, нужно разрешение техподдержки. |

### Идемпотентность

| Поле | Тип | Описание |
| --- | --- | --- |
| `idempotence_key` | string (≤ 64 симв.) | Защита от двойной отправки. При повторе с тем же ключом в течение минуты — запрос отклоняется. |

**Используй везде, где отправка инициируется retry-логикой или cron'ом.** Пример: `${userId}:welcome:${createdAt.toISOString()}`.

### Заголовки

| Поле | Тип | Описание |
| --- | --- | --- |
| `headers` | `Record<string, string>` | До 50 заголовков. Все кастомные должны начинаться на `X-`. |

Спец-заголовки:

- `X-UNISENDER-GO-Global-Language` — то же, что `global_language` (заголовок имеет приоритет).
- `X-UNISENDER-GO-Template-Engine` — то же, что `template_engine` (заголовок имеет приоритет).
- `To`, `CC`, `BCC` — без префикса `X-`, обрабатываются особым образом → см. секцию "CC и BCC" ниже.

Заголовки `List-Unsubscribe`, `List-Subscribe`, `List-Help`, `List-Owner`, `List-Archive`, `In-Reply-To`, `References` — только если техподдержка одобрила.

### Вложения

```ts
type Attachment = {
  type: string;       // MIME, например "application/pdf". Если не уверен — "application/octet-stream".
  name: string;       // "имя.расширение", без символа '/'. Уникально среди вложений.
  content: string;    // base64. Максимум 7 МБ (9 786 710 байт в base64).
};
```

| Поле | Тип | Описание |
| --- | --- | --- |
| `attachments` | `Attachment[]` | Обычные вложения. |
| `inline_attachments` | `Attachment[]` | Inline (вставляются в HTML по `cid:NAME`). `name` тут — это CID. В HTML: `<img src="cid:IMAGECID">`. |

### options

```ts
type Options = {
  send_at?: string;          // "ГГГГ-ММ-ДД чч:мм:сс" в UTC. До 24 часов вперёд.
  unsubscribe_url?: string;  // Пользовательская ссылка отписки. Требует разрешения техподдержки.
  custom_backend_id?: number; // Выделенный IP-backend (если есть).
  smtp_pool_id?: string;     // UUID пула SMTP. Обычно не нужен.
};
```

## Полный JSON-пример

```json
{
  "message": {
    "recipients": [
      {
        "email": "user@example.com",
        "substitutions": {
          "to_name": "Иван Петров",
          "order_id": "A-12345"
        },
        "metadata": {
          "user_id": "42"
        }
      }
    ],
    "subject": "Заказ {{order_id}} принят",
    "from_email": "noreply@your-domain.ru",
    "from_name": "Your Store",
    "reply_to": "support@your-domain.ru",
    "body": {
      "html": "<p>Привет, {{to_name}}!</p><p>Заказ {{order_id}} принят.</p>",
      "plaintext": "Привет, {{to_name}}! Заказ {{order_id}} принят."
    },
    "global_metadata": {
      "campaign_id": "order-confirmation-v2"
    },
    "tags": ["order", "confirmation"],
    "track_links": 1,
    "track_read": 1,
    "idempotence_key": "42:order-A-12345:confirm",
    "options": {
      "send_at": "2026-05-22 09:00:00"
    }
  }
}
```

## Ответ (HTTP 200)

```json
{
  "status": "success",
  "job_id": "1ZymBc-00041N-9X",
  "emails": ["user@example.com"],
  "failed_emails": {
    "bad@addr": "invalid",
    "olduser@x.net": "unsubscribed"
  }
}
```

- `job_id` — уникальный идентификатор задания. Запиши в свою БД, по нему придут события в webhook'е.
- `emails` — успешно принятые к отправке.
- `failed_emails` — те, что отфильтрованы на стороне Unisender Go. Значения:
  - `unsubscribed` — адрес отписан;
  - `invalid` — не существует или некорректен;
  - `duplicate` — дубль в массиве `recipients`;
  - `temporary_unavailable` — временно недоступен (повторы 3 суток);
  - `permanent_unavailable` — окончательно недоступен;
  - `complained` — ранее нажал "спам";
  - `blocked` — запрещён администрацией Unisender Go.

Если **все** адреса попали в `failed_emails` — придёт ошибка с кодом 204, письмо не отправится.

## Ответ при ошибке

HTTP 4xx/5xx + тело:

```json
{
  "status": "error",
  "code": 204,
  "message": "Recipients are invalid"
}
```

Полный список кодов → `api-errors.md`.

## CC и BCC

По умолчанию каждый адрес в `recipients` получает свою копию письма, а в его MIME-заголовке `To:` стоит только его адрес. Тарификация — за каждый адрес в `recipients`.

Чтобы реально отправить копию (получатель видит других в полях "Кому" / "Копия"):

1. Передай **всех** реальных получателей в `recipients` (в т.ч. тех, кто будет в CC/BCC).
2. В `headers` укажи `To` и `CC` — Unisender Go положит их в MIME-заголовки "как есть".

Пример: Иван — основной получатель, Мария — CC, bcc@own.ru — невидимая копия.

```json
{
  "recipients": [
    { "email": "user@example.com" },
    { "email": "cc@example.org" },
    { "email": "bcc@your-domain.ru" }
  ],
  "headers": {
    "To": "Иван <user@example.com>",
    "CC": "Мария <cc@example.org>"
  }
}
```

Ограничения:

- Нельзя `CC` без `To`. `To` без `CC` — можно.
- До 10 адресов в `To`, до 10 в `CC`, до 10 BCC.
- "Невидимая" копия (адрес из `recipients`, которого нет ни в `To`, ни в `CC`) может быть **только на твоём подтверждённом домене**. Это анти-фишинговое ограничение.
- Подстановки в каждой копии — свои (или общие через `global_substitutions`).
- Трекинг-ссылки и ссылка отписки — индивидуальные для каждого реального получателя.

## TypeScript-типы (готовые)

См. `examples/unisender-go-client.ts` — там полные типы для запроса/ответа.

## Частые задачи и шаблоны

### Welcome email после регистрации

```ts
await unisenderGo.send({
  recipients: [{
    email: user.email,
    substitutions: { to_name: user.name, confirm_url: confirmUrl },
  }],
  subject: "Добро пожаловать в {{brand}}",
  from_email: env.UNISENDER_GO_FROM_EMAIL,
  from_name: env.UNISENDER_GO_FROM_NAME,
  body: {
    html: welcomeHtml,        // загружен из template на стороне приложения
    plaintext: welcomeText,
  },
  template_engine: "simple",
  global_substitutions: { brand: "Your Brand" },
  global_metadata: { campaign_id: "welcome" },
  tags: ["welcome", "auth"],
  idempotence_key: `welcome:${user.id}`, // защита от повторов
});
```

### Magic link для auth (NextAuth/Auth.js)

В кастомном email-провайдере:

```ts
EmailProvider({
  async sendVerificationRequest({ identifier, url }) {
    await unisenderGo.send({
      recipients: [{ email: identifier, substitutions: { magic_link: url } }],
      subject: "Войти в Your App",
      from_email: env.UNISENDER_GO_FROM_EMAIL,
      from_name: env.UNISENDER_GO_FROM_NAME,
      body: {
        html: `<a href="{{magic_link}}">Войти</a>`,
        plaintext: `Откройте ссылку: {{magic_link}}`,
      },
      tags: ["auth", "magic-link"],
      idempotence_key: `magic:${identifier}:${Math.floor(Date.now() / 60000)}`, // одно письмо в минуту максимум
      track_links: 0, // обязательно 0! Иначе трекер сломает magic-link.
    });
  },
})
```

⚠️ **Важно**: для magic-link и любых других одноразовых ссылок ставь `track_links: 0`, иначе Unisender Go завернёт URL через свой редиректор и при клике "съест" токен ссылки (или потребует второй клик). Это самая частая ошибка интеграции.

### Рассылка по списку

500 получателей за вызов максимум. Дроби:

```ts
for (const batch of chunk(users, 500)) {
  await unisenderGo.send({
    recipients: batch.map((u) => ({
      email: u.email,
      substitutions: { to_name: u.name },
    })),
    subject: "Новости недели",
    from_email: env.UNISENDER_GO_FROM_EMAIL,
    body: { html: newsHtml },
    tags: ["newsletter"],
    global_metadata: { campaign_id: "newsletter-2026-w20" },
  });
}
```

Для совсем больших рассылок: завести шаблон через `template/set`, потом дёргать `email/send` только с `template_id` — экономия на размере запроса.
