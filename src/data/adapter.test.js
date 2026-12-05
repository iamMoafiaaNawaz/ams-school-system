import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import {
  IMPORT_SCOPE,
  LocalAdapter,
  SheetsAdapter,
  assignMissingFamilyIds,
  createWorkbook2026Hooks,
  detectFamilyConflicts,
  inspectWorkbook,
  parseFullWorkbook,
  removeExistingDuplicatesFromImport,
  removeWorkbookDuplicates,
  resolveFamilyIdConflicts,
} from './adapter.js'
import { getLocalAuth, initializeFirstRunPasswords } from '../lib/auth.js'
import { nextRegistrationNumber } from '../lib/fees.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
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

  it('removes duplicate rows inside a workbook and against existing register records', async () => {
    const parsedWithDupes = {
      students: [
        { id: '101', regNo: '101', name: 'Ayesha', fatherName: 'Tariq', familyId: 'F0001', className: 'One', status: 'Active' },
        { id: '101', regNo: '101', name: 'Ayesha Duplicate', fatherName: 'Tariq', familyId: 'F0001', className: 'One', status: 'Active' },
        { id: '102', regNo: '102', name: 'Bilal', fatherName: 'Saeed', familyId: 'F0002', className: 'One', status: 'Active' },
      ],
      bills: [
        { id: '101-Dec-2026', studentId: '101', month: 'Dec 2026', totalPayable: 1500 },
        { id: '101-Dec-2026', studentId: '101', month: 'Dec 2026', totalPayable: 1500 },
        { id: '102-Dec-2026', studentId: '102', month: 'Dec 2026', totalPayable: 1500 },
      ],
      payments: [],
      marks: [],
      errors: [{ row: 'multiple', message: 'Reg. No. 101 appears more than once.' }],
    }

    const deduped = removeWorkbookDuplicates(parsedWithDupes)
    expect(deduped.students).toHaveLength(2)
    expect(deduped.bills).toHaveLength(2)
    expect(deduped.errors).toHaveLength(0)
    expect(deduped.meta.removedWorkbookDuplicates).toBe(1)

    const existingStudents = [{ id: '101', regNo: '101', name: 'Ayesha', familyId: 'F0001', className: 'One' }]
    const newOnly = removeExistingDuplicatesFromImport(deduped, existingStudents)
    expect(newOnly.students).toHaveLength(1)
    expect(newOnly.students[0].regNo).toBe('102')
    expect(newOnly.bills).toHaveLength(1)
    expect(newOnly.meta.removedExistingDuplicates).toBe(1)
  })

  it('supports skip, overwrite, and replace duplicate modes in LocalAdapter.importData', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent({
      name: 'Original Ayesha',
      regNo: '101',
      fatherName: 'Tariq',
      className: 'One',
      sex: 'Female',
    }, 'Owner', 'create')

    // Skip mode: keeps Original Ayesha and adds Bilal
    await adapter.importData({
      duplicateMode: 'skip',
      students: [
        { id: '101', regNo: '101', name: 'Updated Ayesha', fatherName: 'Tariq', familyId: 'F0001', className: 'Two', status: 'Active' },
        { id: '102', regNo: '102', name: 'Bilal', fatherName: 'Saeed', familyId: 'F0002', className: 'One', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    let state = await adapter.getState()
    expect(state.students).toHaveLength(2)
    expect(state.students.find((s) => s.regNo === '101').name).toBe('Original Ayesha')

    // Overwrite mode: updates Ayesha and adds Zara
    await adapter.importData({
      duplicateMode: 'overwrite',
      students: [
        { id: '101', regNo: '101', name: 'Updated Ayesha', fatherName: 'Tariq', familyId: 'F0001', className: 'Two', status: 'Active' },
        { id: '103', regNo: '103', name: 'Zara', fatherName: 'Noor', familyId: 'F0003', className: 'One', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    state = await adapter.getState()
    expect(state.students).toHaveLength(3)
    expect(state.students.find((s) => s.regNo === '101').name).toBe('Updated Ayesha')
    expect(state.students.find((s) => s.regNo === '101').className).toBe('Two')

    // Replace mode: clears old records and keeps only incoming
    await adapter.importData({
      duplicateMode: 'replace',
      students: [
        { id: '201', regNo: '201', name: 'Fresh Student', fatherName: 'Ali', familyId: 'F0010', className: 'Nursery', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    state = await adapter.getState()
    expect(state.students).toHaveLength(1)
    expect(state.students[0].regNo).toBe('201')
  })

  it('recovers automatically in SheetsAdapter.importData when a legacy Apps Script throws Missing or duplicate Reg. No. 26045', async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn() })
    vi.stubGlobal('navigator', { onLine: true })

    const liveState = {
      students: [{ id: '26045', regNo: '26045', name: 'Existing Student', fatherName: 'Parent A', familyId: 'F0045', className: 'One', status: 'Active' }],
      families: [{ Family_ID: 'F0045', Father_Name: 'Parent A' }],
      bills: [],
      payments: [],
      marks: [],
      settings: { feeRates: { One: 1500 } },
    }

    const calls = []
    const sheetsFetch = vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body)
      calls.push({ action: body.action, data: body.data })
      if (body.action === 'getAllData') {
        return { ok: true, json: async () => ({ ok: true, data: liveState }) }
      }
      if (body.action === 'importData') {
        const hasExisting = (body.data.students || []).some((s) => s.regNo === '26045')
        if (hasExisting) {
          return { ok: true, json: async () => ({ ok: false, error: 'Missing or duplicate Reg. No. 26045. Correct the workbook or remove existing duplicates before import.' }) }
        }
        return { ok: true, json: async () => ({ ok: true, data: { imported: body.data.students.length } }) }
      }
      if (body.action === 'restoreBackup') {
        return { ok: true, json: async () => ({ ok: true, data: { restored: true, students: body.data.backup.students.length } }) }
      }
      return { ok: true, json: async () => ({ ok: true, data: {} }) }
    })
    vi.stubGlobal('fetch', sheetsFetch)

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    const workbookPayload = {
      students: [
        { id: '26045', regNo: '26045', name: 'Updated Student', fatherName: 'Parent A', familyId: 'F0045', className: 'Two', status: 'Active' },
        { id: '26046', regNo: '26046', name: 'New Student', fatherName: 'Parent B', familyId: 'F0046', className: 'Two', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    }

    // Overwrite mode falls back cleanly to getAllData + restoreBackup with merged students
    const overwriteRes = await sheets.importData({ ...workbookPayload, duplicateMode: 'overwrite' })
    expect(overwriteRes).toEqual({ imported: 1, updated: 1, skipped: 0 })
    const restoreCall = calls.find((c) => c.action === 'restoreBackup')
    expect(restoreCall).toBeDefined()
    expect(restoreCall.data.backup.students).toHaveLength(2)
    expect(restoreCall.data.backup.students.find((s) => s.regNo === '26045').name).toBe('Updated Student')

    // Skip mode pre-filters existing 26045 so importData only sends 26046
    calls.length = 0
    const skipRes = await sheets.importData({ ...workbookPayload, duplicateMode: 'skip' })
    expect(skipRes).toEqual({ imported: 1 })
    const skipImportCall = calls.find((c) => c.action === 'importData')
    expect(skipImportCall.data.students).toHaveLength(1)
    expect(skipImportCall.data.students[0].regNo).toBe('26046')
  })

  it('prevents Family ID collisions when assigning missing IDs and protects Father Names during import', async () => {
    const existingStudents = [
      { id: '26001', regNo: '26001', name: 'Ali Raza', fatherName: 'Imran Khan', familyId: 'F0001', className: 'One', sex: 'Male', status: 'Active' },
      { id: '26002', regNo: '26002', name: 'Sara Khan', fatherName: 'Imran Khan', familyId: 'F0001', className: 'Two', sex: 'Female', status: 'Active' },
    ]
    const existingFamilies = [
      { Family_ID: 'F0001', Father_Name: 'Imran Khan' },
    ]

    const assigned = assignMissingFamilyIds({
      students: [
        { id: '26050', regNo: '26050', name: 'Hina Tariq', fatherName: 'Tariq Mehmood', familyId: '', className: 'One' },
        { id: '26051', regNo: '26051', name: 'Usman Tariq', fatherName: 'Tariq Mehmood', familyId: '', className: 'Two' },
      ],
      errors: [{ row: 2, message: 'Family ID is missing.' }],
    }, existingStudents, existingFamilies)

    expect(assigned.students[0].familyId).toBe('F0002')
    expect(assigned.students[1].familyId).toBe('F0002')
    expect(assigned.familyConflicts).toHaveLength(0)

    const conflicting = {
      students: [
        { id: '26060', regNo: '26060', name: 'Zoya Bilal', fatherName: 'Bilal Ahmed', familyId: 'F0001', className: 'One' },
      ],
      payments: [{ id: 'p-1', studentId: '26060', familyId: 'F0001', month: 'October 2026', amount: 1500 }],
    }
    const check = detectFamilyConflicts(conflicting.students, existingStudents, existingFamilies)
    expect(check.conflicts).toHaveLength(1)
    expect(check.conflicts[0].familyId).toBe('F0001')

    const resolved = resolveFamilyIdConflicts(conflicting, existingStudents, existingFamilies)
    expect(resolved.familyConflicts).toHaveLength(0)
    expect(resolved.students[0].familyId).toBe('F0002')
    expect(resolved.payments[0].familyId).toBe('F0002')

    const adapter = new LocalAdapter()
    await adapter.initialize()
    await adapter.saveStudent(existingStudents[0], 'Owner', 'create')
    await adapter.saveStudent(existingStudents[1], 'Owner', 'create')
    await adapter.importData({
      duplicateMode: 'overwrite',
      students: [
        { id: '26060', regNo: '26060', name: 'Zoya Bilal', fatherName: 'Bilal Ahmed', familyId: 'F0001', className: 'One', status: 'Active' },
      ],
      bills: [],
      payments: [],
      marks: [],
    })
    const state = await adapter.getState()
    const fam1 = state.families.find((f) => f.familyId === 'F0001')
    const zoya = state.students.find((s) => s.regNo === '26060')
    expect(fam1.fatherName).toBe('Imran Khan')
    expect(zoya.familyId).not.toBe('F0001')
  })

  it('parses a 6-sheet school workbook (Entry, Fee Structure, Monthly Fee History, Arrears, Result Gazette, Readme) cohesively', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Class', 'Base Tuition Fee', 'Paper Fund Rate', 'Exam Fee Rate'],
      ['One', '1500', '500', '300'],
      ['Two', '1600', '500', '300'],
    ]), 'Fee Structure')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg. No.', 'Name', "Father's Name", 'Family ID', 'Class', 'Sex'],
      ['26001', 'Ali Raza', 'Imran Khan', 'F0001', 'One', 'Male'],
      ['26002', 'Ayesha Noor', 'Noor Ahmad', 'F0002', 'Two', 'Female'],
    ]), 'Student Entry')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg No', 'Student Name', 'Monthly Fee', 'Arrears', 'Total Payable', 'Received', 'Payment Date'],
      ['26001', 'Ali Raza', '1500', '0', '1500', '1500', '2026-10-05'],
      ['26002', 'Ayesha Noor', '1600', '500', '2100', '1000', '2026-10-08'],
    ]), 'Oct 2026 Fee History')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg No', 'Name', 'Monthly Fee', 'Arrears', 'Total Payable', 'Received'],
      ['26001', 'Ali Raza', '1500', '0', '1500', '0'],
      ['26002', 'Ayesha Noor', '1600', '1100', '2700', '0'],
    ]), 'Arrears Nov 2026')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg No', 'Name', 'Class', 'English Written', 'English Oral', 'Math Written'],
      ['26001', 'Ali Raza', 'One', '85', '40', '92'],
      ['26002', 'Ayesha Noor', 'Two', '78', '35', '88'],
    ]), 'First Term Gazette')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Notes', 'Details'],
      ['School', 'AMS Model School'],
    ]), 'Read Me')

    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const inspection = inspectWorkbook(buffer)
    expect(inspection.hasMultiSheetData).toBe(true)
    expect(inspection.sheetRoles['Fee Structure'].role).toBe('fee_structure')
    expect(inspection.sheetRoles['Student Entry'].role).toBe('students')
    expect(inspection.sheetRoles['Oct 2026 Fee History'].role).toBe('fee_history')
    expect(inspection.sheetRoles['Arrears Nov 2026'].role).toBe('fee_history')
    expect(inspection.sheetRoles['First Term Gazette'].role).toBe('results')
    expect(inspection.sheetRoles['Read Me'].role).toBe('ignore')

    const parsed = parseFullWorkbook(buffer)
    expect(parsed.students).toHaveLength(2)
    expect(parsed.settings.feeRates.One).toBe(1500)
    expect(parsed.settings.paperFundRates.One).toBe(500)
    expect(parsed.meta.monthsDetected).toContain('October 2026')
    expect(parsed.meta.monthsDetected).toContain('November 2026')
    expect(parsed.bills.find((b) => b.studentId === '26001' && b.month === 'October 2026').paymentStatus).toBe('Paid')
    expect(parsed.bills.find((b) => b.studentId === '26002' && b.month === 'November 2026').arrears).toBe(1100)
    expect(parsed.payments).toHaveLength(2)
    expect(parsed.marks.length).toBeGreaterThanOrEqual(4)
    expect(parsed.marks.find((m) => m.studentId === '26001' && m.subject === 'English')).toMatchObject({
      written: 85,
      oral: 40,
      term: 'First Term',
      className: 'One',
    })
  })

  it('syncs imported exam marks via importResults when legacy Apps Script importData returns without marksImported', async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn() })
    vi.stubGlobal('navigator', { onLine: true })

    const calls = []
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body)
      calls.push(body.action)
      if (body.action === 'importData') {
        return { ok: true, json: async () => ({ ok: true, data: { imported: 1, updated: 0, skipped: 0 } }) }
      }
      if (body.action === 'importResults') {
        return { ok: true, json: async () => ({ ok: true, data: { imported: body.data.marks.length } }) }
      }
      return { ok: true, json: async () => ({ ok: true, data: {} }) }
    }))

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    await sheets.importData({
      duplicateMode: 'overwrite',
      students: [{ id: '26001', regNo: '26001', name: 'Ali Raza', fatherName: 'Imran', familyId: 'F0001', className: 'One' }],
      bills: [],
      payments: [],
      marks: [{ id: '26001-First Term-English', studentId: '26001', term: 'First Term', subject: 'English', written: 85, oral: 40 }],
    })

    expect(calls).toContain('importData')
    expect(calls).toContain('importResults')
  })

  it('classifies yearly fee tabs (2026, 2025, 2024, 2023), Fee Entry, Result Guazette, and Class Result without inflating student count', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', 'Jan', 'Feb', 'Paid Feb'],
      ['Ali Raza', 'Imran Khan', 'One', '1500', '1500', '1500'],
      ['Ayesha Noor', 'Noor Ahmad', 'Two', '1600', '1600', '1600'],
    ]), '2026')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', 'Oct', 'Nov', 'Paid Nov'],
      ['Ali Raza', 'Imran Khan', 'Prep', '1400', '1400', '1400'],
    ]), '2025')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', 'Arrears', 'Fee'],
      ['Ali Raza', 'Imran Khan', 'Nursery', '0', '1300'],
    ]), '2024')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', 'Notes'],
      ['Ali Raza', 'Imran Khan', 'PG', 'Archived'],
    ]), '2023')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Sr No', 'Name', 'Father', 'Family', 'Class', 'Monthly Fee', 'Status'],
      ['1', 'Ali Raza', 'Imran Khan', 'F0001', 'One', '1500', 'Active'],
      ['2', 'Ayesha Noor', 'Noor Ahmad', 'F0002', 'Two', '1600', 'Active'],
      ['3', 'Old Student', 'Tariq', 'F0003', 'One', '1500', 'Left'],
      ['4', '', '', '', '', '', ''],
    ]), 'Fee Entry')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg. No.', 'Name', 'Father', 'Class', 'English Written', 'Math Written'],
      ['26001', 'Ali Raza', 'Imran Khan', 'One', '88', '91'],
      ['26002', 'Ayesha Noor', 'Noor Ahmad', 'Two', '92', '95'],
    ]), 'Result Guazette')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Class', 'Total Students', 'Pass', 'Fail'],
      ['One', '30', '28', '2'],
      ['Two', '25', '25', '0'],
    ]), 'Class Result')

    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const inspection = inspectWorkbook(buffer)

    expect(inspection.candidateStudentSheets).toEqual(['Fee Entry'])
    expect(inspection.sheetRoles['Fee Entry'].role).toBe('students')
    expect(inspection.sheetRoles['2026'].role).toBe('fee_history')
    expect(inspection.sheetRoles['2025'].role).toBe('fee_history')
    expect(inspection.sheetRoles['2024'].role).toBe('fee_history')
    expect(inspection.sheetRoles['2023'].role).toBe('ignore')
    expect(inspection.sheetRoles['Result Guazette'].role).toBe('results')
    expect(inspection.sheetRoles['Class Result'].role).toBe('ignore')

    const parsed = parseFullWorkbook(buffer)
    // Only the 3 real rows from Fee Entry (never 2026+2025+2024+2023+Guazette+Class Result, and never blank Sr 4)
    expect(parsed.students).toHaveLength(3)
    expect(parsed.students[2].status).toBe('Left School')
    // Backfilled real Reg Nos from Result Guazette when Fee Entry had no Reg No column
    expect(parsed.students[0].regNo).toBe('26001')
    expect(parsed.students[1].regNo).toBe('26002')
    // Year-scoped months detected properly from 2026 & 2025 sheets
    expect(parsed.meta.monthsDetected).toContain('February 2026')
    expect(parsed.meta.monthsDetected).toContain('November 2025')
    // Marks linked properly from Result Guazette
    expect(parsed.marks.some((m) => m.studentId === '26001' && m.subject === 'English' && m.written === 88)).toBe(true)
  })

  it('deduplicates repeated monthly Fee Entry rows and parses 2-row merged & numeric Excel date month headers', () => {
    const wb = XLSX.utils.book_new()

    // Fee Entry has repeated monthly rows for the same 2 students plus a Total row & formula-error blank row
    const feeEntrySheet = XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', 'Family ID', 'Month', 'Monthly Fee', 'Received'],
      ['Ali Raza', 'Muhammad Imran', 'One', 'F0001', 'April 2026', '1500', '1500'],
      ['Ali Raza', 'Muhammad Imran', 'One', 'F0001', 'May 2026', '1500', '1000'],
      ['Ayesha Noor', 'Noor Ahmad', 'Two', 'F0002', 'April 2026', '1600', '1600'],
      ['Ayesha Noor', 'Noor Ahmad', 'Two', 'F0002', 'May 2026', '1600', '0'],
      ['Grand Total', '', '', '', '', '6200', '4100'],
      ['0', '#N/A', '', '', '', '', ''],
    ])
    XLSX.utils.book_append_sheet(wb, feeEntrySheet, 'Fee Entry')

    // Yearly 2026 sheet uses 2-row merged headers ("June 2026" merged over Fee/Paid/Bal) and vertical-merged Name/Father
    const sheet2026 = XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', 'June 2026', '', '', 'July 2026', '', ''],
      ['', '', '', 'Fee', 'Paid', 'Bal', 'Fee', 'Paid', 'Bal'],
      ['Ali Raza', 'S/O M. Imran', 'One', '1500', '1500', '0', '1500', '1500', '0'],
      ['Ayesha Noor', 'Mr. Noor Ahmad', 'Two', '1600', '800', '800', '1600', '0', '1600'],
    ])
    sheet2026['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
      { s: { r: 0, c: 3 }, e: { r: 0, c: 5 } },
      { s: { r: 0, c: 6 }, e: { r: 0, c: 8 } },
    ]
    XLSX.utils.book_append_sheet(wb, sheet2026, '2026')

    // Yearly 2025 sheet uses Excel numeric date headers (8/1/25, 9/1/25) + bare collection cells
    const sheet2025 = XLSX.utils.aoa_to_sheet([
      ['Name', 'Father', 'Class', '8/1/25', '9/1/25'],
      ['Ali Raza', 'Muhammad Imran', 'Prep', '1400', '1400'],
    ])
    XLSX.utils.book_append_sheet(wb, sheet2025, '2025')

    // Result Guazette provides canonical Reg Nos
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg. No.', 'Name', 'Father', 'Class', 'English Written'],
      ['26001', 'Ali Raza', 'M. Imran', 'One', '90'],
      ['26002', 'Ayesha Noor', 'Noor Ahmad', 'Two', '85'],
    ]), 'Result Guazette')

    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const parsed = parseFullWorkbook(buffer)

    // Exact 2 unique students even though Fee Entry had 4 fee rows + total + blank
    expect(parsed.students).toHaveLength(2)
    expect(parsed.students.map((s) => s.regNo).sort()).toEqual(['26001', '26002'])

    // Multi-month bills preserved from BOTH Fee Entry (Apr/May 2026), 2-row merged 2026 (Jun/Jul 2026), AND numeric-date 2025 (Aug/Sep 2025)
    expect(parsed.meta.monthsDetected).toEqual(
      expect.arrayContaining(['April 2026', 'May 2026', 'June 2026', 'July 2026', 'August 2025', 'September 2025']),
    )
    expect(parsed.bills.find((b) => b.studentId === '26001' && b.month === 'April 2026').paymentStatus).toBe('Paid')
    expect(parsed.bills.find((b) => b.studentId === '26001' && b.month === 'May 2026').received).toBe(1000)
    expect(parsed.bills.find((b) => b.studentId === '26002' && b.month === 'June 2026').remaining).toBe(800)
    expect(parsed.bills.find((b) => b.studentId === '26001' && b.month === 'August 2025').paymentStatus).toBe('Paid')
    expect(parsed.payments.filter((p) => p.studentId === '26001').length).toBeGreaterThanOrEqual(6)
  })

  it('integrates ONLY active 2026 data (2026 master MAR..FEB, Nov Fee Entry, Result Guazette) and excludes historical/helper sheets', () => {
    const wb = XLSX.utils.book_new()

    // Master "2026" sheet with 2-row 6-subcolumn MAR..FEB headers, separator cols, Prv/Next Year Arrs, blank & total rows, and an inactive Left row
    const aoa2026 = [
      [
        'Status', 'Registration Number', 'Name', 'Gender', "Father's Name", 'Family ID',
        'Class', 'Next Class', 'Fee', 'Discount', 'Final Fee', 'Prv Year Arrs', '---',
        'MAR', '', '', '', '', '',
        'NOV', '', '', '', '', '',
        'JAN', '', '', '', '', '',
        'FEB', '', '', '', '', '',
        'Next Year Arrs',
      ],
      [
        '', '', '', '', '', '',
        '', '', '', '', '', '', '',
        'Arrears', 'Fee', 'Total', 'Received', 'Date', 'Comment',
        'Arrears', 'Fee', 'Total', 'Received', 'Date', 'Comment',
        'Arrears', 'Fee', 'Total', 'Received', 'Date', 'Comment',
        'Arrears', 'Fee', 'Total', 'Received', 'Date', 'Comment',
        '',
      ],
      [
        'Active', '26001', 'Zainab Ali', 'Female', 'Ali Raza', 'F0101',
        'PGJ', 'PGS', '2000', '500', '1500', '300', '',
        '300', '1500', '1800', '1800', '2026-03-10', 'Opening cleared',
        '0', '1500', '1500', '0', '', '',
        '0', '1500', '1500', '0', '', '',
        '0', '1500', '1500', '0', '', '',
        '0',
      ],
      [
        'Active', '26002', 'Hamza Tariq', 'Male', 'Tariq Mahmood', 'F0102',
        'Ten', 'Passed Out', '3000', '0', '3000', '0', '',
        '0', '3000', '3000', '3000', '2026-03-12', 'Paid cash',
        '0', '3000', '3000', '1000', '2026-11-05', 'First installment',
        '0', '3000', '3000', '0', '', '',
        '0', '3000', '3000', '0', '', '',
        '2000',
      ],
      [
        'Left', '26099', 'Former Student', 'Male', 'Salman', 'F0199',
        'One', 'Two', '1800', '0', '1800', '500', '',
        '500', '1800', '2300', '0', '', '',
        '0', '0', '0', '0', '', '',
        '0', '0', '0', '0', '', '',
        '0', '0', '0', '0', '', '',
        '2300',
      ],
      ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
      ['Grand Total', '', '', '', '', '', '', '', '6800', '500', '6300', '800', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ]
    const ws2026 = XLSX.utils.aoa_to_sheet(aoa2026)
    ws2026['!merges'] = [
      { s: { r: 0, c: 13 }, e: { r: 0, c: 18 } },
      { s: { r: 0, c: 19 }, e: { r: 0, c: 24 } },
      { s: { r: 0, c: 25 }, e: { r: 0, c: 30 } },
      { s: { r: 0, c: 31 }, e: { r: 0, c: 36 } },
    ]
    XLSX.utils.book_append_sheet(wb, ws2026, '2026')

    // Historical years (MUST be excluded in active_2026)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Registration Number', 'Name', "Father's Name", 'Class', 'Mar', 'Apr'],
      ['25001', 'Old 2025 Kid', 'Kamran', 'Nursery', '1200', '1200'],
    ]), '2025')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Registration Number', 'Name', 'Class', 'Fee'],
      ['24001', 'Old 2024 Kid', 'KG', '1100'],
    ]), '2024')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Registration Number', 'Name', 'Class', 'Fee'],
      ['23001', 'Old 2023 Kid', 'One', '1000'],
    ]), '2023')

    // Nov 2026 "Fee Entry" dated 2026-11-20 (adds Nov collection to 26001 and 26002, excludes non-2026 kid)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Date', 'Reg. No.', 'Name', "Father's Name", 'Family ID', 'Class', 'Received', 'Comment'],
      ['2026-11-20', '26001', 'Zainab Ali', 'Ali Raza', 'F0101', 'PGJ', '1500', 'Nov fee cleared on counter'],
      ['2026-11-20', '26002', 'Hamza Tariq', 'Tariq Mahmood', 'F0102', 'Ten', '2000', 'Remaining Nov balance'],
      ['2026-11-20', '25001', 'Old 2025 Kid', 'Kamran', 'F0055', 'Nursery', '1200', 'Should not pollute 2026'],
    ]), 'Fee Entry')

    // "Result Guazette" linked to active 2026 students with subject marks, %, total/800, grade, position, remarks, promoted class
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Reg. No.', 'Name', "Father's Name", 'Class', '---', 'English Written', 'English Oral', 'English Total', 'English %', 'Math Written', 'Total', 'Max Marks', 'Percentage', 'Grade', 'Class Position', 'Remarks', 'Promoted Class'],
      ['26001', 'Zainab Ali', 'Ali Raza', 'PGJ', '', '80', '40', '120', '80', '90', '680', '800', '85%', 'A+', '1st', 'Excellent', 'PGS'],
      ['26002', 'Hamza Tariq', 'Tariq Mahmood', 'Ten', '', '70', '30', '100', '66.7', '75', '600', '800', '75%', 'B+', '3rd', 'Pass', 'Graduated'],
      ['26099', 'Former Student', 'Salman', 'One', '', '50', '20', '70', '46.7', '40', '400', '800', '50%', 'C', '10th', 'Left', ''],
    ]), 'Result Guazette')

    // Helper / extra tabs (MUST be excluded)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Class', 'Monthly Fee'],
      ['PGJ', '2000'],
      ['Ten', '3000'],
    ]), 'Fee')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Class', 'Total Students', 'Pass', 'Fail'],
      ['PGJ', '20', '20', '0'],
    ]), 'Class Result')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Class', 'Topper', 'Max'],
      ['PGJ', 'Zainab Ali', '680'],
    ]), 'Class Position Calc')

    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const inspection = inspectWorkbook(buffer)

    expect(inspection.isActive2026Profile).toBe(true)
    expect(inspection.importScope).toBe(IMPORT_SCOPE.ACTIVE_2026)
    expect(inspection.sheetRoles['2026'].role).toBe('students')
    expect(inspection.sheetRoles['Fee Entry'].role).toBe('fee_history')
    expect(inspection.sheetRoles['Result Guazette'].role).toBe('results')
    expect(inspection.sheetRoles['2025'].role).toBe('ignore')
    expect(inspection.sheetRoles['2024'].role).toBe('ignore')
    expect(inspection.sheetRoles['2023'].role).toBe('ignore')
    expect(inspection.sheetRoles['Fee'].role).toBe('ignore')
    expect(inspection.sheetRoles['Class Result'].role).toBe('ignore')
    expect(inspection.sheetRoles['Class Position Calc'].role).toBe('ignore')

    const hookCalls = []
    const parsed = parseFullWorkbook(buffer, {
      hooks: createWorkbook2026Hooks({
        afterParse2026Student: (s) => {
          hookCalls.push(s.regNo)
          return s
        },
      }),
    })

    // Only the 2 active 2026 students imported (no 26099 Left, no 25001/24001/23001, no Grand Total, no duplicates from Fee Entry/Gazette)
    expect(parsed.students).toHaveLength(2)
    expect(parsed.students.map((s) => s.regNo)).toEqual(['26001', '26002'])
    expect(hookCalls).toEqual(['26001', '26002'])
    expect(parsed.meta.excludedInactiveCount).toBe(1)
    expect(parsed.meta.uniqueFamiliesCount).toBe(2)
    expect(parsed.meta.excludedSheets).toEqual(
      expect.arrayContaining(['2025', '2024', '2023', 'Fee', 'Class Result', 'Class Position Calc']),
    )

    // Master 2026 fields + Gazette enrichment + smart Discount Rs 500 normalization
    const zainab = parsed.students.find((s) => s.regNo === '26001')
    expect(zainab.className).toBe('PGJ')
    expect(zainab.nextClass).toBe('PGS')
    expect(zainab.finalFee).toBe(1500)
    expect(zainab.discountAmount).toBe(500)
    expect(zainab.discountPercent).toBe(25)
    expect(zainab.previousYearArrears).toBe(300)
    expect(zainab.nextYearArrears).toBe(0)
    expect(zainab.gazetteTotal).toBe(680)
    expect(zainab.gazetteMaxMarks).toBe(800)
    expect(zainab.gazettePercentage).toBe(85)
    expect(zainab.gazetteGrade).toBe('A+')
    expect(zainab.gazettePosition).toBe('1st')
    expect(zainab.gazetteRemarks).toBe('Excellent')
    expect(zainab.promotedClass).toBe('PGS')

    // MAR 2026..FEB 2027 cycle resolution (JAN & FEB after MAR/NOV belong to 2027) + Comment field
    expect(parsed.meta.monthsDetected).toEqual(
      expect.arrayContaining(['March 2026', 'November 2026', 'January 2027', 'February 2027']),
    )
    expect(parsed.meta.monthsDetected).not.toContain('January 2026')
    expect(parsed.meta.monthsDetected).not.toContain('March 2025')

    const marZainab = parsed.bills.find((b) => b.studentId === '26001' && b.month === 'March 2026')
    expect(marZainab.arrears).toBe(300)
    expect(marZainab.received).toBe(1800)
    expect(marZainab.comment).toBe('Opening cleared')

    // Nov 2026 Fee Entry aligned to active students without creating 25001 orphan bill
    const novZainab = parsed.bills.find((b) => b.studentId === '26001' && b.month === 'November 2026')
    expect(novZainab.received).toBe(1500)
    expect(novZainab.paymentStatus).toBe('Paid')
    expect(novZainab.paymentDate).toBe('2026-11-20')
    expect(novZainab.comment).toBe('Nov fee cleared on counter')

    const novHamza = parsed.bills.find((b) => b.studentId === '26002' && b.month === 'November 2026')
    expect(novHamza.received).toBe(2000)
    expect(parsed.bills.some((b) => b.studentId === '25001')).toBe(false)

    // Result Guazette marks linked strictly to active 2026 students with subject totals & percentages
    const engZainab = parsed.marks.find((m) => m.studentId === '26001' && m.subject === 'English')
    expect(engZainab.written).toBe(80)
    expect(engZainab.oral).toBe(40)
    expect(engZainab.total).toBe(120)
    expect(engZainab.subjectPercent).toBe(80)
    expect(parsed.marks.some((m) => m.studentId === '26099')).toBe(false)
  })
})

