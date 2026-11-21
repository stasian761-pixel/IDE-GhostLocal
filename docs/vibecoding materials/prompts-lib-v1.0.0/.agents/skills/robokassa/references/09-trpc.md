# Robokassa — tRPC Integration (T3 Stack / Next.js + tRPC)

## Architecture: What Goes Through tRPC, What Doesn't

tRPC is used for **creating payment requests** on the server and returning parameters.
But the webhook (ResultURL) is a **plain Next.js API Route** — not a tRPC procedure.

Why: Robokassa sends `application/x-www-form-urlencoded` and expects a plain text
response of `OK{InvId}`. tRPC only works with JSON and wraps responses in its own
format — these are incompatible.

```
Create payment          → tRPC mutation (protectedProcedure)
Get iFrame params       → tRPC mutation (protectedProcedure)
Charge recurring        → tRPC mutation (protectedProcedure)
Create invoice link     → tRPC mutation (protectedProcedure)
CoF payment URL         → tRPC mutation (protectedProcedure)

ResultURL webhook       → plain API Route (NOT tRPC)
SuccessURL / FailURL    → plain API Routes or pages
```

## File Structure (T3 Stack)

```
src/
  server/
    api/
      routers/
        payment.ts       ← new payment router
      root.ts            ← add paymentRouter here
      trpc.ts            ← protectedProcedure already exists in T3
  app/
    api/
      robokassa/
        result/
          route.ts       ← ResultURL webhook (plain API Route)
        success/
          route.ts
        fail/
          route.ts
```

## Step 1: Payment Router

Create `src/server/api/routers/payment.ts`:

```typescript
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { createTRPCRouter, protectedProcedure } from '@/server/api/trpc';
import { buildPaymentFormParams, buildPaymentUrl } from '@/lib/robokassa/payment';
import { buildIframeParams } from '@/lib/robokassa/iframe';
import { chargeRecurring } from '@/lib/robokassa/recurring';
import { createInvoice } from '@/lib/robokassa/invoice-api';
import { buildCofPaymentUrl } from '@/lib/robokassa/cof-payment';

export const paymentRouter = createTRPCRouter({

  /**
   * Creates a payment and returns parameters for a POST form or redirect URL.
   * Use when you need to redirect the user to the Robokassa page.
   */
  createPayment: protectedProcedure
    .input(
      z.object({
        amount: z.number().positive('Amount must be greater than zero'),
        description: z.string().max(100).optional(),
        metadata: z.record(z.string()).optional(), // custom Shp_* parameters
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Create order in DB
      const order = await ctx.db.order.create({
        data: {
          userId: ctx.session.user.id,
          amount: input.amount,
          description: input.description ?? '',
          status: 'pending',
        },
      });

      const formParams = buildPaymentFormParams({
        outSum: input.amount,
        invId: order.id,
        description: input.description,
        shpParams: {
          userId: ctx.session.user.id,
          ...input.metadata,
        },
      });

      return {
        orderId: order.id,
        paymentUrl: 'https://auth.robokassa.ru/Merchant/Index.aspx',
        formParams,
      };
    }),

  /**
   * Returns parameters for Robokassa.StartPayment / Robokassa.Render.
   * Use for an iFrame widget embedded directly on the page.
   */
  getIframeParams: protectedProcedure
    .input(
      z.object({
        amount: z.number().positive(),
        description: z.string().max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const order = await ctx.db.order.create({
        data: {
          userId: ctx.session.user.id,
          amount: input.amount,
          description: input.description ?? '',
          status: 'pending',
        },
      });

      const iframeParams = buildIframeParams({
        outSum: input.amount,
        invId: order.id,
        description: input.description,
        shpParams: { userId: ctx.session.user.id },
      });

      return { orderId: order.id, iframeParams };
    }),

  /**
   * Creates the first recurring payment with Recurring=true.
   * After the user pays, use chargeSubscription for subsequent charges.
   */
  createSubscriptionPayment: protectedProcedure
    .input(
      z.object({
        planId: z.string(),
        amount: z.number().positive(),
        description: z.string().max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const subscription = await ctx.db.subscription.create({
        data: {
          userId: ctx.session.user.id,
          planId: input.planId,
          amount: input.amount,
          status: 'pending',
          nextBillingDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      const payment = await ctx.db.payment.create({
        data: {
          subscriptionId: subscription.id,
          amount: input.amount,
          status: 'pending',
          isRecurring: true,
        },
      });

      const formParams = buildPaymentFormParams({
        outSum: input.amount,
        invId: payment.id,
        description: input.description ?? `${input.planId} subscription`,
        recurring: true,
        shpParams: {
          userId: ctx.session.user.id,
          subscriptionId: String(subscription.id),
          isFirst: 'true',
        },
      });

      return {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        paymentUrl: 'https://auth.robokassa.ru/Merchant/Index.aspx',
        formParams,
      };
    }),

  /**
   * Initiates a child recurring charge without user involvement.
   * Call on a schedule (cron / scheduled job).
   */
  chargeSubscription: protectedProcedure
    .input(z.object({ subscriptionId: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const subscription = await ctx.db.subscription.findUnique({
        where: { id: input.subscriptionId },
      });

      if (!subscription) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Subscription not found' });
      }

      if (subscription.userId !== ctx.session.user.id) {
        throw new TRPCError({ code: 'FORBIDDEN' });
      }

      if (!subscription.parentInvId) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'No parent payment — user has not paid the first invoice yet',
        });
      }

      const payment = await ctx.db.payment.create({
        data: {
          subscriptionId: subscription.id,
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
          description: `Subscription charge #${subscription.id}`,
        });

        return { result, paymentId: payment.id };
      } catch (err) {
        await ctx.db.payment.update({
          where: { id: payment.id },
          data: { status: 'failed' },
        });
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: String(err),
        });
      }
    }),

  /**
   * Creates a payment link via Invoice API (JWT).
   * Returns a short link to send to the user (email, SMS, etc.).
   */
  createInvoiceLink: protectedProcedure
    .input(
      z.object({
        amount: z.number().positive(),
        description: z.string().max(100).optional(),
        invoiceType: z.enum(['OneTime', 'Reusable']).default('OneTime'),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const order = await ctx.db.order.create({
        data: {
          userId: ctx.session.user.id,
          amount: input.amount,
          description: input.description ?? '',
          status: 'pending',
        },
      });

      const invoiceUrl = await createInvoice({
        outSum: input.amount,
        invId: order.id,
        description: input.description,
        invoiceType: input.invoiceType,
        userFields: { userId: ctx.session.user.id },
      });

      await ctx.db.order.update({
        where: { id: order.id },
        data: { paymentUrl: invoiceUrl },
      });

      return { orderId: order.id, invoiceUrl };
    }),

  /**
   * Returns a URL for charging a saved card (CoF).
   * The user will see a CVV entry form on the Robokassa page.
   */
  getCofPaymentUrl: protectedProcedure
    .input(
      z.object({
        amount: z.number().positive(),
        description: z.string().max(100).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const savedCard = await ctx.db.savedCard.findUnique({
        where: { userId: ctx.session.user.id },
      });

      if (!savedCard) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'No saved card found. Complete a regular payment first.',
        });
      }

      const order = await ctx.db.order.create({
        data: {
          userId: ctx.session.user.id,
          amount: input.amount,
          description: input.description ?? '',
          status: 'pending',
        },
      });

      const paymentUrl = buildCofPaymentUrl({
        outSum: input.amount,
        invId: order.id,
        description: input.description,
        token: savedCard.opKey,
        shpParams: { userId: ctx.session.user.id },
      });

      return { orderId: order.id, paymentUrl };
    }),

  /**
   * Returns the order status from the DB.
   */
  getOrderStatus: protectedProcedure
    .input(z.object({ orderId: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const order = await ctx.db.order.findUnique({
        where: { id: input.orderId },
      });

      if (!order) throw new TRPCError({ code: 'NOT_FOUND' });
      if (order.userId !== ctx.session.user.id) throw new TRPCError({ code: 'FORBIDDEN' });

      return {
        status: order.status,
        paidAt: order.paidAt,
        amount: order.amount,
      };
    }),
});
```

## Step 2: Register the Router in root.ts

```typescript
// src/server/api/root.ts
import { createCallerFactory, createTRPCRouter } from '@/server/api/trpc';
import { paymentRouter } from './routers/payment';

