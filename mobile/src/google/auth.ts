/**
 * Google sign-in. The only scope is drive.file: the app can open the workbooks it creates and
 * the ones the user picks in the Google Picker, and nothing else in their Drive.
 */
import { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } from '@react-native-google-signin/google-signin';

import { googleConfig } from '../config';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'];

let configured = false;

export function configureGoogle(): void {
  if (configured) return;
  GoogleSignin.configure({
    scopes: SCOPES,
    webClientId: googleConfig.webClientId || undefined,
    iosClientId: googleConfig.iosClientId || undefined,
  });
  configured = true;
}

export interface Account {
  email: string;
  name: string | null;
}

/** Interactive sign-in; null if the user cancelled. */
export async function signIn(): Promise<Account | null> {
  configureGoogle();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  try {
    const res = await GoogleSignin.signIn();
    if (!isSuccessResponse(res)) return null;
    return { email: res.data.user.email, name: res.data.user.name };
  } catch (e) {
    if (isErrorWithCode(e) && (e.code === statusCodes.SIGN_IN_CANCELLED || e.code === statusCodes.IN_PROGRESS)) return null;
    throw e;
  }
}

/** The saved sign-in, without showing anything; null if there is none. */
export async function restoreSignIn(): Promise<Account | null> {
  configureGoogle();
  if (!GoogleSignin.hasPreviousSignIn()) return null;
  const res = await GoogleSignin.signInSilently();
  if (res.type !== 'success') return null;
  return { email: res.data.user.email, name: res.data.user.name };
}

export async function signOut(): Promise<void> {
  configureGoogle();
  await GoogleSignin.signOut();
}

export class SignInRequired extends Error {
  constructor() {
    super('Sign in to Google again to sync.');
  }
}

/** A current access token, refreshed by the SDK when it has expired. */
export async function accessToken(): Promise<string> {
  configureGoogle();
  if (!GoogleSignin.getCurrentUser()) {
    const restored = await restoreSignIn();
    if (!restored) throw new SignInRequired();
  }
  try {
    return (await GoogleSignin.getTokens()).accessToken;
  } catch (e) {
    if (isErrorWithCode(e) && e.code === statusCodes.SIGN_IN_REQUIRED) throw new SignInRequired();
    throw e;
  }
}

/** Forget a token Google rejected, so the next accessToken() fetches a fresh one. */
export async function dropToken(token: string): Promise<void> {
  await GoogleSignin.clearCachedAccessToken(token);
}
