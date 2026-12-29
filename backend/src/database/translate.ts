/**
 * The queries of this system are written once, in PostgreSQL's words. This turns one into the words of MySQL and MariaDB.
 * It covers only what the queries here use; the tests run all of them on every kind of database.
 */
export interface Translated { sql: string; order: { n: number; list: boolean }[] }

/** Index of the bracket that closes the one at `open`. */
function closing(s: string, open: number) {
  for (let i = open, depth = 0; i < s.length; i++) { if (s[i] === '(') depth++; else if (s[i] === ')' && --depth === 0) return i; }
  throw new Error(`Unbalanced brackets: ${s}`);
}
/** Replaces every `name(inside)`. */
function calls(s: string, name: RegExp, change: (inside: string, name: string) => string): string {
  const re = new RegExp(name.source + '\\(', 'gi');
  for (let m; (m = re.exec(s));) {
    const open = m.index + m[0].length - 1, end = closing(s, open), out = change(s.slice(open + 1, end), m[0].slice(0, -1));
    s = s.slice(0, m.index) + out + s.slice(end + 1);
    re.lastIndex = m.index + 1;
  }
  return s;
}
const TYPES: Record<string, string> = { text: 'CHAR', date: 'DATE', int: 'SIGNED', numeric: 'DECIMAL(14,2)' };

function translate(source: string): Translated {
  let s = source.replace(/interval '(\d+) (minute|hour|day|month)s?'/gi, (_, n, unit) => `INTERVAL ${n} ${unit.toUpperCase()}`).replace(/ AT TIME ZONE 'Asia\/Karachi'/g, '').replace(/,'','g'\)/g, ",'')");
  const texts: string[] = [];
  s = s.replace(/'(?:[^']|'')*'/g, (t) => `\u0001${texts.push(t) - 1}\u0001`);
  const text = (mark: string) => mark.trim().replace(/\u0001(\d+)\u0001/, (_, i) => texts[Number(i)]);
  const lastComma = (x: string) => x.lastIndexOf(',');

  s = calls(s, /\bmake_interval/, (x) => { const [unit, n] = x.split(/=>(.*)/s); return `INTERVAL (${n}) ${unit.trim() === 'mins' ? 'MINUTE' : 'HOUR'}`; });
  s = calls(s, /\bto_char/, (x) => { const at = lastComma(x), f = text(x.slice(at + 1)); return f === "'HH24:MI'" ? `TIME_FORMAT(${x.slice(0, at)},'%H:%i')` : `DATE_FORMAT(${x.slice(0, at)},'%Y-%m')`; });
  s = calls(s, /\bdate_trunc/, (x) => `DATE_FORMAT(${x.slice(x.indexOf(',') + 1)},'%Y-%m-01')`);
  s = calls(s, /\bstring_agg/, (x) => { const at = x.lastIndexOf(',\u0001') >= 0 ? x.lastIndexOf(',\u0001') : lastComma(x), [mark, order] = x.slice(at + 1).split(/ ORDER BY /); return `GROUP_CONCAT(${x.slice(0, at)}${order ? ` ORDER BY ${order}` : ''} SEPARATOR ${mark.trim()})`; });
  s = calls(s, /\btrim_scale/, (x) => `(${x}+0e0)`);

  // sum(x) FILTER (WHERE c)  ->  sum(CASE WHEN c THEN x END)
  for (let at; (at = s.search(/\) FILTER \(WHERE /)) >= 0;) {
    let open = at; for (let depth = 0; ; open--) { if (s[open] === ')') depth++; else if (s[open] === '(' && --depth === 0) break; }
    const from = s.indexOf('(', at + 1), end = closing(s, from), cond = s.slice(from + 7, end);
    const [, distinct = '', what] = /^(DISTINCT )?(.*)$/s.exec(s.slice(open + 1, at))!;
    s = `${s.slice(0, open)}(${distinct}CASE WHEN ${cond} THEN ${what === '*' ? '1' : what} END)${s.slice(end + 1)}`;
  }
  s = s.replace(/([\w.]+)::text\s*=\s*ANY\(\$(\d+)\)/g, '$1 IN (@$2@)').replace(/\s*=\s*ANY\(\$(\d+)\)/g, ' IN (@$1@)');
  // x::type  ->  CAST(x AS type)
  for (let m; (m = /::(numeric(?:\(\d+,\d+\))?|text|date|int|uuid)/.exec(s));) {
    let from = m.index;
    if (s[from - 1] === ')') for (let depth = 0; ;) { from--; if (s[from] === ')') depth++; else if (s[from] === '(' && --depth === 0) break; }
    while (/[\w.$\u0001]/.test(s[from - 1] ?? '')) from--;
    const x = s.slice(from, m.index), type = TYPES[m[1]] ?? m[1].replace('numeric', 'DECIMAL');
    s = s.slice(0, from) + (m[1] === 'uuid' ? x : `CAST(${x} AS ${type})`) + s.slice(m.index + m[0].length);
  }
  s = s.replace(/\bILIKE\b/g, 'LIKE').replace(/([\w.$]+) IS DISTINCT FROM ([\w.$]+)/g, 'NOT ($1 <=> $2)').replace(/\bnow\(\)/gi, 'NOW(6)').replace(/ ~ /g, ' REGEXP ').replace(/ FOR UPDATE OF \w+/g, ' FOR UPDATE')
    .replace(/CURRENT_DATE\s*-\s*([\w.]+)/g, 'DATEDIFF(CURRENT_DATE,$1)').replace(/\bkey=/g, '`key`=')
    // Empty values come first in MySQL when sorting upwards, and last when sorting downwards.
    .replace(/([\w.]+) DESC NULLS LAST/g, '$1 DESC').replace(/([\w.]+) DESC NULLS FIRST/g, '$1 IS NULL DESC, $1 DESC').replace(/([\w.]+)(?: ASC)? NULLS LAST/g, '$1 IS NULL, $1');
  const order: Translated['order'] = [];
  s = s.replace(/\$(\d+)|@(\d+)@/g, (_, one, many) => { order.push({ n: Number(one ?? many) - 1, list: !!many }); return '?'; });
  return { sql: s.replace(/\u0001(\d+)\u0001/g, (_, i) => texts[Number(i)]), order };
}

const known = new Map<string, Translated>();
export function toMysql(sql: string): Translated {
  let t = known.get(sql);
  if (!t) { t = translate(sql); if (known.size < 2000) known.set(sql, t); }
  return t;
}
