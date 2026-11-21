/**
 * Webhook-обработчик для Next.js App Router.
 *
 * Куда положить: src/app/api/unisender-webhook/route.ts
 *
 * Прежде чем оно начнёт работать, надо зарегистрировать webhook через API:
 *
 *   await unisenderGo.webhookSet({
 *     url: "https://your-app.com/api/unisender-webhook",
 *     delivery_info: 1,
 *     events: {
 *       spam_block: ["*"],
 *       email_status: ["delivered", "opened", "clicked", "unsubscribed",
 *                      "subscribed", "soft_bounced", "hard_bounced", "spam"],
 *     },
 *   });
 *
 * Также Unisender Go при `webhook/set` делает GET-запрос на URL и ждёт 200.
 * Поэтому GET-handler здесь возвращает 200.
 */

import { NextResponse } from "next/server";
import { env } from "@/env";
import { db } from "@/server/db";
import { verifyWebhookSignature } from "@/server/unisender-go/client";

// Next.js App Router: гарантируем что route динамический
// (иначе при build-time может пытаться пререндерить).
export const dynamic = "force-dynamic";
export const runtime = "nodejs"; // crypto.createHash — не Edge

// Опциональная проверка GET (Unisender Go дёргает при `webhook/set`)
export async function GET() {
  return new Response("OK", { status: 200 });
}

export async function POST(request: Request) {
  // Должен отвечать 200 в течение 3 секунд. Тяжёлую запись — в очередь.
  // В простом случае: read raw → verify → parse → bulk insert.

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch (err) {
    console.error("[unisender-webhook] failed to read body", err);
    return new Response("Bad Request", { status: 400 });
  }

  // 1. Проверка подписи
  if (!verifyWebhookSignature(rawBody, env.UNISENDER_GO_API_KEY)) {
    console.warn("[unisender-webhook] invalid signature");
    return new Response("Forbidden", { status: 403 });
  }

  // 2. Парсинг JSON
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(rawBody) as WebhookPayload;
  } catch (err) {
    console.error("[unisender-webhook] invalid JSON", err);
    return new Response("Bad Request", { status: 400 });
  }

  // 3. Обработка событий
  try {
    await processEvents(payload);
  } catch (err) {
    // Если упало — лучше всё равно вернуть 200, чтобы Unisender Go не ретраил
    // вечно одну и ту же проблему. Зато ЗАЛОГИРУЙ как critical.
    console.error("[unisender-webhook] processing failed", err, payload);
    // Если нужно ретрая — верни 500. Но осторожно: после 24h неуспехов webhook отключится.
  }

  // 4. Быстрый 200
  return NextResponse.json({ ok: true });
}

// ============================================================================
// Типы Unisender Go webhook payload
// ============================================================================

interface WebhookPayload {
  auth: string;
  events_by_user: Array<{
    user_id: number;
    project_id?: string;
    project_name?: string;
    events: WebhookEvent[];
  }>;
}

type WebhookEvent = EmailStatusEvent | SpamBlockEvent;

interface EmailStatusEvent {
  event_name: "transactional_email_status";
  event_data: {
    job_id: string;
    email: string;
    status:
      | "accepted" | "sent" | "delivered" | "opened" | "clicked"
      | "unsubscribed" | "subscribed" | "soft_bounced" | "hard_bounced" | "spam";
    event_time: string; // "YYYY-MM-DD HH:mm:ss" UTC
    metadata?: Record<string, string>;
    url?: string;
    delivery_info?: {
      delivery_status?: string;
      destination_response?: string;
      user_agent?: string;
      ip?: string;
    };
  };
}

interface SpamBlockEvent {
  event_name: "transactional_spam_block";
  event_data: {
    block_time: string;
    block_type: "one_smtp" | "many_smtp";
    domain: string;
    SMTP_blocks_count: number;
    domain_status: "blocked" | "unblocked";
  };
}

// ============================================================================
// Обработка
// ============================================================================

async function processEvents(payload: WebhookPayload): Promise<void> {
  const eventsToInsert: Array<Parameters<typeof db.emailEvent.create>[0]["data"]> = [];
  const suppressionUpdates: Array<{ email: string; cause: string }> = [];

  for (const userBlock of payload.events_by_user) {
    for (const event of userBlock.events) {
      if (event.event_name === "transactional_email_status") {
        const d = event.event_data;

        eventsToInsert.push({
          jobId: d.job_id,
          email: d.email,
          status: d.status,
          eventTime: parseUtc(d.event_time),
          campaignId: d.metadata?.campaign_id,
          userId: d.metadata?.user_id,
          templateId: d.metadata?.template_id,
          metadata: (d.metadata ?? {}) as Record<string, string>,
          url: d.url,
          deliveryStatus: d.delivery_info?.delivery_status,
          destinationResponse: d.delivery_info?.destination_response,
          userAgent: d.delivery_info?.user_agent,
          ip: d.delivery_info?.ip,
        });

        // Поддерживаем актуальность suppression-кэша
        if (d.status === "unsubscribed") {
          suppressionUpdates.push({ email: d.email, cause: "unsubscribed" });
        } else if (d.status === "hard_bounced") {
          suppressionUpdates.push({ email: d.email, cause: "hard_bounced" });
        } else if (d.status === "spam") {
          suppressionUpdates.push({ email: d.email, cause: "complained" });
        } else if (d.status === "subscribed") {
          // Снимаем отписку при resubscribe
          suppressionUpdates.push({ email: d.email, cause: "__resubscribed__" });
        }
      } else if (event.event_name === "transactional_spam_block") {
        // Алерт в Slack / отдельная таблица. Здесь — просто лог.
        console.warn("[unisender-webhook] spam block", event.event_data);
      }
    }
  }

  // Bulk-вставка событий. Идемпотентность через unique constraint
  // (jobId, email, status, eventTime).
  if (eventsToInsert.length > 0) {
    await db.emailEvent.createMany({
      data: eventsToInsert,
      skipDuplicates: true,
    });
  }

  // Обновляем suppression
  await Promise.all(
    suppressionUpdates.map(async ({ email, cause }) => {
      if (cause === "__resubscribed__") {
        await db.emailSuppression.updateMany({
          where: { email },
          data: { active: false, unsuppressedAt: new Date() },
        });
        return;
      }
      await db.emailSuppression.upsert({
        where: { email },
        create: { email, cause, source: "subscriber", active: true },
        update: { active: true, lastUpdatedAt: new Date(), cause },
      });
    }),
  );
}

function parseUtc(s: string): Date {
  // "YYYY-MM-DD HH:mm:ss" в UTC
  return new Date(s.replace(" ", "T") + "Z");
}
