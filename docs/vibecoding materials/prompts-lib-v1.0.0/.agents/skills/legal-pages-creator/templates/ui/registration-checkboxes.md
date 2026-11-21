# UI-шаблоны: чекбоксы согласия при регистрации

## ⚠️ Критические требования

1. **Минимум два отдельных чекбокса** — на ПДн и на оферту. Один объединённый чекбокс «согласен со всеми» запрещён ст. 9 152-ФЗ в редакции с 01.09.2025.
2. **Все обязательные чекбоксы пустые по умолчанию.** Предустановленная галочка делает согласие недействительным.
3. **Кнопка регистрации заблокирована**, пока не отмечены обязательные чекбоксы.
4. **Раздельные ссылки** на «Согласие» и «Политику» рядом с чекбоксом ПДн.
5. **Согласие на маркетинг — опциональное**, отдельным чекбоксом, не блокирует регистрацию.
6. **Логирование:** факт согласия должен фиксироваться на сервере (timestamp, IP, версия документа, какой чекбокс).

## React / Next.js (TSX)

```tsx
// app/auth/signup/page.tsx или компонент SignupForm
'use client';

import { useState } from 'react';

export function SignupForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [consentPd, setConsentPd] = useState(false);
  const [consentOffer, setConsentOffer] = useState(false);
  const [consentMarketing, setConsentMarketing] = useState(false);

  const canSubmit = email && password && consentPd && consentOffer;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;

    // ⚠️ TODO: серверная сторона должна залогировать факт согласий:
    // POST /api/auth/signup с body:
    // {
    //   email, password,
    //   consents: {
    //     pd: { version: 'v1', timestamp: new Date().toISOString() },
    //     offer: { version: 'v1', timestamp: new Date().toISOString() },
    //     marketing: consentMarketing
    //       ? { version: 'v1', timestamp: new Date().toISOString() }
    //       : null,
    //   }
    // }
    // На сервере дополнительно фиксируем IP пользователя.
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 max-w-md">
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        required
        className="w-full border rounded px-3 py-2"
      />
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Пароль"
        required
        className="w-full border rounded px-3 py-2"
      />

      {/* Обязательное согласие на ПДн */}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={consentPd}
          onChange={(e) => setConsentPd(e.target.checked)}
          className="mt-1"
          required
        />
        <span>
          Я даю{' '}
          <a href="/consent" target="_blank" className="underline">
            согласие на обработку персональных данных
          </a>{' '}
          и ознакомлен с{' '}
          <a href="/privacy-policy" target="_blank" className="underline">
            политикой конфиденциальности
          </a>
        </span>
      </label>

      {/* Обязательное согласие с офертой */}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={consentOffer}
          onChange={(e) => setConsentOffer(e.target.checked)}
          className="mt-1"
          required
        />
        <span>
          Я ознакомлен и согласен с условиями{' '}
          <a href="/offer" target="_blank" className="underline">
            публичной оферты
          </a>
        </span>
      </label>

      {/* Опциональное согласие на маркетинг — НЕ блокирует регистрацию */}
      <label className="flex items-start gap-2 text-sm text-gray-600">
        <input
          type="checkbox"
          checked={consentMarketing}
          onChange={(e) => setConsentMarketing(e.target.checked)}
          className="mt-1"
        />
        <span>
          Согласен получать информационные и рекламные материалы на email
        </span>
      </label>

      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Зарегистрироваться
      </button>
    </form>
  );
}
```

## Vue 3

