-- Invoices, payments, credit notes, refunds, ledger
-- Billing party: LAB invoices are owed by the doctor, CLINIC invoices by the patient.
CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(40) UNIQUE, -- assigned on issue
  invoice_type VARCHAR(20) NOT NULL CHECK (invoice_type IN ('CLINIC','LAB')),
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID REFERENCES doctors(id),
  case_id UUID REFERENCES cases(id),
  treatment_id UUID REFERENCES treatments(id),
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ISSUED','PARTIAL','PAID','VOID')),
  notes TEXT,
  issued_at TIMESTAMPTZ, issued_by UUID REFERENCES users(id),
  voided_at TIMESTAMPTZ, voided_by UUID REFERENCES users(id), void_reason TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (discount_amount <= subtotal),
  CHECK (total_amount = subtotal - discount_amount),
  CHECK (invoice_type <> 'LAB' OR doctor_id IS NOT NULL),
  CHECK (case_id IS NULL OR invoice_type = 'LAB'),
  CHECK (treatment_id IS NULL OR invoice_type = 'CLINIC'),
  CHECK ((invoice_number IS NOT NULL) = (issued_at IS NOT NULL)),
  CHECK (status IN ('DRAFT','VOID') OR issued_at IS NOT NULL)
);
CREATE INDEX idx_invoices_patient ON invoices(patient_id);
CREATE INDEX idx_invoices_doctor ON invoices(doctor_id);
CREATE INDEX idx_invoices_date ON invoices(invoice_date);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_case ON invoices(case_id);
CREATE INDEX idx_invoices_treatment ON invoices(treatment_id);

CREATE TABLE invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id),
  service_id UUID REFERENCES services(id),
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  position INT NOT NULL DEFAULT 0,
  CHECK (line_total = round(quantity * unit_price, 2) - discount_amount)
);
CREATE INDEX idx_iitems ON invoice_items(invoice_id);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number VARCHAR(40) NOT NULL UNIQUE,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  doctor_id UUID REFERENCES doctors(id),
  patient_id UUID REFERENCES patients(id),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100),
  received_from VARCHAR(150),
  notes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','PARTIALLY_REFUNDED','REFUNDED')),
  received_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(doctor_id, patient_id) = 1)
);
CREATE INDEX idx_payments_date ON payments(payment_date);
CREATE INDEX idx_payments_doctor ON payments(doctor_id);
CREATE INDEX idx_payments_patient ON payments(patient_id);

CREATE TABLE payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  invoice_id UUID NOT NULL REFERENCES invoices(id),
  allocated_amount NUMERIC(14,2) NOT NULL CHECK (allocated_amount > 0),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_alloc_payment ON payment_allocations(payment_id);
CREATE INDEX idx_alloc_invoice ON payment_allocations(invoice_id);

CREATE TABLE credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number VARCHAR(40) NOT NULL UNIQUE,
  invoice_id UUID NOT NULL REFERENCES invoices(id),
  credit_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (status = 'APPROVED'),
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_credit_invoice ON credit_notes(invoice_id);

CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_number VARCHAR(40) NOT NULL UNIQUE,
  payment_id UUID NOT NULL REFERENCES payments(id),
  refund_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  refund_method VARCHAR(30) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status = 'POSTED'),
  processed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refund_payment ON refunds(payment_id);

-- Allocations are never edited; a refund that takes money back off an invoice records it here.
CREATE TABLE refund_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_id UUID NOT NULL REFERENCES refunds(id),
  allocation_id UUID NOT NULL REFERENCES payment_allocations(id),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0)
);
CREATE INDEX idx_refalloc_alloc ON refund_allocations(allocation_id);
CREATE INDEX idx_refalloc_refund ON refund_allocations(refund_id);

CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_no BIGINT GENERATED ALWAYS AS IDENTITY,
  ledger_type VARCHAR(20) NOT NULL CHECK (ledger_type IN ('DOCTOR','PATIENT')),
  doctor_id UUID REFERENCES doctors(id),
  patient_id UUID REFERENCES patients(id),
  transaction_date DATE NOT NULL,
  transaction_type VARCHAR(30) NOT NULL
    CHECK (transaction_type IN ('INVOICE','INVOICE_VOID','PAYMENT','CREDIT_NOTE','REFUND')),
  reference_type VARCHAR(30) NOT NULL,
  reference_id UUID NOT NULL,
  debit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  description TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((ledger_type = 'DOCTOR' AND doctor_id IS NOT NULL AND patient_id IS NULL)
      OR (ledger_type = 'PATIENT' AND patient_id IS NOT NULL AND doctor_id IS NULL)),
  CHECK ((debit > 0) <> (credit > 0)),
  UNIQUE (transaction_type, reference_id) -- a transaction can only ever be posted once
);
CREATE INDEX idx_ledger_doctor ON ledger_entries(doctor_id, transaction_date, entry_no);
CREATE INDEX idx_ledger_patient ON ledger_entries(patient_id, transaction_date, entry_no);

-- ---------- Single source of truth for every balance ----------
CREATE VIEW v_allocations AS
SELECT a.*, a.allocated_amount - COALESCE((SELECT sum(r.amount) FROM refund_allocations r WHERE r.allocation_id = a.id), 0) AS net_amount
FROM payment_allocations a;

CREATE VIEW v_invoice_balances AS
SELECT i.id AS invoice_id, COALESCE(p.paid, 0)::NUMERIC(14,2) AS paid_amount, COALESCE(c.credited, 0)::NUMERIC(14,2) AS credited_amount,
  (CASE WHEN i.status IN ('DRAFT','VOID') THEN 0 ELSE i.total_amount - COALESCE(p.paid,0) - COALESCE(c.credited,0) END)::NUMERIC(14,2) AS balance
FROM invoices i
LEFT JOIN (SELECT invoice_id, sum(net_amount) paid FROM v_allocations GROUP BY 1) p ON p.invoice_id = i.id
LEFT JOIN (SELECT invoice_id, sum(amount) credited FROM credit_notes GROUP BY 1) c ON c.invoice_id = i.id;

CREATE VIEW v_payment_balances AS
SELECT p.id AS payment_id, COALESCE(a.net,0)::NUMERIC(14,2) AS allocated_amount, COALESCE(r.refunded,0)::NUMERIC(14,2) AS refunded_amount,
  (p.amount - COALESCE(a.net,0) - COALESCE(r.refunded,0))::NUMERIC(14,2) AS unallocated_amount
FROM payments p
LEFT JOIN (SELECT payment_id, sum(net_amount) net FROM v_allocations GROUP BY 1) a ON a.payment_id = p.id
LEFT JOIN (SELECT payment_id, sum(amount) refunded FROM refunds GROUP BY 1) r ON r.payment_id = p.id;

-- Revenue is billed value (accrual), not cash. Voids and credits reduce it on the day they happen.
CREATE VIEW v_revenue AS
SELECT id AS invoice_id, invoice_type AS department, doctor_id, patient_id, invoice_date AS revenue_date, total_amount AS amount, 'INVOICE' AS kind
  FROM invoices WHERE issued_at IS NOT NULL
UNION ALL
SELECT i.id, i.invoice_type, i.doctor_id, i.patient_id, (i.voided_at AT TIME ZONE 'Asia/Karachi')::date,
  -(i.total_amount - COALESCE((SELECT sum(amount) FROM credit_notes c WHERE c.invoice_id = i.id), 0)), 'VOID'
  FROM invoices i WHERE i.status = 'VOID' AND i.issued_at IS NOT NULL
UNION ALL
SELECT i.id, i.invoice_type, i.doctor_id, i.patient_id, c.credit_date, -c.amount, 'CREDIT_NOTE'
  FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id;