export const appRouter = createTRPCRouter({
  payment: paymentRouter,
  // ... other routers
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
```

## Step 3: Webhook — Plain API Route (NOT tRPC)

```typescript
// src/app/api/robokassa/result/route.ts
// IMPORTANT: this is a plain Next.js Route Handler, not tRPC
import { NextRequest, NextResponse } from 'next/server';
import { buildResultSignature } from '@/lib/robokassa/signature';
import { robokassaConfig } from '@/lib/robokassa/config';
import { db } from '@/server/db';

export async function POST(req: NextRequest) {
  const formData = await req.formData();

  const outSum = formData.get('OutSum') as string;
  const invId = formData.get('InvId') as string;
  const signatureReceived = (formData.get('SignatureValue') as string)?.toUpperCase();

  if (!outSum || !invId || !signatureReceived) {
    return new NextResponse('bad request', { status: 400 });
  }

  const shpParams: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith('Shp_')) shpParams[key.slice(4)] = value as string;
  }

  const config = robokassaConfig;
  const signatureExpected = buildResultSignature({
    outSum,
    invId,
    password2: config.password2,
    algo: config.hashAlgo,
    shpParams: Object.keys(shpParams).length > 0 ? shpParams : undefined,
  });

  if (signatureReceived !== signatureExpected) {
    return new NextResponse('bad sign', { status: 400 });
  }

  const orderId = Number(invId);

  await db.order.update({
    where: { id: orderId },
    data: { status: 'paid', paidAt: new Date(), paidAmount: parseFloat(outSum) },
  }).catch(() =>
    db.payment.update({
      where: { id: orderId },
      data: { status: 'paid', paidAt: new Date() },
    })
  );

  if (shpParams.isFirst === 'true' && shpParams.subscriptionId) {
    await db.subscription.update({
      where: { id: Number(shpParams.subscriptionId) },
      data: { parentInvId: orderId, status: 'active' },
    }).catch(() => null);
  }

  return new NextResponse(`OK${invId}`, {
    status: 200,
    headers: { 'Content-Type': 'text/plain' },
  });
}
```

## Step 4: React Components with tRPC Hooks

### Payment Button (redirect)

```tsx
// src/components/PaymentButton.tsx
'use client';

