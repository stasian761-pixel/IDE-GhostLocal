# Robokassa — Fiscalization (54-FZ) and Receipts

## Overview

Fiscalization is required by Russian law (54-FZ) for all online payments.
You must pass the `Receipt` parameter with item details in every payment request.

**Without `Receipt`:**
- The fiscal receipt will not be generated
- Some payment methods will not be shown to the buyer

**The `Receipt` format is identical regardless of your fiscal solution** (Robokassa
Robocheki, cloud kassа, or your own kassа connected to Robokassa). You always pass
the same `Receipt` JSON — the choice of fiscal solution only affects your dashboard settings.

---

## TypeScript Types

Add to `src/lib/robokassa/types.ts`:

```typescript
/** Tax system (system of taxation). Optional — defaults to dashboard setting. */
export type SNO =
  | 'osn'                  // General taxation system
  | 'usn_income'           // Simplified (income)
  | 'usn_income_outcome'   // Simplified (income minus expenses)
  | 'esn'                  // Unified agricultural tax
  | 'patent';              // Patent taxation system

/** VAT rate for a line item. Required for every item. */
export type TaxRate =
  | 'none'    // No VAT
  | 'vat0'    // 0%
  | 'vat5'    // 5%
  | 'vat7'    // 7%
  | 'vat10'   // 10%
  | 'vat20'   // 20%
  | 'vat22'   // 22%
  | 'vat105'  // calculated rate 5/105
  | 'vat107'  // calculated rate 7/107
  | 'vat110'  // calculated rate 10/110
  | 'vat120'  // calculated rate 20/120
  | 'vat122'; // calculated rate 22/122

/** Payment method for a line item. Optional — defaults to dashboard setting. */
export type PaymentMethod =
  | 'full_prepayment'   // Full prepayment before delivery
  | 'prepayment'        // Partial prepayment before delivery
  | 'advance'           // Advance payment
  | 'full_payment'      // Full payment at the time of delivery ← most common
  | 'partial_payment'   // Partial payment + credit
  | 'credit'            // Delivery on credit
  | 'credit_payment';   // Credit repayment

/** Subject of payment for a line item. Optional — defaults to dashboard setting. */
export type PaymentObject =
  | 'commodity'              // Product (non-excise)
  | 'excise'                 // Excisable product
  | 'job'                    // Work/labor
  | 'service'                // Service ← common for digital products
  | 'gambling_bet'           // Gambling bet
  | 'gambling_prize'         // Gambling prize
  | 'lottery'                // Lottery ticket
  | 'lottery_prize'          // Lottery prize
  | 'intellectual_activity'  // Intellectual property rights
  | 'payment'                // Payment (advance, deposit, credit)
  | 'agent_commission'       // Agent fee
  | 'composite'              // Composite item
  | 'resort_fee'             // Resort levy
  | 'another'                // Other
  | 'property_right'         // Property right
  | 'non-operating_gain'     // Non-operating income
  | 'insurance_premium'      // Insurance premium
  | 'sales_tax'              // Sales tax
  | 'tovar_mark';            // Marked product (with nomenclature code)

/** A single line item in the receipt. */
export interface ReceiptItem {
  /** Product/service name — up to 128 characters, no special characters */
  name: string;
  /** Quantity */
  quantity: number;
  /**
   * Total sum for this position (after discounts).
   * Required if `cost` is not provided.
   * Provide either `sum` or `cost`, not both.
   */
  sum?: number;
  /**
   * Unit price. If provided, the total is calculated as cost × quantity.
   * Provide either `cost` or `sum`, not both.
   */
  cost?: number;
  /** Payment method. Defaults to dashboard setting if omitted. */
  payment_method?: PaymentMethod;
  /** Payment object/subject. Defaults to dashboard setting if omitted. */
  payment_object?: PaymentObject;
  /** VAT rate. Required. */
  tax: TaxRate;
  /**
   * Marking code from the product packaging.
   * Required for marked goods (Честный ЗНАК).
   * Use payment_object: 'tovar_mark' together with this field.
   */
  nomenclature_code?: string;
}

/** Receipt object passed as the `Receipt` parameter in payment requests. */
export interface Receipt {
  /**
   * Tax system. Optional — uses dashboard setting if omitted.
   * Pass only if you need different SNO for different products.
   */
  sno?: SNO;
  /** Array of line items. At least one item required. Max 100 items per receipt. */
  items: ReceiptItem[];
}
```

---

## Helper: Building the Receipt String

Create `src/lib/robokassa/receipt.ts`:

