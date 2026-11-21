# Robokassa — Saved Card Payment (Card on File / CoF)

Allows charging a card the user has already used. Unlike recurring payments,
the buyer still needs to enter their CVV.

**Card token** — this is the `OpKey` of an operation where the card was previously used
(not necessarily a successful one). OpKey is delivered in ResultUrl2 as a JWS notification.

## How to Get OpKey

OpKey comes in the ResultUrl2 notification (an additional webhook). To receive it:

1. When building the payment request, pass `ResultUrl2` with your handler URL
2. Include `ResultUrl2` in the signature (`SignatureValue`)
3. Handle the JWS notification and extract `opKey`

## Step 1: First Payment with ResultUrl2 (to Get OpKey)

```typescript
// src/lib/robokassa/payment.ts
import { robokassaConfig } from './config';
import { buildPaymentSignature } from './signature';

export function buildPaymentWithResultUrl2(params: {
  outSum: number;
  invId: number;
  description?: string;
  resultUrl2: string;     // URL for receiving OpKey
  shpParams?: Record<string, string>;
}): Record<string, string> {
  const config = robokassaConfig;

  const signature = buildPaymentSignature({
    login: config.login,
    outSum: params.outSum,
    invId: params.invId,
    password1: config.password1,
    algo: config.hashAlgo,
    resultUrl2: params.resultUrl2,  // included in the signature
    shpParams: params.shpParams,
  });

  const result: Record<string, string> = {
    MerchantLogin: config.login,
    OutSum: String(params.outSum),
    InvId: String(params.invId),
    SignatureValue: signature,
    ResultUrl2: params.resultUrl2,
  };

  if (params.description) result.Description = params.description;
  if (config.isTest) result.IsTest = '1';

  return result;
}
```

## Step 2: ResultUrl2 Handler (Extracting OpKey)

ResultUrl2 delivers a JWS notification (JWT signed with RSA).

```typescript
// src/app/api/robokassa/result2/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/server/db';

interface ResultUrl2Payload {
  header: { type: string; version: string; timestamp: string };
  data: {
    shop: string;
    opKey: string;   // ← this is the card token
    invId: string;
    paymentMethod: string;
    incSum: string;
    state: string;
  };
}

export async function POST(req: NextRequest) {
  const body = await req.text();

  // JWS token — three dot-separated parts, payload in base64
  const parts = body.split('.');
  if (parts.length !== 3) {
    return new NextResponse('Invalid JWS', { status: 400 });
  }

  // Decode payload (base64url → JSON)
  const payloadJson = Buffer.from(parts[1]!, 'base64url').toString('utf8');
  const payload = JSON.parse(payloadJson) as ResultUrl2Payload;

  if (payload.data.state !== 'OK') {
    return new NextResponse('OK', { status: 200 });
  }

  const opKey = payload.data.opKey;
  const invId = Number(payload.data.invId);

  // Save OpKey to the DB (link it to the user via InvId)
  try {
    const order = await db.order.findUnique({ where: { id: invId } });
    if (order) {
      await db.savedCard.upsert({
        where: { userId: order.userId },
        update: { opKey, updatedAt: new Date() },
        create: { userId: order.userId, opKey },
      });
    }
  } catch (err) {
    console.error('Failed to save OpKey:', err);
  }

  return new NextResponse('OK', { status: 200 });
}
```

## Step 3: Charging a Saved Card

```typescript
// src/lib/robokassa/cof-payment.ts
import { robokassaConfig } from './config';
import { buildPaymentSignature } from './signature';
import type { PaymentParams } from './types';

const COF_URL = 'https://auth.robokassa.ru/Merchant/Payment/CoFPayment';

/**
 * Builds the URL for a saved card payment.
 * Signature formula: MerchantLogin:OutSum:InvId:Receipt:ResultUrl2:Token:Password1
 *
 * The user still needs to enter CVV — Robokassa will show the CVV form.
 */
export function buildCofPaymentUrl(params: PaymentParams & { token: string }): string {
  const config = robokassaConfig;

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
    token: params.token,      // Token is included in the signature
    shpParams: params.shpParams,
  });

  const urlParams = new URLSearchParams({
    MerchantLogin: config.login,
    OutSum: String(params.outSum),
    InvId: String(params.invId),
    Token: params.token,
    SignatureValue: signature,
  });

  if (params.description) urlParams.set('Description', params.description);
  if (receiptEncoded) urlParams.set('Receipt', receiptEncoded);
  if (config.isTest) urlParams.set('IsTest', '1');

  return `${COF_URL}?${urlParams.toString()}`;
}
```

## API Route: Initiate CoF Payment

```typescript
// src/app/api/payment/cof/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { buildCofPaymentUrl } from '@/lib/robokassa/cof-payment';
import { db } from '@/server/db';

export async function POST(req: NextRequest) {
  const { userId, orderId, amount, description } = await req.json();

  const savedCard = await db.savedCard.findUnique({ where: { userId } });
  if (!savedCard) {
    return NextResponse.json({ error: 'No saved card found' }, { status: 404 });
  }

  const paymentUrl = buildCofPaymentUrl({
    outSum: amount,
    invId: orderId,
    description,
    token: savedCard.opKey,
    shpParams: { userId, orderId: String(orderId) },
  });

  return NextResponse.json({ paymentUrl });
}
```

## Prisma: Saved Card Schema

```prisma
// prisma/schema.prisma
model SavedCard {
  id        Int      @id @default(autoincrement())
  userId    String   @unique
  opKey     String   // OpKey from ResultUrl2
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
```

## CoF Signature Formula

```
MerchantLogin:OutSum:InvId:Receipt:ResultUrl2:Token:Password1
```

If `Receipt` or `ResultUrl2` are not provided — leave empty slots:
```
MerchantLogin:OutSum:InvId:::Token:Password1
```

## React Component: "Pay with Saved Card" Button

```tsx
// src/components/SavedCardButton.tsx
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

interface SavedCardButtonProps {
  orderId: number;
  amount: number;
  description: string;
  hasSavedCard: boolean;
}

export function SavedCardButton({ orderId, amount, description, hasSavedCard }: SavedCardButtonProps) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  if (!hasSavedCard) return null;

  const handlePay = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payment/cof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, amount, description }),
      });
      const { paymentUrl } = await res.json();
      router.push(paymentUrl);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button onClick={handlePay} disabled={loading}>
      {loading ? '...' : `Pay with saved card — ${amount} ₽`}
    </button>
  );
}
```

## Notes

- OpKey comes from **ResultUrl2**, not from the regular ResultURL
- The user still enters CVV — fully silent charging is done via recurring payments (`05-recurring.md`)
- One user can have multiple OpKeys (multiple saved cards)
- OpKeys from test mode do not work in production and vice versa
