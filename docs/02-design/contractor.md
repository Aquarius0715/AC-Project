---
document_id: DD-P
version: 0.36.0
status: draft
owner: design-agent
consumers: [implementation-agent, test-agent, review-agent]
scope: frontend-demo-1A
---

# Contractor Detailed Design

This document defines contractor screen features, fields, states, and errors (exceptions). It follows the original company requirements and their linked requirements. It defines the processing and acceptance criteria (what tests check) needed for each FR (functional requirement). Reference mock screens are used only to guide the shared UI appearance.

**Implementation baseline for 0.22.0**: Read all chapters of the [Deterministic Contracts](deterministic-contracts.md) and strict-review-contracts.md, the authorization columns of the operation catalog, and the screen catalog together. Do not guess values, permissions, asynchronous behavior, or recovery during implementation. These are demo design proposals, not approval for production business use.

## Inputs and Responsibilities

The primary source is the [Original Company Requirements (SRC-06)](../00-prepare/sources/company-requirements-original.txt). Screens, inputs, states, and acceptance criteria follow the requirements reorganized from this source. Inputs are the [Role Requirements](../01-requirements/contractor.md) and [Common Requirements](../01-requirements/common.md). Read the [Common Detailed Design](common.md) and [UIUX Specification](../03-uiux/UIUXSpecification.md) before designing.

This document designs frontend fields, displays, and mock behavior. Registration, assignment, payment receipt, restrictions, and audit on the screen only change state in shared mock memory (temporary example data). This does not request server implementation or database design. As built (IR257) the apps run against the Core API (`DATA_SOURCE=api`): these changes are writes of the Core API, stored in its database with their events and audit ([backend architecture](backend-architecture.md), [database design](database-design.md)); the shared mock memory is the Phase 1A demo mode only.

Always validate route parameters (values in URLs) as untrusted input. “Service name” in the table means an operation in the shared Repository (data service). Rows with the same route describe different functions on one screen. Every row supports loading, empty, error, forbidden, and not-found states. Show retry only for recoverable errors. For forbidden and not-found, follow IR57 and do not show retry.

## Screen and Process Design

| Design ID / requirement | Route / main component | Read and action contracts | Input, processing, validation | Errors and prohibited actions |
|---|---|---|---|---|
| DD-P01 / FR-P01 | `/partner` (dashboard), `/partner/jobs` (list) / `OverviewView`, `JobsView` | `jobs.list`, `summaries.get`, `members.capacity`, `members.list`, `units.list`, `jobs.events` | Get contractorOrgId from the session. KPI tiles link to the job list with the same filter. Show overdue jobs separately from unit urgency. The Offered, Active and Review tabs and their counts ask `jobs.list` with `currentOnly`, so a delegation that ended unfinished lists only under Completed/All and in History (IR797) | Show an empty state for zero jobs. Clear previous summaries when access expires |
| DD-P02 / FR-P02 | `/partner/jobs/:id` / `JobDetailView` | `jobs.get`, `jobs.accept`, `jobs.decline`, `jobs.proposePartnerSlot`, `jobs.withdrawPartnerSlot`, `members.list`, `members.capacity`, `jobs.events`, `units.get`, `alerts.get` | Accept only an offer addressed to the user's company within its valid period. Declining requires a reason (1–1000 characters, provisional) | Treat expiry, HQ cancellation, or another person's update as CONFLICT and refetch. Declining does not delete the job |
| DD-P03 / FR-P03 | `/partner/schedule` / `ScheduleView` | `jobs.list`, `members.eligible`, `jobs.assign`, `jobs.get`, `members.list`, `members.capacity`, `units.list`, `units.get` | Choose an own qualified technician for the agreed visit time (fixed, IR113); while the work is under way an extension keeps the start and needs a reason (IR123 item 4). Assign only inside the delegation period | Reject saving if a confirmed schedule overlaps, and reschedule. Reassignment after work starts requires a reason and revokes previous access |
| DD-P04 / FR-P04 | `/partner/units/:id` / `PartnerUnitDetail` | `units.get`, `alerts.list` | Match the unit ID to a valid accepted job. Show only the necessary site address and entry instructions | Reject direct URLs after the delegation period ends. Provide no remote-control buttons |
| DD-P05 / FR-P05 | `/partner/jobs/:id/review` / `ReviewView` | `jobs.get`, `jobs.review`, `reports.get`, `attachments.getContent`, `members.list`, `alerts.get`, `units.get` | Review only submitted reports. Select “Accept” or “Return”; a return requires a reason. Keep earlier report revisions | Do not overwrite the technician's original report or allow people to approve their own work |
| DD-P06 / FR-P06 | `/partner/team` / `TeamView` | `members.list`, `jobs.list`, `members.capacity`, `members.setUnavailability`, `members.unavailability`, `members.clearUnavailability`, `partnerUsers.list` | Filter by date or qualification within the user's company. Qualifications are fictional demo attributes | Do not assign candidates with expired memberships. New users and access ends are managed in Users (FR-P11); qualifications are granted by HQ from certificates (IR579) |
| DD-P07 / FR-P07 | `/partner/history` / `HistoryView` | `jobs.events`, `jobs.addNote`, `notifications.preview`, `notifications.recipients`, `jobs.list`, `members.list`, `units.list` | Select jobId and a template. Notes are 1–2000 characters (provisional); select only authorized recipients | Do not allow free-entry external recipients or include confidential customer billing data in templates |
| DD-P08 / FR-P08 | `/partner/*` / no component: the Core API checks each read and write (D01), the screens show its refusals | `jobs.get`, `session.get` | Recheck accepted delegation and its period immediately before every action. Use the demo clock for expiry | Once expired, reject the next action and discard cached data even if the screen remains open |
| DD-P09 / FR-P09 | `/partner/team?tab=certifications` / `Certifications` | `certificates.list`, `certificates.getContent`, `certificates.submit`, `certificates.requestTraining` | Renewal file PDF/JPG/PNG ≤ 10 MB; issuedAt < expiresAt; eligibility uses verified certificates | Pending renewals do not extend eligibility; other companies NOT_FOUND |
| DD-P10 / FR-P10 | `/partner/payouts` / `PayoutsView` | `payouts.list`, `payouts.query`, `rateCards.list`, `jobs.get`, `units.get`, `jobs.list` | Approved/paid statements only; question message 1–2000 | Corrections only as next-statement adjustments |
| DD-P11 / FR-P11 | `/partner/users` / `UsersLive` | `partnerUsers.list`, `partnerUsers.save`, `partnerUsers.remove`, `partnerUsers.resendInvite` | Own company only; e-mail unique per company (case-insensitive); the account is created when added and its e-mail and role are fixed (IR461); a technician's access end at most a year ahead; never the own account; the company keeps an active contractor | Permissions and qualifications stay with HQ (DD-A03) |

