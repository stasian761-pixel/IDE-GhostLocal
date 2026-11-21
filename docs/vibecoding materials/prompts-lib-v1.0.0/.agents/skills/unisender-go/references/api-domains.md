# API: domain/* (подтверждение доменов через API)

Обычно домен подтверждается через UI один раз и забывается. API нужно для:

- Мульти-тенант приложений: автоматическое подключение домена клиента при онбординге.
- Self-hosted ESP-обёрток вокруг Unisender Go.
- Скриптов миграции/восстановления конфига.

## domain/get-dns-records

`POST /ru/transactional/api/v1/domain/get-dns-records.json`

### Запрос

```ts
{
  domain: string;             // обяз.
  username?: string;          // для отдельного списка пользователей, обычно не нужен
}
```

### Ответ

```json
{
  "status": "success",
  "domain": "your-domain.ru",
  "records": {
    "verification": {
      "type": "TXT",
      "name": "_unisender-go-domain-verify.your-domain.ru",
      "value": "verify-token-XXXX"
    },
    "spf": {
      "type": "TXT",
      "name": "your-domain.ru",
      "value": "v=spf1 include:_spf.unisender.ru ~all"
    },
    "dkim": {
      "type": "TXT",
      "name": "mail._domainkey.your-domain.ru",
      "value": "v=DKIM1; k=rsa; p=MIGfMA0GCSq..."
    }
  }
}
```

Дальше пользователь (или твой код через DNS-провайдер API) добавляет эти записи в DNS.

## domain/validate-verification-record

`POST /ru/transactional/api/v1/domain/validate-verification-record.json`

Проверяет, что верификационная TXT-запись добавлена.

```ts
{ domain: string }
```

Ответ — `status="success"` если запись на месте.

## domain/validate-dkim

`POST /ru/transactional/api/v1/domain/validate-dkim.json`

Проверяет DKIM. Запрос такой же. Возвращает `status="success"` или ошибку с кодом 122/123/124/125/126/127/129 (см. `api-errors.md`).

## domain/list

`POST /ru/transactional/api/v1/domain/list.json`

Возвращает список доменов с их статусом подтверждения.

```json
{
  "status": "success",
  "domains": [
    {
      "domain": "your-domain.ru",
      "verification_status": "ok",
      "dkim_status": "ok",
      "created": "2026-04-01 10:00:00"
    }
  ]
}
```

## domain/delete

`POST /ru/transactional/api/v1/domain/delete.json`

Удалить домен из аккаунта/проекта. Запрос: `{ domain: string }`.

⚠️ После удаления — отправка с этого домена будет отклоняться. Не удаляй, если есть очереди отложенных писем.

## Типичный flow онбординга клиента (мульти-тенант)

```ts
// 1. Клиент в твоём UI вводит свой домен
const records = await unisenderGo.fetch("domain/get-dns-records.json", {
  domain: customerDomain,
});

// 2. Показываешь клиенту записи. Клиент добавляет в DNS.

// 3. По кнопке "Проверить" или в фоновом cron'е:
try {
  await unisenderGo.fetch("domain/validate-verification-record.json", { domain: customerDomain });
  await unisenderGo.fetch("domain/validate-dkim.json", { domain: customerDomain });
  // → готово, можно отправлять с customerDomain
} catch (e) {
  // DNS ещё не обновился, повторить позже
}
```

Для удобства реализации: запиши статусы в Prisma-модель `Domain`:

```prisma
model Domain {
  id                  String   @id @default(cuid())
  domain              String   @unique
  organizationId      String?
  verificationStatus  String   @default("pending") // pending | ok | failed
  dkimStatus          String   @default("pending") // pending | ok | failed
  records             Json?    // кэш get-dns-records
  lastCheckedAt       DateTime?
  createdAt           DateTime @default(now())
}
```
