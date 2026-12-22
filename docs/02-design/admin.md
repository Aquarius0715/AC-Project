---
document_id: DD-A
version: 0.65.0
status: draft
owner: design-agent
consumers: [implementation-agent, test-agent, review-agent]
scope: frontend-demo-1A
---

# Administrator and HQ Detailed Design

This design follows the company's original requests and the related requirements. It covers three areas.

- Available features.
- Fields shown on screens.
- Possible states and errors.

This document defines the processing needed for each FR (functional requirement) and acceptance criteria to test. Reference mock screens are used only to guide the shared UI appearance.

**Implementation baseline for 0.22.0**: Read all chapters of the [Deterministic Contracts](deterministic-contracts.md) and strict-review-contracts.md, the authorization columns of the operation catalog, and the screen catalog together. Do not guess values, permissions, asynchronous behavior, or recovery during implementation. These are demo design proposals, not approval for production business use.

## Inputs and Responsibilities

The primary source is the [Original Company Requirements (SRC-06)](../00-prepare/sources/company-requirements-original.txt). Screens, inputs, states, and acceptance criteria follow the requirements reorganized from this source.

Inputs: [Role Requirements](../01-requirements/admin.md), [Common Requirements](../01-requirements/common.md).

Required reading: [Common Detailed Design](common.md), [UIUX Specification](../03-uiux/UIUXSpecification.md).

The following designs frontend fields, displays, and mock behavior. Registration, assignment, payment receipt, restrictions, and audit on screens only change fictional demo data in shared mock memory. This does not request server implementation or database design. As built (IR257) the apps run against the Core API (`DATA_SOURCE=api`): these changes are writes of the Core API, stored in its database with their events and audit ([backend architecture](backend-architecture.md), [database design](database-design.md)); the shared mock memory is the Phase 1A demo mode only.

Treat route parameters as untrusted input and always validate them. “Service name” means an operation in the shared Repository. Rows with the same route describe different functions on one screen. Implement these five states for every row.

- loading
- empty
- error
- forbidden
- not-found

Show retry only for recoverable errors. For forbidden and not-found, follow IR57 and do not show retry.

## Screen and Process Design

| Design ID / requirement | Route / main component | Read and action contracts | Input, processing, validation | Errors and prohibited actions |
|---|---|---|---|---|
| DD-A01 / FR-A01 | `/admin` / `AdminOverviewView` | `admin.summary`, `customers.list`, `properties.list` | Specify organization and period. Show both target and unknown unit counts with operating rates | Never automatically classify unmeasured units as inactive or normal |
| DD-A02 / FR-A02 | `/admin/units` / `UnitsView` | `organizations.list`、`organizations.save`、`organizations.delete`、`customers.list`、`customers.save`、`customers.delete`、`properties.save`、`spaces.save`、`units.save`、`units.archive`、`units.list`、`units.get`、`properties.list`、`spaces.list`、`capabilities.list`、`units.delete`、`properties.archive`、`spaces.archive`、`units.setAlertPolicies`、`policies.list` | Require a 1–120-character name. Enter parent ID, modelId, split type, and installation date. Derive tenantId from Session, not input (IR74) | Do not delete spaces in use; move related units first. Prefer archiving (taking out of use) to deletion |
| DD-A03 / FR-A03 | `/admin/settings/access` / `AccessView` | `members.list`、`members.save`、`members.delete`、`members.revokeSessions`、`organizations.list` | Use identity.read/identity.write, membershipId, role (admin/contractor/technician only), scope, validFrom/Until, qualifications, and the 39-value permission matrix (IR107, IR690). Write implies Read | Demo policy forbids indefinite external assignments. Prevent users from granting themselves stronger permissions |
| DD-A04 / FR-A04 | `/admin/devices` / `DevicesView` | `capabilities.list`、`capabilities.save`、`devices.list`、`devices.get`、`devices.register`、`devices.setMqttNode`、`devices.bind`、`devices.unbind`、`devices.delete`、`capabilities.delete`、`devices.check`、`devices.calibrate`、`devices.updateFirmware`、`units.list`、`units.get`、`customers.list`、`devices.calibrations`、`devices.operations`、`devices.events`、`audit.list` | Temperature requires min<=max and step>0. Specify allowed modes/fan levels and explicit ventilation support | Show the impact of capability changes incompatible with current Commands. Do not assume supported features |
| DD-A05 / FR-A05 | `/admin/alerts` / `AdminAlertsView`, `PoliciesTab` | `alerts.list`、`policies.save`、`notifications.preview`、`policies.list`、`alerts.acknowledge`、`alerts.resolve`、`alerts.evidence`、`notifications.recipients`、`units.list`、`policies.setDefaultRule`、`policies.delete`、`customers.list`、`automations.simulate` | Policies belong to one customer (IR108); units attach them on unit edit. HQ default policy on every unit with per-customer rule on/off. Require upper/lower thresholds, positive duration, and recipients. Thresholds are fictional demo values | Marking a notification read does not resolve the Alert. External sending is preview only |
| DD-A06 / FR-A06 | `/admin/jobs` / `JobsView` | `jobs.list`、`jobs.create`、`jobs.offer`、`jobs.assign`、`jobs.proposeSlot`、`jobs.withdrawProposal`、`jobs.resolvePartnerSlot`、`jobs.review`、`jobs.saveCost`、`jobs.hold`、`jobs.resumeHold`、`jobs.cancel`、`plans.save`、`plans.delete`、`plans.generateNext`、`jobs.get`、`reports.get`、`attachments.getContent`、`members.eligible`、`organizations.list`、`jobs.extendAccess`、`plans.list`、`plans.get`、`units.list`、`jobs.classifyFollowUp`、`jobs.events`、`customers.list`、`properties.list`、`members.list`、`units.get`、`installationRequests.list`、`installationRequests.decline` | Enter maintenance type, target, and deadline. Choose internal or outsourced work. Enter nonnegative costs with currency. Contractors accept before assigning their staff | Re-offer to another contractor after decline. Judge completion separately from alert resolution. Do not send real contractor payments |
| DD-A07 / FR-A07 | `/admin/billing/contracts` / `ContractsView` | `contracts.list`、`contracts.save`、`customers.list`、`units.list` | Enter contract type, customerId, unitIds, period, and price. Store restriction eligibility per contract | Do not apply RTO remote-stop restrictions to general maintenance contracts. Changes affecting finalized invoices require new versions |
| DD-A08 / FR-A08 | `/admin/billing` / `BillingView` | `invoices.list`、`invoices.create`、`payments.confirm`、`notifications.preview`、`inquiries.list`、`inquiries.answer`、`payments.recordManual`、`contracts.list`、`invoices.get`、`notifications.recipients`, invoices.remind | Use billing.write permission, contract, amount, deadline, and payment reference. Manual confirmation requires a reason | Do not double-count a payment reference. Navigation alone must not confirm payment |
| DD-A09 / FR-A09 | `/admin/restrictions` / `RestrictionsView` | `restrictions.schedule`、`restrictions.execute`、`restrictions.release`、`commands.get`、`restrictions.list`、`restrictions.get`、`restrictions.retry`、`restrictions.reconcile`、`contracts.list`、`invoices.list`、`units.list` | Enter restriction.write permission, contract, units, reason, notice deadline, and restriction details. Recheck conditions immediately before execution | Reject paid, grace, exception, or unsupported-unit cases. Allowed unit actions during restrictions follow IR46. Failure/expiry remains unapplied |
| DD-A10 / FR-A10 | `/admin/restrictions/:id` / `ExceptionView` | `restrictions.defer`、`restrictions.exempt`、`restrictions.cancel`、`restrictions.override`、`audit.list`、`restrictions.get`、`restrictions.retry`、`restrictions.reconcile`, restrictions.list | Use override permission, reason, and expiry. When cancellation overlaps an execution request, check state and switch to release if needed | Manual release does not rewrite payment state. History cannot be deleted |
| DD-A11 / FR-A11 | `/admin/settings/automation` / `AutomationView` | `policies.save`、`automations.simulate`、`automations.fire`、`policies.list`、`policies.get`、`units.list` | Enter units, priority, trigger event, action, and stop conditions. Prioritize contract restrictions and safety capabilities | Suppress automatic execution when data is unavailable. Send no real commands to external power equipment |
| DD-A12 / FR-A12 | `/admin/alerts?tab=policies` (former `/admin/settings/air-quality` removed) / `PoliciesTab` | `policies.save`、`policies.list`、`automations.simulate`、`notifications.recipients`、`units.list` | CO₂ (ppm) and PM2.5 (µg/m³) limits are customer-owned alert policies (IR108); fix ppm, µg/m³, °C, and % to their matching metrics | Do not guarantee health or safety. Air-quality policies notify only and never create Commands |
| DD-A13 / FR-A13 | `/admin/energy` / `EnergyView` | `energy.summary`、`baselines.list`、`baselines.save`、`baselines.delete`、`units.list` | Enter baseline period, boundary, model version, and unit set. Validate period overlaps and missing data | Cannot calculate without a baseline. Do not guarantee reductions such as 10–20% or more |
| DD-A14 / FR-A14 | `/admin/mrv` / `MRVView` | `mrv.preview`、`mrv.saveDraft`、`mrv.deleteDraft`、`mrv.recordReview`、`factors.list`、`factors.save`、`factors.delete`、`mrv.list`、`mrv.get`、`baselines.list`、`organizations.list`、`units.list`、`mrv.versions`、`attachments.list` | Require period, units, baseline version, factor version, and boundary. List evidence | Note missing data and estimates. Use “Demo review,” not “Externally verified” |
| DD-A15 / FR-A15 | `/admin/offsets` / `OffsetsView` | `offsets.preview`、`offsets.simulate`、`offsets.list`、`customers.list`、`units.list` | Quantity must be >0. Label scheme/provider “Not selected” and require the demo flag | Do not copy emission amounts into credit balances. No real trading or certificate issuance |
| DD-A16 / FR-A16 | `/admin/audit` / `AuditView` | `audit.list`、`devices.events` | Use audit.read permission, period, actor, target, and event type. Mask confidential values | Show denied and successful actions separately. No deletion or changes through the screen. Demo records are not guaranteed tamper-proof |
| DD-A17 / FR-A17 | `/admin/units?customerId=&tab=users` / `UnitsView` (Users tab) | `clientUsers.list`、`clientUsers.save`、`clientUsers.remove`、`clientUsers.resendInvite`、`members.revokeSessions` | Email unique per customer; role owner/member; reason for removal | Last active owner cannot be demoted, disabled, or removed |
| DD-A18 / FR-A18 | `/admin/units` (Import CSV) / `UnitsView` (Import CSV dialog) | `units.importPreview`、`units.importCommit`、`units.importUndo`、`customers.list` | UTF-8 CSV ≤ 1000 rows; 8 mapped columns; nothing written before import | Error rows skipped; undo only 24 h and before telemetry/jobs |
| DD-A19 / FR-A19 | `/admin/units?tab=warranty` / `WarrantyTab` | `units.coverage`、`jobs.recordWarrantyClaim`、`contracts.list` | Coverage = warranty or active contract; claim amount > 0 | Claims only for parts replaced under warranty |
| DD-A20 / FR-A20 | `/admin/devices?tab=firmware` / `FirmwareTab` | `firmwareCampaigns.list`、`firmwareCampaigns.get`、`firmwareCampaigns.schedule`、`firmwareCampaigns.control`、`firmwareCampaigns.delete`、`devices.list` | Signed version; start ≥ 24 h ahead; waves end at 100 %; auto-pause 1–50 % | Busy/offline/tampered devices skipped; failed devices keep the old version |
| DD-A21 / FR-A21 | `/admin/jobs?tab=contractors` / `ContractorsView` | `contractors.list`、`contractors.save`、`contractors.delete`、`contractors.setOfferStatus`、`rateCards.list`、`rateCards.save`、`rateCards.delete`、`certificates.list`、`certificates.getContent`、`certificates.verify`、`organizations.save`、`organizations.delete` | Rate card from a future date; suspension reason 1–1000; a new company's name is unique (IR465) | Suspension blocks new offers only |
| DD-A22 / FR-A22 | `/admin/jobs?tab=sla` / `SlaView` | `sla.scorecard`、`sla.saveTargets` | Percentages 0–100; response 1–168 h; targets per plan | New targets apply only to new jobs |
| DD-A23 / FR-A23 | `/admin/billing?tab=payouts` / `ContractorPayouts` | `payouts.list`、`payouts.get`、`payouts.generate`、`payouts.transition`、`payouts.resolveQuery` | billing.payment for every write; mark paid on or after the pay date | Approved/paid statements are never regenerated |

## Shared Implementation Steps

1. Check the session and assigned scope; validate IDs and URL filters against schemas.
2. Read in the route's Server Component through the DAL (API mode) or from the demo fixtures (Phase 1A); pure mappers in `shared/lib` turn the results into display data.
3. Forms use controlled inputs with a pure validator per form in `shared/lib`; the validators also check unit capabilities and periods, and the Core API checks again. As built no form uses React Hook Form yet; the move named in DEC-75 has not been made.
4. Immediately before a change, check the target version, permissions, and current state. Confirm the target and reason before major actions.
5. Write through the route's Server Action with the row version and an Idempotency-Key; the Core API records the event and audit with a correlation ID, and the route renders again with the latest state (`refresh()`). The Phase 1A demo changes the tab's shared demo store instead.
6. Keep the display visible while awaiting a response. Show success, denial, and failure separately. Keep form inputs after submission failure.

## Handoff to Testing

For each DD-A number, check matching AT-A acceptance criteria, the error cases above, and unauthorized direct calls. The [Verification Plan](../04-agentic-sdlc/verification.md) is the source of truth for test data and cross-role scenarios. If examples such as character limits change, update schemas, documents, and boundary tests together.

## Detailed Feature Specifications (0.6.0)

