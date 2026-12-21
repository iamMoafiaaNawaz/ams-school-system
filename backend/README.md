# Connect AMS to School Google Account & Deploy Free on Vercel

This architecture keeps your **source code & hosting** on your personal GitHub/Vercel account while keeping **all live school records, yearly registers, and automatic backups** safely inside the dedicated **School Google Account**.

---

## Part 1 — Setup in the School Google Account (Database + Auto Backups)

1. Sign in to the **School Google Account** (for example `amsmodelschool@gmail.com`).
2. Open [Google Sheets](https://sheets.google.com) and create a **Blank spreadsheet**.
3. Name it **AMS Model School Records**.
4. In the spreadsheet menu, click **Extensions → Apps Script**.
5. Delete any starter code in `Code.gs`, paste the full contents of `backend/Code.gs`, and click **Save**.
6. Using the function selector dropdown at the top of Apps Script, run these functions in order (approve Google permissions when prompted):
   - `setupSchoolSheets` — initializes the 10 core ledger tabs (`Students`, `Families`, `Monthly Billing`, `Payments`, `Exam Marks`, `Fee Structure`, `Subjects Config`, `Users`, `Settings`, `Activity History`) and automatically builds current & next year **`Fee Register YYYY`** + **`Result Register YYYY`** tabs (with `SESSION 2026-2027` headers and automatic new-year creation each calendar year).
   - `seedFeeStructure` — loads default class fee rates into `Fee Structure`.
   - `setupOwner` — creates the **Owner** account (display name + 6+ character password; only the Owner can change/reset passwords inside the app).
   - `createAdmin` — creates a staff **Admin** account (display name + 6+ character password).
   - `enableDailyAutoBackup` — creates the **`AMS School Backups`** folder in Google Drive and schedules automatic nightly backups at 11 PM.
7. Deploy the backend Web App:
   - Click **Deploy → New deployment** → Gear icon → **Web app**
   - **Execute as:** `Me` (the School Google Account)
   - **Who has access:** `Anyone` (the sheet itself remains private; every API route verifies signed tokens & user roles)
   - Click **Deploy** and copy the **Web app URL** ending in `/exec`.

> **Upgrading an existing Google Sheet deployment:** Paste the updated `backend/Code.gs`, click **Save**, then go to **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy** (keeping the same `/exec` URL). Afterward, open the Google Sheet menu **AMS School Office → 6. Refresh Visual Sheets (All Tabs, Fee & Marks Years)** once to generate/refresh `Fee Register YYYY` and `Result Register YYYY` tabs and clean up any legacy duplicate tabs.

---

## Part 2 — Deploy Free Forever on Vercel (Using Your Personal GitHub Account)

1. Sign in to [Vercel](https://vercel.com) with your personal **GitHub** account.
2. Click **Add New → Project** and select `iamMoafiaaNawaz/ams-school-system`, branch `design-overhaul` (or `main`).
3. Open **Environment Variables** and add:
   - `VITE_DATA_MODE` = `sheets`
   - `VITE_APPS_SCRIPT_URL` = *(paste the `/exec` URL copied from Part 1)*
4. Click **Deploy**. Your app will be live on a permanent `https://...vercel.app` link.

---

## Part 3 — First-Time School Setup & Daily Workflow

1. Open your Vercel URL in Chrome/Edge (PC or mobile) and choose **Install App** if you want quick app-icon launch.
2. Sign in with your **Owner** account (`Name` + `Password` created in `setupOwner`).
3. Inside the Google Sheet menu, click **AMS School Office → Lock Sheet (App-Only Mode)** so all tabs stay protected from accidental manual edits—all admissions, billing, payments, and marks entry happen inside the web app.
4. From **Results**, teachers can enter marks directly in the app or export/import Excel marks workbooks; marks and fees automatically sync both to the core ledgers and to `Fee Register YYYY` / `Result Register YYYY`.
5. In **Settings → Backup**, Admin and Owner can run **Back up now** (Google Drive) or **Download Excel (.xlsx) backup** anytime, while **Owner** exclusively manages account password updates and system resets.
