-- Expenses count as soon as they are saved. They stay editable (the activity log keeps the old values) until voided.
UPDATE expenses SET status = 'APPROVED', approved_at = now(), approved_by = created_by WHERE status IN ('DRAFT','PENDING');
ALTER TABLE expenses ALTER COLUMN status SET DEFAULT 'APPROVED', ALTER COLUMN approved_at SET DEFAULT now();

CREATE OR REPLACE FUNCTION guard_expense() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Expenses cannot be deleted; void instead' USING ERRCODE = 'restrict_violation'; END IF;
  IF OLD.status = 'VOID' THEN RAISE EXCEPTION 'Void expenses cannot be edited' USING ERRCODE = 'restrict_violation'; END IF;
  IF OLD.status = 'APPROVED' AND (NEW.status NOT IN ('APPROVED','VOID')
      OR (NEW.id, NEW.expense_number, NEW.created_by, NEW.created_at, NEW.approved_by, NEW.approved_at)
         IS DISTINCT FROM (OLD.id, OLD.expense_number, OLD.created_by, OLD.created_at, OLD.approved_by, OLD.approved_at)) THEN
    RAISE EXCEPTION 'The number and origin of an expense cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  NEW.updated_at = now(); RETURN NEW;
END $$;
