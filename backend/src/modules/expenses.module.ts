import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Module, Param, Patch, Post, Query, UnprocessableEntityException, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Actor, Can, Me } from '../common/auth';
import { attach, sendFile, UPLOAD } from '../common/files';
import { list, printable, Query as Qs, today, usedFilters } from '../common/list';
import { cents, money, pkr, words } from '../common/money';
import { pdf } from '../common/pdf';
import { audit, checkMethod, find, nextNumber } from '../common/records';
import { email, method, name, optDate, optUuid, phone, positive, text, uuid, v, z } from '../common/validation';
import { Db, Q } from '../database/db';

const fields = { expense_date: optDate.transform((d) => d ?? undefined), category_id: uuid, vendor_id: optUuid, department: z.enum(['CLINIC', 'LAB', 'SHARED']).optional(), description: name(2000), amount: positive, payment_method: method, reference_number: text(100) };
const create = z.object(fields), update = z.object(fields).partial();
const category = z.object({ name: name(100), description: text(), is_active: z.boolean().optional() });
const vendor = z.object({ vendor_name: name(180), phone, address: text(), email });
const SELECT = 'x.*, c.name category_name, ve.vendor_name, u.full_name created_by_name, a.full_name approved_by_name, (SELECT count(*) FROM expense_attachments ea WHERE ea.expense_id=x.id) attachment_count';
const FROM = 'expenses x JOIN expense_categories c ON c.id=x.category_id LEFT JOIN vendors ve ON ve.id=x.vendor_id LEFT JOIN users u ON u.id=x.created_by LEFT JOIN users a ON a.id=x.approved_by';

const checkMonth = (m: string) => { if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m)) throw new BadRequestException('month must be YYYY-MM'); };

@Controller()
class ExpensesController {
  constructor(private db: Db) {}
  private async check(q: Q, b: any, old?: any) {
    if (b.expense_date && b.expense_date > today()) throw new UnprocessableEntityException('The expense date is in the future');
    if (b.payment_method) await checkMethod(q, b.payment_method);
    if (b.category_id && b.category_id !== old?.category_id && !(await find(q, 'expense_categories', b.category_id, 'Category')).is_active) throw new UnprocessableEntityException('That category is inactive');
  }

