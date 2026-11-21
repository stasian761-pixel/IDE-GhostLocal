# Регламент 08: Требования безопасности веб-приложений и Telegram-ботов (Web & Telegram Security Rules)

> **Статус:** ✅ Обязательный нормативный стандарт (Road Map 3.0 / Gate C0–C2 — Безопасность и контур данных)  
> **Проект:** LocalGhost IDE / Web & Telegram экосистема  
> **Стек:** Next.js (App Router) + tRPC + Better Auth + Prisma ORM + Grammy (Telegram Bot) + AWS S3 / MinIO + Inngest  
> **Раздел:** `Rules/` — Нормативные регламенты проекта  
> **Назначение:** Обязательный свод правил, криптографических стандартов и архитектурных инвариантов для защиты веб-приложений, API-эндпоинтов, Telegram-ботов, файловых хранилищ, предотвращения IDOR-уязвимостей, защиты от веб-атак, соблюдения GDPR и безопасной интеграции с внешними AI-провайдерами.  
> **Смежные документы:**  
> - 📜 [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md) — Регламент Air-Gapped изоляции и локального сокетного контура  
> - 📜 [03-database-transaction-rules.md](file:///k:/New%20project%20IDE/Rules/03-database-transaction-rules.md) — Транзакционная целостность и миграции базы данных  
> - 📜 [04-code-quality-typescript-rust-rules.md](file:///k:/New%20project%20IDE/Rules/04-code-quality-typescript-rust-rules.md) — Стандарты качества кода и тестов  
> - 📜 [06-typescript-tauri-desktop-rules.md](file:///k:/New%20project%20IDE/Rules/06-typescript-tauri-desktop-rules.md) — Стандарты разработки TypeScript  
> - 📜 [07-dry-code-reuse-rules.md](file:///k:/New%20project%20IDE/Rules/07-dry-code-reuse-rules.md) — Принцип DRY и централизация контрактов  
> - 🤖 [AGENTS.md](file:///k:/New%20project%20IDE/AGENTS.md) — Конвейер субагентов «Кодер → Ревьюер»  

---

## 1. Архитектурный манифест и инварианты безопасности

Веб-приложения и Telegram-боты проекта обрабатывают конфиденциальные пользовательские данные, документы, токены и финансовую информацию. Любая уязвимость в аутентификации, авторизации данных или файловых шлюзах ставит под угрозу безопасность всей экосистемы.

```
                            АРХИТЕКТУРНЫЙ КОНТУР БЕЗОПАСНОСТИ
 ┌────────────────────────────────────────────────────────────────────────────────────────┐
 │ КЛИЕНТСКИЙ СЛОЙ (Web UI / Telegram Client)                                             │
 │ • Web: SameSite=Lax Cookie, CSRF Preflight, CSP / HSTS / Security Headers             │
 │ • Telegram: Верификация ctx.from.id, X-Telegram-Bot-Api-Secret-Token                   │
 └───────────────────────────────────────────┬────────────────────────────────────────────┘
                                             │ HTTPS / Strict CORS / Zod Schema Validation
 ┌───────────────────────────────────────────▼────────────────────────────────────────────┐
 │ СЕРВЕРНЫЙ СЛОЙ (Next.js App Router + tRPC + Better Auth + Grammy)                       │
 │ • Rate Limiter: IP / UserID / TelegramID (429 Retry-After)                             │
 │ • Аутентификация: Argon2id (пароли), Session DB-Store (мгновенный отзыв)               │
 │ • Авторизация (IDOR Shield): session.user.id === resource.userId                       │
 │ • Webhook Validator: HMAC / Secret Token ДО выполнения парсинга payload                │
 └─────────────────────┬─────────────────────────────────────────────┬────────────────────┘
                       │                                             │
 ┌─────────────────────▼──────────────────────┐ ┌────────────────────▼────────────────────┐
 │ ХРАНИЛИЩЕ ДАННЫХ (PostgreSQL + Prisma)     │ │ ОБЛАЧНЫЕ ФАЙЛЫ (Private S3)             │
 │ • Row-Level изоляция (userId в каждом WHERE)│ │ • Приватный бакет, имена: UUID v4       │
 │ • Каскадное удаление (ON DELETE CASCADE)   │ │ • Стриминг: magic bytes (~4100 байт)     │
 │ • Финансовый лог: 5 лет (PII очищен)       │ │ • Доступ: Presigned GET URL (TTL 15 мин) │
 └────────────────────────────────────────────┘ └─────────────────────────────────────────┘
```

### Главные инварианты (Законы безопасности):
1. **Zero-Trust к входящим идентификаторам (IDOR Prevention):** Любой запрос данных или мутация обязаны проверять принадлежность ресурса текущему аутентифицированному пользователю: `session.user.id === resource.userId`. Идентификатор ресурса из URL или тела запроса **никогда не является достаточным основанием** для доступа.
2. **Безусловная валидация границ (Zod First):** Ни один байт данных не попадает в бизнес-логику без предварительной валидации через строгие Zod-схемы с ограничением максимальной длины `maxLength` и проверкой типов.
3. **Принцип закрытых шлюзов:** S3-бакеты приватны по умолчанию; Webhook-обработчики отклоняют неподписанные запросы кодом `400` до парсинга JSON; невалидные одноразовые токены возвращают `4xx` без пояснения причины отказа.
4. **Правило остановки линии (Stop the Line):** При обнаружении IDOR-уязвимости, утечки сервисных ключей в клиентский бандл или обхода проверки прав — статус задачи немедленно переводится в `BLOCKED`. Релиз блокируется до устранения дефекта.

---

## 2. Аутентификация и криптография

### 2.1. Хэширование паролей: Argon2id
- **Библиотека:** Использовать строго нативный пакет `@node-rs/argon2`.
- **Алгоритм:** Исключительно **Argon2id** (защита от GPU-брутфорса и side-channel атак по времени).
- **Параметры OWASP (минимальный обязательный профиль):**
  ```typescript
  import { hash, verify } from '@node-rs/argon2';

  export const ARGON2_OPTIONS = {
    memoryCost: 19456, // 19 MiB RAM — защита от аппаратного перебора
    timeCost: 2,       // 2 итерации
    parallelism: 1,    // 1 поток вычислений
  } as const;
  ```
- **Правило генерации соли:** Соль генерируется автоматически библиотекой. **Категорически запрещено** передавать статическую соль вручную.
- **Формат хранения в БД:** В поле базы данных сохраняется полный закодированный строковый хэш:
  `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`. Все параметры хэширования встроены в строку, создание дополнительных колонок в БД запрещено.
- **Защита от DoS медленным хэшированием:**  
  Длина пароля жестко ограничивается в Zod-схеме:
  - Минимальная длина: **8 символов**;
  - Максимальная длина: **128 символов** (предотвращает исчерпание CPU при подаче мегабайтных строк на хэширование).

```typescript
// ✅ ПРАВИЛЬНО: Строгое хэширование и верификация пароля
import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';

export const PasswordSchema = z
  .string()
  .min(8, 'Пароль должен содержать минимум 8 символов')
  .max(128, 'Пароль не может превышать 128 символов');

export async function hashPassword(plainText: string): Promise<string> {
  PasswordSchema.parse(plainText);
  return hash(plainText, ARGON2_OPTIONS);
}

export async function verifyPassword(plainText: string, hashed: string): Promise<boolean> {
  return verify(hashed, plainText);
}
```

### 2.2. Управление сессиями (Better Auth)
- **Хранение в базе данных:** Better Auth конфигурируется с хранением сессий в таблице `session` базы данных PostgreSQL (Prisma adapter). Хранение исключительно в клиентском JWT **запрещено**, так как БД-сессии обеспечивают мгновенную принудительную инвалидацию.
- **Токен сессии:** Генерируется Better Auth как криптографически стойкая случайная строка.
- **Настройка времени жизни (TTL):**
  ```typescript
  // lib/auth.ts
  import { betterAuth } from 'better-auth';
  import { prismaAdapter } from 'better-auth/adapters/prisma';
  import { prisma } from '@/lib/db';

  export const auth = betterAuth({
    database: prismaAdapter(prisma, {
      provider: 'postgresql',
    }),
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 дней — максимальное время жизни
      updateAge: 60 * 60 * 24,       // 1 день — порог продления (rolling session)
    },
    // ...
  });
  ```
- **Мгновенный отзыв при выходе:** При вызове `authClient.signOut()` токен сессии немедленно удаляется из таблицы `session` в БД.
- **Каскадность:** При удалении учетной записи пользователя все связанные сессии удаляются каскадно (`onDelete: Cascade` в Prisma).
- **Серверное извлечение контекста сессии:**
  ```typescript
  // ✅ ОБЯЗАТЕЛЬНО: Безопасное получение сессии в Server Components / Actions / Route Handlers
  import { headers } from 'next/headers';
  import { auth } from '@/lib/auth';

  export async function getCurrentUserSession() {
    return auth.api.getSession({
      headers: await headers(),
    });
  }
  ```

### 2.3. Регламент одноразовых токенов (One-Time Tokens)
Применяется ко всем временным токенам: Magic Link (вход из Telegram-бота на сайт), Password Reset, Email Verification, Email Change, OTP для привязки Telegram.

- **Генерация:** Исключительно криптографический генератор:
  ```typescript
  import crypto from 'node:crypto';

  export function generateSecureToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }
  ```
- **Структура записи в БД:** Обязательные поля `token`, `expires_at`, `used_at`, `type`, `user_id`.
- **Условие валидности токена:**
  ```typescript
  // ✅ ОБЯЗАТЕЛЬНОЕ УСЛОВИЕ ПРОВЕРКИ:
  const tokenRecord = await prisma.oneTimeToken.findFirst({
    where: {
      token,
      type: tokenType,
      expires_at: { gt: new Date() },
      used_at: null,
    },
  });
  ```
- **Атомарная пометка использования:** После успешной проверки токен помечается `used_at = new Date()`. Не удалять запись немедленно — сохранение необходимо для аудита безопасности и расследования инцидентов.
- **Защита от утечки информации (Silent Error Response):**  
  Если токен не найден, истек или уже использован — возвращать статус `400 Bad Request` (или `401 Unauthorized`) с обезличенным сообщением: `«Недействительная или устаревшая ссылка авторизации»`.  
  > [!WARNING]
  > Категорически запрещено сообщать атакующему статус токена (например: «токен истек», «токен уже был использован», «токен не существует»). Это исключает перебор и enumeration-атаки.
- **Инвалидация предшественников:** При запросе нового токена того же типа все ранее созданные активные токены этого пользователя для данного типа принудительно помечаются использованными или инвалидируются.

#### Нормативная таблица TTL одноразовых токенов:
| Тип токена | Назначение | Допустимый TTL | Формат |
| :--- | :--- | :---: | :--- |
| **Magic Link** | Бесшовный вход: Telegram Bot → Веб-кабинет | **5 минут** | 64 hex-символа |
| **Password Reset** | Ссылка на восстановление пароля | **30 минут** | 64 hex-символа |
| **Email Change** | Подтверждение смены адреса e-mail | **1 час** | 64 hex-символа |
| **Email Verification** | Первичное подтверждение почты при регистрации | **24 часа** | 64 hex-символа |
| **Telegram Link OTP** | Код для привязки Telegram-аккаунта в вебе | **15 минут** | 6 цифр (CSPRNG) |

---

## 3. Авторизация и защита от IDOR (Insecure Direct Object References)

### 3.1. Принцип наименьших привилегий в tRPC и API Routes
Любой эндпоинт, получающий доступ к пользовательским ресурсам (контракты, документы, настройки, сообщения, файлы), обязан сопоставлять `userId` аутентифицированной сессии с владельцем сущности в базе данных.

```typescript
// ❌ ЗАПРЕЩЕНО (Критическая уязвимость IDOR):
// Любой вошедший пользователь может прочитать/изменить чужой ресурс, передав чужой ID
export const getItemProcedure = protectedProcedure
  .input(z.object({ id: z.string().uuid() }))
  .query(async ({ ctx, input }) => {
    return ctx.prisma.contract.findUniqueOrThrow({
      where: { id: input.id },
    });
  });

// ✅ ОБЯЗАТЕЛЬНО (IDOR-Shield — фильтрация по владельцу):
export const getItemProcedure = protectedProcedure
  .input(z.object({ id: z.string().uuid() }))
  .query(async ({ ctx, input }) => {
    return ctx.prisma.contract.findFirstOrThrow({
      where: {
        id: input.id,
        userId: ctx.session.user.id, // Гарантия владения ресурсом
      },
    });
  });
```

### 3.2. Row-Level изоляция в Prisma
1. Каждая таблица с пользовательскими данными обязана содержать столбец `userId` (индексированный внешним ключом на таблицу `User`).
2. В деструктивных операциях (`update`, `delete`, `updateMany`, `deleteMany`) обязателен двойной барьер:
   - В запросе Prisma: `where: { id, userId: session.user.id }`.
   - В сервисном слое: дополнительная валидация прав перед вызовом связанных подсистем (удаление из S3, векторных баз и т.д.).

```prisma
// schema.prisma — Обязательная привязка и каскадность
model Contract {
  id        String   @id @default(uuid())
  userId    String   @map("user_id")
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  title     String
  fileKey   String   @map("file_key")
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  @@index([userId])
  @@map("contracts")
}
```

### 3.3. Авторизация в Telegram-боте (Grammy Middleware)
- Middleware бота перехватывает каждое сообщение и проверяет привязку `ctx.from.id` к `telegram_user_id` зарегистрированного пользователя в базе данных.
- Если Telegram ID не найден в системе — бот блокирует выдачу любых данных и предлагает пройти регистрацию или привязать аккаунт через защищенный OTP-код.

```typescript
// bot/middleware/auth.ts (Grammy)
import { MiddlewareFn } from 'grammy';
import { prisma } from '@/lib/db';

export const requireTelegramAuth: MiddlewareFn = async (ctx, next) => {
  const telegramId = ctx.from?.id;
  if (!telegramId) {
    return; // Игнорировать системные события без отправителя
  }

  const user = await prisma.user.findUnique({
    where: { telegramUserId: BigInt(telegramId) },
  });

  if (!user || user.deletedAt !== null) {
    await ctx.reply(
      '🔒 Ваш Telegram-аккаунт не привязан к системе.\nПожалуйста, авторизуйтесь на сайте и выполните привязку в настройках профиля.'
    );
    return;
  }

  // Прикрепляем проверенного пользователя к контексту бота
  ctx.state = { ...ctx.state, user };
  return next();
};
```

---

## 4. Безопасное хранение файлов (AWS S3 / MinIO)

### 4.1. Конфигурация бакета
- Бакет S3 является **строго приватным**.
- Публичный доступ отключен на уровне политик AWS (`Block all public access = ON`).
- Прямая отдача файлов из бакета без подписанных URL запрещена.

### 4.2. Конвейер загрузки файлов (Upload Pipeline)
```
[Клиент] ──(POST stream)──> [Next.js Route Handler /api/files]
                                     │
                                     ├──> 1. Проверка сессии (session.user.id)
                                     ├──> 2. Чтение первых ~4100 байт из стрима
                                     ├──> 3. Анализ magic bytes (file-type) -> Whitelist
                                     ├──> 4. Генерация UUID v4 ключа (запрет имени файла)
                                     ├──> 5. Потоковый upload в S3 (PutObjectCommand)
                                     └──> 6. Запись в Prisma DB ТОЛЬКО после успеха S3
```

1. **Валидация Magic Bytes:** Клиентский заголовок `Content-Type` и расширение файла считаются недоверенными. Сервер считывает первые ~4100 байт потока и валидирует реальный тип данных с помощью библиотеки `file-type`.
2. **Именование файлов:** Ключ объекта в S3 формируется строго из криптографического UUID v4: `uploads/${userId}/${crypto.randomUUID()}.${ext}`. Оригинальное имя файла, полученное от пользователя, очищается от спецсимволов и сохраняется только в колонке БД для отображения в UI.
3. **Атомарность сохранения:** Запись метаданных файла в таблицу Prisma выполняется **строго после** успешного подтверждения записи от S3 SDK.

```typescript
// app/api/files/route.ts
import { fileTypeFromBuffer } from 'file-type';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { s3Client, BUCKET_NAME } from '@/lib/s3';
import { prisma } from '@/lib/db';
import { getCurrentUserSession } from '@/lib/auth';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB

export async function POST(req: Request) {
  const session = await getCurrentUserSession();
  if (!session?.user?.id) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_FILE_SIZE_BYTES) {
    return new Response(JSON.stringify({ error: 'Превышен максимальный размер файла (25 МБ)' }), { status: 413 });
  }

  const formData = await req.formData();
  const file = formData.get('file') as File | null;
  if (!file) {
    return new Response(JSON.stringify({ error: 'Файл не передан' }), { status: 400 });
  }

  // Считываем первые 4100 байт для проверки сигнатуры (magic bytes)
  const headerSlice = await file.slice(0, 4100).arrayBuffer();
  const detectedType = await fileTypeFromBuffer(Buffer.from(headerSlice));

  if (!detectedType || !ALLOWED_MIME_TYPES.has(detectedType.mime)) {
    return new Response(JSON.stringify({ error: 'Недопустимый формат файла' }), { status: 415 });
  }

  const fileKey = `uploads/${session.user.id}/${crypto.randomUUID()}.${detectedType.ext}`;
  const fileBuffer = Buffer.from(await file.arrayBuffer());

  // Загружаем в S3
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: fileKey,
      Body: fileBuffer,
      ContentType: detectedType.mime,
      ServerSideEncryption: 'AES256',
    })
  );

  // Фиксируем в БД только после подтверждения S3
  const record = await prisma.storedFile.create({
    data: {
      userId: session.user.id,
      fileKey,
      originalName: file.name.slice(0, 255),
      mimeType: detectedType.mime,
      sizeBytes: file.size,
    },
  });

  return Response.json({ success: true, fileId: record.id });
}
```

### 4.3. Конвейер скачивания файлов (Download Pipeline)
- Прямой доступ по URL к S3 заблокирован.
- Скачивание осуществляется строго через временные Presigned GET URL:
  - Максимальный TTL подписанной ссылки: **15 минут**;
  - Ссылка генерируется сервером только после проверки владения файлом: `storedFile.userId === session.user.id`.

```typescript
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export async function getFileDownloadUrl(fileId: string, currentUserId: string): Promise<string> {
  const fileRecord = await prisma.storedFile.findFirstOrThrow({
    where: { id: fileId, userId: currentUserId },
  });

  const command = new GetObjectCommand({
    Bucket: BUCKET_NAME,
    Key: fileRecord.fileKey,
  });

  // Presigned URL действует строго 15 минут (900 секунд)
  return getSignedUrl(s3Client, command, { expiresIn: 900 });
}
```

---

## 5. Валидация входных данных (Input Validation)

1. **100% Zod-покрытие:** Любой входящий HTTP-запрос (tRPC mutations/queries, Route Handlers, серверные экшены) обязан валидироваться схемой Zod до вызова бизнес-логики.
2. **Ограничение максимальной длины (`maxLength`):** Все строковые поля в Zod-схемах обязаны иметь верхнюю границу длины для защиты от DoS-атак на память сервера.
3. **Whitelist для форматов:** Для любых загрузок файлов и mime-типов используется белый список (Whitelist). Применение черных списков (Blacklist) **категорически запрещено**.

```typescript
// ✅ ОБЯЗАТЕЛЬНО: Ограничение всех строковых полей в Zod
export const CreateContractInputSchema = z.object({
  title: z.string().trim().min(1, 'Название обязательно').max(200, 'Слишком длинное название'),
  description: z.string().trim().max(2000, 'Описание превышает лимит в 2000 символов').optional(),
  tags: z.array(z.string().trim().max(50)).max(20, 'Максимум 20 тегов'),
});
```

---

## 6. Ограничение частоты запросов (Rate Limiting)

Для защиты от брутфорса, исчерпания серверных ресурсов и спама запросами внедряется централизованный Rate Limiter (Redis / Upstash / In-Memory Token Bucket).

### 6.1. Поведение при превышении лимита
- Сервер возвращает статус **`429 Too Many Requests`**.
- В ответ обязательно включается заголовок `Retry-After: <секунды>` и лаконичное JSON-тело ошибки:
  ```json
  { "error": "Too Many Requests", "retryAfterSeconds": 60 }
  ```

### 6.2. Нормативная матрица лимитов:
| Защищаемый эндпоинт | Лимит запросов | Окно времени | Ключ ограничения | Назначение |
| :--- | :---: | :---: | :--- | :--- |
| **Sign In** (Вход по паролю) | **10** | 15 мин | `ip` | Защита от подбора паролей |
| **Sign Up** (Регистрация) | **5** | 1 час | `ip` | Защита от регистрации бот-сетей |
| **Forgot Password** (Сброс пароля) | **3** | 1 час | `ip` | Защита от почтового спама |
| **Тяжелые AI-операции** (Анализ, OCR) | **10** | 1 час | `user_id` | Защита от исчерпания AI-квот |
| **Chat / Интерактивные запросы** | **30** | 1 мин | `user_id` | Защита инференс-сервера |
| **Telegram Bot: Загрузка файлов** | **5** | 1 мин | `telegram_user_id` | Защита диска и S3 |

---

## 7. Верификация подписей Webhook (Webhook Signatures)

Любой входящий вебхук от внешних платформ (Telegram Bot, платежные шлюзы, провайдеры доставки) обязан валидироваться криптографической подписью **до начала выполнения каких-либо действий**.

- **Поведение при сбое:** Если подпись отсутствует или не совпадает со значением секрета — сервер немедленно возвращает статус **`400 Bad Request`** с пустым телом. Информативные сообщения об ошибках во внешнюю сеть **не выдаются**.

### 7.1. Telegram Bot Webhook
Telegram при отправке обновлений передает секретный токен в заголовке `X-Telegram-Bot-Api-Secret-Token`.
```typescript
// app/api/telegram/webhook/route.ts
export async function POST(req: Request) {
  const secretHeader = req.headers.get('x-telegram-bot-api-secret-token');
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (!expectedSecret || secretHeader !== expectedSecret) {
    // Тихо отклоняем несанкционированный запрос
    return new Response(null, { status: 400 });
  }

  const update = await req.json();
  await bot.handleUpdate(update);
  return new Response('OK', { status: 200 });
}
```

### 7.2. Платежные вебхуки (Robokassa, Stripe и др.)
Подпись вычисляется от сырого тела запроса (`raw body`). Запрещено парсить JSON или FormData до верификации HMAC/хэша:
```typescript
// app/api/webhooks/payment/route.ts
import crypto from 'node:crypto';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-signature');
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;

  if (!signature || !secret) {
    return new Response(null, { status: 400 });
  }

  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const isValid = crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );

  if (!isValid) {
    return new Response(null, { status: 400 });
  }

  // Бизнес-логика выполняется строго после проверки подписи
  const payload = JSON.parse(rawBody);
  // ...
  return new Response('OK', { status: 200 });
}
```

---

## 8. Защита от веб-атак (CSRF, CORS, Security Headers)

### 8.1. CSRF (Cross-Site Request Forgery)
- В tRPC и JSON API-эндпоинтах используется заголовок `Content-Type: application/json`. Браузеры не отправляют такие запросы cross-origin без предварительного preflight (`OPTIONS`), что обеспечивает базовую защиту.
- Сессионные cookie Better Auth настраиваются с атрибутом `SameSite=Lax` и флагом `Secure` (в HTTPS/Production).

### 8.2. CORS (Cross-Origin Resource Sharing)
- Значение `Access-Control-Allow-Origin: *` (wildcard) **категорически запрещено**.
- В качестве разрешенного origin указывается строго доверенный домен приложения:
  ```typescript
  const allowedOrigin = process.env.NEXT_PUBLIC_APP_URL; // e.g. https://app.example.com
  ```
- Список разрешенных HTTP-методов и заголовков перечисляется явно (`GET, POST, OPTIONS`).

### 8.3. Security Headers в `next.config.ts`
Все HTTP-ответы сервера обязаны содержать защитные заголовки:

```typescript
// next.config.ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY', // Защита от Clickjacking
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff', // Защита от MIME-sniffing
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()', // Отключение неиспользуемых API устройства
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'", // При необходимости ужесточить в проде
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "font-src 'self'",
              "connect-src 'self' https://api.telegram.org",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
```

---

## 9. Управление секретами и окружением

1. **Запрет хардкода:** Ни один API-ключ, секрет или пароль базы данных не может находиться в исходном коде. Все секреты считываются строго из `process.env`.
2. **Изоляция в Git:** Файлы `.env`, `.env.local`, `.env.production`, сертификаты `*.pem`, `*.key` в обязательном порядке внесены в `.gitignore`.
3. **Серверный контур (Coolify / Docker):** Секреты задаются через интерфейс Environment Variables в панели Coolify. **Запрещено** прописывать боевые секреты открытым текстом в файлах `docker-compose.yml`.
4. **Криптографическая длина ключей:** Переменные `BETTER_AUTH_SECRET`, `TELEGRAM_WEBHOOK_SECRET` и ключи шифрования должны иметь энтропию не менее 256 бит (32 байта) в формате base64:
   ```bash
   openssl rand -base64 32
   ```
5. **Разделение контуров:** Секреты сред `development`, `staging` и `production` обязаны иметь **различные уникальные значения**. Использование боевых ключей в локальной разработке строго воспрещено.

---

## 10. Безопасность при работе со сторонними AI/LLM-провайдерами

1. **Реестр потоков данных:** В документации проекта (`docs/Develop/api/ai-providers.md`) фиксируется полный перечень атрибутов, передаваемых во внешние LLM-шлюзы (OpenRouter, Anthropic, OpenAI, Google Gemini).
2. **DPA и запрет обучения (Zero Data Training Policy):** Используются только корпоративные API-тарифы с подтвержденным соглашением об обработке данных (Data Processing Agreement — DPA), гарантирующим, что данные пользователей **не используются для дообучения моделей**.
3. **Прозрачность для пользователя:** Факт обработки данных сторонними AI-моделями явно фиксируется в Пользовательском соглашении (Terms of Service) и Политике конфиденциальности (Privacy Policy).

---

## 11. Удаление данных и регламент GDPR (Right to Be Forgotten)

При инициации удаления аккаунта пользователем система исполняет трехфазный протокол:

```
[Запрос на удаление аккаунта]
           │
           ├──> ФАЗА 1 (НЕМЕДЛЕННО):
           │    • Soft Delete: user.deleted_at = NOW()
           │    • Немедленная инвалидация всех сессий Better Auth
           │    • Блокировка всех последующих попыток входа
           │
           ├──> ФАЗА 2 (АСИНХРОННО В ТЕЧЕНИЕ 24 ЧАСОВ — Inngest Job):
           │    • Каскадное физическое удаление из PostgreSQL (ON DELETE CASCADE):
           │      user, session, account, verification, contracts, chat_messages, tags
           │    • Удаление связанных файлов из S3-бакета
           │    • Удаление векторных эмбеддингов из векторной базы
           │
           └──> ФАЗА 3 (ФИСКАЛЬНОЕ ХРАНЕНИЕ НА 5 ЛЕТ — GDPR Art. 17(3)(b) / НК РФ):
                • Таблица payment_history сохраняется 5 лет
                • Анонимизация: user_id = NULL
                • Очистка PII: email, ФИО, телефон полностью удаляются
                • Данные изолированы строго для бухгалтерских аудитов и споров
```

### 11.1. Фаза 1: Немедленная блокировка
```typescript
// services/account-deletion.ts
export async function initiateAccountDeletion(userId: string) {
  await prisma.$transaction(async (tx) => {
    // 1. Помечаем пользователя удаленным
    await tx.user.update({
      where: { id: userId },
      data: { deletedAt: new Date() },
    });

    // 2. Уничтожаем все активные сессии в БД
    await tx.session.deleteMany({
      where: { userId },
    });
  });

  // 3. Ставим асинхронную задачу в очередь Inngest
  await inngest.send({
    name: 'account.cleanup.requested',
    data: { userId },
  });
}
```

### 11.2. Проверка заблокированных пользователей при входе
При каждом обращении к аутентификации (вход по паролю, magic link, проверка сессии) проверяется флаг `deletedAt`:
```typescript
if (user.deletedAt !== null) {
  throw new Error('Аккаунт удален и недоступен для входа');
}
```

### 11.3. Фаза 2: Асинхронная очистка (Inngest Worker)
В течение 24 часов фоновый процесс:
1. Извлекает ключи файлов пользователя из таблицы `storedFile` и удаляет объекты из S3 (`DeleteObjectsCommand`);
2. Удаляет векторные embeddings из базы знаний;
3. Выполняет физическое каскадное удаление записи пользователя: `await prisma.user.delete({ where: { id: userId } })`.

### 11.4. Фаза 3: Сохранение фискальных данных (Юридическое исключение)
- Финансовые чеки и платежные логи (`stripe_payment_intent_id`, сумма, дата, статус) сохраняются на **5 лет** в соответствии с требованиями законодательства (GDPR Art. 17(3)(b), требования Налогового кодекса).
- Все персональные идентификаторы (PII) безвозвратно удаляются: `user_id` заменяется на `NULL`, имена и адреса очищаются.
- Финансовые логи используются исключительно при налоговых проверках или chargeback-диспутах и удаляются по истечении 5 лет.

---

## 12. Контрольный чек-лист безопасности (Stop-the-Line Checklist)

Перед слиянием кода в основную ветку и выпуском релиза (Gate C1–C2) ревьюер и агент обязаны подтвердить соответствие:

| № | Контрольный пункт проверки | Статус | Правило блокировки при нарушении |
| :-: | :--- | :---: | :--- |
| 1 | Пароли хэшируются через `Argon2id` (`@node-rs/argon2`, OWASP параметры: 19 MiB, 2 итерации) | [ ] | **STOP THE LINE / BLOCKED** |
| 2 | Сессии Better Auth хранятся в БД с возможностью мгновенного отзыва | [ ] | **STOP THE LINE / BLOCKED** |
| 3 | Все одноразовые токены генерируются через CSPRNG и валидируются по TTL и `used_at` | [ ] | **STOP THE LINE / BLOCKED** |
| 4 | Невалидный токен возвращает `4xx` без раскрытия причин отказа | [ ] | **STOP THE LINE / BLOCKED** |
| 5 | В каждом запросе к БД проверяется `userId` сессии (полная защита от IDOR) | [ ] | **STOP THE LINE / BLOCKED** |
| 6 | S3-бакет полностью закрыт от публичного доступа; скачивание только через Presigned URL | [ ] | **STOP THE LINE / BLOCKED** |
| 7 | Загрузка в S3 проверяет magic bytes (`file-type`, ~4100 байт), а имя файла — UUID v4 | [ ] | **STOP THE LINE / BLOCKED** |
| 8 | 100% входящих данных валидируются через Zod со строгим лимитом `maxLength` | [ ] | **STOP THE LINE / BLOCKED** |
| 9 | Rate Limiter активен на входе, регистрации, сбросе паролей, чате и боте | [ ] | **STOP THE LINE / BLOCKED** |
| 10 | Все Webhooks (Telegram, оплата) проверяют подпись ДО разбора payload | [ ] | **STOP THE LINE / BLOCKED** |
| 11 | В `next.config.ts` подключены Security Headers: CSP, X-Frame-Options, X-Content-Type | [ ] | **STOP THE LINE / BLOCKED** |
| 12 | Секреты отсутствуют в репозитории; `.env*` в `.gitignore`; `BETTER_AUTH_SECRET` $\ge 32$ байт | [ ] | **STOP THE LINE / BLOCKED** |
| 13 | Протокол удаления аккаунта исполняет немедленный soft-delete, отзыв сессий и каскад | [ ] | **STOP THE LINE / BLOCKED** |
| 14 | Финансовые данные деперсонализированы (`user_id = NULL`, PII удален) | [ ] | **STOP THE LINE / BLOCKED** |
