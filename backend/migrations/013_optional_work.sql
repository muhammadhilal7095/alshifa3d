-- An order can be saved with its teeth and price only.
ALTER TABLE case_items ALTER COLUMN service_id DROP NOT NULL;
