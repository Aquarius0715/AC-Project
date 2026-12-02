---
document_id: DD-T
version: 0.47.0
status: draft
owner: design-agent
consumers: [implementation-agent, test-agent, review-agent]
scope: frontend-demo-1A
---

# Technician Detailed Design

This design defines features, screen fields, states, and exceptions based on the original company document and its linked requirements. It defines the processing and acceptance criteria for each FR (functional requirement). Reference mock screens guide the shared UI appearance.

**Implementation baseline for 0.22.0**: Read all chapters of the [Deterministic Contracts](deterministic-contracts.md) and strict-review-contracts.md, the authorization columns of the operation catalog, and the screen catalog together. Do not guess values, permissions, asynchronous behavior, or recovery during implementation. These are demo design proposals, not approval for production business use.

## Inputs and Responsibilities

The primary source is the [Original Company Requirements (SRC-06)](../00-prepare/sources/company-requirements-original.txt). Screens, inputs, states, and acceptance criteria follow the requirements reorganized from this source. Inputs are the [Role Requirements](../01-requirements/technician.md) and [Common Requirements](../01-requirements/common.md). Required reading is the [Common Detailed Design](common.md) and [UIUX Specification](../03-uiux/UIUXSpecification.md). The following describes frontend fields, displays, and mock behavior. Registration, assignment, payment receipt, restrictions, and audit on the screen are state changes in shared mock memory. This does not request server implementation or database design. As built (IR257) the apps run against the Core API (`DATA_SOURCE=api`): these changes are writes of the Core API, stored in its database with their events and audit ([backend architecture](backend-architecture.md), [database design](database-design.md)); the shared mock memory is the Phase 1A demo mode only.

Treat route parameters as untrusted input and always validate them. Service names in the table are logical operations in the shared Repository. Rows with the same route describe different functions on one screen. Every row supports loading, empty, error, forbidden, and not-found displays. Show retry only for recoverable errors. For forbidden and not-found, follow IR57 and do not show retry.

## Screen and Process Design

| Design ID / requirement | Route / main component | Read and action contracts | Input, processing, validation | Errors and prohibited actions |
|---|---|---|---|---|
| DD-T01 / FR-T01 | `/technician` / `OverviewView` | `jobs.list`, `alerts.list`, `summaries.get`, `units.list` | Filter by period and severity. Check assignments and deadlines in the service | Exclude jobs assigned to others from results and summaries |
| DD-T02 / FR-T02 | `/technician/units/:id` / `TechUnitView` | `units.get`, `devices.list`, `alerts.list`, `jobs.list`, `jobs.get` | View unit ID and supported features. Clearly identify items outside maintenance scope | Distinguish unregistered units from disconnected units |
| DD-T03 / FR-T03 | `/technician/units/:id` / `TechUnitView` | `telemetry.series`, `devices.events` | Select metric and period (1h / 24h / 7d, IR283). API mode reads the period when the page loads; Phase 1A uses only predefined events | Do not show old values as live: an offline unit's values say “last known · observed …” and the page says nothing on it is real-time (IR283) |
| DD-T04 / FR-T04 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.get`, `jobs.saveDraft`, `jobs.submit`, `reports.get`, `units.get` | Select normal/needs attention/not inspected/not applicable for each component. Record findings and measurement evidence. Do not default to normal | Require reasons for not applicable or not inspected. Do not replace actual measurements with demo diagnosis results |
| DD-T05 / FR-T05 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.get`, `jobs.saveDraft`, `jobs.submit`, `reports.get`, `units.get` | Outdoor units use the shared schema with a separate component group | Do not claim detection of tiny leaks without a selected sensor |
| DD-T06 / FR-T06 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.get`, `jobs.saveDraft`, `jobs.submit`, `reports.get`, `units.get` | Record each measurement's value, unit, observation time, and inspector. Operating procedures and installation instructions are outside this design | Do not save an unmeasured value as 0 or normal |
| DD-T07 / FR-T07 | `/technician/units/:id/alerts` / `AlertEvidenceView` | `alerts.list`, `alerts.acknowledge`, `alerts.resolve`, `alerts.evidence`, `units.get`, `jobs.get` | Acknowledgement only marks the alert as acknowledged. Resolution requires remeasurement or a reason recorded by an authorized person | Do not infer theft from connection loss alone. Treat removal detection as a separate event |
| DD-T08 / FR-T08 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.get`, `jobs.submit`, `reports.get`, `jobs.resumeRework`, `units.get`, `jobs.acknowledgeAssignment` | Check active assignment and start conditions. Submission enters quality-review waiting state | Reject submission after assignment expiry or cancellation. Keep the draft if sending fails |
| DD-T09 / FR-T09 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.get`, `jobs.saveDraft`, `jobs.submit`, `reports.get`, `attachments.add`, `attachments.getContent`, `units.get` | Report body: 10–4000 characters. Photos: JPEG/PNG, at most 5MiB each, at most 10 (provisional). Part quantities must be greater than 0 | Drafts may be incomplete. Validate the schema on submission. Reselect images after processing failure, while keeping text |
| DD-T10 / FR-T10 | `/technician/units/:id/control` / `ControlView` | `commands.create`, `diagnosticRuns.create`, `units.get`, `jobs.get`, `diagnosticRuns.list`, `commands.list` | Check `control.diagnose` permission, unit capabilities, reason, and test-run duration (1–15 minutes, provisional) | Do not use test runs to bypass contract restrictions. Do not automatically resend after expiry |
| DD-T11 / FR-T11 | `/technician/devices` / `TechDevicesView` | `devices.list`, `devices.register`, `devices.bind`, `devices.check`, `devices.calibrate`, `devices.updateFirmware`, `devices.get`, `units.list`, `units.get`, `jobs.list`, `devices.calibrations`, `devices.operations` | Serial numbers must be unique. Set unitId and sensor types. Enter unit, reference value, and date/time for calibration. Choose supported firmware versions | Do not start updates offline. Do not show the new version as applied after update failure |
| DD-T12 / FR-T12 | `/technician/devices/:id` / `TechDevicesView` | `devices.get`, `devices.events`, `alerts.get`, `alerts.acknowledge`, `devices.addResponseNote`, `devices.list`, `units.list`, `units.get`, `jobs.list` | Show eventType and detection evidence. Use a dedicated simulated event for removal | Restored communication does not automatically clear removal alerts |
| DD-T13 / FR-T13 | `/technician` (Scan QR), `/technician/jobs/:id` (Check in) / `QrScan`, `WorkspaceView` | `units.resolveQr`, `jobs.checkIn`, `jobs.get`, `units.get`, `units.list`, `jobs.list` | Assigned units only; device fix ≤ 200 m from the property pin (server-measured, IR825), QR match, inside the window; manual reason 1–1000 | Unassigned label → Page unavailable; outside window rejected as jobs.start |
| DD-T14 / FR-T14 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.saveDraft`, `jobs.pauseWork`, `parts.list` | Parts qty > 0, receipt for bought-locally; refrigerant kg ≥ 0 | Read-only after submit |
| DD-T15 / FR-T15 | `/technician/jobs/:id` / `WorkspaceView`, `SignModal` | `reports.signOff`, `reports.get` | Signature or absence reason with site photo; bound to report version | Editing the draft clears the sign-off |
| DD-T16 / FR-T16 | `/technician/jobs/:id` / `WorkspaceView` | `jobs.get`, `jobs.saveDraft`, `jobs.submit` | Every checklist item has a result or a reason; model equals the unit's model; serial; name plate, indoor and outdoor photos; sign-off | VALIDATION names the field; a returned report keeps the unit planned |

