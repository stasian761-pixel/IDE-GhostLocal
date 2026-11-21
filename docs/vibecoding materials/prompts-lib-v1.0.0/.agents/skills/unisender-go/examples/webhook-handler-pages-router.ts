/**
 * Webhook-обработчик для Next.js Pages Router (legacy).
 *
 * Куда положить: src/pages/api/unisender-webhook.ts
 *
 * Принципы те же, что в App Router-версии, но:
 * - Нужно отключить встроенный body parser (`config.api.bodyParser=false`),
 *   чтобы получить СЫРОЙ body для проверки подписи.
 * - Используется NextApiRequest / NextApiResponse.
 */

import type { NextApiRequest, NextApiResponse } from "next";
import { env } from "@/env";
import { db } from "@/server/db";
import { verifyWebhookSignature } from "@/server/unisender-go/client";

// Отключаем body parser — нам нужен сырой body
export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  // GET — Unisender Go проверяет URL при webhook/set
  if (req.method === "GET") {
    return res.status(200).send("OK");
  }

  if (req.method !== "POST") {
    return res.status(405).end();
  }

  // 1. Читаем сырой body
  let rawBody: string;
  try {
    rawBody = await readRawBody(req);
  } catch (err) {
    console.error("[unisender-webhook] failed to read body", err);
    return res.status(400).end();
  }

  // 2. Проверка подписи
  if (!verifyWebhookSignature(rawBody, env.UNISENDER_GO_API_KEY)) {
    console.warn("[unisender-webhook] invalid signature");
    return res.status(403).end();
  }

  // 3. Парсинг
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(rawBody) as WebhookPayload;
  } catch (err) {
    console.error("[unisender-webhook] invalid JSON", err);
    return res.status(400).end();
  }

  // 4. Обработка (тяжёлое — в очередь!)
  try {
    await processEvents(payload);
  } catch (err) {
    console.error("[unisender-webhook] processing failed", err, payload);
    // Лучше вернуть 200, иначе через 24h неудач webhook отключится
  }

  return res.status(200).json({ ok: true });
}

// ============================================================================
// Утилиты
// ============================================================================

function readRawBody(req: NextApiRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
    // Защита от слишком большого body (>2 МБ — точно атака)
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > 2 * 1024 * 1024) {
        reject(new Error("Body too large"));
        req.destroy();
      }
    });
  });
}

interface WebhookPayload {
  auth: string;
  events_by_user: Array<{
    user_id: number;
    project_id?: string;
    project_name?: string;
    events: Array<EmailStatusEvent | SpamBlockEvent>;
  }>;
}

interface EmailStatusEvent {
  event_name: "transactional_email_status";
  event_data: {
    job_id: string;
    email: string;
    status: string;
    event_time: string;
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
    block_type: string;
    domain: string;
    SMTP_blocks_count: number;
    domain_status: string;
  };
}

async function processEvents(payload: WebhookPayload): Promise<void> {
  const events: Array<Parameters<typeof db.emailEvent.create>[0]["data"]> = [];
  const suppressions: Array<{ email: string; cause: string }> = [];

  for (const ub of payload.events_by_user) {
    for (const ev of ub.events) {
      if (ev.event_name !== "transactional_email_status") continue;
      const d = ev.event_data;

      events.push({
        jobId: d.job_id,
        email: d.email,
        status: d.status,
        eventTime: new Date(d.event_time.replace(" ", "T") + "Z"),
        campaignId: d.metadata?.campaign_id,
        userId: d.metadata?.user_id,
        metadata: (d.metadata ?? {}) as Record<string, string>,
        url: d.url,
        deliveryStatus: d.delivery_info?.delivery_status,
        destinationResponse: d.delivery_info?.destination_response,
        userAgent: d.delivery_info?.user_agent,
        ip: d.delivery_info?.ip,
      });

      if (d.status === "unsubscribed") suppressions.push({ email: d.email, cause: "unsubscribed" });
      if (d.status === "hard_bounced") suppressions.push({ email: d.email, cause: "hard_bounced" });
      if (d.status === "spam") suppressions.push({ email: d.email, cause: "complained" });
    }
  }

  if (events.length > 0) {
    await db.emailEvent.createMany({ data: events, skipDuplicates: true });
  }

  await Promise.all(
    suppressions.map(({ email, cause }) =>
      db.emailSuppression.upsert({
        where: { email },
        create: { email, cause, source: "subscriber", active: true },
        update: { active: true, cause, lastUpdatedAt: new Date() },
      }),
    ),
  );
}