## Shared Implementation Steps

1. Check the session and permitted scope. Validate IDs and URL filters against schemas (data format rules).
2. Read in the route's Server Component through the DAL (API mode) or from the demo fixtures (Phase 1A); pure mappers in `shared/lib` turn the results into display data.
3. Forms use controlled inputs with a pure validator per form in `shared/lib`; the validators also check unit capabilities and periods, and the Core API checks again. As built no form uses React Hook Form yet; the move named in DEC-75 has not been made.
4. Immediately before a mutation, check the target version, permissions, and current state. For major actions, show the target and reason in a confirmation view.
5. Write through the route's Server Action with the row version and an Idempotency-Key; the Core API records the event and audit with a correlation ID, and the route renders again with the latest state (`refresh()`). The Phase 1A demo changes the tab's shared demo store instead.
6. Keep a pending indicator visible while awaiting a response. Show success, denial, and failure separately. Keep form inputs when submission fails.

## Handoff to Testing

For each design ID (DD-P number), test the matching AT-P acceptance criteria, error cases in the table, and unauthorized direct calls. The [Verification Plan](../04-agentic-sdlc/verification.md) is the source of truth for test data and cross-role scenarios. If example limits such as character counts change, update the schema, document, and boundary tests together.

## Detailed Feature Specifications (0.6.0)

Keep form values in the form component and validate them with its pure validator (DEC-03). Read-only screens do not need form validation. Follow input/output contract DDC-03/09 for audit records, notifications, and shared error displays. Show read-only values from a single Query source. The [Implementation Contracts](implementation-contracts.md) define shared types, paging, time, and error handling; the following adds screen-specific conditions. Use the tokens (base colors, sizes, etc.) and patterns in [UIUX](../03-uiux/UIUXSpecification.md) UX-04/08 for appearance.

### DD-P01 Details

**Source mapping**: SRC-06 BIZ-04, BIZ-12 → FR-P01 → DD-P01. Source category: development policy SRC-02 + design additions. Design additions defined here: dashboard for delegated jobs. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P01 / Main display pattern: **UI-OVERVIEW**. Service boundary: `jobs.list, summaries.get, members.capacity, members.list, units.list, jobs.events`.

**Initial view and prerequisites**: An active contractor Membership is required. HQ offer summaries can be viewed before acceptance. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| status | enum/optional | offered/accepted/assigned/in_progress/on_hold/submitted/rework_requested/completed/all (all means omit status, IR90) | Filter |
| from / to | date/optional | Maximum 366 days. Convert YYYY-MM-DD calendar dates in the display timezone to UTC Instants (IR74) | Schedule range |
| contractorOrgId | From session | Cannot be entered | Company boundary |
| summary | Read-only | offerCount/activeCount/reviewCount/overdueCount/asOf | Overview |
| expiring | Read-only, from `members.list` | the active technicians' qualifications ending within 30 days (not revoked, not over); above the KPIs as a warning with the count and the first end date, linking Team & capacity (IR902) | Renew before a technician can no longer be assigned |

**Steps**

1. Count the company's jobs awaiting acceptance, scheduled, in progress, and awaiting quality review. Select a state to open its job list, then open the target job's management screen.
2. Apply the following business rules to both reads and actions.
   - Before acceptance, show only the job type, registered address of the property where the AC unit is installed, required qualifications, and possible dates.
   - Detailed unit values and entry instructions are visible only after acceptance and within the delegation period.
3. Viewing a screen does not accept an offer. Use the same search conditions for KPIs (counts and other indicators) and list entries.
4. Queries to update: `jobs / partner summary (on events)`.

