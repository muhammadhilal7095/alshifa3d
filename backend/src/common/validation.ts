import { BadRequestException, PipeTransform } from '@nestjs/common';
import { z } from 'zod';

export class ZodPipe implements PipeTransform {
  constructor(private schema: z.ZodType) {}
  transform(value: unknown) {
    const r = this.schema.safeParse(value ?? {});
    if (r.success) return r.data;
    throw new BadRequestException({
      message: 'Validation failed',
      errors: r.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
}
export const v = (schema: z.ZodType) => new ZodPipe(schema);

const blankToNull = (x: unknown) => (typeof x === 'string' && x.trim() === '' ? null : x);
/** Optional text; an empty form field clears the value. */
export const text = (max = 2000) => z.preprocess(blankToNull, z.string().trim().max(max).nullish());
export const name = (max = 150) => z.string().trim().min(1, 'Required').max(max);
export const uuid = z.uuid('Invalid id');
export const optUuid = z.preprocess(blankToNull, uuid.nullish());
export const date = z.iso.date('Use a valid YYYY-MM-DD date');
export const optDate = z.preprocess(blankToNull, date.nullish());
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:00)?$/, 'Use HH:MM');
export const phone = z.preprocess(blankToNull, z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, 'Invalid phone number').nullish());
export const email = z.preprocess(blankToNull, z.email('Invalid email').max(180).nullish());

const decimal = z.union([z.number(), z.string()])
  .transform((x) => String(x).trim())
  .refine((s) => /^\d{1,12}(\.\d{1,2})?$/.test(s), 'Enter an amount with at most 2 decimals');
export const amount = decimal; // zero or more
export const positive = decimal.refine((s) => Number(s) > 0, 'Must be greater than zero');
export const optAmount = z.preprocess((x) => (x === '' || x === null ? undefined : x), amount.optional());
export const quantity = z.union([z.number(), z.string()]).transform((x) => String(x).trim())
  .refine((s) => /^\d{1,6}(\.\d{1,2})?$/.test(s) && Number(s) > 0, 'Must be greater than zero');
export const method = z.string().trim().min(1, 'Required').max(30);
export const password = z.string().min(10, 'Use at least 10 characters').max(200);
export { z };
