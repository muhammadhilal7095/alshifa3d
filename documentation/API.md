# API

Base path `/api/v1`. The routes follow the blueprint; the controllers in `backend/src/modules` are the full list.

- **Sign-in:** `POST /auth/login` sets an HTTP-only cookie. There are no tokens to store.
- **Money** is returned as text with two decimals (`"15000.00"`) to avoid rounding. Send a number or text.
- **Lists** accept `page`, `limit` (up to 100), `search`, `sortBy`, `sortOrder`, and usually `from`, `to` and `status`. Page details are in `meta.pagination`.
- **Totals you send are ignored.** The server calculates them.

## Idempotency-Key

These require an `Idempotency-Key` header, any unique text up to 100 characters. Repeating a request with the same key returns the first result instead of recording the money twice.

`POST /payments`, `POST /payments/:id/refund`, `POST /payroll/:id/payments`, `POST /payroll/periods/:id/pay-all`, `POST /salary-advances`, `POST /salary-advances/:id/return`

## Confirming a warning

These return 409 and name a field. Send the request again with that field set to `true` to go ahead.

| Field | Meaning |
| --- | --- |
| `allow_duplicate` | A patient with this name and phone exists |
| `override_conflict` | The dentist is already booked (needs `appointments.override`) |
| `allow_additional` | This case or treatment already has an invoice |

## Added to the blueprint

| Route | Purpose |
| --- | --- |
| `POST /invoices/:id/credit-notes` | Credit an invoice |
| `GET /invoices/print?format=list` | The invoices matching the list filters (`status`, `invoice_type`, `doctor_id`, `patient_id`, `from`, `to`, `search`) as one PDF table, at most 1,000. `format=invoices` puts every matching invoice in one PDF, at most 100. `view=outstanding` for unpaid ones |
| `GET /payments/print` | Printed payment list for the same filters as the list, up to 1000 |
| `POST /cases` | Besides `patient_id` and `items[].service_id`, accepts `new_patient` `{full_name, phone}` (needs `patients.create`) and `items[].new_service` with `unit_price`, which joins the price list (needs `services.manage`). Everything is saved together or not at all |
| `POST /cases` with neither `service_id` nor `new_service` on an item | The work is left empty: the item needs a `unit_price` and is written as "Laboratory work" |
| `POST /cases` with `account: { received, payment_method }` | Saves the order, issues its invoice and records the money received, together and once (needs an `Idempotency-Key`, `invoices.create`, `invoices.approve`, and `payments.record` for money). Extra money settles the doctor's older invoices, then is held as an advance |
| `GET /cases/:id/print` | One order on paper, laid out like the order form with its teeth chart (needs `cases.view`) |
| `POST /patients` | Accepts `payment` `{amount, payment_method}` to take money while registering (needs `payments.record` and an `Idempotency-Key`). It is held as the patient's advance; the patient and the payment are saved together |
| `GET /cases/print` | Printed case list for the same filters as the list, up to 1000 |
| `GET /expenses/print` | Printed expense list for the same filters as the list, up to 1000 |
| `DELETE /cases/:id`, `/treatments/:id`, `/patients/:id`, `/doctors/:id` | Deletes for good, only while nothing depends on the record (422 says what does). The activity log keeps the old values |
| `POST /invoices/:id/void`, `/expenses/:id/void` | What Delete does on screen. The record is kept, leaves the totals, and is listed only with `?status=VOID` |
| `GET /expenses/daily?month=YYYY-MM` | Expense totals for each day of a month |
| `GET /expenses/by-category?month=YYYY-MM` | Expense totals for each category in a month |
| `GET /lab-sheet/blank` | The empty monthly sheet, for writing by hand |
| `GET /doctors/:id/lab-sheet?month=YYYY-MM` | The laboratory's monthly doctor sheet; add `/pdf` before the `?` to print it (needs `ledgers.view`) |
| `GET /payroll/month?month=YYYY-MM` | One calendar month: its payroll, or what preparing it would use (dates, number of employees) |
| `POST /payroll/months` | Opens an earlier month by hand and fills in every salary; the current month opens by itself (`month`, optional `pay_date`) |
| `PATCH /payroll/periods/:id` | Move the salary date (`pay_date`) |
| `DELETE /payroll/periods/:id` | Delete a month in which nobody is paid yet |
| `POST /payroll/periods/:id/pay-all` | Pay everything still unpaid in a month |
| `GET /payroll/periods/:id/print`, `/slips` | The salary sheet; every slip in one PDF |
| `PATCH /payroll/:recordId` | Edit a salary that is not paid yet |
| `POST /payroll/:recordId/adjustments` | Change a salary after it is paid |
| `POST /payroll/:recordId/undo` | Take back the newest salary payment, within a day |
| `POST /payroll/:recordId/settle` | Close a salary with nothing left to pay |
| `POST /employees/:id/salary` | Revise a basic salary |
| `POST /salary-advances` | Also takes `monthly_deduction` (empty: all from one salary) and `deduct_from` (first month to cut) |
| `GET /salary-advances/:id`, `/summary`, `/print`, `/:id/print` | One advance with how it was paid back; totals; printed list; receipt |
| `PATCH /salary-advances/:id` | Change how the rest is paid back |
| `POST /salary-advances/:id/return` | The employee hands money back |
| `DELETE /salary-advances/:id` | Delete a mistaken advance, only while nothing is paid back (needs `salary.approve`) |
| `/vendors`, `/doctors/:id/clinics`, `/documents/...` | Vendors, extra clinics, uploaded files |

Salaries need no approval, so the blueprint's `/payroll/:id/approve` is gone. In `/payroll/:id/payments` and `/slip`, `:id` is one employee's salary record.

`GET /reports/export?report=revenue&format=xlsx|csv|pdf` exports any report with its own filters.

`report=full` is the whole business on one document (summary, profit and loss, doctors, patients, orders, payments, expenses, salaries) and is printed only as `format=pdf`. It is called a daily, monthly or yearly report when `from` and `to` are one day, a whole month or a whole year. Periods longer than 62 days are added up by month. Salaries of single employees are in it only for people with `salary.view`.

`report=doctor-ledger&format=pdf` prints all doctors on one list; with `doctor_id` it prints that doctor's account, and with `each=true` one account for every doctor in one file.

## Backups (Super Admin only)

| Request | What it does |
| --- | --- |
| `GET /backups` | The daily backups, the last download and how many files were uploaded |
| `GET /backups/now` | Everything as it is now, as `.sql.gz` for an empty MySQL database |
| `GET /backups/:date` | The backup of one day |
| `GET /backups/files` | Uploaded pictures and PDFs in one zip |
