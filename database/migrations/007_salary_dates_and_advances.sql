-- The day each month's salaries are due
ALTER TABLE payroll_periods ADD COLUMN pay_date DATE;
UPDATE payroll_periods SET pay_date = end_date;
ALTER TABLE payroll_periods ALTER COLUMN pay_date SET NOT NULL, ADD CONSTRAINT payroll_pay_date CHECK (pay_date >= start_date);

-- Advances get a number and a plan: all from the next salary, or a fixed amount each month
ALTER TABLE salary_advances
  ADD COLUMN advance_number VARCHAR(40) UNIQUE,
  ADD COLUMN monthly_deduction NUMERIC(14,2) CHECK (monthly_deduction > 0), -- empty: everything still owed
  ADD COLUMN deduct_from DATE; -- first month whose salary is cut
UPDATE salary_advances a SET deduct_from = date_trunc('month', a.advance_date)::date, advance_number = 'ADV-' || lpad(n.no::text, 5, '0')
  FROM (SELECT id, row_number() OVER (ORDER BY advance_date, created_at, id) no FROM salary_advances) n WHERE n.id = a.id;
ALTER TABLE salary_advances ALTER COLUMN advance_number SET NOT NULL, ALTER COLUMN deduct_from SET NOT NULL;
INSERT INTO document_sequences(document_type, prefix, next_number) SELECT 'ADVANCE', 'ADV', count(*) + 1 FROM salary_advances ON CONFLICT DO NOTHING;

-- How each advance was paid back
CREATE TABLE salary_advance_recoveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_id UUID NOT NULL REFERENCES salary_advances(id),
  source VARCHAR(20) NOT NULL CHECK (source IN ('SALARY','CASH','EARLIER')), -- EARLIER: before this history was kept
  salary_record_id UUID REFERENCES salary_records(id),
  recovery_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30),
  recorded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((source = 'SALARY') = (salary_record_id IS NOT NULL)), CHECK ((source = 'CASH') = (payment_method IS NOT NULL))
);
CREATE INDEX idx_advrec_advance ON salary_advance_recoveries(advance_id);
CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON salary_advance_recoveries FOR EACH ROW EXECUTE FUNCTION forbid_change();
INSERT INTO salary_advance_recoveries(advance_id, source, recovery_date, amount) SELECT id, 'EARLIER', advance_date, amount - remaining_amount FROM salary_advances WHERE remaining_amount < amount;

-- Money an employee hands back is cash in. Money cut from a salary moves no cash.
CREATE OR REPLACE VIEW v_cash_movements AS
SELECT payment_date AS movement_date, 'PAYMENT' AS kind, id AS reference_id, payment_method, amount AS cash_in, 0::NUMERIC(14,2) AS cash_out FROM payments
UNION ALL SELECT refund_date, 'REFUND', id, refund_method, 0, amount FROM refunds
UNION ALL SELECT posting_date, 'EXPENSE', expense_id, payment_method, 0, amount FROM v_expense_postings
UNION ALL SELECT payment_date, 'SALARY', id, payment_method, 0, amount FROM salary_payments
UNION ALL SELECT advance_date, 'SALARY_ADVANCE', id, payment_method, 0, amount FROM salary_advances
UNION ALL SELECT recovery_date, 'SALARY_ADVANCE', id, payment_method, amount, 0 FROM salary_advance_recoveries WHERE source = 'CASH';
