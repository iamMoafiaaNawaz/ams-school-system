# TASKS.md: Work list for AMS Model School app

This is an EXISTING app (React + Vite + Tailwind, local data adapter, Sheets adapter). REQUIREMENTS.md is the source of truth for what it should do. Do NOT rebuild or create a new project. Keep everything that works.

## How to use this file (instructions for the coding agent)

- When I say "do items X to Y", do only those items. Item 0A is the design foundation: every item after it must use the UI kit and design tokens built in 0A.
- Some items may already be partly or wrongly done by an earlier attempt. For each item, first CHECK THE REAL BEHAVIOUR in the code (not just that a screen exists), then fix whatever is missing or wrong. List in your final summary which parts were already correct.
- Commit after each numbered item with a clear message. Keep `npm run build` and `npm test` passing. Add tests for every logic change. Add each item to TESTING.md as a manual checklist (how to reproduce the old problem, what should happen now).
- Record every decision you make in ASSUMPTIONS.md.
- Do not ask me questions unless truly blocked.
- At the end, give a short summary: what changed, what is still partial, and 5 things I should test first.

---

## 0A. DESIGN FOUNDATION (do this before anything else)

The app currently looks like a plain command-line or form tool: flat white pages, small text, stacked inputs, little visual hierarchy. I want it to feel like a modern, friendly, colourful GUI application that a school admin enjoys using, similar in polish to a good SaaS dashboard. Use Tailwind CSS plus a small amount of custom CSS (in @layer components and CSS variables) to achieve this. Do NOT add a heavy component library with its own default look. Headless helpers (Radix UI or Headless UI) and lucide-react icons are fine. Keep it light and fast, and make sure it works offline (bundle fonts locally with @fontsource, no CDN links).

### Design goal in one line
Make it a beautiful, attractive, easy-to-use GUI: something people want to click, not a text-and-forms tool. The look should be on the level of modern web apps such as Stripe's dashboard, Notion or Linear: clean, colourful where it helps, lots of white space, visual elements instead of plain text.

### Make it feel like a GUI, easy to use (rules for every screen)
- Every page has ONE obvious primary action as a big coloured button; secondary actions are quieter (outline or ghost buttons).
- Put an icon next to every button label and every menu item. Use visual elements instead of plain text wherever possible: cards, tiles, avatars, coloured chips, progress bars, small charts, big numbers.
- Use big clickable tiles for main actions (e.g. Add Student, Make Bills, Print) instead of text links.
- Multi-step jobs use a simple guided flow with a step indicator (for example Make Bills: choose month, preview, confirm; Promotion: choose class, review, confirm).
- Instant visual feedback everywhere: hover and pressed states, loading spinners, a green tick when saved, smooth short animations.
- Plain, friendly labels with short helper text under fields and small (?) tooltips; no technical words.
- Searchable dropdowns, large touch targets, sensible defaults so the admin types as little as possible.
- Same layout and button positions on every page so the admin always knows where things are.

### Design tokens (one place only: tailwind.config + CSS variables)
- Colours from REQUIREMENTS.md Part B, extended into full tints (50 to 900): deep blue #1E3A8A (brand), bright blue #2563EB, sun amber #F59E0B (accent), emerald/teal gradient #059669 to #0D9488 (print actions only), green (paid), red (unpaid/danger), orange (partial), slate neutrals. Page background soft slate (#F1F5F9), surfaces white.
- Rounded corners (cards rounded-2xl, inputs/buttons rounded-xl), soft layered shadows, consistent spacing scale, 150ms transitions, subtle hover lift on cards. Respect prefers-reduced-motion.
- Fonts: Inter (or Plus Jakarta Sans) for English, Noto Nastaliq Urdu for Urdu text, both bundled locally.
- Type scale (rem-based): body 16px, table text 16px, table headers 14px semibold, labels 15px medium, inputs and buttons 16px, page title 30px bold, section title 22px semibold. Nothing smaller than 14px except small status chips (13px). Muted text no lighter than slate-600. Line height at least 1.5.
- Add a "Text size" control (Normal / Large / Extra large = root font size 16 / 18 / 20px) in the user menu. It applies to every screen, is remembered after refresh, default "Large". It must NOT affect print layouts.

