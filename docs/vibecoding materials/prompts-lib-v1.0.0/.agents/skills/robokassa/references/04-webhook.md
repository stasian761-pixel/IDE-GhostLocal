# Robokassa — Webhook Handling (ResultURL / SuccessURL / FailURL)

ResultURL is the primary mechanism for confirming a payment. Robokassa sends a
POST request to this URL after every successful payment. Your handler must verify
the signature and respond with `OK{InvId}` (e.g. `OK5`).

**SuccessURL / FailURL** are pages for redirecting the user.
They are NOT a replacement for ResultURL! Never update the order status based
solely on a redirect.

## Dashboard Setup

In **Technical Settings** of your shop, configure:
- `ResultURL` — your handler URL (must be reachable from the internet)
- `SuccessURL` — "Payment successful" page
- `FailURL` — "Payment failed" page

Robokassa IP addresses to whitelist (if you filter incoming requests):
```
185.59.216.65
185.59.217.65
```

## Next.js App Router: ResultURL Handler

```typescript
// src/app/api/robokassa/result/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { buildResultSignature } from '@/lib/robokassa/signature';
import { robokassaConfig } from '@/lib/robokassa/config';
import { db } from '@/server/db'; // Prisma

export async function POST(req: NextRequest) {
  const formData = await req.formData();

  const outSum = formData.get('OutSum') as string;
  const invId = formData.get('InvId') as string;
  const signatureReceived = (formData.get('SignatureValue') as string)?.toUpperCase();

  if (!outSum || !invId || !signatureReceived) {
    return new NextResponse('Bad Request', { status: 400 });
  }

  // Collect Shp_* parameters from the request
  const shpParams: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith('Shp_')) {
      shpParams[key.slice(4)] = value as string; // strip the "Shp_" prefix
    }
  }

  // Compute the expected signature (Password2)
  const config = robokassaConfig;
  const signatureExpected = buildResultSignature({
    outSum,
    invId,
    password2: config.password2,
    algo: config.hashAlgo,
    shpParams: Object.keys(shpParams).length > 0 ? shpParams : undefined,
  });

  if (signatureReceived !== signatureExpected) {
    console.error('Robokassa: invalid signature', { signatureReceived, signatureExpected });
    return new NextResponse('bad sign', { status: 400 });
  }

  // Signature is valid — update the order status
  const orderId = Number(invId);
  try {
    await db.order.update({
      where: { id: orderId },
      data: {
        status: 'paid',
        paidAt: new Date(),
        paidAmount: parseFloat(outSum),
      },
    });
  } catch (err) {
    console.error('Robokassa: DB update error', err);
    return new NextResponse('db error', { status: 500 });
  }

  // Required response: "OK" + order number
  return new NextResponse(`OK${invId}`, {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  });
}
```

## Next.js App Router: SuccessURL

```typescript
// src/app/api/robokassa/success/route.ts
import { NextRequest } from 'next/server';
import { computeHash } from '@/lib/robokassa/signature';
import { robokassaConfig } from '@/lib/robokassa/config';
import { redirect } from 'next/navigation';

// Robokassa redirects the user to SuccessURL with GET parameters
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const outSum = searchParams.get('OutSum') ?? '';
  const invId = searchParams.get('InvId') ?? '';
  const signatureReceived = searchParams.get('SignatureValue')?.toUpperCase() ?? '';

  // Verify signature (Password1 is used for SuccessURL)
  const config = robokassaConfig;
  const signatureExpected = computeHash(
    `${outSum}:${invId}:${config.password1}`,
    config.hashAlgo
  );

  if (signatureReceived !== signatureExpected) {
    redirect('/payment/fail');
  }

  redirect(`/orders/${invId}?status=paid`);
}
```

## Next.js App Router: FailURL

```typescript
// src/app/api/robokassa/fail/route.ts
import { NextRequest } from 'next/server';
import { redirect } from 'next/navigation';

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const invId = searchParams.get('InvId') ?? '';
  redirect(`/orders/${invId}?status=failed`);
}
```

## Pages Router (if used)

```typescript
// src/pages/api/robokassa/result.ts
import type { NextApiRequest, NextApiResponse } from 'next';
import { buildResultSignature } from '@/lib/robokassa/signature';
import { robokassaConfig } from '@/lib/robokassa/config';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();

  const { OutSum, InvId, SignatureValue, ...rest } = req.body;

  const shpParams: Record<string, string> = {};
  for (const [key, value] of Object.entries(rest)) {
    if (key.startsWith('Shp_')) shpParams[key.slice(4)] = value as string;
  }

  const config = robokassaConfig;
  const expected = buildResultSignature({
    outSum: OutSum,
    invId: InvId,
    password2: config.password2,
    algo: config.hashAlgo,
    shpParams: Object.keys(shpParams).length > 0 ? shpParams : undefined,
  });

  if (SignatureValue?.toUpperCase() !== expected) {
    return res.status(400).send('bad sign');
  }

  // Update order in DB...

  res.status(200).send(`OK${InvId}`);
}
```

## Prisma: Order Schema

```prisma
// prisma/schema.prisma
model Order {
  id          Int       @id @default(autoincrement())
  userId      String
  amount      Float
  description String
  status      String    @default("pending") // pending | paid | failed
  paidAt      DateTime?
  paidAmount  Float?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt
}
```

## Parameters Received at ResultURL

| Parameter | Description |
|---|---|
| `OutSum` | Payment amount |
| `InvId` | Order number |
| `Fee` | Robokassa processing fee |
| `EMail` | Buyer's email |
| `SignatureValue` | Signature (verify using Password2) |
| `PaymentMethod` | Payment method used (BankCard, SBP, etc.) |
| `IncCurrLabel` | Currency / payment method label |
| `Shp_*` | Your custom parameters |

## ResultURL Signature Verification Formula

```
Without Shp_*:  OutSum:InvId:Password2
With Shp_*:     OutSum:InvId:Password2:Shp_key1=value1:Shp_key2=value2
```

## Checklist

- [ ] ResultURL is reachable from the internet (not localhost)
- [ ] Handler returns `OK{InvId}` on success
- [ ] Signature is verified using **Password2** (not Password1)
- [ ] Shp_* parameters are included in the signature check (alphabetically sorted)
- [ ] Robokassa IPs are whitelisted if you filter requests: `185.59.216.65`, `185.59.217.65`
- [ ] Order status is only updated after signature verification
