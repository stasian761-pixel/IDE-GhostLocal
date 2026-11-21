# Канонические шаблоны документов («V1 MVP»)

> **Расположение каталога:** `F:\Идеи и MVP\V1 MVP`  
> **Назначение:** Официальные эталонные шаблоны для документации ядра V1 MVP.

---

## 1. Шаблон спецификации локального сервиса API (`Develop/api/[service-name]-api.md`)

```markdown
# [Название сервиса] Specification (V1 MVP)

> **Статус:** ✅ Утверждено  
> **Дата:** [Месяц Год]  
> **Раздел:** Develop / api  
> **Назначение:** [Назначение сервиса в ядре V1 MVP]  
> **Связанные фичи:** [`../../Features/VF-[номер].md`](file:///...)  
> **Связанные таблицы:** [`../../Develop/Data Base/0X-[таблица].md`](file:///...)

---

## 1. Архитектурный контекст (100% Offline-First)

[Описание назначения локального слоя, отсутствие сетевых запросов, время отклика <35 мс.]

```mermaid
sequenceDiagram
    autonumber
    participant UI as Экран ядра V1 MVP
    participant Store as Zustand Store
    participant Service as [Service API]
    participant SQLite as expo-sqlite (WAL)

    UI->>Store: Действие кондитера
    Store->>Service: Вызов расчета / выборки
    Service->>SQLite: Локальный SQL запрос
    SQLite-->>Service: Данные (<5 мс)
    Service-->>Store: Рассчитанный результат
    Store-->>UI: Рендер интерфейса
```

---

## 2. Сигнатуры интерфейсов (TypeScript)

```typescript
export interface [MethodInputDTO] {
  // поля ввода
}

export interface [MethodOutputDTO] {
  // поля вывода
}

export interface [ServiceName]Facade {
  [methodName](input: [MethodInputDTO]): Promise<[MethodOutputDTO]>;
}
```

---

## 3. Производительность и бюджет задержек

- **Время выполнения:** $< 35$ мс.
- **Сетевые вызовы:** $0$ (100% Offline-First).
- **Потребление памяти:** $< 5$ МБ.
```

---

## 2. Шаблон спецификации фичи ядра (`Features/VF-[XXX]-[feature-name].md`)

```markdown
# Feature Specification: VF-[XXX] [Название фичи ядра]

> **Статус:** ✅ Утверждено  
> **Дата:** [Месяц Год]  
> **Раздел:** Features  
> **Периметр ядра:** Строго V1 MVP (12 базовых фичей)  
> **Назначение:** [Краткое описание фичи]  
> **Связанный экран:** [`../Screens/[screen]-screen.md`](file:///...)  
> **Связанная таблица:** [`../Develop/Data Base/[table].md`](file:///...)

---

## 1. Концепция и User Story

- **Как:** [Кондитер на кухне]
- **Я хочу:** [Действие без сложных форм]
- **Чтобы:** [Мгновенный результат / защита от убытка]

---

## 2. Пользовательский сценарий (User Flow)

1. Кондитер открывает экран `app/(tabs)/[route].tsx`.
2. Вводит значение или нажимает кнопку действия ($56$ dp).
3. Система мгновенно пересчитывает данные за $<35$ мс.
4. Результат сохраняется в локальной SQLite базе.

---

## 3. Математические формулы и константы

- **Упёк бисквита:** $+10\%$
- **Технологическая срезка:** $+12\%$
- **Упаковочный комплект:** $+280$ ₽
- **Налог самозанятого:** $4\%$ / $6\%$
- **Формула:**
  $$[Формула]$$

---

## 4. Критерии приемки ядра (Acceptance Criteria)

- [ ] **AC-1:** Время холодного старта $<800$ мс.
- [ ] **AC-2:** Полная автономность без интернет-соединения.
- [ ] **AC-3:** Кнопка действия имеет высоту не менее $56$ dp.
```

---

## 3. Шаблон таблицы SQLite (`Develop/Data Base/[XX]-[table-name].md`)

```markdown
# Database Entity: `[table_name]` (Core V1 MVP)

> **Статус:** ✅ Утверждено  
> **Дата:** [Месяц Год]  
> **Раздел:** Develop / Data Base  
> **Мастер-документ:** [`README.md`](file:///F:/Идеи%20и%20MVP/V1%20MVP/Develop/Data%20Base/README.md)  
> **Назначение:** [Назначение таблицы в ядре V1 MVP]

---

## 1. SQL DDL Определение

```sql
CREATE TABLE IF NOT EXISTS [table_name] (
  id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

## 2. Drizzle ORM Схема (TypeScript)

```typescript
import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const [tableName] = sqliteTable('[table_name]', {
  id: text('id').primaryKey(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
});
```

---

## 3. Спецификация полей таблицы

| Колонка | Тип SQLite | Nullable | По умолчанию | Описание и кулинарные правила |
| :--- | :--- | :---: | :--- | :--- |
| `id` | `TEXT` | ❌ Нет | UUID v4 | Идентификатор |
```

---

## 4. Шаблон спецификации протокола валидации (`Validation/validation-protocol.md`)

```markdown
# Полевой протокол валидации ядра V1 MVP

> **Статус:** ✅ Утверждено  
> **Дата:** [Месяц Год]  
> **Раздел:** Validation  
> **Формат тестирования:** 14 дней с 15 реальными кондитерами

---

## 1. Главные критерии успеха пилота

1. **Удержание Day-7:** $\ge 60\%$ активных кондитеров.
2. **Сформированные сметы:** $\ge 3$ сметы PNG отправлено клиентам каждым кондитером.
3. **Отказоустойчивость:** 0 критических сбоев с потерей данных.

---

## 2. Сценарии проверки и фиксация фидбека

- [ ] Тест 1: Холодный старт и ввод 5 ингредиентов в кладовую.
- [ ] Тест 2: Калькуляция торта с учетом упёка 10% и упаковки 280 ₽.
- [ ] Тест 3: Генерация PNG сметы и отправка в мессенджер MAX.
```
