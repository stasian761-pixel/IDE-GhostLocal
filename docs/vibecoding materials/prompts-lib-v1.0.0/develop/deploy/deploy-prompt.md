# Промпт: подготовка T3-stack приложения к деплою в Coolify

Используй этот промпт когда нужно упаковать Next.js / T3-stack приложение в Docker и задеплоить через Coolify.

---

## Задача

Подготовь приложение к деплою в Coolify. По завершению я должен получить:

1. **`docker-compose.yml`** — готовый файл для деплоя, в котором сразу всё настроено
2. **Список env переменных** для Coolify — только те, что реально используются в коде
3. **Список дополнительных настроек** в Coolify, если они нужны

**Где создавать Docker-файлы:** `Dockerfile`, `docker-compose.yml`, `docker-entrypoint.sh`, `.dockerignore` и остальные артефакты контейнеризации — **в корне репозитория веб-приложения** (там же, где `package.json` и исходный код Next.js), а не в отдельной папке с инфраструктурой. Контекст сборки в compose (`build.context`, обычно `.`) должен указывать на эту директорию.

---

## Шаг 1: Анализ проекта

Перед тем как писать любые файлы — изучи проект:

### 1.1 Базовая структура
- `package.json` — версия Node, зависимости, скрипты (`build`, `start`, `db:migrate`)
- `next.config.ts` — есть ли `output: "standalone"`? Если нет — добавь
- `.env.example` или `.env` — список переменных

### 1.2 База данных
- Используется ли Prisma? → нужен `prisma migrate deploy` в entrypoint
- Какой провайдер (PostgreSQL, MySQL, SQLite)?

### 1.3 Дополнительные сервисы
Проверь используется ли в коде:

| Что ищем | Где смотреть | Сервис |
|---|---|---|
| `INNGEST_` env vars, `inngest` в package.json | `src/` | Inngest (фоновые задачи) |
| `REDIS_URL`, `ioredis`, `redis` | `src/`, `package.json` | Redis |
| `MINIO_`, `S3_ENDPOINT` с локальным хостом | `src/` | MinIO / local S3 |
| любые другие `*_URL` указывающие на localhost | `src/` | прочие сервисы |

### 1.4 Переменные окружения — только реально используемые
Найди все обращения к `process.env.*` в `src/`. Не добавляй переменные из `.env.example` если они не встречаются в коде. Сгруппируй найденные по категориям.

---

## Шаг 2: Создай `next.config.ts` с standalone output

```ts
const nextConfig: NextConfig = {
  output: "standalone",
  // ... остальные настройки
};
```

---

## Шаг 3: Создай `Dockerfile`

**Обязательные правила:**

- **Версия Node**: та же мажорная версия что в `package.json` → `engines.node` или локально (`node --version`). Несовпадение → `npm ci` падает с `Missing: @emnapi/runtime`
- **`npm install` вместо `npm ci`**: lockfile сгенерированный на macOS не содержит Alpine-специфичных optional deps → `npm ci` падает в контейнере
- **Три stage**: `deps` (все зависимости), `prod-deps` (только prod), `builder` (сборка), `runner` (финальный образ)
- **Копировать весь `node_modules` в runner**: не копируй выборочно `@prisma/*` или другие пакеты — транзитивные зависимости не будут скопированы → `Cannot find module`

```dockerfile
FROM node:24-alpine AS base

# ─── deps ──────────────────────────────────────────────────────────────────────
FROM base AS deps
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install

# ─── prod-deps ─────────────────────────────────────────────────────────────────
FROM base AS prod-deps
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install --omit=dev

# ─── builder ───────────────────────────────────────────────────────────────────
FROM base AS builder
RUN apk add --no-cache openssl
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Если используется Prisma:
RUN npx prisma generate

ENV NEXT_TELEMETRY_DISABLED=1

# NEXT_PUBLIC_* нужны на этапе сборки
ARG NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
# добавь другие NEXT_PUBLIC_* если есть

RUN npm run build

# ─── runner ────────────────────────────────────────────────────────────────────
FROM base AS runner
RUN apk add --no-cache openssl
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Если используется Prisma:
COPY --from=builder /app/prisma ./prisma
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

ENTRYPOINT ["./docker-entrypoint.sh"]
```

---

## Шаг 4: Создай `docker-entrypoint.sh`

Базовый шаблон (без Inngest):

```sh
#!/bin/sh
set -e

# Если используется Prisma:
echo "Running Prisma migrations..."
node node_modules/prisma/build/index.js migrate deploy

echo "Starting Next.js..."
exec node server.js
```

**Если используется Inngest** — нужен синк при старте (см. раздел про Inngest ниже). В этом случае сервер запускается в фоне (`&`), а не через `exec`:

```sh
#!/bin/sh
set -e

echo "Running Prisma migrations..."
node node_modules/prisma/build/index.js migrate deploy

echo "Starting Next.js..."
node server.js &
SERVER_PID=$!

# Inngest sync (только если используется Inngest):
# INNGEST_SYNC_URL=http://app:3000/api/inngest → внутренняя сеть (единый compose)
# NEXT_PUBLIC_APP_URL → публичный URL через Traefik (fallback)
if [ -n "$INNGEST_BASE_URL" ]; then
  if [ -n "$INNGEST_SYNC_URL" ]; then
    HAVE_SYNC_URL=1
  elif [ -n "$NEXT_PUBLIC_APP_URL" ]; then
    HAVE_SYNC_URL=1
  fi

  if [ "${HAVE_SYNC_URL:-0}" = "1" ]; then
    echo "Waiting for Next.js to be ready before syncing with Inngest..."
    RETRIES=30
    i=0
    while [ $i -lt $RETRIES ]; do
      if node -e "fetch('http://localhost:3000/api/inngest').then(r=>process.exit(r.status>0?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
        echo "Server ready. Syncing with Inngest..."
        node -e "
          const url = process.env.INNGEST_SYNC_URL || (process.env.NEXT_PUBLIC_APP_URL + '/api/inngest');
          console.log('Sync URL:', url);
          fetch(url, {method:'PUT'})
            .then(r => r.text())
            .then(t => console.log('Inngest sync response:', t))
            .catch(e => console.error('Inngest sync failed:', e));
        " || true
        break
      fi
      i=$((i + 1))
      echo "Waiting for server... ($i/$RETRIES)"
      sleep 2
    done
  fi
fi

wait $SERVER_PID
```

---

## Шаг 5: Создай `docker-compose.yml`

### Сети в Coolify — важное правило

