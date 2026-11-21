# Robokassa — Payment Link (Redirect to Payment Page)

The simplest way to accept a payment: the backend builds a URL or POST form,
the user clicks the button and lands on the Robokassa page.

**Submission URL:** `https://auth.robokassa.ru/Merchant/Index.aspx`

## Server-side: Building URL / Form Parameters

Create `src/lib/robokassa/payment.ts`:

```typescript
import { robokassaConfig } from './config';
import { buildPaymentSignature } from './signature';
import type { PaymentParams } from './types';

const PAYMENT_URL = 'https://auth.robokassa.ru/Merchant/Index.aspx';

/**
 * Builds the parameter object for the payment form.
 * Call this on the server (API route / server action) — Password1 must never reach the browser.
 */
export function buildPaymentFormParams(params: PaymentParams): Record<string, string> {
  const config = robokassaConfig;

  // Receipt must be minimized and URL-encoded
  let receiptEncoded: string | undefined;
  if (params.receipt) {
    receiptEncoded = encodeURIComponent(JSON.stringify(params.receipt));
  }

  const signature = buildPaymentSignature({
    login: config.login,
    outSum: params.outSum,
    invId: params.invId,
    password1: config.password1,
    algo: config.hashAlgo,
    receipt: receiptEncoded,
    token: params.token,
    shpParams: params.shpParams,
  });

  const result: Record<string, string> = {
    MerchantLogin: config.login,
    OutSum: String(params.outSum),
    InvId: String(params.invId),
    SignatureValue: signature,
  };

  if (params.description) result.Description = params.description;
  if (params.email) result.Email = params.email;
  if (params.culture) result.Culture = params.culture;
  if (params.expirationDate) result.ExpirationDate = params.expirationDate;
  if (params.incCurrLabel) result.IncCurrLabel = params.incCurrLabel;
  if (params.paymentMethods) {
    // PaymentMethods is sent as multiple fields with the same name
    result.PaymentMethods = params.paymentMethods.join(','); // stored for later use
  }
  if (params.recurring) result.Recurring = 'true';
  if (params.token) result.Token = params.token;
  if (receiptEncoded) result.Receipt = receiptEncoded;
  if (config.isTest) result.IsTest = '1';

  // Shp_* parameters
  if (params.shpParams) {
    for (const [key, value] of Object.entries(params.shpParams)) {
      result[`Shp_${key}`] = value;
    }
  }

  return result;
}

/**
 * Builds a GET URL for redirecting to the payment page.
 */
export function buildPaymentUrl(params: PaymentParams): string {
  const formParams = buildPaymentFormParams(params);

  // PaymentMethods — multiple values under the same key
  const urlParams = new URLSearchParams();
  for (const [key, value] of Object.entries(formParams)) {
    if (key === 'PaymentMethods' && params.paymentMethods) {
      for (const method of params.paymentMethods) {
        urlParams.append('PaymentMethods', method);
      }
    } else {
      urlParams.append(key, value);
    }
  }

  return `${PAYMENT_URL}?${urlParams.toString()}`;
}
```

## Next.js: API Route (App Router)

Create `src/app/api/payment/create/route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { buildPaymentFormParams } from '@/lib/robokassa/payment';

export async function POST(req: NextRequest) {
  const body = await req.json() as {
    orderId: number;
    amount: number;
    description: string;
    email?: string;
  };

  // Save the order to the DB here, get the invId
  const invId = body.orderId;

  const paymentParams = buildPaymentFormParams({
    outSum: body.amount,
    invId,
    description: body.description,
    email: body.email,
    culture: 'ru',
    shpParams: { orderId: String(body.orderId) }, // passed for order correlation
  });

  return NextResponse.json({
    paymentParams,
    paymentUrl: 'https://auth.robokassa.ru/Merchant/Index.aspx',
  });
}
```

## React/Next.js: Payment Button Component

### Option 1 — POST Form (most reliable)

```tsx
// src/components/PaymentButton.tsx
'use client';

interface PaymentButtonProps {
  paymentParams: Record<string, string>;
  paymentMethods?: string[];
}

export function PaymentButton({ paymentParams, paymentMethods }: PaymentButtonProps) {
  const PAYMENT_URL = 'https://auth.robokassa.ru/Merchant/Index.aspx';

  return (
    <form method="POST" action={PAYMENT_URL}>
      {Object.entries(paymentParams).map(([key, value]) => {
        if (key === 'PaymentMethods') return null; // handled separately
        return <input key={key} type="hidden" name={key} value={value} />;
      })}
      {/* PaymentMethods as multiple fields */}
      {paymentMethods?.map((method) => (
        <input key={method} type="hidden" name="PaymentMethods" value={method} />
      ))}
      <button type="submit" className="btn-primary">
        Pay with Robokassa
      </button>
    </form>
  );
}
```

### Option 2 — Server Action (T3 Stack / Next.js App Router)

```typescript
// src/app/actions/payment.ts
'use server';

import { redirect } from 'next/navigation';
import { buildPaymentUrl } from '@/lib/robokassa/payment';
import { db } from '@/server/db'; // Prisma

export async function createPaymentAction(formData: FormData) {
  const orderId = Number(formData.get('orderId'));
  const amount = Number(formData.get('amount'));

  // Validate the order in the DB
  const order = await db.order.findUnique({ where: { id: orderId } });
  if (!order) throw new Error('Order not found');

  const url = buildPaymentUrl({
    outSum: amount,
    invId: orderId,
    description: `Order #${orderId}`,
    shpParams: { userId: String(order.userId) },
  });

  redirect(url);
}
```

```tsx
// src/components/PayButton.tsx
import { createPaymentAction } from '@/app/actions/payment';

export function PayButton({ orderId, amount }: { orderId: number; amount: number }) {
  return (
    <form action={createPaymentAction}>
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="amount" value={amount} />
      <button type="submit">Pay {amount} ₽</button>
    </form>
  );
}
```

## Parameter Reference

| Parameter | Required | Description |
|---|---|---|
| `MerchantLogin` | ✅ | Shop login |
| `OutSum` | ✅ | Amount (decimal dot: 123.45) |
| `SignatureValue` | ✅ | Request signature |
| `InvId` | Recommended | Order number (unique, 1–9223372036854775807) |
| `Description` | — | Description (up to 100 characters) |
| `Email` | — | Buyer's email |
| `IsTest` | — | 1 = test mode |
| `Recurring` | — | true = first payment in a recurring series |
| `ExpirationDate` | — | Payment deadline (ISO 8601: YYYY-MM-DDThh:mm) |
| `IncCurrLabel` | — | Preferred payment method (BankCard, SBP) |
| `Receipt` | — | Fiscal data (URL-encoded JSON) |
| `Shp_*` | — | Custom parameters (returned in callbacks) |
