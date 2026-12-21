// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LocalAdapter,
  SheetsAdapter,
} from './adapter.js'
import { getLocalAuth, initializeFirstRunPasswords } from '../lib/auth.js'
import { nextRegistrationNumber } from '../lib/fees.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  }
}

describe('student persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  })

  afterEach(() => vi.unstubAllGlobals())

  it('adds a student with a generated family ID and preserves it after reload', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const added = await adapter.saveStudent({
      name: 'Amina Khan',
      regNo: '26001',
      fatherName: 'Imran Khan',
      className: 'Nursery',
      sex: 'Female',
    }, 'Admin', 'create')

    expect(added).toMatchObject({ id: '26001', familyId: 'F0001' })
    const reloaded = new LocalAdapter()
    await reloaded.initialize()
    expect((await reloaded.getState()).students).toContainEqual(expect.objectContaining({
      id: '26001',
      name: 'Amina Khan',
      familyId: 'F0001',
    }))
  })

  it('edits an existing student without creating a duplicate and rejects duplicate admissions', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const student = {
      name: 'Amina Khan',
      regNo: '26001',
      fatherName: 'Imran Khan',
      className: 'Nursery',
      sex: 'Female',
    }
    await adapter.saveStudent(student, 'Admin', 'create')

    await expect(adapter.saveStudent({ ...student, name: 'Amina I. Khan' }, 'Admin', 'update'))
      .resolves.toMatchObject({ name: 'Amina I. Khan', familyId: 'F0001' })
    await expect(adapter.saveStudent({ ...student, name: 'Another student' }, 'Admin', 'create'))
      .rejects.toThrow('Reg. No. is already in use')
    await expect(adapter.saveStudent({ ...student, regNo: '26002', name: 'Sara Khan' }, 'Admin', 'create'))
      .resolves.toMatchObject({ familyId: 'F0001' })
    await expect(adapter.saveStudent({ ...student, regNo: '26003', fatherName: 'Farah Ali' }, 'Admin', 'create'))
      .resolves.toMatchObject({ familyId: 'F0002' })

    const state = await adapter.getState()
    expect(state.students).toHaveLength(3)
    expect(state.students[0].name).toBe('Amina I. Khan')
  })

  it('generates class-filtered bills using all family siblings and carries arrears forward idempotently', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent({ name: 'Older sibling', regNo: '1', fatherName: 'Same parent', className: 'Nursery', sex: 'Male', admissionDate: '2023-01-01' }, 'Admin', 'create')
    await adapter.saveStudent({ name: 'Second sibling', regNo: '2', fatherName: 'Same parent', className: 'KG', sex: 'Female', admissionDate: '2024-01-01' }, 'Admin', 'create')
    await adapter.saveStudent({ name: 'Third sibling', regNo: '3', fatherName: 'Same parent', className: 'One', sex: 'Male', admissionDate: '2025-01-01' }, 'Admin', 'create')
    await adapter.save('bills', { id: '3-September-2026', studentId: '3', month: 'September 2026', totalPayable: 1000, received: 700, remaining: 300 })

    await expect(adapter.generateBills({ month: 'October 2026', className: 'One' }))
      .resolves.toMatchObject({ generated: 1 })
    const bill = (await adapter.getState()).bills.find((item) => item.month === 'October 2026')
    expect(bill).toMatchObject({ tuition: 1500, siblingDiscount: 750, paperFund: 500, arrears: 300, totalPayable: 1550 })
    expect(bill.receiptNo).toBe(1)
    await expect(adapter.generateBills({ month: 'October 2026', className: 'One' }))
      .resolves.toMatchObject({ generated: 0 })
    await expect(adapter.generateBills({ month: 'October 2026', className: 'Nursery' }))
      .resolves.toMatchObject({ generated: 1 })
    const receipts = (await adapter.getState()).bills
      .filter((entry) => entry.month === 'October 2026')
      .map((entry) => entry.receiptNo)
    expect(new Set(receipts).size).toBe(receipts.length)
  })

  it('persists a date-only change to the most recent payment', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const bill = await adapter.save('bills', {
      id: '26001-October-2026',
      studentId: '26001',
      month: 'October 2026',
      totalPayable: 1000,
      received: 0,
    })
    await adapter.setReceived(bill, 300, '2026-10-01')
    const savedBill = (await adapter.getState()).bills[0]

    await adapter.setReceived(savedBill, 300, '2026-10-02')

    const state = await adapter.getState()
    expect(state.bills[0].paymentDate).toBe('2026-10-02')
    expect(state.payments[0].date).toBe('2026-10-02')
  })

  it('records Left School status and reason while restricting permanent deletion to the Owner', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const student = await adapter.saveStudent({
      name: 'Amina Khan',
      regNo: '26001',
      fatherName: 'Imran Khan',
      className: 'Nursery',
      sex: 'Female',
    }, 'Admin', 'create')

    await adapter.setStudentStatus(student.id, 'Left School', 'Family moved', 'Admin', 'Admin')
    await expect(adapter.removeStudent(student.id, 'Admin', 'Admin'))
      .rejects.toThrow('Only the Owner')
    const state = await adapter.getState()
    expect(state.students[0]).toMatchObject({ status: 'Left School', leavingReason: 'Family moved' })
    expect(state.history.at(-1).action).toBe('Updated')

    await adapter.removeStudent(student.id, 'School Owner', 'Owner')
    const deletedState = await adapter.getState()
    expect(deletedState.students).toHaveLength(0)
    expect(deletedState.history.at(-1)).toMatchObject({ user: 'School Owner', action: 'Deleted' })
  })

  it('persists reordered subject names and maxima for each class after reload', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const state = await adapter.getState()
    const subjectsByClass = structuredClone(state.settings.subjectsByClass)
    subjectsByClass.Nursery = [
      { subject: 'Reading', maxWritten: 25, maxOral: 15, order: 1 },
      { subject: 'Mathematics', maxWritten: 40, maxOral: 10, order: 2 },
    ]

    await adapter.updateSettings({ subjectsByClass }, 'Admin')

    const reloaded = new LocalAdapter()
    await reloaded.initialize()
    expect((await reloaded.getState()).settings.subjectsByClass.Nursery).toEqual(subjectsByClass.Nursery)
  })

  it('assigns and persists sequential receipt numbers when bills are generated', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    for (const [regNo, name] of [['26001', 'Amina'], ['26002', 'Sara']]) {
      await adapter.saveStudent({
        name,
        regNo,
        fatherName: 'Imran Khan',
        className: 'Nursery',
        sex: 'Female',
      }, 'Admin', 'create')
    }

    await expect(adapter.generateBills({ month: 'October 2026' }))
      .resolves.toMatchObject({ generated: 2 })
    const saved = await adapter.getState()
    expect(saved.bills.map((bill) => bill.receiptNo)).toEqual([1, 2])
    expect(saved.settings.receiptCounter).toBe(3)

    const reloaded = new LocalAdapter()
    await reloaded.initialize()
    await expect(reloaded.generateBills({ month: 'October 2026' }))
      .resolves.toMatchObject({ generated: 0 })
    expect((await reloaded.getState()).bills.map((bill) => bill.receiptNo)).toEqual([1, 2])
  })

  it('applies a class rate change only to bills generated from its effective month onward', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    adapter.memory.students = [{
      id: '8001', regNo: '8001', name: 'Class Eight student', className: 'Eight',
      familyId: 'F8001', fatherName: 'Parent', admissionDate: '2024-01-01', status: 'Active',
    }]
    adapter.memory.bills = []
    await adapter.generateBills({ month: 'January 2027' })
    const rates = { ...adapter.memory.settings.feeRates, Eight: 2100 }
    await adapter.updateSettings({ feeRates: rates, effectiveFromMonth: '2027-02' }, 'Owner')

    await adapter.generateBills({ month: 'January 2027' })
    await adapter.generateBills({ month: 'February 2027' })
    const bills = (await adapter.getState()).bills
    expect(bills.find((bill) => bill.month === 'January 2027').tuition).toBe(1800)
    expect(bills.find((bill) => bill.month === 'February 2027').tuition).toBe(2100)
  })

  it('restores a complete owner backup and records the restoration in history', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const backup = {
      students: [{ id: 'b1', regNo: 'b1', name: 'Backup student' }],
      bills: [{ id: 'b1-June-2027', studentId: 'b1', month: 'June 2027' }],
      marks: [], payments: [], history: [], settings: { schoolName: 'Backup School' },
    }
    await expect(adapter.restoreBackup(backup, 'School Owner', 'Admin')).rejects.toThrow('Only the Owner')
    await adapter.restoreBackup(backup, 'School Owner', 'Owner')
    const restored = await adapter.getState()
    expect(restored).toMatchObject({ students: backup.students, bills: backup.bills })
    expect(restored.settings.schoolName).toBe('Backup School')
    expect(restored.history.at(-1).action).toBe('Restored backup')
  })

  it('persists settings and records both old and new values in history', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.updateSettings({ schoolName: 'AMS Model School - North' }, 'Owner')
    const saved = await adapter.getState()
    expect(saved.settings.schoolName).toBe('AMS Model School - North')
    expect(saved.history.at(-1)).toMatchObject({
      action: 'Updated settings',
      oldValue: expect.objectContaining({ schoolName: 'AMS Model School' }),
      newValue: expect.objectContaining({ schoolName: 'AMS Model School - North' }),
    })
  })

  it('changing Class 8 tuition changes only future bills and applies paper fund only in ticked months', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent({
      name: 'Ali Raza', regNo: '26081', fatherName: 'Tariq Raza',
      className: 'Eight', sex: 'Male',
    }, 'Owner', 'create')

    const initialSettings = (await adapter.getState()).settings
    await adapter.updateSettings({
      feeRates: { ...initialSettings.feeRates, Eight: 1800 },
      paperFundRates: { ...initialSettings.paperFundRates, Eight: 700 },
      paperFundMonths: ['October'],
      effectiveFromMonth: '2026-10',
    }, 'Owner')

    await adapter.generateBills({ month: 'October 2026', className: 'Eight' })
    const octSavedBill = (await adapter.getState()).bills.find((b) => b.studentId === '26081' && b.month === 'October 2026')
    expect(octSavedBill.tuition).toBe(1800)
    expect(octSavedBill.paperFund).toBe(700)

    // Now update Eight tuition to 2200 effective from December 2026
    const currentSettings = (await adapter.getState()).settings
    await adapter.updateSettings({
      feeRates: { ...currentSettings.feeRates, Eight: 2200 },
      effectiveFromMonth: '2026-12',
    }, 'Owner')

    // Generate bills for November 2026 (before effective month) -> tuition should still be 1800, paperFund 0
    await adapter.generateBills({ month: 'November 2026', className: 'Eight' })
    const novSavedBill = (await adapter.getState()).bills.find((b) => b.studentId === '26081' && b.month === 'November 2026')
    expect(novSavedBill.tuition).toBe(1800)
    expect(novSavedBill.paperFund).toBe(0)

    // Generate bills for December 2026 (at/after effective month) -> tuition should be 2200, paperFund 0
    await adapter.generateBills({ month: 'December 2026', className: 'Eight' })
    const decSavedBill = (await adapter.getState()).bills.find((b) => b.studentId === '26081' && b.month === 'December 2026')
    expect(decSavedBill.tuition).toBe(2200)
    expect(decSavedBill.paperFund).toBe(0)
  })

  it('uses the configured Family ID format for new families', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.updateSettings({ familyIdFormat: 'AMS-###' }, 'Owner')
    const student = await adapter.saveStudent({
      name: 'New student', regNo: '99991', fatherName: 'New parent',
      className: 'Nursery', sex: 'Female',
    }, 'Owner', 'create')
    expect(student.familyId).toBe('AMS-001')
  })

  it('assigns the next roll number within a class when admission leaves it blank', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent({ name: 'First', regNo: '99001', fatherName: 'First parent', className: 'One', sex: 'Male' }, 'Owner', 'create')
    const second = await adapter.saveStudent({ name: 'Second', regNo: '99002', fatherName: 'Second parent', className: 'One', sex: 'Female' }, 'Owner', 'create')
    expect(second.rollNo).toBe('2')
  })

  it('saves absent marks as ABS and validates a batch before writing any marks', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const mark = (id, studentId, written, absent = false) => ({
      id, studentId, className: 'Nursery', session: '2026-27', term: 'Final',
      subject: 'English', written, oral: 0, absent,
    })

    await expect(adapter.saveMarks([
      mark('valid', 'student-1', 75),
      mark('invalid', 'student-2', 101),
    ])).rejects.toThrow('English Written marks must be between 0 and 100.')
    expect((await adapter.getState()).marks).toHaveLength(0)

    await expect(adapter.saveMarks([mark('absent', 'student-1', 0, true)]))
      .resolves.toEqual([expect.objectContaining({ written: 0, oral: 0, absent: true, maxWritten: 100, maxOral: 50 })])
    expect((await adapter.getState()).marks).toEqual([
      expect.objectContaining({ id: 'absent', absent: true, written: 0, oral: 0 }),
    ])
  })

  it('promotes a Seven student to Eight, updates tuition rate & roll number, preserves marks, and supports undo', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    const student = await adapter.saveStudent({
      name: 'Usman Ghani',
      regNo: '26077',
      fatherName: 'Ghani Khan',
      className: 'Seven',
      sex: 'Male',
      classFee: 1500,
      rollNo: '1',
    }, 'Owner', 'create')

    // Save previous results for Seven
    await adapter.saveMarks([{
      id: `${student.id}-2026-27-Final-English`,
      studentId: student.id,
      className: 'Seven',
      session: '2026-27',
      term: 'Final',
      subject: 'English',
      written: 88,
      oral: 44,
      maxWritten: 100,
      maxOral: 50,
      absent: false,
    }], 'Admin')

    expect(adapter.canUndoPromotion()).toBe(false)

    // Promote Seven to Eight
    const result = await adapter.promoteClass({
      fromClass: 'Seven',
      targetClass: 'Eight',
      heldIds: [],
      user: 'Admin',
    })
    expect(result.promotedCount).toBe(1)
    expect(result.targetClass).toBe('Eight')

    const stateAfter = await adapter.getState()
    const promotedStudent = stateAfter.students.find((s) => s.id === student.id)
    expect(promotedStudent.className).toBe('Eight')
    expect(promotedStudent.classFee).toBeUndefined() // Student record must NOT store class fee
    expect(stateAfter.settings.feeRates[promotedStudent.className]).toBe(1800) // Class 8 default fee
    expect(promotedStudent.rollNo).toBe('1')

    // Verify historical marks in Class Seven are preserved
    expect(stateAfter.marks).toContainEqual(expect.objectContaining({
      studentId: student.id,
      className: 'Seven',
      session: '2026-27',
      term: 'Final',
      subject: 'English',
      written: 88,
    }))

    // Verify undo functionality
    expect(adapter.canUndoPromotion()).toBe(true)
    await adapter.undoLastPromotion('Admin')

    const stateReverted = await adapter.getState()
    const revertedStudent = stateReverted.students.find((s) => s.id === student.id)
    expect(revertedStudent.className).toBe('Seven')
    expect(revertedStudent.classFee).toBeUndefined()
    expect(stateReverted.settings.feeRates[revertedStudent.className]).toBe(1500)
    expect(adapter.canUndoPromotion()).toBe(false)
  })

  it('aggregates student profile data including multi-term marks, invoices, payments, siblings and audit logs', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    // 1. Add older sibling
    const sib1 = await adapter.saveStudent({
      name: 'Ali Tariq',
      regNo: '26010',
      fatherName: 'Tariq Mehmood',
      className: 'Nursery',
      sex: 'Male',
      admissionDate: '2026-03-01',
    }, 'Owner', 'create')

    // 2. Add younger sibling - should match family ID
    const sib2 = await adapter.saveStudent({
      name: 'Zara Tariq',
      regNo: '26011',
      fatherName: 'Tariq Mehmood',
      className: 'KG',
      sex: 'Female',
      admissionDate: '2026-04-01',
    }, 'Owner', 'create')

    expect(sib1.familyId).toBeTruthy()
    expect(sib2.familyId).toBe(sib1.familyId)

    // 3. Save fee bill and recorded payment for Ali
    await adapter.save('bills', {
      id: `${sib1.id}-2026-10`,
      studentId: sib1.id,
      month: 'October 2026',
      tuition: 1200,
      arrears: 0,
      totalPayable: 1200,
      received: 1200,
      remaining: 0,
      paymentStatus: 'Paid',
      paymentDate: '2026-10-10',
      receiptNo: '1001',
    })

    await adapter.save('payments', {
      id: 'pay-1',
      studentId: sib1.id,
      month: 'October 2026',
      amount: 1200,
      date: '2026-10-10',
      receiptNo: '1001',
    })

    // 4. Save marks across terms (Midterm and Final)
    await adapter.saveMarks([
      {
        id: `${sib1.id}-2026-27-Midterm-English`,
        studentId: sib1.id,
        className: 'Nursery',
        session: '2026-27',
        term: 'Midterm',
        subject: 'English',
        written: 90,
        oral: 45,
        maxWritten: 100,
        maxOral: 50,
        absent: false,
      },
      {
        id: `${sib1.id}-2026-27-Final-English`,
        studentId: sib1.id,
        className: 'Nursery',
        session: '2026-27',
        term: 'Final',
        subject: 'English',
        written: 95,
        oral: 48,
        maxWritten: 100,
        maxOral: 50,
        absent: false,
      },
    ], 'Admin')

    const state = await adapter.getState()

    // Ali's bills and payments are correctly isolated
    const aliBills = state.bills.filter((b) => String(b.studentId) === String(sib1.id))
    expect(aliBills).toHaveLength(1)
    expect(aliBills[0].paymentStatus).toBe('Paid')

    const aliPayments = state.payments.filter((p) => String(p.studentId) === String(sib1.id))
    expect(aliPayments).toHaveLength(1)
    expect(aliPayments[0].amount).toBe(1200)

    // Sibling queries find Zara
    const siblings = state.students.filter((s) => s.familyId === sib1.familyId && s.id !== sib1.id)
    expect(siblings).toHaveLength(1)
    expect(siblings[0].name).toBe('Zara Tariq')

    // Results span Midterm and Final
    const aliMarks = state.marks.filter((m) => String(m.studentId) === String(sib1.id))
    expect(aliMarks).toHaveLength(2)
    const terms = aliMarks.map((m) => m.term)
    expect(terms).toContain('Midterm')
    expect(terms).toContain('Final')

    // History contains student creation logs
    const historyLogs = state.history.filter((h) => String(h.record || '').includes(sib1.id) || String(h.details || '').includes(sib1.regNo))
    expect(historyLogs.length).toBeGreaterThan(0)
  })

  it('re-admits a left student preserving Reg. No. and Family ID while assigning a new roll number and logging history', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    // 1. Create student and mark as Left School
    const student = await adapter.saveStudent({
      name: 'Usman Ghani',
      regNo: '26090',
      fatherName: 'Ghani Ur Rehman',
      className: 'KG',
      sex: 'Male',
      rollNo: '5',
      admissionDate: '2026-01-10',
    }, 'Owner', 'create')

    // Add bill with remaining balance
    await adapter.save('bills', {
      id: `${student.id}-2026-02`,
      studentId: student.id,
      month: 'February 2026',
      totalPayable: 1200,
      received: 0,
      remaining: 1200,
      paymentStatus: 'Unpaid',
    })

    await adapter.setStudentStatus(student.id, 'Left School', 'Family relocated', 'Admin', 'Admin')
    let state = await adapter.getState()
    const leftStudent = state.students.find((s) => s.id === student.id)
    expect(leftStudent.status).toBe('Left School')

    // 2. Re-admit student into Class One, keeping old arrears
    const readmitted = await adapter.readmitStudent({
      studentId: student.id,
      readmissionDate: '2026-09-01',
      className: 'One',
      clearArrears: false,
      user: 'Admin',
      role: 'Admin',
    })

    expect(readmitted.status).toBe('Active')
    expect(readmitted.regNo).toBe('26090')
    expect(readmitted.familyId).toBe(student.familyId)
    expect(readmitted.className).toBe('One')
    expect(readmitted.rollNo).toBe('1') // Next in Class One

    state = await adapter.getState()
    const bill = state.bills.find((b) => b.studentId === student.id)
    expect(bill.remaining).toBe(1200) // Arrears kept

    const readmitHistory = state.history.find((h) => h.action === 'Student Re-admitted' && h.record.includes(student.id))
    expect(readmitHistory).toBeTruthy()
    expect(readmitHistory.details).toContain('Re-admitted to Class One')
    expect(readmitHistory.details).toContain('Kept')

    // 3. Mark Left and Re-admit with Owner clearing old arrears
    await adapter.setStudentStatus(student.id, 'Left School', 'Temporary leave', 'Admin', 'Admin')
    await adapter.readmitStudent({
      studentId: student.id,
      readmissionDate: '2026-11-01',
      className: 'One',
      clearArrears: true,
      user: 'Owner',
      role: 'Owner',
    })

    state = await adapter.getState()
    const clearedBill = state.bills.find((b) => b.studentId === student.id)
    expect(clearedBill.remaining).toBe(0)
    expect(clearedBill.paymentStatus).toBe('Paid')
  })

  it('promotes classes per-class, advancing per-class academic year and graduating final class to Passed Out', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    // Add student in Class Nine and Class Ten
    await adapter.saveStudent({ id: 's9-1', name: 'Nine Student', regNo: '26091', className: 'Nine', sex: 'Male', fatherName: 'Parent Nine', familyId: 'F901', status: 'Active' }, 'Admin', 'create')
    await adapter.saveStudent({ id: 's10-1', name: 'Ten Student', regNo: '26101', className: 'Ten', sex: 'Male', fatherName: 'Parent Ten', familyId: 'F902', status: 'Active' }, 'Admin', 'create')

    // 1. Promote Class Ten (last class) -> Passed Out
    const res10 = await adapter.promoteClass({ fromClass: 'Ten', targetClass: 'Passed Out', user: 'Admin' })
    expect(res10.promotedCount).toBe(1)
    expect(res10.targetClass).toBe('Passed Out')

    let state = await adapter.getState()
    const student10 = state.students.find((s) => s.regNo === '26101')
    expect(student10.status).toBe('Passed Out')

    // Class Ten status recorded
    expect(state.settings.classPromotions?.Ten).toBeDefined()
    expect(state.settings.classPromotions?.Ten.count).toBe(1)

    // 2. Now Class Ten is empty of active unpromoted students, promote Class Nine to Class Ten
    const res9 = await adapter.promoteClass({ fromClass: 'Nine', targetClass: 'Ten', user: 'Admin' })
    expect(res9.promotedCount).toBe(1)
    expect(res9.targetClass).toBe('Ten')

    state = await adapter.getState()
    const student9 = state.students.find((s) => s.regNo === '26091')
    expect(student9.className).toBe('Ten')
    expect(student9.status).toBe('Active')
    expect(state.settings.classPromotions?.Nine).toBeDefined()
  })

  it('warns admin when destination class still has unpromoted students, but allows Owner override', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    // Ensure Class Eight and Class Nine both have active students in current academic year
    await adapter.saveStudent({ id: 's8-1', name: 'Eight Student', regNo: '26081', className: 'Eight', sex: 'Male', fatherName: 'Parent Eight', familyId: 'F903', status: 'Active' }, 'Admin', 'create')
    await adapter.saveStudent({ id: 's9-1', name: 'Nine Student', regNo: '26091', className: 'Nine', sex: 'Male', fatherName: 'Parent Nine', familyId: 'F904', status: 'Active' }, 'Admin', 'create')

    // Admin tries to promote Class Eight to Class Nine while Class Nine still has unpromoted students
    await expect(
      adapter.promoteClass({ fromClass: 'Eight', targetClass: 'Nine', user: 'Admin', overrideDestination: false })
    ).rejects.toThrow(/Nine still has 1 students; promote Nine first/)

    // Owner can override and proceed
    const resOwner = await adapter.promoteClass({
      fromClass: 'Eight',
      targetClass: 'Nine',
      user: 'Owner',
      overrideDestination: true,
    })
    expect(resOwner.promotedCount).toBe(1)
    expect(resOwner.targetClass).toBe('Nine')

    const state = await adapter.getState()
    const s8 = state.students.find((s) => s.regNo === '26081')
    expect(s8.className).toBe('Nine')
  })

  it('maintains historical results under (academic year, class, term) when students promote', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    const student = { id: 's-hist-1', name: 'History Student', regNo: '26001', className: 'Nursery', sex: 'Female', fatherName: 'Parent History', familyId: 'F905', status: 'Active' }
    await adapter.saveStudent(student, 'Admin', 'create')

    // Save marks for Nursery under 2026-27 Final term
    const nurseryMark = {
      id: `${student.id}-2026-27-Final-English`,
      studentId: student.id,
      className: 'Nursery',
      session: '2026-27',
      term: 'Final',
      subject: 'English',
      written: 45,
      oral: 40,
      maxWritten: 50,
      maxOral: 50,
    }
    await adapter.save('marks', nurseryMark, 'Admin')

    // Promote student to KG
    await adapter.promoteClass({ fromClass: 'Nursery', targetClass: 'KG', user: 'Admin' })

    // Verify marks record still exists with original session, class, and term
    const state = await adapter.getState()
    const saved = state.marks.find((m) => m.id === nurseryMark.id)
    expect(saved).toBeDefined()
    expect(saved.className).toBe('Nursery')
    expect(saved.session).toBe('2026-27')
    expect(saved.term).toBe('Final')
    expect(saved.written).toBe(45)
  })

  it('uses JSONP GET for getAllData and getVersion without wiping memory on read failures', async () => {
    localStorage.clear()
    document.head.innerHTML = ''

    const serverState = {
      dataVersion: 7,
      students: [{ id: '26001', regNo: '26001', name: 'Synthetic A', fatherName: 'Parent A', familyId: 'F0001', className: 'Ten', sex: 'Female', status: 'Active' }],
      families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Parent A' }],
      bills: [],
      marks: [],
      payments: [],
      history: [],
      settings: { schoolName: 'AMS Model School' },
    }

    let failRead = false
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const url = new URL(script.src)
      const cbName = url.searchParams.get('callback')
      const action = url.searchParams.get('action')
      setTimeout(() => {
        if (failRead) {
          window[cbName]({ ok: false, error: 'Transient sheet read error' })
          return
        }
        if (action === 'getAllData') window[cbName]({ ok: true, data: serverState })
        else if (action === 'getVersion') window[cbName]({ ok: true, data: { dataVersion: serverState.dataVersion } })
      }, 0)
      return script
    })

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    localStorage.setItem('ams-sheets-token', 'tok-1')

    const initial = await sheets.getState()
    expect(initial.students).toHaveLength(1)
    expect(sheets.getDataVersion()).toBe(7)
    expect(sheets.getLastSyncedAt()).toBeTruthy()
    expect(await sheets.getVersion()).toMatchObject({ dataVersion: 7 })

    // Failing read must reject cleanly and NEVER wipe loaded memory!
    failRead = true
    await expect(sheets.getState()).rejects.toThrow(/Transient sheet read error/)
    expect(sheets.memory.students).toHaveLength(1)
    expect(sheets.memory.students[0].regNo).toBe('26001')
  })

  it('never mutates online settings in memory before server saveSettings confirms', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    localStorage.setItem('ams-sheets-token', 'tok-1')

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    await sheets.initialize()
    sheets.memory.settings = { ...sheets.memory.settings, schoolName: 'Original Name', passPercentage: 40 }

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.google.com/macros/s/test/exec',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: false, error: 'Restricted to Owner' }),
    }))

    await expect(sheets.updateSettings({ schoolName: 'Hijacked Name', passPercentage: 50 }, 'Admin')).rejects.toThrow(/Restricted to Owner/)
    expect(sheets.memory.settings.schoolName).toBe('Original Name')
    expect(sheets.memory.settings.passPercentage).toBe(40)
  })

  it('supports skip, overwrite, and replace duplicate modes in LocalAdapter.importData', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent({
      name: 'Original Student',
      regNo: '101',
      fatherName: 'Parent A',
      className: 'One',
      sex: 'Female',
    }, 'Owner', 'create')

    // Skip mode
    await adapter.importData({
      duplicateMode: 'skip',
      students: [
        { id: '101', regNo: '101', name: 'Updated Student', fatherName: 'Parent A', familyId: 'F0001', className: 'Two', status: 'Active' },
        { id: '102', regNo: '102', name: 'Second Student', fatherName: 'Parent B', familyId: 'F0002', className: 'One', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    let state = await adapter.getState()
    expect(state.students).toHaveLength(2)
    expect(state.students.find((s) => s.regNo === '101').name).toBe('Original Student')

    // Overwrite mode
    await adapter.importData({
      duplicateMode: 'overwrite',
      students: [
        { id: '101', regNo: '101', name: 'Updated Student', fatherName: 'Parent A', familyId: 'F0001', className: 'Two', status: 'Active' },
        { id: '103', regNo: '103', name: 'Third Student', fatherName: 'Parent C', familyId: 'F0003', className: 'One', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    state = await adapter.getState()
    expect(state.students).toHaveLength(3)
    expect(state.students.find((s) => s.regNo === '101').name).toBe('Updated Student')
    expect(state.students.find((s) => s.regNo === '101').className).toBe('Two')

    // Replace mode
    await adapter.importData({
      duplicateMode: 'replace',
      students: [
        { id: '201', regNo: '201', name: 'Fresh Student', fatherName: 'Parent D', familyId: 'F0010', className: 'Nursery', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    state = await adapter.getState()
    expect(state.students).toHaveLength(1)
    expect(state.students[0].regNo).toBe('201')
  })

  it('persists settings & class edits across SheetsAdapter devices via server sync', async () => {
    const serverState = {
      dataVersion: 1,
      students: [{ id: '26001', regNo: '26001', name: 'Synthetic Pupil', fatherName: 'Parent', familyId: 'F0001', className: 'Ten', sex: 'Female', status: 'Active' }],
      families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Parent' }],
      bills: [{ id: '26001-January-2027', studentId: '26001', month: 'January 2027', totalPayable: 2000, received: 0, remaining: 2000 }],
      marks: [],
      payments: [],
      history: [],
      settings: { schoolName: 'Updated School', passPercentage: 45 },
    }
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => window[cbName]({ ok: true, data: serverState }), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body)
      if (body.action === 'login') return { ok: true, url: _url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: { token: 'tok-1', name: 'Principal', role: 'Owner' } }) }
      if (body.action === 'saveSettings') {
        serverState.settings = { ...serverState.settings, ...body.data.settings }
        return { ok: true, url: _url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: serverState.settings }) }
      }
      if (body.action === 'saveStudent') {
        serverState.students[0] = { ...serverState.students[0], ...body.data.student }
        return { ok: true, url: _url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: serverState.students[0] }) }
      }
      return { ok: true, url: _url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: {} }) }
    }))

    const deviceA = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    await deviceA.login('Principal', 'secret123', 'Owner')
    await deviceA.updateSettings({ schoolName: 'AMS New Campus', passPercentage: 50 }, 'Principal')
    await deviceA.saveStudent({ ...serverState.students[0], className: 'Nine' }, 'Principal', 'update')

    const deviceB = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    const synced = await deviceB.getState()
    expect(synced.students[0].className).toBe('Nine')
    expect(synced.settings.schoolName).toBe('AMS New Campus')
    expect(synced.settings.passPercentage).toBe(50)
    expect(synced.bills).toHaveLength(1)
  })

  it('generates registration numbers respecting both numeric format and custom numberingPrefix', () => {
    const existing = [{ regNo: 'A26001' }, { regNo: 'B26004' }]
    expect(nextRegistrationNumber(existing, 2026, { regNoFormat: 'year2-serial3', numberingPrefix: 'A' })).toBe('26005')
    expect(nextRegistrationNumber(existing, 2026, { regNoFormat: 'prefix-year2-serial3', numberingPrefix: 'B' })).toBe('B26005')
  })

  it('sends Rs. 10 partial payments with familyId, normalizes recalculateBills count, and syncs carryOverpaymentForward in SheetsAdapter', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url, init) => {
      const body = JSON.parse(init.body)
      calls.push(body)
      if (body.action === 'recordPayment') {
        return { ok: true, url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: { id: '26001-December-2026', received: 10, remaining: 1490, paymentStatus: 'Partial' } }) }
      }
      if (body.action === 'recalculateBills') {
        return { ok: true, url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: { updated: 14, month: 'December 2026' } }) }
      }
      if (body.action === 'carryOverpaymentForward') {
        return { ok: true, url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: { credit: body.data.credit } }) }
      }
      return { ok: true, url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: {} }) }
    }))

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    sheets.memory = {
      students: [{ id: '26001', regNo: '26001', name: 'Synthetic Pupil', familyId: 'F0001', className: 'One', status: 'Active' }],
      families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Parent' }],
      bills: [{ id: '26001-December-2026', studentId: '26001', regNo: '26001', month: 'December 2026', tuition: 1500, totalPayable: 1500, received: 0, remaining: 1500 }],
      payments: [{ id: 'p-over', studentId: '26001', regNo: '26001', month: 'November 2026', amount: 2000, date: '2026-11-10' }],
      advanceCredits: [],
      marks: [],
      history: [],
      settings: { feeRates: { One: 1500 } },
    }
    sheets.memory.bills.push({ id: '26001-November-2026', studentId: '26001', regNo: '26001', month: 'November 2026', tuition: 1500, totalPayable: 1500, received: 2000, remaining: 0 })

    const partialRes = await sheets.recordStudentPayment({
      studentId: '26001',
      month: 'December 2026',
      amount: 10,
      date: '2026-12-04',
      idempotencyKey: 'idem-rs10',
    }, 'Owner')
    expect(partialRes.received).toBe(10)
    const payCall = calls.find((c) => c.action === 'recordPayment')
    expect(payCall.data).toMatchObject({
      studentId: '26001',
      month: 'December 2026',
      amount: 10,
      familyId: 'F0001',
      idempotencyKey: 'idem-rs10',
    })

    const recalcRes = await sheets.recalculateBills({ month: 'December 2026' }, 'Owner')
    expect(recalcRes.updatedCount).toBe(14)

    await sheets.carryOverpaymentForward({ studentId: '26001', month: 'November 2026', reason: 'Excess credit' }, 'Owner', 'Owner')
    const carryCall = calls.find((c) => c.action === 'carryOverpaymentForward')
    expect(carryCall.data).toMatchObject({
      studentId: '26001',
      month: 'November 2026',
      toMonth: 'December 2026',
      amount: 500,
    })
  })

  it('runs GET + POST ping diagnostics in SheetsAdapter.checkConnection without exposing Owner/Admin flags', async () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => window[cbName]({ ok: true, version: '2.1.0', sheetsReady: true }), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.googleusercontent.com/macros/echo',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: true, version: '2.1.0', sheetsReady: true }),
    }))
    const ready = await new SheetsAdapter('https://script.google.com/macros/s/test/exec').checkConnection()
    expect(ready).toMatchObject({
      connected: true,
      urlValid: true,
      version: '2.1.0',
      sheetsReady: true,
      get: expect.objectContaining({ ok: true, version: '2.1.0' }),
      post: expect.objectContaining({ ok: true, version: '2.1.0' }),
    })

    const badRedirect = await new SheetsAdapter('https://www.google.com/url?sa=E&q=https://script.google.com/macros/s/test/exec').checkConnection()
    expect(badRedirect.connected).toBe(false)
    expect(badRedirect.urlValid).toBe(false)
    expect(badRedirect.message).toMatch(/redirect/i)

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://accounts.google.com/ServiceLogin',
      headers: { get: () => 'text/html' },
      text: async () => '<html>ServiceLogin</html>',
    }))
    await expect(
      new SheetsAdapter('https://script.google.com/macros/s/test/exec').login('Owner', 'secret12', 'Owner')
    ).rejects.toThrow(/Anyone/i)
  })

  it('flags outdated v2.0.0 Apps Script, skips queuing online write failures, clears queue, and normalizes legacy month formats', async () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => window[cbName]({ ok: true, version: '2.0.0' }), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.google.com/macros/s/test/exec',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: false, error: 'Sign in to the school office to continue.' }),
    }))

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    const diag = await sheets.checkConnection()
    expect(diag.connected).toBe(false)
    expect(diag.outdatedBackend).toBe(true)
    expect(diag.accessError).toBe(false)
    expect(diag.message).toMatch(/v2\.0\.0/i)
    expect(diag.message).toMatch(/New version/i)

    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => window[cbName]({ ok: true, version: '1.0.0' }), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.google.com/macros/s/test/exec',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: false, error: 'Sign in to the school office to continue.' }),
    }))
    const v1Diag = await sheets.checkConnection()
    expect(v1Diag.connected).toBe(false)
    expect(v1Diag.outdatedBackend).toBe(true)
    expect(v1Diag.accessError).toBe(false)
    expect(v1Diag.message).toMatch(/v1\.0\.0/i)
    expect(v1Diag.message).toMatch(/New version/i)

    // Online write error must reject immediately and NOT stack into ams-pending-writes
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    sheets.clearQueue()
    await expect(
      sheets.saveStudent({ regNo: '26001', name: 'Test', fatherName: 'Parent', className: 'One', sex: 'Male' }, 'Owner', 'update')
    ).rejects.toThrow(/Cannot reach Google Apps Script/i)
    expect(sheets.getPendingCount()).toBe(0)

    // Offline write DOES enqueue and clearQueue() clears it
    vi.stubGlobal('navigator', { onLine: false })
    await sheets.updateSettings({ schoolName: 'Offline Campus' }, 'Owner')
    expect(sheets.getPendingCount()).toBe(1)
    sheets.clearQueue()
    expect(sheets.getPendingCount()).toBe(0)

    // Month normalization for v2.0.0 Date ISO strings and short/hyphenated month labels
    const { migrateAndValidateState } = await import('./adapter.js')
    const migrated = migrateAndValidateState({
      bills: [
        { id: 'b1', month: '2026-11-30T19:00:00.000Z' },
        { id: 'b2', month: 'Dec 2026' },
        { id: 'b3', month: '2026-12' },
        { id: 'b4', month: 'December-2026' },
      ],
      payments: [
        { id: 'p1', month: '2026-12-01' },
      ],
    })
    expect(migrated.bills.map((b) => b.month)).toEqual([
      'December 2026',
      'December 2026',
      'December 2026',
      'December 2026',
    ])
    expect(migrated.payments[0].month).toBe('December 2026')
  })

  it('reports specific GET vs POST diagnostic when GET succeeds on v2.2.0 and POST fails', async () => {
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const cbName = new URL(script.src).searchParams.get('callback')
      setTimeout(() => window[cbName]({ ok: true, version: '2.2.0', sheetsReady: true }), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const diag = await new SheetsAdapter('https://script.google.com/macros/s/test/exec').checkConnection()
    expect(diag.connected).toBe(false)
    expect(diag.version).toBe('2.2.0')
    expect(diag.get.ok).toBe(true)
    expect(diag.post.ok).toBe(false)
    expect(diag.message).toMatch(/responded to read test \(GET\), but browser write test \(POST\) failed/i)
    expect(diag.message).toMatch(/Failed to fetch/)

    // Mobile browsers blocking third-party JSONP <script> while fetch POST works must still report connected: true
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      setTimeout(() => script.onerror?.(new Event('error')), 0)
      return script
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.google.com/macros/s/test/exec',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({ ok: true, version: '2.6.0', sheetsReady: true }),
    }))
    const mobileDiag = await new SheetsAdapter('https://script.google.com/macros/s/test/exec').checkConnection()
    expect(mobileDiag.connected).toBe(true)
    expect(mobileDiag.version).toBe('2.6.0')
  })

  it('syncs writes incrementally in memory when dataVersion advances by 1 and falls back to full refresh on concurrent drift', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    localStorage.setItem('ams-sheets-token', 'tok-sync')

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    sheets.memory = {
      initialized: true,
      students: [
        { id: '26001', regNo: '26001', name: 'Ayesha', fatherName: 'Tariq', familyId: 'F0001', className: 'One', status: 'Active' },
        { id: '26002', regNo: '26002', name: 'Bilal', fatherName: 'Tariq', familyId: 'F0001', className: 'Two', status: 'Active' },
      ],
      families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Tariq' }],
      bills: [
        { id: '26001-December-2026', studentId: '26001', month: 'December 2026', tuition: 1500, totalPayable: 1500, received: 0, remaining: 1500, paymentStatus: 'Unpaid' },
        { id: '26002-December-2026', studentId: '26002', month: 'December 2026', tuition: 1600, totalPayable: 1600, received: 0, remaining: 1600, paymentStatus: 'Unpaid' },
      ],
      payments: [],
      marks: [],
      history: [],
      advanceCredits: [],
      settings: {
        schoolName: 'AMS Model School',
        subjectsByClass: { One: [{ subject: 'English', maxWritten: 100, maxOral: 50, order: 1 }] },
      },
    }
    sheets.dataVersion = 5

    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url, init) => {
      const body = JSON.parse(init.body)
      if (body.action === 'recordPaymentsBatch') {
        return {
          ok: true,
          url,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            ok: true,
            data: {
              dataVersion: 6,
              count: 2,
              bills: [
                { id: '26001-December-2026', studentId: '26001', month: 'December 2026', totalPayable: 1500, received: 1000, remaining: 500, paymentStatus: 'Partial' },
                { id: '26002-December-2026', studentId: '26002', month: 'December 2026', totalPayable: 1600, received: 1600, remaining: 0, paymentStatus: 'Paid' },
              ],
              payments: [
                { id: 'p-1', studentId: '26001', month: 'December 2026', amount: 1000, date: '2026-12-10' },
                { id: 'p-2', studentId: '26002', month: 'December 2026', amount: 1600, date: '2026-12-10' },
              ],
            },
          }),
        }
      }
      if (body.action === 'saveMarks') {
        return {
          ok: true,
          url,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            ok: true,
            data: {
              dataVersion: 7,
              saved: 1,
              marks: [{ id: 'm-1', studentId: '26001', className: 'One', session: '2026-27', term: 'Final', subject: 'English', written: 88, oral: 44 }],
            },
          }),
        }
      }
      if (body.action === 'saveSettings') {
        return {
          ok: true,
          url,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            ok: true,
            data: { dataVersion: 8, schoolName: 'AMS Updated Fast' },
          }),
        }
      }
      if (body.action === 'saveStudent') {
        return {
          ok: true,
          url,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({
            ok: true,
            // Version jumped from 8 -> 12 due to another device write!
            data: { dataVersion: 12, id: '26001', regNo: '26001', name: 'Ayesha Khan', className: 'One', status: 'Active' },
          }),
        }
      }
      return { ok: true, url, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, data: {} }) }
    }))

    // 1. Batch payment (5 -> 6) updates in memory without needing getAllData
    await sheets.recordPaymentsBatch({
      items: [
        { studentId: '26001', month: 'December 2026', amount: 1000, date: '2026-12-10' },
        { studentId: '26002', month: 'December 2026', amount: 1600, date: '2026-12-10' },
      ],
    }, 'Owner')
    const stateAfterBatch = sheets.consumeInMemorySyncedState()
    expect(stateAfterBatch).not.toBeNull()
    expect(stateAfterBatch.bills.find((b) => b.id === '26001-December-2026').received).toBe(1000)
    expect(stateAfterBatch.payments).toHaveLength(2)
    expect(sheets.consumeInMemorySyncedState()).toBeNull() // one-shot consume

    // 2. saveMarks (6 -> 7)
    await sheets.saveMarks([{ id: 'm-1', studentId: '26001', className: 'One', session: '2026-27', term: 'Final', subject: 'English', written: 88, oral: 44 }], 'Admin')
    const stateAfterMarks = sheets.consumeInMemorySyncedState()
    expect(stateAfterMarks.marks).toHaveLength(1)
    expect(stateAfterMarks.marks[0].written).toBe(88)

    // 3. updateSettings (7 -> 8)
    await sheets.updateSettings({ schoolName: 'AMS Updated Fast' }, 'Owner')
    const stateAfterSettings = sheets.consumeInMemorySyncedState()
    expect(stateAfterSettings.settings.schoolName).toBe('AMS Updated Fast')
    expect(sheets.getDataVersion()).toBe(8)

    // 4. Version jump (8 -> 12) still updates UI immediately AND flags background full refresh
    await sheets.saveStudent({ id: '26001', regNo: '26001', name: 'Ayesha Khan', fatherName: 'Tariq', className: 'One', sex: 'Female' }, 'Owner', 'update')
    const stateAfterJump = sheets.consumeInMemorySyncedState()
    expect(stateAfterJump).not.toBeNull()
    expect(stateAfterJump.students.find((s) => s.id === '26001').name).toBe('Ayesha Khan')
    expect(sheets.consumeNeedsBackgroundRefresh()).toBe(true)
    expect(sheets.consumeNeedsBackgroundRefresh()).toBe(false) // one-shot flag
    expect(sheets.getDataVersion()).toBe(12)
  })

  it('falls back sequentially to recordPayment when backend lacks recordPaymentsBatch', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    localStorage.setItem('ams-sheets-token', 'tok-fallback')

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    sheets.memory = {
      initialized: true,
      students: [{ id: '26001', regNo: '26001', familyId: 'F0001' }],
      families: [],
      bills: [{ id: '26001-December-2026', studentId: '26001', month: 'December 2026', totalPayable: 1500, received: 0, remaining: 1500 }],
      payments: [],
      marks: [],
      history: [],
      settings: {},
    }
    sheets.dataVersion = 2

    const actions = []
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url, init) => {
      const body = JSON.parse(init.body)
      actions.push(body.action)
      if (body.action === 'recordPaymentsBatch') {
        return {
          ok: true,
          url,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ ok: false, error: 'Unknown write action: recordPaymentsBatch' }),
        }
      }
      return {
        ok: true,
        url,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({
          ok: true,
          data: {
            dataVersion: 3,
            bill: { id: '26001-December-2026', studentId: '26001', month: 'December 2026', totalPayable: 1500, received: 500, remaining: 1000, paymentStatus: 'Partial' },
            payment: { id: 'p-fallback', studentId: '26001', month: 'December 2026', amount: 500, date: '2026-12-10' },
          },
        }),
      }
    }))

    const fallbackRes = await sheets.recordPaymentsBatch({
      items: [{ studentId: '26001', month: 'December 2026', amount: 500, date: '2026-12-10' }],
    }, 'Owner')
    expect(actions).toEqual(['recordPaymentsBatch', 'recordPayment'])
    expect(fallbackRes.count).toBe(1)
    expect(fallbackRes.bills[0].received).toBe(500)
  })

  it('hydrates memory and consumePreloadedLoginState directly from SheetsAdapter.login initialData without calling getAllData', async () => {
    localStorage.clear()
    vi.stubGlobal('navigator', { onLine: true })
    const appendSpy = vi.spyOn(document.head, 'appendChild')

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.google.com/macros/s/test/exec',
      headers: { get: () => 'application/json' },
      text: async () => JSON.stringify({
        ok: true,
        data: {
          token: 'tok-preload',
          name: 'Principal',
          role: 'Owner',
          expiresAt: '2026-12-15T10:00:00Z',
          initialData: {
            activeYear: 2026,
            dataVersion: 9,
            students: [{ id: '26001', regNo: '26001', name: 'Preloaded Pupil', fatherName: 'Parent P', familyId: 'F0001', className: 'One', sex: 'Male', status: 'Active' }],
            families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Parent P' }],
            bills: [],
            payments: [],
            marks: [],
            history: [],
            settings: { schoolName: 'AMS Preloaded' },
          },
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    const user = await sheets.login('Principal', 'secret123', 'Owner')
    expect(user.token).toBe('tok-preload')
    expect(user.initialData).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).data).toMatchObject({ includeInitialData: true })
    expect(appendSpy).not.toHaveBeenCalled()
    expect(sheets.getDataVersion()).toBe(9)
    expect(sheets.getLastSyncedAt()).toBeTruthy()

    const preloaded = sheets.consumePreloadedLoginState()
    expect(preloaded).not.toBeNull()
    expect(preloaded.students[0].name).toBe('Preloaded Pupil')
    expect(preloaded.settings.schoolName).toBe('AMS Preloaded')
    expect(sheets.consumePreloadedLoginState()).toBeNull()
  })

  it('marks LocalAdapter.generateBills as alreadyGenerated without overwriting existing bills and returns friendly offline status on checkConnection', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent({
      name: 'Adeel Akhtar',
      regNo: '25082',
      fatherName: 'Akhtar Ali',
      className: 'Six',
      sex: 'Male',
      admissionDate: '2025-04-01',
    }, 'Admin', 'create')

    const firstRun = await adapter.generateBills({ month: 'December 2026' })
    expect(firstRun).toMatchObject({ generated: 1, alreadyGenerated: false })

    const secondRun = await adapter.generateBills({ month: 'December 2026' })
    expect(secondRun).toMatchObject({ generated: 0, updated: 0, existingCount: 1, alreadyGenerated: true })

    vi.stubGlobal('navigator', { onLine: false })
    const offlineDiag = await new SheetsAdapter('https://script.google.com/macros/s/test/exec').checkConnection()
    expect(offlineDiag.connected).toBe(false)
    expect(offlineDiag.offline).toBe(true)
    expect(offlineDiag.message).toMatch(/No internet connection/i)
  })

  it('persists mark.total dynamically and respects per-subject maxOral=0 without forcing 50', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    const current = (await adapter.getState()).settings
    await adapter.updateSettings({
      oralMarksEnabledByClass: { Two: true },
      subjectsByClass: {
        ...current.subjectsByClass,
        Two: [
          { subject: 'English', maxWritten: 80, maxOral: 20, order: 1 },
          { subject: 'Urdu', maxWritten: 100, maxOral: 0, order: 2 },
        ],
      },
    }, 'Owner')

    const saved = await adapter.saveMarks([
      { studentId: 's-20', className: 'Two', session: '2026-27', term: 'Final', subject: 'English', written: 70, oral: 15 },
      { studentId: 's-20', className: 'Two', session: '2026-27', term: 'Final', subject: 'Urdu', written: 90, oral: 10 },
    ])
    expect(saved[0]).toMatchObject({ maxWritten: 80, maxOral: 20, written: 70, oral: 15, total: 85 })
    expect(saved[1]).toMatchObject({ maxWritten: 100, maxOral: 0, written: 90, oral: 0, total: 90 })
  })
})