## Shared Implementation Steps

1. Check the session and permission scope. Validate IDs and URL filters against schemas.
2. Read in the route's Server Component through the DAL (API mode) or from the demo fixtures (Phase 1A); pure mappers in `shared/lib` turn the results into screen models.
3. Forms use controlled inputs with a pure validator per form in `shared/lib`; the validators also check unit capabilities and periods, and the Core API checks again. As built no form uses React Hook Form yet; the move named in DEC-75 has not been made.
4. Immediately before a mutation, check the target version, permissions, and current state. For major actions, also confirm the target and reason.
5. Write through the route's Server Action with the row version and an Idempotency-Key; the Core API records the event and audit with a correlation ID, and the route renders again with the latest state (`refresh()`). The Phase 1A demo changes the tab's shared demo store instead.
6. Keep a waiting indicator visible while awaiting a response. Show success, denial, and failure separately. Keep form inputs when submission fails.

## Handoff to Testing

For each DD-T number, verify the matching AT-T acceptance criteria, the error cases above, and unauthorized calls. The [Verification Plan](../04-agentic-sdlc/verification.md) is the source of truth for test data and cross-role scenarios. If example limits such as character counts change, update schemas, documents, and boundary tests together.

## Detailed Feature Specifications (0.6.0)

Keep form values in the form component and validate them with its pure validator (DEC-03). Read-only screens do not require form validation. Follow input/output contracts DDC-03 and DDC-09 for audit, notifications, and shared errors. Display read-only values from a single Query source. The [Implementation Contracts](implementation-contracts.md) define shared types, paging, time, and error handling; the following adds individual conditions. Use the tokens and patterns in [UIUX](../03-uiux/UIUXSpecification.md) UX-04 and UX-08 for appearance.

### DD-T01 Details

**Source mapping**: SRC-06 BIZ-04, BIZ-08 → FR-T01 → DD-T01. Source category: original company requirements SRC-06 + design additions. Design addition: view scope based on assignment period. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T01 / Main display pattern: **UI-OVERVIEW**. Service boundary: `jobs.list, alerts.list, summaries.get, units.list`.

**Initial view and prerequisites**: Internal technicians can view their assigned scope. External technicians can fetch jobs assigned individually within their company and their work periods. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| tab | enum/optional | `today` (default: today's timeline in Kuala Lumpur time) / `all` (every assigned job, Sidebar › Assigned jobs) | Schedule |
| sort | enum/optional | `severity` (default, most severe first) / `dueAt` (soonest first) / `status` (earliest stage first), IR34 | Priority and progress |
| summary | Read-only | Assigned unit count, not started, overdue; three on one row at every width, and on a phone the line under each number is for screen readers only (IR888) | Assigned-scope summary |

**Steps**

1. Open today's assigned jobs or all of them (`tab`). Sort by alert severity, deadline, or progress (`sort`); as built there is no period, status or severity filter. Open unit details or the work screen.
2. Apply these business conditions to reads and actions. “Not addressed” means jobs assigned to the user that have not started, not all requested jobs. Internal users viewing multiple jobs must still stay within their tenant and assigned scope.
3. This screen is read-only. For zero scheduled jobs, show an empty state and a way to view past history.
4. Queries to update: `jobs / assignments / alerts`.
5. Tabs (IR115, Figma Technician 01-1/01-2): `tab=today` (default; jobs scheduled today) and `tab=all` (all assigned jobs, opened from Sidebar › Assigned jobs).

**Overview (`/technician`, Figma 01-1…01-5, IR229)**: Tiles from `summaries.get` (kind technician): assigned units (the units of the current rows), not started (accepted and assigned jobs, with their IDs), overdue. One banner per new assignment to accept (several are listed in one banner, each opening the job). Tabs Today (slots touching today in Kuala Lumpur) and All assigned (every current assignment; Sidebar › Assigned jobs opens it and is shown as active), sorted by severity, deadline or progress (IR34). Rows: job · unit with the origin badge; the request's own words in quotes, up to two lines (`symptom` of the jobs.list summary; none for a periodic plan's job, whose fixed text only repeats the type, IR907); the job type, the window (time today, date and time on another day, both dates across days), a linked alert and what can be done now — not accepted yet, opens at a time (read-only until then, IR49), check in, in progress, the window ending within 15 minutes (“window ends in n min”, IR89), work window ended (ask the contractor or HQ, IR89), on hold, returned for rework, submitted (read-only), completed; the status badge. Below: today's timeline 08:00–18:00 with the slots (each bar named by its unit, as the row is, IR908) and the now line, the slots of today; the open alerts on the assigned units (`alerts.list`, worst first, each to the unit's alerts with its job); the reports by state (draft, returned, submitted). Unit names come from `units.list`. Past assignments (history projection) are not listed. Empty: “No assigned jobs today” with a link to all assigned jobs.

