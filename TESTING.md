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
| 8. Promote class 8 to class 9 | Select Eight, tick a student to hold back, confirm promotion, then check class, fee, and unchanged Reg. No. | Class/fee updates and pre-promotion backup work; promotion undo is not implemented. |
| 9. Pass out class 10 | Select Ten and confirm; verify the student is removed from the active list. | Status changes to Passed Out. |
| 10. Bulk result cards | Select Results and click Print result cards. | Print preview and per-student cards exist; verify printed card detail and pagination. |
| 11. Reprint a lost voucher | Search a student, open their profile and use Print voucher. | Profile actions are wired to the browser print dialog; direct profile voucher targeting is partial. |
| 12. Owner history | Sign in as Owner, make an edit, and open History. Sign in as Admin and check that History is hidden. | Owner-only history view and backend role checks exist. |
| 13. Photo placeholders | Open profiles for students marked Male and Female. | Supplied male/female avatars display. Upload is out of scope. |
| Excel register import | Open Excel Import, choose the supplied workbook, review errors/preview and import. | Fee Entry, Fee Structure, Fee Register and Result Gazette are read. |
| Family register editing | Open Fee Register, edit Received and Date and press Tab or Enter. | Inline editing and balance/status refresh are implemented. |
| Mobile install and print | Use a mobile browser at the deployed HTTPS site; add it to the home screen, then preview a voucher and use print/PDF. | Manifest, app-shell service worker and responsive layout are present. |

**First checks for the school owner:** compare at least ten original fee rows and one complete class result with the dummy Excel layout; verify all assumed fee exemptions and paper-fund months; then set the official fee rates and passwords before importing real student records.
