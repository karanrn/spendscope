/**
 * Port of spendscope/template.py: the yearly workbook for any year. The bundled template is
 * the 2026 workbook (Summary + Jan26 … Dec26); another year renames the tabs inside the
 * xlsx's XML, so formulas, the Summary chart and the Label dropdown carry over. Uploading the
 * result to Drive with conversion gives the user a native Google Sheet.
 */
import { strFromU8, strToU8, unzipSync, zipSync, Zippable } from 'fflate';

import { SpendScopeError } from './parsing';

export const TEMPLATE_YEAR = 2026;
const MONTH_TAB = new RegExp(`\\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)${TEMPLATE_YEAR % 100}\\b`, 'g');
export const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The workbook title the CLI looks for by default (spreadsheet_title_pattern). */
export const workbookTitle = (year: number) => `Expenses ${year}`;
export const WORKBOOK_TITLE_RE = /^Expenses (\d{4})$/;

/** The month tab name the template uses: Jan26 for January 2026. */
export const monthTab = (year: number, month: number) => `${MONTH_ABBR[month - 1]}${String(year % 100).padStart(2, '0')}`;

/** The amount column's heading for a currency: Expense(INR). */
export function amountHeader(currencyCode: string): string {
  const code = (currencyCode || '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
  return code ? `Expense(${code})` : 'Expense';
}

/** write_template: the template xlsx bytes for `year`, with the amount column headed for `currencyCode`. */
export function buildTemplate(template: Uint8Array, year: number, currencyCode = 'INR'): Uint8Array {
  if (!(year >= 1900 && year <= 9999)) throw new SpendScopeError(`Year must be between 1900 and 9999, not ${year}`);
  const suffix = String(year % 100).padStart(2, '0');
  const header = amountHeader(currencyCode);
  const entries = unzipSync(template);
  if (year === TEMPLATE_YEAR && header === 'Expense(INR)') return template;
  const out: Zippable = {};
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('.xml') || name.endsWith('.rels')) {
      const text = strFromU8(data)
        .replace(MONTH_TAB, (_m, mon: string) => mon + suffix)
        .split('>Expense(INR)<').join(`>${header}<`);
      out[name] = strToU8(text);
    } else out[name] = data;
  }
  return zipSync(out, { level: 6 });
}