**Overview dashboard (`/partner`, Figma 01-1…01-4)**: Period select (this week default; URL from/to). KPI tiles from `summaries.get` — Offers to answer (offerCount), Awaiting assignment (accepted without assignment), In progress/scheduled (activeCount), Reports to review (reviewCount), Overdue (overdueCount, IR89); each tile opens `/partner/jobs` with the equivalent status filter. Weekly progress bar counts by status with the same filter as the list. “Needs your action” lists offers to answer (Respond → offer summary), ended work windows (Reassign → schedule), submitted reports (Review), and accepted jobs without a technician (Assign → schedule with jobId). Today’s timeline shows assigned slots (`members.capacity` of today, 08:00–18:00, red line at now); Team capacity sums `members.capacity` over the period's days (assigned ÷ available hours). Both cards list the technicians who can still work (access neither revoked by HQ nor past its end): the timeline those with work or away first, the capacity the most assigned first; each shows eight and links the rest (“{n} more technicians” → Schedule & assignments / Team & capacity, IR575). Names come from `members.list`, unit names from `units.list` (delegated units inside the access window; offers show the site address), the technician and scheduled slot of an assigned job from its summary (`technicianMembershipId`, `scheduledSlot`, IR225). Recent activity lists the latest `jobs.events` of the company's recent jobs and links to job history (IR224). States: skeleton on first load, empty (zero counts, not “not loaded”), stale with Retry and disabled actions (IR83), route guard for HQ URLs (FR-P08).

**Job list (`/partner/jobs`, Figma 02-1…02-6)**: Status tabs All/Offered/Active/Review/Completed with counts (one `jobs.list` total per tab within the period; Active = accepted, assigned, in progress, on hold and rework), Sort (IR34: status, deadline, unit urgency), Period (the overview's, so the KPI counts match; the KPI tiles open the list with `tab`, `from` and `to`); columns job · unit, technician (the summary's `technicianMembershipId` with the acknowledgement), slot/deadline, status badge with detail line (overdue when the work window ended, IR89); cursor paging (25 per page; a cursor that no longer fits restarts at page 1). Rows open the offer, the schedule (accepted without a technician), the job detail, the quality review (submitted) or the history (after the delegation) (IR225). A history row's badge words the job's last status in the display language (Assigned, In progress, Cancelled …), never the raw code (IR910).

**Boundary cases and failures**: Exclude offers addressed to other companies from counts. After delegation ends and unit access closes, keep minimum history of the company's acceptance and decline records visible.

**Verification**: Check the traceability entries under AT-P01 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P02 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P02 → DD-P02. Source category: development policy SRC-02 + design additions. Design additions defined here: acceptance and decline steps. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P02 / Main display pattern: **UI-DETAIL**. Service boundary: `jobs.get, jobs.accept, jobs.decline, jobs.proposePartnerSlot, jobs.withdrawPartnerSlot, members.list, members.capacity, jobs.events, units.get, alerts.get`.

**Initial view and prerequisites**: The offer is addressed to the user's company, is before offerExpiresAt, and has not been cancelled by HQ. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| jobId / offerId | ID/required | Latest offer addressed to the user's company | Decision target |
| decision | enum/required | accept/decline | Decision |
| reason | string/required for decline | 1–1000 characters | Decline reason |
| expectedVersion | integer/required | Displayed job version | Conflict detection |
| termsVersion | Read-only/required on submission | Delegation terms version | Basis for confirmation |
| candidateSlots / origin | Read-only | The times the client agreed (one time after a proposal the client accepted) and the Origin badge (IR113, IR636); the contractor settles one when it assigns a technician; no candidate date ranges | What is offered |
| partner proposal | slot + own qualified technician + reason 1–1000 | Open own offer only; one pending at a time (IR113) | Propose another time |

**Steps**

1. Check minimum job information and delegation terms. Choose acceptance or decline with a reason. Update state displays for both HQ and the contractor.
2. Apply the following business rules to both reads and actions.
   - The offer carries a fixed visit time agreed with the client (or the plan occurrence). Accept only if the team can come then; otherwise **Propose another time…** — HQ forwards it to the client; the offer stays reserved, Accept is disabled until it is resolved, and the proposal can be withdrawn (IR113).
   - Acceptance is separate from assigning a technician.
   - On decline, return to requested and record who declined, the reason, and offerId.
   - Issue a new offerId when offering the job again.
3. Acceptance sets accepted and opens necessary unit read access only within the delegation period. Declining grants no detailed read access.
4. Queries to update: `jobs / offers / partner summary / admin summary / notifications / audit`.

**Offer and job detail (`/partner/jobs/:id`, Figma 02-7…02-14, IR226)**: `jobs.get` decides the view. *Offer* (before the delegation period): the offer card beside “Can your team take it?” (side by side from 880 px, stacked below; IR893) — the offer card (Expires badge, the before-acceptance notice, Origin, job type, registered installation address, required qualifications, the fixed visit time with its origin, the access period if accepted, offer and terms version), then Accept job (disabled while a proposal is pending or after expiry), Propose another time… (date, from–to, an own technician qualified at that time, reason 1–1000; HQ asks the client) or Withdraw my proposal while it is pending, and Decline, whose confirmation asks for the decline reason (1–1000); “Can your team take it?” lists the company's technicians with free hours on the visit day and the next four days (`members.capacity`) and Fits / Busy at the visit / Not qualified, in that order and then by name (IR569), with when HQ offered it, the offer's ordinal (`jobs.events`) and the time left. *Detail* (inside the delegation period): the state banner (accepted receipt, assigned with the technician's acknowledgement, ended work window (IR89), submitted, rework, on hold, completed, cancelled), the job card (job type, request, site address, entry instructions, required qualifications from the unit's scope, visit time with origin, delegation period, scheduled slot or “Not assigned yet”) with Assign / Reassign technician, Review report, Open unit and Job history; the target unit (`units.get`: location, model, connection, open alerts from `alerts.get`, last reading, scope); the status timeline from `jobs.events`; “Who can take it” (Best fit / Busy at the visit / Not eligible, the assigned technician as Assigned; the assigned one first, then in that order and by name, IR569; hidden once the work is submitted) and the delegation countdown (red while nobody is assigned). *History* (after the delegation): the minimal snapshot with the company's own decisions. Another company's job, a declined offer and an unknown ID are not found. Writes carry the job version as the expected version; CONFLICT refreshes the page.

