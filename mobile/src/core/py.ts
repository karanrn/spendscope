/**
 * Small ports of Python behaviour that the CLI's parsing depends on. Row keys hash the
 * text Python produces (str(450.0) == "450.0", round() to the nearest even on exact ties),
 * so these must match it exactly. tests/fixtures/row_keys.json checks them against the CLI.
 */

export type Cell = string | number | boolean | null | undefined;

/** Python's str() for the values a spreadsheet cell can hold. */
export function pyStr(v: Cell): string {
  if (v === null || v === undefined) return 'None';
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  if (typeof v === 'number') return pyFloatStr(v);
  return v;
}

/** str(float): integral values keep a ".0" (450.0); others use the shortest round-trip form,
 * which JavaScript's String() also produces for the magnitudes amounts have. */
export function pyFloatStr(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (Number.isInteger(x) && Math.abs(x) < 1e16) return (x < 0 || Object.is(x, -0) ? '-' : '') + Math.abs(x).toFixed(1);
  return String(x);
}

/** parsing.norm: str(s or "") with runs of whitespace collapsed, trimmed. */
export function norm(s: Cell): string {
  const text = s === null || s === undefined || s === '' || s === 0 || s === false ? '' : pyStr(s);
  return text.replace(/\s+/g, ' ').trim();
}

/** parsing.header_key: "Expense (INR)" -> "expense". */
export function headerKey(value: Cell): string {
  return norm(value).replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
}

function isCased(ch: string): boolean {
  return ch.toLowerCase() !== ch.toUpperCase();
}

/** str.title(): a cased character after an uncased one is upper case, the rest lower
 * ("rent and bills" -> "Rent And Bills", "o'neil" -> "O'Neil"). */
export function pyTitle(s: string): string {
  let out = '';
  let prevCased = false;
  for (const ch of s) {
    if (isCased(ch)) {
      out += prevCased ? ch.toLowerCase() : ch.toUpperCase();
      prevCased = true;
    } else {
      out += ch;
      prevCased = false;
    }
  }
  return out;
}

/**
 * round(x, ndigits) for floats: rounds the exact binary value, with exact ties to even.
 * round(12.345, 2) == 12.35 (12.345 is stored a little above), round(0.125, 2) == 0.12.
 */
export function pyRound(x: number, ndigits: number): number {
  if (!Number.isFinite(x) || x === 0) return x;
  const neg = x < 0;
  // toFixed(100) yields the exact decimal expansion of the double for any amount-sized value.
  const exact = Math.abs(x).toFixed(100);
  const [whole, frac] = exact.split('.');
  const kept = frac.slice(0, ndigits);
  const rest = frac.slice(ndigits);
  let digits = whole + kept; // integer string scaled by 10^ndigits
  const first = rest[0];
  const tail = rest.slice(1);
  let up = false;
  if (first > '5') up = true;
  else if (first === '5') {
    up = /[1-9]/.test(tail) || Number(digits[digits.length - 1]) % 2 === 1;
  }
  if (up) digits = incrementDigits(digits);
  const scaled = digits.padStart(ndigits + 1, '0');
  const text = ndigits > 0 ? `${scaled.slice(0, -ndigits)}.${scaled.slice(-ndigits)}` : scaled;
  const result = Number(text);
  return neg ? -result : result;
}

function incrementDigits(digits: string): string {
  const arr = digits.split('');
  let i = arr.length - 1;
  while (i >= 0) {
    if (arr[i] === '9') {
      arr[i] = '0';
      i--;
    } else {
      arr[i] = String(Number(arr[i]) + 1);
      return arr.join('');
    }
  }
  return '1' + arr.join('');
}
