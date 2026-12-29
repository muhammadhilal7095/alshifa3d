-- An order can be saved with its teeth and price only.
ALTER TABLE case_items MODIFY service_id VARCHAR(36) NULL;
