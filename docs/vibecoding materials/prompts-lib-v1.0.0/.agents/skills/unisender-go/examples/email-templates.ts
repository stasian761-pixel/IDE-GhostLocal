/**
 * Типобезопасные отправители конкретных типов писем.
 *
 * Куда положить: src/server/email/transactional.ts
 *
 * Эти функции вызываются из бизнес-логики (после регистрации, после оплаты
 * заказа и т.д.) — а НЕ из tRPC напрямую от клиента.
 *
 * Каждая функция:
 *   1. Знает свой тип (welcome, password reset, ...).
 *   2. Имеет узко-типизированный context.
 *   3. Внутри определяет templateId, idempotence_key, нужный ли трекинг ссылок.
 *
 * Это даёт два преимущества:
 *   - Невозможно случайно отправить welcome-email с пустым именем.
 *   - Легко рефакторить: тип шаблона в одном месте, использования
 *     отлавливает компилятор.
 */

import { unisenderGo } from "@/server/unisender-go/client";
import { env } from "@/env";

const FROM = {
  from_email: env.UNISENDER_GO_FROM_EMAIL,
  from_name: env.UNISENDER_GO_FROM_NAME,
  reply_to: env.UNISENDER_GO_REPLY_TO,
  reply_to_name: env.UNISENDER_GO_REPLY_TO_NAME,
};

// ─── 1. Welcome email после регистрации ─────────────────────────────────────

export async function sendWelcomeEmail(args: {
  userId: string;
  email: string;
  name: string;
  confirmUrl: string;
}) {
  return unisenderGo.send({
    ...FROM,
    recipients: [{
      email: args.email,
      substitutions: {
        to_name: args.name,
        confirm_url: args.confirmUrl,
      },
      metadata: {
        user_id: args.userId,
        type: "welcome",
      },
    }],
    subject: "Добро пожаловать, {{to_name}}!",
    template_id: env.UNISENDER_TEMPLATE_WELCOME,
    template_engine: "simple",
    global_metadata: { campaign_id: "transactional:welcome" },
    tags: ["transactional", "welcome"],
    idempotence_key: `welcome:${args.userId}`,
  });
}

// ─── 2. Magic link / email verification ─────────────────────────────────────

export async function sendEmailVerification(args: {
  email: string;
  verifyUrl: string;
}) {
  return unisenderGo.send({
    ...FROM,
    recipients: [{
      email: args.email,
      substitutions: { verify_url: args.verifyUrl },
      metadata: { type: "email_verification" },
    }],
    subject: "Подтвердите email",
    template_id: env.UNISENDER_TEMPLATE_EMAIL_VERIFY,
    template_engine: "simple",
    global_metadata: { campaign_id: "transactional:verify" },
    tags: ["transactional", "verify"],
    // ОБЯЗАТЕЛЬНО отключаем трекинг — иначе одноразовая ссылка сгорит
    track_links: 0,
    // Защита от спама "запросов на верификацию": не чаще 1 раза в минуту
    idempotence_key: `verify:${args.email}:${Math.floor(Date.now() / 60_000)}`,
  });
}

// ─── 3. Password reset ──────────────────────────────────────────────────────

export async function sendPasswordReset(args: {
  email: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
}) {
  return unisenderGo.send({
    ...FROM,
    recipients: [{
      email: args.email,
      substitutions: {
        to_name: args.name,
        reset_url: args.resetUrl,
        expires_in: String(args.expiresInMinutes),
      },
      metadata: { type: "password_reset" },
    }],
    subject: "Восстановление пароля",
    template_id: env.UNISENDER_TEMPLATE_PASSWORD_RESET,
    template_engine: "simple",
    global_metadata: { campaign_id: "transactional:pwreset" },
    tags: ["transactional", "password-reset"],
    track_links: 0, // одноразовый токен в ссылке
    idempotence_key: `pwreset:${args.email}:${Math.floor(Date.now() / 60_000)}`,
  });
}

// ─── 4. Order confirmation ──────────────────────────────────────────────────

export async function sendOrderConfirmation(args: {
  userId: string;
  email: string;
  customerName: string;
  orderId: string;
  orderTotalRub: number;
  items: Array<{ name: string; price: number; quantity: number }>;
}) {
  return unisenderGo.send({
    ...FROM,
    recipients: [{
      email: args.email,
      substitutions: {
        to_name: args.customerName,
        order_id: args.orderId,
        order_total: args.orderTotalRub.toLocaleString("ru-RU"),
      },
      metadata: {
        user_id: args.userId,
        order_id: args.orderId,
        type: "order_confirmation",
      },
    }],
    subject: "Заказ #{{order_id}} принят",
    // Для шаблонов со списком товаров — нужен velocity
    template_id: env.UNISENDER_TEMPLATE_ORDER,
    template_engine: "velocity",
    global_substitutions: {
      items: JSON.stringify(args.items), // или передавай как объект
    },
    global_metadata: {
      campaign_id: "transactional:order",
      order_id: args.orderId,
    },
    tags: ["transactional", "order"],
    idempotence_key: `order:${args.orderId}:confirm`,
  });
}

// ─── 5. Password changed (нотификация безопасности) ─────────────────────────

export async function sendPasswordChangedNotification(args: {
  userId: string;
  email: string;
  name: string;
  changedAt: Date;
  ip: string;
}) {
  return unisenderGo.send({
    ...FROM,
    recipients: [{
      email: args.email,
      substitutions: {
        to_name: args.name,
        changed_at: args.changedAt.toLocaleString("ru-RU"),
        ip: args.ip,
      },
      metadata: { user_id: args.userId, type: "password_changed" },
    }],
    subject: "Пароль изменён",
    template_id: env.UNISENDER_TEMPLATE_PWD_CHANGED,
    template_engine: "simple",
    global_metadata: { campaign_id: "transactional:security" },
    tags: ["transactional", "security"],
    // Без idempotence — каждое изменение пароля должно прислать новое письмо
  });
}

// ─── 6. Простой текстовый fallback без шаблона ──────────────────────────────

/**
 * Когда шаблона нет (например, ранний прототип) — отправляем inline HTML.
 * Не для продакшна — лучше всегда через template_id.
 */
export async function sendPlainEmail(args: {
  to: string;
  subject: string;
  html: string;
  plaintext: string;
  tags?: string[];
}) {
  return unisenderGo.send({
    ...FROM,
    recipients: [{ email: args.to }],
    subject: args.subject,
    body: { html: args.html, plaintext: args.plaintext },
    template_engine: "simple",
    tags: args.tags ?? ["transactional"],
  });
}
