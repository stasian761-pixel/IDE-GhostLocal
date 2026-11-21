# Лучшие практики составления запросов Context7

Чтобы получать максимально точные сигнатуры API и релевантный код без «воды», следуйте этим правилам.

---

## 1. Принцип одного концепта (Single Concept Queries)

Каждый запрос должен быть сфокусирован на **одной** функциональной задаче.

### Почему это важно:
Если в один запрос поместить несколько разных тем (например, «маршрутизация, авторизация и хранение в БД»), поисковый алгоритм вынужден искать документ, где упоминаются все три слова сразу. В итоге возвращаются либо обзорные маркетинговые страницы, либо нерелевантные фрагменты.

### Примеры разделения:

- ❌ **Плохо:** `npx ctx7@latest docs /websites/expo_dev "router stack navigation and expo-sqlite storage and authentication"`
- ✅ **Правильно (3 отдельных точечных запроса):**
  1. `/websites/expo_dev` с запросом `"Expo Router Stack screen options and navigation params"`
  2. `/websites/expo_dev` с запросом `"expo-sqlite database withExclusiveTransactionAsync"`
  3. `/websites/expo_dev` с запросом `"expo-auth-session OAuth2 authorization code flow with PKCE"`

---

## 2. Формулируйте запрос как тему документации, а не пользовательскую проблему

Алгоритм ищет совпадения по заголовкам документации, именам функций и описаниям параметров.

| Намерение пользователя | ❌ Неэффективный запрос | ✅ Эффективный запрос |
| :--- | :--- | :--- |
| Как сохранять данные в SQLite без блокировки интерфейса | `"my app freezes when saving data"` | `"expo-sqlite prepareAsync and runAsync parameter binding WAL mode"` |
| Как связать состояние стора с AsyncStorage | `"save my cart items so they don't disappear on reload"` | `"zustand persist middleware AsyncStorage createJSONStorage"` |
| Как тестировать хук состояния | `"test doesn't work with react"` | `"vitest renderHook act userEvent React Native Testing Library"` |
| Как стилизовать компонент через NativeWind | `"tailwind classes not working in native"` | `"nativewind styled components className cssInterop Expo SDK 52"` |

---

## 3. Точные названия библиотек на шаге `resolve-library-id`

Используйте официальные имена с дефисами и точками:
- `expo-sqlite` (а не `exposqlite`)
- `drizzle-orm` (а не `drizzle`)
- `next.js` (а не `nextjs`)
- `react-native-reanimated` (а не `reanimated`)
- `@react-native-async-storage/async-storage` или `async-storage`

---

## 4. Конфиденциальность данных

> [!CAUTION]
> **Никогда не передавайте в параметре `query`:**
> - Персональные данные, пароли или токены.
> - Секретные ключи API (`sk_live_...`, JWT токены).
> - Проприетарные данные бизнеса или клиентов.
> Запрос отправляется на публичные эндпоинты Context7 для семантического поиска по индексу документации.
