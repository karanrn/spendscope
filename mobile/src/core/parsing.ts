/**
 * Port of spendscope/parsing.py: header detection, amounts, dates, records and row keys.
 * Keep it in step with the Python module; tests/fixtures/row_keys.json is checked by both.
 */
import { sha1 } from 'js-sha1';

import { Cell, headerKey, norm, pyFloatStr, pyRound, pyTitle } from './py';

export const FIELDS = ['date', 'amount', 'category', 'description', 'payment', 'subcategory'] as const;
export type Field = (typeof FIELDS)[number];

export const TOTAL_RE = /^(grand\s*|sub\s*)?totals?:?$/i;
export const MISSING_LABELS = ['', 'Uncategorized'];

export type Columns = Partial<Record<Field, string>> & { date: string; amount: string };

export interface ParsingConfig {
  columns: Columns;
  parsing?: {
    date_formats?: string[];
    currency_symbol?: string;
    currency_code?: string;
    decimal_separator?: string;
  };
}

/** One row of cells, plus where it came from (tab and 1-based row number). */
export interface SheetRow {
  cells: Cell[];
  tab?: string;
  row?: number;
}

export interface ExpenseRecord {
  date: string; // ISO yyyy-mm-dd
  month: string; // yyyy-mm
  year: number;
  amount: number;
  category: string;
  subcategory: string | null;
  description: string | null;
  payment: string | null;
  extra: string | null;
  row_key: string;
  /** Where the row is in the Sheet; not part of its identity. */
  tab?: string;
  row?: number;
}

export interface ParseFailure {
  reason: string;
  tab?: string;
  row?: number;
  date: string;
  amount: string;
  category: string;
  description: string;
}

export class SpendScopeError extends Error {}

const CURRENCY_CODES = 'rs\\.?|inr|usd|eur|gbp|aud|cad|sgd|aed|nzd|chf|jpy';
const CURRENCY_SIGNS = ['₹', '$', '€', '£', '¥'];
const FLOAT_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** parse_amount: currency signs and codes ignored, "(200)" negative, decimal "," for 1.234,56. */
export function parseAmount(v: Cell, symbol: string, decimal = '.', code = ''): number | null {
  if (typeof v === 'number') return v;
  let s = norm(v);
  if (!s) return null;
  const neg = s.startsWith('(') && s.endsWith(')');
  const codes = CURRENCY_CODES + (code ? `|${escapeRe(code)}` : '');
  s = s.replace(new RegExp(`\\b(${codes})(?![a-z])`, 'gi'), '');
  for (const sign of new Set([symbol, ...CURRENCY_SIGNS])) {
    if (sign) s = s.split(sign).join('');
  }
  s = s.replace(/[()]/g, '');
  s = decimal === ',' ? s.replace(/[.\s  ']/g, '').replace(/,/g, '.') : s.replace(/[,\s  ']/g, '');
  if (!FLOAT_RE.test(s)) return null;
  const x = Number(s);
  return neg ? -x : x;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
  'october', 'november', 'december'];

const DIRECTIVES: Record<string, string> = {
  d: '(3[01]|[12]\\d|0[1-9]|[1-9]| [1-9])',
  m: '(1[0-2]|0[1-9]|[1-9])',
  Y: '(\\d\\d\\d\\d)',
  y: '(\\d\\d)',
  b: `(${MONTHS.map((m) => m.slice(0, 3)).join('|')})`,
  B: `(${MONTHS.join('|')})`,
};

const compiled = new Map<string, { re: RegExp; order: string[] }>();

