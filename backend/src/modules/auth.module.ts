import { Body, Controller, Get, HttpCode, HttpException, Injectable, Module, Post, Req, Res, UnauthorizedException, UseGuards, BadRequestException } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { argon2id, argon2Verify } from 'hash-wasm';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import nodemailer from 'nodemailer';
import { Actor, AnyUser, COOKIE, Me, Public, sha256 } from '../common/auth';
import { config } from '../common/config';
import { audit } from '../common/records';
import { password, v, z } from '../common/validation';
import { Db, Q } from '../database/db';

// WebAssembly rather than a native library: that one needs a newer Linux than some web hosts have. The stored form is the same.
export const hashPassword = (p: string) => argon2id({ password: p, salt: randomBytes(16), memorySize: 19456, iterations: 2, parallelism: 1, hashLength: 32, outputType: 'encoded' });
const verify = (hash: string, password: string) => argon2Verify({ hash, password });
export const revokeSessions = (q: Q, userId: string, except?: string) =>
  q.many('DELETE FROM sessions WHERE user_id=$1 AND id IS DISTINCT FROM $2::uuid', [userId, except ?? null]);
const MAX_ATTEMPTS = 5, LOCK_MINUTES = 15;
const dummyHash = hashPassword(randomBytes(16).toString('hex'));

const login = z.object({ username: z.string().trim().min(1, 'Required').max(180), password: z.string().min(1, 'Required').max(200) });
const change = z.object({ current_password: z.string().min(1, 'Required').max(200), new_password: password });
const forgot = z.object({ email: z.email() });
const reset = z.object({ token: z.string().min(20).max(200), new_password: password });

@Injectable()
export class AuthService {
  constructor(private db: Db) {}

  async login(b: z.infer<typeof login>, req: Request) {
    const u = await this.db.one('SELECT * FROM users WHERE lower(username)=lower($1) OR lower(email)=lower($1) ORDER BY (lower(username)=lower($1)) DESC LIMIT 1', [b.username]);
    const locked = u?.locked_until && u.locked_until > new Date();
    // Always verify something, so response time does not reveal which usernames exist.
    const ok = await verify(u?.password_hash ?? (await dummyHash), b.password);
    if (!u || !u.is_active || locked || !ok) {
      if (u && !locked && !ok) {
        // The lock is worked out first: MySQL uses the new count for what follows it.
        await this.db.many(
          `UPDATE users SET locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN now() + make_interval(mins => $3::int) ELSE locked_until END,
             failed_login_count = CASE WHEN failed_login_count + 1 >= $2 THEN 0 ELSE failed_login_count + 1 END WHERE id=$1`, [u.id, MAX_ATTEMPTS, LOCK_MINUTES]);
        if (await this.db.one('SELECT id FROM users WHERE id=$1 AND locked_until > now()', [u.id])) await audit(this.db, null, 'ACCOUNT_LOCKED', 'auth', 'user', u.id);
      }
      throw new UnauthorizedException(`Incorrect username or password. After ${MAX_ATTEMPTS} failed attempts an account is locked for ${LOCK_MINUTES} minutes.`);
    }
    const token = randomBytes(32).toString('base64url');
    await this.db.tx(async (q) => {
      await q.many('UPDATE users SET failed_login_count=0, locked_until=NULL, last_login_at=now() WHERE id=$1', [u.id]);
      await q.many(
        `INSERT INTO sessions(user_id,token_hash,ip_address,user_agent,expires_at,absolute_expires_at)
         VALUES ($1,$2,$3,$4, now()+make_interval(mins=>$5::int), now()+make_interval(hours=>$6::int))`,
        [u.id, sha256(token), req.ip ?? null, String(req.headers['user-agent'] ?? '').slice(0, 300), config.sessionIdleMinutes, config.sessionMaxHours]);
      await audit(q, { id: u.id, ip: req.ip } as Actor, 'LOGIN', 'auth', 'user', u.id);
    });
    return { token, user: u };
  }

  async change(me: Actor, b: z.infer<typeof change>) {
    const u = (await this.db.one('SELECT password_hash FROM users WHERE id=$1', [me.id]))!;
    if (!(await verify(u.password_hash, b.current_password))) throw new BadRequestException('Your current password is incorrect');
    if (b.current_password === b.new_password) throw new BadRequestException('Choose a different password');
    const password_hash = await hashPassword(b.new_password);
    await this.db.tx(async (q) => {
      await q.update('users', me.id, { password_hash, must_change_password: false });
      await revokeSessions(q, me.id, me.session_id);
      await audit(q, me, 'CHANGE_PASSWORD', 'auth', 'user', me.id);
    });
  }

