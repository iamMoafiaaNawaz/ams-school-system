# Manual acceptance checklist

Run `npm test` and `npm run build` first. Use the included dummy workbook for the first walkthrough; its people and payment values are fictional.

| Requirement | How to test | Current result |
|---|---|---|
| 1. Imported final fee matches the old workbook | Open Students and check the workbook's `Fee Entry` records; compare `Class Fee`, discount, paper fund, other and final fee with the original sheet. | Student/fee columns import. Imported October bill and results are retained; compare values before replacing school data. |
| 2. Third-sibling discount | Open Fee Register, filter a family with three children, check the children in Reg. No. order and inspect the third child's fee. | Implemented in billing calculations. |
| 3. No Fee is zero and skipped in vouchers | Find a No Fee student in Fee Register, then open Bills & Print. | No Fee total is zero and voucher preview excludes zero bills. |
| 4. Arrears roll forward | Record a partial payment in one month, make bills for the following month, and compare arrears with the prior Remaining. | Previous remaining is supplied to bill generation. |
| 5. Results agree with the old workbook | Select a class and Final term; compare total, percentage, grade and class position with Result Gazette. | Marks and tie ranking are implemented; validate against your original workbook. |
| 6. Offline entry syncs | In Google Sheets mode, load records while online, disconnect, record a payment, reconnect, and confirm the sync banner clears and the Sheet is updated. | PWA cache and Sheets write queue are implemented; verify with the deployed script. |
| 7. Excel backup opens | Click Excel Backup, then open the downloaded `.xlsx` and inspect each worksheet. | Implemented using SheetJS. |
| 8. Promote class 8 to class 9 | Select Eight, tick a student to hold back, confirm promotion, then check class, fee, and unchanged Reg. No. | Class, fee, roll numbers, and rates update with automatic backup. Promotion undo is fully implemented. |
| 9. Pass out class 10 | Select Ten and confirm; verify the student is removed from the active list. | Status changes to Passed Out. |
| 10. Bulk result cards | Select Results and click Print result cards. | Print preview and per-student cards exist; verify printed card detail and pagination. |
| 11. Reprint from a student profile | Search a student, open their profile, preview the current-month voucher and result card, then use Reprint beside an older fee-history row. | Each action opens a student-specific print preview; historical fee slips use that bill's saved receipt number and month. No-fee slips are omitted. |
| 12. Owner history | Sign in as Owner, make an edit, and open History. Sign in as Admin and check that History is hidden. | Owner-only history view and backend role checks exist. |
| 13. Photo placeholders | Open profiles for students marked Male and Female. | Supplied male/female avatars display. Upload is out of scope. |
| Excel register import | Open Excel Import, choose the supplied workbook, review errors/preview and import. | Fee Entry, Fee Structure, Fee Register and Result Gazette are read. |
| Family register editing | Open Fee Register, edit Received and Date and press Tab or Enter. | Inline editing and balance/status refresh are implemented. |
| Mobile install and print | Use a mobile browser at the deployed HTTPS site; add it to the home screen, then preview a voucher and use print/PDF. | Manifest, app-shell service worker and responsive layout are present. |

**First checks for the school owner:** compare at least ten original fee rows and one complete class result with the dummy Excel layout; verify all assumed fee exemptions and paper-fund months; then set the official fee rates and passwords before importing real student records.

## Repair regression checklist

Run `npm.cmd test` and `npm.cmd run build` in PowerShell before these manual checks. The unit suite covers local persistence/calculations; deployed Google Sheets behavior still requires the configured Apps Script deployment.

| Fix | Reproduce the old problem | Expected result now |
|---|---|---|
| Save notifications | Save a student or fee, then trigger a validation or sync error. | Success appears green at the top-right and closes after about three seconds. Errors are red and remain until dismissed. The page heading/actions shift below the toast stack rather than being covered. |
| Class subjects and maxima | Open Settings → Subjects by class; edit Nursery, copy its list to KG, reorder a subject, and save. Reload and open Results. | Each class retains its own ordered subjects and Written/Oral maximums. Results reject a mark above that subject's maximum, and totals/percentage use the configured maximum. Deleting a subject warns that its saved marks are retained but excluded from current results. |
| Student admission and edit | Add a student with a missing required field, then a duplicate Reg. No.; finally add a valid student and reload. Edit the valid student's name and reload again. | Invalid records are not saved and show a plain-language error. The valid student gets/reuses the correct family ID, appears in the active Students list and related screens, persists after reload, and cannot change Reg. No. during edit. |
| Student status and deletion | Mark a student Passed Out, then Left School with a reason. Attempt permanent deletion as Admin, then as Owner. | Status/date/reason persist while fee and result records remain. Admin deletion is rejected; Owner deletion removes only the student record and records a History entry. |
| Fee and family totals | Filter a family by one sibling's class or search for one child; compare the family row with the unfiltered register. Record a partial payment and change only its date. | Family totals remain based on all active siblings despite the display filter. Remaining/status update correctly, and a date-only edit updates the last payment without creating a duplicate amount. |
| Receipt numbers and zero-value slips | Generate a bill for several students, repeat bill generation, then preview a No Fee student and a student with a payable bill. | New bills get distinct sequential receipt numbers, repeat generation does not allocate duplicates, zero-total slips are skipped, and the preview count matches the slips actually shown. |
| Owner activity history | As Owner, change a student's status and a fee; open History and filter by user, action and dates. Inspect the old/new values. Sign in as Admin and try to open History. | History shows each stored write with old/new values and filters; the History navigation remains Owner-only. |
| Daily and monthly reports | Record payments for multiple dates in one month; open Reports and change its Report month selector. | Daily collection groups the selected month's payments by date, and class summaries show the selected month's expected, received and remaining totals. Empty months show a clear message. |
| Marks with missing maxima | Test a result row with configured subject maxima, then inspect a legacy mark with no maximum fields. | Configured maxima control results. A mark without configured maxima does not silently assume 100 Written + 50 Oral; normal Results/Profile flows supply the class configuration. |

