import * as XLSX from 'xlsx'
import { calculateFamilyBills, createDefaultSubjectsByClass, DEFAULT_FEE_RATES, DEFAULT_SETTINGS, getPaymentStatus, nextAcademicYear } from '../lib/fees.js'
import { authenticateLocalUser, updateLocalPassword } from '../lib/auth.js'

const STORAGE_KEY = 'ams-school-data-v3'
export const CURRENT_SCHEMA_VERSION = 4
const SAMPLE_PATH = '/AMS_Dummy_Data.xlsx'
const environment = import.meta.env || {}

export const initialState = () => ({
  _schemaVersion: CURRENT_SCHEMA_VERSION,
  students: [],
  families: [],
  bills: [],
  marks: [],
  payments: [],
  history: [],
  subjects: [],
  settings: structuredClone(DEFAULT_SETTINGS),
  initialized: false,
})

export function migrateAndValidateState(raw) {
  if (!raw || typeof raw !== 'object') {
    return initialState()
  }

  const version = Number(raw._schemaVersion || raw.schemaVersion || 1)
  let state = structuredClone(raw)

  if (version < 2) {
    state.students = Array.isArray(state.students) ? state.students : []
    state.bills = Array.isArray(state.bills) ? state.bills : []
    state.marks = Array.isArray(state.marks) ? state.marks : []
    state.payments = Array.isArray(state.payments) ? state.payments : []
    state.history = Array.isArray(state.history) ? state.history : []
    state.families = Array.isArray(state.families) ? state.families : []
    state.settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) }
  }

  if (version < 3) {
    if (!state.settings) state.settings = structuredClone(DEFAULT_SETTINGS)
    state.settings = {
      ...DEFAULT_SETTINGS,
      ...state.settings,
      subjectsByClass: state.settings.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass || createDefaultSubjectsByClass(),
      classAcademicYears: state.settings.classAcademicYears || DEFAULT_SETTINGS.classAcademicYears || {},
      grades: state.settings.grades || DEFAULT_SETTINGS.grades,
      termNames: state.settings.termNames || DEFAULT_SETTINGS.termNames,
      feeRates: { ...DEFAULT_FEE_RATES, ...(state.settings.feeRates || {}) },
    }
  }

  if (version < 4) {
    const defaultYear = state.settings?.sessionLabel || state.settings?.session || '2026-27'
    state.marks = (state.marks || []).map((mark) => ({
      ...mark,
      session: String(mark.session || state.settings?.classAcademicYears?.[mark.className] || defaultYear),
      className: String(mark.className || 'General'),
      term: String(mark.term || 'Final'),
      written: mark.written === undefined ? 0 : Number(mark.written || 0),
      oral: mark.oral === undefined ? 0 : Number(mark.oral || 0),
    }))

    state.students = (state.students || []).map((student, idx) => ({
      ...student,
      id: String(student.id || student.regNo || idx + 1),
      regNo: String(student.regNo || student.id || idx + 1),
      name: String(student.name || `Student ${idx + 1}`),
      sex: student.sex || 'Male',
      className: String(student.className || 'General'),
      status: student.status || 'Active',
      rollNo: String(student.rollNo || idx + 1),
      familyId: String(student.familyId || `F${String(idx + 1).padStart(4, '0')}`),
      fatherName: String(student.fatherName || ''),
    }))
  }

  state._schemaVersion = CURRENT_SCHEMA_VERSION

  state.settings = {
    ...DEFAULT_SETTINGS,
    ...(state.settings || {}),
    subjectsByClass: state.settings?.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass || createDefaultSubjectsByClass(),
    classAcademicYears: state.settings?.classAcademicYears || DEFAULT_SETTINGS.classAcademicYears || {},
    grades: state.settings?.grades || DEFAULT_SETTINGS.grades,
    termNames: state.settings?.termNames || DEFAULT_SETTINGS.termNames,
    feeRates: { ...DEFAULT_FEE_RATES, ...(state.settings?.feeRates || {}) },
  }

  const defaultSession = state.settings.sessionLabel || state.settings.session || '2026-27'

  state.students = (state.students || []).map((student, idx) => ({
    id: String(student.id || student.regNo || idx + 1),
    regNo: String(student.regNo || student.id || idx + 1),
    name: String(student.name || `Student ${idx + 1}`),
    sex: student.sex || 'Male',
    fatherName: String(student.fatherName || ''),
    familyId: String(student.familyId || ''),
    className: String(student.className || 'Nursery'),
    rollNo: String(student.rollNo || ''),
    status: student.status || 'Active',
    discountPercent: Number(student.discountPercent || 0),
    classFee: Number(student.classFee || state.settings?.feeRates?.[student.className] || 0),
    admissionDate: student.admissionDate || `${new Date().getFullYear()}-04-01`,
  }))

  state.marks = (state.marks || []).map((m) => ({
    ...m,
    session: String(m.session || state.settings.classAcademicYears?.[m.className] || defaultSession),
    className: String(m.className || 'General'),
    term: String(m.term || 'Final'),
  }))

  state.bills = Array.isArray(state.bills) ? state.bills : []
  state.payments = Array.isArray(state.payments) ? state.payments : []
  state.history = Array.isArray(state.history) ? state.history : []
  state.families = Array.isArray(state.families) ? state.families : []

  return state
}

