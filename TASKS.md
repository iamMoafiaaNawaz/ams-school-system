# TASKS: AMS Model School Management System

## Item 0A: Design foundation
- Consistent blue-accent shell, softer cards, grouped inputs, clear typography, and clean button styles without replacing existing app structure.

## Item 1: SETTINGS: COMPLETE SETTINGS SCREEN
- **1a. School info**: School name, tagline, campus address, contact phone, email, and school logo preview.
- **1b. Classes**: Configure active classes (Nursery to Class 10), add custom classes, reorder, or remove empty classes.
- **1c. Fees per class**: Monthly tuition rate per class in PKR.
- **1d. Paper fund and exam fee month grids**: Rates and 12-month selection grids (January to December) for paper fund and examination fee.
- **1e. Discounts and No Fee**: 3rd Sibling discount percentage (default 50%), ordinary discount presets, No Fee exemption categories (Orphan, Staff Child).
- **1f. Results and grade bands**: Grade boundaries (A+, A, B, C, D, F) with minimum percentages, class-wise subject configuration with Written & Oral maxima.
- **1g. Numbering**: Receipt counter starting sequence, student Registration Number prefix, and Family ID formatting.
- **1h. Printing**: Slips per A4 page (2, 4, 6), due date day of month, Urdu fee slip note, and print layout options.
- **1i. Users and security**: Owner and Admin access management, password change forms, and security lockout policy.
- **1j. Backup**: Whole-school `.xlsx` Excel backup export, Excel Import shortcut, and data status overview.

## Item 2: MARKS ENTRY: one student at a time
- **Student picker with Previous/Next**: Dropdown selection with Reg. No., student avatar, class, and `< Previous Student` / `Next Student >` buttons.
- **That student's subjects only**: Displays only the configured subjects for that student's specific class.
- **Absent checkboxes**: Checkbox for Absent (Written) and Absent (Oral); absent marks record as absent/0.
- **Subject totals**: Written obtained + Oral obtained = Subject Total against subject maximum.
- **Grand total**: Total obtained marks / Total maximum marks across all subjects for the student.
- **Percentage**: Calculated percentage from grand total and total maximum.
- **Grade**: Calculated grade based on percentage and configured grade boundaries.
- **Position**: Class position ranking among students in the selected class and term (handling ties).
- **Explicit "Save marks" button, no auto-save**: Edits stay in local state until the user clicks "Save marks".

## Item 3: No number spinners or wheel changes
- The shared numeric field suppresses spinner/wheel edits and accepts only valid digits or decimals.

## Item 4: Real login
- Local mode requires Owner and Admin passwords; rejects bad passwords inline and locks account after 5 consecutive failures.
