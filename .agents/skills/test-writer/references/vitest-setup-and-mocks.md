# Конфигурация Vitest и нативные моки Expo SDK 52

> **Назначение:** Полное инженерное руководство по настройке тестового окружения Vitest, React Native Testing Library и созданию готовых моков нативных модулей Expo SDK 52+ для проектов «BakeCost Pro».  
> **Расположение:** `Skills/test-writer/references/vitest-setup-and-mocks.md`  

---

## 1. Конфигурационный файл `vitest.config.ts`

Файл конфигурации настраивает среду выполнения, поддержку TypeScript, алиасы путей `@/*` и строгие пороги покрытия:

```typescript
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node', // Для чистых калькуляторов и сторов; для JSX-компонентов используется jsdom или happy-dom
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/__tests__/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      thresholds: {
        // 100% покрытие для критической математики себестоимости и калькуляторов
        'src/core/calculators/**': {
          lines: 100,
          functions: 100,
          branches: 100,
          statements: 100,
        },
        // Не менее 85% покрытия для сторов Zustand и сервисов
        'src/stores/**': {
          lines: 85,
          functions: 85,
          branches: 80,
          statements: 85,
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
```

---

## 2. Глобальный сетап `src/test/setup.ts`

Глобальный файл инициализации подключает моки всех нативных модулей мобильного устройства:

```typescript
import { vi, beforeEach } from 'vitest';

// Сброс всех моков перед каждым тестом
beforeEach(() => {
  vi.clearAllMocks();
});

// 1. Мокирование Expo Haptics
vi.mock('expo-haptics', () => ({
  impactAsync: vi.fn().mockResolvedValue(undefined),
  notificationAsync: vi.fn().mockResolvedValue(undefined),
  selectionAsync: vi.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));

// 2. Мокирование Expo Keep-Awake
vi.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: vi.fn().mockResolvedValue(undefined),
  deactivateKeepAwakeAsync: vi.fn().mockResolvedValue(undefined),
  useKeepAwake: vi.fn(),
}));

// 3. Мокирование Expo Router
vi.mock('expo-router', () => {
  const pushMock = vi.fn();
  const replaceMock = vi.fn();
  const backMock = vi.fn();
  return {
    useRouter: () => ({
      push: pushMock,
      replace: replaceMock,
      back: backMock,
      setParams: vi.fn(),
    }),
    useLocalSearchParams: vi.fn(() => ({})),
    useSegments: vi.fn(() => []),
    usePathname: vi.fn(() => '/'),
    Link: 'Link',
    router: {
      push: pushMock,
      replace: replaceMock,
      back: backMock,
    },
  };
});

// 4. Мокирование react-native-mmkv (In-Memory Key-Value Storage)
vi.mock('react-native-mmkv', () => {
  const storage = new Map<string, string | number | boolean>();
  return {
    MMKV: class {
      set(key: string, value: string | number | boolean) {
        storage.set(key, value);
      }
      getString(key: string) {
        const val = storage.get(key);
        return typeof val === 'string' ? val : undefined;
      }
      getNumber(key: string) {
        const val = storage.get(key);
        return typeof val === 'number' ? val : undefined;
      }
      getBoolean(key: string) {
        const val = storage.get(key);
        return typeof val === 'boolean' ? val : undefined;
      }
      delete(key: string) {
        storage.delete(key);
      }
      clearAll() {
        storage.clear();
      }
      contains(key: string) {
        return storage.has(key);
      }
    },
  };
});

// 5. Мокирование react-native-view-shot
vi.mock('react-native-view-shot', () => ({
  captureRef: vi.fn().mockResolvedValue('file:///data/cache/quote-preview.png'),
}));

// 6. Мокирование Expo Sharing и File System
vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn().mockResolvedValue(true),
  shareAsync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('expo-file-system', () => ({
  documentDirectory: 'file:///app-data/documents/',
  cacheDirectory: 'file:///app-data/cache/',
  writeAsStringAsync: vi.fn().mockResolvedValue(undefined),
  readAsStringAsync: vi.fn().mockResolvedValue(''),
  deleteAsync: vi.fn().mockResolvedValue(undefined),
  getInfoAsync: vi.fn().mockResolvedValue({ exists: true, size: 1024 }),
}));

// 7. Мокирование Expo Linking
vi.mock('expo-linking', () => ({
  openURL: vi.fn().mockResolvedValue(true),
  canOpenURL: vi.fn().mockResolvedValue(true),
  createURL: vi.fn((path: string) => `bakecostpro://${path}`),
}));
```

---

## 3. Мокирование Expo SQLite и Drizzle ORM

Для тестирования операций базы данных в среде Node.js / Vitest используется либо In-Memory SQLite мок, либо драйвер `better-sqlite3`:

```typescript
// src/test/mocks/expo-sqlite.ts
import { vi } from 'vitest';