```typescript
import type { Receipt } from './types';

/**
 * Serializes and URL-encodes the Receipt object.
 * The result is ready to be passed as the Receipt parameter in payment requests
 * and included in the SignatureValue calculation.
 */
export function buildReceiptString(receipt: Receipt): string {
  return encodeURIComponent(JSON.stringify(receipt));
}

/**
 * Validates basic receipt rules.
 * Throws an error if the receipt is malformed.
 */
export function validateReceipt(receipt: Receipt): void {
  if (!receipt.items || receipt.items.length === 0) {
    throw new Error('Receipt must contain at least one item');
  }
  for (const item of receipt.items) {
    if (!item.name || item.name.length > 128) {
      throw new Error(`Item name must be 1–128 characters: "${item.name}"`);
    }
    if (item.sum == null && item.cost == null) {
      throw new Error(`Item "${item.name}" must have either sum or cost`);
    }
    if (item.quantity <= 0) {
      throw new Error(`Item "${item.name}": quantity must be positive`);
    }
  }
}
```

---

## Usage in Payment Requests

```typescript
import { buildReceiptString } from '@/lib/robokassa/receipt';
import { buildPaymentFormParams } from '@/lib/robokassa/payment';
import type { Receipt } from '@/lib/robokassa/types';

const receipt: Receipt = {
  sno: 'osn',
  items: [
    {
      name: 'Monthly subscription',
      quantity: 1,
      sum: 990,
      payment_method: 'full_payment',
      payment_object: 'service',
      tax: 'none',
    },
  ],
};

const params = buildPaymentFormParams({
  outSum: 990,
  invId: 42,
  description: 'Monthly subscription',
  receipt,  // ← pass the Receipt object directly
  email: 'user@example.com',
});
```

The `buildPaymentFormParams` and `buildIframeParams` functions call `buildReceiptString`
internally and include the result in the SignatureValue.

---

## Receipt Validation Rules

| Rule | Details |
|---|---|
| At least one item | `items` must have ≥ 1 element |
| Name length | 1–128 characters, no special symbols |
| Sum or cost | Each item must have either `sum` or `cost` (not both) |
| Sum ≥ 0 | Negative position sums are not allowed |
| Total > 0 | Total of all positions must be positive and equal `OutSum` |
| Max 100 items | Robokassa splits larger receipts into two documents |
| `tax` required | Every item must have a tax field |

---

## Common Receipts for Digital Products

```typescript
// Service / digital subscription (most common)
const serviceItem = {
  name: 'Access to service',
  quantity: 1,
  sum: amount,
  payment_method: 'full_payment' as const,
  payment_object: 'service' as const,
  tax: 'none' as const,  // or 'vat20' if VAT-registered
};

// One-time product purchase
const productItem = {
  name: 'Product name',
  quantity: 2,
  cost: 500,   // unit price; sum = 500 × 2 = 1000
  payment_method: 'full_payment' as const,
  payment_object: 'commodity' as const,
  tax: 'vat20' as const,
};
```

---

## Second Receipt API

> **Only for merchants using Robokassa's fiscal solution** (Robocheki or cloud kassа).
> If you have your own kassа, handle the second receipt through your kassа software.

A second (final) receipt is required when the first payment used a prepayment method
(`full_prepayment`, `prepayment`, or `advance`) and the goods/services have now been delivered.
The second receipt always uses `payment_method: 'full_payment'` and `operation: 'sell'`.

**Endpoints:**
```
POST https://ws.roboxchange.com/RoboFiscal/Receipt/Attach   ← create second receipt
POST https://ws.roboxchange.com/RoboFiscal/Receipt/Status   ← check status
```

**Request format:** `<base64body>.<base64signature>` sent as plain text body.