const numeric = (value) => {
  const parsed = Number(String(value ?? '').replace(/[,%\s]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

function formatFamilyId(format, serial) {
  const pattern = String(format || 'F####')
  const hashes = pattern.match(/#+/)
  if (!hashes) throw new Error('Family ID format must contain at least one # placeholder.')
  return pattern.replace(hashes[0], String(serial).padStart(hashes[0].length, '0'))
}

function normalizeStudent(row, index) {
  const student = Object.fromEntries(Object.entries(row).map(([key, value]) => [
    key.toLowerCase().replace(/[^a-z0-9]/g, ''),
    value,
  ]))
  const regNo = String(student.regno || student.registrationno || student.studentid || index + 1)
  return {
    id: regNo,
    regNo,
    name: student.name || `Student ${regNo}`,
    sex: student.sex || 'Male',
    fatherName: student.fathersname || student.fathername || '',
    familyId: student.familyid || '',
    className: student.class || student.classname || '',
    classId: student.classid || '',
    rollNo: student.rollno || '',
    status: /left|passed/i.test(String(student.status || '')) ? student.status : 'Active',
    exemptionStatus: student.exemptionstatus || (/no fee|orphan|staff child/i.test(String(student.status || '')) ? student.status : ''),
    discountPercent: numeric(student.discount ?? student.discountpercent),
    admissionDate: student.admissiondate || '',
    classFee: numeric(student.classfee ?? student.tuition),
    discountedFee: numeric(student.discountedfee ?? student.discountedtuition ?? student.classfee),
    paperFund: numeric(student.paperfund),
    other: numeric(student.other),
    photoLink: student.photolink || '',
  }
}

export function parseWorkbook(buffer) {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const output = { students: [], bills: [], marks: [], settings: structuredClone(DEFAULT_SETTINGS), errors: [] }
  const feeSheetName = workbook.SheetNames.find((name) => /fee entry/i.test(name))
  const feeSheet = feeSheetName && workbook.Sheets[feeSheetName]
  if (feeSheet) {
    const rows = XLSX.utils.sheet_to_json(feeSheet, { defval: '', raw: false })
    output.students = rows
      .filter((row) => row.Name || row['Reg. No.'])
      .map(normalizeStudent)

    // Fill sensible defaults for seed records lacking roll numbers or admission dates
    const classCounters = {}
    output.students.forEach((student) => {
      const cls = student.className || 'General'
      classCounters[cls] = (classCounters[cls] || 0) + 1
      if (!student.rollNo) {
        student.rollNo = String(classCounters[cls])
      }
      if (!student.admissionDate) {
        const currentYear = new Date().getFullYear()
        const prefix = String(student.regNo || '').slice(0, 2)
        const year = /^\d{2}$/.test(prefix) ? 2000 + Number(prefix) : currentYear
        student.admissionDate = `${year}-04-01`
      }
    })
    const regIds = new Set()
    const duplicateIds = new Set()
    output.students.forEach((student) => {
      if (regIds.has(student.regNo)) duplicateIds.add(student.regNo)
      regIds.add(student.regNo)
    })
    output.students.forEach((student, index) => {
      if (!student.name || !student.regNo) output.errors.push({ row: index + 2, message: 'Student name and Reg. No. are required.' })
      if (!student.familyId) output.errors.push({ row: index + 2, message: 'Family ID is missing.' })
    })
    for (const regNo of duplicateIds) output.errors.push({ row: 'multiple', message: `Reg. No. ${regNo} appears more than once.` })
  } else {
    output.errors.push({ row: 1, message: 'No “Fee Entry” sheet was found. Check that this is the school workbook.' })
  }

  const ratesSheet = workbook.Sheets[workbook.SheetNames.find((name) => /fee structure/i.test(name))]
  if (ratesSheet) {
    const rows = XLSX.utils.sheet_to_json(ratesSheet, { defval: '', raw: false })
    for (const row of rows) {
      const values = Object.entries(row).map(([key, value]) => [key.toLowerCase(), value])
      const className = values.find(([key]) => key === 'class')?.[1]
      const rate = values.find(([key]) => /base tuition fee/.test(key))?.[1]
      if (className && Number.isFinite(numeric(rate))) output.settings.feeRates[className] = numeric(rate)
    }
  }
  const feeEntryRows = feeSheet ? XLSX.utils.sheet_to_json(feeSheet, { defval: '', raw: false }) : []
  const billingByRegNo = new Map(feeEntryRows.map((row) => {
    const data = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ''), value]))
    return [String(data.regno), data]
  }))
  const registerName = workbook.SheetNames.find((name) => /fee register/i.test(name))
  const registerRows = registerName ? XLSX.utils.sheet_to_json(workbook.Sheets[registerName], { header: 1, defval: '' }) : []
  const registerByRegNo = new Map()
  const familyPayments = new Map()
  for (const row of registerRows.slice(3)) {
    const studentLine = String(row[0] || '')
    if (studentLine.startsWith('*')) {
      const familyId = studentLine.match(/\[(F\d+)\]/i)?.[1]
      if (familyId) familyPayments.set(familyId, { received: numeric(row[4]), date: row[5] || '' })
      continue
    }
    const match = studentLine.match(/\[(\d+)\]\s*$/)
    if (match) registerByRegNo.set(match[1], { fee: numeric(row[1]), arrears: numeric(row[2]), total: numeric(row[3]), received: numeric(row[4]), date: row[5] || '' })
  }
  for (const student of output.students) {
    const familyPayment = familyPayments.get(student.familyId)
    if (!familyPayment?.received) continue
    const siblings = output.students
      .filter((sibling) => sibling.familyId === student.familyId)
      .sort((a, b) => a.regNo.localeCompare(b.regNo, undefined, { numeric: true }))
    if (siblings[0]?.id !== student.id) continue
    let remainingPayment = familyPayment.received
    for (const sibling of siblings) {
      const childBill = registerByRegNo.get(sibling.regNo)
      if (!childBill) continue
      const allocation = Math.min(remainingPayment, Math.max(0, childBill.total - childBill.received))
      childBill.received += allocation
      childBill.date = familyPayment.date
      remainingPayment -= allocation
      if (remainingPayment <= 0) break
    }
  }
  const defaultDate = new Date()
  const defaultYear = defaultDate.getFullYear()
  const defaultMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(defaultDate)
  const defaultMonthKey = defaultMonth.replace(/\s+/g, '-')

  output.payments = output.students.flatMap((student) => {
    const payment = registerByRegNo.get(student.regNo)
    if (!payment?.received) return []
    const date = /^\d{1,2}\s+[a-z]{3,}/i.test(String(payment.date))
      ? new Date(`${payment.date} ${defaultYear}`).toISOString().slice(0, 10)
      : payment.date
    return [{
      id: `${student.id}-${defaultMonthKey}-imported-payment`,
      studentId: student.id,
      familyId: student.familyId,
      month: defaultMonth,
      amount: payment.received,
      date,
    }]
  })
  const resultName = workbook.SheetNames.find((name) => /result gazette/i.test(name))
  const resultRows = resultName ? XLSX.utils.sheet_to_json(workbook.Sheets[resultName], { defval: '', raw: false }) : []
  output.marks = resultRows.flatMap((row) => {
    const data = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ''), value]))
    const id = String(data.regno || '')
    const student = output.students.find((item) => item.regNo === id)
    if (!student) return []
    const subjects = [
      ['English', 'englishw100', 'englisho50'], ['Mathematics', 'mathw100', 'matho50'],
      ['Urdu', 'urduw100', 'urduo50'], ['Islamic Studies', 'islamicstudiesw100', 'islamicstudieso50'],
      ['Science', 'sciencew100', 'scienceo50'], ['Social Studies', 'socialstudiesw100', 'socialstudieso50'],
    ]
    return subjects.map(([subject, writtenKey, oralKey]) => ({
      id: `${id}-Final-${subject}`,
      studentId: id,
      className: student.className,
      term: 'Final',
      subject,
      written: Number(data[writtenKey] || 0),
      oral: Number(data[oralKey] || 0),
      maxWritten: 100,
      maxOral: 50,
    }))
  })
  output.settings.subjectsByClass = createDefaultSubjectsByClass()
  const resultsByRegNo = new Map(resultRows.map((row) => {
    const data = Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ''), value]))
    return [String(data.regno), data]
  }))
  const orderedByFamily = new Map()
  for (const student of output.students) {
    if (!orderedByFamily.has(student.familyId)) orderedByFamily.set(student.familyId, [])
    orderedByFamily.get(student.familyId).push(student)
  }
  for (const family of orderedByFamily.values()) family.sort((a, b) => a.regNo.localeCompare(b.regNo, undefined, { numeric: true }))
  output.bills = output.students.map((student) => {
    const family = orderedByFamily.get(student.familyId) || []
    const siblingDiscountApplied = family.indexOf(student) === 2
    const row = billingByRegNo.get(student.regNo) || {}
    const previous = registerByRegNo.get(student.regNo) || {}
    const result = resultsByRegNo.get(student.regNo)
    const noFee = /no fee|orphan|staff child/i.test(student.exemptionStatus)
    const tuition = numeric(row.classfee || student.classFee)
    const siblingDiscount = siblingDiscountApplied ? Math.round(tuition * 0.5) : Math.round(tuition * numeric(row.discount) / 100)
    const feeTotal = numeric(row.finalfee)
    const totalPayable = previous.total || feeTotal
    const received = Math.min(totalPayable, previous.received || 0)
    return {
      id: `${student.id}-${defaultMonthKey}`,
      studentId: student.id,
      month: defaultMonth,
      tuition,
      siblingDiscount,
      siblingDiscountApplied,
      paperFund: numeric(row.paperfund),
      examFee: 0,
      other: numeric(row.other),
      arrears: previous.arrears || 0,
      totalPayable,
      received,
      remaining: Math.max(0, totalPayable - received),
      paymentStatus: noFee ? 'No Fee' : received === totalPayable ? 'Paid' : received ? 'Partial' : 'Unpaid',
      noFee,
      importedMarksTotal: result?.total || 0,
      importedMarksPercentage: result?.percentage || 0,
      importedMarksGrade: result?.grade || '',
      importedMarksPosition: result?.classposition || 0,
      paymentDate: previous.date || '',
    }
  })
  return output
}

