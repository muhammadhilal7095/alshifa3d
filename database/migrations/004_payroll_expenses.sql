CREATE TABLE employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL, father_name VARCHAR(150), phone VARCHAR(25), address TEXT,
  designation VARCHAR(100),
  joining_date DATE NOT NULL DEFAULT CURRENT_DATE,
  employment_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (employment_status IN ('ACTIVE','ON_LEAVE','LEFT')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_updated BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE salary_structures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id),
  basic_salary NUMERIC(14,2) NOT NULL CHECK (basic_salary >= 0),
  effective_from DATE NOT NULL,
  effective_to DATE CHECK (effective_to >= effective_from),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  EXCLUDE USING gist (employee_id WITH =, daterange(effective_from, effective_to, '[]') WITH &&)
);

CREATE TABLE payroll_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_name VARCHAR(60) NOT NULL,
  start_date DATE NOT NULL, end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED')),
  approved_by UUID REFERENCES users(id), approved_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CONSTRAINT payroll_no_overlap EXCLUDE USING gist (daterange(start_date, end_date, '[]') WITH &&)
);

CREATE TABLE salary_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salary_number VARCHAR(40) UNIQUE, -- assigned on approval
  payroll_period_id UUID NOT NULL REFERENCES payroll_periods(id),
  employee_id UUID NOT NULL REFERENCES employees(id),
  basic_salary NUMERIC(14,2) NOT NULL CHECK (basic_salary >= 0),
  allowances NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  bonus NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (bonus >= 0),
  deductions NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  advance_deduction NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (advance_deduction >= 0),
  net_salary NUMERIC(14,2) NOT NULL CHECK (net_salary >= 0),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID','PARTIAL','PAID')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payroll_period_id, employee_id),
  CHECK (net_salary = basic_salary + allowances + bonus - deductions - advance_deduction)
);
CREATE INDEX idx_salary_emp ON salary_records(employee_id);

CREATE TABLE salary_adjustments ( -- the only way to change salary after approval
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salary_record_id UUID NOT NULL REFERENCES salary_records(id),
  amount NUMERIC(14,2) NOT NULL CHECK (amount <> 0),
  reason TEXT NOT NULL,
  adjustment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_saladj ON salary_adjustments(salary_record_id);

CREATE TABLE salary_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES employees(id),
  advance_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL DEFAULT 'CASH',
  reason TEXT,
  remaining_amount NUMERIC(14,2) NOT NULL CHECK (remaining_amount >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SETTLED')),
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (remaining_amount <= amount), CHECK ((status = 'SETTLED') = (remaining_amount = 0))
);
CREATE INDEX idx_adv_emp ON salary_advances(employee_id);

CREATE TABLE salary_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salary_record_id UUID NOT NULL REFERENCES salary_records(id),
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100),
  received_by VARCHAR(150),
  paid_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_salpay ON salary_payments(salary_record_id);

CREATE VIEW v_salary_balances AS
SELECT s.id AS salary_record_id, COALESCE(a.adj,0)::NUMERIC(14,2) AS adjustments,
  (s.net_salary + COALESCE(a.adj,0))::NUMERIC(14,2) AS payable, COALESCE(p.paid,0)::NUMERIC(14,2) AS paid_amount,
  (s.net_salary + COALESCE(a.adj,0) - COALESCE(p.paid,0))::NUMERIC(14,2) AS balance
FROM salary_records s
LEFT JOIN (SELECT salary_record_id, sum(amount) adj FROM salary_adjustments GROUP BY 1) a ON a.salary_record_id = s.id
LEFT JOIN (SELECT salary_record_id, sum(amount) paid FROM salary_payments GROUP BY 1) p ON p.salary_record_id = s.id;

CREATE FUNCTION guard_salary_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM payroll_periods WHERE id = OLD.payroll_period_id) = 'APPROVED'
     AND (TG_OP = 'DELETE' OR (to_jsonb(OLD) - 'payment_status') IS DISTINCT FROM (to_jsonb(NEW) - 'payment_status')) THEN
    RAISE EXCEPTION 'Approved salary records cannot be changed; add an adjustment' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER trg_guard BEFORE UPDATE OR DELETE ON salary_records FOR EACH ROW EXECUTE FUNCTION guard_salary_record();
CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON salary_payments FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON salary_adjustments FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL UNIQUE, description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_name VARCHAR(180) NOT NULL, phone VARCHAR(25), address TEXT, email VARCHAR(180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_number VARCHAR(40) NOT NULL UNIQUE,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  category_id UUID NOT NULL REFERENCES expense_categories(id),
  vendor_id UUID REFERENCES vendors(id),
  department VARCHAR(20) NOT NULL DEFAULT 'SHARED' CHECK (department IN ('CLINIC','LAB','SHARED')),
  description TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100),
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING','APPROVED','VOID')),
  created_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id), approved_at TIMESTAMPTZ,
  voided_by UUID REFERENCES users(id), voided_at TIMESTAMPTZ, void_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'APPROVED' OR approved_at IS NOT NULL),
  CHECK ((status = 'VOID') = (voided_at IS NOT NULL))
);
CREATE INDEX idx_expenses_date ON expenses(expense_date);
CREATE INDEX idx_expenses_category ON expenses(category_id);
CREATE INDEX idx_expenses_status ON expenses(status);

CREATE FUNCTION guard_expense() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE free text[] := ARRAY['status','voided_at','voided_by','void_reason','updated_at'];
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Expenses cannot be deleted; void instead' USING ERRCODE = 'restrict_violation'; END IF;
  IF OLD.status = 'VOID' OR (OLD.status = 'APPROVED' AND (NEW.status NOT IN ('APPROVED','VOID') OR (to_jsonb(OLD) - free) IS DISTINCT FROM (to_jsonb(NEW) - free))) THEN
    RAISE EXCEPTION 'Approved expenses cannot be edited; void instead' USING ERRCODE = 'restrict_violation';
  END IF;
  NEW.updated_at = now(); RETURN NEW;
END $$;
CREATE TRIGGER trg_guard BEFORE UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION guard_expense();

CREATE TABLE expense_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID NOT NULL REFERENCES expenses(id),
  file_name VARCHAR(255) NOT NULL, storage_key TEXT NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL, file_size INT NOT NULL,
  uploaded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_eattach ON expense_attachments(expense_id);

-- Approved expenses count on their date; voiding one reverses it on the void date, so closed months do not move.
CREATE VIEW v_expense_postings AS
SELECT id AS expense_id, expense_date AS posting_date, category_id, department, payment_method, amount FROM expenses WHERE approved_at IS NOT NULL
UNION ALL
SELECT id, (voided_at AT TIME ZONE 'Asia/Karachi')::date, category_id, department, payment_method, -amount
  FROM expenses WHERE approved_at IS NOT NULL AND status = 'VOID';

-- Payroll cost belongs to the period worked. Advances are not a cost: they are recovered from salary.
CREATE VIEW v_payroll_cost AS
SELECT s.id AS salary_record_id, p.end_date AS cost_date, s.basic_salary + s.allowances + s.bonus - s.deductions AS amount
  FROM salary_records s JOIN payroll_periods p ON p.id = s.payroll_period_id WHERE p.status = 'APPROVED'
UNION ALL
SELECT salary_record_id, adjustment_date, amount FROM salary_adjustments;

CREATE VIEW v_cash_movements AS
SELECT payment_date AS movement_date, 'PAYMENT' AS kind, id AS reference_id, payment_method, amount AS cash_in, 0::NUMERIC(14,2) AS cash_out FROM payments
UNION ALL SELECT refund_date, 'REFUND', id, refund_method, 0, amount FROM refunds
UNION ALL SELECT posting_date, 'EXPENSE', expense_id, payment_method, 0, amount FROM v_expense_postings
UNION ALL SELECT payment_date, 'SALARY', id, payment_method, 0, amount FROM salary_payments
UNION ALL SELECT advance_date, 'SALARY_ADVANCE', id, payment_method, 0, amount FROM salary_advances;
