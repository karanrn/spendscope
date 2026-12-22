/**
 * One sync: read every workbook, push this device's pending changes, merge budgets and
 * additional labels through the `_spendscope` tab, read again, and mirror the Sheet into the
 * local database. The Sheet is the ledger: what it holds after the push is what the app shows.
 */
import { MetaEntry, mergeMeta, metaRows, parseMetaRows } from '../core/meta';
import { parsingConfig, presetById } from '../core/presets';
import {
  META_TAB, PulledRecord, TabGrid, TabLayout, ValidationRule, WorkbookSnapshot, a1, analyzeTab, colLetter,
  dropdownChoices, extendDropdowns, planPush, readWorkbooks, skippedTab,
} from '../core/sheet';
import {
  Workbook, finishRun, getDb, getSetting, listMeta, listWorkbooks, moveTags, now, pendingChanges, putMeta,
  saveWorkbook, setSetting, startRun,
} from '../db/db';
import { batchGet, batchUpdate, clearValues, getTabs, getValidation, writeValues } from '../google/api';
import { ensureWorkbook } from './workbook';

export interface SyncResult {
  rows: number;
  pushed: number;
  conflicts: number;
  failures: number;
}

type Listener = (state: { running: boolean; result?: SyncResult; error?: string }) => void;
const listeners = new Set<Listener>();
export const onSyncState = (l: Listener) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const emit = (s: Parameters<Listener>[0]) => listeners.forEach((l) => l(s));

let running: Promise<SyncResult> | null = null;

/** Sync now; a sync already under way is joined rather than started twice. */
export function sync(trigger: string): Promise<SyncResult> {
  running ??= (async () => {
    emit({ running: true });
    const run = await startRun(trigger);
    try {
      const result = await runSync();
      await finishRun(run, { rows_seen: result.rows, pushed: result.pushed, conflicts: result.conflicts });
      emit({ running: false, result });
      return result;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await finishRun(run, { error });
      emit({ running: false, error });
      throw e;
    } finally {
      running = null;
    }
  })();
  return running;
}

export const isSyncing = () => running !== null;

interface Snapshot extends WorkbookSnapshot {
  meta: MetaEntry[];
  hasMetaTab: boolean;
}

async function readSnapshot(wb: Workbook, skip: string[]): Promise<Snapshot> {
  const { title, tabs } = await getTabs(wb.id);
  if (title !== wb.title) await saveWorkbook({ ...wb, title });
  const read = tabs.filter((t) => !skippedTab(t.title, skip));
  const metaTab = tabs.find((t) => t.title === META_TAB);
  const values = await batchGet(wb.id, [...read.map((t) => a1(t.title, 'A1:Z')), ...(metaTab ? [a1(META_TAB, 'A1:E')] : [])]);
  const byTitle = new Map(read.map((t, i) => [t.title, values[i]]));
  const grids: TabGrid[] = tabs.sort((a, b) => a.index - b.index)
    .map((t) => ({ title: t.title, sheetId: t.sheetId, values: byTitle.get(t.title) ?? [] }));
  return { id: wb.id, title, year: wb.year, tabs: grids, meta: metaTab ? parseMetaRows(values[values.length - 1]) : [],
    hasMetaTab: !!metaTab };
}

/** The dropdown rule of each expense tab's first Label cell. */
async function labelRules(book: WorkbookSnapshot, layouts: TabLayout[]): Promise<Map<string, ValidationRule>> {
  const withLabel = layouts.filter((l) => l.headerRow !== null && l.cols.category !== undefined);
  const rules = await getValidation(book.id, withLabel.map((l) => a1(l.title, `${colLetter(l.cols.category!)}${l.headerRow! + 1}`)));
  const out = new Map<string, ValidationRule>();
  withLabel.forEach((l, i) => rules[i] && out.set(l.title, rules[i]!));
  return out;
}