### Reusable UI kit (src/components/ui) and rule: every screen uses it
Build and use: Button (primary, secondary, ghost, danger, and a PRINT variant with emerald-teal gradient; sizes; icon support; loading state), Card, PageHeader (breadcrumb, title, subtitle, action buttons on the right), Input, Select, NumberField (digits only, no spinners, no wheel changes), Switch, Checkbox, Badge/StatusChip (coloured dot + label), Stat card, Tabs, DataTable, Modal, Drawer (slide-in, for Add Student and similar), EmptyState (with a simple inline SVG illustration and a call-to-action button), Skeleton loaders, InlineMessage (success / error shown next to the relevant button or field). No one-off inline styling or leftover tiny text utilities (text-xs and text-[10px] to text-[13px]); replace them.

### App shell
- Sidebar: deep-blue gradient, logo tile at the top, lucide icon + 16px label for each item, active item shown as a light pill with an amber accent bar, hover states, collapses to a bottom tab bar on phones.
- Top bar: global search (Ctrl+K), Excel Backup button, user avatar menu (role, text size, sign out).
- Content area: soft grey background with white cards; PageHeader on every page.

### Login screen
Split layout: left brand panel with blue-to-teal gradient, large AMS logo, school name and a short tagline, subtle decorative shapes; right side a clean card with role selector, password field with show/hide, and the "Open school office" button.

### Dashboard
- Greeting banner (gradient, logo/sun motif) with the date and the current month.
- KPI cards with a coloured icon circle, big number and small caption: Active students, Expected this month, Received, Pending, Waived (No Fee).
- Large quick-action tiles with icons: Add Student, Make Bills, Print Vouchers, Enter Marks, Search Student.
- A simple chart (use recharts): collection by month and students by class. Lists: recent activity and top pending families.
- Skeleton loaders while data loads, helpful empty states when there is no data.

### Tables that feel like Excel but look modern (Students, Fee Register, marks, Settings tables)
Sticky header and sticky first column, zebra rows, row hover highlight, visible active-cell outline for inline editing, Tab/Enter/arrow navigation, status pills, row actions that appear on hover, sticky totals row, comfortable row height (at least 52px), tables scroll horizontally inside their own container only.

### Layout and quality rules
- Laptop width (1366px) first; also check phone width. Nothing overlaps, no page-level horizontal scroll, the floating Help button never covers content.
- Buttons and inputs at least 44px high, visible focus rings, contrast at WCAG AA.
- Avoid: monospace text, default browser-looking controls, long stacked plain forms, walls of text. Group fields in cards with icons and short helper text.
- Print layouts (fee slip, result card, register) have their own print CSS and must NOT be affected by any of the above.
- Write DESIGN.md documenting the tokens and the UI kit components.

---

## 0B. DESIGN PASS ON ALL OTHER SCREENS (do after items 1 to 9, as part of item 10)

Apply the 0A design system to every remaining screen so the whole app looks consistent: Students list, Student Profile (banner header with avatar, tabs: Overview, Fees, Results, Family, History), Fee Register, Bills & Print (Print Station with preview), Results (marks entry, Gazette), Promotion, Reports, Settings (left section list with cards), Add Student drawer, all modals and empty states. Check every screen at 1366px and at phone width at the three text sizes, and fix anything that overflows, wraps badly or overlaps.

---

## 1. SETTINGS: COMPLETE SETTINGS SCREEN

The Settings screen currently only has "Subjects by class". Rebuild it as a proper Settings area with a left-side list of sections (tabs on phone). Keep the existing subject management working. Every section has its own "Save settings" button, "Reset to defaults", an "Unsaved changes" indicator and a warning before leaving unsaved; nothing saves automatically. Every save writes a History entry (old value -> new value). All settings persist (local adapter and Sheets adapter, in the Settings table).