  async forgot(email: string) {
    if (!config.smtpUrl) throw new HttpException('Email is not set up. Ask an administrator to reset your password.', 422);
    const u = await this.db.one('SELECT id, email, full_name FROM users WHERE lower(email)=lower($1) AND is_active', [email]);
    if (!u) return;
    const token = randomBytes(32).toString('base64url');
    await this.db.many("INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval '30 minutes')", [u.id, sha256(token)]);
    const link = `${config.appOrigin.split(',')[0]}/reset-password#token=${token}`;
    // Not awaited: waiting would reveal through timing that the address exists.
    nodemailer.createTransport(config.smtpUrl).sendMail({
      from: config.mailFrom, to: u.email, subject: 'Reset your AL SHIFA password',
      text: `Hello ${u.full_name},\n\nUse this link within 30 minutes to choose a new password:\n${link}\n\nIf you did not ask for this, ignore this email.`,
    }).catch((e) => console.error('Password reset email failed:', e.message));
  }

  async reset(b: z.infer<typeof reset>) {
    const password_hash = await hashPassword(b.new_password);
    await this.db.tx(async (q) => {
      const t = await q.one('SELECT user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE', [sha256(b.token)]);
      if (!t) throw new BadRequestException('This reset link is invalid or has expired');
      await q.update('users', t.user_id, { password_hash, must_change_password: false, failed_login_count: 0, locked_until: null });
      await q.many('UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [t.user_id]);
      await revokeSessions(q, t.user_id);
      await audit(q, null, 'RESET_PASSWORD', 'auth', 'user', t.user_id);
    });
  }
}

const cookie = { httpOnly: true, secure: config.cookieSecure, sameSite: 'strict' as const, path: '/' };
const publicUser = (a: Actor) => ({ id: a.id, name: a.full_name, username: a.username, email: a.email, role: a.roles[0] ?? null, roles: a.roles, permissions: a.permissions, must_change_password: a.must_change_password });

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private db: Db) {}

  @Public() @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: 20, ttl: 60_000 } }) @HttpCode(200) @Post('login')
  async login(@Body(v(login)) b: any, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token, user } = await this.auth.login(b, req);
    res.cookie(COOKIE, token, { ...cookie, maxAge: config.sessionMaxHours * 3600_000 });
    return { user: { id: user.id, name: user.full_name, must_change_password: user.must_change_password } };
  }
  @AnyUser() @HttpCode(200) @Post('logout')
  async logout(@Me() me: Actor, @Res({ passthrough: true }) res: Response) {
    await this.db.many('DELETE FROM sessions WHERE id=$1', [me.session_id]);
    res.clearCookie(COOKIE, cookie);
  }
  /** Sessions also extend themselves while in use; this lets a client extend one explicitly. */
  @AnyUser() @HttpCode(200) @Post('refresh')
  async refresh(@Me() me: Actor) {
    await this.db.many('UPDATE sessions SET expires_at=least(absolute_expires_at, now()+make_interval(mins=>$2::int)) WHERE id=$1', [me.session_id, config.sessionIdleMinutes]);
    return this.db.one('SELECT expires_at FROM sessions WHERE id=$1', [me.session_id]);
  }
  @AnyUser() @Get('me') me(@Me() me: Actor) { return { user: publicUser(me) }; }
  @AnyUser() @HttpCode(200) @Post('change-password') change(@Me() me: Actor, @Body(v(change)) b: any) { return this.auth.change(me, b); }
  @Public() @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: 5, ttl: 60_000 } }) @HttpCode(200) @Post('forgot-password')
  forgot(@Body(v(forgot)) b: any) { return this.auth.forgot(b.email); }
  @Public() @UseGuards(ThrottlerGuard) @Throttle({ default: { limit: 10, ttl: 60_000 } }) @HttpCode(200) @Post('reset-password')
  reset(@Body(v(reset)) b: any) { return this.auth.reset(b); }
}

@Module({ controllers: [AuthController], providers: [AuthService] })
export class AuthModule {}