function compileFormat(fmt: string) {
  let hit = compiled.get(fmt);
  if (hit) return hit;
  const order: string[] = [];
  let pattern = '';
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '%' && i + 1 < fmt.length) {
      const d = fmt[++i];
      if (d === '%') pattern += '%';
      else if (DIRECTIVES[d]) {
        pattern += DIRECTIVES[d];
        order.push(d);
      } else throw new SpendScopeError(`Unsupported date format directive %${d} in ${fmt}`);
    } else if (/\s/.test(ch)) {
      pattern += '\\s+';
      while (i + 1 < fmt.length && /\s/.test(fmt[i + 1])) i++;
    } else pattern += escapeRe(ch);
  }
  hit = { re: new RegExp(`^${pattern}$`, 'i'), order };
  compiled.set(fmt, hit);
  return hit;
}

/** datetime.strptime(s, fmt).date() for the directives date formats use; null when it fails. */
export function strptimeDate(s: string, fmt: string): string | null {
  const { re, order } = compileFormat(fmt);
  const m = re.exec(s);
  if (!m) return null;
  let year = 1900;
  let month = 1;
  let day = 1;
  order.forEach((d, i) => {
    const v = m[i + 1].trim().toLowerCase();
    if (d === 'd') day = Number(v);
    else if (d === 'm') month = Number(v);
    else if (d === 'Y') year = Number(v);
    else if (d === 'y') year = Number(v) + (Number(v) <= 68 ? 2000 : 1900);
    else if (d === 'b') month = MONTHS.findIndex((n) => n.startsWith(v)) + 1;
    else if (d === 'B') month = MONTHS.indexOf(v) + 1;
  });
  return isoDate(year, month, day);
}

/** yyyy-mm-dd, or null if the day doesn't exist (31 February). */
export function isoDate(year: number, month: number, day: number): string | null {
  if (year < 1 || month < 1 || month > 12) return null;
  const t = new Date(0);
  t.setUTCFullYear(year, month - 1, day); // Date.UTC would read years 0-99 as 1900-1999
  if (t.getUTCFullYear() !== year || t.getUTCMonth() !== month - 1 || t.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const SERIAL_EPOCH = Date.UTC(1899, 11, 30);

/** A spreadsheet serial day number as yyyy-mm-dd. */
export function serialToIso(serial: number): string {
  return new Date(SERIAL_EPOCH + Math.trunc(serial) * 86400000).toISOString().slice(0, 10);
}

/** yyyy-mm-dd as a spreadsheet serial day number. */
export function isoToSerial(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - SERIAL_EPOCH) / 86400000);
}

/** parse_date: spreadsheet serials, then each format in turn. Returns yyyy-mm-dd. */
export function parseDate(v: Cell, formats: string[]): string | null {
  if (typeof v === 'number' && v > 20000 && v < 80000) return serialToIso(v);
  let s = norm(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2} \d/.test(s)) s = s.split(' ')[0];
  for (const fmt of formats) {
    const d = strptimeDate(s, fmt);
    if (d) return d;
  }
  return null;
}

/** Indexes of header rows: those holding both the date and the amount column names. */
export function findHeaders(rows: SheetRow[], dateCol: string, amountCol: string): number[] {
  const want = [headerKey(dateCol), headerKey(amountCol)];
  const headers: number[] = [];
  rows.forEach((row, i) => {
    const have = new Set(row.cells.map((c) => headerKey(c)));
    if (want.every((w) => have.has(w))) headers.push(i);
  });
  return headers;
}

/** json.dumps(dict, ensure_ascii=False) for string values, in insertion order. */
function pyJsonObject(entries: [string, string][]): string {
  return '{' + entries.map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(', ') + '}';
}

export interface ParseResult {
  records: ExpenseRecord[];
  skipped: number;
  failures: ParseFailure[];
}

