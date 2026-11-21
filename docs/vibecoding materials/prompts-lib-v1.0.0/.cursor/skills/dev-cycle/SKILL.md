---
name: dev-cycle
description: Orchestrate iterative feature delivery using the developer and code-reviewer subagents. Use when given a task or list of tasks to implement: breaks work into subtasks, then runs developer → code-reviewer in a loop for each subtask until the reviewer approves, then moves to the next one.
---

# Dev Cycle — Developer + Code Reviewer Orchestration

## Input

A single task description, a list of tasks, **or a path to a file containing a task list**.

## File Input — Task Tracking

If the input is a file path (e.g. `ai_docs/develop/plans/implementation-plan.md` or any `.md`/`.txt` file):

1. **Read the file** at the start using the Read tool.
2. **Detect task items** — lines matching patterns like `- [ ] ...`, `[ ] ...`, `* [ ] ...`, or numbered items `1. ...`, `2. ...`.
3. **After each subtask is APPROVED**, immediately update the source file to mark that task as done:
   - `- [ ] task` → `- [x] task`
   - `* [ ] task` → `* [x] task`
   - `[ ] task` → `[x] task`
   - Numbered items without checkboxes: prepend `~~` and append `~~ ✓` (strikethrough), or add `[DONE]` prefix — use whichever format is consistent with the file.
4. Use `StrReplace` tool to apply the mark in the file so changes are reflected live.
5. If the file has no recognizable checkbox format, use the `TodoWrite` tool to track progress internally but do **not** modify the file.

## Phase 1 — Task Breakdown

- **Single large task** → decompose into ordered subtasks. Each subtask must be independently implementable and reviewable.
- **Already a list** → use it as-is, no further splitting.
- **Ambiguous scope** → ask one clarifying question before splitting.

Output the final task list before starting the loop so the user can see the plan.

## Phase 2 — Iteration Loop

For each subtask, run this cycle until the reviewer approves:

```
TASK N
 └─► [developer] — implement the subtask + write tests
 └─► [code-reviewer] — review the changes + verify tests pass
       ├─ APPROVED → move to TASK N+1
       └─ NEEDS FIXES → [developer] fix issues → [code-reviewer] re-review → repeat
```

### Running the Developer

Launch via `Task` tool:
- `subagent_type: "developer"`
- Pass the subtask description **plus** the review feedback if this is a fix iteration.
- The developer agent must complete the full implementation before the reviewer starts.
- **MANDATORY: always include the following instruction in every developer prompt:**

```
## Tests (mandatory)

After implementing all features, read and follow the write-tests skill at:
  /Users/alexey/Developer/contracts-ai/.agents/skills/write-tests/SKILL.md

### Unit / Integration — Vitest (always required)

Write Vitest tests for all business logic you implemented:
- tRPC procedures (especially balance checks, plan gating, ownership checks)
- Utility functions in lib/
- Zod schema validation edge cases

Co-locate test files: `foo.ts` → `foo.test.ts` in the same directory.
Mock external dependencies (Prisma db, Inngest, OpenRouter, S3).

Run to verify:
  cd app && npx vitest run --reporter=verbose

### E2E — Playwright (required when a critical user flow is touched)

If the subtask implements or modifies any of these flows, write or update a Playwright spec in `e2e/`:

| Flow                                  | Spec file                          |
|---------------------------------------|------------------------------------|
| File upload → analysis → result page  | e2e/upload-analyze.spec.ts         |
| Chat with contract                    | e2e/contract-chat.spec.ts          |
| Subscription payment / plan upgrade   | e2e/billing.spec.ts                |
| Free tier limit → upgrade prompt      | e2e/free-tier-limit.spec.ts        |
| Auth: register / login / password reset | e2e/auth.spec.ts                 |

Skip Playwright only if the subtask is purely backend (Inngest job internals, DB migration, email template) with no browser-facing behavior change.

Run to verify (requires running dev server):
  cd app && npx playwright test --reporter=list
```

### Running the Code Reviewer

Launch via `Task` tool after the developer finishes:
- `subagent_type: "code-reviewer"`
- Pass: subtask description + list of changed files + list of test files.
- **The reviewer MUST verify:**
  1. Vitest test files exist for all business logic (tRPC procedures, lib/ utilities)
  2. Vitest tests pass: `cd app && npx vitest run`
  3. If the subtask touched a critical user flow (upload, chat, billing, auth, free-tier limit) — a Playwright spec exists in `e2e/`
  4. Missing Vitest tests for critical logic (balance checks, plan gating, auth) = **NEEDS FIXES**
  5. Missing Playwright spec for a critical user flow = **NEEDS FIXES**
- The reviewer will output **APPROVED** or **NEEDS FIXES**.

### Fix Iterations

When the reviewer outputs **NEEDS FIXES**:
1. Collect the exact issues from the reviewer's report (bugs, warnings, test failures).
2. Launch the developer again with: original subtask + reviewer feedback.
3. Launch the reviewer again.
4. Repeat until **APPROVED** (max 3 fix iterations — if still failing, surface the blocker to the user).

## Phase 3 — Completion

After all subtasks are APPROVED:
- If input was a file, ensure all completed tasks are marked done in that file.
- Report a summary of what was implemented.
- Note any known limitations or follow-up suggestions from the reviewers.

## Rules

- Never skip the review step, even for "trivial" changes.
- Never run developer and reviewer in parallel for the same subtask.
- Independent subtasks (no data dependencies) **may** run in parallel — launch multiple developer agents simultaneously, then review each in sequence.
- Always pass the full reviewer report to the developer on fix iterations, not a summary.
- If the developer reports it cannot complete a subtask (missing context, blocked dependency), pause and ask the user before continuing.
- **Never mark a subtask APPROVED if Vitest test files are missing for business logic.** Missing tests = NEEDS FIXES.
- **Never mark a subtask APPROVED if it touches a critical user flow but has no Playwright spec.** Missing E2E = NEEDS FIXES.
- Always include the write-tests skill instruction block in every developer prompt — no exceptions.

## Example Task List Output (Phase 1)

```
Tasks to implement:
1. Add `pack_balance` field to User model and migration
2. Update `requireAnalysisCredit` to check pack_balance first
3. Add Robokassa webhook handler for pack purchases
4. Update billing UI to show pack balance
```

Each task then goes through: developer → reviewer → (fix loop if needed) → next task.
