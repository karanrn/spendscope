import { Preset } from '../core/presets';

/** Money in the region's locale and currency: ₹1,00,000 in en-IN, 100.000 € in de-DE. */
export function money(preset: Preset, amount: number, opts: { cents?: boolean } = {}): string {
  try {
    return new Intl.NumberFormat(preset.locale, {
      style: 'currency', currency: preset.currencyCode,
      maximumFractionDigits: opts.cents ? 2 : 0, minimumFractionDigits: opts.cents ? 2 : 0,
    }).format(amount);
  } catch {
    return `${preset.currencySymbol}${amount.toFixed(opts.cents ? 2 : 0)}`;
  }
}

/** "January 2026" for 2026-01. */
export function monthName(preset: Preset, month: string, short = false): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(preset.locale, { month: short ? 'short' : 'long', year: short ? '2-digit' : 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, 1)));
}

export function dayName(preset: Preset, iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(preset.locale, { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

/** Today as yyyy-mm-dd in the device's time zone. */
export function today(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

export const thisMonth = () => today().slice(0, 7);

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function ago(iso: string | null): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