**Boundary cases and failures**: Hide live unit information when an external technician's assignment expires. Before work starts, show assigned jobs as read-only within the viewing window; actions before the work window return FORBIDDEN (IR49). Directly entering another technician's job ID must not allow work to start.

**Verification**: Check the traceability entries under AT-T01 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T02 Details

**Source mapping**: SRC-06 BIZ-06, BIZ-07, BIZ-10 → FR-T02 → DD-T02. Source category: original company requirements SRC-06 + design additions. Design addition: unit register fields and viewing steps. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T02 / Main display pattern: **UI-DETAIL**. Service boundary: `units.get, devices.list, alerts.list, jobs.list, jobs.get`.

**Initial view and prerequisites**: An assignment relationship grants read access to the unit. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitId | ID/required | Within assignment | Unit |
| manufacturer / model / installedAt | Read-only | Show null for unregistered values | Register |
| components / serviceScope | Read-only | components=all components in each serviceScope group (indoor 8, outdoor 5, electrical 5, IR100) | Inspection scope |
| capabilityVersion | Read-only | Basis for available actions | Capability version |

**Steps**

1. Open the unit register from the job. Check installation location, model, configuration, installation date, and maintenance scope. Continue to diagnosis or work.
   - Beside the register (IR283): the components of each group in the service scope; the technician's own jobs on the unit (`jobs.list`, a lookup: current visits, then ended ones with their completion day) and the job diagnostic control opens for; the open alerts with their evidence and acknowledgement (`alerts.list`); the latest temperature, power and connection with their times.
   - Before an external technician's work window, `units.get` answers `errors.assignment_not_started`; the screen reads the URL job (`jobs.get`) for its start time (IR76).
2. Show model capabilities with their capability version. Show unregistered or unknown fields as “Not registered”; do not fill them with common model values.
3. This screen is read-only. Technicians do not change manufacturer register data, customer memberships, or billing data.
4. No Queries are updated (read-only).

**Boundary cases and failures**: Do not fill an absent installation date with today's date. Return no information when an external technician requests an unassigned unit.

**Verification**: Check the traceability entries under AT-T02 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T03 Details

**Source mapping**: SRC-06 BIZ-08, BIZ-11 → FR-T03 → DD-T03. Source category: original company requirements SRC-06 + design additions. Design addition: choosing data series and displaying data quality. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T03 / Main display pattern: **UI-DETAIL** and **UI-ANALYSIS**. Service boundary: `telemetry.series, devices.events`.

**Initial view and prerequisites**: The user may view the target unit's telemetry. Connection information can be shown even without sensors. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitId / metric | Required | Within assignment; supported sensor | Target series |
| period / from / to | enum and ISO datetime/required | 1h/24h/7d; default: 24h. 1h/24h are rolling windows, 7d uses Kuala Lumpur calendar days (IR213). As built the screen offers no custom range; `telemetry.series` itself takes a custom from/to of at most 35 days (IR121 item 2) | Period |
| observedAt / receivedAt | Read-only | UTC | Freshness |
| staleAfterSeconds | Read-only | From sensor policy; demo: 120 seconds | Stale check |
| eventId / version | Read-only | Duplicate and ordering control | Update basis |

**Steps**

1. Select metric and period. Check sensor, power, operation, and connection values and their times. Demo update events change values. Make stopped updates clear when communication is lost.
   - As built (IR283, IR606): the metric and the period are URL keys (`metric` opens Monitoring, `period` 1h / 24h / 7d). An hour shows its readings; a day and a week read the whole period as 5- and 60-minute averages of the valid readings (`telemetry.series` with `bucketMinutes`, IR605), so the charts cover their period. Up to three other metrics show their latest value and the period's slots. The events of the period are the unit's alert raises, acknowledgements and resolutions and its device's connection, power and tamper events (`devices.list` → `devices.events` with from / to).
2. Keep observation time (measured on site) separate from receipt time (received by the server). Mark data stale after staleAfterSeconds. Do not overwrite current values with older events. Keep series units fixed and leave gaps where data is missing.
3. Keep latest values and time-series charts consistent using the same eventId and version. As built the page subscribes to nothing: it shows the values as of its render, with their times and read-time quality from the Core API, and a reload reads them again.
4. Queries to update: `telemetry / unit summary`.

**Boundary cases and failures**: Reordered or duplicate events must not roll values back. While offline, the last received value may remain with its timestamp, but must not be shown as live.

**Verification**: Check the traceability entries under AT-T03 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T04 Details

**Source mapping**: SRC-06 BIZ-10 → FR-T04 → DD-T04. Source category: original company requirements SRC-06 + design additions. Design addition: inspection forms and reasons for skipped inspections. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T04 / Main display pattern: **UI-FORM**. Service boundary: `jobs.get, jobs.saveDraft, jobs.submit, reports.get, units.get`.

**Initial view and prerequisites**: The user has an active assigned job in `in_progress`. Maintenance scope and target components have already been fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| componentGroup | enum/required | Fixed: indoor | Group |
| componentKey | enum/required | Component keys above | Target |
| result | enum/null | Default: null; normal/attention/not_inspected/not_applicable | Inspection result |
| reason | string/conditionally required | 1–1000 characters for attention and similar results | Evidence / reason for no inspection |
| measurements | Measurement array/optional | value+unit+observedAt+origin=inspection | On-site measurements |
| attachmentIds | ID array/optional | Only images from the same job | Evidence |

**Steps**

