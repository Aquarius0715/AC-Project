-- Years of use on top of the load test's launch-size data (IR995): what the platform keeps of each past year, for every
-- unit and customer. Only for the throwaway database ac_load, as the owner: psql -v years=3 -f deploy/load/years.sql
--   per unit and year    4 periodic visits by a contractor (offer, assignment, report, photos, note, review, events, histories, payout), 4 alerts
--                        that were resolved, and 365 commands
--   per customer         a paid invoice and its payment each month
--   per membership       2 notifications a week, for the 2 years they are kept
--   per day              400 audit records
--   power samples        every minute for the units of two customers, of which the energy pages sum up to a year
-- The rows are history: nothing is open. Triggers are off, so the copies other services keep (ref_*) are written here too.
\set ON_ERROR_STOP on
SELECT current_database() = 'ac_load' AS is_load \gset
\if :is_load
\else
  \warn this is not the database ac_load
  \quit
\endif
BEGIN; -- the schedulers run meanwhile: they see all of it or nothing
SET session_replication_role = replica;
SET timezone = 'UTC';

CREATE TEMP TABLE crew AS
  SELECT row_number() OVER (ORDER BY m.id) - 1 AS n, m.id, m.user_id, m.organization_id
  FROM identity.memberships m WHERE m.role = 'technician'
    AND EXISTS (SELECT 1 FROM identity.organizations o WHERE o.id = m.organization_id AND o.kind = 'contractor');

-- one row per past visit; visits of a technician do not overlap with anything open, because all are completed
CREATE TEMP TABLE visit AS
  SELECT md5('job' || u.id || q)::uuid AS job, md5('offer' || u.id || q)::uuid AS offer, md5('assignment' || u.id || q)::uuid AS assignment,
    md5('report' || u.id || q)::uuid AS report, u.tenant_id, u.id AS unit, u.customer_org_id AS customer, c.id AS technician,
    c.user_id AS technician_user, c.organization_id AS contractor,
    date_trunc('hour', now()) - make_interval(days => q * 91 + 10 + (abs(hashtext(u.id::text)) % 80)) AS at
  FROM (SELECT *, row_number() OVER (ORDER BY id) AS n FROM assets.units) u
    CROSS JOIN generate_series(0, :years * 4 - 1) q
    JOIN crew c ON c.n = (u.n + q) % (SELECT count(*) FROM crew);

INSERT INTO maintenance.jobs (id, tenant_id, unit_id, customer_org_id, type, status, origin, symptom, requested_slot, scheduled_slot, due_at,
    started_at, completed_at, contractor_org_id, assignment_id, customer_confirmed_at, version, created_at, updated_at)
  SELECT job, tenant_id, unit, customer, 'periodic', 'completed', 'periodic_plan', 'Periodic inspection', tstzrange(at, at + '2 hours'),
    tstzrange(at, at + '2 hours'), at + '2 hours', at, at + '1 hour', contractor, assignment, at + '1 day', 7, at - '14 days'::interval, at + '1 day'
  FROM visit;
INSERT INTO maintenance.offers (id, tenant_id, job_id, contractor_org_id, terms_version, candidate_slots, offered_at, offer_expires_at,
    access_valid_from, access_valid_until, decision, decided_at, created_at, updated_at)
  SELECT offer, tenant_id, job, contractor, 'v1', jsonb_build_array(jsonb_build_object('startAt', at, 'endAt', at + '2 hours')), at - '13 days'::interval,
    at - '11 days'::interval, at - '12 days'::interval, at + '7 days', 'accept', at - '12 days'::interval, at - '13 days'::interval, at - '12 days'::interval
  FROM visit;
INSERT INTO maintenance.assignments (id, tenant_id, job_id, technician_membership_id, valid_from, valid_until, scheduled, status, acknowledgement,
    acknowledged_at, created_at, updated_at)
  SELECT assignment, tenant_id, job, technician, at - '12 days'::interval, at + '7 days', tstzrange(at, at + '2 hours'), 'completed', 'accepted',
    at - '11 days'::interval, at - '12 days'::interval, at + '1 day'
  FROM visit;
