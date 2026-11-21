# Шаблонизаторы Unisender Go

Поддерживаются четыре движка: **simple**, **velocity**, **liquid**, **none**. Выбираются через `template_engine` (или `X-UNISENDER-GO-Template-Engine` header / параметр в `X-UNISENDER-GO` SMTP-заголовке).

По умолчанию — **`simple`**.

## simple — для большинства случаев

Только подстановки переменных в двойных фигурных скобках:

```
Привет, {{to_name}}!
Заказ {{order_id}} принят.
```

Имена переменных: латиница, цифры, `_`. Первый символ — буква.

Подстановки работают в:

- `body.html`
- `body.plaintext`
- `body.amp`
- `subject`
- `from_name`
- `headers["List-Unsubscribe"]`
- `options.unsubscribe_url`

Ссылка отписки кастомная (если хочешь свою верстку):

```html
<a href="{{UnsubscribeUrl}}">отписаться</a>
```

Если переменной нет в `substitutions` — Unisender Go подставит пустую строку.

**Используй simple для 90% задач.** Магия velocity нужна редко.

## velocity — для сложных шаблонов с логикой

Apache Velocity синтаксис. Условия, циклы, массивы.

```velocity
#if($premium)
  <p>Привет, $to_name! Спасибо за премиум-подписку.</p>
#else
  <p>Привет, $to_name!</p>
#end

<ul>
#foreach($item in $items)
  <li>$item.name — $item.price ₽</li>
#end
</ul>
```

Переменные без `{{}}`, через `$`. Условия `#if/#else/#end`. Циклы `#foreach`.

Ссылка отписки в velocity:

```html
<a href="$UnsubscribeUrl">отписаться</a>
```

Когда нужен velocity:

- Списки товаров в письме (заказ с N позициями).
- Условные блоки ("если у юзера есть подписка — показать одно, иначе — другое").
- Сложная локализация.

⚠️ При использовании velocity в `recipient.substitutions` можно передавать **объекты и массивы**, не только примитивы. Это сильное отличие от simple.

```ts
recipients: [{
  email: "user@example.com",
  substitutions: {
    to_name: "Иван",
    premium: true,
    items: [
      { name: "Товар А", price: 100 },
      { name: "Товар Б", price: 200 },
    ],
  },
}]
```

## liquid — Shopify-подобный синтаксис

```liquid
Привет, {{ to_name }}!
{% if premium %}
  Спасибо за подписку.
{% endif %}

{% for item in items %}
  - {{ item.name }} — {{ item.price }}
{% endfor %}
```

Используется реже velocity. Если в проекте уже есть liquid-шаблоны (например, из Shopify) — выбирай его.

## none — без обработки

Письмо отправляется как есть, никакие фигурные скобки/доллары не интерпретируются. Подходит, если ты сам шаблонизируешь на стороне приложения (через React Email, Maizzle, MJML и т.п.) и отдаёшь Unisender Go готовый HTML.

⚠️ Параметр `template_engine="none"` доступен только пользователям, которым техподдержка разрешила отключение ссылки отписки. По умолчанию **используй `simple`** даже если подстановок нет — они просто не сработают.

## Best practices

1. **Имена переменных — snake_case.** `to_name`, `order_id`, `product_name`. Это удобно для PHP/Velocity-привычки и единообразно.

2. **Ключевая переменная `to_name`.** Подставляется в SMTP-заголовок `To:` как имя получателя. Заполняй её всегда — это видно в почтовом клиенте.

3. **Не клади HTML в подстановки**, если они идут в `plaintext`. Иначе в plaintext-версии письма будет голый HTML.

4. **Защита от XSS на стороне подстановок.** Если юзерский ввод (например, имя) идёт в HTML — экранируй на своей стороне ПЕРЕД отправкой. Unisender Go не делает HTML-escaping подстановок.

```ts
import { escape } from "lodash"; // или собственная функция

substitutions: {
  to_name: escape(user.name),   // <script>...</script> → &lt;script&gt;...
}
```

5. **Тестируй на разных клиентах.** Velocity/liquid рендерится на стороне Unisender Go одинаково. Но финальный HTML по-разному отображается в Gmail / Outlook / Apple Mail. Используй React Email или MJML, чтобы получать кросс-клиентский HTML, и отдавай в `body.html` уже скомпилированный.

## Связка React Email + Unisender Go (рекомендуемый подход)

```tsx
// emails/welcome.tsx
import { Html, Body, Container, Heading, Text, Button } from "@react-email/components";

export default function Welcome({ name, confirmUrl }: { name: string; confirmUrl: string }) {
  return (
    <Html>
      <Body>
        <Container>
          <Heading>Привет, {name}!</Heading>
          <Text>Подтвердите регистрацию:</Text>
          <Button href={confirmUrl}>Подтвердить</Button>
        </Container>
      </Body>
    </Html>
  );
}
```

```ts
// server/email/send-welcome.ts
import { render } from "@react-email/render";
import Welcome from "@/emails/welcome";
import { unisenderGo } from "./client";

export async function sendWelcome(user: { email: string; name: string }, confirmUrl: string) {
  // Рендерим в HTML с уже подставленными значениями
  const html = await render(<Welcome name={user.name} confirmUrl={confirmUrl} />);
  const text = await render(<Welcome name={user.name} confirmUrl={confirmUrl} />, { plainText: true });

  await unisenderGo.send({
    recipients: [{ email: user.email, substitutions: { to_name: user.name } }],
    subject: `Добро пожаловать, ${user.name}!`,
    from_email: env.UNISENDER_GO_FROM_EMAIL,
    from_name: env.UNISENDER_GO_FROM_NAME,
    body: { html, plaintext: text },
    template_engine: "simple", // на случай {{to_name}} в subject
    tags: ["welcome"],
    idempotence_key: `welcome:${user.id}`,
  });
}
```

В этом подходе:

- Шаблоны React Email — типизированы, тестируемы.
- В Unisender Go идёт уже готовый HTML — подстановки не нужны (или минимальные).
- `subject` всё равно может использовать `{{to_name}}` — пусть лежит как `simple`.
