# Implementation assumptions

- **Paper fund:** Rs. 500 in October, January and April; the rates and active months are editable in Settings.
- **Grade bands:** A+ from 80%, A from 70%, B from 60%, C from 50%, D from 40%, and F below 40%, matching the supplied dummy workbook. Bands can be edited.
- **Position ties:** competition ranking (1, 2, 2, 4), per class.
- **Exam fee:** Rs. 0 and no active exam-fee months until the owner configures them.
- **Third sibling:** siblings are ordered by admission date, then by numeric Reg. No.; the third student's discount is 50% of tuition only.
- **Discount interaction:** a third sibling receives the sibling 50% discount instead of the ordinary percentage discount. Other students keep their configured percentage discount.
- **Fee exemptions:** only explicit `No Fee`, `Orphan` or `Staff Child` status values waive all charges. In the provided workbook, the two exemption values are stored in its Status column.
- **Family IDs:** admission reuses the first existing family with a case-insensitive matching father name; otherwise a new sequential `F0001`-style ID is allocated.
- **Payment edits:** the Received cell is a cumulative amount for that student and bill. Amounts may be increased up to the bill total; reducing a recorded payment is not allowed in the regular Admin screen.
- **Receipt numbers:** new bills receive sequential receipt numbers from the persisted counter; generating an already-existing bill does not allocate a second number. Printed slips use the bill's number and omit zero-total bills.
- **Class subjects:** each configured class starts with English, Mathematics, Urdu, Islamic Studies, Science and Social Studies, each with 100 Written and 50 Oral marks. Administrators can change these per class. Results use the configured maxima; records without maxima are not assigned an invented default.
- **Deleting a configured subject:** deleting it from the active class list preserves existing mark records, but excludes them from current totals and results. The settings screen confirms this before saving.
- **Student registration number:** Reg. No. is immutable after admission because it is the stable key shared by student, fee, payment and marks records.
- **Student status and permanent deletion:** Passed Out and Left School are status changes that retain history; Left School requires a reason. Permanent deletion is Owner-only and removes the student record while retaining associated fee, payment and mark history.
- **Local sign-in:** any non-empty password is accepted in local demo mode because no school password store is configured locally. It is not suitable for production use.
- **Offline changes:** queued Sheets edits are sent in order when the device reconnects. If the backend refuses a queued write (for example, an expired sign-in), the queue is retained and a sync error is displayed.
- **Photo requirements:** supplied avatar placeholders are used; uploading a photo is outside the requested scope.
- **The Urdu slip note:** an editable reminder to pay by the due date replaces the old fine/penalty wording.
