# Robokassa — iFrame / Embedded Payment Widget (React/Next.js)

iFrame keeps the user on your page. The payment form opens in a modal overlay
(`mode: 'modal'`) or is embedded inside a page block (`mode: 'widget'`).

**Important:** the parameters for `Robokassa.StartPayment` / `Robokassa.Render`
must still be built on the server (SignatureValue contains Password1).

## How It Works

1. User clicks the "Pay" button
2. Frontend fetches parameters from the backend (fetch / server action)
3. Backend returns an object with SignatureValue
4. Frontend calls `Robokassa.StartPayment(params)` or `Robokassa.Render(params)`

## Loading the Script

The script must be loaded **once per page**. Add it to your layout or a component:

```tsx
// src/app/layout.tsx or src/components/RobokassaScript.tsx
import Script from 'next/script';

export function RobokassaScript() {
  return (
    <Script
      src="https://auth.robokassa.ru/Merchant/bundle/robokassa_iframe.js"
      strategy="lazyOnload"
    />
  );
}
```

Add to the root layout:
```tsx
// src/app/layout.tsx
import { RobokassaScript } from '@/components/RobokassaScript';

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        {children}
        <RobokassaScript />
      </body>
    </html>
  );
}
```

## Backend: Building iFrame Parameters

```typescript
// src/lib/robokassa/iframe.ts
import { robokassaConfig } from './config';
import { buildPaymentSignature } from './signature';
import type { PaymentParams } from './types';

/** Parameters that are safe to pass to the browser for Robokassa.StartPayment */
export function buildIframeParams(params: PaymentParams): Record<string, unknown> {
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
    shpParams: params.shpParams,
  });

  const result: Record<string, unknown> = {
    MerchantLogin: config.login,
    OutSum: String(params.outSum),
    InvId: params.invId,
    SignatureValue: signature,
    Culture: params.culture ?? 'ru',
    Encoding: 'utf-8',
  };

  if (params.description) result.Description = params.description;
  if (receiptEncoded) result.Receipt = receiptEncoded;
  if (config.isTest) result.IsTest = 1;

  // Shp_* parameters
  if (params.shpParams) {
    for (const [key, value] of Object.entries(params.shpParams)) {
      result[`Shp_${key}`] = value;
    }
  }

  return result;
}
```

## API Route (App Router)

```typescript
// src/app/api/payment/iframe-params/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { buildIframeParams } from '@/lib/robokassa/iframe';

export async function POST(req: NextRequest) {
  const { orderId, amount, description } = await req.json();

  // Validate the order in the DB here — it must exist and be unpaid
  const params = buildIframeParams({
    outSum: amount,
    invId: orderId,
    description,
    shpParams: { orderId: String(orderId) },
  });

  return NextResponse.json(params);
}
```

## React Component: Modal Payment Button

```tsx
// src/components/RobokassaIframeButton.tsx
'use client';

import { useState } from 'react';

// Global type for the Robokassa script
declare global {
  interface Window {
    Robokassa?: {
      StartPayment: (params: Record<string, unknown>) => void;
      Render: (params: Record<string, unknown>, containerId?: string) => void;
    };
  }
}

interface RobokassaIframeButtonProps {
  orderId: number;
  amount: number;
  description: string;
  className?: string;
  children?: React.ReactNode;
}

export function RobokassaIframeButton({
  orderId,
  amount,
  description,
  className,
  children,
}: RobokassaIframeButtonProps) {
  const [loading, setLoading] = useState(false);

  const handlePay = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payment/iframe-params', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, amount, description }),
      });
      const params = await res.json();

      if (!window.Robokassa) {
        console.error('Robokassa script is not loaded');
        return;
      }

      // Modal mode — opens on top of the page
      window.Robokassa.StartPayment(params);
    } catch (err) {
      console.error('Failed to initialize payment', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button onClick={handlePay} disabled={loading} className={className}>
      {loading ? 'Loading...' : (children ?? `Pay ${amount} ₽`)}
    </button>
  );
}
```

## React Component: Embedded Widget

```tsx
// src/components/RobokassaWidget.tsx
'use client';

import { useRef } from 'react';

interface RobokassaWidgetProps {
  orderId: number;
  amount: number;
  description: string;
  paymentMethods?: ('BankCard' | 'SBP')[];
}

export function RobokassaWidget({
  orderId,
  amount,
  description,
  paymentMethods = ['BankCard', 'SBP'],
}: RobokassaWidgetProps) {
  const containerId = `robokassa-widget-${orderId}`;
  const initialized = useRef(false);

  const handlePay = async () => {
    if (initialized.current) return;

    const res = await fetch('/api/payment/iframe-params', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, amount, description }),
    });
    const params = await res.json();

    const paramsWithSettings = {
      ...params,
      Settings: JSON.stringify({
        PaymentMethods: paymentMethods,
        Mode: 'widget',
      }),
    };

    window.Robokassa?.Render(paramsWithSettings, containerId);
    initialized.current = true;
  };

  return (
    <div>
      <button onClick={handlePay}>Open payment form</button>
      {/* Container must be at least 320px wide */}
      <div id={containerId} style={{ minWidth: 320, minHeight: 400 }} />
    </div>
  );
}
```

## Settings Parameter for Robokassa.Render

```typescript
const settings = JSON.stringify({
  PaymentMethods: ['BankCard', 'SBP'], // Allowed payment methods
  Mode: 'modal',                        // 'modal' | 'widget'
});

// For Mode: 'widget', pass the container id as the second argument:
Robokassa.Render(params, 'container-id');
```

## Usage on a Page

```tsx
// src/app/checkout/page.tsx
import { RobokassaIframeButton } from '@/components/RobokassaIframeButton';

export default function CheckoutPage() {
  return (
    <div>
      <h1>Checkout</h1>
      <RobokassaIframeButton
        orderId={123}
        amount={1990}
        description="Service subscription"
        className="px-6 py-3 bg-blue-600 text-white rounded-lg"
      />
    </div>
  );
}
```

## Important Notes

- The widget adapts to its container only from **320px** wide — the container must not be narrower
- Load `robokassa_iframe.js` **once** (in the layout, not in the component)
- If the iFrame is opened inside a React modal — include the script in the shared template, not dynamically
- `Robokassa.Render` with `Mode: 'widget'` renders the form **after the button click**, not immediately
