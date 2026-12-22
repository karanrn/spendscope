# Google setup for the mobile app

This is for whoever builds and publishes the SpendScope app: the maintainer, or anyone building their own copy. People who install the app don't do any of this. They tap **Sign in with Google** and that's all.

The app uses a single OAuth scope, `https://www.googleapis.com/auth/drive.file`. With it the app can open only the Sheets it creates and the ones the user picks in the Google Picker. Google classes `drive.file` as **non-sensitive**, so publishing needs brand verification but no security assessment.

You end up with five values. Put them in `mobile/.env.local` (copy `mobile/.env.example`). For EAS builds, set them as EAS environment variables.

| Variable | What it is |
|---|---|
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | OAuth client of type *Web application*, which the sign-in library uses on Android |
| `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | OAuth client of type *iOS* |
| `EXPO_PUBLIC_GOOGLE_PROJECT_NUMBER` | The Cloud project's number (the Picker's app ID) |
| `EXPO_PUBLIC_GOOGLE_PICKER_API_KEY` | An API key that only the picker page may use |
| `EXPO_PUBLIC_PICKER_URL` | Where the picker page is served, ending in `/picker/` |

None of these is a secret: they ship inside the app. The restrictions below make them useless anywhere else.

## 1. Project and APIs

1. Create a project at [console.cloud.google.com](https://console.cloud.google.com/). Note its **project number** on the dashboard.
2. Enable the **Google Drive API**, the **Google Sheets API** and the **Google Picker API**.

## 2. Consent screen (Google Auth Platform)

1. **Branding**: the app name (SpendScope), a support email, a logo, the home page (the GitHub repository) and a privacy policy URL. The policy must say that the app reads and writes only the user's chosen Sheets, directly between the device and Google, and that no data reaches the maintainer.
2. **Audience**: *External*. While the app is in **Testing**, only listed test users can sign in, and their sign-in expires after 7 days.
3. **Data access**: add only `.../auth/drive.file`. Adding any other Drive scope makes the app sensitive or restricted, and it would then need Google's review or a paid security assessment.
4. **Publish** the app and submit it for brand verification. With only non-sensitive scopes, this is usually quick.

## 3. OAuth clients

Create these under **Clients**:

- **Web application**: no redirect URIs needed. Its ID goes in `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
- **Android**: one client for each signing certificate. Each one has the package name `io.github.karanrn.spendscope` (or your `SPENDSCOPE_APP_ID`) and that certificate's SHA-1:
  - the debug keystore, for `npx expo run:android`:
    `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android`
  - the EAS upload key: `npx eas-cli@latest credentials`, Android, then the build profile
  - the Play app-signing key, for Play installs: Play Console, then **Test and release**, **App integrity**

  A package name plus SHA-1 pair can be registered in only one Cloud project, so a fork needs its own package name.
- **iOS**: the bundle ID `io.github.karanrn.spendscope`. Its ID goes in `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. `app.config.ts` derives the sign-in URL scheme from it, so there's nothing to edit in Xcode.

## 4. The picker page

`drive.file` can't open a Sheet the user made by hand or used with the CLI until they pick it in the Google Picker. The Picker is a web API, so the app opens `mobile/picker/index.html` in the system's in-app browser and reads the chosen file IDs from the redirect back to `spendscope://picked`.

1. In the repository, set **Settings → Pages → Source** to *GitHub Actions*. The `picker page` workflow (`.github/workflows/pages.yml`) publishes the page at `https://<owner>.github.io/<repo>/picker/` whenever it changes. That URL goes in `EXPO_PUBLIC_PICKER_URL`.
2. Create an **API key** and give it two restrictions:
   - **Websites**: `https://<owner>.github.io/*`
   - **API restrictions**: Google Picker API only

   Its value goes in `EXPO_PUBLIC_GOOGLE_PICKER_API_KEY`.
