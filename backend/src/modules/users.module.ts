import { Body, Controller, ForbiddenException, Get, Module, Param, Patch, Post, Put, Query, UnprocessableEntityException } from '@nestjs/common';
import { Actor, Can, Me } from '../common/auth';
import { list, Query as Qs } from '../common/list';
import { audit, find } from '../common/records';
import { email, name, password, phone, text, uuid, v, z } from '../common/validation';
import { Db, Q, Row } from '../database/db';
import { hashPassword, revokeSessions } from './auth.module';

const base = {
  full_name: name(), username: z.string().trim().regex(/^[\w.-]{3,80}$/, '3-80 letters, digits, dots, dashes or underscores'),
  email, phone, role_ids: z.array(uuid).min(1, 'Choose at least one role').transform((a) => [...new Set(a)]),
};
const create = z.object({ ...base, password });
const update = z.object({ ...base, password }).partial();
const status = z.object({ is_active: z.boolean() });
const role = z.object({ name: name(80), description: text() });
const perms = z.object({ permissions: z.array(z.string()).transform((a) => [...new Set(a)]) });
const COLS = `u.id,u.full_name,u.username,u.email,u.phone,u.is_active,u.must_change_password,u.last_login_at,u.created_at`;
async function withRoles(q: Q, users: Row[]) {
  const all = users.length ? await q.many('SELECT ur.user_id, r.id, r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id = ANY($1) ORDER BY r.name', [users.map((u) => u.id)]) : [];
  return users.map((u) => ({ ...u, roles: all.filter((r) => r.user_id === u.id).map(({ id, name }) => ({ id, name })) }));
}
const shown = async (q: Q, id: string) => (await withRoles(q, await q.many(`SELECT ${COLS} FROM users u WHERE u.id=$1`, [id])))[0];

/** Nobody can hand out, or take over, more access than they hold. */
async function assertWithinReach(q: Q, me: Actor, roleIds: string[]) {
  if (me.is_super || !roleIds.length) return;
  const over = await q.one(
    `SELECT r.name FROM roles r WHERE r.id = ANY($1) AND (r.is_system OR EXISTS (
       SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=r.id AND NOT p.code = ANY($2)))`, [roleIds, me.permissions]);
  if (over) throw new ForbiddenException(`The ${over.name} role has more access than you do`);
}
const roleIdsOf = async (q: Q, id: string) => (await q.many('SELECT role_id FROM user_roles WHERE user_id=$1', [id])).map((r) => r.role_id);
async function assertSuperRemains(q: Q) {
  const n = await q.one('SELECT count(DISTINCT u.id) n FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.is_active AND r.is_system');
  if (!n!.n) throw new UnprocessableEntityException('At least one active Super Admin is required');
}

@Controller('users')
class UsersController {
  constructor(private db: Db) {}
  @Can('users.manage') @Get()
  async all(@Query() query: Qs) {
    const page = await list(this.db, query, { select: COLS, from: 'users u', search: ['u.full_name', 'u.username', 'u.email'], sort: { full_name: 'u.full_name' }, defaultSort: 'u.full_name' });
    page.items = await withRoles(this.db, page.items);
    return page;
  }
  @Can('users.manage') @Post()
  async create(@Me() me: Actor, @Body(v(create)) { role_ids, password, ...b }: any) {
    const password_hash = await hashPassword(password);
    return this.db.tx(async (q) => {
      await assertWithinReach(q, me, role_ids);
      const u = await q.insert('users', { ...b, password_hash, must_change_password: true });
      for (const role_id of role_ids) await q.insert('user_roles', { user_id: u.id, role_id });
      await audit(q, me, 'CREATE', 'users', 'user', u.id, null, { ...b, role_ids });
      return shown(q, u.id);
    });
  }
  @Can('users.manage') @Patch(':id')
  async update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) { role_ids, password, ...b }: any) {
    const extra = password ? { password_hash: await hashPassword(password), must_change_password: id !== me.id, failed_login_count: 0, locked_until: null } : {};
    return this.db.tx(async (q) => {
      const old = await find(q, 'users', id, 'User', true);
      const oldRoles = await roleIdsOf(q, id);
      await assertWithinReach(q, me, oldRoles);
      await q.update('users', id, { ...b, ...extra });
      if (role_ids) {
        await assertWithinReach(q, me, role_ids);
        await q.many('DELETE FROM user_roles WHERE user_id=$1', [id]);
        for (const role_id of role_ids) await q.insert('user_roles', { user_id: id, role_id });
        await assertSuperRemains(q);
      }
      if (password) await revokeSessions(q, id, me.session_id);
      await audit(q, me, role_ids ? 'PERMISSION_CHANGE' : 'UPDATE', 'users', 'user', id, { ...old, role_ids: oldRoles }, { ...b, role_ids, password_reset: !!password });
      return shown(q, id);
    });
  }
  @Can('users.manage') @Patch(':id/status')
  status(@Me() me: Actor, @Param('id') id: string, @Body(v(status)) b: any) {
    return this.db.tx(async (q) => {
      if (id === me.id) throw new UnprocessableEntityException('You cannot change your own status');
      const old = await find(q, 'users', id, 'User', true);
      await assertWithinReach(q, me, await roleIdsOf(q, id));
      await q.update('users', id, b);
      if (!b.is_active) await revokeSessions(q, id);
      await assertSuperRemains(q);
      await audit(q, me, 'STATUS', 'users', 'user', id, { is_active: old.is_active }, b);
      return shown(q, id);
    });
  }
}