> **Не определяй кастомные сети в compose.** Coolify автоматически создаёт изолированную сеть для каждого ресурса и подключает к ней все сервисы compose + `coolify-proxy` (Traefik). Если определить кастомную сеть (`internal: bridge`), `coolify-proxy` не сможет достучаться до приложения и вернёт **504 Gateway Timeout**.
>
> Источник: [Coolify Docs — Gateway Timeout: Custom Docker Network Isolation](https://coolify.io/docs/troubleshoot/applications/gateway-timeout)

Благодаря автосети Coolify все сервисы compose (`app`, `inngest`, `redis` и т.д.) уже доступны друг другу по имени сервиса — дополнительная `internal` сеть не нужна.

```yaml
services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
      args:
        NEXT_PUBLIC_APP_URL: ${NEXT_PUBLIC_APP_URL}
        # другие NEXT_PUBLIC_* если есть
    restart: unless-stopped
    expose:
      - "3000"
    labels:
      - traefik.enable=true
      - traefik.http.services.app.loadbalancer.server.port=3000
    environment:
      # --- сюда только переменные найденные в коде ---
      DATABASE_URL: ${DATABASE_URL}
      # ... остальные
    depends_on:
      # перечисли все сервисы ниже

  # Добавь нужные сервисы (см. секцию ниже)
  # Никаких networks: не нужно — Coolify управляет сетями сам
```

### Добавление сервисов

**Inngest** (если есть `INNGEST_` в коде):
```yaml
  inngest:
    image: inngest/inngest
    command:
      - inngest
      - start
    restart: unless-stopped
    environment:
      INNGEST_SIGNING_KEY: ${INNGEST_SIGNING_KEY}
      INNGEST_EVENT_KEY: ${INNGEST_EVENT_KEY}
```
В `app.environment` добавить:
```yaml
      INNGEST_BASE_URL: http://inngest:8288
      INNGEST_EVENT_KEY: ${INNGEST_EVENT_KEY}
      INNGEST_SIGNING_KEY: ${INNGEST_SIGNING_KEY}
```

**Redis** (если есть `REDIS_URL` или `ioredis` в коде):
```yaml
  redis:
    image: redis:7-alpine
    restart: unless-stopped
```
В `app.environment` добавить:
```yaml
      REDIS_URL: redis://redis:6379
```

**Прочие HTTP-сервисы** (если в коде найдены `*_URL` переменные, указывающие на localhost или сторонний микросервис):

Сначала определи способ развёртывания. Проверь значение переменной в `.env.example` / `.env`:

| Значение в `.env.example` | Вывод |
|---|---|
| `https://api.something.com` или внешний домен | Внешний SaaS — Docker-сервис не нужен, только добавь переменную в env-список |
| `http://localhost:...` или пусто | Неоднозначно — уточни у пользователя (см. ниже) |

**Если значение `http://localhost:...` или пусто — спроси пользователя:**

> Для сервиса `<SERVICE_NAME>` (`<SERVICE>_URL`) найдено значение `http://localhost:...`.
> Как вы планируете его запускать?
> 1. **Self-hosted** — добавить контейнер в `docker-compose.yml`
> 2. **Внешний SaaS/API** — указать только переменную окружения с URL

Исключения — Redis, MinIO, Inngest: они однозначно self-hosted, уточнять не нужно.

**Если выбран self-hosted** — для каждого такого сервиса:
1. Найди официальный Docker-образ (Docker Hub / GitHub)
2. Добавь сервис в compose — имя сервиса становится hostname внутри сети:
```yaml
  <service-name>:
    image: <official-image>:<tag>
    restart: unless-stopped
    # при необходимости: volumes, environment, command
```
3. В `app.environment` замени `localhost` на имя сервиса:
```yaml
      <SERVICE>_URL: http://<service-name>:<port>
```
4. **Обязательно проверь актуальные флаги** через `docker run --rm <image> --help` (см. Шаг 5.5) — не копируй команды вслепую.

---

## Шаг 6: Создай `.dockerignore`

```
.git
.gitignore
.env
.env.*
!.env.example
.next
node_modules
npm-debug.log*
README.md
.DS_Store
*.tsbuildinfo
e2e
coverage
*.log
Dockerfile
docker-compose*.yml
```

---

## Шаг 5.5: Проверь актуальность команд для каждого Docker-сервиса

> **Это обязательный шаг.** CLI-флаги Docker-образов меняются между мажорными версиями без предупреждения. Шаблоны в этом промпте могут устареть.

Для каждого сервиса, который добавляется в compose с нестандартной командой (`command:`):

1. **Запусти `--help` прямо сейчас:**
   ```sh
   docker run --rm <image> <entrypoint> <subcommand> --help
   # Пример:
   docker run --rm inngest/inngest inngest start --help
   ```

2. **Проверь:**
   - Существуют ли все флаги, которые ты собираешься использовать?
   - Не переименовались ли они? (например, `--no-discovery` → `--poll-interval=0`)
   - Как теперь передаются секреты — через env или через CLI-флаги?

3. **Если вывод `--help` не достаточен** — найди актуальную документацию сервиса (GitHub README, официальный сайт) и проверь раздел Self-Hosting / Docker.

**Правило**: никогда не копируй команду из шаблона не проверив `--help`. Шаблоны здесь — отправная точка, не истина.

---

## Важные ловушки (обязательно проверь)

| Симптом | Причина | Решение |
|---|---|---|
| `npm ci` падает: `Missing: @emnapi/runtime` | Lockfile сгенерирован на macOS, Alpine ожидает другие optional deps | `npm install` + та же мажорная версия Node в Docker |
| `Cannot find module 'effect'` или другой модуль | Runner копирует только часть `node_modules` | Копировать полный `node_modules` из `prod-deps` |
| `@prisma/client did not initialize yet` | В runner нет результата `prisma generate` | Копировать `node_modules/.prisma` из builder |
| Сервис недоступен по имени (`EAI_AGAIN <service>`) | В Coolify для отдельного ресурса не задан Custom Container Name | Для сервиса в едином compose это не нужно — имя = имя сервиса в compose |
| `flag provided but not defined: -<flag>` в логах сервиса | Флаг убран или переименован в новой версии образа | Запустить `docker run --rm <image> <cmd> --help` и сверить актуальные флаги |
| Inngest получает события но функции не запускаются (`Unable to reach SDK URL`) | Inngest зарегистрировал `localhost` как callback URL | Синковать через `INNGEST_SYNC_URL=http://app:3000` (внутренняя сеть) или через публичный URL (через Traefik) |
| `NEXT_PUBLIC_*` не попадает в бандл | Нужен на этапе сборки | Передавать через `ARG` + `ENV` в builder stage и через `args:` в compose |
| Prisma миграции не запускаются | `npx` ненадёжен в standalone окружении | Использовать `node node_modules/prisma/build/index.js migrate deploy` |
| **504 Gateway Timeout** сразу после деплоя | В compose определена кастомная сеть (`internal: bridge`) — `coolify-proxy` не может достучаться до контейнера через изолированную сеть | Убрать все кастомные `networks:` из compose — Coolify сам создаёт сеть и подключает к ней все сервисы + прокси |

---

## Паттерн: сервисы с callback-архитектурой (Inngest и подобные)

Некоторые сервисы работают так: **приложение регистрирует себя → сервис делает HTTP callback**. Если синк делается через `localhost`, сервис запомнит `http://localhost:3000` как callback URL. Из своего контейнера `localhost` = он сам, не приложение — callback никогда не дойдёт.

**Решение в едином compose**: `INNGEST_SYNC_URL=http://app:3000/api/inngest` — синк идёт по имени сервиса внутри Docker сети, Inngest запоминает `http://app:3000` и успешно вызывает функции.

**Fallback**: если единый compose не используется — синковать через публичный URL (`NEXT_PUBLIC_APP_URL`). Traefik добавит `x-forwarded-host`/`x-forwarded-proto`, SDK зарегистрирует правильный публичный URL.

---

## Шаг 7: Сформируй финальный вывод

После создания всех файлов предоставь три блока:

### Блок 1: Готовые файлы
- `Dockerfile` (если изменялся)
- `docker-compose.yml`
- `docker-entrypoint.sh`
- `next.config.ts` (если добавлялся standalone output)

### Блок 2: Переменные окружения для Coolify

Список только тех переменных, которые нужно задать вручную в Coolify (захардкоженные в compose — не включай):

```
# Database
DATABASE_URL=

# Auth
BETTER_AUTH_SECRET=
...
```

### Блок 3: Дополнительные настройки

Если нужны какие-то действия в Coolify UI или на сервере — перечисли их пошагово. Например:
- Создать ресурс типа Docker Compose, указать путь к файлу
- Добавить переменные окружения
- Настроить домен
- Запустить деплой
