# Design System Extractor

## Instructions

You are a senior design systems architect. I have selected an HTML page as my preferred visual direction. Your task is to **deeply analyze its design** and produce a comprehensive design system documentation split across multiple files.

**Analyze the following HTML page:**

```html
{{PASTE_SELECTED_HTML_HERE}}
```

---

## Output Format

Create **5 files**, all in the same folder. Output each file using this exact format:

```
### FILE: filename.ext
[file contents]
### END FILE
```

No commentary outside of the file blocks. The files are:

| File | Purpose |
|------|---------|
| `index.md` | Main entry point: system overview, Style Fingerprint, CSS Variables, Anti-patterns, links to all files |
| `identity.md` | Full visual identity prose — for deep design reference and new concept generation |
| `tokens.md` | All design tokens as tables — colors, typography scale, spacing, shape, motion |
| `components.css` | Ready-to-use CSS for all components |
| `sections.md` | Page section composition patterns |

---

# Design System

### FILE: index.md

# [Design System Name]

> One-line description of the style and mood.

## Files

| File | Use when |
|------|----------|
| [identity.md](./identity.md) | Generating a new design concept, choosing visual direction, deep style reference |
| [tokens.md](./tokens.md) | Implementing precise values: colors, typography scale, spacing, motion |
| [components.css](./components.css) | Building or styling UI components |
| [sections.md](./sections.md) | Assembling full pages from sections |

---

## Style Fingerprint

> Inject this into every AI generation request as system context.
> These are strict constraints — not suggestions.

- ✅ ...
- ✅ ...
- ✅ ...
- ✅ ...
- ✅ ...
- ✅ ...
- ✅ ...
- ✅ ...

---

## Anti-patterns

- ❌ ...
- ❌ ...
- ❌ ...

---

## CSS Variables

```css
:root {
  /* Colors */
  --color-primary:          #______;
  --color-primary-hover:    #______;
  --color-bg:               #______;
  --color-surface:          #______;
  --color-surface-alt:      #______;
  --color-border:           #______;
  --color-border-subtle:    #______;
  --color-text:             #______;
  --color-text-secondary:   #______;
  --color-text-muted:       #______;
  --color-text-on-primary:  #______;

  /* Semantic */
  --color-success:  #______;
  --color-warning:  #______;
  --color-danger:   #______;
  --color-info:     #______;

  /* Border Radius */
  --radius-sm:   __px;
  --radius-md:   __px;
  --radius-lg:   __px;
  --radius-xl:   __px;
  --radius-2xl:  __px;
  --radius-full: 9999px;

  /* Spacing */
  --space-xs:  __px;
  --space-sm:  __px;
  --space-md:  __px;
  --space-lg:  __px;
  --space-xl:  __px;
  --space-2xl: __px;

  /* Typography */
  --font-main: '______', sans-serif;
  --font-mono: '______', monospace;

  /* Motion */
  --duration-short:  ____ms;
  --duration-medium: ____ms;
  --duration-long:   ____ms;
  --easing-default:  cubic-bezier(...);
  --easing-enter:    cubic-bezier(...);
  --easing-exit:     cubic-bezier(...);

  /* Shadows */
  --shadow-sm: ...;
  --shadow-md: ...;
  --shadow-lg: ...;
}
```

### END FILE

---

### FILE: identity.md

# Visual Identity

## Tone

<!-- 5–7 adjectives describing the visual style -->

**This interface looks like:** ...

**This interface does NOT look like:** ...

---

## Overall Aesthetic & Mood

<!-- What design movement or style does this reference? (e.g. Swiss rationalism, neo-brutalism, soft minimalism, dark tech, retro editorial) What emotion or brand personality does it communicate? Be specific and concrete — avoid vague adjectives. -->

---

## Color Philosophy

<!-- How is color used — dominant color roles, accent logic, background/surface layering strategy. What is the emotional intent of the palette? -->

---

## Texture & Atmosphere

<!-- Atmospheric details that define the feel but don't appear in tokens:
  - Background: solid / gradient / noise overlay / radial glow / mesh gradient
  - Gradient text on headlines: yes/no, which elements, exact gradient
  - backdrop-filter usage: where, blur value, saturation
  - Noise/grain overlay: yes/no, opacity, blend mode
  - Any other surface treatments (e.g. subtle inner borders, frosted glass, dot/grid pattern)
