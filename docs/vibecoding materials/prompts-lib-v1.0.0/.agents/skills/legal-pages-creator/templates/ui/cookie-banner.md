# UI-шаблоны: Cookie-баннер

## ⚠️ Критические требования

1. **Скрипты аналитики и маркетинга НЕ должны загружаться** до получения согласия. Никакого `<script src="metrika.js">` в `<head>` без условия.
2. **Три равнозначные кнопки**: «Принять все», «Отклонить необязательные», «Настроить». Одинаковый размер, контраст, расположение. Кнопка отказа не может быть менее заметной.
3. **Появляется при первом визите**, не блокирует контент полноэкранно.
4. **Запоминание выбора** на 12 месяцев (localStorage или cookie).
5. **Ссылка «Настройки cookies»** в футере для повторного открытия и изменения настроек.
6. **Фиксация согласия** на сервере (для пользователей, прошедших регистрацию) или в логах сервера (для гостей).

## React / Next.js (TSX)

```tsx
// components/CookieBanner.tsx
'use client';

import { useEffect, useState } from 'react';

type ConsentState = {
  necessary: true; // всегда true
  analytics: boolean;
  marketing: boolean;
};

const STORAGE_KEY = 'cookie-consent-v1';
const VERSION = '1.0';

function loadConsent(): ConsentState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.version !== VERSION) return null;
    return data.consent;
  } catch {
    return null;
  }
}

function saveConsent(consent: ConsentState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    version: VERSION,
    consent,
    timestamp: new Date().toISOString(),
  }));
}

function applyConsent(consent: ConsentState) {
  // ⚠️ Тут происходит реальная загрузка скриптов на основании согласия
  if (consent.analytics) {
    // ЗАМЕНИТЬ: подключение Яндекс.Метрики / Google Analytics
    // например, динамически создать <script src="..."> и добавить в head
    loadAnalyticsScripts();
  }
  if (consent.marketing) {
    // ЗАМЕНИТЬ: подключение рекламных пикселей
    loadMarketingScripts();
  }
}

function loadAnalyticsScripts() {
  // Пример для Яндекс.Метрики:
  // const script = document.createElement('script');
  // script.src = 'https://mc.yandex.ru/metrika/tag.js';
  // script.async = true;
  // document.head.appendChild(script);
}

function loadMarketingScripts() {
  // Подключение пикселей здесь
}

export function CookieBanner() {
  const [showBanner, setShowBanner] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  useEffect(() => {
    const existing = loadConsent();
    if (!existing) {
      setShowBanner(true);
    } else {
      applyConsent(existing);
    }
  }, []);

  useEffect(() => {
    function openSettings() {
      const existing = loadConsent();
      if (existing) {
        setAnalytics(existing.analytics);
        setMarketing(existing.marketing);
      }
      setShowSettings(true);
      setShowBanner(true);
    }
    window.addEventListener('cookie:open-settings', openSettings);
    return () => window.removeEventListener('cookie:open-settings', openSettings);
  }, []);

  function acceptAll() {
    const consent: ConsentState = { necessary: true, analytics: true, marketing: true };
    saveConsent(consent);
    applyConsent(consent);
    setShowBanner(false);
  }

  function rejectOptional() {
    const consent: ConsentState = { necessary: true, analytics: false, marketing: false };
    saveConsent(consent);
    applyConsent(consent);
    setShowBanner(false);
  }

  function saveCustom() {
    const consent: ConsentState = { necessary: true, analytics, marketing };
    saveConsent(consent);
    applyConsent(consent);
    setShowBanner(false);
    setShowSettings(false);
  }

  if (!showBanner) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-4 md:p-6">
      <div className="mx-auto max-w-3xl rounded-lg bg-white shadow-xl border border-gray-200 p-4 md:p-6">
        {!showSettings ? (
          <>
            <h3 className="font-semibold text-base mb-2">Файлы cookie</h3>
            <p className="text-sm text-gray-700 mb-4">
              Мы используем файлы cookie для корректной работы сайта, аналитики и улучшения пользовательского опыта.
              Вы можете принять все cookie, отклонить необязательные или настроить категории.
              Подробнее в{' '}
              <a href="/privacy-policy#cookies" className="underline">
                Политике конфиденциальности
              </a>.
            </p>
            {/* Три равнозначные кнопки — одинаковый размер, цвет, контраст */}
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                onClick={acceptAll}
                className="flex-1 rounded border border-gray-900 bg-gray-900 text-white px-4 py-2 text-sm font-medium hover:opacity-90"
              >
                Принять все
              </button>
              <button
                onClick={rejectOptional}
                className="flex-1 rounded border border-gray-900 bg-white text-gray-900 px-4 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Отклонить необязательные
              </button>
              <button
                onClick={() => setShowSettings(true)}
                className="flex-1 rounded border border-gray-900 bg-white text-gray-900 px-4 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Настроить
              </button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-semibold text-base mb-3">Настройки cookies</h3>
            <div className="space-y-3 mb-4">
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked disabled className="mt-1" />
                <div>
                  <div className="font-medium">Необходимые</div>
                  <div className="text-gray-600">Нужны для работы сайта. Отключить нельзя.</div>
                </div>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={analytics}
                  onChange={(e) => setAnalytics(e.target.checked)}
                  className="mt-1"
                />
                <div>
                  <div className="font-medium">Аналитические</div>
                  <div className="text-gray-600">Помогают понять, как используется сайт (Яндекс.Метрика и т. п.).</div>
                </div>
              </label>
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={marketing}
                  onChange={(e) => setMarketing(e.target.checked)}
                  className="mt-1"
                />
                <div>
                  <div className="font-medium">Маркетинговые</div>
                  <div className="text-gray-600">Используются для таргетированной рекламы.</div>
                </div>
              </label>
            </div>
            <div className="flex gap-2">
              <button
                onClick={saveCustom}
                className="flex-1 rounded border border-gray-900 bg-gray-900 text-white px-4 py-2 text-sm font-medium"
              >
                Сохранить
              </button>
              <button
                onClick={() => setShowSettings(false)}
                className="flex-1 rounded border border-gray-900 bg-white text-gray-900 px-4 py-2 text-sm font-medium"
              >
                Назад
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
```

