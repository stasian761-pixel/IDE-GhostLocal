# UI-шаблоны: управление согласиями в личном кабинете

## ⚠️ Критические требования

1. По ст. 9 152-ФЗ **отзыв согласия должен быть таким же лёгким, как и его дача**. Не должно быть скрытой формы, длинных писем в поддержку или подтверждений через PDF.
2. Пользователь должен видеть **все свои текущие согласия** в одном месте.
3. Отзыв согласия на ПДн = прекращение оказания услуги в течение 30 дней (закон).
4. Отзыв согласия на маркетинг = немедленное прекращение рассылок.
5. Должна быть возможность **удалить аккаунт** (право субъекта по ст. 17 152-ФЗ).

## React / Next.js (TSX)

```tsx
// app/settings/consents/page.tsx
'use client';

import { useState, useEffect } from 'react';

interface Consent {
  type: 'PERSONAL_DATA' | 'OFFER' | 'MARKETING';
  documentVersion: string;
  givenAt: string;
  revokedAt: string | null;
}

export default function ConsentsSettingsPage() {
  const [consents, setConsents] = useState<Consent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/user/consents')
      .then((r) => r.json())
      .then((data) => {
        setConsents(data.consents);
        setLoading(false);
      });
  }, []);

  async function revokeMarketing() {
    if (!confirm('Отписаться от рекламных рассылок?')) return;
    await fetch('/api/user/consents/marketing', { method: 'DELETE' });
    setConsents((prev) =>
      prev.map((c) =>
        c.type === 'MARKETING' && !c.revokedAt
          ? { ...c, revokedAt: new Date().toISOString() }
          : c
      )
    );
  }

  async function revokePd() {
    if (!confirm('Отзыв согласия на обработку персональных данных приведёт к удалению вашего аккаунта в течение 30 дней. Продолжить?')) return;
    await fetch('/api/user/consents/pd', { method: 'DELETE' });
    // Перенаправить на страницу о деактивации аккаунта
  }

  async function deleteAccount() {
    const confirmation = prompt('Введите DELETE для подтверждения удаления аккаунта');
    if (confirmation !== 'DELETE') return;
    await fetch('/api/user/account', { method: 'DELETE' });
    // Выход и редирект
    window.location.href = '/';
  }

  if (loading) return <div>Загрузка...</div>;

  const pdConsent = consents.find((c) => c.type === 'PERSONAL_DATA' && !c.revokedAt);
  const offerConsent = consents.find((c) => c.type === 'OFFER' && !c.revokedAt);
  const marketingConsent = consents.find((c) => c.type === 'MARKETING' && !c.revokedAt);

  return (
    <div className="container mx-auto max-w-2xl py-12 px-4">
      <h1 className="text-2xl font-bold mb-2">Соглашения и согласия</h1>
      <p className="text-gray-600 mb-8">
        Управление согласиями, которые вы дали при использовании сервиса.
      </p>

      {/* Согласие на ПДн */}
      <section className="border rounded p-4 mb-4">
        <div className="flex justify-between items-start mb-2">
          <div>
            <h2 className="font-medium">Обработка персональных данных</h2>
            <p className="text-sm text-gray-600">
              Версия документа: {pdConsent?.documentVersion}<br />
              Дата согласия: {pdConsent && new Date(pdConsent.givenAt).toLocaleDateString('ru-RU')}
            </p>
          </div>
          <a href="/consent" className="text-sm underline" target="_blank">
            Текст согласия
          </a>
        </div>
        <button
          onClick={revokePd}
          className="text-sm text-red-600 hover:underline mt-2"
        >
          Отозвать согласие (повлечёт удаление аккаунта)
        </button>
      </section>

      {/* Акцепт оферты */}
      <section className="border rounded p-4 mb-4">
        <div className="flex justify-between items-start mb-2">
          <div>
            <h2 className="font-medium">Публичная оферта</h2>
            <p className="text-sm text-gray-600">
              Версия документа: {offerConsent?.documentVersion}<br />
              Дата акцепта: {offerConsent && new Date(offerConsent.givenAt).toLocaleDateString('ru-RU')}
            </p>
          </div>
          <a href="/offer" className="text-sm underline" target="_blank">
            Текст оферты
          </a>
        </div>
        <p className="text-sm text-gray-500 mt-2">
          Для отказа от Договора используйте раздел «Подписка».
        </p>
      </section>

      {/* Маркетинговые рассылки */}
      <section className="border rounded p-4 mb-4">
        <div className="flex justify-between items-start mb-2">
          <div>
            <h2 className="font-medium">Маркетинговые рассылки</h2>
            <p className="text-sm text-gray-600">
              {marketingConsent
                ? `Получаете рекламные материалы. Дата согласия: ${new Date(marketingConsent.givenAt).toLocaleDateString('ru-RU')}`
                : 'Не получаете рекламные материалы'}
            </p>
          </div>
        </div>
        {marketingConsent ? (
          <button onClick={revokeMarketing} className="text-sm text-red-600 hover:underline">
            Отписаться
          </button>
        ) : (
          <button
            onClick={async () => {
              await fetch('/api/user/consents/marketing', { method: 'POST' });
              // обновить состояние
            }}
            className="text-sm text-blue-600 hover:underline"
          >
            Подписаться
          </button>
        )}
      </section>

      {/* Cookie-настройки */}
      <section className="border rounded p-4 mb-4">
        <h2 className="font-medium mb-2">Файлы cookie</h2>
        <p className="text-sm text-gray-600 mb-2">
          Управление аналитическими и маркетинговыми cookies на сайте.
        </p>
        <button
          onClick={() => window.dispatchEvent(new CustomEvent('cookie:open-settings'))}
          className="text-sm text-blue-600 hover:underline"
        >
          Открыть настройки cookies
        </button>
      </section>

      {/* Удаление аккаунта */}
      <section className="border border-red-300 rounded p-4 bg-red-50">
        <h2 className="font-medium text-red-900 mb-2">Удаление аккаунта</h2>
        <p className="text-sm text-red-800 mb-3">
          Удаление аккаунта повлечёт прекращение оказания услуг и удаление всех ваших персональных данных в течение 30 дней,
          за исключением данных, которые Оператор обязан хранить по закону (платёжные документы — 5 лет).
        </p>
        <button
          onClick={deleteAccount}
          className="text-sm rounded bg-red-600 text-white px-3 py-2 hover:bg-red-700"
        >
          Удалить аккаунт
        </button>
      </section>
    </div>
  );
}
```