## Settings and billing regression checks

Run `npm test` and `npm run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Class fee effective month | Set Class Eight tuition to Rs. 2,100 effective February 2027; generate January and February bills. | January uses the prior rate (Rs. 1,800), February uses Rs. 2,100, and previously generated bills remain unchanged. |
| Class-specific paper fund | Set October as the only paper-fund month, with One = Rs. 500 and Eight = Rs. 725. Generate October and November bills. | October includes each class's configured amount; November includes zero. |
| Settings navigation and persistence | Change each section, navigate away without saving, then save and reload. | An unsaved-change indicator and leave warning appear. Only an explicit Save persists that section; saved settings produce a History before/after entry. |
| Class promotion order | Reorder classes, then promote a class and the final class. | Promotion follows Settings order, and the last class becomes Passed Out. |
| Class fee columns and effective date | Change tuition, Paper Fund and Exam Fee amounts with a future effective month; make bills on either side of that month. | Each class amount is used only when that fee is enabled for its month, and the old schedule remains active before the effective month. |
| School details and numbering | Change the logo/session label, add an admission without entering a Reg. No. or Roll No., then reload. | The updated branding persists and appears on login/header/slips/results. IDs follow the configured formats, and the next roll is allocated within its class. |
| Backup and passwords | Download an AMS Excel backup, restore it as Owner, then try restore as Admin. In Sheets mode, change own credentials and (as Owner) the Admin password. | Backup round-trips the stored state; Admin restore is rejected. Password updates are authenticated, hashed by Apps Script, and logged without writing the secret to History. |

## Marks-entry regression checks

Run `npm test` and `npm run build`.

| Requirement | Test | Expected result |
|---|---|---|
| One-student marks entry | Open Results, select class, term and session, search/select a student, then use Previous/Next. | Only one student's subject rows appear; the counter follows Reg. No. order and each class uses its configured subjects and maxima. |
| Explicit save and unsaved warning | Edit marks, navigate to another student or page, then choose Cancel and repeat choosing Leave. | Edits show an Unsaved changes indicator, are not written automatically, and selection/page navigation is cancelled or proceeds only after confirmation. Save marks persists the student's set; Save and next persists then opens the next student. |
| Mark maximum validation | Enter a Written or Oral mark above its configured maximum. | The field shows a validation message, Save is disabled, and no mark record is written. |
| Subject and whole-term absence | Mark one subject Absent, then test Absent in whole term; save and reload. | Absent disables the marks fields, is not treated as a validation error, and prints ABS. With the default rule, absent subjects count as zero against their maximum; the configurable excluded rule removes them from totals. |
| Live totals and result printouts | Change a mark without saving and inspect the live summary, Result Gazette and result card previews. | Grand Total / Out of, percentage, grade, class position and class average update. Gazette and cards show Written, Oral, Subject Total with maxima and ABS where applicable. |
| Marks batch persistence | Attempt a batch containing one valid mark and one over-maximum mark, then save a valid absent mark. | Validation rejects the invalid batch before any row is written; a valid absent row persists with zero marks and configured maxima. |

## Numeric input regression checks

Run `npm test` and `npm run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Shared numeric fields | Enter and paste letters, signs and punctuation into received amounts, discounts, fee rates, subject maxima, marks and numeric settings. | Values use the shared text-based NumberField; only digits remain for whole-number fields, and decimal fields retain at most one decimal point. No field renders native number spinners. |
| Decimal editing | Enter a fractional mark and a fractional grade threshold, including a decimal point before typing fractional digits. | Fractional values remain editable and persist without the decimal point disappearing during controlled updates. |
| Select wheel behavior | Focus a select and scroll the mouse wheel over it, including while the page is scrolled. | The selected option stays unchanged while the page scrolls normally. |


## Design foundation and UI kit checks (Item 0A)

