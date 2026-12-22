/**
 * App-only data synced through the hidden `_spendscope` tab: budgets and additional labels.
 * One row per entry, merged last-writer-wins on updated_at; deletions are kept as tombstones
 * so they reach the other devices. The CLI skips the tab (tabs starting with "_").
 */
import { Cell, norm } from './py';

export type MetaKind = 'budget' | 'label';

export interface MetaEntry {
  kind: MetaKind;
  key: string;
  value: string; // JSON
  updated_at: string; // ISO timestamp
  deleted: boolean;
}

export const META_HEADER = ['kind', 'key', 'value', 'updated_at', 'deleted'];

export const budgetKey = (label: string, month: string) => `${label.toLowerCase()}|${month}`;
export const labelKey = (rowKey: string, label: string) => `${rowKey}|${label.toLowerCase()}`;

/** Entries from the tab's rows; anything malformed is ignored. */
export function parseMetaRows(rows: Cell[][]): MetaEntry[] {
  const out: MetaEntry[] = [];
  for (const r of rows.slice(1)) {
    const [kind, key, value, updated, deleted] = r.map((c) => norm(c));
    if ((kind !== 'budget' && kind !== 'label') || !key || !updated) continue;
    try {
      JSON.parse(value);
    } catch {
      continue;
    }
    out.push({ kind, key, value, updated_at: updated, deleted: deleted === '1' || deleted.toLowerCase() === 'true' });
  }
  return out;
}

export const metaRows = (entries: MetaEntry[]): Cell[][] =>
  [META_HEADER, ...entries.map((e) => [e.kind, e.key, e.value, e.updated_at, e.deleted ? '1' : '0'])];

const id = (e: MetaEntry) => `${e.kind}\u0000${e.key}`;

/** Newer wins; on a tie a deletion wins, then the larger value, so every device agrees. */
function newer(a: MetaEntry, b: MetaEntry): MetaEntry {
  if (a.updated_at !== b.updated_at) return a.updated_at > b.updated_at ? a : b;
  if (a.deleted !== b.deleted) return a.deleted ? a : b;
  return a.value >= b.value ? a : b;
}

export interface MetaMerge {
  merged: MetaEntry[];
  /** Entries the local store must take from the Sheet. */
  toLocal: MetaEntry[];
  /** Whether the Sheet's copy differs from the merge and must be rewritten. */
  writeRemote: boolean;
}

export function mergeMeta(local: MetaEntry[], remote: MetaEntry[]): MetaMerge {
  const all = new Map<string, MetaEntry>();
  for (const e of [...remote, ...local]) {
    const k = id(e);
    all.set(k, all.has(k) ? newer(all.get(k)!, e) : e);
  }
  const merged = [...all.values()].sort((a, b) => (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0));
  const same = (a?: MetaEntry, b?: MetaEntry) => !!a && !!b && a.value === b.value && a.updated_at === b.updated_at && a.deleted === b.deleted;
  const localById = new Map(local.map((e) => [id(e), e]));
  const remoteById = new Map(remote.map((e) => [id(e), e]));
  return {
    merged,
    toLocal: merged.filter((e) => !same(localById.get(id(e)), e)),
    writeRemote: merged.length !== remote.length || merged.some((e) => !same(remoteById.get(id(e)), e)),
  };
}
