-- Users, permissions, settings, people, services
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(150) NOT NULL,
  username VARCHAR(80) NOT NULL,
  email VARCHAR(180),
  password_hash TEXT NOT NULL,
  phone VARCHAR(25),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  failed_login_count INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_key ON users (lower(username));
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  token_hash CHAR(64) NOT NULL UNIQUE,
  ip_address VARCHAR(64),
  user_agent TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE, -- Super Admin: always holds every permission
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) NOT NULL UNIQUE,
  module VARCHAR(40) NOT NULL,
  description TEXT
);
CREATE TABLE user_roles (
  user_id UUID NOT NULL REFERENCES users(id),
  role_id UUID NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, role_id)
);
CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id),
  permission_id UUID NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  action VARCHAR(60) NOT NULL,
  module VARCHAR(40) NOT NULL,
  record_type VARCHAR(40),
  record_id UUID,
  old_values JSONB,
  new_values JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_activity_created ON activity_logs(created_at DESC);
CREATE INDEX idx_activity_record ON activity_logs(record_type, record_id);

CREATE TABLE business_settings (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name VARCHAR(180) NOT NULL,
  logo_key TEXT,
  address TEXT, phone VARCHAR(40), whatsapp VARCHAR(40), email VARCHAR(180), website VARCHAR(180),
  currency CHAR(3) NOT NULL DEFAULT 'PKR',
  timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Karachi',
  payment_methods TEXT[] NOT NULL DEFAULT '{CASH,BANK_TRANSFER,CARD,EASYPAISA,JAZZCASH,CHEQUE}',
  invoice_footer TEXT, signature_label VARCHAR(80) NOT NULL DEFAULT 'Authorized signature',
  receipt_layout VARCHAR(10) NOT NULL DEFAULT 'A4' CHECK (receipt_layout IN ('A4','THERMAL')),
  clinic_open TIME NOT NULL DEFAULT '09:00', clinic_close TIME NOT NULL DEFAULT '21:00',
  slot_minutes INT NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 5 AND 240),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (clinic_close > clinic_open)
);

CREATE TABLE document_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type VARCHAR(30) NOT NULL UNIQUE,
  prefix VARCHAR(15) NOT NULL,
  next_number BIGINT NOT NULL DEFAULT 1 CHECK (next_number > 0),
  financial_year VARCHAR(9), -- optional label printed inside the number
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_keys (
  scope VARCHAR(40) NOT NULL,
  key VARCHAR(100) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  record_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key)
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  title VARCHAR(150) NOT NULL,
  message TEXT NOT NULL,
  notification_type VARCHAR(40) NOT NULL,
  link TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user ON notifications(user_id, is_read, created_at DESC);

CREATE TABLE doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  clinic_name VARCHAR(180), phone VARCHAR(25), whatsapp VARCHAR(25), email VARCHAR(180),
  address TEXT, city VARCHAR(100),
  affiliation_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_doctors_name ON doctors(lower(full_name));

CREATE TABLE doctor_clinics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  clinic_name VARCHAR(180) NOT NULL, address TEXT, phone VARCHAR(25),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX one_primary_clinic ON doctor_clinics(doctor_id) WHERE is_primary;

CREATE TABLE patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  father_name VARCHAR(150),
  gender VARCHAR(20) CHECK (gender IN ('MALE','FEMALE','OTHER')),
  date_of_birth DATE,
  phone VARCHAR(25), address TEXT, medical_notes TEXT,
  registration_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_patients_name ON patients(lower(full_name));
CREATE INDEX idx_patients_phone ON patients(phone);

CREATE TABLE patient_doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  end_date DATE CHECK (end_date >= start_date),
  notes TEXT
);
CREATE UNIQUE INDEX one_active_link ON patient_doctors(patient_id, doctor_id) WHERE end_date IS NULL;
CREATE UNIQUE INDEX one_primary_doctor ON patient_doctors(patient_id) WHERE is_primary AND end_date IS NULL;
CREATE INDEX idx_patient_doctors_doctor ON patient_doctors(doctor_id);

CREATE TABLE services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_code VARCHAR(40) NOT NULL UNIQUE,
  service_name VARCHAR(180) NOT NULL,
  category VARCHAR(40),
  department VARCHAR(20) NOT NULL CHECK (department IN ('CLINIC','LAB','BOTH')),
  default_unit_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (default_unit_price >= 0),
  unit_name VARCHAR(30) NOT NULL DEFAULT 'unit',
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE file_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type VARCHAR(30) NOT NULL CHECK (entity_type IN ('PATIENT','DOCTOR','TREATMENT')),
  entity_id UUID NOT NULL,
  file_name VARCHAR(255) NOT NULL, storage_key TEXT NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL, file_size INT NOT NULL,
  uploaded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_files_entity ON file_attachments(entity_type, entity_id);

CREATE TABLE document_history ( -- every PDF generated
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type VARCHAR(30) NOT NULL,
  record_id UUID,
  document_number VARCHAR(60),
  layout VARCHAR(10) NOT NULL DEFAULT 'A4',
  generated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dochist_record ON document_history(record_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['users','business_settings','document_sequences','doctors','patients','services'] LOOP
    EXECUTE format('CREATE TRIGGER trg_updated BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t);
  END LOOP;
END $$;