**Boundary cases and failures**: At the exact expiry time, neither acceptance nor decline is allowed; refetch data. If HQ cancels immediately before acceptance, return CONFLICT and do not overwrite automatically. An unanswered expired offer returns the job to requested (IR48). Acceptance or decline after expiry returns CONFLICT(errors.offer_expired); fetching the individual job returns NOT_FOUND (IR86).

**Verification**: Check the traceability entries under AT-P02 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P03 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P03 → DD-P03. Source category: development policy SRC-02 + design additions. Design additions defined here: assigning company staff and checking qualifications. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P03 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `jobs.list, members.eligible, jobs.assign, jobs.get, members.list, members.capacity, units.list, units.get`. The work slot is the offer's fixed visit time (IR113) and is shown locked; the list shows each assignment's technician acknowledgement (awaiting / accepted / can't make it with reason → reassign).

**Initial view and prerequisites**: The job is accepted, and the user has permission to manage assignments for their company. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| jobId | ID/required | accepted or a state that allows reassignment | Target |
| technicianMembershipId | ID/required | Same company, active, matching qualifications | Assignee |
| startAt / endAt | ISO datetime/required | accepted: the offer's visit time; assigned: the current slot; in progress / on hold / rework: the same start and an end at or after the current one (IR123 item 4); inside the delegation period; no confirmed overlap | Work slot |
| reason | string/required on reassignment | 1–1000 characters | Change reason |
| expectedVersion | integer/required | Latest fetched version | Conflict |

**Steps**

1. Check the requested dates and delegation period. Search active company technicians for matching qualifications and availability. Set work start/end times, confirm the assignment, and share the schedule and assignee.
2. Apply the following business rules to both reads and actions.
   - Candidate search does not finalize authorization. Recheck membership, qualifications, and period immediately before saving.
   - Warn about overlapping schedules. In phase 1A, reject saving if a confirmed schedule overlaps the same time slot.
3. For the first assignment, create an Assignment, confirm scheduledSlot, and set the Job to assigned. On reassignment, keep the original assigned/in_progress state, invalidate the old assignment, and update Job.scheduledSlot and assignmentId to the new assignment (IR89). Keep the original report author and save the change reason.
4. Queries to update: `jobs / assignments / eligible members / schedule / notifications / audit`.

**Schedule & assignments (`/partner/schedule`, Figma 03-1…03-10, IR227)**: Left, the company's jobs that can be (re)assigned — accepted, assigned, in progress, on hold, rework, and accepted offers before their delegation period — sorted by status or deadline (IR34), each with its state line (awaiting assignment, the technician and acknowledgement, work window ended in red, on hold, rework) and its delegation window (time left, elapsed bar; `JobSummary.accessValidFrom/Until`). Right, the form of the selected job (`?jobId=`, `jobs.get`): the delegation period; the client's request in quotes (`symptom`, as the job detail shows it, IR911); the company's technicians from `members.eligible` for the slot (Qualified, Current) and the others with the reason (missing qualification, unavailable, busy at this time) and their free time that day (`members.capacity`); the agreed visit time locked (a different time needs the client's approval via HQ); while the work is under way the start kept, an end at or after the current one and a required reason, with the note that the previous technician loses action access; the acknowledgement of the current assignment; Confirm assignment / Confirm reassignment / Save new slot; the receipt or the named refusal (overlap CONFLICT, outside the delegation period, qualification no longer valid, not the agreed time, extension only). An accepted offer before its delegation period and an assigned job whose agreed time has passed cannot be booked here (the second needs a new time agreed with the client through HQ). Below, the team's week (Mon–Sun of the slot) per technician: booked blocks with their job (`jobs.list` per technician), free, leave and no-hours days, and the proposed slot. Empty: “No accepted jobs”.

**Boundary cases and failures**: The technician choice and the team's week list the technicians who can still work — not one whose access ended or HQ revoked, except the job's current technician — and a job whose delegation has ended is not listed (IR624). Reject technicians from other companies, unqualified people, and assignments outside the delegation period. Reassignment during work requires a reason. The previous technician immediately loses write access. For jobs still assigned/in_progress after the scheduled slot ends, show “Work window ended; reassignment required” and extend through jobs.assign (IR89).

**Verification**: Check the traceability entries under AT-P03 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P04 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P04 → DD-P04. Source category: development policy SRC-02 + design additions. Design additions defined here: limited access to target units and alert evidence. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P04 / Main display pattern: **UI-DETAIL**. Service boundary: `units.get, alerts.list`.

**Initial view and prerequisites**: The unit belongs to an accepted, active delegation. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| unitId | route ID/required | Resolve from an active accepted job | Unit |
| jobId | query ID/required | Identify the relevant delegation | Access basis |
| unit / capability | Read-only | Model and maintenance scope | Register |
| telemetry / evidence | Read-only | With timestamps and quality | Alert evidence |

**Steps**

1. Open the unit screen from the job. Check location, model, maintenance scope, connection state, and alert evidence. Return to the job screen afterward.
2. Apply the following business rules to both reads and actions.
   - Show only values needed for diagnosis, as read-only.
   - Do not fetch invoices, payments, other contracts, or the customer's full history.
   - Limit serial numbers and location information to what is needed.
3. This screen does not update business data. After delegation ends, show only minimum company job history, without the customer's live unit values.
4. Queries to update: `none (read-only)`.

