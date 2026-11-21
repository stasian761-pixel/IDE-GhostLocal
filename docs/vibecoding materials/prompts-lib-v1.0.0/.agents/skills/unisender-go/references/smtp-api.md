# SMTP API Unisender Go

Альтернатива Web API. Использовать ТОЛЬКО когда:

- Уже есть инфраструктура на SMTP (legacy / готовый nodemailer-сетап).
- Объёмы — несколько тысяч писем в сутки, не нужны миллионы в час.
- Заказчик требует именно SMTP (политика безопасности).

В остальных случаях — Web API быстрее, гибче и лучше типизируется.

## Параметры подключения

| Параметр | Значение |
| --- | --- |
| **host** | `smtp.go1.unisender.ru` или `smtp.go2.unisender.ru` (зависит от датацентра аккаунта; смотри в ЛК) |
| **port** | `25`, `465`, `587` |
| **encryption** | TLS 1.2+. Версии 1.0/1.1 не поддерживаются. SSL не поддерживается. |
| **username** | `user_id` (виден в ЛК в левом верхнем углу под email) или `project_id` |
| **password** | API-ключ пользователя или `project_api_key` |
| **charset** | UTF-8 |

## Лимиты

- До **3000 писем/час** по одному соединению.
- До **50 параллельных соединений** → максимум **150 000 писем/час** для аккаунта.
- Размер письма ≤ 10 МБ. Вложение ≤ 7 МБ.

## Расширенные возможности через X-UNISENDER-GO header

В MIME-заголовок `X-UNISENDER-GO` можно положить JSON с теми же возможностями, что в Web API `email/send`:

```http
X-UNISENDER-GO: {"global_language":"ru","template_engine":"velocity","template_id":"37f186b3-1de2-4202-ab37-f8dd0b36ed68","global_substitutions":{"DiscountCode":"XMAS"},"global_metadata":{"campaign_id":"transactional"},"track_links":1,"track_read":1,"skip_unsubscribe":0,"idempotence_key":"order-12345","strict":false,"tags":["transactional","order"]}
```

Поддерживаемые поля:

| Поле | Тип | Назначение |
| --- | --- | --- |
| `global_language` | string | Язык ссылки отписки. |
| `template_engine` | string | "simple"/"velocity"/"liquid"/"none". |
| `template_id` | string | UUID шаблона. Берётся только `body`, остальное игнорируется. |
| `global_substitutions` | object | Подстановки для всех. |
| `global_metadata` | object | Метаданные (включая `campaign_id`). |
| `track_links` | 0/1 | Трекинг кликов. |
| `track_read` | 0/1 | Трекинг открытий. |
| `skip_unsubscribe` | 0/1 | Отключить добавление ссылки отписки. Требует разрешения техподдержки. |
| `idempotence_key` | string | Защита от двойной отправки. |
| `strict` | bool | См. ниже секцию "Strict-режим". |
| `tags` | string[] | До 4 меток. |

### MIME-кодирование

Если заголовок содержит не-ASCII (русские буквы), он должен быть закодирован по RFC 2047. В Node.js / nodemailer это делается автоматически.

Если заголовок длиннее **300 байт** — обязательно разбивать на несколько строк через CRLF + пробел/таб (RFC 5322 line folding).

## Поддерживаемые SMTP-заголовки

Остальные удаляются.

- Все `X-*` (до 50 штук).
- Стандартные `From`, `To`, `CC`, `BCC`, `Reply-To`, `Subject`.
- `List-Unsubscribe`, `List-Subscribe`, `List-Help`, `List-Owner`, `List-Archive`, `List-Unsubscribe-Post`, `In-Reply-To`, `References` — **только** при отключённой ссылке отписки (через техподдержку) ИЛИ при `skip_unsubscribe=1` в X-UNISENDER-GO.

## Strict-режим

По умолчанию Unisender Go ведёт себя НЕ по SMTP-стандарту: каждый получатель из `To`/`CC`/`BCC` получает собственную копию письма, где в MIME-заголовке `To:` стоит только его адрес.

Если нужен честный SMTP (получатели видят друг друга в `To:` и `CC:`):

```http
X-UNISENDER-GO: {"strict":true}
```

В strict-режиме:

- Все адреса в `To:` и `CC:` сохраняются как есть.
- Тарификация — за каждого получателя в `RCPT TO`.
- BCC может быть только на собственном подтверждённом домене (анти-фишинг).
- Максимум 10 адресов в `To`, 10 в `CC`, 10 в `BCC`.
- Нельзя `CC` без `To`.

## Ответ сервера

После отправки SMTP-сервер возвращает `250 OK` с дополнительным параметром:

```
250 2.0.0 OK: queued as 1ZymBc-00041N-9X
```

`1ZymBc-00041N-9X` — `Job_Id`, по которому можно искать письмо в "Истории событий" в UI или использовать в `event-dump/create`.

## Пример: nodemailer

```ts
import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: "smtp.go1.unisender.ru",
  port: 587,
  secure: false, // STARTTLS
  auth: {
    user: process.env.UNISENDER_GO_USER_ID, // или PROJECT_ID
    pass: process.env.UNISENDER_GO_API_KEY,
  },
  requireTLS: true,
  tls: {
    minVersion: "TLSv1.2",
  },
});

const info = await transporter.sendMail({
  from: '"Your Brand" <noreply@your-domain.ru>',
  to: "user@example.com",
  subject: "Привет, {{to_name}}",
  text: "Привет, {{to_name}}!",
  html: "<p>Привет, <b>{{to_name}}</b>!</p>",
  headers: {
    "X-UNISENDER-GO": JSON.stringify({
      template_engine: "simple",
      global_substitutions: { to_name: "Иван" },
      tags: ["smtp-test"],
      track_links: 1,
      track_read: 1,
    }),
  },
});

console.log("Job ID:", info.response);
```

## Когда SMTP лучше Web API

Почти никогда. Главное преимущество — нулевой код для интеграции, если у тебя уже есть SMTP-настройка (например, ты мигрируешь с Sendgrid и просто меняешь host/login/password).

Минусы SMTP в сравнении с Web API:

- В 6-10 раз медленнее (макс. 150k/час vs миллионы/час).
- Сложнее обрабатывать ошибки (текст SMTP-ответа, а не структурированный JSON).
- Нельзя получить расширенный ответ с `failed_emails`.
- Кодирование заголовков (особенно X-UNISENDER-GO с русскими символами) — лишний источник багов.
- Сложнее тестировать (нужен SMTP-мок).

**Если выбор есть — выбирай Web API.**
