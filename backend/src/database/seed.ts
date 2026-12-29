import { randomBytes } from 'node:crypto';
import { PERMISSIONS, ROLES } from '../common/permissions';
import { hashPassword } from '../modules/auth.module';
import { Db } from './db';
import { ensureGuards } from './migrate';

const SEQUENCES: Record<string, string> = { PATIENT: 'PAT', DOCTOR: 'DR', CASE: 'LAB', INVOICE: 'INV', PAYMENT: 'REC', APPOINTMENT: 'APT', EXPENSE: 'EXP', SALARY: 'SAL', EMPLOYEE: 'AS', CREDIT_NOTE: 'CN', REFUND: 'REF', ADVANCE: 'ADV' };
const CATEGORIES = ['Laboratory materials', 'Clinic supplies', 'Rent', 'Utilities', 'Equipment & maintenance', 'Transport', 'Marketing', 'Office & miscellaneous'];

/** Safe to run again: adds what is missing and never overwrites edited roles, settings or numbering. */
export async function seed(adminPassword = process.env.ADMIN_PASSWORD) {
  const db = new Db();
  try {
    const password = await db.tx(async (q) => {
      await q.lock('seed');
      const have = async (sql: string) => new Set((await q.many(sql)).map((r) => r.k));
      const codes = await have('SELECT code k FROM permissions'), roles = await have('SELECT name k FROM roles'), types = await have('SELECT document_type k FROM document_sequences'), categories = await have('SELECT name k FROM expense_categories');
      for (const [code, description] of Object.entries(PERMISSIONS)) {
        if (codes.has(code)) await q.many('UPDATE permissions SET description=$2 WHERE code=$1', [code, description]);
        else await q.insert('permissions', { code, module: code.split('.')[0], description });
      }
      for (const [name, r] of Object.entries(ROLES)) {
        if (roles.has(name)) continue;
        const role = await q.insert('roles', { name, description: r.description, is_system: name === 'Super Admin' });
        await q.many('INSERT INTO role_permissions(role_id,permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.id=$1 AND p.code = ANY($2)', [role.id, r.permissions]);
      }
      for (const [document_type, prefix] of Object.entries(SEQUENCES)) if (!types.has(document_type)) await q.insert('document_sequences', { document_type, prefix });
      if (!(await q.one('SELECT id FROM business_settings WHERE id=1'))) await q.insert('business_settings', { id: 1, business_name: 'AL SHIFA', invoice_footer: 'Thank you for choosing AL SHIFA.' });
      for (const name of CATEGORIES) if (!categories.has(name)) await q.insert('expense_categories', { name });

      if (await q.one('SELECT id FROM users LIMIT 1')) return null;
      const created = adminPassword || randomBytes(9).toString('base64url');
      const u = await q.insert('users', { full_name: 'Administrator', username: 'admin', password_hash: await hashPassword(created), must_change_password: true });
      const top = await q.one("SELECT id FROM roles WHERE name='Super Admin'");
      await q.insert('user_roles', { user_id: u.id, role_id: top!.id });
      return created;
    });
    await ensureGuards();
    return password;
  } finally { await db.onApplicationShutdown(); }
}

if (require.main === module) {
  seed().then((p) => console.log(p ? `Admin account created.\n  username: admin\n  password: ${p}\nYou will be asked to change it at first sign-in.` : 'Seed complete. Existing users were left alone.'))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