/** to_records: rows of one or more tabs (with header rows) to expense records with row keys. */
export function toRecords(rows: SheetRow[], cfg: ParsingConfig): ParseResult {
  const cols = cfg.columns;
  const parsing = cfg.parsing ?? {};
  const formats = parsing.date_formats ?? ['%d/%m/%Y', '%Y-%m-%d'];
  const symbol = parsing.currency_symbol ?? '₹';
  const decimal = parsing.decimal_separator ?? '.';
  const code = parsing.currency_code ?? '';

  const headers = findHeaders(rows, cols.date, cols.amount);
  if (!headers.length) {
    throw new SpendScopeError(`Couldn't find a header row with columns '${cols.date}' and '${cols.amount}'.`);
  }
  const out: ExpenseRecord[] = [];
  const failures: ParseFailure[] = [];
  let skipped = 0;

  headers.forEach((h, section) => {
    const end = section + 1 < headers.length ? headers[section + 1] : rows.length;
    const header = rows[h].cells.map((c) => norm(c));
    const lower = header.map((c) => headerKey(c));
    const idx: Partial<Record<Field, number>> = {};
    for (const f of FIELDS) {
      const name = cols[f];
      if (name && lower.includes(headerKey(name))) idx[f] = lower.indexOf(headerKey(name));
    }
    const used = new Set(Object.values(idx));
    const extraIdx = header.map((c, i) => (c && !used.has(i) ? i : -1)).filter((i) => i >= 0);
    let lastDate: string | null = null;

    for (const row of rows.slice(h + 1, end)) {
      const r: Cell[] = [...row.cells];
      while (r.length < header.length) r.push(null);
      const get = (f: Field) => (idx[f] !== undefined ? norm(r[idx[f]!]) : '');
      const fail = (reason: string) =>
        failures.push({ reason, tab: row.tab, row: row.row, date: get('date'), amount: get('amount'),
          category: get('category'), description: get('description') });

      // Only mapped columns count: side panels ("Total | 112916") share rows with expenses.
      const mapped = (Object.keys(idx) as Field[]).map(get);
      if (!mapped.some(Boolean) || mapped.some((c) => TOTAL_RE.test(c))) {
        skipped++;
        continue;
      }
      const amt = parseAmount(r[idx.amount!], symbol, decimal, code);
      if (amt === 0 || (amt === null && !get('amount') && !(get('description') || get('category')))) {
        skipped++;
        continue;
      }
      if (amt === null) {
        fail(get('amount') ? 'unparseable amount' : 'missing amount');
        skipped++;
        continue;
      }
      let d = parseDate(r[idx.date!], formats);
      if (d === null) {
        if (lastDate && !get('date')) d = lastDate;
        else {
          fail(get('date') ? 'unparseable date' : 'missing date');
          skipped++;
          continue;
        }
      }
      lastDate = d;
      const extra = extraIdx.filter((i) => norm(r[i])).map((i): [string, string] => [header[i], norm(r[i])]);
      out.push({
        date: d,
        month: d.slice(0, 7),
        year: Number(d.slice(0, 4)),
        amount: pyRound(amt, 2),
        category: pyTitle(get('category')) || 'Uncategorized',
        subcategory: get('subcategory') || null,
        description: get('description') || null,
        payment: get('payment') || null,
        extra: extra.length ? pyJsonObject(extra) : null,
        row_key: '',
        tab: row.tab,
        row: row.row,
      });
    }
  });

  assignRowKeys(out);
  return { records: out, skipped, failures };
}

const KEY_FIELDS = ['date', 'amount', 'category', 'subcategory', 'description', 'payment'] as const;

/** The text a record's identity is hashed from, before the occurrence number. */
export function keyBase(rec: Pick<ExpenseRecord, (typeof KEY_FIELDS)[number]>): string {
  return KEY_FIELDS.map((k) => {
    const v = rec[k];
    if (v === null || v === undefined || v === '' || v === 0) return '';
    return (typeof v === 'number' ? pyFloatStr(v) : v).toLowerCase();
  }).join('|');
}

/** assign_row_keys: sha1 of the content plus "nth identical row", so two genuine identical
 * expenses on one day stay two rows while re-reading the Sheet never duplicates. */
export function assignRowKeys(records: ExpenseRecord[]): void {
  const seen = new Map<string, number>();
  for (const rec of records) {
    const base = keyBase(rec);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    rec.row_key = sha1(`${base}#${n}`);
  }
}
