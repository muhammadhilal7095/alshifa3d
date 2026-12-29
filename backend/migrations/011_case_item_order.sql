-- Work on a case is shown and printed in the order it was entered.
ALTER TABLE case_items ADD COLUMN position INT NOT NULL DEFAULT 0;
UPDATE case_items ci SET position = x.n FROM (SELECT id, row_number() OVER (PARTITION BY case_id ORDER BY particulars) - 1 n FROM case_items) x WHERE x.id = ci.id;