async function runSync(): Promise<SyncResult> {
  const preset = presetById((await getSetting('region')) ?? 'in');
  const cfg = parsingConfig(preset);
  const skip = ['Summary'];
  const pending = await pendingChanges();

  // every year with a new expense needs its workbook
  const years = new Set(pending.filter((c) => c.kind === 'add').map((c) => Number(c.draft.date.slice(0, 4))));
  for (const year of years) await ensureWorkbook(year, preset.currencyCode);
  const workbooks = await listWorkbooks();
  if (!workbooks.length) return { rows: 0, pushed: 0, conflicts: 0, failures: 0 };

  let snapshots = await Promise.all(workbooks.map((w) => readSnapshot(w, skip)));
  const before = readWorkbooks(snapshots, cfg, skip);
  const addsHome = new Map<number, string>(); // year -> the workbook new expenses go to
  for (const w of workbooks) if (!addsHome.has(w.year)) addsHome.set(w.year, w.id);

  const applied = new Set<number>();
  const conflicts = new Set<number>();
  const placed = new Map<number, { workbookId: string; tab: string; row: number }>();
  const dropdown: string[] = [];
  const written = new Set<string>();

  for (const book of snapshots) {
    const own = before.records.filter((r) => r.workbookId === book.id); // tab names repeat across workbooks
    const layouts0 = book.tabs.filter((t) => !skippedTab(t.title, skip)).map((t) => analyzeTab(t, cfg.columns, own));
    const rules = await labelRules(book, layouts0);
    for (const r of rules.values()) for (const c of dropdownChoices(r) ?? []) if (!dropdown.includes(c)) dropdown.push(c);

    const changes = pending.filter((c) =>
      c.kind === 'add' ? addsHome.get(Number(c.draft.date.slice(0, 4))) === book.id : c.workbookId === book.id);
    if (!changes.length) continue;

    // formulas show how far each tab's totals ranges reach
    const expenseTabs = layouts0.filter((l) => l.headerRow !== null);
    const formulas = await batchGet(book.id, expenseTabs.map((l) => a1(l.title, 'A1:Z')), 'FORMULA');
    const grids = book.tabs.map((t) => {
      const i = expenseTabs.findIndex((l) => l.title === t.title);
      return { ...t, formulas: i >= 0 ? formulas[i] : undefined, labelChoices: dropdownChoices(rules.get(t.title)) };
    });
    const layouts = grids.filter((t) => !skippedTab(t.title, skip)).map((t) => analyzeTab(t, cfg.columns, own));
    let nextId = Math.max(0, ...book.tabs.map((t) => t.sheetId)) + 1;
    const plan = planPush(book, layouts, before.records, changes, () => nextId++);
    // a copied month tab has its source's dropdown
    const fallbackRule = rules.values().next().value as ValidationRule | undefined;
    const ruleFor = new Map<string, ValidationRule>();
    for (const l of plan.layouts) {
      const rule = rules.get(l.title) ?? fallbackRule;
      if (rule) ruleFor.set(l.title, rule);
    }

    await batchUpdate(book.id, [...plan.requests, ...extendDropdowns(plan.layouts, ruleFor, plan.newLabels)]);
    await writeValues(book.id, plan.writes);
    plan.applied.forEach((id) => applied.add(id));
    plan.conflicts.forEach((id) => conflicts.add(id));
    plan.placed.forEach((p, id) => placed.set(id, { workbookId: book.id, ...p }));
    if (plan.requests.length || plan.writes.length) written.add(book.id);
    for (const l of plan.newLabels) if (!dropdown.includes(l)) dropdown.push(l);
  }
  await setSetting('dropdown_labels', JSON.stringify(dropdown));

  await syncMeta(snapshots);

  if (written.size) {
    snapshots = await Promise.all(snapshots.map((s) => (written.has(s.id) ? readSnapshot(workbooks.find((w) => w.id === s.id)!, skip) : s)));
  }
  const after = written.size ? readWorkbooks(snapshots, cfg, skip) : before;
  await mirror(after.records, [...applied, ...conflicts], placed, workbooks.map((w) => w.id));
  await setSetting('parse_failures', JSON.stringify(after.failures.slice(0, 200)));

  return { rows: after.records.length, pushed: applied.size, conflicts: conflicts.size, failures: after.failures.length };
}

