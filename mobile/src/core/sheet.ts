/**
 * Reading a workbook snapshot and planning the writes a sync makes to it. Pure functions: the
 * Google calls live in src/google, the database in src/db. The Sheet is the shared ledger, so
 * a push only ever (1) appends rows, (2) overwrites or clears a row that still holds what this
 * device last saw there, and (3) grows a tab's totals ranges before they run out.
 */
import {
  Columns, ExpenseRecord, Field, ParseFailure, ParsingConfig, SheetRow, findHeaders, keyBase, toRecords,
} from './parsing';
import { Cell, headerKey, norm } from './py';
import { MONTH_ABBR, WORKBOOK_TITLE_RE, monthTab } from './template';

export const META_TAB = '_spendscope';
export const DEFAULT_SKIP = ['Summary'];

export interface TabGrid {
  title: string;
  sheetId: number;
  /** Formatted cell values (what the CLI reads with get_all_values), from row 1. */
  values: Cell[][];
  /** Formulas for the same range, when fetched; used to find bounded totals ranges. */
  formulas?: Cell[][];
  /** The Label column's dropdown values, when fetched. */
  labelChoices?: string[] | null;
}

export interface WorkbookSnapshot {
  id: string;
  title: string;
  year: number;
  tabs: TabGrid[]; // every tab in sheet order, including skipped ones
}

/** skipped_sheet: Summary-like tabs and app-data tabs ("_" prefix) are never expense tabs. */
export function skippedTab(title: string, skip: string[] = DEFAULT_SKIP): boolean {
  const t = norm(title);
  return t.startsWith('_') || skip.some((s) => norm(s).toLowerCase() === t.toLowerCase());
}

/** The year a workbook holds: the 4 digits ending its title ("Expenses 2026"). */
export function workbookYear(title: string): number | null {
  const m = /(\d{4})$/.exec(title.trim());
  return m ? Number(m[1]) : null;
}

export const isExpensesTitle = (title: string) => WORKBOOK_TITLE_RE.test(title.trim());

