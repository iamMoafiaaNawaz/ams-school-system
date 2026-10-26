# AMS Model School management system

A React/Vite school office app for admissions, fee billing, fee registers and results. The interface is English and left-to-right, uses the supplied AMS logo and student avatars, and keeps its student grids compact and familiar.

## Run it on this computer

1. Install [Node.js](https://nodejs.org/) (the current LTS release).
2. Open this project folder in a terminal.
3. Run `npm install`.
4. Run `npm run dev` and open the local URL shown in the terminal.
5. Sign in using **Admin** or **Owner** and any non-empty password. Local mode is a classroom/demo convenience, **not password-protected**.

The first local launch loads the included sample workbook into this browser. Records and edits are kept in this browser's `localStorage`; download the Excel backup regularly, and do not clear browser storage until you have an exported backup. Use the **Excel Import** screen to preview and import an `.xlsx` or `.xls` workbook. Existing workbook sheets are read without changing the source file.

## Data storage

The selected data adapter is `src/data/adapter.js`. The default `VITE_DATA_MODE=local` runs without Google setup. To use the Google Apps Script backend instead:

1. Follow the non-technical guide in [backend/README.md](./backend/README.md).
2. Copy [.env.example](./.env.example) to `.env.local`.
3. Set `VITE_DATA_MODE=sheets` and `VITE_APPS_SCRIPT_URL` to the deployed web app URL ending in `/exec`.
4. Restart `npm run dev`. For Vercel, set both values in **Project → Settings → Environment Variables** and redeploy.

Google Sheets mode requires an Owner account and at least one Admin account created with the backend setup instructions. Password login is enforced in that mode; do not put a spreadsheet key, password or other secret in the Vite environment variables.

Local storage works without internet. In Google Sheets mode, the app caches records on the device, queues offline edits, and attempts to sync them when the internet returns. Use one device at a time for offline data entry; simultaneous offline edits on separate devices require conflict review in Owner history.

## What is included

- Dashboard, student register, family-ID reuse for admissions, student profile, and avatar placeholders.
- Family-wise monthly fee register, payments, arrears carry-forward, class fees, third-sibling discount, configurable paper fund, and No Fee waivers.
- Excel workbook import preview and validation, whole-school `.xlsx` backup/export, and an offline-capable PWA shell.
- Marks entry, class rankings with ties, grade bands, result-card preview, voucher and defaulter-report print previews.
- Owner-only Settings and Activity History in Google Sheets mode.
- Fee/result calculation tests: `npm test`. Production build: `npm run build`.

## Vercel deployment

1. Push this project to a GitHub repository.
2. Import the repository in Vercel.
3. Leave the build command as `npm run build` and the output directory as `dist`.
4. For local-only mode, no environment variable is needed. To use Sheets, add `VITE_DATA_MODE=sheets` and your deployed `VITE_APPS_SCRIPT_URL` in the Vercel project settings.
5. Deploy over HTTPS. The manifest and service worker provide installable app-shell caching.

## Known limitations

- The browser-local demo sign-in accepts any non-empty password. Use the password-protected Google Sheets deployment for a real school installation.
- The Apps Script service relies on the published Google web-app URL and has not been tested against your live Sheet/account. A deployment URL and real Google accounts must be supplied by the school owner.
- Family payment allocation/one-payment receipts, photo uploads, undo-promotion, leaving certificates, full result gazette layouts, and scheduled Drive backups are not implemented.
- The local adapter uses browser localStorage rather than IndexedDB. Keep backup exports in a safe place.
