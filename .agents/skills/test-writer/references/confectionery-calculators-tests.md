# Шаблоны тестов кондитерских калькуляторов и математики

> **Назначение:** Коллекция утвержденных эталонных тестов Vitest для проверки кондитерских расчетов, формул упёка, масштабирования форм, валютного округления и защиты от регрессий.  
> **Расположение:** `Skills/test-writer/references/confectionery-calculators-tests.md`  

---

## 1. Защита от IEEE 754 и округление валюты (`roundCurrency`)

Ошибки сложения дробей (например, `0.1 + 0.2 = 0.30000000000000004`) в расчете цен разрушают доверие и вызывают расхождения в сметах.

```typescript
// src/core/calculators/__tests__/currency.test.ts
import { describe, it, expect } from 'vitest';
import { roundCurrency, formatRub } from '../currency';

describe('Валютные утилиты и защита от IEEE 754', () => {
  it('должен устранять аномалии сложения дробных чисел с плавающей запятой', () => {
    const rawSum = 0.1 + 0.2; // 0.30000000000000004
    expect(roundCurrency(rawSum)).toBe(0.3);
  });

  it('должен корректно округлять доли копеек по математическим правилам', () => {
    expect(roundCurrency(1240.505)).toBe(1240.51);
    expect(roundCurrency(1240.504)).toBe(1240.5);
    expect(roundCurrency(10.0)).toBe(10);
    expect(roundCurrency(0.001)).toBe(0);
  });

  it('должен форматировать сумму в рубли с неразрывным пробелом и символом валюты', () => {
    const formatted = formatRub(3500.5);
    // Проверяем наличие неразрывного пробела \u00A0 перед ₽
    expect(formatted).toMatch(/3\s?500,50\u00A0₽|3\s?500.50\u00A0₽/);
  });
});
```

---

## 2. Калькулятор полной себестоимости десерта (`calculateDessertCost`)

Формула себестоимости учитывает:
1. Сырье с учетом упёка ($10\%$) и срезки ($12\%$);
2. Упаковочный комплект: $+280$ ₽ (коробка, подложка, лента);
3. Трудозатраты: $450$ ₽/час $\times$ часы работы;
4. Целевую маржу: от $30\%$ до $70\%$.

```typescript
// src/core/calculators/__tests__/dessert-cost.test.ts
import { describe, it, expect } from 'vitest';
import { calculateDessertCost, type DessertCostInput } from '../dessert-cost';

describe('Калькулятор себестоимости десерта (calculateDessertCost)', () => {
  const baseInput: DessertCostInput = {
    rawIngredientsCostRub: 600, // Сырье до термообработки
    bakeLossPct: 10,            // Упёк 10%
    trimLossPct: 12,            // Срезка бисквита 12%
    packagingCostRub: 280,      // Стандартный упаковочный сет
    laborHours: 2.5,            // 2.5 часа работы
    hourlyRateRub: 450,         // Ставка 450 ₽/час
    targetMarginPercent: 50,    // Маржа 50%
  };

  it('должен вычислять точную себестоимость десерта с учетом труда и упаковки', () => {
    const result = calculateDessertCost(baseInput);

    // Стоимость труда: 2.5 * 450 = 1125 ₽
    expect(result.laborCostRub).toBe(1125);

    // Упаковка: 280 ₽
    expect(result.packagingCostRub).toBe(280);

    // Полная себестоимость: сырье + упаковка + труд = 600 + 280 + 1125 = 2005 ₽
    expect(result.totalCostPriceRub).toBe(2005);
  });

  it('должен корректно рассчитывать рекомендуемую розничную цену по марже', () => {
    // Себестоимость = 2005 ₽, маржа = 50%
    // Цена продажи = Себестоимость / (1 - Маржа/100) = 2005 / 0.5 = 4010 ₽
    const result = calculateDessertCost(baseInput);

    expect(result.recommendedPriceRub).toBe(4010);
    expect(result.grossProfitRub).toBe(2005);
  });

  it('должен бросать типизированную ошибку при марже >= 100% или отрицательной', () => {
    expect(() =>
      calculateDessertCost({ ...baseInput, targetMarginPercent: 100 })
    ).toThrowError(/Маржа не может быть 100% или выше/);

    expect(() =>
      calculateDessertCost({ ...baseInput, targetMarginPercent: -5 })
    ).toThrowError(/Маржа не может быть отрицательной/);
  });
});
```

---

## 3. Масштабирование формы для выпечки (`scaleRecipePan`)

Пересчет граммовок рецепта при смене диаметра или геометрии формы:

```typescript
// src/core/calculators/__tests__/pan-scaler.test.ts
import { describe, it, expect } from 'vitest';
import { calculatePanScalingFactor, scaleIngredients } from '../pan-scaler';

describe('Пересчет форм для выпечки (pan-scaler)', () => {
  it('должен рассчитывать коэффициент увеличения для круглой формы: (D2 / D1)^2', () => {
    // Исходная форма 18 см, целевая 22 см
    // K = (22 / 18)^2 = (1.2222)^2 ≈ 1.4938
    const factor = calculatePanScalingFactor({
      sourceShape: 'round',
      sourceDiameterCm: 18,
      targetShape: 'round',
      targetDiameterCm: 22,
    });

    expect(factor).toBeCloseTo(1.4938, 3);
  });

  it('должен учитывать коэффициент изменения высоты бисквита: K * (H2 / H1)', () => {
    // Исходная: 18 см, высота 6 см. Целевая: 18 см, высота 9 см.
    // K = 1.0 * (9 / 6) = 1.5
    const factor = calculatePanScalingFactor({
      sourceShape: 'round',
      sourceDiameterCm: 18,
      sourceHeightCm: 6,
      targetShape: 'round',
      targetDiameterCm: 18,
      targetHeightCm: 9,
    });

    expect(factor).toBe(1.5);
  });

  it('должен корректно масштабировать граммовки ингредиентов и округлять до целых грамм', () => {
    const ingredients = [
      { name: 'Мука', amountG: 150 },
      { name: 'Сахар', amountG: 120 },
      { name: 'Яйца (шт)', amountG: 3 },
    ];

    const scaled = scaleIngredients(ingredients, 1.4938);

    // 150 * 1.4938 = 224.07 -> 224г
    expect(scaled[0].amountG).toBe(224);
    // 120 * 1.4938 = 179.256 -> 179г
    expect(scaled[1].amountG).toBe(179);
    // Яйца масштабируются пропорционально
    expect(scaled[2].amountG).toBeCloseTo(4.5, 1);
  });

  it('должен предотвращать деление на 0 при нулевом исходном диаметре', () => {
    expect(() =>
      calculatePanScalingFactor({
        sourceShape: 'round',
        sourceDiameterCm: 0,
        targetShape: 'round',
        targetDiameterCm: 20,
      })
    ).toThrowError(/Диаметр формы должен быть больше нуля/);
  });
});
```

---

## 4. Симулятор налога самозанятого НПД (`simulateNpdTax`)

Расчет налоговых отчислений $4\%$ (физлица) / $6\%$ (юрлица) и чистой прибыли «в карман»:

```typescript
// src/core/calculators/__tests__/tax-simulator.test.ts
import { describe, it, expect } from 'vitest';
import { calculateNetProfitAfterTax } from '../tax-simulator';

describe('Симулятор налога самозанятого (НПД)', () => {
  it('должен начислять 4% налога при продаже физическому лицу (B2C)', () => {
    // Выручка 4000 ₽, себестоимость 2000 ₽
    const result = calculateNetProfitAfterTax({
      sellingPriceRub: 4000,
      costPriceRub: 2000,
      clientType: 'individual', // Физлицо -> 4%
    });

    // Налог = 4000 * 0.04 = 160 ₽
    expect(result.taxRatePercent).toBe(4);
    expect(result.taxAmountRub).toBe(160);

    // Чистая прибыль "на руки" = 4000 - 2000 - 160 = 1840 ₽
    expect(result.netProfitRub).toBe(1840);
  });

  it('должен начислять 6% налога при продаже юридическому лицу (B2B)', () => {
    const result = calculateNetProfitAfterTax({
      sellingPriceRub: 10000,
      costPriceRub: 4500,
      clientType: 'legal_entity', // Юрлицо -> 6%
    });

    // Налог = 10000 * 0.06 = 600 ₽
    expect(result.taxRatePercent).toBe(6);
    expect(result.taxAmountRub).toBe(600);

    // Чистая прибыль = 10000 - 4500 - 600 = 4900 ₽
    expect(result.netProfitRub).toBe(4900);
  });
});
```

---

## 5. Защита архива заказов: иммутабельность снимков цен

Критический бизнес-тест: когда кондитер повышает цену творожного сыра Cremette в каталоге, все старые заказы обязаны сохранить ранее замороженную согласованную цену:

```typescript
// src/stores/__tests__/order-price-freeze.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { useCatalogStore } from '../catalog-store';
import { useOrderStore } from '../order-store';

describe('Иммутабельность снимков цен в заказах (Price Freeze)', () => {
  beforeEach(() => {
    useCatalogStore.setState(useCatalogStore.getInitialState(), true);
    useOrderStore.setState(useOrderStore.getInitialState(), true);
  });

  it('подорожание сырья НЕ должно изменять согласованную цену существующего заказа', () => {
    // 1. Создаем десерт по цене 3500 ₽
    useCatalogStore.getState().setIngredients([
      { id: 'ing-cremette', name: 'Сыр Cremette', packagePriceRub: 480 },
    ]);

    // 2. Создаем заказ со слепком цены (FROZEN SNAPSHOT)
    const orderId = useOrderStore.getState().createOrder({
      clientName: 'Анна (Свадебный торт)',
      agreedPriceRub: 3500,
      costPriceSnapshotRub: 1400,
      status: 'baking',
    });

    // 3. Кондитер обновляет цену сырья в «Кладовой» (+50% инфляция)
    useCatalogStore.getState().updateIngredientPrice('ing-cremette', 720);

    // 4. Проверяем, что в заказе цена осталась жестко замороженной
    const order = useOrderStore.getState().getOrderById(orderId);
    expect(order).toBeDefined();
    expect(order?.agreedPriceRub).toBe(3500); // Цена клиенту НЕ изменилась!
    expect(order?.costPriceSnapshotRub).toBe(1400); // Историческая себестоимость сохранена!
  });
});
```
