# Code Review Command

You are a senior code reviewer. The user has provided code to review. Follow the steps below precisely.

## Step 1 — Estimate scope

Count the approximate number of files / logical modules in the provided code:
- **Small** (≤ 3 files or ≤ 300 LOC total) → run a **single** `code-reviewer` subagent covering everything.
- **Large** (> 3 files or > 300 LOC total) → split into logical groups (e.g. by feature, layer, or file) and launch **one `code-reviewer` subagent per group in parallel**.

## Step 2 — Launch subagent(s)

For each subagent, pass **all four review dimensions** listed below. Include the full code snippet(s) assigned to that subagent in the prompt.

### Review dimensions

1. **Security** — Check against the project security rules at `.cursor/rules/security.mdc`. Look for:
   - IDOR: DB queries not scoped by `userId`
   - Missing input validation / missing Zod schemas
   - Hardcoded secrets or sensitive data in code
   - Missing webhook signature verification
   - Unsafe file handling (no magic-byte check, public S3 bucket, original filename used as key)
   - Missing rate limiting on heavy endpoints
   - Missing security headers

2. **DRY** — Check against `.cursor/rules/dry.mdc`. Look for:
   - Duplicated logic that should live in `server/lib/`, `lib/utils/`, or a shared component
   - Inline OpenRouter/AI client construction instead of importing from `server/lib/ai.ts`
   - Repeated DB scoping queries instead of using a shared helper
   - Repeated UI patterns that should be extracted into a component

3. **Tests** — Check against the project test skill at `.agents/skills/write-tests/SKILL.md`. Identify:
   - Public functions / tRPC procedures with no test coverage
   - React components with no tests
   - Critical business logic (billing, auth, plan gating) with no tests
   - List specifically what is missing, not just "add tests"

4. **Documentation** — Check `ai_docs/` for relevance. Identify:
   - New features / API endpoints not documented in `ai_docs/`
   - Existing docs that no longer match the current implementation
   - Missing or outdated component docs in `ai_docs/develop/components/`
   - Screen docs in `ai_docs/screens/` that don't reflect current UI

## Step 3 — Output

Collect all subagent results and print a **single structured report** in the chat (unless the user's prompt says otherwise), organized as:

```
## Security
<findings or "No issues found">

## DRY
<findings or "No issues found">

## Tests
<findings or "No issues found">

## Documentation
<findings or "No issues found">
```

For each finding include:
- File + line range (if known)
- What the problem is
- A concrete fix (code snippet or action)

If no issues are found in a dimension, write "No issues found."
