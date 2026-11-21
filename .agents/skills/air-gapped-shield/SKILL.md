---
name: air-gapped-shield
description: >-
  Активирует Регламент-01: Air-Gapped Shield и 100% Offline-First изоляция для LocalGhost IDE.
  Используй ВСЕГДА, когда работа касается сетевых вызовов, внешних зависимостей, телеметрии,
  скачивания моделей, Git-синхронизации, конфигурации reqwest/tokio или любой сетевой логики.
  Команда вызова: /shield или /air-gapped.
---

# Навык: Air-Gapped Shield и 100% Offline-First Изоляция

> **Правило-источник:** [01-air-gapped-shield-rules.md](file:///k:/New%20project%20IDE/Rules/01-air-gapped-shield-rules.md)  
> **Команда вызова:** `/shield`, `/air-gapped`  
> **Проект:** LocalGhost IDE — Tauri v2 + Rust + React 19

---

## Когда активировать

- Написание Rust-кода с `reqwest`, `tokio::net`, HTTP-клиентами или WebSocket
- Написание фронтенд-кода с `fetch()`, `XMLHttpRequest`, `WebSocket`, `axios`
- Конфигурация URL, доменов, CDN, API-ключей или токенов аутентификации
- Реализация Model Hub Gateway или Git Remote Gateway
- Code review любого PR с изменениями в сетевом слое
- Добавление новой npm/cargo зависимости с HTTP-функциями

---

## Пошаговый протокол для агента

### Шаг 1. Аудит сетевых вызовов

```
ПРОВЕРОЧНЫЙ ВОПРОС — к какому типу относится сетевой вызов?

[ ] 127.0.0.1 / loopback                        → Разрешено всегда
[ ] Model Hub Gateway (Hugging Face CDN)         → Разрешено ТОЛЬКО по согласию пользователя
[ ] Git Remote Gateway (git push/fetch + скан)   → Разрешено ТОЛЬКО по согласию пользователя
[ ] Любой другой внешний адрес                   → BLOCKER — реализация запрещена
```

### Шаг 2. Проверка зависимостей на call-home телеметрию

При добавлении новой зависимости в `Cargo.toml` или `package.json` проверить документацию на встроенную телеметрию. Если присутствует — выбрать аналог без tracking или отключить feature-флагом.

### Шаг 3. Верификация параметров llama-server

```bash
# ПРАВИЛЬНО: привязка к loopback
llama-server.exe \
  --host 127.0.0.1 \
  --port <RANDOM_PORT> \
  --api-key <SESSION_TOKEN>

# ЗАПРЕЩЕНО: открытие наружу — BLOCKER
llama-server.exe --host 0.0.0.0
```

### Шаг 4. Контроль Shield-индикатора в UI

| Состояние Shield | Цвет | Условие |
| :--- | :--- | :--- |
| `Shield: Active (100% Local)` | Зеленый | Нет активных внешних соединений |
| `Shield: Gateway Open (Hugging Face)` | Янтарный | Активна докачка модели |
| `Shield: ALERT` | Красный | Несанкционированная попытка соединения |

### Шаг 5. Checklist перед DONE

- [ ] Нет `fetch()` / `XMLHttpRequest` / `WebSocket` к внешним URL в renderer-процессе
- [ ] Нет несанкционированных `reqwest` вызовов в Rust-ядре
- [ ] `llama-server.exe` привязан к `127.0.0.1`
- [ ] Отсутствует аналитика: Sentry, PostHog, GA, Mixpanel
- [ ] При отключении интернета все функции IDE работают без деградации
