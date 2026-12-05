---
document_id: DD-DATABASE
version: 0.41.0
status: draft
owner: design-agent
consumers: [implementation-agent, test-agent, review-agent, operations]
scope: production-target-implementation
---

# Database Design (Aurora PostgreSQL)

## 1. Purpose and scope

This document designs the production relational database for the Go backend ([backend Go design](backend-go-design.md), [backend architecture](backend-architecture.md)). The executable schema is [db/schema.sql](db/schema.sql) (99 tables including default partitions as of 2026-10-08, 39 permission rows). It was applied to PostgreSQL 16 on 2026-10-07 and checked for tenant isolation (RLS), the append-only audit trigger, and the no-overlap assignment constraint. Status `PROPOSED` (IR118, DEC-69).

The source of truth for fields and states is [service-contracts.ts](service-contracts.ts); this document says how each type is stored. Phase 1A still uses the in-browser mock and does not use this schema.

## 2. Schemas and module ownership

| Schema | Owning module | Main tables |
|---|---|---|
| platform | shared infrastructure | tenants, outbox, idempotency_keys, scheduled_items, processed_events, event_failures (IR427), stream_checkpoints, demo_clock (demo environment only, IR168) |
| identity | Identity & access | users, organizations, memberships, membership_permissions, membership_scopes, qualification_grants, permissions (39), preferences, two_factor, consents, client_users (the customer owners' user lists, IR417), partner_users (the contractors' user lists, IR416) |
| assets | Assets | customers, properties, spaces, units, unit_alert_policies, unit_imports, unit_import_previews (30-minute CSV validation results written outside the read transaction of `units.importPreview`, purged after expiry), warranty_reminders (the BR-A19 reminders sent, IR340), unit_offer_access and unit_assignment_access (projections of accepted Offers and of Assignments with an `active` flag for the unit scope and the diagnostic-run scope, fed by change-capture events, IR186, IR187) |
| devices | Devices | capabilities (versioned; the aircon models), iot_models (versioned; the IoT models, DEC-105, migration 000003), devices, sensors, device_bindings, device_operations, device_events, device_event_notes, calibration_records, firmware_campaigns, firmware_campaign_devices |
| control | Control | commands, diagnostic_runs, automations, automation_units, automation_policies, automation_policy_units, automation_runs, evaluation_events, schedule_watermarks, presence_states (DEC-109, migration 000010), power_observations (independent on / off observations per binding, migration 000013) and start_power_bands (the verified standby and running power ranges per binding, migration 000014) for the start-time proposals (`automations.startProposals`) |
| monitoring | Monitoring & alerts | alert_policies, default_rule_settings, alerts, ventilation_logs, allergen_observations, measurements (partitioned), measurements_15m, measurements_1h, alert_notifications (requested alert notifications for the cooldown, IR191) |
| maintenance | Maintenance | plans, jobs, job_alerts, slot_proposals, offers, partner_slot_proposals, assignments, work_reports (versioned), report_reviews, attachments, job_notes, job_events, job_history_snapshots, contractors, rate_cards, certificates, certificate_reminders (the BR-P09 expiry reminders sent, IR336), unavailability, sla_targets, filter_care_settings, filter_cleanings, filter_reminders, filter_reminder_watermarks, parts_catalog, installation_requests (the clients' installation requests, DEC-107, migration 000006), ref_memberships reference copy (IR192) |
| billing | Billing | contracts (versioned), contract_units, invoices, payments, stripe_events, inquiries, payout_statements, payout_lines, payout_queries, payout_runs (the scheduler's monthly draft runs, IR341), ref_customers and ref_units reference copies (IR194, IR199) |
| restrictions | Restrictions | restrictions, restriction_invoices, restriction_units, restriction_commands (billing's record of the commands it requested, IR194) |
| energy | Energy & carbon | baselines (versioned), emission_factors (versioned), mrv_reports (versioned), mrv_reviews, offset_quotes, offset_records, offset_attempts, reference copies (IR189): ref_units, ref_customers, ref_properties, ref_organizations, ref_jobs, ref_alerts, ref_attachments, ref_power_samples (minute-slot power samples), and power_hours (their sums per unit and hour, IR995) |
| notify | Notifications | notifications, deliveries, templates, reference copies of other domains' rows kept from RowChanged events (IR188): ref_units, ref_customers, ref_properties, ref_jobs, ref_offers, ref_assignments, ref_invoices, ref_inquiries, ref_restrictions, ref_restriction_units, ref_devices, ref_certificates, ref_job_histories (IR601) |
| audit | Audit | audit_log (append-only, partitioned) |

As built (IR335), five tables are created but not used yet (`billing.stripe_events` is used since IR827: the billing service stores each Stripe delivery there):

- `monitoring.measurements_15m` and `monitoring.measurements_1h`: the rollup worker is not built. `telemetry.series` reads the raw measurements, and the energy figures integrate the minute power samples copied to `energy.ref_power_samples` through their hourly sums (`energy.power_hours`, IR995);
- `notify.templates`: the notification texts come from the code. `notify.deliveries` is used since IR418: the notification worker records each e-mail delivery there;
- `platform.scheduled_items`: the schedulers update the domain tables directly (backend architecture §10);
- `platform.stream_checkpoints`: no stream consumer yet.

`identity.permissions` is used through its foreign key: schema.sql inserts the 39 codes.

Rules:

1. A module reads and writes only its own schema. References to another module's rows are plain `uuid` columns **without** foreign keys (for example `assets.units.model_id` → devices capability); consistency across modules is kept by the owning module's interface and by events.
2. Foreign keys inside a schema include `tenant_id` (`FOREIGN KEY (tenant_id, x_id) REFERENCES … (tenant_id, id)`) so a row can never point into another tenant.
3. `identity.users` is global (one person may hold memberships in several tenants); everything else is tenant-scoped.

## 3. Conventions

| Topic | Convention |
|---|---|
| Keys | `id uuid` primary key, UUIDv7 generated by the application (time-ordered). Versioned documents use `(id, version)` as the key. |
| Common columns | `tenant_id`, `version int` (optimistic concurrency, starts at 1), `created_at`, `updated_at` (`timestamptz`, UTC; defaults use `platform.app_now()`, the transaction's business clock, IR157). |
| Enumerations | `text` + `CHECK (… IN (…))`, matching the TypeScript unions; adding a value is a migration that replaces the CHECK. |
| Money | `amount_minor bigint` + `currency char(3)` (`MYR`, `USD`); no floating point; no conversion between currencies. |
| Time ranges | `tstzrange` for slots, terms and periods (`[start, end)`), `daterange` for unavailability days; overlap rules use GiST exclusion constraints. |
| Value objects | `jsonb` when always read and written whole (observed state, report items, costs, rating, policy definitions); a column or child table when filtered, joined, or updated alone. |
| ID arrays in TypeScript | Become join tables when queried in both directions (unit ↔ alert policy, contract ↔ unit, restriction ↔ invoice / unit, automation ↔ unit, job ↔ alert); stay `uuid[]` when only displayed (evidence IDs, created IDs of an import). |
| Names | Lower snake case; tables plural; indexes `<table>_<purpose>`. |
| Fixture IDs | Seeded rows from `fixture-contract.json` use deterministic UUIDv5 keys: `uuid.NewSHA1(6f1c3a52-6d0b-5c1e-9a57-0d1b7a4c2e10, fixtureId)` (backend `internal/seed`). Tests and the web demo compute a row's ID from its fixture ID (for example `unit-online-rto`); application-created rows keep UUIDv7. |
| Soft delete | `archived boolean` for assets (history must stay readable, IR39); hard deletes only where the contract allows (`units.delete` when not in use). |

Mapping of notable TypeScript types:

| TypeScript | Storage |
|---|---|
| `Membership.permissions: Permission[]` | `identity.membership_permissions` rows referencing `identity.permissions` (39 codes, IR107, IR690) |
| `Membership.scopes: ScopeRef[]` | `identity.membership_scopes (kind, ref_id)` |
| `ACUnit.installState` | `assets.units.install_state` `planned`/`installed` (DEC-106, IR789, migration 000005): a planned unit has no `installed_at`; the `UnitInstalled` event from an accepted installation report sets `installed` and `installed_at` (the warranty end is set in the unit edit) |
| `MaintenanceJob.type = 'installation'`, `origin = 'hq_request'` | `maintenance.jobs` CHECK lists widened; a partial unique index allows one unfinished installation job per unit; `work_reports.installation` and `attachments.tag` (migration 000005) |
| `InstallationRequest` | `maintenance.installation_requests` (DEC-107, IR794, migration 000006): a customer owner's request for 1–10 new aircons with 3 preferred slots; `maintenance.jobs.installation_request_id` links the installation jobs HQ creates for it, and the first such job sets the request `approved` in the same transaction. Since migration 000015 (DEC-113, IR931) `unit_ids` may name the customer's installed units instead (then quantity = their count, no model, `with_iot`; CHECK `installation_requests_units`): HQ makes one installation job on each named unit and no planned unit |
| `PresenceState` | `control.presence_states` (DEC-109, IR826, migration 000010): per member and pinned property, whether the member's device is inside the property's away/home radius, when that last changed and when it was last reported. No position is stored; a withdrawn location consent deletes the member's rows |
| `StartProposal` | Not stored: `automations.startProposals` computes it when read from `control.automations`, `control.commands`, `control.power_observations` (migration 000013) and the minute power of `monitoring.measurements` inside a verified `control.start_power_bands` period (migration 000014); `automations.approveStartProposal` updates or splits the automation |
| `ACUnit.observedState`, `observedRestriction` | `jsonb` read-model columns on `assets.units`, written only from device events (IR47) |
| `ACUnit.alertPolicyIds` | `assets.unit_alert_policies`; the HQ default policy is implicit and never stored per unit (IR108) |
| `Policy` (`automation` / `alert` / `default_alert`) | `control.automation_policies` and `monitoring.alert_policies` (kind alert or default_alert); `policies.*` operations dispatch on kind |
| `MaintenanceJob.slotProposal`, `partnerSlotProposal` | `maintenance.slot_proposals`, `maintenance.partner_slot_proposals` with one pending row per job (IR113) |
| `WorkReport` versions | `maintenance.work_reports (id, version)`, immutable after submit; reviews in `report_reviews` |
| `Contract` versions | `billing.contracts (id, version)` with `is_current`; invoices reference the exact version |
| `Payment` | `billing.payments` with Stripe Checkout Session / PaymentIntent IDs; raw webhook events in `billing.stripe_events` |
| `Restriction.perUnit` | `restrictions.restriction_units` (apply / release state and command IDs per unit) |
| `AuditView` | `audit.audit_log` |
| `Measurement` | `monitoring.measurements` (hot, 35 days) + aggregates; raw history in S3 Parquet |
| `TwoFactorStatus`, passwords, sessions | Not stored here: two-step verification and credentials live in Amazon Cognito; server sessions in ElastiCache (as built, the BFF's session store, IR382) (`twoFactor.*`, `auth.*`, `demoSession.*` call Cognito / the session store) |

Production-only enumeration values (not in the Phase 1A contract; add them to service-contracts.ts when the API adapter is built): `notify.notifications.template_key` adds `invite` (FR-C19 e-mail invites); `energy.baselines.method` adds `measured_period`; `energy.mrv_reports.status` adds `reviewed`; `energy.offset_records.state` adds `requested` / `purchased` / `retired` for a future real registry. Since IR827 `Payment` carries `channel` (`demo`, `stripe_checkout`, `manual`) and the status `expired` (a Stripe Checkout Session that ended unpaid), as the CHECK lists of `billing.payments` have them. All other CHECK lists equal the TypeScript unions, and every write operation that requires an expected version in the write version catalog has a `version` column on its target table (checked 2026-10-07).

## 4. Entity relationships (per schema)

```text
identity:  organizations 1─* memberships *─1 users
           memberships 1─* membership_permissions *─1 permissions
           memberships 1─* membership_scopes · 1─* qualification_grants · 1─* consents
assets:    customers(1 organization) · properties 1─* spaces (self-parent) · properties 1─* units
           units 1─* unit_alert_policies
devices:   capabilities(id,version) · iot_models(id,version) · devices 1─* sensors · devices 1─* device_bindings (one active)
           devices 1─* device_operations · 1─* device_events 1─* device_event_notes · firmware_campaigns *─* devices
control:   commands · diagnostic_runs → commands(start/end) · automations *─* units · automation_policies *─* units
           automation_runs → commands
monitoring: alert_policies 1─* default_rule_settings · alerts → previous alert · measurements → aggregates
maintenance: plans 1─* jobs · jobs 1─* offers 1─* partner_slot_proposals · jobs 1─* slot_proposals
           jobs 1─* assignments (one active) · jobs 1─* work_reports(id,version) 1─1 report_reviews
           jobs 1─* attachments · job_notes · job_events · jobs → follow_up_of_job_id
billing:   contracts(id,version) 1─* contract_units · contracts 1─* invoices 1─* payments · stripe_events → payments
           payout_statements 1─* payout_lines · 1─* payout_queries
restrictions: restrictions 1─* restriction_invoices · 1─* restriction_units
energy:    baselines(id,version) · emission_factors(id,version) · mrv_reports(id,version) 1─* mrv_reviews
           offset_quotes 1─* offset_records 1─* offset_attempts
notify:    notifications 1─* deliveries · templates
```

Cross-schema references without foreign keys (logical only): units → capability, commands → unit / device / job / restriction, jobs → unit / alert / contractor organization, invoices → customer, restrictions → contract / invoice / unit, notifications → membership, audit → any target.

## 5. Constraints that encode business rules

| Rule | Constraint |
|---|---|
| External technician needs an end date (FR-A03) | CHECK on `identity.memberships` |
| Client memberships carry a client role; others do not | CHECK `(role = 'client') = (client_role IS NOT NULL)` |
| A sign-in before HQ signed the user out everywhere is refused (IR384) | `identity.memberships.sessions_revoked_at` (wall clock), compared with the token's `auth_time` on every request |
| One active device binding per device and per unit | Partial unique indexes on `devices.device_bindings` where `unbound_at IS NULL` |
| Duplicate serial (AT-T11-E) | Unique index on `upper(btrim(serial))` per tenant |
| One firmware operation in progress per device | Partial unique index on `device_operations`; the campaign runner skips a device with an unfinished operation (IR339) |
| One pending user command per unit (send disabled while pending, BR-C03) | Partial unique index on `control.commands` (restriction commands excluded) |
| Diagnostic run 1–15 minutes, reason required (FR-T10) | CHECKs on `control.diagnostic_runs` |
| One default alert policy per tenant; alert policy belongs to one customer | Partial unique index + CHECK on `monitoring.alert_policies` |
| One open alert per unit, policy rule and type | Partial unique index on `monitoring.alerts` |
| One pending slot proposal per job; one open offer per job; one active assignment per job | Partial unique indexes |
| A technician cannot be booked twice at the same time (FR-P03) | GiST exclusion constraint on `maintenance.assignments` |
| One draft report per job; one review per report version | Partial unique / unique indexes |
| Restriction executes at least 24 hours after notice (IR05) | CHECK on `restrictions.restrictions` |
| Payout net = gross − deductions | CHECK on `billing.payout_statements` |
| Webhook replay is harmless | Stripe event ID primary key on `billing.stripe_events` |
| Audit cannot be changed | `BEFORE UPDATE OR DELETE` trigger + `INSERT`/`SELECT`-only grants |

Rules that need data from more than one schema or from the clock (scope, validity periods, offline state, restriction minimum temperature) are enforced in Go (`domain/` and `authz`), not in SQL.

## 6. Telemetry, partitioning, and retention

| Table | Partitioning | Retention | Job |
|---|---|---|---|
| `monitoring.measurements` | Daily range on `observed_at` | 35 days (decided 2026-12-05, IR1023) | As built, the hourly cleanup with the platform tables (`monitoring.SweepReadings`): in batches of 50,000, by the primary key; with real partitions, pg_partman (premake 7 days, drop older than 35 days) |
| `monitoring.measurements_15m` | Monthly range on `bucket_start` | 3 years | pg_partman monthly; as built, nothing writes the roll-ups yet (IR1023) |
| `monitoring.measurements_1h` | Yearly range on `bucket_start` | 7 years | pg_partman yearly; as built, nothing writes the roll-ups yet (IR1023) |
| `audit.audit_log` | Monthly range on `occurred_at` | 7 years in the database; monthly export to S3 Object Lock | Export job, then detach and drop partitions older than 7 years |
| `platform.outbox` | none | Published rows deleted after 7 days; as built, rows every subscriber applied (IR428) | Hourly cleanup (`worker --role=outbox`, IR428) |
| `platform.idempotency_keys` | none | 24 hours | Hourly cleanup by `expires_at` (IR428) |
| `platform.processed_events` | none | 14 days (longer than the SQS retention), once the event has left the outbox | Hourly cleanup (IR428); `platform.event_failures` rows go with their event |
| `notify.notifications`, `deliveries` | none (index on time) | 2 years | Hourly cleanup with the platform tables (IR428) |
| `energy.ref_power_samples` | none (BRIN index on `observed_at`) | 1 year (decided 2026-12-05, IR1008) | Hourly cleanup with the platform tables (`energy.SweepAll`): in batches of 50,000, with `energy.keep_hours` on so the hour sums stay |
| `energy.power_hours` | none | 7 years, as the hourly measurements (IR1008) | Hourly cleanup with the platform tables (`energy.SweepAll`) |

The schema file creates only `DEFAULT` partitions so that it runs anywhere; production creates real partitions through pg_partman before the first write. Measurement writes use `COPY` (pgx `CopyFrom`) in batches; indexes are the primary key `(sensor_id, observed_at, sequence)`, `(unit_id, metric, observed_at DESC)` for the 24-hour chart (FR-T03), and a BRIN index on `observed_at`.

At the design capacity (20,000 units, about 120,000 measurements per minute) the hot table grows by roughly 170 million rows per day. If sustained ingest or storage exceeds Aurora's comfortable range, raw measurements move to a dedicated time-series store while aggregates stay here (backend architecture §13).

## 7. Tenant isolation and database roles

- Row-level security is enabled and forced on every business table with `tenant_id`; the policy compares `tenant_id` with `current_setting('app.tenant_id', true)`. The Go `TxManager` sets it with `set_config(…, true)` (transaction-local) at the start of every transaction, so a pooled connection never leaks a tenant. As built (IR376): partitions too. Read directly, a partition does not apply its parent's policy, so the four `DEFAULT` partitions carry the same one. The partitions pg_partman creates in production get the three statements in the same step; `TestTenantIsolationEverywhere` lists every table and partition with `tenant_id` and requires them.
- `platform.*` tables are not under RLS: the outbox relay and the scheduler read across tenants and then open a tenant transaction per item. As built (IR377), `platform.idempotency_keys` is the exception. It keeps every write's stored response, which is tenant data, and its readers (the write pipeline and `writes.getResult`) run in a tenant transaction, so it has the same policy.
- Roles: the migration owner role (for example `ac_owner`, created with the cluster; owns objects), one role per business-domain service (IR194: `ac_svc_identity` → identity, notify; `ac_svc_equipment` → assets, devices, control, monitoring; `ac_svc_maintenance` → maintenance; `ac_svc_billing` → billing, restrictions; `ac_svc_energy` → energy; each also DML on platform and nothing on other domains' schemas; the audit log is identity's — `ac_svc_identity` alone has `INSERT`/`SELECT` on audit and the other services publish `AuditRecorded`, IR196), `ac_app` (all module schemas: tools and the all-domain development scheduler; the domain schedulers use the domain roles, IR195), `ac_worker` (workers: same rights), `ac_readonly` (analytics and support, read only). None has `BYPASSRLS`. Login uses IAM database authentication or Secrets Manager rotated passwords; locally `cmd/migrate` creates `ac_<domain>_login` for each service role.
- Scope (customer, property, unit, job assignment) is narrower than tenant and is applied by the queries generated for each operation, using the Principal's scopes; RLS is the safety net for tenant boundaries.

## 8. Concurrency and consistency

- Isolation level READ COMMITTED with optimistic versions on every aggregate; `SELECT … FOR UPDATE` on the aggregate root before changing child rows (job + offers / assignments, restriction + units, invoice + payments).
- Serialization or deadlock errors (40001, 40P01) are retried up to three times by the `TxManager`, then UNAVAILABLE.
- PostgreSQL errors map to contract codes: 23505 / 23P01 → CONFLICT, 23514 / 22P02 → VALIDATION, 23503 / 42501 → NOT_FOUND (never reveal other tenants), no rows on a scoped update → NOT_FOUND or CONFLICT after a version check.
- Every write inserts its outbox row(s) — including one `AuditRecorded` per audit entry, which identity stores in `audit.audit_log` (IR196) — in the same transaction (exactly-once business effect, at-least-once event and audit delivery). `maintenance.offers` and `maintenance.assignments` additionally publish `OfferAccessChanged` / `AssignmentAccessChanged` snapshots from row triggers (IR186); tables read by other services publish `RowChanged:<schema>.<table>` through `platform.capture_row` (IR188).

## 9. Migrations

- `cmd/migrate` (IR167, IR174) applies sequential files embedded from `service/api/internal/migrations` (golang-migrate naming and `schema_migrations` table, so the golang-migrate CLI can inspect or `force` the same database); `000001_init.up.sql` is the frozen baseline (a unit test checks its checksum, IR785): a change of the schema is a new numbered migration with ALTERs that tolerates a database that has it already, and [db/schema.sql](db/schema.sql) is the schema the migrations add up to (`TestMigrationsMatchSchema` builds a database from each and compares their columns, constraints and indexes). Applied migrations are never edited, and no database is rebuilt for a schema change. `migrate up` refuses a database that has the schemas but no recorded version (`migrate force 1` records a psql-built schema) and stops on a dirty version left by a failed non-transactional migration.
- Expand → migrate → contract: add nullable columns or new tables first, deploy code that writes both, backfill in batches, then drop the old shape in a later release. CHECK changes for new enum values ship before the code that uses them.
- Large index builds use `CREATE INDEX CONCURRENTLY` in their own migration (no transaction).
- Go tests use their own database `ac_test` (`make testdb` in service/ rebuilds it with cmd/migrate; `AC_TEST_DATABASE_URL` / `AC_TEST_OWNER_DATABASE_URL` override it), never the development database `ac` that a running local API, worker or BFF uses (IR171).
- Each migration runs in CI against PostgreSQL 19 (IR441, IR886) with the store tests; production runs it as a one-off ECS task before the service deploy (backend Go design §10).

## 10. Main read patterns and their indexes

| Screen / operation | Query shape | Index |
|---|---|---|
| Admin overview (`admin.summary`) | counts by status per tenant / customer | `units_customer`, `units_connection`, `alerts_open`, `jobs_status`, `invoices_overdue` |
| Units & locations tree (`units.list`, `spaces.list`) | by customer / property / space | `properties_customer`, `spaces_property`, `units_property` |
| Unit control (`commands.create`, `commands.get`) | pending command per unit, latest commands | `commands_one_pending_per_unit`, `commands_unit` |
| 24-hour chart (`telemetry.series`) | unit + metric + time range | `measurements_unit_metric` (hot) or `measurements_15m` (as built: the hot index only, IR335) |
| Duplicate check of a received reading (`demo.trigger`) | event ID | `measurements_event` (IR694: without it every reading scans the table) |
| Energy analysis / MRV | unit set + period | `measurements_1h` primary key (as built: `energy.power_hours` by unit and hour, and `energy.ref_power_samples` for the rest of the period, IR995) |
| Alerts inbox (`alerts.list`) | open alerts by customer and severity | `alerts_open` |
| Jobs lists (HQ / partner / technician) | by status, contractor, assigned technician | `jobs_status`, `jobs_contractor`, `assignments_technician`; the offers and assignments of a job: `offers_job`, `assignments_job` (IR995) |
| Follow-ups to classify (IR114) | `follow_up_class = 'pending'` | `jobs_follow_up_pending` |
| Installation requests (`installationRequests.list`, installation `jobs.create`) | the jobs of a request | `jobs_installation_request` (IR839, migration 000011) |
| Invoices & payments | by customer and due date, overdue | `invoices_customer`, `invoices_overdue`, `payments_invoice` |
| Audit search (`audit.list`) | by target, correlation ID, actor | `audit_target`, `audit_correlation`, `audit_actor` |
| Notifications | inbox by recipient, unread count | `notifications_inbox`, `notifications_unread` |

## 11. Backup, restore, and environments

- Aurora PITR 35 days, daily snapshots copied to ap-southeast-1; restore drills quarterly (RPO 15 minutes, RTO 4 hours).
- Dev and staging use synthetic data only; production data is never copied to lower environments. Acceptance tests seed from fixture-contract.json.
- `identity.users.last_sign_in_at` is the business time of the latest sign-in, and `sign_in_auth_time` is the identity provider's `auth_time` of that sign-in. Only a later `auth_time` replaces them (IR268).
- `identity.users.sign_in_membership_id` is the membership the provider account's claims name (IR462). A person whose sign-in membership is this tenant's and has no open membership here can be added again; another tenant's sign-in membership is invisible under RLS, so its person stays taken.
- Personal data anonymisation (backend architecture §7) updates `identity.users` (status `anonymised`, e-mail replaced) and `identity.client_users`; audit rows keep IDs but never contact data (masked at write time).

Additional contracts: every IR in the [Re-review Correction Contracts](review-resolution-contracts.md) applies, the newest included. They take priority over older text on the same topic; follow IR72 for conflict precedence.
