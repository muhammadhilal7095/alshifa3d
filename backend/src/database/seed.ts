import { randomBytes } from 'node:crypto';
import { PERMISSIONS, ROLES } from '../common/permissions';
import { hashPassword } from '../modules/auth.module';
import { createPool, Q } from './db';

const SEQUENCES: Record<string, string> = { PATIENT: 'PAT', DOCTOR: 'DR', CASE: 'LAB', INVOICE: 'INV', PAYMENT: 'REC', APPOINTMENT: 'APT', EXPENSE: 'EXP', SALARY: 'SAL', EMPLOYEE: 'AS', CREDIT_NOTE: 'CN', REFUND: 'REF', ADVANCE: 'ADV' };
const CATEGORIES = ['Laboratory materials', 'Clinic supplies', 'Rent', 'Utilities', 'Equipment & maintenance', 'Transport', 'Marketing', 'Office & miscellaneous'];

/** Safe to run again: adds what is missing and never overwrites edited roles, settings or numbering. */
export async function seed(adminPassword = process.env.ADMIN_PASSWORD) {
  const pool = createPool();
  const c = await pool.connect();
  const q = new Q(c);
  try {
    await c.query('BEGIN');
    for (const [code, description] of Object.entries(PERMISSIONS))
      await q.many('INSERT INTO permissions(code,module,description) VALUES ($1,$2,$3) ON CONFLICT (code) DO UPDATE SET description=EXCLUDED.description', [code, code.split('.')[0], description]);
    for (const [name, r] of Object.entries(ROLES)) {
      const role = await q.one('INSERT INTO roles(name,description,is_system) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING RETURNING id', [name, r.description, name === 'Super Admin']);
      if (role) await q.many('INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code=ANY($2)', [role.id, r.permissions]);
    }
    for (const [t, p] of Object.entries(SEQUENCES)) await q.many('INSERT INTO document_sequences(document_type,prefix) VALUES ($1,$2) ON CONFLICT DO NOTHING', [t, p]);
    await q.many("INSERT INTO business_settings(id,business_name,invoice_footer) VALUES (1,'AL SHIFA','Thank you for choosing AL SHIFA.') ON CONFLICT DO NOTHING");
    for (const n of CATEGORIES) await q.many('INSERT INTO expense_categories(name) VALUES ($1) ON CONFLICT DO NOTHING', [n]);

    let created: string | null = null;
    if (!(await q.one('SELECT 1 FROM users LIMIT 1'))) {
      created = adminPassword || randomBytes(9).toString('base64url');
      const u = await q.insert('users', { full_name: 'Administrator', username: 'admin', password_hash: await hashPassword(created), must_change_password: true });
      await q.many("INSERT INTO user_roles SELECT $1,id FROM roles WHERE name='Super Admin'", [u.id]);
    }
    await c.query('COMMIT');
    return created;
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); await pool.end(); }
}

if (require.main === module) {
  seed().then((p) => console.log(p ? `Admin account created.\n  username: admin\n  password: ${p}\nYou will be asked to change it at first sign-in.` : 'Seed complete. Existing users were left alone.'))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
