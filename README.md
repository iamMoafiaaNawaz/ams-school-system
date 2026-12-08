# AMS Model School Management System

A React/Vite school office app for admissions, monthly fee billing, fee registers, results, receipts, and backups. All daily school operations happen in the app UI, and records are saved to your **School Google Sheet** as the central backend database.

---

## How One-Way Sync Works (App → Google Sheet Only)

- **Single source of truth:** On login and page load, the app reads all records directly from the Google Sheet. Every save, payment, admission, or setting change inside the app writes immediately to the Google Sheet.
- **Keep the Google Sheet locked:** The Google Sheet is backend storage and backup only—do not type or edit cells directly in the Google Sheet. Inside the Google Sheet menu, the Owner should click **AMS School Office → Lock Sheet (App-Only Mode)** to protect all data tabs (`Students`, `Families`, `Monthly_Billing`, `Payments`, `Settings`, `Subjects_Config`, `Marks`, `Users`, `Activity_History`, `Fee_Structure`) from accidental edits.
- **Stay in sync across tabs:** Use the **Refresh** button in the top bar anytime to reload fresh records from the Google Sheet. While your browser tab is open, the app checks every 30 seconds for updates saved in another tab or browser and shows **"New changes saved from another session. Click Refresh."** without overwriting your unsaved typing.
- **Multi-tab conflict safety:** If two people open the same student, bill, or settings screen at the same time and one person saves first, the second save is safely stopped with *"This record was just updated in another tab. Refresh and try again."*

---

## Daily Tools for Admin & Owner

- **Admissions & Students:** Add, edit, readmit, or mark students `Left School` with automatic family ID linking.
- **Fee Register & Monthly Billing:** Generate class/month bills, record partial or full payments (even Rs. 10), apply 3rd-sibling discount, paper fund, exam fee, and No Fee waivers, and print fee vouchers/receipts and defaulter reports.
- **Results:** Enter written/oral marks, calculate class positions and grades, export/import marks sheets, and print result cards.
- **Backups (`Settings → Backup`, available to Admin & Owner):**
  - **Back up now:** Saves a full snapshot spreadsheet inside the **`AMS School Backups`** folder in Google Drive (and shows the last backup time and Drive folder link).
  - **Enable Daily Auto-Backup (Owner only):** Schedules an automatic snapshot to Google Drive every night at 11 PM (keeping the last 60 snapshots).
  - **Download Excel (.xlsx) backup:** Downloads the entire school workbook as a formatted `.xlsx` file to your computer.
- **Owner-Only Sheet Maintenance (inside the Google Sheet menu `AMS School Office`):**
  - **Lock Sheet (App-Only Mode):** Protects all data tabs and formats registration/ID columns as plain text.
  - **Check Sheet:** Scans for duplicate Student IDs, missing Family links, unknown classes, or bill/payment math mismatches and writes any findings to the **`Sheet_Check`** tab.
  - **Repair bills from payments:** Creates an automatic Google Drive backup first, then recalculates a selected month's `Received`, `Remaining`, and `Payment_Status` in `Monthly_Billing` directly from the `Payments` ledger and updates next-month arrears.

---

## How to Restore a Backup (Owner Only)

1. Open the school Google Sheet and use **File → Version history → See version history** to restore an earlier version directly, **OR** open the **`AMS School Backups`** folder in Google Drive to open a saved daily snapshot.
2. After restoring in Google Sheets, open the web app and click **Refresh** so every browser loads the restored data.

---

## Setup & Deployment (Vercel + Google Apps Script)

### 1. Google Apps Script Backend
Follow [backend/README.md](./backend/README.md) to paste `backend/Code.gs`, initialize tabs (`setupSchoolSheets`, `seedFeeStructure`), create Owner/Admin accounts (`setupOwner`, `createAdmin`), enable nightly backups (`enableDailyAutoBackup`), and lock the sheet (`Lock Sheet (App-Only Mode)`).

### 2. Local Development
1. Install [Node.js](https://nodejs.org/) (LTS release).
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and set:
   - `VITE_DATA_MODE=sheets`
   - `VITE_APPS_SCRIPT_URL=https://script.google.com/macros/s/<YOUR_ID>/exec`
   *(Or omit `.env.local` to run in offline classroom/demo mode using browser `localStorage`.)*
4. Run `npm run dev`.

### 3. Deploy on Vercel
1. Push this repository to GitHub (`main` / `design-overhaul`).
2. Import the repository into Vercel with build command `npm run build` and output directory `dist`.
3. In **Project → Settings → Environment Variables**, add:
   - `VITE_DATA_MODE` = `sheets`
   - `VITE_APPS_SCRIPT_URL` = *(your deployed Apps Script `/exec` URL; never use a `google.com/url?...` redirect or `/dev` link)*
4. Redeploy. Do not place any passwords, Google tokens, or student data in Vite environment variables or the Git repository.

### 4. Tests & Build
- Run automated tests: `npm test`
- Build production bundle: `npm run build`
