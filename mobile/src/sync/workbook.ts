/** Creating and adopting the yearly workbooks in the user's Drive. */
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

import { buildTemplate, workbookTitle } from '../core/template';
import { workbookYear } from '../core/sheet';
import { Workbook, listWorkbooks, saveWorkbook } from '../db/db';
import { DriveFile, getFile, listSpreadsheets, uploadAsSheet } from '../google/api';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const TEMPLATE = require('../../assets/expenses-template.xlsx');

async function templateBytes(): Promise<Uint8Array> {
  const asset = await Asset.fromModule(TEMPLATE).downloadAsync();
  return new Uint8Array(await new File(asset.localUri ?? asset.uri).arrayBuffer());
}

const toWorkbook = (f: DriveFile, year: number): Workbook => ({ id: f.id, title: f.name, year, url: f.webViewLink ?? null });

/**
 * The workbook for `year`: an existing one the app can open (made on another device, or picked
 * earlier) named "Expenses <year>", otherwise a new one from the template.
 */
export async function ensureWorkbook(year: number, currencyCode: string): Promise<Workbook> {
  const known = (await listWorkbooks()).find((w) => w.year === year);
  if (known) return known;
  const title = workbookTitle(year);
  const existing = (await listSpreadsheets()).find((f) => f.name.trim() === title);
  const file = existing ?? (await uploadAsSheet(title, buildTemplate(await templateBytes(), year, currencyCode)));
  const wb = toWorkbook(file, year);
  await saveWorkbook(wb);
  return wb;
}

/** Workbooks the app can already open whose titles carry a year (Expenses 2026). */
export async function discoverWorkbooks(): Promise<{ file: DriveFile; year: number | null }[]> {
  return (await listSpreadsheets()).map((file) => ({ file, year: workbookYear(file.name) }))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.file.name.localeCompare(b.file.name));
}

/** Start syncing a workbook (checked in Drive first: it must still exist and be a Sheet). */
export async function adoptWorkbook(id: string, year: number): Promise<Workbook> {
  const file = await getFile(id);
  if (file.trashed) throw new Error(`“${file.name}” is in the Drive trash.`);
  const wb = toWorkbook(file, year);
  await saveWorkbook(wb);
  return wb;
}
