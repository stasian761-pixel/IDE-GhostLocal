# Пошаговая интеграция Unisender Go в T3 stack

Полный чеклист для нового проекта или миграции с другого ESP (Resend, Postmark, SendGrid, AWS SES, Mailgun).

---

## Шаг 0. Аккаунт и тариф

1. Регистрация: https://go2.unisender.ru/ru/user/registration/
2. На бесплатном тарифе — 100 писем/день на свои домены. Для разработки хватает. Для прода — "Стартап 6K" и выше.
3. Зайти в [настройки → API](https://go1.unisender.ru/ru/user/info/api), сохранить **API-ключ**.

---

## Шаг 1. Подтверждение домена

⚠️ Без подтверждённого домена в `from_email` письма уходят только на свой же домен. Это блокер для прода.

1. В ЛК → **Инструменты → Домены → "+ Добавить"** → ввести домен (например, `your-domain.ru`).
2. Скопировать DNS-записи (SPF TXT, DKIM TXT, опционально tracking-CNAME).
3. В DNS-провайдере (Cloudflare / Route53 / Reg.ru / Selectel / Yandex Cloud DNS) добавить эти записи.
4. Через 10–15 минут вернуться в ЛК → нажать "проверить". Появятся зелёные галочки.
5. Если красные через час — проверить через `dig` / `nslookup` или https://mxtoolbox.com.

Альтернатива через API: см. `references/api-domains.md`.

### Опционально: DMARC

```
_dmarc.your-domain.ru. TXT "v=DMARC1; p=none; rua=mailto:dmarc@your-domain.ru; pct=100"
```

`p=none` — только мониторинг. После 2-4 недель и анализа отчётов можно усилить до `quarantine` или `reject`.

---

## Шаг 2. Установка в проект

```bash
# Никаких npm-пакетов для Unisender Go не нужно! Используем встроенный fetch.
# Только утилиты, которые в T3-проекте уже стоят:
pnpm add @t3-oss/env-nextjs zod
# Опционально для React Email (рекомендую):
pnpm add @react-email/components @react-email/render
pnpm add -D react-email
```

---

## Шаг 3. Environment variables

1. Создать `.env.local` (см. `examples/env.example`):

```bash
UNISENDER_GO_API_KEY="..."
UNISENDER_GO_ENDPOINT="https://goapi.unisender.ru/ru/transactional/api/v1"
UNISENDER_GO_FROM_EMAIL="noreply@your-domain.ru"
UNISENDER_GO_FROM_NAME="Your Brand"
UNISENDER_GO_REPLY_TO="support@your-domain.ru"
UNISENDER_GO_REPLY_TO_NAME="Your Brand Support"
```

2. Добавить в `src/env.js` (T3-стандарт через `@t3-oss/env-nextjs`):

```ts
import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  server: {
    UNISENDER_GO_API_KEY: z.string().min(20),
    UNISENDER_GO_ENDPOINT: z.string().url().default("https://goapi.unisender.ru/ru/transactional/api/v1"),
    UNISENDER_GO_FROM_EMAIL: z.string().email(),
    UNISENDER_GO_FROM_NAME: z.string().min(1),
    UNISENDER_GO_REPLY_TO: z.string().email().optional(),
    UNISENDER_GO_REPLY_TO_NAME: z.string().optional(),
    UNISENDER_GO_WEBHOOK_URL: z.string().url().optional(),
    // Если используешь шаблоны:
    UNISENDER_TEMPLATE_WELCOME: z.string().uuid().optional(),
    UNISENDER_TEMPLATE_PASSWORD_RESET: z.string().uuid().optional(),
    UNISENDER_TEMPLATE_ORDER: z.string().uuid().optional(),
  },
  client: {},
  runtimeEnv: {
    UNISENDER_GO_API_KEY: process.env.UNISENDER_GO_API_KEY,
    UNISENDER_GO_ENDPOINT: process.env.UNISENDER_GO_ENDPOINT,
    UNISENDER_GO_FROM_EMAIL: process.env.UNISENDER_GO_FROM_EMAIL,
    UNISENDER_GO_FROM_NAME: process.env.UNISENDER_GO_FROM_NAME,
    UNISENDER_GO_REPLY_TO: process.env.UNISENDER_GO_REPLY_TO,
    UNISENDER_GO_REPLY_TO_NAME: process.env.UNISENDER_GO_REPLY_TO_NAME,
    UNISENDER_GO_WEBHOOK_URL: process.env.UNISENDER_GO_WEBHOOK_URL,
    UNISENDER_TEMPLATE_WELCOME: process.env.UNISENDER_TEMPLATE_WELCOME,
    UNISENDER_TEMPLATE_PASSWORD_RESET: process.env.UNISENDER_TEMPLATE_PASSWORD_RESET,
    UNISENDER_TEMPLATE_ORDER: process.env.UNISENDER_TEMPLATE_ORDER,
  },
});
```

---

## Шаг 4. Клиент API

1. Скопировать `examples/unisender-go-client.ts` в `src/server/unisender-go/client.ts`.
2. Проверить, что импорт `import "server-only"` работает (стандарт T3, защищает от попадания в client-bundle).
3. Импортировать в код:

```ts
import { unisenderGo, UnisenderGoError } from "@/server/unisender-go/client";
```

---

## Шаг 5. Prisma модели

1. Скопировать модели из `examples/prisma-schema.prisma` в `prisma/schema.prisma`.
2. Прогнать миграцию:

```bash
pnpm prisma migrate dev --name add_unisender_go_events
```

3. (Опционально) Добавить связь в `User`:

```prisma
model User {
  // ...
  emailEvents EmailEvent[]
}
```

---

## Шаг 6. tRPC роутер

1. Скопировать `examples/trpc-email-router.ts` в `src/server/api/routers/email.ts`.
2. Зарегистрировать в `src/server/api/root.ts`:

```ts
import { emailRouter } from "./routers/email";

export const appRouter = createTRPCRouter({
  // ...
  email: emailRouter,
});
```

3. Тестовый вызов с клиента (только если есть admin-роль):

```tsx
const sendEmail = api.email.send.useMutation();

<button onClick={() => sendEmail.mutate({
  recipients: [{ email: "test@your-domain.ru" }],
  subject: "Тест",
  html: "<p>Привет!</p>",
})}>
  Отправить
</button>
```

---

## Шаг 7. Бизнес-логика отправки

1. Скопировать `examples/email-templates.ts` в `src/server/email/transactional.ts`.
2. Использовать в обработчиках:

```ts
// Где-то в логике регистрации (Auth.js callback, server action, ...)
import { sendWelcomeEmail } from "@/server/email/transactional";

const user = await db.user.create({ data: { email, name } });

// fire-and-forget — не блокируем регистрацию, если email не уйдёт.
// (Но залогируй ошибку.)
sendWelcomeEmail({
  userId: user.id,
  email: user.email,
  name: user.name,
  confirmUrl: `${env.NEXT_PUBLIC_URL}/verify?token=${token}`,
}).catch((err) => {
  console.error("Welcome email failed", err);
  // или: Sentry.captureException(err)
});
```

---

## Шаг 8. Webhook

1. Скопировать `examples/webhook-handler-app-router.ts` в `src/app/api/unisender-webhook/route.ts` (или Pages-версию в `src/pages/api/unisender-webhook.ts`).

2. В dev: запустить локально + туннель:

```bash
# Например, через ngrok
ngrok http 3000
# Получишь https://abc123.ngrok-free.app
```

3. Зарегистрировать webhook (один раз, после развёртывания на dev/prod URL):

```ts
// scripts/setup-webhook.ts (cli-скрипт, дёргается руками или в CI)
import { unisenderGo } from "@/server/unisender-go/client";

await unisenderGo.webhookSet({
  url: "https://abc123.ngrok-free.app/api/unisender-webhook",
  delivery_info: 1,
  single_event: 0,
  max_parallel: 10,
  events: {
    spam_block: ["*"],
    email_status: [
      "delivered", "opened", "clicked",
      "unsubscribed", "subscribed",
      "soft_bounced", "hard_bounced", "spam",
    ],
  },
});
console.log("Webhook registered");
```

4. Для prod — повторить с реальным URL. Один URL можно держать в `webhook/list`, при изменении — `webhook/set` с тем же URL обновит конфиг.

---

## Шаг 9. Шаблоны на стороне Unisender Go (опционально)

Если письма большие или их редактируют не-разработчики — заведи шаблоны.

```ts
// scripts/seed-templates.ts
import fs from "node:fs/promises";
import { unisenderGo } from "@/server/unisender-go/client";

const welcomeHtml = await fs.readFile("templates/welcome.html", "utf8");
const welcomeText = await fs.readFile("templates/welcome.txt", "utf8");

const res = await unisenderGo.templateSet({
  name: "welcome-v1",
  template_engine: "simple",
  from_email: process.env.UNISENDER_GO_FROM_EMAIL!,
  from_name: process.env.UNISENDER_GO_FROM_NAME,
  subject: "Добро пожаловать, {{to_name}}!",
  body: { html: welcomeHtml, plaintext: welcomeText },
});

console.log("Template ID:", res.template.id);
// Сохрани в env: UNISENDER_TEMPLATE_WELCOME=...
```

Альтернатива: создавать шаблоны через UI визуальным редактором.

---

## Шаг 10. Тестирование

### Локально

```ts
// Простой тест отправки
import { sendWelcomeEmail } from "@/server/email/transactional";

await sendWelcomeEmail({
  userId: "test-user",
  email: "your-personal@gmail.com",
  name: "Тест",
  confirmUrl: "https://example.com/confirm",
});
```

### Unit-тесты клиента

Мокаем `fetch`:

```ts
import { vi, expect, test } from "vitest";
import { UnisenderGoClient } from "@/server/unisender-go/client";

test("send returns job_id", async () => {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      status: "success",
      job_id: "test-job",
      emails: ["user@example.com"],
    }),
  });

  const client = new UnisenderGoClient({
    apiKey: "test-key",
    endpoint: "https://goapi.unisender.ru/ru/transactional/api/v1",
  });

  const result = await client.send({
    recipients: [{ email: "user@example.com" }],
    subject: "Test",
    from_email: "noreply@example.com",
    body: { html: "<p>Hi</p>" },
  });

  expect(result.job_id).toBe("test-job");
});

test("retries on 5xx", async () => {
  let call = 0;
  global.fetch = vi.fn().mockImplementation(async () => {
    call++;
    if (call < 3) {
      return { ok: false, status: 502, text: async () => '{"status":"error","code":150,"message":"Bad gateway"}' };
    }
    return { ok: true, status: 200, text: async () => '{"status":"success","job_id":"j","emails":["x@y.z"]}' };
  });

  const client = new UnisenderGoClient({
    apiKey: "k",
    endpoint: "https://goapi.unisender.ru/ru/transactional/api/v1",
    maxRetries: 3,
  });

  const r = await client.send({
    recipients: [{ email: "x@y.z" }],
    subject: "T",
    from_email: "f@y.z",
    body: { html: "<p>1</p>" },
  });
  expect(call).toBe(3);
});
```

### E2E

- Используй sandbox-домен (см. `references/overview.md`).
- Реальные письма — на свой gmail.
- Проверь, что webhook прилетает: посмотри события в Prisma Studio через `pnpm prisma studio`.

---

## Шаг 11. Production checklist

- [ ] DKIM/SPF galочки зелёные в ЛК.
- [ ] Перешёл с free-тарифа на платный, если объёмы > 100/день.
- [ ] `UNISENDER_GO_API_KEY` — в secret manager (Vercel env, AWS Secrets Manager, Doppler).
- [ ] `import "server-only"` в файле клиента — есть.
- [ ] Webhook URL зарегистрирован, проверка подписи работает.
- [ ] Webhook отвечает 200 < 3 сек (если БД медленная — очередь).
- [ ] Логи: каждое `failed_emails` логируется.
- [ ] Алерты: на ошибки 401/403/901/905 (broken integration) → Slack/PagerDuty.
- [ ] Мониторинг: complaint rate < 0.1%, bounce rate < 2%, delivery rate > 98%.
- [ ] Шаблоны (если используются) загружены на стороне Unisender Go.
- [ ] `idempotence_key` есть везде, где может быть retry.

---

## Шаг 12. Миграция с другого ESP

### С Resend / Postmark / SendGrid

Не сильно отличается:

| Resend / Postmark | Unisender Go |
| --- | --- |
| `resend.emails.send({to, from, subject, html})` | `unisenderGo.send({ recipients: [{email}], from_email, from_name, subject, body: {html} })` |
| Webhook event с `type: "email.delivered"` | `transactional_email_status` со `status: "delivered"` |
| `idempotencyKey` | `idempotence_key` |
| `tags: [{name: "category", value: "welcome"}]` | `tags: ["category-welcome"]` (плоский массив) |
| Шаблоны: `react: <WelcomeEmail/>` | Пререндериваем сами через `@react-email/render`, передаём `body.html` |

### С Nodemailer (SMTP)

- Опция 1: оставить nodemailer, переключить host/login/password на Unisender Go SMTP (см. `references/smtp-api.md`). Минимум изменений.
- Опция 2: переписать на Web API через наш клиент. Больше работы, но лучше типизация, скорость и трекинг.

### С AWS SES

Архитектурно похоже: HTTPS-API + webhook (у SES — SNS). Главное отличие — Unisender Go проще и в РФ. Миграция сводится к замене клиента и переподписке webhook'а на новый URL.

---

## Дополнительно

- Если планируешь холодные рассылки — Unisender Go их не разрешает (анти-спам политика). Только opt-in базы.
- Для маркетинговых писем подумай о double opt-in: при подписке шлёшь подтверждение, и только после клика добавляешь в БД как "active subscriber".
- Перед началом массовой рассылки — прогрев домена: первую неделю по 100 писем/день, увеличивая в 2 раза каждый день.
