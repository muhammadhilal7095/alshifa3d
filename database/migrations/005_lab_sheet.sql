-- Monthly doctor sheet: laboratory letterhead, and the teeth kept on each billed item
ALTER TABLE business_settings
  ADD COLUMN lab_name VARCHAR(180) NOT NULL DEFAULT 'AL SHIFA 3D DIGITAL DENTAL LAB',
  ADD COLUMN lab_address TEXT DEFAULT 'Mohallah Naik Abad Neher Kinara New Adda Mardan Tel:0937-872516';
ALTER TABLE case_items ALTER COLUMN tooth_number TYPE VARCHAR(160); -- room for all 32 teeth
ALTER TABLE invoice_items ADD COLUMN tooth_number VARCHAR(160);
