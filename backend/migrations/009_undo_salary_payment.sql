-- One click pays a salary, so a wrong click can be undone for a day. After that a payment is final.
CREATE FUNCTION guard_salary_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.created_at > now() - interval '1 day' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Salary payments cannot be changed' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER trg_immutable ON salary_payments;
CREATE TRIGGER trg_guard BEFORE UPDATE OR DELETE ON salary_payments FOR EACH ROW EXECUTE FUNCTION guard_salary_payment();

-- An advance cut goes back only with the last payment of its salary.
CREATE FUNCTION guard_advance_recovery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.source = 'SALARY' AND OLD.created_at > now() - interval '1 day'
     AND NOT EXISTS (SELECT 1 FROM salary_payments WHERE salary_record_id = OLD.salary_record_id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'Advance repayments cannot be changed' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER trg_immutable ON salary_advance_recoveries;
CREATE TRIGGER trg_guard BEFORE UPDATE OR DELETE ON salary_advance_recoveries FOR EACH ROW EXECUTE FUNCTION guard_advance_recovery();

CREATE OR REPLACE FUNCTION guard_salary_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.salary_number IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) - 'payment_status') = (to_jsonb(NEW) - 'payment_status') THEN RETURN NEW; END IF;
  -- Undo: open again once no payment, adjustment or advance cut is left
  IF TG_OP = 'UPDATE' AND NEW.salary_number IS NULL AND (to_jsonb(OLD) - 'payment_status' - 'salary_number') = (to_jsonb(NEW) - 'payment_status' - 'salary_number')
     AND NOT EXISTS (SELECT 1 FROM salary_payments WHERE salary_record_id = OLD.id)
     AND NOT EXISTS (SELECT 1 FROM salary_adjustments WHERE salary_record_id = OLD.id)
     AND NOT EXISTS (SELECT 1 FROM salary_advance_recoveries WHERE salary_record_id = OLD.id) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Paid salary records cannot be changed; add an adjustment' USING ERRCODE = 'restrict_violation';
END $$;
