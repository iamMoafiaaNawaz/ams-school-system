// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import * as XLSX from 'xlsx'
import { FeeRegister, ImportPage, PrintPreview, ResultsPage } from './App.jsx'
import { inspectWorkbook, parseWorkbook } from './data/adapter.js'
import {
  DEFAULT_SETTINGS,
  canPrintVoucher,
  getStudentArrearsBreakdown,
  isNoFeeStudent,
  resolveStudentMonthAccount,
} from './lib/fees.js'

afterEach(() => {
  cleanup()
})

describe('PART 14: Oral Marks Toggle, 100% Concession Voucher Blocking & Arrears Register Tab', () => {
  describe('14.1 Oral Marks Toggle Button in ResultsPage', () => {
    it('toggles oral marks inputs ON and OFF immediately when clicking the Oral button', async () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: { Five: false },
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          Five: [
            { subject: 'English', maxWritten: 100, maxOral: 0, order: 1 },
            { subject: 'Mathematics', maxWritten: 100, maxOral: 0, order: 2 },
          ],
        },
      }
      const student = { id: 'f1', regNo: '26501', name: 'Class 5 Student', fatherName: 'F5', className: 'Five', status: 'Active' }
      const state = { students: [student], marks: [], settings }

      render(
        <ResultsPage
          students={[student]}
          state={state}
          onSaveMarks={vi.fn()}
          onPreview={vi.fn()}
          classFilter="Five"
          classes={['All Classes', 'Five']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
          refresh={vi.fn()}
        />
      )

      // Initially OFF: no oral input
      expect(document.getElementById('score-0-oral')).toBeNull()
      const toggleBtn = screen.getByRole('button', { name: /Enable Oral Exam/i })
      expect(toggleBtn.getAttribute('aria-pressed')).toBe('false')

      // Click to turn ON
      fireEvent.click(toggleBtn)
      expect(screen.getByRole('button', { name: /Oral Included: ON/i }).getAttribute('aria-pressed')).toBe('true')
      expect(document.getElementById('score-0-oral')).toBeTruthy()
      expect(document.getElementById('score-1-oral')).toBeTruthy()

      // Click again to turn OFF
      fireEvent.click(screen.getByRole('button', { name: /Oral Included: ON/i }))
      expect(screen.getByRole('button', { name: /Enable Oral Exam/i }).getAttribute('aria-pressed')).toBe('false')
      expect(document.getElementById('score-0-oral')).toBeNull()
    })
  })

  describe('14.2 100% Concession & Already Given Concession', () => {
    it('treats 100% concession (numeric, percentage string, or exemptionStatus) as No Fee and blocks vouchers', () => {
      const sNumeric = { id: 'c1', regNo: '26011', name: 'Zaid', className: 'One', discountPercent: 100 }
      const sString = { id: 'c2', regNo: '26012', name: 'Bilal', className: 'One', discount: '100%' }
      const sLabel = { id: 'c3', regNo: '26013', name: 'Hina', className: 'One', exemptionStatus: 'No Fee (100% Concession)' }

      for (const s of [sNumeric, sString, sLabel]) {
        expect(isNoFeeStudent(s, DEFAULT_SETTINGS)).toBe(true)
        expect(canPrintVoucher(s, 'November 2026', { settings: DEFAULT_SETTINGS })).toBe(false)
        const acc = resolveStudentMonthAccount({ student: s, settings: DEFAULT_SETTINGS, month: 'November 2026' })
        expect(acc.noFee).toBe(true)
        expect(acc.totalPayable).toBe(0)
        expect(acc.status).toBe('No Fee')
      }
    })

    it('blocks single voucher printing in PrintPreview with 100% Concession message', () => {
      const student = { id: 'c1', regNo: '26011', name: 'Zaid', className: 'One', discountPercent: 100 }
      render(
        <PrintPreview
          preview={{ type: 'vouchers', students: [student], month: 'November 2026', title: 'Voucher' }}
          students={[student]}
          state={{ students: [student], bills: [], payments: [], settings: DEFAULT_SETTINGS }}
          month="November 2026"
          onClose={vi.fn()}
        />
      )
      expect(screen.getAllByText(/Voucher cannot be printed/i).length).toBeGreaterThan(0)
      expect(screen.getByText(/100% Concession/i)).toBeTruthy()
    })
  })

  describe('14.3 Arrears Breakdown & Arrears Register Tab', () => {
    it('computes month-by-month arrears breakdown and displays it in Arrears Register tab', () => {
      const students = [
        { id: 's1', regNo: '26001', name: 'Ali Raza', fatherName: 'Raza', className: 'One', familyId: 'F0001', discountPercent: 50, status: 'Active' },
        { id: 's2', regNo: '26002', name: 'Sara Khan', fatherName: 'Khan', className: 'One', familyId: 'F0002', discountPercent: 100, status: 'Active' },
      ]
      const bills = [
        { id: 'b-sep', studentId: 's1', regNo: '26001', month: 'September 2026', tuition: 1500, charges: 750, arrears: 0, totalPayable: 750 },
        { id: 'b-oct', studentId: 's1', regNo: '26001', month: 'October 2026', tuition: 1500, charges: 750, arrears: 750, totalPayable: 1500 },
        { id: 'b-nov', studentId: 's1', regNo: '26001', month: 'November 2026', tuition: 1500, charges: 750, arrears: 1250, totalPayable: 2000 },
        { id: 'b-nov2', studentId: 's2', regNo: '26002', month: 'November 2026', tuition: 0, charges: 0, arrears: 0, totalPayable: 0, noFee: true },
      ]
      const payments = [
        { id: 'p1', studentId: 's1', month: 'October 2026', amount: 250, date: '2026-10-10' },
      ]

      const breakdown = getStudentArrearsBreakdown(students[0], 'November 2026', {
        bills,
        payments,
        settings: DEFAULT_SETTINGS,
      })
      expect(breakdown.totalArrears).toBe(1250)
      expect(breakdown.breakdown.length).toBe(2)
      expect(breakdown.breakdown.some((b) => b.month === 'September 2026' && b.unpaid === 750)).toBe(true)
      expect(breakdown.breakdown.some((b) => b.month === 'October 2026' && b.unpaid === 500)).toBe(true)

      const billsMap = new Map()
      billsMap.set('s1', bills[2])
      billsMap.set('s2', bills[3])

      render(
        <FeeRegister
          students={students}
          allStudents={students}
          state={{ students, bills, payments, settings: DEFAULT_SETTINGS, advanceCredits: [] }}
          month="November 2026"
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'One']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          onSave={vi.fn()}
          onSetReceived={vi.fn()}
          refresh={vi.fn()}
          flash={vi.fn()}
          onProfile={vi.fn()}
          expanded={{}}
          setExpanded={vi.fn()}
          onPreview={vi.fn()}
          onMakeBills={vi.fn()}
          role="Owner"
        />
      )

      // Fee Register tab shows concession labels for both 50% and 100% students
      expect(screen.getByText(/Already given concession: 50%/i)).toBeTruthy()
      expect(screen.getByText(/100% Concession/i)).toBeTruthy()

      // Switch to Arrears Register tab
      const arrearsTabBtn = screen.getByRole('button', { name: /Arrears Register/i })
      fireEvent.click(arrearsTabBtn)

      expect(screen.getByText(/Month-by-Month Arrears Detail/i)).toBeTruthy()
      expect(screen.getAllByText(/September 2026/i).length).toBeGreaterThan(0)
    })
  })

  describe('14.4 ImportPage Error Feedback, Family ID Unlock Banner & Loading State', () => {
    it('explains why Import is locked when Family IDs are missing and shows busy/error states cleanly', () => {
      const onFixFamilies = vi.fn()
      const onImport = vi.fn()
      const imported = {
        students: [
          { id: '101', regNo: '101', name: 'Ayesha', fatherName: '', familyId: '', className: 'One', status: 'Active' },
        ],
      }
      const errors = [{ row: 2, message: 'Family ID is missing.' }]

      const { rerender } = render(
        <ImportPage
          importType="fee"
          setImportType={vi.fn()}
          importTerm="First Term"
          setImportTerm={vi.fn()}
          imported={imported}
          errors={errors}
          onFile={vi.fn()}
          onImport={onImport}
          onFixFamilies={onFixFamilies}
          importing={false}
          importError=""
        />
      )

      expect(screen.getByText(/Import button is locked because 1 row issue above need attention \(missing Family IDs\)/i)).toBeTruthy()
      const unlockBtn = screen.getByRole('button', { name: 'Auto-fix missing Family IDs & unlock Import' })
      fireEvent.click(unlockBtn)
      expect(onFixFamilies).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('button', { name: /Import 1 students/i }).disabled).toBe(true)

      rerender(
        <ImportPage
          importType="fee"
          setImportType={vi.fn()}
          importTerm="First Term"
          setImportTerm={vi.fn()}
          imported={{ students: [{ ...imported.students[0], familyId: 'F0001' }] }}
          errors={[]}
          onFile={vi.fn()}
          onImport={onImport}
          onFixFamilies={onFixFamilies}
          importing={true}
          importError="Import failed: Missing or duplicate Reg. No. 101"
        />
      )

      expect(screen.getByRole('alert').textContent).toContain('Missing or duplicate Reg. No. 101')
      const busyBtn = screen.getByRole('button', { name: /Importing to server/i })
      expect(busyBtn.disabled).toBe(true)
    })

    it('combines multi-sheet class tabs automatically and never confuses Father Name with Student Name', () => {
      const wb = XLSX.utils.book_new()
      const nurSheet = XLSX.utils.aoa_to_sheet([
        ['Sr#', "Father's Name", "Student's Name", 'Adm #', 'Monthly Fee'],
        ['1', 'Imran Khan', 'Zainab Imran', '401', '1200'],
        ['2', 'Tariq Ali', 'Bilal Tariq', '402', '1200'],
      ])
      const prepSheet = XLSX.utils.aoa_to_sheet([
        ['Sr#', "Father's Name", "Student's Name", 'Adm #', 'Monthly Fee'],
        ['1', 'Saeed Ahmed', 'Hina Saeed', '403', '1400'],
        ['2', 'Kashif Raza', 'Saad Kashif', '404', '1400'],
      ])
      XLSX.utils.book_append_sheet(wb, nurSheet, 'Nursery')
      XLSX.utils.book_append_sheet(wb, prepSheet, 'Prep')
      const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })

      const inspection = inspectWorkbook(buffer)
      expect(inspection.shouldDefaultCombine).toBe(true)
      expect(inspection.candidateStudentSheets).toEqual(['Nursery', 'Prep'])

      const parsed = parseWorkbook(buffer)
      expect(parsed.meta.sheetName).toBe('__ALL__')
      expect(parsed.students).toHaveLength(4)
      expect(parsed.students[0]).toMatchObject({
        name: 'Zainab Imran',
        fatherName: 'Imran Khan',
        regNo: '401',
        className: 'Nursery',
      })
      expect(parsed.students[2]).toMatchObject({
        name: 'Hina Saeed',
        fatherName: 'Saeed Ahmed',
        regNo: '403',
        className: 'Prep',
      })
    })

    it('detects inline class headings, skips repeated header rows, and propagates vertically merged Father Name', () => {
      const wb = XLSX.utils.book_new()
      const ws = XLSX.utils.aoa_to_sheet([
        ['Sr#', 'Student Name', 'Father Name', 'Reg No', 'Monthly Fee'],
        ['Class One'],
        ['1', 'Ayesha Noor', 'Noor Muhammad', '501', '1500'],
        ['2', 'Ali Noor', '', '502', '1500'],
        ['Class Two'],
        ['Sr#', 'Student Name', 'Father Name', 'Reg No', 'Monthly Fee'],
        ['1', 'Hamza Iqbal', 'Iqbal Hussain', '503', '1600'],
      ])
      ws['!merges'] = [{ s: { r: 2, c: 2 }, e: { r: 3, c: 2 } }]
      XLSX.utils.book_append_sheet(wb, ws, 'All Students')
      const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })

      const parsed = parseWorkbook(buffer)
      expect(parsed.students).toHaveLength(3)
      expect(parsed.students[0]).toMatchObject({ name: 'Ayesha Noor', fatherName: 'Noor Muhammad', className: 'One' })
      expect(parsed.students[1]).toMatchObject({ name: 'Ali Noor', fatherName: 'Noor Muhammad', className: 'One' })
      expect(parsed.students[2]).toMatchObject({ name: 'Hamza Iqbal', fatherName: 'Iqbal Hussain', className: 'Two' })
    })

    it('offers one-click duplicate removal and duplicate mode options when records already exist', () => {
      const onRemoveWorkbookDuplicates = vi.fn()
      const onRemoveExistingDuplicates = vi.fn()
      const setDuplicateMode = vi.fn()

      const importedWithFileDupes = {
        students: [
          { id: '101', regNo: '101', name: 'Ayesha', fatherName: 'Tariq', familyId: 'F0001', className: 'One', status: 'Active' },
          { id: '101', regNo: '101', name: 'Ayesha Copy', fatherName: 'Tariq', familyId: 'F0001', className: 'One', status: 'Active' },
          { id: '102', regNo: '102', name: 'Bilal', fatherName: 'Saeed', familyId: 'F0002', className: 'One', status: 'Active' },
        ],
      }

      const { rerender } = render(
        <ImportPage
          state={{ students: [{ id: '101', regNo: '101', name: 'Ayesha' }] }}
          importType="fee"
          setImportType={vi.fn()}
          importTerm="First Term"
          setImportTerm={vi.fn()}
          imported={importedWithFileDupes}
          errors={[{ row: 'multiple', message: 'Reg. No. 101 appears more than once.' }]}
          onFile={vi.fn()}
          onImport={vi.fn()}
          onFixFamilies={vi.fn()}
          duplicateMode="overwrite"
          setDuplicateMode={setDuplicateMode}
          onRemoveWorkbookDuplicates={onRemoveWorkbookDuplicates}
          onRemoveExistingDuplicates={onRemoveExistingDuplicates}
        />
      )

      const removeFileDupBtn = screen.getByRole('button', { name: /Remove duplicate rows from file/i })
      fireEvent.click(removeFileDupBtn)
      expect(onRemoveWorkbookDuplicates).toHaveBeenCalledTimes(1)

      rerender(
        <ImportPage
          state={{ students: [{ id: '101', regNo: '101', name: 'Ayesha' }] }}
          importType="fee"
          setImportType={vi.fn()}
          importTerm="First Term"
          setImportTerm={vi.fn()}
          imported={{
            students: [
              { id: '101', regNo: '101', name: 'Ayesha', fatherName: 'Tariq', familyId: 'F0001', className: 'One', status: 'Active' },
              { id: '102', regNo: '102', name: 'Bilal', fatherName: 'Saeed', familyId: 'F0002', className: 'One', status: 'Active' },
            ],
          }}
          errors={[]}
          onFile={vi.fn()}
          onImport={vi.fn()}
          onFixFamilies={vi.fn()}
          duplicateMode="overwrite"
          setDuplicateMode={setDuplicateMode}
          onRemoveWorkbookDuplicates={onRemoveWorkbookDuplicates}
          onRemoveExistingDuplicates={onRemoveExistingDuplicates}
        />
      )

      expect(screen.getByText(/Duplicate Check: 1 student already in register · 1 new/i)).toBeTruthy()
      const removeExistingBtn = screen.getByRole('button', { name: /Remove 1 duplicate from preview/i })
      fireEvent.click(removeExistingBtn)
      expect(onRemoveExistingDuplicates).toHaveBeenCalledTimes(1)

      const skipRadio = screen.getByRole('radio', { name: /Skip duplicates & import new/i })
      fireEvent.click(skipRadio)
      expect(setDuplicateMode).toHaveBeenCalledWith('skip')
    })

    it('renders Multi-Sheet Workbook Integrator and Family ID conflict resolution button', () => {
      const onFixConflicts = vi.fn()
      const onReparseFull = vi.fn()
      const imported = {
        students: [
          { id: '26060', regNo: '26060', name: 'Zoya Bilal', fatherName: 'Bilal Ahmed', familyId: 'F0001', className: 'One', status: 'Active' },
        ],
        bills: [{ id: '26060-October-2026', studentId: '26060', month: 'October 2026', totalPayable: 1500 }],
        payments: [],
        marks: [{ id: '26060-First Term-English', studentId: '26060', term: 'First Term', subject: 'English', written: 88 }],
        familyConflicts: [{ familyId: 'F0001', fathers: ['Imran Khan', 'Bilal Ahmed'], students: ['Ali Raza', 'Zoya Bilal'] }],
        meta: {
          isMultiSheetImport: true,
          monthsDetected: ['October 2026'],
          termsDetected: ['First Term'],
          sheetConfig: {
            Entry: { role: 'students', month: '', term: 'First Term', rowCount: 1, reason: 'Student & fee entry sheet' },
            'Oct Fee': { role: 'fee_history', month: 'October 2026', term: 'First Term', rowCount: 1, reason: 'Monthly fee history' },
            Gazette: { role: 'results', month: '', term: 'First Term', rowCount: 1, reason: 'Examination marks / gazette sheet' },
          },
        },
      }

      render(
        <ImportPage
          importType="fee"
          setImportType={vi.fn()}
          importTerm="First Term"
          setImportTerm={vi.fn()}
          imported={imported}
          errors={[]}
          onFile={vi.fn()}
          onImport={vi.fn()}
          onFixFamilies={vi.fn()}
          onFixConflicts={onFixConflicts}
          onReparseFull={onReparseFull}
        />
      )

      expect(screen.getByText(/Multi-Sheet Workbook Detected \(3 tabs in one Excel file\)/i)).toBeTruthy()
      expect(screen.getByText(/1 monthly bills · 1 exam marks/i)).toBeTruthy()
      expect(screen.getByText(/Father Name \/ Family ID Protection: 1 Family ID conflict detected/i)).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: 'Fix Family ID conflicts automatically' }))
      expect(onFixConflicts).toHaveBeenCalledTimes(1)

      fireEvent.change(screen.getByLabelText('Role for Gazette'), { target: { value: 'ignore' } })
      expect(onReparseFull).toHaveBeenCalledTimes(1)
    })
  })
})


