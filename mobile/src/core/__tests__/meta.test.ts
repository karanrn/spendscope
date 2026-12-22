import { MetaEntry, mergeMeta, metaRows, parseMetaRows } from '../meta';

const e = (key: string, value: unknown, updated_at: string, deleted = false): MetaEntry =>
  ({ kind: 'budget', key, value: JSON.stringify(value), updated_at, deleted });

describe('mergeMeta', () => {
  it('keeps the newer entry from either side', () => {
    const local = [e('food|', { amount: 5000 }, '2026-02-01T00:00:00Z'), e('misc|', { amount: 100 }, '2026-01-01T00:00:00Z')];
    const remote = [e('food|', { amount: 4000 }, '2026-01-15T00:00:00Z'), e('misc|', { amount: 300 }, '2026-03-01T00:00:00Z')];
    const m = mergeMeta(local, remote);
    expect(m.merged.map((x) => [x.key, JSON.parse(x.value).amount])).toEqual([['food|', 5000], ['misc|', 300]]);
    expect(m.toLocal.map((x) => x.key)).toEqual(['misc|']);
    expect(m.writeRemote).toBe(true);
  });

  it('carries deletions as tombstones and needs no write when both agree', () => {
    const both = [e('food|', {}, '2026-02-01T00:00:00Z', true)];
    expect(mergeMeta(both, both)).toMatchObject({ toLocal: [], writeRemote: false });
    const m = mergeMeta(both, [e('food|', { amount: 1 }, '2026-01-01T00:00:00Z')]);
    expect(m.merged[0].deleted).toBe(true);
  });

  it('round-trips through the tab rows and ignores junk', () => {
    const entries = [e('food|', { amount: 1 }, '2026-01-01T00:00:00Z', true)];
    const rows = [...metaRows(entries), ['nonsense'], ['budget', 'x|', '{bad json', '2026', '0']];
    expect(parseMetaRows(rows)).toEqual(entries);
  });
});
