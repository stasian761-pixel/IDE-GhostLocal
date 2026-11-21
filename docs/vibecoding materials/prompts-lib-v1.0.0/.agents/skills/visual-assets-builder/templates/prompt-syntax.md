# Prompt Syntax — особенности по инструментам

> Шпаргалка для генерации специфичных промптов под каждый инструмент.

---

## 🌐 Главное правило

**ВСЕ ПРОМПТЫ — НА АНГЛИЙСКОМ.** AI-генераторы (Midjourney / Recraft / Ideogram / Flux / GPT image / Nano Banana) обучены преимущественно на английских описаниях и значительно лучше понимают английский. Промпты на русском дают худшее качество, неточный subject matching и непонимание стилистических терминов.

Это правило **не подлежит обсуждению** даже если пользователь говорит «давай по-русски». Если пользователь сам описывает что-то на русском (subject, концепцию) — переведи это на английский перед использованием в промпте.

Объяснения, рекомендации, мета-комментарии — на языке пользователя (русский, если он на русском). Сам промпт в кодовом блоке — английский.

---

## Универсальный промпт (база)

Структура из 9 блоков:

```
[SUBJECT + ACTION], [MEDIUM], [STYLE DESCRIPTORS], [COLOR PALETTE], [LIGHTING], [COMPOSITION], [PERSPECTIVE], [MOOD], [TECHNICAL]
```

Пример:
```
A smiling envelope flying into an inbox, 3D clay render, minimal geometric shapes, soft matte material, palette of indigo #4F46E5, mint #34D399, cream #FAFAFA background, soft top-left key light with gentle ambient occlusion, centered composition with generous negative space, isometric 30° angle, calm and optimistic mood, aspect ratio 16:9
```

Этот формат работает в любом AI-генераторе.

---

## Midjourney v7/v8

### Синтаксис

```
[prompt на английском] --ar [ratio] --sref [code] --sw [0-1000] --stylize [0-1000] --v 7
```

### Параметры
- `--ar 16:9` — соотношение сторон. Hero: `16:9`. Карточки: `1:1`. Section: `3:1`. Логотип: `1:1`.
- `--sref [CODE]` — Style Reference. **Ключевой параметр консистентности.** Получи код от первой сгенерированной картинки и используй во всех остальных.
- `--sw 80` — Style Weight (0-1000, дефолт 100). Опускай до 50-80 если sref «забивает» промпт.
- `--stylize 250` — насколько MJ может «художничать» (0-1000, дефолт 100). Для лендинга — 100-300.
- `--no [список]` — негативный промпт. Например `--no text, watermark, signature`.
- `--p [PROFILE_ID]` — Personalization (если включён в аккаунте).

### Workflow для серии

1. Сгенерируй hero-картинку с `--sref random`
2. После того как нравится результат — открой картинку в MJ → нажми `...sref` → скопируй код
3. Замени `--sref random` на конкретный код во всех остальных промптах
4. Все картинки серии получат единый стиль

### Полный пример промпта Midjourney

```
A smiling envelope flying into an inbox, 3D clay render, minimal geometric shapes, soft matte material, indigo and mint palette, cream background, soft top-left key light, gentle ambient occlusion, centered composition, generous negative space, isometric angle, calm and optimistic mood --ar 16:9 --sref [SLOT_FOR_SREF_CODE] --sw 80 --stylize 250 --no text, watermark, realistic photo
```

⚠️ **Не работает в MJ**: hex-коды (он их не понимает) — используй именованные цвета («indigo», «mint cream»).

---

## Recraft V3/V4

### Подход
В Recraft нет CLI-флагов как у MJ. Вместо них — UI с настройками:
- **Style**: выбери Custom Style (свой) или один из встроенных
- **Aspect ratio**: 16:9 / 1:1 / 3:2 / 9:16
- **Format**: PNG (raster) или **SVG** (vector)
- **Background**: solid / transparent

### Workflow для серии

1. Создай **Custom Style**: загрузи 3-5 reference картинок (anchor + варианты) или опиши стиль текстом.
2. Сохрани стиль с понятным именем («{PROJECT_NAME} Illustrations»).
3. Для каждой картинки серии: выбирай этот Custom Style → пишешь только subject + сцену.

Альтернатива — **Set generation**: вводишь 6 промптов одним батчем → получаешь 6 связанных картинок в одном стиле.

### Формат промпта в Recraft

