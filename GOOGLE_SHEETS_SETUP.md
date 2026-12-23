# Google Sheets Sync Setup (5 Minutes, Zero OAuth)

This connects your **2027 Fitness Tracker** React Native app directly to your Google Sheet using a private Google Apps Script webhook.

## Step 1: Import `Fitness_Tracker_2027.xlsx` into Google Sheets
1. Open [Google Sheets](https://sheets.google.com) and create a new spreadsheet.
2. Go to **File → Import → Upload** and select `Fitness_Tracker_2027.xlsx`.
3. Choose **Replace spreadsheet** and click **Import data**.
4. Confirm you see the 3 tabs: `Dashboard`, `Fitness Log`, and `Lists & Guide`.

## Step 2: Add the Webhook Script
1. In your Google Sheet, click **Extensions → Apps Script**.
2. Delete any placeholder code in `Code.gs` and paste the entire contents of `google-apps-script/Code.gs`.
3. Change `SECRET_TOKEN` on line 24 to a personal passphrase (for example, `rishi-fit-2027-x9k`).
4. Click the **Save** icon (or press `Ctrl + S`).

## Step 3: Deploy as a Web App
1. Click **Deploy → New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Set:
   - **Description:** `Fitness Tracker 2027 Sync`
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(requests are still protected by your `SECRET_TOKEN`)*
4. Click **Deploy**, authorize the script when prompted (if Google shows "App isn't verified", click **Advanced → Go to ... (unsafe)** since it's your own private script).
5. Copy the **Web app URL** (it ends in `/exec`).

## Step 4: Connect Your Android App
1. Open the **Fitness Tracker 2027** app and tap the **Settings** tab.
2. Paste your **Web App URL** and **Secret Token**.
3. Tap **Test Connection** — you should see `Connected to ... ✓`.
4. From now on, every Morning and Evening check-in merges cleanly into the matching date row in `Fitness Log` without ever touching your formulas!
