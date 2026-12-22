---
document_id: DD-C
version: 0.39.0
status: draft
owner: design-agent
consumers: [implementation-agent, test-agent, review-agent]
scope: frontend-demo-1A
---

# Client Detailed Design

This document defines client (customer) screen features, fields, states, and errors (exceptions). It follows the original company requirements and their linked requirements. It defines the processing and acceptance criteria (what tests check) needed for each FR (functional requirement). Reference mock screens are used only to guide the shared UI appearance.

**Implementation baseline for 0.22.0**: Read all chapters of the [Deterministic Contracts](deterministic-contracts.md) and strict-review-contracts.md, the authorization columns of the operation catalog, and the screen catalog together. Do not guess values, permissions, asynchronous behavior, or recovery during implementation. These are demo design proposals, not approval for production business use.

## Inputs and Responsibilities

The primary source is the [Original Company Requirements (SRC-06)](../00-prepare/sources/company-requirements-original.txt). Screens, inputs, states, and acceptance criteria follow the requirements reorganized from this source. Inputs are the [Role Requirements](../01-requirements/client.md) and [Common Requirements](../01-requirements/common.md). Read the [Common Detailed Design](common.md) and [UIUX Specification](../03-uiux/UIUXSpecification.md) before designing.

This document designs frontend fields, displays, and mock behavior. Registration, assignment, payment receipt, restrictions, and audit on the screen only change state in shared mock memory (temporary example data). This does not request server implementation or database design. As built (IR257) the apps run against the Core API (`DATA_SOURCE=api`): these changes are writes of the Core API, stored in its database with their events and audit ([backend architecture](backend-architecture.md), [database design](database-design.md)); the shared mock memory is the Phase 1A demo mode only.

Always validate route parameters (values in URLs) as untrusted input. “Service name” in the table means an operation in the shared Repository (data service). Rows with the same route describe different functions on one screen. Every row supports loading, empty, error, forbidden, and not-found states. Show retry only for recoverable errors. For forbidden and not-found, follow IR57 and do not show retry.

## Screen and Process Design

| Design ID / requirement | Route / main component | Read and action contracts | Input, processing, validation | Errors and prohibited actions |
|---|---|---|---|---|
| DD-C01 / FR-C01 | `/customer` / `OverviewView` | `units.list`, `properties.list`, `spaces.list`, `summaries.get`, `alerts.list`, `automations.list`, `automations.nextRuns`, `consents.get`, `baselines.list`, `energy.summary`, `telemetry.series` | Filter by property and period. Store filters in the URL and summarize only permitted units | Distinguish missing data from 0. Show update time for old values |
| DD-C02 / FR-C02 | `/customer/properties` / `PropertiesView` | `properties.list`, `spaces.list`, `units.list`, `locations.rename`, `locations.addProperty`, `locations.addSpace`, `locations.addUnit`, `locations.remove`, `capabilities.list` | Tree property→floor/area→room→units; rename a location (1–120 characters, unique among siblings); owners add properties, locations and aircons and remove empty ones without history (DEC-113). HQ alone moves units and sets service data | Members see no add/remove controls. Deleted URLs show not-found. Breadcrumbs return to parent levels |
| DD-C03 / FR-C03 | `/customer/units/:id` / `UnitView` | `units.get`, `commands.create`, `commands.get`, `locations.rename`, `units.setAlertPolicies`, `policies.list`, `commands.list`, `units.list` | Build temperature min/max/step, mode, and fan options from capabilities. Mutate after confirmation. Show room temperature separately from settings | Show rejection, expiry, and failure reasons. Recheck state before manual retry |
| DD-C04 / FR-C04 | `/customer/automations` / `AutomationsView`, `ScheduleProposals` | `automations.list`, `automations.startProposals`, `automations.approveStartProposal`, `automations.save`, `automations.simulate`, `automations.nextRuns`, `units.list`, `units.get`, `automations.delete`, `properties.list`, `spaces.list`, `preferences.get` | Require at least one weekday, start/end times, timezone, target units, and actions. Explicitly confirm overnight settings | Warn on overlapping conditions and show priorities. Reject triggered automation under restrictions and show the reason |
| DD-C05 / FR-C05 | `/customer/automations` / `AutomationsView`, `PresenceSwitch` | `automations.save`, `automations.simulate`, `consents.get`, `consents.update`, `units.list`, `units.get`, `presence.report` | Change fields by condition type (discriminated union). Explain the purpose of location consent. As built (DEC-109, IR826) the presence switch sends the device's own position while the page is open (`presence.report`); the server compares it with the property's pin and stores no position | If consent is denied or location unavailable, use manual or scheduled control. Clearly label lifestyle-pattern inference as a demo |
| DD-C06 / FR-C06 | `/customer/energy` / `EnergyView` | `energy.summary`, `baselines.list`, `units.list` | Require start<end and at most 366 days (provisional). Show currency, tariff version, comparison period, and data reliability | Show usable data coverage when data is missing. Do not treat estimated replacements as measurements |
| DD-C07 / FR-C07 | `/customer/air-quality` / `AirQualityView` | `telemetry.series`, `units.get`, `units.list`, `ventilation.log`, `ventilation.list`, `properties.list`, `spaces.list` | Select metric and period. Log a manual ventilation (method, 1–240 minutes); no device command | Show “Unsupported” when no sensor exists. A log does not imply CO₂ fell |
| DD-C08 / FR-C08 | `/customer/alerts` / `AlertsLiveView` | `alerts.list`, `notifications.markAllRead`, `notifications.list`, `summaries.get`, `units.list`, `properties.list`, `spaces.list` | Filter by severity or unread status. Keep notificationId separate from alertId | Do not show a healthy “No alerts” summary when fetching fails |
| DD-C09 / FR-C09 | `/customer/maintenance` / `MaintenanceView` | `jobs.list`, `jobs.create`, `jobs.get`, `jobs.cancel`, `jobs.addNote`, `reports.get`, `attachments.getContent`, `units.list`, `jobs.respondProposal`, `jobs.requestReschedule`, `jobs.events`, `properties.list`, `spaces.list` | Require unitId, type, symptom description (10–2000 characters), and 3 preferred times (IR113). Preferred times are not confirmed bookings; a time outside them is booked only after the client accepts it | Prevent duplicate requests. Ask users to reselect unavailable times. Customers may cancel only requests with no assignee yet |
| DD-C10 / FR-C10 | `/customer/payments` / `PaymentsView` | `contracts.list`, `invoices.list` | Filter by contract ID and invoice state. Store amounts in minor currency units (such as yen or cents) | Deny data outside permitted scope. Do not present “No invoices yet” as overdue payment |
| DD-C11 / FR-C11 | `/customer/payments/:id` / `InvoiceView` | `invoices.get`, `payments.simulate`, `notifications.preview`, `notifications.recipients` | Enter invoice ID, demo payment method, and confirmation. Provide no real card-number fields | Do not transfer real money. Do not show completion before processing ends. Reuse the same idempotency key on retry |
| DD-C12 / FR-C12 | `/customer/payments/:id` / `InvoiceView` (`RestrictionTab`) | `restrictions.forInvoice`, `commands.get`, `inquiries.create`, `inquiries.list` | Restrictions are read-only. Provide inquiry and payment paths. Show target units and applied rule version | Hold processing when offline. Provide no customer forced-release feature |
| DD-C13 / FR-C13 | `/customer/energy/offsets` / `OffsetsView` | `energy.summary`, `offsets.preview`, `offsets.simulate`, `offsets.list`, `units.list` | Enter requested quantity (>0), period, and demo confirmation. Issue no proof numbers for real trades or certification | Show actual CO2 reductions separately from retired credits. Prevent duplicate requests after failure |
| DD-C14 / FR-C14 | `/customer/properties?mode=group` / `PropertiesView`, `GroupControl` | `units.list`, `units.get`, `commands.create`, `commands.get` | Owner only; one room/area; review per-unit change and skips; one Command per AC | Offline/restricted ACs skipped or clamped before sending; retry failed ACs one by one |
| DD-C15 / FR-C15 | `/customer/alerts?tab=policies` / `PoliciesLive` | `policies.list`, `policies.save`, `policies.delete`, `policies.setDefaultRule`, `units.setAlertPolicies`, `units.list`, `preferences.get` | Default policy rules on/off per customer; own policies with one condition; recovery direction and fixed units | Default policy cannot be edited or deleted; delete detaches first |
| DD-C16 / FR-C16 | `/customer/energy` / `EnergyView` (Export report dialog) | `energy.exportReport` | Completed month, at least one section, PDF/CSV | Same tariff and estimation labels as the screen |
| DD-C17 / FR-C17 | `/customer/maintenance?jobId=` / `MaintenanceView` | `jobs.get`, `jobs.rate`, `jobs.reportProblem` | 1–5 ★ required; editable 7 days; problem details 10–2000, up to 5 photos | Not completed → CONFLICT; ratings never shown to other customers |
| DD-C18 / FR-C18 | `/customer/maintenance?tab=filter-care` / `FilterCareTab` | `filterCare.list`, `filterCare.markCleaned`, `filterCare.saveSettings`, `filterCare.getSettings` | Run time since cleaning per AC; threshold 50–2000 h or model default; fallback days 7–180 | Offline → unknown, never 0 |
| DD-C19 / FR-C19 | `/customer/users` / `UsersView` | `clientUsers.list`, `clientUsers.save`, `clientUsers.remove`, `clientUsers.resendInvite` | Owner only; e-mail unique per customer (case-insensitive); the account is created when added and its e-mail is fixed (IR461); never the own account; the customer keeps an active owner (IR417) | A forgotten password is reset by its user with Forgot password? on the sign-in page (IR646, IR818); an owner does not reset another user's password |
| DD-C20 / FR-C20 | `/customer/installations` / `InstallationsView` | `installationRequests.list`, `installationRequests.create`, `installationRequests.cancel`, `properties.list`, `spaces.list`, `capabilities.list`, `units.list` | Owner only; property (and space) of the customer; units 1–10; model or not decided; IoT yes/no; or installed aircons of the place for an IoT device (IR931); 3 distinct future slots ≥ 1 day ahead; note ≤ 2000 | The client creates no unit and no installation job; HQ decides (DD-A06) |