1. Select an inspection result for each target component. Link findings, measurements, and photos as needed. Enter a reason for not inspected or not applicable. Save as a draft or report.
2. The target group is `indoor`. Components are `filter / evaporator_coil / blower_motor / blower_fan / drain_pipe / drain_pan / outlet / louver`. The initial result is `null` (not entered). To submit without inspection, explicitly choose `not_inspected` and enter a reason. If the unit has no such component, choose `not_applicable` and record a reason.
3. Link inspection results to the report version, author, and observation time. Keep sensor estimates as separate evidence. Do not overwrite original sensor data with on-site inspection results.
4. Queries to update: `report draft / inspection items`.
5. Tabs (IR115, Figma Technician 02-2/02-3/02-29): the checklist group — indoor (default), outdoor, electrical (DD-T05/DD-T06 use the same layout), and Installation for an installation job (DD-T16). As built the group is not a URL key: the workspace keeps the last group opened for each job while the app is open, and opens on the first group of the unit's service scope otherwise. The side view switch Readings / Parts & refrigerant / Time on site (DD-T14) is local state, not a URL key; photos attach to components and readings, and the work report (submit, customer sign-off DD-T15) is the footer panel, not a tab.
   - As built (IR352, Figma 423:204): each component shows its own readings and the report photos linked to its finding (`evidenceIds`). A finding that needs attention, or already has evidence, offers “+ Add reading” and “+ Link photo”; the latter lists the report's ready photos not yet linked to it. Each linked photo has an unlink button.

**Boundary cases and failures**: Reject missing entries, measurements without units, not-inspected results without reasons, and photos from other jobs. Never default to normal and treat uninspected work as complete. After the viewing window ends — completion releases the assignment (IR234), or a reassignment / cancellation revokes it — `/technician/jobs/:id` shows the history snapshot (status, completion, whether the report was accepted, when the assignment ended) instead of not found.

**Verification**: Check the traceability entries under AT-T04 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T05 Details

**Source mapping**: SRC-06 BIZ-10 → FR-T05 → DD-T05. Source category: original company requirements SRC-06 + design additions. Design addition: inspection forms and reasons for skipped inspections. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T05 / Main display pattern: **UI-FORM**. Service boundary: `jobs.get, jobs.saveDraft, jobs.submit, reports.get, units.get`.

**Initial view and prerequisites**: The user has an active assigned job in `in_progress`. Maintenance scope and target components have already been fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| componentGroup | enum/required | Fixed: outdoor | Group |
| componentKey | enum/required | Component keys above | Target |
| result | enum/null | Default: null; normal/attention/not_inspected/not_applicable | Inspection result |
| reason | string/conditionally required | 1–1000 characters for attention and similar results | Evidence / reason for no inspection |
| measurements | Measurement array/optional | value+unit+observedAt+origin=inspection | On-site measurements |
| attachmentIds | ID array/optional | Only images from the same job | Evidence |

**Steps**

1. Select an inspection result for each target component. Link findings, measurements, and photos as needed. Enter a reason for not inspected or not applicable. Save as a draft or report.
2. The target group is `outdoor`. Components are `condenser_coil / compressor / fan / blade / refrigerant_pipe`. The initial result is `null` (not entered). To submit without inspection, explicitly choose `not_inspected` and enter a reason. If the unit has no such component, choose `not_applicable` and record a reason.
3. Link inspection results to the report version, author, and observation time. Keep sensor estimates as separate evidence. Do not overwrite original sensor data with on-site inspection results.
4. Queries to update: `report draft / inspection items`.

**Boundary cases and failures**: Reject missing entries, measurements without units, not-inspected results without reasons, and photos from other jobs. Never default to normal and treat uninspected work as complete.

**Verification**: Check the traceability entries under AT-T05 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T06 Details

**Source mapping**: SRC-06 BIZ-10 → FR-T06 → DD-T06. Source category: original company requirements SRC-06 + design additions. Design addition: inspection forms and reasons for skipped inspections. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T06 / Main display pattern: **UI-FORM**. Service boundary: `jobs.get, jobs.saveDraft, jobs.submit, reports.get, units.get`.

**Initial view and prerequisites**: The user has an active assigned job in `in_progress`. Maintenance scope and target components have already been fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| componentGroup | enum/required | Fixed: electrical | Group |
| componentKey | enum/required | Component keys above | Target |
| result | enum/null | Default: null; normal/attention/not_inspected/not_applicable | Inspection result |
| reason | string/conditionally required | 1–1000 characters for attention and similar results | Evidence / reason for no inspection |
| measurements | Measurement array/optional | value+unit+observedAt+origin=inspection | On-site measurements |
| attachmentIds | ID array/optional | Only images from the same job | Evidence |

**Steps**

1. Select an inspection result for each target component. Link findings, measurements, and photos as needed. Enter a reason for not inspected or not applicable. Save as a draft or report.
2. The target group is `electrical`. Components are `thermostat / sensor / capacitor / contactor / wiring`. The initial result is `null` (not entered). To submit without inspection, explicitly choose `not_inspected` and enter a reason. If the unit has no such component, choose `not_applicable` and record a reason.
3. Link inspection results to the report version, author, and observation time. Keep sensor estimates as separate evidence. Do not overwrite original sensor data with on-site inspection results.
4. Queries to update: `report draft / inspection items`.

**Boundary cases and failures**: Reject missing entries, measurements without units, not-inspected results without reasons, and photos from other jobs. Never default to normal and treat uninspected work as complete.

**Verification**: Check the traceability entries under AT-T06 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T07 Details

**Load Alerts Caused by Open Windows or Poor Insulation (BIZ-17)**

Add `causeCode` (`window_open` / `insulation_loss` / `unknown`), `evidenceKind` (`demo_observation` / `inferred` / `inspection`), `evidenceText` (evidence description), and `observedAt` (observation time) to the `Alert` returned by `alerts.list`. `causeCode` and `evidenceKind` are required. If evidence is unavailable, use `unknown`; do not hard-code claims such as “doubled.” Label inferred results “Suspected” and inspection results “Inspection record.” From notification details, users can open the unit with the same unitId or the maintenance request screen.

Verification: AT-T07-SRC uses three fixtures: suspected open window, inspection record of poor insulation, and no evidence. Each has different wording, evidence, and time. Marking a notification read alone does not resolve the alert.

As built (IR877): the banner of an unresolved alert adds "What to do on site: …". The step goes by the suspected cause, then the type, with a fault last: check the windows and doors (window_open), look for gaps (insulation_loss), clean the filter (maintenance), check the ventilation and the sensor (quality), check the cover and the restriction device (tamper, restriction_bypass), nothing on site (reconciliation_required), and otherwise find the cause and record it in the work report. An inspection record needs nothing. The resolution note says how the alert resolves for this technician: by a remeasurement, below with a reason when they hold alert.resolve, or by asking a user with “Resolve alerts”.