```typescript
// src/lib/robokassa/second-receipt.ts
import crypto from 'crypto';
import { robokassaConfig } from './config';

const ATTACH_URL = 'https://ws.roboxchange.com/RoboFiscal/Receipt/Attach';
const STATUS_URL = 'https://ws.roboxchange.com/RoboFiscal/Receipt/Status';

function toBase64Nopad(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '');
}

function buildSignedRequest(body: object): string {
  const config = robokassaConfig;
  const bodyBase64 = toBase64Nopad(JSON.stringify(body));

  const algo = config.hashAlgo.replace('HS', 'SHA').toLowerCase();
  const signature = crypto
    .createHash(algo)
    .update(bodyBase64 + config.password1, 'utf8')
    .digest();
  const signatureBase64 = toBase64Nopad(signature);

  return `${bodyBase64}.${signatureBase64}`;
}

interface SecondReceiptItem {
  name: string;
  quantity: number;
  sum: number;
  tax: string;
  payment_method: 'full_payment';  // always full_payment for second receipt
  payment_object: string;
  nomenclature_code?: string;
}

interface CreateSecondReceiptParams {
  /** Unique ID for the second receipt — must NOT equal originId */
  id: string;
  /** InvId of the original payment that already has a first receipt */
  originId: string;
  /** Your site URL */
  url: string;
  /** Total amount in rubles */
  total: number;
  /** Line items */
  items: SecondReceiptItem[];
  /** Client email or phone — at least one is required */
  client: { email?: string; phone?: string };
  /** SNO (tax system) */
  sno?: string;
}

/**
 * Creates a second (final) receipt after goods/services have been delivered.
 * Use when the first receipt used prepayment (full_prepayment, prepayment, advance).
 * Available only for merchants using Robokassa's fiscal solution.
 */
export async function createSecondReceipt(params: CreateSecondReceiptParams): Promise<{
  ResultCode: string;
  ResultDescription: string;
}> {
  const config = robokassaConfig;

  const body = {
    merchantId: config.login,
    id: params.id,
    originId: params.originId,
    operation: 'sell',
    sno: params.sno ?? 'osn',
    url: params.url,
    total: params.total,
    items: params.items,
    client: params.client,
    payments: [{ type: 2, sum: params.total }], // type 2 = prepayment offset
    vats: params.items.map((item) => ({ type: item.tax, sum: 0 })),
  };

  const requestBody = buildSignedRequest(body);

  const response = await fetch(ATTACH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    throw new Error(`Second receipt error ${response.status}: ${await response.text()}`);
  }

  return response.json();
}

/**
 * Checks the fiscal status of a receipt (first or second).
 */
export async function getReceiptStatus(id: string): Promise<{
  Code: string;
  Description: string;
  Statuses: Array<{
    Id: string;
    Code: 'None' | 'Wait' | 'Done' | 'Fail' | 'NotProvided';
    Description: string;
    FnNumber?: string;
    FiscalDocumentNumber?: string;
    FiscalDocumentAttribute?: string;
    FiscalDate?: string;
  }> | null;
}> {
  const config = robokassaConfig;

  const body = { merchantId: config.login, id };
  const requestBody = buildSignedRequest(body);

  const response = await fetch(STATUS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
  });

  return response.json();
}
```

### Usage Example

```typescript
// After delivering goods that were prepaid:
const result = await createSecondReceipt({
  id: '200',          // new unique ID (must differ from originId)
  originId: '100',    // InvId of the original prepayment
  url: 'https://your-shop.ru',
  total: 990,
  items: [
    {
      name: 'Monthly subscription',
      quantity: 1,
      sum: 990,
      tax: 'none',
      payment_method: 'full_payment',
      payment_object: 'service',
    },
  ],
  client: { email: 'user@example.com' },
});

// Check receipt status:
const status = await getReceiptStatus('200');
// status.Statuses[0].Code === 'Done' means success
```

### Receipt Status Codes

| Code | Description |
|---|---|
| `None` | Fiscalization has not started yet |
| `Wait` | In progress |
| `Done` | Receipt registered successfully ✅ |
| `Fail` | Fiscalization error — check with Robokassa support |
| `NotProvided` | Receipt will not be generated (fiscal solution not configured, or operation cancelled) |

---

## Correction Receipt

> Correction receipts are created **via the Robokassa dashboard only**, not via API.
> Use them when you need to fix an error in an already-submitted receipt.

**When to create:** between shift-open and shift-close reports.
**How:** Robokassa dashboard → Online Kassа → Correction Receipt.

Key rules:
- Use the opposite transaction sign from the erroneous receipt (e.g., if the original was "income", the correction is "income return")
- Then create a corrected "income" receipt with the correct data
- The corrected amount must match the actual cashless payment amount

---

## Честный ЗНАК (Product Marking / KM)

For marked products, add `nomenclature_code` to each item and set `payment_object: 'tovar_mark'`:

```typescript
const markedItem: ReceiptItem = {
  name: 'Marked product',
  quantity: 1,
  sum: 500,
  payment_method: 'full_payment',
  payment_object: 'tovar_mark',  // ← required for marked goods
  tax: 'vat20',
  nomenclature_code: '04620034587217',  // DataMatrix code from packaging
};
```

**Important for Robocheki users:** pass the marking code in the second receipt builder
when shipping the goods. After sending the final receipt, a check request is sent to ГИС МТ.
Successful verification returns status tag 2106 `[М+]`.

**The marking code structure:**
- First 14 characters: product code (GTIN)
- Next 13+1: serial number
- Next 4+1: verification key ID
- Last 88: verification code

After scanning, the string must contain GS separator characters (ASCII code 29).
Their absence causes verification errors and status `[М-]`.