INSERT INTO maintenance.work_reports (id, version, tenant_id, job_id, author_id, state, work_text, submitted_at, accepted_at, created_at, updated_at)
  SELECT report, 1, tenant_id, job, technician_user, 'accepted', 'Cleaned the filter and the coil, checked the drain and the refrigerant pressure.',
    at + '1 hour', at + '1 day', at + '1 hour', at + '1 day'
  FROM visit;
INSERT INTO maintenance.report_reviews (tenant_id, report_id, report_version, reviewer_user_id, decision, occurred_at)
  SELECT tenant_id, report, 1, technician_user, 'accept', at + '1 day' FROM visit;
INSERT INTO maintenance.job_events (tenant_id, job_id, actor_user_id, action, occurred_at)
  SELECT tenant_id, job, technician_user, e.action, at + e.after FROM visit CROSS JOIN (VALUES ('job.created', '-14 days'::interval), ('job.offered', '-13 days'),
    ('offer.accepted', '-12 days'), ('job.assigned', '-12 days'), ('job.started', '0'), ('report.submitted', '1 hour'), ('report.accepted', '1 day')) e (action, after);
INSERT INTO maintenance.job_history_snapshots (tenant_id, job_id, owner_kind, owner_id, owner_user_id, as_of, type, status, contractor_org_id, completed_at,
    has_report, acceptance)
  SELECT tenant_id, job, k.kind, CASE k.kind WHEN 'organization' THEN contractor ELSE technician END, CASE k.kind WHEN 'membership' THEN technician_user END,
    at + '7 days', 'periodic', 'completed', contractor, at + '1 hour', true, 'accepted'
  FROM visit CROSS JOIN (VALUES ('organization'), ('membership')) k (kind);
INSERT INTO energy.ref_jobs (id, tenant_id, unit_id, status, updated_at) SELECT job, tenant_id, unit, 'completed', at + '1 day' FROM visit;
INSERT INTO notify.ref_jobs (id, tenant_id, unit_id, customer_org_id) SELECT job, tenant_id, unit, customer FROM visit;
INSERT INTO notify.ref_offers (id, tenant_id, job_id, contractor_org_id) SELECT offer, tenant_id, job, contractor FROM visit;
INSERT INTO notify.ref_assignments (id, tenant_id, job_id, technician_membership_id, status, scheduled)
  SELECT assignment, tenant_id, job, technician, 'completed', tstzrange(at, at + '2 hours') FROM visit;

INSERT INTO maintenance.attachments (tenant_id, job_id, report_id, object_key, name, mime, size_bytes, status, uploaded_by, created_at, updated_at, added_version)
  SELECT tenant_id, job, report, 'years/' || job || '/' || n, 'photo' || n || '.jpg', 'image/jpeg', 400000, 'ready', technician_user, at + '1 hour', at + '1 hour', 1
  FROM visit CROSS JOIN generate_series(1, 3) n;
INSERT INTO maintenance.job_notes (tenant_id, job_id, author_id, visibility, message, created_at)
  SELECT tenant_id, job, technician_user, 'customer', 'The filter was dusty; the next cleaning is due in three months.', at + '1 hour' FROM visit;
INSERT INTO maintenance.slot_proposals (tenant_id, job_id, source, slot, hold, message, reply_by, status, decided_at, created_at)
  SELECT tenant_id, job, 'hq', tstzrange(at, at + '2 hours'), '{}', 'Would this time suit you?', at - '10 days'::interval, 'accepted', at - '11 days'::interval, at - '12 days'::interval
  FROM visit;
INSERT INTO billing.payout_statements (tenant_id, contractor_org_id, period, status, currency, gross_minor, deductions_minor, net_minor, pay_date, paid_at)
  SELECT tenant_id, contractor, to_char(at, 'YYYY-MM'), 'paid', 'MYR', count(*) * 8000, 0, count(*) * 8000, max(at)::date + 40, max(at) + '40 days'
  FROM visit WHERE at < date_trunc('month', now()) - '1 month'::interval GROUP BY 1, 2, 3 ON CONFLICT DO NOTHING;