Подключить в корневом layout:

```tsx
// app/layout.tsx
import { CookieBanner } from '@/components/CookieBanner';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        {children}
        <CookieBanner />
      </body>
    </html>
  );
}
```

## Vue 3

```vue
<!-- components/CookieBanner.vue -->
<template>
  <div v-if="showBanner" class="fixed bottom-0 left-0 right-0 z-50 p-4">
    <div class="mx-auto max-w-3xl rounded-lg bg-white shadow-xl border p-4">
      <template v-if="!showSettings">
        <h3 class="font-semibold mb-2">Файлы cookie</h3>
        <p class="text-sm text-gray-700 mb-4">
          Мы используем файлы cookie для работы сайта, аналитики и улучшения опыта.
          Подробнее в <RouterLink to="/privacy-policy#cookies" class="underline">Политике конфиденциальности</RouterLink>.
        </p>
        <div class="flex flex-col sm:flex-row gap-2">
          <button @click="acceptAll" class="flex-1 rounded bg-gray-900 text-white px-4 py-2 text-sm">Принять все</button>
          <button @click="rejectOptional" class="flex-1 rounded border border-gray-900 px-4 py-2 text-sm">Отклонить необязательные</button>
          <button @click="showSettings = true" class="flex-1 rounded border border-gray-900 px-4 py-2 text-sm">Настроить</button>
        </div>
      </template>
      <template v-else>
        <!-- аналогично React-варианту -->
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
// аналогичная логика loadConsent / saveConsent / applyConsent / event listeners
</script>
```

## Чистый HTML + JS (минимальный вариант)

```html
<div id="cookie-banner" style="display: none;" class="cookie-banner">
  <div class="cookie-content">
    <p>Мы используем cookies. <a href="/privacy-policy#cookies">Подробнее</a>.</p>
    <div class="cookie-actions">
      <button id="cookie-accept-all">Принять все</button>
      <button id="cookie-reject">Отклонить необязательные</button>
      <button id="cookie-settings">Настроить</button>
    </div>
  </div>
</div>

<script>
(function() {
  const STORAGE_KEY = 'cookie-consent-v1';
  const banner = document.getElementById('cookie-banner');

  function getConsent() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function setConsent(consent) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      ...consent,
      timestamp: new Date().toISOString(),
    }));
    applyConsent(consent);
    banner.style.display = 'none';
  }

  function applyConsent(consent) {
    if (consent.analytics) {
      // ЗАМЕНИТЬ: подключить Яндекс.Метрику / GA здесь
    }
    if (consent.marketing) {
      // ЗАМЕНИТЬ: подключить рекламные пиксели
    }
  }

  const existing = getConsent();
  if (!existing) {
    banner.style.display = 'block';
  } else {
    applyConsent(existing);
  }

  document.getElementById('cookie-accept-all').onclick = () => {
    setConsent({ necessary: true, analytics: true, marketing: true });
  };
  document.getElementById('cookie-reject').onclick = () => {
    setConsent({ necessary: true, analytics: false, marketing: false });
  };
})();
</script>
```

## ⚠️ Важно: НЕ делать так

```tsx
// ❌ НЕПРАВИЛЬНО — скрипты загружаются без согласия
export default function RootLayout({ children }) {
  return (
    <html>
      <head>
        <Script src="https://mc.yandex.ru/metrika/tag.js" /> {/* ❌ */}
      </head>
      <body>{children}<CookieBanner /></body>
    </html>
  );
}

// ✅ ПРАВИЛЬНО — скрипты подключаются только после согласия
// Подключение делается внутри applyConsent в CookieBanner
```