export function assignMissingFamilyIds(data) {
  let nextNumber = data.students.reduce((largest, student) => Math.max(largest, Number(String(student.familyId || '').replace(/\D/g, '')) || 0), 0)
  const knownFamilies = new Map()
  for (const student of data.students) {
    const father = String(student.fatherName || '').trim().toLowerCase()
    if (father && student.familyId && !knownFamilies.has(father)) knownFamilies.set(father, student.familyId)
  }
  const students = data.students.map((student) => {
    if (student.familyId) return student
    const father = String(student.fatherName || '').trim().toLowerCase()
    if (!father) return student
    let familyId = knownFamilies.get(father)
    if (!familyId) {
      nextNumber += 1
      familyId = formatFamilyId(data.settings?.familyIdFormat, nextNumber)
      knownFamilies.set(father, familyId)
    }
    return { ...student, familyId }
  })
  return {
    ...data,
    students,
    errors: data.errors.filter((error) => error.message !== 'Family ID is missing.'),
  }
}

export class LocalAdapter {
  constructor() {
    this.memory = null
  }

  async initialize() {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        this.memory = migrateAndValidateState(parsed)
        return this.memory
      } catch (err) {
        console.warn('Could not parse stored data, reloading from sample...', err)
      }
    }

    // Check older keys for migration if primary key is not found
    const legacyKeys = ['ams-school-data-v2', 'ams-school-data']
    for (const legacyKey of legacyKeys) {
      const legacyStored = localStorage.getItem(legacyKey)
      if (legacyStored) {
        try {
          const parsed = JSON.parse(legacyStored)
          this.memory = migrateAndValidateState(parsed)
          await this.persist()
          return this.memory
        } catch {
          // ignore corrupted legacy key
        }
      }
    }

    this.memory = initialState()
    try {
      const response = await fetch(SAMPLE_PATH)
      if (response.ok) {
        const imported = parseWorkbook(await response.arrayBuffer())
        this.memory = migrateAndValidateState({
          ...this.memory,
          ...imported,
          initialized: true,
        })
      }
    } catch (error) {
      console.warn('Sample workbook could not be loaded. You can import it from Excel Import.', error)
    }
    await this.persist()
    return this.memory
  }

  async resetLocalData() {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem('ams-school-data-v2')
    localStorage.removeItem('ams-school-data')
    this.memory = null
    return this.initialize()
  }

  async persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.memory))
    return this.memory
  }

  async getState() {
    if (!this.memory) await this.initialize()
    return structuredClone(this.memory)
  }

  async login(name, password, role) {
    const account = await authenticateLocalUser(role, password)
    return { ...account, name: name || account.name }
  }

  async changePassword({ actorRole = 'Owner', targetRole, currentPassword, newPassword }) {
    return updateLocalPassword({ actorRole, targetRole, currentPassword, newPassword })
  }

  async save(collection, record, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const rows = this.memory[collection]
    if (!Array.isArray(rows)) throw new Error(`Unknown school data collection: ${collection}`)
    const id = String(record.id || record.regNo || record.studentId || record.ledgerId || crypto.randomUUID())
    const index = rows.findIndex((item) => String(item.id || item.regNo || item.studentId || item.ledgerId) === id)
    const oldValue = index < 0 ? null : rows[index]
    const next = { ...record, id, updatedAt: new Date().toISOString() }
    if (index < 0) rows.push(next)
    else rows[index] = next
    this.recordHistory({ user, action: index < 0 ? 'Created' : 'Updated', record: `${collection}/${id}`, oldValue, newValue: next })
    await this.persist()
    return next
  }

  async saveStudent(student, user = 'Admin', mode = 'update') {
    if (!this.memory) await this.initialize()
    const name = String(student.name || student.Name || '').trim()
    const regNo = String(student.regNo || student.Student_ID || student.id || '').trim()
    const fatherName = String(student.fatherName || student.Father_Name || '').trim()
    const className = String(student.className || student.Class || '').trim()
    const sex = String(student.sex || student.Sex || '').trim()
    if (!name || !regNo || !fatherName || !className || !sex) {
      throw new Error('Enter the student name, Reg. No., father’s name, class and sex.')
    }
    const existing = this.memory.students.find((item) => String(item.regNo || item.id) === regNo)
    if (existing && mode === 'create') throw new Error('That Reg. No. is already in use. Please choose a unique number.')
    const normalizedFather = fatherName.toLocaleLowerCase()
    const matchingFamily = this.memory.families.find((family) =>
      String(family.fatherName || '').trim().toLocaleLowerCase() === normalizedFather,
    )
    const matchingStudent = this.memory.students.find((item) =>
      String(item.fatherName || '').trim().toLocaleLowerCase() === normalizedFather,
    )
    let familyId = student.familyId || matchingFamily?.familyId || matchingStudent?.familyId
    if (!familyId) {
      const nextNumber = [...this.memory.students, ...this.memory.families].reduce((largest, item) =>
        Math.max(largest, Number(String(item.familyId || item.id || '').replace(/\D/g, '')) || 0), 0,
      ) + 1
      familyId = formatFamilyId(this.memory.settings.familyIdFormat, nextNumber)
      await this.save('families', { id: familyId, familyId, fatherName, createdOn: new Date().toISOString() }, user)
    }
    const existingRoll = existing && existing.className === className ? existing.rollNo : ''
    const nextRoll = this.memory.students
      .filter((item) => item.className === className && String(item.id) !== regNo)
      .reduce((maximum, item) => Math.max(maximum, Number(item.rollNo) || 0), 0) + 1
    return this.save('students', {
      ...student,
      id: regNo,
      regNo,
      name,
      fatherName,
      className,
      sex,
      familyId,
      rollNo: student.rollNo || existingRoll || String(nextRoll),
    }, user)
  }

  async generateBills({ month, className = '' }, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const previousDate = new Date(`${month} 1`)
    previousDate.setMonth(previousDate.getMonth() - 1)
    const previousMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(previousDate)
    const activeStudents = this.memory.students.filter((student) => (student.status || 'Active') === 'Active')
    const previousRemainingByStudent = Object.fromEntries(
      this.memory.bills
        .filter((bill) => bill.month === previousMonth)
        .map((bill) => [String(bill.studentId), bill.remaining]),
    )
    const calculated = calculateFamilyBills(activeStudents, {
      month,
      feeRates: this.memory.settings.feeRates || DEFAULT_FEE_RATES,
      settings: { ...DEFAULT_SETTINGS, ...this.memory.settings },
      previousRemainingByStudent,
    })
    let generated = 0
    const highestReceipt = this.memory.bills.reduce((highest, bill) =>
      Math.max(highest, Number(bill.receiptNo) || 0), 0,
    )
    let receiptCounter = Math.max(Number(this.memory.settings.receiptCounter) || 1, highestReceipt + 1)
    for (const student of activeStudents) {
      if (className && student.className !== className) continue
      const exists = this.memory.bills.some((bill) =>
        bill.month === month && String(bill.studentId) === String(student.id),
      )
      if (exists) continue
      const receiptNo = receiptCounter++
      this.memory.settings.receiptCounter = receiptCounter
      await this.save('bills', {
        ...calculated.get(String(student.id)),
        id: `${student.id}-${String(month).replace(/\s+/g, '-')}`,
        studentId: student.id,
        familyId: student.familyId,
        month,
        receiptNo,
      }, user)
      generated += 1
    }
    return { generated, month }
  }

  async setReceived(bill, amount, date, user = 'Admin') {
    const currentBill = this.memory?.bills?.find((entry) => String(entry.id) === String(bill.id)) || bill
    const received = Number(amount)
    if (!Number.isFinite(received) || received < 0) throw new Error('Enter an amount of zero or more.')
    if (received > Number(currentBill.totalPayable || 0)) throw new Error('Received cannot be greater than the bill total.')
    if (received < Number(currentBill.received || 0)) throw new Error('Received amounts cannot be reduced here. Contact the Owner to correct a payment.')
    const next = { ...currentBill, ...getPaymentStatus(currentBill.totalPayable, received), paymentDate: date || currentBill.paymentDate || '' }
    await this.save('bills', next, user)
    const difference = received - Number(currentBill.received || 0)
    if (difference > 0) {
      await this.save('payments', {
        id: crypto.randomUUID(),
        studentId: currentBill.studentId,
        month: currentBill.month,
        amount: difference,
        date: date || new Date().toISOString().slice(0, 10),
        receiptNo: currentBill.receiptNo || '',
      }, user)
    } else if (date && date !== currentBill.paymentDate) {
      const payments = this.memory.payments.filter((payment) =>
        String(payment.studentId) === String(currentBill.studentId) && payment.month === currentBill.month,
      )
      if (payments.length) {
        const payment = payments[payments.length - 1]
        await this.save('payments', { ...payment, date }, user)
      }
    }
    return next
  }

  async saveMarks(marks, user = 'Admin') {
    if (!this.memory) await this.initialize()
    if (!Array.isArray(marks) || marks.length === 0) throw new Error('There are no marks to save.')
    const prepared = marks.map((mark) => {
      const subject = this.memory.settings.subjectsByClass?.[mark.className]
        ?.find((item) => item.subject === mark.subject)
      if (!subject) throw new Error(`${mark.subject} is not configured for ${mark.className}.`)
      const written = Number(mark.written || 0)
      const oral = Number(mark.oral || 0)
      if (!mark.absent && (!Number.isFinite(written) || written < 0 || written > Number(subject.maxWritten))) {
        throw new Error(`${mark.subject} Written marks must be between 0 and ${subject.maxWritten}.`)
      }
      if (!mark.absent && (!Number.isFinite(oral) || oral < 0 || oral > Number(subject.maxOral))) {
        throw new Error(`${mark.subject} Oral marks must be between 0 and ${subject.maxOral}.`)
      }
      return {
        ...mark,
        maxWritten: Number(subject.maxWritten),
        maxOral: Number(subject.maxOral),
        written: mark.absent ? 0 : written,
        oral: mark.absent ? 0 : oral,
      }
    })
    const saved = []
    for (const mark of prepared) saved.push(await this.save('marks', mark, user))
    return saved
  }

  async setStudentStatus(id, status, reason = '', user = 'Admin', role = 'Admin') {
    if (!this.memory) await this.initialize()
    if (!['Admin', 'Owner'].includes(role)) throw new Error('Only an Admin or Owner can change a student’s status.')
    if (!['Active', 'Passed Out', 'Left School'].includes(status)) throw new Error('Choose Active, Passed Out or Left School.')
    if (status === 'Left School' && !String(reason).trim()) throw new Error('Enter a reason for leaving school.')
    const student = this.memory.students.find((item) => String(item.id || item.regNo) === String(id))
    if (!student) throw new Error('That student could not be found.')
    return this.save('students', {
      ...student,
      status,
      statusDate: new Date().toISOString().slice(0, 10),
      leavingReason: status === 'Left School' ? String(reason).trim() : '',
    }, user)
  }

  async removeStudent(id, user = 'Owner', role = 'Owner') {
    if (!this.memory) await this.initialize()
    if (role !== 'Owner') throw new Error('Only the Owner can permanently delete a student.')
    const index = this.memory.students.findIndex((student) => student.id === String(id))
    if (index < 0) throw new Error('That student could not be found.')
    const [student] = this.memory.students.splice(index, 1)
    this.recordHistory({ user, action: 'Deleted', record: `students/${id}`, oldValue: student, newValue: null })
    await this.persist()
    return student
  }

  async promoteClass({ fromClass, targetClass, heldIds = [], user = 'Admin', overrideDestination = false }) {
    if (!this.memory) await this.initialize()
    const studentsInClass = this.memory.students.filter(
      (s) => s.className === fromClass && (s.status || 'Active') === 'Active'
    )
    if (!studentsInClass.length) throw new Error(`No active students found in ${fromClass}.`)

    const isGraduating = !targetClass || targetClass === 'Passed Out'
    const settings = this.memory.settings || DEFAULT_SETTINGS
    const currentClassYear = settings.classAcademicYears?.[fromClass] || settings.sessionLabel || '2026-27'
    const nextYear = nextAcademicYear(currentClassYear)

    if (!isGraduating) {
      const destinationStudents = this.memory.students.filter(
        (s) => s.className === targetClass && (s.status || 'Active') === 'Active'
      )
      const destinationClassYear = settings.classAcademicYears?.[targetClass] || settings.sessionLabel || '2026-27'
      const destPromoted = Boolean(settings.classPromotions?.[targetClass])

      // If destination class still has active students from the same academic year and has not been promoted
      if (destinationStudents.length > 0 && destinationClassYear === currentClassYear && !destPromoted) {
        if (user !== 'Owner' && !overrideDestination) {
          throw new Error(`${targetClass} still has ${destinationStudents.length} students; promote ${targetClass} first.`)
        }
      }
    }

    this.memory.lastPromotionBackup = structuredClone(this.memory.students)
    try {
      localStorage.setItem('ams-last-promotion-backup', JSON.stringify(this.memory.lastPromotionBackup))
    } catch {}

    const targetClassStudents = isGraduating
      ? []
      : this.memory.students.filter((s) => s.className === targetClass && (s.status || 'Active') === 'Active')
    const existingTargetRolls = targetClassStudents
      .map((s) => Number(s.rollNo) || 0)
      .filter((n) => n > 0)
    let nextRollNo = existingTargetRolls.length ? Math.max(...existingTargetRolls) + 1 : 1

    const promoted = []
    const today = new Date().toISOString().slice(0, 10)
    const todayParts = today.split('-')
    const displayDate = todayParts.length === 3 ? `${todayParts[2]}/${todayParts[1]}/${todayParts[0]}` : today

    for (const student of studentsInClass) {
      if (heldIds.includes(String(student.id)) || heldIds.includes(String(student.regNo))) {
        continue
      }
      if (isGraduating) {
        const updated = {
          ...student,
          status: 'Passed Out',
          statusDate: today,
          academicYear: currentClassYear,
        }
        await this.save('students', updated, user)
        promoted.push(updated)
      } else {
        const updated = {
          ...student,
          className: targetClass,
          academicYear: nextYear,
          rollNo: String(nextRollNo++),
          classFee: settings.feeRates?.[targetClass] ?? DEFAULT_FEE_RATES[targetClass] ?? student.classFee,
          paperFund: settings.paperFundRates?.[targetClass] ?? settings.paperFundRate ?? 500,
          examFee: settings.examFeeRates?.[targetClass] ?? settings.examFeeRate ?? 0,
        }
        await this.save('students', updated, user)
        promoted.push(updated)
      }
    }

    // Update settings with new per-class academic year and promotion timestamp
    this.memory.settings = {
      ...settings,
      classAcademicYears: {
        ...(settings.classAcademicYears || {}),
        [fromClass]: nextYear,
      },
      classPromotions: {
        ...(settings.classPromotions || {}),
        [fromClass]: {
          promotedOn: displayDate,
          promotedAt: today,
          fromYear: currentClassYear,
          toYear: nextYear,
          count: promoted.length,
          heldCount: heldIds.length,
          user,
        },
      },
    }

    this.recordHistory({
      user,
      action: 'Promoted class',
      record: 'Promotion',
      oldValue: { fromClass, count: promoted.length, academicYear: currentClassYear },
      newValue: { targetClass: targetClass || 'Passed Out', count: promoted.length, heldCount: heldIds.length, nextYear },
    })
    await this.persist()
    return { promotedCount: promoted.length, targetClass: targetClass || 'Passed Out', nextYear }
  }

  async undoLastPromotion(user = 'Admin') {
    if (!this.memory) await this.initialize()
    let backup = this.memory.lastPromotionBackup
    if (!backup) {
      try {
        const stored = localStorage.getItem('ams-last-promotion-backup')
        if (stored) backup = JSON.parse(stored)
      } catch {}
    }
    if (!backup || !Array.isArray(backup) || !backup.length) {
      throw new Error('No promotion backup available to undo.')
    }
    const previous = this.memory.students
    this.memory.students = structuredClone(backup)
    this.memory.lastPromotionBackup = null
    try {
      localStorage.removeItem('ams-last-promotion-backup')
    } catch {}

    this.recordHistory({
      user,
      action: 'Reverted promotion',
      record: 'Promotion',
      oldValue: { studentCount: previous.length },
      newValue: { studentCount: backup.length },
    })
    await this.persist()
    return { restored: true }
  }

  canUndoPromotion() {
    if (this.memory?.lastPromotionBackup?.length) return true
    try {
      return Boolean(localStorage.getItem('ams-last-promotion-backup'))
    } catch {
      return false
    }
  }

  async readmitStudent(studentIdOrPayload, options = {}) {
    if (!this.memory) await this.initialize()
    const payload = typeof studentIdOrPayload === 'object' && studentIdOrPayload !== null
      ? studentIdOrPayload
      : { studentId: studentIdOrPayload, ...options }
    const { studentId, readmissionDate, className, clearArrears = false, user = 'Admin', role = 'Admin' } = payload
    const student = this.memory.students.find((s) => String(s.id) === String(studentId) || String(s.regNo) === String(studentId))
    if (!student) throw new Error('Student not found.')

    const previousStatus = student.status || 'Active'
    const previousClass = student.className
    const targetClass = className || previousClass

    // Assign next sequential roll number in the target class
    const nextRoll = this.memory.students
      .filter((s) => s.className === targetClass && String(s.id) !== String(studentId) && (s.status || 'Active') === 'Active')
      .reduce((max, s) => Math.max(max, Number(s.rollNo) || 0), 0) + 1

    const classFee = Number(this.memory.settings.feeRates?.[targetClass] ?? DEFAULT_FEE_RATES[targetClass] ?? student.classFee ?? 0)

    const updatedStudent = {
      ...student,
      status: 'Active',
      className: targetClass,
      rollNo: String(nextRoll),
      classFee,
      lastReadmissionDate: readmissionDate || new Date().toISOString().slice(0, 10),
    }

    if (clearArrears && role === 'Owner') {
      for (const bill of this.memory.bills) {
        if (String(bill.studentId) === String(studentId) && Number(bill.remaining || 0) > 0) {
          bill.remaining = 0
          bill.paymentStatus = 'Paid'
          bill.clearedByOwner = true
        }
      }
    }

    await this.save('students', updatedStudent, user)

    this.recordHistory({
      user,
      action: 'Student Re-admitted',
      record: `students/${student.id}`,
      details: `Re-admitted to Class ${targetClass} on ${readmissionDate}. Old arrears: ${clearArrears ? 'Cleared' : 'Kept'}. Previous status: ${previousStatus}.`,
      oldValue: { status: previousStatus, className: previousClass, rollNo: student.rollNo },
      newValue: { status: 'Active', className: targetClass, rollNo: String(nextRoll) },
    })

    await this.persist()
    return updatedStudent
  }

  recordHistory(entry) {
    this.memory.history.push({ id: crypto.randomUUID(), time: new Date().toISOString(), ...entry })
  }

  async importData(data) {
    if (!this.memory) await this.initialize()
    const duplicates = new Set()
    const seen = new Set()
    for (const student of data.students || []) {
      if (seen.has(student.regNo)) duplicates.add(student.regNo)
      seen.add(student.regNo)
    }
    if (duplicates.size) throw new Error(`Duplicate Reg. No. values: ${[...duplicates].join(', ')}. Fix the Excel file before importing.`)
    this.memory.students = data.students || []
    this.memory.bills = data.bills || []
    this.memory.marks = data.marks || []
    this.memory.payments = data.payments || []
    this.memory.settings = { ...this.memory.settings, ...data.settings }
    this.memory.initialized = true
    this.recordHistory({ user: 'Owner', action: 'Imported Excel workbook', record: `${this.memory.students.length} students`, oldValue: null, newValue: null })
    await this.persist()
    return this.getState()
  }

  async restoreBackup(data, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can restore a school backup.')
    if (!data || !Array.isArray(data.students) || !data.settings) throw new Error('Choose a complete AMS backup file.')
    if (!this.memory) await this.initialize()
    const oldValue = { students: this.memory.students.length, bills: this.memory.bills.length, marks: this.memory.marks.length }
    this.memory = {
      ...initialState(),
      ...structuredClone(data),
      settings: { ...structuredClone(DEFAULT_SETTINGS), ...structuredClone(data.settings) },
      initialized: true,
    }
    this.recordHistory({ user, action: 'Restored backup', record: 'School data', oldValue, newValue: { students: this.memory.students.length, bills: this.memory.bills.length, marks: this.memory.marks.length } })
    await this.persist()
    return this.getState()
  }

  async updateSettings(settings, user = 'Owner') {
    const oldValue = this.memory.settings
    const { effectiveFromMonth, ...persistedSettings } = settings
    const feeScheduleChanged = ['feeRates', 'paperFundRates', 'examFeeRates'].some((key) =>
      persistedSettings[key] && JSON.stringify(persistedSettings[key]) !== JSON.stringify(oldValue[key]),
    )
    const feeRateHistory = [...(oldValue.feeRateHistory || [])]
    if (feeScheduleChanged) {
      if (!feeRateHistory.length) {
        feeRateHistory.push({
          effectiveFrom: '1900-01',
          feeRates: structuredClone(oldValue.feeRates || DEFAULT_FEE_RATES),
          paperFundRates: structuredClone(oldValue.paperFundRates || {}),
          examFeeRates: structuredClone(oldValue.examFeeRates || {}),
        })
      }
      feeRateHistory.push({
        effectiveFrom: effectiveFromMonth || new Date().toISOString().slice(0, 7),
        feeRates: structuredClone(persistedSettings.feeRates || oldValue.feeRates || DEFAULT_FEE_RATES),
        paperFundRates: structuredClone(persistedSettings.paperFundRates || oldValue.paperFundRates || {}),
        examFeeRates: structuredClone(persistedSettings.examFeeRates || oldValue.examFeeRates || {}),
      })
      persistedSettings.feeRateHistory = feeRateHistory
    }
    this.memory.settings = {
      ...this.memory.settings,
      ...persistedSettings,
      subjectsByClass: persistedSettings.subjectsByClass
        ? structuredClone(persistedSettings.subjectsByClass)
        : this.memory.settings.subjectsByClass || createDefaultSubjectsByClass(),
    }
    if (persistedSettings.subjectsByClass) {
      this.memory.subjects = Object.entries(persistedSettings.subjectsByClass).flatMap(([className, subjects]) =>
        subjects.map((subject, index) => ({
          id: `${className}-${subject.subject}`,
          className,
          subject: subject.subject,
          maxWritten: Number(subject.maxWritten),
          maxOral: Number(subject.maxOral),
          order: index + 1,
        })),
      )
    }
    this.recordHistory({ user, action: 'Updated settings', record: 'Settings', oldValue, newValue: this.memory.settings })
    await this.persist()
    return structuredClone(this.memory.settings)
  }
}