**Source mapping**: SRC-06 BIZ-08, BIZ-11, BIZ-17 → FR-T07 → DD-T07. Source category: original company requirements SRC-06 + design additions. Design addition: possible causes, evidence, and resolution steps. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T07 / Main display pattern: **UI-DETAIL**. Service boundary: `alerts.list, alerts.acknowledge, alerts.resolve, alerts.evidence, units.get, jobs.get`.

**Initial view and prerequisites**: An assigned unit has an alert or a suspected issue to diagnose. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| alertId | ID/required | Event on an assigned unit | Target |
| evidenceIds | Read-only array | Identify telemetry/inspection | Evidence |
| resolutionReason | string/required on resolution | 1–1000 characters (IR87) | Resolution decision |
| resolutionEvidenceIds | ID array/on resolution | Remeasurement IDs or confirmation record | Verification |
| expectedVersion | integer/required | Latest Alert version | Conflict |

**Steps**

1. Open evidence from the alert list. Check measured values, estimates, on-site inspection results, and their history. Acknowledge the alert. If needed, proceed to remeasurement or resolution with a reason.
2. Do not invent a numerical probability if an estimate has no confidence information. Acknowledgement sets `acknowledged`. Resolution requires a remeasurement that meets conditions, or a person with `alert.resolve` permission to resolve it with a reason.
   - As built (IR284): the alert shows `Alert.rule`, the condition of its policy or default rule read with the alert (technicians never read policies), with the recovery a remeasurement needs. The evidence at detection comes first, then the unit's latest reading of the rule's metric (`units.get`). Related lists the URL's job (`jobs.get`), the unit, the policy, the recovery rule, the previous alert and how the user can resolve it. A technician on the unit acknowledges with `alert.read` and resolves with `alert.resolve`, inside the work window (IR94).
   - As built (IR327): for an unresolved alert, a user with `alert.resolve` reads the evidence candidates (`alerts.evidence`) with the page. The resolution card lists them above the reason, as the HQ dialog does (DD-A05 item 6): required for an alert without a policy, optional for a policy alert. `alerts.resolve` sends the picked IDs, and a refused evidence ID is said in words.
   - As built (IR285): in the demo evaluation (`automations.fire`), a valid reading past the recovery threshold resolves the policy's open alert. Like a breach, it is taken as sustained for durationSeconds. The reason names the reading ("Recovered: co2 850 < 900 for 60 s (D08)") and `resolutionEvidenceIds` holds the evaluation event. The next breach opens a new alert with `previousAlertId` (IR66).
3. Record detection, acknowledgement, and resolution times and actors. For recurrence, create a new alertId linked to the previous event.
4. Queries to update: `alerts / alert events / customer summary / admin summary / audit`.

**Boundary cases and failures**: Job completion alone does not set `resolved`. Automatic resolution through remeasurement applies only to Alerts with a policy; others require manual resolution with a reason (IR66). A URL job whose window has ended (a history snapshot) shows as no job (IR314). Connection loss alone does not prove theft. Treat removal as its own distinct event. As built, a resolution takes at most 20 evidence records ("Pick at most 20 evidence records", refused before any call), and choosing another alert clears the evidence picked for the previous one.

**Verification**: Check the traceability entries under AT-T07 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T08 Details

**Source mapping**: SRC-06 BIZ-12 → FR-T08 → DD-T08. Source category: original company requirements SRC-06 + design additions. Design addition: start, submit, and resubmit states. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T08 / Main display pattern: **UI-DETAIL**. Service boundary: `jobs.get, jobs.submit, reports.get, jobs.resumeRework, units.get, jobs.acknowledgeAssignment`.

**Initial view and prerequisites**: The user is assigned an `assigned` job within the valid period. Periodic, reactive, and preventive maintenance use the same work-state model. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| jobId | ID/required | Active assignment | Target |
| startConfirmed | boolean/required at start | Default: false | Target confirmation |
| reportVersion | integer/required on submission | Current draft version | Submission |
| expectedVersion | integer/required | Current job version | State conflict |

**Steps**

1. A new assignment (acknowledgement pending) shows **New assignment — please accept** with the Origin badge, the agreed visit time and who assigned it: **Accept assignment** (受領) or **Can't make this time…** (reason + optional alternative time, sent to the coordinator) via `jobs.acknowledgeAssignment` (IR113). The Overview shows a banner for each assignment waiting for acceptance. Check assignment and schedule. Start work, edit the report, submit, and wait for quality review. If returned, perform rework and resubmit.
2. Work can start from `assigned`; rework can resume from `rework_requested`. After `submitted`, the submitted version is read-only. Technicians cannot approve on behalf of customers. The Job & unit card shows the site's access instructions, and inside the window it links to the unit's alert evidence and diagnostics for an assigned, in-progress or returned job (IR94, IR283, IR317). It is the first card under the status banner, above the checklist, so a phone shows the request, the site and the window without scrolling (IR906).
3. Save start time, submission time, and `reportVersion`. The quality review determines completion.
4. Queries to update: `jobs / reports / job events / notifications / audit`.

**Boundary cases and failures**: Reject start and submission if unassigned, cancelled, `on_hold`, or outside the valid period. Before the work window, show the job read-only in work-not-started state (IR76). `units.get` is refused then, so the heading and the Unit row name the unit from `units.list`, as the scan dialog does, and the site and access wait for the window (IR570). Follow IR89 for the 15-minute end warning and discarding unsaved inputs at the end. As built (IR337, Figma Technician 02):
- The Work window line reads “<window> · warning at <end − 15 min> · discard at <end>”.
- In the last 15 minutes the report shows the banner “Work window ends in n min — unsaved input will be discarded at <end>.” (IR89)
- The unit, alert, control and device screens show no such banner.

If submission fails, keep `in_progress` and the draft.

**Verification**: Check the traceability entries under AT-T08 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T09 Details

**Source mapping**: SRC-06 BIZ-12 → FR-T09 → DD-T09. Source category: design additions supporting company goals. Design addition: managing photos, replacement parts, and report versions. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T09 / Main display pattern: **UI-FORM**. Service boundary: `jobs.get, jobs.saveDraft, jobs.submit, reports.get, attachments.add, attachments.getContent, units.get`.