## Серверная часть — отзыв согласия

```javascript
// DELETE /api/user/consents/marketing
app.delete('/api/user/consents/marketing', authMiddleware, async (req, res) => {
  await db.consents.updateMany({
    where: { userId: req.user.id, type: 'MARKETING', revokedAt: null },
    data: { revokedAt: new Date() },
  });
  res.json({ ok: true });
});

// DELETE /api/user/consents/pd
app.delete('/api/user/consents/pd', authMiddleware, async (req, res) => {
  // Запускаем процесс деактивации аккаунта
  await db.users.update({
    where: { id: req.user.id },
    data: {
      pdConsentRevokedAt: new Date(),
      scheduledDeletionAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  res.json({ ok: true, message: 'Аккаунт будет удалён в течение 30 дней' });
});

// DELETE /api/user/account
app.delete('/api/user/account', authMiddleware, async (req, res) => {
  // Удаление аккаунта пользователя
  await deleteUserAccount(req.user.id);
  res.json({ ok: true });
});
```

## Расположение в навигации

Доступ к этой странице должен быть через:

- Меню пользователя (выпадающий список из аватара): «Соглашения и согласия» или «Конфиденциальность».
- Внутри страницы «Настройки» — отдельный таб или раздел.
- Ссылка из футера: «Управление согласиями» (для авторизованных пользователей).

URL: `/settings/consents` или `/account/privacy`.
