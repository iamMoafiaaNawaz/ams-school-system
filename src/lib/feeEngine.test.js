import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FEE_RATES,
  DEFAULT_SETTINGS,
  isNoFeeStudent,
  canPrintVoucher,
  getStudentTuition,
  sortSiblingsByAdmission,
  calculateDiscounts,
  calculateAncillaryCharges,
  calculateStudentMonthlyBill,
  deriveStudentAccount,
  distributeFamilyPayment,
  auditBills,
  naturalCompare,
} from './feeEngine.js'

describe('feeEngine - Pure Logic & Calculations', () => {
  const syntheticStudents = [
    { id: '26001', regNo: '26001', name: 'Scholar One', familyId: 'F1', className: 'Ten', admissionDate: '2022-04-01', other: 100, status: 'Active' },
    { id: '26002', regNo: '26002', name: 'Sibling A', familyId: 'F2', className: 'Six', admissionDate: '2021-04-01', status: 'Active' },
    { id: '26003', regNo: '26003', name: 'Sibling B', familyId: 'F2', className: 'Four', admissionDate: '2023-04-01', status: 'Active' },
    { id: '26004', regNo: '26004', name: 'Sibling C', familyId: 'F2', className: 'Two', admissionDate: '2025-04-01', status: 'Active' },
    { id: '26005', regNo: '26005', name: 'Orphan Pupil', familyId: 'F3', className: 'PGS', exemptionStatus: 'Orphan', status: 'Active' },
    { id: '26006', regNo: '26006', name: 'Staff Pupil', familyId: 'F4', className: 'Nursery', exemptionStatus: 'Staff Child', status: 'Active' },
  ]

  describe('1. Synthetic billing scenarios & negative arrears carry-over', () => {
    it('verifies tuition, paper fund, sibling 50% discount, and No Fee exemptions', () => {
      const familyMap = new Map()
      for (const s of syntheticStudents) {
        const fid = s.familyId
        if (!familyMap.has(fid)) familyMap.set(fid, [])
        familyMap.get(fid).push(s)
      }

      const b1 = calculateStudentMonthlyBill(syntheticStudents[0], familyMap.get('F1'), DEFAULT_SETTINGS, 'October 2026')
      expect(b1.tuition).toBe(2000)
      expect(b1.paperFund).toBe(500)
      expect(b1.other).toBe(100)
      expect(b1.totalPayable).toBe(2600)

      const b4 = calculateStudentMonthlyBill(syntheticStudents[3], familyMap.get('F2'), DEFAULT_SETTINGS, 'October 2026')
      expect(b4.tuition).toBe(1500)
      expect(b4.siblingDiscount).toBe(750)
      expect(b4.paperFund).toBe(500)
      expect(b4.totalPayable).toBe(1250)

      const b5 = calculateStudentMonthlyBill(syntheticStudents[4], familyMap.get('F3'), DEFAULT_SETTINGS, 'October 2026')
      expect(b5.totalPayable).toBe(0)
      expect(b5.status).toBe('No Fee')
      expect(b5.noFee).toBe(true)
      expect(canPrintVoucher(syntheticStudents[4])).toBe(false)

      const b6 = calculateStudentMonthlyBill(syntheticStudents[5], familyMap.get('F4'), DEFAULT_SETTINGS, 'October 2026')
      expect(b6.totalPayable).toBe(0)
      expect(b6.status).toBe('No Fee')
      expect(canPrintVoucher(syntheticStudents[5])).toBe(false)
    })

    it('carries forward negative arrears credits (-5000, -1500, -100) accurately without clamping', () => {
      const novSettings = { ...DEFAULT_SETTINGS, paperFundMonths: [] }
      const sOne = { id: 'c1', regNo: '26010', className: 'One', status: 'Active' }

      // -5000 credit + 1500 tuition = -3500
      const bNeg = calculateStudentMonthlyBill(sOne, [sOne], novSettings, 'November 2026', { previousRemaining: -5000 })
      expect(bNeg.arrears).toBe(-5000)
      expect(bNeg.totalPayable).toBe(-3500)
      expect(bNeg.remaining).toBe(-3500)
      expect(bNeg.status).toBe('Paid')

      // -1500 credit + 1500 tuition = 0 ('Paid')
      const bZero = calculateStudentMonthlyBill(sOne, [sOne], novSettings, 'November 2026', { previousRemaining: -1500 })
      expect(bZero.arrears).toBe(-1500)
      expect(bZero.totalPayable).toBe(0)
      expect(bZero.remaining).toBe(0)
      expect(bZero.status).toBe('Paid')

      // -100 credit + 1200 KG tuition = 1100
      const sKg = { id: 'c2', regNo: '26011', className: 'KG', status: 'Active' }
      const bPos = calculateStudentMonthlyBill(sKg, [sKg], novSettings, 'November 2026', { previousRemaining: -100 })
      expect(bPos.arrears).toBe(-100)
      expect(bPos.totalPayable).toBe(1100)
      expect(bPos.remaining).toBe(1100)
      expect(bPos.status).toBe('Unpaid')
    })
  })

  describe('2. Sibling discount ordering, dynamic recalculation, and tuition-only constraint', () => {
    it('orders siblings by admission date then Reg. No.', () => {
      const siblings = [
        { id: '1', regNo: '24005', admissionDate: '2024-04-01' },
        { id: '2', regNo: '22001', admissionDate: '2022-04-01' },
        { id: '3', regNo: '24002', admissionDate: '2024-04-01' },
      ]
      const sorted = sortSiblingsByAdmission(siblings)
      expect(sorted.map((s) => s.id)).toEqual(['2', '3', '1'])
    })

    it('applies 50% discount strictly to 3rd child on tuition only, not on paper fund or ancillary', () => {
      const family = [
        { id: '1', regNo: 'A201', className: 'Ten', admissionDate: '2022-04-01', status: 'Active' },
        { id: '2', regNo: 'A202', className: 'Five', admissionDate: '2024-04-01', status: 'Active' },
        { id: '3', regNo: 'A203', className: 'Two', admissionDate: '2025-04-01', status: 'Active' },
      ]
      const settings = {
        ...DEFAULT_SETTINGS,
        paperFundMonths: ['October'],
        paperFundRates: { Two: 500, Five: 500, Ten: 500 },
      }

      const bill3 = calculateStudentMonthlyBill(family[2], family, settings, 'October 2026')
      // Class Two tuition = 1500. Sibling discount 50% = 750. Paper fund = 500.
      expect(bill3.tuition).toBe(1500)
      expect(bill3.siblingDiscount).toBe(750)
      expect(bill3.paperFund).toBe(500)
      // Total payable = (1500 - 750) + 500 = 1250
      expect(bill3.totalPayable).toBe(1250)
    })

    it('recalculates sibling discount dynamically when child leaves school or is re-admitted', () => {
      const family = [
        { id: '1', regNo: 'A1', className: 'Ten', admissionDate: '2022-04-01', status: 'Left School' },
        { id: '2', regNo: 'A2', className: 'Five', admissionDate: '2024-04-01', status: 'Active' },
        { id: '3', regNo: 'A3', className: 'Two', admissionDate: '2025-04-01', status: 'Active' },
      ]
      // Sibling 1 left, so Sibling 3 is now 2nd active child => 0% discount
      const bill3 = calculateStudentMonthlyBill(family[2], family, DEFAULT_SETTINGS, 'November 2026')
      expect(bill3.siblingDiscount).toBe(0)
      expect(bill3.totalPayable).toBe(1500)

      // When Sibling 1 is re-admitted
      family[0].status = 'Active'
      const bill3Readmitted = calculateStudentMonthlyBill(family[2], family, DEFAULT_SETTINGS, 'November 2026')
      expect(bill3Readmitted.siblingDiscount).toBe(750)
      expect(bill3Readmitted.totalPayable).toBe(750) // November has no paper fund
    })
  })

  describe('3. Ancillary charges in ticked months only', () => {
    it('charges paper fund ONLY in ticked months and exam fee ONLY in ticked months', () => {
      const student = { id: '1', regNo: '101', className: 'Eight', status: 'Active' }
      const settings = {
        ...DEFAULT_SETTINGS,
        paperFundMonths: ['October', 'January', 'April'],
        paperFundRates: { Eight: 500 },
        examFeeMonths: ['March'],
        examFeeRates: { Eight: 300 },
      }

      // October: Paper fund yes, Exam fee no
      const oct = calculateStudentMonthlyBill(student, [student], settings, 'October 2026')
      expect(oct.paperFund).toBe(500)
      expect(oct.examFee).toBe(0)
      expect(oct.charges).toBe(1800 + 500)

      // November: Paper fund no, Exam fee no
      const nov = calculateStudentMonthlyBill(student, [student], settings, 'November 2026')
      expect(nov.paperFund).toBe(0)
      expect(nov.examFee).toBe(0)
      expect(nov.charges).toBe(1800)

      // March: Paper fund no, Exam fee yes
      const mar = calculateStudentMonthlyBill(student, [student], settings, 'March 2027')
      expect(mar.paperFund).toBe(0)
      expect(mar.examFee).toBe(300)
      expect(mar.charges).toBe(1800 + 300)
    })
  })

  describe('4. Arrears carry-forward and single source of truth for payments', () => {
    it('calculates Arrears(M) = max(0, TotalPayable(M-1) - Received(M-1))', () => {
      const student = { id: 's1', regNo: '101', className: 'One', status: 'Active' }
      const prevBill = { totalPayable: 2000, received: 1400 } // remaining 600
      const currentBill = calculateStudentMonthlyBill(student, [student], DEFAULT_SETTINGS, 'November 2026', {
        previousBill: prevBill,
      })
      expect(currentBill.arrears).toBe(600)
      expect(currentBill.charges).toBe(1500)
      expect(currentBill.totalPayable).toBe(2100)
    })

    it('derives alreadyReceived, remaining, and status dynamically from payments array', () => {
      const bill = { totalPayable: 2000, noFee: false }
      const payments = [
        { id: 'p1', amount: 500, month: 'October 2026' },
        { id: 'p2', amount: 700, month: 'October 2026' },
      ]
      const account = deriveStudentAccount(bill, payments)
      expect(account.alreadyReceived).toBe(1200)
      expect(account.remaining).toBe(800)
      expect(account.status).toBe('Partial')

      // Adding 800 more completes payment
      payments.push({ id: 'p3', amount: 800, month: 'October 2026' })
      const accountFull = deriveStudentAccount(bill, payments)
      expect(accountFull.alreadyReceived).toBe(2000)
      expect(accountFull.remaining).toBe(0)
      expect(accountFull.status).toBe('Paid')
    })
  })

  describe('5. Family payment distribution', () => {
    it('distributes lump sum: oldest arrears first, then current month charges in admission order', () => {
      // Family with 2 siblings:
      // Child A: admission 2023-04-01, arrears = 500, charges = 2000 (total = 2500)
      // Child B: admission 2025-04-01, arrears = 0, charges = 2000 (total = 2000)
      // Total family payable = 4500. Lump sum = 3000.
      const childA = { id: 'A', regNo: '101', name: 'Child A', className: 'Nine', admissionDate: '2023-04-01' }
      const childB = { id: 'B', regNo: '102', name: 'Child B', className: 'Nine', admissionDate: '2025-04-01' }

      const familyMembers = [
        {
          student: childA,
          bill: { arrears: 500, charges: 2000, totalPayable: 2500, alreadyReceived: 0, remaining: 2500 },
        },
        {
          student: childB,
          bill: { arrears: 0, charges: 2000, totalPayable: 2000, alreadyReceived: 0, remaining: 2000 },
        },
      ]

      const result = distributeFamilyPayment(familyMembers, 3000)

      expect(result.totalAllocated).toBe(3000)
      expect(result.unallocated).toBe(0)

      const allocA = result.allocations.find((a) => a.studentId === 'A')
      const allocB = result.allocations.find((a) => a.studentId === 'B')

      // Child A gets 500 arrears + 2000 charges = 2500 total (Paid in full)
      expect(allocA.allocatedArrears).toBe(500)
      expect(allocA.allocatedCharges).toBe(2000)
      expect(allocA.allocatedTotal).toBe(2500)
      expect(allocA.remainingDues).toBe(0)

      // Child B gets remaining 500 charges, leaves 1500 remaining
      expect(allocB.allocatedArrears).toBe(0)
      expect(allocB.allocatedCharges).toBe(500)
      expect(allocB.allocatedTotal).toBe(500)
      expect(allocB.remainingDues).toBe(1500)

      expect(result.totalRemainingFamilyDues).toBe(1500)
    })

    it('rejects family payment that exceeds total remaining family dues', () => {
      const familyMembers = [
        {
          student: { id: 'A', regNo: '101', name: 'A' },
          bill: { totalPayable: 1000, alreadyReceived: 0, remaining: 1000, arrears: 0, charges: 1000 },
        },
      ]
      expect(() => distributeFamilyPayment(familyMembers, 1500)).toThrow(/exceeds family total remaining dues/)
    })
  })

  describe('6. NO FEE enforcement and Voucher Printing', () => {
    it('correctly detects No Fee students and forbids voucher printing', () => {
      expect(isNoFeeStudent({ exemptionStatus: 'Orphan' })).toBe(true)
      expect(isNoFeeStudent({ exemptionStatus: 'Staff Child' })).toBe(true)
      expect(isNoFeeStudent({ status: 'No Fee' })).toBe(true)
      expect(isNoFeeStudent({ feeCategory: 'Orphan' })).toBe(true)
      expect(isNoFeeStudent({ noFee: true })).toBe(true)

      expect(canPrintVoucher({ exemptionStatus: 'Orphan' })).toBe(false)
      expect(canPrintVoucher({ exemptionStatus: 'Staff Child' })).toBe(false)
      expect(canPrintVoucher({ name: 'Paying Student', className: 'Five' })).toBe(true)
    })
  })

  describe('7. Fee Audit verification', () => {
    it('audits bills against fee engine rules and reports all verified', () => {
      const familyMap = new Map()
      for (const s of syntheticStudents) {
        const fid = s.familyId || 'unknown'
        if (!familyMap.has(fid)) familyMap.set(fid, [])
        familyMap.get(fid).push(s)
      }

      const generatedBills = syntheticStudents.map((student) => {
        const siblings = familyMap.get(student.familyId) || [student]
        return calculateStudentMonthlyBill(student, siblings, DEFAULT_SETTINGS, 'October 2026')
      })

      const report = auditBills(syntheticStudents, DEFAULT_SETTINGS, generatedBills, [], 'October 2026')
      expect(report.matches).toBe(true)
      expect(report.verifiedCount).toBe(syntheticStudents.length)
      expect(report.totalCount).toBe(syntheticStudents.length)
      expect(report.message).toBe(`All fees verified: ${syntheticStudents.length} of ${syntheticStudents.length} students match the fee engine rules`)
    })
  })

  describe('8. Natural alphanumeric sorting', () => {
    it('orders alphanumeric Reg. Nos. naturally (e.g. A26002 before A26010)', () => {
      const regNos = ['A26010', 'A26002', 'A26001', 'A26009', 'A26100']
      const sorted = [...regNos].sort(naturalCompare)
      expect(sorted).toEqual(['A26001', 'A26002', 'A26009', 'A26010', 'A26100'])
    })
  })
})
