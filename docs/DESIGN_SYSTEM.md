# Design system

Direction (UI UX Pro Max approach): **clean, data-dense business software**. Calm neutrals, one
confident brand blue, generous touch targets on the POS, and strong hierarchy for numbers.

## Foundations

| Token | Value | Use |
|---|---|---|
| `--brand` | `#2563eb` (hover `#1d4ed8`, soft `#eff6ff`) | Primary actions, links, active nav, chart series |
| `--success` / `--warning` / `--danger` / `--info` | green / amber / red / sky, each with a soft tint | Status only, always with an icon or text |
| `--bg` / `--surface` / `--surface-2` | slate-50 / white / slate-100 | Page, cards, table headers |
| `--text` / `--text-muted` | slate-900 / slate-500 | Body / secondary text (both pass WCAG AA on white) |
| `--border` / `--border-strong` | slate-200 / slate-300 | Dividers / inputs |
| Radius | 10px cards, 8px controls | |
| Font | Inter Variable (self-hosted), tabular numerals for all money (`.num`) | |
| Sidebar | slate-900 | Separates navigation from work area |

**Dark theme** (v1.2): the same tokens are redefined under `html.dark` (deep slate surfaces,
lighter brand blue `#3b82f6`, softened status tints). The choice (light, dark, system) is applied
by a tiny script before the first paint, so there is no flash. Printed bills and reports always
use the light tokens.

**Depth and motion** (v1.2): `--shadow-card` and `--shadow-pop`; gradient icon tiles on the home
page; animations `page-in` (pages), `fade-in` (tab panels), `pop-in` (dialogs, success ticks),
`sheet-in` (mobile sheets), `slide-in-left` (drawer) and `shimmer` skeletons, all 150–300 ms and
disabled by `prefers-reduced-motion`. Utilities: `.press` (pressed feedback), `.lift` (hover
lift), `.skeleton`.

## Layout

* App shell: 256px sidebar on ≥1024px that collapses to a 72px icon rail (Ctrl+B), collapsible
  groups, slide-in drawer below 1024px; sticky top bar with branch switcher, global search
  (Ctrl+K), online/offline badge, theme toggle and user menu (profile, two-factor, sign out).
* Home: greeting band with live clock and today's figures, then quick-access tiles by section and
  a "Frequently used" row learnt per computer.
* Content max width 1600px; cards on a 20px grid gap; tables scroll horizontally on small screens.
* POS: full-screen, product grid + cart side by side on tablets/desktops, tabbed on phones;
  primary buttons 56px high; every action has a keyboard shortcut (F1 shows them).

## Components (src/components/ui)

Button (primary, secondary, outline, ghost, destructive, success, link; sm–xl, icon; loading
state), LinkButton, Input/Select/Textarea/Checkbox with Field (label, hint, error), Card,
Badge/StatusBadge, Dialog (centered, bottom sheet on mobile), PageHeader with breadcrumbs,
EmptyState, Table, Stat, Pagination, ListControls (URL-driven search and filters), PeriodFilter,
skeletons (src/components/shared/skeletons.tsx), ResourceTable with sorting, filter and CSV export,
AutoRefresh (live pages), ReceiptDocument (every printed bill: thermal, A5, A4).

## Data visualisation

One series per chart in the brand blue, no dual axes, values always printed next to bars
(branch comparison bars, 14-day sparklines on branch cards),
recessive grid, hover tooltip with the exact value and count. Status colours are reserved for
status (stock alerts, deltas) and always paired with an icon and text.

## Accessibility

Visible focus ring on every control, labelled inputs and icon buttons, dialogs trap focus and
close on Esc, colour is never the only signal, `prefers-reduced-motion` respected, printable
receipts/reports via dedicated print styles.

## OryxPOS brand (v1.3)

* **Mark:** an "O" crowned by two long oryx horns, white on a desert-orange tile
  (`#fb923c → #c2410c`). Component `BrandMark`; with the wordmark `BrandLogo` ("Oryx" + orange
  "POS"). App icons are in `public/` (`icon.svg`, `icon-192.png`, `icon-512.png`, `favicon.ico`).
* **Accent:**
  * Light mode `--brand: #c2410c` with white text (5.2:1 contrast).
  * Dark mode `--brand: #f97316` with near-black text `#1c0a02` (white on this orange would be
    only 2.8:1).
  * Big call-to-action buttons (Checkout, Complete sale, cashier sign-in) use an orange
    gradient with white bold text.
* **Dark surfaces:** neutral near-black (`--bg #0a0d14`, `--surface #11151e`), matching the
  reference POS look.
* **Motion:**
  * submenus open with a grid-row height animation (300 ms, ease-out) and list items fade in
    with a small stagger,
  * product cards lift on hover and flash an orange ring when added,
  * new cart lines pop in,
  * the bell swings once when there is something new,
  * the cashier sign-in shakes on a wrong PIN.
  * (v1.4) dialogs and dropdowns animate **out** as well as in (`fade-out`, `pop-out`,
    `sheet-out`, about 200 ms); tab underlines slide between tabs (`motion` `layoutId`);
    Supermarket cart rows slide in and collapse out (`AnimatePresence`); the scan banner flashes
    green, or shakes red for an unknown barcode; the POS shows a skeleton while loading and fades
    pages in. All timings stay between 120 and 250 ms with the shared `--ease-out-soft` curve.
  All animations respect *prefers-reduced-motion* (CSS media query, and `MotionConfig
  reducedMotion="user"` for the `motion` library).
* **Layout stability (v1.4):** `scrollbar-gutter: stable` so pages do not jump when a scrollbar
  appears; fixed column widths in the Supermarket cart; the sidebar keeps its scroll position.
* **Supermarket POS:** scan field with a 2 px orange focus ring and monospace text; cart table
  with tabular figures; checkout panel fixed on the right with a near-black total card and the
  orange Checkout button; F-key hints shown as `.kbd` chips on every action.
* **Command palette:** a modal 10 vh from the top, 2xl radius, tabs as pills with counts,
  results grouped with an icon tile, keyboard hints in the footer (`.kbd` style).