Run `npm.cmd test` and `npm.cmd run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Text size adjustment | Open the user avatar menu in the topbar; switch between Normal (16px), Large (18px) and Extra Large (20px). Reload the browser. | Font size across the app smoothly scales to the selected level and persists across page reloads. |
| Print isolation | Switch text size to Extra Large, then open Print Preview on a fee voucher or result card and trigger browser print (`Ctrl+P`). | The printed voucher/card size is unchanged (12pt baseline) and unaffected by the chosen screen text size. |
| Global quick search | Press `Ctrl+K` (or `Cmd+K` on Mac) anywhere on any screen. | The top search input immediately gains focus, allowing the administrator to search students without clicking. |
| Modern UI Kit components | Inspect buttons, cards, stat cards, status chips, modals, inputs, and tables across screens. | All interactive controls meet the 44px touch target height with visible focus states; print actions display emerald-to-teal gradient buttons; status chips display colored dots with clear text. |

## Real login and authentication checks (Item 4)

Run `npm.cmd test` and `npm.cmd run build`.

| Requirement | Test | Expected result |
|---|---|---|
| First-time setup | In an empty browser session (or after clearing localStorage), launch the app. | The first-run setup screen appears, prompting the Owner to set both Owner and Admin passwords. Passwords shorter than 4 characters or mismatching confirmation fields are rejected. |
| Salted PBKDF2 hashing | Inspect `localStorage.getItem('ams-local-auth')` after setup. | Passwords are saved as cryptographically secure salt:hash strings using Web Crypto PBKDF2 (100,000 iterations, SHA-256). No plain text password is stored. The old "Local demo: any password works" note is removed. |
| Wrong password rejection | On the login screen, choose role Admin and enter an incorrect password. | An inline error message appears above the submit button stating the password was incorrect and showing the remaining allowed attempts. |
| Account lockout | Enter 5 incorrect passwords consecutively. | The account locks for 60 seconds with an active countdown timer, disabling the input and submit button until the lockout duration expires. |
| Inactivity session timeout | Sign in, set session timeout in Settings to 1 minute, and leave the browser idle without pointer/keyboard activity for 60 seconds. | The app signs out automatically and displays a warning that the session expired due to inactivity. |
| User sign out | Click the user avatar menu (or sidebar) and choose Sign out. | Active session is terminated, clearing stored credentials, and the user is redirected to the login screen. |
| Password changes in Settings | Sign in as Owner; navigate to Settings → Users and security. Change the Admin password and Owner password. Sign in as Admin and change own password. | Both roles can manage passwords with proper role authorization and current password verification; updated passwords immediately take effect on subsequent logins. |

## Settings screen UI kit checklist (Item 1)

Run `npm.cmd test` and `npm.cmd run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Complete section layout | Sign in as Owner and open Settings. Verify the left section list has 10 categories with icons, and clicking each section updates the right-hand panel. | Each section displays modern Card containers with friendly descriptions, UI kit controls, and dedicated Save/Reset actions. |
| Admin permissions | Sign in as Admin and open Settings. | Admin can see and edit Fees, Paper fund months, Discounts, Results, Printing, and their own password. School info, Classes, Numbering, and Backup restore remain Owner-only. |
| Per-section Save and Unsaved indicator | Modify a setting in Fees or Discounts without saving. Note the amber unsaved dot in the left list and the "Unsaved changes" indicator tag. Try clicking another section. | The app warns before navigating away with unsaved changes. Clicking "Reset to defaults" restores the section; clicking "Save Settings" saves only that section and clears the indicator. |
| Rate change confirmation | Change Class 8 tuition fee with a future effective month (e.g. 2 months from now). Click Save Settings. | A confirmation dialog warns that the rate change will apply only to bills generated from the effective month onward and will not alter existing bills. |
| Class order and promotion | In Classes, reorder a class using Up/Down buttons and add a class. Save and verify. | Classes list reorders cleanly; changes persist on reload and drive promotion sequencing. |

## Promotion workflow checklist (Item 5)

Run `npm.cmd test` and `npm.cmd run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Class order sequencing | Open Promotion and choose Class Seven. | The destination class clearly indicates Class Eight (using Settings class order). The last class (Class Ten) promotes to "Passed Out". |
| Hold back selection | In the preview table, check "Hold Back" for one student. | The summary card decrements "To Be Promoted" and increments "Held Back". Confirming promotion leaves the held student in their current class while advancing others. |
| Promotion updates | Promote Class Seven students to Class Eight. | Promoted students receive the new class (`Eight`), a sequential roll number in the target class, target class tuition rate (Rs. 1,800), and updated paper fund/exam fee rates. Historical marks in Class Seven remain intact. |
| Undo last promotion | Immediately after promoting, click "Undo Last Promotion" and confirm. | All promoted students are restored to their previous classes, roll numbers, and rates. History logs the reverted promotion. |

## Fee register draft & summary checklist (Item 6)

Run `npm.cmd test` and `npm.cmd run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Draft payments and unsaved guard | In Fee Register, change a Received amount or Date without saving. Note the "Unsaved payment drafts" indicator. Try changing month or class filter. | Navigation prompts before leaving unsaved drafts. "Discard Changes" reverts to saved values; "Save Payments" explicitly commits changes. |
| Date formatting (dd/mm/yyyy) | Enter dates using `dd/mm/yyyy` format (e.g. `15/10/2026`). Enter an invalid date like `abc`. | Dates are entered and displayed in `dd/mm/yyyy`. Invalid formats trigger inline validation errors and disable the Save button. |
| Overpayment prevention | In a student's Received field, type an amount greater than Total Payable. | The input flags an inline red error ("Exceeds total of Rs. X") and disables the Save button. |
| Compact monthly summary & defaulters | Inspect the summary card under the register table. Click "Pending List". | Shows live Expected, Received, Remaining, Collection %, and count breakdown (Paid / Partial / Unpaid / No Fee). "Pending List" opens a modal listing all defaulters with print capabilities. |

