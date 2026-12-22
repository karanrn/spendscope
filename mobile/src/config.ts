import Constants from 'expo-constants';

interface GoogleConfig {
  webClientId: string;
  iosClientId: string;
  pickerAppId: string;
  pickerApiKey: string;
  pickerUrl: string;
}

export const googleConfig = (Constants.expoConfig?.extra?.google ?? {}) as GoogleConfig;

/** Sync on opening the app when the last sync is older than this. */
export const AUTO_SYNC_AFTER_MS = 30 * 60 * 1000;
/** The background sync: about once a day (the OS picks the moment). */
export const BACKGROUND_INTERVAL_MINUTES = 24 * 60;