Sections:
a) School info: school name, address, phone, session label (e.g. 2026-27), session start month, logo (upload to replace the logo everywhere: header, login, slips, result cards).
b) Classes: ordered list of classes (default Nursery, KG, PGJ, PGS, One, Two, Three, Four, Five, Six, Seven, Eight, Nine, Ten). Order is editable (move up/down). "Next class" in promotion uses this order; the last class promotes to "Passed Out".
c) Fees (per class): a table, one row per class, editable columns: Monthly tuition fee, Paper fund amount, Exam fee amount. Defaults from REQUIREMENTS.md (Nursery, KG, PGJ, PGS 1200; One to Seven 1500; Eight 1800; Nine, Ten 2000; paper fund 500; exam fee 0). Helpers: "Set same value for all classes" and "Copy from another class". A rate change applies only to bills generated after the change (choose an "effective from" month) and never silently changes bills already generated; the confirm box says so.
d) Paper fund and exam fee months: for the session, a 12-month checkbox grid for Paper Fund months and another for Exam Fee months, with a hint like "Usually 3 months". Billing adds paper fund / exam fee only in ticked months. The old is_paper_fund_active toggle must be removed or driven by this grid. Bill generation must use the per-class amounts from (c) and these months.
e) Discounts and No Fee: sibling discount on/off, which child gets it (default 3rd, by admission order = Reg. No. order within the family), discount percent (default 50), and a note that it applies to tuition only. Manage the No Fee statuses (Orphan, Staff Child) and a maximum allowed discount %. No late fee or fine anywhere.
f) Results: subjects by class (existing screen), grade bands table (editable: from %, grade; defaults A+ 80, A 70, B 60, C 50, D 40, F below), pass percentage, term names (1st, 2nd, Final), and the rule "Absent subject counts as: 0 marks / excluded from total" (default 0 marks).
g) Numbering: Reg. No. format (default: last 2 digits of admission year + 3-digit serial for that year), Roll No. rule (next number within the class), Family ID format F####, Receipt No. starting number.
h) Printing: fee slips per A4 (2 / 4 / 6, default 4), result cards per A4 (1 / 2, default 1), due date day of month, editable Urdu note text on the fee slip with a "show note" switch, school header text.
i) Users and security: change Owner and Admin passwords (Owner changes both, Admin changes only their own), session timeout in minutes (default 60).
j) Backup: Excel backup now, and (Owner only) restore from backup.

Permissions: Owner sees all sections. Admin can edit Fees, Paper fund months, Discounts, Results, Printing and their own password; Numbering, Classes, School info, Backup restore and Users are Owner-only (hidden or read-only for Admin).

Everywhere else in the app, rates, months, discounts, class order, grade bands and numbering must be read from these settings, not hard-coded. Add tests: changing the Class 8 tuition changes only future bills; paper fund appears only in ticked months and uses each class's amount.

---

## 2. MARKS ENTRY: one student at a time

Currently the Results screen lists every student with one row per subject, repeating the student's name. Replace it:
- Select Class, Term (and session) at the top, then pick ONE student (searchable dropdown plus Previous / Next student buttons and "x of y").
- Show only that student's subjects, one row per subject: Subject | Written (max shown, e.g. "/ 100") | Oral (max, e.g. "/ 50") | Subject Total (obtained / max) | Absent checkbox.
- At the bottom: Grand Total (obtained / max), Percentage, Grade, Position (live-updated), plus Class average.
- Each class uses its own subject list and totals from Settings.
- An explicit "Save marks" button and "Save and next student". Show "Unsaved changes" while editing and warn before leaving with unsaved changes. Nothing is saved automatically.
- Validation: marks cannot exceed the subject's max; the message appears under that field.
- Absent: a per-subject Absent checkbox and one "Absent in whole term" switch. Absent disables the marks fields and shows "ABS" in the Result Gazette and Result Card, and follows the Absent rule in Settings. It is not a validation error.
- Result Gazette and Result Card show for each subject: Written, Oral, Subject Total and max, and at the end Grand Total / Out of, Percentage, Grade, Position.

---

## 3. NO NUMBER SPINNERS, NO WHEEL CHANGES (everywhere)

Remove the up/down arrows and make sure scrolling the mouse wheel over a field never changes its value. Do this app-wide (marks, discount %, fee amounts, received amount, settings, etc.): use a shared NumberField component (type text, inputMode numeric, digits only, optional decimals) and never use type=number. Also make sure scrolling the page with the mouse over a select never changes its selection.

---

## 4. REAL LOGIN

