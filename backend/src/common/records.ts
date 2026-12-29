import { BadRequestException, ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Q, Row } from '../database/db';
import { Actor, sha256 } from './auth';

const HIDDEN = ['password_hash', 'token_hash'];
const clean = (o?: Row | null) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => !HIDDEN.includes(k))) : null);

/** Written inside the same transaction as the change it describes. */
export async function audit(q: Q, me: Actor | null, action: string, module: string, type: string, id: string | null, oldValues?: Row | null, newValues?: Row | null) {
  await q.insert('activity_logs', {
    user_id: me?.id ?? null, action, module, record_type: type, record_id: id,
    old_values: clean(oldValues), new_values: clean(newValues), ip_address: me?.ip ?? null,
  });
}

export type DocType = 'PATIENT' | 'DOCTOR' | 'CASE' | 'INVOICE' | 'PAYMENT' | 'APPOINTMENT' | 'EXPENSE' | 'SALARY' | 'EMPLOYEE' | 'CREDIT_NOTE' | 'REFUND' | 'ADVANCE';
/** Row-locked, so numbers are unique and have no gaps when a transaction rolls back. */
export async function nextNumber(q: Q, type: DocType): Promise<string> {
  const s = await q.one('SELECT prefix, financial_year, next_number AS n FROM document_sequences WHERE document_type=$1 FOR UPDATE', [type]);
  if (!s) throw new Error(`No document sequence for ${type}. Run the seed.`);
  await q.many('UPDATE document_sequences SET next_number = next_number + 1 WHERE document_type=$1', [type]);
  if (type === 'EMPLOYEE') return `${[s.prefix, s.financial_year && `${s.financial_year}-`].filter(Boolean).join('')}${String(s.n).padStart(4, '0')}`; // AS0001
  return [s.prefix, s.financial_year, String(s.n).padStart(5, '0')].filter(Boolean).join('-');
}

export async function find(q: Q, table: string, id: string, label: string, lock = false): Promise<Row> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new BadRequestException('Invalid value in request');
  const r = await q.one(`SELECT * FROM ${table} WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!r) throw new NotFoundException(`${label} not found`);
  return r;
}
/**
 * Deletes a record for good, with its own parts. Refuses when anything else depends on it: needs lists [table, column, why not].
 * The activity log keeps what was deleted. Returns the files that belonged to it, to remove once the change is committed.
 */
export async function remove(q: Q, me: Actor, table: string, id: string, o: { label: string; module: string; type: string; needs: [table: string, where: string, why: string][]; parts: [table: string, where: string][]; files?: [table: string, where: string] }): Promise<string[]> {
  const old = await find(q, table, id, o.label, true);
  for (const [t, where, why] of o.needs) if (await q.one(`SELECT 1 FROM ${t} WHERE ${where} LIMIT 1`, [id])) throw new UnprocessableEntityException(why);
  const take = async (t: string, where: string) => { const rows = await q.many(`SELECT * FROM ${t} WHERE ${where} FOR UPDATE`, [id]); if (rows.length) await q.many(`DELETE FROM ${t} WHERE ${where}`, [id]); return rows; };
  const kept: Row = {}, files = o.files ? await take(...o.files) : [];
  for (const [t, where] of o.parts) kept[t] = await take(t, where);
  await q.many(`DELETE FROM ${table} WHERE id=$1`, [id]);
  await audit(q, me, 'DELETE', o.module, o.type, id, { ...old, ...kept, files: files.map((f) => f.file_name) });
  return files.map((f) => f.storage_key);
}
export async function findActive(q: Q, table: 'doctors' | 'patients', id: string): Promise<Row> {
  const label = table === 'doctors' ? 'Doctor' : 'Patient';
  const r = await find(q, table, id, label);
  if (r.status !== 'ACTIVE') throw new UnprocessableEntityException(`${label} ${r.full_name} is inactive`);
  return r;
}

export async function checkMethod(q: Q, method: string) {
  const s = await q.one('SELECT payment_methods FROM business_settings WHERE id=1');
  if (!s?.payment_methods.includes(method)) throw new UnprocessableEntityException(`Payment method ${method} is not enabled in settings`);
}

/**
 * Makes a money-moving request safe to retry. The first call runs; a repeat with the same key and body
 * returns the original record. The lock makes a simultaneous double-click wait for the first.
 */
export async function idempotent(q: Q, scope: string, key: string | undefined, me: Actor, body: unknown, run: () => Promise<string>): Promise<{ id: string; replayed: boolean }> {
  if (!key || key.length > 100) throw new BadRequestException('An Idempotency-Key header (max 100 characters) is required');
  await q.lock(`${scope}:${key}`);
  const hash = sha256(JSON.stringify([me.id, body]));
  const seen = await q.one('SELECT * FROM idempotency_keys WHERE scope=$1 AND key=$2', [scope, key]);
  if (seen) {
    if (seen.request_hash !== hash) throw new ConflictException('This Idempotency-Key was already used for a different request');
    return { id: seen.record_id, replayed: true };
  }
  const id = await run();
  await q.insert('idempotency_keys', { scope, key, request_hash: hash, record_id: id });
  return { id, replayed: false };
}

export async function notify(q: Q, permission: string, n: { title: string; message: string; type: string; link?: string }, except?: string) {
  await q.many(
    `INSERT INTO notifications(user_id,title,message,notification_type,link)
     SELECT DISTINCT u.id, $2, $3, $4, $5 FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id=r.id LEFT JOIN permissions p ON p.id=rp.permission_id
     WHERE u.is_active AND (r.is_system OR p.code=$1) AND u.id IS DISTINCT FROM $6::uuid`,
    [permission, n.title, n.message, n.type, n.link ?? null, except ?? null],
  );
}
