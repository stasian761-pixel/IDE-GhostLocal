---
name: robokassa
description: >
  Integrate the Robokassa payment system into a TypeScript/Next.js/T3 Stack project.
  Use this skill ALWAYS when you need to: add Robokassa payments, add a payment button,
  set up payment processing, implement subscriptions or recurring payments, handle
  Robokassa webhooks, embed an iFrame payment form, generate payment links, set up
  saved card payments, create invoices via Invoice API, configure test mode, or wire
  up payments through tRPC procedures.
  Triggers: "robokassa", "add payment", "payment system", "accept payments",
  "card payment", "subscription payment", "recurring payments", "iFrame payment",
  "payment widget", "payment webhook", "ResultURL", "SBP payment",
  "tRPC payment", "T3 Stack payments".
---

# Robokassa — Integration for TypeScript/Next.js/T3 Stack

## Integration Architecture

Robokassa is a Russian payment processor. The integration follows this flow:

1. **Backend** builds the SignatureValue (request signature)
2. **Frontend** either redirects the user to the Robokassa page or opens an iFrame
3. After payment, **Robokassa sends a webhook** to ResultURL — the backend verifies the signature and updates the order status
4. The user is redirected to SuccessURL or FailURL

## Scenario → Reference File Map

| What you need to do | Reference file |
|---|---|
| First step — environment setup, utilities, types | `references/01-setup-and-core.md` |
| Payment button / redirect to Robokassa page | `references/02-payment-link.md` |
| Embed payment form on the page (iFrame/widget) | `references/03-iframe.md` |
| Handle webhooks (ResultURL / SuccessURL / FailURL) | `references/04-webhook.md` |
| Recurring payments / subscriptions | `references/05-recurring.md` |
| Saved card payments (CoF) | `references/06-saved-card.md` |
| Create payment link via API (Invoice API) | `references/07-invoice-api.md` |
| Test mode and debugging | `references/08-testing.md` |
| **tRPC procedures (T3 Stack / Next.js + tRPC)** | `references/09-trpc.md` |
| **Fiscalization (54-FZ): Receipt, second receipt, correction, Честный ЗНАК** | `references/10-fiscalization.md` |

## Integration Order

### Standard (REST API Routes):
1. Read `references/01-setup-and-core.md` — set up environment and create utilities
2. Pick the payment scenario you need and read the corresponding reference
3. Implement the webhook handler — `references/04-webhook.md`
4. If fiscalization (54-FZ) is needed — read `references/10-fiscalization.md`
5. Test in test mode — `references/08-testing.md`

### T3 Stack / Next.js + tRPC:
1. Read `references/01-setup-and-core.md` — utilities and types (always needed)
2. Read `references/09-trpc.md` — tRPC payment router and React components
3. Add the webhook API Route (explained in `references/09-trpc.md`, details in `references/04-webhook.md`)
4. Test — `references/08-testing.md`

## Key Constants

```
PAYMENT_URL      = https://auth.robokassa.ru/Merchant/Index.aspx
RECURRING_URL    = https://auth.robokassa.ru/Merchant/Recurring
COF_URL          = https://auth.robokassa.ru/Merchant/Payment/CoFPayment
INVOICE_API_URL  = https://services.robokassa.ru/InvoiceServiceWebApi/api/CreateInvoice
IFRAME_SCRIPT    = https://auth.robokassa.ru/Merchant/bundle/robokassa_iframe.js
```

## Critical Rules

- **SignatureValue is always computed on the server** — never calculate the signature on the client, Password1 must never reach the browser
- **Use Password2 for webhook verification**, Password1 for building payment requests
- `Shp_*` parameters must be sorted strictly alphabetically when included in the signature
- In test mode (`IsTest=1`) always use test passwords, never production ones
- **Use SHA256 (or stronger) as the hash algorithm** — change it in the dashboard first (My Shops → Technical Settings → Hash algorithm), then set `ROBOKASSA_HASH_ALGO=SHA256` in `.env`. MD5 is Robokassa's legacy default but is considered weak
- **Webhook (ResultURL) is always a plain API Route**, even in tRPC projects (incompatible with tRPC's JSON format)
