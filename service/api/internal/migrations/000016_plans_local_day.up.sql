-- IR988: a plan recurs on its day of the month in Malaysia, at the same local time, no longer on its UTC day. A visit
-- before 08:00 was a day early in some months. Plans whose two days differ take the local day of their next visit.
ALTER TABLE maintenance.plans ALTER COLUMN timezone SET DEFAULT 'Asia/Kuala_Lumpur';
UPDATE maintenance.plans SET timezone = 'Asia/Kuala_Lumpur',
  anchor_day = CASE
    WHEN (next_due_at AT TIME ZONE 'UTC')::date = (next_due_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date THEN anchor_day
    ELSE extract(day FROM next_due_at AT TIME ZONE 'Asia/Kuala_Lumpur')::int
  END;
