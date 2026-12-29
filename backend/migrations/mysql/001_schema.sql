-- The same tables as the PostgreSQL migrations 001 to 012, for MySQL 8 and MariaDB 10.6 or newer.
-- Every statement can run again without harm: MySQL cannot undo a half finished set-up.
-- The only_ columns are hidden. They make a rule unique among some rows only, such as one active link per doctor and patient.

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  full_name VARCHAR(150) NOT NULL,
  username VARCHAR(80) NOT NULL,
  email VARCHAR(180),
  password_hash TEXT NOT NULL,
  phone VARCHAR(25),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  failed_login_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME(6),
  last_login_at DATETIME(6),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE INDEX users_username_key (username),
  UNIQUE INDEX users_email_key (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip_address VARCHAR(64),
  user_agent TEXT,
  expires_at DATETIME(6) NOT NULL,
  absolute_expires_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_sessions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id VARCHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS roles (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  name VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS permissions (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  code VARCHAR(80) NOT NULL UNIQUE,
  module VARCHAR(40) NOT NULL,
  description TEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_roles (
  user_id VARCHAR(36) NOT NULL,
  role_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id VARCHAR(36) NOT NULL,
  permission_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  FOREIGN KEY (role_id) REFERENCES roles(id),
  FOREIGN KEY (permission_id) REFERENCES permissions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS activity_logs (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id VARCHAR(36),
  action VARCHAR(60) NOT NULL,
  module VARCHAR(40) NOT NULL,
  record_type VARCHAR(40),
  record_id VARCHAR(36),
  old_values JSON,
  new_values JSON,
  ip_address VARCHAR(64),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_activity_created (created_at DESC),
  INDEX idx_activity_record (record_type, record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS business_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name VARCHAR(180) NOT NULL,
  logo_key TEXT,
  address TEXT,
  phone VARCHAR(40),
  whatsapp VARCHAR(40),
  email VARCHAR(180),
  website VARCHAR(180),
  currency CHAR(3) NOT NULL DEFAULT 'PKR',
  timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Karachi',
  payment_methods JSON NOT NULL DEFAULT ('["CASH","BANK_TRANSFER","CARD","EASYPAISA","JAZZCASH","CHEQUE"]'),
  invoice_footer TEXT,
  signature_label VARCHAR(80) NOT NULL DEFAULT 'Authorized signature',
  receipt_layout VARCHAR(10) NOT NULL DEFAULT 'A4' CHECK (receipt_layout IN ('A4','THERMAL')),
  clinic_open TIME NOT NULL DEFAULT '09:00',
  clinic_close TIME NOT NULL DEFAULT '21:00',
  slot_minutes INT NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 5 AND 240),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  lab_name VARCHAR(180) NOT NULL DEFAULT 'AL SHIFA 3D DIGITAL DENTAL LAB',
  lab_address TEXT DEFAULT ('Mohallah Naik Abad Neher Kinara New Adda Mardan Tel:0937-872516'),
  CHECK (clinic_close > clinic_open)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_sequences (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  document_type VARCHAR(30) NOT NULL UNIQUE,
  prefix VARCHAR(15) NOT NULL,
  next_number BIGINT NOT NULL DEFAULT 1 CHECK (next_number > 0),
  financial_year VARCHAR(9),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope VARCHAR(40) NOT NULL,
  `key` VARCHAR(100) COLLATE utf8mb4_bin NOT NULL,
  request_hash CHAR(64) NOT NULL,
  record_id VARCHAR(36) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (scope, `key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id VARCHAR(36) NOT NULL,
  title VARCHAR(150) NOT NULL,
  message TEXT NOT NULL,
  notification_type VARCHAR(40) NOT NULL,
  link TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (user_id) REFERENCES users(id),
  INDEX idx_notifications_user (user_id, is_read, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS doctors (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  doctor_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  clinic_name VARCHAR(180),
  phone VARCHAR(25),
  whatsapp VARCHAR(25),
  email VARCHAR(180),
  address TEXT,
  city VARCHAR(100),
  affiliation_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  notes TEXT,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  INDEX idx_doctors_name (full_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS doctor_clinics (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  doctor_id VARCHAR(36) NOT NULL,
  clinic_name VARCHAR(180) NOT NULL,
  address TEXT,
  phone VARCHAR(25),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  only_one_primary_clinic VARCHAR(80) GENERATED ALWAYS AS (CASE WHEN is_primary THEN doctor_id END) VIRTUAL INVISIBLE,
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  UNIQUE INDEX one_primary_clinic (only_one_primary_clinic)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patients (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  patient_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  father_name VARCHAR(150),
  gender VARCHAR(20) CHECK (gender IN ('MALE','FEMALE','OTHER')),
  date_of_birth DATE,
  phone VARCHAR(25),
  address TEXT,
  medical_notes TEXT,
  registration_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  INDEX idx_patients_name (full_name),
  INDEX idx_patients_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patient_doctors (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  patient_id VARCHAR(36) NOT NULL,
  doctor_id VARCHAR(36) NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  end_date DATE,
  notes TEXT,
  only_one_active_link VARCHAR(80) GENERATED ALWAYS AS (CASE WHEN end_date IS NULL THEN CONCAT(patient_id, doctor_id) END) VIRTUAL INVISIBLE,
  only_one_primary_doctor VARCHAR(80) GENERATED ALWAYS AS (CASE WHEN is_primary AND end_date IS NULL THEN patient_id END) VIRTUAL INVISIBLE,
  CHECK (end_date >= start_date),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  INDEX idx_patient_doctors_doctor (doctor_id),
  UNIQUE INDEX one_active_link (only_one_active_link),
  UNIQUE INDEX one_primary_doctor (only_one_primary_doctor)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS services (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  service_code VARCHAR(40) NOT NULL UNIQUE,
  service_name VARCHAR(180) NOT NULL,
  category VARCHAR(40),
  department VARCHAR(20) NOT NULL CHECK (department IN ('CLINIC','LAB','BOTH')),
  default_unit_price DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (default_unit_price >= 0),
  unit_name VARCHAR(30) NOT NULL DEFAULT 'unit',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS file_attachments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  entity_type VARCHAR(30) NOT NULL CHECK (entity_type IN ('PATIENT','DOCTOR','TREATMENT')),
  entity_id VARCHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_key VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL,
  file_size INT NOT NULL,
  uploaded_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (uploaded_by) REFERENCES users(id),
  INDEX idx_files_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_history (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  document_type VARCHAR(30) NOT NULL,
  record_id VARCHAR(36),
  document_number VARCHAR(60),
  layout VARCHAR(10) NOT NULL DEFAULT 'A4',
  generated_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (generated_by) REFERENCES users(id),
  INDEX idx_dochist_record (record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS appointments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  appointment_number VARCHAR(30) NOT NULL UNIQUE,
  patient_id VARCHAR(36) NOT NULL,
  doctor_id VARCHAR(36),
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  appointment_type VARCHAR(50) NOT NULL DEFAULT 'Consultation',
  reason TEXT,
  status VARCHAR(25) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED','CONFIRMED','CHECKED_IN','IN_PROGRESS','COMPLETED','CANCELLED','NO_SHOW')),
  overlap_override BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CHECK (end_time > start_time),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_appt_date (appointment_date, start_time),
  INDEX idx_appt_patient (patient_id),
  INDEX idx_appt_doctor (doctor_id, appointment_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS treatments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  patient_id VARCHAR(36) NOT NULL,
  doctor_id VARCHAR(36) NOT NULL,
  appointment_id VARCHAR(36),
  treatment_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  treatment_name VARCHAR(180) NOT NULL,
  tooth_number VARCHAR(160),
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED')),
  notes TEXT,
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_treat_patient (patient_id),
  INDEX idx_treat_doctor (doctor_id),
  INDEX idx_treat_date (treatment_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS treatment_items (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  treatment_id VARCHAR(36) NOT NULL,
  service_id VARCHAR(36) NOT NULL,
  quantity DECIMAL(12,2) NOT NULL CHECK (quantity > 0),
  unit_price DECIMAL(14,2) NOT NULL CHECK (unit_price >= 0),
  discount DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  line_total DECIMAL(14,2) NOT NULL CHECK (line_total >= 0),
  CHECK (line_total = round(quantity * unit_price, 2) - discount),
  FOREIGN KEY (treatment_id) REFERENCES treatments(id),
  FOREIGN KEY (service_id) REFERENCES services(id),
  INDEX idx_titems (treatment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS treatment_notes (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  treatment_id VARCHAR(36) NOT NULL,
  note TEXT NOT NULL,
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (treatment_id) REFERENCES treatments(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_tnotes (treatment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cases (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  case_number VARCHAR(30) NOT NULL UNIQUE,
  patient_id VARCHAR(36) NOT NULL,
  doctor_id VARCHAR(36) NOT NULL,
  received_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  expected_delivery_date DATE,
  actual_delivery_date DATE,
  case_type VARCHAR(100),
  priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status VARCHAR(30) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','IN_PROGRESS','ON_HOLD','TRIAL','READY','DELIVERED','CANCELLED')),
  instructions TEXT,
  notes TEXT,
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CHECK (expected_delivery_date IS NULL OR expected_delivery_date >= received_date),
  CHECK ((status = 'DELIVERED') = (actual_delivery_date IS NOT NULL)),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_cases_status (status),
  INDEX idx_cases_patient (patient_id),
  INDEX idx_cases_doctor (doctor_id),
  INDEX idx_cases_received (received_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS case_items (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  case_id VARCHAR(36) NOT NULL,
  service_id VARCHAR(36) NOT NULL,
  particulars TEXT NOT NULL,
  tooth_number VARCHAR(160),
  units DECIMAL(12,2) NOT NULL CHECK (units > 0),
  unit_price DECIMAL(14,2) NOT NULL CHECK (unit_price >= 0),
  discount DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  line_total DECIMAL(14,2) NOT NULL CHECK (line_total >= 0),
  position INT NOT NULL DEFAULT 0,
  CHECK (line_total = round(units * unit_price, 2) - discount),
  FOREIGN KEY (case_id) REFERENCES cases(id),
  FOREIGN KEY (service_id) REFERENCES services(id),
  INDEX idx_citems (case_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS case_status_history (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  case_id VARCHAR(36) NOT NULL,
  old_status VARCHAR(30),
  new_status VARCHAR(30) NOT NULL,
  remarks TEXT,
  changed_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (case_id) REFERENCES cases(id),
  FOREIGN KEY (changed_by) REFERENCES users(id),
  INDEX idx_chist (case_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS case_attachments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  case_id VARCHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_key VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL,
  file_size INT NOT NULL,
  uploaded_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (case_id) REFERENCES cases(id),
  FOREIGN KEY (uploaded_by) REFERENCES users(id),
  INDEX idx_cattach (case_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  invoice_number VARCHAR(40) UNIQUE,
  invoice_type VARCHAR(20) NOT NULL CHECK (invoice_type IN ('CLINIC','LAB')),
  patient_id VARCHAR(36) NOT NULL,
  doctor_id VARCHAR(36),
  case_id VARCHAR(36),
  treatment_id VARCHAR(36),
  invoice_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ISSUED','PARTIAL','PAID','VOID')),
  notes TEXT,
  issued_at DATETIME(6),
  issued_by VARCHAR(36),
  voided_at DATETIME(6),
  voided_by VARCHAR(36),
  void_reason TEXT,
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CHECK (discount_amount <= subtotal),
  CHECK (total_amount = subtotal - discount_amount),
  CHECK (invoice_type <> 'LAB' OR doctor_id IS NOT NULL),
  CHECK (case_id IS NULL OR invoice_type = 'LAB'),
  CHECK (treatment_id IS NULL OR invoice_type = 'CLINIC'),
  CHECK ((invoice_number IS NOT NULL) = (issued_at IS NOT NULL)),
  CHECK (status IN ('DRAFT','VOID') OR issued_at IS NOT NULL),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (case_id) REFERENCES cases(id),
  FOREIGN KEY (treatment_id) REFERENCES treatments(id),
  FOREIGN KEY (issued_by) REFERENCES users(id),
  FOREIGN KEY (voided_by) REFERENCES users(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_invoices_patient (patient_id),
  INDEX idx_invoices_doctor (doctor_id),
  INDEX idx_invoices_date (invoice_date),
  INDEX idx_invoices_status (status),
  INDEX idx_invoices_case (case_id),
  INDEX idx_invoices_treatment (treatment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_items (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  invoice_id VARCHAR(36) NOT NULL,
  service_id VARCHAR(36),
  description TEXT NOT NULL,
  quantity DECIMAL(12,2) NOT NULL CHECK (quantity > 0),
  unit_price DECIMAL(14,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total DECIMAL(14,2) NOT NULL CHECK (line_total >= 0),
  position INT NOT NULL DEFAULT 0,
  tooth_number VARCHAR(160),
  CHECK (line_total = round(quantity * unit_price, 2) - discount_amount),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id),
  FOREIGN KEY (service_id) REFERENCES services(id),
  INDEX idx_iitems (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  payment_number VARCHAR(40) NOT NULL UNIQUE,
  payment_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  doctor_id VARCHAR(36),
  patient_id VARCHAR(36),
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100),
  received_from VARCHAR(150),
  notes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','PARTIALLY_REFUNDED','REFUNDED')),
  received_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CHECK ((doctor_id IS NULL) <> (patient_id IS NULL)),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (received_by) REFERENCES users(id),
  INDEX idx_payments_date (payment_date),
  INDEX idx_payments_doctor (doctor_id),
  INDEX idx_payments_patient (patient_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_allocations (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  payment_id VARCHAR(36) NOT NULL,
  invoice_id VARCHAR(36) NOT NULL,
  allocated_amount DECIMAL(14,2) NOT NULL CHECK (allocated_amount > 0),
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (payment_id) REFERENCES payments(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_alloc_payment (payment_id),
  INDEX idx_alloc_invoice (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS credit_notes (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  credit_note_number VARCHAR(40) NOT NULL UNIQUE,
  invoice_id VARCHAR(36) NOT NULL,
  credit_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (status = 'APPROVED'),
  approved_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  INDEX idx_credit_invoice (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refunds (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  refund_number VARCHAR(40) NOT NULL UNIQUE,
  payment_id VARCHAR(36) NOT NULL,
  refund_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  refund_method VARCHAR(30) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status = 'POSTED'),
  processed_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (payment_id) REFERENCES payments(id),
  FOREIGN KEY (processed_by) REFERENCES users(id),
  INDEX idx_refund_payment (payment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refund_allocations (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  refund_id VARCHAR(36) NOT NULL,
  allocation_id VARCHAR(36) NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  FOREIGN KEY (refund_id) REFERENCES refunds(id),
  FOREIGN KEY (allocation_id) REFERENCES payment_allocations(id),
  INDEX idx_refalloc_alloc (allocation_id),
  INDEX idx_refalloc_refund (refund_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ledger_entries (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  entry_no BIGINT NOT NULL AUTO_INCREMENT UNIQUE,
  ledger_type VARCHAR(20) NOT NULL CHECK (ledger_type IN ('DOCTOR','PATIENT')),
  doctor_id VARCHAR(36),
  patient_id VARCHAR(36),
  transaction_date DATE NOT NULL,
  transaction_type VARCHAR(30) NOT NULL CHECK (transaction_type IN ('INVOICE','INVOICE_VOID','PAYMENT','CREDIT_NOTE','REFUND')),
  reference_type VARCHAR(30) NOT NULL,
  reference_id VARCHAR(36) NOT NULL,
  debit DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  description TEXT,
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CHECK ((ledger_type = 'DOCTOR' AND doctor_id IS NOT NULL AND patient_id IS NULL) OR (ledger_type = 'PATIENT' AND patient_id IS NOT NULL AND doctor_id IS NULL)),
  CHECK ((debit > 0) <> (credit > 0)),
  UNIQUE (transaction_type, reference_id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  INDEX idx_ledger_doctor (doctor_id, transaction_date, entry_no),
  INDEX idx_ledger_patient (patient_id, transaction_date, entry_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS employees (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  employee_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  father_name VARCHAR(150),
  phone VARCHAR(25),
  address TEXT,
  designation VARCHAR(100),
  joining_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  employment_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (employment_status IN ('ACTIVE','ON_LEAVE','LEFT')),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_structures (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  employee_id VARCHAR(36) NOT NULL,
  basic_salary DECIMAL(14,2) NOT NULL CHECK (basic_salary >= 0),
  effective_from DATE NOT NULL,
  effective_to DATE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CHECK (effective_to >= effective_from),
  FOREIGN KEY (employee_id) REFERENCES employees(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payroll_periods (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  period_name VARCHAR(60) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED')),
  approved_by VARCHAR(36),
  approved_at DATETIME(6),
  created_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  pay_date DATE NOT NULL,
  CHECK (end_date >= start_date),
  CONSTRAINT payroll_pay_date CHECK (pay_date >= start_date),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_records (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  salary_number VARCHAR(40) UNIQUE,
  payroll_period_id VARCHAR(36) NOT NULL,
  employee_id VARCHAR(36) NOT NULL,
  basic_salary DECIMAL(14,2) NOT NULL CHECK (basic_salary >= 0),
  allowances DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  bonus DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (bonus >= 0),
  deductions DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  advance_deduction DECIMAL(14,2) NOT NULL DEFAULT 0 CHECK (advance_deduction >= 0),
  net_salary DECIMAL(14,2) NOT NULL CHECK (net_salary >= 0),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID','PARTIAL','PAID')),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE (payroll_period_id, employee_id),
  CHECK (net_salary = basic_salary + allowances + bonus - deductions - advance_deduction),
  FOREIGN KEY (payroll_period_id) REFERENCES payroll_periods(id),
  FOREIGN KEY (employee_id) REFERENCES employees(id),
  INDEX idx_salary_emp (employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_adjustments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  salary_record_id VARCHAR(36) NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount <> 0),
  reason TEXT NOT NULL,
  adjustment_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  approved_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (salary_record_id) REFERENCES salary_records(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  INDEX idx_saladj (salary_record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_advances (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  employee_id VARCHAR(36) NOT NULL,
  advance_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL DEFAULT 'CASH',
  reason TEXT,
  remaining_amount DECIMAL(14,2) NOT NULL CHECK (remaining_amount >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SETTLED')),
  approved_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  advance_number VARCHAR(40) NOT NULL UNIQUE,
  monthly_deduction DECIMAL(14,2) CHECK (monthly_deduction > 0),
  deduct_from DATE NOT NULL,
  CHECK (remaining_amount <= amount),
  CHECK ((status = 'SETTLED') = (remaining_amount = 0)),
  FOREIGN KEY (employee_id) REFERENCES employees(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  INDEX idx_adv_emp (employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_payments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  salary_record_id VARCHAR(36) NOT NULL,
  payment_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100),
  received_by VARCHAR(150),
  paid_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (salary_record_id) REFERENCES salary_records(id),
  FOREIGN KEY (paid_by) REFERENCES users(id),
  INDEX idx_salpay (salary_record_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expense_categories (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vendors (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  vendor_name VARCHAR(180) NOT NULL,
  phone VARCHAR(25),
  address TEXT,
  email VARCHAR(180),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expenses (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  expense_number VARCHAR(40) NOT NULL UNIQUE,
  expense_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  category_id VARCHAR(36) NOT NULL,
  vendor_id VARCHAR(36),
  department VARCHAR(20) NOT NULL DEFAULT 'SHARED' CHECK (department IN ('CLINIC','LAB','SHARED')),
  description TEXT NOT NULL,
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30) NOT NULL,
  reference_number VARCHAR(100),
  status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('DRAFT','PENDING','APPROVED','VOID')),
  created_by VARCHAR(36),
  approved_by VARCHAR(36),
  approved_at DATETIME(6) DEFAULT CURRENT_TIMESTAMP(6),
  voided_by VARCHAR(36),
  voided_at DATETIME(6),
  void_reason TEXT,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  CHECK (status <> 'APPROVED' OR approved_at IS NOT NULL),
  CHECK ((status = 'VOID') = (voided_at IS NOT NULL)),
  FOREIGN KEY (category_id) REFERENCES expense_categories(id),
  FOREIGN KEY (vendor_id) REFERENCES vendors(id),
  FOREIGN KEY (created_by) REFERENCES users(id),
  FOREIGN KEY (approved_by) REFERENCES users(id),
  FOREIGN KEY (voided_by) REFERENCES users(id),
  INDEX idx_expenses_date (expense_date),
  INDEX idx_expenses_category (category_id),
  INDEX idx_expenses_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS expense_attachments (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  expense_id VARCHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_key VARCHAR(255) NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL,
  file_size INT NOT NULL,
  uploaded_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  FOREIGN KEY (expense_id) REFERENCES expenses(id),
  FOREIGN KEY (uploaded_by) REFERENCES users(id),
  INDEX idx_eattach (expense_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salary_advance_recoveries (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  advance_id VARCHAR(36) NOT NULL,
  source VARCHAR(20) NOT NULL CHECK (source IN ('SALARY','CASH','EARLIER')),
  salary_record_id VARCHAR(36),
  recovery_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  amount DECIMAL(14,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(30),
  recorded_by VARCHAR(36),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CHECK ((source = 'SALARY') = (salary_record_id IS NOT NULL)),
  CHECK ((source = 'CASH') = (payment_method IS NOT NULL)),
  FOREIGN KEY (advance_id) REFERENCES salary_advances(id),
  FOREIGN KEY (salary_record_id) REFERENCES salary_records(id),
  FOREIGN KEY (recorded_by) REFERENCES users(id),
  INDEX idx_advrec_advance (advance_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_allocations AS
SELECT a.*, a.allocated_amount - COALESCE(r.back, 0) AS net_amount
FROM payment_allocations a LEFT JOIN (SELECT allocation_id, sum(amount) back FROM refund_allocations GROUP BY allocation_id) r ON r.allocation_id = a.id;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_invoice_balances AS
SELECT i.id AS invoice_id, CAST(COALESCE(p.paid, 0) AS DECIMAL(14,2)) AS paid_amount, CAST(COALESCE(c.credited, 0) AS DECIMAL(14,2)) AS credited_amount,
  CAST((CASE WHEN i.status IN ('DRAFT','VOID') THEN 0 ELSE i.total_amount - COALESCE(p.paid,0) - COALESCE(c.credited,0) END) AS DECIMAL(14,2)) AS balance
FROM invoices i
LEFT JOIN (SELECT invoice_id, sum(net_amount) paid FROM v_allocations GROUP BY 1) p ON p.invoice_id = i.id
LEFT JOIN (SELECT invoice_id, sum(amount) credited FROM credit_notes GROUP BY 1) c ON c.invoice_id = i.id;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_payment_balances AS
SELECT p.id AS payment_id, CAST(COALESCE(a.net,0) AS DECIMAL(14,2)) AS allocated_amount, CAST(COALESCE(r.refunded,0) AS DECIMAL(14,2)) AS refunded_amount,
  CAST((p.amount - COALESCE(a.net,0) - COALESCE(r.refunded,0)) AS DECIMAL(14,2)) AS unallocated_amount
FROM payments p
LEFT JOIN (SELECT payment_id, sum(net_amount) net FROM v_allocations GROUP BY 1) a ON a.payment_id = p.id
LEFT JOIN (SELECT payment_id, sum(amount) refunded FROM refunds GROUP BY 1) r ON r.payment_id = p.id;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_revenue AS
SELECT id AS invoice_id, invoice_type AS department, doctor_id, patient_id, invoice_date AS revenue_date, total_amount AS amount, 'INVOICE' AS kind
  FROM invoices WHERE issued_at IS NOT NULL
UNION ALL
SELECT i.id, i.invoice_type, i.doctor_id, i.patient_id, CAST(i.voided_at AS DATE), -(i.total_amount - COALESCE(c.credited, 0)), 'VOID'
  FROM invoices i LEFT JOIN (SELECT invoice_id, sum(amount) credited FROM credit_notes GROUP BY invoice_id) c ON c.invoice_id = i.id WHERE i.status = 'VOID' AND i.issued_at IS NOT NULL
UNION ALL
SELECT i.id, i.invoice_type, i.doctor_id, i.patient_id, c.credit_date, -c.amount, 'CREDIT_NOTE'
  FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_salary_balances AS
SELECT s.id AS salary_record_id, CAST(COALESCE(a.adj,0) AS DECIMAL(14,2)) AS adjustments,
  CAST((s.net_salary + COALESCE(a.adj,0)) AS DECIMAL(14,2)) AS payable, CAST(COALESCE(p.paid,0) AS DECIMAL(14,2)) AS paid_amount,
  CAST((s.net_salary + COALESCE(a.adj,0) - COALESCE(p.paid,0)) AS DECIMAL(14,2)) AS balance
FROM salary_records s
LEFT JOIN (SELECT salary_record_id, sum(amount) adj FROM salary_adjustments GROUP BY 1) a ON a.salary_record_id = s.id
LEFT JOIN (SELECT salary_record_id, sum(amount) paid FROM salary_payments GROUP BY 1) p ON p.salary_record_id = s.id;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_expense_postings AS
SELECT id AS expense_id, expense_date AS posting_date, category_id, department, payment_method, amount FROM expenses WHERE approved_at IS NOT NULL
UNION ALL
SELECT id, CAST(voided_at AS DATE), category_id, department, payment_method, -amount
  FROM expenses WHERE approved_at IS NOT NULL AND status = 'VOID';

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_payroll_cost AS
SELECT s.id AS salary_record_id, p.end_date AS cost_date, s.basic_salary + s.allowances + s.bonus - s.deductions AS amount
  FROM salary_records s JOIN payroll_periods p ON p.id = s.payroll_period_id
UNION ALL
SELECT salary_record_id, adjustment_date, amount FROM salary_adjustments;

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_cash_movements AS
SELECT payment_date AS movement_date, 'PAYMENT' AS kind, id AS reference_id, payment_method, amount AS cash_in, CAST(0 AS DECIMAL(14,2)) AS cash_out FROM payments
UNION ALL SELECT refund_date, 'REFUND', id, refund_method, 0, amount FROM refunds
UNION ALL SELECT posting_date, 'EXPENSE', expense_id, payment_method, 0, amount FROM v_expense_postings
UNION ALL SELECT payment_date, 'SALARY', id, payment_method, 0, amount FROM salary_payments
UNION ALL SELECT advance_date, 'SALARY_ADVANCE', id, payment_method, 0, amount FROM salary_advances
UNION ALL SELECT recovery_date, 'SALARY_ADVANCE', id, payment_method, amount, 0 FROM salary_advance_recoveries WHERE source = 'CASH';