INSERT INTO billing.payout_lines (statement_id, tenant_id, job_id, work_type, accepted_at, amount_minor, kind)
  SELECT s.id, v.tenant_id, v.job, 'periodic', v.at + '1 day', 8000, 'charge'
  FROM visit v JOIN billing.payout_statements s ON s.contractor_org_id = v.contractor AND s.period = to_char(v.at, 'YYYY-MM');

-- the months before the contract's invoices
CREATE TEMP TABLE bill AS
  SELECT md5('invoice' || c.id || m)::uuid AS id, c.tenant_id, c.id AS contract, c.version, c.customer_id, c.price_minor, c.currency,
    date_trunc('month', now()) - make_interval(months => m + 1) AS month
  FROM billing.contracts c CROSS JOIN generate_series(6, :years * 12 + 5) m WHERE c.is_current;
INSERT INTO billing.invoices (id, tenant_id, number, contract_id, contract_version, customer_id, amount_minor, currency, period, due_at, status, paid_at, created_at, updated_at)
  SELECT id, tenant_id, 'OLD-' || to_char(month, 'YYYYMM') || '-' || left(contract::text, 13), contract, version, customer_id, greatest(price_minor, 1), currency,
    tstzrange(month, month + '1 month'), month + '40 days', 'paid', month + '35 days', month + '1 month', month + '35 days'
  FROM bill;
INSERT INTO billing.payments (tenant_id, invoice_id, amount_minor, currency, channel, status, confirmed_at, created_at, updated_at)
  SELECT tenant_id, id, greatest(price_minor, 1), currency, 'manual', 'confirmed', month + '35 days', month + '35 days', month + '35 days' FROM bill;
INSERT INTO notify.ref_invoices (id, tenant_id, number, customer_id, status, due_at)
  SELECT id, tenant_id, 'OLD-' || to_char(month, 'YYYYMM') || '-' || left(contract::text, 13), customer_id, 'paid', month + '40 days' FROM bill;

CREATE TEMP TABLE old_alert AS
  SELECT md5('alert' || u.id || n)::uuid AS id, u.tenant_id, u.id AS unit, u.customer_org_id,
    now() - make_interval(days => n * 91 + 5 + (abs(hashtext('a' || u.id)) % 80)) AS at
  FROM assets.units u CROSS JOIN generate_series(0, :years * 4 - 1) n;
INSERT INTO monitoring.alerts (id, tenant_id, unit_id, customer_org_id, type, severity, status, cause_code, evidence_kind, evidence_text, observed_at, detected_at,
    acknowledged_at, resolved_at, resolution_reason, created_at, updated_at)
  SELECT id, tenant_id, unit, customer_org_id, 'sensor', 'warning', 'resolved', 'window_open', 'inferred', 'The cooling load rose while the outdoor temperature was stable.',
    at, at, at + '1 hour', at + '1 day', 'The window was closed.', at, at + '1 day'
  FROM old_alert;
INSERT INTO energy.ref_alerts (id, tenant_id, unit_id, detected_at) SELECT id, tenant_id, unit, at FROM old_alert;

INSERT INTO control.commands (tenant_id, unit_id, actor_membership_id, source, action, status, delivery, requested_at, sent_at, acknowledged_at, expires_at, correlation_id, created_at, updated_at)
  SELECT u.tenant_id, u.id, m.id, 'ui', '{"kind": "set_temperature", "celsius": 25}', 'acknowledged', 'sent', t, t + '1 second', t + '3 seconds', t + '30 seconds', 'years', t, t + '3 seconds'
  FROM assets.units u CROSS JOIN LATERAL (SELECT id FROM identity.memberships WHERE organization_id = u.customer_org_id
      UNION ALL SELECT id FROM crew WHERE n = 0 LIMIT 1) m
    CROSS JOIN generate_series(now() - make_interval(years => :years), now() - '1 day'::interval, '1 day') t;

