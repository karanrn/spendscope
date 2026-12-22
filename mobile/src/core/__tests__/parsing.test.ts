import fixture from '../../../../tests/fixtures/row_keys.json';
import { parseAmount, parseDate, toRecords, ParsingConfig } from '../parsing';
import { pyFloatStr, pyRound, pyTitle } from '../py';

describe('shared golden fixture (tests/fixtures/row_keys.json)', () => {
  it('produces the same records and row keys as the Python CLI', () => {
    const rows = fixture.rows.map((cells, i) => ({ cells: cells as (string | number)[], tab: 'Jan26', row: i + 1 }));
    const { records, skipped, failures } = toRecords(rows, fixture.config as ParsingConfig);
    const fields = Object.keys(fixture.records[0]) as (keyof (typeof records)[0])[];
    expect(records.map((r) => Object.fromEntries(fields.map((f) => [f, r[f]])))).toEqual(fixture.records);
    expect(skipped).toBe(fixture.skipped);
    expect(failures.map((f) => f.reason)).toEqual(fixture.failures);
  });

  it('remembers where each record sits in the Sheet', () => {
    const rows = fixture.rows.map((cells, i) => ({ cells: cells as (string | number)[], tab: 'Jan26', row: i + 1 }));
    const { records } = toRecords(rows, fixture.config as ParsingConfig);
    expect(records[0]).toMatchObject({ tab: 'Jan26', row: 2 });
  });
});

describe('Python semantics', () => {
  it('formats floats like str()', () => {
    expect(pyFloatStr(450)).toBe('450.0');
    expect(pyFloatStr(-200)).toBe('-200.0');
    expect(pyFloatStr(12.35)).toBe('12.35');
    expect(pyFloatStr(0.1 + 0.2)).toBe('0.30000000000000004');
  });

  it('rounds like round() on the exact binary value, ties to even', () => {
    expect(pyRound(12.345, 2)).toBe(12.35);
    expect(pyRound(2.675, 2)).toBe(2.67);
    expect(pyRound(0.125, 2)).toBe(0.12);
    expect(pyRound(0.375, 2)).toBe(0.38);
    expect(pyRound(-1.005, 2)).toBe(-1);
    expect(pyRound(99.999, 2)).toBe(100);
  });

  it('title-cases like str.title()', () => {
    expect(pyTitle('rent and bills')).toBe('Rent And Bills');
    expect(pyTitle("o'neil 2nd")).toBe("O'Neil 2Nd");
  });

  it('reads amounts in different notations', () => {
    expect(parseAmount('₹1,250.50', '₹')).toBe(1250.5);
    expect(parseAmount('Rs.99', '₹')).toBe(99);
    expect(parseAmount('(200)', '₹')).toBe(-200);
    expect(parseAmount('1.234,56 €', '€', ',')).toBe(1234.56);
    expect(parseAmount('lots', '₹')).toBeNull();
    expect(parseAmount('', '₹')).toBeNull();
  });

  it('reads dates like strptime, rejecting impossible days', () => {
    const f = ['%d/%m/%Y', '%Y-%m-%d', '%d %b %Y', '%m/%d/%y'];
    expect(parseDate('5/1/2026', f)).toBe('2026-01-05');
    expect(parseDate('2026-01-05 00:00:00', f)).toBe('2026-01-05');
    expect(parseDate('05 jan  2026', f)).toBe('2026-01-05');
    expect(parseDate('31/02/2026', f)).toBeNull();
    expect(parseDate('12/31/69', ['%m/%d/%y'])).toBe('1969-12-31');
    expect(parseDate(46027, f)).toBe('2026-01-05');
    expect(parseDate('someday', f)).toBeNull();
  });
});
