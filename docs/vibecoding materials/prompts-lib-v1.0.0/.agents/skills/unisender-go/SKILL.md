---
name: unisender-go
description: "Внедряй отправку транзакционных и маркетинговых email через Unisender Go в TypeScript-проекты, в первую очередь на T3 stack (TypeScript + tRPC + Next.js + Prisma). Используй этот скилл ВСЕГДА когда пользователь просит: подключить отправку писем, настроить email, отправить письмо из бэка, сделать welcome/magic-link/transactional email, прикрутить SMTP, обработать webhook доставки, сделать рассылку, добавить отправку через Unisender Go, заменить Resend/Sendgrid/Postmark/Nodemailer на Unisender Go. Триггеры: 'email', 'отправка писем', 'transactional email', 'magic link', 'welcome email', 'unisender', 'unisender go', 'юнисендер го', 'godocs', 'goapi.unisender.ru', 'X-API-KEY', 'webhook доставки', 'email/send'. Скилл содержит: типизированного клиента API, готовые tRPC-процедуры, Prisma-схему событий, обработчик webhook'ов для Next.js App Router и Pages Router, инструкции по DNS и шаблонам."
---

# Unisender Go — внедрение отправки email в T3 stack

Этот скилл — пошаговое руководство по подключению **Unisender Go** (транзакционный email-сервис от компании Unisender) в проект на TypeScript. Основной целевой стек: **T3** — TypeScript + tRPC + Next.js (App Router предпочтительно) + Prisma. Все примеры написаны под этот стек, но клиент API подходит для любого TS/JS-проекта (NestJS, Express, Hono, Cloudflare Workers и т.д.).

---

## Что такое Unisender Go и почему именно он

**Unisender Go** — отдельный продукт от Unisender (НЕ путать с обычным Unisender, в котором другие API и npm-пакеты). Он заточен под транзакционные письма с гарантией доставки 99.9%.

Главное:

- **Два способа отправки**: Web API (HTTPS POST + JSON, до миллионов писем/час) и SMTP (до 150 000 писем/час). Для бэкенда на Node.js всегда выбирай Web API — он быстрее, дает больше возможностей и легче типизируется.
- **Аутентификация по API-ключу** через HTTP-заголовок `X-API-KEY` (рекомендуется) или поле `api_key` в теле запроса. Ключ — на странице настроек или на уровне проекта.
- **Базовый endpoint**: `https://goapi.unisender.ru/ru/transactional/api/v1` (предпочтительный). Альтернативно — `https://go1.unisender.ru/...` или `https://go2.unisender.ru/...` (зависит от датацентра аккаунта).
- **Бесплатный тариф** — 100 писем/день на свои подтверждённые домены. Платный — на любые адреса.
- **Готовой официальной TS/JS-библиотеки нет.** Существующие пакеты `unisender`, `unisender-node`, `unisender-api` — это про обычный Unisender, НЕ про Unisender Go. Всегда делаем тонкий типизированный клиент поверх `fetch`. Не предлагай ставить эти пакеты для Unisender Go — это типичная ошибка.

---

## Когда использовать какие референсы

Прежде чем писать код, прочитай только те референсы из `references/`, которые нужны под задачу. Не загружай всё подряд:

| Что нужно сделать | Какие файлы читать |
| --- | --- |
| Понять архитектуру и базовые понятия (DNS, домены, тарифы, sandbox) | `references/overview.md` |
| Отправить письмо через Web API (одного, нескольких, с шаблоном, с вложением, с CC/BCC) | `references/api-email-send.md` |
| Создать/обновить/удалить шаблоны на стороне Unisender Go | `references/api-templates.md` |
| Подключить webhook доставки и парсить события | `references/api-webhooks.md` + `examples/webhook-handler-app-router.ts` |
| Работать со списком отписок / suppression | `references/api-suppression.md` |
| Подтвердить домен и DKIM через API | `references/api-domains.md` |
| Разобраться, что значит каждый статус письма | `references/email-statuses.md` |
| Расшифровать код ошибки API | `references/api-errors.md` |
| Понять синтаксис подстановок в шаблонах (simple / velocity / liquid) | `references/template-engines.md` |
| Подключить SMTP (если по политике безопасности заказчика только SMTP) | `references/smtp-api.md` |