INSERT INTO notify.notifications (tenant_id, recipient_membership_id, scope_version_at_creation, type, channel, template_key, target, params, severity, occurred_at, read_at, created_at)
  SELECT m.tenant_id, m.id, m.scope_version, 'job_update', 'inApp', 'job_update', jsonb_build_object('kind', 'unit', 'id', (SELECT id FROM assets.units LIMIT 1)), '{}', 'normal', t,
    CASE WHEN t < now() - '30 days'::interval THEN t + '1 hour' END, t
  FROM identity.memberships m CROSS JOIN generate_series(now() - make_interval(years => least(:years, 2)), now() - '1 day'::interval, '84 hours') t;
-- and the notices of the visits: to the technician, the contractor's people, the customer's people and two HQ operators
INSERT INTO notify.notifications (tenant_id, recipient_membership_id, scope_version_at_creation, type, channel, template_key, target, params, severity, occurred_at, read_at, created_at)
  SELECT v.tenant_id, m.id, m.scope_version, 'job_update', 'inApp', 'job_update', jsonb_build_object('kind', 'job', 'id', v.job), '{}', 'normal', v.at, v.at + '1 hour', v.at
  FROM visit v JOIN (SELECT *, row_number() OVER (PARTITION BY role ORDER BY id) AS n FROM identity.memberships) m
    ON m.id = v.technician OR (m.organization_id = v.contractor AND m.role = 'contractor') OR (m.organization_id = v.customer AND m.role = 'client')
      OR (m.role = 'admin' AND (m.n = 1 OR m.id = (SELECT m2.id FROM identity.memberships m2 JOIN identity.users a ON a.id = m2.user_id WHERE a.email = 'load-hq-0001@ac.local')))
  WHERE v.at > now() - '2 years'::interval;

INSERT INTO audit.audit_log (tenant_id, actor_id, actor_role_at_time, membership_id, action, target_kind, target_id, occurred_at, correlation_id, result)
  SELECT m.tenant_id, m.user_id::text, m.role, m.id, 'units.update', 'unit', m.id::text, t, 'years', 'success'
  FROM (SELECT row_number() OVER (ORDER BY id) AS n, * FROM identity.memberships WHERE role = 'admin') m
    CROSS JOIN generate_series(now() - make_interval(years => :years), now(), '216 seconds') t
  WHERE m.n = 1;

-- the sensors of the first two customers of the account manifest, whom service/web/load/scenarios/years.ts signs in as; on from 08:00 to 22:00 in Kuala Lumpur, 0.8 kW
INSERT INTO energy.ref_power_samples (sensor_id, observed_at, sequence, tenant_id, unit_id, value, unit, origin, quality, boundary_id, event_id)
  SELECT s.id, t, 1, s.tenant_id, b.unit_id, CASE WHEN extract(hour FROM t AT TIME ZONE 'Asia/Kuala_Lumpur') BETWEEN 8 AND 21 THEN 0.8 ELSE 0.004 END,
    'kW', 'measured', 'valid', 'ac_input_electricity', md5(s.id::text || t)::uuid
  FROM devices.sensors s JOIN devices.device_bindings b ON b.device_id = s.device_id AND b.unbound_at IS NULL
    CROSS JOIN generate_series(date_trunc('minute', now()) - make_interval(years => :years), date_trunc('minute', now()) - '1 minute'::interval, '1 minute') t
  WHERE s.metric = 'power' AND b.customer_org_id IN (SELECT m.organization_id FROM identity.memberships m JOIN identity.users a ON a.id = m.user_id
    WHERE a.email IN ('load-customer-0001@ac.local', 'load-customer-0002@ac.local'));

-- and their hours, which a trigger sums up otherwise (IR995)
INSERT INTO energy.power_hours (tenant_id, unit_id, hour, valid_slots, kw, non_measured, boundary_mismatch)
  SELECT s.* FROM (SELECT DISTINCT unit_id FROM energy.ref_power_samples WHERE unit_id IS NOT NULL) u
    CROSS JOIN LATERAL energy.power_slot_sums(ARRAY[u.unit_id], '-infinity', 'infinity') s
  ON CONFLICT DO NOTHING;

RESET session_replication_role;
COMMIT;
VACUUM (ANALYZE);
