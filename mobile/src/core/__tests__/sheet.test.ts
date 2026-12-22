import { toBase64 } from '../base64';
import { keyBase } from '../parsing';
import { parsingConfig, presetById } from '../presets';
import { Cell } from '../py';
import {
  LocalChange, TabGrid, WorkbookSnapshot, analyzeTab, boundedCapacity, extendDropdowns, planPush, readWorkbooks, safeText,
  tabForMonth,
} from '../sheet';

const cfg = parsingConfig(presetById('in'));

/** A month tab laid out like the template: data in A:D, the totals panel in F:G. */
function monthGrid(title: string, sheetId: number, data: Cell[][]): TabGrid {
  const values: Cell[][] = [['Date', 'Expense(INR)', 'Item', 'Label', '', 'Month', 'January'], ...data];
  values[1] = [...(values[1] ?? ['', '', '', '']), '', 'Total', '1,000'].slice(0, 7);
  const formulas: Cell[][] = values.map((r) => [...r]);
  formulas[1][6] = '=SUM(B2:B79)';
  formulas[2] = [...(formulas[2] ?? ['', '', '', '']), '', 'Food', '=IFERROR(sum(filter(B2:B86, D2:D86="Food")),0)'].slice(0, 7);
  return { title, sheetId, values, formulas, labelChoices: ['Food', 'Rent and bills', 'Misc'] };
}

function book(tabs: TabGrid[]): WorkbookSnapshot {
  const summary: TabGrid = { title: 'Summary', sheetId: 0, values: [['', 'Total'], ['Food', '500']],
    formulas: [['', 'Total'], ['Food', "=Sum('Jan26'!G4,'Feb26'!G4)"]] };
  const meta: TabGrid = { title: '_spendscope', sheetId: 99, values: [['Date', 'Expense'], ['1/1', '5']] };
  return { id: 'wb1', title: 'Expenses 2026', year: 2026, tabs: [summary, ...tabs, meta] };
}

const jan = monthGrid('Jan26', 1, [
  ['1/2', '450', 'Swiggy dinner', 'Food'],
  ['1/3', '1,200', 'Electricity', 'Rent and bills'],
]);

describe('readWorkbooks', () => {
  const wb = book([jan]);
  const { records } = readWorkbooks([wb], cfg);

  it('reads expense tabs like the CLI, giving M/D dates the workbook year', () => {
    expect(records.map((r) => [r.date, r.amount, r.description, r.category])).toEqual([
      ['2026-01-02', 450, 'Swiggy dinner', 'Food'],
      ['2026-01-03', 1200, 'Electricity', 'Rent And Bills'],
    ]);
  });

  it('skips Summary and app-data tabs, and records where each row sits', () => {
    expect(records.map((r) => [r.workbookId, r.tab, r.row])).toEqual([['wb1', 'Jan26', 2], ['wb1', 'Jan26', 3]]);
  });
});

describe('analyzeTab', () => {
  it('finds the header, columns, last row and the totals range end', () => {
    const l = analyzeTab(jan, cfg.columns);
    expect(l).toMatchObject({ headerRow: 1, cols: { date: 0, amount: 1, description: 2, category: 3 }, lastDataRow: 3, capacityEnd: 79 });
  });

  it('ignores ranges over other columns, other start rows and other tabs', () => {
    expect(boundedCapacity([['=SUM(C2:C10)', "=SUM('Feb26'!B2:B5)", '=SUM(B3:B50)']], 1, 2)).toBeNull();
    expect(boundedCapacity([['=SUM($B$2:$B$40)']], 1, 2)).toBe(40);
  });

  it('treats a tab without a header as not an expense tab', () => {
    expect(analyzeTab({ title: 'Notes', sheetId: 5, values: [['hello']] }, cfg.columns).headerRow).toBeNull();
  });
});

describe('tabForMonth', () => {
  const layouts = [analyzeTab(jan, cfg.columns), analyzeTab(monthGrid('Feb26', 2, []), cfg.columns)];
  it('prefers the tab named for the month', () => {
    expect(tabForMonth(layouts, '2026-02')?.title).toBe('Feb26');
  });
  it('falls back to the tab holding that month', () => {
    const custom = { ...analyzeTab(jan, cfg.columns), title: 'January spends', months: new Map([['2026-03', 4]]) };
    expect(tabForMonth([custom], '2026-03')?.title).toBe('January spends');
    expect(tabForMonth([custom], '2026-04')).toBeNull();
  });
});

