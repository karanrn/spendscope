/** Port of spendscope/scaffold.py PRESETS: currency, number and date conventions per region. */
import { ParsingConfig } from './parsing';

// The CLI's default [parsing] date_formats (config.example.toml); presets may replace them.
const DAY_FIRST = ['%d/%m/%Y', '%d-%m-%Y', '%Y-%m-%d', '%d/%m/%y', '%d-%b-%Y', '%d %b %Y', '%m/%d/%Y'];

export interface Preset {
  id: string;
  name: string;
  currencySymbol: string;
  currencyCode: string;
  decimalSeparator: '.' | ',';
  locale: string;
  dateFormats: string[];
}

export const PRESETS: Preset[] = [
  { id: 'in', name: 'India (₹, 1,00,000, day first)', currencySymbol: '₹', currencyCode: 'INR',
    decimalSeparator: '.', locale: 'en-IN', dateFormats: DAY_FIRST },
  { id: 'us', name: 'United States ($, 100,000, month first)', currencySymbol: '$', currencyCode: 'USD',
    decimalSeparator: '.', locale: 'en-US', dateFormats: ['%m/%d/%Y', '%m/%d/%y', '%Y-%m-%d', '%m-%d-%Y', '%b %d, %Y'] },
  { id: 'uk', name: 'United Kingdom (£, 100,000, day first)', currencySymbol: '£', currencyCode: 'GBP',
    decimalSeparator: '.', locale: 'en-GB', dateFormats: DAY_FIRST },
  { id: 'eu', name: 'Euro area (€, 100.000,00, day first)', currencySymbol: '€', currencyCode: 'EUR',
    decimalSeparator: ',', locale: 'de-DE', dateFormats: ['%d.%m.%Y', '%d.%m.%y', '%d/%m/%Y', '%Y-%m-%d', '%d-%m-%Y'] },
];

export const presetById = (id: string): Preset => PRESETS.find((p) => p.id === id) ?? PRESETS[0];

/** The CLI's default [columns], as the template lays them out. */
export const DEFAULT_COLUMNS = { date: 'Date', amount: 'Expense', description: 'Item', category: 'Label' };

export function parsingConfig(p: Preset): ParsingConfig {
  return {
    columns: DEFAULT_COLUMNS,
    parsing: { date_formats: p.dateFormats, currency_symbol: p.currencySymbol, currency_code: p.currencyCode,
      decimal_separator: p.decimalSeparator },
  };
}
