# AMS Model School: Comprehensive QA Test Plan

## 1. Overview & Objective
This QA Test Plan defines the comprehensive testing methodology, verification procedures, and acceptance criteria for the AMS Model School Management System (React + Vite + Tailwind CSS). The system manages student admissions, monthly fee billing, family fee registers, examination results, academic year promotions, and print production for slips, gazettes, and registers.

The single source of truth for all business and functional requirements is `REQUIREMENTS.md`, and the authoritative test dataset is `/reference/AMS_Dummy_Data.xlsx`.

---

## 2. Testing Scope & Areas

### Area 1: Core Business Logic (Vitest & Excel Verification)
1. **Fee Calculation & Schedule Verification:**
   - Class tuition rate + paper fund (only in configured months) + exam fee (only in configured months) + other charges - discounts.
   - Comprehensive reconciliation against the "Final Fee" column in `Fee Entry` for all 30 dummy students.
   - Zero late fees and fines anywhere in the application.
2. **Sibling Concessions:**
   - 50% discount on tuition only for the 3rd child (and subsequent children) sorted by admission / Reg. No. order within the same Family ID.
   - Dynamic recalculation when siblings leave, are promoted, or re-admitted.
3. **Arrears & Billing State:**
   - Automatic carry-forward of unpaid balances month-to-month.
   - Status transitions: Paid, Partial, Unpaid, and No Fee.
   - Overpayment blocking and strict non-negative constraints.
   - Family collection ("Receive for family") allocating funds to oldest arrears first, then current charges.
   - "Paid in full" action correctly zeroing dues.
4. **Bill Generation Idempotency:**
   - Generating bills repeatedly for the same month must not duplicate bills or overwrite existing paid transactions.
   - Inactive / left students must not receive bills.
   - Rate modifications take effect only from the designated effective month forward.
5. **Examination Marks & Ranking:**
   - Maximum bounds validation per class-specific subject configuration (Written & Oral).
   - Absenteeism handling for both rules ("Count as Zero" and "Exclude from Totals").
   - Tie-aware rank assignment (e.g., ties at position 1 skip position 2, assigning next student position 3).
   - Academic year and term keying `(session, term, class)`.
6. **Promotion & Re-admission Logic:**
   - Promotion follows Settings sequence; Class 10 graduates to "Passed Out".
   - "Hold Back" prevents advancing designated students.
   - Destination class occupied warning; undo functionality reverts state safely.
   - Re-admission maintains original Reg. No. and Family ID, allocates next class Roll No., supports keep/clear arrears option (Owner only), and restarts billing from re-admission month.
7. **Identifier Numbering:**
   - Reg. No. formatted as `YY + 3-digit serial` (e.g. 26001). Concurrency/rapid admission safety.
   - Roll No. sequentially allocated per class.
   - Family ID format `F####` with intelligent reuse by matching father name.
8. **Month Picker & Settings Persistence:**
   - Default to current month, dynamic calendar bounds, disabled future months.
   - Settings modifications persist in storage and immediately affect dependent components.

---

### Area 2: End-to-End User Flows & Authorization (Playwright Automation)
1. **Authentication & Session Lifecycle:**
   - Initial setup wizard for Owner and Admin passwords.
   - Password verification with PBKDF2 Web Crypto hashing.
   - Lockout after 5 failed attempts (60-second cooldown).
   - Session boundary: tab/browser closure requires re-login unless "Remember Me" is enabled.
   - Idle session timeout triggering automatic sign-out.
2. **Role-Based Access Control (RBAC):**
   - Owner access to all sections including sensitive operations: Student Deletion, History, Reset Local Data, Numbering configuration, and Users & Security.
   - Admin restriction: attempt to access Owner-only views or perform Owner actions must be blocked and hidden from navigation and direct route access.
3. **Operational Workflows:**
   - Admission of new student, student profile updates, marking Left School with reason, re-admission.
   - Class promotion execution and rollback.
   - Marks recording, validation alerts, and batch saving.
   - Fee payments (individual and family allocations).
   - Excel Import preview and reconciliation with valid and corrupt workbooks.
   - Excel Backup export (.xlsx) round-trip verification.

