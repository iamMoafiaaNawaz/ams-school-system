# AMS Model School Management System

A responsive React/Vite school office application for student admissions, monthly fee billing, fee registers, exam results, printable receipts, and automated backups. All daily school work runs inside the web app (on desktop or mobile), with your **School Google Sheet** serving as the central live database and audit ledger.

---

## Key Capabilities

- **Dashboard & Student Register:** Track active students, left-school records, class rosters, roll numbers, and automatic `Family_ID` sibling grouping.
- **Monthly Fee Billing & Receipts:** Generate monthly class bills, accept partial or full payments, carry arrears forward automatically across months and year boundaries, apply the 3rd-sibling 50% tuition discount, handle Paper Fund / Exam Fee months and `No Fee` waivers, and print fee vouchers and defaulter lists.
- **Exam Results & Position Sheets:** Configure class-wise subjects and optional oral marks (`Subjects Config`), enter `1st`, `2nd`, and `Final` term marks (`2026-2027` session supported seamlessly alongside `2026-27`), compute totals, percentages, grades, and class ranks (`1, 2, 2, 4` tie-ranking), export/import Excel workbooks, and print result cards.
- **Mobile & Desktop Friendly:** Responsive navigation (returns smoothly to Dashboard on back navigation, keeps sign-in strictly on Sign Out), adjustable interface text size (`Normal`, `Large`, `Extra Large`), and PWA install support.
- **Role-Based Access Control (Owner vs. Admin):**
  - **Owner:** Full system access, account management, **Password Reset / Update** for Owner and Admin accounts (restricted exclusively to Owner), Settings, class promotion, and destructive resets.
  - **Admin:** Daily admissions, fee collection, results entry, printing, and on-demand backups—without access to Owner-only password controls or system resets.

---

## Google Sheet Architecture (Visual Schema + Single-Source-of-Truth Ledgers)

```mermaid
flowchart LR
  App["AMS Web App (Desktop / Mobile)"] -->|"All Saves & Edits (One-Way Sync)"| Core

  subgraph Core["10 Core Ledger Tabs (Authoritative Source of Truth)"]
    direction TB
    C1["Students · Families · Users · Settings"]
    C2["Fee Structure · Monthly Billing · Payments"]
    C3["Subjects Config · Exam Marks · Activity History"]
  end

  Core -->|"Live Fee Sync"| FeeReg["Fee Register YYYY (e.g. 2026, 2027)\nSESSION 2026-2027"]
  Core -->|"Live Marks Sync"| ResReg["Result Register YYYY (e.g. 2026, 2027)\n1st · 2nd · Final · ANNUAL LINK (2026-2027)"]
  Core -->|"Nightly 11 PM + On-Demand"| Backup["AMS School Backups (Google Drive + .xlsx)"]
```

**Workbook Tab Order (Current Year Automatically First):**
```text
[Fee Register 2026] → [Result Register 2026] → [Fee Register 2027] → [Result Register 2027]
  → Students → Families → Monthly Billing → Payments → Exam Marks
  → Fee Structure → Subjects Config → Users → Settings → Activity History
```

All data is stored in **10 single-source-of-truth core ledger tabs** plus **automatic yearly register tabs** (`Fee Register YYYY` and `Result Register YYYY`) that stay live-synced from the core ledgers:

### 1. Automatic Yearly Register Tabs (Ordered First)
- **`Fee Register YYYY`** (e.g. `Fee Register 2026`, `Fee Register 2027`) — Clean 12-month billing ledger per student with previous-year opening balance, monthly billed/received/balance columns, and Row 1 session banner (`AMS MODEL SCHOOL — FEE REGISTER 2026 (SESSION 2026-2027)`).
- **`Result Register YYYY`** (e.g. `Result Register 2026`, `Result Register 2027`) — Term-wise (`1st`, `2nd`, `Final`) and `ANNUAL LINK (2026-2027)` consolidated exam register pulled directly from `Exam Marks` with totals, percentages, grades, and dense class positions (`1, 1, 2, 3`).
- **Automatic New-Year Creation:** Whenever a new calendar year begins (or on Apps Script setup/upgrade), the backend automatically creates and orders that year's `Fee Register YYYY` and `Result Register YYYY` plus the upcoming `YYYY+1` register tabs ahead of the core tabs—no manual tab creation required.