-->

---

## Typography Strategy

<!-- Font personality (geometric, humanist, slab, monospace, etc.), how typographic scale and weight contrast create hierarchy, role of letter-spacing and line-height. -->

---

## Layout & Spacing Principles

<!-- Grid philosophy, how whitespace is used (tight/airy), section rhythm, alignment logic. -->

---

## Component Visual Language

<!-- What shapes dominate? (sharp, rounded, pill-shaped) How are surfaces treated? (flat, elevated, bordered, blurred) What is the card/container philosophy? -->

---

## Motion & Interaction Principles

<!-- What kind of hover states, transitions, and micro-interactions fit this aesthetic? What timing and easing style is appropriate? -->

---

## Imagery & Illustration Style

<!-- What kind of visuals, icons, illustrations, or photos would belong in this design system? What must be avoided? -->

### END FILE

---

### FILE: tokens.md

# Design Tokens

## Color Palette

### Base Colors

| Role          | Variable                  | HEX       | Usage                                  |
|---------------|---------------------------|-----------|----------------------------------------|
| Primary       | `--color-primary`         | `#______` | Accent buttons, key elements           |
| Primary Hover | `--color-primary-hover`   | `#______` | Hover state for primary                |
| Background    | `--color-bg`              | `#______` | Main page background                   |
| Surface       | `--color-surface`         | `#______` | Cards, panels, modals                  |
| Surface Alt   | `--color-surface-alt`     | `#______` | Nested surfaces, hover states          |
| Border        | `--color-border`          | `#______` | Outlines, dividers                     |
| Border Subtle | `--color-border-subtle`   | `#______` | Subtle dividers                        |
| Text          | `--color-text`            | `#______` | Primary text                           |
| Text Secondary| `--color-text-secondary`  | `#______` | Secondary text                         |
| Text Muted    | `--color-text-muted`      | `#______` | Placeholder, captions                  |
| Text On Primary| `--color-text-on-primary`| `#______` | Text on primary-colored surfaces       |

### Semantic Colors

| Role    | Variable           | HEX       | Usage                    |
|---------|--------------------|-----------|--------------------------|
| Success | `--color-success`  | `#______` | Successful actions        |
| Warning | `--color-warning`  | `#______` | Warnings                 |
| Danger  | `--color-danger`   | `#______` | Errors, destructive       |
| Info    | `--color-info`     | `#______` | Neutral notifications     |

### Gradients
<!-- Skip if not used -->

```
Gradient Primary: linear-gradient(135deg, #______ 0%, #______ 100%)
Usage: ...
```

---

## Typography

### Fonts

| Role               | Family     | Source             |
|--------------------|------------|--------------------|
| Primary            | `______`   | Google Fonts / CDN |
| Secondary (if any) | `______`   | ...                |
| Monospace (code)   | `______`   | ...                |

### Type Scale

| Level   | Size   | Weight | Line-height | Letter-spacing | Usage                    |
|---------|--------|--------|-------------|----------------|--------------------------|
| Display | `__px` | `___`  | `___`       | `___`          | Hero headings            |
| H1      | `__px` | `___`  | `___`       | `___`          | Page titles              |
| H2      | `__px` | `___`  | `___`       | `___`          | Section headings         |
| H3      | `__px` | `___`  | `___`       | `___`          | Block headings           |
| Body L  | `__px` | `___`  | `___`       | `___`          | Primary body text        |
| Body M  | `__px` | `___`  | `___`       | `___`          | Secondary body text      |
| Caption | `__px` | `___`  | `___`       | `___`          | Labels, captions         |
| Code    | `__px` | `___`  | `___`       | `___`          | Code, technical data     |

### Typography Rules
- ...

---

## Spacing & Layout

### Base Grid Unit
`__ px` (all spacing is a multiple of this value)

### Spacing Scale