3. `EXPO_PUBLIC_GOOGLE_PROJECT_NUMBER` is the project number from step 1. A picked file is shared with the app only when the Picker's app ID matches the project the OAuth clients belong to.

The page receives the user's access token in the URL fragment, which browsers never send to a server. It removes the token from the address bar straight away and keeps nothing. If the Picker values are empty, the app hides its "Choose existing Sheets" buttons and everything else still works.

## 5. Build

```bash
cd mobile
cp .env.example .env.local      # fill in the values above
npm ci
npx expo run:android            # or run:ios; a development build on a device or emulator
```

For an APK to install from GitHub Releases, see section 6. For store builds, use `npx eas-cli@latest build --profile production` with the same variables set in EAS.

## 6. Android releases on GitHub

`.github/workflows/mobile-release.yml` builds a signed APK and attaches it to a GitHub Release when you push a `mobile-v*` tag. It builds with Gradle on the GitHub runner, so no Expo account is needed. The CLI keeps its own `v*` tags.

**Once: the release key.** Make a key, keep it somewhere safe, and back it up:

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore spendscope-release.jks -alias spendscope \
  -keyalg RSA -keysize 4096 -validity 10000
keytool -list -v -keystore spendscope-release.jks -alias spendscope   # note the SHA-1
```

Every update has to be signed with this same key. Android refuses to install an APK signed with a different key over the existing app, so losing the key means users must uninstall (and lose unsynced expenses) before they can update. `*.jks` is gitignored; never commit the key.

1. Register the key's **SHA-1** as an Android OAuth client (section 3). Without it, sign-in in the released APK fails with `DEVELOPER_ERROR`.
2. Add the **repository secrets** (Settings → Secrets and variables → Actions):
   ```bash
   base64 -w0 spendscope-release.jks | gh secret set ANDROID_KEYSTORE_BASE64
   gh secret set ANDROID_KEYSTORE_PASSWORD
   gh secret set ANDROID_KEY_ALIAS          # spendscope
   gh secret set ANDROID_KEY_PASSWORD       # the same as the keystore password for a PKCS12 key
   ```
3. Add the five `EXPO_PUBLIC_*` values from the table at the top as **repository variables** (`gh variable set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, …). They are baked into the app at build time.

**Each release:**

```bash
# bump "version" in mobile/package.json (1.2.3 becomes versionCode 10203, so it only goes up), then
git tag mobile-v0.1.0 && git push origin mobile-v0.1.0
```

The workflow checks that the tag matches `mobile/package.json`, runs the typecheck and the tests, builds the APK for arm phones and signs it. It then publishes `SpendScope-<version>.apk` with a SHA-256 checksum and the certificate's SHA-1 in the release notes. The build takes about 15–20 minutes.

**EAS builds** (`mobile/eas.json`) are for your own testing and for the stores:
- `development`: a development client APK or iOS build, for `npx expo start`.
- `preview`: an installable APK shared by link.
- `production`: a Play Store app bundle.

To use them, run `npx eas-cli@latest init` and set `EAS_PROJECT_ID` to the project ID it prints. Set the `EXPO_PUBLIC_*` values with `eas env:create`, because EAS doesn't upload `.env.local`. EAS keeps its own signing key unless you give it this one, so register that key's SHA-1 too (`eas credentials`).

## Checking it works

Use a test account that is listed as a test user while the app is in Testing:

1. Complete onboarding with **Create "Expenses YYYY"**. The Sheet appears in Drive with the Summary chart, the month tabs and the Label dropdown.
2. Add an expense and tap **Sync now**. It appears in its month tab, and that month's total updates.
3. Make a workbook with `python -m spendscope template --year 2025`, upload it to Drive and open it as a Google Sheet. Then use **Settings → Add existing Sheets from Drive…** to add it. Its rows show up in the app.
4. Run the CLI's `sync` (with the `gsheet_api` source) against the same account. The app's rows import without duplicates, and the `_spendscope` tab is ignored.
