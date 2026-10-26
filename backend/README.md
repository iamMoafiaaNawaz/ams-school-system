# Connect AMS to Google Sheets

This guide is for the school Owner. You will create a private Google Sheet and publish its Apps Script as a web app. Keep the Sheet in the Owner's Google account. Do not share the spreadsheet itself with the school Admin.

## 1. Create the school spreadsheet

1. Sign in to the Google account that will own school records.
2. Open [Google Sheets](https://sheets.google.com) and create a **Blank spreadsheet**.
3. Give it a clear name, such as **AMS Model School Records**.
4. Leave the spreadsheet open.

## 2. Add the backend script

1. In the spreadsheet, select **Extensions → Apps Script**.
2. In the editor, open `Code.gs`, remove the example text, and paste the full contents of this folder's `Code.gs`.
3. Press **Save** and name the Apps Script project **AMS Model School Backend**.
4. In the function list at the top, select `setupSchoolSheets` and press **Run**. Review and approve Google's permission prompt for this spreadsheet.
5. Select `seedFeeStructure` and press **Run** to add the default class fee rates.
6. Select `setupOwner` and press **Run**. In the prompts, enter an Owner's name and a unique password (10 or more characters). The password is stored as a salted SHA-256 hash, not plain text. Run `setupOwner` only once.
7. Select `createAdmin` and press **Run**. Enter a distinct name and password for the Admin account.

## 3. Deploy it as a web app

1. In the Apps Script editor, press **Deploy → New deployment**.
2. Select the gear icon next to **Select type**, then choose **Web app**.
3. For **Execute as**, select **Me** (the spreadsheet Owner).
4. For **Who has access**, select **Anyone**. The spreadsheet itself stays private; the app checks the user's login and role.
5. Press **Deploy** and approve the additional permission prompt if requested.
6. Copy the **Web app URL** ending in `/exec`. Keep it private; paste it into the website settings, not into a public message.

When you change `Code.gs` later, select **Deploy → Manage deployments → Edit**, choose **New version**, and deploy the updated version.

## 4. Connect the website

For a local development run, copy the project's `.env.example` to `.env.local` and set:

```text
VITE_DATA_MODE=sheets
VITE_APPS_SCRIPT_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
```

Replace the example URL with the URL you copied. Restart the local development server. In Vercel, create these same two environment variables in **Project → Settings → Environment Variables**, then redeploy the site.

At sign-in, use the name and role (`Owner` or `Admin`) created in the Sheet. The Admin should use the web app only, never the Sheet itself.

## 5. Store the school workbook

Use the app's Excel Import screen to preview the existing school workbook. Check row errors, duplicate Reg. No. values, family IDs, rates and imported marks before importing. Download an Excel backup after each important change.

`setupSchoolSheets` creates sheets with these header rows: Families, Students, Fee_Structure, Settings, Monthly_Billing, Payments, Subjects_Config, Marks, Users and Activity_History. It leaves an incompatible non-empty header row unchanged and reports an error rather than replacing data.

## Troubleshooting

- **Login rejected:** check that the spelling, selected role and password match the Users sheet. Passwords are case-sensitive.
- **The web app reports a header problem:** do not rename or rearrange the first row. Restore the documented column names before trying again.
- **Settings or fee rates appear empty:** run `setupSchoolSheets` and `seedFeeStructure` from the Owner's Apps Script editor.
- **The site still uses local records:** check `VITE_DATA_MODE`, the exact `/exec` URL and the Vercel deployment's build environment, then restart or redeploy.
- **Google deployment updated but the old code runs:** deploy a new version from **Manage deployments**.
- **No access to the spreadsheet:** confirm the deployment executes as the spreadsheet Owner and that the Owner approved the Apps Script permissions.

Apps Script and Google Sheets are external services; verify the script deployment and the login/backup workflows with a small test dataset before putting real student information into production.
