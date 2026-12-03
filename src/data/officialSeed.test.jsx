// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  LocalAdapter,
  OFFICIAL_SEED_VERSION,
  getStorageKey,
  migrateAndValidateState,
} from './adapter.js'
import {
  calculateFamilyBills,
  getStudentArrearsBreakdown,
  resolveStudentMonthAccount,
} from '../lib/fees.js'
import { FeeRegister } from '../App.jsx'

const loadOfficialJson = () =>
  JSON.parse(readFileSync(resolve(process.cwd(), 'public/AMS_Official_NovDec_2026.json'), 'utf-8'))

describe('Official Nov–Dec 2026 Fee Dataset & Arrears Integration', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('contains exactly 268 students, 0 marks, 536 Nov+Dec bills, and exact NOV/DEC arrears totals', () => {
    const raw = loadOfficialJson()
    const state = migrateAndValidateState(raw)

    expect(state.students).toHaveLength(268)
    expect(state.marks).toHaveLength(0)
    expect(state.payments).toHaveLength(0)

    const novBills = state.bills.filter((b) => b.month === 'November 2026')
    const decBills = state.bills.filter((b) => b.month === 'December 2026')
    expect(novBills).toHaveLength(268)
    expect(decBills).toHaveLength(268)

    const sumNovArrears = novBills.reduce((s, b) => s + Number(b.arrears || 0), 0)
    const sumNovTotal = novBills.reduce((s, b) => s + Number(b.totalPayable || 0), 0)
    const sumDecArrears = decBills.reduce((s, b) => s + Number(b.arrears || 0), 0)

    // Positive arrears = 479,350 (minus Rs. 11,600 opening advance credits across 5 students = Rs. 467,750 net PDF NOV Arrears)
    expect(sumNovArrears).toBe(479350)
    // Positive NOV Total Payable = 833,950 (minus Rs. 6,500 remaining advance credits on 24014 & 22072 = Rs. 827,450 net PDF NOV Total / DEC Arrears)
    expect(sumNovTotal).toBe(833950)
    expect(sumDecArrears).toBe(833950)
  })

  it('preserves discountLocked across 3+ child families and tuitionWaived on 0-fee-with-arrears students', () => {
    const state = migrateAndValidateState(loadOfficialJson())

    // Family F0021 has 6 children paying full tuition without automatic 3rd-child 50% discount
    const f0021 = state.students.filter((s) => s.familyId === 'F0021')
    expect(f0021.length).toBeGreaterThanOrEqual(6)
    const calculatedDec = calculateFamilyBills(state.students, {
      month: 'December 2026',
      feeRates: state.settings.feeRates,
      settings: state.settings,
    })
    for (const child of f0021) {
      const calc = calculatedDec.get(child.id)
      expect(calc.siblingDiscount).toBe(0)
      expect(calc.tuition).toBe(state.settings.feeRates[child.className])
    }

    // 24018 Abdullah Sajid (Two) keeps locked 20% discount (Rs. 1,200 on Rs. 1,500)
    const abdullah = calculatedDec.get('24018')
    expect(abdullah.discountRate).toBe(20)
    expect(abdullah.siblingDiscount).toBe(300)
    expect(abdullah.totalPayable).toBe(1200)

    // 3 students with NOV Fee=0 and Arrears=500 stay payable for their Rs. 500 arrears in December 2026
    for (const regNo of ['22004', '25082', '22184']) {
      const student = state.students.find((s) => s.regNo === regNo)
      expect(student.tuitionWaived).toBe(true)
      const acc = resolveStudentMonthAccount({
        student,
        bills: state.bills,
        payments: state.payments,
        settings: state.settings,
        month: 'December 2026',
        advanceCredits: state.advanceCredits,
      })
      expect(acc.noFee).toBe(false)
      expect(acc.charges).toBe(0)
      expect(acc.arrears).toBe(500)
      expect(acc.totalPayable).toBe(500)
    }

    // Advance credits: 24014 (-5000 opening -> -3500 Dec -> 0 payable in Dec) & 25109 (-100 opening -> 1100 Dec arrears)
    const s24014 = state.students.find((s) => s.regNo === '24014')
    const acc24014Dec = resolveStudentMonthAccount({
      student: s24014,
      bills: state.bills,
      payments: state.payments,
      settings: state.settings,
      month: 'December 2026',
      advanceCredits: state.advanceCredits,
    })
    expect(acc24014Dec.advanceCreditApplied).toBe(1500)
    expect(acc24014Dec.totalPayable).toBe(0)

    const s25109 = state.students.find((s) => s.regNo === '25109')
    const arr25109 = getStudentArrearsBreakdown(s25109, 'December 2026', {
      bills: state.bills,
      payments: state.payments,
      settings: state.settings,
      advanceCredits: state.advanceCredits,
    })
    expect(arr25109.totalArrears).toBe(1100)
    expect(arr25109.breakdown).toHaveLength(1)
    expect(arr25109.breakdown[0].month).toBe('November 2026')
    expect(arr25109.breakdown[0].unpaid).toBe(1100)
  })

  it('auto-upgrades stale dummy data in LocalAdapter.initialize() and wipes wrong marks cleanly', async () => {
    const official = loadOfficialJson()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => official,
    }))

    // Simulate returning browser still holding old 30 dummy students + wrong marks
    localStorage.setItem(getStorageKey(), JSON.stringify({
      _schemaVersion: 4,
      students: [
        { id: '22001', regNo: '22001', name: 'Ali Aslam', className: 'Ten', status: 'Active' },
        { id: '22002', regNo: '22002', name: 'Ayesha Naveed', className: 'Ten', status: 'Active' },
      ],
      bills: [],
      marks: [{ id: 'm1', studentId: '22001', term: 'Final', subject: 'English', written: 12 }],
      payments: [],
      settings: {},
    }))

    const adapter = new LocalAdapter()
    const state = await adapter.initialize()
    expect(state._officialSeedVersion).toBe(OFFICIAL_SEED_VERSION)
    expect(state.students).toHaveLength(268)
    expect(state.marks).toHaveLength(0)

    // Verify clearAllMarks deletes all marks when any exist and restricts non-Owners
    state.marks.push({ id: 'bad-1', studentId: '26045', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'English', written: 5 })
    await adapter.restoreBackup(state, 'Owner', 'Owner')
    await expect(adapter.clearAllMarks('Admin User', 'Admin')).rejects.toThrow('Only the Owner')
    const afterClear = await adapter.clearAllMarks('Owner', 'Owner')
    expect(afterClear.marks).toHaveLength(0)
  })

  it('renders December 2026 month-by-month arrears breakdown in FeeRegister Arrears Register tab', () => {
    const state = migrateAndValidateState(loadOfficialJson())
    const decBillsMap = new Map(
      state.bills.filter((b) => b.month === 'December 2026').map((b) => [String(b.studentId), b])
    )
    render(
      <FeeRegister
        students={state.students}
        allStudents={state.students}
        state={state}
        month="December 2026"
        setMonth={vi.fn()}
        classFilter="All Classes"
        classes={['All Classes', ...state.settings.classOrder]}
        setClassFilter={vi.fn()}
        bills={decBillsMap}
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

    fireEvent.click(screen.getByRole('button', { name: /Arrears Register/i }))
    expect(screen.getByText('Momin Ali')).toBeDefined()
    expect(screen.getByText('Total Pending Arrears')).toBeDefined()
    expect(screen.getByText('Rs. 833,950')).toBeDefined()
    expect(screen.getByText('256')).toBeDefined()
  })
})
