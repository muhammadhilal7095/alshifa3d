/**
 * What was paid on one invoice or taken from one payment, looked up for just that row. The views (v_invoice_balances, v_payment_balances)
 * say the same, but add up every invoice there is before giving one, which becomes slow after some years.
 */
const sum = (what: string, from: string) => `COALESCE((SELECT sum(${what}) FROM ${from}),0)`;
export const paidOn = (i = 'i') => `(${sum('pa.allocated_amount', `payment_allocations pa WHERE pa.invoice_id=${i}.id`)}-${sum('ra.amount', `payment_allocations pa JOIN refund_allocations ra ON ra.allocation_id=pa.id WHERE pa.invoice_id=${i}.id`)})::numeric(14,2)`;
export const creditedOn = (i = 'i') => `${sum('cn.amount', `credit_notes cn WHERE cn.invoice_id=${i}.id`)}::numeric(14,2)`;
/** Counted from the payments, whatever the status says. The status is set from this. */
export const balanceOf = (i = 'i') => `(CASE WHEN ${i}.status IN ('DRAFT','VOID') THEN 0 ELSE ${i}.total_amount-${paidOn(i)}-${creditedOn(i)} END)::numeric(14,2)`;
/** The status follows the balance in the same transaction (refreshStatus), so exactly these invoices are owed. */
export const isOpen = (i = 'i') => `${i}.status IN ('ISSUED','PARTIAL')`;
/** The balance of an open invoice. Only a part-paid one needs its payments looked up. */
export const openBalance = (i = 'i') => `(CASE WHEN ${i}.status='ISSUED' THEN ${i}.total_amount ELSE ${i}.total_amount-${paidOn(i)}-${creditedOn(i)} END)::numeric(14,2)`;

export const allocatedOf = (p = 'p') => `(${sum('pa.allocated_amount', `payment_allocations pa WHERE pa.payment_id=${p}.id`)}-${sum('ra.amount', `payment_allocations pa JOIN refund_allocations ra ON ra.allocation_id=pa.id WHERE pa.payment_id=${p}.id`)})::numeric(14,2)`;
export const refundedOf = (p = 'p') => `${sum('rf.amount', `refunds rf WHERE rf.payment_id=${p}.id`)}::numeric(14,2)`;
export const unallocatedOf = (p = 'p') => `(${p}.amount-${allocatedOf(p)}-${refundedOf(p)})::numeric(14,2)`;
