# Prompt: Configure Inngest for Production

Use this prompt as-is when onboarding an AI agent to configure Inngest for production in any TypeScript web app (Next.js, tRPC, Prisma, Docker).

---

## Prompt

You are setting up **Inngest for production** in this project. The project uses self-hosted Inngest running in Docker. Your goal is to make the setup reliable, crash-safe, and consistent.

Follow these steps in order. Read the relevant files before editing. Do not skip any step.

---

### Step 1 — Explore the current Inngest setup

Read and understand:
- `docker-compose.yml` — find the `inngest` service, check if it has a `volumes:` section and what `command:` it uses
- The Inngest client file (typically `src/inngest/client.ts` or `lib/inngest.ts`)
- The Inngest functions index (typically `src/inngest/index.ts` or similar) — list all registered functions
- The Inngest route handler (typically `src/app/api/inngest/route.ts`)
- All existing Inngest function files in `src/inngest/functions/`
- The Prisma schema (`prisma/schema.prisma`) — understand the subscription/billing fields: plan, subscriptionStatus, nextBillingDate, and any payment history model

Report back what you found before making any changes.

---

### Step 2 — Configure Inngest to use external PostgreSQL

**Why:** By default, self-hosted Inngest stores state in an ephemeral in-memory SQLite. Any container restart (deploy, crash) destroys all in-flight jobs — sleeping retries, pending AI tasks, cron state. External PostgreSQL survives server crashes.

**Rule:** Use a **separate database** for Inngest, not the app's main database. Inngest creates its own tables via its own migrations. If you share the database, `prisma migrate reset` or `prisma db push --force-reset` will destroy Inngest state. Schema drift detectors will also complain about unknown tables.

**Changes to make:**

In `docker-compose.yml`, update the `inngest` service:
```yaml
inngest:
  image: inngest/inngest:latest
  command: inngest start --postgres-uri ${INNGEST_DATABASE_URL}
  restart: unless-stopped
  ports:
    - "127.0.0.1:8288:8288"
  environment:
    INNGEST_EVENT_KEY: ${INNGEST_EVENT_KEY}
    INNGEST_SIGNING_KEY: ${INNGEST_SIGNING_KEY}
    INNGEST_DATABASE_URL: ${INNGEST_DATABASE_URL}
```

Do NOT add a `volumes:` section — PostgreSQL replaces the need for it.

**Why `127.0.0.1:8288:8288`:** Binding to `127.0.0.1` exposes the Inngest Dashboard and API only on localhost — not to the public internet. Without this binding, port 8288 would be accessible from outside the server. The app container reaches Inngest via the internal Docker network, so the port binding is only needed for local dashboard access via SSH tunnel (`ssh -L 8288:localhost:8288 user@server`).

Add `INNGEST_DATABASE_URL` to `.env.example` (or whatever env template exists) with a comment:
```
# Separate PostgreSQL database for Inngest state (do NOT reuse DATABASE_URL)
INNGEST_DATABASE_URL=postgresql://user:pass@host:5432/appname_inngest
```

Do NOT set the actual value — leave it for the developer to fill in.

---

### Step 3 — Add startup reconciliation function

**Why:** After a server crash, Inngest loses its in-flight state. But the app database (PostgreSQL) still has the ground truth of what should have happened. The reconciliation function reads the database on every app startup and re-triggers or corrects anything that was missed.

**Trigger:** Inngest fires the system event `inngest/function.sync` every time the app registers its functions — i.e., on every deploy and restart. This is the correct hook for reconciliation.

**How to decide what to reconcile:**

Read all existing Inngest function files. For each function, ask: *"What DB state would be left behind if this function was interrupted or never ran?"* That state is what needs to be reconciled on startup.

Common patterns to look for and handle:

- **Recurring billing cron** — are there users whose `nextBillingDate` is in the past and subscription is active? They missed a charge. Re-trigger the charge event for them.
- **Subscription cancellation state machine** — are there users in a "canceling" status whose billing period has now ended? They should be downgraded to the free tier. Do it directly in the DB.
- **Pending payment records** — are there payment records stuck in `pending` status for more than N hours? The webhook likely never arrived. Mark them `failed`.
- **Queued AI jobs** — are there records with a status like `queued` or `processing` that are older than the expected max processing time? Re-trigger the analysis event or mark them as `failed`.
- **Pending email jobs** — are there notification or email records that were created but never sent? Re-trigger the send event.
- **Scheduled reminders** — are there upcoming deadlines or billing dates where the reminder was never sent? Re-trigger the remind event.

Only add a reconciliation step if the corresponding Inngest function actually exists in this project. Do not add generic steps for things that are not implemented.

Create a new file `src/inngest/functions/startup-reconcile.ts` (adjust path to match project conventions). Structure it as one `step.run()` per reconciliation concern, with descriptive step IDs:

```typescript
import { db } from "@/lib/db"; // adjust import path
import { inngest } from "../client"; // adjust import path

export const startupReconcile = inngest.createFunction(
  { id: "startup-reconcile" },
  { event: "inngest/function.sync" },
  async ({ step }) => {
    // Add one step per concern derived from reading the existing Inngest functions.
    // Use actual model names, field names, and enum values from prisma/schema.prisma.
    // Each step should be idempotent — safe to run even if nothing needs fixing.
  }
);
```

**Critical:** Derive the reconciliation steps by reading the actual Inngest function files and the Prisma schema. Do not invent steps for processes that do not exist in this project.

---

### Step 4 — Register the new function

Find the file that exports the `functions` array passed to the Inngest serve handler (typically `src/inngest/index.ts`). Add `startupReconcile` to the array.

---

### Step 5 — Handle the billing.charge.overdue event (if billing exists)

The reconciliation function dispatches a `billing.charge.overdue` event with `{ userIds: string[] }`. 

Check if there is already a function listening to this event. If not, either:
- Add a listener in the existing billing charge function, OR
- Create a new Inngest function that filters the existing billing-charge logic to only process the given `userIds`

Do not leave the event unhandled.

---

### Step 6 — Verify

After making all changes, confirm:

1. `docker-compose.yml` inngest service uses `--postgres-uri ${INNGEST_DATABASE_URL}` in the command
2. No `volumes:` on the inngest service
3. The `ports` section is `- "127.0.0.1:8288:8288"` (not `0.0.0.0` or bare `8288:8288`)
3. `INNGEST_DATABASE_URL` is in the env template with a comment that it must be a separate database
4. `startup-reconcile.ts` exists, is registered in the functions array, and all model/field names match the actual Prisma schema
5. The `billing.charge.overdue` event is handled somewhere

Report a summary of every file changed and why.
