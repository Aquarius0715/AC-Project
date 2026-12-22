# AC Project Frontend Development Documents

Version: 0.633.0 / Created: 2026-09-14 / Updated: 2026-11-13 / Status: Draft for review / Language: English

These documents cover a clickable frontend demo (1A) for monitoring, controlling, maintaining, and managing contracts for Split Unit AC. The 1A specification covers frontend design only; API specifications, HTTP contracts, databases, server processing, and production operations are not 1A inputs, and the frontend defines replaceable interfaces for them. The production backend and network are designed separately as PROPOSED targets on AWS (DEC-68, IR117) in the [backend architecture](02-design/backend-architecture.md) and [network architecture](02-design/network-architecture.md) (IR116). Application implementation is also outside the scope of this documentation work. As built, the application is implemented in `service/` against the Core API, and the documents describe it (see the implementation status below).

Document authors and final decision makers for the 1A specification: **Masaki Kitano and Yuma Wakai**. See [DEC-12](00-prepare/internal/decision-record-2026-09-16.md) for decisions on the mock demo scope and business rules. People and external reviewers perform the final check before deployment.

## Reading order

| Order | Document | Purpose |
|---|---|---|
| 1 | [PrepareDocument (for the company)](00-prepare/PrepareDocument.md) | Organize and analyze the company's original requirements and explain how to apply them to the frontend |
| 2 | [Common requirements](01-requirements/common.md) | Business boundaries, nonfunctional requirements, and permissions for all roles |
| 3 | Requirements by role: [Client](01-requirements/client.md) / [Contractor](01-requirements/contractor.md) / [Technician](01-requirements/technician.md) / [Administrator](01-requirements/admin.md) | Requirement IDs, priorities, and acceptance criteria |
| 4 | [Common detailed design](02-design/common.md) | Display data, replaceable interfaces, state transitions, and mock design |
| 5 | Detailed design by role: [Client](02-design/client.md) / [Contractor](02-design/contractor.md) / [Technician](02-design/technician.md) / [Administrator](02-design/admin.md) | Screens, input, processing, permissions, and error cases |
| 6 | [Common UIUX specification](03-uiux/UIUXSpecification.md) / [Screen catalog](03-uiux/screen-catalog.csv) / [Component contracts](03-uiux/component-contracts.csv) | Libraries, state management, tokens, accessibility, routes, tabs and URL state per screen |
| 7 | [Agentic SDLC](04-agentic-sdlc/README.md) | Agent responsibilities, gates, and handoff contracts |
| 8 | [Reference design analysis](00-prepare/reference-design-analysis.md) / [Frontend input/output contracts](02-design/implementation-contracts.md) / [Operation catalog](02-design/operation-catalog.csv) | Visual values from the source and detailed input/output definitions |
| 9 | [Verification plan](04-agentic-sdlc/verification.md) / [Traceability matrix](00-prepare/traceability.csv) | Check the links from requirements to design and tests |
| 10 | [Backend architecture](02-design/backend-architecture.md) / [Network architecture](02-design/network-architecture.md) | Production target (PROPOSED; AWS, Stripe and HQ company-network access per DEC-68 / IR117): BFF, Core API modules, data, IoT, integrations, zones and traffic flows; not Phase 1A acceptance inputs (IR116) |
| 11 | [Backend Go design](02-design/backend-go-design.md) / [Database design](02-design/database-design.md) / [db/schema.sql](02-design/db/schema.sql) / [Operation persistence map](02-design/operation-persistence-map.csv) / [Load test](02-design/load-test.md) | Production target implementation (PROPOSED): Go + Echo service layout, request pipeline, workers, tests; PostgreSQL schemas, constraints, RLS, partitions, migrations (IR118) |
| 12 | [Container design](02-design/container-design.md) / `compose.yaml` | Everything runs in Docker: images, Dockerfile standards, Compose profiles with local stand-ins for AWS services, ECS Fargate runtime (IR119) |
| 13 | [Service contracts](02-design/service-contracts.ts) / [Deterministic contracts](02-design/deterministic-contracts.md) / [Strict review contracts](02-design/strict-review-contracts.md) / [Review resolution contracts](02-design/review-resolution-contracts.md) (the IR log) / [Write version catalog](02-design/write-version-catalog.csv) / [Query catalog](02-design/query-catalog.csv) / [API description](02-design/api/swagger.json) / [Demo fixture](04-agentic-sdlc/fixture-contract.json) | The binding contracts behind the documents above: types, the D / SR / IR rules (the newest IR applies, IR72), the expected version of each write, the filters and sorts of each list, the REST API generated from the handlers, and the fixture the tests and the local stack load |
| 14 | [Test checklist](06-test/README.md) | Every test of the repository (Go, Vitest, E2E, iOS, load, static checks) with its last result, the run it comes from, and the coverage; `scripts/test_checklist.py` writes it |

The four main document types are PrepareDocument, requirements, detailed design, and the UIUX specification. Requirements and design are split into four roles. Shared information is in separate files to avoid duplication. Agentic SDLC documents support execution; they are not a fifth product specification.

## Document conventions