## Student profile checklist (Item 7)

Run `npm.cmd test` and `npm.cmd run build`.

| Requirement | Test | Expected result |
|---|---|---|
| Universal profile access | Click a student's name from Students list, search results, Dashboard recently enrolled, Fee Register rows, Defaulters modal, Results active header, or Family siblings. | Directly opens the full Student Profile for the selected student. |
| Header tags and avatar | Inspect profile header. | Displays appropriate gender avatar (or photo link), student name, status chip, father name, admission date (dd/mm/yyyy), Class, Roll No., Reg. No., Family ID, and "Edit Student" action button. |
| Fee structure breakdown | Switch to "Fee Structure" tab. | Displays structured DataTable showing standard class tuition, student discount % or sibling concession, paper fund schedule, examination fee schedule, other miscellaneous charges, and current month total payable. |
| Fee history & payment receipts | Switch to "Fee History & Payments" tab. | Lists all monthly fee invoices with tuition, arrears, total payable, received, remaining, status chip, and "Reprint" button. Lists individual payment transaction receipts with date, month, amount, and receipt number. |
| Multi-term examination cards | Switch to "Examination Results" tab. | Displays distinct cards for every session and term with recorded marks, complete subject-wise marks table (written, oral, total, status, ABS flags), KPI summary (Grand total, percentage, grade, position, class average), and "Print Result Card" button. |
| Family siblings and combined dues | Switch to "Family" tab. | Shows combined monthly family dues and total outstanding balance across all siblings, and interactive cards for each sibling enrolled at AMS with a direct "View Profile" link. |
| Audit history timeline | Switch to "Audit History" tab. | Displays chronologically recorded audit entries (creation, status changes, class promotions, edits) filtered specifically for this student. |


## Points A through L Manual Acceptance Checklist

Run `npm.cmd test` (43 passed) and `npm.cmd run build` before manual verification.