**Initial view and prerequisites**: Work is `in_progress` or rework is underway. Inspection items and the draft have been fetched. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| workText | string/required on submission | 10–4000 characters | Work performed |
| inspectionItems | array/required on submission | Same component set as Unit.components at submission, result for every item, reasons for attention and similar results (IR100) | Checklist |
| photos | Attachment array/optional | JPEG/PNG whose bytes are that type (IR308), <=5MiB×10, at most 16,384 px a side and 50 megapixels by the header (IR389); submit only ready items | Photos |
| parts | array/optional | name: 1–120 characters; quantity: positive integer <=999 | Replacement parts |
| nextAction.kind | enum/required | none/follow_up | Next action |
| nextAction.date / note | datetime and string/conditionally required | Future date/time and 1–1000 characters for follow_up | Follow-up plan |

**Steps**

1. Enter inspection results, measurements, photos, replacement parts, work text, and next actions. Save the draft, run pre-submission checks, and finalize the report version.
2. Record the author and version. Images are JPEG/PNG, at most 5MiB each, up to 10. Quantities are positive integers. Next action is either `none` or an explicit date/time and description. Refetching service data during the work window must not erase unsaved (dirty) changes. At window end, discard and notify under IR89.
3. On successful save, update the draft version. On submission, link the fixed `reportVersion` to the Job. Revoke object URLs when deleting photos.
4. Queries to update: `draft / attachments / reports`; also `jobs` on submission.

**Boundary cases and failures**: Reject submission for text of 9 or fewer or 4001 or more characters, or part quantity 0. Reject spoofed MIME types, an 11th image, or images over 5MiB. Show `failed` for image processing failures; submission is blocked while failed photos remain. Keep saved text and images.

**Verification**: Check the traceability entries under AT-T09 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T10 Details

**Source mapping**: SRC-06 BIZ-13 → FR-T10 → DD-T10. Source category: design additions supporting company goals. Design addition: technician control permissions and test-run steps. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T10 / Main display pattern: **UI-DETAIL** and **UI-FORM**. Service boundary: `commands.create, diagnosticRuns.create, units.get, jobs.get, diagnosticRuns.list, commands.list`.

**Initial view and prerequisites**: Within the assignment period, with `control.diagnose` capability, the device online, and no contract restriction exceeded. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| jobId / unitId | ID/required | Matching assignment | Basis |
| action | UnitAction/required | Within capabilities and restrictions | Diagnostic action |
| durationMinutes | integer/required for test run | 1–15; default: 5. Count from start acknowledgement | Test-run duration |
| reason | string/required | 1–1000 characters | Action reason |
| endAction | UnitAction/required for test run | Within capabilities; show in confirmation dialog | End action |

**Steps**

1. Check current state and assigned job. Set diagnostic action, test-run duration, and reason. Confirm the details, then view Command acknowledgements and history.
2. Do not start a new action during firmware (FW) updates or while a Command is unfinished. Ending a test run also requires an end-Command acknowledgement. A browser timer ending alone does not prove the device has stopped.
3. Use `commands.create` for normal diagnosis. Use `diagnosticRuns.create` for test runs and save jobId, reason, durationMinutes, and endAction (in shared memory in the Phase 1A demo; in API mode the Core API stores the DiagnosticRun). Link start and end Commands by `diagnosticRunId`. Show scheduled end time separately from actual end acknowledgement. Record failed endings as warnings.
   - As built (IR351, Figma 425:474): a run in `end_failed` offers “Retry end command”, which sends the end action again with `commands.create` as a command of the job; the run stays `end_failed`. Outside the work window, and for `end_blocked`, the card reads “Retry not available — no authorization”. After a completed run, the start button reads “Start new test run”.
4. Queries to update: `commands / unit detail / audit`. The job's command history is `commands.list` (IR216); the page is opened for one job (`jobId`, from the unit or job page — in progress first, else assigned).

**Boundary cases and failures**: Reject attempts to bypass temperature limits, actions outside the assignment period, test runs of 16 minutes or more, and missing reasons. Follow IR46 for actions under restrictions and IR47 for rejection based on connection/power signals. Do not show stopped without an end acknowledgement. The actions follow the unit's capabilities, ventilation included on a model with a fresh-air function. A URL job whose window has ended answers jobs.get with its history snapshot; it is not the technician's job to control and shows as not found (IR314). As built, the retry of a failed run end retries the run it is shown for.

**Verification**: Check the traceability entries under AT-T10 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T11 Details

**Source mapping**: SRC-06 BIZ-20 → FR-T11 → DD-T11. Source category: design additions supporting company goals. Design addition: simulated registration, calibration, and update steps. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T11 / Main display pattern: **UI-LIST**, **UI-FORM**, **UI-DETAIL**. Service boundary: `devices.list, devices.register, devices.bind, devices.check, devices.calibrate, devices.updateFirmware, devices.get, units.list, units.get, jobs.list, devices.calibrations, devices.operations`.

**Initial view and prerequisites**: `device.maintain` permission and an active assignment for the unit are required. Registration, calibration, and updates are mock operations. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| serial | string/required for registration | 3–64 letters, digits, or hyphens; unique after normalization | Identifier |
| sensorTypes | Metric array/required for registration | No duplicates; may be empty. Only metrics in the unit's Capability.sensors. Copy units, stale seconds, and bounds from capability (IR43) | Sensors to create |
| unitId | ID/required for binding | Assigned and registered | Target |
| metric / unit | enum/required for calibration | Sensor capability combination | Measurement type |
| referenceValue / measuredValue | number/required for calibration | Finite values, same unit | Calibration basis |
| calibratedAt | ISO datetime/required | Cannot be in the future | Calibration time |
| firmwareVersion | enum/required for update | Supported candidate other than current version; the technician screen offers only candidates above the installed version (IR217) | Target version |

**Steps**

