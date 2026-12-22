import { ConfigContext, ExpoConfig } from 'expo/config';

import pkg from './package.json';

// Google OAuth client IDs come from the environment (see docs/mobile-google-setup.md), so a fork
// or a self-built copy can use its own Google Cloud project without editing this file.
const env = process.env;
const iosClientId = env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';
// The iOS sign-in redirect is the client ID reversed: com.googleusercontent.apps.<id>
const iosUrlScheme = iosClientId
  ? `com.googleusercontent.apps.${iosClientId.replace(/\.apps\.googleusercontent\.com$/, '')}`
  : 'com.googleusercontent.apps.unset';
const appId = env.SPENDSCOPE_APP_ID ?? 'io.github.karanrn.spendscope';

// package.json's version is the app's single version source (the release workflow checks the
// mobile-v* tag against it). Android also needs an increasing integer: 1.2.3 -> 10203.
const version = pkg.version;
const [major, minor, patch] = version.split('.').map(Number);
const versionCode = major * 10000 + minor * 100 + patch;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'SpendScope',
  slug: 'spendscope',
  scheme: 'spendscope',
  version,
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: appId, buildNumber: String(versionCode), supportsTablet: true },
  android: {
    package: appId,
    versionCode,
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    'expo-background-task',
    'expo-web-browser',
    'expo-asset',
    ['@react-native-google-signin/google-signin', { iosUrlScheme }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    // set by `eas init`; only EAS builds need it (the GitHub release workflow builds without EAS)
    ...(env.EAS_PROJECT_ID ? { eas: { projectId: env.EAS_PROJECT_ID } } : {}),
    google: {
      webClientId: env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '',
      iosClientId,
      // Picker: the Cloud project number, an API key restricted to the picker page's origin, and that page
      pickerAppId: env.EXPO_PUBLIC_GOOGLE_PROJECT_NUMBER ?? '',
      pickerApiKey: env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY ?? '',
      pickerUrl: env.EXPO_PUBLIC_PICKER_URL ?? 'https://karanrn.github.io/spendscope/picker/',
    },
  },
});
