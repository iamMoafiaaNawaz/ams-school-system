import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { calculateDueDate, validateGradeBands, DEFAULT_SETTINGS, DEFAULT_FEE_RATES } from './fees.js'
import { LocalAdapter } from '../data/adapter.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

describe('Part 8.2 & 8.3: Limits, Ranges, and Grade Bands Validation', () => {
  let adapter

  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
    adapter = new LocalAdapter('ams-test-ranges')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('calculateDueDate clamping & validation', () => {
    it('defaults to 18 when invalid or empty day given', () => {
      const due = calculateDueDate(null, '2026-11')
      expect(due).toBe('18 Nov 2026')

      const dueEmpty = calculateDueDate('', '2026-11')
      expect(dueEmpty).toBe('18 Nov 2026')
    })

    it('formats normal due dates accurately', () => {
      const due = calculateDueDate(10, '2026-11')
      expect(due).toBe('10 Nov 2026')
    })

    it('clamps 30 February to 28 February in a non-leap year (2026)', () => {
      const due = calculateDueDate(30, '2026-02')
      expect(due).toBe('28 Feb 2026')
    })

    it('clamps 31 February to 29 February in a leap year (2024)', () => {
      const due = calculateDueDate(31, '2024-02')
      expect(due).toBe('29 Feb 2024')
    })

    it('clamps 31 April to 30 April', () => {
      const due = calculateDueDate(31, '2026-04')
      expect(due).toBe('30 Apr 2026')
    })

    it('clamps inputs below 1 to 1 and above 31 to month end', () => {
      const dueLow = calculateDueDate(0, '2026-05')
      expect(dueLow).toBe('1 May 2026')

      const dueHigh = calculateDueDate(99, '2026-06')
      expect(dueHigh).toBe('30 Jun 2026')
    })
  })

  describe('validateGradeBands', () => {
    it('accepts standard default grade bands (A+ 80, A 70, B 60, C 50, D 40, F 0)', () => {
      const res = validateGradeBands(DEFAULT_SETTINGS.grades)
      expect(res.valid).toBe(true)
      expect(res.error).toBeUndefined()
    })

    it('rejects grade bands if fewer than 2 bands exist', () => {
      const res = validateGradeBands([{ grade: 'Pass', minimum: 0 }])
      expect(res.valid).toBe(false)
      expect(res.error).toMatch(/at least two/i)
    })

    it('rejects grade bands if lowest grade minimum is not 0', () => {
      const res = validateGradeBands([
        { grade: 'A', minimum: 80 },
        { grade: 'B', minimum: 50 },
        { grade: 'F', minimum: 10 },
      ])
      expect(res.valid).toBe(false)
      expect(res.error).toMatch(/lowest grade .* must start at 0%/i)
    })

    it('rejects grade bands if minimums do not strictly decrease', () => {
      const res = validateGradeBands([
        { grade: 'A', minimum: 80 },
        { grade: 'B', minimum: 85 }, // higher than A!
        { grade: 'F', minimum: 0 },
      ])
      expect(res.valid).toBe(false)
      expect(res.error).toMatch(/must strictly decrease/i)

      const equalRes = validateGradeBands([
        { grade: 'A', minimum: 80 },
        { grade: 'B', minimum: 80 }, // equal!
        { grade: 'F', minimum: 0 },
      ])
      expect(equalRes.valid).toBe(false)
      expect(equalRes.error).toMatch(/must strictly decrease/i)
    })

    it('rejects duplicate or empty grade names', () => {
      const emptyRes = validateGradeBands([
        { grade: '', minimum: 50 },
        { grade: 'F', minimum: 0 },
      ])
      expect(emptyRes.valid).toBe(false)
      expect(emptyRes.error).toMatch(/must have a name/i)

      const dupRes = validateGradeBands([
        { grade: 'A', minimum: 80 },
        { grade: 'a', minimum: 50 },
        { grade: 'F', minimum: 0 },
      ])
      expect(dupRes.valid).toBe(false)
      expect(dupRes.error).toMatch(/duplicate grade name/i)
    })
  })

  describe('Data Layer (adapter.js) Limits Enforcement', () => {
    it('rejects student creation or update if name exceeds 100 characters', async () => {
      await adapter.initialize()
      const longName = 'A'.repeat(101)
      await expect(
        adapter.saveStudent({
          name: longName,
          fatherName: 'Test Father',
          className: 'Nursery',
          regNo: 'A26001',
          sex: 'Male',
        }, 'Admin')
      ).rejects.toThrow(/Student name cannot exceed 100 characters/)
    })

    it('rejects student creation or update if fatherName exceeds 100 characters', async () => {
      await adapter.initialize()
      const longFather = 'B'.repeat(101)
      await expect(
        adapter.saveStudent({
          name: 'Valid Student',
          fatherName: longFather,
          className: 'Nursery',
          regNo: 'A26001',
          sex: 'Male',
        }, 'Admin')
      ).rejects.toThrow(/Father name cannot exceed 100 characters/)
    })

    it('rejects student creation or update if regNo exceeds 20 characters', async () => {
      await adapter.initialize()
      const longReg = 'REG-'.padEnd(25, '9')
      await expect(
        adapter.saveStudent({
          name: 'Valid Student',
          fatherName: 'Valid Father',
          regNo: longReg,
          className: 'Nursery',
          sex: 'Male',
        }, 'Admin')
      ).rejects.toThrow(/Registration number cannot exceed 20 characters/)
    })

    it('rejects discount percentages outside 0 to 100', async () => {
      await adapter.initialize()
      await expect(
        adapter.saveStudent({
          name: 'Valid Student',
          fatherName: 'Valid Father',
          regNo: 'A26001',
          sex: 'Male',
          discount: 150,
          className: 'Nursery',
        }, 'Admin')
      ).rejects.toThrow(/Discount percentage must be between 0 and 100/)

      await expect(
        adapter.saveStudent({
          name: 'Valid Student',
          fatherName: 'Valid Father',
          regNo: 'A26001',
          sex: 'Male',
          discount: -5,
          className: 'Nursery',
        }, 'Admin')
      ).rejects.toThrow(/Discount percentage must be between 0 and 100/)
    })

    it('rejects fee amounts exceeding 1,000,000 in payment recording', async () => {
      await adapter.initialize()
      await adapter.saveStudent({
        id: '1',
        name: 'Fee Student',
        fatherName: 'Father',
        className: 'Nursery',
        regNo: 'A26001',
        sex: 'Male',
      }, 'Admin')

      await expect(
        adapter.recordStudentPayment({
          studentId: '1',
          month: 'Nov 2026',
          amount: 1000001,
          date: '10/11/2026',
        }, 'Admin')
      ).rejects.toThrow(/Payment amount cannot exceed Rs\. 1,000,000/)

      await expect(
        adapter.receiveFamilyPayment({
          familyId: 'F0001',
          month: 'Nov 2026',
          amount: 1000005,
          date: '10/11/2026',
        }, 'Admin')
      ).rejects.toThrow(/Payment amount cannot exceed Rs\. 1,000,000/)
    })

    it('rejects settings updates with invalid due date day (< 1 or > 31 or decimal)', async () => {
      await adapter.initialize()
      await expect(
        adapter.updateSettings({ dueDateDay: 0 }, 'Owner')
      ).rejects.toThrow(/Fee due date day must be an integer between 1 and 31/)

      await expect(
        adapter.updateSettings({ dueDateDay: 32 }, 'Owner')
      ).rejects.toThrow(/Fee due date day must be an integer between 1 and 31/)

      await expect(
        adapter.updateSettings({ dueDateDay: 18.5 }, 'Owner')
      ).rejects.toThrow(/Fee due date day must be an integer between 1 and 31/)
    })

    it('rejects settings updates with invalid slipsPerPage or resultCardsPerPage', async () => {
      await adapter.initialize()
      await expect(
        adapter.updateSettings({ slipsPerPage: 5 }, 'Owner')
      ).rejects.toThrow(/Fee slips per page must be 2, 3, 4, or 6/)

      await expect(
        adapter.updateSettings({ resultCardsPerPage: 3 }, 'Owner')
      ).rejects.toThrow(/Result cards per page must be 1 or 2/)
    })

    it('rejects settings updates with pass percentages outside 0 to 100', async () => {
      await adapter.initialize()
      await expect(
        adapter.updateSettings({ passPercentage: 110 }, 'Owner')
      ).rejects.toThrow(/pass percentage must be between 0 and 100/i)

      await expect(
        adapter.updateSettings({ subjectPassPercentage: -1 }, 'Owner')
      ).rejects.toThrow(/pass percentage must be between 0 and 100/i)
    })

    it('rejects settings fee rates exceeding 1,000,000', async () => {
      await adapter.initialize()
      await expect(
        adapter.updateSettings({
          feeRates: { Nursery: 1500000 },
        }, 'Owner')
      ).rejects.toThrow(/feeRates for class Nursery must be between 0 and 1,000,000/)
    })

    it('rejects settings text exceeding length constraints', async () => {
      await adapter.initialize()
      await expect(
        adapter.updateSettings({
          schoolName: 'X'.repeat(125),
        }, 'Owner')
      ).rejects.toThrow(/School name cannot exceed 120 characters/)

      await expect(
        adapter.updateSettings({
          schoolAddress: 'A'.repeat(205),
        }, 'Owner')
      ).rejects.toThrow(/School address cannot exceed 200 characters/)

      await expect(
        adapter.updateSettings({
          urduSlipNote: 'U'.repeat(305),
        }, 'Owner')
      ).rejects.toThrow(/Urdu slip note cannot exceed 300 characters/)
    })
  })
})
