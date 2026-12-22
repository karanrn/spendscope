import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { strFromU8, unzipSync } from 'fflate';

import { buildTemplate, monthTab } from '../template';

const repo = resolve(__dirname, '../../../..');
const template = new Uint8Array(readFileSync(join(repo, 'spendscope/templates/expenses-template.xlsx')));

function python(): string | null {
  for (const p of [join(repo, '.venv/bin/python'), 'python3', 'python']) {
    try {
      execFileSync(p, ['-c', 'import openpyxl'], { cwd: repo, stdio: 'ignore' });
      return p;
    } catch {}
  }
  return null;
}

describe('buildTemplate', () => {
  const built = unzipSync(buildTemplate(template, 2027, 'USD'));
  const workbook = strFromU8(built['xl/workbook.xml']);

  it('renames every month tab for the year', () => {
    for (let m = 1; m <= 12; m++) expect(workbook).toContain(`name="${monthTab(2027, m)}"`);
    expect(workbook).not.toMatch(/name="[A-Z][a-z]{2}26"/);
  });

  it('keeps Summary formulas and the chart pointing at the renamed tabs', () => {
    const all = Object.entries(built)
      .filter(([n]) => n.endsWith('.xml'))
      .map(([, d]) => strFromU8(d))
      .join('\n');
    expect(all).toContain("'Jan27'!G4");
    expect(all).not.toContain("'Jan26'!");
    expect(Object.keys(built).some((n) => n.startsWith('xl/charts/'))).toBe(true);
  });

  it('heads the amount column with the currency code', () => {
    const shared = strFromU8(built['xl/sharedStrings.xml']);
    expect(shared).toContain('>Expense(USD)<');
    expect(shared).not.toContain('>Expense(INR)<');
  });

  it('returns the template untouched for 2026 in INR', () => {
    expect(buildTemplate(template, 2026, 'INR')).toBe(template);
  });

  const py = python();
  (py ? it : it.skip)('matches spendscope.template.write_template, XML for XML', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'tpl-')), 'Expenses 2027.xlsx');
    const code = 'import sys; from pathlib import Path; from spendscope.template import write_template; '
      + 'write_template(Path(sys.argv[1]), 2027, currency_code="USD")';
    execFileSync(py!, ['-c', code, out], { cwd: repo });
    const expected = unzipSync(new Uint8Array(readFileSync(out)));
    expect(Object.keys(built).sort()).toEqual(Object.keys(expected).sort());
    for (const name of Object.keys(expected)) expect([name, strFromU8(built[name])]).toEqual([name, strFromU8(expected[name])]);
  });
});