**Boundary cases and failures**: If the period expires while the screen remains open, reject the next request and discard the cache. Permission to view monitoring data does not grant control permission.

**As built (IR280)**: the Server Component reads `units.get`, `alerts.list`, `jobs.list` and `members.list` on the unit, and `telemetry.series` for the last 24 hours of two of its latest metrics, read whole as hourly averages (`bucketMinutes`, IR608) (diagnosis metrics first: vibration, refrigerant pressure, then temperature, humidity, power) in 12 two-hour buckets. The URL's `jobId` picks the job context; without it the first current job of the company on the unit is shown. When `units.get` refuses the unit and `jobId` names one of the company's history snapshots, the page shows that snapshot — the company's decision, the work, the report and that live values are gone; otherwise the unit is not found.

**Verification**: Check the traceability entries under AT-P04 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P05 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P05 → DD-P05. Source category: development policy SRC-02 + design additions. Design additions defined here: report quality review and return for rework. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P05 / Main display pattern: **UI-DETAIL / UI-FORM**. Service boundary: `jobs.get, jobs.review, reports.get, attachments.getContent, members.list, alerts.get, units.get`.

**Initial view and prerequisites**: The company's delegated job is submitted. The reviewer must differ from the report author. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| jobId / reportVersion | ID and integer/required | Current submitted version | Target |
| decision | enum/required | accept/return | Quality decision |
| reason | string/required on return | 1–1000 characters (IR87) | Findings |
| reviewerId | From session | Display reviewAvailability under IR31; Repository checks userId against contributors to the target version. Author and contributor names come from members.list, the linked alerts from alerts.get, photos from attachments.getContent (IR218) | Responsible reviewer |

**Steps**

1. Review the submitted inspections, photos, measurements, work details, and next actions. Enter acceptance or return with a reason. Share the result with the technician, customer, and HQ.
   - As built (IR352): each inspection row names the report photos linked to its finding (“📷 Linked photos: …”).
   - As built (IR609): Return for rework lists the items that need rework, as HQ's dialog does (IR232, Figma Contractor 398:2): the inspection items that need attention, were not inspected or have no result (ticked), each reading to re-measure, and more photos (ticked when the report has none). The ticked items lead the reason ("Rework: …. <reason>", 1–1000 characters together), so the technician reads them in a fixed form.
2. Apply the following business rules to both reads and actions.
   - Accept only when required inspection records and evidence are complete.
   - Check whether reasons for “Not inspected” or “Not applicable” items are valid.
   - Reviewers do not edit the technician's original records.
3. Set completed on acceptance and rework_requested on return. Link review history to the target report version. Completion does not automatically resolve Alerts.
4. Queries to update: `jobs / reports / job events / notifications / audit`.

**Boundary cases and failures**: Reject self-approval, actions on old reportVersion values, and empty return reasons. A late old acceptance action after a return must not set completed.

**Verification**: Check the traceability entries under AT-P05 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P06 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P06 → DD-P06. Source category: development policy SRC-02 + design additions. Design additions defined here: viewing company workers, qualifications, and capacity. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P06 / Main display pattern: **UI-LIST**. Service boundary: `members.list, jobs.list, members.capacity, members.setUnavailability, members.unavailability, members.clearUnavailability, partnerUsers.list`.

**Initial view and prerequisites**: The user has permission to read the company worker list. This does not include creating users. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| date | date/required | Default: current demo date | Schedule date |
| qualification | string/optional | Qualification register code. Lists, candidates, and capacity include only role=technician in the user's company (IR94) | Qualification filter |
| activeOnly | boolean/required | Default: true | Active membership |
| members / slots | Read-only | Necessary company names, qualifications, periods, and assignments | Schedule |

**Steps**

1. Select date, qualification, and membership validity. Check company technicians' assignments and free slots. Open the target job's assignment screen.
2. Apply the following business rules to both reads and actions.
   - Utilization is assigned time divided by configured available work time for the period. For example, 4 assigned hours out of 8 available hours is 50%. If available time (the denominator) is not configured, do not show a percentage.
   - Do not show personal location tracking or other companies' schedules.
3. This screen is read-only and does not update memberships or qualifications. Ask HQ to arrange membership changes.
4. Queries to update: `members / assignments (read-only)`.

**Boundary cases and failures**: Editing the company ID in the URL (`orgId`, default = own company; IR115, Figma Contractor 04-5) must not reveal another company's roster: any other `orgId` returns NOT_FOUND (AT-P06-E①). Technicians with expired memberships cannot be selected for assignment.

**Unavailable days (Figma 04-8)**: “+ Unavailable days” opens a centered modal: technician (or All for team public holidays), from, to (≤ 31 days), type (annual leave/training/public holiday/sick/other), note. Before saving, list confirmed assignments in the range as a warning; saving (`members.setUnavailability`) keeps them and offers “Open schedule”. Capacity shows the dates as 0 h with the type label (Capacity.unavailability).

