---
document_id: UX-COMMON
version: 0.39.0
status: draft
owner: design-agent
consumers: [implementation-agent, test-agent, review-agent]
scope: frontend-demo-1A
---

# Common UIUX Specification

This document defines shared implementation, interaction, and display rules for all four roles. Wireframes (rough screen sketches) and screen layout diagrams are outside its scope. See the [detailed design](../02-design/common.md) for each screen's business logic. Libraries follow DEC-02 and DEC-75 (2026-10-12: shadcn/ui and established libraries, superseding DEC-03; UX-01). Colors, fonts, and shapes follow the HTML/CSS obtained from the Loyalty page specified by the user. See the [reference design analysis](../00-prepare/reference-design-analysis.md) for evidence and adjusted values.

**Implementation basis for 0.22.0**: Read all chapters of the [deterministic contracts](../02-design/deterministic-contracts.md) and strict-review-contracts.md, the operation catalog's authorization column, and the screen catalog together. Do not guess numeric rules, permissions, asynchronous behavior, or recovery behavior during implementation. These are demo design proposals, not production business approvals.

## Company requests and shared UIUX rules

The primary source is the [company's original English requirements (SRC-06)](../00-prepare/sources/company-requirements-original.txt). Shared rules are based on the display and interaction goals in that source. Appearance follows the reference HTML/CSS specified by the document authors. Library choices, demo languages, and exact dimensions are design proposals based on the production policy.

| Source | Required experience | Shared rules and acceptance checks |
|---|---|---|
| Company original BIZ-01–03 | Start/end use, multiple languages (BIZ-03, voice AI, is out of scope: DEC-101) | Clearly label demo authentication. Use translation keys to switch display text for every role. As built the apps offer en (English), ms (Malay), ja (Japanese) and id (Indonesian), English by default (IR639, DEC-108) |
| Company original BIZ-04/07/08 | Visual dashboards, location and status awareness | Always show the selected property and unit. Link KPIs (key performance indicators) to the matching list. Give charts a period, unit, retrieval time, and an alternative table view |
| Company original BIZ-09–11/17 | Red/orange/green notifications, component conditions and causes | Use text and icons as well as color. Show connection status separately from severity. Show open windows and poor insulation as possible causes with supporting evidence; do not present estimates as confirmed causes |
| Company original BIZ-13–16/19 | Remote control, scheduling, location/price links, ventilation | Distinguish current and requested values, saving settings and simulated firing, and pending and acknowledged states. Show supported capabilities and reasons why an action is unsupported |
| Company original BIZ-18 | CO₂, dust, humidity, allergens | Show CO₂ concentration (ppm) and emissions (kgCO₂e) as separate concepts. For allergens, show the target, source, observation time, and availability. Do not turn missing measurements into 0 or "safe" |
| Company original BIZ-21/22 | Payment guidance and cooling restrictions | Explain the target, reason, deadline, and release status. Separate credit, debit, and payment instructions. Use selection controls in the demo; do not provide fields for real card numbers |
| Company original BIZ-23–26 | Energy-saving comparisons, MRV (measurement, reporting, verification), Scope 2, optional offsets | Keep the baseline, period, factors, boundaries, and data quality together. Show energy savings, estimated emission reductions, simulated retirement, and future market concepts separately. Leave offsets unselected by default |
| Production policy SRC-02 | Four roles, reference appearance, shared libraries, future API connections | Apply shared Component, Icon, token, and form rules. As built, Server Components read business data through the DAL and Server Actions write it; the Phase 1A demo keeps its in-browser stores |
| Reference mock SRC-05 | Colors, fonts, spacing, shapes | Follow UX-04 onward and the REF values in the reference design analysis. Record readability adjustments as ADAPT |

Validate each screen's cases that add detail to the source (AT-*-SRC) together with the following shared rules. If a feature found in a mock is added as a mandatory company requirement, record its reason and impact as a design proposal.

## UX-01. UI libraries and sources

| Purpose | Standard/source | Project usage rules |
|---|---|---|
| Basic UI | shadcn/ui (style base-nova on Base UI, Tailwind CSS 4) in `shared/components/ui/`, using the shared Web palette (DEC-75) | One shared set for the four apps. Use the shadcn component where one exists (Button, Card, Badge, Alert, Empty, Input, Textarea, NativeSelect, Dialog, …), restyled in its own file. The product components of `shared/components/ui.tsx` are built on them while the screens move over. Do not build separate versions of equivalent UI for each role |
| Icons | Lucide (`lucide-react`, pinned) through the shared `Icon` component (`shared/components/Icon.tsx`, DEC-74); in Figma the `Icon/<name>` components of UI Guideline board 07 | Every icon comes from this one library, and the rules below apply (IR393–IR399). See the rules after this table |
| Forms | Controlled inputs in the shared Field, with one pure validator per form in `shared/lib` | Keep input state in the form component; the Server Action returns the Core API's field errors, shown on the same fields |
| Input validation | The form's pure validator (Vitest covers it); the Core API checks again (VALIDATION with fieldErrors) | Keep required fields, formats and conditional rules for each use case in its validator; keep them apart from the API types |
| Data reads/updates | Server Components through the DAL (`shared/lib/dal.ts`); writes are Server Actions | No client-side query cache in API mode. The Phase 1A browser demo keeps its in-browser Repository |
| Lists/charts | shadcn/ui's Table on TanStack Table (the shared `DataTable`), shadcn/ui's chart on Recharts (the shared `LineChart` / `BarChart`) and shadcn/ui's Progress (`UtilizationBar`), IR403 | Use the shared table for lists. A chart never joins gaps in the data; a reading between two gaps is a dot. Name a bar chart's series (`names`) for its tooltip and legend. A chart's colours are custom properties in its style attribute: the nonce CSP refuses the `<style>` element that shadcn's chart writes |
| Toasts | Sonner, through shadcn/ui's `Toaster` (`ToastProvider` and `useToast`), IR403 | An error toast is an alert and every other toast a status (UX-06). Sonner inserts its style sheet at run time; the CSP allows it by its SHA-256 (`shared/lib/styleHashes.gen.ts`). A unit test fails when the hash is stale, and `UPDATE_STYLE_HASHES=1` rewrites it |
| Date and time input | A native date input, and the shared `TimeSelect` / `DateTimeSelect` for the time of day: an hour and a minute chosen in two native selects, the minutes a quarter of an hour apart (IR638) | A time is chosen, never typed. A stored minute off the quarter hours is shown as it is. Times are in the display time zone and converted with `zonedInstant` (NFR-08); display uses `showTime` / `showSpan` (IR44) |
| Translation | Plain dictionaries chosen on the server, as in the Next.js internationalization guide (English keys, `shared/lib/i18n-ms.ts`) | Update en (English), ms (Malay), ja (Japanese, `shared/lib/i18n-ja.ts`) and id (Indonesian, `shared/lib/i18n-id.ts`) together; English is the default. The i18n key check keeps the code's texts and the dictionary the same |
| Testing | Vitest, React Testing Library, Playwright, axe-core | Assign separate roles for logic tests, user interaction tests, E2E tests across screens, and automated accessibility checks |

**Icon rules (DEC-74).**
- **Meaning, not drawing.** Screens name a meaning (`alerts`, `warning`, `edit`), and the `Icon` map picks the drawing, so a meaning has one icon everywhere. Figma uses the same names: one `Icon/<name>` component per meaning on the UI Guideline board "07 — Icons".
- **Size and colour.** An icon is 1em of its text, stroke 2, on the text baseline, in the text colour.
- **No character as an icon.** Emoji and symbol characters (✓ ⚠ ● ★ ⋯ and the like) are never icons.
- **Arrows in links and buttons.** A link or button affordance is an icon: `arrowRight` after a forward link, `arrowLeft` before a back link, `chevronRight` at the end of a row, `chevronLeft` for an icon-only back link.
- **Arrows that stay text.** An arrow inside a sentence ("requested → offered", "v1 → v2") is text. So is the "›" between the parts of a location path or a breadcrumb.
- **Add, menus and sort hints.**
  - An add action is `add` before the label, never "+ Add …".
  - A row's actions menu is `ActionMenu` (the `more` icon over a native select).
  - Sort hints are words ("most severe first").
  - A native `<option>` cannot hold an icon, so its text is words.
- **Accessibility.** An icon next to text is aria-hidden. An icon-only button or menu always has a label, and so does a button whose text is hidden at phone width (IR487).
- **The guard.** `shared/lib/tests/icons.test.ts` reads every UI string of the four apps and the Malay dictionary. It fails on:
  - a symbol character;
  - an arrow at the start or end of a text;
  - "+ " before a label;
  - a button whose only content is one sign ("+", "−", "×").

DEC-75 (2026-10-12, product owner) supersedes DEC-03:
- The UI is built from shadcn/ui components.
- Established libraries do the logic where one exists:
  - React Hook Form and Zod for forms;
  - Sonner for toasts;
  - TanStack Table for tables;
  - Recharts for charts;
  - cmdk, react-day-picker and input-otp.
- Server Components and Server Actions stay for data, the Next.js way.
- The rows above that still name in-house parts (forms, translation) move to those libraries in the DEC-75 phases.
- Pin every runtime dependency exactly. Keep the shadcn CLI a development dependency.

For a library not listed here, record the required feature, the cost and impact, and whether replacement is possible. Do not force a component where semantic HTML is enough.

## UX-02. Responsibilities of State, Effect, and Context

| State type | Storage | Duplicate management to avoid |
|---|---|---|
| Unit, job, invoice, and history data | Server Components through the DAL (API mode); the in-browser Repository (Phase 1A demo) | Copying fetched results into useState/Context/Zustand |
| Search, sort, page, period, selected property | Validated URL search params | Two-way synchronization between URL and local state through Effects |
| Input values, dirty state, validation, submission state | The form component's state, its pure validator and `useAction` (pending) | Keeping a second copy of the inputs or a separate error dictionary |
| Short-lived local state, such as whether a dialog is open | Component useState; useReducer if needed | Storing it in a screen-wide Context |
| Filtered results, totals, button availability | Pure functions computed during rendering | Saving derived results into separate state through Effects |
| Theme, locale, session, Repository references | Library Providers or small Contexts | Mixing frequently updated values, such as telemetry (sensor measurements, Measurement), into one large Context |
| Shared demo business data | Inside the mock Repository | Different seeds for each screen or using Context as a database |

Limit Effects to synchronization with external systems. Save in response to events through event handlers or mutations. Do not hide dependencies in a way that makes behavior unclear. React's official documentation also recommends avoiding unnecessary Effects. [Official React docs: You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)

Valid Effect uses include subscriptions and cleanup, media APIs, and synchronization with external DOM widgets. State the reason and provide cleanup together. Prevent duplicate registration when Strict Mode runs the Effect again during development. Normally read data in Server Components through the DAL. Use `useMemo`/`useCallback` only when measurements show a need or stable references are required.

```tsx
// Example: a Server Component reads through the DAL with the URL's filters; display values come from pure functions.
const filters = parseUnitFilters(searchParams);
const units = await coreAll<ApiUnitRow>("units.list", { filters });
const visibleUnits = selectVisibleUnits(units, filters);
// Do not add an Effect that copies visibleUnits into separate state.
```

Limit Context to information that needs broad distribution, such as session data. Use Providers where needed. Do not make rules such as "no Context," "zero useEffect," or "zero useState" goals in themselves. Reviews should check for a single source of state and a real need for external synchronization.

## UX-03. Form standards

- Use controlled inputs in the shared Field with the form's pure validator in `shared/lib` (DEC-03). Run it on submission and show the Core API's field errors from the Server Action on the same fields.
- Use a shared Field component for labels, required/optional markers, help text, units, errors, and disabled reasons. A placeholder is not a substitute for a label.
- Match initial values to the schema. After asynchronous loading, reset only when the target ID changes or the user explicitly reloads. Background refresh must not overwrite unsaved (dirty) input.
- Validate first on blur or submission. After an error, validate again whenever the user edits the value. On submission, focus the first invalid field and provide links to fields from the error summary at the top.
- Prevent duplicate submissions while submitting and preserve input on failure. Map mock VALIDATION results to fieldErrors and CONFLICT results to conflict guidance.
- Allow incomplete inspection drafts to be saved. Submission schemas require all mandatory fields. Create a new report instead of directly editing a completed form.
- Check temperature, time, and money boundaries when converting strings to numbers. Do not treat an empty string as 0. Get allowed ranges from capability data or shared schemas.
- Ask whether to discard changes only when leaving with unsaved input. Do not add unnecessary confirmation to normal viewing navigation.
- As built (IR620): a refused submission marks its fields, shows each message under its field and focuses the first one to fix (`focusField`); there is no error summary with links at the top, and leaving a page with unsaved input asks nothing (editors that track it say “Unsaved changes” or “No unsaved changes” in their footer).

## UX-04. Design tokens based on the reference design

The four Web apps and Portal share the semantic colours in `service/web/shared/globals.css` through Tailwind and shadcn/ui (DEC-75). The palette and typeface follow the [ARUSIQ Technologies site](https://arusiqtech.com/). The hosted sign-in has its own CSS under `docker/keycloak/themes/` and uses the same navy, dark backdrop and Inter file.

| Semantic token (Tailwind name) | Value as built | Use |
|---|---|---|
| `--primary` / `--primary-foreground` (`primary`) / `--primary-hover` | #002060 / #FFFFFF / #173B7C | Main buttons, selected navigation, links and primary button hover |
| `--color-primary-soft` (`primary-soft`), `--accent` | #E8EEF8 | Icon frames, selected options and the active sidebar item with navy text and inset indicator |
| `--background` (`background`), `--color-bg` (`bg`) | #F5F8FC | Page background |
| `--card`, `--popover`, `--color-surface` (`surface`), `--sidebar` | #FFFFFF | Cards, dialogs, sidebar |
| `--secondary`, `--muted`, `--color-surface2` (`surface2`) | #E8EEF8 | Secondary areas and surfaces |
| `--foreground`, `--color-ink` (`ink`) | #17202A | Body text |
| `--muted-foreground` | #5C6775 | Secondary text and placeholders with at least 4.5:1 on every light surface (WCAG 1.4.3, IR359, IR843) |
| `--border`, `--color-line` (`line`) | #D9E4F0 | Decorative separators and card edges |
| `--input` | #76869B | Form, outlined button and service link boundaries with at least 3:1 on light surfaces |
| `--ring` | #002060 | Focus ring. The base `:focus-visible` draws a 2 px outline with a 2 px offset |
| `--color-brand-dark`, `--color-brand-surface`, `--color-brand-accent` | #060B18 / #101B36 / #16C7D6 | Sign-in backdrop and brand mark. The hosted sign-in also uses a #C9161D accent on the card edge and cyan for HQ |
| `--color-ok` / `--color-ok-soft` | #166534 / #DCFCE7 | Success text / background |
| `--color-warn` / `--color-warn-soft` | #9A3412 / #FFEDD5 | Warning text / background |
| `--destructive`, `--color-crit` / `--color-crit-soft` | #B91C1C / #FEE2E2 | Critical and destructive text / background |
| `--color-unknown` / `--color-unknown-soft` | #475569 / #E2E8F0 | Unknown or missing data; never a normal-status colour |
| `--chart-1` … `--chart-5` | #002060 / #64748B / #B45309 / #166534 / #B91C1C | Chart series with line styles and legends |

| Category | As built | Usage rules |
|---|---|---|
| Font | `--font-sans`: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Hiragino Sans", sans-serif | Inter 4.1 variable WOFF2 is served from the same origin by each app and the hosted sign-in. The system stack covers Japanese glyphs. IDs and serial numbers use Tailwind's `font-mono` |
| Text | Body 14 px, line height 1.45; Tailwind's type scale for the rest | Important explanations at least 12 px |
| Corner radius | `--radius` 0.625rem (10 px, the control radius), `--radius-control` 10 px; shadcn's `--radius-sm` … `--radius-4xl` derived from it (×0.6 … ×2.6) | |
| Layout | The sidebar is 240 px from `lg` (1024 px); below it the menu is a 260 px sheet. Card grids (`.grid-fluid`, `.split`) follow their container's width (container queries at 880 px) | The sticky header is 64 px; focus targets stop below it (`scroll-padding-top`, WCAG 2.4.11, IR586) |
| Breakpoints | Tailwind's defaults: sm 640 / md 768 / lg 1024 / xl 1280 px | |
| Touch targets | 44 px controls on a coarse pointer (IR615, UX-06) | |
| Dark mode | None: shadcn's dark styles apply only under a `.dark` ancestor, which the product never sets | An operating system in dark mode does not restyle the apps |

The [iOS design system](ios-design-system.md) (DEC-112, IR884) defines the native palette and the platform's text styles and controls.

## UX-05. Shared component contracts

| Shared component | Input summary (component-contracts.csv is authoritative for props; IR72 rank 5, IR102) | Rules |
|---|---|---|
| AppShell / RoleNavigation | role, allowed routes, display name, appNameKey | Check both navigation visibility and service access. Mark the current location with aria-current. Use translation key app.name for the app name; always show a DEMO label in demo-only operation areas (IR60/IR74) |
| SessionExpiryDialog | session, now, extending, error | Show as role=alertdialog 120 seconds before Session expiry; initially focus "Extend." ShellContainer performs extension and sign-out (IR55) |
| ErrorBoundary | fallback, correlationId | Show uncaught rendering exceptions as a full-screen error instead of a blank screen (IR44) |
| KpiCard | label, value/null, denominator/null, unknownCount/null, asOf, href (list with the same conditions) | Share count KPIs across all four roles. null means "Cannot calculate"; 0 means "0." Do not replace failed retrieval with 0 (IR90) |
| MetricCard / TelemetryValue | value/null, unit, origin, quality, observedAt, isDemo | Show "— Not measured" for missing measurements. Do not hide demo/estimated labels or update times |
| StatusBadge | domain, status, labelKey | Use separate dictionaries for unit, connection, job, and invoice status names. Do not rely on color alone |
| DataTable | columns, rows, sort, pagination, rowAction | Support keyboard and mobile use. Paginate large tables. Do not rely only on clicking rows |
| TimeSeriesChart / EnergyChart | series, unit, quality, period | Do not join lines across missing measurements. Include a numeric table and legend. Clearly label units when using two axes |
| CommandPanel | capability, observedState, pendingCommand, permission | Do not replace a pending state with a success toast. Show why an action is unsupported |
| ConfirmActionDialog | target, action, impact, reason, onConfirm | Share across restrictions, release, commissioning, firmware updates, and similar actions. Initially focus the safe option |
| AsyncBoundary / EmptyState | status, messageKey, retryAction | Do not show persistent errors only as temporary toasts |
| Timeline / NotificationPanel / NotificationPreview | actor, time, action, result, correlationId | Label previews as "Preview — not sent." Distinguish read status from business completion |

As built, the `as_built` column of the [component contracts](component-contracts.csv) names the component behind each row: the badges, `Kpi`, `DataTable`, `LineChart` / `BarChart`, `Modal`, `EmptyState` and `Timeline` of `shared/components/ui.tsx`, each route's `loading.tsx` / `error.tsx` with `RouteLoading` / `RouteError` for AsyncBoundary and ErrorBoundary, and the AppShell sidebar for RoleNavigation. SessionExpiryDialog is not built: the BFF session store extends the idle lifetime on each request (IR382). UI primitives must not call business operations directly. Business components receive typed props and callbacks; in API mode the route's Server Component reads the data through the DAL and the views write through Server Actions. Express role differences through permissions and displayed data instead of maintaining four copies of the same component.

The iOS apps' shared components (Card, Fact, DisclosureRow, StatusLabel and the button kinds) are listed in the [iOS design system](ios-design-system.md#4-shared-components).

## UX-06. Interaction, language, and accessibility

Charts and status cards must let users move from an overview to evidence and details. Keep the period, organization, and units clearly visible. Distinguish success, pending, and failure states, and give the next action with each error. Show an "Undo" button after a destructive action only when that action can actually be undone.

Validate the English, Malay, Japanese and Indonesian texts (IR639, DEC-108), plurals, and long translations. Mark the ms, ja and id dictionaries as unverified implementation-agent drafts; Business/UI/UX must review them before company acceptance (IR74). A text without an entry stays English. Unit tests (`shared/lib/tests/i18n.test.ts`) check that every dictionary has the same English keys in the same order and no entry the code no longer shows (IR44). Use locale tags en-MY/ms-MY/ja-JP/id-ID, amounts in the order "120.00 MYR," temperatures with one decimal place, and decimal half-up rounding (IR44). Format times with Intl.DateTimeFormat and money with Intl.NumberFormat; show the time zone for bookings. Changing language must not change measurement units or stored UTC values.

Use WCAG 2.2 AA as the design target. Normal text must have at least 4.5:1 contrast; large text at least 3:1. Check that controls are recognizable and focus is visible. These are implementation test criteria, not a guarantee of compliance. As built (IR359): secondary text (`text-muted-foreground`) is #5C6775 (4.93:1 or more on every light surface). Input placeholders (shadcn/ui's `placeholder:text-muted-foreground`) and chart labels use the secondary text colour too (IR403, IR843); there is no lighter text colour, so a field on a tinted surface keeps 4.5:1. A unit test reads `shared/globals.css` and holds every text colour at 4.5:1 or more on every light surface (IR843). The E2E smoke crawl runs axe-core (WCAG 2.x A / AA) on every page it reaches and fails on any critical or serious violation, and the specs that open the main dialogs check each dialog the same way (IR360). It crawls at 1920 px in English and again at 360 px in Malay with a wide font forced, the narrowest width, the longest words and the widest glyphs, and also fails on a page that scrolls sideways (IR487, IR500, IR501), whose `<html lang>` is not the display language (WCAG 3.1.1, IR489) or whose title does not name it (WCAG 2.4.2, IR490). Checkboxes are 20 px, so neighbours keep 24 px apart (WCAG 2.5.8). Dialogs follow the WAI-ARIA dialog pattern: focus moves in when one opens, Tab stays inside, and Escape returns focus to the trigger (IR361), also a row's button in a table. When the dialog's own action takes its trigger away (a removed row), focus goes to the list itself, not to another row's button (IR612, IR620). A refused submit takes focus to the first field to fix (IR586, IR620). A button stays focusable while its own action runs: it is marked aria-disabled and ignores further presses, instead of turning natively disabled and dropping the focus to the page (IR622). Error banners and error toasts are alerts; other banners and toasts are polite status messages (IR362). [Official W3C quick reference](https://www.w3.org/WAI/WCAG22/quickref/)

The project's target touch area is 44×44px. As built (IR615): on a touch screen (`pointer: coarse`) every shared control is at least 44 px tall — buttons of every size and link buttons (icon buttons 44×44), inputs, selects, the comboboxes' input groups, tabs and choice buttons — while a mouse keeps the compact sizes; a plain button takes its parent's size, but one that is a chip (`aria-pressed`), a tab (`role=tab`) or an action marked `touch` (an icon or a text action) is touch-sized too (IR617, IR618), so the phone crawl measures every button. A selectable card built from it (`Plain card`: a unit, a payment method, an alert status, a metric — several lines and taller than 44 px already) keeps its own layout on a touch screen; as a centred chip its lines stood side by side on a phone (IR889). The phone pass of the smoke crawl emulates touch at 360 px in Malay and fails on a button or control under 44 px or a page that then scrolls sideways. Allow the main scenarios to be completed with a keyboard alone. As built (IR568): every page of the four apps starts with a "Skip to main content" link, visible when focused; it moves focus to the page's `main`, so a keyboard user does not tab through the sidebar and the header on every page. When a Dialog closes, return focus to its trigger. As built (IR573): a field with an error marks its control `aria-invalid`, and the error text is part of the control's label; a failed submit of the new maintenance request moves focus to the first field to fix, top to bottom, and the preferred times form one group described by their error. The primary button's hover background keeps white text at 4.8:1 (`bg-primary/90`; `/80` was 4.0:1). Announce critical errors through suitable live regions; do not announce every telemetry (sensor measurement, Measurement) update. When refetching displayed data, use aria-busy and an "Updating" indicator; do not return to a skeleton (IR83). Also test at 200% browser zoom, 360px width, and with a screen reader.

## UX-07. UI review pass criteria

- Report library sources, adopted versions, and shared component locations. Do not add duplicate kits.
- Give forms, Query, URL, and local state clear responsibilities. Every Effect must have a reason to synchronize with an external system.
- Check that colors, fonts, sizes, and spacing use tokens, and that status colors are paired with text and icons.
- Check loading/empty/error/forbidden/offline/stale displays and preservation of input after submission failure. As built (IR581, IR582): an HQ page whose read the role may not make shows "To open <page>, your role needs <permission>." and whom to ask (`NeedsAccess`, through `withAccess` on every sidebar page), not "could not be loaded" with Try again.
- Test smartphones, keyboard use, English/Malay switching, missing data, and long text. Clearly identify checks not yet run.
- Do not show success before device confirmation, imply real transactions, confuse CO₂ units, or suggest that marking an item read has resolved a fault.

## UX-08. Screen patterns based on the reference design and acceptance checks

Define reusable composition rules without creating wireframes. Each role's detailed design must name the pattern it uses.

| Pattern ID | Layout/dimension rules | Main use |
|---|---|---|
| UI-OVERVIEW | Title 24px→30px + description 14px; optional dark hero area; KPIs in 2→4 columns (a phone screen whose task list comes first keeps its three KPIs on one row, `Kpi compact`, IR888; the customer Overview keeps its four two by two, IR922; on a phone a compact KPI hides its badge, which repeats the label); cards below. Page padding x16/y24→x32/y32 at xl | Dashboards for each role |
| UI-LIST | Shared shell with heading/actions, search/filters, list in a white card, count/pagination, and links to details | Unit, job, invoice, and device lists |
| UI-DETAIL | Main information card and related history. At lg and above, use minmax(0,1fr)+320px with a 20px gap. Stack vertically on small screens | Unit, job, and invoice details |
| UI-FORM | White card with 14px labels/16px inputs, grouped into meaningful sections. Use 16px field gaps, primary/cancel buttons, and an error summary | Location, report, policy, and contract forms |
| UI-ANALYSIS | Shared KPIs, units/period, charts and numeric tables, evidence/data-quality cards | Power, air quality, and MRV analysis |
| UI-TIMELINE | White card; each row has py12px, event/time on the left, result badge on the right. Wrap long IDs | Audit logs and job history |

As built, from 1024px (`lg`) the desktop navigation is fixed to the left; below that, a top header opens the menu in a Sheet. A table or board wider than a phone scrolls sideways inside its card through the shared `ScrollX`, which a keyboard can focus while it overflows; the page itself never scrolls sideways (IR487). A list that hides its column headings on a narrow screen names each value inside its card instead (IR805). While the drawer is open, stop background scrolling. Support Esc to close it; after selection, close it and focus the destination heading. Keep the same color and font systems across roles. Distinguish roles through menus, permissions, and key metrics.

Record readability and interaction adjustments for business screens as ADAPT. Test layout width, wrapping, and navigation switch boundaries at 360px, 768px, 1023px, 1024px, 1280px, and 1440px. On business screens with input, prioritize 44px touch areas instead of copying the reference page's 28px controls.

During acceptance, check token values, applied fonts, 14px card corners, the 240px sidebar (a 260px sheet below 1024px), breakpoints, and key components through the DOM and computed styles. Record implementation screenshots. Compare pixels against the reference page only if a separate rendering baseline for that page is available. Do not mark an unperformed comparison as passed.

## UX-08a. Figma-confirmed layout and component conventions (0.22.0, IR112)

The Figma wireframes (file VOeKPrid46kOf24ktEfe8r; pages Client, Admin, Contractor, Technician, and UI Guideline) confirmed by the user on 2026-10-01 are the visual and behavioral reference for every role screen. Each sidebar item is one row of screens in Figma; each screen has an ID tag (for example 02-4) and a click map naming its destinations.

- **Desktop frame**: design at 1920×1080 with a fixed sidebar and a main area (header + content). Content fills the width; when it does not fit 1080 px, rearrange into columns before allowing vertical scrolling; only long editors may scroll inside the content area while their footer actions stay visible. Mobile references stay at 360×800 (Client unit control and new request).
- **Overlays**: modals and dialogs are centered on the whole viewport (not the content area) over a scrim; drawers attach to the right edge.
- **Search-select filters**: Customer, Property, Unit, and Device filters use one SearchSelect component (states closed, open, typing, no match): the first 20 options are shown and typing searches the rest on the server; the label reads “Name: Value”. Form-field selects inside forms stay ordinary selects. As built (DEC-75) only the Admin app has them: `SearchSelect` (the shadcn/ui Combobox) narrows its options in the browser and shows the first 20 matches — the access screen's organization filter and Add scope target (DD-A03), a new policy's owner customer and the default rule's More customers (DD-A05); `AsyncSearchSelect` asks the server as the user types — the AC unit of Register / Bind device and the device of a unit's edit (DD-A04, DD-A02). The customer → property → unit scope bars of the Admin lists and every filter of the customer, partner and technician apps are ordinary selects. As decided on 2026-12-08 (IR1041), every select over a list that grows with use (customers, properties and rooms, units, devices, people, contractors, contracts, models, baselines) becomes a SearchSelect in all four apps, filters and form fields alike; its options may show details (a unit's customer · place) and group headings, and the search matches both. Short fixed choices (status, period, sort, severity) stay ordinary selects. The screens move app by app.
- **Starting a search (IR1056)**: pressing a search select (or opening its list with the keys) empties its input, so a search starts without deleting the chosen option first; the chosen option stays as the placeholder and comes back when the list closes without a new choice. A list's search box selects its words when pressed, so typing replaces them; it is not emptied, as that would change the list at a press. The iOS search pickers open their list with an empty search.
- **Status badges**: use the shared StatusBadge sets (Severity Critical/Warning/Info/Normal; Maintenance Requested…Cancelled plus Time proposed (amber ⇄, a requested/offered job with a pending SlotProposal, IR113); Origin Client request (teal ✉) / Periodic plan (purple ↻) shown next to the job ID on every role's job lists and details; Payment Unpaid/Overdue/Processing/Paid; Restriction Applied/Release requested/Released; Power Running/Stopped/Unknown; Unit Online/Offline) and the generic tone set (Neutral, Info, Success, Warning, Danger, Accent) for other labels; job steps use the Job/Progress component (internal and outsourced delivery). Never hand-draw chips. Sidebar count badges are Info (primary): a count carries no severity, so Danger red stays for critical states and errors.
- **Buttons**: Primary, Secondary, Soft, Danger, Danger outline, Link in sizes 40/36/30 px with Default/Disabled states.
- **Shell**: role sidebars (Client, Admin, Contractor, Technician) and a header RoleChip as the right-most header item. As built (`shared/lib/nav.ts`, `AppShell.tsx`): Client — Overview, Units & locations, Automations & schedules, Energy & cost, Air quality, Alerts, Maintenance, Contracts & payments; below the divider Installations and Users for owners only (FR-C20, FR-C19, IR114). Contractor — Overview, Jobs, Schedule & assignments, Team & capacity, Job history, Payouts; below the divider Users (FR-P11). Technician — Overview, Assigned jobs (`/technician?tab=all`), Devices. Admin — Overview, Customers & units, Access & roles, Devices & models, Alerts (its tabs Alerts and Policies; named like the Client sidebar's, IR904), Maintenance jobs, Contracts, Billing, Restrictions, Automation policies, Energy analysis, MRV, Offsets, Audit (no Air quality page). Every role then lists Notifications, Preferences and Demo controls below the divider. Shared screens per role: Login, Forgot password, Notifications, Preferences (with Security / two-step verification), Demo controls, and one “Page unavailable (403/404)” screen.

## UX-09. Screen and Component implementation contracts (0.17.0)

The [screen catalog](screen-catalog.csv) defines Screen IDs, roles, FR/DD links, entry/exit paths, URL selections, tabs, primary/secondary Queries, states, and inputs/outputs for 52 screens. The [Component contracts](component-contracts.csv) define display responsibilities, Props, State, Event, dependencies, and Loading/Error/Empty behavior; their `as_built` column names the component or route that implements each contract, or says that none is built. Compose pages from shared components; change data through each Page's Repository operations.

Button flow: validate input → confirm (control/delete/restrict/pay/submit/accept) → write → versioned result → invalidate Query → redisplay. Cancelling confirmation causes zero writes. Do not add destructive-action confirmations to reads, selections, or previews. Disable the same action during submission; use D04 keys to prevent duplicates from other paths. Distinguish request acceptance from device acknowledgment. On failure, preserve input, correlation ID, and retry access. Show network offline, Device offline, connecting, error, and stale separately.

Select payment/restriction/inquiry on the invoice page (C11/C12) through the URL tab; as built, the automations page (C04/C05) shows schedules and event rules on one page without a URL tab. Limit partial failures to the affected secondary Query panel. Disable controls if capability/restriction retrieval fails. Do not treat missing measurements, empty lists, and 404 as the same state. See deterministic contracts D01/D09/D10/D13 for the remaining navigation and input constraints.

0.9.0 correction contracts: Read the [strict review correction contracts](../02-design/strict-review-contracts.md) and [operation version contracts](../02-design/write-version-catalog.csv) together.

Approvals applied on 2026-09-16: Use SR17 for period presets. Show the offset retry button only for failed, and label the failed purchase/retirement stage (SR18). Follow SR19 for contract edit denial reasons and links to restriction cancellation/release.

Additional contracts: every IR in the [review resolution contracts](../02-design/review-resolution-contracts.md) applies, the newest included. They take priority over older text on the same issue; follow IR72 when rules conflict.

0.14.0: Under IR25, get the address before acceptance from the unit's installation property. After expiry, freeze only whether a report exists and its acceptance status.

IR26 provides common list/summary conditions for P01/T01. Show IR27 disabledReason for stopped items on C04/C05/A04. Follow IR28's create/update branches for required reasons in the model form.

0.15.0: P01/T01 severity follows IR30's unresolved alert categories. Do not present normal as a guarantee that the whole unit is healthy. Display self-approval denial as IR31 FORBIDDEN.

Disable P05/A06 accept/return buttons according to WorkReport.reviewAvailability and show the reason. IR31 also rejects direct calls.

0.16.0: IR33 covers A16's required audit Query, device candidate selection, URL restoration, and permission-aware related links. IR32 covers unitIds for P01/T01 lists and summaries.

0.18.0: IR50 covers KPI-to-list navigation and allowed URL keys; IR57 FORBIDDEN/NOT_FOUND displays; IR46 operation choices under restrictions; IR47 device connection displays; IR55 the session extension dialog; IR68 negative reductions. Device states (connecting/device-*) apply only to Screens that read units, devices, measurements, controls, restrictions, or summaries (IR74).

0.19.0: Use work-not-started for technician screens before the work window (IR76). Keep successfully loaded data during refetch and show aria-busy with "Updating" (IR83). Use KpiCard for count KPIs. IR90 covers public screen state sets and empty notification lists; IR78 covers admin dashboard energy-saving forecasts; IR89 covers work-window end notices and the "Work window ended — reassignment required" display.

Job list sorting follows IR34. Allow selection of status (business order), severity, or deadline, and ascending/descending order. Default to status in ascending business order. Apply URL restoration, cursor reset, loading/error states, keyboard use, and aria-sort through the shared DataTable. Separate restriction-operation displays by the two permissions restriction.write/override.
- **Maintenance scheduling (IR113)**: preferred times are entered as three ranked rows (1st–3rd: date + window). A proposed time is shown as an amber card (time, who comes, message, “Reply by”) with Decline… / Accept this time; HQ's booking modal shows the visit time locked (🔒) and offers “Propose another time…” instead of free start/end fields; partner offers show “Visit time (fixed)”; technician assignments show “New assignment — please accept” with Accept assignment / Can't make this time…. Each role page in Figma carries the “Maintenance scheduling — cross-role flow” board.
