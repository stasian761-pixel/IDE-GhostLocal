/**
 * Типизированный клиент Unisender Go Web API.
 *
 * Куда положить: src/server/unisender-go/client.ts
 *
 * Использует только встроенный fetch (Node.js 18+, Edge, Bun). Никаких
 * сторонних SDK — официального TypeScript-клиента для Unisender Go не
 * существует, а пакеты `unisender`, `unisender-node`, `unisender-api` —
 * для ДРУГОГО продукта (обычный Unisender), не для Go.
 */

import "server-only"; // Запрет импорта в client-bundle Next.js
import crypto from "node:crypto";
import { env } from "@/env"; // т3 stack — типизированный env

// ============================================================================
// Типы запросов / ответов
// ============================================================================

export type SubstitutionValue = string | number | boolean | null;
export type Substitutions = Record<string, SubstitutionValue>;
export type Metadata = Record<string, string>;

export interface Recipient {
  email: string;
  substitutions?: Substitutions;
  metadata?: Metadata;
}

export interface Attachment {
  /** MIME-тип. "application/pdf", "image/png", "application/octet-stream" если не уверен. */
  type: string;
  /** Имя файла "report.pdf". Без символа '/'. Уникально среди вложений. */
  name: string;
  /** Содержимое в base64. Макс 7 МБ (9 786 710 байт в base64). */
  content: string;
}

export type TemplateEngine = "simple" | "velocity" | "liquid" | "none";

export type UnsubscribeLanguage =
  | "be" | "de" | "en" | "es" | "fr"
  | "it" | "pl" | "pt" | "ru" | "ua" | "kz";

export interface EmailSendMessage {
  recipients: Recipient[];
  subject: string;
  /**
   * Тело письма. Опционально, если задан `template_id` — body берётся из шаблона.
   * Если `template_id` НЕ задан — обязательно должен присутствовать хотя бы
   * один из `html` / `plaintext`. (Это валидирует сервер Unisender Go.)
   */
  body?: {
    html?: string;
    plaintext?: string;
    amp?: string;
  };
  from_email?: string;
  from_name?: string;
  reply_to?: string;
  reply_to_name?: string;

  template_id?: string;
  template_engine?: TemplateEngine;
  global_language?: UnsubscribeLanguage;
  global_substitutions?: Substitutions;
  global_metadata?: Metadata;

  tags?: string[];
  track_links?: 0 | 1;
  track_read?: 0 | 1;
  skip_unsubscribe?: 0 | 1;
  idempotence_key?: string;

  bypass_global?: 0 | 1;
  bypass_unavailable?: 0 | 1;
  bypass_unsubscribed?: 0 | 1;
  bypass_complained?: 0 | 1;

  headers?: Record<string, string>;
  attachments?: Attachment[];
  inline_attachments?: Attachment[];

  options?: {
    send_at?: string; // "YYYY-MM-DD HH:mm:ss" UTC, в пределах 24h
    unsubscribe_url?: string;
    custom_backend_id?: number;
    smtp_pool_id?: string;
  };
}

export type FailedEmailReason =
  | "unsubscribed"
  | "invalid"
  | "duplicate"
  | "temporary_unavailable"
  | "permanent_unavailable"
  | "complained"
  | "blocked";

export interface EmailSendResponse {
  status: "success";
  job_id: string;
  emails: string[];
  failed_emails?: Record<string, FailedEmailReason>;
}

export interface ApiErrorResponse {
  status: "error";
  code: number;
  message: string;
}

// ============================================================================
// Класс ошибки
// ============================================================================

export class UnisenderGoError extends Error {
  public readonly code: number;
  public readonly httpStatus: number;

  constructor(httpStatus: number, code: number, message: string) {
    super(`Unisender Go ${code} (HTTP ${httpStatus}): ${message}`);
    this.name = "UnisenderGoError";
    this.httpStatus = httpStatus;
    this.code = code;
  }

  /**
   * Имеет ли смысл повторять запрос с тем же payload.
   * Тип ошибки определяется по API-коду (см. references/api-errors.md).
   */
  isRetryable(): boolean {
    // Транзиентные внутренние ошибки Unisender Go
    if ([120, 121, 150, 908].includes(this.code)) return true;
    // Стандартные HTTP-ретрайабельные
    if (this.httpStatus === 429) return true;
    if (this.httpStatus >= 500 && this.httpStatus < 600) return true;
    return false;
  }
}

// ============================================================================
// HTTP-обёртка
// ============================================================================

