Generate multiple HTML design variants for a web product showcase page.

## Usage
```
COUNT, DIVERGENCE
One-line product description. Audience. Tone.
```

**COUNT** — number of variants to generate (e.g. 3)
**DIVERGENCE** — how different variants are from each other, 1–5:
- 1 = same layout, only colors differ
- 3 = different layouts, typography, card styles
- 5 = completely different design philosophies

---

## Your Task

Parse the first line as `COUNT` and `DIVERGENCE`. Parse the second line as the product description.

Generate **COUNT** separate self-contained HTML files named `variant-1.html`, `variant-2.html`, etc.

Output them one after another with no explanations between them.

---

## What Each HTML File Must Contain

Every variant is a **design showcase page** — a single fictional page that exists purely to demonstrate the design system across as many UI patterns as possible. Use the product description only for content tone, name, and copy. Do not illustrate features or explain the product — focus entirely on visual design.

Required sections in every variant:

1. **Navbar** — logo (text-based), 4 nav links, one CTA button
2. **Hero** — bold headline, subheadline (1–2 lines), primary + secondary buttons, one decorative element (CSS-only, no `<img>`)
3. **Stats bar** — 3–4 numbers with labels (users, uptime, etc.)
4. **Feature cards** — 4 cards with icon (CSS shape or emoji), title, 2-line description
5. **Testimonial** — one quote block with avatar (CSS circle), name, role
6. **Pricing** — 3 tiers side by side, with feature list and CTA per tier
7. **Email signup form** — headline, one input, one button
8. **Footer** — 3 link columns, copyright line

---

## Divergence Rules

Apply divergence level across all variants so they feel intentionally different:

| Level | What varies |
|---|---|
| 1 | Color palette only |
| 2 | Colors + font pairing |
| 3 | Colors, fonts, border-radius philosophy, card layout |
| 4 | All above + layout paradigm (grid vs. asymmetric vs. centered) |
| 5 | Completely distinct visual language per variant — pick from: Swiss minimalism, neo-brutalism, dark cyberpunk, soft glassmorphism, retro editorial, organic warmth |

---

## ⚠️ Banned by Default

These are the most common "AI-generated" patterns. **Never use any of the following unless explicitly requested:**

**Fonts:** Inter, Poppins, Roboto, Open Sans, Lato, Nunito, Montserrat  
**Colors:** generic blue-to-purple gradients, `#6366f1`, `#8b5cf6`, `#3b82f6` as primary  
**Layout:** perfectly centered hero with text-left image-right split  
**Cards:** three equal-width cards in a uniform grid with identical border-radius  
**Buttons:** default rounded pill buttons in gradient blue/purple  
**Decoration:** generic floating blob SVGs, abstract background shapes  
**Typography:** smooth modular scale where all sizes feel similar — no drama, no contrast  
**Sections:** every section same width, same padding, perfectly stacked with no surprises

If you catch yourself about to use any of these — **stop and choose something else.**

---

## Signature Element Rule

Every variant must have **one bold signature design decision** that defines its entire visual identity. Choose one per variant (no repeats across variants):

- Oversized display typography — e.g. 12vw headline that bleeds off-screen
- Strict two-color palette taken to an extreme
- Deliberate grid-breaking — elements that overlap sections or sit outside the container
- Diagonal / angled section dividers that create visual momentum
- Strong typographic texture — huge faded letterforms as background
- Monochrome base with a single punchy accent color used very sparingly
- Newspaper / editorial layout with mixed column widths and pull quotes
- Heavy use of borders as a design element instead of shadows
- One section that completely inverts the color scheme mid-page
- Asymmetric hero where the layout is intentionally off-balance

Document the signature element in the opening comment:
```html
<!-- VARIANT N: [3-word aesthetic label] | Signature: [one sentence] -->
```

---

## Typography Rules

- **Never use a smooth modular scale.** Create drama — e.g. 96px headline next to 14px label
- Use **at least 2 fonts** that create deliberate tension: serif headline + mono body, condensed display + humanist text, etc.
- Letter-spacing must be intentional: very tight on display, very wide on labels/caps — never default
- At least one section must use typography as the primary visual element, not just text on a background

**Approved font pool** (pick from these or similar non-generic choices):  
Display: `Playfair Display`, `DM Serif Display`, `Bebas Neue`, `Space Grotesk`, `Syne`, `Fraunces`, `Cormorant`  
Body: `DM Sans`, `Plus Jakarta Sans`, `Outfit`, `Figtree`  
Mono/accent: `Space Mono`, `JetBrains Mono`, `Courier Prime`, `IBM Plex Mono`

---

## Layout & Spacing Rules

- At least **one section must break the main container** — full-bleed, overlapping, or offset
- **Whitespace must be dramatic** — either extremely generous or extremely tight. Never medium.
- Cards do not have to be equal size — try 1 large + 2 small, or masonry-like arrangements
- The footer must have a distinct visual personality, not just "3 columns of gray links"
- Consider: sticky elements, overlapping layers, elements that sit between sections

---

## Quality Reference

The visual bar is set by these real sites — study their design decisions, not their content:  
**Linear.app · Stripe.com · Vercel.com · Resend.com · Liveblocks.io · Basement.studio**

Every variant should feel like it belongs in this company — opinionated, intentional, confident.

---

## Technical Requirements

- All CSS in `<style>` — no Tailwind, no Bootstrap
- Google Fonts via `@import` allowed
- CSS custom properties in `:root {}` for all design tokens
- Fully responsive (mobile + desktop)
- Smooth hover states on all interactive elements
- Vanilla JS only, and only for mobile nav toggle if needed

---

## Anti-Generic Self-Check

Before outputting each variant, run this checklist. If any answer is "yes" — fix it:

- [ ] Does the hero look like a SaaS template I've seen 100 times?
- [ ] Am I using Inter, Poppins, or a blue/purple gradient?
- [ ] Are all sections the same width with the same vertical padding?
- [ ] Do all cards look identical in size, shape, and spacing?
- [ ] Does this design have no single memorable detail?
- [ ] Could someone look at this and immediately say "AI made this"?

All "no"? Output the variant.

---

Start generating now. Output all HTML files in sequence.