-- The last line of defence for money: the program checks first, these stop everything else.
-- They read plain tables only: MariaDB can fail on a view with sums inside a trigger.
-- One blank line between triggers. A missing one is added when the program starts and every night.

CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE ON ledger_entries FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in ledger_entries cannot be changed or deleted';

CREATE TRIGGER ledger_entries_no_delete BEFORE DELETE ON ledger_entries FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in ledger_entries cannot be changed or deleted';

CREATE TRIGGER payment_allocations_no_update BEFORE UPDATE ON payment_allocations FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in payment_allocations cannot be changed or deleted';

CREATE TRIGGER payment_allocations_no_delete BEFORE DELETE ON payment_allocations FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in payment_allocations cannot be changed or deleted';

CREATE TRIGGER refund_allocations_no_update BEFORE UPDATE ON refund_allocations FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in refund_allocations cannot be changed or deleted';

CREATE TRIGGER refund_allocations_no_delete BEFORE DELETE ON refund_allocations FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in refund_allocations cannot be changed or deleted';

CREATE TRIGGER refunds_no_update BEFORE UPDATE ON refunds FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in refunds cannot be changed or deleted';

CREATE TRIGGER refunds_no_delete BEFORE DELETE ON refunds FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in refunds cannot be changed or deleted';

CREATE TRIGGER credit_notes_no_update BEFORE UPDATE ON credit_notes FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in credit_notes cannot be changed or deleted';

CREATE TRIGGER credit_notes_no_delete BEFORE DELETE ON credit_notes FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in credit_notes cannot be changed or deleted';

CREATE TRIGGER activity_logs_no_update BEFORE UPDATE ON activity_logs FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in activity_logs cannot be changed or deleted';

CREATE TRIGGER activity_logs_no_delete BEFORE DELETE ON activity_logs FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in activity_logs cannot be changed or deleted';

CREATE TRIGGER salary_adjustments_no_update BEFORE UPDATE ON salary_adjustments FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in salary_adjustments cannot be changed or deleted';

CREATE TRIGGER salary_adjustments_no_delete BEFORE DELETE ON salary_adjustments FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in salary_adjustments cannot be changed or deleted';

CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in payments cannot be changed or deleted';

CREATE TRIGGER invoices_no_delete BEFORE DELETE ON invoices FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted financial records in invoices cannot be changed or deleted';

CREATE TRIGGER expenses_no_delete BEFORE DELETE ON expenses FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Expenses cannot be deleted; void instead';

CREATE TRIGGER payments_guard BEFORE UPDATE ON payments FOR EACH ROW
IF NOT (OLD.id <=> NEW.id AND OLD.payment_number <=> NEW.payment_number AND OLD.payment_date <=> NEW.payment_date AND OLD.doctor_id <=> NEW.doctor_id
    AND OLD.patient_id <=> NEW.patient_id AND OLD.amount <=> NEW.amount AND OLD.payment_method <=> NEW.payment_method AND OLD.reference_number <=> NEW.reference_number
    AND OLD.received_from <=> NEW.received_from AND OLD.notes <=> NEW.notes AND OLD.received_by <=> NEW.received_by AND OLD.created_at <=> NEW.created_at) THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Posted payments cannot be edited; use a refund';
END IF;

CREATE TRIGGER invoices_guard BEFORE UPDATE ON invoices FOR EACH ROW
BEGIN
  IF OLD.issued_at IS NOT NULL AND (OLD.status = 'VOID' OR NOT (OLD.id <=> NEW.id AND OLD.invoice_number <=> NEW.invoice_number AND OLD.invoice_type <=> NEW.invoice_type AND OLD.patient_id <=> NEW.patient_id
    AND OLD.doctor_id <=> NEW.doctor_id AND OLD.case_id <=> NEW.case_id AND OLD.treatment_id <=> NEW.treatment_id AND OLD.invoice_date <=> NEW.invoice_date
    AND OLD.subtotal <=> NEW.subtotal AND OLD.discount_amount <=> NEW.discount_amount AND OLD.total_amount <=> NEW.total_amount AND OLD.notes <=> NEW.notes
    AND OLD.issued_at <=> NEW.issued_at AND OLD.issued_by <=> NEW.issued_by AND OLD.created_by <=> NEW.created_by AND OLD.created_at <=> NEW.created_at)) THEN
    SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Issued invoices cannot be edited; void it or add a credit note';
  END IF;
  IF NEW.status <> 'DRAFT' AND OLD.status = 'DRAFT' AND NEW.subtotal <> (SELECT COALESCE(sum(line_total),0) FROM invoice_items WHERE invoice_id = NEW.id) THEN
    SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Invoice subtotal does not match its items';
  END IF;
END

CREATE TRIGGER invoice_items_guard_insert BEFORE INSERT ON invoice_items FOR EACH ROW
IF (SELECT status FROM invoices WHERE id = NEW.invoice_id) <> 'DRAFT' THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Items of an issued invoice cannot be changed';
END IF;

CREATE TRIGGER invoice_items_guard_update BEFORE UPDATE ON invoice_items FOR EACH ROW
IF (SELECT status FROM invoices WHERE id = OLD.invoice_id) <> 'DRAFT' THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Items of an issued invoice cannot be changed';
END IF;