@Controller('roles')
class RolesController {
  constructor(private db: Db) {}
  @Can('roles.manage', 'users.manage') @Get()
  async all() {
    const [roles, held] = await Promise.all([
      this.db.many('SELECT r.*, (SELECT count(*) FROM user_roles ur WHERE ur.role_id=r.id) users FROM roles r ORDER BY r.is_system DESC, r.name'),
      this.db.many('SELECT r.id, p.code FROM roles r JOIN permissions p ON r.is_system OR EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id=r.id AND rp.permission_id=p.id) ORDER BY p.code'),
    ]);
    return roles.map((r) => ({ ...r, permissions: held.filter((h) => h.id === r.id).map((h) => h.code) }));
  }
  @Can('roles.manage') @Get('permissions') permissions() { return this.db.many('SELECT code,module,description FROM permissions ORDER BY module, code'); }
  @Can('roles.manage') @Post()
  create(@Me() me: Actor, @Body(v(role)) b: any) {
    return this.db.tx(async (q) => { const r = await q.insert('roles', b); await audit(q, me, 'CREATE', 'roles', 'role', r.id, null, b); return r; });
  }
  @Can('roles.manage') @Patch(':id')
  update(@Me() me: Actor, @Param('id') id: string, @Body(v(role.partial())) b: any) {
    return this.db.tx(async (q) => {
      const old = await find(q, 'roles', id, 'Role', true);
      if (old.is_system) throw new UnprocessableEntityException('The Super Admin role cannot be changed');
      await audit(q, me, 'UPDATE', 'roles', 'role', id, old, b);
      return q.update('roles', id, b);
    });
  }
  @Can('roles.manage') @Put(':id/permissions')
  assign(@Me() me: Actor, @Param('id') id: string, @Body(v(perms)) b: { permissions: string[] }) {
    return this.db.tx(async (q) => {
      const r = await find(q, 'roles', id, 'Role', true);
      if (r.is_system) throw new UnprocessableEntityException('The Super Admin role always has every permission');
      const old = (await q.many('SELECT p.code FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id WHERE rp.role_id=$1', [id])).map((x) => x.code);
      const changed = [...b.permissions.filter((p) => !old.includes(p)), ...old.filter((p) => !b.permissions.includes(p))];
      if (!me.is_super && changed.some((p) => !me.permissions.includes(p))) throw new ForbiddenException('You can only grant or remove permissions you hold');
      const found = await q.many('SELECT id FROM permissions WHERE code = ANY($1)', [b.permissions]);
      if (found.length !== b.permissions.length) throw new UnprocessableEntityException('Unknown permission');
      await q.many('DELETE FROM role_permissions WHERE role_id=$1', [id]);
      for (const p of found) await q.insert('role_permissions', { role_id: id, permission_id: p.id });
      await audit(q, me, 'PERMISSION_CHANGE', 'roles', 'role', id, { permissions: old }, b);
      return b;
    });
  }
}
@Module({ controllers: [UsersController, RolesController] })
export class UsersModule {}