Right now any non-empty password opens the app ("Local demo"). Replace it with real authentication:
- First run: Owner sets the Owner password and the Admin password. Passwords are stored hashed and salted (Web Crypto PBKDF2 in local mode; server-side hash in Sheets mode). A wrong password is rejected with an inline message. Remove the "any password works" text.
- Role + password login screen with the logo. Sessions expire after inactivity (setting in 1i). Sign out works. After 5 wrong attempts, lock for 1 minute.
- Every protected route redirects to login when not signed in. Owner-only items stay hidden from Admin.

---

## 5. PROMOTION

- "Next class" is currently wrong (Seven shows Six, Ten shows Nine). Use the class order from Settings 1b. The last class promotes to "Passed Out".
- Show a preview table: student, current class, new class (e.g. Seven -> Eight), with a "Hold back" tick per student.
- On confirm, each promoted student must correctly switch everything: Class and Class ID, a new Roll No. in the new class, the new class's tuition rate and paper fund and exam fee, the new class's subjects and totals in marks entry, the fee register and bills. Arrears and payment history carry over, sibling discount is recalculated, and old class results stay in history under the old class and session (key marks by session + class + term so nothing is overwritten).
- Automatic backup before promotion, an Undo for the last promotion, and a History entry.
- Test: promote a Seven student and assert class, rate, subjects, roll no, and old results kept.

---

## 6. FEE REGISTER: SAVE AND SUMMARY

- Received and Date fields become editable draft values with a clear "Save payments" button and "Discard changes". Show "Unsaved changes" and warn before leaving. After saving, show a confirmation next to the button.
- Dates are displayed and entered as dd/mm/yyyy.
- Under the table add a compact summary card for the selected month and class: Expected, Received, Remaining (pending), counts of Paid / Partial / Unpaid / No Fee, and a "Pending list" button that opens the defaulters list for the selection.
- Receiving more than the total is blocked with an inline message.

---

## 7. STUDENT PROFILE (complete)

Clicking a student anywhere (Students list, search, Fee Register, Results, family siblings) opens a full Student Profile page with:
- Header: avatar by Sex (until a real photo exists), name, Reg. No., class, roll no., father's name, Family ID, status, admission date, and an Edit button.
- Fee structure: class tuition rate, discount %, sibling discount if any, paper fund, other charges, and this month's payable.
- Fee history by month (fee, arrears, total, received, remaining, status) and the payment list, with buttons: Print this month's voucher, Print receipt.
- Family: all siblings with class and a link to each profile, and the family's combined dues for the month.
- Results: every term and session with subject-wise marks, grand total, percentage, grade, position, and a Print Result Card button.
- History of that student (admission, class changes, status changes).

---

## 8. ERRORS AND MESSAGES WHERE THE USER IS WORKING

Errors currently appear at the top-right of the screen. Change this:
- Validation and save errors appear inline: under the field that is wrong, and a short summary directly above the Save button of that form or modal. Never in a top-right toast.
- Success messages ("Saved") appear next to the button that was pressed (fade after 3 seconds, with a close button).
- Remove the global top-right toast component for errors entirely. Make sure the floating Help button never covers buttons or tables.

---

## 9. ADD STUDENT: SYSTEM-ASSIGNED NUMBERS

- The Add Student form must really save (validate, save through the data adapter, appear immediately in Students, Fee Register and Marks entry, survive refresh). Check Edit Student and status change for the same problem.
- Remove the Reg. No. input from the admission form. Show it as a read-only preview that the system fills using the format in Settings 1g (default: last 2 digits of the admission year + 3-digit running serial for that year, e.g. 26012). It must always be unique: check again at save time and recompute if it was taken meanwhile.
- Roll No. is automatic: next number within the chosen class.
- Family ID: reuse the existing one if the Father's name matches an existing family (ask "Is this the same family as ...?" showing the match when names are similar), otherwise a new F#### number.
- Existing students keep their current Reg. Nos. Only the Owner can edit a Reg. No. afterwards, and the duplicate check still applies.

---

## 10. FINAL CHECK

- Fix any console errors and warnings you notice.
- Make sure everything above persists after page refresh and after sign out / sign in.
- Do item 0B (design pass on all screens) and re-check text size and layout on every screen at all three text sizes.
- Summarise at the end: what changed, what is still partial, and the 5 things I should test first.
