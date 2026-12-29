-- Employee IDs look like AS0001. IDs already given keep their number: EMP-00001 becomes AS0001.
UPDATE employees SET employee_code = 'AS' || lpad(ltrim(substr(employee_code, 5), '0'), greatest(4, length(ltrim(substr(employee_code, 5), '0'))), '0') WHERE employee_code ~ '^EMP-\d+$';
UPDATE document_sequences SET prefix = 'AS' WHERE document_type = 'EMPLOYEE' AND prefix = 'EMP';
