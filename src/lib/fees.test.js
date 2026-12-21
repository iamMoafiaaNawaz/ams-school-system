import { describe, expect, it } from 'vitest'
import { calculateClassResults, calculateFamilyBills, calculateGrade, calculateReceivedFromPayments, calculateStudentBill, computeBillPaymentFields, DEFAULT_CLASS_ORDER, DEFAULT_FEE_RATES, DEFAULT_SETTINGS, getPaymentStatus, mergeClassOrder, nextRegistrationNumber, sessionsMatch } from './fees.js'

describe('school fee calculations', () => {
  it('applies 50% tuition discount only to the third sibling by admission order', () => {
    const students = ['3', '1', '2'].map((regNo) => ({ regNo, familyId: 'F1', class: 'One', admissionDate: regNo }))
    const bills = calculateFamilyBills(students, { month: 'May', feeRates: { One: 1500 } })
    expect(bills.get('3').tuition).toBe(1500)
    expect(bills.get('3').siblingDiscount).toBe(750)
    expect(bills.get('3').totalPayable).toBe(750)
  })

  it('waives all fees for no-fee students', () => {
    const bill = calculateStudentBill({ class: 'One', exemptionStatus: 'No Fee (Orphan)' }, { month: 'October', previousRemaining: 300 })
    expect(bill.totalPayable).toBe(0)
    expect(bill.paymentStatus).toBe('No Fee')
  })

  it('carries previous remaining into arrears', () => {
    expect(calculateStudentBill({ class: 'One' }, { month: 'May', feeRates: { One: 1500 }, previousRemaining: 250 }).totalPayable).toBe(1750)
  })

  it('applies paper fund only in configured months', () => {
    const student = { class: 'One' }
    expect(calculateStudentBill(student, { month: 'October' }).paperFund).toBe(500)
    expect(calculateStudentBill(student, { month: 'May' }).paperFund).toBe(0)
  })

  it('uses the current class rate and applies exam fees only in configured months', () => {
    const student = { class: 'One', tuition: 900, classFee: 1200 }
    const settings = { ...DEFAULT_SETTINGS, examFeeMonths: ['October'], examFeeRates: { One: 125 } }
    expect(calculateStudentBill(student, { month: 'October 2026', feeRates: { One: 1500 }, settings }))
      .toMatchObject({ tuition: 1500, examFee: 125 })
    expect(calculateStudentBill(student, { month: 'November 2026', feeRates: { One: 1500 }, settings }).examFee).toBe(0)
  })

  it('charges the configured paper fund only in selected months and uses each class amount', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      paperFundMonths: ['October', 'January'],
      paperFundRates: { One: 500, Eight: 725 },
    }
    expect(calculateStudentBill({ class: 'One' }, { month: 'October 2026', settings }).paperFund).toBe(500)
    expect(calculateStudentBill({ class: 'Eight' }, { month: 'October 2026', settings }).paperFund).toBe(725)
    expect(calculateStudentBill({ class: 'Eight' }, { month: 'November 2026', settings }).paperFund).toBe(0)
  })

  it('keeps historical tuition rates before an effective month and applies new rates afterward', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      feeRates: { ...DEFAULT_FEE_RATES, Eight: 2100 },
      feeRateHistory: [
        { effectiveFrom: '1900-01', feeRates: { ...DEFAULT_FEE_RATES, Eight: 1800 } },
        { effectiveFrom: '2027-02', feeRates: { ...DEFAULT_FEE_RATES, Eight: 2100 } },
      ],
    }
    expect(calculateStudentBill({ class: 'Eight' }, { month: 'January 2027', settings }).tuition).toBe(1800)
    expect(calculateStudentBill({ class: 'Eight' }, { month: 'February 2027', settings }).tuition).toBe(2100)
  })

  it('shows zero tuition and discount for No Fee students', () => {
    expect(calculateStudentBill({ class: 'One', exemptionStatus: 'No Fee (Orphan)' }, { month: 'May' }))
      .toMatchObject({ tuition: 0, siblingDiscount: 0, totalPayable: 0, paymentStatus: 'No Fee' })
  })

  it('uses the configured No Fee status list', () => {
    const settings = { ...DEFAULT_SETTINGS, noFeeStatuses: [] }
    expect(calculateStudentBill({ class: 'One', exemptionStatus: 'No Fee (Orphan)' }, { month: 'May', settings }).noFee).toBe(false)
  })

  it('allocates the next registration number from the configured admission year serial format', () => {
    expect(nextRegistrationNumber([{ regNo: '26001' }, { regNo: '26009' }, { regNo: '25099' }], 2026))
      .toBe('26010')
  })

  it('keeps legacy class names in the preschool position without changing the configured class order', () => {
    expect(mergeClassOrder(DEFAULT_CLASS_ORDER, ['PGL']).slice(0, 6))
      .toEqual(['Nursery', 'KG', 'PGJ', 'PGS', 'PGL', 'One'])
    expect(mergeClassOrder(DEFAULT_CLASS_ORDER, ['PGL']).at(-1)).toBe('Ten')
  })

  it('calculates Paid, Partial, and Unpaid balances', () => {
    expect(getPaymentStatus(100, 100).paymentStatus).toBe('Paid')
    expect(getPaymentStatus(100, 30)).toMatchObject({ paymentStatus: 'Partial', remaining: 70 })
    expect(getPaymentStatus(100, 0).paymentStatus).toBe('Unpaid')
  })

  it('ranks ties as 1, 2, 2, 3 (dense ranking without skipped positions) and computes grade and average', () => {
    const results = [
      { id: 'a', marks: [{ written: 90, oral: 10, maxWritten: 100, maxOral: 50 }] },
      { id: 'b', marks: [{ written: 80, oral: 10, maxWritten: 100, maxOral: 50 }] },
      { id: 'c', marks: [{ written: 80, oral: 10, maxWritten: 100, maxOral: 50 }] },
      { id: 'd', marks: [{ written: 70, oral: 10, maxWritten: 100, maxOral: 50 }] },
    ]
    expect(calculateClassResults(results).map((result) => result.position)).toEqual([1, 2, 2, 3])
    expect(calculateGrade(92)).toBe('A+')
    expect(calculateClassResults(results)[0].classAverage).toBe(60)
  })

  it('uses each configured subject maximum when calculating totals and percentages', () => {
    const result = calculateClassResults([{
      id: 'student-1',
      marks: [
        { written: 18, oral: 8, maxWritten: 20, maxOral: 10 },
        { written: 45, oral: 0, maxWritten: 50, maxOral: 0 },
      ],
    }])[0]

    expect(result).toMatchObject({ total: 71, maximum: 80, percentage: 88.75, position: 1 })
    expect(result.grade).toBe('A+')
  })

  it('counts an absent subject as zero or excludes it according to result settings', () => {
    const result = [{
      id: 'absent-student',
      marks: [
        { written: 40, oral: 10, maxWritten: 50, maxOral: 10 },
        { written: 0, oral: 0, maxWritten: 50, maxOral: 10, absent: true },
      ],
    }]
    const zeroRule = calculateClassResults(result, DEFAULT_SETTINGS.grades, 'zero')[0]
    const excludedRule = calculateClassResults(result, DEFAULT_SETTINGS.grades, 'excluded')[0]
    expect(zeroRule).toMatchObject({ total: 50, maximum: 120 })
    expect(zeroRule.percentage).toBeCloseTo(41.67, 2)
    expect(excludedRule).toMatchObject({ total: 50, maximum: 60 })
    expect(excludedRule.percentage).toBeCloseTo(83.33, 2)
  })

  it('carries negative credit arrears forward across months without clamping to zero', () => {
    const creditStudent = { class: 'One' }
    const creditSettings = { ...DEFAULT_SETTINGS, paperFundMonths: [] }
    // -5000 advance credit + 1500 tuition = -3500 totalPayable & remaining
    const b1 = calculateStudentBill(creditStudent, { month: 'November 2026', previousRemaining: -5000, feeRates: { One: 1500 }, settings: creditSettings })
    expect(b1.arrears).toBe(-5000)
    expect(b1.totalPayable).toBe(-3500)
    expect(b1.remaining).toBe(-3500)
    expect(b1.paymentStatus).toBe('Paid')

    // -100 credit + 1200 tuition = 1100 due
    const b2 = calculateStudentBill({ class: 'KG' }, { month: 'November 2026', previousRemaining: -100, feeRates: { KG: 1200 }, settings: creditSettings })
    expect(b2.arrears).toBe(-100)
    expect(b2.totalPayable).toBe(1100)
    expect(b2.remaining).toBe(1100)
    expect(b2.paymentStatus).toBe('Unpaid')

    // Exact credit -1500 + 1500 tuition = 0 Paid
    const b3 = calculateStudentBill(creditStudent, { month: 'November 2026', previousRemaining: -1500, feeRates: { One: 1500 }, settings: creditSettings })
    expect(b3.arrears).toBe(-1500)
    expect(b3.totalPayable).toBe(0)
    expect(b3.remaining).toBe(0)
    expect(b3.paymentStatus).toBe('Paid')
  })

  it('derives received, remaining and status from payments array as single source of truth', () => {
    const student = { id: 'S101', regNo: '26001', className: 'One', classFee: 1500 }
    const payments = [
      { id: 'p1', studentId: 'S101', month: 'October 2026', amount: 600 },
      { id: 'p2', studentId: 'S101', month: 'October 2026', amount: 400 },
      { id: 'p3', studentId: 'S101', month: 'November 2026', amount: 1500 },
    ]

    expect(calculateReceivedFromPayments(payments, 'S101', 'October 2026')).toBe(1000)
    expect(calculateReceivedFromPayments(payments, 'S101', 'November 2026')).toBe(1500)
    expect(calculateReceivedFromPayments(payments, 'S101', 'December 2026')).toBe(0)

    const octBill = calculateStudentBill(student, { month: 'October 2026', payments })
    expect(octBill.totalPayable).toBe(2000) // 1500 tuition + 500 paper fund in October
    expect(octBill.received).toBe(1000)
    expect(octBill.remaining).toBe(1000)
    expect(octBill.paymentStatus).toBe('Partial')

    const novBill = calculateStudentBill(student, { month: 'November 2026', payments })
    expect(novBill.received).toBe(1500)
    expect(novBill.remaining).toBe(0)
    expect(novBill.paymentStatus).toBe('Paid')

    const decBill = calculateStudentBill(student, { month: 'December 2026', payments })
    expect(decBill.received).toBe(0)
    expect(decBill.remaining).toBe(1500)
    expect(decBill.paymentStatus).toBe('Unpaid')
  })

  it('correctly calculates arrears carry-forward to the next month based on payments', () => {
    const student = { id: 'S201', regNo: '26002', className: 'One', classFee: 1500 }
    
    // Scenario 1: Billed 1500 in October, paid 1000 -> November arrears must be 500
    const octBilled = 1500
    const octPaidPartial = 1000
    const novArrears1 = Math.max(0, octBilled - octPaidPartial)
    const novBill1 = calculateStudentBill(student, { month: 'November 2026', previousRemaining: novArrears1 })
    expect(novBill1.arrears).toBe(500)
    expect(novBill1.totalPayable).toBe(2000) // 1500 tuition + 500 arrears

    // Scenario 2: Billed 1500 in October, paid 1500 -> November arrears must be 0
    const octPaidFull = 1500
    const novArrears2 = Math.max(0, octBilled - octPaidFull)
    const novBill2 = calculateStudentBill(student, { month: 'November 2026', previousRemaining: novArrears2 })
    expect(novBill2.arrears).toBe(0)
    expect(novBill2.totalPayable).toBe(1500)
  })

  it('handles computeBillPaymentFields edge cases for No Fee and Partial status', () => {
    expect(computeBillPaymentFields(1500, 0, false)).toEqual({ received: 0, remaining: 1500, paymentStatus: 'Unpaid' })
    expect(computeBillPaymentFields(1500, 500, false)).toEqual({ received: 500, remaining: 1000, paymentStatus: 'Partial' })
    expect(computeBillPaymentFields(1500, 1500, false)).toEqual({ received: 1500, remaining: 0, paymentStatus: 'Paid' })
    expect(computeBillPaymentFields(0, 0, true)).toEqual({ received: 0, remaining: 0, paymentStatus: 'No Fee' })
  })

  it('matches short and full session spans (2026-27 <-> 2026-2027) while rejecting different sessions', () => {
    expect(sessionsMatch('2026-27', '2026-2027')).toBe(true)
    expect(sessionsMatch('2026-2027', '2026-27')).toBe(true)
    expect(sessionsMatch('2026-2027', '2026-2027')).toBe(true)
    expect(sessionsMatch('2025-26', '2026-2027')).toBe(false)
    expect(sessionsMatch('2027-2028', '2026-27')).toBe(false)
  })
})
