/**
 * The on-device database. `expenses` mirrors the CLI's table (category = Label, description =
 * Item) plus where each row sits in the Sheet and whether it still has to be pushed there.
 * Budgets and additional labels live in `meta_entries`, the same rows as the `_spendscope` tab.
 */
import * as Crypto from 'expo-crypto';
import * as SQLite from 'expo-sqlite';

import { Budget } from '../core/budgets';
import { MetaEntry, MetaKind, budgetKey, labelKey } from '../core/meta';
import { ExpenseRecord, keyBase, MISSING_LABELS } from '../core/parsing';
import { Draft, LocalChange } from '../core/sheet';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS workbooks (
  id        TEXT PRIMARY KEY,          -- Drive file id
  title     TEXT NOT NULL,
  year      INTEGER NOT NULL,
  url       TEXT,
  added_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id          INTEGER PRIMARY KEY,
  uid         TEXT NOT NULL UNIQUE,    -- row_key once synced, local:<uuid> before
  row_key     TEXT UNIQUE,             -- as the CLI computes it; NULL until in the Sheet
  date        TEXT NOT NULL,
  month       TEXT NOT NULL,
  year        INTEGER NOT NULL,
  amount      REAL NOT NULL,
  category    TEXT NOT NULL DEFAULT 'Uncategorized',
  subcategory TEXT,
  description TEXT,
  payment     TEXT,
  extra       TEXT,
  origin      TEXT NOT NULL DEFAULT 'sheet',
  first_seen  TEXT NOT NULL,
  workbook_id TEXT,
  sheet_tab   TEXT,
  sheet_row   INTEGER,
  sync_state  TEXT NOT NULL DEFAULT 'synced',  -- synced | pending_add | pending_edit | pending_delete
  synced_base TEXT                    -- keyBase() of the Sheet row this device last saw
);
CREATE INDEX IF NOT EXISTS idx_exp_month ON expenses(month);
CREATE INDEX IF NOT EXISTS idx_exp_category ON expenses(category);

CREATE TABLE IF NOT EXISTS meta_entries (
  kind       TEXT NOT NULL,           -- budget | label
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,           -- JSON
  updated_at TEXT NOT NULL,
  deleted    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, key)
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id          INTEGER PRIMARY KEY,
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  trigger     TEXT,
  rows_seen   INTEGER,
  pushed      INTEGER,
  conflicts   INTEGER,
  error       TEXT
);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** The app's database, opened once (the screens and the background sync share it). */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  dbPromise ??= (async () => {
    const db = await SQLite.openDatabaseAsync('spendscope.db');
    await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    await db.execAsync(SCHEMA);
    // Schema changes are additive: bump user_version and migrate here, as spendscope/db.py does.
    await db.execAsync('PRAGMA user_version = 1');
    return db;
  })();
  return dbPromise;
}

export const now = () => new Date().toISOString();

// ------------------------------------------------------------------------------ settings

export async function getSetting(key: string): Promise<string | null> {
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  const db = await getDb();
  if (value === null) await db.runAsync('DELETE FROM settings WHERE key = ?', key);
  else await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

// ----------------------------------------------------------------------------- workbooks

export interface Workbook {
  id: string;
  title: string;
  year: number;
  url: string | null;
}

export const listWorkbooks = async () =>
  (await getDb()).getAllAsync<Workbook>('SELECT id, title, year, url FROM workbooks ORDER BY year, title');

export async function saveWorkbook(w: Workbook): Promise<void> {
  await (await getDb()).runAsync(
    `INSERT INTO workbooks (id, title, year, url, added_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, year = excluded.year, url = excluded.url`,
    w.id, w.title, w.year, w.url, now());
}

/** Stop syncing a workbook: forget it and its expenses (the Sheet itself is untouched). */
export async function removeWorkbook(id: string): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM expenses WHERE workbook_id = ? AND sync_state = 'synced'", id);
    await db.runAsync('DELETE FROM workbooks WHERE id = ?', id);
  });
}

// ------------------------------------------------------------------------------ expenses