| Token | Value  | Usage                              |
|-------|--------|------------------------------------|
| `xs`  | `__px` | Between icon and label             |
| `sm`  | `__px` | Inside compact components          |
| `md`  | `__px` | Standard component padding         |
| `lg`  | `__px` | Between blocks within a section    |
| `xl`  | `__px` | Between sections                   |
| `2xl` | `__px` | Large paddings, page margins       |

### Layout

```
Max content width:      ____px
Page padding (desktop): ____px
Page padding (mobile):  ____px
Section padding Y:      ____px
Grid columns:           ____
Gutter:                 ____px
Navbar height:          ____px
```

### Breakpoints
<!-- Skip if standard (mobile 0 / tablet 768px / desktop 1024px) -->

| Name    | Min-width | Description |
|---------|-----------|-------------|
| Mobile  | `0px`     | ...         |
| Tablet  | `____px`  | ...         |
| Desktop | `____px`  | ...         |

---

## Shape & Elevation

### Border Radius

| Token  | Value    | Usage                  |
|--------|----------|------------------------|
| `sm`   | `__px`   | Badges, tags, chips    |
| `md`   | `__px`   | Buttons, inputs        |
| `lg`   | `__px`   | Cards, modals          |
| `xl`   | `__px`   | Large containers       |
| `2xl`  | `__px`   | Extra large containers |
| `full` | `9999px` | Pills, avatars         |

### Shadows / Elevation

```
Surface shadow:  ...
Elevated shadow: ...
Glow (if any):   ...
```

---

## Motion

### Principles
<!-- Fast and functional? Smooth and cinematic? Minimal? -->

### Parameters

```
Duration short:   ____ms  — hover, small state changes
Duration medium:  ____ms  — element entrance, disclosure
Duration long:    ____ms  — page transitions

Easing default:   cubic-bezier(...)
Easing enter:     cubic-bezier(...)
Easing exit:      cubic-bezier(...)
```

### Animation Patterns
- Element entrance: ...
- Hover effects: ...
- Page transitions: ...
- Loading (skeleton/spinner): ...

---

## Iconography
<!-- Skip if icons are not identifiable in the HTML -->

- **Library:** ...
- **Sizes:** ... (e.g. 16px / 20px / 24px)
- **Style:** outline / solid / duotone
- **Color:** inherits text / fixed color

---

## States & Feedback

| State       | Visual treatment                  |
|-------------|-----------------------------------|
| Loading     | ...                               |
| Empty state | ...                               |
| Error state | ...                               |
| Success     | ...                               |
| Disabled    | opacity: 0.4, cursor: not-allowed |
| Skeleton    | ...                               |

### END FILE

---

### FILE: components.css

/*
 * Design System — Component Styles
 * All values use CSS variables from index.md :root
 */

/* ─── Button ─────────────────────────────────────────── */

.btn-primary {
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  border: none;
  border-radius: var(--radius-md);
  padding: __px __px;
  font-family: var(--font-main);
  font-size: __px;
  font-weight: ___;
  letter-spacing: ___;
  cursor: pointer;
  transition: background var(--duration-short) var(--easing-default);
}
.btn-primary:hover {
  background: var(--color-primary-hover);
  /* transform: ...; box-shadow: ...; */
}
.btn-primary:active { /* ... */ }
.btn-primary:disabled { opacity: 0.4; cursor: not-allowed; }

.btn-secondary {
  background: ...;
  color: ...;
  border: 1px solid ...;
  border-radius: var(--radius-md);
  padding: __px __px;
  transition: background var(--duration-short) var(--easing-default),
              color var(--duration-short) var(--easing-default);
}
.btn-secondary:hover { background: ...; color: ...; }

.btn-ghost {
  background: transparent;
  color: ...;
  border: 1px solid ...;
  border-radius: var(--radius-md);
  padding: __px __px;
}
.btn-ghost:hover { background: ...; }

/* ─── Input / Textarea ───────────────────────────────── */

.input {
  background: var(--color-surface);
  color: var(--color-text);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: __px __px;
  font-family: var(--font-main);
  font-size: __px;
  outline: none;
  transition: border-color var(--duration-short) var(--easing-default);
}
.input::placeholder { color: var(--color-text-muted); }
.input:focus {
  border-color: var(--color-primary);
  box-shadow: ...;
}
.input.error { border-color: var(--color-danger); }

