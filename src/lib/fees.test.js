import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { assignMissingFamilyIds, parseWorkbook } from '../data/adapter.js'
import { calculateClassResults, calculateFamilyBills, calculateGrade, calculateStudentBill, DEFAULT_CLASS_ORDER, DEFAULT_FEE_RATES, DEFAULT_SETTINGS, getPaymentStatus, mergeClassOrder, nextRegistrationNumber } from './fees.js'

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

  it('ranks ties as 1, 2, 2, 4 and computes grade and average', () => {
    const results = [
      { id: 'a', marks: [{ written: 90, oral: 10, maxWritten: 100, maxOral: 50 }] },
      { id: 'b', marks: [{ written: 80, oral: 10, maxWritten: 100, maxOral: 50 }] },
      { id: 'c', marks: [{ written: 80, oral: 10, maxWritten: 100, maxOral: 50 }] },
      { id: 'd', marks: [{ written: 70, oral: 10, maxWritten: 100, maxOral: 50 }] },
    ]
    expect(calculateClassResults(results).map((result) => result.position)).toEqual([1, 2, 2, 4])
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

  it('loads all students, fee bills, exemption statuses, and results from the supplied workbook', () => {
    const workbook = readFileSync(new URL('../../public/AMS_Dummy_Data.xlsx', import.meta.url))
    const data = parseWorkbook(workbook)
    expect(data.errors).toEqual([])
    expect(data.students).toHaveLength(30)
    expect(data.bills).toHaveLength(30)
    expect(data.marks).toHaveLength(180)
    expect(data.bills.reduce((total, bill) => total + bill.received, 0)).toBe(7100)
    expect(data.bills.filter((bill) => bill.received > 0).map((bill) => bill.received)).toEqual([2600, 2500, 2000])
    expect(data.payments.reduce((total, payment) => total + payment.amount, 0)).toBe(7100)
    expect(data.students.filter((student) => student.exemptionStatus)).toHaveLength(2)
    expect(data.bills.filter((bill) => bill.siblingDiscountApplied)).toHaveLength(2)
    expect(data.bills.filter((bill) => bill.noFee).every((bill) => bill.totalPayable === 0)).toBe(true)
    const fixed = assignMissingFamilyIds(data)
    expect(fixed.errors).toEqual([])
    expect(fixed.students.every((student) => student.familyId)).toBe(true)
  })
})