describe('planPush', () => {
  const ids = () => {
    let n = 1000;
    return () => n++;
  };
  const draft = (date: string, amount: number, description = 'Coffee', category = 'food') => ({ date, amount, description, category });
  const plan = (tabs: TabGrid[], changes: LocalChange[]) => {
    const wb = book(tabs);
    const { records } = readWorkbooks([wb], cfg);
    const layouts = wb.tabs.filter((t) => !t.title.startsWith('_') && t.title !== 'Summary').map((t) => analyzeTab(t, cfg.columns, records));
    return { wb, records, result: planPush(wb, layouts, records, changes, ids()) };
  };

  it('appends below the last row, with the dropdown spelling of the Label', () => {
    const { result } = plan([jan], [{ id: 1, kind: 'add', draft: draft('2026-01-09', 50) }]);
    expect(result.requests).toEqual([]);
    expect(result.writes).toEqual([
      { range: "'Jan26'!A4", values: [['2026-01-09']] },
      { range: "'Jan26'!B4", values: [[50]] },
      { range: "'Jan26'!C4", values: [['Coffee']] },
      { range: "'Jan26'!D4", values: [['Food']] },
    ]);
    expect(result.placed.get(1)).toEqual({ tab: 'Jan26', row: 4 });
    expect(result.newLabels).toEqual([]);
  });

  it('leaves expenses of another year to that year’s workbook', () => {
    const { result } = plan([jan], [{ id: 1, kind: 'add', draft: draft('2027-01-09', 50) }]);
    expect(result.writes).toEqual([]);
    expect(result.applied).toEqual([]);
  });

  it('grows the totals ranges before the tab runs out of rows', () => {
    const full = monthGrid('Jan26', 1, Array.from({ length: 77 }, (_, i) => ['1/5', String(i + 1), `Item ${i}`, 'Misc']));
    const { result } = plan([full], [1, 2, 3].map((id) => ({ id, kind: 'add', draft: draft('2026-01-20', id) }) as LocalChange));
    // rows 2..78 hold data; 79 is the last row inside SUM(B2:B79); 3 rows need 79..81
    expect(result.requests).toEqual([{ insertDimension: { range: { sheetId: 1, dimension: 'ROWS', startIndex: 78, endIndex: 100 }, inheritFromBefore: true } }]);
    expect(result.writes.filter((w) => w.range.includes('!A')).map((w) => w.range)).toEqual(["'Jan26'!A79", "'Jan26'!A80", "'Jan26'!A81"]);
  });

  it('copies the latest month tab for a month with none, emptying its expense rows', () => {
    const { result } = plan([jan], [{ id: 7, kind: 'add', draft: draft('2026-03-01', 80) }]);
    expect(result.requests).toEqual([{ duplicateSheet: { sourceSheetId: 1, insertSheetIndex: 2, newSheetId: 1000, newSheetName: 'Mar26' } }]);
    expect(result.writes.filter((w) => w.values[0][0] === '').map((w) => w.range)).toEqual(
      ["'Mar26'!A2", "'Mar26'!B2", "'Mar26'!C2", "'Mar26'!D2", "'Mar26'!A3", "'Mar26'!B3", "'Mar26'!C3", "'Mar26'!D3"]);
    expect(result.placed.get(7)).toEqual({ tab: 'Mar26', row: 2 });
  });

  it('edits and deletes a row only while it still holds what this device saw', () => {
    const { records } = plan([jan], []);
    const base = keyBase(records[0]);
    const { result } = plan([jan], [
      { id: 1, kind: 'edit', draft: draft('2026-01-02', 500, 'Swiggy dinner', 'Food'), tab: 'Jan26', row: 2, syncedBase: base },
      { id: 2, kind: 'delete', draft: draft('2026-01-03', 1200), tab: 'Jan26', row: 3, syncedBase: keyBase(records[1]) },
      { id: 3, kind: 'edit', draft: draft('2026-01-03', 9), tab: 'Jan26', row: 3, syncedBase: 'stale|base' },
    ]);
    expect(result.applied).toEqual([1, 2]);
    expect(result.conflicts).toEqual([3]);
    expect(result.writes).toContainEqual({ range: "'Jan26'!B2", values: [[500]] });
    expect(result.writes).toContainEqual({ range: "'Jan26'!D3", values: [['']] });
  });

  it('reports Labels missing from the dropdown', () => {
    const { result } = plan([jan], [{ id: 1, kind: 'add', draft: draft('2026-01-09', 50, 'Cinema', 'Movies') }]);
    expect(result.newLabels).toEqual(['Movies']);
  });

  it('never writes text the Sheet would run as a formula', () => {
    expect(safeText('=IMPORTXML("http://x")')).toBe('\'=IMPORTXML("http://x")');
    expect(safeText('Coffee')).toBe('Coffee');
  });
});

describe('extendDropdowns', () => {
  it('adds new Labels to each tab’s dropdown over its grown range', () => {
    const l = analyzeTab(jan, cfg.columns);
    const rule = { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'Food' }] }, strict: true, showCustomUi: true };
    expect(extendDropdowns([l], new Map([['Jan26', rule]]), ['Movies', 'food'])).toEqual([{ setDataValidation: {
      range: { sheetId: 1, startRowIndex: 1, endRowIndex: 79, startColumnIndex: 3, endColumnIndex: 4 },
      rule: { condition: { type: 'ONE_OF_LIST', values: [{ userEnteredValue: 'Food' }, { userEnteredValue: 'Movies' }] }, strict: true, showCustomUi: true },
    } }]);
  });
});

describe('toBase64', () => {
  it('matches Node’s encoder for every padding length', () => {
    for (const s of ['', 'a', 'ab', 'abc', 'abcd', 'xlsx\u0000ÿ bytes']) {
      const bytes = new Uint8Array(Buffer.from(s, 'latin1'));
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });
});