Keep form values in the form component and validate them with its pure validator (DEC-03). Read-only screens need no form validation. Follow input/output contract DDC-03/09 for audit, notifications, and shared errors. Display read-only values from a single Query source. The [Implementation Contracts](implementation-contracts.md) define shared types, paging, time, and errors; the following adds individual conditions. Follow [UIUX](../03-uiux/UIUXSpecification.md) UX-04/08 tokens and patterns for appearance.

### DD-A01 Details

**Source mapping**: SRC-06 BIZ-04, BIZ-08 → FR-A01 → DD-A01. Source category: original company requirements SRC-06 + design additions. Design additions: overall summaries and navigation to responsible staff. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A01 / Main display pattern: **UI-OVERVIEW**. Service boundary: `admin.summary, customers.list, properties.list`.

**Initial view and prerequisites**: The HQ Membership may view summaries for the target tenant. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| customerId / propertyId | ID/optional | Within the managed tenant | Filter targets |
| customerCount | Read-only | Count where both Customer.status and Organization.status are active (IR40) | Customer count |
| from / to | datetime/required | From today/7d/30d/custom presets (SR17); maximum 366 days (IR74) | Period |
| counts / rates | Read-only | Numerator/denominator/unknownCount/asOf | Operating state |
| total / powerOn / powerOff / powerUnknown | Read-only | total=powerOn+powerOff+powerUnknown; archived units excluded (SR27, IR39) | Power-state axis |
| online / offline / unknown | Read-only | unknown = connection unknown/connecting/error; separate axis from powerUnknown (SR27) | Connection axis |
| alertCount | Read-only | open/acknowledged critical/warning only (IR51) | Unresolved alerts |
| jobCounts | Read-only Record<JobStatus, number> | All ten statuses in the period, including zeros | Maintenance by status |
| overdueInvoiceCount / amountsByCurrency | Read-only / array or null | Separate by currency; null with billingVisibility=forbidden (D-KPI) | Unpaid amount |
| energySummary | Read-only | Actual period results and quality. Reduction fields are null (comparison in A13) | Energy-saving results |
| energyForecast | Read-only | IR78: forecast prorated from a demo_fixed baseline matching the target unit set. For null show “No target units / No baseline / Cannot calculate” | Expected reduction |

**Steps**

1. Filter by customer, site, and period. Check customer counts, units, operation, alerts, maintenance, billing, and energy. Open lists with the same conditions from KPI values.
2. Apply these business rules to reads and actions. Operating rate is the powerOn share of units with known current state. Always show total units and unknown units together. Customer count follows IR40 (Customers where both Customer and Organization are active). Determine overdue billing from unpaid amounts.
   - As built (IR611, DEC-90): the first tile, "Waiting for HQ", counts the requests waiting for HQ whatever their requested time: jobs in Requested without a pending time proposal. That covers requests to book, offers declined or expired, and follow-ups to classify. It follows the customer and property scope but not the period. It opens the Jobs list at the Requested stage, with no period. A role without job.read sees no such tile (Figma Admin 38:3).
   - As built (IR1064): where the deployment has a language model, the card “AI explanation” under the filter bar explains the figures of the page, the open alerts and the period before in the display language, when the reader presses Explain (`POST /bff/explain`). It can be wrong and says so; nothing acts on it.