Готовые куски кода для T3 stack лежат в `examples/`:

- `examples/env.example` — переменные окружения и валидация через `@t3-oss/env-nextjs`/Zod.
- `examples/unisender-go-client.ts` — типизированный клиент API (используется во всех остальных примерах).
- `examples/prisma-schema.prisma` — модели `EmailEvent`, `EmailSuppression` для хранения событий из webhook'ов.
- `examples/trpc-email-router.ts` — tRPC-роутер с процедурами `send`, `sendWithTemplate`, `getStatus`.
- `examples/webhook-handler-app-router.ts` — обработчик webhook'ов на Next.js App Router (`app/api/unisender-webhook/route.ts`).
- `examples/webhook-handler-pages-router.ts` — обработчик webhook'ов на Next.js Pages Router (`pages/api/unisender-webhook.ts`).
- `examples/email-templates.ts` — типобезопасные обёртки для отправки конкретных типов писем (welcome, password-reset, order-confirmation).
- `examples/integration-guide.md` — пошаговый чеклист от регистрации до prod.

---

## Алгоритм работы скилла

Когда пользователь просит "подключить email через Unisender Go" в T3-проекте, действуй так:

### 1. Выясни контекст (если непонятно из запроса)

Спроси про:

- App Router или Pages Router в Next.js (по умолчанию предполагай App Router — это рекомендация Next.js на 2026 год).
- Что именно нужно: одноразовая отправка из бэка, magic-link для auth, рассылка по списку, или транзакционные триггеры (welcome, password-reset, order-status)?
- Нужны ли webhook'и для трекинга доставки/кликов/отписок (нужны почти всегда, если объёмы больше пары писем в день — без них ты не узнаешь, что письма не доходят).
- Будет ли мульти-тенантность (несколько брендов / отправителей) — это влияет на использование `project_id` и проектов Unisender Go.

### 2. Установи переменные окружения

Скопируй `examples/env.example` в `.env.local` пользователя. Минимум:

```bash
UNISENDER_GO_API_KEY="..."            # ключ из ЛК или ключ проекта
UNISENDER_GO_FROM_EMAIL="noreply@your-domain.ru"
UNISENDER_GO_FROM_NAME="Название бренда"
UNISENDER_GO_WEBHOOK_URL="https://your-app.ru/api/unisender-webhook"
UNISENDER_GO_ENDPOINT="https://goapi.unisender.ru/ru/transactional/api/v1"
```

Если в проекте используется `@t3-oss/env-nextjs` (стандарт T3), добавь схему в `src/env.js`/`src/env.ts` — пример в `examples/env.example`.

### 3. Положи клиент

Скопируй `examples/unisender-go-client.ts` в `src/server/unisender-go/client.ts`. Это тонкая обёртка над `fetch` с полной типизацией параметров `email/send`, обработкой ошибок и автоматической передачей `X-API-KEY`. Никаких сторонних SDK.

### 4. Подключи tRPC-процедуру

Скопируй `examples/trpc-email-router.ts` в `src/server/api/routers/email.ts` и зарегистрируй роутер в `src/server/api/root.ts`. Процедуры:

- `email.send` — отправка произвольного письма (для admin-only сценариев).
- `email.sendTransactional` — отправка по типизированному шаблону (welcome, passwordReset и т.п.).
- `email.getStatus` — посмотреть последний статус письма по job_id (читает из `EmailEvent`).

Для пользовательских эндпоинтов (например, регистрация → welcome email) — НЕ давай клиенту прямой доступ к `email.send`. Вместо этого вызывай отправку из server-action / API route / cron-job на стороне сервера. На клиенте оставь только `sendTransactional` с фиксированным набором template-id.

