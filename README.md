# 2027 Fitness Tracker Suite

Everything for your 2027 fitness & habit system in one place:

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **2027 Excel Workbook** | `Fitness_Tracker_2027.xlsx` | 3-tab tracker (`Dashboard`, `Fitness Log`, `Lists & Guide`) with TDEE calibration & charts |
| **Google Sheets Webhook** | `google-apps-script/Code.gs` | Zero-OAuth Apps Script endpoint that merges daily entries into `Fitness Log` |
| **Setup Guide** | `GOOGLE_SHEETS_SETUP.md` | 5-minute guide to import the sheet and deploy the webhook |
| **React Native Android App** | `app/` | Click-first guided Morning & Evening check-in app with notifications, Health Connect steps, and automatic Google Sheets sync |

## Quick Start (Android App)

```bash
cd app
npm install
npx expo start
```

- Scan the QR code with **Expo Go** on Android to test the full UI, notifications, local history, and live Google Sheets sync right away.
- To enable **Android Health Connect** auto-steps (requires native module), build a standalone preview APK with EAS or local prebuild:
  ```bash
  npx eas-cli build -p android --profile preview
  ```
  *(or locally with Android SDK: `npx expo prebuild --platform android && npx expo run:android`)*
