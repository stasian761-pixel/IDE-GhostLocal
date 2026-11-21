# UI-шаблоны: подтверждение оферты при оплате

## ⚠️ Критические требования

1. На странице оплаты подписки **обязательно** должно быть отдельное подтверждение оферты — это акцепт по ст. 438 ГК РФ.
2. Подтверждение должно быть **отдельным действием** от согласия на ПДн (если оно тут запрашивается). Не объединять.
3. Фиксировать на сервере: timestamp акцепта, IP, версия оферты, идентификатор пользователя, реквизиты платежа.
4. Если согласие на ПДн уже получено при регистрации — на странице оплаты повторно его не требовать. Но подтвердить оферту — обязательно.

## React / Next.js (TSX)

```tsx
// app/checkout/page.tsx
'use client';

import { useState } from 'react';

interface Plan {
  id: string;
  name: string;
  price: number;
  period: string;
}

const plans: Plan[] = [
  { id: 'basic', name: 'Базовый', price: 990, period: 'месяц' },
  { id: 'pro', name: 'Профессиональный', price: 2990, period: 'месяц' },
];

export default function CheckoutPage() {
  const [selectedPlan, setSelectedPlan] = useState(plans[0]);
  const [confirmOffer, setConfirmOffer] = useState(false);

  const canPay = confirmOffer;

  async function handlePay() {
    if (!canPay) return;

    // ⚠️ Серверная сторона должна записать акцепт оферты:
    // POST /api/checkout с body:
    // {
    //   planId: selectedPlan.id,
    //   offerAcceptance: {
    //     version: 'v1.0',
    //     timestamp: new Date().toISOString(),
    //   }
    // }
    // На сервере фиксируем: user_id, timestamp, IP, версия оферты, идентификатор платежа.
  }

  return (
    <div className="container mx-auto max-w-2xl py-12 px-4">
      <h1 className="text-2xl font-bold mb-6">Оплата подписки</h1>

      {/* Выбор тарифа */}
      <div className="space-y-3 mb-6">
        {plans.map((plan) => (
          <label
            key={plan.id}
            className={`flex items-center gap-3 p-4 border rounded cursor-pointer ${
              selectedPlan.id === plan.id ? 'border-blue-500 bg-blue-50' : ''
            }`}
          >
            <input
              type="radio"
              name="plan"
              checked={selectedPlan.id === plan.id}
              onChange={() => setSelectedPlan(plan)}
            />
            <div className="flex-1">
              <div className="font-medium">{plan.name}</div>
              <div className="text-sm text-gray-600">
                {/* ЗАМЕНИТЬ: реальные тарифы */}
                {plan.price} ₽ / {plan.period}
              </div>
            </div>
          </label>
        ))}
      </div>

      {/* Сводка */}
      <div className="border rounded p-4 mb-6 bg-gray-50">
        <div className="flex justify-between mb-1">
          <span>Тариф «{selectedPlan.name}»</span>
          <span>{selectedPlan.price} ₽</span>
        </div>
        <div className="text-sm text-gray-600">
          Автоматическое продление каждый {selectedPlan.period}. Отменить можно в личном кабинете.
        </div>
      </div>

      {/* ⚠️ Обязательное подтверждение оферты */}
      <label className="flex items-start gap-2 text-sm mb-4">
        <input
          type="checkbox"
          checked={confirmOffer}
          onChange={(e) => setConfirmOffer(e.target.checked)}
          className="mt-1"
          required
        />
        <span>
          Подтверждаю, что ознакомлен с условиями{' '}
          <a href="/offer" target="_blank" className="underline">
            публичной оферты
          </a>{' '}
          и согласен с автоматическим продлением подписки до её отмены в личном кабинете
        </span>
      </label>

      <button
        onClick={handlePay}
        disabled={!canPay}
        className="w-full rounded bg-blue-600 px-4 py-3 text-white font-medium disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Оплатить {selectedPlan.price} ₽
      </button>

      <p className="text-xs text-gray-500 mt-4">
        Нажимая «Оплатить», вы совершаете акцепт публичной оферты в соответствии со ст. 438 ГК РФ.
        Договор считается заключённым с момента поступления оплаты.
      </p>
    </div>
  );
}
```

## Серверная часть — фиксация акцепта (Node.js Express)

```javascript
app.post('/api/checkout', async (req, res) => {
  const userId = req.user.id;
  const { planId, offerAcceptance } = req.body;
  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;

  const plan = await db.plans.findById(planId);

  // ⚠️ Создаём платёж в платёжном шлюзе
  const payment = await paymentGateway.createPayment({
    amount: plan.price,
    description: `Подписка "${plan.name}"`,
    userId,
  });

  // ⚠️ Фиксируем акцепт оферты
  await db.offerAcceptances.create({
    data: {
      userId,
      planId,
      paymentId: payment.id,
      offerVersion: offerAcceptance.version,
      acceptedAt: new Date(),
      ip,
    },
  });

  res.json({ paymentUrl: payment.confirmationUrl });
});
```

## Схема таблицы акцептов оферты

```sql
CREATE TABLE offer_acceptances (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id),
  plan_id VARCHAR(50) NOT NULL,
  payment_id VARCHAR(100),           -- идентификатор платежа
  offer_version VARCHAR(20) NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL,
  ip INET,
  INDEX idx_offer_acceptance_user (user_id)
);
```

## ⚠️ Что НЕ делать

```tsx
// ❌ НЕПРАВИЛЬНО — единый чекбокс на ПДн + оферту + маркетинг
<label>
  <input type="checkbox" />
  Согласен на обработку ПДн, с условиями оферты и получение рассылок
</label>

// ✅ ПРАВИЛЬНО — отдельные чекбоксы (ПДн — при регистрации, оферта — при оплате)
```

```tsx
// ❌ НЕПРАВИЛЬНО — фраза вместо чекбокса
<button>Оплатить (нажимая, вы соглашаетесь с офертой)</button>

// ✅ ПРАВИЛЬНО — отдельный чекбокс перед кнопкой оплаты
```