| Point | Feature | Manual Verification Steps | Expected Result |
|---|---|---|---|
| **A** | **Results Tab Crash Fix** | 1. Sign in as Owner or Admin.<br>2. Click **Results** in the sidebar.<br>3. Inspect the terminal and browser console.<br>4. Switch between classes (Nursery, KG, PGJ, PGS, One, Two, etc.). | The Results page loads instantly without console errors or server reload loops. Default class subjects and maxima appear properly. If any subview throws an unexpected runtime error, the friendly Error Boundary displays with a "Back to Dashboard" button. |
| **B** | **Print Isolation & Dedicated Root** | 1. Go to **Bills & Print** and click **Preview & print** for vouchers.<br>2. In the modal, click **Print now** (or press `Ctrl+P`).<br>3. Inspect the print preview pages.<br>4. Test Fee Register print and Result Card print. | The printed output begins immediately on Page 1 with the first slip or card. All application chrome (sidebar, topbar, search, tabs, buttons, modal headers) are completely invisible in print. Fee slips print exactly 4 per A4 page in a 2x2 grid. Result cards print 1 per page. Fee Register prints a clean tabular ledger. |
| **C** | **Fee Register Redesign** | 1. Go to **Fee Register**.<br>2. Notice the dismissible 3-step guide at the top (Click "Hide guide" to dismiss; it stays dismissed).<br>3. Review the top KPI cards: Expected, Received, Remaining, and status counts.<br>4. Type a payment for a student; verify the Date defaults to today in `dd/mm/yyyy` and stays editable.<br>5. Check the sticky bottom bar: shows "1 unsaved change" with "Save payments" and "Discard".<br>6. For a multi-child family, click **Receive for family**, type an amount, inspect the preview (oldest arrears paid first), and apply.<br>7. Click **Paid in full** on a student with dues. | Layout cleanly fits a 1366px screen with no horizontal scroll. "Charges this month" has an info tooltip showing Tuition + Paper + Exam + Other breakdown. Total payable visibly equals Charges + Arrears. Unsaved changes are safely saved via the sticky bar with a 3-second fading success notice. |
| **D** | **Student Leaves & Rejoins (Re-admission)** | 1. In **Students**, select a student, open their profile, click **More Actions** → **Mark Left School** (enter reason "Family relocated").<br>2. In **Students** list, choose the **Left students** filter.<br>3. Open the left student's profile; click the prominent **Re-admit Student** button.<br>4. Select re-admission date, class, and arrears preference (Keep vs Clear).<br>5. Confirm re-admission. | Student status returns to Active. Reg. No. and Family ID are strictly preserved. Next roll number in class is assigned. Dues start from the re-admission month. Timeline logs the "Left School" and "Re-admitted" events. History logs the audit entry. |
| **E** | **Inline Errors & Messages** | 1. Click **Add a student**.<br>2. Leave required fields blank and click **Save Student**.<br>3. Observe where errors appear.<br>4. Enter a payment and click **Save payments**.<br>5. Check the location of the floating **Help** button on desktop and mobile. | No global top-right error toast appears. Field errors show inline under invalid inputs, and a red summary box appears directly above the Save button. Save success messages appear next to the button pressed and auto-fade after 3 seconds. The floating Help button sits at `bottom: 84px; right: 24px`, never covering inputs, tables, or sticky bottom bars. |
| **F** | **System-Assigned Identifiers** | 1. Click **Add a student**.<br>2. Notice Reg. No. is a read-only preview (e.g. `26012`) based on Settings.<br>3. Select a class (e.g. Class One); Roll No. is auto-filled with the next sequential integer.<br>4. Type a Father's name matching an existing enrolled family (e.g. "Muhammad Ahmad").<br>5. Confirm family match prompt or create a new family.<br>6. Save and verify student appears in Students, Fee Register, and Marks entry.<br>7. Edit student as Admin vs Owner. | Registration numbers are automatically generated and uniqueness is enforced at save time. Matching father names prompt for family reuse. Roll numbers auto-increment. Only the Owner can modify a Reg. No. post-admission. Data persists on reload. |
| **G** | **Duplicate Titles & Buttons** | 1. Navigate across **Dashboard**, **Students**, **Fee Register**, **Bills & Print**, **Results**, **Promotion**, **Reports**, **History**, and **Settings**.<br>2. Open a **Student Profile**. | Every page displays exactly ONE title with a one-line subtitle. Student Profile displays a single consolidated set of buttons in the hero banner, with secondary status changes grouped under a "More Actions" dropdown. |
| **H** | **Consistent Text Scale** | 1. Open the top-right user menu.<br>2. Toggle **Normal**, **Large**, and **Extra Large** text sizes.<br>3. Inspect typography across tables, headers, and cards. | Typographic scale strictly follows: Page title 30px, Section title 22px, Body/table text 16px, Table header 14px, and Small chips 13px. Text size scales smoothly across all screens and persists in `localStorage`. |
| **I** | **Settings Screen Design** | 1. Go to **Settings** as Owner.<br>2. Check the left section list.<br>3. Edit a field in Fees or Printing.<br>4. Scroll down to inspect the sticky footer bar. | Left navigation is wide (288px) and labels wrap cleanly without ugly ellipsis truncation. Each category is presented as a clean Card in a 2-column grid. The footer stays sticky at the bottom with "Save Settings", "Reset to Defaults", and an unsaved indicator. |
| **J** | **Student Profile Design** | 1. Open any student's profile from **Students** or search.<br>2. Review the hero banner, key facts chips, and the 4 KPI summary cards.<br>3. Navigate through the 5 short tabs: **Overview**, **Fees**, **Results**, **Family**, **History**. | Admission dates and roll numbers display valid values (or "Not set" in muted text with an Edit link). The 4 cards highlight Month Payable, Arrears, Last Result %, and Siblings. All tabs load cleanly without clutter. |
| **K** | **Simplicity & Polish** | 1. Review the primary navigation sidebar.<br>2. Click **More Tools** to see secondary tools.<br>3. Test how quickly a non-technical user can find "Receive fee", "Print vouchers", "Enter marks", and "Add student" on the Dashboard. | Everyday tasks are front and center in the sidebar and Dashboard. Less frequent tools (Reports, History, Excel Import) are tucked under "More Tools". Cards feature subtle layered shadows, hover lifts, and 150-200ms transitions. |
| **L** | **End-to-End Persistence** | 1. Perform a full workflow: Add a student, record a fee payment, enter examination marks, promote a class, re-admit a student.<br>2. Refresh the browser (`F5`).<br>3. Sign out and sign back in. | All records, dues, marks, and audit logs persist identically in browser storage across refreshes and authentication sessions. |

## Latest Round Manual Checklist (Problems 1 - 4)

Run `npm.cmd test` (77 passed), `npm.cmd run check:pages` (all 10 pages passing with zero errors), and `npm.cmd run build` before manual verification.