export interface Expense {
  uid: string;
  row_key: string | null;
  date: string;
  month: string;
  amount: number;
  category: string;
  description: string | null;
  sync_state: string;
  workbook_id: string | null;
  sheet_tab: string | null;
  sheet_row: number | null;
}

const COLS = 'uid, row_key, date, month, amount, category, description, sync_state, workbook_id, sheet_tab, sheet_row';
const VISIBLE = "sync_state != 'pending_delete'";

export interface ExpenseFilter {
  month?: string; // yyyy-mm
  label?: string;
  tag?: string; // an additional label
  unlabeled?: boolean;
  search?: string;
}

export async function findExpenses(f: ExpenseFilter = {}): Promise<Expense[]> {
  const where = [VISIBLE];
  const args: (string | number)[] = [];
  if (f.month) {
    where.push('month = ?');
    args.push(f.month);
  }
  if (f.label) {
    where.push('category = ? COLLATE NOCASE');
    args.push(f.label);
  }
  if (f.unlabeled) {
    where.push(`category IN (${MISSING_LABELS.map(() => '?').join(', ')})`);
    args.push(...MISSING_LABELS);
  }
  if (f.search) {
    where.push('(description LIKE ? OR category LIKE ?)');
    args.push(`%${f.search}%`, `%${f.search}%`);
  }
  if (f.tag) {
    where.push(`uid IN (SELECT json_extract(value, '$.row') FROM meta_entries
                 WHERE kind = 'label' AND deleted = 0 AND json_extract(value, '$.label') = ? COLLATE NOCASE)`);
    args.push(f.tag);
  }
  return (await getDb()).getAllAsync<Expense>(
    `SELECT ${COLS} FROM expenses WHERE ${where.join(' AND ')} ORDER BY date DESC, id DESC LIMIT 2000`, ...args);
}

export const getExpense = async (uid: string) =>
  (await getDb()).getFirstAsync<Expense>(`SELECT ${COLS} FROM expenses WHERE uid = ?`, uid);

/** Months with expenses, newest first. */
export const listMonths = async () =>
  (await (await getDb()).getAllAsync<{ month: string }>(`SELECT DISTINCT month FROM expenses WHERE ${VISIBLE} ORDER BY month DESC`))
    .map((r) => r.month);

export async function monthTotals(months: number): Promise<{ month: string; total: number }[]> {
  return (await getDb()).getAllAsync<{ month: string; total: number }>(
    `SELECT month, SUM(amount) AS total FROM expenses WHERE ${VISIBLE} GROUP BY month ORDER BY month DESC LIMIT ?`, months);
}

export async function spendByLabel(month: string): Promise<Map<string, number>> {
  const rows = await (await getDb()).getAllAsync<{ category: string; total: number }>(
    `SELECT category, SUM(amount) AS total FROM expenses WHERE ${VISIBLE} AND month = ? GROUP BY category COLLATE NOCASE ORDER BY total DESC`, month);
  return new Map(rows.map((r) => [r.category, r.total]));
}

/** Labels for the picker: the Sheet's dropdown values, then any other Label in use. */
export async function labelChoices(): Promise<string[]> {
  const dropdown: string[] = JSON.parse((await getSetting('dropdown_labels')) ?? '[]');
  const used = (await (await getDb()).getAllAsync<{ category: string }>(
    'SELECT category FROM expenses GROUP BY category COLLATE NOCASE ORDER BY COUNT(*) DESC')).map((r) => r.category);
  const out: string[] = [];
  for (const l of [...dropdown, ...used]) {
    if (!MISSING_LABELS.includes(l) && !out.some((o) => o.toLowerCase() === l.toLowerCase())) out.push(l);
  }
  return out;
}

/** Items typed before, most used first, for autocomplete. */
export async function itemSuggestions(prefix: string): Promise<{ description: string; category: string }[]> {
  if (!prefix.trim()) return [];
  return (await getDb()).getAllAsync<{ description: string; category: string }>(
    `SELECT description, category FROM expenses WHERE description LIKE ? GROUP BY description COLLATE NOCASE
     ORDER BY COUNT(*) DESC LIMIT 5`, `${prefix.trim()}%`);
}