**Upcoming unavailable days (IR612, Figma 04-1 empty, 04-9, 04-10)**: below the week and the qualifications, the card “Upcoming unavailable days” lists `members.unavailability` — the rows whose last Kuala Lumpur day is today or later, first day first: who (“All technicians” for the whole company), type, note and days, each with “Remove” (Lucide trash). The dialog “Remove unavailable days” names the row and asks “Remove from” (a date, default the row's first day, or today once the row has started; at most its last day) and says before the confirm what the removal does: “All of these days are removed.”, or “Still unavailable: <days>; the days from <day> on are removed.”, plus “Days before today stay recorded.” for a started row. A day outside the row is refused under the field and nothing is sent. “Remove” (danger) sends `members.clearUnavailability` with the row's version: from its first day the row goes, from a later day it keeps the earlier days. A version changed meanwhile is CONFLICT and another company's row NOT_FOUND; both reload the list. The toast says “Unavailable days removed — <who> can take visits on those days again.” or “Unavailable days shortened — <who> can take visits again from <day>.”; focus returns to the Remove button, or to the list when the row is gone. Where two technicians share a name, every label of the screen (the technicians, the week, the qualifications, the technician select of the unavailable days and certificate forms, and the list) adds the e-mail of their partner user (`partnerUsers.list`); the technicians are sorted by that label.

**As built (IR276)**: the Server Component reads `session.get` (the own `organizationId`), `members.list` (role technician), `members.capacity` for each Kuala Lumpur day of the chosen date's week and `jobs.list` per technician; the confirmed assignments the form lists are those jobs' booked times (not completed or cancelled), and the save reports the Core API's `conflictingAssignmentIds`. A qualification filter keeps the technicians holding it at 09:00 on the chosen day; a grant within 30 days of its end is “Expiring” (IR133 item 2).

**Verification**: Check the traceability entries under AT-P06 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P07 Details

**Source mapping**: SRC-06 BIZ-12, BIZ-20 → FR-P07 → DD-P07. Source category: development policy SRC-02 + design additions. Design additions defined here: job communication and sharing alert information. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P07 / Main display pattern: **UI-TIMELINE / UI-FORM**. Service boundary: `jobs.events, jobs.addNote, notifications.preview, notifications.recipients, jobs.list, members.list, units.list`.

**Initial view and prerequisites**: The user may view communication and history for company jobs. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| jobId | ID/required | Company job | Target |
| templateKey | enum/required | schedule_change/report_return/completion | Message template |
| message | string/required | 1–2000 characters | Message content |
| visibility | enum/required | internal/customer; default: internal | Visibility |
| recipientRole | enum/required | hq/assigned_technician/customer_contact. Map to notifications.recipients role as hq→admin, assigned_technician→technician, customer_contact→client (IR90) | Recipient |
| channel | enum/required | inApp/email/whatsapp(deliveryState=preview) | Contact channel |

**Steps**

1. Open job history. Select a schedule or quality communication template. Check the note and recipient role, then create an in-app record and an external-send preview.
2. Apply the following business rules to both reads and actions.
   - Do not send actual messages.
   - Recipients are limited to the job's HQ, assigned technician, or customer contact.
   - Internal quality notes are hidden from customers by default.
3. Save the Note with its author and visibility. Preview actions alone must not change deliveryState to sent.
4. Queries to update: `job notes / job events / notification previews / audit`.

**Job history (`/partner/history`, Figma 05-1…05-6, IR228)**: The list shows the company's jobs after acceptance (offers are answered in Jobs) for the last 90 days or all time — a job counts by its requested visit, a history by its completion or, without one (cancelled, or ended unfinished), by when its delegation ended (IR614) — with tabs All / Active / Review / Completed / Delegation ended and their counts, sorted by the latest event or by status (IR34): job · unit with the origin badge and a line of event, customer-visible and note counts with the delegation (until, ended); the technician with the acknowledgement (Unassigned in red with “assign in Schedule”); the latest event; the status badge (Overdue when the work window ended, IR89). The counts and the latest event come with `jobs.list` (`eventSummary` of each summary, a history's `ownDecisionEvents`; IR506), so the list reads no events per job. A row opens `?jobId=`: the summary (unit — "not shown after the delegation" once it ended, never the job type in its place, IR921 —, technician, status, delegation), the timeline newest first (`jobs.events`, the newest 100) with All / Customer-visible / Internal (the customer sees every event except internal notes and the contractor's and HQ's own handling, IR42, IR442) and who acted (you, a member of the company, the system — people outside the company are not named), and the communication form — template (schedule_change, report_return, completion), visibility (internal by default), recipient role (hq, assigned_technician, customer_contact from `notifications.recipients` of the job; several of one role are chosen by name), channel (those the recipient allows; preview only), message 1–2000. “Save note & create preview” saves the note (`jobs.addNote` with the job version) and renders the preview (`notifications.preview`, nothing stored or sent); a completed or cancelled job takes no notes (IR123 item 2), so only “Create preview” remains; after the delegation the snapshot shows only the company's own decisions — those of any member of the company, as the snapshot stores them (IR506) — and the form is closed (FR-P08). The previews of the session are listed (deliveryState preview, not stored). A refused note keeps the message; a refused preview after a saved note says so. A job that is not the company's reads as absent.

**Boundary cases and failures**: Reject free-entry email addresses, recipients from other jobs, and copied customer billing data. Keep written notes if saving fails.

**Verification**: Check the traceability entries under AT-P07 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P08 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P08 → DD-P08. Source category: development policy SRC-02 + design additions. Design additions defined here: access limits based on contractor and assignment period. Field types, required status, defaults, and action order are implementation proposals.

Scope: FR-P08 / Main display pattern: **Guard shared by all patterns**. Service boundary: `jobs.get, session.get`.

**Initial view and prerequisites**: Applies to every route and Repository operation accessed as a contractor. Display in this order: validate route/conditions → check session scope → fetch the required Queries. Distinguish “not yet loaded” from “zero results.”

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| membershipId / scopeVersion | From session/required | Active role=contractor | Actor |
| jobId / tenantId | Input and mock lookup | Organization/delegation match | Target |
| validFrom / validUntil | Read-only | from<=now<until | Period |
| action | operation enum/required | Role allowlist | Action |

