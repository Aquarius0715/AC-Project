-- IR995: what got slow with three years of data (deploy/load/years.sql).
-- 1. Rows looked up by their job, invoice or statement: PostgreSQL does not index the referencing columns of a foreign key,
--    so each lookup read the whole table, and HQ's list of jobs ended in a timeout.
CREATE INDEX offers_job ON maintenance.offers (job_id);
CREATE INDEX assignments_job ON maintenance.assignments (job_id);
CREATE INDEX slot_proposals_job ON maintenance.slot_proposals (job_id);
CREATE INDEX partner_slot_proposals_offer ON maintenance.partner_slot_proposals (offer_id);
CREATE INDEX attachments_job ON maintenance.attachments (job_id);
CREATE INDEX job_notes_job ON maintenance.job_notes (job_id);
CREATE INDEX job_events_note ON maintenance.job_events (note_id) WHERE note_id IS NOT NULL;
CREATE INDEX jobs_follow_up_of ON maintenance.jobs (follow_up_of_job_id) WHERE follow_up_of_job_id IS NOT NULL;
CREATE INDEX inquiries_invoice ON billing.inquiries (invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX payout_lines_statement ON billing.payout_lines (statement_id);
CREATE INDEX payout_queries_statement ON billing.payout_queries (statement_id);
CREATE INDEX automation_runs_command ON control.automation_runs (command_id) WHERE command_id IS NOT NULL;
CREATE INDEX alerts_previous ON monitoring.alerts (previous_alert_id) WHERE previous_alert_id IS NOT NULL;

-- 2. The energy figures read every minute of their period; now they read the sums of its hours.
CREATE TABLE energy.power_hours (                 -- the valid minute slots of ref_power_samples, summed up per unit and hour (IR995)
  tenant_id         uuid NOT NULL,
  unit_id           uuid NOT NULL,
  hour              timestamptz NOT NULL,         -- its start
  valid_slots       int NOT NULL DEFAULT 0,       -- slots that count: measured, valid, in kW, at the electricity boundary
  kw                numeric NOT NULL DEFAULT 0,   -- the sum of their values; a 60th of it is the kWh
  non_measured      boolean NOT NULL DEFAULT false, -- a slot was left out because it was estimated or inspected
  boundary_mismatch boolean NOT NULL DEFAULT false, -- a slot was left out because of its boundary
  PRIMARY KEY (unit_id, hour)
);

-- The D07 / IR08 / IR11 rule: of a minute's samples the highest sequence counts (then the lowest event), and only when it
-- is measured, valid, in kW and at the electricity boundary. power_hours holds the sums of whole hours; energy.summary
-- calls this for the rest of its period.
CREATE FUNCTION energy.power_slot_sums(units uuid[], since timestamptz, before timestamptz)
RETURNS TABLE (tenant uuid, unit uuid, starts timestamptz, slots int, kilowatts numeric, estimated boolean, other_boundary boolean)
LANGUAGE sql STABLE AS $$
  SELECT s.tenant_id, s.unit_id, date_trunc('hour', s.observed_at, 'UTC'),
    (count(*) FILTER (WHERE s.counts))::int, coalesce(sum(s.value::text::numeric) FILTER (WHERE s.counts), 0),
    bool_or(s.origin <> 'measured'), bool_or(s.origin = 'measured' AND s.boundary_id IS DISTINCT FROM 'ac_input_electricity')
  FROM (
    SELECT DISTINCT ON (p.unit_id, p.observed_at) p.tenant_id, p.unit_id, p.observed_at, p.value, p.origin, p.boundary_id,
      p.origin = 'measured' AND p.boundary_id IS NOT DISTINCT FROM 'ac_input_electricity' AND p.quality = 'valid'
        AND p.value IS NOT NULL AND p.unit = 'kW' AS counts
    FROM energy.ref_power_samples p
    WHERE p.unit_id = ANY (units) AND p.observed_at >= since AND p.observed_at < before
    ORDER BY p.unit_id, p.observed_at, p.sequence DESC, p.event_id::text
  ) s
  GROUP BY 1, 2, 3
$$;

-- Sums up the hours of the samples a statement wrote or deleted. The row of an hour is locked first, so of two writers of
-- one hour the second sums up what both wrote.
CREATE FUNCTION energy.sum_power_hours() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO energy.power_hours AS h (tenant_id, unit_id, hour)
    SELECT DISTINCT c.tenant_id, c.unit_id, date_trunc('hour', c.observed_at, 'UTC') FROM changed c
    WHERE c.unit_id IS NOT NULL ORDER BY 2, 3
    ON CONFLICT (unit_id, hour) DO UPDATE SET valid_slots = h.valid_slots;
  UPDATE energy.power_hours h SET valid_slots = coalesce(s.slots, 0), kw = coalesce(s.kilowatts, 0),
      non_measured = coalesce(s.estimated, false), boundary_mismatch = coalesce(s.other_boundary, false)
    FROM (SELECT DISTINCT c.unit_id, date_trunc('hour', c.observed_at, 'UTC') AS hour FROM changed c) d
      LEFT JOIN LATERAL energy.power_slot_sums(ARRAY[d.unit_id], d.hour, d.hour + interval '1 hour') s ON true
    WHERE h.unit_id = d.unit_id AND h.hour = d.hour;
  RETURN NULL;
END $$;
CREATE TRIGGER ref_power_samples_inserted AFTER INSERT ON energy.ref_power_samples
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION energy.sum_power_hours();
CREATE TRIGGER ref_power_samples_updated AFTER UPDATE ON energy.ref_power_samples
  REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION energy.sum_power_hours();
CREATE TRIGGER ref_power_samples_deleted AFTER DELETE ON energy.ref_power_samples
  REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION energy.sum_power_hours();

-- the hours of the samples there are
INSERT INTO energy.power_hours (tenant_id, unit_id, hour, valid_slots, kw, non_measured, boundary_mismatch)
  SELECT s.* FROM (SELECT DISTINCT unit_id FROM energy.ref_power_samples WHERE unit_id IS NOT NULL) u
    CROSS JOIN LATERAL energy.power_slot_sums(ARRAY[u.unit_id], '-infinity', 'infinity') s;

ALTER TABLE energy.power_hours ENABLE ROW LEVEL SECURITY;
ALTER TABLE energy.power_hours FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON energy.power_hours
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON energy.power_hours TO ac_app, ac_worker, ac_svc_energy;
GRANT SELECT ON energy.power_hours TO ac_readonly;