import { useState } from 'react';
import { api } from '@/trpc/react';

export function PaymentButton({
  amount,
  description,
  children,
}: {
  amount: number;
  description?: string;
  children?: React.ReactNode;
}) {
  const createPayment = api.payment.createPayment.useMutation({
    onSuccess: ({ paymentUrl, formParams }) => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = paymentUrl;
      Object.entries(formParams).forEach(([key, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = value;
        form.appendChild(input);
      });
      document.body.appendChild(form);
      form.submit();
    },
  });

  return (
    <button
      onClick={() => createPayment.mutate({ amount, description })}
      disabled={createPayment.isPending}
    >
      {createPayment.isPending ? 'Please wait...' : (children ?? `Pay ${amount} ₽`)}
    </button>
  );
}
```

### iFrame Payment Button

```tsx
// src/components/IframePayButton.tsx
'use client';

import { api } from '@/trpc/react';

declare global {
  interface Window {
    Robokassa?: { StartPayment: (params: Record<string, unknown>) => void };
  }
}

export function IframePayButton({ amount, description }: { amount: number; description?: string }) {
  const getIframeParams = api.payment.getIframeParams.useMutation({
    onSuccess: ({ iframeParams }) => {
      window.Robokassa?.StartPayment(iframeParams);
    },
  });

  return (
    <button
      onClick={() => getIframeParams.mutate({ amount, description })}
      disabled={getIframeParams.isPending}
    >
      {getIframeParams.isPending ? 'Loading...' : `Pay ${amount} ₽`}
    </button>
  );
}
```

### Order Status Polling

```tsx
// src/components/OrderStatus.tsx
'use client';

import { api } from '@/trpc/react';

export function OrderStatus({ orderId }: { orderId: number }) {
  const { data, isLoading } = api.payment.getOrderStatus.useQuery(
    { orderId },
    {
      // Poll every 3 seconds until the order is paid
      refetchInterval: (query) =>
        query.state.data?.status === 'paid' ? false : 3000,
    },
  );

  if (isLoading) return <p>Checking status...</p>;

  return (
    <div>
      {data?.status === 'paid' && <p>✅ Paid at {data.paidAt?.toLocaleString()}</p>}
      {data?.status === 'pending' && <p>⏳ Waiting for payment...</p>}
      {data?.status === 'failed' && <p>❌ Payment failed</p>}
    </div>
  );
}
```

### Subscribe Button

```tsx
// src/components/SubscribeButton.tsx
'use client';

import { api } from '@/trpc/react';

export function SubscribeButton({ planId, amount }: { planId: string; amount: number }) {
  const createSubscription = api.payment.createSubscriptionPayment.useMutation({
    onSuccess: ({ paymentUrl, formParams }) => {
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = paymentUrl;
      Object.entries(formParams).forEach(([key, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = value;
        form.appendChild(input);
      });
      document.body.appendChild(form);
      form.submit();
    },
  });

  return (
    <button
      onClick={() => createSubscription.mutate({ planId, amount })}
      disabled={createSubscription.isPending}
    >
      {createSubscription.isPending ? 'Creating subscription...' : `Subscribe — ${amount} ₽/mo`}
    </button>
  );
}
```

## For Non-T3 Projects (Plain Next.js + tRPC)

The router structure is identical. The only difference is how you import
`protectedProcedure` and what `ctx` looks like:

```typescript
// Replace imports to match your structure:

// T3 Stack:
import { createTRPCRouter, protectedProcedure } from '@/server/api/trpc';

// Custom Next.js + tRPC setup (example):
import { router, authedProcedure as protectedProcedure } from '@/server/trpc';
const createTRPCRouter = router;

// ctx.db → replace with ctx.prisma or your own DB client
// ctx.session.user.id → replace with however you access the userId
```

## Quick Reference: Which Procedure to Use

| Task | tRPC procedure | Type |
|---|---|---|
| Create order + get form params | `payment.createPayment` | mutation |
| Get iFrame params | `payment.getIframeParams` | mutation |
| Start subscription (first payment) | `payment.createSubscriptionPayment` | mutation |
| Charge subscription (backend) | `payment.chargeSubscription` | mutation |
| Create invoice link (Invoice API) | `payment.createInvoiceLink` | mutation |
| Pay with saved card | `payment.getCofPaymentUrl` | mutation |
| Get order status | `payment.getOrderStatus` | query |
| **Receive webhook from Robokassa** | **API Route (NOT tRPC)** | route handler |