CREATE TRIGGER invoice_items_guard_delete BEFORE DELETE ON invoice_items FOR EACH ROW
IF (SELECT status FROM invoices WHERE id = OLD.invoice_id) <> 'DRAFT' THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Items of an issued invoice cannot be changed';
END IF;

CREATE TRIGGER payment_allocations_limits AFTER INSERT ON payment_allocations FOR EACH ROW
BEGIN
  IF (SELECT amount FROM payments WHERE id = NEW.payment_id) - (SELECT COALESCE(sum(amount),0) FROM refunds WHERE payment_id = NEW.payment_id)
      < (SELECT COALESCE(sum(allocated_amount),0) FROM payment_allocations WHERE payment_id = NEW.payment_id)
        - (SELECT COALESCE(sum(r.amount),0) FROM refund_allocations r JOIN payment_allocations a ON a.id = r.allocation_id WHERE a.payment_id = NEW.payment_id) THEN
    SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Allocation exceeds the available payment';
  END IF;
  IF (SELECT status FROM invoices WHERE id = NEW.invoice_id) IN ('DRAFT','VOID') THEN
    SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Only issued invoices can receive payments';
  END IF;
  IF (SELECT total_amount FROM invoices WHERE id = NEW.invoice_id) - (SELECT COALESCE(sum(amount),0) FROM credit_notes WHERE invoice_id = NEW.invoice_id)
      < (SELECT COALESCE(sum(allocated_amount),0) FROM payment_allocations WHERE invoice_id = NEW.invoice_id)
        - (SELECT COALESCE(sum(r.amount),0) FROM refund_allocations r JOIN payment_allocations a ON a.id = r.allocation_id WHERE a.invoice_id = NEW.invoice_id) THEN
    SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Allocation exceeds the invoice balance';
  END IF;
END

CREATE TRIGGER credit_notes_limits AFTER INSERT ON credit_notes FOR EACH ROW
IF (SELECT total_amount FROM invoices WHERE id = NEW.invoice_id) - (SELECT COALESCE(sum(amount),0) FROM credit_notes WHERE invoice_id = NEW.invoice_id)
      < (SELECT COALESCE(sum(allocated_amount),0) FROM payment_allocations WHERE invoice_id = NEW.invoice_id)
        - (SELECT COALESCE(sum(r.amount),0) FROM refund_allocations r JOIN payment_allocations a ON a.id = r.allocation_id WHERE a.invoice_id = NEW.invoice_id) THEN
  SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Credit exceeds the invoice balance';
END IF;

CREATE TRIGGER refunds_limits AFTER INSERT ON refunds FOR EACH ROW
IF (SELECT sum(amount) FROM refunds WHERE payment_id = NEW.payment_id) > (SELECT amount FROM payments WHERE id = NEW.payment_id) THEN
  SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Refund exceeds the payment';
END IF;

CREATE TRIGGER refund_allocations_limits AFTER INSERT ON refund_allocations FOR EACH ROW
IF (SELECT sum(amount) FROM refund_allocations WHERE allocation_id = NEW.allocation_id) > (SELECT allocated_amount FROM payment_allocations WHERE id = NEW.allocation_id) THEN
  SIGNAL SQLSTATE '23514' SET MESSAGE_TEXT = 'Refund exceeds the allocation';
END IF;

CREATE TRIGGER appointments_overlap_insert BEFORE INSERT ON appointments FOR EACH ROW
IF NEW.doctor_id IS NOT NULL AND NOT NEW.overlap_override AND NEW.status NOT IN ('CANCELLED','NO_SHOW') AND EXISTS (SELECT 1 FROM appointments x WHERE x.id <> NEW.id AND x.doctor_id = NEW.doctor_id AND x.appointment_date = NEW.appointment_date
    AND x.start_time < NEW.end_time AND x.end_time > NEW.start_time AND NOT x.overlap_override AND x.status NOT IN ('CANCELLED','NO_SHOW')) THEN
  SIGNAL SQLSTATE '23P01' SET MESSAGE_TEXT = 'appointment_no_overlap';
END IF;

CREATE TRIGGER appointments_overlap_update BEFORE UPDATE ON appointments FOR EACH ROW
IF NEW.doctor_id IS NOT NULL AND NOT NEW.overlap_override AND NEW.status NOT IN ('CANCELLED','NO_SHOW') AND EXISTS (SELECT 1 FROM appointments x WHERE x.id <> NEW.id AND x.doctor_id = NEW.doctor_id AND x.appointment_date = NEW.appointment_date
    AND x.start_time < NEW.end_time AND x.end_time > NEW.start_time AND NOT x.overlap_override AND x.status NOT IN ('CANCELLED','NO_SHOW')) THEN
  SIGNAL SQLSTATE '23P01' SET MESSAGE_TEXT = 'appointment_no_overlap';
END IF;

