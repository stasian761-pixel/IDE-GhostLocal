# Robokassa — Test Mode and Debugging

## How Test Mode Works

Test mode simulates the payment pages without any real charges.
Robokassa shows detailed error messages when parameters are incorrect.

**Key rule:** test mode uses **separate test passwords** that do not match
the production ones. Mixing them will cause error 29.

## Setup

### 1. Get Test Passwords from the Dashboard

In your account → My Shops → Technical Settings, find the
"Test Mode" block. It has two fields: Password #1 (test) and Password #2 (test).

### 2. Configure Environment Variables

```env
# .env.local (for development)
ROBOKASSA_LOGIN=your_login
ROBOKASSA_PASSWORD1=your_prod_password1       # production
ROBOKASSA_PASSWORD2=your_prod_password2       # production

ROBOKASSA_TEST_PASSWORD1=your_test_password1  # test
ROBOKASSA_TEST_PASSWORD2=your_test_password2  # test

ROBOKASSA_IS_TEST=true    # mode switch
ROBOKASSA_HASH_ALGO=MD5
```

### 3. Config Automatically Selects the Right Passwords

```typescript
// src/lib/robokassa/config.ts
const isTest = process.env.ROBOKASSA_IS_TEST === 'true';

export const robokassaConfig = {
  login: process.env.ROBOKASSA_LOGIN!,
  password1: isTest
    ? process.env.ROBOKASSA_TEST_PASSWORD1!
    : process.env.ROBOKASSA_PASSWORD1!,
  password2: isTest
    ? process.env.ROBOKASSA_TEST_PASSWORD2!
    : process.env.ROBOKASSA_PASSWORD2!,
  isTest,
  hashAlgo: (process.env.ROBOKASSA_HASH_ALGO as any) ?? 'SHA256',
};
```

### 4. Pass IsTest=1 in Requests

```typescript
// This parameter is added automatically in buildPaymentFormParams:
if (config.isTest) result.IsTest = '1';
```

## Robokassa Demo Shop (No Registration Required)

For quick testing you can use the demo shop `robo-demo`:
- MerchantLogin: `robo-demo`
- Example signatures and parameters: `https://docs.robokassa.ru/ru/iframe`

## Tunneling for Webhook Testing (ResultURL)

ResultURL must be reachable from the internet. In development use ngrok or cloudflared:

```bash
# Option 1: ngrok
npx ngrok http 3000
# You get a URL like: https://abc123.ngrok.io

# Option 2: cloudflared
cloudflared tunnel --url http://localhost:3000
```

Set the obtained URL in your shop settings as ResultURL:
`https://abc123.ngrok.io/api/robokassa/result`

## Manual Signature Verification

```typescript
// src/scripts/test-signature.ts
import crypto from 'crypto';

const login = 'Test1999';
const password1 = 'your_test_password1';
const outSum = '100.00';
const invId = '678678';

const signString = `${login}:${outSum}:${invId}:${password1}`;
// Use the same algorithm as configured in your dashboard (ROBOKASSA_HASH_ALGO)
const algo = process.env.ROBOKASSA_HASH_ALGO?.toLowerCase() ?? 'sha256';
const signature = crypto.createHash(algo).update(signString).digest('hex').toUpperCase();

console.log('Sign string:', signString);
console.log('SignatureValue:', signature);
```

Run it:
```bash
npx ts-node src/scripts/test-signature.ts
```

## Common Errors and Solutions

| Code | Error | Solution |
|---|---|---|
| 25 | Shop not activated | Activate the shop in the dashboard or check `MerchantLogin` |
| 26 | Shop not found | Check for typos in `MerchantLogin` |
| 29 | Invalid signature | Check parameter order and passwords (don't mix test/prod) |
| 30 | Invalid invoice parameter | Check required parameters |
| 31 | Invalid amount | Amount must be > 0, use a decimal dot: 100.00 |
| 33 | Payment time expired | Create a new payment |
| 34 | Recurring payments not enabled | Contact your Robokassa account manager |
| 40 | Duplicate InvId payment | Use a unique InvId for every payment |
| 64 | Hold feature not enabled | Enable the feature in the dashboard |

## Signature Debugging (Common Mistakes)

```typescript
// ❌ Wrong: empty InvId as 0 instead of an empty slot
const wrongSign = `${login}:${outSum}:0:${password1}`;

// ✅ Correct: empty slot for InvId
const rightSign = `${login}:${outSum}::${password1}`;

// ❌ Wrong: Shp_* parameters not sorted
const wrongShp = `...:password:Shp_z=1:Shp_a=2`;

// ✅ Correct: Shp_* strictly alphabetical
const rightShp = `...:password:Shp_a=2:Shp_z=1`;

// ❌ Wrong: production passwords with IsTest=1
// ✅ Correct: test passwords with IsTest=1
```

## Debug Logging in Development

```typescript
// src/lib/robokassa/signature.ts — add debug log
export function buildPaymentSignature(params: { ... }): string {
  // ...
  const signString = parts.join(':');

  if (process.env.NODE_ENV === 'development') {
    console.log('[Robokassa] Sign string:', signString);
  }

  return computeHash(signString, params.algo);
}
```

## Pre-Launch Checklist

- [ ] `ROBOKASSA_IS_TEST=false` in .env.production
- [ ] Production passwords are used (not test ones)
- [ ] ResultURL is reachable on the production domain and returns `OK{InvId}`
- [ ] At least 1 real test payment was made (small amount)
- [ ] Shop is activated in the dashboard
- [ ] Robokassa URLs are not blocked by the hosting provider
- [ ] Error logging is configured (Sentry or equivalent)
- [ ] InvId is unique for every payment (no collisions)

## Testing ResultURL Without a Real Payment

```bash
# Simulate a Robokassa request with a valid signature
curl -X POST http://localhost:3000/api/robokassa/result \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "OutSum=100.000000&InvId=1&SignatureValue=XXXX&EMail=test@test.com"
```

Compute the correct `SignatureValue` for testing:
```typescript
// OutSum:InvId:Password2
// Use the same algorithm as set in your Robokassa dashboard (e.g. SHA256)
const algo = process.env.ROBOKASSA_HASH_ALGO?.toLowerCase() ?? 'sha256';
const testSign = crypto.createHash(algo)
  .update('100.000000:1:your_test_password2')
  .digest('hex')
  .toUpperCase();
```