| Problem | Feature / Area | Manual Verification Steps | Expected Result |
|---|---|---|---|
| **1** | **Results Page Blank Root Cause & Hardening** | 1. Open `http://localhost:5173/` in a fresh Incognito window or after resetting storage.<br>2. Complete 2-step setup or sign in.<br>3. Click **Results** in the sidebar.<br>4. Run `npm.cmd run check:pages` to run the automated Playwright browser test suite across all 10 sidebar pages.<br>5. Open Settings → Backup and check the "Reset Local Data" button as Owner. | Results page renders immediately without errors. Both root causes fixed: `saveMarks` defined in root scope and `session` undeclared reference replaced with `selectedSession`. Schema version 4 migration fills defaults on load. Owner "Reset Local Data" button prompts with clear warning before clearing IndexedDB/localStorage. All 10 pages render without horizontal scroll or error boundary. |
| **2** | **Removal of All "Copy" Helpers** | 1. Navigate to **Settings** → **Subjects by Class**.<br>2. Inspect each class subject list.<br>3. Navigate to **Settings** → **Class Fees** table.<br>4. Check table columns and controls. | All "Copy subjects from ...", "Copy from class" dropdowns, and "Copy" buttons have been completely removed. No traces of copy buttons remain in subjects or class fees. |
| **3** | **Button and Control Sizing & Layout Overflow** | 1. Resize browser viewport to 1366px width.<br>2. Navigate across all 10 pages and inspect horizontal scrollbar.<br>3. In Settings → Class Fees, inspect "Set same value for all classes" select ("Monthly tuition") and the Amount input + Apply button.<br>4. Open Fee Register or Bills & Print; click the MonthPicker button.<br>5. Scroll Settings section list up and down. | No button or label wraps awkwardly into two lines (`whitespace-nowrap w-auto`). "Monthly tuition" select option is fully readable and does not truncate. MonthPicker popover opens in a portal on `document.body` above sticky bars with `z-[99999]`. No horizontal scrollbar appears on any page at 1366px width. Settings section list never slides underneath the fixed sidebar. |
| **4** | **Redesigned Login & First-Time Setup** | 1. In an Incognito window, open `http://localhost:5173/`.<br>2. Observe the centered card (max-w 960px, rounded-3xl, soft shadow) with left brand panel and right form panel.<br>3. On First-Time Setup: verify 2 steps (Step 1 Owner, Step 2 Admin), step indicator pills, show/hide password toggle, and friendly hints.<br>4. On Login: verify two big selectable cards for "Owner" and "Admin" with badges and descriptions, show/hide toggle, and "Open school office" button. | Clean modern centered card. Left panel explains "Your records stay private", "Works even without internet", and "Easy for everyone" with zero technical jargon. Responsive on mobile (brand panel hides smoothly). Passwords securely hashed with PBKDF2 Web Crypto. |


Run `npm.cmd test` (66 passed) and `npm.cmd run build` before manual verification.

| Problem | Feature / Area | Manual Verification Steps | Expected Result |
|---|---|---|---|
| **1** | **Results Tab Blank & Smoke Tests** | 1. Run `npm.cmd dev` and sign in.<br>2. Click **Results** in sidebar.<br>3. Switch between Nursery, KG, PGJ, PGS, Class One, etc.<br>4. Run `npm.cmd test` to verify `src/pages.smoke.test.jsx`. | Results view renders immediately with no blank screen or reload loops. Default class subjects and maxima appear properly. Any unexpected error in development displays the exact error message and stack trace in the Error Boundary instead of hiding it. All 11 pages pass automated smoke testing without thrown errors or `console.error`. |
| **2** | **Huge Empty Gap on Screen** | 1. Navigate to Dashboard, Students, Fee Register, Bills & Print, and Settings at 1366px screen width.<br>2. Inspect spacing between the top bar and the Page Header.<br>3. Scroll down the page.<br>4. Open Bills & Print -> Preview & Print -> Print now (`Ctrl+P`). | No large empty gap above the page title. The title sits directly beneath the top bar (24px padding). Scrolling down is smooth without runaway whitespace. On screen, `#print-root` is strictly `display: none !important;`. In `@media print`, `#print-root` displays the printable document while hiding `#root`. |
| **3** | **MonthPicker & Per-Class Academic Year** | 1. Open Fee Register, Bills & Print, and Reports.<br>2. Click the month selector button.<br>3. In the popover, click previous (`‹`) and next (`›`) year buttons. Verify 12-month grid.<br>4. Note that the current month is tagged "Current" and months with bills/payments display an indicator dot. Future months beyond next month are disabled.<br>5. Open **Promotion**.<br>6. Notice per-class academic year status table (e.g., "Academic year 2026-27, not yet promoted").<br>7. Try promoting Class 8 while Class 9 still has students. Notice warning ("Class Nine still has N students; promote Class Nine first").<br>8. Check Owner override checkbox if signed in as Owner.<br>9. Select multiple classes; verify promotion proceeds from highest class downward.<br>10. Promote Class 10; verify status updates to "Passed Out".<br>11. Open **Results**; verify the Academic Year dropdown shows the class's current year and retains past years' marks. | Shared MonthPicker popover replaces all old hardcoded month dropdowns across all pages. No hardcoded 2025/2026/2027 years in app logic. Class academic year is tracked per class independently. Destination class unpromoted safeguard prevents student overwriting, and previous session marks are preserved under `(session, class, term)`. |
| **4** | **Login Session-Only & Inactivity Timeout** | 1. Open app in a new browser tab/window; verify login prompt appears.<br>2. Sign in as Owner or Admin.<br>3. Close the tab or browser, then open a new tab to `http://localhost:5173/`.<br>4. Verify app asks for password again (session not remembered by default).<br>5. In **Settings -> Users and Security**, check "Remember me on this computer" (Owner only). Refresh or open new tab; verify session is retained.<br>6. Test inactivity timeout: set timeout to 1 minute, remain idle for 60 seconds; verify automatic sign-out.<br>7. Click Sign out; verify both `sessionStorage` and `localStorage` session tokens are cleared. | Sessions default to `sessionStorage` and expire upon tab/browser closure. Passwords are only stored salted and hashed (PBKDF2). Remember Me persists in `localStorage` only when explicitly enabled by Owner. Automatic sign-out occurs upon inactivity timeout. |

