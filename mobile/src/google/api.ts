/**
 * Drive v3 and Sheets v4 over fetch. Every call carries the user's token; a 401 retries once
 * with a fresh token, and rate limits / server errors back off and retry twice.
 */
import { toBase64 } from '../core/base64';
import { Cell } from '../core/py';
import { ValidationRule, ValueWrite } from '../core/sheet';
import { accessToken, dropToken } from './auth';

const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export class GoogleApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call<T>(url: string, init: RequestInit = {}, attempt = 0, retried401 = false): Promise<T> {
  const token = await accessToken();
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (res.status === 401 && !retried401) {
    await dropToken(token);
    return call<T>(url, init, attempt, true);
  }
  if ((res.status === 429 || res.status >= 500) && attempt < 2) {
    await sleep(1000 * 2 ** attempt + Math.random() * 500);
    return call<T>(url, init, attempt + 1, retried401);
  }
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      message = body?.error?.message ?? message;
    } catch {}
    throw new GoogleApiError(res.status, message);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

// ---------------------------------------------------------------------------------- Drive

export interface DriveFile {
  id: string;
  name: string;
  webViewLink?: string;
  trashed?: boolean;
  mimeType?: string;
}

const FILE_FIELDS = 'id,name,webViewLink,trashed,mimeType';

/** Spreadsheets the app can open: the ones it made, and the ones picked in the Picker. */
export async function listSpreadsheets(): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken = '';
  do {
    const q = encodeURIComponent(`mimeType='${SHEET_MIME}' and trashed=false`);
    const page = await call<{ files: DriveFile[]; nextPageToken?: string }>(
      `${DRIVE}/files?q=${q}&pageSize=200&fields=nextPageToken,files(${FILE_FIELDS})${pageToken ? `&pageToken=${pageToken}` : ''}`);
    files.push(...page.files);
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return files;
}

export const getFile = (id: string) => call<DriveFile>(`${DRIVE}/files/${encodeURIComponent(id)}?fields=${FILE_FIELDS}`);

/** Upload an xlsx and convert it to a Google Sheet named `title`. */
export async function uploadAsSheet(title: string, xlsx: Uint8Array): Promise<DriveFile> {
  const boundary = `spendscope-${Date.now().toString(36)}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify({ name: title, mimeType: SHEET_MIME }),
    `--${boundary}`,
    `Content-Type: ${XLSX_MIME}`,
    'Content-Transfer-Encoding: base64',
    '',
    toBase64(xlsx),
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return call<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
}

// --------------------------------------------------------------------------------- Sheets

export interface SheetProps {
  sheetId: number;
  title: string;
  index: number;
  hidden?: boolean;
}

export async function getTabs(id: string): Promise<{ title: string; tabs: SheetProps[] }> {
  const res = await call<{ properties: { title: string }; sheets: { properties: SheetProps }[] }>(
    `${SHEETS}/${encodeURIComponent(id)}?fields=properties.title,sheets.properties(sheetId,title,index,hidden)`);
  return { title: res.properties.title, tabs: res.sheets.map((s) => s.properties) };
}

export type Render = 'FORMATTED_VALUE' | 'FORMULA';

/** Cell values of each range, as rows (FORMATTED_VALUE is what the CLI's get_all_values reads). */
export async function batchGet(id: string, ranges: string[], render: Render = 'FORMATTED_VALUE'): Promise<Cell[][][]> {
  if (!ranges.length) return [];
  const params = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const res = await call<{ valueRanges: { values?: Cell[][] }[] }>(
    `${SHEETS}/${encodeURIComponent(id)}/values:batchGet?${params}&majorDimension=ROWS&valueRenderOption=${render}`);
  return res.valueRanges.map((v) => v.values ?? []);
}

/** The data-validation rule of one cell per range (the first Label cell of each tab). */
export async function getValidation(id: string, ranges: string[]): Promise<(ValidationRule | null)[]> {
  if (!ranges.length) return [];
  const params = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&');
  const res = await call<{ sheets: { data?: { rowData?: { values?: { dataValidation?: ValidationRule }[] }[] }[] }[] }>(
    `${SHEETS}/${encodeURIComponent(id)}?${params}&fields=sheets(data(rowData(values(dataValidation))))`);
  return res.sheets.map((s) => s.data?.[0]?.rowData?.[0]?.values?.[0]?.dataValidation ?? null);
}

export async function batchUpdate(id: string, requests: object[]): Promise<void> {
  if (requests.length) await call(`${SHEETS}/${encodeURIComponent(id)}:batchUpdate`, json({ requests }));
}

export async function writeValues(id: string, data: ValueWrite[], input: 'USER_ENTERED' | 'RAW' = 'USER_ENTERED'): Promise<void> {
  if (!data.length) return;
  await call(`${SHEETS}/${encodeURIComponent(id)}/values:batchUpdate`, json({ valueInputOption: input, data }));
}

export async function clearValues(id: string, ranges: string[]): Promise<void> {
  if (ranges.length) await call(`${SHEETS}/${encodeURIComponent(id)}/values:batchClear`, json({ ranges }));
}