const cleanDraft = (d: Draft): Draft => ({
  date: d.date,
  amount: Math.round(d.amount * 100) / 100,
  category: d.category.trim(),
  description: d.description.replace(/\s+/g, ' ').trim(),
});

export async function addExpense(draft: Draft): Promise<string> {
  const d = cleanDraft(draft);
  const uid = `local:${Crypto.randomUUID()}`;
  await (await getDb()).runAsync(
    `INSERT INTO expenses (uid, date, month, year, amount, category, description, origin, first_seen, sync_state)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'sheet', ?, 'pending_add')`,
    uid, d.date, d.date.slice(0, 7), Number(d.date.slice(0, 4)), d.amount, d.category || 'Uncategorized', d.description, now());
  return uid;
}

/** Edit an expense. A synced one becomes pending_edit, remembering what the Sheet row held. */
export async function updateExpense(uid: string, draft: Draft): Promise<void> {
  const db = await getDb();
  const d = cleanDraft(draft);
  const row = await db.getFirstAsync<ExpenseRecord & { sync_state: string; synced_base: string | null }>(
    'SELECT * FROM expenses WHERE uid = ?', uid);
  if (!row) return;
  const state = row.sync_state === 'pending_add' ? 'pending_add' : 'pending_edit';
  const base = row.sync_state === 'synced' ? keyBase(row) : row.synced_base;
  await db.runAsync(
    `UPDATE expenses SET date = ?, month = ?, year = ?, amount = ?, category = ?, description = ?, sync_state = ?, synced_base = ?
     WHERE uid = ?`,
    d.date, d.date.slice(0, 7), Number(d.date.slice(0, 4)), d.amount, d.category || 'Uncategorized', d.description, state, base, uid);
}

export async function deleteExpense(uid: string): Promise<void> {
  const db = await getDb();
  const row = await db.getFirstAsync<ExpenseRecord & { sync_state: string; synced_base: string | null }>(
    'SELECT * FROM expenses WHERE uid = ?', uid);
  if (!row) return;
  if (row.sync_state === 'pending_add') await db.runAsync('DELETE FROM expenses WHERE uid = ?', uid);
  else {
    const base = row.sync_state === 'synced' ? keyBase(row) : row.synced_base;
    await db.runAsync("UPDATE expenses SET sync_state = 'pending_delete', synced_base = ? WHERE uid = ?", base, uid);
  }
}

export async function pendingChanges(): Promise<(LocalChange & { uid: string; workbookId: string | null })[]> {
  const rows = await (await getDb()).getAllAsync<{
    id: number; uid: string; sync_state: string; date: string; amount: number; category: string; description: string | null;
    workbook_id: string | null; sheet_tab: string | null; sheet_row: number | null; synced_base: string | null;
  }>("SELECT * FROM expenses WHERE sync_state != 'synced' ORDER BY id");
  return rows.map((r) => ({
    id: r.id,
    uid: r.uid,
    workbookId: r.workbook_id,
    kind: r.sync_state === 'pending_add' ? 'add' : r.sync_state === 'pending_edit' ? 'edit' : 'delete',
    draft: { date: r.date, amount: r.amount, category: MISSING_LABELS.includes(r.category) ? '' : r.category, description: r.description ?? '' },
    tab: r.sheet_tab ?? undefined,
    row: r.sheet_row ?? undefined,
    syncedBase: r.synced_base ?? undefined,
  }));
}

export async function pendingCount(): Promise<number> {
  const r = await (await getDb()).getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM expenses WHERE sync_state != 'synced'");
  return r?.n ?? 0;
}

// ------------------------------------------------------------------- budgets and labels

export async function listMeta(kind?: MetaKind): Promise<MetaEntry[]> {
  const rows = await (await getDb()).getAllAsync<{ kind: MetaKind; key: string; value: string; updated_at: string; deleted: number }>(
    kind ? 'SELECT * FROM meta_entries WHERE kind = ?' : 'SELECT * FROM meta_entries', ...(kind ? [kind] : []));
  return rows.map((r) => ({ ...r, deleted: !!r.deleted }));
}

