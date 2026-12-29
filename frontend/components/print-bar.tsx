'use client';
import { LucideIcon, Rows3 } from 'lucide-react';
import { fileUrl, qs, Row } from '@/lib/api';
import { Button, LinkButton } from './ui';
const MOST = 1000; // the server's limit for one printed list
/** How many records the filters show, and buttons that print exactly those. */
export function PrintBar({ filters, total, url, params = {}, one, many, all }: { filters: Row; total: number; url: string; params?: Row; one: string; many: string; /** also print each record in full */ all?: { text: string; icon: LucideIcon; params: Row; most: number } }) {
  const link = (text: string, Icon: LucideIcon, extra: Row, most: number) => { const body = <><Icon size={16} />{text}</>; return total && total <= most ? <LinkButton external href={fileUrl(`${url}${qs({ ...filters, ...params, ...extra })}`)}>{body}</LinkButton> : <Button variant="outline" disabled>{body}</Button>; };
  const limit = all && total > all.most ? all.most : total > MOST ? MOST : 0;
  return <><span><b className="num font-semibold">{total}</b> {total === 1 ? one : many} found{limit > 0 && <span className="text-muted">. Choose shorter dates to print {limit === MOST ? 'the list' : `the ${many} themselves`}, {limit} at a time.</span>}</span><div className="flex flex-wrap gap-2">{link('Print list', Rows3, all ? { format: 'list' } : {}, MOST)}{all && link(all.text, all.icon, all.params, all.most)}</div></>;
}