```vue
<template>
  <form @submit.prevent="handleSubmit" class="space-y-4 max-w-md">
    <input v-model="email" type="email" placeholder="Email" required class="w-full border rounded px-3 py-2" />
    <input v-model="password" type="password" placeholder="Пароль" required class="w-full border rounded px-3 py-2" />

    <label class="flex items-start gap-2 text-sm">
      <input type="checkbox" v-model="consentPd" class="mt-1" required />
      <span>
        Я даю
        <a href="/consent" target="_blank" class="underline">согласие на обработку персональных данных</a>
        и ознакомлен с
        <a href="/privacy-policy" target="_blank" class="underline">политикой конфиденциальности</a>
      </span>
    </label>

    <label class="flex items-start gap-2 text-sm">
      <input type="checkbox" v-model="consentOffer" class="mt-1" required />
      <span>
        Я ознакомлен и согласен с условиями
        <a href="/offer" target="_blank" class="underline">публичной оферты</a>
      </span>
    </label>

    <label class="flex items-start gap-2 text-sm text-gray-600">
      <input type="checkbox" v-model="consentMarketing" class="mt-1" />
      <span>Согласен получать информационные и рекламные материалы на email</span>
    </label>

    <button type="submit" :disabled="!canSubmit" class="w-full rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
      Зарегистрироваться
    </button>
  </form>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';

const email = ref('');
const password = ref('');
const consentPd = ref(false);
const consentOffer = ref(false);
const consentMarketing = ref(false);

const canSubmit = computed(() => email.value && password.value && consentPd.value && consentOffer.value);

async function handleSubmit() {
  if (!canSubmit.value) return;
  // ⚠️ TODO: серверная сторона должна залогировать факт согласий с timestamp + IP + версия документа
}
</script>
```

## Чистый HTML + JS

```html
<form id="signup-form" class="space-y-4">
  <input type="email" name="email" placeholder="Email" required>
  <input type="password" name="password" placeholder="Пароль" required>

  <label>
    <input type="checkbox" name="consent_pd" id="consent_pd" required>
    Я даю
    <a href="/consent" target="_blank">согласие на обработку персональных данных</a>
    и ознакомлен с
    <a href="/privacy-policy" target="_blank">политикой конфиденциальности</a>
  </label>

  <label>
    <input type="checkbox" name="consent_offer" id="consent_offer" required>
    Я ознакомлен и согласен с
    <a href="/offer" target="_blank">публичной офертой</a>
  </label>

  <label>
    <input type="checkbox" name="consent_marketing">
    Согласен получать информационные и рекламные материалы
  </label>

  <button type="submit" id="signup-btn" disabled>Зарегистрироваться</button>
</form>

<script>
  const form = document.getElementById('signup-form');
  const btn = document.getElementById('signup-btn');
  const requiredChecks = ['consent_pd', 'consent_offer'];

  function updateButton() {
    const allChecked = requiredChecks.every(name => form.elements[name].checked);
    btn.disabled = !allChecked;
  }

  form.addEventListener('change', updateButton);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    // ⚠️ TODO: отправить на сервер с фиксацией согласий (timestamp + IP)
  });
</script>
```

## Серверная часть — логирование согласий (Node.js Express пример)

```javascript
// ⚠️ КРИТИЧНО: фиксируй согласия на сервере, не на клиенте
app.post('/api/auth/signup', async (req, res) => {
  const { email, password, consents } = req.body;
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const userAgent = req.headers['user-agent'];

  // Создаём пользователя
  const user = await createUser({ email, password });

  // Фиксируем каждое согласие отдельной записью
  const documentVersion = 'v1.0'; // версия документов на момент акцепта

  await db.consents.createMany({
    data: [
      {
        userId: user.id,
        type: 'PERSONAL_DATA',
        documentVersion,
        timestamp: new Date(),
        ip,
        userAgent,
      },
      {
        userId: user.id,
        type: 'OFFER',
        documentVersion,
        timestamp: new Date(),
        ip,
        userAgent,
      },
      ...(consents.marketing
        ? [{
            userId: user.id,
            type: 'MARKETING',
            documentVersion,
            timestamp: new Date(),
            ip,
            userAgent,
          }]
        : []),
    ],
  });

  res.json({ ok: true });
});
```

## Схема таблицы согласий (PostgreSQL)

```sql
CREATE TABLE consents (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  type VARCHAR(50) NOT NULL,        -- PERSONAL_DATA / OFFER / MARKETING / DATA_TRANSFER
  document_version VARCHAR(20) NOT NULL,
  given_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip INET,
  user_agent TEXT,
  revoked_at TIMESTAMPTZ,           -- момент отзыва согласия (NULL = активно)
  INDEX idx_consents_user (user_id),
  INDEX idx_consents_type_active (type, revoked_at)
);
```
