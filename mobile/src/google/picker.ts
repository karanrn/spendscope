/**
 * Picking existing Sheets with the Google Picker. drive.file only reaches files the app made or
 * the user picked, so this is how Sheets made by hand or used with the CLI become visible.
 * The Picker is a web API: mobile/picker/index.html (served from GitHub Pages) shows it, and
 * redirects back to spendscope://picked with the chosen file ids.
 */
import * as WebBrowser from 'expo-web-browser';

import { googleConfig } from '../config';
import { accessToken } from './auth';

export const PICKED_REDIRECT = 'spendscope://picked';

export const pickerConfigured = () => !!(googleConfig.pickerApiKey && googleConfig.pickerAppId && googleConfig.pickerUrl);

/** File ids the user picked; [] if they closed the Picker. */
export async function pickSpreadsheets(): Promise<string[]> {
  if (!pickerConfigured()) throw new Error('The Google Picker is not set up in this build (see docs/mobile-google-setup.md).');
  const token = await accessToken();
  // Everything rides in the fragment, which browsers never send to the server.
  const fragment = new URLSearchParams({
    token,
    key: googleConfig.pickerApiKey,
    appId: googleConfig.pickerAppId,
    redirect: PICKED_REDIRECT,
    query: 'Expenses',
  }).toString();
  const res = await WebBrowser.openAuthSessionAsync(`${googleConfig.pickerUrl}#${fragment}`, PICKED_REDIRECT);
  if (res.type !== 'success') return [];
  return parsePickedUrl(res.url);
}

export function parsePickedUrl(url: string): string[] {
  const hash = url.split('#')[1] ?? '';
  const ids = new URLSearchParams(hash).get('ids') ?? '';
  return ids.split(',').map((s) => s.trim()).filter((s) => /^[\w-]{10,}$/.test(s));
}
