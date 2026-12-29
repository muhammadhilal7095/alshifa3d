-- Appointments, treatments, laboratory cases
CREATE TABLE appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_number VARCHAR(30) NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID REFERENCES doctors(id),
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  appointment_type VARCHAR(50) NOT NULL DEFAULT 'Consultation',
  reason TEXT,
  status VARCHAR(25) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED','CONFIRMED','CHECKED_IN','IN_PROGRESS','COMPLETED','CANCELLED','NO_SHOW')),
  overlap_override BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  -- Backstop: even two simultaneous requests cannot double-book a dentist.
  CONSTRAINT appointment_no_overlap EXCLUDE USING gist (
    doctor_id WITH =, tsrange(appointment_date + start_time, appointment_date + end_time) WITH &&
  ) WHERE (doctor_id IS NOT NULL AND NOT overlap_override AND status NOT IN ('CANCELLED','NO_SHOW'))
);
CREATE INDEX idx_appt_date ON appointments(appointment_date, start_time);
CREATE INDEX idx_appt_patient ON appointments(patient_id);

CREATE TABLE treatments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  appointment_id UUID REFERENCES appointments(id),
  treatment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  treatment_name VARCHAR(180) NOT NULL,
  tooth_number VARCHAR(60),
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED')),
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_treat_patient ON treatments(patient_id);
CREATE INDEX idx_treat_doctor ON treatments(doctor_id);
CREATE INDEX idx_treat_date ON treatments(treatment_date);

CREATE TABLE treatment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  treatment_id UUID NOT NULL REFERENCES treatments(id),
  service_id UUID NOT NULL REFERENCES services(id),
  quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  CHECK (line_total = round(quantity * unit_price, 2) - discount)
);
CREATE INDEX idx_titems ON treatment_items(treatment_id);

CREATE TABLE treatment_notes ( -- append-only clinical notes
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  treatment_id UUID NOT NULL REFERENCES treatments(id),
  note TEXT NOT NULL,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tnotes ON treatment_notes(treatment_id);

CREATE TABLE cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number VARCHAR(30) NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_delivery_date DATE,
  actual_delivery_date DATE,
  case_type VARCHAR(100),
  priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status VARCHAR(30) NOT NULL DEFAULT 'NEW'
    CHECK (status IN ('NEW','IN_PROGRESS','ON_HOLD','TRIAL','READY','DELIVERED','CANCELLED')),
  instructions TEXT, notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expected_delivery_date IS NULL OR expected_delivery_date >= received_date),
  CHECK ((status = 'DELIVERED') = (actual_delivery_date IS NOT NULL))
);
CREATE INDEX idx_cases_status ON cases(status);
CREATE INDEX idx_cases_patient ON cases(patient_id);
CREATE INDEX idx_cases_doctor ON cases(doctor_id);
CREATE INDEX idx_cases_received ON cases(received_date);

CREATE TABLE case_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id),
  service_id UUID NOT NULL REFERENCES services(id),
  particulars TEXT NOT NULL,
  tooth_number VARCHAR(60),
  units NUMERIC(12,2) NOT NULL CHECK (units > 0),
  unit_price NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  discount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  line_total NUMERIC(14,2) NOT NULL CHECK (line_total >= 0),
  CHECK (line_total = round(units * unit_price, 2) - discount)
);
CREATE INDEX idx_citems ON case_items(case_id);

CREATE TABLE case_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id),
  old_status VARCHAR(30), new_status VARCHAR(30) NOT NULL,
  remarks TEXT,
  changed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_chist ON case_status_history(case_id);

CREATE TABLE case_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id UUID NOT NULL REFERENCES cases(id),
  file_name VARCHAR(255) NOT NULL, storage_key TEXT NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL, file_size INT NOT NULL,
  uploaded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_cattach ON case_attachments(case_id);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['appointments','treatments','cases'] LOOP
    EXECUTE format('CREATE TRIGGER trg_updated BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t);
  END LOOP;
END $$;