1. Register the serial number. Bind it to a unit, check the connection, and record calibration and reference values. Select supported firmware and update it. Check progress and result. The list is titled "Devices — your units" with "the units you can see · device work needs an assigned job on the unit": it holds the devices of the units in the technician's scope, and device work needs a valid assigned job (IR920).
2. Trim serial numbers and convert to uppercase before checking uniqueness. Calibration only adds history; it does not rewrite existing measurements. Firmware can only be selected from supported versions. Do not allow free-entry URLs or binary data.
3. Save `Device`, `CalibrationRecord`, and `DeviceOperation`. Update `firmwareVersion` only when the result is `succeeded`. Follow IR67 for queued → running and the connecting display (the equipment scheduler starts and times out operations; the screen refreshes while one is open, IR217). Reject control requests during updates as CONFLICT. Follow D05 for mutual exclusion.
4. Queries to update: `devices / operations / calibrations / capabilities / audit`.

**Boundary cases and failures**: Reject duplicate serial numbers, unauthorized rebinding to another unit, and unit mismatches, without changing the register. Do not start firmware updates offline. Show `failed` on update failure and keep the old version. As built (IR366): a technician rebinds a bound device only when the unit it leaves also has an assignment of theirs whose work window contains now; otherwise NOT_FOUND, and the device stays. As built, a device form checks the page it was read with: after a refresh, Register sends only a unit and job still listed, a firmware version no longer offered is not sent, and Calibrate or Update firmware of a device whose assignment ended closes and says the device is read-only.

**Verification**: Check the traceability entries under AT-T11 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

As built (IR616): the device list's state filters All / Online / Offline / Tamper work as HQ's: a filter that hides the open device opens its first listed device, so the detail never shows a device the list no longer has. On a touch screen the filters, like the overview's Today / All assigned tabs, are 44 px tall (IR615).

### DD-T12 Details

**Source mapping**: SRC-06 BIZ-20 → FR-T12 → DD-T12. Source category: original company requirements SRC-06 + design additions. Design addition: distinguishing communication loss, power loss, and removal. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-T12 / Main display pattern: **UI-DETAIL** and **UI-TIMELINE**. Service boundary: `devices.get, devices.events, alerts.get, alerts.acknowledge, devices.addResponseNote, devices.list, units.list, units.get, jobs.list`.

**Initial view and prerequisites**: The user may view events for the assigned Device. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| deviceId | ID/required | Within assignment | Target |
| eventType | enum/required for demo controls | communication_lost/power_lost/tamper/restored | Event |
| evidenceSource | enum/read-only | heartbeat/power_signal/tamper_signal. Derived from eventType (IR74) | Evidence |
| responseNote | string/required for response | 1–1000 characters | Confirmation details |
| occurredAt / restoredAt | Read-only | From demo clock | Detection / recovery |

**Steps**

1. Simulate communication loss, power loss, and removal detection separately. Check notifications, enter response notes, and record recovery or confirmation.
   - As built the device screen has no demo controls: /demo triggers a communication loss of a bound device and its restoration (`demo.trigger`, SR20); The IoT bridge sends the same communication loss and restoration for a live node that falls silent and returns. `demo.trigger` also takes power_lost and tamper, but no screen sends them (the Go integration tests do).
2. Manage connection and tamper states separately. Identify power loss only when the demo provides a dedicated power signal. Missing heartbeats alone do not prove power loss.
3. Save detection time, observation evidence, response details, and recovery time as separate events. Acknowledging a notification does not change the device's physical state.
4. Queries to update: `devices / alerts / device events / notifications / audit`.