- Sources are grouped as "company original SRC-06," "production policy SRC-02," "reference mock observations SRC-05/04," and "added design details." Content from the company's original text does not mean that its details have been approved.
- `PROPOSED`: A reversible design proposal chosen in these documents. Normal demo implementation may proceed. Record any changes in the decision log.
- `OPEN`: A business decision by a person or an external specification is still pending. Do not proceed with dependent production processing. Mock work may proceed with its assumptions stated clearly.
- `MUST` / `SHOULD` / `MAY`: Required / recommended / optional. Both P0 and P1 must be completed for 1A; implement P0 first. P2 covers production and future extensions.
- ID prefixes: `FR-C/P/T/A` = the four roles; `FR-X` = common; `NFR` = nonfunctional; `DD` = design; `UX` = common UI; `AT` = acceptance test; `DEC/OPEN` = decisions/open issues.
- Each role requirement row is one verification unit. Assign its acceptance criteria an `AT-*` ID based on the ID at the start of the row (for example, FR-C01 → AT-C01). S01–S08 are additional checks across roles.
- When specifications disagree on the same issue, follow the precedence table in [IR72](02-design/review-resolution-contracts.md#ir72-specification-priority--rev18-029). Report a document defect instead of choosing a rule during implementation.
- Precedence: latest production instructions confirmed in the original records → company original SRC-06 → requirements organized from that original → production policies whose original records are missing (such as the four roles; retained as the current basis where reversible, with company confirmation tracked in OPEN-10) → common contracts and role designs. Reference mocks are visual design references. Record affected IDs instead of silently overwriting conflicting content.
- A blank approver field means no approval has been given. The earlier original instructions for SRC-02 are not included; see their [confirmation status](00-prepare/sources/production-instructions.md). Implementation, test, and review agents must not grant business approval themselves.

## Change management

Keep the original requirement IDs. Update the PrepareDocument decision table, affected requirements and designs, traceability matrix, and acceptance criteria together in the same change. Do not reuse retired IDs. Record evidence using the [artifact templates](04-agentic-sdlc/templates/artifacts.md).

Current approver: not assigned / Implementation: built in `service/` (see `README.md` at the repository root); the application's unit, integration and end-to-end tests run in CI (container design §6). Where these documents and the implementation differed, the documents were brought to the implementation on 2026-11-24. Document consistency checks and application acceptance tests are separate activities.

0.5.0 (2026-09-15): Organized 26 items from the [company original](00-prepare/sources/company-requirements-original.txt) and revised the common and four-role requirements, detailed designs, and UIUX specification. The [company requirement map](00-prepare/company-requirement-map.csv), [requirement origins](00-prepare/requirement-origins.csv), and [traceability matrix](00-prepare/traceability.csv) show the original text, added design details, and acceptance criteria. Clarified the display of open windows, poor insulation, allergens, card categories, Scope 2, and the market integration concept. Preserved visual values from the reference HTML/CSS.

Each agent must read the original text and origin table first. Do not treat added design details as company-approved requirements. Use the detailed text, input contracts, and acceptance criteria together. Document structure checks and application behavior checks are separate. Application tests have not been run.

0.6.0 (2026-09-15): Defined input/output, read, commissioning, manual payment entry, and restriction release contracts in detail, bringing the total to 117 operations. Reworked acceptance criteria into concrete inputs and expected results. The traceability matrix covers 182 case bundles, including 10 additional R01 cases. Standardized the execution status schema, specification baseline, and reassessment after changes. The [production instruction confirmation status](00-prepare/sources/production-instructions.md) separates missing original instructions from design interpretations. Application tests have not been run.

0.7.0 (2026-09-16): Rewrote 147 rows of acceptance criteria (AT-N/E/B) across four roles as pairs of fixture values and observable expected results, and introduced subcase numbers ①②…. Added `automations.fire` (the write contract for firing automations) and `jobs.resumeHold/resumeRework`, bringing the total to 119 operations. Defined source labeling rules in PrepareDocument §2 and reassessed FR-T02 and FR-A07. Split precedence rules by whether original records exist, and registered the separate contractor role as OPEN-10. Added the canonical role identifier table (DDC-08 §5), centralized common agent definition rules (SDLC README §7), and documentation gate records (`04-agentic-sdlc/runs/`). Application tests have not been run.

0.8.0 (2026-09-16): Addressed 36 strict review findings. Detailed 1A authorization, trigger arbitration, restriction recovery, payment attempts, numbers, states, and safe display rules in the [deterministic contracts](02-design/deterministic-contracts.md). Added [canonical DTOs](02-design/service-contracts.ts), 131 operations, 47 screens, and Component/Query contracts. Fixed conflicts between acceptance criteria and the source documents. AT-FIX-001–036 are additional test plans, not application execution results.

The current English translation baseline is [TRANSLATION-EN-2026-09-17](04-agentic-sdlc/runs/TRANSLATION-EN-2026-09-17/spec-manifest.json), based on specification 0.21.0. DOC-0.21.0 retains its original review and hashes; its approval does not approve the translated file contents. See the [translation record](04-agentic-sdlc/runs/TRANSLATION-EN-2026-09-17/progress.md) for translation checks and review status. DOC-0.7.0–0.20.0 are historical records and must not be used as current implementation input (DOC-0.18.0 has no baseline; DOC-0.19.0 and DOC-0.20.0 failed independent G1; IR75). Run both `python3 docs/tools/validate_documents.py` and `python3 docs/tools/check_review_regressions.py` for verification (IR73). A self-review by the document editor is separate from G1 approval by another reviewer. Production connection is NOT READY until the D11 artifacts are finalized.

0.9.0 (2026-09-16): Added corrections for 21 findings from STRICT-DOC-0.8.0. The user approved three items on 2026-09-16: periods, offset failures, and contract editing under restrictions. G1 is pending; approval of an earlier version does not carry over. See the [correction contracts](02-design/strict-review-contracts.md).

0.10.0 (2026-09-16): Added eight design re-review findings to SR22–29 and fixed eight more findings from repeated checks. Kept approved SR17–19. Performed static document checks and scenario checks. Application implementation and behavior tests are not completion criteria for this work. Independent G1 approval is recorded separately.

0.11.0 (2026-09-16): Defined 17 items in the [review resolution contracts](02-design/review-resolution-contracts.md). Explicitly deferred one long-term memory capacity item as a possible additional requirement. Fixed six more findings during the self-review after the changes. Added the [24-case acceptance plan](04-agentic-sdlc/acceptance-resolution.csv) to the traceability matrix. Independent G1 is pending.

0.12.0 (2026-09-16): Fixed eight re-review findings. Clarified the full scope of restrictions and advance-notice recipients, acceptance retries, sorting of limited projections, reminder previews, accumulation at the start of each minute, saving measurements/inspections, and Fact evaluation. Added an [acceptance plan](04-agentic-sdlc/acceptance-convergence.csv).

0.13.0: Fixed five re-review findings about public job projections. The [acceptance plan](04-agentic-sdlc/acceptance-projection.csv) tracks list search/counts, history after expiry, summaries, and access expiry during pagination. Application tests have not been run.

0.14.0: Applied user decisions on installation property addresses and report status after expiry. Fixed job summary conditions, access to stop reasons, reason entry when saving models, and operation counts. Application tests have not been run.

0.15.0: Fixed independent review findings IRV-001–006. Aligned summary acceptance tests, address descriptions, and current handoff references. Clarified completion timestamps, equipment alert severity, and the rule against approving a report that the approver helped edit. See the current runs for decision evidence. Application tests have not been run.

0.16.0: Fixed job filters, the audit retrieval path, correlation ID search, and Page count descriptions after re-review. Applied the user's answers: two permission types, and business order as the default sort order. See the [gate record](04-agentic-sdlc/runs/DOC-0.16.0/gate-G1.yaml) for this version's G1 result. The earlier DOC-0.15.0 pass does not carry over to this version.

The 0.16.0 decision records are retained in [runs/DOC-0.16.0](04-agentic-sdlc/runs/DOC-0.16.0/review.md) as records of that version.

0.17.0 (2026-09-16): Applied an independent review by another AI (FRV-001–025: 2 CRITICAL, 8 MAJOR, 15 MINOR). Defined the release-request entry path and release idempotency, demo clock jumps and session lifetime, transport/network failure injection, customer-created job expiry, archived resource visibility, the population used for customer counts, 1h/24h presets, private fields in role projections, Sensor creation on Device registration, display formats, translation fallback, and rendering exceptions in [IR35–44](02-design/review-resolution-contracts.md). Added SCR-X-not-found and nine Component contracts (48 screens, 66 Components). Adopted design proposals are in [DEC-19–24](00-prepare/internal/review-decisions-017.json) (PROPOSED, reversible). See the [review report (13 items)](04-agentic-sdlc/runs/DOC-0.17.0/review.md), [decision table](04-agentic-sdlc/runs/DOC-0.17.0/traceability-matrix.csv), and [15-case acceptance plan](04-agentic-sdlc/acceptance-review-017.csv). The check after the changes was a self-review by the same agent that made them. Independent G1 remains pending, as stated in the [gate record](04-agentic-sdlc/runs/DOC-0.17.0/gate-G1.yaml). Application tests have not been run.

0.18.0 (2026-09-17): Applied strict review findings REV18-001–048 (2 BLOCKER, 4 CRITICAL, 24 MAJOR, 16 MINOR, 2 QUESTION). Defined the liveness simulator, operations under restrictions, derived equipment connection states, Offer expiry, technician viewing/work windows, KPI navigation and allowed URL keys, count definitions, lifestyle patterns, consent withdrawal, trigger paths, session extension, cancellation tables, FORBIDDEN/NOT_FOUND displays, notification lists, a single payment finalization path, demo-only operations, non-RTO displays, unassigned spaces, energy-saving baselines, contact hours, voice matching, Alert recovery, starting device operations, negative-value displays, demoSeed, holidays, change events, specification precedence, and validator mutation tests in [IR45–74](02-design/review-resolution-contracts.md). There are 137 operations, 48 screens, and 67 Components. Adopted design proposals are in [DEC-25–41](00-prepare/internal/review-decisions-018.json) (PROPOSED, reversible). See the [findings](04-agentic-sdlc/runs/DOC-0.18.0/review.md) and [48-case acceptance plan](04-agentic-sdlc/acceptance-review-018.csv). Work stopped during the corrections; no self-review or baseline creation was completed (the [gate record](04-agentic-sdlc/runs/DOC-0.18.0/gate-G1.yaml) is not_evaluated; IR75). Version 0.19.0 continued the unfinished work. Application tests have not been run.

0.19.0 (2026-09-17): Applied independent review findings REV19-001–042 for the interrupted DOC-0.18.0 working tree (1 BLOCKER, 3 CRITICAL, 16 MAJOR, 20 MINOR, 2 QUESTION; 037 was found in the self-review after changes, and 038–042 in a full check of acceptance preconditions requested by the user). Defined the handoff baseline and validator fixes, technician screens before the work window (work-not-started), simulator copy conditions, admin dashboard energy-saving forecasts (energyForecast), consistent session-extension rules, negative values on C06, regex-based detection of outdated wording, return routes after login, display during refetch, initial consent records, seed changes for KPI acceptance tests, responses to expired Offers, reason length limits, MRV display mappings, work-window end notices, demoSeed normalization, schedule updates on reassignment, interpretation of acceptance Given clauses and seed changes, and failure codes for starting technician work in [IR75–93](02-design/review-resolution-contracts.md). There are 137 operations, 48 screens, and 69 Components. Adopted design proposals are in [DEC-42–53](00-prepare/internal/review-decisions-019.json) (PROPOSED, reversible). The user settled the energy-saving forecast calculation (DEC-44) and work-window end behavior (DEC-50) on 2026-09-17. See the [review report](04-agentic-sdlc/runs/DOC-0.19.0/review.md), [decision table](04-agentic-sdlc/runs/DOC-0.19.0/traceability-matrix.csv), and [42-case acceptance plan](04-agentic-sdlc/acceptance-review-019.csv). The check after corrections was a self-review in the same session. The later independent G1 by another agent failed (12 MAJOR, 17 MINOR, 2 QUESTION), as shown in the [decision record](04-agentic-sdlc/runs/DOC-0.19.0/independent-g1/review.md). Version 0.20.0 addressed these findings. Application tests have not been run.

0.20.0 (2026-09-17): Applied independent G1 findings by another agent for DOC-0.19.0 (G1-001–031: 12 MAJOR, 17 MINOR, 2 QUESTION; result FAIL). Defined authorization column qualifiers and technician write conditions, business event notifications, restriction cancellation and releaseIntent, acceptance fixture invariants and input objects, demo data for allergen observations and possible-cause Alerts, air-condition guidance, the set of inspection components and submission validation, concrete common acceptance values for AT-X01–X07, and corrections to expected results in earlier acceptance plans in [IR94–102](02-design/review-resolution-contracts.md). There are 137 operations, 48 screens, and 69 Components. Adopted design proposals are in [DEC-54–59](00-prepare/internal/review-decisions-020.json) (PROPOSED, reversible). See the [review report](04-agentic-sdlc/runs/DOC-0.20.0/review.md), [decision table](04-agentic-sdlc/runs/DOC-0.20.0/traceability-matrix.csv), and [31-case acceptance plan](04-agentic-sdlc/acceptance-review-020.csv). Independent G1 reassessment was FAIL (1 MAJOR, 4 MINOR), as shown in the [decision record](04-agentic-sdlc/runs/DOC-0.20.0/independent-g1/review.md). Application tests have not been run.

0.21.0 (2026-09-17): Fixed independent G1 findings G120-001–005 for DOC-0.20.0. Defined the A12 continuous 60-second boundary, notification types and severity, allergen observation change events, and the scope version at creation for notification fixtures in [IR103–106](02-design/review-resolution-contracts.md). [DEC-60–61](00-prepare/internal/review-decisions-021.json) are reversible demo proposals. Added a [five-case acceptance plan](04-agentic-sdlc/acceptance-review-021.csv) and [correction report](04-agentic-sdlc/runs/DOC-0.21.0/review.md). See the [gate record](04-agentic-sdlc/runs/DOC-0.21.0/gate-G1.yaml) for the latest independent G1 result, which is separate from the self-review. Application implementation and behavior tests have not been run.

0.22.0 (2026-10-01): Reflected the Figma wireframes confirmed by the user as the final screen specification (IR107–IR112). Permissions became 38 Read/Write/action values; Access & roles covers HQ/contractor/technician only and client accounts moved to Customers & units › Users (FR-A17). Client locations are read-only except rename; alert policies are customer-owned and attached by units with an HQ default policy, and the Air quality policies page is merged into Alert policies (FR-A12). Client ventilation is a manual log. Added FR-C14–C18 (group control, customer alert policies, report export, confirm & rate, filter care), FR-P09–P10 (certificates, payouts; Overview dashboard and `/partner/jobs`), FR-T13–T15 (QR/check-in, parts & refrigerant & time on site, sign-off), FR-A17–A23 (client users, CSV import, warranty, firmware campaigns, contractor register, SLA, payouts), and FR-X08 (two-step verification). 189 operations, 49 screens, 82 requirements. Shared “Page unavailable” for 403/404; 1920×1080 layouts, centered modals, and search-select filters (UX-08a).

0.23.0 (2026-10-02): Maintenance scheduling across the four roles (IR113, DEC-63/64). Clients give 3 preferred times; HQ books one of them or proposes another time that the client accepts or declines (with new times); partner offers carry a fixed agreed visit time and contractors can propose another time through HQ; technicians accept new assignments (受領) or report they cannot make the time; every job shows its origin (Client request / Periodic plan). The Figma “(proposal)” screens were confirmed and integrated as normal spec (FR-C14–C18, FR-P09–P10, FR-T13–T15, FR-A17–A23, FR-X08 unchanged). 197 operations, 49 screens, 82 requirements. The clickable demo in `web/` implements the same flow with a shared mock store (`web/lib/jobs.ts`).

0.24.0 (2026-10-06): Closed the three gaps found by the use case diagrams (DEC-65, IR114). Client owners list users, invite members, and resend invites at `/customer/users` (new FR-C19 / DD-C19 / SCR-C19); clients add coordination notes to open jobs (`jobs.addNote`, Client 07o/07p); HQ classifies “Report a problem” follow-ups as rework or a new request (`jobs.classifyFollowUp`, Admin 06-17/06-18). 83 requirements, 50 screens, 197 operations.

0.25.0 (2026-10-07): Consistency check across the Figma Use Cases, User Flows and wireframes and these documents (DEC-66, IR115). Admin dashboard billing figures and the Energy analysis link need billing.read / energy.read (no *.manage names remain); default-policy rule switching in the customer app is owner-only (FR-C15); follow-up classification traces to FR-A06; tab contracts for SCR-T01/T04/A04/A06/A08/A15/A16/C08/C09/A02/P06 and the `orgId` key follow Figma. 83 requirements, 50 screens, 197 operations (unchanged).

0.26.0 (2026-10-07): Fixed the frontend stack to Next.js (App Router), which becomes the BFF in production, and added the production [backend architecture](02-design/backend-architecture.md) (modular monolith Core API for the 197 operations, IoT / scheduler / notification / export workers, data stores, events, integrations, NFR targets) and [network architecture](02-design/network-architecture.md) (zones, public endpoints, traffic flows, field connectivity, edge protection, certificates, DR) — DEC-67, IR116. Phase 1A scope and counts unchanged.

0.27.0 (2026-10-07): Production target decisions (DEC-68, IR117): AWS (ap-southeast-5 primary, ap-southeast-1 DR) with a component-to-service mapping, Stripe Checkout for payments, the HQ admin app only on `admin.<domain>` from the company network, retention periods, launch / design capacity (3,000 / 20,000 units), and customer office firewall requirements. AC interface, WhatsApp provider, payout rail and SIM provider remain open. Phase 1A scope and counts unchanged.

0.28.0 (2026-10-07): Backend implementation design in Go + Echo ([backend Go design](02-design/backend-go-design.md)) and database design ([database design](02-design/database-design.md), executable [db/schema.sql](02-design/db/schema.sql), 12 schemas, RLS, partitioned telemetry and audit) — DEC-69, IR118. The schema was applied to PostgreSQL 16 and the core request pipeline was compiled and tested against it. Phase 1A scope and counts unchanged.

0.29.0 (2026-10-07): Everything runs in Docker ([container design](02-design/container-design.md), DEC-70, IR119): `web/Dockerfile` (Next.js standalone, distroless, read-only), backend image design (Go 1.25, distroless static, healthcheck subcommand), repository-root `compose.yaml` with profiles demo / infra / schema / backend / full / obs / stripe and local stand-ins for AWS services. The demo and infra profiles were started and checked. Phase 1A scope and counts unchanged.

0.656.0 (2026-11-16): IR813: an alert's Book cleaning opens Filter care on that AC.
0.655.0 (2026-11-16): IR812: a demo alert's evidence names its metric and comparison in words (Heartbeat gap at or above its alert threshold).
0.654.0 (2026-11-16): IR811: from Turn off running ACs, one link opens an after-hours rule with the same ACs.
0.657.0 (2026-11-16): IR814: a customer pins ACs to the Overview from their pages (this browser only).
0.658.0 (2026-11-16): IR815: Energy & cost opens on the AC that used the most in the period.
0.791.0 (2026-12-04): IR985: a write whose answer was lost is made once when it is sent again.
0.792.0 (2026-12-04): IR986: the first minute after midnight counts in today's period.
0.793.0 (2026-12-04): IR987: a test opens the screens in every display language at three widths.
0.868.0 (2026-12-10): IR1061: the ESP32 firmware connects to staging's broker with its own certificate (a git-ignored device_tls.h), and its Wi-Fi and broker logins leave the repository (git-ignored secrets.h).
0.873.0 (2026-12-22): IR1066: the December dependency updates; vite 8.4.5 fixes a critical advisory of the development tools, the workflows use Playwright 1.66.1's image, and Base UI stays at 1.9.0.
0.872.0 (2026-12-17): IR1065: the customer app offers the AI explanation on the home page and on each AC, with rules and data of its own, only where LLM_FOR_CUSTOMERS is set.
0.871.0 (2026-12-17): IR1064: HQ's Overview and unit pages offer an AI explanation of their data in the four display languages, written by a language model the operator runs (LLM_BASE_URL, LLM_MODEL); not offered without one.
0.870.0 (2026-12-15): IR1063: the test environment's containers are recreated by hand only through `deploy.sh compose`; each deployment writes the broker-logins and web-edge directories into its environment file, and `deploy.sh status` reports a broker reading another password file.
0.867.0 (2026-12-10): IR1060: staging's own broker for the real ESP32 nodes on port 8883, with mutual TLS (device CA, one certificate and topic set per node); deploy/test/device-certs.sh.
0.865.0 (2026-12-09): IR1058: an HQ IoT device says its IoT model, its aircon model and where it is installed (customer, property, room, unit), each linked.
0.863.0 (2026-12-09): IR1056: a search starts empty: a press empties a search select (the choice stays its placeholder) and selects a search box's words.
0.864.0 (2026-12-09): IR1057: reads are limited per member (1200 a minute) and the Core API for the iOS apps per address (20 a second).
0.862.0 (2026-12-09): IR1055: search selects: the Admin energy demo's baseline, the last growing list on a native select.
0.855.0 (2026-12-09): IR1048: search selects, step 6: the Technician devices and parts, and the Preferences time zone.
0.854.0 (2026-12-09): IR1047: Escape on a search select with its list closed keeps the choice and closes the dialog.
0.861.0 (2026-12-09): IR1054: the images from other registries are pulled in a step of their own before the stack starts, and every pull and push is tried again when it fails.
0.860.0 (2026-12-09): IR1053: staging's job `publish` tries the push of an image again when the registry refuses the first push of a new image.
0.859.0 (2026-12-09): IR1052 (DEC-115): staging on its own domain: https host names through a Cloudflare Tunnel behind Cloudflare Access (an e-mail list), and the lab's broker through a second tunnel with an Access service token (broker-link).
0.858.0 (2026-12-09): IR1051: staging's images are built on GitHub and pulled from GitHub Container Registry, as its VPS (3 GB) cannot build them.
0.857.0 (2026-12-09): IR1050 (DEC-114): a staging environment on a VPS beside the lab's test environment, deployed by staging tags and reached only through Cloudflare Zero Trust (WARP to a private address through a tunnel, an e-mail list); its IoT bridge reaches the lab's broker through a second tunnel.
0.856.0 (2026-12-09): IR1049: search pickers in the iOS apps (the Technician app's parts catalog and device units).
0.851.0 (2026-12-08): IR1044: the Technician UI test waits for a chosen device filter instead of reading it at once.
0.853.0 (2026-12-09): IR1046: search selects, step 5: the Customer screens (overview, energy, air quality, alerts, maintenance, automations, installations).
0.852.0 (2026-12-08): IR1045: search selects, step 4: the Partner screens (team, certifications, jobs, history, payouts).
0.850.0 (2026-12-08): IR1043: search selects, step 3: the other Admin screens (overview, energy, MRV, offsets, billing, contracts, restrictions, automation, access, audit).
0.849.0 (2026-12-08): IR1042: search selects, step 2: the Admin units, jobs, devices and alerts screens.
0.848.0 (2026-12-08): IR1041: every dropdown over a list that grows becomes a search select; step 1, the shared search select (groups, details, accents, forms).
0.847.0 (2026-12-08): IR1040: a web request waits up to 5 seconds for the session store to come back while a deployment replaces it.
0.846.0 (2026-12-08): IR1039: the web group update of 8 December (sonarjs' test-file rule for test files, charts measured by their layout size).
0.845.0 (2026-12-08): IR1038: the session store keeps the sessions when a deployment replaces it (Valkey's volume).
0.844.0 (2026-12-07): IR1037: the payouts filter E2E test passes on WebKit (it chooses again until the URL follows).
0.843.0 (2026-12-07): IR1036: the upgrade test counts only the readings the platform keeps (the 35-day sensor readings no longer fail it).
0.842.0 (2026-12-06): IR1035: the look of the HQ energy screen is compared over a past period; the checklist is rebuilt from the latest runs.
0.841.0 (2026-12-06): IR1034: the unit edit E2E test passes on WebKit (the date is emptied before it is filled again).
0.840.0 (2026-12-06): IR1033: the checklist accepts the DAST alerts that need no fix, each with its reason.
0.839.0 (2026-12-06): IR1032: the E2E test of a Saturday without hours takes a Saturday no visit reaches.
0.838.0 (2026-12-06): IR1031: the device simulator's tests check the kept setpoint's bounds and the readings' swing.
0.837.0 (2026-12-06): IR1030: the proxy's redirects say their body's type, and a plain sign-in visit redirects without a page.
0.836.0 (2026-12-06): IR1029: HSTS on the static files, and the app's address alone redirects without a page.
0.835.0 (2026-12-06): IR1028: the mock fleet's past readings count in the energy figures again.
0.834.0 (2026-12-05): IR1027: the refusals clients, technicians and contractors meet are worded in their language.
0.833.0 (2026-12-05): IR1025: an installation request does not offer an aircon another request names.
0.832.0 (2026-12-05): IR1026: every growing field of the iOS apps keeps its height after a text size change.
0.830.0 (2026-12-05): IR1024: the upload forms refuse an empty file.
0.829.0 (2026-12-05): IR1023: the sensor readings are kept 35 days.
0.828.0 (2026-12-05): IR1022: the check-in QR field keeps its height after a text size change.
0.827.0 (2026-12-05): IR1021: tests for the reads a page can do without.
0.826.0 (2026-12-05): IR1020: the session cookie's cipher fixes its tag length (hardening).
0.825.0 (2026-12-05): IR1019: the contractor's Users page offers no Enable once the kept access end has passed.
0.824.0 (2026-12-05): IR1018: HQ sends no contractor's time that has started to the client.
0.823.0 (2026-12-05): IR1017: HQ's New job form reads a phone number in the contact window as the Core API does.
0.822.0 (2026-12-05): IR1016: the report export starts at the last month that has ended in the user's time zone.
0.821.0 (2026-12-05): IR1015: an assignment whose window has ended is not offered for acceptance.
0.820.0 (2026-12-05): IR1014: HQ's alert policy form is tested at each limit, as the Core API holds them.
0.819.0 (2026-12-05): IR1013: the unit edit E2E test fills the warranty end again until the form counts it.
0.818.0 (2026-12-05): IR1012: tests for the report review versions the mutation run found untested.
0.817.0 (2026-12-05): IR1011: minimatch 11.0.10 for the development tools (Dependabot #8).
0.816.0 (2026-12-05): IR1010: tests for the customer's billing rules the mutation run found untested.
0.815.0 (2026-12-05): IR1009: the iOS check-in test audits the sheet once the location fix is there.
0.814.0 (2026-12-05): IR1008: the minute power samples are kept for a year, their hour sums for seven.
0.813.0 (2026-12-05): IR1007: HQ's payout statements count the jobs paid and pay from midnight.
0.812.0 (2026-12-05): IR1006: the contractor's week shows visits on days without working hours.
0.811.0 (2026-12-05): IR1005: installation requests name their times in the user's time zone.
0.810.0 (2026-12-05): IR1004: midnight is 00:00 in every browser.
0.809.0 (2026-12-05): IR1003: HQ's technicians: a renewed certificate no longer reads as expiring.
0.808.0 (2026-12-05): IR1002: the mutation tests count the contractor's history, and their log lists what no test noticed.
0.807.0 (2026-12-05): IR1001: a warranty claim never adds costs of two currencies.
0.806.0 (2026-12-05): IR1000: temperature settings in steps of 0.1 show no rounding error.
0.805.0 (2026-12-05): IR999: an emptied priority or temperature of an HQ automation policy is an error, not 0; tests of the session, schedule and air limits.
0.804.0 (2026-12-05): IR998: text limits count characters as the API does, in every form.
0.803.0 (2026-12-05): IR997: the checklist after the fifth round of tests; a slow accessibility audit is made again.
0.802.0 (2026-12-05): IR996: both apps' UI tests on iOS 17.5 every week; four text limits count characters as the API does; 42 tests for what the mutation tests found.
0.801.0 (2026-12-05): IR995: three years of data in the load test; indexes, hourly power sums (migration 000017) and quicker job histories, energy figures and notifications.
0.800.0 (2026-12-05): IR994: the checklist after the fourth round of tests.
0.799.0 (2026-12-04): IR993: the iPhone report saves itself, and a sign-off waits for the save.
0.798.0 (2026-12-04): IR992: the E2E tests renew an old sign-in.
0.797.0 (2026-12-04): IR991: the one-time codes next to the current one are accepted.
0.796.0 (2026-12-04): IR990: an identity provider that does not answer ends no session.
0.795.0 (2026-12-04): IR989: a session near its end is kept and signing in again returns to the page; the iPhone app keeps a temperature chosen while the AC is being read.
0.794.0 (2026-12-04): IR988: maintenance plans recur by the day in Malaysia.
0.790.0 (2026-12-04): IR978–IR984: five new kinds of tests (faults, upgrade, the ESP32 program, the look of the screens, mutations), and the two faults they found.
0.789.0 (2026-12-04): IR977: the E2E run has live devices.
0.788.0 (2026-12-04): IR976: E2E tests no longer skip what the stack has.
0.787.0 (2026-12-04): IR975: all of zizmor's audits run on the workflows.
0.786.0 (2026-12-04): IR974: the press test follows the pages' links.
0.785.0 (2026-12-04): IR973: the press test fills in fields and dialogs.
0.784.0 (2026-12-04): IR972: the iOS apps say a step is done once the new state is read.
0.783.0 (2026-12-04): IR971: the E2E control coverage counts lists, dates and files.
0.782.0 (2026-12-04): IR970: the iOS UI test of an undo presses it at once.
0.781.0 (2026-12-04): IR969: a page that cannot reach the server once does not show the demo's values.
0.780.0 (2026-12-04): IR968: the image scan tells a finding from a scanner that failed.
0.779.0 (2026-12-04): IR967: the iOS UI tests wait up to 20 seconds for a screen.
0.778.0 (2026-12-04): IR966: the new security tests are in the test checklist.
0.777.0 (2026-12-04): IR965: the long security tests run every night; the iOS apps were scanned with MobSF.
0.776.0 (2026-12-04): IR964: Go fuzz tests of what reads outside data.
0.775.0 (2026-12-04): IR963: the stack's MQTT broker takes TLS only and limits each client to its topics.
0.774.0 (2026-12-04): IR962: the container images are scanned for known vulnerabilities; the web images run on Node.js 26.14.0.
0.773.0 (2026-12-04): IR961: hostile inputs to every operation; a NUL character or a too large version is a validation error.
0.772.0 (2026-12-04): IR960: the API checks the permission before the input.
0.771.0 (2026-12-04): IR959: every end-to-end run restores the database from its dump.
0.770.0 (2026-12-04): IR958: an end-to-end test presses every button of the pages; a pin that cannot be saved is put back.
0.769.0 (2026-12-04): IR957: the test checklist is in English.
0.768.0 (2026-12-04): IR956: text and icon actions that appear only in some states are 44 px on a touch screen.
0.767.0 (2026-12-03): IR955: end-to-end tests press the saves with the largest effect (contracts, restrictions, access, models and others).
0.766.0 (2026-12-03): IR954: the end-to-end suite runs in Edge and WebKit every night.
0.765.0 (2026-12-03): IR953: the Go tests run with the race detector in CI.
0.764.0 (2026-12-03): IR952: the HQ language E2E test has time for a slow runner.
0.763.0 (2026-12-03): IR951: the load test runs on GitHub's machines by default; it found that services waited for each other's database connections, which is fixed.
0.762.0 (2026-12-03): IR950: the account console opens for the demo accounts; E2E tests for group control and for the customer's confirmation, rating and problem report.
0.761.0 (2026-12-03): IR949: the security sheets filled from DAST run #7: every check passes, and the accepted alerts are tied to their pages.
0.760.0 (2026-12-03): IR948: the E2E tab specs wait for a screen's first tab before they count.
0.759.0 (2026-12-03): IR947: the security sheets filled from DAST run #6 and main's CodeQL state; the accepted alerts are the two Keycloak ones. The coverage sheet has Go's figures.
0.758.0 (2026-12-03): IR946: Keycloak's pages and Swagger UI run without inline code under a strict Content-Security-Policy, and DAST scans the stack over TLS.
0.757.0 (2026-12-03): IR945: every CodeQL alert fixed in the code (log lines, e-mail, request addresses, file paths, the realm file 0600 with Keycloak running as its writer); the nine dismissed ones reopened.
0.756.0 (2026-12-03): IR944: the sign-out form carries a per-session anti-CSRF token, which the logout route checks (DAST "Absence of Anti-CSRF Tokens" fixed, not accepted).
0.755.0 (2026-12-03): IR943: the DAST sheet filled from run #4 (6/6 targets, 121 ZAP rules: 63 passive, 58 active, none with an unaccepted High or Medium); a rule raising several alerts names each target once.
0.754.0 (2026-12-03): IR943: each security sheet lists its tool's check items (CodeQL queries, gosec/ESLint/zizmor/hadolint rules, dependencies, ZAP rules) with a result each; gosec suppressions name their rule.
0.753.0 (2026-12-03): IR942: third DAST run (6/6, no High, Medium alerts accepted), security sheets 12–22 filled, hosted E2E fixes (Malay policy row, filters counted once drawn).
0.752.0 (2026-12-03): IR941: DAST signs each app in again right before its scan (SSO idle 30 min); Keycloak's own header alerts on the identity target accepted.
0.751.0 (2026-12-03): IR940: first DAST run: the portal sends the page CSP, the ZAP image is pulled with retries and a missing report fails the scan, accepted ZAP alerts kept with their reasons.
0.750.0 (2026-12-03): IR939: CodeQL's 56 extended-suite alerts triaged: 2 fixed in the code, 50 false positives, 1 in a test, 2 accepted.
0.749.0 (2026-12-03): IR938: pull requests are gated by the required CI checks instead of a local full check; the iOS UI tests also run on pull requests that change the apps.
0.748.0 (2026-12-03): IR937: a black-box vulnerability scan (OWASP ZAP, dast.yml) of the whole stack on a throwaway GitHub runner, its alerts in the test checklist.
0.747.0 (2026-12-03): IR936: the test checklist has a page for each security test (CodeQL, gosec, ESLint security, zizmor, hadolint, Dependabot, govulncheck, npm audit, secret scanning).
0.746.0 (2026-12-03): IR935: the checklist's test-title patterns no longer backtrack exponentially (CodeQL ReDoS), minimatch is 11.0.8 (Dependabot #7), and Go is 1.26.11 (govulncheck GO-2026-6859).
0.745.0 (2026-12-02): IR934: E2E runs on a GitHub-hosted runner, on each pull request, every night and by hand, instead of the lab server.
0.744.0 (2026-12-02): IR933: the E2E suite counts the controls it operates and the test checklist the requirements its specs name; 75 of the 77 requirements are tested by E2E, up from 56, and new tests raise the controls operated from 30–37 % to 40–51 %.
0.743.0 (2026-12-02): IR932: the E2E suite counts the screens it opens, and new specs open the 10 screens none opened (E2E coverage 100 % of the screens).
0.742.0 (2026-12-02): IR931 (DEC-113): an installation request may name the customer's installed aircons for an IoT device; HQ makes an installation job on each, and a named aircon is not removed or named twice.
0.741.0 (2026-12-02): IR929 (DEC-113): customer owners add properties, floors, rooms and aircons and remove empty ones without history; control still needs an installation request and a contract.
0.740.0 (2026-12-02): IR930: a test checklist lists every test with its last result and the coverage (docs/06-test, scripts/test_checklist.py).
0.739.0 (2026-12-02): IR927 (continued): the UI tests' accessibility audit waits for the light appearance to be drawn, so the next tap is not lost.
0.738.0 (2026-12-02): IR928: the development tools' minimatch moves from 11.0.5 to 11.0.7 (GHSA-cf2h-pxjq-68xw, quadratic compile time for long wildcard patterns).
0.737.0 (2026-12-02): IR927: the iOS coverage runs Swift Testing one test at a time, and the UI tests wait for a tab before tapping it, ending the random check.sh failures.
0.736.0 (2026-12-02): IR926: a read-only contract lists only its own units instead of every unit of the customer unticked.
0.735.0 (2026-12-02): IR925: on HQ's IoT devices, a bound device's unit name opens the unit under its customer.
0.734.0 (2026-12-02): IR924: an offline AC's banner offers Request repair at the top of its page.
0.733.0 (2026-12-02): IR923: HQ's job list says when a request's preferred times are all over and a new time must be proposed.
0.732.0 (2026-12-02): IR922: the customer Overview's four figures sit two by two on a phone, so the ACs start about 400 px higher.
0.731.0 (2026-12-02): IR921: the contractor's ended job shows "not shown after the delegation" as its unit, not the job type.
0.730.0 (2026-12-02): IR920: the technician's device list says it holds the units in scope and that device work needs an assigned job, instead of "your jobs only".
0.729.0 (2026-12-02): IR919: HQ's Emissions tile says its sub-line is the saving against the baseline, or that there is none.
0.728.0 (2026-12-02): IR918: HQ's Energy analysis ranks the scope's ACs by measured energy, each opening its unit.
0.727.0 (2026-12-02): IR917: the opened maintenance request says when its confirmed visit time has passed without a visit, as the list does.
0.726.0 (2026-12-02): IR916: on a phone the opened maintenance request comes before the list instead of about 2000 px below it.
0.725.0 (2026-12-02): IR915: the customer's maintenance list says when a visit time or the preferred times are over, instead of a past "Confirmed …".
0.724.0 (2026-12-02): IR914: HQ's register says why no customer is listed (and points to the matching ACs) instead of "No data".
0.723.0 (2026-12-02): IR913: a new automation's summary names no action before the target AC is chosen, matching its empty setting fields.
0.722.0 (2026-12-02): IR912: HQ's Customers & units search also finds an AC by its name or room, across customers.
0.721.0 (2026-12-02): IR911: the contractor's assignment form quotes the client's request above the technicians.
0.720.0 (2026-12-02): IR910: the contractor job list words a history row's last status ("Assigned") instead of the raw code.
0.719.0 (2026-12-02): IR909: Units & locations shows "Show running ACs (n)" beside the search, opening the running list without the Overview.
0.718.0 (2026-12-02): IR908: the bars of the technician's timeline name the unit instead of the job's short ID.
0.717.0 (2026-12-02): IR907: JobSummary carries the job's symptom, and the technician Overview row quotes it under the title.
0.716.0 (2026-12-02): IR906: the technician job workspace shows the Job & unit card (request, site, access, window) first, above the checklist.
0.715.0 (2026-12-01): IR905: a sensor alert is titled by the rule that raised it ("AC offline", "Dust / filter") instead of "Sensor alert", in every app.
0.714.0 (2026-12-01): IR904: the HQ sidebar names /admin/alerts "Alerts", as the customer app does; the page opens on the alerts, with the policies as a tab.
0.713.0 (2026-12-01): IR903: an AC opened from an alert leads back to the alerts, not to Units & locations.
0.712.0 (2026-12-01): IR902: the contractor Overview warns when technicians' qualifications end within 30 days, so the renewals are uploaded before assignments fail.
0.711.0 (2026-12-01): IR901: the customer Overview has "Find a room or AC…"; Enter opens Units & locations with the search, so a complaint starts from the first page.
0.710.0 (2026-12-01): IR900: Energy & cost's Highest use links each AC to its control screen, so a review ends where the AC is changed.
0.709.0 (2026-12-01): IR899: Units & locations' "Find a room or AC…" stands above both columns, so on a phone it stays above its results (it was about 900 px below them).
0.708.0 (2026-12-01): IR898: the HQ Overview uses up to 1600 px and shows units small beside the figures, so the nine figures fit one row at 1920 px and the dashboard one screen.
0.707.0 (2026-12-01): IR897: Automations puts its schedule suggestions above the rules only when one is shown; "No schedule suggestions yet" waits under the list.
0.706.0 (2026-12-01): IR896: Automations puts the location consent under the list until it matters (granted, withdrawn or a location rule), so a first visit on a phone starts with Create automation.
0.705.0 (2026-12-01): IR895: the contractor Overview's Recent activity puts each time above its line, so the side column no longer wraps each line into four or five.
0.704.0 (2026-12-01): IR894: a schedule's end action takes no value until the customer picks it (choosing Power filled in ON, so an evening "turn off" was saved as power ON).
0.703.0 (2026-12-01): IR893: the contractor's offer shows "Can your team take it?" beside the offer and Accept job first; Decline asks for its reason in its confirmation.
0.702.0 (2026-12-01): IR892: HQ New job's "Next: choose delivery" always opens step 2 (it did not open when the new job's detail was on screen before the dialog handed the job over: 2 of 5 tries).
0.701.0 (2026-12-01): IR891: HQ Maintenance jobs fits a 1280 px screen: the stage counts and the client's preferred times no longer scroll sideways, so Use this time is not cut off.
0.700.0 (2026-12-01): IR890: on a phone, Turn off running ACs keeps the selected count and Review & turn off in sight at the bottom of the screen while the ACs are unticked.
0.699.0 (2026-12-01): IR889: selectable cards keep their layout on a touch screen (name, place, readings and badges stood side by side in one row on a phone, the turn-off list among them).
0.698.0 (2026-12-01): IR888: the technician Overview keeps its three figures on one row of a phone, so today's jobs start on the first screen (they started below 590 px).
0.697.0 (2026-12-01): IR887 (DEC-112): the iOS apps sign in to the server chosen on the sign-in screen (this Mac's dev stack on the simulator, the test environment on the lab network or Tailscale), and build for a phone with a signing team kept out of the repository.
0.696.0 (2026-12-01): IR886: PostgreSQL 19 in the stack and CI; scripts/pg-upgrade.sh moves the data of PostgreSQL 18 by dump and restore (row counts compared), which the shared test environment's first deployment on 19 runs.
0.695.0 (2026-11-27): IR885 (DEC-112): AC Technician has one primary button per job state with the other steps in a menu, one Unit link, open jobs with a Job history link, a check-in that takes the fix by itself, an autosaved report without Save draft, one Add menu, and segmented choices.
0.694.0 (2026-11-27): IR884 (DEC-112): the iOS apps' design system: colour, spacing, symbol and tone tokens of both appearances, shared components and button kinds, SwiftLint rules that refuse raw values, and the accessibility audit in Dark Mode too ([iOS design system](03-uiux/ios-design-system.md)).
0.693.0 (2026-11-26): IR883 (DEC-112): the iOS apps' UI tests run every night and by hand (ios-ui.yml) instead of in each CI run, which keeps the iOS lint and unit tests.
0.692.0 (2026-11-26): IR881 (DEC-112): AC Customer sends a change a moment after the last tap without a confirmation (with its undo), switches the power with one tap, folds the command history, and has a Settings tab with one location switch (it also records the consent) and Sign out.
0.691.0 (2026-11-21): IR870 (DEC-112): AC Technician shows the overview over its jobs (tiles, alerts on its units, reports by state), the report's versions with their reviews, and opens a report photo.
0.690.0 (2026-11-21): IR869 (DEC-112): AC Technician lists the devices of the assigned units, registers one on a unit without, and checks, updates, calibrates and rebinds a device, with notes and alert acknowledgements on its events.
0.689.0 (2026-11-21): IR868 (DEC-112): AC Technician sends a diagnostic command or starts a test run for a job and follows them until the device answers.
0.688.0 (2026-11-21): IR867 (DEC-112): AC Technician shows an alert's evidence, acknowledges it and resolves it with a reason and the evidence it cites.
0.687.0 (2026-11-21): IR866 (DEC-112): AC Technician shows the job's unit: the register and components, the latest values, a chart of one or two metrics over 1 h, 24 h or 7 days, the period's events, the open alerts and the technician's jobs on it.
0.686.0 (2026-11-21): IR865 (DEC-112): AC Technician fills the work report on the phone (checklist, readings, parts and refrigerant, work text and next action, photos, the equipment check of an installation), takes the customer's sign-off and submits; a report's reading keeps its component in the contract (ReportMeasurement).
0.685.0 (2026-11-20): IR864 (DEC-112): AC Technician lists the assigned jobs as the overview does and opens one: accepting the assignment or saying the time does not work, the check-in with the phone's fix and the unit's QR label or manually, pausing and resuming, resuming rework; texts whose key was not a literal are translated.
0.684.0 (2026-11-20): IR863 (DEC-112): AC Customer reports home or away with the phone's geofence, also while the app is closed, once the location consent is granted; both apps have the notifications.
0.683.0 (2026-11-20): IR862 (DEC-112): AC Customer controls an AC (power after a confirmation; setpoint, mode and fan reviewed and sent; each command followed until the AC answers; undo; command history) and shows the membership's language and time zone; the contract names the failure codes of a command (CommandFailureCode: DEVICE_REJECTED, which the API already wrote).
0.682.0 (2026-11-20): IR861 (DEC-112): the iOS apps' project: service/ios (ACKit package, two SwiftUI apps from project.yml), Swift contract types, operations and texts generated from the contract, the catalog and the web dictionaries, tests at 100 % of lines and functions with UI tests and the accessibility audit, CI job ios.
0.681.0 (2026-11-20): IR860 (DEC-112): the iOS apps' foundation: Keycloak public clients ac-customer-ios and ac-technician-ios (PKCE), the Core API accepts their tokens, and the shared test environment publishes the gateway's /v1/ on web-edge port 3205.
0.675.0 (2026-11-19): IR859: an HQ installation job shows the HQ request badge on the technician overview and the contractor's Jobs, job offer and Job history screens (it read Client request).
0.676.0 (2026-11-24): IR876: a sign-in whose single sign-on holds another app's account asks for this app's password at once (that session is ended) instead of the role error, and each app's sign-in fills in the e-mail address last used there.
0.677.0 (2026-11-24): IR877: the technician's alert evidence says what to do on site (check the windows and doors, clean the filter, find the cause …), and its resolution note matches the Resolve alert button and the technician's permission.
0.678.0 (2026-11-25): IR878: the Overview's Unresolved alerts, Overdue billing and Energy links keep the customer and property the KPIs count.
0.679.0 (2026-11-25): IR879: the restriction exception screen names the permissions by their word labels (Edit restrictions, Override restrictions, View the audit log), not their codes.
0.680.0 (2026-11-25): IR880: Propose another time refuses one of the client's own preferred times (it compared the times as text, so the check never applied).
0.674.0 (2026-11-19): IR858: the technician's Refrigerant dialog refuses an emptied kilogram field instead of recording it as 0 kg.
0.673.0 (2026-11-18): IR857: the portal keeps port 3204 behind web-edge (the server's environment file names no PORTAL_WEB_PORT).
0.672.0 (2026-11-18): IR855, IR856 (DEC-111): the shared test environment deploys without downtime (API services and apps replaced one container at a time behind web-edge; migrations only add unless marked -- migrate:breaking), and an open page offers a reload after a deployment.
0.671.0 (2026-11-17): IR828: the shared test environment runs Stripe test mode when its environment file sets STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (deploy.sh adds the Stripe CLI, forwarding to the gateway); otherwise demo payments as before.
0.670.0 (2026-11-16): IR827: Stripe Checkout for invoice payments (DEC-68): `payments.startCheckout` (DD-C11) creates one hosted MYR Checkout Session for the whole unpaid invoice; the payment is stored first (channel `stripe_checkout`) and paid only by the signed webhook, which `POST /stripe` on the billing service receives through the gateway (signature checked, stored once, applied in one transaction). Operations 234, routes 256. Phase 1A unchanged.
0.669.0 (2026-11-16): IR826: a customer's device reports its position on the automations page, and the household's arrival or departure at a pinned home or office runs the location automations (presence.report, DEC-109, stage 4).
0.668.0 (2026-11-16): IR825: the technician's site check-in reads the device's location, and the server measures it against the property's pin (DEC-109, stage 3).
0.667.0 (2026-11-16): IR824: HQ sets the pin of a Home or Office on a map in Admin (address search, own location, typed coordinates) with its away/home radius (DEC-109, stage 2).
0.666.0 (2026-11-16): IR823: a Home or Office keeps a map pin and an away/home radius set by HQ, for GPS check-in and location automations (DEC-109, stage 1: API and DB).
0.665.0 (2026-11-16): IR822: every text that named a permission by its code names it in words, and so does the page shown when a role lacks one.
0.664.0 (2026-11-16): IR821: permissions are named in words (labels in four languages; Access & roles shows them with the code beside), replacing the rule that kept codes.
0.663.0 (2026-11-16): IR820: pinned ACs are kept with the user's account, so they follow the user to another device.
0.662.0 (2026-11-16): IR819: the user's pinned ACs are stored with their preferences (preferences.pinnedUnitIds), stage 1 of server-side pins.
0.661.0 (2026-11-16): IR818: customer Users says a forgotten password is reset with Forgot password? on the sign-in page.
0.660.0 (2026-11-16): IR817: "already signed in as another user" on the sign-in page says where to sign out.
0.659.0 (2026-11-16): IR816: on a phone the customer Overview names the most severe open alert on the first screen.
0.653.0 (2026-11-16): IR810: after a confirmed change, the customer unit page offers Undo, which puts back the previous confirmed setting.
0.652.0 (2026-11-16): IR809: the customer unit page refreshes every 30 s while open (paused while editing), so others' changes appear.
0.651.0 (2026-11-16): IR808: a cooling setpoint below 22 °C gets a hint that a lower setting only uses more power.
0.650.0 (2026-11-16): IR807: HQ's Unresolved alerts tile opens its list on critical and warning alerts, so the counts agree.
0.649.0 (2026-11-16): IR806: waiting for the AC to confirm a command counts down the seconds it has left.
0.648.0 (2026-11-16): IR805: on a phone, the partner Jobs cards and the customer Overview rows name each value.
0.647.0 (2026-11-16): IR804: the customer's command history says whether you or someone else sent each command.
0.646.0 (2026-11-16): IR803: Energy & cost ranks the ACs by measured use (Highest use in this period), each with Show and Compare.
0.645.0 (2026-11-16): IR802: one automation can switch several ACs (Also apply to other ACs, All ACs in a property), offering only the actions all of them take.
0.644.0 (2026-11-16): IR801: Units & locations finds a room or AC by name or place.
0.643.0 (2026-11-16): IR800: every unresolved customer alert says what to do (close the windows, book a cleaning, request a repair …).
0.642.0 (2026-11-16): IR798: on the Running list an owner turns the running ACs off at once, unticking those that should keep running.
0.641.0 (2026-11-16): IR799: a failed command says why in words (the AC refused it, no answer in time, offline …), never with its failure code, for customers, HQ and technicians.
0.640.0 (2026-11-16): IR797: `jobs.list` `currentOnly` leaves out the history rows of ended access; the partner Jobs list's Offered, Active and Review tabs ask with it, so a delegation that ended unfinished no longer counts under Active. Phase 1A unchanged.
0.639.0 (2026-11-15): IR796: auto-merge pull requests keep moving into `main`: every five minutes `keep-prs-current.yml` brings the oldest behind one up to date and starts its CI (and CI on `main` when a merge started none). Phase 1A unchanged.
0.638.0 (2026-11-13): client installation requests (DEC-107, IR794): FR-C20 and DD-C20, the customer owner asks HQ to install 1–10 new aircons (property, model or not decided, IoT device yes/no, 3 preferred times); HQ approves into planned units and installation jobs (`jobs.create` with `installationRequestId`, origin `client_request`) or declines with a reason; `installationRequests.create/list/cancel/decline` (232 operations), `maintenance.installation_requests` (migration 000006). Replaces the DEC-106 rule that a client cannot ask for an installation; a client still cannot create the job itself. Figma not updated (open item).
0.637.0 (2026-11-13): IR793: air quality shows all four metrics at once — one or two share a chart (axis per unit, IR689), three or more get a chart each on the same time axis; an All chip. Phase 1A unchanged.
0.636.0 (2026-11-13): IR792: the test deployment waits for CI inside its own run (gate job on a hosted runner, then the deploy job); no `workflow_run` trigger. Phase 1A unchanged.
0.635.0 (2026-11-13): IR790: one sign-in screen (the identity provider's; the app's e-mail step is removed, DEC-100 replaced), one Keycloak client per app (ac-customer-web, ac-partner-web, ac-technician-web, ac-admin-web) so the screen names the service, and (IR791) a portal that lists every service address, with the API documentation relayed from the gateway. Phase 1A unchanged.
0.634.0 (2026-11-12): new aircon installation (DEC-106, IR789): FR-T16 and DD-T16, `installation` job type created by HQ for a planned unit, installation checklist and equipment check in the work report, HQ acceptance installs the unit (85 requirement IDs, 228 operations; the contract types, API and web follow in later PRs).
0.633.0 (2026-11-11): the IoT model is a register of its own beside the aircon model; a unit takes an optional IoT model and a device can be registered with the unit (228 operations, 250 routes; DEC-105, IR788).
0.633.0 (2026-11-13): Bahasa Indonesia is a fourth display language beside English, Malay and Japanese: every translated text, the sign-in pages and the date and time formats (DEC-108, IR795).
0.632.0 (2026-11-12): IR787: a cursor's offset is bounded (an edited cursor with an offset near the largest integer made a list slice panic). Phase 1A unchanged.

0.631.0 (2026-11-12): IR786: the migration versions must be 1, 2, 3 … without a gap (`migrate.Load` refuses a hole, which a database already past it would never fill). Phase 1A unchanged.

0.630.0 (2026-11-11): IR785: a schema change is a numbered migration with ALTERs (000001 is frozen, a test compares the migrations with schema.sql), the test deployment applies new migrations without rebuilding the data, and four findings of the review of IR768–IR784 are fixed (a signed-in demo command result must name its device, the e-mail worker's null params, a retried scheduler tick, an expired certificate joined to a new one).
0.629.0 (2026-11-11): IR782–IR784 (B-38, B-34, B-35): a submitted report version lists only the photos and sign-off files added up to it, not those of a later rework draft; the time-proposal and acknowledgement notices of IR113 item 9 are sent; and an alert nobody acknowledges within its policy's escalation time is escalated to HQ once.
0.628.0 (2026-11-11): IR777–IR781 (B-24, B-37, B-31, B-36, B-33, B-28): a write's response is stored in the write's own transaction, SLA targets and rate cards never store one version number twice, a reminder checks that the client can be reached on its channel, a customer record needs a customer organization, and approving a shorter certificate no longer cuts a qualification another valid one still covers.
0.627.0 (2026-11-11): IR773–IR776 (B-23, B-25, B-26, B-27): HQ cannot execute a restriction while a payment of its cause is processing, a contractor's job notice names the job instead of the customer's unit, one failing scheduler job no longer stops the tenant's other jobs, and an external technician reads a unit's commands and notices only inside an assignment's work window.
0.626.0 (2026-11-11): IR769–IR772 (B-32, B-39, B-40, B-41): the inspection measurement rule and the dead-letter replay rule describe what runs, a technician's history of a job's diagnostic runs and commands is catalogued as assigned-history, and the nightly end-to-end run fails instead of skipping when its inbox does not answer.
0.625.0 (2026-11-11): IR768 (B-30): the demo operations (moving the scenario clock, the device and command triggers) answer only a signed-in session or the IoT bridge's service token; an anonymous request, through the web apps' relay or directly, is refused.
0.624.0 (2026-11-11): IR767: saving a unit at the same moment as its device model gets a new version now waits and saves the unit with that version, instead of refusing the model as unknown.
0.623.0 (2026-11-11): IR766: saving or deleting a device model, a contract, an emission factor or a baseline at the same moment as someone saves a new version of it now answers "changed meanwhile" instead of "no longer exists".
0.622.0 (2026-11-11): IR765: saving a new version of an emission factor or baseline while HQ deletes it now waits and answers not found, instead of bringing the record back as a lone new version.
0.621.0 (2026-11-11): IR764: a new version or review of an MRV draft saved while the draft is being deleted now waits and refuses, instead of surviving the delete on its own.
0.620.0 (2026-11-11): IR763: saving an MRV draft at the same moment as HQ deletes the emission factor or baseline it cites now waits for the delete and refuses (or makes the delete refuse), instead of keeping a report that cites a deleted record (B-29).
0.619.0 (2026-11-11): IR762: IR428's housekeeping text no longer lists the invitation e-mails of a table that IR479 dropped.
0.618.0 (2026-11-11): IR761: the hourly sweep removes idempotency keys by the database time they are written with, so moving the demo clock forward no longer ends a key early and lets a retry run its write twice.
0.617.0 (2026-11-11): IR760: the hourly housekeeping also removes the account and session events that the identity consumer applied before IR511 split them off, instead of keeping them in the outbox for ever.
0.616.0 (2026-11-11): IR759: 24 operations that take no expected version (preferences.update, invoices.create, commands.create and others) no longer say "expectedVersion required for updates" in the catalog and the API description.
0.615.0 (2026-11-11): IR758: the refusals named by shared keys (a state that no longer allows the action, a clash with another record or change, a timeout, an offline device and five more) say why in the display language instead of "CONFLICT: Invalid state" or "TIMEOUT: Timeout".
0.614.0 (2026-11-11): IR757: re-sending an invitation waits for a disable of the account or HQ's end of its access happening at the same moment and then refuses, instead of sending the set-up e-mail of an account that was just turned off.
0.613.0 (2026-11-11): IR756: fifteen more refusals (archiving or deleting what is in use, undoing an import, binding devices, a reused Idempotency-Key) say why in the display language instead of "CONFLICT: …" in English.
0.612.0 (2026-11-11): IR755: a contractor holding only an offer, or one whose access window ended (and a technician after the viewing window), no longer opens a job's problem photos: they open only with the job's detail, the projection that lists them.
0.611.0 (2026-11-11): IR754: an import refused because the customer is inactive or the checked file expired says so in the display language, instead of "CONFLICT: …" in English.
0.610.0 (2026-11-11): IR753: a failed device operation (a check or firmware update that timed out, could not start or failed on the device) notifies the member who started it and HQ's device writers, as the IR95 table says.
0.609.0 (2026-11-11): IR752: a job generated from a maintenance plan notifies the customer's clients and HQ as a new request, as the IR95 table says.
0.608.0 (2026-11-11): IR751: committing a unit import reads the customer with a share lock, as property and unit saves do (IR667), so a customer delete or deactivation and the commit never both pass.
0.607.0 (2026-11-11): IR750: an accepted proposal that hands a job to a contractor ends what the job still had — the technician who could not make it, another contractor's open offer (which made the acceptance fail with CONFLICT) and its accepted access.
0.606.0 (2026-11-11): IR749: the client's reschedule of a plan visit also ends the proposals still open on the job (the client proposal and the contractor's time change), as a cancellation does.
0.605.0 (2026-11-11): IR748: a calibration entered late, done before the sensor's latest one, joins the history without moving the sensor's calibratedAt back.
0.604.0 (2026-11-11): IR747: an offer closed by jobs.cancel records the cancelling user as decidedBy, not the user's membership.
0.603.0 (2026-11-11): IR746: a problem reported on a unit archived after the visit is refused (CONFLICT `error.unitArchived`) instead of opening a follow-up job on it.
0.602.0 (2026-11-11): IR745: the auto-confirmation of unrated jobs wraps its database error with where it happened (lint constitution §2); found by an AST scan that wrapcheck missed.
0.601.0 (2026-11-11): IR743: a refused demo operation reads "Not done: Try again", not "Not done: Not done — try again".
0.633.0 (2026-11-11): IR742: a location rule needs its owner's consent also when another member of the customer edits it (SR02).
0.599.0 (2026-11-10): IR741: a chart with several lines scales its axes to the size of its values (a power of 0.4–1.2 kW gets 0.2–1.4, not −1–3) and never below zero for values that are all zero or more.
0.598.0 (2026-11-10): IR740: a report review's job event names its decision (job.review_accepted / job.review_returned, B-22), so a return no longer reads as a green "Report reviewed".
0.597.0 (2026-11-10): IR739: a deleted customer's alert policies, default rule switches and filter care settings are deleted with it (B-21, DEC-103 changed).
0.596.0 (2026-11-10): IR738: the contractor's payout statement PDF continues on further pages, so a long statement keeps every line and its totals.
0.595.0 (2026-11-10): IR737: a reading measured twice is one re-measure item in the return dialogs (HQ and contractor), so its checkbox no longer ticks both.
0.594.0 (2026-11-10): IR736: the bridge answers the connection checks of the live nodes' devices (devices.mqttChecks), so a check no longer leaves them in error.
0.593.0 (2026-11-10): IR735: the live AC follows firmware 0.4.0 (DEC-104): setpoint, mode, fan, real results and settings, last will, PM2.5, replayed readings.
0.592.0 (2026-11-10): IR734: CodeQL twoFactor label; minimatch 11.0.5 override.
0.591.0 (2026-11-10): IR726, IR728, IR730, IR731, IR733: overview comparison, command answers, E2E fixes, Keycloak 26.8.2, internal values to secrets.
0.590.0 (2026-11-10): IR724: writes.getResult rechecks the target as the caller (B-13).
0.589.0 (2026-11-10): IR723: HQ device registry pages on the server (B-14).
0.588.0 (2026-11-10): IR732: public repository: hosted CI, lab-server workflows guarded, zizmor.
0.587.0 (2026-11-10): IR722: technician registers, then binds (planned unit, Bind…).
0.586.0 (2026-11-10): IR721: e-mail links follow the recipient's last sign-in address (B-16).
0.585.0 (2026-11-10): IR727: no auto-merge for Dependabot; scripts read the broker image from compose.yaml.
0.584.0 (2026-11-10): IR729: E2E Mailpit back on 8025; ac-test keeps 8225 from its environment file.
0.583.0 (2026-11-10): IR725: CI PostgreSQL in tmpfs; image and build-cache clean-up after deploy, E2E and load runs.
0.582.0 (2026-11-10): IR720: the shared test environment keeps Mailpit on the server and its own demo passwords (B-15).
0.581.0 (2026-11-10): IR719: the sign-in callback reads a token exchange without a usable answer as its token error.
0.580.0 (2026-11-10): IR718: every screen that runs a Server Action itself keeps the screen when the call gets no answer.
0.579.0 (2026-11-10): IR717: a Server Action that cannot be reached keeps the screen (unavailable toast).
0.578.0 (2026-11-10): IR716: the app shell takes API mode from the layout, not from the session read in the browser.
0.577.0 (2026-11-10): IR715: the customer finds the active restriction through every invoice of the contract (causes first).
0.576.0 (2026-11-10): IR714: the HQ restrictions screen counts every state of its scope (list totals per state).
0.575.0 (2026-11-10): IR713: HQ billing reads every inquiry waiting for a reply (no longer cut behind answered ones).
0.574.0 (2026-11-10): IR712: the unit pages read every unresolved alert of the unit (no longer cut behind resolved ones).
0.573.0 (2026-11-10): IR711: the technician overview reads each unresolved alert status on its own (open alerts no longer cut behind resolved ones).
0.572.0 (2026-11-10): IR710: the HQ alerts screen reads each alert status on its own (open alerts no longer cut behind resolved ones).
0.571.0 (2026-11-10): IR709: a technician binds an unbound device only to its planned unit unless they registered it, and device writes answer NOT_FOUND for an unbound device the caller does not read.
0.570.0 (2026-11-10): IR707: overdue totals are per currency on the customer overview and HQ's customer standing, never added across currencies.
0.569.0 (2026-11-10): IR706: a twice-renewed other certificate stays in one row on the contractor's certifications tab.
0.568.0 (2026-11-10): IR705: the unit list counts a unit's alerts only while the caller may read them (an external technician before the work window sees none).
0.567.0 (2026-11-10): IR704: a repeated automation Fire reuses its event only for the same evaluation, so changing the condition type makes a new event.
0.566.0 (2026-11-10): IR703: revoking access sends the saved membership (scopes and start unchanged), not the form's unsaved edits.
0.565.0 (2026-11-10): IR702: the technician overview reads every page of the jobs list, so today's work shows past 100 jobs.
0.564.0 (2026-11-10): IR701: two technician forms send what their selects show (test-run actions the unit offers; the register device form opens afresh).
0.563.0 (2026-11-10): IR700: a contract's unresolved recovery case is read from the case's state, so contracts.save refuses it again (IR135 item 1).
0.562.0 (2026-11-10): IR699: Meta.eventCursor is the tenant's own outbox position (the outbox has no row level security), with the index outbox_tenant_seq; corrects IR697.
0.561.0 (2026-11-09): IR698: the scheduler ticks every tenant even when one of them fails; the failures are reported together and the failing tenant is tried again at the next tick.
0.560.0 (2026-11-09): IR697: Meta.eventCursor is the outbox's highest position, not a count of it: the count fell when old events were removed and read the whole outbox on every request.
0.559.0 (2026-11-09): IR696: clearing a preferred time's date in Admin's New job no longer takes the screen down: a time that is not complete is a field error, and Add another time starts empty.
0.558.0 (2026-11-09): IR695: a set-up or invitation e-mail links to the address the invitation came from (the verified token's issuer), so people on the Tailnet can open what is sent from there; admin tokens are cached per address (DEC-102).
0.557.0 (2026-11-09): IR694: the IoT path at the design rate: demo.trigger no longer waits for its own connections, an acknowledgement that overtakes the sent report counts, the bridge works in parallel per device and reuses its connections, an index for the duplicate check; iot-design passes for 10 minutes on a developer's Mac (the rate of messages, not of rows).
0.556.0 (2026-11-09): IR693: load test of the IoT path: 3,000 devices on the stack's own broker and bridge, the iot-smoke, iot and iot-design scenarios (telemetry freshness, command round trip), the generator cmd/iotload; the broker's drops are reported.
0.555.0 (2026-11-09): IR692: load test of the web layer (sign-in, BFF, server-rendered pages): web-smoke, web, spike and soak scenarios, the web apps in the ac-load stack; the customer accounts get the location consent.
0.554.0 (2026-11-09): IR691: load test of the Core API at the launch size (cmd/loadseed, deploy/load, service/web/load k6 smoke/load/stress, load.yml) and the test sufficiency measured; results are lab measurements, §13 stays PROPOSED.
0.553.0 (2026-11-09): IR690: data.forceDelete — force delete of a customer or contractor company with its accounts; units, jobs, contracts, invoices and reports still stop it.
0.552.0 (2026-11-09): IR689: LineChart tooltip with the name, unit and time of each value; air quality and unit monitoring take several metrics (metric=a,b), two units at most on two axes.
0.551.0 (2026-11-09): IR688: policyErrors checks the cooldown and the escalation as whole minutes 1–1440, as the Core API's integers.
0.550.0 (2026-11-09): IR687: runText and runClock fall back to Kuala Lumpur only for another zone; what is no instant is shown as it came.
0.549.0 (2026-11-09): IR686: notifications, preferences and the demo panel use actionFailure, so the sign-in redirect is not swallowed and an unreachable Core API keeps the page.
0.548.0 (2026-11-09): IR685: useAction takes { reload: false } for a change that removes the screen; the partner offer decline uses it.
0.547.0 (2026-11-09): IR684: passwd.sh's stamp keeps the hash of the file it wrote; a shell test runs in check.sh and CI.
0.546.0 (2026-11-09): IR683: the 24 Server Action files that worded UNAVAILABLE by hand use actionFailure; the guard test requires it.
0.545.0 (2026-11-09): IR682: useRefreshThen runs the waiting notice when its component is removed by the new read, so a delete still shows its notice.
0.544.0 (2026-11-09): the report export's last month is the Kuala Lumpur month (IR679; no operation changes).
0.543.0 (2026-11-09): the screens with their own transition read the page again and show saved with the new screen (IR681; no operation changes).
0.542.0 (2026-11-09): after a change that succeeded the screen is read again, and the saved notice shows with the new screen (IR680; no operation changes).
0.541.0 (2026-11-09): the one-time code input keeps the digits of a code pasted with a space (IR678; no operation changes).
0.540.0 (2026-11-09): a unit is given an alert policy, and a default rule is switched, only under a lock (IR677; no operation changes).
0.539.0 (2026-11-09): every Server Action answers unavailable when the Core API gives no answer (IR676; no operation changes).
0.538.0 (2026-11-09): a technician job workspace action answers unavailable when the Core API gives no answer (IR675; no operation changes).
0.537.0 (2026-11-09): the unit QR scan dialog answers a failed scan when a call gets no answer (IR674; no operation changes).
0.536.0 (2026-11-09): telemetry.series by space waits for the work window of an external technician (IR673; no operation changes).
0.535.0 (2026-11-09): a unit is saved with a model only while the model row is read with a share lock (IR672; no operation changes).
0.534.0 (2026-11-09): a serial or MQTT node_id that another device takes at the same moment answers the specific duplicate conflict (IR671; no operation changes).
0.533.0 (2026-11-09): units.coverage sorted by id follows the direction (IR670; no operation changes).
0.532.0 (2026-11-09): a rename refused by the unique index of sibling names answers the sibling-name conflict, as a save does (IR669; no operation changes).
0.531.0 (2026-11-09): a CSV import commit keeps unit names unique among siblings and an import is undone only while the places it created hold nothing else (IR666; no operation changes).
0.530.0 (2026-11-09): a new CSV import preview removes the previews that have expired, as the database design says (IR665; no operation changes).
0.529.0 (2026-11-09): the adjustment HQ enters when it answers a payout question stays within the safe-integer range, like every other amount (IR659; no operation changes).
0.528.0 (2026-11-09): a customer is deactivated only after its row is locked, so a unit being added at the same moment is seen (IR668; no operation changes).
0.527.0 (2026-11-09): a property or unit is saved into a customer only after a delete of the customer has finished or never starts (IR667; no operation changes).
0.523.0 (2026-11-09): a write that PostgreSQL runs again after a deadlock records its events and audit entries once, not once per attempt (IR663; no operation changes).
0.522.0 (2026-11-09): a membership names each scope once, as it names each permission once; a repeated scope no longer slips past the scope-version check (IR661; no operation changes).
0.521.0 (2026-11-09): a customer's owner cannot send a user the set-up e-mail again once the access has ended, as a contractor cannot (IR664; no operation changes).
0.517.0 (2026-11-09): saving a customer's user without changing its status keeps the end HQ gave the membership instead of clearing it (IR662; no operation changes).
0.516.0 (2026-11-09): an emission factor too small for the six-decimal column is refused on its field instead of failing the database check (IR660; no operation changes).
0.515.0 (2026-11-09): a device that rejects the start or the end Command of a diagnostic test run ends the run as `start_failed` / `end_failed` with the device's code, so the unit is free again (IR658; no operation changes).
0.514.0 (2026-11-09): HQ deletes an account made by mistake that never acted, has no assignment or certificate and is its person's only account (`members.delete`): the person and the provider account go with it; any other account is ended by revoking the access (225 operations, 246 routes; DEC-103 phase 3, IR657).
0.513.0 (2026-11-09): HQ deletes a baseline and an emission factor that no MRV report cites (`baselines.delete`, `factors.delete`) and an MRV report no review touched (`mrv.deleteDraft`); the default factor and reviewed reports stay (224 operations, 245 routes; DEC-103 phase 5, IR656).
0.512.0 (2026-11-08): HQ deletes a maintenance plan that has made no job (`plans.delete`) and a rate card that has not started (`rateCards.delete`); a plan with jobs and a rate card in effect stay (221 operations, 242 routes; DEC-103 phase 4, IR655).
0.511.0 (2026-11-08): HQ deletes a customer or a contractor company that has no record anywhere: the profile (`customers.delete`, `contractors.delete`) and then its organization (`organizations.delete`); one with units, jobs, contracts, invoices, reports, certificates, payouts or users is refused with the reason (219 operations, 240 routes; DEC-103 phase 2, IR654).
0.510.0 (2026-11-08): HQ deletes a firmware campaign that has ended (aborted or completed) with its device results (`firmwareCampaigns.delete`: 216 operations, 237 routes); one that has not is refused with the reason (DEC-103 phase 1b, IR653).
0.509.0 (2026-11-08): HQ deletes a device or a model that is in no use, and takes a device off its unit (`devices.unbind`, `devices.delete`, `capabilities.delete`: 215 operations, 236 routes); a thing in use is refused with the reason (DEC-103, IR652).
0.508.0 (2026-11-08): The shared test environment answers on several addresses listed in `PUBLIC_HOSTS`: the sign-in goes to Keycloak on the address it started on and returns to it (DEC-102, IR651).
0.507.0 (2026-11-08): The AI assistant is removed: the Client header button and panel, `voice.resolveIntent` (212 operations, 233 routes), the microphone consent and the `voice` source of a command; FR-X02 is withdrawn and BIZ-03 is out of scope (DEC-101, IR648).
0.506.0 (2026-11-08): The sign-in pages are product pages: the e-mail address, then the identity provider's own AC Project pages for the password, the one-time code and a reset, in the language chosen on the page; the demo-account button is gone (DEC-100, IR646).
0.505.0 (2026-11-08): Japanese is a third display language beside English and Malay: every translated text, the voice assistant's grammar and the date and time formats (DEC-99, IR639).
0.504.0 (2026-11-07): The visit time is settled when the contractor assigns a technician: an offer carries every time the client agreed, and the client is told the confirmed time (DEC-98, IR636).
0.503.0 (2026-11-07): A device is registered with its ESP32's MQTT node ID in Admin, and the IoT bridge takes readings and sends commands by the IDs in the database, so a new node needs no release (DEC-97, IR635).
0.502.0 (2026-11-04): The shared test environment shows the fixture's accounts and the real devices only: customer-a's two real units, on the real clock, without the mock fleet (DEC-96, IR633).
0.501.0 (2026-11-04): CI and E2E run on the lab server's runner too, so the private repository's Actions minutes stay unused (DEC-95, IR632).
0.500.0 (2026-11-04): Test deployments run on the lab server's runner, with their build and deploy logs on the Actions tab (DEC-94, IR631).
0.499.0 (2026-11-04): A test deployment's progress shows on GitHub, step by step (DEC-93, IR630).
0.498.0 (2026-11-04): A tag such as test1.0.0r0 deploys the stack to the lab server, where others open it (DEC-93, IR629).
0.497.0 (2026-11-04): The default clients split demo and real: customer-a has the demo data and the mock fleet, customer-b the real devices, all from the seed (DEC-92, IR628).
0.496.0 (2026-11-04): node_2's room readings have a unit of their own, "Live · node_2 sensors", beside the live Daikin air conditioner (DEC-91, IR627).
0.495.0 (2026-11-03): Every screen speaks in words — no error codes, spec IDs, status codes or code names (IR626).
0.494.0 (2026-11-03): Parts and refrigerant name the field to fix, and pausing keeps the technician where they were (IR625).
0.493.0 (2026-11-03): The schedule offers only technicians who can still work, and speaks no Japanese (IR624).
0.492.0 (2026-11-03): A customer's alert policy names the field to fix, reads in words on the AC, and keeps the focus around saves (IR623).
0.491.0 (2026-11-03): A pressed button keeps the focus while its action runs, and Access & roles takes it to the field to fix (IR622).
0.490.0 (2026-11-02): Check in at site names the field to fix, and the job's title takes the focus after the check-in (IR621).
0.489.0 (2026-11-02): A row's dialog gives the focus back to the row, and the Users dialogs take it to the field to fix (IR620).
0.488.0 (2026-11-02): Withdrawn location consent does not alarm a customer who has no location automations (IR619).
0.487.0 (2026-11-02): Every button is touch-sized, and the crawl measures them all (IR618).
0.486.0 (2026-11-02): Chips and tabs built from Plain are touch-sized everywhere (IR617).
0.485.0 (2026-11-02): The technician's filters fit a finger, and the device detail follows the filter (IR616).
0.484.0 (2026-11-02): Controls are at least 44 px on touch screens (IR615).
0.483.0 (2026-11-02): A history without completion counts in a period by when its delegation ended (IR614).
0.482.0 (2026-11-02): The demo's fixture modules behave like real ones (IR613).
0.481.0 (2026-11-02): Contractors list and remove their technicians' unavailable days (IR612).
0.480.0 (2026-11-02): HQ's overview counts what waits for HQ, whatever the period (IR611).
0.479.0 (2026-11-02): The customer overview says what is overdue and restricted (IR610).
0.478.0 (2026-11-02): The contractor's return for rework lists the items to redo (IR609).
0.477.0 (2026-11-02): The contractor's unit charts read the whole day (IR608).
0.476.0 (2026-11-02): The customer's air charts read their whole window (IR607).
0.475.0 (2026-11-02): The technician's unit charts cover their whole period (IR606).
0.474.0 (2026-11-02): A series can answer its whole period in averages (IR605).
0.473.0 (2026-11-02): A device command is audited pending, then with its result (IR604).
0.472.0 (2026-11-02): The audit log records refused writes (IR603).
0.471.0 (2026-11-02): A notice links its job only while the page opens for the reader (IR602).
0.470.0 (2026-11-02): A technician keeps a job's notices while its history is theirs (IR601).
0.469.0 (2026-11-02): The UX loop's proposals are decided (DEC-90); an alert without a cooldown notifies once while it is open (IR600).
0.468.0 (2026-11-02): The audit explorer says that it records only the changes that succeeded (IR599, UX-29).
0.467.0 (2026-11-02): The technician's unit chart says which readings it did not load (IR598, UX-28).
0.466.0 (2026-11-02): The quality review names checklist items and results as the technician does (IR597, UX-27).
0.465.0 (2026-11-02): A demo offset quote says why it has no price (IR596, UX-26).
0.464.0 (2026-11-02): HQ's restriction screens name no spec IDs (IR595, UX-25).
0.463.0 (2026-11-02): The technician's work report names its next-action controls, and a refused submit leads to the first item to fix (IR594, UX-24).
0.462.0 (2026-11-02): The certificate form takes focus to the field to fix, and the hidden file pickers show their keyboard focus (IR593, UX-23).
0.461.0 (2026-11-02): A cut-off air quality series says which hours are not loaded instead of showing them as a sensor gap (IR592, UX-22).
0.460.0 (2026-11-02): HQ's customers & units screen speaks in words, and a unit in use cannot be removed permanently (IR591, UX-21).
0.459.0 (2026-11-02): The technician app names refusals and notes in words, and a refused test run focuses the field to fix (IR590, UX-20).
0.458.0 (2026-11-02): HQ's cancellation ends the contractor's unit access at once (IR588), and an empty 90-day job history points to the jobs under all time (IR589, UX-19).
0.457.0 (2026-11-02): The customer's energy and overview notes drop their spec IDs, and the demo monthly report says it is neither downloaded nor e-mailed (IR587, UX-18).
0.456.0 (2026-11-02): A failed baseline save takes HQ to the field to fix below the sticky header, an empty period asks for both ends, and each baseline is offered with its dates (IR586, UX-17).
0.455.0 (2026-11-02): A technician's device screen names failures, refusals and the running operation in words, and its tables keep their columns apart on a phone (IR585, UX-16).
0.454.0 (2026-11-02): A contractor reads payouts, reviews and job notes without error codes or spec IDs, and an empty payouts page says why and clears its filters (IR584, UX-15).
0.453.0 (2026-11-02): A customer whose AC is limited reads why and reaches the restriction's detail in one click (IR583, UX-14).
0.452.0 (2026-11-02): Every HQ page tells a role without its permission which one it needs, instead of failing (IR582, UX-13).
0.451.0 (2026-11-02): An HQ user without a page's permission is told which one it needs, on the overview and alerts first (IR581, UX-12).
0.450.0 (2026-11-02): The notifications note reads without requirement IDs; a technician's hidden cancellation notices are proposed for a decision (IR580, UX-11).
0.449.0 (2026-11-02): A contractor's team screen points to Users for accounts instead of asking HQ (IR579, UX-10).
0.448.0 (2026-11-02): A customer without a phone number sees why WhatsApp reminders do not reach them, instead of an error (IR578, UX-09).
0.447.0 (2026-11-02): HQ reads the overview without requirement IDs, field names or list filters on the screen (IR577, UX-08).
0.446.0 (2026-11-01): A technician on a phone taps Calibrate… as a button, no longer a 19 px text link (IR576, UX-07).
0.445.0 (2026-11-01): A contractor with a large team sees its working technicians on one overview screen (IR575, UX-06).
0.444.0 (2026-11-01): A customer reads "Scheduled" for a booked visit, as the tab and the request dialog say (IR574, UX-05).
0.443.0 (2026-11-01): A customer whose request cannot be sent lands on the field to fix, marked invalid (IR573, UX-05).
0.442.0 (2026-11-01): HQ dispatching a request reads a short contractor list and no internal IDs on the jobs page (IR572, UX-04).
0.441.0 (2026-11-01): Page unavailable offers a signed-in user "Go to Overview" instead of "Go to sign in" (IR571, UX-03).
0.440.0 (2026-11-01): A technician accepting a new assignment on a phone sees the unit's name and the visit once, without internal IDs (IR570, UX-03).
0.439.0 (2026-11-01): A contractor deciding on an offer sees the technicians who fit at the top (IR569, UX-02).
0.438.0 (2026-11-01): A skip link opens every page for keyboard users; found in the first UX loop round, UX-01 (IR568).
0.437.0 (2026-11-01): A scheduler wrapper only a test called is removed (IR567).
0.436.0 (2026-11-01): The component groups have one definition (IR566).
0.435.0 (2026-11-01): Two more unused Kuala Lumpur time helpers removed (IR565).
0.434.0 (2026-11-01): Unused fixed-zone slot text removed from the contractor job list (IR564).
0.433.0 (2026-11-01): The index names the contracts and catalogs behind the documents (IR563).
0.432.0 (2026-11-01): The security headers note which denied browser features the voice input, QR scan and location automations will need (IR562).
0.431.0 (2026-11-01): The container design says what the IoT bridge and Mailpit do in the local stack (IR561).
0.430.0 (2026-11-01): The Go design's security and test sections tell what is built from what is planned (IR560).
0.429.0 (2026-11-01): The Go design's request pipeline matches the code, and read-your-writes on a reader replica is an open item (IR559).
0.428.0 (2026-11-01): The database design names every table of schema.sql and the six still unused (IR558).
0.427.0 (2026-11-01): The external integrations list the identity admin API and the SMTP mail as built (IR557).
0.426.0 (2026-11-01): Backend architecture §14 and §15 say what CI runs and how far the move from the mock has come (IR556).
0.425.0 (2026-11-01): Backend architecture §5 tells the API contract as built from the target: caller token, change notification, files (IR555).
0.424.0 (2026-11-01): Backend architecture §3 tells the runtime components that run today from the target (IR554).
0.423.0 (2026-11-01): Backend architecture §4's event column points to §8 for the events as built (IR553).
0.422.0 (2026-11-01): Backend architecture §8 names the events the services exchange today, beside the design's flows (IR552).
0.421.0 (2026-11-01): The identity service's flow to the identity provider allows the account calls it makes since IR461, not only the sign-out (IR551).
0.420.0 (2026-11-01): The container design says which CI runs today and keeps the production pipeline as the plan (IR550).
0.419.0 (2026-11-01): `.env.local.example` lists exactly what compose reads from `.env.local` (IR549).
0.418.0 (2026-11-01): The README explains the optional live site of real sensor nodes (IR548).
0.417.0 (2026-11-01): The Go design's module tree lists every package of service/api (IR547).
0.416.0 (2026-11-01): The Go design's build section lists the make targets that exist and one image per Go service (IR546).
0.415.0 (2026-11-01): The container design lists every variable the IoT tools and migrate's seed switches read (IR545).
0.414.0 (2026-11-01): Air quality no longer points a model with the power alone to a temperature setting on Unit Control (IR544).
0.413.0 (2026-11-01): Backend architecture §6 says how a new person's account is opened, how long the set-up link is valid (3 days) and when it is sent again (IR543).
0.412.0 (2026-11-01): The schedule list of the backend architecture names the release on ended access and the manual re-offer (IR542).
0.411.0 (2026-11-01): DEC-86 no longer says that the IoT bridge never publishes to the nodes' broker: it sends the live unit's power commands there since DEC-89 (IR541).
0.410.0 (2026-11-01): The backend architecture says what the real sensor nodes must send and which commands they take, and what full remote control would need from the firmware (IR540).
0.409.0 (2026-11-01): The IoT bridge, the simulator and the history loader run from the distroless tools image, non-root and read-only (IR539).
0.408.0 (2026-11-01): The broker keys and the live broker's login no longer reach the Core API services; a key of .env.local goes only to the containers that use it (IR538).
0.407.0 (2026-11-01): The voice assistant no longer offers a temperature change on a model without remote control (IR537).
0.406.0 (2026-11-01): DD-C03 in the client design states which controls a model offers, what counts as a change and what the room list shows (IR536).
0.405.0 (2026-11-01): Tidy-ups in the IoT bridge and in DEC-86, which now points to DEC-89 (IR535).
0.404.0 (2026-11-01): The backend architecture's IoT design describes the connection state: device events from the gateway, never derived from the last-seen time (IR534).
0.403.0 (2026-11-01): Which remote controls a model offers on the client's unit page is decided by one tested helper (IR533).
0.402.0 (2026-11-01): The live unit shows offline, with its controls disabled, after 3 minutes without its nodes, and returns online when they report (IR532).
0.401.0 (2026-10-31): The live heartbeat gap counts the time the machine slept, so AC offline opens after hours without the nodes (IR531).
0.400.0 (2026-10-30): Figma's client Unit Control adds the states of a model with the remote power only (02o) and of one without remote control (02p); on a power-only model the web shows no review bar (IR530).
0.399.0 (2026-10-30): The live readings reach the customer's alert policies every minute (demo.trigger automation, alert policies only), and the default rule AC offline alerts when the live nodes are silent for 15 minutes (IR529).
0.398.0 (2026-10-30): The live Daikin air conditioner is one unit again, and the app switches it on and off through node_1's infrared LED (power on sends COOL24, power off OFF). A state report with no settings keeps the observed state (DEC-89, IR528).
0.397.0 (2026-10-30): The client's unit page lists each room unit's latest readings instead of its setting, and Air quality tells a monitoring-only model's user to set the temperature on the AC itself (IR527).
0.396.0 (2026-10-30): Each real sensor node is a device of its own on its own unit: node_1 (room temperature and humidity) and node_2 (power), both monitoring-only, in Live Sensor Customer's Sensor room (DEC-88, IR526).
0.395.0 (2026-10-30): The real sensor nodes report to a client of their own, "Live Sensor Customer"; its owner `live-sensors@example.com` sets the password from the set-up e-mail, and customer-b keeps the mock fleet (DEC-87, IR525).
0.394.0 (2026-10-30): Real sensor nodes feed the development stack: the IoT bridge subscribes to their broker (never publishing there) and records room temperature, humidity and power on a monitoring-only air conditioner of customer-b; the client's unit screen offers only what the model supports (DEC-86, IR524).
0.393.0 (2026-10-30): The Use Cases board of HQ's access notes that UC-A11 turns the sign-in off and that only HQ gives the access back (IR523).
0.392.0 (2026-10-30): Board 02 of the System Architecture page names 94 Vitest suites, 529 tests and 352 checked Core API calls (IR522).
0.391.0 (2026-10-30): The System Architecture boards say that HQ's two-step is required with an HQ Cognito pool, that identity-accounts applies the sign-in account events, and that Keycloak is 26.8 (IR521).
0.390.0 (2026-10-30): AT-X08-B expects HQ's Preferences to show two-step verification as Required, with no dialog; the dialog case uses contractor-a (IR520).
0.389.0 (2026-10-30): AT-C04-B covers two schedules meeting in the same minute (DEC-80), and AT-P07-B the company's own handling events as not customer-visible (IR519).
0.388.0 (2026-10-30): AT-A03-R01 expects HQ's revoke to turn the sign-in off and refuse the contractor's extension, enabling and re-adding; the new AT-A03-R02 starts an empty environment from one administrator (IR518).
0.387.0 (2026-10-30): Figma's contractor Users row gains 08-6, a technician whose access HQ revoked: the red badge, only Remove, and the note that only HQ gives the access back; the User Flows lane has its card (IR517).
0.386.0 (2026-10-30): Figma's revoke modal and the Access & roles notes say that a revoke turns the sign-in off and that only HQ gives the access back (IR516).
0.385.0 (2026-10-30): The screen catalog's Preferences row notes that the HQ app shows two-step verification as Required, with no dialog (IR515).
0.384.0 (2026-10-30): Saving other changes in Access & roles to a membership whose access ended by itself no longer counts as HQ's revoke; the end is compared at whole minutes (IR514).
0.383.0 (2026-10-30): The end-to-end test of HQ's Preferences checks two-step verification as Required, and the common design says so (IR513).
0.382.0 (2026-10-30): Figma's HQ Preferences (15-4) show two-step verification as Required like the app, the HQ setup dialog 15-7 and its flow card are removed, and UC-X08 lists no HQ screen (IR512).
0.381.0 (2026-10-30): The identity service's sign-in account and session events moved to their own consumer, `identity-accounts`, which counts the events the old consumer applied as applied; a failing notification, audit or copy event no longer holds back turning an account off (IR511).
0.380.0 (2026-10-30): HQ two-step verification is enforced (DEC-85, IR510). The HQ app signs in through the realm flow `hq browser` (password and one-time code every time, never another app's session), the Core API refuses an HQ membership on another app's token (`errors.hq_app_required`), and production gives HQ its own Cognito pool with MFA required.
0.379.0 (2026-10-30): The completion criteria now include starting from one HQ administrator in an empty environment: `migrate bootstrap-admin -tenant … -email … -name …` creates the tenant's first administrator, whose sign-in account and set-up e-mail follow, and refuses a tenant that already has one (DEC-84, IR509).
0.378.0 (2026-10-30): HQ's revoke in Access & roles now also turns the person's sign-in off (`Membership.revokedAt`), and only HQ gives the access back: a contractor or customer owner can no longer extend, enable or re-add the person (DEC-83, IR508).
0.377.0 (2026-10-30): The user's answers of 2026-10-30 are recorded as decisions: the start of the same minute wins (DEC-80), a contractor or customer owner adds at most 30 accounts a day (DEC-81), and ending a contract early is outside Phase 1A, designed before production (DEC-82, OPEN-07) (IR507).
0.376.0 (2026-10-30): The user chose the recommended fix for the partner history's per-job event reads: `jobs.list` carries each summary's event counts and latest event (`eventSummary`), the page reads `jobs.events` only for the open job, the customer-visible count leaves out the actions a client never reads, and a contractor's decision events are its organization's (IR506).
0.375.0 (2026-10-30): CI caught a baseline drift that `scripts/check.sh` let through: under `set -e` the failure on the left of `&&` did not stop it. Each validator now has its own line, with CI's TypeScript check, and the baseline is rewritten (IR505).
0.374.0 (2026-10-30): The user decided IR326 item 4: when a schedule ends and another starts on the same AC in the same minute, the start wins if it would run; the end is not sent and is recorded as superseded (IR504).
0.373.0 (2026-10-30): govulncheck on the module's own Go 1.26.9 found GO-2026-6809 (crypto/x509), which `make vuln` had missed by scanning with a newer Go; Go 1.26.10 everywhere, golang.org/x/net 0.62.0, and `make vuln` runs on the module's toolchain (IR503).
0.372.0 (2026-10-30): A scan of the shared web code's exports found nine nothing used, or only their own tests; they are removed (IR502).
0.371.0 (2026-10-30): At 360 px the Linux runners' wider fonts made three pages scroll sideways: a hidden table header outside its scrolling table, a period chip that could not shrink and a Malay button that could not wrap. Fixed; the phone crawl now measures with a wide font so a Mac finds the same (IR501).
0.370.0 (2026-10-30): The UIUX specification asks for 360 px, the phone crawl ran at 390 px; at 360 px in Malay HQ's overview scrolled sideways by 6 px. The rows wrap now, and the crawl runs at 360 px (IR500).
0.369.0 (2026-10-30): A Malay crawl found sensor metric codes on the device views, a role code in HQ's reminder recipients and the default policy's English name on HQ's unit page. They are worded now; the audit log keeps its codes by design (IR499).
0.368.0 (2026-10-30): Five data pages (the partner's Team & capacity and Users, HQ's Devices & models, the shared Preferences and Demo controls) had no loading or error state, so a failed read showed Next.js' default English error screen. They now have both (IR498).
0.367.0 (2026-10-30): The device list read each device's sensors, the event list each event's notes and the plan list each plan's jobs with a query of their own. Each now reads them once per page (IR497).
0.366.0 (2026-10-30): members.list filled each membership with three queries of its own, 300 round trips for a page of 100. It now reads the three tables once per call (IR496).
0.365.0 (2026-10-30): Ten HQ pages read their units, customers, properties and other lookups as one page of 100, so past 100 units the rest could not be chosen or named. They now read the whole list (IR495).
0.364.0 (2026-10-30): Past 100 jobs the partner's history showed the oldest jobs while saying "the latest 100", and the schedule could not show or assign open jobs beyond the first 100. The history now reads the newest 100 and the schedule every open job (IR494).
0.363.0 (2026-10-30): 22 of the 30 refusal texts of HQ's maintenance jobs had no Malay entry (they are translated through a table the dictionary test does not see), and field errors named the field by its key. All have Malay entries, fields are named in words, and a test checks the table (IR493).
0.362.0 (2026-10-30): HQ's Revoke access recorded the access as ended at the minute the page loaded, not when HQ confirmed. It now takes the Core API's clock at the confirmation (IR492).
0.361.0 (2026-10-30): HQ's automation Run simulation and Fire sent the minute the page loaded, so after a minute every run was refused (not the current tick) until a reload. The Server Actions now take the Core API's current minute, and a repeated Fire keeps its event's tick (IR491).
0.360.0 (2026-10-30): The 79 pages shared one English title per app (WCAG 2.4.2). Each page is now titled "<page> — AC Project" in the display language, on the first load and after a client-side navigation, and the smoke crawls check it (IR490).
0.359.0 (2026-10-30): The apps declared `<html lang="en">` in Malay too, so screen readers read Malay with English pronunciation (WCAG 3.1.1). The page now declares the display language, the smoke crawls check it, and an unused shared root layout is removed (IR489).
0.358.0 (2026-10-30): A payment reminder's inbox row had an empty detail line after IR481. It now reads "Amount due <amount>" in the display language, and an e-mailed row names its channel in words (IR488).
0.357.0 (2026-10-30): At phone width two header buttons had no name, tables and boards that scroll sideways could not be reached by keyboard, and the customer's unit page scrolled sideways in Malay. The buttons are labelled, the shared ScrollX takes the focus while it overflows, the header wraps, and the smoke crawl runs again at 390 px in Malay (IR487).
0.356.0 (2026-10-30): A QR check-in with another unit's label showed the humanized key ("Qr unit id — qr unit mismatch") or "This item no longer exists". It now says the label is not this job's unit and to scan this AC's label or check in manually, in English and Malay (IR486).
0.355.0 (2026-10-30): Four single-row reads ignored every error to default a missing row, so a failed read answered CONFLICT or NOT_FOUND instead of the real error. They return any error but "no row", and `automations.fire` reads the earlier result's phase in the same query (IR485).
0.354.0 (2026-10-30): Seventeen pgx row loops never checked `rows.Err()`. A read that failed on the server passed as a short result: inside a transaction the wrong error surfaced (a deadlock was not run again, a cancelled query was not a TIMEOUT), and the notification worker could skip tenants for a run. Every loop now checks the error, and a guard test parses the code for loops without the check (IR484).
0.353.0 (2026-10-30): The web design, the implementation agent and the four role designs still cited DEC-03 (no UI kit, icon set or form library) and the Phase 1A Repository steps. They now follow DEC-75 (shadcn/ui, Lucide and the named libraries, forms and translation in their phases) and API mode's Server Components and Server Actions (IR483).
0.352.0 (2026-10-30): A restriction unit waiting for a check or firmware update (pending reason `device_operation_running`) showed the code on HQ's screen and nothing on the customer's notice. Both now word it, and HQ's progress line counts such units (IR482).
0.351.0 (2026-10-30): The inbox detail line showed stored codes ("in_progress", "technician_access_ended", a type filled in as the status) and the firmware notice and the system's resolution reasons stayed English in Malay. They are now worded in the display language; a person's own text stays as written (IR481).
0.350.0 (2026-10-29): In Malay, alert evidence (stored as English by the seed, filter-care reminders, policy rules, tamper and reconciliation alerts) and the not-found screens stayed English. The web now shows the texts those sources write in the display language, keeping their values (IR480).
0.349.0 (2026-10-29): Since IR461 the identity provider sends a new account's set-up e-mail, but the old invitation e-mail queue and its branches stayed (never run, 0 % covered) and the persistence map still named it. They are removed, and every user-list row must have its account (IR479).
0.348.0 (2026-10-29): A space archived while a unit was added to it could take both, leaving an active unit in an archived space; the archive now locks the location and the saves read it with a share lock (IR478).
0.347.0 (2026-10-29): Two units of a restriction answering their apply commands at the same moment (or an answer beside HQ's reconcile) left it requested with every unit applied; the answer now locks the restriction first (IR477).
0.346.0 (2026-10-29): Two payments of a restriction's two cause invoices at the same moment each saw the other invoice unpaid, so the restriction stayed after everything was paid. The payment now locks the restrictions it may end first (IR476).
0.345.0 (2026-10-29): The design documents' closing line named an IR range (IR01–IR333 to IR01–IR403) that had fallen behind the contracts (IR474); it now says every IR applies, the newest included (IR475).
0.344.0 (2026-10-26): A second card attempt could be started while the first was still initiated, and both could be confirmed: two payments of one invoice. Initiate now refuses while an attempt is in flight or the invoice is paid, and a unique index keeps one open payment per invoice (IR474).
0.343.0 (2026-10-26): A schedule tick that passed a whole window (a demo clock jump, a paused scheduler) sent the start and skipped the end as busy, leaving the AC on. Each unit now takes only the last minute the tick passed (IR473).
0.342.0 (2026-10-26): The last two HQ administrators could take identity.write from each other at the same moment, and the last one could move its own start later, leaving no one who can manage access. Changes to holders now wait for each other and a later start counts as ending (IR472).
0.341.0 (2026-10-26): Two changes at the same moment, each to the other of a customer's last two owners or a contractor company's last two contractors, both passed the keep-one check and left none. Each customer's and each company's changes now wait for each other (IR471).
0.340.0 (2026-10-26): Two RTO contracts may cover one unit; restrictions scheduled from both at the same moment could both pass the one-active-restriction check and leave two on the unit. Schedules now lock the units first (IR470).
0.339.0 (2026-10-24): HQ could create a second invoice of a contract whose period overlaps an invoiced one (only identical periods were refused), billing those days twice; an exclusion constraint refuses any overlap (IR469).
0.338.0 (2026-10-24): The realm asks for a one-time code only once a device is set up, so an HQ administrator added in Access & roles signed in with a password alone; a new HQ account now sets up its device in the set-up e-mail's steps and as a required action (IR468).
0.337.0 (2026-10-24): Registering a device reserves it for its planned unit; the list and detail say it is not bound yet and the detail offers Bind (with the planned unit) for its first binding instead of Rebind (business operation review 2026-10-15, IR467).
0.336.0 (2026-10-24): The client's job history called every report review “Report reviewed by HQ”, also the service partner's; it now says “Report reviewed” (business operation review 2026-10-15, IR466).
0.335.0 (2026-10-24): HQ's Add contractor creates a new contractor company (name) with its profile; before, it only gave a profile to an existing organization, and no screen created one, so the first contractor could not be added (business operation review 2026-10-15, IR465).
0.334.0 (2026-10-24): Each account added mails a set-up link to the address typed in, so a contractor or customer owner adds at most 30 accounts to their organization in 24 hours; the next is RATE_LIMITED with the time to wait, and HQ is not limited (IR464).
0.333.0 (2026-10-24): The common permission table (client user accounts, the contractor's company users) and the backend actors (identity provider, e-mail providers) describe adding users whose accounts are created at once (IR461).
0.332.0 (2026-10-24): A person a contractor or customer owner removed can be added again with the same e-mail, keeping one person and one sign-in account; HQ giving such a person a new membership points their sign-in at it (IR462). The accounts people are added with now carry the tenant, membership and role claims (the local realm declares them admin-only), and an end-to-end test signs in as a newly added technician (IR463).
0.331.0 (2026-10-24): HQ, contractors and customer owners add users whose sign-in accounts are created at once with a set-up e-mail; a contractor gives a technician an access end of at most a year, and no set-up e-mail goes out after it (DEC-79, IR461). The requirements and designs of FR-P11, FR-C19, FR-A17 and FR-A03 describe adding instead of inviting.
0.330.0 (2026-10-24): Two events opening the same alert at once no longer fail; they share the one open alert (IR460).
0.329.0 (2026-10-24): A technician's extension or new assignment refreezes their job history at its end (IR459).
0.328.0 (2026-10-24): Extending a contractor's access after it ended refreezes their job history at the new end (IR458).
0.327.0 (2026-10-24): An offer's expiry may not fall after its visit starts (IR457).
0.326.0 (2026-10-24): Assigning or offering a time that is already over is refused (IR456).
0.325.0 (2026-10-24): A proposal's reply-by may not fall after the proposed time starts, and a begun time cannot be accepted (IR455).
0.324.0 (2026-10-24): When an accepted proposal moves an offer's visit, the contractor's access window is widened to cover it (IR454).
0.323.0 (2026-10-24): Unit commands expire 5 s after their window, so an acknowledgement received in time is not lost on its way (IR453).
0.322.0 (2026-10-24): The contractor's offer acceptance no longer counts offers closed by HQ's cancellation or a reschedule as declines (IR452).
0.321.0 (2026-10-24): The SLA response metric leaves out the visits generated from a maintenance plan (IR451).
0.320.0 (2026-10-24): The SLA first-time fix no longer counts a plan's next visit on the unit as a follow-up (IR450).
0.319.0 (2026-10-24): A work report's time on site leaves out the periods HQ held the job and the time before a rework started (IR449).
0.318.0 (2026-10-24): Submitting a report while paused ends the pause, so its time is not counted on site (IR448).
0.317.0 (2026-10-24): HQ can record a manual payment for an invoice whose card payment failed (IR447).
0.316.0 (2026-10-24): The client's acceptance of a proposal checks its hold again, so a suspended contractor or a technician no longer able to come is not booked (IR446).
0.315.0 (2026-10-23): A contractor's decline withdraws the client's pending proposals that hold it, so the job is not offered again to that company (IR445).
0.314.0 (2026-10-23): A contractor's time change still waiting for HQ ends when its offer is declined or expires (IR444).
0.313.0 (2026-10-23): A contractor's time change sent to the client ends when HQ withdraws the client's proposal (kept) or it expires (declined), so the contractor is no longer blocked (IR443).
0.312.0 (2026-10-23): The client's job history leaves out HQ's cost and warranty records and the contractor's time change before HQ sends it on (IR442).
0.311.0 (2026-10-23): The Dependabot updates are taken, with Node 26, PostgreSQL 18 and TypeScript 6 (IR441).
0.310.0 (2026-10-23): An assignment whose technician's newly approved qualification no longer covers the visit is released like an ended access (IR440).
0.309.0 (2026-10-14): OPEN-BE-09 decided: an assignment whose technician's access ends before the visit is released by the maintenance scheduler and the job returns to be assigned (IR439).
0.308.0 (2026-10-14): HQ's notice of a reported problem opens the follow-up job (IR438).
0.307.0 (2026-10-14): A problem report's photos are listed with the follow-up job and opened with the new read operation jobs.getAttachment (210 operations, 231 routes, IR437).
0.306.0 (2026-10-14): HQ opens a certificate's uploaded document before verifying it: new read operation certificates.getContent (209 operations, 230 routes, IR436).
0.305.0 (2026-10-14): The gateway ignores a client-supplied request ID (IR435); the BFF routes are sent with no-store (IR434).
0.304.0 (2026-10-14): Report photos and signatures are sent with no-store (IR434); amounts are shown with thousands separators in every screen.
0.303.0 (2026-10-14): A technician is assigned only to a slot that ends within their access period (IR433); OPEN-BE-09 records HQ ending a booked technician's access.
0.302.0 (2026-10-14): The contractor's Users list marks a technician with an assigned job, and the page offers no Disable or Remove for it (IR432).
0.301.0 (2026-10-14): Internal query inputs are validated like operation inputs (IR431).
0.300.0 (2026-10-14): The public local session secret and service token are refused outside local runs (IR430).
0.299.0 (2026-10-14): A repeating failure of the scheduler or an event consumer is logged once a minute, with the recovery (IR429).
0.298.0 (2026-10-14): The outbox worker keeps the outbox, the processed-event records and the idempotency keys to their retention (IR428).
0.297.0 (2026-10-14): An outbox event that keeps failing is retried with a growing pause and dead-lettered after five attempts instead of stopping its consumer (IR427); the review log records IR404–IR415.
0.296.0 (2026-10-14): A corrected invite address gets the invitation, and a removed invite's unsent invitations are cancelled (IR426).
0.295.0 (2026-10-14): A failed e-mail is retried 1, 2, 4 and 8 minutes later instead of every 5 s (IR425).
0.294.0 (2026-10-14): Notification e-mails carry a Date header and an RFC 2047 encoded subject (IR424).
0.293.0 (2026-10-14): Security review — an invitation is e-mailed at most every 5 minutes per invite (IR423).
0.292.0 (2026-10-14): Review fixes — a contractor cannot disable or remove a technician who holds an assigned job (IR421); an accepted client user's e-mail stays, for HQ too (IR422).
0.291.0 (2026-10-14): Review fixes — the services start after Keycloak answers and refetch unknown token keys within 10 s (IR419); HQ changing a membership keeps an account its contractor or owner disabled closed (IR420); e-mails to ended memberships are suppressed and the mail worker locks its rows (IR418).
0.290.0 (2026-10-13): E-mails are sent: worker-notification delivers e-mail notifications and invitations through SMTP to Mailpit (http://localhost:8025) in development; resendInvite becomes a write that queues the e-mail (DEC-78, IR418).
0.289.0 (2026-10-13): Customer owners manage their users in the customer app — invite members and owners, change roles, disable, enable and remove (FR-C19, DEC-77, IR417); automation cards list a schedule's start and end as separate rows, and the editor puts them in their own boxes.
0.288.0 (2026-10-13): Contractors manage their own company's users: the partner app's Users screen (FR-P11, DD-P11, SCR-P11) on `partnerUsers.list/save/remove/resendInvite` and `identity.partner_users`; 208 operations, 229 routes (DEC-76, IR416).
0.287.0 (2026-10-12): the use case catalogue (127 use cases: UC-X 10, UC-C 36, UC-A 49, UC-P 16, UC-T 16) is in [01-requirements/use-case-catalogue.csv](01-requirements/use-case-catalogue.csv), exported from the Figma Use Cases page; the Figma HQ heading is corrected to 49 (IR415).
0.286.0 (2026-10-12): shadcn/ui phase 4: toasts are Sonner, the shared table is TanStack Table on the shadcn Table, and the charts are shadcn charts on Recharts; the page CSP allows Sonner's stylesheet by its hash (IR403).
0.285.0 (2026-10-12): shadcn/ui phase 3b: the search select is the Combobox, the automations menu a DropdownMenu, and the assistant and the mobile menu are Sheets (IR402).
0.284.0 (2026-10-12): shadcn/ui phase 3a: dialogs, tabs, switches, checkboxes, choice buttons and the row menus are shadcn components on Base UI; the CSP nonce reaches Base UI (IR401).
0.283.0 (2026-10-12): shadcn/ui adopted (DEC-75, supersedes DEC-03), phase 1. The shadcn foundation is in place, with the UI Guideline theme, and the product components (buttons, cards, badges, alerts, empty states and inputs) render shadcn components (IR400).
0.282.0 (2026-10-12): Icons part 7: the last character icons ("+ Add …", "⋯" menus) are Lucide icons, a guard test refuses character icons in every UI string, and the UI/UX specification states the icon rules (IR399).
0.281.0 (2026-10-12): Icons part 6: the Figma wireframes and components draw the same Lucide icons as the web, from 102 icon components on UI Guideline (IR398).
0.280.0 (2026-10-12): Icons part 5: link and button texts carry their arrows as Lucide icons, sort hints are words, and the Malay keys follow (IR397).
0.279.0 (2026-10-12): Icons part 4: the partner, technician and HQ screens use Lucide icons; the web code has no symbol or emoji icon left besides the link arrows (IR396).
0.278.0 (2026-10-12): Icons part 3: every glyph of the customer app's screens is a Lucide icon, icon-only buttons all have names, and ratings draw stars (IR395).
0.277.0 (2026-10-12): Icons part 2: the shared components and screens use Lucide icons, sort labels are words, status texts lose their glyphs, and badges, rows and ratings draw icons (IR394).
0.276.0 (2026-10-12): Every icon comes from one library, Lucide, through a shared Icon component (DEC-74); the sidebars, header, badges, banners and shared controls are converted, and the screens' remaining glyphs, the link arrows and Figma follow (IR393).
0.275.0 (2026-10-12): Every operation's result type now answers exactly its contract result, checked for all 204 operations; 30 writes that answered their read model (JobDetail, UnitSummary, DeviceDetail) answer the contract's MaintenanceJob, ACUnit and Device (IR392).
0.274.0 (2026-10-12): Every operation's input type now holds exactly its contract input, checked for all 204 operations by a test on each side; the device history reads, members.save and demo.trigger were brought in line (IR391).
0.273.0 (2026-10-12): Each payment write takes its own ID (`payments.confirm` paymentId, `payments.recordManual` invoiceId); cross-site scripting checked again; the redirects to sign-in after a refused session are under unit test (IR390).
0.272.0 (2026-10-12): Uploaded images are held to pixel limits read from their header (16,384 px a side, 50 megapixels), so a tiny file declaring billions of pixels cannot stall the browsers that open it (IR389).
0.271.0 (2026-10-12): A search term is matched as written: `%`, `_` and `\` are no longer wildcards in the four lists with a search filter; SQL built from input checked again; a unit import test that passed without checking now checks (IR388).
0.270.0 (2026-10-12): Checks round: no open redirect on the sign-in again path, and a test now pins the whole chain; the IdP sign-out's remaining paths are under test; the architecture boards' counts are in step (IR387).
0.269.0 (2026-10-12): Signing a user out everywhere also ends their sessions at the identity provider (Keycloak's admin logout locally, Cognito's AdminUserGlobalSignOut planned for production), so the next sign-in asks for the password at once; identity-api alone holds the service-account client (IR386).
0.268.0 (2026-10-11): Sign out everywhere in Access & roles and the customer's Users tab; a refused session goes to sign-in, and the next sign-in asks for the password; a sign-in in the revocation's own second is refused too (IR385).
0.267.0 (2026-10-11): HQ can sign a user out everywhere: `members.revokeSessions` (204 operations) records the time, and every token signed in before it is refused; Figma Admin 03-2 / 03-8 / 02-15 draw it (IR384).
0.266.0 (2026-10-11): The containerized web app uses the session store; every page sends a Permissions-Policy denying the camera, microphone, geolocation and other features no app uses (IR383).
0.265.0 (2026-10-11): The BFF keeps each sign-in in the server-side session store and deletes it at sign-out, so a copy of the session cookie stops working at once (IR382, closes OPEN-CT-03).
0.264.0 (2026-10-11): A checks round: no dependency advisory; the container design names the local AWS resources; the technician scopes by property and organization are under test (IR381).
0.263.0 (2026-10-11): A refusal over the write limit says how long to wait on every screen, in the display language, and Group control waits and sends the command again (IR380).
0.262.0 (2026-10-11): "Mark all as read" is one write, `notifications.markAllRead` (203 operations), so it no longer uses up the write limit of 60 a minute; opening a customer alert uses it too. The catalog's authorization was reviewed with no other finding (IR379).
0.261.0 (2026-10-11): A coverage round tests what no test reached: the owner-only refusals of a client member, and the service configuration with the write limit (IR378).
0.260.0 (2026-10-11): The stored write responses (`platform.idempotency_keys`) are under row-level security too: they are tenant data, and every reader runs in a tenant transaction (IR377).
0.259.0 (2026-10-11): Row-level security covers partitions too. Read directly, a partition does not apply its parent's policy, and the four default partitions had none, so a service role could read other tenants' rows there (IR376).
0.258.0 (2026-10-11): The write limit per membership is built: 60 writes a minute, counted in the shared cache across instances and services. The write over the limit is RATE_LIMITED with the seconds to wait, and the apps say how long (IR375).
0.257.0 (2026-10-11): On https the cookies carry the `__Host-` / `__Secure-` prefixes, so a sibling subdomain cannot set or shadow them, and every cookie is removed with the attributes it was set with (IR374).
0.256.0 (2026-10-11): Container hardening. The local stack's data stores, broker, identity provider and API are reachable only from this machine. Our own containers drop every Linux capability, and the two `:latest` images are pinned (IR373).
0.255.0 (2026-10-11): Server-side request forgery. Every outbound request goes to a configured address, and no request names a target. A path parameter `.` or `..`, which `fetch` would resolve into another path, now names no route (IR372).
0.254.0 (2026-10-11): Cross-site scripting. The apps insert no raw markup, render no user URL as a link and keep their strict nonce policy. The gateway's Swagger UI is now one pinned release with integrity hashes, under its own Content-Security-Policy (IR371).
0.253.0 (2026-10-11): Rate limits. The BFF relay reads at most 1 MiB, where it used to read a body of any size into memory, and the local identity provider locks an account after 10 failed sign-ins, as Cognito does. The per-session write limit waits for the shared counter store (IR370).
0.252.0 (2026-10-11): Secrets. The repository, its history and the client bundles hold none. Env files stay out of git and images (Next.js would copy them into the standalone output), and the Go logs mask secret-named values and personal data (IR369).
0.251.0 (2026-10-11): Uploads. File names are labels without control, path or bidirectional formatting characters (the web cleans them, the API refuses them). A photo opens under a name in any script (RFC 5987 header), and CSV exports keep formula-like cells as text (IR368).
0.250.0 (2026-10-11): Authentication. The Core API accepts access tokens only (an ID or refresh token of the same client is refused), and on https the BFF refuses to run its session cookie without a real `SESSION_SECRET` instead of using the local key (IR367).
0.249.0 (2026-10-11): Authorization by target. Every operation a client, contractor or technician may call is tried with another party's records. Fixed: a technician moving another unit's device, `automations.fire` returning a stored result before authorization, and six writes checking the version before the scope (IR366).
0.248.0 (2026-10-11): SQL built from caller input was reviewed: no caller text reaches a query. The sort direction becomes an SQL keyword where it is used (`paging.Direction`), so no ORDER BY depends on an earlier check, and every list operation refuses an injected direction in the tests (IR365).
0.247.0 (2026-10-11): Dependency advisories are scanned: golang.org/x/text 0.41.0 fixes GO-2026-6629, and vitest 4.1.11 removes tinypool's critical and @vitest/mocker's moderate advisories. The lint tool's braces chain has no fixed release and is accepted; `make vuln` runs govulncheck (IR364).
0.246.0 (2026-10-11): The backend Go design describes the code as built: package per business area, one transaction-script function per operation with pgx SQL, the operation pipeline in internal/ops, and the first plan's unbuilt parts (sqlc, domain/, types_gen.go) listed as such (IR363).
0.245.0 (2026-10-11): Errors are announced at once: error banners are alerts and error toasts go to an alert region (IR362).
0.244.0 (2026-10-11): Dialogs keep keyboard focus: focus moves in when one opens, Tab stays inside, Escape returns focus to the trigger, and only the innermost of stacked dialogs answers (IR361).
0.243.0 (2026-10-11): The axe-core check also covers the main dialogs (16 call sites), and the shared checkbox is 20 px for WCAG 2.5.8 target spacing (IR360).
0.242.0 (2026-10-11): Accessibility: secondary text meets WCAG AA contrast (muted #5B6E84, subtle #64788E, in the web and the Figma variables), and the remaining axe findings are fixed. The smoke crawl now fails on any critical or serious axe-core violation (IR359).
0.241.0 (2026-10-11): The BFF's POST routes refuse other sites (CSRF), the apps' browser code relays reads only (a contract test checks it), and the unused browser write path is removed (IR358).
0.240.0 (2026-10-11): Sign-out ends the identity provider's session too, so a copied session cookie cannot be refreshed after sign-out (IR357).
0.239.0 (2026-10-11): Several scheduler instances per domain share the work through an advisory lock per domain and tenant; the background tick skips a held tenant, a demo clock jump waits (IR356, OPEN-BE-08).
0.238.0 (2026-10-11): The web apps send the security headers of network architecture §6 themselves: a nonce Content-Security-Policy per page, nosniff, a referrer policy, no framing, and HSTS over HTTPS (IR354). Integration checks of an empty result also require the status (IR355).
0.237.0 (2026-10-11): A coverage round tests the validation rules no test reached, removes a filter branch of `restrictions.forInvoice` that REST could never send, and gives HQ readers the contact window as IR42 says (IR353).
0.236.0 (2026-10-11): A technician links report photos to an inspection finding (“+ Link photo”), and the partner and HQ reviews name each finding's photos (IR352).
0.235.0 (2026-10-11): The shared inbox offers “Mark all as read”, and the technician's test run whose end got no answer offers “Retry end command” (IR351).
0.234.0 (2026-10-11): The HQ model and factor editors mark a draft (“Editing → v<n>”), name its changes, offer Discard and save only a change; firmware candidates are chips with “+ Add version” (IR350).
0.233.0 (2026-10-11): MRV reports attach evidence from the photos of accepted work reports: the new read `attachments.list` (202 operations) closes IR203's open point, and the report dialog gains “+ Add evidence” (IR349).
0.232.0 (2026-10-11): The HQ policy editors show the notification a recipient gets (notifications.preview takes the alert's severity) and test a saved policy or rule with a synthetic reading through automations.simulate (IR348).
0.231.0 (2026-10-11): HQ edits the default policy: the six rules' limits as the template for every unit, each customer's switch of a rule with a reason, and a copy of a rule as a customer's policy (IR347).
0.230.0 (2026-10-11): The HQ Policies tab follows the alerts' customer → property → unit scope (the default policy first in a unit scope), opens a new policy for the scoped customer at once, has Show disabled and edits the “Only if …” days and hours (IR346).
0.229.0 (2026-10-11): HQ creates alert policies: “+ New policy” asks for the owner customer, the editor adds and removes recipients, switches the policy on, discards and deletes; the unit page's links open the policy or a new draft, and alert recipients on HQ's side need alert.read (IR345).
0.228.0 (2026-10-11): A firmware campaign records who scheduled it (FirmwareCampaign.createdByMembershipId), and the HQ detail names that member (IR344).
0.227.0 (2026-10-11): The HQ firmware campaign detail shows Figma 04-9's facts (model / version with the signed digest, window, auto-pause, start, created) and names each device with its unit (IR343).
0.226.0 (2026-10-11): The Figma Use Cases page shows the demo clock starting the warranty and certificate reminders and the monthly payout drafts (UC-A08, UC-P12, UC-A34; IR342).
0.225.0 (2026-10-11): A billing scheduler (`worker-scheduler-billing`) generates the contractor payout drafts of the month that ended on the 1st, once per month (BR-A23, BR-P10, IR341).
0.224.0 (2026-10-11): HQ is reminded 90 and 30 days before a unit's warranty ends without a contract (BR-A19); notifications gain the warranty_expiring type (IR340).
0.223.0 (2026-10-11): Firmware campaigns run on the equipment scheduler — the customers' notice 24 h before, the start, waves at 95 % success inside the install window, skips with reasons, auto-pause and completion; HQ sees each wave's state and each device's reason and time (IR339).
0.222.0 (2026-10-11): HQ Jobs rows show a pending follow-up with its classify-by time (JobSummary gains createdAt, followUpOfJobId and followUpClass); §10 counts the classify-by time as an app display and records the monthly report e-mail as a user decision (IR338).
0.221.0 (2026-10-11): The work window warning reads as Figma shows it — the job workspace's Work window line and banner and the overview's "window ends in n min"; backend architecture §10 counts it as shown by the technician app, not as a missing scheduled item (IR337).
0.220.0 (2026-10-11): Certificate expiry reminders (BR-P09) go to the contractor admins 60, 30 and 7 days before expiry from the maintenance scheduler; notifications gain the certificate target and the certificate_expiry type; backend architecture §10 states the 30-day expiring status (IR336).
0.219.0 (2026-10-11): The wireframes, User Flows, Use Cases and screen catalog match screen for screen; the backend architecture lists the scheduled transitions that are built and those that wait (OPEN-BE-08); the database design names the six tables nothing uses yet (IR335).
0.218.0 (2026-10-11): docker/ matches the container design (Keycloak realm, Mosquitto, WireMock, OpenTelemetry collector); the container design names the AWS, MQTT, Stripe, weather and OpenTelemetry variables that nothing reads yet and the LocalStack resources prepared for them (IR334).
0.217.0 (2026-10-11): The BFF session cookie is sealed with AES-256-GCM, so the browser keeps an opaque value instead of readable tokens (the server-side store stays OPEN-CT-03); the container design lists the ECS services and the variables compose.yaml and the code use; ten design documents that still read IR01–139 now read IR01–IR333 (IR333).
0.216.0 (2026-10-11): Every VALIDATION check of the integration suite now names its field, including the single checks, the tables with run-made IDs and the tables with an expected-code column; a default-policy check that passed on a 409 and an accept check without its job are fixed (IR332).
0.215.0 (2026-10-11): The integration tests' VALIDATION tables now name the field each case is refused for (47 tables, about 280 cases); three cases that missed their rule are fixed; audit.list names the missing end of its period (IR331).
0.214.0 (2026-10-11): Coverage round 5: the CSV import validates again at commit (one new property for two rows, a serial bound since the preview), diagnostics, the inbox period and payment-reminder target; two checks that passed for another reason now name their field; coverage 88.3 % (IR330).
0.213.0 (2026-10-11): The Figma System Architecture and Use Cases follow IR327 (201 operations, 221 routes, browser reads through the BFF, the resolution notes); coverage round 4 reaches the demo trigger rules, the REST binding, summary counts, the monthly report figures and plan re-anchoring; coverage 88.2 % (IR329).
0.212.0 (2026-10-11): Coverage round 3: the Core API tests now reach work-report edges, retried offset retirements, payout reductions, the client's restriction history, offer expiry at the slot start and other paths; coverage 88.1 % (IR328).
0.211.0 (2026-10-11): An alert's resolution cites its evidence. The new read `alerts.evidence` lists the candidates — the alert's own evidence, valid remeasurements after detection and device recoveries — and `alerts.resolve` accepts only them, at least one for an alert without a policy. The HQ Resolve dialog and the technician's resolution pick from them (IR327).
0.210.0 (2026-10-11): Coverage round 2: the contractor inbox, schedule boundaries and offline diagnostic ends are tested; two open questions are recorded for the product owner — back-to-back schedules on one unit, and plan recurrence in UTC (IR326).
0.209.0 (2026-10-11): Coverage round: the Core API tests now reach the SLA standing, slot-proposal holds, self-authored reviews, restriction retry rules, a missing emission factor and alert-policy owners and switched-off default rules; coverage 87.7 % (IR325).
0.208.0 (2026-10-11): HQ offsets gain the customer, status and created filters and say when a record is outside them; with this the HQ frames 10–25 match their screens, apart from data the seed does not hold (IR324).
0.207.0 (2026-10-11): HQ baselines show the scope count, each version's quality and the editor's texts as Figma draws them; automation policies gain the save footer with Discard, Show disabled and simulation facts of any kind with + Add fact (IR323).
0.206.0 (2026-10-11): HQ contractor payouts gain the period, contractor and status filters, a statements table with dated statuses and a Generate drafts dialog for months that have ended; contracts show the scope and plan counts, each row's eligibility and the editor's sections as Figma draws them (IR322).
0.205.0 (2026-10-11): HQ Access & roles gains the organization filter and search-selects, and no longer opens another membership for an unknown one; billing filters by billing months, with the paid tile for the period, and links the invoice's restrictions to the Restrictions screen; restrictions filter by cause invoice and link each unit (IR321).
0.204.0 (2026-10-11): The HQ audit explorer follows SCR-A16 and Figma: actor and target filters and the open entry in the URL, Filter by actor / ID / target, the correlation trace, related restriction, command, job and unit with links to their screens and Load command, and why nothing shows. The device tab loads events only for a picked device, with the sequence, the unit at the time, alerts and the audit trail of its notes. A unit link without its customer opens the unit under its customer (IR320).
0.203.0 (2026-10-11): The HQ Devices tab now draws what Figma 246:2 and the technician's device screen draw: the list in serial order with state chips and a search, and the detail with tiles, the bound unit, the actions, sensors with Calibrate →, the operation and calibration history and the events. Users without restriction.read see a customer's active restriction from its contracts (IR319).
0.202.0 (2026-10-11): The HQ Alerts tab is rebuilt as DD-A05 and Figma describe it. The scope, severity, status and selected alert are in the URL; the detail explains why the alert was raised and its activity; Request maintenance opens New job for the unit with the alert as symptom, and Open unit goes to the unit edit. The seed now gives rows without createdAt the fixture's seedCreatedAt, so HQ no longer reads a customer "since Oct 2026" (IR91). A broken i18n test from the previous round is fixed (IR318).
0.201.0 (2026-10-11): Eleven contractor screens and nine technician screens were compared with their Figma states. The contractor screens match. The technician's job workspace gains the site's access instructions and, inside the window, links to the unit's alert evidence and diagnostics for an assigned job too (IR94, IR283). The technician language spec now walks a job on the fresh seed (IR317).
0.200.0 (2026-10-11): The dev DB was reset to the seed and the whole E2E suite now passes on it (73 passed, 8 skipped by design). Four specs had passed only on E2E leftovers, and the filter-care Request cleaning test had never run. The fixture contract gains one filter cleaning (demoSeed.filterCleanings), so Meeting room AC is overdue as in Figma 07j. The cross-app scenario books after the seed's busy week, and the QR scan signs in as the seed's technician with an open job (IR316).
0.199.0 (2026-10-11): Sixteen customer screens were compared with their Figma states. The unit screen gains ✎ Rename (DD-C03). The alert inbox calls an open window or poor insulation a possible load cause, not a fault, and offers Request repair only for faults (IR243). An offline AC offers a repair request (Figma 02h), and the users page names its customer. The E2E leftovers in the dev data are recorded for a reset (IR315).
0.198.0 (2026-10-10): A Vitest test now checks the web's result types against the contract: fields, nulls and variants. It found the undeclared Blob result of attachments.getContent, which is now BlobContent, and contract types wider than the API, which are now narrowed: the conditions of customer automations and HQ policies, and the filter-care channels. Web fixes: restriction commands read "undefined" in the unit history; the automation editor broke a ventilating rule; diagnostic control and alert evidence failed on a job whose window had ended. Currencies, metrics and sensor units are typed by the contract (IR314).
0.197.0 (2026-10-10): The web's Core API calls are typed by the contract. make gen copies service-contracts.ts into the web, and coreOp / coreAll / callOp / useOp type each operation's input. Twelve mappers and the Server Actions use the contract's types. The typing found an invalid sort in a test, offer writes without an offer ID, and null reasons (IR313).
0.196.0 (2026-10-10): Fixed: the customer overview never named a schedule's next run in API mode, because it asked automations.nextRuns for 4 runs where the API fixes 8. A Vitest test now checks the web's 368 literal Core API calls against the contract: operations, input fields, catalog filters and fixed values. The audit targetKind filter and the file bytes are corrected in service-contracts.ts (IR312).
0.195.0 (2026-10-10): Every SQL statement of the Core API's modules now runs in at least one test, a rule in backend design §9. The four that never ran are tested: a new qualification grant, the demo command-sent event, a property scope and the 48-hour rule of an offered periodic visit. No other parameter-type fault like IR310's was found (IR311).
0.194.0 (2026-10-10): Fixed: HQ could not change the role or status of a client user who had signed in. The membership update failed on a parameter PostgreSQL read as text. New tests cover the explicit restriction release, a forecast without readings, campaign refusals and the internal queries between domain services; Go coverage is 87.4 % (IR310).
0.193.0 (2026-10-10): The demo job actions run in the tab again, so a refused note reaches its dialog. New tests cover contractor quality figures (arrival in window, first-time fix, rework rate), import refusals, payout conflicts and statements without a rate card, alert threshold operators and busy-time merging, and the demo job and client-user stores. Go coverage is 87.3 % (IR309).
0.192.0 (2026-10-10): Uploads must be what their bytes are (PNG, JPEG or PDF signature). The upload Server Actions send the bytes' type, and a refusal names the file. New tests cover the remaining input rules, a reschedule after a contractor assignment, partner proposal refusals, the report submit checks and the reconcile paths; Go coverage is 87.0 % (IR308).
0.191.0 (2026-10-10): Coverage round. New tests cover the BFF session (signed cookie, refresh, return paths), the DAL, command polling, the input rules of 79 operations, and payment, restriction, policy and plan refusals; Go coverage is 86.4 %. Two web fixes: inherited names are no longer accepted as a role, and coreAll stops at its maximum (IR307).
0.190.0 (2026-10-10): The customer assistant uses the Core API in API mode: `voice.resolveIntent` in the language chosen in its header, a change confirmed before one `commands.create` labelled `source: voice` (client only), an ambiguous room asked by room then AC, and the device's microphone consent (off = text only). Its suggestions are sentences of the fixed grammar, and Figma 09a–09g now match (IR306).
0.189.0 (2026-10-10): Audit entries carry the actor's current display name (`AuditView.actorName`, null for system actors). HQ sees who acted on the audit log, the restriction exception screen and offset events; customer projections never include a name (IR305).
0.188.0 (2026-10-10): The HQ audit log in Malay, with entry times and the period filter in the user's time zone. Every business screen now follows the display language. The browser demo and the assistant answers are still English (IR304).
0.187.0 (2026-10-10): HQ automation policies in Malay — the When → Then sentences, the editor, the conflict order and the simulator with its decisions and reasons (IR303).
0.186.0 (2026-10-10): HQ access & roles in Malay — memberships, roles, scopes, the permission matrix and revoke. The valid period is typed and shown in the user's time zone. The override-only demo actor no longer shares the name "hq-operator" (IR302).
0.185.0 (2026-10-10): HQ restrictions and the exception screen in Malay — state chips, progress, the lifecycle, units with their apply and release states, the schedule dialog and the four exception actions. Restriction times are shown in the user's time zone, and HQ types the execute-after and grace/exception ends in it (IR301).
0.184.0 (2026-10-10): HQ contracts in Malay — the list with plan types, the editor with restriction eligibility, the SR19 block and the save summary; contract periods stay Kuala Lumpur days, written in the user's language (IR300).
0.183.0 (2026-10-10): HQ billing in Malay — invoices with payments, reminders, the related restriction and inquiries, the inquiries tab and contractor payouts. Billing periods, due dates and pay dates stay Kuala Lumpur days, written in the user's language and named when the time zone differs; the reminder preview is the customer's message (IR299).
0.182.0 (2026-10-10): The HQ offset demo in Malay — records with their states, steps, attempts and audit events, the market concept and the demo quote. Attempt, event and expiry times are in the user's time zone; a quote's period stays Kuala Lumpur time (IR298).
0.181.0 (2026-10-10): The HQ MRV workspace in Malay — Scope 2 reports with their versions, condition snapshots, evidence and demo reviews, the new-report preview, and the emission factors. Report periods stay Kuala Lumpur time, typed and named so; demo review times are in the user's time zone (IR297).
0.180.0 (2026-10-10): The HQ energy analysis in Malay — the analysis scope, figures and calculation conditions, and the baselines with their editor — while its analysis and baseline periods stay Kuala Lumpur time, typed and named so (IR296).
0.179.0 (2026-10-10): Table rows that open a record take the keyboard focus and open with Enter or Space (IR294). The HQ device registry in Malay — models, IoT devices and firmware campaigns — with its times in the user's time zone; a campaign's start is typed there while its install window stays the device's local time (IR295).
0.178.0 (2026-10-10): HQ customers & units in Malay — the register, one customer's locations, units and unit edit, alert policies, users, warranty & coverage and the CSV import — with instants in the user's time zone and installation, warranty and contract dates kept as Kuala Lumpur days (IR293).
0.177.0 (2026-10-10): The HQ alerts and alert policies in Malay, with the alerts' times in the user's time zone; the policy editor offers only the seven metrics the Core API takes for HQ (DD-A05, IR292).
0.176.0 (2026-10-10): The HQ Plans, Contractors and SLA tabs in Malay — every tab of maintenance jobs now follows the display language. A plan's dates and an SLA target's start are in the user's time zone; the contractor register's dates stay Kuala Lumpur days. An SLA breach carries its response minutes, and a job cancelled before its response was due no longer counts as a miss (IR291).
0.175.0 (2026-10-10): The HQ Jobs tab in Malay — tabs, scope, stage tiles, filters, rows, the job detail, the eight dialogs and New job — with its times in the user's time zone and the times HQ types read in it; business days stay Kuala Lumpur days. jobs.list gains a `type` filter, and the tab no longer filters in the browser, so its total counts what it shows (IR290).
0.174.0 (2026-10-10): The HQ overview in Malay — filters, KPI tiles, the energy-saving forecast, the power and connection axes, the job statuses and the billing card — with its as-of time in the user's time zone and the period in Kuala Lumpur days, named so (IR289).
0.173.0 (2026-10-10): The technician's QR scan dialog in Malay; the matched job's window is a span in the user's time zone while “today” stays the Kuala Lumpur day — every technician screen now follows the display language (IR288).
0.172.0 (2026-10-10): The technician's devices and one device's events in Malay — list and filters, tiles, binding, actions, sensors, operation and calibration history, the firmware card, events, the five dialogs and refusals — with every time in the user's time zone; event types, evidence sources and versions stay codes; acknowledging a device's alert needs alert.read (IR284); dictionary keys can name a context ("tamper::Clear", IR287).
0.171.0 (2026-10-10): The technician's diagnostic control in Malay — state tiles, command history, test-run states, capability, restriction and authorization, refusals and the confirm dialog — with its times in the user's time zone; command codes stay codes; before the work window it says when control opens (IR286).
0.170.0 (2026-10-10): D08 recovery in the Core API's demo evaluation: a valid reading past the recovery threshold resolves the policy's open alert with the reading as its reason and the evaluation event as evidence; alerts without a policy stay open (IR66); the next breach opens a new alert linked by previousAlertId (IR285).
0.169.0 (2026-10-10): The technician's alert evidence is built as in Figma — the alert with its policy's condition, the evidence and the latest reading, resolution, history and related records — in Malay. Every Alert now carries `rule`, the condition of its policy or default rule read with it, so technicians and contractors see it without reading policies; a technician on the unit acknowledges with alert.read, and resolving still needs alert.resolve (IR284).
0.168.0 (2026-10-10): The technician's unit screen is built as in Figma — the register with “Not registered” for what is missing, the components, the technician's jobs on the unit, the open alerts, the latest values (last known while offline) and one metric over 1 h / 24 h / 7 days with the other metrics and the period's events — in Malay; SCR-T02, DD-T02 and DD-T03 list the reads it makes (IR283).
0.167.0 (2026-10-10): The technician job workspace in Malay — checklist, readings, parts, time on site, report, versions and the check-in, can't-make and sign-off dialogs; the work window and the times of the page in the user's time zone, formatted by the server first (IR282).
0.166.0 (2026-10-10): The technician overview in Malay; job windows and alert times in the user's time zone, today's timeline in Kuala Lumpur hours (IR281).
0.165.0 (2026-10-10): The contractor's unit view is built as in Figma — the job context with its access window, past work, alert evidence, readings with their quality and the last 24 hours, and after the delegation the job's history snapshot — in Malay too. Every contractor screen now follows the display language (IR280).
0.164.0 (2026-10-10): The contractor's payouts in Malay, the statement PDF too; pay dates read as Kuala Lumpur days, acceptance and payment dates in the user's time zone (IR279).
0.163.0 (2026-10-10): The contractor's job history in Malay; the latest event reads relative to now ("today 9:05 am MYT") and every time is in the user's time zone (IR278).
0.162.0 (2026-10-10): The contractor's Certifications tab is built as in Figma: KPIs, one row per technician and qualification with the jobs an ending certificate blocks, the assignment impact, renewal and new-certificate uploads, and training requests, in Malay too. Certificate files above 1 MiB were refused by the Core API's body limit; they now pass up to 10 MB (IR277).
0.161.0 (2026-10-10): The contractor's Team & capacity is built as in Figma: date, qualification and active-only filters, each technician's day, the team's week, the qualification grants, unavailable days that list the assignments they overlap, and another company's roster as not found. It is in Malay too; `session.get` now returns the organization (IR276).
0.160.0 (2026-10-10): The contractor's schedule in Malay. The job's times are in the user's time zone and an extension's end is typed there; the team's week stays in Kuala Lumpur time and says so (IR275).
0.159.0 (2026-10-10): The contractor's quality review in Malay, with every time in the user's time zone (IR274).
0.158.0 (2026-10-10): DEC-03 decided by the product owner. The build's in-house components, forms and dictionaries stand instead of the earlier library proposal; the UIUX specification and the role designs now describe them (IR273).
0.157.0 (2026-10-10): The contractor's offer and job page in Malay. Every time is formatted on the server; a proposed time is typed in the user's time zone (IR272).
0.156.0 (2026-10-10): The contractor job list in Malay, with slots and deadlines in the user's time zone. A row no longer takes its colour from English text (IR271).
0.155.0 (2026-10-10): The contractor overview in Malay, the first partner screen. The period and today's timeline stay Kuala Lumpur days and hours; the other times use the user's time zone (IR270).
0.154.0 (2026-10-10): A failed action's toast and each route's loading and error states in Malay, for all four apps; the i18n key check also covers the route names (IR269).
0.153.0 (2026-10-10): The last sign-in is recorded from the token's sign-in time (OIDC auth_time) in business time, so the customer's and HQ's Users lists show it. New column identity.users.sign_in_auth_time (IR268).
0.152.0 (2026-10-10): The customer's contracts & payments and users in Malay, which completes the customer screens. Due dates and contract periods stay Kuala Lumpur business days; payments and other events use the user's time zone. Last sign-in turns out never to be recorded, which is planned for the next round (IR267).
0.151.0 (2026-10-10): The customer's air quality in Malay, with every time in the user's display time zone; the 7-day window still starts on a Kuala Lumpur day. A unit outside a room now points to HQ instead of a room assignment the customer cannot make (IR266).
0.150.0 (2026-10-10): The customer's energy & cost and carbon offsets in Malay. Both pages open on the same default unit, and rounding follows the decimal as written (IR265).
0.149.0 (2026-10-10): The customer's automations in Malay; a rule's runs stay in its own time zone. The schedule preview's end time is fixed and an automations E2E spec added (IR264).
0.148.0 (2026-10-10): Units & locations in Malay with times in the user's display time zone. The language E2E specs put the user back in afterEach, so a timed-out spec no longer leaves a user in Malay (IR263).
0.147.0 (2026-10-10): The customer's maintenance in Malay, with times in the user's display time zone. Preferred times are typed in that zone (NFR-08), and an empty date no longer crashes the request form (IR262).
0.146.0 (2026-10-10): The customer's alerts — inbox and alert policies — in Malay with times in the user's display time zone. Inbox rows carry their status state, so the screen no longer compares English words (IR261).
0.145.0 (2026-10-10): The customer overview in Malay with times in the user's display time zone. Times on the days next to now read "today", "yesterday" or "tomorrow"; the period note stays in Kuala Lumpur time (IR260).
0.144.0 (2026-10-10): The customer's unit screen in Malay with times in the user's display time zone (AT-X01-N). The state badges are translated on every screen. The translation library (i18next in the UIUX table) is recorded with DEC-03 (IR259).
0.143.0 (2026-10-10): Bahasa Melayu on the shell, Preferences, Demo controls and the inbox. The English text is the dictionary key, and a test checks the keys. Inbox times use the user's language and time zone with the zone's abbreviation. Other screens are still English (IR258).
0.142.0 (2026-10-10): The frontend design (common.md §1, §4) describes the build — one Next.js app per role, Server Components through the DAL, Server Actions, URL state. Demo data is kept per tab and a reload brings back the seed (FR-X05). Open: the DEC-03 libraries and Bahasa Melayu (IR257).
0.141.0 (2026-10-10): An end-to-end scenario follows a customer request through HQ's offer, the partner's acceptance and assignment to the technician's overview, and cancels it; a customer request spec too (IR256).
0.140.0 (2026-10-10): The technician's one-tap QR labels are the units of the open jobs, the only ones a scan resolves (IR254). More end-to-end specs: customer alert policies and filter care, partner job tabs, the technician QR scan (IR255).
0.139.0 (2026-10-10): A Playwright end-to-end suite in service/web/e2e signs in through the UI and checks every app's pages, session, preferences, demo panel and the HQ jobs period (IR252). A technician's job notifications follow the assignment, as the job itself does (IR253).
0.138.0 (2026-10-10): The sign-in page renders on the server with each role's Figma texts, goes through the BFF sign-in with the kept returnTo, and says why a sign-in came back (IR251).
0.137.0 (2026-10-10): Demo controls follow Figma 10e and run on the Core API in API mode — the scenario clock with +1 min / +1 hour, Device offline and Restore connection on the role's devices, Expire session; reset and transport delay stay in the browser demo (IR249). Sign out ends the BFF session (IR250).
0.136.0 (2026-10-10): The two-step verification dialog shows the setup QR code and six code boxes as in Figma 10g (IR247). The frame of the shared screens renders per request, so it keeps the signed-in user after a Server Action (IR248).
0.135.0 (2026-10-10): The HQ overview job-status rows open the Jobs tab with the scope and the period, which narrows the list and the stage totals (IR245). Preferences read and save through the Core API — language, time zone, a client's location consent and monthly report e-mail, two-step verification (IR246).
0.134.0 (2026-10-10): HQ overview from admin.summary — customer, property and period in the URL, the as-of line, KPIs with scoped links, the energy-saving forecast, power and connection bars, all job statuses and billing per currency (IR244). No screen shows fixed demo values in API mode any more.
0.133.0 (2026-10-10): Customer alert policies from the Core API — default rules switched by the owner, own policies with When / Then and attached ACs, on / off, the editor with its summary sentence, delete; Session.customerId for client sessions; the alert inbox gets the unit filter and View unit / Book cleaning / Request repair (IR243).
0.132.0 (2026-10-10): The shell names the signed-in user and organization and counts its sidebar badges from the Core API (Session.displayName / organizationName, IR241); the customer alert inbox reads its read state from the notifications and shows the real status (IR242).
0.131.0 (2026-10-10): Customer overview from the Core API — property, unit and period in the URL, tiles for the selection, the unit table from the latest measured readings (not the AC setting), energy against the previous period, emissions, air quality, Needs attention and automations (IR240).
0.130.0 (2026-10-10): Filter cleaning reminders from the maintenance scheduler — every 15 minutes an overdue AC gets one reminder per cleaning cycle: a maintenance Alert (“Filter cleaning reminder”) and cleaning_due notifications to the owners or all users by app and e-mail; a later cleaning resolves the Alert (IR239).
0.129.0 (2026-10-10): Customer Filter care from the Core API — run time, progress and status per AC with area summary rows, Mark cleaned on every row, Request cleaning prefilled, and the owner’s reminder settings read back with the new `filterCare.getSettings` (200 operations); Mark cleaned now restarts the run time at 0 h (IR238).
0.128.0 (2026-10-10): Customer maintenance requests from the Core API — rows and detail with notes, history and the accepted report, new request, answers to a proposed time, plan-visit reschedule, cancel, notes, Confirm & rate and Report a problem with photos; the client sees the technician’s name once accepted (IR237).
0.127.0 (2026-10-10): HQ SLA by customer from the Core API — the scorecard now returns the targets per plan type and each customer’s plan, so the tiles show targets and the edit dialog its current values; breaches link to their jobs; CSV export (IR236).
0.126.0 (2026-10-10): HQ contractor register from the Core API — contractor organizations with or without a profile, 90-day KPIs, profile add / edit, offer suspension with a reason, rate card versions from a future date and certificate verification; the Jobs tab no longer offers to suspended contractors (IR235).
0.125.0 (2026-10-10): A completed job releases its assignment (DEC-73): it no longer books the technician or grants unit access, the technician keeps the job as history at once, and the job still names who did the work (IR234).
0.124.0 (2026-10-09): HQ maintenance plans from the Core API — plans in the scope, the plan form with the next date stored in UTC, Generate job with the CONFLICT banner, New plan; a plan’s job books its occurrence; link colours apply again (base-layer element styles); technician device events without an assignment show a notice (IR233).
0.123.0 (2026-10-09): HQ job detail completed on the Core API — the submitted report with Open report, Return for rework / Accept (a contractor’s job only by escalation with a reason), cost lines with totals per currency, New job in two steps (create, then book one of its preferred times) and contractor access extension (IR232).
0.122.0 (2026-10-09): HQ maintenance jobs from the Core API — scope, stage counts, filters and the job list; the client’s preferred times with free HQ technicians, booking with the time locked or as a contractor offer, proposals, contractor time changes, hold, cancel and follow-up classification (IR231).
0.121.0 (2026-10-09): Technician unit QR scan from the Core API — the label, a device serial or the unit ID resolves to the unit and the next own job on it; units outside the assignments read as unavailable (IR230).
0.120.0 (2026-10-09): Technician overview from the Core API — tiles, new assignments to accept, today’s and all assigned jobs with what can be done now, today’s timeline, alerts on the assigned units and reports by state; uploaded photos survive container restarts and lost files read as not found (IR229).
0.119.0 (2026-10-09): Contractor job history from the Core API — the jobs after acceptance with tabs, counts and the latest event, one job’s timeline with what the customer sees, notes and notification previews for the job’s recipients (preview only on completed jobs); previews take a message as long as a note (IR228).
0.118.0 (2026-10-09): Contractor schedule & assignments from the Core API — the jobs to (re)assign with their delegation windows, the agreed visit time locked, extensions that keep the start, technician candidates with reasons and the team’s week; job summaries carry the access window (IR227).
0.117.0 (2026-10-09): Contractor offer and job detail from the Core API — accept, decline with a reason, propose another time and withdraw it, who can take the visit, the status timeline and the target unit; the offer states when it was offered and the access period, its pending time change survives a reload, and accept / decline take only their own fields (IR226).
0.116.0 (2026-10-09): Contractor job list from the Core API — status tabs with counts, sort, the overview’s period, cursor paging — and the job summary names the technician of its active assignment; both test suites run on fresh databases at the same time (IR225).
0.115.0 (2026-10-09): Contractor overview from the Core API — one period for KPIs, progress, actions and capacity, today’s timeline, recent job activity — and the offer decline event name fixed (IR224).
0.114.0 (2026-10-09): The web apps call the Core API at its REST routes (route table generated from the operation catalog, one request mapping shared by the data access layer and the BFF relay); `POST /v1/ops/<operation>` is retired; malformed IDs in paths are not found; crawl findings fixed and the remaining fixture content on browser-read screens listed (IR223).
0.113.0 (2026-10-09): Every Core API operation has REST routes with proper HTTP methods — reads GET with the input in the path and the query string, creates POST, updates PUT, deletes DELETE, business commands POST …/{id}/<verb> — catalogued in `rest_routes` of the operation catalog, served by the domain services and the gateway, used by the integration tests and described in Swagger (IR222).
0.112.0 (2026-10-09): Technician job workspace through the server — assignment, check-in with the scanned label, checklist of the unit's service scope, readings, parts and refrigerant, photos, sign-off and submission with the draft and job versions — and per-operation request body limits for file uploads (IR221).
0.111.0 (2026-10-09): API description in Swagger built from the swag annotations of every operation handler (`make swagger`; Swagger UI at the gateway's `/docs`, copy in [02-design/api/swagger.json](02-design/api/swagger.json)) and further coverage tests (IR220). 
0.110.0 (2026-10-09): Web unit tests (Vitest in the shared package, typecheck of the shared package) and backend tests for the automation evaluation inputs and idempotency, technician access reasons, command and restriction input rules; Go coverage 85.2 % (IR219). 
0.109.0 (2026-10-09): Contractor quality review (evidence check, accept / return with the report and job versions, photos) and payouts (approved and paid statements, line labels, Not included rows, Ask HQ, PDF) through the server; the demo seed gains the contractor-a rate card (IR218). 
0.108.0 (2026-10-09): Device operations start and time out on the equipment scheduler and finish with the device's result; demo device faults and recoveries are stored as device events with the tamper alert and the out-of-order rule; technician devices and device events through the server (IR217). 
0.107.0 (2026-10-09): Command history (new commands.list, Command.source; 199 operations) and technician diagnostic control through the server — diagnostic commands, test runs with their device-confirmed states, authorization and job history; the customer unit page shows the stored history (IR216). Phase 1A unchanged.
0.106.0 (2026-10-09): Automation “Only if” conditions (weekday / occupancy / weather, all must hold) and the run log of skips with their reason, shown as the last-evaluation note (IR215). Phase 1A unchanged.
0.105.0 (2026-10-09): Customer automations through the server — list, editor, schedule preview and event test, location consent, switch and delete; schedule occurrences fire from the equipment scheduler once per occurrence, consent withdrawal disables location rules through an event, new automations.delete and nextRuns draft (IR214). Phase 1A unchanged.
0.104.0 (2026-10-09): Customer air quality through the server — rooms and sensors, latest readings with read-time quality, IR99 guidance, allergen source, 5-minute/hourly series and the manual ventilation log; units.list/get return latestMeasurements, ventilation CO₂ never falls back to an older reading, demo telemetry follows the IR12 cause order (IR213). Phase 1A unchanged.
0.103.0 (2026-10-09): Customer energy & cost (period, baseline, unit comparison, daily energy, carbon), the monthly report export and demo carbon offsets through the server (IR212). Phase 1A unchanged.
0.102.0 (2026-10-09): Customer units & locations (read-only tree, rename, room ACs) and owner group control — commands per AC and setting, clamped and skipped per AC (IR211). Phase 1A unchanged.
0.101.0 (2026-10-09): Customer contracts & payments (demo payments with provider events, restriction notice, inquiries) and the owner-only Users page through the server; session.get returns the client role (IR210). Phase 1A unchanged.
0.100.0 (2026-10-09): Admin customers and units part 2 — client users, warranty & coverage, CSV import (new properties, serial binding, KL dates), claimable warranty jobs and the units.save warranty end (IR209). Phase 1A unchanged.
0.99.0 (2026-10-09): Admin customers and units (register, location tree, unit edit, alert policies) through the server, part 1; unique sibling and billing names, overnight alert windows and ac_offline in minutes in the backend; the shared package is scanned by Tailwind (IR208). Phase 1A unchanged.
0.98.0 (2026-10-09): Admin automation policies read, save, simulate and fire through the server (IR207). Phase 1A unchanged.
0.97.0 (2026-10-09): Admin access and roles read and save memberships through the server (IR206). Phase 1A unchanged.
0.96.0 (2026-10-09): Admin restriction manager and exception screen read and write through the server (IR205). Phase 1A unchanged.
0.95.0 (2026-10-09): Admin offset demo registry reads and simulates through the server (IR204). Phase 1A unchanged.
0.94.0 (2026-10-09): Admin MRV demo workspace reads through the server; SCR-A14 period URL keys; MRV evidence selection recorded as open (IR203). Phase 1A unchanged.
0.93.0 (2026-10-09): Admin energy analysis reads through the server with the IR68/IR44 formatter; SCR-A13 period URL keys (IR202). Phase 1A unchanged.
0.92.0 (2026-10-09): Admin contracts and devices read through the server; audit entries keep masked before/after values; capability updates need a change reason (IR201). Phase 1A unchanged.
0.91.0 (2026-10-09): Query catalog and list handlers agree on filter and sort keys; a test checks every catalog row (IR200). Phase 1A unchanged.
0.90.0 (2026-10-09): Admin audit, alerts and billing read through the server; invoices.list propertyId/from/to, invoice numbers by the local period month, D08 admin deep links (IR199). Phase 1A unchanged.
0.89.0 (2026-10-09): Frontend architecture board as built and the data source of every page; 27 screens to wire (IR198). Phase 1A unchanged.
0.88.0 (2026-10-09): System Architecture boards 03/06/07 updated and board 08 added for the domain services; compose planned profile (IR197). Phase 1A unchanged.
0.87.0 (2026-10-09): The audit log belongs to identity: AuditRecorded events, audit.history query (IR196). Phase 1A unchanged.
0.86.0 (2026-10-09): Scheduler per business domain; system internal queries for workers (IR195). Phase 1A unchanged.
0.85.0 (2026-10-09): Least-privilege database role per service; the integration suite runs on the split services (IR194). Phase 1A unchanged.
0.84.0 (2026-10-09): Cross-domain adapters through owner queries; job notes by event (IR193). Phase 1A unchanged.
0.83.0 (2026-10-09): Query-backed identity Directory, grants by event, maintenance copies (IR192). Phase 1A unchanged.
0.82.0 (2026-10-09): Notifications by events; recipients from identity.members (IR191). Phase 1A unchanged.
0.81.0 (2026-10-09): Read models by API composition over internal queries (IR190). Phase 1A unchanged.
0.80.0 (2026-10-09): Energy reference copies (incl. minute-slot power samples) and the principal timezone (IR189). Phase 1A unchanged.
0.79.0 (2026-10-09): Generic change capture (`platform.capture_row`) and notify reference copies (IR188). Phase 1A unchanged.
0.78.0 (2026-10-09): Diagnostic-run scope reads the assignment projection, which keeps revoked Assignments (IR187). Phase 1A unchanged.
0.77.0 (2026-10-09): Unit scope reads equipment projections of maintenance access fed by change-capture events (IR186). Phase 1A unchanged.
0.76.0 (2026-10-09): Restriction commands and control callbacks as events; demo operations in equipment-api; no cross-domain writes left (IR185). Phase 1A unchanged.
0.75.0 (2026-10-08): Restrictions publish unit and alert changes as events instead of writing equipment tables (IR184). Phase 1A unchanged.
0.74.0 (2026-10-08): Event delivery between services through the outbox (IR183). Phase 1A unchanged.
0.73.0 (2026-10-08): Phase B step 1 — principals from identity-api (IR182). Phase 1A unchanged.
0.72.0 (2026-10-08): Phase B inventory of cross-domain database access and order of work (IR181). Phase 1A unchanged.
0.71.0 (2026-10-08): Core API split into five business-domain services and a gateway (IR180, phase A). Phase 1A unchanged.
0.70.0 (2026-10-08): Go code under service/api, web apps under service/web (IR179). Phase 1A unchanged.
0.69.0 (2026-10-08): Four web apps, one per entry point (customer-web, partner-web, technician-web, admin-web) with the shared package web-shared (IR178). Phase 1A unchanged.
0.68.0 (2026-10-08): Customer and admin screens rendered on the server; local HQ TOTP for end-to-end runs (IR177). Phase 1A unchanged.
0.67.0 (2026-10-08): Server-only DAL, token refresh in proxy, /notifications as Server Component + Server Action (IR176). Phase 1A unchanged.
0.66.0 (2026-10-08): Web on Next.js 16 with ESLint flat config, proxy.ts optimistic auth, server-only session, open-redirect fix (IR175). Phase 1A unchanged.
0.65.0 (2026-10-08): Go code in one module with the official server layout cmd/ + internal/, integration tests in test/integration (IR174). Phase 1A unchanged.
0.64.0 (2026-10-08): Core API on Echo v5 following the official Echo guide (IR173, DEC-71). Phase 1A unchanged.
0.63.0 (2026-10-08): Membership.displayName (IR172). Phase 1A unchanged.
0.62.0 (2026-10-08): Test database isolation and seeded job history (IR171). Phase 1A unchanged.
0.61.0 (2026-10-08): One unit scope for units, alerts, telemetry and devices; IR49(b) work-window gate (IR170). Phase 1A unchanged.
0.60.0 (2026-10-08): Unit read scope for external technicians and contractors (IR169). Phase 1A unchanged.
0.59.0 (2026-10-08): Shared demo clock `platform.demo_clock`, acknowledged settings in observedState, BFF token refresh, notifications and unit control on the API (IR168). Phase 1A unchanged.
0.58.0 (2026-10-08): `service/migrate` migration service replaces the psql `db-schema` job (IR167). Phase 1A unchanged.
0.57.0 (2026-10-08): Services move under `service/` (service/api, service/web) for the microservice layout (IR166). Phase 1A unchanged.

0.56.0 (2026-10-08): UnitDetail parts (capabilities, effective control policy, control availability, components, pending commands, location) and control blocking during recovery (IR165). Phase 1A unchanged.

0.55.0 (2026-10-08): Terminal-restriction recovery cases (SR26) in the backend (IR164). Phase 1A unchanged.

0.54.0 (2026-10-08): Result-type conformance sweep; jobs.acknowledgeAssignment returns Assignment (IR163). Phase 1A unchanged.

0.53.0 (2026-10-08): BFF action check with the seeded scenario; jobs.addNote returns JobNote (IR162). Phase 1A unchanged.

0.52.0 (2026-10-08): Demo business records seeded for the Core API (IR161). Phase 1A unchanged.

0.51.0 (2026-10-08): Result meta snapshotAt/eventCursor and the server clock for screens (IR160); job screens read jobs.list in api mode. Phase 1A unchanged.

0.50.0 (2026-10-08): Demo clock starts at fixture.clock; full-stack BFF sign-in and relay verified (IR159). Phase 1A unchanged.

0.49.0 (2026-10-08): Web BFF (OIDC sign-in, operation relay, session endpoint) and the first API-backed screen (IR158); Keycloak demo users carry seed IDs and tenant/membership/role claims. Phase 1A unchanged.

0.48.0 (2026-10-08): One business clock in the database: `platform.app_now()` and transaction-level `app.now` (IR157). Phase 1A unchanged.

0.47.0 (2026-10-08): Business-event notifications (jobs, restrictions, payments) fixed for the backend (IR156). Phase 1A unchanged.

0.46.0 (2026-10-08): Alert-policy notification evaluation in automation simulate/fire fixed for the backend (IR155). Phase 1A unchanged.

0.45.0 (2026-10-08): Demo operations (DEMO_OPS switch, clock, triggers) and demo sessions via the BFF fixed for the Core API (IR154); all 197 operations now have backend handlers. Phase 1A unchanged.

0.44.0 (2026-10-08): Voice intents and the monthly energy export fixed for the backend (IR153). Phase 1A unchanged.

0.43.0 (2026-10-08): Automation evaluation (simulate/fire, arbitration, tick replay) fixed for the backend (IR152); `control.evaluation_events` added. Phase 1A unchanged.

0.42.0 (2026-10-08): Customer automation rules (save, list, next runs) fixed for the backend (IR151); automation name length aligned to 1–120. Phase 1A unchanged.

0.41.0 (2026-10-08): Offset quotes, simulated records and retries fixed for the backend (IR150). Phase 1A unchanged.

0.40.0 (2026-10-08): MRV reports fixed for the backend (IR149); energy.summary uses the default emission factor and factor_missing (SR09). Phase 1A unchanged.

0.39.0 (2026-10-08): Energy summary comparison and the admin dashboard (actuals, IR78 forecast, billing visibility) fixed for the backend (IR148); partner KPI definitions aligned with D07. Phase 1A unchanged.

0.38.0 (2026-10-08): Emission factors, energy integration and baselines fixed for the backend (IR147). Phase 1A unchanged.

0.37.0 (2026-10-08): Role summaries fixed for the backend (IR146); UnitSummary.activeAlertCount follows the IR51 population. Phase 1A unchanged.

0.36.0 (2026-10-08): QR resolution, write results and password-reset preview fixed for the backend (IR145). Phase 1A unchanged.

0.35.0 (2026-10-08): Client users and two-step verification fixed for the backend (IR144): `identity.two_factor` table, Target kind `client_user` and template `invite`. Phase 1A unchanged.

0.34.0 (2026-10-08): Inquiries and audit search fixed for the backend (IR143). Phase 1A unchanged.

0.33.0 (2026-10-08): Notification inbox, recipients and preview, preferences and consents fixed for the backend (IR142). Phase 1A unchanged.

0.32.0 (2026-10-08): Restriction grace/exception, explicit and forced release, reconcile and retry fixed for the backend (IR141). Phase 1A unchanged.

0.31.0 (2026-10-08): Restriction schedule, execution, command results, release evaluation, cancellation and reads fixed for the backend (IR140). Phase 1A unchanged.

0.30.0 (2026-10-08): Alert-policy details fixed while implementing the backend (IR120): the six default rules with ruleKeys and limits, `DefaultPolicyInput` for HQ limit edits, field rules and client editor values, list filters and order, delete/default-rule-switch versions, and IR108 attachment errors; the client rule label becomes “Refrigerant low pressure”; automation-policy field rules. Telemetry and ventilation reads (IR121): Measurement IDs, series/summary targets and ranges, ventilation log/list scope, `monitoring.allergen_observations`. Job intake, notes, hold and list filters (IR122); offers, decisions and assignments (IR123); contractor/technician projections and frozen job history (IR124); technician on-site operations (IR125); work reports (IR126); follow-up, cost, access and warranty operations (IR127); time proposals and reschedules (IR128); attachments and sign-off (IR129); maintenance plans (IR130); contractor register, rate cards and SLA (IR131); memberships, eligibility, capacity and unavailability (IR132); certificates and parts catalog (IR133); filter care (IR134); contracts, invoices and reminders (IR135); payments (IR136); contractor payouts (IR137); unit commands (IR138); diagnostic test runs (IR139). Phase 1A unchanged.
