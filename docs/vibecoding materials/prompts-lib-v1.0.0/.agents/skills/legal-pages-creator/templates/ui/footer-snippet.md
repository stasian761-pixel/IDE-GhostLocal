# UI-шаблоны: футер с юридическими ссылками

Этот файл содержит шаблоны футеров для разных фреймворков. Адаптируй под существующий компонент футера в проекте, не заменяй его полностью — сохрани существующие ссылки и навигацию.

## Что должно быть в футере (минимум)

Три обязательные ссылки:

1. Политика конфиденциальности → `/privacy-policy`
2. Согласие на обработку ПДн → `/consent`
3. Публичная оферта → `/offer`

Плюс блок реквизитов:

```
ООО «Название Компании»
ИНН [ЗАМЕНИТЬ: 7700000000]
ОГРН [ЗАМЕНИТЬ: 1027700000000]
[ЗАМЕНИТЬ: 123456, г. Москва, ул. Примерная, д. 1]
support@example.com · +7 (495) 000-00-00
```

Опционально (если есть cookies/маркетинг):

- Политика cookies → `/cookie-policy` (если делали отдельной страницей)
- Кнопка «Настройки cookies» — открывает повторно cookie-баннер
- Пользовательское соглашение (если есть)

## React / Next.js (TSX)

```tsx
// components/Footer.tsx
import Link from 'next/link';

const legalLinks = [
  { href: '/privacy-policy', label: 'Политика конфиденциальности' },
  { href: '/consent', label: 'Согласие на обработку ПДн' },
  { href: '/offer', label: 'Публичная оферта' },
  // { href: '/cookie-policy', label: 'Политика cookies' }, // если есть
];

export function Footer() {
  return (
    <footer className="border-t py-6 text-sm text-gray-600">
      <div className="container mx-auto px-4 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="font-medium text-gray-900">
            {/* ЗАМЕНИТЬ: ООО «Название Компании» */}
            ООО «Название Компании»
          </div>
          <div>
            {/* ЗАМЕНИТЬ: реквизиты */}
            ИНН 7700000000 · ОГРН 1027700000000
          </div>
          <div>
            {/* ЗАМЕНИТЬ: support@example.com · +7 (495) 000-00-00 */}
            support@example.com · +7 (495) 000-00-00
          </div>
        </div>
        <nav className="flex flex-wrap gap-x-4 gap-y-2">
          {legalLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:text-gray-900 hover:underline"
            >
              {link.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('cookie:open-settings'))}
            className="hover:text-gray-900 hover:underline"
          >
            Настройки cookies
          </button>
        </nav>
      </div>
    </footer>
  );
}
```

## Внутри приложения — компактный вариант (для SaaS-интерфейса)

Когда полный футер не нужен (внутри приложения с боковой панелью):

```tsx
// components/AppFooter.tsx
import Link from 'next/link';

export function AppFooter() {
  return (
    <div className="border-t bg-gray-50 px-4 py-2 text-xs text-gray-500 flex gap-3">
      <Link href="/privacy-policy" className="hover:underline">Политика</Link>
      <span>·</span>
      <Link href="/consent" className="hover:underline">Согласие</Link>
      <span>·</span>
      <Link href="/offer" className="hover:underline">Оферта</Link>
    </div>
  );
}
```

## Пункт в выпадающем меню пользователя

```tsx
// внутри компонента UserMenu / Dropdown
<DropdownMenuItem asChild>
  <Link href="/legal" className="cursor-pointer">
    Правовая информация
  </Link>
</DropdownMenuItem>
```

И отдельная страница `/legal` — хаб со ссылками:

```tsx
// app/legal/page.tsx
import Link from 'next/link';

const docs = [
  { href: '/privacy-policy', title: 'Политика конфиденциальности', desc: 'Как мы обрабатываем ваши данные' },
  { href: '/consent', title: 'Согласие на обработку персональных данных', desc: 'Текст согласия, которое вы дали при регистрации' },
  { href: '/offer', title: 'Публичная оферта', desc: 'Условия оказания услуг и правила оплаты' },
];

export default function LegalIndexPage() {
  return (
    <div className="container mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-2xl font-bold mb-6">Правовая информация</h1>
      <ul className="space-y-3">
        {docs.map((doc) => (
          <li key={doc.href}>
            <Link href={doc.href} className="block rounded border p-4 hover:bg-gray-50">
              <div className="font-medium">{doc.title}</div>
              <div className="text-sm text-gray-600">{doc.desc}</div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

## Vue 3 (Composition API)

```vue
<!-- components/Footer.vue -->
<template>
  <footer class="border-t py-6 text-sm text-gray-600">
    <div class="container mx-auto px-4 flex flex-col gap-4 md:flex-row md:justify-between">
      <div>
        <div class="font-medium text-gray-900">ООО «Название Компании»</div>
        <div>ИНН 7700000000 · ОГРН 1027700000000</div>
        <div>support@example.com · +7 (495) 000-00-00</div>
      </div>
      <nav class="flex flex-wrap gap-x-4 gap-y-2">
        <RouterLink
          v-for="link in legalLinks"
          :key="link.to"
          :to="link.to"
          class="hover:text-gray-900 hover:underline"
        >
          {{ link.label }}
        </RouterLink>
      </nav>
    </div>
  </footer>
</template>

<script setup lang="ts">
const legalLinks = [
  { to: '/privacy-policy', label: 'Политика конфиденциальности' },
  { to: '/consent', label: 'Согласие на обработку ПДн' },
  { to: '/offer', label: 'Публичная оферта' },
];
</script>
```

## Чистый HTML

```html
<footer class="site-footer">
  <div class="footer-content">
    <div class="footer-company">
      <strong>ООО «Название Компании»</strong><br>
      ИНН 7700000000 · ОГРН 1027700000000<br>
      support@example.com · +7 (495) 000-00-00
    </div>
    <nav class="footer-legal">
      <a href="/privacy-policy">Политика конфиденциальности</a>
      <a href="/consent">Согласие на обработку ПДн</a>
      <a href="/offer">Публичная оферта</a>
      <a href="#" id="open-cookie-settings">Настройки cookies</a>
    </nav>
  </div>
</footer>
```

## Django (template)

```html
{# templates/partials/footer.html #}
<footer class="border-t py-6 text-sm text-gray-600">
  <div class="container mx-auto px-4 flex flex-col gap-4 md:flex-row md:justify-between">
    <div>
      <div class="font-medium">ООО «Название Компании»</div>
      <div>ИНН 7700000000 · ОГРН 1027700000000</div>
      <div>support@example.com · +7 (495) 000-00-00</div>
    </div>
    <nav class="flex flex-wrap gap-x-4 gap-y-2">
      <a href="{% url 'privacy_policy' %}">Политика конфиденциальности</a>
      <a href="{% url 'pd_consent' %}">Согласие на обработку ПДн</a>
      <a href="{% url 'offer' %}">Публичная оферта</a>
    </nav>
  </div>
</footer>
```
