import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { Db } from '../database/db';
import { config } from './config';

export interface Actor {
  id: string; full_name: string; username: string; email: string | null;
  must_change_password: boolean; roles: string[]; permissions: string[]; is_super: boolean;
  session_id: string; ip: string;
}
export const COOKIE = 'alshifa_session';
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export const Public = () => SetMetadata('public', true);
/** Works before a forced password change; needs only a valid session. */
export const AnyUser = () => SetMetadata('anyUser', true);
/** Caller needs at least one of the listed permissions. */
export const Can = (...codes: string[]) => SetMetadata('permissions', codes);
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): Actor => ctx.switchToHttp().getRequest().actor);

/** Global guard. Endpoints are closed unless marked @Public, @AnyUser or @Can. Permissions are read per request, so changes apply at once. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private db: Db) {}
  async canActivate(ctx: ExecutionContext) {
    const meta = <T>(k: string) => this.reflector.getAllAndOverride<T>(k, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { actor?: Actor }>();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && !config.appOrigin.split(',').includes(origin)) throw new ForbiddenException('Request origin not allowed');
    }
    if (meta<boolean>('public')) return true;

    const token = req.cookies?.[COOKIE];
    if (typeof token !== 'string' || !token) throw new UnauthorizedException('Please sign in');
    const u = await this.db.one(
      `SELECT u.id, u.full_name, u.username, u.email, u.must_change_password, s.id session_id,
         s.expires_at < now() + make_interval(mins => $2::int / 2) AS stale
       FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=$1 AND s.expires_at > now() AND s.absolute_expires_at > now() AND u.is_active`,
      [sha256(token), config.sessionIdleMinutes],
    );
    if (!u) throw new UnauthorizedException('Your session has expired. Please sign in again.');
    if (u.stale) await this.db.many('UPDATE sessions SET expires_at = least(absolute_expires_at, now() + make_interval(mins => $2::int)) WHERE id=$1', [u.session_id, config.sessionIdleMinutes]);
    const [roles, permissions] = await Promise.all([
      this.db.many('SELECT r.name, r.is_system FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 ORDER BY r.is_system DESC, r.name', [u.id]),
      this.db.many(`SELECT p.code FROM permissions p WHERE EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id LEFT JOIN role_permissions rp ON rp.role_id=r.id
        WHERE ur.user_id=$1 AND (r.is_system OR rp.permission_id=p.id))`, [u.id]),
    ]);
    Object.assign(u, { roles: roles.map((r) => r.name), is_super: roles.some((r) => r.is_system), permissions: permissions.map((p) => p.code) });
    req.actor = { ...(u as any), ip: req.ip ?? '' };
    if (meta<boolean>('anyUser')) return true;
    if (u.must_change_password) throw new ForbiddenException('Change your password before continuing');
    const need = meta<string[]>('permissions');
    if (!need?.length || !need.some((p) => u.permissions.includes(p))) throw new ForbiddenException('You do not have permission to do this');
    return true;
  }
}