describe('auth preservation, settings sync, and registration numbering regressions', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    vi.stubGlobal('window', { addEventListener: vi.fn(), dispatchEvent: vi.fn() })
    vi.stubGlobal('navigator', { onLine: true })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('does not seed hardcoded passwords on LocalAdapter.initialize() and never overwrites custom Admin passwords', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()
    expect(getLocalAuth().initialized).toBe(false)

    await initializeFirstRunPasswords({
      ownerName: 'Principal',
      ownerPassword: 'my-secret-owner-pw',
      adminName: 'Clerk',
      adminPassword: 'my-secret-admin-pw',
    })

    const reloaded = new LocalAdapter()
    await reloaded.initialize()
    await expect(reloaded.login('Clerk', 'my-secret-admin-pw', 'Admin')).resolves.toMatchObject({ role: 'Admin', name: 'Clerk' })
    await expect(reloaded.login('Clerk', 'rizwan@1234', 'Admin')).rejects.toThrow()
    await expect(reloaded.login('Principal', 'my-secret-owner-pw', 'Admin')).rejects.toThrow()
  })

  it('persists settings & class edits across SheetsAdapter devices via server sync', async () => {
    const serverState = {
      students: [{ id: '26001', regNo: '26001', name: 'Hina', fatherName: 'Tariq', familyId: 'F0001', className: 'Ten', sex: 'Female', status: 'Active' }],
      families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Tariq' }],
      bills: [{ id: '26001-January-2027', studentId: '26001', month: 'January 2027', totalPayable: 2000, received: 0, remaining: 2000 }],
      marks: [],
      payments: [],
      history: [],
      settings: { schoolName: 'Updated School', passPercentage: 45 },
    }
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body)
      if (body.action === 'login') return { ok: true, json: async () => ({ ok: true, data: { token: 'tok-1', name: 'Principal', role: 'Owner' } }) }
      if (body.action === 'saveSettings') {
        serverState.settings = { ...serverState.settings, ...body.data.settings }
        return { ok: true, json: async () => ({ ok: true, data: serverState.settings }) }
      }
      if (body.action === 'saveStudent') {
        serverState.students[0] = { ...serverState.students[0], ...body.data.student }
        return { ok: true, json: async () => ({ ok: true, data: serverState.students[0] }) }
      }
      if (body.action === 'getAllData') {
        return { ok: true, json: async () => ({ ok: true, data: serverState }) }
      }
      return { ok: true, json: async () => ({ ok: true, data: {} }) }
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
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body)
      calls.push(body)
      if (body.action === 'recordPayment') {
        return { ok: true, json: async () => ({ ok: true, data: { id: '26001-December-2026', received: 10, remaining: 1490, paymentStatus: 'Partial' } }) }
      }
      if (body.action === 'recalculateBills') {
        return { ok: true, json: async () => ({ ok: true, data: { updated: 14, month: 'December 2026' } }) }
      }
      if (body.action === 'carryOverpaymentForward') {
        return { ok: true, json: async () => ({ ok: true, data: { credit: body.data.credit } }) }
      }
      return { ok: true, json: async () => ({ ok: true, data: {} }) }
    }))

    const sheets = new SheetsAdapter('https://script.google.com/macros/s/test/exec')
    sheets.memory = {
      students: [{ id: '26001', regNo: '26001', name: 'Ayesha', familyId: 'F0001', className: 'One', status: 'Active' }],
      families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Tariq' }],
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
    }, 'Rizwan')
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

  it('detects Google ServiceLogin access blocks and Owner/Admin readiness in SheetsAdapter.checkConnection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://accounts.google.com/ServiceLogin?continue=...',
      headers: { get: () => 'text/html' },
      json: async () => ({}),
    }))
    const blocked = await new SheetsAdapter('https://script.google.com/macros/s/test/exec').checkConnection()
    expect(blocked.connected).toBe(false)
    expect(blocked.accessError).toBe(true)
    expect(blocked.message).toMatch(/Only myself|Anyone/i)

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://script.googleusercontent.com/macros/echo',
      headers: { get: () => 'application/json' },
      json: async () => ({ ok: true, version: '2.0.0', sheetsReady: true, hasOwner: true, hasAdmin: false }),
    }))
    const ready = await new SheetsAdapter('https://script.google.com/macros/s/test/exec').checkConnection()
    expect(ready).toMatchObject({
      connected: true,
      version: '2.0.0',
      sheetsReady: true,
      hasOwner: true,
      hasAdmin: false,
    })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({
      ok: true,
      url: 'https://accounts.google.com/ServiceLogin',
      headers: { get: () => 'text/html' },
      json: async () => { throw new SyntaxError('Unexpected token <') },
    }))
    await expect(
      new SheetsAdapter('https://script.google.com/macros/s/test/exec').login('Rizwan', 'secret12', 'Owner')
    ).rejects.toThrow(/Anyone/i)
  })

  it('flags wide multi-month single-sheet workbooks for multi-month import and preserves prior arrears across months', () => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Status', 'Reg. No.', 'Name', 'Gender', "Father's Name", 'Family ID', 'Class', 'Fee', 'NOV Arrears', 'NOV Fee', 'NOV Total', 'NOV Received', 'DEC Arrears', 'DEC Fee', 'DEC Total', 'DEC Received'],
      ['Active', '25021', 'Muhammad Rajab', 'Male', 'Muhammad Shoiab', 'F0226', 'PGJ', 1200, 2900, 1200, 4100, 0, 4100, 1200, 5300, 0],
    ]), '2026')
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const inspection = inspectWorkbook(buffer)
    expect(inspection.hasMultiSheetData).toBe(true)

    const parsed = parseFullWorkbook(buffer)
    expect(parsed.students).toHaveLength(1)
    expect(parsed.bills.find((b) => b.regNo === '25021' && b.month === 'November 2026')).toMatchObject({
      arrears: 2900,
      tuition: 1200,
      totalPayable: 4100,
    })
    expect(parsed.bills.find((b) => b.regNo === '25021' && b.month === 'December 2026')).toMatchObject({
      arrears: 4100,
      tuition: 1200,
      totalPayable: 5300,
    })
  })
})

