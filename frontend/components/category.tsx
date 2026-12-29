import { Briefcase, Building2, Car, Coffee, FlaskConical, LucideIcon, Megaphone, Stethoscope, Tag, Users, Wrench, Zap } from 'lucide-react';
const KINDS: [RegExp, LucideIcon, string][] = [
  [/tea|food|meal|refresh|kitchen/i, Coffee, 'hue-amber'], [/lab/i, FlaskConical, 'hue-teal'], [/clinic|medic|dental/i, Stethoscope, 'hue-blue'], [/rent|building/i, Building2, 'hue-violet'],
  [/utilit|electric|gas|water|bill|internet|phone/i, Zap, 'hue-amber'], [/transport|fuel|travel|courier|delivery/i, Car, 'hue-blue'], [/repair|mainten|equipment|machine/i, Wrench, 'hue-pink'],
  [/market|advert/i, Megaphone, 'hue-pink'], [/salar|staff|wage/i, Users, 'hue-teal'], [/office|misc|station/i, Briefcase, 'hue-violet'],
];
/** Expense category with a small picture, so a row can be recognised at a glance. */
export function Category({ name }: { name: string }) {
  const [, Icon, hue] = KINDS.find(([re]) => re.test(name)) ?? [null, Tag, 'hue-teal'];
  return <span className="flex min-w-0 items-center gap-2.5"><span aria-hidden className={`tile size-7 rounded-md ${hue}`}><Icon size={15} /></span><span className="min-w-0">{name}</span></span>;
}
