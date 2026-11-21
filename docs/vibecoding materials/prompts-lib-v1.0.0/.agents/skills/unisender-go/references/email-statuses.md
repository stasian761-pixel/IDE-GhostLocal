# Статусы писем в Unisender Go

Полный перечень статусов, в которые может перейти письмо, и логика переходов.

## Жизненный цикл

```
                                                ┌──→ unsubscribed ⇄ subscribed
                                                │
            email/send                          │
   ───────→ ACCEPTED ─→ SENT ─→ DELIVERED ─┬────┼──→ OPENED ──→ CLICKED ──┐
                                            │    │                          │
                                            │    └──────────────────────────┴──→ SPAM
                                            │
                                            └─→ SOFT_BOUNCED ─┬──→ DELIVERED
                                                              │
                                                              └──→ HARD_BOUNCED
```

## Статусы и их семантика

| Статус | Описание | Финальный? | Может перейти в |
| --- | --- | --- | --- |
| `accepted` | Принято в Unisender Go, но ещё не отправлено. | нет | `sent`, `hard_bounced` |
| `sent` | Отправлено на SMTP получателя. | нет | `delivered`, `soft_bounced`, `hard_bounced` |
| `delivered` | Сервер получателя подтвердил приём. | нет | `opened`, `clicked`, `unsubscribed`, `subscribed`, `spam` |
| `opened` | Письмо прочитано (засчитан пиксель открытия). | нет | `clicked`, `unsubscribed`, `subscribed`, `spam` |
| `clicked` | Зафиксирован переход по ссылке в письме. | нет | `unsubscribed`, `subscribed`, `spam` |
| `unsubscribed` | Получатель отписался. | нет (можно вернуть в `subscribed`) | `subscribed` |
| `subscribed` | Получатель отписался, потом подписался обратно. | нет | `unsubscribed` |
| `soft_bounced` | Временная недоставка. Unisender Go повторяет 2 суток. | нет | `delivered`, `hard_bounced` |
| `hard_bounced` | Окончательная недоставка. Повторов не будет. | **да** | — |
| `spam` | Пометил как спам (FBL). | **да** | — |

## Когда статусы прилетают в webhook

В `webhook/set` ты подписываешься на конкретный список статусов. Чаще всего:

```
delivered, opened, clicked, unsubscribed, subscribed, soft_bounced, hard_bounced, spam
```

`sent` и `accepted` обычно НЕ нужны — их огромное количество, и они малополезны.

## delivery_info.delivery_status (детальный SMTP-статус)

Если в `webhook/set` передан `delivery_info=1`, для статусов `hard_bounced`/`soft_bounced` приходит дополнительное поле `delivery_info.delivery_status`. Главные значения:

### Успешные

- `ok_accepted`, `ok_sent`, `ok_delivered`, `ok_read`, `ok_link_visited`, `ok_unsubscribed`, `ok_resubscribed`, `ok_spam_folder`, `ok_fbl`

### Ошибки (на стороне получателя)

| `delivery_status` | Что означает |
| --- | --- |
| `err_user_unknown` | Адрес не существует и, похоже, никогда не существовал. |
| `err_user_inactive` | Адрес не используется. |
| `err_mailbox_discarded` | Адрес когда-то был, но удалён. |
| `err_mailbox_full` | Почтовый ящик переполнен. |
| `err_spam_rejected` | Сервер получателя отверг письмо как спам. |
| `err_blacklisted` | IP или домен Unisender Go в блеклисте. |
| `err_too_large` | Письмо больше допустимого размера у получателя. |
| `err_unsubscribed` | Адресат отписан. |
| `err_unreachable` | Адрес помечен как постоянно недоступный из-за многократных ошибок. |
| `err_skip_letter` | Отправка отменена — адрес временно недоступен. |
| `err_domain_inactive` | Домен не принимает почту / не существует. |
| `err_destination_misconfigured` | Сервер получателя плохо настроен (например, использует битый блеклист). |
| `err_delivery_failed` | Прочее. |
| `err_spam_skipped` | Отправка отменена из-за блокировки рассылки. |
| `err_will_retry` | Временно отклонено, будет повторная попытка. |
| `err_lost` | Письмо потерялось из-за внутренней проблемы Unisender Go. Нужно отправить заново. |

### Пропуски Unisender Go

- `skip_dup_unreachable`, `skip_dup_temp_unreachable`, `skip_dup_mailbox_full` — дубликат, отправка пропущена.
- `not_sent` — общий статус "не отправлено".

⚠️ Список не зафиксирован — Unisender Go добавляет новые статусы. В коде НЕ делай switch с обязательным `default: throw` — логируй и продолжай.

## delivery_info для opened/clicked

При `delivery_info=1` для статусов `opened` и `clicked` приходят дополнительно:

- `user_agent` — браузер/почтовый клиент получателя.
- `ip` — IP получателя.
- Для `clicked` ещё `url` (в `event_data`) — на какую ссылку кликнули.

## Маппинг на бизнес-метрики

| Метрика | Считается как |
| --- | --- |
| **Open rate** | `opened` уникальных / `delivered` уникальных |
| **CTR** | `clicked` уникальных / `delivered` уникальных |
| **CTOR (click-to-open)** | `clicked` уникальных / `opened` уникальных |
| **Bounce rate** | (`hard_bounced` + `soft_bounced`) / `sent` |
| **Complaint rate** | `spam` / `delivered`. Критично держать < 0.1% — иначе репутация падает. |
| **Unsubscribe rate** | `unsubscribed` / `delivered` |
| **Delivery rate** | `delivered` / `sent` |

## Рекомендации хранения в Prisma

Не пытайся хранить "последний статус" в одной строке — это теряет историю. Храни **каждое событие** в `EmailEvent` и считай метрики на лету или через materialized view. Полная схема — в `examples/prisma-schema.prisma`.
