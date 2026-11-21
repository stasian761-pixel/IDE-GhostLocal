# Robokassa — Invoice API (Programmatic Payment Link Creation)

Invoice API lets you create payment links programmatically — without redirecting
the user. You get a short link and send it to the user (via email, SMS, etc.).

**Link types:**
- `OneTime` — single-use, works once
- `Reusable` — multi-use, can be paid multiple times

**Endpoint:** `POST https://services.robokassa.ru/InvoiceServiceWebApi/api/CreateInvoice`

The request body is a JWT string (not plain JSON — an actual JWT token).

## Building the JWT Request

```typescript
// src/lib/robokassa/invoice-api.ts
import crypto from 'crypto';
import { robokassaConfig } from './config';

const INVOICE_API_URL = 'https://services.robokassa.ru/InvoiceServiceWebApi/api/CreateInvoice';
const DEACTIVATE_URL = 'https://services.robokassa.ru/InvoiceServiceWebApi/api/DeactivateInvoice';

type HashAlgo = 'MD5' | 'SHA1' | 'SHA256' | 'SHA384' | 'SHA512';

interface InvoiceItem {
  Name: string;
  Quantity: number;
  Cost: number;
  Tax: 'none' | 'vat0' | 'vat10' | 'vat20';
  PaymentMethod: 'full_payment' | 'full_prepayment' | 'advance' | 'partial_payment';
  PaymentObject: 'commodity' | 'service' | 'payment' | 'another';
}

interface CreateInvoiceParams {
  outSum: number;
  invoiceType?: 'OneTime' | 'Reusable';
  invId?: number;
  description?: string;
  culture?: 'ru' | 'en';
  merchantComments?: string;
  userFields?: Record<string, string>;  // custom fields (like Shp_*)
  items?: InvoiceItem[];                // for fiscal data (54-FZ)
  successUrl2?: string;
  successUrl2Method?: 'GET' | 'POST';
  failUrl2?: string;
  failUrl2Method?: 'GET' | 'POST';
}

/** Converts a Buffer or string to a Base64Url string */
function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * Builds a JWT token for the Invoice API.
 * Structure: Base64Url(header).Base64Url(payload).Base64Url(HMAC-signature)
 */
function buildInvoiceJWT(payload: Record<string, unknown>, algo: HashAlgo = 'MD5'): string {
  const config = robokassaConfig;

  // Header
  const header = { typ: 'JWT', alg: algo };
  const headerEncoded = toBase64Url(JSON.stringify(header));

  // Payload
  const payloadEncoded = toBase64Url(JSON.stringify(payload));

  // Signature
  // Secret key: "MerchantLogin:Password1"
  const secret = `${config.login}:${config.password1}`;
  const dataToSign = `${headerEncoded}.${payloadEncoded}`;

  const nodeAlgo = algo.replace('HS', 'SHA').toLowerCase();
  const hmac = crypto.createHmac(nodeAlgo, secret);
  hmac.update(dataToSign, 'utf8');
  const signatureEncoded = toBase64Url(hmac.digest());

  return `${headerEncoded}.${payloadEncoded}.${signatureEncoded}`;
}

/**
 * Creates a payment link via Invoice API.
 * Returns a short payment URL (string).
 */
export async function createInvoice(params: CreateInvoiceParams): Promise<string> {
  const config = robokassaConfig;

  const payload: Record<string, unknown> = {
    MerchantLogin: config.login,
    InvoiceType: params.invoiceType ?? 'OneTime',
    OutSum: params.outSum,
  };

  if (params.invId != null) payload.InvId = params.invId;
  if (params.description) payload.Description = params.description;
  if (params.culture) payload.Culture = params.culture;
  if (params.merchantComments) payload.MerchantComments = params.merchantComments;

  // UserFields — custom parameters (like Shp_*)
  if (params.userFields) {
    payload.UserFields = params.userFields;
  }

  // Item list (required for proper fiscal receipts under 54-FZ)
  if (params.items && params.items.length > 0) {
    payload.InvoiceItems = params.items;
  }

  // Additional redirect URLs
  if (params.successUrl2) {
    payload.SuccessUrl2Data = {
      Url: params.successUrl2,
      Method: params.successUrl2Method ?? 'GET',
    };
  }
  if (params.failUrl2) {
    payload.FailUrl2Data = {
      Url: params.failUrl2,
      Method: params.failUrl2Method ?? 'GET',
    };
  }

  const jwt = buildInvoiceJWT(payload, config.hashAlgo);

  // Request body — the JWT string wrapped in double quotes
  const response = await fetch(INVOICE_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(jwt),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Invoice API error ${response.status}: ${errorText}`);
  }

  const invoiceUrl = await response.text();
  // Strip surrounding quotes from the response if present
  return invoiceUrl.replace(/^"|"$/g, '');
}