### 2. Core Ledger Tabs (Single Source of Truth)
| Tab Name | Purpose |
| :--- | :--- |
| `Students` | Student profiles, admission/class/roll number, contact details, exemption/active status |
| `Families` | Parent/guardian details and linked `Family_ID` sibling groups |
| `Monthly Billing` | Authoritative monthly bill rows (`Tuition`, `Arrears`, `Paper_Fund`, `Exam_Fee`, `Discount`, `Received`, `Remaining`, `Payment_Status`) |
| `Payments` | Payment transaction history with date, time, receipt number, and collector |
| `Exam Marks` | Single authoritative marks ledger across sessions (`2026-27` / `2026-2027`) and terms (`1st`, `2nd`, `Final`)—no duplicate `Marks` tab |
| `Fee Structure` | Canonical class tuition, paper fund, and exam fee rates |
| `Subjects Config` | Authoritative subject list and written/oral maximums per class |
| `Users` | Salted SHA-256 account records (`Owner` & `Admin`) and `Last_Login` tracking |
| `Settings` | Key-value school settings (no duplicate alias keys or JSON rate/subject blobs) |
| `Activity History` | Audit trail with date, weekday, time, user, action, and student/record details |

> **Automatic Cleanup:** Running setup, rollover, or **AMS School Office → 6. Refresh Visual Sheets (All Tabs, Fee & Marks Years)** removes legacy duplicate tabs (`Marks`, `Marks 2026`, `Marks_2026`, `Result_Register`, `Fee_Register`, bare `2026`, `Sheet Check`, empty `Sheet*`) after safely migrating any records, keeping your workbook clean.

---

## One-Way Sync & Safety Controls

- **App → Google Sheet Only:** Do not type or edit cells directly inside the Google Sheet. In the spreadsheet menu, the Owner should enable **AMS School Office → Lock Sheet (App-Only Mode)** so all tabs stay protected from accidental manual edits.
- **Cross-Session Refresh & Conflict Protection:** Use **Refresh** in the top bar anytime. Open tabs poll every 30 seconds for updates made elsewhere and prompt you to refresh without overwriting unsaved form edits. Simultaneous edits to the same record trigger optimistic version conflict protection (`expectedDataVersion`).
- **Backups (`Settings → Backup`):**
  - **Back up now:** Saves a complete Google Sheet snapshot inside the **`AMS School Backups`** folder in Google Drive.
  - **Enable Daily Auto-Backup (Owner only):** Runs automatically every night at 11 PM (retaining the latest 60 snapshots).
  - **Download Excel (.xlsx) backup:** Downloads a full formatted `.xlsx` workbook locally.
- **Maintenance Menu (`AMS School Office` inside Google Sheets):**
  - **Check Sheet:** Audits duplicate Student IDs, missing Family links, unknown classes, and bill/payment mismatches.
  - **Repair bills from payments:** Creates a Drive backup first, then recalculates a selected month's `Received`, `Remaining`, `Payment_Status`, and carried-forward arrears directly from `Payments`.
  - **6. Refresh Visual Sheets (All Tabs, Fee & Marks Years):** Rebuilds `Fee Register YYYY` & `Result Register YYYY`, cleans duplicate legacy tabs, and sorts tabs current-year-first.

---

## How to Restore a Backup (Owner Only)

1. In Google Sheets, open **File → Version history → See version history** to restore an earlier version directly, **OR** open a snapshot from **`AMS School Backups`** in Google Drive (or restore from an exported backup file inside the app).
2. Return to the web app and click **Refresh** so all active sessions load the restored state.

---

## Setup & Deployment (Vercel + Google Apps Script)

### 1. Google Apps Script Backend (`v2.6.0`)
Follow [backend/README.md](./backend/README.md) to deploy `backend/Code.gs` as a Google Apps Script Web App, run `setupSchoolSheets`, `seedFeeStructure`, `setupOwner`, `createAdmin`, `enableDailyAutoBackup`, and lock the sheet.

> **Upgrading an existing deployment?** Paste the latest `backend/Code.gs` into **Extensions → Apps Script**, save, and publish a new version under **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**, then run **AMS School Office → 6. Refresh Visual Sheets** once inside your spreadsheet.

### 2. Local Development
1. Install [Node.js](https://nodejs.org/) (LTS).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env.local` and configure:
   ```env
   VITE_DATA_MODE=sheets
   VITE_APPS_SCRIPT_URL=https://script.google.com/macros/s/<YOUR_DEPLOYMENT_ID>/exec
   ```
   *(Leave `.env.local` unset to run in offline classroom/demo mode using browser `localStorage`.)*
4. Start the development server:
   ```bash
   npm run dev
   ```

### 3. Deploy on Vercel
1. Connect this repository (`iamMoafiaaNawaz/ams-school-system`, branch `design-overhaul` or `main`) to [Vercel](https://vercel.com).
2. Use build command `npm run build` and output directory `dist`.
3. In **Project → Settings → Environment Variables**, set:
   - `VITE_DATA_MODE` = `sheets`
   - `VITE_APPS_SCRIPT_URL` = *(your Apps Script `/exec` URL—never a `/dev` URL or `google.com/url?...` redirect)*
4. Redeploy. Never commit secrets, passwords, tokens, or student data into environment files or Git.

### 4. Tests & Build Verification
```bash
npm test
npm run build
```