3. This screen is read-only. Keep periods, scope, and definitions consistent between the dashboard and lists opened from it. The screen states these rules in business words, without the requirement IDs or the field names of this table (IR577): the power and connection rows link with “View”, named “View the units: <state>”. The forecast's quality warnings show as words (“Partial coverage”), and the warning that the title already states is not repeated.
4. Queries to update: `admin summary (on related events)`.
5. Layout (top to bottom), all from the single `admin.summary` result (the filter bar's Customer and Property options come from `customers.list` and `properties.list`, hidden without asset.read, IR244); no other Query is called, so the screen has no recent-alert list, job list, per-customer table, hourly chart, restriction count, or CSV export. (a) Filter bar: Customer, Property, Period (Today / Last 7 days / Last 30 days / Custom, SR17), the `asOf` time with display timezone and period range, and an explicit Refresh. (b) KpiCards in one grid, up to 1600 px wide so the nine fit one row on a 1920 px screen; energy, overdue billing (one currency) and connection show their unit small beside the number ("66.3 kWh", "120.00 MYR", "18 Online"), several currencies stay one text (IR898). Eight KpiCards: active customers, target units (ON/OFF/unknown under the value), operation rate (ON / known, with the unknown count), unresolved alerts, energy used (energySummary kWh, cost, coverage), overdue billing (amount per currency and overdueInvoiceCount), maintenance jobs in the period, and connection (online, with offline and unknown/connecting/error). (c) Energy-saving forecast card (step 6). (d) Power-state card and connection card, each with a stacked bar and one row per class. (e) Jobs-by-status card listing all `jobCounts` keys (each status opens the Jobs tab stage with the scope and the period as `from` / `to`, IR245) and a billing card listing one row per currency.
6. Forecast card (IR78): label “Forecast (prorated assumed baseline, demo)”; forecastSavedKWh and forecastSavingPercentage using “Expected reduction / Expected increase / No change 0.0” with absolute values; predictedBaselineKWh with baselineRef, method, and baseline kWh; predictedActualKWh with actualKWhOnValidSlots; coverage as validUnitMinutes / expectedUnitMinutes; and qualityWarnings as returned, one badge each. Null values show “No target equipment” (no_units), “Baseline not set” (baseline_unavailable), or “Cannot calculate”. State that it is a forecast, not a measured saving; actual results stay in the energy-used KPI.
7. Drill-down links (IR50, SR06): units and operation → `/admin/units?customerId&propertyId&powerState=on|off|unknown`; connection → `connections=online|offline` or `connections=connecting,error,unknown`; alerts → `/admin/alerts?customerId&propertyId&severity=attention`; overdue billing → `/admin/billing?customerId&propertyId&overdueOnly=true`; energy → `/admin/energy?customerId&propertyId`. These current-state links carry the customer/property filters but not the period (as built since IR878; before it, the alerts, billing and energy links dropped the scope). Jobs → `/admin/jobs` with `statuses` and the period. Back restores this URL including the period (D13).
8. Permission-scoped sections (IR115): without billing.read, `billingVisibility=forbidden` and `amountsByCurrency=null`; the billing KPI and card show “Not permitted”, never 0, and the billing link is hidden. The forecast is shown to every dashboard.read holder, but the `/admin/energy` link appears only for energy.read holders (the Energy analysis screen itself needs energy.read; baselines need energy.write).
9. States: initial/loading shows a skeleton only on first load or when the URL conditions change; refetch keeps values with aria-busy (IR83; as built the shell marks the main area busy during the navigation, without an “Updating” label); a failed refetch keeps values and adds a stale banner with last success time and Retry; an initial failure shows an error message and Retry with no KPI values; zero target units is a successful empty result (counts 0, rates and energy “Cannot calculate”, forecast “No target equipment”); in the first minute of today (from=to) show “The end must be after the start — choose another period.” (as built) and do not call `admin.summary` (SR17). Wireframes: Figma “Admin — Wireframes”, row “Overview — /admin (FR-A01)”.

**Boundary cases and failures**: Do not silently include unknown units in the operating-rate denominator. Do not sum different currencies; display them separately. A rate with zero data is not calculable.

**Verification**: Check the traceability entries under AT-A01 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A02 Details

**Source mapping**: SRC-06 BIZ-07 → FR-A02 → DD-A02. Source category: original company requirements SRC-06 + design additions. Design additions: registration, editing, and archiving (taking out of use). Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A02 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `organizations.list, organizations.save, organizations.delete, customers.list, customers.save, customers.delete, properties.save, spaces.save, units.save, units.archive, units.list, units.get, properties.list, spaces.list, capabilities.list, units.delete, properties.archive, spaces.archive, units.setAlertPolicies, policies.list`.

**Initial view and prerequisites**: Permission to edit the managed organization register; customer/property/unit relationships can be traced correctly. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| organization.name / customer.name | string/required | 1–120 characters | Customer register |
| property.kind / name | enum and string/required | home/office, 1–120 characters | Property |
| space.parentSpaceId / kind | ID and enum | Same property; no parent-child cycles | Hierarchy |
| unit.modelId / spaceId | modelId: ID/required; spaceId: ID/null | Valid model. spaceId is in the same property; null means no assigned space (IR62) | Unit |
| unit.type / installedAt | enum and date/type required; installedAt nullable | split; no future completed installation dates; null means “Not registered” (IR44) | Type / installation date |
| unit.warrantyEndsAt | instant/optional | null = no warranty; not before installedAt; omitted on save keeps the stored end (IR209) | Warranty & coverage (DD-A19) |
| serviceScope | enum array/required | Target inspection groups | Maintenance scope |
| changeReason | string/required for relocation and similar changes | 1–1000 characters | Change reason |
| property.address / accessInstructions | string/optional | 0–500 / 0–1000 characters; fictional values only | Address is siteAddress under IR25 even before acceptance of the company's Offer. Entry instructions are visible only after acceptance within the valid period |
| property.location / geofenceRadiusMeters | {latitude, longitude}/nullable; integer/nullable | latitude −90..90, longitude −180..180 (WGS 84); radius 50–2000 m, null = 150 m; `location=error.range`, `geofenceRadiusMeters=error.range` | DEC-109 (IR823): HQ sets the map pin; technician check-in and customer away/home automations measure against it. The save replaces both, as it replaces the address; null clears the pin. As built (IR824): Edit details / Add property has a map (a click places the pin, a drag moves it), an address search, “Use my location”, typed latitude and longitude (the keyboard way, and the only way when the environment has no map) and the radius; the property's page shows the pin, the radius and a map |

**Steps**

1. Create the customer organization, then the property and space hierarchy. Register a split unit's model and location. Then search, edit, relocate, or archive.
2. Apply these business rules to reads and actions. On unit registration, check consistency of customerOrgId, spaceId, and modelId. Units linked to contracts, jobs, or IoT cannot be physically deleted. Moving units between tenants is outside phase 1A.
3. Keep immutable IDs, versions, before/after values, and change reasons. Relocation updates the current location and preserves the original in history.
4. Queries to update: `organizations / customers / properties / spaces / units / audit`。

**Screens (Figma Admin 02-1…02-16, IR111)**: (1) Customer list `/admin/units`: search (name, ID, property; from two characters it also lists the ACs whose name or place — property › floor › room — contains the text, up to 20 by name, each opening the unit under its customer, IR912; when no customer matches, the table says so — pointing to the ACs above when they match — instead of an empty table, IR914), Status/Contract filters, KPI tiles (customers, properties, units, needs attention), rows with status, operation, alerts, contract badges; inactive customers only with Status: All (IR40); “+ New customer” modal (`customers.save`). (2) Customer header (KPIs: units, operation, open alerts, overdue billing, restriction link) with tabs Units & locations, Users (DD-A17), Alert policies (customer-filtered policy list linking to SCR-A05), Warranty & coverage (DD-A19). (3) Location tree with “+ Add property/floor/area/room” modals (`properties.save`/`spaces.save`), ⋯ Rename and Delete on every location (`properties.archive`/`spaces.archive`; disabled with CONFLICT while it still contains locations or units). (4) Selecting a room lists its units; unit rows open unit edit `?unitId=`. (5) Unit edit: name, location select (saving asks a change reason in a modal), model, installed at, IoT binding, service scope, “Alert policies on this unit” card (default policy always attached; customer policies with Edit → SCR-A05 and Detach; “+ Attach policy” modal lists only that customer’s policies → `units.setAlertPolicies`), links to command panel, diagnostic runs, device events, audit; Delete unit (CONFLICT while in use). Where the deployment has a language model, the card “AI explanation” explains the last 24 hours of the unit beside the 7 days before, and its open alerts, when the reader presses Explain (IR1064; it needs dashboard.read or automation.policy.read). Archived units open read-only (IR39). URL keys customerId, locationId (property or space), unitId, tab, powerState, connections, search.

**Boundary cases and failures**: Reject another customer's room, hierarchy cycles, nonexistent modelId, or deletion of units in use. Do not register new units for inactive customers. Names are unique among non-archived siblings after trimming, ignoring case (a property per customer, a space per parent, a unit per space): CONFLICT `error.duplicateSiblingName`; a second customer organization with the same billing name is CONFLICT `error.duplicateName` (IR208). “Delete unit” takes the unit out of use (`units.archive`, ID and history kept); `units.delete` only removes a unit registered by mistake that never had contracts, jobs or IoT. Archiving (`properties.archive`, `spaces.archive`, `units.archive`) takes a reason of 1–1000 characters; archiving a property or space that still holds non-archived units or child spaces is CONFLICT, and archived properties and spaces cannot receive new spaces or units (NOT_FOUND).

**Verification**: Check the traceability entries under AT-A02 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A03 Details

**Source mapping**: SRC-06 BIZ-04 → FR-A03 → DD-A03. Source category: design additions supporting company goals. Design additions: permissions, memberships, and assignment periods. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A03 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `members.list, members.save, members.delete, members.revokeSessions, organizations.list`.

**Initial view and prerequisites**: identity.write permission; the target's current role, scope, and valid period are fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| userId / organizationId | ID/required | Active user and their organization | Target |
| newUser {email, displayName} | object/instead of userId | A new person (IR461): e-mail one person per address (`newUser.email=errors.email_taken`; a person this tenant removed is taken back, IR462), name 1–120; their sign-in account is created with the membership; an existing user whose memberships here have all ended signs in with the new membership | New person |
| role | enum/required | client/contractor/technician/admin | Role |
| employment | enum/required for technicians | internal/external | Employment type |
| permissions | enum array/required | Choose from the role's allowed permissions | Capabilities |
| scopes | ScopeRef array/required | Role-specific types under SR03. Empty means zero business targets | Target scope |
| validFrom / validUntil | validFrom: datetime/required; validUntil: datetime/null | A new membership starts now on the business clock, in the display time zone (IR622); validUntil required only for external technicians (IR74) | Valid period |
| reason | string/required | 1–1000 characters | Change reason |

**Steps**

1. Select an existing user, or “New person” with a name and e-mail (IR461), and the organization. Choose one of four roles; for technicians, also select internal/external. Set scope, period, and individual permissions. Confirm and save. A new person's account is created at once and the sign-in service e-mails the link to set the password; a contractor or technician of a contractor is listed in that company's Users as not signed in yet until the first sign-in (DD-P11).
2. Apply these business rules to reads and actions. Keep role and permissions separate. Admin status does not automatically grant restriction.write or override. External technicians must not have unit access without an end date. Increasing one's own permissions requires another HQ permission administrator to perform the change.
3. Update Membership version and scopeVersion. Discard caches from old sessions; evaluate subsequent mutations using new permissions.
4. Queries to update: `members / session scope / all affected query caches / audit`。
5. Language and time (IR302): texts, roles and matrix resources follow the display language; permission codes stay codes. The valid period is typed and shown in the display time zone, and the form names it. A revoke ends the access at now and turns the sign-in off: the list marks the membership Revoked, the editor says that only HQ gives the access back, and saving a later “Valid until” does — the sign-in comes back unless the company or customer disabled the account (DEC-83, IR508).
6. Sign out everywhere (IR384, Figma Admin 03-8): “Sign out everywhere…” in the editor's footer opens a centered modal with a required reason (1–1000 characters, kept in the audit log). `members.revokeSessions` ends every session of the membership's user in this tenant at once, in all four apps: the user's next page asks to sign in, and the identity provider asks for the password again (IR385). The access stays, so the user signs in again with their password and two-step code. Use it for a lost device or a suspected takeover; Revoke access ends the membership instead.

**Boundary cases and failures**: Reject other-tenant scopes, external access without an end date, validFrom at or after validUntil, and adding override to oneself. Reject saves from old screens after permissions expire. A refused save takes the focus to the first field to fix, top to bottom, since Save sits at the end of a long form. After a revoke the focus goes to the membership's row in the list, which then reads Revoked (IR622).

**Permission matrix (IR107, Figma Admin 03-1…03-7)**: Rows per resource with READ / WRITE / ACTIONS columns (see FR-A03 BR-A03); a header shows “Permissions · n of 39”. Turning Write on locks Read on. The role select only pre-checks defaults. The organization filter (URL key `organizationId`, `members.list` filter) and “+ Add scope” use search-selects (first 20, type to search). A `membershipId` the list does not hold says so instead of opening another membership (IR321). Client memberships are excluded from `members.list` results on this screen (role filter Admin/Contractor/Technician) and from the role options. Revoke access opens a centered modal (valid until = now, reason). Granting `identity.write` or `restriction.override` to one’s own membership is rejected (FORBIDDEN) with Save disabled.

**Verification**: Check the traceability entries under AT-A03 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A04 Details

**Source mapping**: SRC-06 BIZ-06, BIZ-20 → FR-A04 → DD-A04. Source category: original company requirements SRC-06 + design additions. Design additions: model capabilities and IoT register editing. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A04 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `capabilities.list, capabilities.save, devices.list, devices.get, devices.register, devices.setMqttNode, devices.bind, devices.unbind, devices.delete, capabilities.delete, devices.check, devices.calibrate, devices.updateFirmware, units.list, units.get, customers.list, devices.calibrations, devices.operations, devices.events, audit.list`.

**A device's place and models (IR1058)**: each row of the IoT devices list says its IoT model ("Manufacturer Model v{version}", the version it was registered with) or "No IoT model". The detail shows where the device is installed, or "Planned for" while it is not bound yet: Customer, Property, Room (the spaces under the property, "1F › Study") and AC unit, each opening the units page there (`customerId`, `propertyId`, `locationId`, `unitId`; without `customers.list` the customer is plain text and the unit link finds its customer). A Models card labels the two models apart: **IoT model** opens the IoT models tab with it chosen (`iotModelId`), **Aircon model** the aircon models tab (`modelId`).

**Initial view and prerequisites**: device.write permission (IR74). Capability values are managed as a demo register. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| manufacturer / model | string/required | 1–120 characters each; unique combination | Model |
| control / ventilation | boolean/required | Default: false | Capability availability |
| modeControl / fanControl | boolean/required | Default: false. true requires nonempty modes/fanLevels; false requires empty lists (D14) | Mode/fan control |
| ventilationLevels | Fan array/required when ventilation=true | Nonempty, including low (D08); empty when false | Ventilation levels |
| min / max / step | number/required when temperature supported | min<=max, step>0, consistent | Temperature (°C) |
| modes / fanLevels | enum array/required when supported | No duplicates | Supported options |
| sensors | array/optional | metric/unit/staleAfterSeconds | Measurement capabilities |
| firmwareCandidates | version array/optional | Supported demo versions only | Firmware |
| changeReason | string/required on update | 1–1000 characters | Version change reason |

**Steps**

1. Register the model. Configure temperature, modes, fan levels, sensors, ventilation, and firmware candidates. Check affected units and save a new capability version.
2. Apply these business rules to reads and actions. Use false or unknown for unconfirmed capabilities. Do not infer modes from product category alone. Disable existing automation rules that conflict with new capabilities and show the reason.
3. Update Capability version and available unit actions. Keep unfinished Command contents in history; do not rewrite them to match new capabilities.
4. Queries to update: `capabilities / units / devices / automations / audit`。
5. On IoT devices, a bound device's unit name links to `/admin/units?unitId=`, which opens the unit under its customer (IR320), so an offline device is followed up where the unit and its customer are (IR925).
5. Tabs: `tab=models` (aircon model list and editor: controls only, DEC-105), `tab=iot` (IoT model list and editor: identity, sensors and firmware candidates, `iotModels.list` / `iotModels.save` / `iotModels.delete`), `tab=firmware` (firmware campaigns, DD-A20) and `tab=devices` (device list; `deviceId` opens the detail with binding, sensors, operations, and calibrations). The list is sorted by serial with the state chips All / Online / Offline / Tamper / No sensors and a search (a chip that hides the open device opens its first listed device, IR616). As built (IR723) the list reads `devices.list` in server pages of 100 sorted by serial, and the search (serial, MQTT node ID or unit name) runs on the server too; the URL keys are `q` and `cursor`, a cursor that no longer holds reads the first page, and a `deviceId` that is not on the page is read on its own; the detail draws the tiles, the bound unit, the actions, sensors with Calibrate… (a small button, like Rebind… in the technician app, IR576), the operation and calibration history and the events as Figma 246:2 (IR319).
   - As built (IR350, Figma 106:3): the editor shows “Capability v<n>” and, while the draft differs, “Editing → v<n+1>”; the footer names the changed parts, with Discard and “Save as capability v<n+1>” (disabled while nothing changed). Firmware candidates are chips (“current on n devices”, “latest”) with “+ Add version”.
6. Version history (aircon or IoT model): shown only to holders of audit.read. On explicit open, call `audit.list` with `targetId=<capabilityId or iotModelId>` and list each saved version as previousVersion→nextVersion, actor, time, reason, and maskedBefore/maskedAfter. No separate version read operation exists; the current version comes from `capabilities.list` or `iotModels.list`. **DEC-105 (IR788):** the aircon model (`devices.capabilities`) keeps the controls; the sensors and firmware candidates of a device are an IoT model of their own (`devices.iot_models`). A unit has an aircon model (required); its IoT model is its device's own: the unit form no longer edits a planned IoT model (the stored value is kept, never overwritten, and shown nowhere as a second source; migration 000004 reports units whose planned model differs from their bound device's) and the unit's page connects the device instead — a registered one not on a unit (searched by serial, IoT model and node ID, shown as registered), or a new one — replaces it (`devices.bind` `replaceDeviceId`: the old device is unbound in the same transaction, both keep their history, one active binding per device and per unit stays guaranteed by the database) or unbinds it; a device is registered with an IoT model (`devices.register.iotModelId`, default the unit's) and its sensors must be among the model's. A firmware campaign targets an IoT model and its devices. A new IoT model version moves the units and devices that use it. Migration 000002 copies the sensors and firmware candidates of every existing model to an IoT model with the same ID and version, and points the units and devices at it. New unit form: the aircon model and an optional device — none, one already registered, or a new one (serial, IoT model, optional MQTT node ID) — connected when the unit is saved; if that fails the unit stays and its page connects the device without registering it twice.
7. Device events: for the selected `deviceId`, call `devices.events` (communication_lost / power_lost / tamper / restored / operation_failed with recovery) as a secondary Query after `devices.get` succeeds.
8. Registering and binding are two steps (D05, IR467), and both screens do both. Register device takes the serial, the IoT model (all its sensors start selected; take off what the device lacks, and a missing temperature sensor is shown) and, optionally, the AC unit: without a unit the device is registered on its own (`devices.register` with no `unitId`, HQ only: a spare or a device not yet installed, `targetUnitId` null); with one it is bound at once (`devices.bind`), and if that bind is refused the device stays registered and the toast says it is not connected. The unit is found with a server-side search over every unit in scope (`units.list` `search`: unit, customer, property, space, aircon model, device serial; `withoutDevice`), each option showing customer, place and aircon model, and a device with `devices.list` `search` (serial, node ID, IoT model, unit, customer, place, aircon model) and `bound`. The list and the detail say “Not bound yet — planned for <unit>”, and the detail offers **Bind…** (`devices.bind`, the planned unit chosen, reason “Installed on site” prefilled) instead of Rebind; once bound, Rebind… moves the device as before. The unit's data and controls use a device only once it is bound.
9. **MQTT node ID (IR635, DEC-97).** Register device also takes an optional **MQTT node ID**, the `node_id` the device's ESP32 sends as the `<node>` of `smarthome/ac/<node>/…` (1–64 letters, digits, hyphens or underscores, matched exactly; empty is none; one device per ID in the tenant, else CONFLICT). The detail shows it under the device's header with **Edit…** (`devices.setMqttNode`: set, change or clear it, with the device's version). The serial keeps its own format (DD-T11). The IoT bridge reads the registered IDs every 30 seconds: a bound device with an ID gets its node's readings on its sensors (temperature, humidity and power, as far as its model lists them) and, if its model takes commands, its power commands on the node's topic. A node nobody registered is heard but not recorded.

**Boundary cases and failures**: Reject min>max, step<=0, or enabled mode control with no modes. Do not include unsupported firmware versions as candidates. Capability rules: manufacturer + model unique (case-insensitive, CONFLICT); temperature min < max and 0 < step ≤ max − min; modes, fan levels and ventilation levels are unique values of their enums; modeControl, fanControl or a temperature range require control = true, and modeControl / fanControl need at least one mode / fan level; ventilation levels only when ventilation = true; one sensor per metric, with the metric's fixed unit (temperature °C, humidity %, co2 ppm, pm25 µg/m³, power kW, vibration mm/s, refrigerant_pressure kPa, compressor_cycles cycles/h, airflow_drop %, heartbeat_gap min), staleAfterSeconds 10–86400, and boundaryId only on power. Saving an existing model writes the next version, marks the previous one not current, and moves every unit of the model to the new capability version.

**Verification**: Check the traceability entries under AT-A04 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A05 Details

**Display and Processing for Load Alerts from Open Windows or Poor Insulation (BIZ-17)**

Add these three entries to Alert returned by `alerts.list`.

- causeCode: window_open/insulation_loss/unknown
- evidenceKind: demo_observation/inferred/inspection
- evidenceText (evidence description), observedAt (observation time)

causeCode and evidenceKind are required. Use unknown when evidence is unavailable; do not hard-code claims such as “Electricity cost doubles.” Label inferred content “Suspected” and inspected content “Inspection record.” Notification details link to the same unitId or maintenance request screen.

Verification: AT-A05-SRC. Use fixtures for suspected open window, inspection record of poor insulation, and no evidence. Check distinct wording, evidence, and times, and that marking read does not resolve an alert.

**Source mapping**: SRC-06 BIZ-08, BIZ-11, BIZ-17 → FR-A05 → DD-A05. Source category: original company requirements SRC-06 + design additions. Design additions: threshold settings and alert handling. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A05 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `alerts.list, policies.save, notifications.preview, policies.list, alerts.acknowledge, alerts.resolve, alerts.evidence, notifications.recipients, units.list, policies.setDefaultRule, policies.delete, customers.list, automations.simulate`.

**Initial view and prerequisites**: alert.policy.write and recipient read permissions; metric units and target units are fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| customerId / metric | ID and enum/required | Owner customer (fixed after creation); metric within supported capabilities | Owner and metric |
| operator / threshold | enum and number/required | gt/gte/lt/lte comparisons; finite number | Trigger condition |
| durationSeconds | integer/required | 1–86400 | Duration (seconds) |
| recoveryThreshold | number/required | Hysteresis matching comparison direction | Recovery threshold |
| severity | enum/required | normal (“Info”)/warning/critical | Severity |
| activeWindow | object/optional | weekdays + startLocal/endLocal in the policy timezone | Only if … |
| recipientMembershipIds / channels | array/required | 1–20 recipients who can read the customer's alerts; 1–3 channels including inApp (IR120) | Recipients / channels |
| escalateAfterMinutes / cooldownMinutes | integer/required | 1–1440 / 1–1440 | Escalation delay / duplicate suppression |
| name | Required | 1–120 trimmed characters | IR07 shared inputs (alert policies carry no unitIds input, IR108) |
| timezone / enabled / priority | Required | IANA name / boolean / integer 0–100. New UI shows Preferences.timezone / false / 50 | IR07 shared inputs |

**Steps**

1. Choose the owner customer, metric, comparison, and duration. Specify recipients, channels, and escalation delay. After saving, combine conditions to check trigger and recovery behavior.
2. Apply these business rules to reads and actions. Units are fixed by metric. Do not use missing or stale data to judge normal thresholds; treat them as connection/data-quality notices. Suppress repeats with cooldown; a policy without one (the default policy) notifies once per open alert, and a recurrence after the alert resolved notifies again (IR600). Record severity changes as new notification reasons.
3. Save Policy version. On trigger, create an Alert and Notification preview. Keep notification read status separate from Alert acknowledgement.
4. Queries to update: `policies / alerts / notifications / admin summary / audit`。
5. Tabs: `tab=alerts` (default; alert list with status/severity/cause/unit filters and the `alertId` detail; the status tiles, the customer → property → unit scope, the severity and the selection are URL state, IR318) and `tab=policies` (policy list and the `policyId` editor). The detail shows cause and evidence using the BIZ-17 wording above, the target unit, and notification activity; reading a notification never changes the Alert.
   - As built (IR807): the severity filter also offers “Critical & warning” (`severity=attention`). The API takes one severity, so the page reads without one and leaves out the info rows. The Overview's Unresolved alerts tile counts critical and warning, so its View alerts link opens with this filter, and its count and the list's Open tile agree. Before, filter-cleaning reminders buried the four alerts.
6. Resolve (IR66, IR327): policy-free Alerts resolve only manually by an alert.resolve holder with a 1–1000 character reason and at least one evidence ID. The candidates come from `alerts.evidence`, read only when the Resolve dialog opens: the Alert's own `evidenceIds`, the unit's valid remeasurements observed after `detectedAt` — measured or recorded on site, never estimated, of the rule's metric when the Alert has a rule — and the recovery events of the unit's device linked to the Alert, newest first. `alerts.resolve` accepts only candidates, each once and at most 20; a policy Alert may be resolved by hand without evidence.
   - As built (IR327, Figma Admin 259:2): the dialog names the Alert, then "Resolution evidence · required" ("· optional" for a policy Alert) with one checkbox per candidate — the remeasurements and device recoveries first, the evidence attached at detection last ("none attached" when there is none) — the reason with its count of 1000 characters, and the note that a resolved Alert stays in history. Resolve alert checks the reason and the evidence before anything is sent. A refused evidence ID (`errors.evidence_unknown`) re-reads the candidates.
7. Policy editor order: basics (name, priority, timezone) → targets and metric → condition and recovery → severity → recipients/channels, cooldown, escalation → `notifications.preview` per recipient → demo test (synthetic reading and clock advance, simulator off) → save.
8. Scope entry (IR108): the Policies tab filters by `customerId` → `propertyId` → `unitId` (URL keys; as built the ordinary selects of the shared scope bar; `policies.list` filters, customer candidates from `customers.list`, unit candidates from `units.list`). The list is grouped with the HQ default first (“HQ default (all customers)”), then one group per customer (owner). A unitId filter (from unit edit) lists only the policies attached to that unit. A new policy first asks for the owner customer; the owner is fixed after creation. The editor’s “Owner & units” section shows the attached units read-only with a link to each unit edit — units are never assigned from this screen.
   - As built (IR345, Figma 38:5): “+ New policy” next to the tabs asks for the owner customer (active customers, none chosen unless the alerts are scoped to one), then opens the draft at `tab=policies&new=<customerId>`: display time zone, off, priority 50, temperature ≥ 30 °C for 60 s, in-app, no recipients. Save policy creates it (no id, no expected version) and opens it by `policyId`; the unit page's “+ New policy for <customer>” opens the same draft. The editor shows the version, who made it and an Enabled switch; recipients are added from `notifications.recipients` for one of the customer's units (HQ candidates need alert.read) and removed per row; the footer has Delete policy, the change state, Discard and Save policy, and Save checks the fields first. As built (IR346, Figma 268:2): the scope selects and URL keys of the Alerts tab, the default policy listed first in a property or unit scope, “+ New policy for <customer>” when scoped to one customer, Show disabled, and “Only if …” (days, From / To in the policy time zone). As built (IR347, Figma 268:2): the default policy's six rules with the selected rule's condition, window and severity saved for every unit (key, name, category and metric fixed), each customer's switch of that rule with an optional reason, and “Copy as a <customer> policy →” for the rules with an HQ metric (`new=<customerId>&from=<ruleKey>`). As built (IR348): the notification preview per recipient (`notifications.preview` with the policy's or rule's severity) and the demo test (`automations.simulate` with one synthetic reading on a unit of the saved policy; nothing is stored).
9. Default policy (`kind=default_alert`, policy-default): rule list (6 rules, IR120), the selected rule’s condition editor (HQ template; saving affects all units), and “On / off per customer — this rule” with a customer search-select; toggles call `policies.setDefaultRule` with a reason. “Copy as a <customer> policy →” opens an unsaved alert policy prefilled from the rule. The default policy cannot be deleted or detached.
10. Air-quality limits (FR-A12/DD-A12) are alert policies with metric co2 (ppm) or pm25 (µg/m³). Metric choices: temperature, humidity, CO₂, PM2.5, refrigerant pressure, vibration, power. “Only if …” sets activeWindow (weekdays and local hours in the policy timezone). Delete policy (`policies.delete`) detaches from all units after confirmation.
11. Alerts tab actions: Acknowledge, Resolve (step 6), Request maintenance (opens New job in SCR-A06 prefilled with unit and alert: `/admin/jobs?new=<unitId>&alertId=<id>`, the symptom taken from the alert, IR318), Open unit → (SCR-A02 unit edit).

**Boundary cases and failures**: Reject zero recipients, zero duration, and recovery thresholds inconsistent with comparison direction. Check just-before, exact-threshold, and duration boundaries.

**Verification**: Check the traceability entries under AT-A05 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A06 Details

**Source mapping**: SRC-06 BIZ-12 → FR-A06 → DD-A06. Source category: original company requirements SRC-06 + design additions. Design additions: request intake, delegation, and quality review. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A06 / Main display pattern: **UI-LIST / UI-DETAIL / UI-FORM**. Service boundary: `jobs.list, jobs.create, jobs.offer, jobs.assign, jobs.proposeSlot, jobs.withdrawProposal, jobs.resolvePartnerSlot, jobs.review, jobs.saveCost, jobs.hold, jobs.resumeHold, jobs.cancel, plans.save, plans.delete, plans.generateNext, jobs.get, reports.get, attachments.getContent, members.eligible, organizations.list, jobs.extendAccess, plans.list, plans.get, units.list, jobs.classifyFollowUp, jobs.events, customers.list, properties.list, members.list, units.get, installationRequests.list, installationRequests.decline`.

**Initial view and prerequisites**: job.write permission; target units and internal/contractor options are fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitId / type | Required | Target split unit; periodic/reactive/preventive | Request details |
| dueAt | datetime/optional | At least requestedEnd. HQ only; defaults to requestedEnd (IR38) | Deadline |
| deliveryMode | enum/required | internal/contractor | Delivery type |
| bookedSlot | Slot/required for assign/offer | An agreed slot only: one of the client's preferred times, an accepted proposal, or the plan occurrence (IR113 `errors.slot_not_agreed`); read-only (locked) in the booking modal | Visit time |
| proposal | slot + hold (HQ technician or contractor) + message 1–1000 + replyBy (≤7 days) | Only when no pending proposal; slot must not be a preferred time (IR113) | Propose another time |
| assigneeId / contractorOrgId | ID/conditionally required | Match delivery type | Contractor / assignee |
| recurrence | structure/optional for periodic work | monthly, interval 1–12 months, next date; each explicit action generates only the next occurrence and updates next date (D16) | Recurring plan |
| costLines | array/optional | kind=estimate/actual, amountMinor>=0, currency, description | Costs |
| reviewDecision / reason | Conditionally required | accept/return; hold and cancellation also require reasons. Cancellable states follow IR56 | Quality decision / exception reason |

**Steps**

1. Register maintenance type, unit, and deadline. Assign internally or offer to a contractor. Check schedule and progress, review quality, and record actual costs. A requested job whose preferred times are all over reads "preferred times have passed · propose a new time" in the warning tone in the list: none can be booked any more (IR456), and the client's list says the same (IR923).
2. Apply these business rules to reads and actions. HQ confirms internal assignees and schedules. Contractors accept before assigning their own staff. Recurring plans show the next generation date; allow only one job per plan occurrence.
3. Link Job, Assignment, Offer, cost lines, and review history to the same jobId. Judge work completion separately from Alert resolution.
4. Queries to update: `jobs / plans / offers / assignments / costs / notifications / audit`。
5. Tabs: `tab=jobs` (default), `tab=plans`, `tab=contractors` (DD-A21) and `tab=sla` (DD-A22). Both share the scope filter `customerId` → `propertyId` → `unitId` (URL keys; `jobs.list` / `plans.list` filters).
   - As built (DEC-107, IR794): a fifth tab, `tab=installations` (Installation requests), lists the customers' requests from `installationRequests.list` with their preferred times. “Make units and jobs” asks for one unit name (1–120 characters) per unit, the model (`capabilities.list`), the work description (10–2000) and the preferred times, then, for each name, saves a planned split unit (`units.save`) and creates its installation job linked to the request (`jobs.create` with `installationRequestId`); the first job makes the request approved, and the Core API makes no more jobs than the request's quantity. A refusal of one pair leaves the others. Decline needs a reason the owner sees (`installationRequests.decline`). A request that names existing aircons (`unitIds`, DEC-113, IR931) shows them by name and offers “Make jobs” instead: only the work description, then one installation job linked to the request on each named unit still without one (the loader reads the request's jobs with `jobs.get` only when some were made); no unit is saved, and the unit stays installed when the report is accepted.
6. Jobs tab: show per-status counts for the scoped result set (plus a derived **Time proposed** stage = pending SlotProposal, IR113), an Origin filter (Client request / Periodic plan), filters for type, delivery (internal/contractor via `organizationId`), assignee (`membershipId`) and `overdueOnly`, and sort (IR34). Each row shows job, unit, customer, type, status, and the IR89 overdue badge. The `jobId` detail shows a status stepper (internal delivery skips offered/accepted), requested window, due, scheduled slot, symptom, delivery (assignee or offer with access window and `jobs.extendAccess`), the submitted report with Return for rework / Accept (`jobs.review`, self-approval rejected), and cost lines with estimate/actual totals per currency. Hold and Cancel follow IR56; where cancellation is not allowed, disable it and show the reason.
7. Client request triage (IR113): a `requested` job shows the client's preferred times (round N) with availability per time (qualified HQ technicians, contractors, travel) and **Use this time** (enabled only when it fits) → the booking modal with the time locked for an internal technician (`jobs.assign`); **Offer to contractor** (`jobs.offer`) sends every time the client agreed, read-only, and the contractor settles one when it assigns a technician (IR636). If none fits: **Propose another time…** (`jobs.proposeSlot`: one option, capacity held, message, reply deadline) → “waiting for the client” card with Withdraw / Edit / Remind. A declined proposal shows the reason and the client's new preferred times. When the contractor proposes another time, the job detail shows the agreed vs proposed slot with **Send to client for approval** / **Keep the agreed time** (`jobs.resolvePartnerSlot`) / Offer to another contractor. The delivery card shows the technician's acknowledgement (awaiting / accepted / can't make it, with reason) and, for can't make it, Reassign… or Propose another time….
8. New job: step 1 `jobs.create` (unit, type, symptom, the customer's preferred times asked by phone — 1st as requested window plus up to 2 alternatives, due defaulting to requested end, contact window); step 2 either `jobs.assign` with candidates from `members.eligible` for the chosen slot, or `jobs.offer` to a contractor organization. “Save as requested” stops after step 1.
9. Plans tab: `plans.list` → `plans.get` for `planId`; edit recurrence (monthly, 1–12 months) and next due with `plans.save`; list generated occurrences with their jobs; “Generate job” calls `plans.generateNext` once for the next occurrence (a repeat for the same date returns CONFLICT).

**Jobs tab from the Core API (IR231)**: the scope (customer → property → unit from `customers.list`, `properties.list`, `units.list`) and the filters (type, origin, delivery — internal is the HQ organization, otherwise a contractor via `organizationId` — assignee via `membershipId`, overdue only, sort) live in the URL and go to `jobs.list` as its filters — type too, and without a stage tile every status but cancelled, so the total counts what the list shows (IR290); the ten stage tiles are one `jobs.list` total each within the scope (Time proposed = `proposalPending`), a tile filters the list. A requested-time period from the HQ overview (`from` / `to` in the URL, IR245) narrows the list and the tiles to jobs whose requested slot starts in it, the same rule as `admin.summary` jobCounts, and a chip names it and clears it. Rows name the unit and customer (the unit's organization), type, origin, status and what is next. The detail (`jobs.get`, `jobs.events`, `units.get`) shows the stepper, the four facts, the follow-up card, the client's preferred times with the HQ technicians free for each (`members.eligible`; past times disabled), the active contractor companies by name — the first three and how many more, since any of them confirms its capacity in the offer and contractor capacity per time is not computed (IR572) — and **Use this time** → the booking dialog with the time locked (internal technician from the eligible ones, or a contractor offer with the default offer and access windows and the terms version), **Propose another time…** (date and times, the held HQ technician or contractor, message, reply within 24 / 48 / 72 h but not after the time), the waiting card with Withdraw, the delivery card with the technician's acknowledgement and Reassign… for an internal job the technician cannot make, the contractor's time change with Send to client for approval (reply within 48 h) / Keep the agreed time, Hold… / Resume… / Cancel… with a reason (Cancel disabled with the IR56 reason), and the history. The report card (`reports.get`, photos through `attachments.getContent`, **Open report →** for the whole report) with Return for rework… / Accept report (`jobs.review`; a contractor's job only by escalation with a reason), the cost lines with totals per currency (`jobs.saveCost`), **+ New job** (step 1 `jobs.create`, step 2 the booking dialog on its preferred times) and **Extend access…** (`jobs.extendAccess`) follow IR232. The Plans tab (`plans.list` / `plans.get`, `plans.save`, `plans.generateNext`, occurrences with their job status) follows IR233, and a plan's job is booked at its occurrence. Contractors and SLA show illustrative data until they are connected.

**Boundary cases and failures**: Check re-offering after decline, overlapping confirmed schedules, overdue jobs, and returns after failed quality review. Summarize estimate and actual costs separately by currency, without conversion.

**Follow-up requests (FR-C17)**: A client “Report a problem” creates a requested job with followUpOfJobId and followUpClass=pending, highlighted in the Jobs tab; HQ classifies it within one business day as rework (free, linked to the original job) or a new request (`jobs.classifyFollowUp`, reason required). The list row shows “↩ Follow-up of <jobId>” with the classify-by time (from `followUpOfJobId`, `followUpClass` and `createdAt` of JobSummary, IR338); the detail (06-17) shows the client's report, the original job and its rating; Classify… opens a centered dialog (06-18) with Rework (free) / New request and a reason (1–1000). Classification is set once (second call CONFLICT, IR114); the job stays requested and is booked under IR113 (06-11). Tabs: Jobs, Plans, Contractors (DD-A21), SLA by customer (DD-A22).

**Linked photos (IR352)**: the report review of the Jobs tab and “Open report →” name, under each inspection row, the report photos linked to its finding (“📷 Linked photos: …”).

**Verification**: Check the traceability entries under AT-A06 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A07 Details

**Source mapping**: SRC-06 BIZ-21 → FR-A07 → DD-A07. Source category: original company requirements SRC-06 + design additions. Design additions: plan and contract editing. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A07 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `contracts.list, contracts.save, customers.list, units.list`.

**Initial view and prerequisites**: contract.write permission; customer and linked units are in the same tenant. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| customerId / unitIds | Required | Customer's active units | Contract targets |
| planType | enum/required | rto (Rent to Own)/general/energy/environment | Plan type |
| startAt / endAt | datetime/required | Start before end | Period |
| priceMinor / currency | integer and enum/required | >=0; demo defaults to MYR | Price |
| restrictionEligible | boolean/required | Default: false; true allowed only for rto | Restriction eligibility |
| rulesVersion | ID/required if restrictions eligible | Demo version, not approved production rules | Applied conditions |

**Steps**

1. Set plan, period, price, and units. Specify RTO restriction eligibility and rule version. Confirm, then save or revise the contract. While the contract is read-only (an active restriction or an unresolved recovery case), the form lists only its own units, under "Only this contract's units are shown (n)"; the customer's other units show once it can be edited (IR926).
2. Apply these business rules to reads and actions. General maintenance uses restrictionEligible=false. Even RTO is eligible only when explicitly specified. Contract revisions do not retroactively change issued invoices.
3. Keep contract versions. New invoices reference the new version; past invoices keep the original. Contract expiry does not mean a real device has stopped.
4. Queries to update: `contracts / customer payments / audit`。
5. List: scope filter `customerId` → `unitId` and plan-type chips (`kind`), all as URL keys and `contracts.list` filters. Each row shows contract ID, plan type, customer, unit count, price, period, and restriction eligibility with rules version (“Eligible · demo-v1”, “· restriction active” while one is, or “Not restriction eligible”). The scope names its contract count and each plan chip its count in the scope (IR322).
6. Editor (`contractId`) and New contract (no `id`): customer, unit checklist limited to that customer's active units (a unit already on another contract is labelled, not hidden), plan type, period, price and currency, restriction eligibility and rules version (enabled only for `rto`; disabled with the reason for other plans), and a “what saving does” summary (new version, issued invoices keep their version). When `activeRestrictionIds` is non-empty or `hasUnresolvedRecovery` is true, disable save and show the SR19 reason.
7. Language and dates (IR300): texts and plan types follow the display language. Contract periods are Kuala Lumpur business days. The list shows them in the user's language, the date inputs take Kuala Lumpur days, and a hint says so.

**Boundary cases and failures**: Reject other customers' units, reversed periods, negative prices, and restrictions for general maintenance. Do not block monitoring or maintenance for units without contracts.

**Verification**: Check the traceability entries under AT-A07 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A08 Details

**Checking Card Types and Payment Instructions (BIZ-22)**

HQ views the simulated payment method chosen by the client in DD-C11 through invoice display data from `invoices.list`. paymentMethod is one of the following.

- demo_credit_card
- demo_debit_card
- null (not selected or manual payment)

paymentStatus shows the latest simulated Payment state. With no action or a manual payment, method=null. Viewing instructions does not change existing Invoice.paymentMethod. Keep the selected type during processing and after failure. Manual confirmation alone must not invent or overwrite method; show paymentReference and confirmation reason.

Use `notifications.preview` to check the invoice, channel, and selected payment method. HQ performs these actions.

- Confirm an existing Payment: `payments.confirm`.
- Manually record payment for an invoice with no Payment: `payments.recordManual`.

Do not place card-selection forms or customer payment actions such as `payments.simulate` on HQ screens. Viewing instructions or previews alone does not set paid.

Verification: AT-A08-SRC. Reproduce processing, success, and failure for each payment method on the client side, then check matching method and state on the same HQ invoice. Check that no action means unselected, failure keeps the selected type, and instruction previews leave the invoice unpaid.

**Source mapping**: SRC-06 BIZ-21, BIZ-22 → FR-A08 → DD-A08. Source category: original company requirements SRC-06 + design additions. Design additions: invoices and simulated payment confirmation. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A08 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `invoices.list, invoices.create, payments.confirm, notifications.preview, inquiries.list, inquiries.answer, payments.recordManual, contracts.list, invoices.get, notifications.recipients, invoices.remind`.

**Initial view and prerequisites**: billing.write permission; contracts, invoices, and simulated payment targets can be matched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| contractId / period | Required | Billing period within contract period; not overlapping another invoice of the contract (CONFLICT `errors.invoice_period_exists`, IR469); the next period may start where the last ends | Invoice details |
| amountMinor / currency | Required | Positive integer; matches contract currency | Amount |
| dueAt | datetime/required | After now only. Create overdue invoices through demoSeed or demo.advanceClock (IR90) | Deadline |
| paymentReference | string/required on confirmation | 1–128 characters; unique within tenant | Payment reference |
| confirmedAmountMinor | integer/required on confirmation | Matches full invoice amount | Confirmed amount |
| reason | string/required for manual confirmation | 1–1000 characters | Confirmation basis |
| channel | enum/required for reminder | email/whatsapp/inApp. Record simulation only after an explicit action following preview; no external send | Contact channel |
| inquiryId / reply | ID and string/required for inquiry response | Within managed scope; reply 1–2000 characters | In-app customer response |

**Steps**

1. Create invoices from a contract version. Filter by deadline or state. Check simulated payment results or have an authorized person confirm payment. Preview reminders, explicitly confirm invoices.remind, and check the saved customer-visible notification.
2. Apply these business rules to reads and actions. Phase 1A supports full payment only. Repeated confirmation of the same invoiceId/paymentReference returns the same result. Reminders target unpaid overdue invoices. Also show exceptions and disputes.
3. Record Payment confirmed, Invoice paid, and audit history. Once all causeInvoiceIds of a related Restriction are paid, move scheduled to cancelled and requested/applied to release_requested. If any remain unpaid, do not release; show pending device responses and remaining count.
4. Queries to update: `invoices / payments / restrictions / notifications / audit`。
5. Tabs: `tab=invoices` (default), `tab=inquiries` and `tab=payouts` (contractor payouts, DD-A23). The Invoices tab has the scope filter `customerId` → `propertyId` → `contractId` (URL keys; `invoices.list` filters) and `overdueOnly=true` from the dashboard drill-down (step 7 of DD-A01, SR06) as a removable chip, status chips, and totals per currency for the scoped result set (outstanding, overdue, processing, paid in period) without conversion. The period is the billing months `from` / `to` (URL keys, YYYY-MM Kuala Lumpur months, `invoices.list` from / to on the period start, the first not after the last); without it the paid tile counts the whole scope (IR321).
6. Invoice detail (`invoiceId`): amount, contract and contract version, period, due, payment method and payment status as read-only values (“Not selected” when null). Enable `payments.confirm` only for an existing processing Payment and `payments.recordManual` only when the invoice has no Payment; otherwise disable with the reason. Reminder: choose recipient (`notifications.recipients`) and channel, show `notifications.preview`, then `invoices.remind` with a reason, only for overdue unpaid invoices. Show related restriction IDs from `InvoiceDetail.restrictionIds` as links to the Restrictions screen (`/admin/restrictions?restrictionId=`); restriction state and units are not read here. Show linked inquiries via `inquiries.list(invoiceId)`.
7. Record manual payment: confirmed amount must equal the full invoice amount and currency, payment reference 1–128 characters unique within the tenant, reason 1–1000 characters; summarise the effect (invoice paid, method stays null, related restrictions move per step 3, resubmitting the same reference returns the same result).
8. Create invoice: contract and contract version, period within the contract, amount in the contract currency, future due date (`invoices.create`). Inquiries tab: `inquiries.list` with state filter; the `inquiryId` detail shows the message and linked invoice/restriction IDs and sends a 1–2000 character reply with `inquiries.answer`; a reply never changes invoices or restrictions.
9. Language and dates (IR299): texts follow the display language. Billing periods, due dates, billing months and pay dates are Kuala Lumpur business days in the user's language. The screen names them when the display time zone is another one, and HQ types new invoice dates as Kuala Lumpur days. Inquiry times are in the display time zone. The reminder preview is the customer's message (`previewText`) in this screen's language.

**Boundary cases and failures**: Reject amount/currency mismatches, reusing a reference on another invoice, and rebilling paid invoices. Recheck and stop reminders attempted immediately after payment is confirmed.

**Verification**: Check the traceability entries under AT-A08 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A09 Details

**Source mapping**: SRC-06 BIZ-21 → FR-A09 → DD-A09. Source category: original company requirements SRC-06 + design additions. Design additions: advance notices, execution confirmation, and device acknowledgements. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A09 / Main display pattern: **UI-LIST / UI-DETAIL / UI-FORM**. Service boundary: `restrictions.schedule, restrictions.execute, restrictions.release, commands.get, restrictions.list, restrictions.get, restrictions.retry, restrictions.reconcile, contracts.list, invoices.list, units.list`.

**Initial view and prerequisites**: restriction.write permission, an eligible RTO contract, unpaid status, and confirmed target-unit capabilities. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| contractId / causeInvoiceIds / unitIds | Required | Fix all overdue unpaid invoices of the same contract as causes. At most one active restriction per unit | Targets |
| policy.kind | enum/required | temperature_limit/power_off | Restriction type |
| policy.minimumCoolingSetpoint | number/required for temperature limit | Within device min/max/step. Lower temperature settings are prohibited | Cooling limit |
| executeAfter | datetime/required | At least accepted now+24 hours. Repository sets noticeAt to now; display read-only (IR05) | Notice schedule |
| reason / rulesVersion | string and ID/required | 1–1000 characters; demo version. Show reason unchanged on the customer's restriction explanation screen (IR42) | Basis |
| expectedVersion | integer/required on execution | Current version | Conflict check |

**Steps**

1. Enter notice reason, targets, details, and executeAfter. Before saving, show form confirmation; after schedule succeeds, check assigned noticeAt and saved notice. At execution, recheck invoices, grace, and exceptions. Request application per unit. After payment, track release requests and acknowledgements.
2. Apply these business rules to reads and actions. Reaching a deadline on screen does not automatically stop real equipment. Phase 1A simulates only explicitly confirmed HQ actions. Application requires success evidence for every unit; release requires released/not_required evidence for every unit (D03). Power-off and temperature limits are separate policies.
3. Create Restriction and per-unit Commands. When all causeInvoiceIds have confirmed payment, move scheduled to cancelled or requested/applied to release_requested. If any remain unpaid, keep the current state.
4. Queries to update: `restrictions / commands / units / customer billing / notifications / audit`。
5. List: scope filter `contractId` / `invoiceId` and state (URL keys; `restrictions.list` filters) with per-state counts of the scoped result set. The cause invoice filter offers the invoices that restrictions cite as a cause (IR321). Each row shows ID, state, contract, customer, policy, unit count, and progress (applied/released units, pending offline units).
6. Detail (`restrictionId`): lifecycle stepper, policy, noticeAt, executeAfter, grace/exception, the customer-visible reason (IR42), cause invoices with paid state (`invoices.list`), and per-unit apply/release/observed state (`units.get`, `commands.get`), each unit with Details → to its unit screen for asset.read holders (IR321). Enable Execute only for scheduled restrictions at or after executeAfter with rules-version confirmation; Retry/Reconcile only for units that are pending, failed or waiting for reconciliation (SR26); explicit Request release only when payment, grace/exception or override allows it (IR35), otherwise disabled with the reason. Link to the SCR-A10 exception screen.
7. Schedule restriction: pick an eligible RTO contract (`contracts.list`); cause invoices are fixed to all its overdue unpaid invoices; units without the needed capability or with an active restriction are shown disabled with the reason; policy (temperature limit with a setpoint inside the unit range, or power off); executeAfter at least 24 hours ahead; customer-visible reason; show how many clients receive the notice and reject when none can view every target (IR05).
8. Language and time (IR301): texts and state codes follow the display language. Notice, execute-after, grace and exception, release-intent and observed times are instants in the display time zone. HQ types execute-after in that zone, and the dialog names it.

**Boundary cases and failures**: If all cause invoices are paid immediately before execution, set cancelled and create no apply requests. Grace, exceptions, missing notice, and unsupported devices also prevent application. If some units are offline, do not set the whole restriction applied; show per-unit pending states. Failed release stays release_requested; late apply acknowledgements must not return it to applied.

**Verification**: Check the traceability entries under AT-A09 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A10 Details

**Source mapping**: SRC-06 BIZ-21 → FR-A10 → DD-A10. Source category: design additions supporting company goals. Design additions: grace periods, exceptions, and audit steps. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A10 / Main display pattern: **UI-DETAIL / UI-FORM / UI-TIMELINE**. Service boundary: `restrictions.defer, restrictions.exempt, restrictions.cancel, restrictions.override, audit.list, restrictions.get, restrictions.retry, restrictions.reconcile, restrictions.list`.

**Initial view and prerequisites**: Grace/exception actions require restriction.write; manual release requires restriction.override. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| restrictionId | ID/required | Within managed scope | Target |
| action | enum/required | defer/exempt/cancel/override_release. Map defer→`restrictions.defer` (until required), exempt→`restrictions.exempt` (until required), cancel→`restrictions.cancel`, override_release→`restrictions.override` (restriction.override required). Every action requires reason | Exception action |
| until | ISO datetime/required for grace or exception | Future date/time | Expiry |
| reason | string/required | 1–1000 characters (IR87) | Exception basis |
| expectedVersion | integer/required | Refetched version | Conflict check |

**Steps**

1. Query current state and device application status. Choose grace, exception, cancellation, or manual release. Confirm reason, expiry, and impact, save, and track per-unit results.
2. Apply these business rules to reads and actions. Cancellation follows IR96: scheduled→cancelled; requested/applied→release_requested with releaseIntent.source=cancel; release_requested is idempotent; released/cancelled returns CONFLICT. Grace/exception expiry does not reapply automatically; conditions must be checked again.
3. Record before/after grace and exception details, expiry, release reason, and actor. Manual release does not clear unpaid Invoice balances.
4. Queries to update: `restrictions / commands / audit / notifications`。
5. Screen: breadcrumb back to SCR-A09, a summary (policy, units, cause invoices, grace/exception, the viewer's restriction permissions), four action cards (grace/defer, exception/exempt, cancel, override release) that each state the resulting transition for the current state before save (IR96/IR35), the form for the chosen action (future `until` for defer/exempt, reason 1–1000), an impact summary (release still needs per-unit evidence; the invoice stays unpaid), and an `audit.list` timeline shown only with audit.read. Override is shown only to restriction.override holders; override-only users see the release projection (IR03).
6. Language and time (IR301): texts follow the display language. The defer/exempt `until` is typed in the display time zone, and the form names it. The audit timeline, the active period and the release intent are shown in that zone.

**Boundary cases and failures**: Reject HQ users without override permission, empty reasons, and past grace dates. Cancellation from requested must not assume application is impossible.

**Verification**: Check the traceability entries under AT-A10 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A11 Details

**Source mapping**: SRC-06 BIZ-14, BIZ-16, BIZ-17 → FR-A11 → DD-A11. Source category: original company requirements SRC-06 + design additions. Design additions: condition settings and simulation. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A11 / Main display pattern: **UI-FORM**. Service boundary: `policies.save, automations.simulate, automations.fire, policies.list, policies.get, units.list`.

**Initial view and prerequisites**: automation.policy.write permission; target units and control capabilities are fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| name / unitIds | Required | 1–120 trimmed characters; within scope, nonempty, no duplicates | Policy name / units |
| condition.type | enum/required | occupancy/tariff/peak/solar/battery | Condition type |
| condition (Condition type) | discriminated union/required | Tariff thresholds, time ranges, outputs, etc., with units | Evaluation values |
| action | UnitAction/required | Within capabilities and restrictions | Action |
| timezone / enabled / priority | Required | IANA name / boolean / integer 0–100 (higher wins). New UI: Preferences.timezone / false / 50 | IR07 shared inputs |

**Steps**

1. Select occupancy, tariff, peak, solar, or battery conditions. Set action and priority. Preview conflicts, then evaluate combined events.
2. Apply these business rules to reads and actions. Priority is capabilities/active restrictions → HQ policies → customer rules. Within a level, higher priority wins; ties use ascending ID order. Skip execution for unavailable or expired data and show the reason.
3. Save policy version. `automations.simulate` returns only selected/suppressed rules and reasons; it creates no Command. Trigger through `automations.fire` with DemoWriteOptions for duplicate prevention. It passes through shared Command policy and returns commandIds (DDC-08§6).
4. Queries to update: `policies / automations / simulation results / audit`。
5. Screen: scope filter `customerId` → `propertyId` → `unitId` (URL keys; `policies.list` with kind=automation), list grouped by the customer of the target units (policies spanning customers under “Across customers”), and the `policyId` editor loaded from `policies.get` (AT-A11-R01). The editor has basics (name, priority, timezone, enabled), target units, a When sentence for the chosen condition type, a Then sentence for the UnitAction with the capability range of the targets, and an explanation of the tier order.
6. Simulate: enter synthetic facts per unit (value, unit, observedAt, quality) — the policy's own kind for each target unit, and “+ Add fact” adds a fact of another kind (occupancy, tariff, peak, solar, battery) for a target unit, so other policies and customer rules can match — and call `automations.simulate` (Run simulation); show one row per unit with the selected rule or the suppression reason (`DecisionReason`, e.g. missing_data). The editor groups Basics, shows whether the form has unsaved changes with Discard, and the list can hide disabled policies (Show disabled; the open one stays listed) (IR323). Fire (demo) calls `automations.fire` with a one-time key and reports the created command IDs.
7. Language (IR303): texts, condition and action sentences, decisions and reasons follow the display language. Metric codes, units and IDs stay as they are.

**Boundary cases and failures**: Check HQ priority over customer rules, deterministic results for ties, and no automatic execution when solar data is unavailable.

**Verification**: Check the traceability entries under AT-A11 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A12 Details

**Air Quality Display and Processing, Including Allergens (BIZ-18)**

Add allergenObservation to air-quality display data returned by `telemetry.series`. availability is one of the following.

- available
- not_measured
- unsupported

Show substance, value, unit, observedAt, and sourceLabel only when data is available. available requires evidence and time; a numeric value also requires a unit. Treat incomplete information as unknown. Do not derive allergen amounts from PM2.5. Show CO₂ in ppm and electricity-related emissions separately in kgCO₂e.

Verification: AT-A12-SRC. Switch among not-measured, unsupported, and synthetic-observation fixtures. Unmeasured data must not show 0 or “Safe.” A number without a unit must show unknown.

**Source mapping**: SRC-06 BIZ-18, BIZ-19 → FR-A12 → DD-A12. Source category: original company requirements SRC-06 + Figma-confirmed screen specification (Admin 05-7, 2026-10-01): the separate Air quality policies page is merged into Alert policies (SCR-A05).

Scope: FR-A12 / Main display pattern: **UI-FORM / UI-ANALYSIS**. Service boundary: `policies.save, policies.list, automations.simulate, notifications.recipients, units.list`.

**Initial view and prerequisites**: alert.policy.read/write; the Policies tab of SCR-A05 with an air-quality policy selected (e.g. `policyId=policy-co2-a`). Display in this order: validate route/conditions → check session scope → fetch the required Queries.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| metric | enum/required | co2 (ppm) or pm25 (µg/m³); unit fixed | Air-quality metric |
| threshold / recoveryThreshold | number/required | Recovery on the correct side of the threshold | Trigger/recovery |
| durationSeconds | integer/required | 1–86400 | Duration |
| activeWindow | object/optional | e.g. Mon–Fri 08:00–19:00 | Only if … |
| severity / channels / cooldownMinutes / escalateAfterMinutes / recipientMembershipIds | as DD-A05 | SR28 | Notification settings |

**Steps**

1. Same editor as DD-A05 (IR108). The default policy carries the HQ ventilation rules (CO₂ ≥ 1000 ppm, PM2.5 ≥ 35 µg/m³); customer policies add their own limits.
2. Current readings: as built the editor shows no readings panel; the latest valid co2/pm25/humidity of a unit are on the unit's pages (unmeasured values are “not measured”, never 0 or safe; IR98, IR99).
3. Test with demo data (`automations.simulate` with one synthetic valid reading, IR348) shows the duration rule (no alert before the full duration) and the notifications; no control decision or Command is produced. Notification text advises ventilating and logging it in the client Air quality screen (FR-C07).
4. Queries to update: `policies / alerts / notifications / audit`.

**Boundary cases and failures**: Do not mix ppm and µg/m³ thresholds. Do not use unmeasured data to judge normality or recovery. The old route `/admin/settings/air-quality` shows Page unavailable.

**Verification**: Check the traceability entries under AT-A12 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A13 Details

**Source mapping**: SRC-06 BIZ-23, BIZ-25 → FR-A13 → DD-A13. Source category: original company requirements SRC-06 + design additions. Design additions: baseline versions and calculation conditions. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A13 / Main display pattern: **UI-ANALYSIS / UI-FORM**. Service boundary: `energy.summary, baselines.list, baselines.save, baselines.delete, units.list`.

**Initial view and prerequisites**: energy.write permission, period data within managed scope, and the ability to enter baseline-model evidence. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitIds / period | Required | Same comparison set; maximum 366 days | Targets |
| method | enum/required | demo_fixed/demo_period_comparison | Baseline method |
| baselineKWh | number/required for demo_fixed | >=0; label fictional. Do not enter for demo_period_comparison (SR29) | Baseline |
| boundaryId | enum/required | ac_input_electricity/whole_building_electricity (IR11) | Calculation boundary ID |
| boundary | string/required | 1–500 characters (IR11) | Boundary description |
| assumptions | string/required | 1–2000 characters | Assumptions |
| source | string/required | Demo source. Repository assigns version; do not enter it | Evidence |

**Steps**

1. Set baseline targets, period, and method. Check comparison conditions. Show differences from actual results, with detailed quality and evidence. Under the totals, "Highest use in this period" ranks the scope's ACs by measured energy (one `energy.summary` per AC, the top 5, with the share of what was measured and the data coverage), each opening its unit under its customer; shown with two ACs or more (IR918). The Emissions tile's sub-line names its figure: "vs baseline: {saving} · demo factor" with a baseline, else "demo factor · no baseline to compare" (IR919).
2. Apply these business rules to reads and actions. Keep baseline with unit set, boundary, period conditions, and model version. Do not label results adjusted when weather or other adjustment models do not exist. Do not clamp negative reductions (increases) to 0.
3. Saving a baseline creates a new version. Do not later change baseline versions referenced by existing MRV reports.
4. Queries to update: `baselines / energy / audit`。
5. Tabs: `tab=analysis` (default) and `tab=baselines`. Analysis: choose customer (URL `customerId`), units from `units.list`, period, and baseline; show `energy.summary` actual, baseline, difference in kWh and %, cost, and emissions with the IR68 wording, the “not adjusted” label, calculation conditions (boundary, baseline snapshot, factor snapshot, tariff version, coverage) and quality warnings. When unit sets or boundaries differ, show the warning and no difference.
6. Baselines: scope filter `customerId` → `propertyId` → `unitId` and period (URL keys; `baselines.list` filters; the period filter is `[from, to)` on a baseline's period start, labelled “Period starts from (Kuala Lumpur)” / “Period starts before”), the list (“Baselines · all customers” or the customer, the scope's count, each row's version with its quality — v1 · modeled for demo_fixed, measured for demo_period_comparison, SR29), and the selected `baselineId`; editing saves a new version with `baselines.save` (Save as version N, Discard). baselineKWh is entered only for demo_fixed. Explain that existing MRV reports keep the version they reference and that nothing is labelled adjusted without an adjustment model (IR323).
7. Language and time (IR296): texts follow the display language. The analysis and baseline periods are Kuala Lumpur business time in every display time zone; they are typed in it, and the labels and the conditions name it.

**Boundary cases and failures**: Check zero baseline, missing actual data, different unit sets, and different boundaries. Example: baseline 100, actual 80 shows “Reduction 20.0 kWh / Reduction 20.0%.” Baseline 100, actual 120 has DTO values -20kWh/-20% and shows “Increase 20.0 kWh” / “Increase 20.0%” (IR68).

**Verification**: Check the traceability entries under AT-A13 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A14 Details

**Scope 2 Report Preview Display and Processing (BIZ-25)**

Add the following items to report-screen data.

- reportCategory (Scope 2 electricity demo summary label), organizationId, period, siteIds (target sites).
- gridRegion, factorValue, factorUnit, factorYear, factorVersion.
- boundaryDescription, coverageRatio.

These are display labels, not new DTO fields. Follow IR88's mapping for each source.

If factor, region, or boundary is missing, show “Calculation incomplete”; do not fill with 0. Show energy savings separately from electricity-related emissions. Keep “Demo — unverified” visible on the screen and saved-version previews.

Verification: AT-A14-SRC. With the same consumption, changing factor version changes the converted result and version. Missing factors show “Calculation incomplete.” Exclude sites outside the period or scope.

**Source mapping**: SRC-06 BIZ-25 → FR-A14 → DD-A14. Source category: original company requirements SRC-06 + design additions. Design additions: report fields, evidence, and previews. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A14 / Main display pattern: **UI-ANALYSIS / UI-FORM / UI-DETAIL**. Service boundary: `mrv.preview, mrv.saveDraft, mrv.deleteDraft, mrv.recordReview, factors.list, factors.save, factors.delete, mrv.list, mrv.get, baselines.list, organizations.list, units.list, mrv.versions, attachments.list`.

**Initial view and prerequisites**: mrv.write permission; period, units, baseline version, factor version, and boundary are selected. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitIds / from / to | Required | Within managed scope; start before end | Targets |
| baselineId / factorId / boundary | Required | Versioned, immutable references | Calculation conditions |
| factor.region / year / kgCO2ePerKWh / source | Required | Integer year; factor >=0; source explicitly marked demo | Factor |
| reviewComment | string/required on review | 1–1000 characters (IR87) | Demo review comment |
| reportVersion | integer/required on update | Current version | Conflict check |

**Steps**

1. Set calculation conditions. Preview measurements, quality, and results. Check evidence, save a draft, then display demo review history and report preview.
2. Apply these business rules to reads and actions. Factor region, year, and source are required (unit fixed to kgCO₂e/kWh, IR102). Review history is demo_reviewed, distinct from external certification. Input-version changes create new report versions and preserve old results.
3. Save factor/baseline snapshot references, calculation results, quality, and reviewHistory in MRVReport. Viewing a preview alone creates no finalized record.
4. Queries to update: `mrv / review history / audit`。
5. Tabs: `tab=reports` (default) and `tab=factors`. Reports: filters `organizationId`, `unitId`, period and status (URL keys; `mrv.list` filters). The `reportId` detail shows a version selector (`mrv.versions`, `reportVersion`; old versions read-only), results (electricity kWh, Scope 2 kgCO₂e, energy vs baseline and emissions vs baseline as separate figures using IR68 wording), the stored condition snapshots (organization, sites/units, period, boundary, baseline and factor with region/year/value/source/version), evidence, and demo review history with the review action for the latest version only.
6. New report: conditions from `organizations.list` → `units.list`, `baselines.list`, `factors.list`, boundary; `mrv.preview` shows a “Not saved” preview with “Demo — unverified”; missing factor/region/boundary or zero coverage shows “Calculation incomplete” without zero-filling; “Save draft” calls `mrv.saveDraft` with the selected evidence.
   - As built (IR349, Figma 324:2): “Evidence to attach” lists the chosen attachments as chips; “+ Add evidence” offers `attachments.list` for the draft's units and period (ready attachments of accepted work reports uploaded in it, at most 20 chosen). The report detail names its evidence the same way.
7. Factors: `factors.list` and a form (region, year, kgCO₂e/kWh with the fixed unit, source stating demo) saved with `factors.save` as a new version; existing reports keep the factor version they reference.
   - As built (IR350, Figma 324:321): a changed factor shows “Editing → v<n+1>” and “Unsaved changes”; Discard restores it, and “Save as v<n+1>” is disabled while nothing changed.
8. Language and time (IR297): texts follow the display language. Report periods are Kuala Lumpur business time in every display time zone. They are typed in it, and the labels and the condition snapshot name it. The list's period filter is `[from, to)` on a report's period start, labelled “Period starts from (Kuala Lumpur)” / “Period starts before”. Demo review times are in the display time zone.

**Boundary cases and failures**: Check missing factors, coverage 0, and duplicate review of one report version. Unverified values must not appear certified.

**Verification**: Check the traceability entries under AT-A14 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A15 Details

**Display and Processing for Future Carbon-Market Integration (BIZ-26)**

Add marketConcept to display results from `offsets.preview`. Require these fields.

- stage=future_concept (future concept stage).
- providerLabel=Not selected.
- verificationStatus=unverified.
- ledgerStatus=not_connected.

Show energy savings, estimated emission reductions, and simulated purchase/retirement records separately. Provide no market prices, real token balances, or trade-execution buttons. Explain that future partners and verification conditions are undecided. The UI only shows asynchronous Repository results, allowing a future data adapter to be added later.

Verification: AT-A15-SRC. Without selecting an offset, no request is created. Opening the market-concept screen generates no balance, certificate, or trade result, and shows a state distinct from simulated retirement.

**Source mapping**: SRC-06 BIZ-24, BIZ-26 → FR-A15 → DD-A15. Source category: original company requirements SRC-06 + design additions. Design additions: simulated retirement and market-concept previews. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A15 / Main display pattern: **UI-LIST / UI-FORM / UI-DETAIL**. Service boundary: `offsets.preview, offsets.simulate, offsets.list, customers.list, units.list`.

**Initial view and prerequisites**: offset.write permission; the screen states that transactions are simulated. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| customerId / purpose | Required | Within managed scope; 1–1000 characters | Applicant / purpose |
| amountKg | number/required | >0 and <=100000; at most 3 decimal places | Requested quantity |
| quoteId / version | Required after quote | Valid demo quote | Confirmation target |
| provider / scheme | Read-only | unselected/demo | Unselected label |
| demoConfirmed | boolean/required | Default: false | Confirm no real transaction |
| demoCertificateRef | Read-only | DEMO- prefix; show only after retirement | Simulated certificate |

**Steps**

1. Set quantity and purpose. Get a simulated quote, submit a simulated request, confirm demo purchase, retire in the demo, and preview proof information.
2. Apply these business rules to reads and actions. Purchase request, purchase confirmation, and retirement are separate events. Phase 1A supports only retiring a record's full quantity at once. Do not add calculated company emission reductions to purchased balances.
3. Keep quoted → demo_requested → demo_purchased → demo_retired in history. Prefix proof references with DEMO- and do not output them as real certificates.
4. Queries to update: `offsets / offset events / audit`。
5. Tabs (IR115, Figma Admin 13-1…13-5): `tab=records` (default; offset records with the `recordId` detail, quote → request, proof, failed → retry) and `tab=market` (read-only carbon-market concept; no orders, no prices). The records are filtered by `customerId`, `status` and `created` (the last 7, 30 or 90 days, or all; 30 by default) — URL keys and `offsets.list` filters (`from` on createdAt) — and a `recordId` the list does not hold says so; the retirement button reads “Retire whole amount (demo)”, as 1A retires a record only as a whole (IR324).
6. Language and time (IR298): texts follow the display language. States, audit events and the market concept are worded, and unknown codes stay as codes. Attempt, event and quote expiry times are in the display time zone. A quote's period is Kuala Lumpur business time, and HQ types it in that time.

**Boundary cases and failures**: Reject retirement before purchase, duplicate retirement, quantity 0, expired quotes, and other-tenant record actions. On failure, keep failed and the previous stage.

**Verification**: Check the traceability entries under AT-A15 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-A16 Details

**Source mapping**: SRC-06 BIZ-20 → FR-A16 → DD-A16. Source category: original company requirements SRC-06 + design additions. Design additions: audit filters and correlation IDs. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-A16 / Main display pattern: **UI-TIMELINE / UI-DETAIL**. Service boundary: `audit.list, devices.events`.

**Initial view and prerequisites**: audit.read permission; audit projections stay within the managed tenant and contain no confidential data. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| from / to | ISO datetime/required | Maximum 366 days | Search period |
| actorId / targetId / correlationId | ID/optional | Within managed scope | Filters |
| result | enum/optional | success/denied/failed/pending (accepted and awaiting result; append final result with the same correlationId, IR90) | Result |
| cursor / limit | string and integer | Default: 25; maximum: 100 | Paging |
| before / after / reason | Read-only | Confidential parts masked | Before/after values and reason |

**Steps**

1. Search by period, actor, target, result, and correlation ID. Open history details and compare related Command, Job, and Restriction states.
2. Apply these business rules to reads and actions. Show success, denied, failed, and pending separately. Mask secrets and contacts in before/after. Only Repository business events append records. This screen cannot add, edit, or delete them. A browser-only demo does not guarantee tamper-proof records.
3. This screen is read-only. Keep search conditions in the URL, without confidential text.
4. Queries to update: `none (audit read-only)`.
5. Tabs (IR115, Figma Admin 14-1…14-5, IR320): `tab=log` (default; the URL keeps `from`, `to`, `actorId`, `targetKind`, `targetId`, `correlationId`, `result`, `limit` and the open entry `entryId`) and `tab=devices` (`deviceId` and `eventId`; `devices.events` runs only for the picked device over the same period, with no fallback device; notes are added from Devices & models with device.write, not here).
6. Language and time (IR304): texts, results and recorded roles follow the display language. Entry and device-event times are in the display time zone, and the period filter takes that zone's days and names it.
7. Actors (IR305): entries show the actor's current display name (`AuditView.actorName`), and the detail also shows the actor ID. A system actor has no name and shows its ID. The role stays as recorded at the time.
8. Related records and trace (IR320): the entries with the open entry's correlation ID (a day either side, oldest first) give its correlation trace and its related restriction, command, job and unit, the entry's own target first. The links open `/admin/restrictions?restrictionId=`, `/admin/jobs?jobId=` and `/admin/units?unitId=`, and each screen checks its own permission; `commands.get` runs only when Load command is clicked. A restriction the entry changed shows the state and exception end that the entry recorded. Filter by actor / ID / target keep the open entry open; an `entryId` outside the results says so.

9. As built (IR599, IR603): the log records the changes that succeed, with the result success, in the operation's own transaction. It also records each write refused for permission (FORBIDDEN) or scope (NOT_FOUND), with the result denied, in a transaction of its own: the actor, the operation, the target it asked for, and the refusal as the reason. At most one denied entry per actor and operation is kept a minute. A refused read and an input error (VALIDATION) leave no entry. Pending and failed results belong to device commands (IR604): a person's command request (`commands.create`, from the app) is recorded pending. The system later appends its result under the same correlation ID: success when the device acknowledged it, failed with DEVICE_REJECTED or TIMEOUT. An empty list under Pending or Failed says so. A name that several actors share carries the start of each one's ID in the Actor filter.

**Boundary cases and failures**: Search correlation IDs within the authorized set. Other-tenant and nonexistent correlation IDs return the same successful empty result. Reject delete-equivalent calls and reversed periods. Role switching must not change historical actors to different people.

**Verification**: Check the traceability entries under AT-A16 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

## HQ Paths for Shared Operations (FR-X04/X06)

Show CommandPanel at /admin/units?unitId=:id; users with control.execute use commands.create/get. Require a 1–1000-character reason. Acknowledgement/resolution at /admin/alerts?alertId=:id requires alert.resolve; registration, binding, connection checks, calibration, and FW updates at /admin/devices?deviceId=:id require device.write. Share inputs and states with DD-C03/DD-T11 and deterministic contracts D01/D05. Without permission, allow target viewing only and show why actions are disabled.

DD-A08: On invoice selection, fetch invoices.get and select paymentId/version for confirmation from InvoiceDetail.paymentRefs. payments.confirm uses the Payment version; recordManual uses the Invoice version. Do not invent IDs when no Payment exists.

Convert condition forms to the Condition type's discriminated union. occupancy is {type,occupied}, location is {type,event}, pattern is {type,localTime}, weather is {type,metric:"temperature",operator,value}, tariff is {type,operator,value,unit:"MYR_per_kWh"}, peak is {type,active}, and solar/battery is {type,operator,value,unit:"kW"}. An HQ automation policy takes PolicyCondition (occupancy, tariff, peak, solar, battery); location, pattern and weather are customer automation conditions (ClientCondition, IR314). Do not send an extra params wrapper. Use weather_temperature for weather Fact.metric; do not confuse it with the room-temperature Fact temperature.

### DD-A17 Details

**Source mapping**: SRC-06 BIZ-04 → FR-A17 → DD-A17. Source category: Figma-confirmed screen specification (Admin 02-15, 2026-10-01); accounts created when added, user request 2026-10-24 (DEC-79, IR461).

Scope: FR-A17 / Main display pattern: **UI-LIST**. Service boundary: `clientUsers.list, clientUsers.save, clientUsers.remove, clientUsers.resendInvite, members.revokeSessions`.

**Initial view and prerequisites**: asset.read; customer selected; tab `users`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| displayName | string/required when adding | 1–120; the person's name | Identity |
| email | string/required | Valid address, unique per customer and one person per address (`errors.email_taken`; a person this tenant removed is taken back, IR462); fixed once added (IR422, IR461) | Sign-in |
| clientRole | enum/required | owner/member; default member | Role |
| status | enum | invited (= not signed in yet)/active/disabled | Account state |
| reason | string/required for remove | 1–1000 characters | Audit |

**Steps**

1. Table: user (name, email), role, status (“Not signed in yet” until the first sign-in), last sign-in, notification channels, ⋯ menu.
2. “+ Add user” (centered modal: name, e-mail, role) → `clientUsers.save` without id creates the person, the client membership and the row `invited`, and the sign-in service e-mails the link to set the password (IR461). Menu: change role / disable (`clientUsers.save` with id; disabling turns the sign-in account off), resend set-up e-mail (`clientUsers.resendInvite`; at most every 5 minutes per user, IR423), reset password (`auth.previewPasswordReset`, generic message), sign out everywhere (`members.revokeSessions` with the user's membership, the modal of Admin 03-8, IR384; not offered before the first sign-in), remove (`clientUsers.remove`; the sign-in account is turned off).
3. Queries to update: `client users / audit`.

**Boundary cases and failures**: Last active owner → CONFLICT; duplicate email → VALIDATION; an address someone with access holds → VALIDATION `errors.email_taken` (a person removed here is added again instead, IR462); a changed e-mail → VALIDATION `error.immutable` (IR422). No permission editor for client users.

**Verification**: Check the traceability entries under AT-A17 (N/E/B).

**Customer app (IR114, IR417, IR461)**: Client owners list, add, change roles, disable and remove their customer's users from `/customer/users` (DD-C19); password resets and sign out everywhere remain on this tab.

### DD-A18 Details

**Source mapping**: SRC-06 BIZ-07 → FR-A18 → DD-A18. Source category: Figma-confirmed screen specification (Admin 02-17/02-18, 2026-10-01).

Scope: FR-A18 / Main display pattern: **UI-FORM**. Service boundary: `units.importPreview, units.importCommit, units.importUndo, customers.list`.

**Initial view and prerequisites**: asset.write; “Import CSV” on the customer list opens a two-step centered modal.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| customerId | ID/required | Active customer (as built an ordinary select of the active customers, the first one chosen) | Owner of created rows |
| file | CSV/required | UTF-8, ≤ 1000 rows | Source |
| mapping | Record/required | property, unit_name, model_code required; floor, room, serial, installed_on, warranty_end optional | Column mapping |

**Steps**

1. Step 1: customer, file (row/column count shown), template download, column mapping → Validate (`units.importPreview`, writes nothing).
2. Step 2: counts ready/warning/error and a row table (row, location/unit, model · serial, result message); Download error report; ← Back; “Import n valid rows” (`units.importCommit`).
3. After import show the result with “Undo import” and “Undo possible until …” (24 h; `units.importUndo`, “Undo reason”).
4. Queries to update: `properties / spaces / units / audit`.

**Boundary cases and failures**: Expired or changed preview → CONFLICT (validate again). Undo after telemetry or jobs on a created unit → CONFLICT. Row results: `error` for a missing property or unit name, an unknown model code, an invalid date or a future installed_on, a serial already bound to another unit, or a unit name already used in the same location; a serial that is not a registered device, is bound to a unit, has an unresolved tamper or appears twice in the file; `warning` when the row creates a property (kind office, no address yet), floor or room that does not exist yet (an existing location of any kind with that name under the parent is reused); otherwise `ready`. Dates are Kuala Lumpur calendar dates. Commit binds the device of a row's serial to the created unit, and undo ends those bindings (IR209). The preview is kept for 30 minutes (`expiresAt`) in a preview store and writes no business data; commit requires the same customer and an unexpired preview, imports ready and warning rows in one transaction, and records one audit entry. Undo archives every created unit, space and property of the import.

**Verification**: Check the traceability entries under AT-A18 (N/E/B).

### DD-A19 Details

**Source mapping**: SRC-06 BIZ-12, BIZ-21 → FR-A19 → DD-A19. Source category: Figma-confirmed screen specification (Admin 02-19, 2026-10-01).

Scope: FR-A19 / Main display pattern: **UI-LIST**. Service boundary: `units.coverage, jobs.recordWarrantyClaim, contracts.list`.

**Initial view and prerequisites**: asset.read or contract.read; tab `warranty`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| customerId / coverage / expiringWithinDays | filters | All / All / 90 | Scope |
| partLabel / amountMinor / currency / reason | required for a claim | amount > 0 | Warranty claim |

**Steps**

1. KPI tiles (under warranty, ends ≤ 90 days, out of warranty with no contract, maintenance contract) and the unit table sorted by coverage end.
2. Actions: Renewal offer → SCR-A07 New contract prefilled with customer and unit; Open contract → SCR-A07; Export CSV (client-side, demo). As built (IR368), the exports (this one, the import error report and the SLA customers table) keep a cell that a spreadsheet would run as a formula (starting with =, +, -, @, a tab or a carriage return, other than a plain number) as text, with a leading apostrophe.
3. “Warranty on jobs” lists claimable jobs — completed while the unit's warranty ran (warrantyEndsAt not before completedAt), with replaced parts in the accepted work report and no filed claim yet (IR209); the claim form is prefilled with those parts and the job's actual cost lines; Mark claim filed → `jobs.recordWarrantyClaim`.

**Boundary cases and failures**: Claim outside warranty → VALIDATION.

**Reminders (BR-A19, IR340)**: the equipment scheduler notifies each HQ member with asset.read 90 and 30 days before a unit's warranty ends while no active contract covers it. Only the latest reminder reached is sent, once per warranty end; a changed warranty end gets its own. Archived units and covered units get none. The notification reads “Warranty ending — <unit>”, “Warranty ends <date> · no maintenance contract”, and opens this tab.

**Verification**: Check the traceability entries under AT-A19 (N/E/B).

### DD-A20 Details

**Source mapping**: SRC-06 BIZ-06, BIZ-20 → FR-A20 → DD-A20. Source category: Figma-confirmed screen specification (Admin 04-9/04-10, 2026-10-01).

Scope: FR-A20 / Main display pattern: **UI-LIST / UI-DETAIL**. Service boundary: `firmwareCampaigns.list, firmwareCampaigns.get, firmwareCampaigns.schedule, firmwareCampaigns.control, firmwareCampaigns.delete, devices.list`.

**Initial view and prerequisites**: device.read; tab `firmware`; URL `campaignId`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| modelId / targetVersion | required | Signed version from Capability.firmwareCandidates | Target |
| deviceIds | ID[]/required | Devices of the model (excluding open tamper) | Scope |
| waves | array/required | Ascending percents ending at 100 (default 5 devices → 20 % → 100 %) | Rollout |
| window | local times/required | e.g. 01:00–05:00 device local time | Install window |
| autoPauseFailurePercent / startAt | required | 1–50 % / ≥ 24 h ahead; startAt is typed in the user’s display time zone and sent as an instant (NFR-08, IR295) | Safety |

**Steps**

1. List of campaigns with state badges; detail with version/checksum, window, auto-pause, created by, wave progress bars, result counts, and a failure/skip table with Retry.
2. Pause / resume / abort (reason) / retry_device → `firmwareCampaigns.control`; Delete (reason, a campaign that has ended only) → `firmwareCampaigns.delete` (IR653); + New campaign (centered modal) → `firmwareCampaigns.schedule`.
3. Customer notices are created 24 h before start (templateKey device_operation preview).
4. **As built (IR339): the equipment scheduler runs the campaign.**
   - **Notice.** 24 h before startAt, each client member of each affected unit's customer gets one in-app device_operation notification about the unit, once: "Firmware update from <day>, <window> local time. The AC may restart for about 2 minutes."
   - **Start.** At startAt a scheduled campaign is running.
   - **Waves.** Inside the window (Kuala Lumpur time; a window may run over midnight) the pending devices of a wave install once every earlier wave reached 95 % success. Each device gets one queued firmware operation of the campaign (IR67).
   - **Skips.** A device is skipped with its reason when it is offline, tampered, unbound, on another model, or busy (D05, or an unfinished operation of its own). A device already on the target version succeeds.
   - **Results.** The operation's result becomes the device's: a reported failure or no answer within 60 s fails it, and it keeps its old version.
   - **Auto-pause.** A new failure that takes its wave above autoPauseFailurePercent pauses the campaign with the reason.
   - **Resume and completion.** Resume clears that reason, and the campaign pauses again only on a further failure. Once every wave passed and nothing is pending or installing, the campaign is completed.
   - **Screen.** Above the waves are the facts of Figma 04-9: model / version with the signed digest (“sha256 9f3c…a1”), the window in device local time, the auto-pause share, the start, and when and by whom the campaign was scheduled (IR343, IR344). Each wave shows Done / Running / Paused / Aborted / Waiting. Each device row names the device with its unit and shows its reason in words and the time of its result.

**Boundary cases and failures**: Devices busy with a test run, firmware job, or tamper are skipped with the reason; failed devices keep the old version. Control transitions: pause from scheduled or running; resume from paused back to running (or to scheduled while now < startAt); abort (reason 1–1000) from scheduled, running or paused; aborted and completed are terminal; retry_device only for a failed or skipped device while the campaign is running or paused; any other combination is CONFLICT. Schedule rejects unknown devices, devices of another model, devices with open tamper and devices already on the target version (VALIDATION); devices are assigned to waves by cumulative percent in input order; the checksum is the signed artifact digest (`sha256:…`).

**Verification**: Check the traceability entries under AT-A20 (N/E/B).

### DD-A21 Details

**Source mapping**: SRC-06 BIZ-12 → FR-A21 → DD-A21. Source category: Figma-confirmed screen specification (Admin 06-9, 2026-10-01).

Scope: FR-A21 / Main display pattern: **UI-LIST / UI-DETAIL**. Service boundary: `contractors.list, contractors.save, contractors.delete, contractors.setOfferStatus, rateCards.list, rateCards.save, rateCards.delete, certificates.list, certificates.getContent, certificates.verify, organizations.save, organizations.delete` (a new contractor company, IR465).

**Initial view and prerequisites**: job.read; tab `contractors`; URL `contractorId`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| company name | string / required for a new company | 1–120; unique among the contractor companies (case-insensitive) | Organization (IR465) |
| registrationNo / serviceAreas / contactEmail / insuranceValidUntil | required except insurance | At least one service area | Company profile |
| rate card lines | array/required | workType, amount (MYR), effectiveFrom in the future | Pricing |
| reason | string/required for suspension | 1–1000 | Audit |

**Steps**

1. KPI tiles (offer acceptance, arrival in window, report accepted first time, customer rating with count, rework rate; 90 days) for the selected contractor.
2. Contractor list (status, region, technician count); detail cards: registration, service areas, delegation period, contact, insurance; technicians & certificates with “Verify uploads (n)”: the uploaded document opens first (`certificates.getContent`, IR436), then `certificates.verify` approves or rejects it; rate card table with version and Edit rate card (`rateCards.save`); Suspend offers (`contractors.setOfferStatus`).
3. + Add contractor (IR465): a contractor company without a profile, or **New company…** with its name — `organizations.save` (kind contractor, active) creates the company, then `contractors.save` its profile, and the register opens it. The first contractor of an empty register is added the same way. When the profile is refused after the company was created, the dialog stays open on that company, so saving again adds only the profile; on Cancel the company is listed without a profile.
4. Queries to update: `contractors / rate cards / certificates / members / organizations`.

**Boundary cases and failures**: Offers to a suspended contractor are rejected by `jobs.offer` (CONFLICT); the Jobs tab does not propose it. A second contractor company with the same name → CONFLICT `error.duplicateName`, nothing created (IR465). Contractor organizations without a profile are listed and get a profile from the register; KPI tiles name their measure (targets are per plan in the SLA tab). As built: IR235.

**Verification**: Check the traceability entries under AT-A21 (N/E/B).

### DD-A22 Details

**Source mapping**: SRC-06 BIZ-12 → FR-A22 → DD-A22. Source category: Figma-confirmed screen specification (Admin 06-10, 2026-10-01).

Scope: FR-A22 / Main display pattern: **UI-ANALYSIS**. Service boundary: `sla.scorecard, sla.saveTargets`.

**Initial view and prerequisites**: job.read; tab `sla`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| period / contractorOrgId | filters | Last 90 days / all | Scope |
| responseHours / arrivalInWindowPercent / firstTimeFixPercent | required on edit | 1–168 / 0–100 / 0–100 per plan type | Targets |

**Steps**

1. KPI tiles with targets; Customers table (jobs, response, arrival, first-time fix, rating, overdue, status); Recent breaches with Open job → (SCR-A06 job detail); Export CSV (client-side).
2. Edit SLA targets → `sla.saveTargets` (effective for jobs created afterwards).

**Boundary cases and failures**: Metrics without data show “—”, never 0 %. The scorecard returns the targets in effect and scheduled per plan type and each customer’s plan type, so the tiles show targets and the edit dialog its current values (IR236). A breach carries its response minutes (`tookMinutes`, `limitMinutes`), so the tab words it in the user’s language; a job cancelled before its response was due counts neither as within the target nor as a miss (IR291).

**Verification**: Check the traceability entries under AT-A22 (N/E/B).

### DD-A23 Details

**Source mapping**: SRC-06 BIZ-12, BIZ-21 → FR-A23 → DD-A23. Source category: Figma-confirmed screen specification (Admin 08-8, 2026-10-01).

Scope: FR-A23 / Main display pattern: **UI-LIST / UI-DETAIL**. Service boundary: `payouts.list, payouts.get, payouts.generate, payouts.transition, payouts.resolveQuery`.

**Initial view and prerequisites**: billing.read; tab `payouts`; URL `statementId`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| period / contractorOrgId / status | filters | All periods (the current month has not ended, so it can neither be generated nor paid; IR322) | Scope (URL keys) |
| reply / adjustmentMinor | required/optional | 1–2000; signed minor units | Answer a question |

**Steps**

1. Statements table (contractor, statement, queries, MYR, status with its date — “Approved · pays …”, “Paid …”); detail with gross, deductions, net, who approved, lines, and questions. A `statementId` the filtered list does not hold says so (IR322).
2. Reply / Add adjustment → `payouts.resolveQuery`; Approve / Mark paid (unlocks on the pay date) → `payouts.transition`; Generate drafts → `payouts.generate` for a month that has ended in Kuala Lumpur (the dialog offers the last one and refuses a running month before any call; generating again rebuilds that month's drafts, approved and paid statements stay). All need billing.payment.
3. Queries to update: `payouts / audit`.

**Boundary cases and failures**: Mark paid before the pay date or on a draft → CONFLICT.

**Monthly drafts (BR-A23, IR341)**: the billing scheduler generates the drafts of the month that ended on the 1st (Kuala Lumpur), once per month, as Generate drafts does. Generate drafts regenerates them later; approved and paid statements are never touched.

**Verification**: Check the traceability entries under AT-A23 (N/E/B).

0.9.0 correction contracts: Read the [Strict Review Correction Contracts](strict-review-contracts.md) and [Per-Operation Version Contract](write-version-catalog.csv) together.

2026-09-16 approved updates: A07 disables saving contracts with active restrictions and shows the reason; Repository rechecks SR19. On failed, A15 calls offsets.simulate(event=retry,recordId,attemptId,demoConfirmed=true) with a new key and current version, then refetches the latest attempt.

0.10.0: A09 uses SR26 recoveryCases for inconsistent-observation recovery. A13 input is BaselineInput: enter baselineKWh only for demo_fixed; Repository computes values and quality for demo_period_comparison. Show quality and assumed-baseline labels together (SR29). A14 filters candidates through units.list(filters.organizationId).

A07 may save only when Contract.activeRestrictionIds is empty and hasUnresolvedRecovery=false. Resolving an A09 recovery case does not release a successor restriction. Device demo events use bindingId fetched from Device (SR24/SR26).

Additional contracts: every IR in the [Re-review Correction Contracts](review-resolution-contracts.md) applies, the newest included. They take priority over older text on the same topic; follow IR72 for conflict precedence.

A13/A14 distinguish IR11 boundaryId (fixed options) from boundary (description). MRV supports on-screen previews of saved versions; file export is outside scope (IR15).

0.15.0: DD-A06 acceptance follows IR29/IR31. Repository stores completion time and rejects self-approval by any contributor.

Apply IR34 to job-list and jobs.list sorting. As built the HQ job list offers three sorts, each in one direction: `status` (earliest stage first, the default when the URL has no sort), `dueAt` (soonest first) and `severity` (most severe first). Changing the selection discards cursor, keeps filters, and fetches page one of a new snapshot.