**Steps**

1. Check Membership. Check the company's offer, delegation, and period, and return only the minimum needed data. Recheck immediately before an action.
2. Apply the following business rules to both reads and actions.
   - Live unit values are visible only after acceptance and within the delegation period.
   - After delegation expires, history contains only minimum records of the company's acceptance, decline, and work. Past access does not justify returning all customer data.
   - A cancellation ends the delegation at once: HQ's `jobs.cancel` closes the accepted offer's access window at the cancellation time, as a reschedule does, so the unit leaves the company's scope and the job reads as its history (IR588).
3. Access denial changes no business data. Audit records contain only a denial reason code, with no confidential information. Discard previous Query data when switching sessions.
4. Queries to update: `all previous caches on scope change`.

**Boundary cases and failures**: Reject other companies' jobIds, access at the exact expiry time, units not yet accepted, billing changes, and restriction actions. Never include forbidden data in responses.

**Verification**: Check the traceability entries under AT-P08 (N/E/B and applicable SRC/R01) and the relevant S scenarios.

### DD-P09 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P09 → DD-P09. Source category: Figma-confirmed screen specification (Contractor 04-6/04-7, 2026-10-01).

Scope: FR-P09 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `certificates.list, certificates.getContent, certificates.submit, certificates.requestTraining`. A certificate's uploaded document opens from its row (`certificates.getContent`, IR436).

**Initial view and prerequisites**: Contractor with partner.assign; Team & capacity tab `certifications`.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| membershipId / status / expiringWithinDays | filters | Own technicians; default 60 days | List scope |
| issuedAt / expiresAt | date/required | issuedAt < expiresAt | Renewal |
| number | string/required | 1–64 characters | Certificate number |
| file | DocumentInput/required | PDF/JPEG/PNG ≤ 10 MB, bytes of that type (IR308); an image within the pixel limits (IR389) | Evidence |

**Steps**

1. KPIs Valid / Expiring / Expired / Pending HQ verification; banner names the job an expiring certificate blocks (“renew before then or reassign”).
2. Table: technician, certificate (number, issued), expires, status badge, blocks (job and slot), action (View, Upload renewal, Open assignment →, Request training).
3. Upload renewal opens a centered modal; `certificates.submit` with renewalOf creates a pending_verification certificate. Request training calls `certificates.requestTraining`.
4. Queries to update: `certificates / members.eligible / members.capacity`.

**Boundary cases and failures**: VALIDATION keeps the form; other-company IDs are NOT_FOUND.

**As built (IR277)**: one row per technician and qualification — the certificate on file (its latest, with a pending renewal noted), else the HQ grant without a certificate on file (also while a first upload waits for HQ or after HQ rejected it), else “not held” when a booked job's unit scope needs it. A certificate is “Expiring” within the URL's window (`expiringWithinDays` 30 / 60 / 90, default 60); it blocks the technician's booked jobs that end after it. Upload renewal sends `renewalOf`; a grant or a missing qualification gets a new certificate; Request training needs a certificate on file. Dates are Kuala Lumpur days: Issued on and Expires on stand for the start of those days. Only active technicians can get a new certificate.

**Reminders (BR-P09, IR336)**: the maintenance scheduler sends each contractor admin (partner.assign) an in-app reminder 60, 30 and 7 days before a valid certificate expires — each once, and only the latest one reached when HQ approved the certificate late. None goes for a certificate that waits for HQ, was rejected, has expired or was replaced by a valid renewal, or for a technician who left. A pending renewal does not stop them. The notification reads “Certificate expiring — <technician> · <certificate>”, “Expires <date>”, and opens this tab.

**Verification**: Check the traceability entries under AT-P09 (N/E/B).

### DD-P10 Details

**Source mapping**: SRC-06 BIZ-12, BIZ-21 → FR-P10 → DD-P10. Source category: Figma-confirmed screen specification (Contractor 06-1/06-2, 2026-10-01).

Scope: FR-P10 / Main display pattern: **UI-LIST / UI-DETAIL**. Service boundary: `payouts.list, payouts.query, rateCards.list, jobs.get, units.get, jobs.list`.

**Initial view and prerequisites**: Contractor Membership; route `/partner/payouts?statementId=` (latest approved statement by default).

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| period / status | filters | YYYY-MM; approved/paid | List scope |
| lineId / topic | required on question | amount/deduction/missing_job/other | Question target |
| message | string/required | 1–2000 characters | Question |

**Steps**

1. KPIs (jobs paid, gross, deductions, net payable with pay date) from the selected statement; statements list with status badges.
2. Lines table: job (link to job history), work, accepted date, status, amount; deductions negative with reason; jobs in review listed as “Not included · next statement” (jobs.list status submitted; the job label of a line comes from jobs.get and, while the delegation is open, units.get — IR218). Rate card version from `rateCards.list`. Download PDF (demo).
3. Ask HQ opens a centered modal; `payouts.query` adds an open question and a job-history note.

**Boundary cases and failures**: Draft or other-company statements are NOT_FOUND. Network failure keeps the message for retry.

**Empty and filtered (IR584)**: Without statements the list reads “No statements yet — A statement appears here once HQ approves your first one.” and the detail “No statement to show”. A period or status that matches nothing reads “No statements — No statement matches these filters.”, and “Clear the filters” beside the filters removes period and status, as on HQ's payouts tab. The bank account row reads “set by HQ” (no DTO field).

