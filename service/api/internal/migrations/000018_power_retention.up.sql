-- IR1008: the minute power samples are kept for about a year, the sums of their hours for seven (decided 2026-12-05).
-- 1. Samples the retention sweep deletes leave the sums of their hours as they are: it sets energy.keep_hours on.
CREATE OR REPLACE FUNCTION energy.sum_power_hours() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('energy.keep_hours', true) = 'on' THEN
    RETURN NULL;
  END IF;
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

-- 2. The sweep finds the samples older than a year by their time.
CREATE INDEX ref_power_samples_observed_brin ON energy.ref_power_samples USING brin (observed_at);
