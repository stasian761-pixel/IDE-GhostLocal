/**
 * tRPC-роутер для отправки писем через Unisender Go.
 *
 * Куда положить: src/server/api/routers/email.ts
 *
 * Не забудь зарегистрировать в src/server/api/root.ts:
 *
 *   import { emailRouter } from "./routers/email";
 *
 *   export const appRouter = createTRPCRouter({
 *     ...,
 *     email: emailRouter,
 *   });
 *
 * Не давай клиенту вызывать `email.send` напрямую — только админам.
 * Для пользовательских триггеров отправляй из server-action / event-handler.
 */

import { z } from "zod";
import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  protectedProcedure,
  adminProcedure, // если есть в твоём проекте; иначе создай
} from "@/server/api/trpc";
import { db } from "@/server/db";
import { unisenderGo, UnisenderGoError } from "@/server/unisender-go/client";

// Схема единичного получателя
const recipientSchema = z.object({
  email: z.string().email(),
  substitutions: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  metadata: z.record(z.string().max(1024)).optional(),
});

// Схема — для типобезопасного transactional sendTransactional
const transactionalTypeSchema = z.enum([
  "welcome",
  "passwordReset",
  "orderConfirmation",
  "passwordChanged",
  "emailVerification",
]);

export const emailRouter = createTRPCRouter({
  // ─── Произвольная отправка (admin only) ─────────────────────────────────
  send: adminProcedure
    .input(
      z.object({
        recipients: z.array(recipientSchema).min(1).max(500),
        subject: z.string().min(1).max(200),
        html: z.string().optional(),
        plaintext: z.string().optional(),
        fromEmail: z.string().email().optional(),
        fromName: z.string().optional(),
        replyTo: z.string().email().optional(),
        tags: z.array(z.string().max(50)).max(4).optional(),
        templateId: z.string().uuid().optional(),
        templateEngine: z.enum(["simple", "velocity", "liquid", "none"]).optional(),
        globalSubstitutions: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
        campaignId: z.string().optional(),
        idempotenceKey: z.string().max(64).optional(),
        sendAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/).optional(), // UTC
      }).refine((d) => d.html || d.plaintext || d.templateId, {
        message: "One of html, plaintext or templateId is required",
      }),
    )
    .mutation(async ({ input, ctx }) => {
      try {
        const result = await unisenderGo.send({
          recipients: input.recipients,
          subject: input.subject,
          body: {
            html: input.html,
            plaintext: input.plaintext,
          },
          from_email: input.fromEmail,
          from_name: input.fromName,
          reply_to: input.replyTo,
          template_id: input.templateId,
          template_engine: input.templateEngine ?? "simple",
          global_substitutions: input.globalSubstitutions,
          global_metadata: input.campaignId ? { campaign_id: input.campaignId } : undefined,
          tags: input.tags,
          idempotence_key: input.idempotenceKey,
          options: input.sendAt ? { send_at: input.sendAt } : undefined,
        });

        // Сохраняем факт отправки в БД
        await db.emailDelivery.create({
          data: {
            jobId: result.job_id,
            recipients: result.emails,
            failedEmails: (result.failed_emails ?? {}) as Record<string, string>,
            templateId: input.templateId,
            campaignId: input.campaignId,
            tags: input.tags ?? [],
            subject: input.subject,
            fromEmail: input.fromEmail ?? "",
            fromName: input.fromName,
            triggeredBy: ctx.session.user.id,
            idempotencyKey: input.idempotenceKey,
          },
        });

        return {
          jobId: result.job_id,
          accepted: result.emails,
          rejected: result.failed_emails ?? {},
        };
      } catch (err) {
        throw mapToTRPCError(err);
      }
    }),

  // ─── Типизированный transactional (с фиксированными шаблонами) ──────────
  sendTransactional: protectedProcedure
    .input(
      z.object({
        type: transactionalTypeSchema,
        to: z.string().email(),
        // Контекст — узко-типизирован под каждый type через discriminated union
        // здесь упрощённо: произвольный объект подстановок.
        context: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      // Можно держать таблицу шаблонов в БД или захардкодить
      const tplConfig = TRANSACTIONAL_TEMPLATES[input.type];
      if (!tplConfig) {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Unknown template ${input.type}` });
      }

      try {
        const result = await unisenderGo.send({
          recipients: [{
            email: input.to,
            substitutions: { ...tplConfig.defaultSubstitutions, ...input.context },
            metadata: {
              user_id: ctx.session.user.id,
              type: input.type,
            },
          }],
          subject: tplConfig.subject,
          template_id: tplConfig.templateId,
          template_engine: "simple",
          tags: ["transactional", input.type],
          global_metadata: {
            campaign_id: `transactional:${input.type}`,
          },
          idempotence_key: tplConfig.makeIdempotenceKey?.(input.to, ctx.session.user.id, input.context),
          // Для magic-link и password-reset — обязательно отключаем трекинг
          track_links: tplConfig.disableLinkTracking ? 0 : 1,
        });

        return { jobId: result.job_id };
      } catch (err) {
        throw mapToTRPCError(err);
      }
    }),

  // ─── Получить статус письма по jobId ─────────────────────────────────────
  getStatus: protectedProcedure
    .input(z.object({ jobId: z.string() }))
    .query(async ({ input, ctx }) => {
      // Последнее событие по job_id для текущего юзера
      const events = await db.emailEvent.findMany({
        where: {
          jobId: input.jobId,
          // Безопасность: либо юзер админ, либо письмо отправляли ему
          ...(ctx.session.user.role !== "admin" && {
            OR: [
              { userId: ctx.session.user.id },
              { email: ctx.session.user.email ?? "__never__" },
            ],
          }),
        },
        orderBy: { eventTime: "desc" },
      });

      if (events.length === 0) {
        // job_id есть в EmailDelivery?
        const delivery = await db.emailDelivery.findUnique({ where: { jobId: input.jobId } });
        if (!delivery) {
          throw new TRPCError({ code: "NOT_FOUND" });
        }
        return {
          jobId: input.jobId,
          lastStatus: "accepted" as const,
          recipients: delivery.recipients,
          history: [],
        };
      }

      return {
        jobId: input.jobId,
        lastStatus: events[0].status,
        recipients: [...new Set(events.map((e) => e.email))],
        history: events.map((e) => ({
          email: e.email,
          status: e.status,
          eventTime: e.eventTime,
          deliveryStatus: e.deliveryStatus,
          url: e.url,
        })),
      };
    }),

  // ─── Проверить, не отписан ли email ──────────────────────────────────────
  isSuppressed: protectedProcedure
    .input(z.object({ email: z.string().email() }))
    .query(async ({ input }) => {
      // Сначала локальный кэш
      const cached = await db.emailSuppression.findUnique({ where: { email: input.email } });
      if (cached?.active) {
        return { suppressed: true, cause: cached.cause, source: cached.source };
      }
      // Можно дёрнуть API для свежих данных, но это +RTT, обычно кэш достаточен
      return { suppressed: false };
    }),
});

// ============================================================================
// Конфиг шаблонов
// ============================================================================

interface TransactionalTemplateConfig {
  templateId: string;
  subject: string;
  defaultSubstitutions?: Record<string, string>;
  disableLinkTracking?: boolean;
  /** Сделать ключ идемпотентности из контекста */
  makeIdempotenceKey?: (
    to: string,
    userId: string,
    context: Record<string, unknown>,
  ) => string;
}

// Заполни templateId после `template/set` или вынеси в env
const TRANSACTIONAL_TEMPLATES: Record<
  z.infer<typeof transactionalTypeSchema>,
  TransactionalTemplateConfig
> = {
  welcome: {
    templateId: process.env.UNISENDER_TEMPLATE_WELCOME ?? "",
    subject: "Добро пожаловать, {{to_name}}!",
    makeIdempotenceKey: (_to, userId) => `welcome:${userId}`,
  },
  passwordReset: {
    templateId: process.env.UNISENDER_TEMPLATE_PASSWORD_RESET ?? "",
    subject: "Восстановление пароля",
    disableLinkTracking: true, // magic-link логика
    makeIdempotenceKey: (to) =>
      `pwreset:${to}:${Math.floor(Date.now() / 60_000)}`, // не чаще раза в минуту
  },
  orderConfirmation: {
    templateId: process.env.UNISENDER_TEMPLATE_ORDER ?? "",
    subject: "Заказ #{{order_id}} принят",
    makeIdempotenceKey: (_to, _userId, ctx) =>
      `order:${ctx.order_id}:confirm`,
  },
  passwordChanged: {
    templateId: process.env.UNISENDER_TEMPLATE_PWD_CHANGED ?? "",
    subject: "Пароль успешно изменён",
  },
  emailVerification: {
    templateId: process.env.UNISENDER_TEMPLATE_EMAIL_VERIFY ?? "",
    subject: "Подтвердите email",
    disableLinkTracking: true,
    makeIdempotenceKey: (to) =>
      `verify:${to}:${Math.floor(Date.now() / 60_000)}`,
  },
};

// ============================================================================
// Маппинг ошибок Unisender Go → TRPCError
// ============================================================================

function mapToTRPCError(err: unknown): TRPCError {
  if (err instanceof UnisenderGoError) {
    // Auth / config
    if ([101, 102, 105, 106, 215, 902, 903, 905].includes(err.code)) {
      return new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: `Email service misconfigured: ${err.message}`,
        cause: err,
      });
    }
    // Bad input
    if (err.code >= 200 && err.code < 300) {
      return new TRPCError({
        code: "BAD_REQUEST",
        message: err.message,
        cause: err,
      });
    }
    // Дневной лимит
    if (err.code === 901 || err.code === 902) {
      return new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: `Daily email limit reached: ${err.message}`,
        cause: err,
      });
    }
    return new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: err.message,
      cause: err,
    });
  }
  if (err instanceof TRPCError) return err;
  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message: err instanceof Error ? err.message : "Unknown email error",
    cause: err,
  });
}