В Recraft синтаксис conversational — пишешь как человеку:

```
A smiling envelope flying into an inbox, in a clean minimal geometric style, with subtle clay-like texture, centered composition with negative space, isometric perspective, optimistic mood.

Style: {PROJECT_NAME} Illustrations (Custom Style)
Aspect ratio: 16:9
Format: PNG
Background: solid cream
```

### Для логотипа в Recraft

```
A minimal geometric monogram of the letter "[X]" formed by two interlocking shapes, clean vector lines, single accent color (indigo #4F46E5), centered on white background, scalable and balanced, recognizable at 16px.

Style: vector illustration
Format: SVG
Aspect ratio: 1:1
```

---

## Ideogram 3.0

### Синтаксис
Не флаги — UI-параметры:
- **Style Code**: ключ к консистентности. Получи от первой картинки и переиспользуй.
- **Style Reference**: загрузить до 3 reference images.
- **Aspect ratio**: 16:9 / 1:1 / 9:16 / 3:2.
- **Magic Prompt**: оставляй OFF (он переделает твой промпт).
- **Rendering**: Quality (медленнее, лучше) vs Turbo (быстро, дешевле).

### Сила Ideogram
**Лучший в индустрии рендер текста внутри картинки.** Используй когда:
- Hero с надписью внутри иллюстрации
- Иллюстрация с UI-mockup (где видны слова)
- Постеры / баннеры с текстом

### Workflow для серии

1. Сгенерируй первую картинку с Random Style.
2. Под результатом — кнопка «Style Code» → скопируй.
3. В следующих промптах вставляй этот Style Code.

### Формат промпта в Ideogram

```
A smiling envelope flying into an inbox, with text "Step 1" visible on a small label, 3D clay render style, indigo and mint palette, cream background, soft lighting, centered, isometric view.

Style Code: [SLOT_FOR_STYLE_CODE]
Aspect ratio: 16:9
Magic Prompt: OFF
Rendering: Quality
```

⚠️ **Преимущество**: понимает hex-коды лучше MJ. Можешь писать «indigo #4F46E5».

---

## Логотип — 4 разных подхода

### A. Recraft (native SVG — рекомендую)

```
A minimal geometric wordmark logo for "{PROJECT_NAME}", lowercase letters, custom letterforms with subtle character (e.g., a curved descender on the 'g'), single color {ACCENT_HEX}, balanced and scalable, recognizable at 16px favicon size.

Style: vector illustration
Format: SVG
Aspect ratio: 16:9 (для wordmark) или 1:1 (для монограммы)
Background: transparent
```

### B. Ideogram (если в логотипе есть текст)

```
A minimal modern wordmark "{PROJECT_NAME}" on white background, lowercase sans-serif typography with one custom letter detail, single color {ACCENT_HEX}, professional SaaS logo style, clean and balanced.

Style Code: [SLOT — найди подходящий через Random Style]
Aspect ratio: 16:9
Rendering: Quality
```

### C. Midjourney (для эстетики, потом векторизация)

```
A minimal modern logo concept for "{PROJECT_NAME}", abstract geometric monogram formed from {SHAPES}, single accent color, clean white background, vector-friendly design, professional SaaS branding, balanced composition --ar 1:1 --stylize 100 --no text, watermark, complex details, gradients
```