interface ClientConfig {
  apiKey: string;
  endpoint: string;
  /** Таймаут одного запроса в мс. */
  timeoutMs?: number;
  /** Сколько раз ретраить при isRetryable() ошибках. */
  maxRetries?: number;
}

const DEFAULT_CONFIG: Required<Pick<ClientConfig, "timeoutMs" | "maxRetries">> = {
  timeoutMs: 30_000,
  maxRetries: 3,
};

export class UnisenderGoClient {
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(config: ClientConfig) {
    this.apiKey = config.apiKey;
    this.endpoint = config.endpoint.replace(/\/$/, "");
    this.timeoutMs = config.timeoutMs ?? DEFAULT_CONFIG.timeoutMs;
    this.maxRetries = config.maxRetries ?? DEFAULT_CONFIG.maxRetries;
  }

  /**
   * Низкоуровневый вызов любого метода API. Возвращает распарсенный JSON.
   * Бросает UnisenderGoError при HTTP != 2xx или status="error".
   */
  async call<TResponse, TRequest = unknown>(
    method: string,
    body: TRequest,
  ): Promise<TResponse> {
    let attempt = 0;
    let lastError: UnisenderGoError | undefined;

    while (attempt <= this.maxRetries) {
      try {
        return await this.callOnce<TResponse, TRequest>(method, body);
      } catch (err) {
        if (err instanceof UnisenderGoError && err.isRetryable() && attempt < this.maxRetries) {
          lastError = err;
          const backoffMs = Math.min(1000 * Math.pow(2, attempt), 16_000);
          await sleep(backoffMs + jitter(250));
          attempt++;
          continue;
        }
        throw err;
      }
    }

    throw lastError ?? new Error("Unreachable: retry loop exited without error");
  }

  private async callOnce<TResponse, TRequest>(
    method: string,
    body: TRequest,
  ): Promise<TResponse> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    let res: Response;
    try {
      res = await fetch(`${this.endpoint}/${method}.json`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "X-API-KEY": this.apiKey,
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      // AbortError, network error
      throw new UnisenderGoError(
        0,
        -1,
        err instanceof Error ? err.message : "Network error",
      );
    } finally {
      clearTimeout(timeout);
    }

    const rawText = await res.text();
    let parsed: unknown;
    try {
      parsed = rawText ? JSON.parse(rawText) : {};
    } catch {
      throw new UnisenderGoError(res.status, -1, `Invalid JSON: ${rawText.slice(0, 200)}`);
    }

    if (!res.ok) {
      const errObj = parsed as Partial<ApiErrorResponse>;
      throw new UnisenderGoError(
        res.status,
        errObj.code ?? -1,
        errObj.message ?? res.statusText,
      );
    }

    // Иногда Unisender Go может вернуть HTTP 200, но status="error"
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "status" in parsed &&
      (parsed as { status: string }).status === "error"
    ) {
      const errObj = parsed as ApiErrorResponse;
      throw new UnisenderGoError(res.status, errObj.code, errObj.message);
    }