/**
 * Deactivates (cancels) an invoice.
 */
export async function deactivateInvoice(invId: number): Promise<void> {
  const config = robokassaConfig;

  const payload = { MerchantLogin: config.login, InvId: invId };
  const jwt = buildInvoiceJWT(payload, config.hashAlgo);

  const response = await fetch(DEACTIVATE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(jwt),
  });

  if (!response.ok) {
    throw new Error(`Deactivate error: ${await response.text()}`);
  }
}
```

## API Route: Create a Link

```typescript
// src/app/api/payment/invoice/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { createInvoice } from '@/lib/robokassa/invoice-api';
import { db } from '@/server/db';

export async function POST(req: NextRequest) {
  const { userId, amount, description } = await req.json();

  const order = await db.order.create({
    data: { userId, amount, description, status: 'pending' },
  });

  try {
    const invoiceUrl = await createInvoice({
      outSum: amount,
      invId: order.id,
      description,
      invoiceType: 'OneTime',
      culture: 'ru',
      userFields: {
        userId,
        orderId: String(order.id),
      },
      // Item list for fiscal receipt (54-FZ)
      items: [
        {
          Name: description,
          Quantity: 1,
          Cost: amount,
          Tax: 'none',
          PaymentMethod: 'full_payment',
          PaymentObject: 'service',
        },
      ],
    });

    await db.order.update({
      where: { id: order.id },
      data: { paymentUrl: invoiceUrl },
    });

    return NextResponse.json({ invoiceUrl, orderId: order.id });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
```

## Payload Parameters

| Parameter | Required | Description |
|---|---|---|
| `MerchantLogin` | ✅ | Shop login |
| `InvoiceType` | ✅ | `OneTime` or `Reusable` |
| `OutSum` | ✅ | Invoice amount |
| `InvId` | — | Invoice number (auto-generated if not provided) |
| `Description` | — | Item/service description |
| `Culture` | — | `ru` or `en` |
| `MerchantComments` | — | Internal comment (visible in the dashboard) |
| `UserFields` | — | Custom fields `{ key: value }` |
| `InvoiceItems` | — | Item list for 54-FZ fiscal receipts |
| `SuccessUrl2Data` | — | `{ Url, Method }` — additional success redirect |
| `FailUrl2Data` | — | `{ Url, Method }` — additional failure redirect |

## InvoiceItem Structure (for Fiscal Data)

```typescript
{
  Name: string;           // Item/service name
  Quantity: number;       // Quantity
  Cost: number;           // Price per unit
  Tax: 'none' | 'vat0' | 'vat10' | 'vat20';
  PaymentMethod: 'full_payment' | 'full_prepayment' | 'advance' | 'partial_payment';
  PaymentObject: 'commodity' | 'service' | 'payment' | 'another';
}
```

## JWT Format Notes

- Header and Payload are encoded in **Base64Url** (not standard Base64)
- Signature is **HMAC** with secret `MerchantLogin:Password1`
- POST request body — JWT string wrapped in double quotes (`"jwt.token.here"`)
- The algorithm in the JWT header must match the shop's dashboard setting
