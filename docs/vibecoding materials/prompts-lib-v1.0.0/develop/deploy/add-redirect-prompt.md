## Задача

[ОПИШИ РЕДИРЕКТ]

Примеры формулировок:
- "Редирект с www.example.com на example.com"
- "Редирект с example.com на www.example.com"
- "Редирект с olddomain.com на newdomain.com (включая www-вариант)"
- "Редирект всех доменов (domain1.com, domain2.com) на maindomain.com"

---

## Инструкции для AI-агента

Добавь Traefik middleware для указанного редиректа в `docker-compose.yml` проекта, развёрнутого через Coolify v4.

### Критично — известные баги Coolify

Coolify при генерации Deployable Compose **экранирует каждый знак `$`** в labels, дописывая ещё один `$` перед ним. Это ломает несколько "стандартных" паттернов Traefik. Из-за этого:

1. **Нельзя** использовать `$${1}`, `$${2}`, `$$1`, `$$2` для backreferences. После двойного экранирования Coolify и обратной Compose-подстановки Traefik получит мусор и middleware упадёт с Bad Gateway 502.

2. **Нельзя** использовать env-переменные в labels: `${APP_DOMAIN}` превратится в `$${APP_DOMAIN}`, а потом в литеральную строку `${APP_DOMAIN}` в регулярке — middleware не будет матчиться.

3. **Нужно** писать `$1`, `$2` (один доллар, без фигурных скобок и без экранирования). Coolify задвоит до `$$1`, Compose превратит обратно в `$1`, Traefik корректно интерпретирует как backreference.

4. **Домены хардкодить** в регулярках и заменах. Без env-vars.

### Структура middleware

Для редиректа добавь в labels сервиса (того, что обрабатывает HTTP-трафик приложения — обычно `app`, `web`, `frontend` или похожее):

```yaml
- 'traefik.http.middlewares.<UNIQUE_NAME>.redirectregex.regex=<REGEX>'
- 'traefik.http.middlewares.<UNIQUE_NAME>.redirectregex.replacement=<REPLACEMENT>'
- traefik.http.middlewares.<UNIQUE_NAME>.redirectregex.permanent=true
- coolify.traefik.middlewares=<UNIQUE_NAME>
```

Где `<UNIQUE_NAME>` — короткое осмысленное имя middleware (`no-www`, `to-www`, `to-main` и т.п.). Если в проекте уже есть `coolify.traefik.middlewares=...`, добавляй через запятую: `coolify.traefik.middlewares=existing,<UNIQUE_NAME>`.

### Шаблоны по типам редиректа

**www.example.com → example.com (с сохранением пути):**
```
regex:       ^https?://www\.example\.com(/.*)?
replacement: https://example.com$1
name:        no-www
```

**example.com → www.example.com (с сохранением пути):**
```
regex:       ^https?://example\.com(/.*)?
replacement: https://www.example.com$1
name:        to-www
```

**olddomain.com → newdomain.com (с www-вариантом, с сохранением пути):**
```
regex:       ^https?://(?:www\.)?olddomain\.com(/.*)?
replacement: https://newdomain.com$1
name:        to-newdomain
```

**Несколько non-canonical доменов → один canonical (с сохранением пути):**
```
regex:       ^https?://(?!canonical\.com(?:[/?#:]|$))(?:www\.)?[^/]+(/.*)?
replacement: https://canonical.com$1
name:        to-canonical
```

Negative lookahead исключает сам canonical-домен от редиректа. Все остальные домены, попадающие на этот сервис, будут редиректнуты.

### Важные технические детали

- Точки в доменах обязательно экранировать бэкслешем (`\.`), иначе точка в regex матчит любой символ.
- Строки с регулярками и заменами оборачивать в одинарные кавычки (`'...'`), чтобы YAML не интерпретировал спецсимволы.
- Группа захвата `(/.*)?` ловит путь и query — делает `?` опциональной, чтобы URL без слеша на конце (`https://www.example.com`) тоже матчился.
- `permanent=true` означает HTTP 301 (постоянный редирект, кешируется браузерами и поисковиками). Для временных используй `permanent=false` (302).

### Предусловия в Coolify UI

Сообщи пользователю что нужно сделать вне docker-compose:

1. **В поле "Domains for <service>"** в настройках приложения в Coolify должны быть указаны все домены через запятую, включая source-домены редиректа. Например: `https://example.com:3000,https://www.example.com:3000`. Без этого Let's Encrypt не выпустит SSL-сертификаты для source-доменов, и пользователи будут упираться в "Connection not secure" ещё до того, как Traefik сможет их редиректнуть.

2. **В DNS** должны быть A-записи для всех доменов → IP сервера Coolify.

3. **После изменений** compose-файла нужен полный Redeploy приложения в Coolify (не Restart) — нужна пересборка labels.

### Что нужно сохранить в compose

- Все существующие лейблы (`traefik.enable`, `loadbalancer.server.port`, любые другие пользовательские middleware)
- Все environment-переменные сервиса
- Все остальные сервисы в compose — не трогать
- Форматирование YAML — соблюдать существующие отступы и стиль кавычек

### Валидация после внесения изменений

Покажи пользователю:

1. **Обновлённый блок labels** того сервиса, который меняли.

2. **Что должно появиться в Deployable Compose** (после двойного экранирования Coolify), на примере замены `$1`:
   - В source compose: `replacement=https://example.com$1`
   - В deployable будет: `replacement=https://example.com$$1`
   - В Traefik придёт: `replacement=https://example.com$1` ✓

3. **Команды для проверки** после Redeploy:
```bash
   curl -v -I https://<source-domain>/some/path
   # Ожидаем: HTTP/2 301 + Location: https://<target-domain>/some/path
```
