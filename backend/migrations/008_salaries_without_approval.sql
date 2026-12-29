-- Salaries need no approval. Each one can be changed until it is paid; its first payment gives it a number, cuts its advance and locks it.
-- payroll_periods.status, approved_by and approved_at only describe months from before this change.
CREATE OR REPLACE FUNCTION guard_salary_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.salary_number IS NOT NULL
     AND (TG_OP = 'DELETE' OR (to_jsonb(OLD) - 'payment_status') IS DISTINCT FROM (to_jsonb(NEW) - 'payment_status')) THEN
    RAISE EXCEPTION 'Paid salary records cannot be changed; add an adjustment' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
-- A salary is a cost as soon as its month is prepared.
CREATE OR REPLACE VIEW v_payroll_cost AS
SELECT s.id AS salary_record_id, p.end_date AS cost_date, s.basic_salary + s.allowances + s.bonus - s.deductions AS amount
  FROM salary_records s JOIN payroll_periods p ON p.id = s.payroll_period_id
UNION ALL
SELECT salary_record_id, adjustment_date, amount FROM salary_adjustments;