export async function putMeta(entries: MetaEntry[]): Promise<void> {
  const db = await getDb();
  for (const e of entries) {
    await db.runAsync(
      `INSERT INTO meta_entries (kind, key, value, updated_at, deleted) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(kind, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, deleted = excluded.deleted`,
      e.kind, e.key, e.value, e.updated_at, e.deleted ? 1 : 0);
  }
}

export async function listBudgets(): Promise<Budget[]> {
  return (await listMeta('budget')).filter((e) => !e.deleted).map((e) => JSON.parse(e.value) as Budget)
    .sort((a, b) => a.label.localeCompare(b.label) || a.month.localeCompare(b.month));
}

/** budgets set / remove (amount null) for a Label, for every month ('') or one yyyy-mm. */
export async function setBudget(label: string, month: string, amount: number | null): Promise<void> {
  const value = JSON.stringify({ label: label.trim(), month, amount: amount ?? 0 });
  await putMeta([{ kind: 'budget', key: budgetKey(label.trim(), month), value, updated_at: now(), deleted: amount === null }]);
}

/** Additional labels (tags) of an expense, keyed by its uid (its row_key once synced). */
export async function tagsOf(uid: string): Promise<string[]> {
  const rows = await (await getDb()).getAllAsync<{ value: string }>(
    "SELECT value FROM meta_entries WHERE kind = 'label' AND deleted = 0 AND json_extract(value, '$.row') = ?", uid);
  return rows.map((r) => JSON.parse(r.value).label as string).sort();
}

export async function allTags(): Promise<string[]> {
  const rows = await (await getDb()).getAllAsync<{ label: string }>(
    `SELECT json_extract(value, '$.label') AS label FROM meta_entries WHERE kind = 'label' AND deleted = 0
     GROUP BY label COLLATE NOCASE ORDER BY label`);
  return rows.map((r) => r.label);
}

export async function setTag(uid: string, label: string, on: boolean): Promise<void> {
  const clean = label.replace(/\s+/g, ' ').trim();
  if (!clean) return;
  await putMeta([{ kind: 'label', key: labelKey(uid, clean), value: JSON.stringify({ row: uid, label: clean }), updated_at: now(), deleted: !on }]);
}

/** Move tags from one row identity to another (a pushed expense gets its row_key). */
export async function moveTags(from: string, to: string): Promise<void> {
  if (from === to) return;
  const entries = (await listMeta('label')).filter((e) => !e.deleted && JSON.parse(e.value).row === from);
  const stamp = now();
  await putMeta(entries.flatMap((e) => {
    const { label } = JSON.parse(e.value);
    return [
      { ...e, updated_at: stamp, deleted: true },
      { kind: 'label' as const, key: labelKey(to, label), value: JSON.stringify({ row: to, label }), updated_at: stamp, deleted: false },
    ];
  }));
}

// ----------------------------------------------------------------------------- sync log

export async function startRun(trigger: string): Promise<number> {
  const r = await (await getDb()).runAsync('INSERT INTO sync_runs (started_at, trigger) VALUES (?, ?)', now(), trigger);
  return r.lastInsertRowId;
}

export async function finishRun(id: number, r: { rows_seen?: number; pushed?: number; conflicts?: number; error?: string | null }) {
  await (await getDb()).runAsync(
    'UPDATE sync_runs SET finished_at = ?, rows_seen = ?, pushed = ?, conflicts = ?, error = ? WHERE id = ?',
    now(), r.rows_seen ?? null, r.pushed ?? null, r.conflicts ?? null, r.error ?? null, id);
}

export const lastRun = async () =>
  (await getDb()).getFirstAsync<{ started_at: string; finished_at: string | null; error: string | null; pushed: number | null; conflicts: number | null }>(
    'SELECT * FROM sync_runs WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1');

export async function lastSuccessAt(): Promise<string | null> {
  const r = await (await getDb()).getFirstAsync<{ finished_at: string }>(
    'SELECT finished_at FROM sync_runs WHERE finished_at IS NOT NULL AND error IS NULL ORDER BY id DESC LIMIT 1');
  return r?.finished_at ?? null;
}