/** Merge budgets and additional labels with every workbook's `_spendscope` tab; the newest
 * year's workbook holds the merged copy. */
async function syncMeta(snapshots: Snapshot[]): Promise<void> {
  const home = [...snapshots].sort((a, b) => b.year - a.year || a.title.localeCompare(b.title))[0];
  const remote = mergeMeta([], snapshots.flatMap((s) => s.meta)).merged;
  const m = mergeMeta(await listMeta(), remote);
  if (m.toLocal.length) await putMeta(m.toLocal);
  if (!mergeMeta(m.merged, home.meta).writeRemote) return;
  if (!m.merged.length && !home.hasMetaTab) return;
  if (!home.hasMetaTab) {
    await batchUpdate(home.id, [{ addSheet: { properties: { title: META_TAB, hidden: true } } }]);
  }
  await clearValues(home.id, [a1(META_TAB, 'A1:E')]);
  await writeValues(home.id, [{ range: a1(META_TAB, 'A1'), values: metaRows(m.merged) }], 'RAW');
}

/**
 * Make the local expenses match the Sheet. Synced rows, and the changes this sync pushed (or
 * dropped as conflicts), are replaced by what the Sheet now holds. Every other pending change
 * stays, including one made while this sync ran. Tags follow a pushed expense to its row_key.
 */
async function mirror(
  records: PulledRecord[],
  pushedIds: number[],
  placed: Map<number, { workbookId: string; tab: string; row: number }>,
  workbookIds: string[],
): Promise<void> {
  const db = await getDb();
  const byPlace = new Map(records.map((r) => [`${r.workbookId}\u0000${r.tab}\u0000${r.row}`, r]));
  const moves: [string, string][] = [];
  const stamp = now();

  await db.withExclusiveTransactionAsync(async (txn) => {
    const old = await txn.getAllAsync<{ id: number; uid: string; row_key: string | null; first_seen: string }>(
      'SELECT id, uid, row_key, first_seen FROM expenses');
    const firstSeen = new Map(old.filter((r) => r.row_key).map((r) => [r.row_key!, r.first_seen]));
    for (const [id, p] of placed) {
      const rec = byPlace.get(`${p.workbookId}\u0000${p.tab}\u0000${p.row}`);
      const uid = old.find((r) => r.id === id)?.uid;
      if (rec && uid) moves.push([uid, rec.row_key]);
    }
    await txn.runAsync("DELETE FROM expenses WHERE sync_state = 'synced'");
    for (let i = 0; i < pushedIds.length; i += 500) {
      const chunk = pushedIds.slice(i, i + 500);
      await txn.runAsync(`DELETE FROM expenses WHERE id IN (${chunk.map(() => '?').join(',')})`, ...chunk);
    }
    // pending edits and deletes keep their row; the Sheet's version of it waits until they're pushed
    const kept = new Set((await txn.getAllAsync<{ row_key: string }>('SELECT row_key FROM expenses WHERE row_key IS NOT NULL'))
      .map((r) => r.row_key));
    const insert = await txn.prepareAsync(
      `INSERT INTO expenses (uid, row_key, date, month, year, amount, category, subcategory, description, payment, extra,
         origin, first_seen, workbook_id, sheet_tab, sheet_row, sync_state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sheet', ?, ?, ?, ?, 'synced')`);
    try {
      for (const r of records) {
        if (kept.has(r.row_key) || !workbookIds.includes(r.workbookId)) continue;
        await insert.executeAsync(r.row_key, r.row_key, r.date, r.month, r.year, r.amount, r.category, r.subcategory,
          r.description, r.payment, r.extra, firstSeen.get(r.row_key) ?? stamp, r.workbookId, r.tab, r.row);
      }
    } finally {
      await insert.finalizeAsync();
    }
  });
  for (const [from, to] of moves) await moveTags(from, to);
}