export interface MockDatabase {
  execAsync: ReturnType<typeof vi.fn>;
  runAsync: ReturnType<typeof vi.fn>;
  getAllAsync: ReturnType<typeof vi.fn>;
  getFirstAsync: ReturnType<typeof vi.fn>;
  withTransactionAsync: (cb: () => Promise<unknown>) => Promise<unknown>;
}

export function createMockSQLiteDatabase(): MockDatabase {
  return {
    execAsync: vi.fn().mockResolvedValue(undefined),
    runAsync: vi.fn().mockResolvedValue({ lastInsertRowId: 1, changes: 1 }),
    getAllAsync: vi.fn().mockResolvedValue([]),
    getFirstAsync: vi.fn().mockResolvedValue(null),
    withTransactionAsync: async (callback) => {
      return await callback();
    },
  };
}

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn().mockImplementation(async () => {
    const db = createMockSQLiteDatabase();
    // Обязательная имитация PRAGMA foreign_keys = ON;
    await db.execAsync('PRAGMA foreign_keys = ON;');
    return db;
  }),
}));
```

---

## 4. Паттерн изоляции и тестирования Zustand-сторов

Сторы Zustand сохраняют состояние между тестами, если их не сбрасывать. Это приводит к скрытым флаки-тестам.  
**Обязательный шаблон тестирования любого Zustand-стора:**

```typescript
// src/stores/__tests__/catalog-store.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { useCatalogStore } from '../catalog-store';

describe('CatalogStore (Zustand)', () => {
  const initialSnapshot = useCatalogStore.getState();

  // Обязательный сброс стейта до исходного перед каждым тестом
  beforeEach(() => {
    useCatalogStore.setState(initialSnapshot, true);
  });

  it('должен мгновенно пересчитывать себестоимость десерта при изменении цены сырья', () => {
    // 1. Инициализируем тестовые ингредиенты и десерт
    useCatalogStore.getState().setIngredients([
      { id: 'ing-1', name: 'Сливочное масло 82.5%', packagePriceRub: 240, packageWeightG: 180, costPerUnit: 1.3333 },
    ]);

    useCatalogStore.getState().setDessert({
      id: 'des-1',
      name: 'Медовик',
      laborHours: 2.0,
      packagingCostRub: 280,
      targetMarginPercent: 50,
      components: [{ ingredientId: 'ing-1', rawWeightG: 200 }],
    });

    // 2. Замеряем время каскадного пересчета
    const startTime = performance.now();
    useCatalogStore.getState().updateIngredientPrice('ing-1', 300); // Подорожание масла
    const duration = performance.now() - startTime;

    // 3. Проверяем архитектурный NFR: каскад < 35 мс
    expect(duration).toBeLessThan(35);

    // 4. Проверяем корректность новой себестоимости
    const updatedDessert = useCatalogStore.getState().getDessertById('des-1');
    expect(updatedDessert).toBeDefined();
    // 200г * (300/180) + упаковка 280 + работа (2ч * 450)
    expect(updatedDessert?.calculatedCostPriceRub).toBeGreaterThan(1500);
  });
});
```

---

## 5. Тестирование дат и дедлайнов (`dayjs` + `vi.useFakeTimers`)

Все расчеты сроков годности и дедлайнов заказов зависят от текущего времени. Чтобы тесты не ломались в полночь, используется фиксация системного таймера:

```typescript
// src/core/dates/__tests__/order-timeline.test.ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import dayjs from 'dayjs';
import 'dayjs/locale/ru';
import { getOrderUrgencyStatus } from '../order-timeline';

describe('OrderTimeline (Dayjs)', () => {
  beforeEach(() => {
    dayjs.locale('ru');
    // Фиксируем системное время на "2026-09-24T10:00:00.000Z"
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-24T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('должен помечать заказ как "urgent", если до сдачи осталось менее 6 часов', () => {
    const dueTime = '2026-09-24T14:00:00.000Z'; // 4 часа до сдачи
    const status = getOrderUrgencyStatus(dueTime);

    expect(status).toBe('urgent');
  });

  it('должен корректно формировать русский текст дедлайна', () => {
    const dueTime = '2026-09-24T18:00:00.000Z';
    const formatted = dayjs(dueTime).format('D MMMM, HH:mm');

    expect(formatted).toBe('24 сентября, 18:00');
  });
});
```
