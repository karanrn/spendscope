// Copies the CLI's workbook template into the app's assets, so there is one source of truth:
// spendscope/templates/expenses-template.xlsx. The copy is gitignored.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../spendscope/templates/expenses-template.xlsx');
const dst = resolve(here, '../assets/expenses-template.xlsx');
mkdirSync(dirname(dst), { recursive: true });
copyFileSync(src, dst);