> **Note on Local UI Session Barrier vs Google Sheets Backend:**
> In local demo mode, session state, salted PBKDF2 credential hashes, and permissions are enforced locally inside the browser (`sessionStorage` and Web Crypto API). While this secures the local browser interface against casual access, device restarts, and idle timeouts, true cryptographic authorization and server-side data access control require configuring the deployed Google Apps Script backend. When operating with Google Sheets, Apps Script handles identity validation and API access tokens on the server side.

---

## Comprehensive QA Verification Checklist (Areas 1 – 6)

Execute automated suites before manual walkthrough:
- Unit logic & calculation suite: `npm.cmd test` (120 passed)
- Full Playwright E2E browser suite: `npm.cmd run test:e2e` (51 passed)
- Full-page inspection & console cleanliness: `npm.cmd run check:pages` (10/10 pages passed, 0 errors)
- Production compilation & tree-shake build: `npm.cmd run build` (Clean exit)

| Area | Feature | Manual Verification Steps | Expected Result |
|---|---|---|---|
| **Area 1** | **Core Logic & Sibling Concessions** | 1. Open Fee Register in October 2026.<br>2. Inspect Ali Aslam (Class Ten): 2000 tuition + 500 paper fund + 100 other = 2600.<br>3. Inspect Zainab Rashid (Two) & Areeba Imran (KG): 50% tuition discount applied strictly to 3rd child by admission order.<br>4. Inspect Daniyal Abbas & Hussain Muneer: 0 total, "No Fee". | Fee calculations reconcile 100% with `reference/AMS_Dummy_Data.xlsx`. No late fees or fines anywhere. Sibling discounts recalculate dynamically if an older sibling leaves or rejoins. |
| **Area 2** | **End-to-End User Flows & RBAC** | 1. In empty storage, start app and test setup password (<6 chars rejected).<br>2. Sign in as Admin; notice History is omitted from the sidebar.<br>3. Open Settings as Admin; notice "Reset Local Data" is hidden.<br>4. Sign in as Owner; add student, view profile, mark Left School with reason, and re-admit. | Setup enforces valid credentials. Admin role is strictly restricted from sensitive views and actions. Re-admission preserves Reg. No. and Family ID, sets status to Active, and allocates next Roll No. |
| **Area 3** | **Print Production & Media Isolation** | 1. In Bills & Print, click "Preview & print vouchers" and press `Ctrl+P`.<br>2. Check that page count = `ceil(N / 4)`.<br>3. In Results, click "Print Result Cards" and press `Ctrl+P`.<br>4. In Fee Register, click "Print Register". | All application chrome (`#root`) is completely hidden. Dedicated `#print-root` renders. Vouchers display exactly 4 per A4 page in a 2x2 grid with 139mm height. Result cards display 1 per page with Urdu motto. Fee register prints a tabular ledger with grand totals. |
| **Area 4** | **Responsive UI & Typography** | 1. Test at 1366x768, 1920x1080, and mobile 390x844 (portrait) / 844x390 (landscape).<br>2. Open user menu and switch text sizes: Normal (16px), Large (18px), Extra Large (20px).<br>3. Check MonthPicker popover. | Zero horizontal scrollbars across all viewports. Typography scales cleanly without overlapping or truncated text. MonthPicker popover opens in a portal on `document.body` with `z-[99999]`. Floating Help button sits at bottom-right without obstructing tables. |
| **Area 5** | **Robustness & Large-Scale Performance** | 1. In Students, add a student with Urdu name (`محمد حمزہ رضوان`) and father name (`حافظ محمد رضوان`).<br>2. Add a student with a 60+ character name.<br>3. In Fee Register, test typing with 600 students.<br>4. Inspect browser console. | Urdu and extended text render accurately without mojibake or table overflow. Search and typing response under 600 students is instantaneous (< 20ms filter, < 8ms typing). Zero console errors or warnings. |
| **Area 6** | **Production Build & PWA Readiness** | 1. Run `npm.cmd run build` and `npm.cmd run preview`.<br>2. Inspect `manifest.webmanifest` and `sw.js`.<br>3. Open DevTools Application tab. | Build compiles cleanly into `dist/`. Service worker provides offline shell caching in production while automatically unregistering in development mode. No secrets or credentials committed. |

---

## Parts 1 through 6 Complete Feature Verification Checklist

Run `npm.cmd test` (120 passed) and `node scripts/test-e2e.mjs` (51 passed) before manual walkthrough.

