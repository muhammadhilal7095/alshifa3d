# Roles and permissions

These are the starting roles. Change them in **Settings > Roles**; changes apply immediately. Super Admin always has everything. Nobody can grant access they do not hold.

Generated from `backend/src/common/permissions.ts`.

| Permission | Manager | Accountant | Receptionist | Laboratory Staff | Dentist | HR / Payroll | Viewer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| See the dashboard (`dashboard.view`) | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| View doctors (`doctors.view`) | Yes | Yes | Yes | Yes | Yes |  | Yes |
| Add and edit doctors (`doctors.manage`) | Yes |  |  |  |  |  |  |
| View patients and their history (`patients.view`) | Yes | Yes | Yes | Yes | Yes |  | Yes |
| Register patients (`patients.create`) | Yes |  | Yes | Yes |  |  |  |
| Edit patients (`patients.update`) | Yes |  | Yes |  | Yes |  |  |
| View appointments (`appointments.view`) | Yes | Yes | Yes |  | Yes |  | Yes |
| Book, edit and cancel appointments (`appointments.manage`) | Yes |  | Yes |  | Yes |  |  |
| Double-book a dentist when needed (`appointments.override`) | Yes |  |  |  |  |  |  |
| View treatment records (`treatments.view`) | Yes | Yes | Yes |  | Yes |  | Yes |
| Record and edit treatments (`treatments.manage`) | Yes |  |  |  | Yes |  |  |
| View laboratory cases (`cases.view`) | Yes | Yes | Yes | Yes | Yes |  | Yes |
| Create cases and move them through production (`cases.manage`) | Yes |  |  | Yes |  |  |  |
| View the service catalogue (`services.view`) | Yes | Yes | Yes | Yes | Yes |  | Yes |
| Change services and default prices (`services.manage`) | Yes |  |  |  |  |  |  |
| View invoices (`invoices.view`) | Yes | Yes | Yes |  |  |  |  |
| Create and edit draft invoices (`invoices.create`) | Yes | Yes | Yes |  |  |  |  |
| Issue invoices (`invoices.approve`) | Yes | Yes | Yes |  |  |  |  |
| Void invoices (`invoices.void`) | Yes |  |  |  |  |  |  |
| Approve credit notes (`invoices.credit`) | Yes | Yes |  |  |  |  |  |
| View payments (`payments.view`) | Yes | Yes | Yes |  |  |  |  |
| Receive and allocate payments (`payments.record`) | Yes | Yes | Yes |  |  |  |  |
| Refund payments (`payments.refund`) | Yes | Yes |  |  |  |  |  |
| View doctor and patient ledgers (`ledgers.view`) | Yes | Yes |  |  |  |  |  |
| View employees and payroll (`salary.view`) | Yes | Yes |  |  |  | Yes |  |
| Manage employees, monthly salaries, advances and salary payments (`salary.manage`) | Yes |  |  |  |  | Yes |  |
| Adjust a paid salary and delete an advance (`salary.approve`) | Yes |  |  |  |  |  |  |
| View expenses (`expenses.view`) | Yes | Yes |  |  |  |  |  |
| Record expenses, vendors and categories (`expenses.manage`) | Yes | Yes |  |  |  |  |  |
| Void expenses (`expenses.approve`) | Yes | Yes |  |  |  |  |  |
| Case, treatment and appointment reports (`reports.operational`) | Yes | Yes |  |  |  |  |  |
| Financial reports and dashboard figures (`reports.financial`) | Yes | Yes |  |  |  |  |  |
| Change business and document settings (`settings.manage`) |  |  |  |  |  |  |  |
| Manage users (`users.manage`) |  |  |  |  |  |  |  |
| Manage roles and permissions (`roles.manage`) |  |  |  |  |  |  |  |
| View the audit log (`audit.view`) | Yes |  |  |  |  |  |  |