    return parsed as TResponse;
  }

  // ─── Высокоуровневые методы ────────────────────────────────────────────────

  /**
   * Отправить письмо. Главный метод.
   */
  async send(message: EmailSendMessage): Promise<EmailSendResponse> {
    return this.call<EmailSendResponse, { message: EmailSendMessage }>(
      "email/send",
      { message: this.fillDefaults(message) },
    );
  }

  /**
   * Получить статус подписки на webhook.
   */
  async webhookGet(url: string) {
    return this.call("webhook/get", { url });
  }

  async webhookSet(params: {
    url: string;
    status?: "active" | "disabled";
    event_format?: "json_post" | "json_post_gzip";
    delivery_info?: 0 | 1;
    single_event?: 0 | 1;
    max_parallel?: number;
    events?: {
      spam_block?: ["*"];
      email_status?: Array<
        | "delivered" | "opened" | "clicked" | "unsubscribed"
        | "subscribed" | "soft_bounced" | "hard_bounced" | "spam"
        | "sent"
      >;
    };
  }) {
    return this.call("webhook/set", params);
  }

  async webhookList() {
    return this.call<{ status: "success"; objects: unknown[] }>("webhook/list", {});
  }

  async webhookDelete(url: string) {
    return this.call("webhook/delete", { url });
  }

  /**
   * Проверить, есть ли email в suppression-list.
   * Возвращает null, если в списке нет.
   */
  async suppressionGet(email: string): Promise<{
    email: string;
    cause: string;
    source: string;
    created: string;
  } | null> {
    try {
      const res = await this.call<{
        status: "success";
        email?: string;
        cause?: string;
        source?: string;
        created?: string;
      }>("suppression/get", { email });

      if (!res.email) return null;
      return {
        email: res.email,
        cause: res.cause ?? "",
        source: res.source ?? "",
        created: res.created ?? "",
      };
    } catch (err) {
      // Если не найдено — некоторые версии API возвращают 400/404
      if (err instanceof UnisenderGoError && err.httpStatus === 404) return null;
      throw err;
    }
  }

  async suppressionSet(email: string, cause: "unsubscribed" | "unavailable") {
    return this.call("suppression/set", { email, cause });
  }

  async suppressionDelete(email: string) {
    return this.call("suppression/delete", { email });
  }

  async suppressionList(params: {
    cause?: "unsubscribed" | "complained" | "unavailable" | "blocked";
    source?: "user" | "system" | "subscriber";
    limit?: number;
    offset?: number;
  } = {}) {
    return this.call<{
      status: "success";
      emails: Array<{ email: string; cause: string; source: string; created: string }>;
      total: number;
    }>("suppression/list", params);
  }

  /**
   * Шаблоны (см. references/api-templates.md)
   */
  async templateSet(template: {
    id?: string;
    name: string;
    editor_type?: "html" | "visual";
    template_engine?: TemplateEngine;
    global_substitutions?: Substitutions;
    body?: { html?: string; plaintext?: string; amp?: string };
    subject?: string;
    from_email: string;
    from_name?: string;
    reply_to?: string;
    reply_to_name?: string;
    track_links?: 0 | 1;
    track_read?: 0 | 1;
    headers?: Record<string, string>;
    attachments?: Attachment[];
    inline_attachments?: Attachment[];
  }) {
    return this.call<{ status: "success"; template: { id: string } & typeof template }>(
      "template/set",
      { template },
    );
  }

  async templateGet(id: string) {
    return this.call("template/get", { id });
  }

  async templateList(params: { limit?: number; offset?: number } = {}) {
    return this.call("template/list", params);
  }

  async templateDelete(id: string) {
    return this.call("template/delete", { id });
  }

  /**
   * Подставить дефолтные from_email/from_name из env, если не заданы.
   */
  private fillDefaults(message: EmailSendMessage): EmailSendMessage {
    return {
      from_email: message.from_email ?? env.UNISENDER_GO_FROM_EMAIL,
      from_name: message.from_name ?? env.UNISENDER_GO_FROM_NAME,
      reply_to: message.reply_to ?? env.UNISENDER_GO_REPLY_TO,
      reply_to_name: message.reply_to_name ?? env.UNISENDER_GO_REPLY_TO_NAME,
      ...message, // позволить переопределить
    };
  }
}

// ============================================================================
// Проверка подписи webhook (auth поле)
// ============================================================================

/**
 * Проверка подлинности webhook-запроса.
 *
 * Алгоритм:
 *   1. Берётся СЫРОЕ тело запроса (не парсенное).
 *   2. В нём значение "auth":"..." заменяется на API-ключ.
 *   3. MD5(hex) от полученной строки должен совпасть с присланным `auth`.
 *
 * Используй ИМЕННО raw body — иначе пересериализация изменит порядок ключей
 * или пробелы, и подпись не совпадёт.
 */
export function verifyWebhookSignature(
  rawBody: string,
  apiKey: string,
): boolean {
  const match = rawBody.match(/"auth"\s*:\s*"([0-9a-f]+)"/i);
  if (!match) return false;
  const sentAuth = match[1];

  // Точная подмена auth → apiKey, не трогая остальной JSON
  const replaced = rawBody.replace(
    /"auth"\s*:\s*"[0-9a-f]+"/i,
    `"auth":"${apiKey}"`,
  );
  const expected = crypto.createHash("md5").update(replaced, "utf8").digest("hex");

  // timingSafeEqual требует одинаковую длину
  if (sentAuth.length !== expected.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(sentAuth, "utf8"),
    Buffer.from(expected, "utf8"),
  );
}

// ============================================================================
// Утилиты
// ============================================================================

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

function jitter(maxMs: number) {
  return Math.floor(Math.random() * maxMs);
}

// ============================================================================
// Синглтон для всего приложения
// ============================================================================

export const unisenderGo = new UnisenderGoClient({
  apiKey: env.UNISENDER_GO_API_KEY,
  endpoint: env.UNISENDER_GO_ENDPOINT,
});