-- ---------- Database-level guards behind the service checks ----------
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Posted financial records in % cannot be changed or deleted', TG_TABLE_NAME USING ERRCODE = 'restrict_violation'; END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ledger_entries','payment_allocations','refund_allocations','refunds','credit_notes','activity_logs'] LOOP
    EXECUTE format('CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
  END LOOP;
END $$;
CREATE TRIGGER trg_no_delete BEFORE DELETE ON payments FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER trg_no_delete BEFORE DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE FUNCTION guard_payment_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - 'status') IS DISTINCT FROM (to_jsonb(NEW) - 'status') THEN
    RAISE EXCEPTION 'Posted payments cannot be edited; use a refund' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_guard BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment_update();

CREATE FUNCTION guard_invoice_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE free text[] := ARRAY['status','voided_at','voided_by','void_reason','updated_at'];
BEGIN
  IF OLD.issued_at IS NOT NULL AND ((to_jsonb(OLD) - free) IS DISTINCT FROM (to_jsonb(NEW) - free) OR OLD.status = 'VOID') THEN
    RAISE EXCEPTION 'Issued invoices cannot be edited; void it or add a credit note' USING ERRCODE = 'restrict_violation';
  END IF;
  NEW.updated_at = now();
  RETURN NEW;
END $$;
CREATE TRIGGER trg_guard BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION guard_invoice_update();

CREATE FUNCTION guard_invoice_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inv UUID := COALESCE(NEW.invoice_id, OLD.invoice_id);
BEGIN
  IF (SELECT status FROM invoices WHERE id = inv) <> 'DRAFT' THEN
    RAISE EXCEPTION 'Items of an issued invoice cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER trg_guard BEFORE INSERT OR UPDATE OR DELETE ON invoice_items FOR EACH ROW EXECUTE FUNCTION guard_invoice_items();

CREATE FUNCTION check_invoice_subtotal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'DRAFT' AND OLD.status = 'DRAFT' AND NEW.subtotal <> (SELECT COALESCE(sum(line_total),0) FROM invoice_items WHERE invoice_id = NEW.id) THEN
    RAISE EXCEPTION 'Invoice subtotal does not match its items' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_subtotal BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION check_invoice_subtotal();

-- No payment over-allocated, no invoice over-collected.
CREATE FUNCTION check_money_limits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'payment_allocations' THEN
    IF (SELECT unallocated_amount FROM v_payment_balances WHERE payment_id = NEW.payment_id) < 0 THEN
      RAISE EXCEPTION 'Allocation exceeds the available payment' USING ERRCODE = 'check_violation'; END IF;
    IF (SELECT status FROM invoices WHERE id = NEW.invoice_id) IN ('DRAFT','VOID') THEN
      RAISE EXCEPTION 'Only issued invoices can receive payments' USING ERRCODE = 'check_violation'; END IF;
    IF (SELECT balance FROM v_invoice_balances WHERE invoice_id = NEW.invoice_id) < 0 THEN
      RAISE EXCEPTION 'Allocation exceeds the invoice balance' USING ERRCODE = 'check_violation'; END IF;
  ELSIF TG_TABLE_NAME = 'credit_notes' THEN
    IF (SELECT balance FROM v_invoice_balances WHERE invoice_id = NEW.invoice_id) < 0 THEN
      RAISE EXCEPTION 'Credit exceeds the invoice balance' USING ERRCODE = 'check_violation'; END IF;
  ELSIF TG_TABLE_NAME = 'refunds' THEN
    IF (SELECT unallocated_amount FROM v_payment_balances WHERE payment_id = NEW.payment_id) < 0 THEN
      RAISE EXCEPTION 'Refund exceeds the payment' USING ERRCODE = 'check_violation'; END IF;
  ELSIF (SELECT net_amount FROM v_allocations WHERE id = NEW.allocation_id) < 0 THEN
    RAISE EXCEPTION 'Refund exceeds the allocation' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER trg_limits AFTER INSERT ON payment_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_money_limits();
CREATE CONSTRAINT TRIGGER trg_limits AFTER INSERT ON credit_notes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_money_limits();
CREATE CONSTRAINT TRIGGER trg_limits AFTER INSERT ON refunds DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_money_limits();
CREATE CONSTRAINT TRIGGER trg_limits AFTER INSERT ON refund_allocations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_money_limits();