**Boundary cases and failures**: A listed device whose unit has no assignment of the technician shows the device with a notice instead of its events (`devices.events` FORBIDDEN, IR94, IR233). Reconnection does not clear unacknowledged tamper alerts. An old heartbeat received out of order must not restore online state (its sequence is not newer than the axis's latest event, so history and state stay unchanged, IR217).

**Verification**: Check the traceability entries under AT-T12 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-T13 Details

**Source mapping**: SRC-06 BIZ-12, BIZ-20 → FR-T13 → DD-T13. Source category: Figma-confirmed screen specification (Technician 01-6, 02-32, 2026-10-01).

Scope: FR-T13 / Main display pattern: **UI-FORM**. Service boundary: `units.resolveQr, jobs.checkIn, jobs.get, units.get, units.list, jobs.list`.

**Initial view and prerequisites**: “▣ Scan QR” in the app header (as built on every technician page, `AppShell`) or Check in from Start job. Camera access is simulated in the demo; the label code can be typed.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| code | string/required | Label code or unit ID | QR scan |
| method | enum/required | location_qr or manual | Check-in method |
| position | {latitude, longitude, accuracyMeters}/null | Required for location_qr, accuracy ≤ 100 m; optional for manual (records the distance only). IR825: the server measures it against the pin of the unit's property and records `timeOnSite.distanceMeters`; the fix itself is not kept | Location check |
| reason | string/optional | Required for manual, 1–1000 | Manual check-in |

**Steps**

1. Scan: `units.resolveQr` → matched card (unit, location, model) and today’s job; Open job → workspace, Open unit → register (read-only). The one-tap labels are the units of the user’s open jobs (`jobs.list` assigned / in progress / on hold / rework, names from `units.list`), the only units a scan resolves (IR254).
2. Check in (centered modal): job, site, window, now; three checks (Location, Unit QR, Arrival) with ✓/✕; Check in & start → `jobs.checkIn`; Scan QR again re-runs the scan.
3. Queries to update: `jobs / summaries`.

**Scan dialog in API mode (IR230)**: the camera is simulated — the label code (`ac-unit:<id>`), a bound device serial or the unit ID is typed, or one of the user's units (`units.list`) is scanned with one tap. `units.resolveQr` (through the BFF) answers the unit and the user's next open job on it; the matched card shows the label and scan time, the unit with its location and model (`units.get`), and “Your job today” or “Your next job” with its window, type, status and linked alerts (`jobs.get`). Before the work window `units.get` is FORBIDDEN (IR94), so the card names the unit from the list and says its details open with the window. Open unit → the unit register with the job; Open job → the workspace; Enter ID manually focuses the field. An empty scan asks for a label.

**Boundary cases and failures**: Unassigned or unknown label → shared Page unavailable without unit data. Outside the window → same error and disabled state as `jobs.start`. A refused check-in shows its message under the field it concerns and focuses it: a fix more than 200 m from the site's pin (`errors.too_far`; the fix's accuracy counts in the technician's favour), a fix coarser than 100 m (`errors.position_inaccurate`), a site whose property has no pin yet (`errors.site_location_missing`, check in manually), a label of another unit (`errors.qr_unit_mismatch`), a manual check-in without a reason. The location is the device's (“Get my location”, the technician app allows `geolocation=(self)`). After the check-in the focus goes to the job's title, which then reads in progress (IR620).

**Verification**: Check the traceability entries under AT-T13 (N/E/B).

### DD-T14 Details

**Source mapping**: SRC-06 BIZ-12 → FR-T14 → DD-T14. Source category: Figma-confirmed screen specification (Technician 02-29/02-30, 2026-10-01).

Scope: FR-T14 / Main display pattern: **UI-FORM**. Service boundary: `jobs.saveDraft, jobs.pauseWork, parts.list`.

**Initial view and prerequisites**: In-progress job workspace; the Parts & refrigerant and Time on site cards replace the readings card on this view (readings stay on the Indoor tab).

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| part | catalogCode/name, required | From `parts.list` (van stock first) or free name | Part |
| quantity | integer/required | ≥ 1 | Quantity |
| source | enum/required | van_stock / hq_warehouse / bought_locally (receipt required) | Source |
| lotSerial / replacesComponentKey / oldPartDisposal | optional | Checklist component; disposed_on_site/returned | Traceability |
| refrigerant | object/optional | R32/R410A, cylinderId, recoveredKg/chargedKg ≥ 0, leakCheck pass/fail/not_done | Regulatory log |

**Steps**

1. + Add part opens a centered modal; “Add” appends a Part and autosaves via `jobs.saveDraft`. Remove deletes the line from the draft.
2. + Refrigerant adds a RefrigerantRecord with the computed net amount.
3. Time on site shows arrivedAt (check-in), startedAt, pauses, finishedAt (on submit), and on-site minutes; Pause work calls `jobs.pauseWork`.
4. Queries to update: `reports / jobs`.

**Boundary cases and failures**: VALIDATION keeps the modal; after submit all fields are read-only. Add part and Refrigerant show each check under its field and focus the first one to fix: the part or its name and 1–999 pieces; the cylinder and the kilograms recovered and charged, 0 or more. Pausing or resuming keeps Time on site open, with the focus on the same button (IR625).

**Verification**: Check the traceability entries under AT-T14 (N/E/B).

### DD-T15 Details

**Source mapping**: SRC-06 BIZ-12 → FR-T15 → DD-T15. Source category: Figma-confirmed screen specification (Technician 02-31, 2026-10-01).

Scope: FR-T15 / Main display pattern: **UI-FORM**. Service boundary: `reports.signOff, reports.get`.

**Initial view and prerequisites**: Draft report exists (`reports.get` for the current version).

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| signerName | string/required | 1–120 characters | Signer |
| signature | BlobInput/conditional | PNG of the pad, within the pixel limits (IR389); required unless absent | Signature |
| absentReason / sitePhoto | conditional | Reason 1–1000 and a JPEG/PNG photo (bytes checked, IR308; pixel limits, IR389) when the customer is absent | Absence |

**Steps**

1. The centered modal summarises job, work, parts, and on-site time; Clear resets the pad.
2. Confirm calls `reports.signOff` with reportId and reportVersion; the workspace shows “Signed · {name} · {time}”.
3. Submitting without a sign-off shows a warning dialog; continuing requires an absence reason.

**Boundary cases and failures**: A newer draft version clears the sign-off (CONFLICT if the version changed while signing).

**Verification**: Check the traceability entries under AT-T15 (N/E/B).

### DD-T16 Details

**Source mapping**: Added design details → FR-T16 → DD-T16 (DEC-106, 2026-11-12), supporting SRC-06 BIZ-07, BIZ-12, BIZ-20.

Scope: FR-T16 / Main display pattern: **UI-FORM**. Service boundary: `jobs.get, jobs.saveDraft, jobs.submit`.

**Initial view and prerequisites**: `/technician/jobs/:id` of a job with `type=installation`, started (FR-T13). The unit is `planned`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| items (installation group) | InspectionItemInput[]/required | keys `mounting`, `refrigerant_piping`, `vacuum_leak_test`, `electrical_connection`, `drainage`, `test_run`, `customer_handover`; result or reason | Installation checklist |
| installation.confirmedModelId | ID/required | must equal the unit's modelId | Equipment check |
| installation.serial | string/required | trimmed, 1–80 characters | Equipment check |
| attachmentIds | ID[]/required | one ready photo each tagged `name_plate`, `indoor_unit`, `outdoor_unit` (`attachments.add` tag) | Equipment check |

**Steps**

1. The workspace shows the checklist group "Installation", then "Equipment check", "IoT device" and the sign-off step.
2. "IoT device" opens the FR-T11 register and bind dialogs with the job id; skipping is allowed.
3. Submit lists the missing items by field; HQ review is the normal review (`jobs.review`). Accept emits `UnitInstalled`; assets marks the unit installed and sets installedAt (the warranty end stays for the unit edit).

**Boundary cases and failures**: `errors.model_mismatch` keeps the report in draft. A returned report leaves the unit `planned`.

**Verification**: Check the traceability entries under AT-T16 (N/E/B).

0.9.0 correction contracts: Read the [Strict Review Correction Contracts](strict-review-contracts.md) and [Per-Operation Version Contract](write-version-catalog.csv) together.

0.10.0: T12 fetches alerts.get using DeviceEvent.alertIds and acknowledges using Alert.version (SR23). Filter device history by scope at event time (SR24).

Additional contracts: every IR in the [Re-review Correction Contracts](review-resolution-contracts.md) applies, the newest included. They take priority over older text on the same topic; follow IR72 for conflict precedence.

Apply IR34 to job-list and jobs.list sorting. As built the technician overview (DD-T01) offers three sorts, each in one direction: `severity` (most severe first, the default when the URL has no sort), `dueAt` (soonest first) and `status` (earliest stage first). Changing the selection discards cursor, keeps filters, and fetches page one of a new snapshot.