CREATE TRIGGER salary_structures_overlap_insert BEFORE INSERT ON salary_structures FOR EACH ROW
IF EXISTS (SELECT 1 FROM salary_structures x WHERE x.id <> NEW.id AND x.employee_id = NEW.employee_id
    AND x.effective_from <= COALESCE(NEW.effective_to, '9999-12-31') AND COALESCE(x.effective_to, '9999-12-31') >= NEW.effective_from) THEN
  SIGNAL SQLSTATE '23P01' SET MESSAGE_TEXT = 'salary_no_overlap';
END IF;

CREATE TRIGGER salary_structures_overlap_update BEFORE UPDATE ON salary_structures FOR EACH ROW
IF EXISTS (SELECT 1 FROM salary_structures x WHERE x.id <> NEW.id AND x.employee_id = NEW.employee_id
    AND x.effective_from <= COALESCE(NEW.effective_to, '9999-12-31') AND COALESCE(x.effective_to, '9999-12-31') >= NEW.effective_from) THEN
  SIGNAL SQLSTATE '23P01' SET MESSAGE_TEXT = 'salary_no_overlap';
END IF;

CREATE TRIGGER payroll_periods_overlap_insert BEFORE INSERT ON payroll_periods FOR EACH ROW
IF EXISTS (SELECT 1 FROM payroll_periods x WHERE x.id <> NEW.id AND x.start_date <= NEW.end_date AND x.end_date >= NEW.start_date) THEN
  SIGNAL SQLSTATE '23P01' SET MESSAGE_TEXT = 'payroll_no_overlap';
END IF;

CREATE TRIGGER payroll_periods_overlap_update BEFORE UPDATE ON payroll_periods FOR EACH ROW
IF EXISTS (SELECT 1 FROM payroll_periods x WHERE x.id <> NEW.id AND x.start_date <= NEW.end_date AND x.end_date >= NEW.start_date) THEN
  SIGNAL SQLSTATE '23P01' SET MESSAGE_TEXT = 'payroll_no_overlap';
END IF;

CREATE TRIGGER expenses_guard BEFORE UPDATE ON expenses FOR EACH ROW
BEGIN
  IF OLD.status = 'VOID' THEN
    SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Void expenses cannot be edited';
  END IF;
  IF OLD.status = 'APPROVED' AND (NEW.status NOT IN ('APPROVED','VOID') OR NOT (OLD.id <=> NEW.id AND OLD.expense_number <=> NEW.expense_number AND OLD.created_by <=> NEW.created_by AND OLD.created_at <=> NEW.created_at AND OLD.approved_by <=> NEW.approved_by AND OLD.approved_at <=> NEW.approved_at)) THEN
    SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'The number and origin of an expense cannot be changed';
  END IF;
END

CREATE TRIGGER salary_records_guard_update BEFORE UPDATE ON salary_records FOR EACH ROW
-- The number may go again once no payment, adjustment or advance cut is left (undo).
IF OLD.salary_number IS NOT NULL AND NOT (OLD.id <=> NEW.id AND OLD.payroll_period_id <=> NEW.payroll_period_id AND OLD.employee_id <=> NEW.employee_id AND OLD.basic_salary <=> NEW.basic_salary
    AND OLD.allowances <=> NEW.allowances AND OLD.bonus <=> NEW.bonus AND OLD.deductions <=> NEW.deductions AND OLD.advance_deduction <=> NEW.advance_deduction
    AND OLD.net_salary <=> NEW.net_salary AND OLD.created_at <=> NEW.created_at
    AND (OLD.salary_number <=> NEW.salary_number OR (NEW.salary_number IS NULL
      AND NOT EXISTS (SELECT 1 FROM salary_payments WHERE salary_record_id = OLD.id) AND NOT EXISTS (SELECT 1 FROM salary_adjustments WHERE salary_record_id = OLD.id)
      AND NOT EXISTS (SELECT 1 FROM salary_advance_recoveries WHERE salary_record_id = OLD.id)))) THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Paid salary records cannot be changed; add an adjustment';
END IF;

CREATE TRIGGER salary_records_guard_delete BEFORE DELETE ON salary_records FOR EACH ROW
IF OLD.salary_number IS NOT NULL THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Paid salary records cannot be changed; add an adjustment';
END IF;

CREATE TRIGGER salary_payments_no_update BEFORE UPDATE ON salary_payments FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Salary payments cannot be changed';

CREATE TRIGGER salary_payments_guard_delete BEFORE DELETE ON salary_payments FOR EACH ROW
IF OLD.created_at <= NOW(6) - INTERVAL 1 DAY THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Salary payments cannot be changed';
END IF;

CREATE TRIGGER salary_advance_recoveries_no_update BEFORE UPDATE ON salary_advance_recoveries FOR EACH ROW
SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Advance repayments cannot be changed';

CREATE TRIGGER salary_advance_recoveries_guard_delete BEFORE DELETE ON salary_advance_recoveries FOR EACH ROW
IF OLD.source <> 'SALARY' OR OLD.created_at <= NOW(6) - INTERVAL 1 DAY OR EXISTS (SELECT 1 FROM salary_payments WHERE salary_record_id = OLD.salary_record_id) THEN
  SIGNAL SQLSTATE '23001' SET MESSAGE_TEXT = 'Advance repayments cannot be changed';
END IF;
