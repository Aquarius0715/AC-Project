-- An installation request may name the customer's existing aircons instead of new ones (DEC-113 phase 2, IR931): HQ
-- answers it with an installation job per named unit (an IoT device fitted to an installed aircon) and makes no
-- planned units. A request names either no units or exactly its quantity of them, and then no model and an IoT device.
ALTER TABLE maintenance.installation_requests ADD COLUMN unit_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE maintenance.installation_requests ADD CONSTRAINT installation_requests_units CHECK (
  cardinality(unit_ids) = 0 OR (cardinality(unit_ids) = quantity AND model_id IS NULL AND with_iot));
