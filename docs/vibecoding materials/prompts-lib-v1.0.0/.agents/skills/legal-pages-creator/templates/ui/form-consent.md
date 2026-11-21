# UI-шаблоны: согласие под формами сбора данных

Применимо к формам: обратная связь, заявка, демо-запрос, подписка на новости, чат-виджет, квиз, любая форма с email/телефоном/ФИО.

## ⚠️ Критические требования

1. **Чекбокс согласия на ПДн обязателен** под каждой формой сбора данных.
2. **Пустой по умолчанию.** Предустановленная галочка делает согласие недействительным.
3. **Кнопка отправки заблокирована**, пока чекбокс не отмечен.
4. **Две ссылки** рядом с чекбоксом: на Согласие и на Политику конфиденциальности.
5. **Логирование** на сервере: timestamp + IP + версия документа.

## React / Next.js (TSX)

```tsx
// components/ContactForm.tsx
'use client';

import { useState } from 'react';

export function ContactForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);

  const canSubmit = name && email && message && consent;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;

    // ⚠️ TODO: на сервере зафиксировать согласие (timestamp + IP + версия документа)
    await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        email,
        message,
        consent: { version: 'v1.0', timestamp: new Date().toISOString() },
      }),
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 max-w-md">
      <input
        type="text"
        placeholder="Ваше имя"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
        className="w-full border rounded px-3 py-2"
      />
      <input
        type="email"
        placeholder="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
        className="w-full border rounded px-3 py-2"
      />
      <textarea
        placeholder="Сообщение"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        required
        rows={4}
        className="w-full border rounded px-3 py-2"
      />

      {/* ⚠️ Обязательный чекбокс согласия */}
      <label className="flex items-start gap-2 text-xs text-gray-600">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5"
          required
        />
        <span>
          Отправляя форму, я даю{' '}
          <a href="/consent" target="_blank" className="underline">
            согласие на обработку персональных данных
          </a>{' '}
          и ознакомлен с{' '}
          <a href="/privacy-policy" target="_blank" className="underline">
            политикой конфиденциальности
          </a>
        </span>
      </label>

      <button
        type="submit"
        disabled={!canSubmit}
        className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
      >
        Отправить
      </button>
    </form>
  );
}
```

## Vue 3

```vue
<template>
  <form @submit.prevent="submit" class="space-y-3 max-w-md">
    <input v-model="form.name" type="text" placeholder="Ваше имя" required class="w-full border rounded px-3 py-2" />
    <input v-model="form.email" type="email" placeholder="Email" required class="w-full border rounded px-3 py-2" />
    <textarea v-model="form.message" placeholder="Сообщение" required rows="4" class="w-full border rounded px-3 py-2"></textarea>

    <label class="flex items-start gap-2 text-xs text-gray-600">
      <input type="checkbox" v-model="form.consent" class="mt-0.5" required />
      <span>
        Отправляя форму, я даю
        <a href="/consent" target="_blank" class="underline">согласие на обработку персональных данных</a>
        и ознакомлен с
        <a href="/privacy-policy" target="_blank" class="underline">политикой конфиденциальности</a>
      </span>
    </label>

    <button type="submit" :disabled="!canSubmit" class="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
      Отправить
    </button>
  </form>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';

const form = ref({ name: '', email: '', message: '', consent: false });
const canSubmit = computed(() => form.value.name && form.value.email && form.value.message && form.value.consent);

async function submit() {
  if (!canSubmit.value) return;
  // ⚠️ TODO: на сервере фиксировать согласие (timestamp + IP)
}
</script>
```

## Чистый HTML

```html
<form id="contact-form" class="space-y-3">
  <input type="text" name="name" placeholder="Ваше имя" required>
  <input type="email" name="email" placeholder="Email" required>
  <textarea name="message" placeholder="Сообщение" required></textarea>

  <label class="consent-label">
    <input type="checkbox" name="consent" required>
    Отправляя форму, я даю
    <a href="/consent" target="_blank">согласие на обработку персональных данных</a>
    и ознакомлен с
    <a href="/privacy-policy" target="_blank">политикой конфиденциальности</a>
  </label>

  <button type="submit" disabled id="contact-submit">Отправить</button>
</form>

<script>
  const form = document.getElementById('contact-form');
  const btn = document.getElementById('contact-submit');
  function update() {
    const consent = form.elements['consent'].checked;
    const name = form.elements['name'].value;
    const email = form.elements['email'].value;
    const message = form.elements['message'].value;
    btn.disabled = !(consent && name && email && message);
  }
  form.addEventListener('input', update);
  form.addEventListener('change', update);
</script>
```

## Форма подписки на новости

⚠️ Важно: подписка на email-рассылку требует **отдельного** согласия на маркетинг (помимо согласия на ПДн).

```tsx
export function NewsletterForm() {
  const [email, setEmail] = useState('');
  const [consentPd, setConsentPd] = useState(false);
  const [consentMarketing, setConsentMarketing] = useState(false);

  const canSubmit = email && consentPd && consentMarketing;

  return (
    <form className="space-y-2">
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        required
      />

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          checked={consentPd}
          onChange={(e) => setConsentPd(e.target.checked)}
        />
        <span>
          Даю <a href="/consent" target="_blank" className="underline">согласие на обработку ПДн</a>
        </span>
      </label>

      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          checked={consentMarketing}
          onChange={(e) => setConsentMarketing(e.target.checked)}
        />
        <span>
          Согласен получать информационные и рекламные материалы на email
        </span>
      </label>

      <button type="submit" disabled={!canSubmit}>Подписаться</button>
    </form>
  );
}
```