### 5. Webhook для трекинга событий

Скопируй обработчик webhook'ов и зарегистрируй URL через API один раз (см. `references/api-webhooks.md`, секция "Регистрация webhook"). Обработчик:

- Принимает POST с JSON-телом (или gzip'нутым JSON).
- **Обязательно проверяет подпись** — поле `auth` должно быть MD5 от тела сообщения, в котором значение `auth` подменено на ваш API-ключ.
- Отвечает **200 OK в течение 3 секунд** — иначе Unisender Go повторит вызов, и через 24 часа неуспеха webhook будет автоматически отключён.
- Пишет событие в `EmailEvent` (Prisma).

Шаблон в `examples/webhook-handler-app-router.ts`.

### 6. Prisma-модели

Добавь модели из `examples/prisma-schema.prisma` в `schema.prisma`, прогони `prisma migrate dev --name add_email_events`.

Основные модели:

- `EmailEvent` — каждое событие webhook (sent, delivered, opened, clicked, bounced, etc.) с привязкой к `jobId`, `email`, `userId`, `campaignId`, метаданным.
- `EmailSuppression` — кэш отписавшихся/недоставляемых (опционально — можно всегда дёргать API `suppression/get`, но локальный кэш ускоряет проверку перед отправкой).

### 7. Настройка DNS и домена

Это делается один раз и руками заказчика в DNS-провайдере. Скилл должен напомнить:

1. Зарегистрироваться на go.unisender.ru, добавить домен в [Инструменты/Домены](https://go2.unisender.ru/ru/domain).
2. Внести SPF, DKIM, MX-CNAME (для tracking-домена) записи, которые показывает Unisender Go.
3. Дождаться зелёных галочек (5–30 минут обычно, иногда до 48 часов).
4. Без подтверждения домена письма уходят только на адреса этого же домена (free-режим). Платный тариф снимает это ограничение.

Подробнее → `references/overview.md` секция "DNS-настройка".

### 8. Тестирование

- Через sandbox-домен (Unisender Go предоставляет `*.go-sandbox.ru` или похожий — см. `references/overview.md` секция "Sandbox") для отправки в тестах без расхода квоты.
- Для unit-тестов клиента — мокать `fetch` через `msw` или `vi.fn()`.
- Для e2e локально — `ngrok` или `cloudflare tunnel` для webhook URL.

---

## Совместимость

Примеры написаны под стандартный T3 stack на май 2026:

- Node.js 18+ (используется встроенный `fetch`).
- TypeScript ≥ 5.0 в strict-mode.
- Next.js 14 / 15 — App Router и Pages Router оба покрыты.
- `@trpc/server` 11.x.
- **`zod` 3.x** (T3-стандарт). Если в проекте уже мигрировали на zod 4.x — в `trpc-email-router.ts` поправь сигнатуру `z.record(...)`: в v4 нужны 2 аргумента (key schema, value schema), например `z.record(z.string(), z.union([z.string(), z.number()]))`. В v3 — один.
- `@t3-oss/env-nextjs` 0.10+.
- `prisma` 5+ / 6+.

## Частые ошибки (НЕ совершай их)

1. **Не путай Unisender и Unisender Go.** Это два разных продукта, у них разные API и разные ключи. Существующие npm-пакеты `unisender`, `unisender-node`, `unisender-api` — для обычного Unisender. Для Go не используем их.
2. **Не отправляй письма с публичных доменов (`gmail.com`, `yandex.ru`)** как `from_email`. SPF/DKIM не пройдут, письма уйдут в спам. Только свой подтверждённый домен.
3. **Не клади API-ключ в клиентский код.** Только в server-side окружение. В Next.js App Router — только в server-only модулях/server-actions/API-routes. В tRPC — только в `server/`-папке. Зашита через `import "server-only"` в файле клиента.
4. **Не игнорируй `failed_emails` в ответе `email/send`.** Если все адреса плохие — приходит ошибка с кодом 204, но если только часть — письмо уйдёт остальным, а проблемные адреса вернутся в `failed_emails`. Логируй их.
5. **Не делай webhook без проверки `auth`.** Это публичный эндпоинт, его дёрнуть может любой. Сравни MD5(подмена auth → api_key, остальное JSON-тело) с присланным `auth`.
6. **Не отвечай в webhook'е дольше 3 секунд.** Если запись в БД может быть медленной — клади событие в очередь (Inngest / Trigger.dev / BullMQ / встроенный Next.js queue) и сразу возвращай 200.
7. **Не отключай ссылку отписки** через `skip_unsubscribe=1` без согласования с Unisender. Параметр доступен только после обращения в техподдержку, и его неправильное использование портит репутацию отправителя.
8. **Используй `idempotence_key`** при отправке из cron'ов и retry-логики — это защита от двойной отправки. Любая уникальная строка до 64 символов (например, `${userId}:${event}:${date}`).
9. **Не превышай лимит 500 получателей на один вызов `email/send`.** Для рассылок дроби на батчи.
10. **Тарификация — за каждого получателя в `recipients`.** Не пиши `recipients: [{email: a}, {email: b}]` если хотел один email с CC — это два списания. Для CC используй `headers.To` / `headers.CC` (см. `references/api-email-send.md` секция "CC и BCC").

---

## Чек-лист "готово к продакшну"

- [ ] Домен подтверждён, в личном кабинете все галочки зелёные.
- [ ] DKIM, SPF, DMARC настроены. (DMARC опционален, но даёт ещё +5% доставляемости.)
- [ ] `UNISENDER_GO_API_KEY` лежит в server-only env, провалидирован Zod-схемой.
- [ ] tRPC-процедура отправки защищена `protectedProcedure` или `adminProcedure`.
- [ ] Webhook URL зарегистрирован через `webhook/set`, проверка подписи реализована.
- [ ] Webhook отвечает 200 быстро; тяжёлая работа — в очереди.
- [ ] События пишутся в `EmailEvent`, есть индекс по `jobId` и `email`.
- [ ] `failed_emails` логируется (структурный лог, не `console.log`).
- [ ] Перед отправкой проверяется локальный `EmailSuppression` или подсасывается через `suppression/get`.
- [ ] Идемпотентные сценарии (welcome-email из cron, retry-логика) используют `idempotence_key`.
- [ ] Шаблоны больших писем (HTML/AMP) загружены через `template/set` и используются по `template_id` — а не передаются inline каждый раз (экономия трафика).
- [ ] В тарифе квоты хватает на пиковый день; настроены алерты на 80% лимита.

---

## Минимальный пример: отправка через Web API (наизусть)

Это самый базовый кусок без обвязки T3. Полный пример с типами — в `examples/unisender-go-client.ts`.

```ts
const res = await fetch(
  "https://goapi.unisender.ru/ru/transactional/api/v1/email/send.json",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "X-API-KEY": process.env.UNISENDER_GO_API_KEY!,
    },
    body: JSON.stringify({
      message: {
        recipients: [{ email: "user@example.com", substitutions: { to_name: "Иван" } }],
        body: { html: "<b>Привет, {{to_name}}!</b>", plaintext: "Привет, {{to_name}}!" },
        subject: "Тест",
        from_email: "noreply@your-domain.ru",
        from_name: "Your Brand",
      },
    }),
  },
);

if (!res.ok) {
  const err = await res.json();
  // err: { status: "error", code: number, message: string }
  throw new Error(`Unisender Go ${err.code}: ${err.message}`);
}

const data = await res.json();
// { status: "success", job_id: "1ZymBc-00041N-9X", emails: ["user@example.com"], failed_emails?: {...} }
```

Дальше — обязательно `references/` и `examples/`.
