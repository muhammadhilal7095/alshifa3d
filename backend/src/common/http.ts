import {
  ArgumentsHost, CallHandler, Catch, ExceptionFilter, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor, StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { map } from 'rxjs';

export class Paged<T> {
  constructor(public items: T[], public pagination: { page: number; limit: number; total: number; pages: number }) {}
}

@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(
      map((data) => {
        if (data instanceof StreamableFile) return data;
        const meta: Record<string, unknown> = { timestamp: new Date().toISOString() };
        if (data instanceof Paged) {
          meta.pagination = data.pagination;
          data = data.items;
        }
        return { success: true, message: 'Operation completed successfully', data: data ?? null, meta };
      }),
    );
  }
}

const CONSTRAINTS: Record<string, string> = {
  appointment_no_overlap: 'This dentist already has an appointment at that time',
  payroll_no_overlap: 'A payroll period already covers these dates',
  users_username_key: 'That username is already taken',
  users_email_key: 'That email is already in use',
  one_active_link: 'This doctor is already linked to the patient',
};

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private log = new Logger('Error');
  catch(e: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500;
    let message = 'Something went wrong. Please try again.';
    let errors: unknown;
    if (e instanceof HttpException) {
      status = e.getStatus();
      const body = e.getResponse() as any;
      message = typeof body === 'string' ? body : Array.isArray(body.message) ? body.message.join(', ') : body.message;
      errors = body.errors;
    } else if (typeof e?.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code) && 'severity' in e) {
      const known = CONSTRAINTS[e.constraint];
      if (e.code === '23505') [status, message] = [409, known ?? 'A record with the same unique value already exists'];
      else if (e.code === '23P01') [status, message] = [409, known ?? 'This overlaps an existing record'];
      else if (e.code === '23001') [status, message] = [409, e.message];
      else if (e.code === '23503') [status, message] = [422, 'A linked record does not exist'];
      else if (e.code === '23514') [status, message] = [422, e.constraint ? 'The values break a business rule' : e.message];
      else if (['22P02', '22007', '22008', '22003'].includes(e.code)) [status, message] = [400, 'Invalid value in request'];
      else if (['40001', '40P01'].includes(e.code)) [status, message] = [409, 'Another user changed this at the same time. Please retry.'];
    } else if (e?.type === 'entity.parse.failed') [status, message] = [400, 'Invalid JSON'];
    if (status >= 500) this.log.error(e?.stack ?? e);
    if (res.headersSent) return res.end();
    res.status(status).json({ success: false, message, ...(errors ? { errors } : {}) });
  }
}