export class SheetsAdapter extends LocalAdapter {
  constructor(url) {
    super()
    this.url = url
    window.addEventListener('online', () => this.syncQueue())
  }

  async request(action, data = {}, token = '') {
    if (!this.url) throw new Error('Set VITE_APPS_SCRIPT_URL to your deployed Google Apps Script URL before using Sheets mode.')
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, data, token }),
      credentials: 'omit',
      redirect: 'follow',
    })
    if (!response.ok) throw new Error(`Google Sheets request failed (${response.status}). Check your Apps Script deployment URL.`)
    const result = await response.json()
    if (!result.ok) throw new Error(result.error || 'The Google Sheets request was not successful.')
    return result.data
  }

  async login(name, password, role) {
    const user = await this.request('login', { name, password, role })
    localStorage.setItem('ams-sheets-token', user.token)
    localStorage.setItem('ams-sheets-user', JSON.stringify(user))
    return user
  }

  async initialize() {
    const stored = localStorage.getItem(STORAGE_KEY)
    this.memory = stored ? { ...initialState(), ...JSON.parse(stored) } : initialState()
    return this.memory
  }

  async getState() {
    try {
      const result = await this.request('getAllData', {}, localStorage.getItem('ams-sheets-token') || '')
      this.memory = { ...initialState(), ...result }
      await this.persist()
    } catch (error) {
      if (navigator.onLine) throw error
      if (!localStorage.getItem(STORAGE_KEY)) throw new Error('School records are not available offline on this device yet. Connect to the internet and sign in first.')
    }
    return structuredClone(this.memory)
  }

  async save(collection, record, user = 'Admin') {
    const action = collection === 'payments' ? 'recordPayment' : 'saveRecord'
    const data = collection === 'payments'
      ? { studentId: record.studentId, month: record.month, amount: record.amount, date: record.date, familyId: record.familyId }
      : { collection, record, user }
    if (!navigator.onLine) {
      this.enqueue(action, data)
      return super.save(collection, record, user)
    }
    return this.request(action, data, localStorage.getItem('ams-sheets-token') || '')
  }

  async saveStudent(student, user = 'Admin', mode = 'update') {
    if (navigator.onLine) {
      return this.request('saveStudent', { student, mode }, localStorage.getItem('ams-sheets-token') || '')
    }
    const saved = await super.saveStudent(student, user, mode)
    this.enqueue('saveStudent', { student: saved, mode })
    return saved
  }

  async saveMarks(marks, user = 'Admin') {
    if (!navigator.onLine) {
      const saved = await super.saveMarks(marks, user)
      this.enqueue('saveMarks', { marks: saved, user })
      return saved
    }
    return this.request('saveMarks', { marks }, localStorage.getItem('ams-sheets-token') || '')
  }

  async setStudentStatus(id, status, reason = '', user = 'Admin', role = 'Admin') {
    if (!navigator.onLine) {
      this.enqueue('setStatus', { studentId: id, status, reason })
      return super.setStudentStatus(id, status, reason, user, role)
    }
    return this.request('setStatus', { studentId: id, status, reason }, localStorage.getItem('ams-sheets-token') || '')
  }

  async readmitStudent(payload) {
    if (!navigator.onLine) {
      const updated = await super.readmitStudent(payload)
      this.enqueue('readmitStudent', payload)
      return updated
    }
    return this.request('readmitStudent', payload, localStorage.getItem('ams-sheets-token') || '')
  }

  async removeStudent(id, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can permanently delete a student.')
    if (!navigator.onLine) {
      this.enqueue('deleteStudent', { studentId: id })
      return super.removeStudent(id, user, role)
    }
    return this.request('deleteStudent', { studentId: id }, localStorage.getItem('ams-sheets-token') || '')
  }

  async generateBills({ month, className = '' }, user = 'Admin') {
    if (navigator.onLine) {
      return this.request('generateBills', { month, className }, localStorage.getItem('ams-sheets-token') || '')
    }
    this.enqueue('generateBills', { month, className })
    return super.generateBills({ month, className }, user)
  }

  async setReceived(bill, amount, date) {
    const currentBill = this.memory?.bills?.find((entry) => String(entry.id) === String(bill.id)) || bill
    const received = Number(amount)
    if (!Number.isFinite(received) || received < 0) throw new Error('Enter an amount of zero or more.')
    if (received < Number(currentBill.received || 0)) throw new Error('Received amounts cannot be reduced here. Contact the Owner to correct a payment.')
    if (received > Number(currentBill.totalPayable || 0)) throw new Error('Received cannot be greater than the bill total.')
    const difference = received - Number(currentBill.received || 0)
    if (!difference) {
      if (!date || date === currentBill.paymentDate) return currentBill
      if (navigator.onLine) {
        return this.request('updatePaymentDate', {
          studentId: currentBill.studentId,
          month: currentBill.month,
          date,
        }, localStorage.getItem('ams-sheets-token') || '')
      }
      this.enqueue('updatePaymentDate', { studentId: currentBill.studentId, month: currentBill.month, date })
      const next = { ...currentBill, paymentDate: date }
      const billIndex = this.memory.bills.findIndex((entry) => String(entry.id) === String(currentBill.id))
      if (billIndex >= 0) this.memory.bills[billIndex] = next
      const payment = [...this.memory.payments].reverse().find((entry) =>
        String(entry.studentId) === String(currentBill.studentId) && entry.month === currentBill.month,
      )
      if (payment) payment.date = date
      this.recordHistory({ user: 'Admin', action: 'Queued payment date update', record: `bills/${currentBill.id}`, oldValue: currentBill.paymentDate, newValue: date })
      await this.persist()
      return next
    }
    const request = { studentId: currentBill.studentId, month: currentBill.month, amount: difference, date, familyId: currentBill.familyId }
    if (navigator.onLine) return this.request('recordPayment', request, localStorage.getItem('ams-sheets-token') || '')
    const next = { ...currentBill, ...getPaymentStatus(currentBill.totalPayable, received), paymentDate: date || currentBill.paymentDate || '' }
    this.enqueue('recordPayment', request)
    const index = this.memory.bills.findIndex((entry) => String(entry.id) === String(currentBill.id))
    if (index >= 0) this.memory.bills[index] = next
    else this.memory.bills.push(next)
    this.memory.payments.push({ id: crypto.randomUUID(), studentId: currentBill.studentId, month: currentBill.month, amount: difference, date: date || new Date().toISOString().slice(0, 10) })
    this.recordHistory({ user: 'Admin', action: 'Queued payment', record: `bills/${currentBill.id}`, oldValue: currentBill, newValue: next })
    await this.persist()
    return next
  }

  async updateSettings(settings, user = 'Owner') {
    const { effectiveFromMonth, ...requestedSettings } = settings
    if (!navigator.onLine) {
      const updated = await super.updateSettings(settings, user)
      const queuedSettings = { ...requestedSettings }
      if (['feeRates', 'paperFundRates', 'examFeeRates'].some((key) => requestedSettings[key])) queuedSettings.feeRateHistory = updated.feeRateHistory
      this.enqueue('saveSettings', { settings: queuedSettings, user })
      return updated
    }
    const updated = await super.updateSettings(settings, user)
    const persistedSettings = { ...requestedSettings }
    if (['feeRates', 'paperFundRates', 'examFeeRates'].some((key) => requestedSettings[key])) persistedSettings.feeRateHistory = updated.feeRateHistory
    return this.request('saveSettings', { settings: persistedSettings, user }, localStorage.getItem('ams-sheets-token') || '')
  }

  async changePassword(data) {
    if (!navigator.onLine) throw new Error('Connect to the internet before changing a school password.')
    return this.request('changePassword', data, localStorage.getItem('ams-sheets-token') || '')
  }

  async importData(data) {
    if (!navigator.onLine) {
      await super.importData(data)
      this.enqueue('importData', { ...data, user: 'Owner' })
      return this.getState()
    }
    return this.request('importData', { ...data, user: 'Owner' }, localStorage.getItem('ams-sheets-token') || '')
  }

  async restoreBackup(data, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can restore a school backup.')
    if (!navigator.onLine) {
      const restored = await super.restoreBackup(data, user, role)
      this.enqueue('restoreBackup', { backup: data, user })
      return restored
    }
    return this.request('restoreBackup', { backup: data }, localStorage.getItem('ams-sheets-token') || '')
  }

  enqueue(action, data) {
    const queue = JSON.parse(localStorage.getItem('ams-pending-writes') || '[]')
    queue.push({ id: crypto.randomUUID(), action, data, queuedAt: new Date().toISOString() })
    localStorage.setItem('ams-pending-writes', JSON.stringify(queue))
    window.dispatchEvent(new CustomEvent('ams-queue-change', { detail: { count: queue.length } }))
  }

  async syncQueue() {
    if (!navigator.onLine) return
    const queue = JSON.parse(localStorage.getItem('ams-pending-writes') || '[]')
    const token = localStorage.getItem('ams-sheets-token') || ''
    while (queue.length) {
      const item = queue[0]
      try {
        await this.request(item.action, item.data, token)
        queue.shift()
        localStorage.setItem('ams-pending-writes', JSON.stringify(queue))
        window.dispatchEvent(new CustomEvent('ams-queue-change', { detail: { count: queue.length } }))
      } catch (error) {
        window.dispatchEvent(new CustomEvent('ams-sync-error', { detail: error.message }))
        break
      }
    }
    if (queue.length === 0) await this.getState()
  }
}

export const dataAdapter = environment.VITE_DATA_MODE === 'sheets'
  ? new SheetsAdapter(environment.VITE_APPS_SCRIPT_URL)
  : new LocalAdapter()
