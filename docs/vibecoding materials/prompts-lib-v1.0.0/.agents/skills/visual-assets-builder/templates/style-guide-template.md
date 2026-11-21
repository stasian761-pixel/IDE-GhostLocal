# Visual Style Guide — {PROJECT_NAME}

> Brand asset: единый источник правды по визуальному стилю проекта. Промпты и концепции конкретных иллюстраций живут в чате со скиллом, не в этом файле.

> Создано {YYYY-MM-DD} через visual-assets-builder.

---

## 1. Project Info

| Поле | Значение |
|---|---|
| Project | {PROJECT_NAME} |
| Тип SaaS | {AI / Productivity / Fintech / Dev tools / Creator / Wellness / Enterprise B2B} |
| Vibe (одно предложение) | {например: «calm, premium, geometric»} |
| Tone keywords (3-5 слов) | {прилагательные} |
| Главный инструмент для генерации | {Midjourney / Recraft / Ideogram / Mix} |

---

## 2. Illustration Style Guide (18 параметров)

### Medium
**Тип**: {3D clay / 2D flat / isometric / hand-drawn / chrome 3D / soft 3D / neo-brutalism / glassmorphism / risograph / editorial / pixel art / Y2K / cutout collage / generative / mixed}
**Sub-style**: {уточнение}

### Color palette
| Роль | Hex | % использования |
|---|---|---|
| Primary | {#XXXXXX} | ~60% |
| Secondary | {#XXXXXX} | ~25% |
| Accent | {#XXXXXX} | ~15% |
| Background | {#XXXXXX} | основной фон |
| Pop / highlight | {#XXXXXX} | редко, для акцентов |

**Правило применения**: {например "70% нейтральный / 20% primary / 10% accent"}

### Shape language
- **Геометрия**: {rounded geometric / sharp angular / organic blobs / mixed}
- **Радиус скругления**: {Npx эквивалент — из UI-стайлгайда}
- **Базовые формы**: {круг, скруглённый прямоугольник, blob, шестиугольник}

### Lines / strokes
- **Outlines**: {нет / 2px constant / inside-only / variable}
- **Stroke caps**: {round / flat}

### Perspective
{front-on flat / isometric 30°/30° / 3/4 view / top-down}

### Lighting
- **Тип**: {flat / soft ambient / key light / glow / studio softbox}
- **Направление**: {top-left / top / 3/4 / none}
- **Тени**: {нет / мягкие AO / drop shadows запрещены}

### Materials & textures
- **Поверхность**: {matte / glossy / frosted glass / paper / clay}
- **Текстуры**: {гладкие / film grain / paper noise / нет}

### Composition
- **Subject placement**: {centered / rule of thirds / off-center}
- **Negative space**: {много / умеренно / плотно}
- **Aspect ratios**: Hero 16:9 · Cards 1:1 · Dividers 3:1 · Empty states 1:1 · Logo 1:1

### Depth
{Fully flat / subtle layered shadows / volumetric 3D}

### Characters / people
- **Присутствие**: {нет — только объекты / faceless geometric / cartoon с лицами / abstract силуэты}
- {если есть — proportions, стиль лиц, diversity}

### Environments
- **Тип**: {solid color / soft gradient / abstract floating shapes / realistic scenes}
- **Уровень детализации**: {минимальный / средний / детальный}

### Props library
Каноничный вид повторяющихся объектов:
- {Laptop / dashboard / document / chart / gear / lightbulb / lock — стиль каждого}

### Iconography relationship
{Чем иллюстрации отличаются от иконок: масштаб, детализация, цвет}

### DON'Ts
- {no realistic photography}
- {no harsh drop shadows}
- {no neon / oversaturated colors}
- {no realistic faces}
- {no busy backgrounds}
- {другие don'ts пользователя}

### Use-case mapping
| Use case | Параметры |
|---|---|
| Hero (16:9) | single focal subject, full palette, максимальная композиция |
| Step illustrations (1:1) | simple object + 1 prop, 2-3 colors |
| Section dividers (3:1) | abstract pattern only |
| Empty states (1:1) | один icon-style объект, минимум деталей |
| Feature cards | средняя сложность |
| Favicon (16×16) | максимально упрощённый primary mark |
| OG image (1200×630) | hero illustration + текст title |

---

## 3. Universal Style Block

> Готовый английский текст. Подставляется в каждый промпт после описания subject. Скилл использует его при выдаче промптов в чате.

```
{medium}, {style descriptors}, palette of {primary hex} and {accent hex}, {bg hex} background,
{lighting model with direction}, {composition rules}, {perspective},
{mood keywords}
```

Пример заполненного:
```
3D clay render, soft matte material, minimal geometric shapes,
palette of indigo #4F46E5, mint #34D399, cream #FAFAFA background,
soft top-left key light with gentle ambient occlusion,
centered composition with generous negative space, isometric 30°,
calm and optimistic mood
```

---

## 4. Logo

### Выбранный тип
{Wordmark / Lettermark / Pictorial mark / Abstract mark / Combination mark}

### Концепция
{Описание на русском: что именно за форма, какой смысл, какая уникальная деталь делает логотип запоминающимся}

### English brief (для подстановки в промпты при генерации)
```
{2-3 предложения на английском с детальным описанием формы, цвета, балансировки}
```

### Tone
{Minimal & precise / Playful & warm / Premium & sophisticated / Bold & confident / Technical & sharp}

---

## 5. Notes

> Здесь может быть всё что важно помнить — кастомные договорённости, ссылки на референсы, замечания после первых генераций.

- {например: «иконки в favicon должны быть простой геометрической формы»}
- {например: «избегать chrome reflections в иллюстрациях ниже hero — слишком тяжело»}
