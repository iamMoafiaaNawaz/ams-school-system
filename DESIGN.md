# AMS Model School — Design System & UI Kit (DESIGN.md)

This document specifies the design tokens, typography, color palette, and reusable UI components created in Item 0A.

---

## 1. Design Goal & Philosophy

To provide a friendly, modern, high-contrast, accessible graphical user interface (GUI) for AMS Model School administrators. The interface avoids flat, text-heavy forms and feels like a modern SaaS dashboard (similar to Stripe, Notion, Linear) with rich visual cues, comfortable touch targets (minimum 44px), soft layered shadows, and responsive layout.

---

## 2. Color Palette & Semantic Tokens

Colors are drawn directly from the AMS Model School emblem and Part B of `REQUIREMENTS.md`:

| Role | Color Name | Hex / Gradient | Purpose |
|---|---|---|---|
| **Brand Primary** | Deep Navy | `#1E3A8A` (`brand-900`) | Header, sidebar background, primary buttons, active badges |
| **Brand Highlight** | Bright Blue | `#2563EB` (`brand-600`) | Interactive links, active indicators, focus rings |
| **Accent** | Sun Amber | `#F59E0B` (`accent-500`) | Accents, badges, warnings, financial highlights |
| **Print Actions** | Emerald to Teal | `#059669` → `#0D9488` | PRINT buttons exclusively (gradient) |
| **Success / Paid** | Emerald Green | `#16A34A` | Paid status chip, success confirmations |
| **Danger / Unpaid** | Crimson Red | `#DC2626` | Unpaid status chip, destructive actions, errors |
| **Warning / Partial** | Warm Amber | `#D97706` | Partial fee status chip, alerts |
| **Neutral / Canvas** | Soft Slate | `#F8FAFC` / `#F1F5F9` | Page canvas, soft backgrounds |
| **Card Surface** | White | `#FFFFFF` | Elevation cards, modals, table surfaces |
| **Borders** | Slate 200/300 | `#E2E8F0` / `#CBD5E1` | Card borders, grid cells, dividers |
| **Body Text** | Slate 900 | `#0F172A` | Primary typography |
| **Muted Text** | Slate 500/600 | `#64748B` / `#475569` | Helper labels, captions (never below WCAG AA) |

---

## 3. Typography Scale & Fonts

- **English Font Stack**: `Inter`, `Plus Jakarta Sans`, system sans-serif (`-apple-system`, `BlinkMacSystemFont`, `"Segoe UI"`, `Roboto`).
- **Urdu Font Stack**: `Noto Nastaliq Urdu`, `Urdu Typesetting`, serif.
- **Type Scale**:
  - Page Title: `28px - 32px` (`font-extrabold`, tracking tight)
  - Section Title: `20px - 24px` (`font-bold`)
  - Subsections / Card Titles: `18px` (`font-bold`)
  - Table Headers: `14px` (`font-extrabold`, uppercase tracking wider)
  - Table Cells & Body: `15px - 16px` (`font-normal` / `font-medium`, line-height 1.5)
  - Status Chips / Badges: `13px - 14px` (`font-bold`)
- **Text Size Adjustment System**:
  - Normal: root font size `16px` (`data-text-size="normal"`)
  - Large (Default): root font size `18px` (`data-text-size="large"`)
  - Extra Large: root font size `20px` (`data-text-size="xlarge"`)
  - Selected in user menu, persisted in `localStorage` (`ams-text-size`).
  - Isolated from print via `@media print { :root { font-size: 12pt !important; } }`.

---

## 4. Elevation, Spacing & Motion

- **Border Radius**:
  - Buttons & Inputs: `rounded-xl` (`0.75rem`)
  - Cards & Modals: `rounded-2xl` (`1rem`)
  - Status Chips: `rounded-full`
- **Shadows**:
  - Subtle cards: `shadow-soft` (`0 2px 8px -1px rgba(15, 23, 42, 0.06)`)
  - Modals & Drawers: `shadow-2xl`
- **Transitions**: `150ms ease-in-out` on interactive controls, with hover lift on cards (`hover:-translate-y-0.5`).
- **Touch Targets**: Minimum `44px` height on interactive inputs and buttons.

---

## 5. Reusable UI Kit (`src/components/ui/`)

1. **`Button`**:
   - Variants: `primary`, `secondary`, `ghost`, `danger`, `print` (emerald-to-teal).
   - Sizes: `sm` (36px), `md` (44px), `lg` (50px).
   - Props: `icon`, `iconPosition`, `loading` (with animated SVG spinner), `disabled`.
2. **`Card`**:
   - `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
3. **`PageHeader`**:
   - Standardized page header with uppercase eyebrow/breadcrumb, bold title, subtitle, and right-hand action buttons.
4. **`Input`**:
   - Accessible input with label, helperText, error display, and focus ring (min-h 44px).
5. **`Select`**:
   - Styled select element with wheel guard integration and custom chevron (min-h 44px).
6. **`NumberField`**:
   - Specialized text-based numeric input (`type="text"`, `inputMode="numeric"|"decimal"`). Removes up/down spinner arrows and prevents mouse-wheel edits.
7. **`Switch`**:
   - Accessible slide toggle switch for boolean settings.
8. **`Checkbox`**:
   - Styled rounded checkbox with label and description.
9. **`StatusChip` & `Badge`**:
   - Status indicators with colored dot and label for Paid, Unpaid, Partial, and No Fee statuses.
10. **`StatCard`**:
    - KPI card with colored icon circle (blue, gold, green, red), big formatted amount, and label.
11. **`Tabs`**:
    - Accessible horizontal tab selector with active pill state.
12. **`DataTable`**:
    - Excel-style grid wrapped in container horizontal scroll, with sticky header, zebra striping, row hover highlight, and >=50px row height.
13. **`Modal`**:
    - Centered modal dialog with backdrop blur, click-outside and Escape key dismissal.
14. **`Drawer`**:
    - Slide-in side drawer for creation and edit forms.
15. **`EmptyState`**:
    - Clean inline SVG graphic, title, message, and call-to-action button.
16. **`Skeleton`**:
    - Pulsing placeholder skeletons for cards, tables, and text lines.
17. **`InlineMessage`**:
    - Inline status / error alert placed beside buttons or under fields, with optional auto-dismiss for successes.