/** sources.add_year_to_short_dates: "1/5" in the date column becomes 2026-01-05. */
export function addYearToShortDates(rows: Cell[][], year: number, dateColumn: string): void {
  let dateIdx: number | null = null;
  for (const row of rows) {
    const normalized = row.map((v) => headerKey(v));
    if (normalized.includes(headerKey(dateColumn))) {
      dateIdx = normalized.indexOf(headerKey(dateColumn));
      continue;
    }
    if (dateIdx === null || dateIdx >= row.length) continue;
    const m = /^(\d{1,2})\/(\d{1,2})$/.exec(norm(row[dateIdx]));
    if (!m) continue;
    const [month, day] = [Number(m[1]), Number(m[2])];
    const d = new Date(0);
    d.setUTCFullYear(year, month - 1, day);
    if (d.getUTCMonth() === month - 1 && d.getUTCDate() === day) {
      row[dateIdx] = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
}

/**
 * The rows the CLI's gsheet_api source would read from these workbooks, in its order: workbooks
 * by year then title, each tab's rows followed by an empty row. Keys are assigned across all of
 * them at once, as the CLI does, so identical rows get the same occurrence numbers.
 */
export function workbookRows(books: WorkbookSnapshot[], cfg: ParsingConfig, skip = DEFAULT_SKIP): SheetRow[] {
  const sorted = [...books].sort((a, b) => a.year - b.year || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  const rows: SheetRow[] = [];
  for (const book of sorted) {
    for (const tab of book.tabs) {
      if (skippedTab(tab.title, skip)) continue;
      const cells = tab.values.map((r) => [...r]);
      addYearToShortDates(cells, book.year, cfg.columns.date);
      cells.forEach((c, i) => rows.push({ cells: c, tab: `${book.id}\u0000${tab.title}`, row: i + 1 }));
      rows.push({ cells: [] });
    }
    rows.push({ cells: [] });
  }
  return rows;
}

export interface PulledRecord extends ExpenseRecord {
  workbookId: string;
  tab: string;
  row: number;
}

/** Every expense in the workbooks, with row keys and where each one sits. */
export function readWorkbooks(books: WorkbookSnapshot[], cfg: ParsingConfig, skip = DEFAULT_SKIP) {
  const rows = workbookRows(books, cfg, skip);
  if (!findHeaders(rows, cfg.columns.date, cfg.columns.amount).length) {
    return { records: [] as PulledRecord[], skipped: 0, failures: [] as ParseFailure[] };
  }
  const { records, skipped, failures } = toRecords(rows, cfg);
  const split = (where?: string) => {
    const [workbookId, tab] = (where ?? '\u0000').split('\u0000');
    return { workbookId, tab };
  };
  return {
    records: records.map((r) => ({ ...r, ...split(r.tab), row: r.row! }) as PulledRecord),
    skipped,
    failures: failures.map((f) => ({ ...f, tab: split(f.tab).tab })),
  };
}

// ------------------------------------------------------------------------------ tab layout

export const colLetter = (i: number): string => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

const colIndex = (letters: string): number =>
  letters.toUpperCase().split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** A1 reference to a tab, with the title quoted ('Jan 26'!A1). */
export const a1 = (tab: string, ref: string) => `'${tab.replace(/'/g, "''")}'!${ref}`;

export interface TabLayout {
  title: string;
  sheetId: number;
  /** 1-based row of the header, or null when the tab has none (not an expense tab). */
  headerRow: number | null;
  cols: Partial<Record<Field, number>>;
  /** 1-based row of the last row with anything in a mapped column (headerRow if none). */
  lastDataRow: number;
  /** 1-based last row inside the tab's bounded totals ranges (SUM(B2:B79) -> 79), if any. */
  capacityEnd: number | null;
  /** How many parsed expenses fall in each yyyy-mm. */
  months: Map<string, number>;
  labelChoices: string[] | null;
}

export function analyzeTab(tab: TabGrid, columns: Columns, records: PulledRecord[] = []): TabLayout {
  const rows = tab.values.map((cells) => ({ cells }));
  const headers = findHeaders(rows, columns.date, columns.amount);
  const months = new Map<string, number>();
  for (const r of records) if (r.tab === tab.title) months.set(r.month, (months.get(r.month) ?? 0) + 1);
  if (!headers.length) {
    return { title: tab.title, sheetId: tab.sheetId, headerRow: null, cols: {}, lastDataRow: 0, capacityEnd: null,
      months, labelChoices: null };
  }
  const h = headers[0];
  const lower = tab.values[h].map((c) => headerKey(c));
  const cols: Partial<Record<Field, number>> = {};
  for (const [field, name] of Object.entries(columns) as [Field, string | undefined][]) {
    if (name && lower.includes(headerKey(name))) cols[field] = lower.indexOf(headerKey(name));
  }
  const mapped = Object.values(cols);
  let lastDataRow = h + 1;
  tab.values.forEach((row, i) => {
    if (i > h && mapped.some((c) => norm(row[c]))) lastDataRow = i + 1;
  });
  return { title: tab.title, sheetId: tab.sheetId, headerRow: h + 1, cols, lastDataRow,
    capacityEnd: boundedCapacity(tab.formulas, cols.amount!, h + 2), months, labelChoices: tab.labelChoices ?? null };
}

/** The smallest end row of formula ranges over the amount column that start at the first
 * data row, such as SUM(B2:B79) and FILTER(B2:B86, …) -> 79. */
export function boundedCapacity(formulas: Cell[][] | undefined, amountCol: number, firstDataRow: number): number | null {
  if (!formulas) return null;
  const re = /\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)/gi;
  let best: number | null = null;
  for (const row of formulas) {
    for (const cell of row) {
      if (typeof cell !== 'string' || !cell.startsWith('=')) continue;
      // drop references to other tabs ('Jan26'!G4): only this tab's own ranges count
      const own = cell.replace(/('[^']*'|[A-Za-z0-9_]+)!\$?[A-Z]{1,3}\$?\d+(:\$?[A-Z]{1,3}\$?\d+)?/gi, '');
      for (const m of own.matchAll(re)) {
        if (colIndex(m[1]) !== amountCol || colIndex(m[3]) !== amountCol || Number(m[2]) !== firstDataRow) continue;
        const end = Number(m[4]);
        if (end >= firstDataRow && (best === null || end < best)) best = end;
      }
    }
  }
  return best;
}

/** The tab a new expense dated `month` (yyyy-mm) belongs in: one named for the month (Jan26),
 * else the expense tab already holding most of that month's rows. */
export function tabForMonth(layouts: TabLayout[], month: string): TabLayout | null {
  const [y, m] = month.split('-').map(Number);
  const names = [monthTab(y, m), `${MONTH_ABBR[m - 1]} ${y}`, `${MONTH_ABBR[m - 1]}${y}`].map((n) => n.toLowerCase());
  const expenseTabs = layouts.filter((l) => l.headerRow !== null);
  const named = expenseTabs.find((l) => names.includes(norm(l.title).toLowerCase()));
  if (named) return named;
  const ranked = expenseTabs.filter((l) => (l.months.get(month) ?? 0) > 0)
    .sort((a, b) => (b.months.get(month) ?? 0) - (a.months.get(month) ?? 0));
  return ranked[0] ?? null;
}

// ------------------------------------------------------------------------------ push plan

export interface Draft {
  date: string;
  amount: number;
  category: string;
  description: string;
}

export interface LocalChange {
  id: number;
  kind: 'add' | 'edit' | 'delete';
  draft: Draft;
  /** For edit/delete: where the row was and keyBase() of what was there at the last sync. */
  tab?: string;
  row?: number;
  syncedBase?: string;
}

export interface ValueWrite {
  range: string;
  values: Cell[][];
}

export interface PushPlan {
  /** spreadsheets.batchUpdate requests, applied before the value writes. */
  requests: object[];
  /** values.batchUpdate data, USER_ENTERED. */
  writes: ValueWrite[];
  /** Changes written, and edits/deletes dropped because the Sheet row changed since. */
  applied: number[];
  conflicts: number[];
  /** Where each added or edited expense now is (rows move when a tab grows). */
  placed: Map<number, { tab: string; row: number }>;
  newLabels: string[];
  /** The tabs as they will be once the plan is applied (grown ranges, copied month tabs). */
  layouts: TabLayout[];
}

/** Text the Sheet must not read as a formula (=, +, -, @ start one). */
export const safeText = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s);

/** The dropdown value matching a Label regardless of case ("Rent And Bills" -> "Rent and bills"). */
export function sheetLabel(label: string, choices: string[] | null): string {
  return choices?.find((c) => c.toLowerCase() === label.toLowerCase()) ?? label;
}

const GROW_SLACK = 20;

export function planPush(
  book: WorkbookSnapshot,
  layouts: TabLayout[],
  current: PulledRecord[],
  changes: LocalChange[],
  nextSheetId: () => number,
): PushPlan {
  const plan: PushPlan = { requests: [], writes: [], applied: [], conflicts: [], placed: new Map(), newLabels: [], layouts: [] };
  const byTab = new Map(layouts.map((l) => [l.title, { ...l, months: new Map(l.months) }]));
  const at = new Map(current.filter((r) => r.workbookId === book.id).map((r) => [`${r.tab}\u0000${r.row}`, r]));
  const shift = new Map<string, { from: number; by: number }>();
  const labelChoices = layouts.find((l) => l.labelChoices)?.labelChoices ?? null;

  const rowCells = (l: TabLayout, d: Draft, r: number): ValueWrite[] => {
    const out: ValueWrite[] = [];
    const put = (f: Field, v: Cell) => {
      if (l.cols[f] !== undefined) out.push({ range: a1(l.title, `${colLetter(l.cols[f]!)}${r}`), values: [[v]] });
    };
    put('date', d.date);
    put('amount', d.amount);
    put('description', safeText(d.description));
    put('category', safeText(d.category ? sheetLabel(d.category, l.labelChoices ?? labelChoices) : ''));
    return out;
  };

  // 1. adds, grouped by month tab; a month without a tab gets a copy of the latest one
  const adds = changes.filter((c) => c.kind === 'add').sort((a, b) => a.draft.date.localeCompare(b.draft.date) || a.id - b.id);
  const groups = new Map<string, LocalChange[]>();
  for (const c of adds) {
    if (Number(c.draft.date.slice(0, 4)) !== book.year) continue; // belongs to another year's workbook
    const month = c.draft.date.slice(0, 7);
    let tab = tabForMonth([...byTab.values()], month);
    if (!tab) tab = duplicateFor(month);
    if (!tab) continue;
    groups.set(tab.title, [...(groups.get(tab.title) ?? []), c]);
  }

  function duplicateFor(month: string): TabLayout | null {
    const source = [...byTab.values()].filter((l) => l.headerRow !== null && !skippedTab(l.title)).pop();
    if (!source) return null;
    const [y, m] = month.split('-').map(Number);
    const title = monthTab(y, m);
    const sheetId = nextSheetId();
    const index = book.tabs.findIndex((t) => t.title === source.title) + 1;
    plan.requests.push({ duplicateSheet: { sourceSheetId: source.sheetId, insertSheetIndex: index, newSheetId: sheetId, newSheetName: title } });
    // empty the copied expense rows (only the mapped columns: side panels keep their formulas)
    for (let r = source.headerRow! + 1; r <= source.lastDataRow; r++) {
      for (const c of Object.values(source.cols)) plan.writes.push({ range: a1(title, `${colLetter(c)}${r}`), values: [['']] });
    }
    const layout: TabLayout = { ...source, title, sheetId, lastDataRow: source.headerRow!, months: new Map([[month, 0]]) };
    byTab.set(title, layout);
    return layout;
  }

  for (const [title, list] of groups) {
    const l = byTab.get(title)!;
    const first = l.lastDataRow + 1;
    const last = first + list.length - 1;
    if (l.capacityEnd !== null && first <= l.capacityEnd && last > l.capacityEnd) {
      // insert inside the totals ranges (above their last row), so SUM/FILTER/dropdown ranges stretch
      const by = last - l.capacityEnd + GROW_SLACK;
      plan.requests.push({ insertDimension: { range: { sheetId: l.sheetId, dimension: 'ROWS', startIndex: l.capacityEnd - 1,
        endIndex: l.capacityEnd - 1 + by }, inheritFromBefore: true } });
      shift.set(title, { from: l.capacityEnd, by });
      l.capacityEnd += by;
    }
    list.forEach((c, i) => {
      plan.writes.push(...rowCells(l, c.draft, first + i));
      plan.placed.set(c.id, { tab: title, row: first + i });
      plan.applied.push(c.id);
      const known = labelChoices ?? l.labelChoices;
      if (c.draft.category && known && !known.some((k) => k.toLowerCase() === c.draft.category.toLowerCase())
          && !plan.newLabels.some((k) => k.toLowerCase() === c.draft.category.toLowerCase())) {
        plan.newLabels.push(c.draft.category);
      }
    });
    l.lastDataRow = last;
  }

  // 2. edits and deletes, only where the row still holds what this device saw
  for (const c of changes.filter((x) => x.kind !== 'add')) {
    const l = c.tab ? byTab.get(c.tab) : undefined;
    const there = c.tab && c.row ? at.get(`${c.tab}\u0000${c.row}`) : undefined;
    if (!l || !there || keyBase(there) !== c.syncedBase) {
      plan.conflicts.push(c.id);
      continue;
    }
    const s = shift.get(l.title);
    const r = s && c.row! >= s.from ? c.row! + s.by : c.row!;
    if (c.kind === 'edit') {
      plan.writes.push(...rowCells(l, c.draft, r));
      plan.placed.set(c.id, { tab: l.title, row: r });
    }
    else for (const col of Object.values(l.cols)) plan.writes.push({ range: a1(l.title, `${colLetter(col)}${r}`), values: [['']] });
    plan.applied.push(c.id);
  }
  plan.layouts = [...byTab.values()];
  return plan;
}

/** A dropdown (data validation) rule, as the Sheets API returns it. */
export interface ValidationRule {
  condition: { type: string; values?: { userEnteredValue?: string }[] };
  strict?: boolean;
  showCustomUi?: boolean;
  inputMessage?: string;
}

/** Values of a ONE_OF_LIST dropdown, or null for any other rule. */
export function dropdownChoices(rule: ValidationRule | null | undefined): string[] | null {
  if (rule?.condition?.type !== 'ONE_OF_LIST') return null;
  return (rule.condition.values ?? []).map((v) => v.userEnteredValue ?? '').filter(Boolean);
}

/** setDataValidation requests adding `labels` to each tab's Label dropdown, over its whole
 * expense range (header to the end of the totals range, or 200 rows past the last expense). */
export function extendDropdowns(layouts: TabLayout[], rules: Map<string, ValidationRule>, labels: string[]): object[] {
  if (!labels.length) return [];
  const out: object[] = [];
  for (const l of layouts) {
    const rule = rules.get(l.title);
    const choices = dropdownChoices(rule);
    if (!rule || !choices || l.headerRow === null || l.cols.category === undefined) continue;
    const add = labels.filter((x) => !choices.some((c) => c.toLowerCase() === x.toLowerCase()));
    if (!add.length) continue;
    const end = l.capacityEnd ?? l.lastDataRow + 200;
    out.push({ setDataValidation: {
      range: { sheetId: l.sheetId, startRowIndex: l.headerRow, endRowIndex: end, startColumnIndex: l.cols.category,
        endColumnIndex: l.cols.category + 1 },
      rule: { ...rule, condition: { type: 'ONE_OF_LIST', values: [...choices, ...add].map((v) => ({ userEnteredValue: v })) } },
    } });
  }
  return out;
}