| Part | Component / Flow | Manual Verification Steps | Expected Result |
|---|---|---|---|
| **Part 1** | **Pure Fee Engine (`src/lib/feeEngine.js`)** | 1. Open **Fee Register** in October 2026.<br>2. Verify standard tuition is derived from Settings > Fees for the student's class (respecting effective from month).<br>3. Verify 3rd sibling by admission order receives strictly 50% tuition discount.<br>4. Verify arrears equal `max(0, TotalPayable(M-1) - Received(M-1))` calculated dynamically from payments table.<br>5. Check paper fund and exam fee appear only in ticked months from Settings.<br>6. For No Fee students, verify total is 0 and status is "No Fee". Single voucher print shows blocking alert; bulk print skips No Fee students and shows inline banner with skipped student names.<br>7. In Fee Register row, type an amount in Received: Remaining and status update live without saving. "Paid in full" button fills exact remaining.<br>8. Click "Receive for family": payments distribute to oldest arrears across all siblings in admission order first, then current month charges.<br>9. Click "Recalculate bills": preview modal displays changes before applying.<br>10. As Owner, open **Reports** and click "Run Fee Audit". | All 9 Fee Register columns display correct values. No stored `classFee`/`tuition` on student records. Arrears carry forward properly. Family waterfall correctly settles oldest debts first. Fee audit displays green banner: "All fees verified: 30 of 30 students match the fee engine rules". |
| **Part 2** | **Results & Class Performance** | 1. Open **Results**.<br>2. Notice sub-tabs: **Marks Entry** and **Class Performance**.<br>3. In **Settings > Results**, verify Subject Pass Marks (default 33%) and Overall Pass % (default 33%).<br>4. In Marks Entry, verify navigation: Previous on left, Next on right, "Student x of y" in center (both top and bottom), plus "Save and next".<br>5. Enter marks: press Enter on written score to focus oral score; press Enter on oral to focus next student or save.<br>6. Verify PASS/FAIL badge with explicit fail reason (e.g. failed subject, absent, or low %).<br>7. In **Class Performance**, check KPI cards (Total Students, Pass Rate, Class Average), Top 3 podium showcase with medals (🥇 1st, 🥈 2nd, 🥉 3rd), percentage distribution bar chart, and all classes overview.<br>8. Open **Result Gazette**: verify sort buttons (Position, Name, Reg. No.), top 3 medals and row tints (gold/silver/bronze), soft red row tint for FAIL, soft gray for ABS. Verify setting "Failed students get a class position" (shows "-" when disabled).<br>9. Try printing result cards with no marks entered (warning modal blocks print), or partial marks entered (3-option modal: Mark ABS, Mark —, or Cancel). | Marks entry is intuitive with smooth keyboard navigation. Pass/fail logic and fail reasons are explicit. Class performance analytics provide instant visibility. Missing/partial marks warnings prevent incomplete result card printing. |
| **Part 3** | **Print Settings (1 vs 2 Cards, 2/4/6 Slips)** | 1. Open **Settings > Printing**.<br>2. Set "Result cards per A4 page" to **2 cards per page** and Save.<br>3. Go to Results, select All Classes, click "Print Result Cards" and press `Ctrl+P` (or generate PDF in automated test).<br>4. Check page count: 32 cards produce exactly 16 pages (two A5 cards stacked vertically with thin dotted cut line).<br>5. Set "Result cards per A4 page" to **1 card per page** and print: 32 cards produce exactly 32 pages.<br>6. Test "Fee slips per A4 page": 2 slips -> 15 pages; 4 slips -> 8 pages; 6 slips -> 5 pages. Reload and verify settings persist. | Saved print settings are applied dynamically on every render. Result cards cleanly fit A4 pages without overflowing or creating blank pages. Slips layouts (2, 4, 6) adhere to page budgets. |
| **Part 4** | **Month Picker (Infinite Navigation & Restrictions)** | 1. Open **Fee Register** or **Bills & Print** and click the MonthPicker button.<br>2. Use year navigation (`‹` and `›`) or type a year to navigate infinitely into the future (2030, 2035) or past (2020, 2024).<br>3. Verify all 12 months are selectable for viewing historical records or future layouts.<br>4. On future months beyond next month, verify bill generation is restricted ("Advance billing restricted: bills can only be generated up to next month") unless overridden by Owner. | Year navigation is unrestricted. Viewing past and future months works seamlessly. Uncontrolled advance billing is safely guarded while allowing Owner overrides. |
| **Part 5** | **User Management with Names & Roles** | 1. In a fresh session, observe First-Time Setup: Owner name defaults to "Muhammad Tariq" and Admin name defaults to "Ayesha Khan" (editable).<br>2. Sign in: select person name from dropdown or cards and enter password.<br>3. Open **Settings > Users & security** as Owner.<br>4. Inspect User Accounts table: displays Name, Role, Status, and Last Sign In.<br>5. Click "Add Administrator", enter name and password, and create an additional Admin.<br>6. Click "Deactivate" on an Admin; verify they cannot sign in while deactivated.<br>7. Edit a user's display name; sign in as that user and verify topbar/history records their name. | Authentication and authorization work with person names and roles. Owner has full user account governance. Payments and audit history record the user's person name. |
| **Part 6** | **Registration Number Configuration** | 1. Open **Settings > Numbering**.<br>2. Verify Reg. No. Format select (Alphanumeric vs Numeric) and Numbering Prefix input (default 'A').<br>3. Open **Students > Add student**: Reg. No. displays auto-assigned read-only preview (e.g. `A26012`).<br>4. Save student and verify the alphanumeric format persists across student register, fee register, profile, and results.<br>5. Verify alphanumeric natural sorting (e.g. `A26001` before `A26010`). | Registration numbers support custom alphanumeric prefixes and formats. Natural comparison sorting ensures consistent alphanumeric ordering everywhere. |


