# API: template/* (шаблоны на стороне Unisender Go)

Шаблоны хранят body+subject+headers+attachments на сервере. Вместо тяжёлого `email/send` с HTML внутри — дёргаешь `email/send` только с `template_id` и подстановками.

Используй, когда:

- Письмо большое (HTML > 50 КБ) — экономия на трафике и времени.
- Одно и то же письмо рассылается часто — управление контентом в одном месте.
- Маркетолог должен править письмо без релиза кода → шаблон редактируется в визуальном редакторе UI.

Лимит: до **10 000 шаблонов** на аккаунт/проект.

## template/set — создать или обновить

`POST /ru/transactional/api/v1/template/set.json`

### Запрос

```ts
{
  template: {
    id?: string;                // UUID. Если задан — обновление, иначе создание.
    name: string;               // обяз. Название (уникально среди шаблонов).
    editor_type?: "html" | "visual"; // по умолч. "html". "visual" — только через UI.
    template_engine?: "simple" | "velocity" | "liquid" | "none";
    global_substitutions?: Record<string, string>;
    global_metadata?: Record<string, string>;
    body?: { html?: string; plaintext?: string; amp?: string };
    subject?: string;
    from_email: string;         // обяз. на уровне шаблона
    from_name?: string;
    reply_to?: string;
    reply_to_name?: string;
    track_links?: 0 | 1;
    track_read?: 0 | 1;
    headers?: Record<string, string>;
    attachments?: Attachment[];
    inline_attachments?: Attachment[];
  }
}
```

### Ответ (200)

```json
{
  "status": "success",
  "template": {
    "id": "c7703772-453e-4c77-a9ae-9a1b94051b5a",
    "name": "welcome",
    "editor_type": "html",
    "template_engine": "simple",
    "...": "..."
  }
}
```

## template/get

`POST /ru/transactional/api/v1/template/get.json`

Запрос: `{ id: string }`. Возвращает `template`-объект.

## template/list

`POST /ru/transactional/api/v1/template/list.json`

Запрос (опц.): `{ limit?: number, offset?: number }`.
Возвращает: `{ status, templates: Template[], total: number }`.

## template/delete

`POST /ru/transactional/api/v1/template/delete.json`

Запрос: `{ id: string }`. Удаляет шаблон.

## Поведение шаблона при `email/send`

При передаче `template_id` в `email/send`:

- Берётся **только `body`** из шаблона. Поля `from_email`, `from_name`, `reply_to`, `subject`, `headers`, `attachments` из шаблона **игнорируются**, нужно передать в самом `email/send`.
- Если `email/send` тоже передаёт `body` — он **переопределяет** шаблонный.

В SMTP-режиме `template_id` ведёт себя так же.

## Шаблоны и подстановки

Внутри `body.html`/`body.plaintext` используется выбранный `template_engine`. Подстановки берутся из:

1. `recipient.substitutions` (приоритет 1)
2. `global_substitutions` (приоритет 2)
3. `template.global_substitutions` (приоритет 3, фоллбэк)

См. `template-engines.md` для синтаксиса.

## Рекомендации

- **Версионируй шаблоны** в коде: храни `templateId` в env или БД, не хардкоди UUID в код.
- **Не клади динамические данные клиента** в шаблон (имя, баланс, прочее) — это идёт через подстановки.
- **Тестируй шаблоны на разных клиентах** (Gmail, Outlook, mail.ru, Apple Mail) — HTML в email рендерится хуже, чем в браузере. Используй `https://www.htmlemailcheck.com/` или Litmus.
- **AMP-часть** даёт интерактивные письма (формы, лайки, карусели) в Gmail/mail.ru, но для большинства задач избыточен.

## Пример (TypeScript)

```ts
// Создать шаблон welcome
const welcomeTpl = await unisenderGo.fetch<TemplateSetResponse>("template/set.json", {
  template: {
    name: "welcome-v1",
    template_engine: "simple",
    from_email: env.UNISENDER_GO_FROM_EMAIL,
    from_name: env.UNISENDER_GO_FROM_NAME,
    subject: "Добро пожаловать, {{to_name}}!",
    body: {
      html: await fs.readFile("templates/welcome.html", "utf8"),
      plaintext: await fs.readFile("templates/welcome.txt", "utf8"),
    },
  },
});

console.log("Saved template", welcomeTpl.template.id);
```
