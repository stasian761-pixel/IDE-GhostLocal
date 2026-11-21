# Robokassa — Recurring Payments (Subscriptions)

Recurring payments let you charge a user's card without their involvement —
for example, monthly subscription billing.

**Important:** this feature is only available after prior approval from Robokassa.
Enable it through your account manager or the dashboard.

## How It Works

1. **Parent payment** — a regular payment with the `Recurring=true` parameter.
   The user pays with a card → Robokassa stores the card details.

2. **Child payments** — your backend sends a POST request to a special URL
   with `PreviousInvoiceID` (the InvId of the parent payment). The user is not involved.

## Step 1: Parent Payment

Add `Recurring = true` to a regular payment request:

```typescript
// Uses buildPaymentFormParams from src/lib/robokassa/payment.ts
import { buildPaymentFormParams } from '@/lib/robokassa/payment';

const params = buildPaymentFormParams({
  outSum: 990,
  invId: 100,           // save this InvId — you'll need it for child payments
  description: 'Subscription — first payment',
  recurring: true,      // ← key parameter
  shpParams: { planId: 'monthly' },
});
```

**What happens:** after a successful payment Robokassa notifies ResultURL.
Save the parent InvId in your DB — it's needed to initiate child charges.

## Step 2: Child Payment (charge without user involvement)

```typescript
// src/lib/robokassa/recurring.ts
import { robokassaConfig } from './config';
import { buildPaymentSignature } from './signature';

const RECURRING_URL = 'https://auth.robokassa.ru/Merchant/Recurring';

interface RecurringPaymentParams {
  invId: number;             // NEW unique InvId for this charge
  previousInvId: number;     // InvId of the parent (or previous) payment
  outSum: number;
  description?: string;
  shpParams?: Record<string, string>;
}

/**
 * Initiates a child recurring payment.
 * Call from the server on a schedule (e.g. monthly cron job).
 * A response of "OK+InvId" means the operation was created,
 * but does NOT guarantee a successful charge.
 * Verify each charge via ResultURL webhook.
 */
export async function chargeRecurring(params: RecurringPaymentParams): Promise<string> {
  const config = robokassaConfig;

  // Signature: same as regular, but without Recurring / IncCurrLabel / ExpirationDate modifiers
  const signature = buildPaymentSignature({
    login: config.login,
    outSum: params.outSum,
    invId: params.invId,
    password1: config.password1,
    algo: config.hashAlgo,
    shpParams: params.shpParams,
  });

  const body = new URLSearchParams({
    MerchantLogin: config.login,
    InvoiceID: String(params.invId),
    PreviousInvoiceID: String(params.previousInvId),
    OutSum: String(params.outSum),
    SignatureValue: signature,
  });

  if (params.description) body.set('Description', params.description);

  // Shp_* parameters
  if (params.shpParams) {
    for (const [key, value] of Object.entries(params.shpParams)) {
      body.set(`Shp_${key}`, value);
    }
  }

  const response = await fetch(RECURRING_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const text = await response.text();
  // Expected response: "OK+InvId" (e.g. "OK156")
  if (!text.startsWith('OK')) {
    throw new Error(`Robokassa recurring error: ${text}`);
  }
  return text;
}
```

## Prisma: Subscription Schema

```prisma
// prisma/schema.prisma
model Subscription {
  id              Int       @id @default(autoincrement())
  userId          String
  status          String    @default("active")  // active | cancelled | past_due
  planId          String
  amount          Float
  // InvId of the first successful payment — needed for recurring charges
  parentInvId     Int?
  nextBillingDate DateTime
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
}

model Payment {
  id             Int       @id @default(autoincrement())
  subscriptionId Int?
  invId          Int       @unique
  amount         Float
  status         String    @default("pending") // pending | paid | failed
  isRecurring    Boolean   @default(false)
  createdAt      DateTime  @default(now())
  paidAt         DateTime?
}
```

## API Route: Create Subscription (First Payment)

```typescript
// src/app/api/subscription/create/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { buildPaymentFormParams } from '@/lib/robokassa/payment';
import { db } from '@/server/db';

export async function POST(req: NextRequest) {
  const { userId, planId, amount } = await req.json();

  const payment = await db.payment.create({
    data: { amount, status: 'pending', isRecurring: true },
  });

  const formParams = buildPaymentFormParams({
    outSum: amount,
    invId: payment.id,
    description: `${planId} subscription`,
    recurring: true,
    shpParams: {
      userId,
      planId,
      isFirst: 'true',
    },
  });

  return NextResponse.json({
    paymentUrl: 'https://auth.robokassa.ru/Merchant/Index.aspx',
    params: formParams,
  });
}
```

## API Route: Trigger a Child Charge

```typescript
// src/app/api/subscription/charge/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { chargeRecurring } from '@/lib/robokassa/recurring';
import { db } from '@/server/db';

export async function POST(req: NextRequest) {
  const { subscriptionId } = await req.json();

  const subscription = await db.subscription.findUnique({
    where: { id: subscriptionId },
  });

  if (!subscription?.parentInvId) {
    return NextResponse.json({ error: 'No parent invoice' }, { status: 400 });
  }

  const payment = await db.payment.create({
    data: {
      subscriptionId,
      amount: subscription.amount,
      status: 'pending',
      isRecurring: true,
    },
  });

  try {
    const result = await chargeRecurring({
      invId: payment.id,
      previousInvId: subscription.parentInvId,
      outSum: subscription.amount,
      description: `Subscription charge #${subscriptionId}`,
    });

    return NextResponse.json({ result });
  } catch (err) {
    await db.payment.update({
      where: { id: payment.id },
      data: { status: 'failed' },
    });
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
```

## Handling ResultURL for Recurring Payments

Use the same ResultURL handler (see `04-webhook.md`), but add extra logic:

```typescript
// In the ResultURL handler, after signature verification:
const shpIsFirst = formData.get('Shp_isFirst');
const orderId = Number(invId);

if (shpIsFirst === 'true') {
  // First payment — store parentInvId for future charges
  await db.subscription.update({
    where: { /* ... */ },
    data: { parentInvId: orderId, status: 'active' },
  });
}

await db.payment.update({
  where: { invId: orderId },
  data: { status: 'paid', paidAt: new Date() },
});
```

## Child Payment Parameters

| Parameter | Required | Description |
|---|---|---|
| `MerchantLogin` | ✅ | Shop login |
| `InvoiceID` | ✅ | New unique charge number |
| `PreviousInvoiceID` | ✅ | InvId of the parent payment |
| `OutSum` | ✅ | Charge amount |
| `SignatureValue` | ✅ | Signature (PreviousInvoiceID is NOT in the formula!) |
| `Description` | — | Description |
| `Shp_*` | — | Custom parameters |

**Must NOT be included** in child payments: `IncCurrLabel`, `ExpirationDate`, `Recurring`.

`PreviousInvoiceID` is **not included** in the SignatureValue formula.