Дальше: получившийся PNG прогоняй через [vectorizer.ai](https://vectorizer.ai) или Illustrator Image Trace → получишь SVG.

### D. ChatGPT / Claude (для простой геометрической монограммы)

Промпт в LLM:

```
Создай SVG-код минималистичного логотипа для SaaS-приложения "{PROJECT_NAME}".

Требования:
- Стиль: минимал геометрический wordmark или монограмма
- Цвет: {ACCENT_HEX}
- Фон: прозрачный
- ViewBox: 0 0 200 60 (для wordmark) или 0 0 100 100 (для монограммы)
- Без gradient — только solid fill
- Без текста внутри (буквы как пути, не как <text>)
- Должен быть читаемым при размере 16×16px

Сгенерируй 3 варианта с разной концепцией. Выведи готовый SVG-код для каждого.
```

---

## Бонус-промпты

### Favicon (16×16, 32×32)

```
A simplified version of {PROJECT_NAME} logo, only the icon mark (no text), single color, maximum simplicity, optimized for 16x16 pixel rendering, scalable SVG paths.
```

Рекомендация: Recraft с Format: SVG.

### OG image (1200×630)

```
A hero illustration featuring [main subject of product], 3D clay render in our brand style, indigo and mint palette, soft lighting, with bold sans-serif title "{TAGLINE}" placed in upper-left third, generous negative space, social-share optimized.

Aspect ratio: 1200:630 или 1.91:1
```

Рекомендация: Ideogram (умеет текст).

### Empty state

```
A minimal illustration of [neutral concept — empty folder, single floating object, calm scene], same style as series, very simple composition, palette reduced to 2-3 colors, lots of negative space, calm mood.

Aspect ratio: 1:1
```

---

## Style Anchor — рекомендуемые subjects и workflow

> Anchor — нейтральная тестовая картинка для проверки и фиксации стиля. См. SUB_ANCHOR в SKILL.md.

### Принципы выбора subject для anchor

- Один объект, максимум один prop рядом
- Не привязан к контенту лендинга (не Hero / не «как это работает»)
- Показывает максимум стилевых параметров (палитру, материал, освещение, перспективу)
- Прост достаточно чтобы инструмент сфокусировался на стиле, а не на сложном содержании

### Универсальные neutral subjects (подходят для любого стиля)

- `A floating sphere with subtle surface details`
- `A stack of three rounded cards floating above each other`
- `A glowing lightbulb with subtle particles around it`
- `An open document with abstract content flowing out`
- `A floating cube with one rounded edge`
- `A simple gear icon on neutral background`
- `An abstract ribbon of data forming a gentle curve`
- `A pair of orbiting orbs with a faint connection line`

### Subjects под тип SaaS (нейтрально-тематические)

| Тип SaaS | Subject |
|---|---|
| AI / ML | `A glowing neural network node with soft connections`, `An abstract brain-like orb in soft material`, `A data ribbon flowing through space` |
| Productivity | `A floating to-do card with a checkmark`, `An open notebook with simple lines`, `A stack of clean documents` |
| Fintech | `A floating coin with subtle reflections`, `An abstract growth arrow rising`, `A vault-like rounded shape` |
| Dev tools | `A floating code block with abstract syntax`, `A simple terminal window`, `Three stacked layers representing a build` |
| Wellness | `A gentle plant sprout`, `A balanced stone tower`, `A soft glowing orb` |
| Creator tools | `A spotlight beam shining on neutral surface`, `A microphone with soft waves`, `A floating canvas` |
| Enterprise B2B | `Three orchestrated cubes connecting`, `An abstract org-chart shape`, `A neutral dashboard mockup` |

### Шаблон промпта для anchor

```
[neutral subject], [Universal Style Block из файла visual-style-guide.md]
--ar 1:1
```

Все три части — на английском.

### Workflow фиксации стиля по инструментам

#### 🎯 Recraft (рекомендуется для лендинга)

1. Generate → вставь промпт anchor
2. Если результат нравится → под картинкой выпадающее меню (⋯) → **«Use as style reference»** или **«Create style from this image»**
3. Дай имя Custom Style — например **«{PROJECT_NAME} Illustrations»**
4. **Опционально, но рекомендуется усиление**:
   - Сгенерируй ещё 2-4 разных subjects в этом стиле (используя уже созданный Custom Style)
   - Edit Custom Style → Add reference images → добавь все 3-5 картинок
   - Это делает стиль значительно стабильнее на новых сюжетах

**Где живёт стиль**: в твоём аккаунте Recraft → Styles → My Custom Styles.

#### 🎨 Midjourney

1. Прогон промпта с флагом `--sref random`:
   ```
   [промпт] --sref random --sw 80 --stylize 250 --ar 1:1
   ```
2. Если результат нравится → клик по картинке → правая панель → **`...sref`** → копируй 10-значный код
3. Этот код подставляй в каждый будущий промпт: `--sref 2584644034 --sw 80`

**Где живёт стиль**: код — глобальный идентификатор в MJ. Запиши его в Notion / favorites или просто запомни (или храни код прямо в Universal Style Block файла).

#### 📝 Ideogram

1. Прогон промпта с `Style: Random`
2. Если нравится → под картинкой кнопка **«Style Code»** → копируй
3. В новых промптах подставляй Style Code field

**Где живёт стиль**: Style Code привязан к стилю (не к аккаунту). Можно поделиться с командой.

#### Что делать если результат не нравится

| Что не так | Что править в Style Guide |
|---|---|
| Цвета другие | Секция «Color palette» — точные hex |
| Материал слишком гладкий/шероховатый | «Materials & textures» |
| Освещение жёсткое | «Lighting» (мягче, направление) |
| Сцена слишком сложная | Секция «Composition» (centered + generous negative space) |
| Стиль «не тот» | Секция «Medium» — возможно нужен другой вариант (3D clay vs chrome vs soft 3D) |

После корректировки Style Guide — выдай новый промпт anchor.

---

## Style descriptor library — фразы под каждый стиль

> Это «medium + style descriptors» блок промпта. Подставляй в зависимости от выбранного направления в Q2. Это самое важное — именно это определяет визуальный отпечаток.

### 1. 3D clay render
```
3D clay render, soft matte clay material, minimal geometric shapes, smooth rounded surfaces, gentle ambient occlusion, subtle highlights, no glossy reflections, premium and friendly
```

### 2. 2D flat vector
```
2D flat vector illustration, clean geometric shapes, solid fills, no gradients, no outlines, minimalist composition, no realistic textures, professional SaaS aesthetic
```

### 3. Isometric
```
isometric illustration, 30/30 degree angle projection, technical precision, geometric simplicity, flat colors with subtle shading on faces, clean architecture-style composition
```

### 4. Hand-drawn / sketchy
```
hand-drawn marker sketch illustration, slightly imperfect lines, soft pencil texture, casual and friendly tone, Notion-style doodle, warm and approachable, monochrome with subtle accent color
```

### 5. Chrome / Liquid metal 3D
```
chrome liquid metal 3D render, highly reflective polished surface, metallic sheen, soft studio lighting with subtle reflections, abstract organic shapes, sleek and futuristic, mirror-like material, modern AI aesthetic
```

### 6. Soft 3D / Marshmallow
```
soft 3D marshmallow render, pastel colors, fluffy cloud-like volumetric shapes, plush rounded geometry, subtle subsurface scattering, dreamy soft lighting, premium and friendly, organic curves
```

### 7. Neo-brutalism
```
neo-brutalist illustration, thick bold black outlines (3-5px), hard offset drop shadows (no blur), flat saturated colors, raw and unpolished aesthetic, geometric blocky shapes, retro-confident style
```

### 8. Glassmorphism / Liquid Glass
```
glassmorphism illustration, frosted glass effect, translucent layered surfaces, subtle blur and refraction, soft pastel gradients behind glass, modern Apple Liquid Glass aesthetic, premium and ethereal
```

### 9. Risograph / Print
```
risograph print illustration, limited 2-3 color palette with overprint effect, visible paper grain texture, slight color misregistration, ink-dot pattern, hand-printed aesthetic, indie design studio style
```

### 10. Editorial / Magazine
```
editorial magazine illustration, typography-driven composition, elegant serif headlines integrated into the image, sophisticated color palette, photo-collage feel, New Yorker style, refined and intelligent
```

### 11. Pixel art / 8-bit retro
```
pixel art illustration, 16-bit retro game aesthetic, sharp pixel edges (no antialiasing), limited 8-color palette, isometric or side view, nostalgic gaming feel, indie developer style
```

### 12. Y2K / Retro-futurism
```
Y2K retro-futurist style, chrome metallic bevels, lens flares and reflections, glossy plastic surfaces, 2000s gradient palette (silver, electric blue, pink, lime), tech-optimistic aesthetic, Frutiger Aero vibe
```

### 13. Cutout collage
```
cutout collage style, mixed photographic elements with bold typography, asymmetric layered composition, magazine-style overlapping shapes, paper texture, sophisticated editorial aesthetic, Stripe Sessions vibe
```

### 14. Generative / Particle art
```
generative algorithmic art, abstract particle systems, mathematical curves and flow fields, monochromatic with single accent, tech-precision aesthetic, code-art style, p5.js-inspired, futuristic and minimal
```

---

## Slot reference (что подставить во ВСЕХ промптах)

После первой генерации замени:

- `[SLOT_FOR_SREF_CODE]` → Midjourney sref код (например `2584644034`)
- `[SLOT_FOR_STYLE_CODE]` → Ideogram Style Code
- `{PROJECT_NAME}` → название твоего продукта
- `{ACCENT_HEX}` → твой акцентный hex
- `{TAGLINE}` → главный заголовок
- `{SHAPES}` → формы релевантные продукту (например "two overlapping circles", "abstract data shape")