## Shared Implementation Steps

1. Check the session and permitted scope. Validate IDs and URL filters against schemas (data format rules).
2. Read in the route's Server Component through the DAL (API mode) or from the demo fixtures (Phase 1A); pure mappers in `shared/lib` turn the results into display data.
3. Forms use controlled inputs with a pure validator per form in `shared/lib`; the validators also check unit capabilities and periods, and the Core API checks again. As built no form uses React Hook Form yet; the move named in DEC-75 has not been made.
4. Immediately before a mutation, check the target version, permissions, and current state. For major actions, show the target and reason in a confirmation view.
5. Write through the route's Server Action with the row version and an Idempotency-Key; the Core API records the event and audit with a correlation ID, and the route renders again with the latest state (`refresh()`). The Phase 1A demo changes the tab's shared demo store instead.
6. Keep a pending indicator visible while awaiting a response. Show success, denial, and failure separately. Keep form inputs when submission fails.

## Handoff to Testing

For each design ID (DD-C number), test the matching AT-C acceptance criteria, error cases in the table, and unauthorized direct calls. The [Verification Plan](../04-agentic-sdlc/verification.md) is the source of truth for test data and cross-role scenarios. If example limits such as character counts change, update the schema, document, and boundary tests together.

## Detailed Feature Specifications (0.6.0)

Keep form values in the form component and validate them with its pure validator (DEC-03). Read-only screens do not need form validation. Follow input/output contract DDC-03/09 for audit records, notifications, and shared error displays. Show read-only values from a single Query source. The [Implementation Contracts](implementation-contracts.md) define shared types, paging, time, and error handling; the following adds screen-specific conditions. Use the tokens (base colors, sizes, etc.) and patterns in [UIUX](../03-uiux/UIUXSpecification.md) UX-04/08 for appearance.

### DD-C01 Details

**Source mapping**: SRC-06 BIZ-04, BIZ-08 → FR-C01 → DD-C01. Source category: original company requirements SRC-06 + design additions. Design additions: summary scope and missing-data display. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C01 / Main display pattern: **UI-OVERVIEW**. Service boundary: `units.list, properties.list, spaces.list, summaries.get, alerts.list, automations.list, automations.nextRuns, consents.get, baselines.list, energy.summary, telemetry.series`.

**Initial view and prerequisites**: Available units are registered in the user's organization; the screen also opens with zero units. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| propertyId | ID/optional | Default: all properties in the user's organization | Target property |
| period | enum/required | today/7d/30d; default: today | Energy summary period |
| unitId | ID/optional | Only units in the selected property | Temperature/humidity target |
| summary | Read-only | total/online/offline/unknown/powerOn/powerOff/powerUnknown/alertCount (critical/warning only, IR51) and asOf | Cards and display timestamp |

**Steps**

1. Select property and period. Check operating state, room temperature, humidity, air quality, power, and alert counts. Open relevant unit lists or details from status cards. The cards (IR240): the tiles of `summaries.get` for the selection; the unit table from `units.list` latest readings; energy of the period against the previous one and the last 7 days against the 7 before (`energy.summary`), with estimated emissions and, when a baseline covers the units, the estimated saving; the air-quality card (latest CO2 and PM2.5, 24-hour CO2 from `telemetry.series`); Needs attention (unresolved critical and warning alerts; reminders and information counted apart, IR51); the automations of the units shown with the next run of a schedule.
2. Apply the following business rules to both reads and actions.
   - Do not average different rooms' temperatures into a representative temperature.
   - Show temperature and humidity for the selected unit or each room's measurement point.
   - Show total energy for the period and current power at the latest observation time.
   - As built (IR610, DEC-90): while an invoice is overdue, a notice above the tiles names it — or how many are overdue and their total — with Pay now (or View invoices). It also names the restriction the invoice caused and on how many units, with View restriction details, the restriction's own detail as the unit page links it (IR583). A scheduled restriction says when it starts. The notice reads `invoices.list` (overdue), `contracts.list` and `restrictions.forInvoice`, as the payments page does. A member without billing access, or a customer with nothing overdue, sees no notice (Figma Client 01c).
3. Viewing does not change business state. Keep filters in the URL and restore them on Back. Beside the Viewing selects, "Find a room or AC…" takes a room or AC name; Enter opens Units & locations with that search (`?search=`, IR801), where each AC found opens its control (IR901). It does not scope this page's figures.
   - As built (IR816): on a phone (below `sm`), the most severe open warning or fault is a banner under the overdue notice, with its unit and time, “+n more” and View alerts. On a phone the Needs attention tile is the fourth card, two screens down. Wider screens keep the tile in the first row and show no banner.
   - As built (IR1065): where the operator offers it to customers (`LLM_FOR_CUSTOMERS`), the card “AI explanation” under the tiles explains the selection’s ACs now, the energy of the period beside the one before, and the open alerts, in the display language, when the customer presses Explain (`POST /bff/explain`). It can be wrong and says so; beside something to check it links to Request maintenance.
