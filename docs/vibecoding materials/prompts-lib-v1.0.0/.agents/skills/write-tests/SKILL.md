---
name: write-tests
description: Automatically write and update tests when implementing new features, modifying existing logic, or fixing bugs. Use when writing code to ensure test coverage using Vitest and Playwright.
---

# Writing Tests

Whenever you introduce new functionality or modify existing code, you must automatically write or update tests to verify the correctness of your changes.

## Testing Stack & Structure

This project uses **Vitest** for unit/integration tests and **Playwright** for End-to-End (E2E) tests.

### 1. Unit and Integration Tests (Vitest)
- **Framework**: `vitest`
- **Location**: Co-locate test files with the source code using the `.test.ts` or `.spec.ts` extension (e.g., `server/routers/contract.test.ts`).
- **What to cover**: 
  - tRPC procedures
  - Utility functions
  - Zod schemas
  - Business logic
- **Mocking**: Mock external dependencies like Prisma (`db`), Inngest (`inngest.send`), OpenRouter, and Timeweb S3.

### 2. End-to-End Tests (Playwright)
- **Framework**: `@playwright/test`
- **Location**: Place all E2E tests in the `e2e/` directory.
- **What to cover**: Key user flows such as:
  - File upload → AI analysis → Contract chat
  - Subscription payment flow (Robokassa)
  - Authentication flows

## Workflow

1. **Analyze the changes**: Identify what business logic, UI component, or tRPC procedure was added or modified.
2. **Write Unit/Integration Tests**: Create or update the `.test.ts` file next to the modified source file. Ensure edge cases and validation (Zod) are covered.
3. **Write E2E Tests (if applicable)**: If a critical user journey was modified, update the corresponding Playwright test in the `e2e/` folder.
4. **Run the tests**: Suggest the user run the tests to verify (e.g., `npm run test` or `vitest run`).

## Examples

### Vitest Example (tRPC / Business Logic)
```typescript
import { describe, it, expect, vi } from 'vitest';
import { contractRouter } from './contract';

describe('contractRouter', () => {
  it('should validate input and trigger inngest analysis', async () => {
    // Test logic here
  });
});
```