**Statements (BR-P10, IR341)**: HQ's drafts of the month that ended are generated on the 1st by the billing scheduler; the contractor sees a statement once HQ approves it.

**Verification**: Check the traceability entries under AT-P10 (N/E/B).

### DD-P11 Details

**Source mapping**: SRC-06 BIZ-12 → FR-P11 → DD-P11. Source category: user request 2026-10-13 (DEC-76, IR416) and 2026-10-24 (DEC-79, IR461); Figma Contractor row 08 (08-1…08-4).

Scope: FR-P11 / Main display pattern: **UI-LIST / UI-FORM**. Service boundary: `partnerUsers.list, partnerUsers.save, partnerUsers.remove, partnerUsers.resendInvite`.

**Initial view and prerequisites**: Contractor Membership; sidebar Users (`/partner/users?status=`), shown to contractors only.

| Field | Type / required | Default / constraints | Purpose |
|---|---|---|---|
| displayName | string/required when adding | 1–120; the person's name | Identity |
| email | string/required | Valid address, ≤ 254, unique per company (case-insensitive) and one person per address (another use → `errors.email_taken`; a person this tenant removed is taken back, IR462); fixed once added | Sign-in |
| partnerRole | enum/required | contractor / technician; fixed once added | Role |
| accessUntil | Instant / technicians only | Required when adding a technician: after now and at most a year ahead (the web takes a Kuala Lumpur date, the end of that day, and offers three months ahead); kept while disabled | Access period |
| status | enum | invited (= not signed in yet, read-only) / active / disabled | Access |
| reason | string | 1–1000; required on every change after the adding | Audit |
| lastSignInAt | Read-only | null = never signed in | Activity |

**Steps**

1. `partnerUsers.list` (status filter in the URL) shows name, e-mail, role, status, access until and last sign-in; the caller's row is marked “You” and has no actions; an account whose access end has passed (business clock) reads “Access ended”, also before the first sign-in, and offers only Access (technicians) and Remove.
2. + Add user opens a centered dialog (name, e-mail, role Contractor/Technician, a technician's access end) → `partnerUsers.save` without id creates the person, the membership (a technician: external, the technician permissions, no unit scope; a contractor: the company's organization scope) and the row `invited`; the sign-in service opens the account and e-mails the link to set the password (IR461). The first sign-in makes the row `active`. A contractor or technician that HQ adds as a new person (DD-A03) is listed the same way.
3. Not signed in yet: Resend set-up e-mail (`partnerUsers.resendInvite`; at most every 5 minutes per user, sooner → RATE_LIMITED `errors.invite_recently_sent` with the seconds to wait, IR423), Access (technicians) and Remove (reason → `partnerUsers.remove`; the sign-in account is turned off).
4. On an account: Access (technicians: a new access end and a reason → `partnerUsers.save` with `accessUntil`), Disable / Enable (reason → `partnerUsers.save` with status; the sign-in account is turned off / on) and Remove (reason → `partnerUsers.remove`; the membership ends now and the sign-in account is turned off).

**Boundary cases and failures**: Duplicate e-mail → VALIDATION (fieldErrors.email, input kept); an address someone with access holds → VALIDATION `errors.email_taken` (a person removed here is added again instead, IR462). A refused add or change takes the focus to the first field to fix, and a field the Core API refuses shows its message under that field as well as in the toast (IR620); a changed e-mail or role → VALIDATION `error.immutable`; an access end in the past or more than a year ahead → VALIDATION `accessUntil=error.range`. The own account → CONFLICT `errors.own_account`; the last active contractor → CONFLICT `errors.last_contractor`; a technician with an active assignment → CONFLICT `errors.technician_booked` on Disable, Remove or a shorter access end (reassign first, IR421); enabling or resending after the access end → CONFLICT `errors.access_expired` (set a new access end first); an account whose access HQ revoked → CONFLICT `errors.revoked_by_hq` on a new access end or Enable, and adding its person again → VALIDATION `email` `errors.revoked_by_hq` (the row shows “Access ended by HQ” and offers only Remove, “Only HQ can give the access back”; DEC-83, IR508); a 31st account added to the company within 24 hours → RATE_LIMITED `errors.too_many_accounts` with the seconds to wait (IR464); a stale version → CONFLICT, the list refetches. Technician sessions have no Users item; the direct URL shows Page unavailable (FORBIDDEN). The list marks such a technician (`booked`, IR432): the row offers no Disable or Remove and says “Has an assigned job — reassign it first” beside the Access action.

**Verification**: Check the traceability entries under AT-P11 (N/E/B).

0.9.0 correction contracts: Read the [Strict Review Correction Contracts](strict-review-contracts.md) and [Per-Operation Version Contract](write-version-catalog.csv) together.

Additional contracts: every IR in the [Re-review Correction Contracts](review-resolution-contracts.md) applies, the newest included. They take priority over older text on the same topic; follow IR72 for conflict precedence.

0.14.0: Under IR25, get the pre-acceptance address from the unit's installation property. After expiry, freeze only report presence and acceptance state for report display.

0.15.0: Apply IR30 to DD-P01 unit severity, IR29 to DD-P05 completion time, and IR31 to the ban on self-approval of jointly edited versions.

Apply IR34 to job-list and jobs.list sorting. When URL sort is absent, use status:asc. Changing the selection discards cursor, keeps filters, and fetches page one of a new snapshot. As built the contractor job list offers status and deadline in both directions and unit urgency (most urgent first); the schedule defaults to status and the history to the latest event (DD-P03, DD-P07).
