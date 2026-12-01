# Connect AMS to School Google Account & Deploy Free on Vercel

This architecture keeps your **source code & hosting** on your personal GitHub/Vercel account while keeping **all live school records and automatic backups** safely inside the dedicated **School Google Account**.

---

## Part 1 — Setup in the School Google Account (Database + Auto Backups)

1. Sign in to the **School Google Account** (for example `amsmodelschool@gmail.com`).
2. Open [Google Sheets](https://sheets.google.com) and create a **Blank spreadsheet**.
3. Name it **AMS Model School Records**.
4. In the spreadsheet menu, click **Extensions → Apps Script**.
5. Delete any starter code in `Code.gs`, paste the full contents of `backend/Code.gs`, and click **Save**.
6. Using the function selector dropdown at the top of Apps Script, run these functions in order (approve Google permissions when prompted):
   - `setupSchoolSheets` (creates all tabs: `Families`, `Students`, `Fee_Structure`, `Settings`, `Monthly_Billing`, `Payments`, `Subjects_Config`, `Marks`, `Users`, `Activity_History`)
   - `seedFeeStructure` (loads default class fee rates)
   - `setupOwner` (enter the Owner display name and a 10+ character password)
   - `createAdmin` (enter the staff Admin display name and a 10+ character password)
   - `enableDailyAutoBackup` (creates the **`AMS School Backups`** folder in Google Drive and automatically saves a daily snapshot every night at 11 PM)
7. Deploy the backend Web App:
   - Click **Deploy → New deployment** → Gear icon → **Web app**
   - **Execute as:** `Me` (the School Google Account)
   - **Who has access:** `Anyone` (the sheet itself remains completely private; the app checks login tokens & roles)
   - Click **Deploy** and copy the **Web app URL** ending in `/exec`.

---

## Part 2 — Deploy Free Forever on Vercel (Using Your Personal GitHub Account)

1. Sign in to [Vercel](https://vercel.com) with your personal **GitHub** account.
2. Click **Add New → Project** and select your repository (`iamMoafiaaNawaz/ams-school-system`), branch `design-overhaul` (or `main`).
3. Open **Environment Variables** and add these two variables:
   - `VITE_DATA_MODE` = `sheets`
   - `VITE_APPS_SCRIPT_URL` = *(paste the `/exec` URL copied from Part 1)*
4. Click **Deploy**. Your app will be live on a free permanent `https://...vercel.app` link.

---

## Part 3 — First-Time School Setup & Installing as an App

1. Open your Vercel URL in Chrome/Edge (PC or mobile) and click **Install App** in the browser bar to install it like a native app.
2. Sign in with your **Owner** account (`Name` + `Password` you created in `setupOwner`).
3. Open **Excel Import** once to import your existing student list — all data is now saved permanently on the School Google Account.
4. From **Results**, teachers can either enter marks directly in the app or export/import class Excel marks sheets.
5. In **Settings → Backup & restore**, the Owner can trigger **Save Backup to School Google Drive** or **Excel Backup Now** anytime (in addition to automatic nightly Drive backups).