  /** Void (deleted) expenses are listed only when ?status= asks for them. */
  @Can('expenses.view') @Get('expenses')
  all(@Query() query: Qs, max?: number) {
    return list(this.db, query, { select: SELECT, from: FROM, where: query.status ? [] : ["x.status<>'VOID'"], lean: 'expenses x', search: ['x.expense_number', 'x.description', ['x.category_id', 'expense_categories', ['name']], ['x.vendor_id', 'vendors', ['vendor_name']]], filters: { status: 'x.status', category_id: 'x.category_id', department: 'x.department', vendor_id: 'x.vendor_id', payment_method: 'x.payment_method' }, date: 'x.expense_date', sort: { expense_date: 'x.expense_date', amount: 'x.amount' }, defaultSort: 'x.expense_date DESC, x.created_at DESC' }, max);
  }
  /** Prints the expenses the list filters show. */
  @Can('expenses.view') @Get('expenses/print')
  async printMany(@Me() me: Actor, @Query() query: Qs) {
    const items = await printable(query, 'expenses', (q, max) => this.all(q, max)), live = items.filter((x) => x.status !== 'VOID');
    return pdf(this.db, me, {
      type: 'EXPENSE_LIST', title: 'Expense List', left: [['From', query.from || 'First expense'], ['To', query.to || today()]],
      right: [...usedFilters(query, [['category_id', 'Category', items[0].category_name], ['department', 'Department', query.department === 'LAB' ? 'Laboratory' : words(query.department ?? '')], ['vendor_id', 'Vendor', items[0].vendor_name], ['payment_method', 'Paid by', words(query.payment_method ?? '')], ['status', 'Status', query.status === 'VOID' ? 'Deleted' : 'Recorded']]), ['Printed', today()]],
      columns: [{ label: 'Number', key: 'expense_number', width: 0.13 }, { label: 'Date', key: 'expense_date', width: 0.13 }, { label: 'Particulars', key: 'p', width: 0.27 }, { label: 'Category', key: 'category_name', width: 0.2 }, { label: 'Paid by', key: 'm', width: 0.12 }, { label: 'Amount', key: 'a', width: 0.15, align: 'right' }],
      rows: items.map((x) => ({ ...x, p: [x.description, x.vendor_name].filter(Boolean).join('\n'), m: words(x.payment_method), a: x.status === 'VOID' ? 'Deleted' : pkr(x.amount) })),
      totals: [['Expenses', String(live.length)], ['Total spent', pkr(money(live.reduce((n, x) => n + cents(x.amount), 0n))), true]], notes: live.length < items.length ? 'Deleted expenses are listed but not counted in the total.' : null, signatures: ['@authorized'],
    });
  }
  /** One line per day of the month, newest first. Void expenses are left out. */
  @Can('expenses.view') @Get('expenses/daily')
  daily(@Query('month') month = today().slice(0, 7)) {
    checkMonth(month);
    return this.db.many(`SELECT expense_date date, count(*)::int count, sum(amount) total
      FROM expenses WHERE status<>'VOID' AND expense_date >= $1::date AND expense_date < $1::date + interval '1 month' GROUP BY 1 ORDER BY 1 DESC`, [`${month}-01`]);
  }
  @Can('expenses.view') @Get('expenses/by-category')
  byCategory(@Query('month') month = today().slice(0, 7)) {
    checkMonth(month);
    return this.db.many(`SELECT c.id, c.name, sum(x.amount) total FROM expenses x JOIN expense_categories c ON c.id=x.category_id
      WHERE x.status<>'VOID' AND x.expense_date >= $1::date AND x.expense_date < $1::date + interval '1 month' GROUP BY c.id, c.name ORDER BY 3 DESC, 2`, [`${month}-01`]);
  }
  @Can('expenses.view') @Get('expenses/attachments/:fileId') async file(@Param('fileId') id: string) { return sendFile(await find(this.db, 'expense_attachments', id, 'File')); }
  @Can('expenses.view') @Get('expenses/:id')
  async one(@Param('id') id: string) {
    await find(this.db, 'expenses', id, 'Expense');
    return { ...(await this.db.one(`SELECT ${SELECT} FROM ${FROM} WHERE x.id=$1`, [id])), attachments: await this.db.many('SELECT id,file_name,mime_type,file_size,created_at FROM expense_attachments WHERE expense_id=$1 ORDER BY created_at', [id]) };
  }
  @Can('expenses.manage') @Post('expenses')
  async create(@Me() me: Actor, @Body(v(create)) b: any) {
    const id = await this.db.tx(async (q) => {
      await this.check(q, b);
      const x = await q.insert('expenses', { ...b, status: 'APPROVED', approved_by: me.id, approved_at: new Date(), created_by: me.id, expense_number: await nextNumber(q, 'EXPENSE') });
      await audit(q, me, 'CREATE', 'expenses', 'expense', x.id, null, x);
      return x.id;
    });
    return this.one(id);
  }
  @Can('expenses.manage') @Patch('expenses/:id')
  async update(@Me() me: Actor, @Param('id') id: string, @Body(v(update)) b: any) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'expenses', id, 'Expense', true);
      if (old.status === 'VOID') throw new ConflictException('Void expenses cannot be edited');
      await this.check(q, b, old);
      await q.update('expenses', id, b);
      await audit(q, me, 'UPDATE', 'expenses', 'expense', id, old, b);
    });
    return this.one(id);
  }
  @Can('expenses.approve') @HttpCode(200) @Post('expenses/:id/void')
  async void(@Me() me: Actor, @Param('id') id: string, @Body(v(z.object({ reason: name(500) }))) { reason }: any) {
    await this.db.tx(async (q) => {
      const old = await find(q, 'expenses', id, 'Expense', true);
      if (old.status === 'VOID') throw new ConflictException('This expense is already deleted');
      await q.update('expenses', id, { status: 'VOID', voided_by: me.id, voided_at: new Date(), void_reason: reason });
      await audit(q, me, 'VOID', 'expenses', 'expense', id, { status: old.status }, { status: 'VOID', reason });
    });
    return this.one(id);
  }
  @Can('expenses.manage') @Post('expenses/:id/attachments') @UseInterceptors(FileInterceptor('file', UPLOAD))
  async upload(@Me() me: Actor, @Param('id') id: string, @UploadedFile() f: Express.Multer.File) {
    await find(this.db, 'expenses', id, 'Expense');
    const row = await attach(this.db, 'expense_attachments', { expense_id: id }, f, me);
    await audit(this.db, me, 'UPLOAD', 'expenses', 'expense', id, null, { file_name: row.file_name });
    return row;
  }

  @Can('expenses.view') @Get('expense-categories') categories() { return this.db.many('SELECT * FROM expense_categories ORDER BY name'); }
  @Can('expenses.manage') @Post('expense-categories') addCategory(@Me() me: Actor, @Body(v(category)) b: any) { return this.save(me, 'expense_categories', 'expense_category', b); }
  @Can('expenses.manage') @Patch('expense-categories/:id') editCategory(@Me() me: Actor, @Param('id') id: string, @Body(v(category.partial())) b: any) { return this.save(me, 'expense_categories', 'expense_category', b, id); }
  @Can('expenses.view') @Get('vendors') vendors(@Query() query: Qs) { return list(this.db, query, { select: '*', from: 'vendors', search: ['vendor_name', 'phone'], sort: {}, defaultSort: 'vendor_name' }); }
  @Can('expenses.manage') @Post('vendors') addVendor(@Me() me: Actor, @Body(v(vendor)) b: any) { return this.save(me, 'vendors', 'vendor', b); }
  @Can('expenses.manage') @Patch('vendors/:id') editVendor(@Me() me: Actor, @Param('id') id: string, @Body(v(vendor.partial())) b: any) { return this.save(me, 'vendors', 'vendor', b, id); }
  private save(me: Actor, table: string, type: string, b: any, id?: string) {
    return this.db.tx(async (q) => {
      const old = id ? await find(q, table, id, 'Record', true) : null;
      const row = (id ? await q.update(table, id, b) : await q.insert(table, b))!;
      await audit(q, me, id ? 'UPDATE' : 'CREATE', 'expenses', type, row.id, old, b);
      return row;
    });
  }
}
@Module({ controllers: [ExpensesController] })
export class ExpensesModule {}
