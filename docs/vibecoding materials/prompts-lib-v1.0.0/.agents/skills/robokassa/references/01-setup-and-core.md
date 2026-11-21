# Robokassa — Environment Setup and Core Utilities (TypeScript)

## Environment Variables (.env)

```env
# From your dashboard → My Shops → Technical Settings
ROBOKASSA_LOGIN=your_shop_login
ROBOKASSA_PASSWORD1=your_password1   # For building payment requests
ROBOKASSA_PASSWORD2=your_password2   # For verifying webhook notifications

# Test passwords (separate block in Technical Settings)
ROBOKASSA_TEST_PASSWORD1=your_test_password1
ROBOKASSA_TEST_PASSWORD2=your_test_password2

# true in development, false in production
ROBOKASSA_IS_TEST=true

# Hashing algorithm — must match the setting in your shop dashboard.
# ⚠️  Change this in the dashboard FIRST (My Shops → Technical Settings → Hash algorithm),
#     then set the same value here.
# Recommended: SHA256. Robokassa default is MD5 (weak, avoid for new integrations).
ROBOKASSA_HASH_ALGO=SHA256
```

## TypeScript Types

Create `src/lib/robokassa/types.ts`:

```typescript
export type HashAlgo = 'MD5' | 'RIPEMD160' | 'SHA1' | 'SHA256' | 'SHA384' | 'SHA512';

// Receipt types are defined in full in references/10-fiscalization.md.
// Import from there or re-export as needed:
export type { Receipt, ReceiptItem, TaxRate, PaymentMethod, PaymentObject, SNO } from './receipt-types';

export interface RobokassaConfig {
  login: string;
  password1: string;
  password2: string;
  isTest: boolean;
  hashAlgo: HashAlgo;
}

/** Parameters for building a payment request */
export interface PaymentParams {
  outSum: number;           // Amount in rubles
  invId: number;            // Order number in your shop (must be unique)
  description?: string;     // Item/service description (up to 100 characters)
  email?: string;           // Buyer's email
  culture?: 'ru' | 'en';
  expirationDate?: string;  // ISO 8601: "2025-12-31T23:59"
  receipt?: Receipt;        // JSON for fiscal data (54-FZ) — see 10-fiscalization.md for full types
  incCurrLabel?: string;    // Preferred payment method
  paymentMethods?: string[];// List of allowed payment methods
  recurring?: boolean;      // true for the first payment in a recurring series
  token?: string;           // OpKey for CoF payment (saved card)
  shpParams?: Record<string, string>; // Custom Shp_* parameters
}

/** Parameters received from Robokassa at ResultURL */
export interface RobokassaCallbackParams {
  OutSum: string;
  InvId: string;
  Fee?: string;
  EMail?: string;
  SignatureValue: string;
  PaymentMethod?: string;
  IncCurrLabel?: string;
  [key: string]: string | undefined; // Shp_* parameters
}
```

## Signature Utility

Create `src/lib/robokassa/signature.ts`:

```typescript
import crypto from 'crypto';
import type { HashAlgo } from './types';

/**
 * Computes the hash of a string using the specified algorithm.
 * The algorithm must match the setting in your shop dashboard.
 */
export function computeHash(input: string, algo: HashAlgo = 'MD5'): string {
  const normalizedAlgo = algo
    .replace('HS', 'SHA')  // HS256 → SHA256 for Node.js crypto
    .toLowerCase();

  return crypto
    .createHash(normalizedAlgo)
    .update(input, 'utf8')
    .digest('hex')
    .toUpperCase();
}

/**
 * Sorts Shp_* parameters alphabetically and returns a string like:
 * ":Shp_key1=value1:Shp_key2=value2"
 * Returns an empty string if no parameters are provided.
 */
export function buildShpString(shpParams?: Record<string, string>): string {
  if (!shpParams || Object.keys(shpParams).length === 0) return '';

  return Object.keys(shpParams)
    .sort()
    .map((key) => `:Shp_${key}=${shpParams[key]}`)
    .join('');
}

/**
 * Builds the SignatureValue for a payment request (Password1).
 *
 * Modifier order is strictly fixed:
 * MerchantLogin:OutSum:InvId[:Receipt][:StepByStep][:ResultUrl2]
 *   [:SuccessUrl2][:SuccessUrl2Method][:FailUrl2][:FailUrl2Method]
 *   [:Token]:Password1[:Shp_*]
 */
export function buildPaymentSignature(params: {
  login: string;
  outSum: number;
  invId: number | '';
  password1: string;
  algo: HashAlgo;
  receipt?: string;       // URL-encoded minimized JSON
  stepByStep?: boolean;
  resultUrl2?: string;
  successUrl2?: string;
  successUrl2Method?: 'GET' | 'POST';
  failUrl2?: string;
  failUrl2Method?: 'GET' | 'POST';
  token?: string;
  shpParams?: Record<string, string>;
}): string {
  const parts: string[] = [
    params.login,
    String(params.outSum),
    String(params.invId),
  ];

  // Modifiers — added only when present, in strict order
  if (params.receipt) parts.push(params.receipt);
  if (params.stepByStep) parts.push('true');
  if (params.resultUrl2) parts.push(params.resultUrl2);
  if (params.successUrl2) parts.push(params.successUrl2);
  if (params.successUrl2Method) parts.push(params.successUrl2Method);
  if (params.failUrl2) parts.push(params.failUrl2);
  if (params.failUrl2Method) parts.push(params.failUrl2Method);
  if (params.token) parts.push(params.token);

  parts.push(params.password1);

  // Shp_* parameters — after the password, alphabetically sorted
  if (params.shpParams) {
    const shpStr = buildShpString(params.shpParams);
    if (shpStr) parts.push(...shpStr.slice(1).split(':'));
  }

  return computeHash(parts.join(':'), params.algo);
}

/**
 * Builds the signature for verifying a ResultURL webhook (Password2).
 * Formula: OutSum:InvId:Password2[:Shp_*]
 */
export function buildResultSignature(params: {
  outSum: string;
  invId: string;
  password2: string;
  algo: HashAlgo;
  shpParams?: Record<string, string>;
}): string {
  const parts = [params.outSum, params.invId, params.password2];

  if (params.shpParams) {
    const shpStr = buildShpString(params.shpParams);
    if (shpStr) parts.push(...shpStr.slice(1).split(':'));
  }

  return computeHash(parts.join(':'), params.algo);
}
```

## Config

Create `src/lib/robokassa/config.ts`:

```typescript
import type { RobokassaConfig, HashAlgo } from './types';

const isTest = process.env.ROBOKASSA_IS_TEST === 'true';

export const robokassaConfig: RobokassaConfig = {
  login: process.env.ROBOKASSA_LOGIN!,
  password1: isTest
    ? process.env.ROBOKASSA_TEST_PASSWORD1!
    : process.env.ROBOKASSA_PASSWORD1!,
  password2: isTest
    ? process.env.ROBOKASSA_TEST_PASSWORD2!
    : process.env.ROBOKASSA_PASSWORD2!,
  isTest,
  // Default: SHA256. Must match the algorithm set in your Robokassa dashboard.
  hashAlgo: (process.env.ROBOKASSA_HASH_ALGO as HashAlgo) ?? 'SHA256',
};
```

## Barrel Export

Create `src/lib/robokassa/index.ts`:

```typescript
export * from './types';
export * from './signature';
export * from './config';
```

## Next Step

After setup, move to the scenario you need:
- Payment button / link → `02-payment-link.md`
- iFrame on the page → `03-iframe.md`
- Webhook handler → `04-webhook.md`