---

### Area 3: Print Production & Document Formatting
1. **Fee Vouchers / Slips:**
   - Exactly 4 slips per A4 page in 2x2 grid.
   - Slip 1 starts immediately on Page 1 (no application UI, navigation, or blank header page).
   - Page count matches expected math: `ceil(N / 4)`.
   - Distinct cut lines between slips, no spillover across pages.
2. **Result Cards:**
   - Exactly 1 student card per printed page.
   - Urdu school motto/note renders clearly with proper RTL styling.
   - Subject table and teacher remarks fit within page bounds without overflowing.
3. **Fee Register Ledger:**
   - Tabular layout accommodating 40+ rows per page.
   - Table header repeats across consecutive printed pages.
4. **Volume Scaling:**
   - Tested under batches of 1, 4, 5, 30, and 600 students.

---

### Area 4: Responsive UI, Typography & Visual Quality
1. **Multi-Viewport Matrix:**
   - Desktop standard: 1366x768
   - Desktop large: 1920x1080
   - Mobile: 390x844 (portrait and landscape)
2. **Text Scaling:**
   - Normal (16px baseline), Large (18px baseline), and Extra Large (20px baseline).
   - Verify layout stability with zero clipped text, overlapping elements, or unexpected line breaks.
3. **Layout & Component Integrity:**
   - Zero horizontal page scrolling on all viewports.
   - Header hierarchy: strictly one page title per screen, aligned directly below top bar.
   - Popovers (`MonthPicker`, dropdowns) render in top-level portals (`z-[99999]`) and never hide beneath sticky headers or toolbars.
   - Floating Help button positioned cleanly without obstructing tables, buttons, or inputs.
   - Interactive targets satisfy minimum 44px touch height with visible focus outlines.
   - Keyboard traversal (Tab and Enter) functional across table cells in Fee Register and Results.

---

### Area 5: Robustness, Error Handling & Large-Scale Performance
1. **Console & Diagnostic Cleanliness:**
   - 0 uncaught errors and 0 console warnings across all pages and flows.
2. **Storage Migration & Schema Defense:**
   - Seamless upgrade of legacy data structures (`_schemaVersion < 4`).
   - "Reset Local Data" completely clears storage and restarts initial setup cleanly.
3. **600-Student / 12-Month Stress Test:**
   - Generate synthetic dataset of 600 active students and 12 billing months (7,200 bills).
   - Measure initial load time, search response, scroll FPS, and typing lag in Fee Register and Marks Entry.
   - Verify memory stability and virtualized rendering where applicable.
4. **Edge Cases & Input Hardening:**
   - Extended strings (60+ characters), Urdu/Unicode text in names and father names.
   - Duplicate names and special characters.
   - Negative, non-numeric, or floating point entries in currency fields.
   - Double-clicking rapid save actions.
   - Browser navigation (Back/Forward) and tab refresh during unsaved edits.

---

### Area 6: Build, Production & PWA Readiness
1. **Production Compilation:**
   - Clean execution of `npm run build` and verification via `npm run preview`.
2. **PWA & Cache Verification:**
   - Valid Web App Manifest (`manifest.json`) and service worker configuration.
   - Service worker disabled during `import.meta.env.DEV` to prevent stale dev caching.
   - Production offline caching works for core assets; updates apply cleanly on new release.
3. **Environment & Security Hygiene:**
   - No committed secrets, API tokens, or `.env` credential files.
   - `.env.example` documented with required defaults.

---

## 3. Tooling and Test Artifacts

- **Unit & Logic Runner:** Vitest (`npm test`, `npx vitest run`)
- **Browser Automation:** Playwright with headless Chrome (`scripts/test-e2e.mjs`, `scripts/check-pages.mjs`)
- **Visual Artifacts:** Full-page screenshots stored in `scripts/screenshots/`
- **Print Artifacts:** Emulated print PDF captures stored in `scripts/prints/`
- **Reporting:** Structured findings recorded in `QA_REPORT.md` and manual checklist in `TESTING.md`.