/* ─── Card ───────────────────────────────────────────── */

.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: __px;
}

.card-elevated {
  box-shadow: var(--shadow-md);
  border: none;
}

.card-interactive {
  cursor: pointer;
  transition: transform var(--duration-short) var(--easing-default),
              box-shadow var(--duration-short) var(--easing-default),
              border-color var(--duration-short) var(--easing-default);
}
.card-interactive:hover {
  transform: ...;
  box-shadow: ...;
  border-color: ...;
}

/* ─── Badge / Tag ────────────────────────────────────── */

.badge {
  display: inline-flex;
  align-items: center;
  padding: __px __px;
  border-radius: var(--radius-sm);
  font-size: __px;
  font-weight: ___;
  background: ...;
  color: ...;
}
.badge-success { background: ...; color: ...; }
.badge-warning { background: ...; color: ...; }
.badge-danger  { background: ...; color: ...; }
.badge-info    { background: ...; color: ...; }

/* ─── Navigation ─────────────────────────────────────── */

.navbar {
  position: fixed;
  top: 0; left: 0; right: 0;
  height: ____px;
  background: ...;
  backdrop-filter: blur(__px); /* if applicable */
  border-bottom: 1px solid var(--color-border);
  z-index: 100;
}
.navbar-link {
  color: var(--color-text-secondary);
  transition: color var(--duration-short) var(--easing-default);
}
.navbar-link:hover  { color: var(--color-text); }
.navbar-link.active { color: ...; font-weight: ...; }

/* ─── Modal / Dialog ─────────────────────────────────── */

.modal-overlay {
  background: rgba(0, 0, 0, __);
  backdrop-filter: blur(__px);
}
.modal {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  max-width: ____px;
  padding: __px;
  animation: modalEnter var(--duration-medium) var(--easing-enter);
}
@keyframes modalEnter {
  from { opacity: 0; transform: ...; }
  to   { opacity: 1; transform: none; }
}

/* ─── Toast / Notification ───────────────────────────── */

.toast {
  position: fixed;
  /* top/bottom: __px; right: __px; */
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: __px __px;
  box-shadow: var(--shadow-lg);
  /* Auto-dismiss: ____ms */
}
/* Variants: add colored left border or icon for success/error/info/warning */
.toast-success { border-left: 3px solid var(--color-success); }
.toast-danger  { border-left: 3px solid var(--color-danger);  }
.toast-warning { border-left: 3px solid var(--color-warning); }
.toast-info    { border-left: 3px solid var(--color-info);    }

### END FILE

---

### FILE: sections.md

# Section Composition Patterns

> How typical landing page sections are structured in this design style.
> AI uses these patterns to assemble full pages — not just individual components.
> Only include section types that are present or clearly implied in the analyzed HTML.

---

## Hero

```
Layout:     centered / split-left / full-bleed / ...
Max-width:  ____px
Heading:    Display size, tight letter-spacing, [gradient text: yes/no]
Subheading: Body L, --color-text-secondary, max-width ____px
CTA:        [N] buttons, [inline / stacked], gap ____px
Visual:     [image / illustration / none / abstract shape — position: below text / right column]
Background: [solid / gradient / noise overlay / radial glow]
Padding Y:  ____px
```

## Feature Section

```
Layout:     [N]-column grid at desktop / stacked at mobile
Item:       [icon + H3 + Body M] / [number + H3 + Body M] / [image + content]
Card:       [with card wrapper / no card, raw layout]
Gap:        ____px
Heading:    centered / left-aligned above grid
```

## Pricing / Comparison

```
Layout:       [N]-column
Highlighted:  [border / background change / glow / scale]
CTA per card: yes / no
```

## CTA Section

```
Layout:     full-width / contained
Background: [contrasting / matches page / gradient]
Content:    H2 + Body M + [1–2 buttons]
Alignment:  centered / left
```

## Testimonials

```
Layout: [carousel / grid / single quote]
Card:   [avatar + name + role + quote] / [quote only]
```

## Footer

```
Layout:  [N]-column / centered minimal
Content: [logo + nav links + social] / [sitemap columns + legal]
Divider: 1px solid var(--color-border)
```

### END FILE