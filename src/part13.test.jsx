// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import {
  BillsPage,
  Dashboard,
  FeeRegister,
  FeeSlip,
  PrintPreview,
  ProfilePage,
  ReportsPage,
  ResultsPage,
  StudentsPage,
} from './App.jsx'
import {
  DEFAULT_SETTINGS,
  auditBills,
  canPrintVoucher,
  resolveStudentMonthAccount,
} from './lib/feeEngine.js'
import { dataAdapter, LocalAdapter } from './data/adapter.js'

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  }
}

describe('PART 13: Single source of truth, Voucher eligibility, Overpayments, Oral=0, Save bar & Empty Sheet state', () => {
  let consoleErrorSpy

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage())
    vi.stubGlobal('sessionStorage', createMemoryStorage())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      const msg = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ')
      if (msg.includes('Not implemented') || msg.includes('Failed to parse URL')) return
      throw new Error(`Unexpected console.error: ${msg}`)
    })
  })

  afterEach(() => {
    cleanup()
    consoleErrorSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  describe('13.1 Single Source of Truth across all 6 screens', () => {
    const month = 'October 2026'
    const classes = ['All Classes', 'Five']
    const baseStudent = {
      id: 's-101',
      regNo: '26101',
      name: 'Ayesha Siddiqa',
      fatherName: 'Tariq Mahmood',
      className: 'Five',
      rollNo: '1',
      sex: 'Female',
      status: 'Active',
      familyId: 'F2001',
    }
    const baseBill = {
      id: 's-101-October-2026',
      studentId: 's-101',
      regNo: '26101',
      month,
      tuition: 1500,
      paperFund: 500,
      examFee: 0,
      other: 0,
      arrears: 0,
      charges: 2000,
      totalPayable: 2000,
      // Deliberately stale fields on the stored bill object to verify screens ignore them and derive from payments!
      received: 0,
      remaining: 2000,
      paymentStatus: 'Unpaid',
    }

    it('renders identical Received, Remaining, and Status for Partial and Paid accounts across Fee Register, Bills & Print, Students, Profile, Dashboard, and Reports', () => {
      for (const scenario of [
        { amount: 750, expectedStatus: 'Partial', expectedReceived: 750, expectedRemaining: 1250 },
        { amount: 2000, expectedStatus: 'Paid', expectedReceived: 2000, expectedRemaining: 0 },
      ]) {
        const payments = [
          {
            id: `pay-${scenario.amount}`,
            studentId: 's-101',
            regNo: '26101',
            month,
            amount: scenario.amount,
            date: '2026-10-12',
          },
        ]
        const state = {
          students: [baseStudent],
          bills: [structuredClone(baseBill)],
          payments,
          advanceCredits: [],
          marks: [],
          history: [],
          settings: DEFAULT_SETTINGS,
        }
        const billsMap = new Map([[baseStudent.id, state.bills[0]]])

        const engineAccount = resolveStudentMonthAccount({
          student: baseStudent,
          bills: billsMap,
          payments,
          settings: DEFAULT_SETTINGS,
          month,
        })
        expect(engineAccount.alreadyReceived).toBe(scenario.expectedReceived)
        expect(engineAccount.remaining).toBe(scenario.expectedRemaining)
        expect(engineAccount.status).toBe(scenario.expectedStatus)

        // 1. Fee Register
        const feeReg = render(
          <FeeRegister
            students={[baseStudent]}
            allStudents={[baseStudent]}
            state={state}
            month={month}
            setMonth={vi.fn()}
            classFilter="All Classes"
            classes={classes}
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
          />
        )
        const regRow = feeReg.container.querySelector(`tr[data-student-id="${baseStudent.id}"]`)
        expect(regRow.getAttribute('data-student-status')).toBe(scenario.expectedStatus)
        expect(regRow.textContent).toContain(`Rs. ${scenario.expectedReceived.toLocaleString('en-PK')}`)
        expect(regRow.textContent).toContain(`Rs. ${scenario.expectedRemaining.toLocaleString('en-PK')}`)
        feeReg.unmount()

        // 2. Bills & Print
        const billsPage = render(
          <BillsPage
            students={[baseStudent]}
            month={month}
            setMonth={vi.fn()}
            classFilter="All Classes"
            classes={classes}
            setClassFilter={vi.fn()}
            bills={billsMap}
            state={state}
            onMakeBills={vi.fn()}
            onPreview={vi.fn()}
          />
        )
        const bRow = billsPage.container.querySelector(`[data-voucher-student-id="${baseStudent.id}"]`)
        expect(bRow).toBeTruthy()
        expect(bRow.textContent).toContain(scenario.expectedStatus)
        expect(bRow.textContent).toContain(`Rs. ${scenario.expectedReceived.toLocaleString('en-PK')}`)
        if (scenario.expectedRemaining > 0) {
          expect(bRow.textContent).toContain(`Rs. ${scenario.expectedRemaining.toLocaleString('en-PK')}`)
        }
        billsPage.unmount()

        // 3. Students list
        const studentsPage = render(
          <StudentsPage
            students={[baseStudent]}
            classes={classes}
            classFilter="All Classes"
            setClassFilter={vi.fn()}
            onProfile={vi.fn()}
            onNavigate={vi.fn()}
            onAdd={vi.fn()}
            bills={billsMap}
            payments={payments}
            month={month}
            settings={DEFAULT_SETTINGS}
          />
        )
        const sText = studentsPage.container.textContent
        expect(sText).toContain(scenario.expectedStatus)
        expect(sText).toContain(`Rec: Rs. ${scenario.expectedReceived.toLocaleString('en-PK')}`)
        expect(sText).toContain(`Rem: Rs. ${scenario.expectedRemaining.toLocaleString('en-PK')}`)
        studentsPage.unmount()

        // 4. Student Profile
        const profilePage = render(
          <ProfilePage
            student={baseStudent}
            state={state}
            month={month}
            billsMap={billsMap}
            onPreview={vi.fn()}
            onBack={vi.fn()}
            onSelectStudent={vi.fn()}
            onEditStudent={vi.fn()}
            onReadmit={vi.fn()}
            role="Owner"
            username="Owner"
            onChangeStatus={vi.fn()}
            onDeleteStudent={vi.fn()}
          />
        )
        const pText = profilePage.container.textContent
        expect(pText).toContain(scenario.expectedStatus)
        expect(pText).toContain(`Rs. ${scenario.expectedReceived.toLocaleString('en-PK')}`)
        expect(pText).toContain(`Rs. ${scenario.expectedRemaining.toLocaleString('en-PK')}`)
        profilePage.unmount()

        // 5. Dashboard
        const dashboard = render(
          <Dashboard
            students={[baseStudent]}
            bills={billsMap}
            payments={payments}
            month={month}
            waived={0}
            settings={DEFAULT_SETTINGS}
            onNavigate={vi.fn()}
            onAdd={vi.fn()}
            onSearch={vi.fn()}
            onProfile={vi.fn()}
          />
        )
        const dText = dashboard.container.textContent
        expect(dText).toContain(`Rs. ${scenario.expectedReceived.toLocaleString('en-PK')}`)
        expect(dText).toContain(`Rs. ${scenario.expectedRemaining.toLocaleString('en-PK')}`)
        dashboard.unmount()

        // 6. Reports
        const reports = render(
          <ReportsPage
            students={[baseStudent]}
            bills={billsMap}
            payments={payments}
            settings={DEFAULT_SETTINGS}
            month={month}
            setMonth={vi.fn()}
            onPreview={vi.fn()}
            role="Owner"
          />
        )
        const rText = reports.container.textContent
        expect(rText).toContain(`Rs. ${scenario.expectedReceived.toLocaleString('en-PK')}`)
        expect(rText).toContain(`Rs. ${scenario.expectedRemaining.toLocaleString('en-PK')}`)
        if (scenario.expectedRemaining > 0) {
          expect(rText).toContain(scenario.expectedStatus)
        }
        reports.unmount()
      }
    })
  })

  describe('13.2 Voucher eligibility, FeeSlip format, and Selection controls', () => {
    const month = 'October 2026'
    const unpaidStudent = { id: 'u1', regNo: '26001', name: 'Bilal Unpaid', fatherName: 'Akram', className: 'One', status: 'Active', familyId: 'F1' }
    const partialStudent = { id: 'p1', regNo: '26002', name: 'Sana Partial', fatherName: 'Bashir', className: 'One', status: 'Active', familyId: 'F2' }
    const paidStudent = { id: 'd1', regNo: '26003', name: 'Hamza Paid', fatherName: 'Khalid', className: 'Two', status: 'Active', familyId: 'F3' }
    const noFeeStudent = { id: 'n1', regNo: '26004', name: 'Zaid Orphan', fatherName: 'Saeed', className: 'Two', status: 'Active', exemptionStatus: 'Orphan', familyId: 'F4' }

    const bills = [
      { id: 'u1-oct', studentId: 'u1', regNo: '26001', month, charges: 2000, arrears: 0, totalPayable: 2000 },
      { id: 'p1-oct', studentId: 'p1', regNo: '26002', month, charges: 2000, arrears: 500, totalPayable: 2500 },
      { id: 'd1-oct', studentId: 'd1', regNo: '26003', month, charges: 2000, arrears: 0, totalPayable: 2000 },
      { id: 'n1-oct', studentId: 'n1', regNo: '26004', month, charges: 0, arrears: 0, totalPayable: 0, noFee: true },
    ]
    const payments = [
      { id: 'pay-p1', studentId: 'p1', month, amount: 1000, date: '2026-10-05' },
      { id: 'pay-d1', studentId: 'd1', month, amount: 2000, date: '2026-10-06' },
    ]

    it('enforces canPrintVoucher strictly for Unpaid and Partial only', () => {
      const ctx = { bills, payments, settings: DEFAULT_SETTINGS }
      expect(canPrintVoucher(unpaidStudent, month, ctx)).toBe(true)
      expect(canPrintVoucher(partialStudent, month, ctx)).toBe(true)
      expect(canPrintVoucher(paidStudent, month, ctx)).toBe(false)
      expect(canPrintVoucher(noFeeStudent, month, ctx)).toBe(false)
    })

    it('shows collapsible Paid & No Fee sections, filter chips, tri-state Select all, and all-paid message in BillsPage', () => {
      const allStudents = [unpaidStudent, partialStudent, paidStudent, noFeeStudent]
      const billsMap = new Map(bills.map((b) => [b.studentId, b]))
      const state = { students: allStudents, bills, payments, advanceCredits: [], settings: DEFAULT_SETTINGS }
      const onPreview = vi.fn()

      render(
        <BillsPage
          students={allStudents}
          month={month}
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'One', 'Two']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          state={state}
          onMakeBills={vi.fn()}
          onPreview={onPreview}
        />
      )

      expect(screen.getByTestId('bills-counter-line').textContent).toBe('2 vouchers ready, 1 already paid, 1 No Fee')
      expect(screen.getByText('Not printed: 1 already paid')).toBeTruthy()
      expect(screen.getByText('Not printed: 1 No Fee students')).toBeTruthy()

      // Paid and No Fee checkboxes are disabled
      const paidCheckbox = screen.getByText('Hamza Paid').closest('label').querySelector('input[type="checkbox"]')
      const noFeeCheckbox = screen.getByText('Zaid Orphan').closest('label').querySelector('input[type="checkbox"]')
      expect(paidCheckbox.disabled).toBe(true)
      expect(noFeeCheckbox.disabled).toBe(true)

      // Toggle one student -> header Select all becomes indeterminate
      const selectAllCheckbox = screen.getByLabelText('Select all')
      expect(selectAllCheckbox.checked).toBe(true)
      const bilalCheckbox = screen.getByText('Bilal Unpaid').closest('label').querySelector('input[type="checkbox"]')
      fireEvent.click(bilalCheckbox)
      expect(selectAllCheckbox.indeterminate).toBe(true)
      expect(screen.getByTestId('bills-selected-counter').textContent).toContain('1 selected')

      // Filter to Partial only and check Select all acts only on filtered items
      fireEvent.click(screen.getByRole('button', { name: 'Partial' }))
      expect(screen.queryByText('Bilal Unpaid')).toBeNull()
      expect(screen.getByText('Sana Partial')).toBeTruthy()

      // Clear selection disables Print
      fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
      expect(screen.getByTestId('bills-selected-counter').textContent).toContain('0 selected')
      expect(screen.getByRole('button', { name: /Preview & print/i }).disabled).toBe(true)

      // Select all 2 eligible students restores both
      fireEvent.click(screen.getByRole('button', { name: 'Select all 2 eligible students' }))
      expect(screen.getByTestId('bills-selected-counter').textContent).toContain('2 selected')
      fireEvent.click(screen.getByRole('button', { name: /Preview & print/i }))
      expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({
        type: 'vouchers',
        students: [unpaidStudent, partialStudent],
      }))

      // Cleanup & verify All-Paid banner
      cleanup()
      render(
        <BillsPage
          students={[paidStudent]}
          month={month}
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'Two']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          state={state}
          onMakeBills={vi.fn()}
          onPreview={vi.fn()}
        />
      )
      expect(screen.getByText('Everybody has paid for October 2026. No vouchers needed.')).toBeTruthy()
      expect(screen.getByRole('button', { name: /Preview & print/i }).disabled).toBe(true)
    })

    it('enforces eligibility inside PrintPreview and displays sample FeeSlip rows, labels, and Urdu note', () => {
      const state = { students: [unpaidStudent, partialStudent, paidStudent, noFeeStudent], bills, payments, advanceCredits: [], settings: DEFAULT_SETTINGS }

      // Single Paid student prompt
      const paidPreview = render(
        <PrintPreview
          preview={{ type: 'vouchers', students: [paidStudent], month, title: 'Fee Voucher' }}
          students={state.students}
          state={state}
          month={month}
          onClose={vi.fn()}
        />
      )
      expect(paidPreview.container.textContent).toContain('Hamza Paid has already paid for October 2026. Print the receipt instead?')
      fireEvent.click(screen.getByRole('button', { name: 'Print receipt' }))
      expect(paidPreview.container.textContent).toContain('Fee Receipt')
      expect(paidPreview.container.textContent).toContain('Received Amount')
      paidPreview.unmount()

      // Multi-student preview filters out Paid & No Fee even if passed directly
      const multiPreview = render(
        <PrintPreview
          preview={{ type: 'vouchers', students: state.students, month, title: 'Batch Vouchers' }}
          students={state.students}
          state={state}
          month={month}
          onClose={vi.fn()}
        />
      )
      expect(multiPreview.container.textContent).toContain('Bilal Unpaid')
      expect(multiPreview.container.textContent).toContain('Sana Partial')
      expect(multiPreview.container.textContent).not.toContain('Hamza Paid')
      expect(multiPreview.container.textContent).not.toContain('Zaid Orphan')
      multiPreview.unmount()

      // FeeSlip check for Unpaid student (shows sample 1-4 breakdown & blank Rs. for Received/Remaining)
      const unpaidSlip = render(
        <FeeSlip
          student={unpaidStudent}
          bill={{ receiptNo: 93, tuition: 1500, paperFund: 500, examFee: 0, arrears: 0, totalPayable: 2000, received: 0, remaining: 2000 }}
          settings={DEFAULT_SETTINGS}
          month={month}
        />
      )
      expect(unpaidSlip.container.textContent).toContain('Fee Slip')
      expect(unpaidSlip.container.textContent).toContain('Receipt No. 93')
      expect(unpaidSlip.container.textContent).toContain('Due Date: 18 Oct, 2026')
      expect(unpaidSlip.container.textContent).toContain('Print Date:')
      expect(unpaidSlip.container.textContent).toContain('Father Name:')
      expect(unpaidSlip.container.textContent).toContain('Class:')
      expect(unpaidSlip.container.textContent).toContain('1. Arrears')
      expect(unpaidSlip.container.textContent).toContain('2. Monthly Fee')
      expect(unpaidSlip.container.textContent).toContain('3. Exam Fee')
      expect(unpaidSlip.container.textContent).toContain('4. Paper Fund')
      expect(unpaidSlip.container.textContent).toContain('Total Amount')
      expect(unpaidSlip.container.textContent).toContain('Rs. 2,000')
      expect(unpaidSlip.container.textContent).toContain('Received Amount')
      expect(unpaidSlip.container.textContent).toContain('Remaining Amount')
      expect(unpaidSlip.container.textContent).toContain('Signature:')
      expect(unpaidSlip.container.textContent).toContain('Received on:')
      expect(unpaidSlip.container.textContent).toContain('نوٹ')
      expect(unpaidSlip.container.textContent).toContain('اگر مقررہ تاریخ تک فیس جمع نہیں کروائی گئی تو جرمانہ عائد کیا جائے گا۔')
      unpaidSlip.unmount()

      // FeeSlip check for Partial student (shows received and remaining amounts)
      const slip = render(
        <FeeSlip
          student={partialStudent}
          bill={{ charges: 2000, arrears: 500, totalPayable: 2500, received: 1000, remaining: 1500 }}
          settings={DEFAULT_SETTINGS}
          month={month}
        />
      )
      expect(slip.container.textContent).toContain('1. Arrears')
      expect(slip.container.textContent).toContain('2. Monthly Fee')
      expect(slip.container.textContent).toContain('3. Exam Fee')
      expect(slip.container.textContent).toContain('4. Paper Fund')
      expect(slip.container.textContent).toContain('Total Amount')
      expect(slip.container.textContent).toContain('Received Amount')
      expect(slip.container.textContent).toContain('Remaining Amount')
      expect(slip.container.textContent).toContain('Rs. 1,000')
      expect(slip.container.textContent).toContain('Rs. 1,500')
    })

    it('provides matching selection controls in Result cards print list', () => {
      const students = [
        { id: 'r1', regNo: '101', name: 'Ali Marks', fatherName: 'F1', className: 'One', status: 'Active' },
        { id: 'r2', regNo: '102', name: 'Zara Marks', fatherName: 'F2', className: 'One', status: 'Active' },
        { id: 'r3', regNo: '103', name: 'No Marks Yet', fatherName: 'F3', className: 'One', status: 'Active' },
      ]
      const marks = [
        { id: 'm1', studentId: 'r1', className: 'One', session: '2026-27', term: 'Final', subject: 'English', written: 80, oral: 40, maxWritten: 100, maxOral: 50 },
        { id: 'm2', studentId: 'r2', className: 'One', session: '2026-27', term: 'Final', subject: 'English', written: 70, oral: 35, maxWritten: 100, maxOral: 50 },
      ]
      render(
        <ResultsPage
          students={students}
          state={{ students, marks, settings: DEFAULT_SETTINGS }}
          onSaveMarks={vi.fn()}
          onPreview={vi.fn()}
          classFilter="One"
          classes={['All Classes', 'One']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
        />
      )

      expect(screen.getByTestId('results-selected-counter').textContent).toBe('2 selected')
      const printBtn = screen.getByRole('button', { name: 'Print Selected Result Cards' })
      expect(printBtn.disabled).toBe(false)

      fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
      expect(screen.getByTestId('results-selected-counter').textContent).toBe('0 selected')
      expect(printBtn.disabled).toBe(true)

      fireEvent.click(screen.getByRole('button', { name: 'Select all 2 eligible students' }))
      expect(screen.getByTestId('results-selected-counter').textContent).toBe('2 selected')
    })
  })

  describe('13.3 Overpayment Prevention & Owner Fee Audit', () => {
    it('rejects any payment exceeding totalPayable and lets Owner carry forward or correct overpayments with History log', async () => {
      const adapter = new LocalAdapter()
      await adapter.initialize()
      await adapter.saveStudent({
        name: 'Overpaid Pupil',
        regNo: '26999',
        fatherName: 'Father X',
        className: 'Nine',
        sex: 'Male',
      }, 'Owner', 'create')

      // Generate October 2026 bill (Nine = 2000 tuition + 500 paperFund = 2500)
      await adapter.generateBills({ month: 'October 2026' }, 'Owner')

      // Adapter rejects overpaying in recordStudentPayment, setReceived, save('payments'), and editPayment
      await expect(
        adapter.recordStudentPayment({ studentId: '26999', month: 'October 2026', amount: 3000, date: '2026-10-10' }, 'Admin')
      ).rejects.toThrow(/cannot exceed payable amount/i)

      await expect(
        adapter.setReceived({ studentId: '26999', month: 'October 2026' }, 2600, '2026-10-10', 'Admin')
      ).rejects.toThrow(/cannot be greater than total payable/i)

      // Record valid 2500 payment first, then simulate legacy/corrupted overpayment (e.g., discount or rate lowered afterward or historical 4500 vs 4250)
      await adapter.recordStudentPayment({ studentId: '26999', month: 'October 2026', amount: 2500, date: '2026-10-10' }, 'Admin')
      const stateBeforeAudit = await adapter.getState()
      expect(stateBeforeAudit.payments).toHaveLength(1)

      // Simulate pre-existing historical overpayment in storage: payable 4250, received 4500
      adapter.memory.bills[0].totalPayable = 4250
      adapter.memory.bills[0].charges = 4250
      adapter.memory.bills[0].tuition = 4250
      adapter.memory.bills[0].paperFund = 0
      adapter.memory.payments[0].amount = 4500
      await adapter.persist()

      const audit = await adapter.auditFees({ month: 'October 2026' })
      expect(audit.overpayments).toHaveLength(1)
      expect(audit.overpayments[0]).toMatchObject({
        studentId: '26999',
        totalPayable: 4250,
        received: 4500,
        excessAmount: 250,
      })

      // Option 1: Owner carries extra Rs. 250 forward as advance credit to November 2026
      await adapter.carryOverpaymentForward({ studentId: '26999', month: 'October 2026' }, 'School Owner', 'Owner')
      const afterCarry = await adapter.getState()
      // Original payment record was NOT silently edited/deleted
      expect(afterCarry.payments[0].amount).toBe(4500)
      expect(afterCarry.advanceCredits).toHaveLength(1)
      expect(afterCarry.advanceCredits[0]).toMatchObject({
        studentId: '26999',
        fromMonth: 'October 2026',
        toMonth: 'November 2026',
        amount: 250,
      })
      expect(afterCarry.history.some((h) => h.action === 'Carried overpayment forward')).toBe(true)

      // November bill gets reduced by Rs. 250 advance credit (2000 - 250 = 1750)
      await adapter.generateBills({ month: 'November 2026' }, 'Owner')
      const novBill = (await adapter.getState()).bills.find((b) => b.studentId === '26999' && b.month === 'November 2026')
      expect(novBill.advanceCreditApplied).toBe(250)
      expect(novBill.totalPayable).toBe(1750)

      // Option 2: Verify ReportsPage Owner UI shows Overpaid chip & triggers correction modal
      adapter.memory.advanceCredits = []
      await adapter.persist()
      const currentState = await adapter.getState()
      const billsMap = new Map(currentState.bills.filter((b) => b.month === 'October 2026').map((b) => [b.studentId, b]))

      render(
        <ReportsPage
          students={currentState.students}
          bills={billsMap}
          payments={currentState.payments}
          settings={currentState.settings}
          advanceCredits={currentState.advanceCredits}
          month="October 2026"
          setMonth={vi.fn()}
          onPreview={vi.fn()}
          role="Owner"
          username="School Owner"
          refresh={vi.fn()}
          flash={vi.fn()}
        />
      )
      expect(screen.getByText(/Overpaid by Rs\. 250/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Run Fee Audit' }))
      await waitFor(() => {
        expect(screen.getByText('Overpayments Detected (1)')).toBeTruthy()
      })
      expect(screen.getByRole('button', { name: 'Carry the extra amount forward as advance credit' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Correct the payment (edit it down)' })).toBeTruthy()
    })
  })

  describe('Oral Marks Per Class (maxOral === 0)', () => {
    it('hides Oral Marks inputs when class maxOral is 0 and Enter skips straight to next subject written mark', () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          Eight: [
            { subject: 'English', maxWritten: 100, maxOral: 0, order: 1 },
            { subject: 'Mathematics', maxWritten: 100, maxOral: 0, order: 2 },
          ],
        },
      }
      const student = { id: 'e1', regNo: '26801', name: 'Class 8 Student', fatherName: 'F8', className: 'Eight', status: 'Active' }
      const state = { students: [student], marks: [], settings }

      render(
        <ResultsPage
          students={[student]}
          state={state}
          onSaveMarks={vi.fn()}
          onPreview={vi.fn()}
          classFilter="Eight"
          classes={['All Classes', 'Eight']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
        />
      )

      expect(screen.queryByText('Oral Marks')).toBeNull()
      expect(document.getElementById('score-0-oral')).toBeNull()
      const written0 = document.getElementById('score-0-written')
      const written1 = document.getElementById('score-1-written')
      expect(written0).toBeTruthy()
      expect(written1).toBeTruthy()

      written0.focus()
      fireEvent.keyDown(written0, { key: 'Enter', code: 'Enter' })
      expect(document.activeElement).toBe(written1)
    })

    it('omits Oral column on ResultCard and ResultGazette when all subjects have maxOral === 0 and applies term-driven portrait/landscape layout', () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          Eight: [{ subject: 'English', maxWritten: 100, maxOral: 0, order: 1 }],
        },
      }
      const student = { id: 'e1', regNo: '26801', name: 'Class 8 Student', fatherName: 'F8', className: 'Eight', status: 'Active', sex: 'Male' }
      const result = {
        id: 'e1',
        student,
        marks: [{ subject: 'English', written: 92, oral: 0, maxWritten: 100, maxOral: 0 }],
        total: 92,
        maximum: 100,
        percentage: 92,
        grade: 'A+',
        isPassed: true,
        position: 1,
        classAverage: 82,
      }
      const finalPreview = render(
        <PrintPreview
          preview={{ type: 'results', students: [student], results: [result], term: 'Final', session: '2026-27', title: 'Result Card' }}
          students={[student]}
          state={{ students: [student], settings }}
          month="October 2026"
          onClose={vi.fn()}
        />
      )
      expect(within(finalPreview.container).queryAllByText('Oral')).toHaveLength(0)
      expect(finalPreview.container.textContent).toContain("TODAY'S READERS, TOMORROW'S LEADERS")
      expect(finalPreview.container.textContent).toContain('FINAL TERM 2026-27')
      expect(finalPreview.container.textContent).toContain('STUDENT RESULT REPORT')
      expect(finalPreview.container.textContent).toContain('OUTSTANDING')
      expect(finalPreview.container.textContent).toContain('1st')
      expect(finalPreview.container.textContent).toContain('PROMOTED TO:')
      expect(finalPreview.container.textContent).toContain('Nine')
      expect(finalPreview.container.textContent).toContain('Detailed Marks')
      expect(finalPreview.container.textContent).toContain('1- ENGLISH')
      expect(finalPreview.container.textContent).toContain('GRADING SCALE')
      expect(finalPreview.container.textContent).toContain('RESULT')
      expect(finalPreview.container.textContent).toContain('SUMMARY')
      expect(finalPreview.container.textContent).toContain('Teacher Signature')
      expect(finalPreview.container.textContent).toContain('Portrait A4 (1 card/page)')
      const finalSheet = finalPreview.container.querySelector('.result-card-sheet')
      expect(finalSheet?.getAttribute('data-cards')).toBe('1')
      expect(finalPreview.container.querySelectorAll('.print-page-sheet--portrait')).toHaveLength(1)
      finalPreview.unmount()

      const threeStudents = [
        student,
        { id: 'e2', regNo: '26802', name: 'Class 8 Student Two', fatherName: 'F8-2', className: 'Eight', status: 'Active', sex: 'Female' },
        { id: 'e3', regNo: '26803', name: 'Class 8 Student Three', fatherName: 'F8-3', className: 'Eight', status: 'Active', sex: 'Male' },
      ]
      const firstTermPreview = render(
        <PrintPreview
          preview={{ type: 'results', students: threeStudents, results: [result], term: '1st', session: '2026-27', title: '1st term cards' }}
          students={threeStudents}
          state={{ students: threeStudents, settings }}
          month="October 2026"
          onClose={vi.fn()}
        />
      )
      expect(firstTermPreview.container.textContent).toContain('1ST TERM 2026-27')
      expect(firstTermPreview.container.textContent).toContain('Landscape A4 (2 cards/page)')
      const firstTermSheet = firstTermPreview.container.querySelector('.result-card-sheet')
      expect(firstTermSheet?.getAttribute('data-cards')).toBe('2')
      expect(firstTermPreview.container.querySelectorAll('.print-page-sheet--landscape')).toHaveLength(2)
      firstTermPreview.unmount()

      // Legacy settings (slipsPerPage: 4 without printLayoutVersion: 2) must still render 3-up Landscape pages cleanly
      const voucherStudents = [
        { id: 'v1', regNo: '26901', name: 'V One', fatherName: 'FV1', className: 'One', status: 'Active' },
        { id: 'v2', regNo: '26902', name: 'V Two', fatherName: 'FV2', className: 'One', status: 'Active' },
        { id: 'v3', regNo: '26903', name: 'V Three', fatherName: 'FV3', className: 'One', status: 'Active' },
        { id: 'v4', regNo: '26904', name: 'V Four', fatherName: 'FV4', className: 'One', status: 'Active' },
      ]
      const voucherBills = voucherStudents.map((s) => ({
        id: `${s.id}-October-2026`,
        studentId: s.id,
        month: 'October 2026',
        tuition: 1500,
        charges: 1500,
        arrears: 0,
        totalPayable: 1500,
        received: 0,
        remaining: 1500,
      }))
      const staleSettings = { ...DEFAULT_SETTINGS, slipsPerPage: 4 }
      delete staleSettings.printLayoutVersion
      const voucherPreview = render(
        <PrintPreview
          preview={{ type: 'vouchers', students: voucherStudents, month: 'October 2026', title: 'Fee slip preview' }}
          students={voucherStudents}
          state={{ students: voucherStudents, bills: voucherBills, payments: [], advanceCredits: [], settings: staleSettings }}
          month="October 2026"
          onClose={vi.fn()}
        />
      )
      expect(voucherPreview.container.textContent).toContain('Landscape A4 (3 slips/page)')
      const voucherPages = voucherPreview.container.querySelectorAll('.print-page-sheet--landscape')
      expect(voucherPages).toHaveLength(2)
      expect(voucherPages[0].querySelectorAll('.fee-slip')).toHaveLength(3)
      expect(voucherPages[1].querySelectorAll('.fee-slip')).toHaveLength(1)
      expect(voucherPreview.container.querySelector('.print-page-grid')?.getAttribute('data-cols')).toBe('3')
      voucherPreview.unmount()
    })
  })

  describe('Save confirmation bar & Empty Google Sheet message', () => {
    it('keeps FeeRegister bottom save bar visible during Saving... and shows Saved after save completes', async () => {
      const month = 'October 2026'
      const student = {
        id: 's-201',
        regNo: '26201',
        name: 'Synthetic Learner',
        fatherName: 'Synthetic Parent',
        className: 'Two',
        rollNo: '1',
        sex: 'Female',
        status: 'Active',
        familyId: 'F2201',
      }
      const bill = {
        id: 's-201-October-2026',
        studentId: 's-201',
        regNo: '26201',
        month,
        tuition: 1500,
        paperFund: 0,
        examFee: 0,
        other: 0,
        arrears: 0,
        charges: 1500,
        totalPayable: 1500,
      }
      const state = {
        students: [student],
        bills: [bill],
        payments: [],
        advanceCredits: [],
        marks: [],
        history: [],
        settings: DEFAULT_SETTINGS,
      }
      const billsMap = new Map([[student.id, bill]])

      let resolveSave
      const paySpy = vi.spyOn(dataAdapter, 'recordStudentPayment').mockImplementation(() => new Promise((resolve) => {
        resolveSave = resolve
      }))

      render(
        <FeeRegister
          students={[student]}
          allStudents={[student]}
          state={state}
          month={month}
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'Two']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          onSave={vi.fn()}
          onSetReceived={vi.fn()}
          refresh={vi.fn().mockResolvedValue(undefined)}
          flash={vi.fn()}
          onProfile={vi.fn()}
          expanded={{}}
          setExpanded={vi.fn()}
          onPreview={vi.fn()}
        />
      )

      const input = screen.getByLabelText('Received for Synthetic Learner')
      fireEvent.change(input, { target: { value: '500' } })
      const saveBtn = screen.getByRole('button', { name: 'Save payments' })
      fireEvent.click(saveBtn)

      await waitFor(() => {
        expect(paySpy).toHaveBeenCalledTimes(1)
        expect(screen.getByText(/Saving payments to register/i)).toBeTruthy()
        expect(screen.getAllByText('Saving...').length).toBeGreaterThan(0)
      })

      resolveSave({})
      await waitFor(() => {
        expect(screen.getByText('All payments saved')).toBeTruthy()
        expect(screen.getByText('Saved')).toBeTruthy()
      })
      paySpy.mockRestore()
    })

    it('renders the Import.gs setup message in StudentsPage when the Google Sheet has no students', () => {
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      render(
        <StudentsPage
          students={[]}
          totalStudentsCount={0}
          classes={['All Classes', 'One']}
          classFilter="All Classes"
          setClassFilter={vi.fn()}
          onProfile={vi.fn()}
          onNavigate={vi.fn()}
          onAdd={vi.fn()}
        />
      )
      expect(screen.getByText('The Sheet has no students yet')).toBeTruthy()
      expect(screen.getByText('The Sheet has no students yet. Load the register with Import.gs')).toBeTruthy()
      vi.unstubAllEnvs()
    })
  })
})
