# Database and accounting rules

The schema is in `database/migrations`. Never edit a migration that has run in production; add a new numbered file.

## Who owes what

- **Laboratory invoices are owed by the doctor.** They go on the doctor's ledger.
- **Clinic invoices are owed by the patient.** They go on the patient's ledger.
- A payment can settle several invoices, all belonging to the person who paid. Anything left over is an advance, and can be applied later.

## What each action does

| Action | Invoice | Ledger |
| --- | --- | --- |
| Save a draft | No number, owes nothing | Nothing |
| Issue | Gets its number and is locked | Charge |
| Receive a payment | Balance falls; status becomes Partial or Paid | Credit for the full payment |
| Apply an advance | Balance falls | Nothing: it was credited on receipt |
| Refund | Advance money goes first, then the newest allocations, whose invoices are owed again | Charge |
| Credit note | Balance falls; cannot exceed what is owed | Credit |
| Void | Allowed once payments are refunded | Reverses what was still owed |

Balances are never stored. Every screen and report reads the same views: `v_invoice_balances`, `v_payment_balances`, `v_revenue`, `v_expense_postings`, `v_payroll_cost`, `v_cash_movements`.

Voids, credit notes and expense reversals count on the day they happen, so finished months do not change.

## Monthly doctor sheet

The sheet is calculated from the doctor's ledger each time, not stored, so its total always equals the doctor's balance. A case appears once its invoice is issued. `invoice_items.tooth_number` holds the teeth (two-digit numbers, 11 to 48, or a description such as "full upper"). The letterhead comes from `business_settings.lab_name` and `lab_address`.

## Profit and loss

Billed revenue, less expenses, less salaries. A salary counts once its month is prepared, on the last day of its period, not on its salary date. Salary advances are cash out but not a cost.

## Salaries and advances

`payroll_periods.pay_date` is the day a month's salaries are due. A new month takes the same day as the month before it. The month opens by itself just after midnight, when the server starts, or when the page is opened, with every working employee. A new employee joins the current month at once, and a new basic salary updates the salaries not paid yet. An advance is cut from salaries by its plan (`monthly_deduction`, `deduct_from`) when the salary is first paid. `salary_advance_recoveries` keeps every cut and every amount handed back, and cannot be changed. Money handed back is cash in; a cut from a salary moves no cash.

## Enforced by the database as well as the API

- Ledger entries, allocations, refunds, credit notes and audit logs cannot be changed or deleted.
- Issued invoices, posted payments and paid salaries cannot be edited.
- Salaries need no approval: each can be changed until its first payment, which gives it a number and locks it. The newest payment can be undone for one day; undoing the only payment opens the salary again and returns its advance cut.
- Expenses need no approval: they count when saved and can be corrected until voided. The activity log keeps the old values.
- An invoice cannot be over-collected, nor a payment over-allocated.
- A dentist cannot be double-booked unless an authorized person overrides it.
