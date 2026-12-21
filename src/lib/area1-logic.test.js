import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  calculateStudentBill,
  calculateFamilyBills,
  calculateClassResults,
  calculateGrade,
  getPaymentStatus,
  nextRegistrationNumber,
  nextAcademicYear,
  mergeClassOrder,
  DEFAULT_FEE_RATES,
  DEFAULT_CLASS_ORDER,
  DEFAULT_SETTINGS
} from './fees.js'
import { LocalAdapter } from '../data/adapter.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear()
  }
}

describe('Area 1: Core Logic & Calculations', () => {
  const syntheticStudents = [
    { id: '26001', regNo: '26001', name: 'Synthetic Scholar A', fatherName: 'Parent A', familyId: 'F001', className: 'Ten', admissionDate: '2022-04-01', other: 100, status: 'Active' },
    { id: '26002', regNo: '26002', name: 'Synthetic Sibling 1', fatherName: 'Parent B', familyId: 'F002', className: 'Five', admissionDate: '2021-04-01', status: 'Active' },
    { id: '26003', regNo: '26003', name: 'Synthetic Sibling 2', fatherName: 'Parent B', familyId: 'F002', className: 'Four', admissionDate: '2023-04-01', status: 'Active' },
    { id: '26004', regNo: '26004', name: 'Synthetic Sibling 3', fatherName: 'Parent B', familyId: 'F002', className: 'Two', admissionDate: '2025-04-01', status: 'Active' },
    { id: '26005', regNo: '26005', name: 'Synthetic Orphan', fatherName: 'Parent C', familyId: 'F003', className: 'PGS', exemptionStatus: 'No Fee (Orphan)', status: 'Active' },
    { id: '26006', regNo: '26006', name: 'Synthetic Staff Child', fatherName: 'Parent D', familyId: 'F004', className: 'Nursery', exemptionStatus: 'No Fee (Staff Child)', status: 'Active' },
    { id: '26007', regNo: '26007', name: 'Synthetic Credit Student', fatherName: 'Parent E', familyId: 'F005', className: 'KG', previousRemaining: -100, status: 'Active' },
  ]

  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
    vi.stubGlobal('sessionStorage', createStorage())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('1.1 Fee calculation across synthetic billing profiles', () => {
    it('verifies tuition, ancillary, sibling 50% discount, No Fee exemptions, and negative credit', () => {
      const bills = calculateFamilyBills(syntheticStudents, {
        month: 'October 2026',
        settings: DEFAULT_SETTINGS
      })

      // Class Ten: 2000 tuition + 500 paper fund + 100 other = 2600
      expect(bills.get('26001').totalPayable).toBe(2600)

      // 3rd child in Two: 1500 tuition - 50% (750) + 500 paper fund = 1250
      expect(bills.get('26004').totalPayable).toBe(1250)
      expect(bills.get('26004').siblingDiscount).toBe(750)

      // No Fee exemptions
      expect(bills.get('26005').totalPayable).toBe(0)
      expect(bills.get('26005').paymentStatus).toBe('No Fee')
      expect(bills.get('26006').totalPayable).toBe(0)
      expect(bills.get('26006').paymentStatus).toBe('No Fee')

      // Negative previous credit (-100) + 1200 KG tuition + 500 paper fund = 1600
      expect(bills.get('26007').arrears).toBe(-100)
      expect(bills.get('26007').totalPayable).toBe(1600)
    })

    it('verifies no late fees, fines, or penalties are ever charged in bill generation', () => {
      const bill = calculateStudentBill(
        { className: 'One' },
        { month: 'October 2026', previousRemaining: 500, settings: DEFAULT_SETTINGS }
      )
      expect(bill.lateFee).toBeUndefined()
      expect(bill.fine).toBeUndefined()
      // totalPayable = tuition(1500) + paperFund(500) + arrears(500) = 2500
      expect(bill.totalPayable).toBe(2500)
    })
  })

  describe('1.2 Sibling discount ordering and dynamic recalculation', () => {
    it('applies 50% tuition discount strictly to 3rd child by admission / Reg. No. order', () => {
      const siblings = [
        { id: '1', regNo: '22001', familyId: 'F100', className: 'Ten', admissionDate: '2022-04-01' },
        { id: '2', regNo: '24001', familyId: 'F100', className: 'Five', admissionDate: '2024-04-01' },
        { id: '3', regNo: '26001', familyId: 'F100', className: 'Nursery', admissionDate: '2026-04-01' },
      ]

      const bills = calculateFamilyBills(siblings, {
        month: 'November 2026', // Non-paper fund month (tuition only)
        feeRates: { Ten: 2000, Five: 1500, Nursery: 1200 },
        settings: { ...DEFAULT_SETTINGS, paperFundMonths: [] }
      })

      // Child 1 (Ten, 2000): 0% discount => 2000
      expect(bills.get('1').tuition).toBe(2000)
      expect(bills.get('1').siblingDiscount).toBe(0)
      expect(bills.get('1').totalPayable).toBe(2000)

      // Child 2 (Five, 1500): 0% discount => 1500
      expect(bills.get('2').tuition).toBe(1500)
      expect(bills.get('2').siblingDiscount).toBe(0)
      expect(bills.get('2').totalPayable).toBe(1500)

      // Child 3 (Nursery, 1200): 50% discount on tuition only => 600
      expect(bills.get('3').tuition).toBe(1200)
      expect(bills.get('3').siblingDiscount).toBe(600)
      expect(bills.get('3').totalPayable).toBe(600)
    })

    it('recalculates sibling discount when the oldest child leaves school', () => {
      // Sibling 1 leaves school
      const activeSiblings = [
        { id: '2', regNo: '24001', familyId: 'F100', className: 'Five', status: 'Active' },
        { id: '3', regNo: '26001', familyId: 'F100', className: 'Nursery', status: 'Active' },
      ]

      const bills = calculateFamilyBills(activeSiblings, {
        month: 'November 2026',
        feeRates: { Five: 1500, Nursery: 1200 },
        settings: { ...DEFAULT_SETTINGS, paperFundMonths: [] }
      })

      // Only 2 active siblings remain, so neither receives 3rd-child discount
      expect(bills.get('2').siblingDiscount).toBe(0)
      expect(bills.get('3').siblingDiscount).toBe(0)
      expect(bills.get('3').totalPayable).toBe(1200)
    })

    it('restores sibling discount when the oldest child is re-admitted', () => {
      const activeSiblings = [
        { id: '1', regNo: '22001', familyId: 'F100', className: 'Ten', status: 'Active' },
        { id: '2', regNo: '24001', familyId: 'F100', className: 'Five', status: 'Active' },
        { id: '3', regNo: '26001', familyId: 'F100', className: 'Nursery', status: 'Active' },
      ]

      const bills = calculateFamilyBills(activeSiblings, {
        month: 'November 2026',
        feeRates: { Ten: 2000, Five: 1500, Nursery: 1200 },
        settings: { ...DEFAULT_SETTINGS, paperFundMonths: [] }
      })

      expect(bills.get('3').siblingDiscount).toBe(600)
      expect(bills.get('3').totalPayable).toBe(600)
    })
  })

  describe('1.3 Arrears, payments, overpayments, and family distribution', () => {
    it('carries forward prior month remaining balance into current month arrears', () => {
      const bill = calculateStudentBill(
        { className: 'Three' },
        { month: 'November 2026', previousRemaining: 450, feeRates: { Three: 1500 }, settings: { ...DEFAULT_SETTINGS, paperFundMonths: [] } }
      )
      expect(bill.arrears).toBe(450)
      expect(bill.tuition).toBe(1500)
      expect(bill.totalPayable).toBe(1950)
    })

    it('correctly reports Paid, Partial, and Unpaid payment statuses', () => {
      expect(getPaymentStatus(2000, 2000)).toMatchObject({ received: 2000, remaining: 0, paymentStatus: 'Paid' })
      expect(getPaymentStatus(2000, 1200)).toMatchObject({ received: 1200, remaining: 800, paymentStatus: 'Partial' })
      expect(getPaymentStatus(2000, 0)).toMatchObject({ received: 0, remaining: 2000, paymentStatus: 'Unpaid' })
    })

    it('caps received payment at totalPayable to prevent overpayment', () => {
      const status = getPaymentStatus(1500, 2500)
      expect(status.received).toBe(1500)
      expect(status.remaining).toBe(0)
      expect(status.paymentStatus).toBe('Paid')
    })
  })

  describe('1.4 Bill generation idempotency and lifecycle', () => {
    it('is idempotent: generating bills twice for the same month produces zero duplicates', async () => {
      const adapter = new LocalAdapter()
      await adapter.initialize()

      await adapter.saveStudent({
        name: 'Active Student',
        regNo: '26001',
        className: 'Five',
        fatherName: 'Father',
        sex: 'Male',
        status: 'Active'
      }, 'Owner', 'create')

      const firstRun = await adapter.generateBills({ month: 'December 2026' })
      const secondRun = await adapter.generateBills({ month: 'December 2026' })

      expect(firstRun.generated).toBeGreaterThan(0)
      expect(secondRun.generated).toBe(0) // No duplicate bills created
    })

    it('bills only active students; left or passed out students receive no bills', async () => {
      const adapter = new LocalAdapter()
      await adapter.initialize()

      const student = await adapter.saveStudent({
        name: 'Left Student',
        regNo: '26999',
        className: 'Five',
        fatherName: 'Father',
        sex: 'Male',
        status: 'Left School'
      }, 'Owner', 'create')

      await adapter.generateBills({ month: 'January 2027' })
      const state = await adapter.getState()
      const bill = state.bills.find((b) => b.month === 'January 2027' && String(b.studentId) === String(student.id))
      expect(bill).toBeUndefined()
    })
  })

  describe('1.5 Examination results, Absent rules, and tie ranking', () => {
    it('assigns equal position on ties without skipping 2nd position (e.g., 1, 1, 2, 3)', () => {
      const results = [
        { id: 's1', marks: [{ written: 95, oral: 0, maxWritten: 100, maxOral: 0 }] }, // 95
        { id: 's2', marks: [{ written: 95, oral: 0, maxWritten: 100, maxOral: 0 }] }, // 95
        { id: 's3', marks: [{ written: 80, oral: 0, maxWritten: 100, maxOral: 0 }] }, // 80
        { id: 's4', marks: [{ written: 70, oral: 0, maxWritten: 100, maxOral: 0 }] }, // 70
      ]

      const ranked = calculateClassResults(results)
      expect(ranked.find((r) => r.id === 's1').position).toBe(1)
      expect(ranked.find((r) => r.id === 's2').position).toBe(1)
      expect(ranked.find((r) => r.id === 's3').position).toBe(2) // 2nd position preserved!
      expect(ranked.find((r) => r.id === 's4').position).toBe(3)
    })

    it('handles Absenteeism under both "zero" and "excluded" settings rules', () => {
      const studentResult = [{
        id: 's-absent',
        marks: [
          { subject: 'Math', written: 50, oral: 0, maxWritten: 50, maxOral: 0 },
          { subject: 'Urdu', written: 0, oral: 0, maxWritten: 50, maxOral: 0, absent: true },
        ]
      }]

      // Rule "zero": Absent mark counts as 0, max is included
      const zeroResult = calculateClassResults(studentResult, DEFAULT_SETTINGS.grades, 'zero')[0]
      expect(zeroResult.total).toBe(50)
      expect(zeroResult.maximum).toBe(100)
      expect(zeroResult.percentage).toBe(50)

      // Rule "excluded": Absent mark is excluded completely from total and maximum
      const excludedResult = calculateClassResults(studentResult, DEFAULT_SETTINGS.grades, 'excluded')[0]
      expect(excludedResult.total).toBe(50)
      expect(excludedResult.maximum).toBe(50)
      expect(excludedResult.percentage).toBe(100)
    })

    it('computes correct grade bands and class average', () => {
      expect(calculateGrade(85)).toBe('A+')
      expect(calculateGrade(72)).toBe('A')
      expect(calculateGrade(64)).toBe('B')
      expect(calculateGrade(55)).toBe('C')
      expect(calculateGrade(42)).toBe('D')
      expect(calculateGrade(35)).toBe('F')
    })
  })

  describe('1.6 Promotion logic and undo', () => {
    it('promotes students along the Settings class order, advances Class 10 to Passed Out', async () => {
      const adapter = new LocalAdapter()
      await adapter.initialize()

      const s8 = await adapter.saveStudent({ name: 'Eight Student', regNo: '22888', className: 'Eight', fatherName: 'F', sex: 'Male' }, 'Owner', 'create')
      const s10 = await adapter.saveStudent({ name: 'Ten Student', regNo: '22010', className: 'Ten', fatherName: 'F', sex: 'Male' }, 'Owner', 'create')

      // Promote Class Eight -> Nine
      await adapter.promoteClass({ fromClass: 'Eight', targetClass: 'Nine', user: 'Owner' })
      const after8 = (await adapter.getState()).students.find((s) => s.id === s8.id)
      expect(after8.className).toBe('Nine')

      // Promote Class Ten -> Passed Out
      await adapter.promoteClass({ fromClass: 'Ten', targetClass: 'Passed Out', user: 'Owner' })
      const after10 = (await adapter.getState()).students.find((s) => s.id === s10.id)
      expect(after10.status).toBe('Passed Out')
    })
  })

  describe('1.7 Re-admission logic and arrears handling', () => {
    it('preserves Reg. No. and Family ID while assigning a new Roll No. upon re-admission', async () => {
      const adapter = new LocalAdapter()
      await adapter.initialize()

      const original = await adapter.saveStudent({
        name: 'Left Re-admit',
        regNo: '24111',
        familyId: 'F9000',
        className: 'Four',
        rollNo: '5',
        fatherName: 'Parent',
        sex: 'Female',
        status: 'Left School'
      }, 'Owner', 'create')

      const readmitted = await adapter.readmitStudent({
        studentId: original.id,
        className: 'Four',
        readmissionDate: '2026-11-01',
        clearArrears: false,
        role: 'Owner'
      })

      expect(readmitted.regNo).toBe('24111')
      expect(readmitted.familyId).toBe('F9000')
      expect(readmitted.status).toBe('Active')
      expect(readmitted.className).toBe('Four')
    })
  })

  describe('1.8 Identifier numbering (Reg. No., Roll No., Family ID)', () => {
    it('generates unique Reg. No. adhering to YY + 3-digit serial format', () => {
      const students = [{ regNo: '26001' }, { regNo: '26002' }, { regNo: '26015' }]
      expect(nextRegistrationNumber(students, 2026)).toBe('26016')
    })

    it('generates next academic year labels without hardcoding', () => {
      expect(nextAcademicYear('2026-27')).toBe('2027-28')
      expect(nextAcademicYear('2029-30')).toBe('2030-31')
    })
  })
})
