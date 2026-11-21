Generate feature spec files from project description and screen schemas.

## Usage

Paste any combination of the following as input:
- Project idea / product description
- ASCII screen wireframes
- Feature list or epic description
- Existing feature files (for context / numbering continuity)

The command will extract all distinct features from the input and generate one file per feature.

---

## Your Task

### Step 1 — Analyse the input

Read all provided input carefully. Extract every distinct user-facing feature you can identify. A feature is a self-contained piece of functionality with its own trigger, flow, and result.

Group related micro-interactions into one feature (e.g. "show progress bar during upload" is part of the upload feature, not a separate one).

Split features that have different triggers or different user goals into separate files (e.g. "upload contract" and "select role" are separate even if they appear in the same screen).

### Step 2 — Check existing numbering

Look inside `ai_docs/features/` to find the highest existing `F-XXX` number. Start numbering new features from the next available number. If the folder doesn't exist or is empty, start from `F-001`.

### Step 3 — Generate feature files

For each identified feature, create a file at:
```
ai_docs/features/F-XXX-kebab-name.md
```

Use the exact structure from `user-stories-format.md`:

```markdown
# [F-XXX] Feature Name

## Intent
One sentence — why this feature exists for the user.

## Flow

**Trigger:** [what starts this feature]

**Happy Path:**
1. **User:** [action]
2. **System:** [response]
...

**Error Paths:**
- [condition] → [what happens]

**Post-conditions:** [what is true after success]

## Preconditions
- [what must already be true]

## Acceptance Criteria
- [ ] [specific, testable statement]
- [ ] [error case with exact text/behavior]
- [ ] [edge case]
- [ ] [empty state]

## UI / UX Behavior
Screen: `ai_docs/screens/screen-name.md`
- [concrete state descriptions]
- [exact button/label texts]
- [transitions]

## Data Contract
```typescript
interface RequestName {
  field: type;
}

interface ResponseName {
  field: type;
}
```

## Out of Scope
- [what is explicitly NOT in this feature]

## Technical Notes
- [external APIs, services, constraints]

## Related
- `[F-XXX] Related feature`
- `ai_docs/screens/screen-name.md`
```

### Step 4 — Back-link features in screen files

For every feature that references a screen (`ai_docs/screens/screen-name.md`):

1. Open that screen file.
2. Find or create a `## Features` section at the very end of the file.
3. Add a line for this feature if it's not already there:

```markdown
## Features

- [`[F-XXX] Feature Name`](../features/F-XXX-kebab-name.md) — one-line intent
```

Rules:
- If the `## Features` section already exists — append to it, do not replace it.
- If the screen file does not exist yet — skip this step for that screen (do not create the screen file).
- One line per feature. Do not duplicate if the feature is already listed.
- Use a relative path from `ai_docs/screens/` to `ai_docs/features/`.

### Step 5 — Update the index

Update (or create) `ai_docs/features/README.md` with a table row for each generated feature:

```markdown
| [F-XXX](F-XXX-kebab-name.md) | Feature Name | ✅ MVP | One-line description |
```

If the file already exists, append new rows — do not remove existing ones.

---

## Quality Rules

### Flow — sequence, not conditions
Flow describes *order*: who does what and when.
ACs describe *constraints*: what must be true.
Never put testable conditions only in Flow. Never put sequencing only in ACs.

### Acceptance Criteria must be testable
Every AC item must be checkable by a QA engineer or automated test.

❌ Bad: `- [ ] File upload works correctly`
✅ Good: `- [ ] File > 20MB → toast "File too large (max 20 MB)", upload does not start`

### Error Paths must be exhaustive
For every feature, explicitly cover:
- Network error
- Invalid input / unsupported format
- Expired session / unauthenticated
- Empty state (no data yet)
- Insufficient permissions or quota

### Out of Scope is mandatory
Every feature file must have at least 2 items in Out of Scope. If you can't think of any — look for related features in the input and reference them.

### Data Contract — always include
Even if the API doesn't exist yet. TypeScript interfaces prevent the implementing agent from inventing its own data shapes. Include both request and response.

### Screen references — always include
If the input contains a screen wireframe, reference it as `ai_docs/screens/screen-name.md`. If no wireframe was provided, still name the expected file path so it's clear where it should go.

### Language
Write feature files in the same language as the input (Russian input → Russian files, English input → English files). Feature IDs (`F-XXX`) are always language-neutral.

---

## Statuses

Assign a status to each feature based on context clues in the input:
- `✅ MVP` — core functionality, no indication it's deferred
- `⏳ Next` — explicitly marked as "next iteration", "v2", "future", etc.
- `🚧 In Progress` — only if the input says it's currently being built

---

## Output

1. Create all `ai_docs/features/F-XXX-*.md` files
2. Back-link each feature in the corresponding screen file (`## Features` section at the end)
3. Create or update `ai_docs/features/README.md`
4. After all files are written, print a short summary:

```
Generated N feature files:
- F-XXX Feature Name → ai_docs/screens/screen-name.md (back-linked)
- F-XXX Feature Name → screen file not found, skipped
...

Updated: ai_docs/features/README.md
```

Do not print file contents in the summary. Do not add any explanation beyond the summary.

---

Start now. Read the input, identify features, check existing numbering, generate files.