4. Queries to update: `units / telemetry / alerts`. As built the overview subscribes to nothing: it shows “Updated {time}” with a Live badge that turns Stale two minutes after the page was read, and Refresh reads it again (§6 of the [common design](common.md)).
   - As built: the unit table groups the units by property and shows the first five of each with “Show all {total}”. Needs attention lists the three most severe open critical and warning alerts of the units shown (critical first, newest first) with “+n more”. The automations card shows three of the units' automations, enabled ones first, with “{on} on · {off} off”. The Unknown tile links to the units that are offline.
   - As built (IR814): ACs pinned on their own pages (“Pin to Overview”, kept with the user's preferences, IR819/IR820) appear first as “Pinned ACs” with place, room temperature and power and connection badges, each with Unpin.

**Boundary cases and failures**: If one unit cannot be measured, count it as unknown rather than normal. Do not include another customer's unit in summaries even if its ID is supplied as a filter.

**Verification**: Check the traceability entries under AT-C01 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C02 Details

**Source mapping**: SRC-06 BIZ-07 → FR-C02 → DD-C02. Source category: original company requirements SRC-06 + Figma-confirmed screen specification (Client 02a–02d, 2026-10-01). Design additions: rename for every client user; owner-managed structure since DEC-113 (IR929).

Scope: FR-C02 / Main display pattern: **UI-LIST**. Service boundary: `properties.list, spaces.list, units.list, locations.rename, locations.addProperty, locations.addSpace, locations.addUnit, locations.remove, capabilities.list`.

**Initial view and prerequisites**: Client Membership with access to the customer's properties. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| propertyId / spaceId | ID/optional URL keys | Selected tree node | Selection |
| target | LocationTarget/required on rename | property, space, or unit of the customer | Rename target |
| name | string/required on rename | 1–120 characters after trim, unique among siblings | New name |
| expectedVersion | integer/required on rename and remove | Fetched version | Conflict detection |
| kind | 'home'\|'office' on add property; 'floor'\|'area'\|'room'\|'space' on add location | Room under a floor or area; floor or area under the property | The new location's type |
| address | string/optional on add property | ≤500 characters | Shown to HQ and technicians |
| propertyId / parentSpaceId / spaceId | ID/required property, optional parent or space | The selected property and space; null is the property itself | Where a location or aircon is added |
| displayName / modelId | string 1–120 / ID of HQ's model register, required on add aircon | Unique name in the space | The aircon |

**Steps**

1. Show the property list (with type and unit counts) and the selected property's floors/areas and rooms. Selecting a room lists every AC in it with power/connection badges; opening one goes to Unit Control. Unassigned units appear under the property with the note “placed by HQ” (IR62).
2. ✎ / Rename opens a centered modal showing the location, its type, and the new name; saving calls `locations.rename` (every client user, IR109).
   - Owner-managed structure (DEC-113, IR929): for an owner, the tree's card has **Add property** (kind, name, optional address: `locations.addProperty`), and a property's or space's panel has **Add location** (floor or area under a property, room or space under a floor or area: `locations.addSpace`), **Add aircon** (name and model from `capabilities.list`: `locations.addUnit`, an installed unit with no device), **Remove** (`locations.remove` at the shown version, after a confirmation naming the item) and **Request installation**, which opens Installations (FR-C20) with the property and room filled in. Each aircon row of a property or space panel has its own Remove beside Open control. Remove is off, with the reason beside it, while the location holds a unit or a child space; the server also refuses a unit with history and a location named by a submitted request, and the dialog shows the reason. After a write the tree is read again and the new or parent location is selected. Members see none of these controls.
3. After a rename, update tree and breadcrumbs; IDs and parents never change. For navigation from KPIs, show the unit list filtered by powerState/connections (IR50).
   - As built (IR801): “Find a room or AC…” searches by name; it stands above both columns, so on a phone it stays above its results, which come before the tree there (IR899). The URL key `search` lists the units whose name or place (property › floor › room) contains the text, case-insensitively, in the same filtered list as the KPI links. Each row has its state and Open control. Typing waits 300 ms before it asks. A tree row or Clear filter clears the search. With no match, the list says no room or AC name contains the text. Beside the search, **Show running ACs (n)** opens the same list as the Overview's Running tile (`?powerState=on`), with Turn off running ACs… for an owner. It shows while at least one AC runs and the list is not that one already (IR909).
4. Queries to update: `properties / spaces / units / customer summary`.

**Boundary cases and failures**: Empty or 121-character names return VALIDATION with the input kept; a duplicate sibling name is CONFLICT `error.duplicateSiblingName` (IR208) and a stale version CONFLICT `error.versionConflict`, both keeping the input. HQ's structural writes (`properties.save`, `spaces.save`, `units.save`, the archives, `units.delete`) from a client session return FORBIDDEN; the client's own (`locations.add*`, `locations.remove`) from a member return FORBIDDEN, and from another customer's location NOT_FOUND. Remove refuses a location with a unit or child space (CONFLICT `error.notEmpty`), a unit with any contract, job or IoT history (CONFLICT `error.unitInUse`) and a property or space named by a submitted installation request (CONFLICT `error.locationRequested`); nothing changes. A removed property or space is archived; a removed unit is deleted.

**Verification**: Check the traceability entries under AT-C02 (N/E/B) and the relevant S scenarios.

### DD-C03 Details

**Source mapping**: SRC-06 BIZ-13 → FR-C03 → DD-C03. Source category: original company requirements SRC-06 + design additions. Design additions: modes, fan levels, and acknowledgement states. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C03 / Main display pattern: **UI-DETAIL**. Service boundary: `units.get, commands.create, commands.get, locations.rename, units.setAlertPolicies, policies.list, commands.list, units.list`.

**Initial view and prerequisites**: Active Membership, permission to control the unit (control capability), online unit, and compliance with contract restrictions. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| power | boolean/on change | Initially confirmed value | Power |
| targetTemperature | number/on change | Matches capability.min/max/step | Set temperature °C |
| mode / fanLevel | enum/on change | Supported options only | Mode / fan level |
| unitVersion | integer/required | Version at fetch | Current-state check |
| idempotencyKey | UUID/required | Create on confirmed send; keep for retries of the same intent | Duplicate prevention |

**Steps**

1. View room temperature and current confirmed settings. Edit power, temperature, mode, or fan level. Confirm the change and follow request acceptance, sending, and device acknowledgement. The back link goes to the room's place in Units & locations, or to the alerts when the AC was opened from one (`?from=alerts`, the only value read, IR903).
   - As built (IR1065): where the operator offers it to customers, the card “AI explanation” above the alert policies explains the last 24 hours of the AC beside the 7 days before, its open alerts and a usage limit in force, when the customer presses Explain.
2. Apply the following business rules to both reads and actions.
   - Each confirmed submission is one Action. Change power, temperature, mode, and fan level separately.
   - Temperature must match the model's min/max/step; choose mode and fan level from listed options.
   - Offer only what the model supports (IR524, IR530; Figma 02o, 02p).
     - A model without control shows "No remote control on this model" and that settings are changed on the AC itself.
     - The temperature row needs a temperature range. The mode and fan rows need their control and list only the model's own values.
     - A model with the power only has no change summary or review bar. The power switch, on any model, asks first (target and change) and sends after the confirmation.
   - A change is only what the user changed: a setting the AC has not reported is no change from the screen's default (IR524).
   - Devices in this room show each AC's latest valid room temperature and power draw, never its setting (IR527).
   - A power-OFF request does not set measured temperature to 0.
   - Disable new requests to a unit while a request for that unit is pending.
3. Create one Command and show the requested value separately. Update confirmed settings only after the device returns acknowledged. Keep the request and reason in history even on failure.
   - As built (IR810): once every command of a send is acknowledged, its result banner offers Undo beside Dismiss. Undo sends, at once and without a second confirmation, the commands that put each changed setting back to the confirmed value it replaced. That value is the observed state before the send; a setting without one is left out. The undo itself offers no Undo, and a send that failed part-way offers none.
   - As built (IR809): the unit page re-reads its data every 30 s while the tab is shown, so a change made by another user, an automation or the device appears without a reload. The header says “Updates every 30 s while this page is open”. Re-reading pauses (“Updates paused while you change settings”) while a setting is edited, a confirmation or the rename or attach dialog is open, or a command is awaited, because a newer report resets the controls.
   - As built (IR808): in Cool, a setpoint below 22 °C shows a hint under the temperature control, before Review & send. A lower setting does not cool the room faster; the AC runs longer and uses more power, and 24–26 °C is a common comfortable range. Nothing is blocked, and other modes show no hint. The outdoor temperature is not available to the web apps, so the hint uses the setpoint alone.
   - As built (IR806): while a command waits for the device, the banner counts down the seconds it has left. The count runs from its request to its expiry, 30 s when unknown, and on the browser's clock from the moment it appears. At zero it reads “No answer yet — checking the result…”. The sentence stays the same for screen readers, and only the seconds, which are not read out, change.
   - As built (IR804): a history row of a command sent by hand (`source` ui) ends “· by you” when the reader sent it (`actorMembershipId` is the reader's membership) and “· by someone else” otherwise. Several people share one customer account, and the AC that “changed by itself” was often changed by another of them. No name is shown. Automation, restriction and test-run commands keep their own source.
4. Queries to update: `commands / unit detail / telemetry summary / audit`。

**Boundary cases and failures**: For demo capability 16–30 degrees in 1-degree steps, reject 15, 31, and 24.5 degrees. Offline units, other customers' units, restriction violations, and late acknowledgements are not successes. Follow IR46 for actions under restrictions and IR47 for connection/power-signal rejection. An offline AC sends nothing; below the disabled controls the screen offers Request repair, a new repair request for the AC (Figma 02h, IR315), and the offline banner at the top offers the same link, so a phone shows it on the first screen (IR924). As built, the unit page reads every alert policy of the customer (all pages, by kind), so a policy past the first hundred shows under "Alert policies on this AC" and in the Attach dialog.

**Alert policies on this AC (IR108)**: A card lists the default policy (always attached; as built “{n} rules · ventilation (CO₂, PM2.5) + fault causes · Always attached · {on} of {n} rules on”, with no View link) and the customer policies attached to the AC (`ACUnit.alertPolicyIds`, details from `policies.list` with `unitId`) with Detach. “+ Attach policy” opens a centered modal listing the customer’s other policies with checkboxes (“Already attached” disabled) and a link to create a new policy in Alerts › Alert policies; saving calls `units.setAlertPolicies` with the full list. ✎ Rename renames the AC (`locations.rename`, kind=unit).

**Verification**: Check the traceability entries under AT-C03 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C04 Details

**Source mapping**: SRC-06 BIZ-14 → FR-C04 → DD-C04. Source category: original company requirements SRC-06 + design additions. Design additions: weekdays and time-overlap rules. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C04 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `automations.list, automations.startProposals, automations.approveStartProposal, automations.save, automations.simulate, automations.nextRuns, units.list, units.get, automations.delete, properties.list, spaces.list, preferences.get`.

**Initial view and prerequisites**: Target units support schedule control, and a timezone can be fixed for display and storage. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| name | string/required | 1–120 characters | Rule name |
| unitIds | ID array/required | 1–50; within permitted scope | Targets |
| weekdays | integer array/required | ISO 1–7; no duplicates | Weekdays |
| startLocal / endLocal | HH:mm/required | Cannot be equal | Time range |
| endsNextDay | boolean/required | Default: false | Overnight |
| timezone | IANA string/required | Default: display setting; valid zone | Execution timezone |
| startAction / endAction | UnitAction/required | Supported by capabilities; chosen in two parts — the setting (power, temperature, mode, fan, ventilation: only those the AC supports) and its value (a temperature list in the model's range and step, buttons otherwise); a saved action the AC no longer supports shows “(not supported)” | Start/end actions, each in its own box headed by its time |
| enabled | boolean/required | New: false; save may use true if explicitly switched ON in confirmation | Intent to enable |
| onlyIf | ExtraCondition array/optional | 0–3, distinct types: occupancy / weather (a weekday condition is the schedule's own weekdays) (IR215) | Extra conditions, all must hold (Figma 03b “Only if …”) |

**Steps**

1. Enter weekdays, operating hours, and settings. Check upcoming runs. Save or disable, and use the demo clock to check start/end events. The list cards show the actions as rows: “Start 18:00 · Set temperature 25°C” and “End 22:00 · Power OFF” (an event rule has one “Then” row); on a phone the setting and its value stack.
2. Apply the following business rules to both reads and actions.
   - Weekdays refer to the start day.
   - Treat an end time at or before start as next day only with the overnight flag.
   - Reject equal start/end times; do not infer 24-hour operation.
   - Require an end action; do not silently turn power OFF. Choosing the end's setting does not choose its value either: the value stays empty ("Choose a value", neither ON nor OFF pressed) until the customer picks it, and the rule cannot be saved before (IR894). Before the target AC is chosen, the summary shows no action at either time ("(not chosen yet)"), as the setting fields are empty until then (IR913).
3. Save timezone, start/end actions, and enabled in Automation. Creation alone does not send a Command. The equipment scheduler job evaluates demo-clock start/end occurrences internally, rechecks owner permissions at trigger time, and creates Commands, once per occurrence (IR214). When another schedule of the AC starts in the same minute as one ends and its start would run, the end is not sent; the ended rule's last run says it was superseded (IR504). Screens do not call automations.fire for these triggers (IR54). The editor previews an unsaved schedule with automations.nextRuns draft; Delete (⋯ menu, confirmation) is automations.delete and keeps the rule's Commands (IR214).
4. Queries to update: `automations / next-run preview / audit`。
5. Delete (`automations.delete`, Figma 03g–03i): the owner confirms in a dialog; the rule leaves the list and the screen shows the removed state. As with disabling, its scheduled events create no new Commands.
6. Schedule suggestions show the affected AC and weekday, old and proposed start, end time, and confirmed dates. The
   app reads them through `automations.startProposals`. Each card requires explicit approval through
   `automations.approveStartProposal` with the displayed rule version. A stale version refreshes the proposals for
   review. Approval saves the chosen weekday and sends no command. Full automation is Coming Soon.

7. After-hours preset (IR811). `automationId=new&preset=off&unitIds=…` opens a new rule named “Switch off after hours” with those ACs: the first is the target, the rest go under Also apply, up to 50. It starts on weekdays at 19:00 with Power OFF, ends at 23:00 with the end action left to choose (never assumed), and is saved off. The Running list's Turn off panel links to it with the ACs still ticked. Closing the editor drops `preset` and `unitIds`, so a later Create starts blank.
8. Several ACs in one rule (IR802). The API already took 1–50 `unitIds`, but the editor offered one Target AC only, so "the office off at 19:00" took one rule per AC.
   - Under Target AC, a folded "Also apply to other ACs" lists the other ACs with their place, with "All ACs in {property}" and Clear. It opens by itself when the rule already has more.
   - The setting and value lists offer only the actions every chosen AC supports (`commonActionOptions`). An action that one of them does not take reads "Not supported by every chosen AC".
   - Step 3 says "Action for {n} ACs". The card keeps "(+n more ACs)". The list header no longer says "each rule controls one AC".

**Boundary cases and failures**: Reject zero weekdays, missing end actions, and ambiguous or nonexistent times (such as daylight-saving changes). After disabling a rule, its scheduled events must not create new requests.

**Verification**: Check the traceability entries under AT-C04 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C05 Details

**Source mapping**: SRC-06 BIZ-14, BIZ-15, BIZ-17 → FR-C05 → DD-C05. Source category: original company requirements SRC-06 + design additions. Design additions: withdrawing consent and condition priority. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C05 / Main display pattern: **UI-FORM**. Service boundary: `automations.save, automations.simulate, consents.get, consents.update, units.list, units.get, presence.report`.

**Initial view and prerequisites**: Automation targets and condition types can be selected. Location conditions require purpose-specific consent. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| condition.type | enum/required | occupancy/location/pattern/weather | Condition type |
| condition (Condition type) | discriminated union/required | Occupancy, arrival/departure, scheduled time (pattern evaluation: IR52), weather comparison | Condition details |
| consentPurpose | enum/required for location | location_automation | Purpose |
| granted | boolean/required for location | Default: false; on the list the consent card stands above the rules when granted (it holds the home/away switch), after a withdrawal that turned rules off, or with a location rule, and under the list otherwise (IR896) | Consent |
| action | UnitAction/required | Within unit capabilities | Action |
| priority | integer/required | 0–100; default: 50 | Priority within a level |
| onlyIf | ExtraCondition array/optional | 0–3, distinct types: weekday / occupancy / weather, not the type of the condition itself (IR215) | Extra conditions, all must hold (Figma 03e “Only if …”) |
| simulationEvent | synthetic event/optional | isDemo=true | Behavior check |

**Steps**

1. Select occupancy, arrival/departure, lifestyle pattern, or weather conditions. Check required consent and save actions. Use simulated events to check condition matches.
2. Apply the following business rules to both reads and actions.
   - Manage location consent only for location_automation; do not record consent to use the app itself (IR102).
   - Phase 1A uses only synthetic events for location data. As built (DEC-109, IR826): with the consent granted, the consent card has "Use this device's location". While the page is open and the switch is on, the browser reports its position (`presence.report`) when it has moved 50 m, and every 5 minutes otherwise; it sends no fix coarser than 100 m. The Core API compares the position with the pin and radius HQ set for each of the customer's homes and offices (default 150 m; beyond the radius plus 50 m counts as away, and in between nothing changes). It keeps only home or away per member and property (`control.presence_states`), never the position. A property's household arrives when its first member comes inside and departs when its last one leaves. That change is a location fact for the property's installed units, decided as a schedule tick is, so each rule's owner must still hold the consent. The card names the change ("Arrived at Home A — 1 automation ran"). A browser does not report in the background, and the card says so; withdrawing the consent deletes the member's states.
   - Lifestyle-pattern inference is a demo; do not collect real personal behavior histories.
   - Missing condition data does not count as a match. Every “Only if” condition must hold too; when a rule's own trigger held but it could not run, the run log keeps the reason and the list shows the last skip (IR215).
3. Withdrawing consent disables related condition rules. Do not show already issued Commands as cancelled. Manual actions remain available within permissions. As built (IR619): the list's consent card warns, with the count, only when a withdrawal turned location automations off. Otherwise it says plainly that location automations cannot run until consent is given again, and Grant consent is a secondary button beside the page's Create automation.
4. Queries to update: `consents / automations / simulation results / audit`。
5. The action options follow the unit's capabilities: power, temperature, mode and fan when the AC can be controlled, and ventilation on a model with a fresh-air function. A saved action is kept unchanged when the rule is edited (IR314).

**Boundary cases and failures**: Location conditions cannot be enabled without consent. After consent withdrawal, an arrival event creates zero Commands. Show why evaluation was skipped if weather data is missing.

**Verification**: Check the traceability entries under AT-C05 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C06 Details

**Source mapping**: SRC-06 BIZ-16, BIZ-23 → FR-C06 → DD-C06. Source category: original company requirements SRC-06 + design additions. Design additions: comparison periods, tariff versions, and data quality. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C06 / Main display pattern: **UI-ANALYSIS**. Service boundary: `energy.summary, baselines.list, units.list`.

**Initial view and prerequisites**: Period data exists for the organization's units. Actual data remains viewable without a configured baseline or tariff. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| from / to | ISO datetime/required | from<to; maximum 366 days | Summary interval |
| unitIds | ID array/required | Own organization; remove duplicates | Unit set |
| baselineId | ID/optional | Active version with matching boundary | Baseline |
| tariffVersion | Read-only | Included with calculation result | Fictional unit-price version |
| coverage / totals | Read-only | kWh/amountMinor/difference; null allowed | Comparison |

**Steps**

1. Select period and units. Check energy and estimated cost. Expand baseline conditions, then check comparisons and data quality.
2. Apply the following business rules to both reads and actions.
   - Periods are at most 366 days.
   - Aggregate over [from, to), including start and excluding end. Show tariff and emission-factor versions used.
   - Do not calculate differences when baseline and actual results cover different units or calculation boundaries.
   - Round money to the currency's decimal places only at the end.
3. Changing conditions updates the URL and Query key. This screen only displays data; it does not change contract tariffs or emission factors.
4. Queries to update: `energy (only when search conditions change)`.
5. Highest use (IR803). Below the daily chart, "Highest use in this period" ranks the customer's ACs by measured energy. The page runs one `energy.summary` per unit for the period and keeps the five highest; units without measured energy are left out. Each row gives kWh, its share of the measured total and its data coverage, which reads as a warning under 80%. Show opens that AC in the charts above, Compare adds it to the selection (up to four), and Open control goes to that AC's screen to change its setting or schedule it (IR900). The card shows only when two or more ACs have measured energy.
6. Default AC (IR815). With no AC in the URL, the page opens on the period's highest-use AC from the same ranking, instead of the first by name, and the Units row says so. A link or a choice that names ACs is kept as it is.

**Boundary cases and failures**: A 100kWh baseline, 80kWh actual use, and 0.5MYR unit price produce 10MYR savings. Do not show a reduction rate for baseline 0. For actual use 120kWh, the DTO has reduction -20kWh and reduction rate -20; display “Increase 20.0 kWh” and “Increase 20.0%” (IR68/IR80). Show missing data with coverage. As built, a hand-edited `from` / `to` in the URL that is not a date counts as missing (the period's default start and the current minute), and a `baselineId` is sent to `energy.summary` only when `baselines.list` has it for the chosen units, on Energy & cost and on Carbon offsets.

**Verification**: Check the traceability entries under AT-C06 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C07 Details

**Air Quality Display and Processing, Including Allergens (BIZ-18)**

Add allergenObservation to telemetry.series air-quality display data. availability is available/not_measured/unsupported. Show substance, value, unit, observedAt, and sourceLabel only when data is available. For available, always show evidence and time; a number also requires a unit. Treat incomplete information as unknown. Do not derive allergen quantity from PM2.5. Show CO2 in ppm; show electricity-related emissions separately in kgCO2e. Ventilation is a manual action recorded with Log ventilation (IR110).

Verification: AT-C07-SRC. Check display switching with not-measured, unsupported, and synthetic-observation fixtures. Do not show “0” or “Safe” for unmeasured data. A number without a unit is unknown.

**Source mapping**: SRC-06 BIZ-18, BIZ-19 → FR-C07 → DD-C07. Source category: original company requirements SRC-06 + design additions. Design additions: displaying missing data and the manual ventilation log (Figma 05a–05c, 2026-10-01). Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C07 / Main display pattern: **UI-ANALYSIS**. Service boundary: `telemetry.series, units.get, units.list, ventilation.log, ventilation.list, properties.list, spaces.list`.

**Initial view and prerequisites**: Air-quality sensor availability and ventilation capability can be fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| spaceId / unitId | ID/one required | Valid target. Pass unitIds or spaceId to telemetry.series | Measurement location |
| metric | enum/required | co2/pm25/temperature/humidity | Display metric |
| period | enum/required | 1h/24h/7d (Figma 05a, no custom range); default: 24h. 1h/24h use rolling [to-60 minutes,to)/[to-1440 minutes,to) windows; 7d uses SR17 calendar days; to is a UTC minute boundary (IR41, IR213) | Time series |
| value / quality / observedAt | Read-only | Distinguish null from 0; latest readings carry read-time quality (stale past the sensor limit, IR213) | Measurement evidence |
| method / durationMinutes | enum/required, integer/required | window_opened/door_opened/ventilation_fan/other; 1–240 minutes | Ventilation log |

**Steps**

1. Select a room or unit. Check CO2, PM2.5, temperature, humidity, and their observation times. Read ventilation/cleaning guidance; after ventilating, open “Log ventilation” (centered modal: room, method, duration, current CO2) and save.
2. Apply the following business rules to both reads and actions.
   - Show CO2 in ppm, PM2.5 in µg/m³, temperature in degrees, and humidity in %, as separate series.
   - Humidity 0 is a measured zero, not missing data. null means missing.
   - Follow the IR99 table for ventilation/cleaning guidance (co2≥1000ppm, pm25≥35µg/m³, insufficient data). IR98 defines the allergen observation source.
   - Log ventilation never creates a Command and is not sent to HQ; the room’s ventilation history lists the logs (`ventilation.list`).
   - Cards show Live / Unavailable / Unknown / Suspect from the latest readings' read-time quality; the chart draws 5-minute (1h/24h) or hourly (7d) averages of valid readings and never joins gaps. It reads the whole window as those averages in one call (`telemetry.series` with `bucketMinutes`, IR605, IR607), so nothing is cut off. The table scrolls on its own and takes the keyboard focus. The overview's air card reads the last 24 hours as hourly averages the same way. Units outside a room show readings but cannot log ventilation (logs belong to a room).
   - The temperature card's advice points to Unit Control only when the unit page sets the model's temperature (control and a temperature range, DD-C03). For a model without control, or with the power alone, it says that the temperature is set on the AC itself (IR527, IR544).
3. Viewing does not change business state. Saving a log creates one VentilationLog with co2AtLog; it does not imply reduced indoor CO2.
4. Queries to update: `telemetry / ventilation logs`.

**Boundary cases and failures**: PM2.5 values remain displayable when CO2 data is missing. Duration outside 1–240 minutes is VALIDATION with input kept.

**Verification**: Check the traceability entries under AT-C07 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C08 Details

**Display and Processing for Load Alerts from Open Windows or Poor Insulation (BIZ-17)**

Add causeCode (window_open/insulation_loss/unknown), evidenceKind (demo_observation/inferred/inspection), evidenceText, and observedAt to Alert from alerts.list. causeCode and evidenceKind are required; use unknown if evidence is unavailable. Do not hard-code specific claims such as “Electricity cost doubles.” Label inference “Suspected” and inspected findings “Inspection record.” In the inbox an open window or poor insulation is “Load cause (possible)”, never a fault, and only a fault offers Request repair (IR243, IR315). From notification details, allow navigation to the same unitId or its maintenance request screen.

Verification: AT-C08-SRC. Prepare three fixtures: suspected open window, inspection record of poor insulation, and no evidence. Check that wording, evidence, and time differ. Marking read does not resolve the alert itself.

**Source mapping**: SRC-06 BIZ-08, BIZ-09, BIZ-17 → FR-C08 → DD-C08. Source category: original company requirements SRC-06 + design additions. Design addition: keeping read status separate from alert resolution. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C08 / Main display pattern: **UI-LIST**. Service boundary: `alerts.list, notifications.markAllRead, notifications.list, summaries.get, units.list, properties.list, spaces.list`.

**Initial view and prerequisites**: Notifications and alerts within the customer's permitted scope can be fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| severity | enum/optional | critical/warning/all; default: all (all means omit filters.severity, IR74) | Filter |
| unreadOnly | boolean/required | Default: false | Unread |
| notificationId / alertId | Read-only | Separate IDs; notifications may have no linked alert | Reference |
| readAt | datetime/null | null when unread | Read state |
| alertCount | Read-only | summaries.get(kind=customer).counts.alertCount (unresolved critical/warning, IR51). Show separately from unread count (IR102) | Unresolved alert count |

**Steps**

1. Filter by severity or unread status. Open notification text, then unit evidence or maintenance requests. Finally, mark only the notification as read. An alert's title is its suspected cause ("Possible open window"); else, for a sensor alert, the rule that raised it (a default rule's fixed name in the display language such as "AC offline", or the customer's own policy name as given); else its type ("Filter cleaning reminder"). The same title shows in every app (IR905).
   - As built (IR379): opening an alert marks the membership's unread notifications about it read in one `notifications.markAllRead` write. One already read meanwhile is skipped.
2. Apply the following business rules to both reads and actions.
   - critical and warning indicate response priority.
   - normal is a health notice, not an unresolved problem.
   - Use type to distinguish cleaning/replacement reminders from problem alerts.
3. Save read time on Notification. Do not change Alert.status. Restore filters and page position when returning from another screen.
   - As built (IR800): every unresolved alert names what to do, as a "What to do" line in its Needs attention row and a row of its detail. The step depends on the suspected cause: an open window says check the windows and doors, and turn the AC off if nobody is in the room. Then it depends on the type: tamper, or the restriction check (nothing to do). Last comes the kind: cleaning, air quality, inspection record or fault (request a repair). A resolved alert shows none. An air-quality alert also links to Air quality.
4. Queries to update: `notifications / unread count`。

**Boundary cases and failures**: Do not show zero alerts after a fetch failure. If the referenced unit is unavailable, show only “Unavailable” without details. As built, a `unitId` in the URL that is not one of the customer's units does not filter the inbox (the Unit select shows "All units"), and a list filtered by unit or severity says "Nothing in this filter." when it is empty.

**Tabs (Figma 06a–06g)**: Alerts (this design) and Alert policies (DD-C15). As built the Unit filter is a plain select listing every unit of the customer with its place (“Unit: All units” first). Clients never resolve alerts.

**Verification**: Check the traceability entries under AT-C08 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C09 Details

**Source mapping**: SRC-06 BIZ-12 → FR-C09 → DD-C09. Source category: original company requirements SRC-06 + design additions. Design additions: booking, cancellation, and job progress. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C09 / Main display pattern: **UI-LIST / UI-FORM / UI-DETAIL**. Service boundary: `jobs.list, jobs.create, jobs.get, jobs.cancel, jobs.addNote, reports.get, attachments.getContent, units.list, jobs.respondProposal, jobs.requestReschedule, jobs.events, properties.list, spaces.list`.

**Initial view and prerequisites**: The requested unit is active and belongs to the user's organization. An RTO contract is not required to request maintenance. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitId | ID/required | Own unit; not archived | Target |
| type | enum/required | periodic/reactive/preventive | Maintenance type |
| symptom | string/required | 10–2000 characters | Symptoms |
| requestedStart / requestedEnd | ISO datetime/required | 1st preferred time; future, starts on a later day; 1–4 h | Requested slot (1st preferred) |
| alternativeSlots | Slot[2]/required | 2nd and 3rd preferred times; same rules; all 3 distinct (IR113) | Preferred times |
| proposal answer | accept / decline + declineReason (not_home/too_late/other) + comment 0–1000 + 0 or 3 new preferred times | Only while a SlotProposal is pending (IR113) | Respond to “Time proposed” |
| reschedule (periodic plan) | 3 preferred times + comment 0–1000 | Periodic plan visits only, ≥48 h before the visit (IR113) | Request another time |
| contactWindow | string/optional | 0–200 characters. '@' or 7+ consecutive digits returns VALIDATION; visibility follows IR64. Show “Use HH:mm for times (example: Weekdays 09:00-18:00)” (IR90) | Contact hours |
| dueAt | Read-only | Customer cannot enter it. Repository saves the requested slot's end time (IR38) | Job deadline |
| cancelReason / note | string/required for action | 1–1000 / 1–2000 characters | Cancellation / adjustment request |

**Steps**

1. Enter unit, maintenance type, symptoms, and 3 preferred times (1st–3rd). Confirm and receive a request number. From the list (tabs My requests / Filter care; status tabs All / Needs your reply / Requested / Scheduled / In progress / Completed / Cancelled; Origin filter), view confirmed schedules, progress, and past reports. Every row and the detail show the Origin badge (Client request / Periodic plan, IR113; as built also HQ request for a job HQ raised, such as an approved installation, DEC-107). As built the Needs your reply tab shows only while a proposal waits for the customer, the Origin filter offers All / Client request / Periodic plan (an HQ request shows under All), and the list is sorted by status in business order. Their status badge reads “Scheduled” for a booked visit (offered, accepted and assigned alike), the word of its tab; the row's line says whether the technician is still being booked or has confirmed (IR574). A row whose times are over says so in the warning tone: a scheduled visit whose time ended while the job still waits for its start reads "The visit time … has passed and no visit is recorded — contact HQ if nobody came", and a request whose preferred times are all over reads "Your preferred times have passed and nothing is booked yet — contact HQ or send a new request" (IR915). Below the xl breakpoint the list and the opened request stack with the request first, so a tapped row opens on the first screen; its × returns to the list (IR916). In the opened request, the Confirmed time (or a plan visit's Scheduled) of a visit whose time ended before it started reads "… · passed — no visit is recorded; contact HQ if nobody came", as its row does (IR917).
2. Apply the following business rules to both reads and actions.
   - Preferred times are not confirmed bookings. HQ books one of them, or proposes another time.
   - “Time proposed” (pending SlotProposal): the detail shows the proposed time, who comes, HQ's message and the reply deadline with **Accept this time** / **Decline…** (`jobs.respondProposal`). Decline asks for a reason, an optional comment and (recommended) 3 new preferred times. A proposal from the service partner is shown the same way (“asks for another time, via HQ”). Accept books the time; the detail then shows the confirmed time and, once the technician has accepted, the technician's name.
   - Periodic plan visits are booked by HQ and notified 1 month ahead; **Request another time…** sends 3 preferred times (`jobs.requestReschedule`, ≥48 h before the visit).
   - Customers may cancel only requested jobs (no assignee yet).
   - From assigned onward, customers may send adjustment notes but cannot directly change schedules or assignees.
3. HQ, contractors, and technicians share the same jobId. Cancellation before assignment records cancelled and the reason. Publish submitted reports to customers after quality review.
4. Queries to update: `jobs / job events / admin summary / notifications`。

**Boundary cases and failures**: Reject 9- or 2001-character symptom descriptions, past requested times, and missing units. Keep symptom text after communication failure. Duplicate submission must not create two jobs. As built (IR237): unit places come from `properties.list` / `spaces.list`; notes and history from `jobs.events` (internal notes never reach the client); the technician's name shows once the technician accepted (`JobDetail.assignment.technicianName`).

**Verification**: Check the traceability entries under AT-C09 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

**Coordination notes (IR114)**: The job detail lists “Notes to coordinator” and “+ Add note” for jobs that are not completed or cancelled. The dialog (07o) takes 1–2000 characters and calls `jobs.addNote` with visibility=customer; on success the note appears in the list (07p) and HQ (plus the contractor of a delegated job) receives one job_update notification. Notes never change the slot, assignee, or status.

### DD-C10 Details

**Source mapping**: SRC-06 BIZ-21 → FR-C10 → DD-C10. Source category: original company requirements SRC-06 + design additions. Design additions: contract lists and invoice states. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C10 / Main display pattern: **UI-LIST / UI-DETAIL**. Service boundary: `contracts.list, invoices.list`.

**Initial view and prerequisites**: The organization has zero or more contracts. Viewing does not require payment actions. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| contractId | ID/optional | Own organization only | Contract selection |
| status | enum/optional | all/unpaid/processing/paid/overdue (UI values: map overdue to overdueOnly=true; all means omit status) | Invoice filter |
| amountMinor / currency | Read-only | Integer with currency | Amount |
| dueAt / paidAt | Read-only | UTC → display zone | Due/payment date |
| planType / unitIds | Read-only | rto/general/energy/environment | Applicable contract |

**Steps**

1. Select a contract. Check units, period, and plan. Check invoice amount, due date, and payment state, then open invoice details.
2. Apply the following business rules to both reads and actions.
   - Contract expiry does not itself mean a unit is unavailable.
   - Determine invoice overdue status from the deadline and unpaid balance. Payment processing is not paid.
3. For non-RTO general/energy/environment contracts, show contract type, period, and invoices. This screen is read-only. Only when there are zero contracts, show “No contract — general maintenance” with a path back to monitoring.
4. Queries to update: `contracts / invoices (read-only)`.

**Boundary cases and failures**: Customer A cannot fetch customer B's invoiceId. Do not show “Pay now” for paid invoices.

**Verification**: Check the traceability entries under AT-C10 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C11 Details

**Card Type and Payment Instruction Selection (BIZ-22)**

The screen's paymentChoice is demo_credit_card/demo_debit_card/demo_instructions. Pass only the two card choices as method to payments.simulate(event=initiate). For demo_instructions, pass event=instructions with only invoiceId/demoConfirmed; do not create Payment or change Invoice method/state. Credit and debit cards use the same state flow; keep the selected type in confirmation and results. An invoice takes one card attempt at a time: while one is initiated or processing, or once one is confirmed, initiate is CONFLICT `errors.invoice_has_payment`; after a failed attempt a new one starts (IR474). Viewing instructions alone does not set paid. notifications.preview shows invoice ID, contact channel, and selected payment method. Provide no real card or bank information fields.

**Stripe Checkout (DEC-68, IR827).** With a Stripe secret key configured, `payments.startCheckout` (invoiceId, expectedVersion) creates one Checkout Session for the whole unpaid invoice in MYR and returns its hosted page. The payment is stored first, in state `initiated` with channel `stripe_checkout`, and the invoice is paid only by the signed webhook; Stripe returns the payer to this invoice's page, which shows the state the webhook has reached and re-reads itself until then. A payer who left Stripe's page starts again: the earlier session is expired at Stripe and its payment shows as Expired; a completed one is not replaced. Card and bank entry happen on Stripe's page only. Without a key the demo path above applies and `startCheckout` answers UNAVAILABLE.

Verification: AT-C11-SRC. Reproduce processing, success, and failure for each card type. Check that history records the selected type. Opening payment instructions alone leaves the invoice unpaid.

**Source mapping**: SRC-06 BIZ-22 → FR-C11 → DD-C11. Source category: original company requirements SRC-06 + design additions. Design additions: payment states and notification previews. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C11 / Main display pattern: **UI-DETAIL / UI-FORM**. Service boundary: `invoices.get, payments.simulate, notifications.preview, notifications.recipients`.

**Initial view and prerequisites**: An unpaid invoice exists, its current amount is known, and the user can confirm this is a demo payment. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| invoiceId | ID/required | Unpaid invoice | Target |
| paymentChoice | UI enum/required | demo_credit_card/demo_debit_card/demo_instructions | Map cards to initiate.method; instructions to the instructions event |
| channel | enum/for preview | email/whatsapp; WhatsApp only for an account with a phone number, otherwise its preview is disabled with the reason (IR578) | Instructions |
| demoConfirmed | boolean/required | Default: false | Confirm simulation |
| outcome | enum/demo controls | processing/confirmed/failed | Test event, separate from normal form |

**Steps**

1. Check the notification preview. Choose a demo card or payment instructions. Start demo payment and observe processing, failure, and payment-confirmation events.
2. Apply the following business rules to both reads and actions.
   - Do not request card number, CVV, or expiry date.
   - Screen navigation alone does not confirm payment.
   - Do not accept a new payment intent during processing.
3. Create Payment; mark Invoice paid only after a confirmation event. Show result and reference ID in history. A restriction-release request may start, but do not show released before acknowledgement.
4. Queries to update: `payments / invoices / restrictions / notifications / audit`。

**Boundary cases and failures**: Double clicks or confirmation with the same reference must not double-count payment. On payment failure, keep the unpaid state and a retry path.

**Verification**: Check the traceability entries under AT-C11 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C12 Details

**Source mapping**: SRC-06 BIZ-21 → FR-C12 → DD-C12. Source category: original company requirements SRC-06 + design additions. Design additions: advance notice, grace periods, and pending release. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C12 / Main display pattern: **UI-DETAIL**. Service boundary: `restrictions.forInvoice, commands.get, inquiries.create, inquiries.list`.

**Initial view and prerequisites**: Restriction information relates to the user's contracts. No restriction is a valid empty state. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| invoiceId | route ID/required | Within invoice read scope | Find related restrictions |
| restrictionId / rulesVersion | Read-only | Check invoice relationship | Basis |
| noticeAt / executeAfter / graceUntil | Read-only | With display timezone | Schedule |
| perUnitStates | Read-only array | By apply/release Command | Application status |
| message | string/required for inquiry | 1–2000 characters | Adjustment request |

**Steps**

1. Check advance notice, reason, target units, and scheduled date. Review grace periods, exceptions, and release conditions. Proceed to payment or request an adjustment.
2. Apply the following business rules to both reads and actions.
   - Show scheduled restriction, apply request, per-unit result, release request, and released separately.
   - For partial application, show each unit's state. A summary badge must not hide details.
3. This screen does not change restrictions; it only passes relevant IDs to payment or inquiry actions. Inquiries are not sent outside the system. As built `inquiries.create` stores the inquiry and gives every HQ membership with billing.write an in-app `inquiry.received` notification (IR95); HQ answers on the billing pages.
4. Queries to update: `inquiries / inquiry events (only on submission)`.

**Boundary cases and failures**: Do not show released if offline units still have unknown application results. Confirmed non-application under D03 is not_required. Customers cannot override restrictions by changing URLs or calling services directly.

**Verification**: Check the traceability entries under AT-C12 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C13 Details

**Display and Processing for Future Carbon-Market Integration (BIZ-26)**

Add marketConcept to offsets.preview results. stage is always future_concept, providerLabel is “Not selected,” verificationStatus is “unverified,” and ledgerStatus is “not_connected.” Display energy savings, estimated emission reductions, and demo purchase/retirement records separately. Provide no market prices, real token balances, or trade-execution buttons. Explain that integration partners and verification conditions are undecided. The UI only displays asynchronous Repository results, allowing a future data adapter to be added later.

Verification: AT-C13-SRC. Without selecting an offset, no request is created. Opening the market-concept screen generates no balance, real proof, or trade result, and displays a state distinct from simulated demo retirement.

**Source mapping**: SRC-06 BIZ-23, BIZ-24, BIZ-25, BIZ-26 → FR-C13 → DD-C13. Source category: original company requirements SRC-06 + design additions. Design additions: demo requests, retirement states, and market-concept display. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-C13 / Main display pattern: **UI-ANALYSIS / UI-FORM**. Service boundary: `energy.summary, offsets.preview, offsets.simulate, offsets.list, units.list`.

**Initial view and prerequisites**: The organization has a period eligible for calculation. Offsets are optional. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| period / unitIds | Required | Same as calculation conditions | Target |
| amountKg | number/required | >0, maximum 100000, 3 decimal places (provisional) | Requested kgCO₂e |
| quoteId / quoteVersion | ID/required on request | Fetched simulated quote | Confirmation target |
| demoConfirmed | boolean/required | Default: false | Confirm this is not a real purchase |

**Steps**

1. Check estimated emissions, reductions, and conditions. Enter quantity and get a demo quote. Confirm, submit a demo request, and view the simulated record.
2. Apply the following business rules to both reads and actions.
   - Do not create tradable balances from electricity savings.
   - Quantity must be positive. Missing emission-factor data prevents emissions calculation.
   - A request does not mean a real external purchase.
3. Save OffsetRecord as demo_requested. A quote alone does not create a request. In the proof field, show a reference starting with “DEMO-” or issue none.
4. Queries to update: `offsets / audit`。

**Boundary cases and failures**: Reject zero/negative quantities, expired quotes, and another customer's calculation results. Use distinct wording for simulated demo retirement and real external certification.

**Verification**: Check the traceability entries under AT-C13 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-C14 Details

**Source mapping**: SRC-06 BIZ-13 → FR-C14 → DD-C14. Source category: Figma-confirmed screen specification (Client 02m/02n, 2026-10-01).

Scope: FR-C14 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `units.list, units.get, commands.create, commands.get`.

**Initial view and prerequisites**: Client owner (`Membership.clientRole=owner`) with control.execute; a room or area is selected in Units & locations. Members see only Single AC.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| spaceId | ID/required | One room or area | Selection scope |
| unitIds | ID[]/required | 1..units in the space; URL key `unitIds` | Selected ACs |
| power / celsius / mode / fanLevel | per FR-C03 | Capability ranges of each AC | Change |

**Steps**

1. Toggle Single AC / Group control. Cards show each AC with power/connection badges; “Select all online” and Clear.
2. Choose the change. Power, temperature, mode and fan each start on Keep (every AC keeps its own setting), and Review & send stays disabled until one is chosen; Power Off sends only the power. Review & send opens a centered modal listing each AC: change (before → after), Will send, Skipped (offline), or clamped value under a restriction (IR46).
3. Send calls `commands.create` per AC that will be sent and per changed setting (a Command carries one UnitAction, as in single control), each with its own idempotency key and expectedUnitVersion (IR109, IR211); an AC's settings go one after another and stop at its first failure. Each card follows its Command with `commands.get` (Sending → Confirmed / Failed); Retry resends one AC.
   - As built (IR380): a command refused by the member's write limit (RATE_LIMITED, IR375) changed nothing, so it waits the advised seconds and is sent again, up to five times. Meanwhile its card shows Waiting with the seconds. Any other refusal shows the shared wording on the card.
4. Queries to update: `units / commands`.

5. Turn off running ACs (IR798): on the Running list (`powerState=on`, no connection filter, 2 or more ACs) an owner gets “Turn off running ACs…”. The same panel opens with Power Off as the only change and every online AC selected; each card also shows its place (property › floor › room), as the list spans properties. Review & turn off and the sending follow steps 2–3. On a phone (below `sm`) the selected count and Review & turn off stay in a bar at the bottom of the screen while the list scrolls, instead of under the last card (IR890). The panel stays open after the list is re-read: ACs confirmed off are gone from it, and one line says how many were turned off; failed ones keep their card and Retry. “Back to the list” returns to the rows.

**Boundary cases and failures**: Mixed spaces → VALIDATION before sending, except Turn off running ACs (power off only). A failure of one AC never rolls back others.

**Verification**: Check the traceability entries under AT-C14 (N/E/B).

### DD-C15 Details

**Source mapping**: SRC-06 BIZ-08, BIZ-17, BIZ-18 → FR-C15 → DD-C15. Source category: Figma-confirmed screen specification (Client 06e–06g, 02e, 02l, 2026-10-01).

Scope: FR-C15 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `policies.list, policies.save, policies.delete, policies.setDefaultRule, units.setAlertPolicies, units.list, preferences.get`.

**Initial view and prerequisites**: Client of the customer. `policies.list` with kind alert returns the default policy (kind=default_alert) and the customer’s policies.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| name | string/required | 1–120 characters | Policy name |
| metric | enum/required | temperature/humidity/co2/pm25/power; unit fixed per metric | What to watch |
| operator / threshold / durationSeconds | required | Compare; duration 1–86400 s | Condition |
| recoveryThreshold | number/required | Below threshold for gt/gte, above for lt/lte | Recovery |
| activeWindow | object/optional | weekdays + local start/end, policy timezone | Only if … |
| severity | enum/required | normal (shown “Info”)/warning/critical | How loud |
| channels | Channel[]/required | inApp always; email; whatsapp only if allowed in Preferences | Notify me by |
| enabled | boolean | Default true | On/off |
| recipients / escalation / cooldown / timezone / priority | not shown | Sent as session membership / 60 / 5 / Preferences.timezone / 50; kept on edit (IR120) | Notification settings |

**Steps**

1. Alert policies tab: the default policy card (“Limits set by HQ · on / off is set by the account owner”) lists six rules with condition, type, severity, and an On toggle; toggling calls `policies.setDefaultRule` for the customer (applies to all its ACs). Only clientRole=owner can toggle (IR115); members see disabled toggles with “Only the account owner can change this”.
2. “Your policies” lists each policy with its When/Then sentences, attached ACs, Edit and ⋯ (Delete). “+ Create policy” and Edit open the editor (centered panel) with a live summary sentence.
3. Save calls `policies.save` (kind=alert, customerId=own customer). Attaching happens on each AC (DD-C03) via `units.setAlertPolicies`; the editor shows “Attached to” read-only.
4. Delete confirms with the attached AC names; `policies.delete` detaches from every unit and deletes (IR108).
5. Queries to update: `policies / units / alerts`.

**Boundary cases and failures**: Wrong recovery direction, mixed units, or empty channels → VALIDATION with input kept. CONFLICT on an old version shows the current policy. The default policy has no Edit/Delete. A refused save takes the focus to the first field to fix; a wrong threshold, duration or recovery marks that field and the error line names it. After a save the focus goes to the saved policy in the list, and after a delete to the list. On an AC's page the policies read as the tab does ("Room temperature ≥ 30 °C for 10 min → Warning"), and the default policy says how many of its rules are on for the customer (IR623).

**Verification**: Check the traceability entries under AT-C15 (N/E/B).

### DD-C16 Details

**Source mapping**: SRC-06 BIZ-16, BIZ-23 → FR-C16 → DD-C16. Source category: Figma-confirmed screen specification (Client 04g, 2026-10-01).

Scope: FR-C16 / Main display pattern: **UI-FORM**. Service boundary: `energy.exportReport`.

**Initial view and prerequisites**: “Export” in the Energy & cost header opens a centered modal.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| month | YYYY-MM/required | Last completed month | Report month |
| propertyIds | ID[]/required | All accessible properties | Locations |
| sections | enum[]/required | energy_cost, month_comparison, co2_offsets, alerts_maintenance; at least one | Content |
| format | enum/required | pdf (default) or csv | File type |
| monthlyEmail | boolean | Current Preferences.monthlyReportEmail | Monthly copy |

**Steps**

1. Choose options and Download → `energy.exportReport`; show “Report ready” with the demo file. If monthlyEmail changed, call `preferences.update` with monthlyReportEmail.
2. Figures use the screen’s tariff and estimation labels; amounts in MYR.

**Boundary cases and failures**: VALIDATION for an unfinished month or no sections; nothing is downloaded.

**Verification**: Check the traceability entries under AT-C16 (N/E/B).

### DD-C17 Details

**Source mapping**: SRC-06 BIZ-12 → FR-C17 → DD-C17. Source category: Figma-confirmed screen specification (Client 07g–07i, 2026-10-01).

Scope: FR-C17 / Main display pattern: **UI-FORM**. Service boundary: `jobs.get, jobs.rate, jobs.reportProblem`.

**Initial view and prerequisites**: Selected job (`jobId`) has status completed.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| stars | 1–5/required | No default | Rating |
| tags | string[]/optional | On time, Clean work, Explained clearly, Polite, Fixed the problem | What went well |
| comment | string/optional | 0–1000 characters | Comment |
| reasonCode / details | required (problem) | same_problem/new_damage/not_completed/other; 10–2000 characters | Problem |
| photos / preferredSlot | optional | Up to 5 JPEG/PNG ≤ 5 MiB, bytes of that type (IR308), at most 16,384 px a side and 50 megapixels by the header (IR389); future slot | Evidence and visit |

**Steps**

1. Completed jobs show a banner “Confirm & rate” for 7 days (as built on Maintenance › My requests only; the Overview shows no rating banner). The modal saves with `jobs.rate`; the job shows “Rated n★” and the rating stays editable until editableUntil (7 days).
2. ≤ 2★ asks “What went wrong?” and offers Report a problem; `jobs.reportProblem` creates a requested follow-up job (followUpOfJobId) shown as “Under HQ review”. HQ classifies it (DD-A06, `jobs.classifyFollowUp`).
3. Queries to update: `jobs / summaries`.

**Boundary cases and failures**: Not completed or after the window → CONFLICT; invalid input → VALIDATION with input kept.

**Verification**: Check the traceability entries under AT-C17 (N/E/B).

### DD-C18 Details

**Source mapping**: SRC-06 BIZ-18, BIZ-12 → FR-C18 → DD-C18. Source category: Figma-confirmed screen specification (Client 07j, 2026-10-01).

Scope: FR-C18 / Main display pattern: **UI-LIST**. Service boundary: `filterCare.list, filterCare.markCleaned, filterCare.saveSettings, filterCare.getSettings`.

**Initial view and prerequisites**: Maintenance › Filter care tab (`tab=filter-care`).

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| runHoursSinceCleaning | Read-only | null when unknown/offline | Progress |
| thresholdHours | integer or null | null = model default (250 h); 50–2000 | Remind at |
| fallbackDays | integer | 7–180, default 30 | When run time unknown |
| recipients / channels | enum / Channel[] | owners (default) or all users; app + email | Who and how |

**Steps**

1. Table per AC: run time, progress bar (% of threshold), status OK/Due soon (≥ 80 %)/Overdue (≥ 100 %)/unknown, last cleaned (by whom, job link). Areas with many ACs (4 or more in one space, IR238) show a summary row with “View n”.
2. Request cleaning (overdue rows) opens the New request modal prefilled with the unit and type=preventive. Mark cleaned (every row, IR238) calls `filterCare.markCleaned` and restarts the run time at 0 h. Owners edit reminders (`filterCare.saveSettings`).
3. Crossing the threshold raises an Alert of type maintenance (cleaning_due notification, IR104 mapping unchanged): the maintenance scheduler checks every 15 minutes and reminds once per cleaning cycle; a later cleaning resolves the Alert (IR239).

**Boundary cases and failures**: Members cannot save settings (FORBIDDEN). Out-of-range values → VALIDATION. The reminders card and the edit dialog read the saved settings (or the defaults) with `filterCare.getSettings` (IR238).

**Verification**: Check the traceability entries under AT-C18 (N/E/B).

### DD-C19 Details

**Source mapping**: SRC-06 BIZ-04 → FR-C19 → DD-C19. Source category: Figma-confirmed screen specification (Client 11a–11c, 2026-10-06, DEC-65); full user management by owners, user request 2026-10-13 (DEC-77, IR417, Client 11d–11e); accounts created when added, user request 2026-10-24 (DEC-79, IR461).

Scope: FR-C19 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `clientUsers.list, clientUsers.save, clientUsers.remove, clientUsers.resendInvite`.

**Initial view and prerequisites**: clientRole=owner; sidebar Users (`/customer/users`), shown only for owners (Shell sidebar variant Active=users).

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| displayName | string/required when adding | 1–120; the person's name | Identity |
| email | string/required | Valid address, ≤ 254, unique per customer (case-insensitive) and one person per address (another use → `errors.email_taken`; a person this tenant removed is taken back, IR462); fixed once added | Sign-in |
| clientRole | enum/required | member / owner; the customer keeps an active owner | Role |
| status | enum | invited (= not signed in yet, read-only) / active / disabled | Access |
| reason | string | 1–1000; required on every change after the adding | Audit |
| lastSignInAt | Read-only | null = never signed in; recorded from the sign-in token (IR268) | Activity |

**Steps**

1. `clientUsers.list` (customerId = own customer) shows name, e-mail, role, status, and last sign-in; the owner's own row is marked “(you)” and has no actions.
2. + Add user opens a centered dialog (name, e-mail, role Member/Owner) → `clientUsers.save` without id creates the person, the client membership (the role's permissions, the customer's organization scope) and the row `invited`; the sign-in service opens the account and e-mails the link to set the password (IR461). The first sign-in makes the row `active`.
3. Not signed in yet: Resend set-up e-mail (`clientUsers.resendInvite`; at most every 5 minutes per user, sooner → RATE_LIMITED `errors.invite_recently_sent` with the seconds to wait, IR423), Change role and Remove (reason → `clientUsers.remove`; the sign-in account is turned off).
4. On a user who has signed in: Change role, Disable / Enable (reason → `clientUsers.save` with clientRole / status; the sign-in account is turned off / on) and Remove (reason → `clientUsers.remove`; the membership ends now and the sign-in account is turned off).

**Boundary cases and failures**: Duplicate e-mail → VALIDATION (fieldErrors.email, input kept, 11c); an address someone with access holds → VALIDATION `errors.email_taken` (a person removed here is added again instead, IR462). A refused add or change takes the focus to the first field to fix, and a field the Core API refuses shows its message under that field as well as in the toast (IR620); a changed e-mail → VALIDATION `error.immutable`; a 31st account the owner adds to the customer within 24 hours → RATE_LIMITED `errors.too_many_accounts` with the seconds to wait (IR464; HQ is not limited). The own account → CONFLICT `errors.own_account`; demoting, disabling or removing the last active owner → CONFLICT `errors.last_owner`; a user whose access HQ revoked → CONFLICT `errors.revoked_by_hq` on any change but disabling, and adding the person again → VALIDATION `email` `errors.revoked_by_hq` (the row shows “Access ended by HQ” and offers only Remove; DEC-83, IR508); a stale version → CONFLICT, the list refetches. Member sessions have no sidebar item; the direct URL shows Page unavailable (FORBIDDEN). A forgotten password is reset by its user with Forgot password? on the sign-in page (IR646, IR818); an owner does not reset another user's password.

**Verification**: Check the traceability entries under AT-C19 (N/E/B).

### DD-C20 Details

**Source mapping**: user request 2026-11-13 (DEC-107, IR794) → FR-C20 → DD-C20, supporting SRC-06 BIZ-07, BIZ-12, BIZ-20.

Scope: FR-C20 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `installationRequests.list, installationRequests.create, installationRequests.cancel, properties.list, spaces.list, capabilities.list, units.list`.

**Initial view and prerequisites**: clientRole=owner; sidebar Installations (`/customer/installations`), shown only for owners (Shell sidebar variant Active=installations). Units & locations' Request installation opens the page with `propertyId` and optionally `spaceId` (IR929): the new-request dialog opens at that property and space; an ID that is not one of the customer's active properties or spaces is ignored. `unitIds` (comma-separated, IR931) opens it for existing aircons with those units chosen; a unit that is not an installed, active unit of that property is dropped.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| propertyId | ID/required | A property of the customer, not archived | Where |
| spaceId | ID/optional | A space of that property | Where in the property |
| quantity | integer/required | 1–10 | Units to install |
| modelId | ID/optional | An active model of the register; empty = not decided; none with unitIds | Model |
| unitIds | ID[]/optional | IR931: 1–10 distinct installed, active units of the property (in the space when given), from `units.list`; then quantity = their count, no model, withIot true; empty = new aircons | Existing aircons for an IoT device (DEC-113) |
| withIot | boolean | false; “Install an IoT device with each unit” | IoT choice, shown to HQ and the technician |
| preferredSlots | Slot[3]/required | 3 distinct future slots, each starting ≥ 1 day ahead (IR113) | Visit time |
| contactWindow | string/optional | As jobs.create | Contact |
| note | string/optional | 0–2000 | Free text |
| status | enum, read-only | submitted / approved / declined / cancelled | State |
| declineReason | string, read-only | 5–500 | Why HQ declined |
| jobIds | ID[], read-only | Unfinished and finished installation jobs of the request | Link to FR-C09 |

**Steps**

1. `installationRequests.list` (own customer) shows number, property, units, IoT, status, the first preferred time and the linked jobs.
2. + New request opens a centered dialog; the property list comes from `properties.list`, the spaces from `spaces.list`, the models from `capabilities.list`. What to install chooses New air conditioners (number, model, IoT choice) or An IoT device on existing air conditioners (IR931: a checkbox per installed aircon of the property, or of the space when one is chosen, from `units.list`, at most 10; a change of the place keeps only the chosen ones still there; none chosen is refused before sending). `installationRequests.create` answers the request with its number; an idempotency key is sent (D04).
3. Submitted: Cancel (`installationRequests.cancel`, expectedVersion). Approved: each job id opens `/customer/maintenance?jobId=` where the owner accepts or declines the time HQ offers (FR-C09). Declined: the reason is shown.
4. No notification is sent in DEC-107: HQ finds the submitted requests in Jobs › Installation requests, the owner sees the state in the list.

**Boundary cases and failures**: another customer's property or space → NOT_FOUND; an archived property → VALIDATION (`propertyId`); fewer than 3 slots, a duplicate, a past slot or one less than 1 day ahead → VALIDATION (`preferredSlots`); quantity outside 1–10 → VALIDATION (`quantity`); named units that are not installed, active units of the place → VALIDATION (`unitIds`), a quantity other than their count, a model or no IoT device with them → VALIDATION (`quantity` / `modelId` / `withIot`), a unit another submitted request names → CONFLICT `error.unitRequested`; cancelling a request that is not submitted → CONFLICT; a member session → FORBIDDEN.

**Verification**: Check the traceability entries under AT-C20 (N/E/B).

Convert condition forms to the Condition type's discriminated union. occupancy is {type,occupied}, location is {type,event}, pattern is {type,localTime}, weather is {type,metric:"temperature",operator,value}, tariff is {type,operator,value,unit:"MYR_per_kWh"}, peak is {type,active}, and solar/battery is {type,operator,value,unit:"kW"}. A customer automation takes ClientCondition (occupancy, location, pattern, weather); tariff, peak, solar and battery are HQ automation policy conditions (PolicyCondition, IR314). Do not send an extra params wrapper. Use weather_temperature for weather Fact.metric; do not confuse it with the room-temperature Fact temperature.

0.9.0 correction contracts: Read the [Strict Review Correction Contracts](strict-review-contracts.md) and [Per-Operation Version Contract](write-version-catalog.csv) together.

2026-09-16 approved updates: C01/C06 period boundaries follow SR17. C13 retry follows SR18 like A15; get the current version and attemptId through offsets.list.

Additional contracts: every IR in the [Re-review Correction Contracts](review-resolution-contracts.md) applies, the newest included. They take priority over older text on the same topic; follow IR72 for conflict precedence.

Apply IR34 to job-list and jobs.list sorting. As built the customer's request list (DD-C09) has no sort control and no URL sort: it reads `jobs.list` sorted by status ascending (business order).
