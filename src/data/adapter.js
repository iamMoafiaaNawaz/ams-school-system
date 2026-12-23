import {
  calculateFamilyBills,
  calculateStudentBill,
  calculateStudentMonthlyBill,
  deriveStudentAccount,
  resolveStudentMonthAccount,
  nextMonthName,
  previousMonthName,
  createDefaultSubjectsByClass,
  DEFAULT_FEE_RATES,
  DEFAULT_SETTINGS,
  getPaymentStatus,
  nextAcademicYear,
  isNoFeeStudent,
  distributeFamilyPayment,
  auditBills,
  validateGradeBands,
  lookupSubjectsForClass,
  lookupOralFlagForClass,
} from '../lib/fees.js'
import {
  authenticateLocalUser,
  updateLocalPassword,
  listLocalUsers,
  saveLocalUser,
  deactivateLocalUser,
  removeLocalUser,
} from '../lib/auth.js'
import { getNamespacedKey } from '../lib/storage.js'
import {
  clearPendingWrites,
  enqueuePendingWrite,
  formatFriendlyError,
  getAllData,
  getPendingWrites,
  getVersion as fetchRemoteVersion,
  postAction,
  retryFailedWrites,
  testPingGet,
  testPingPost,
  validateAppsScriptUrl,
} from '../lib/apiClient.js'

export const STORAGE_KEY = 'ams-school-data-v3'
export const getStorageKey = () => getNamespacedKey(STORAGE_KEY)
export const CURRENT_SCHEMA_VERSION = 5
const environment = import.meta.env || {}

const MONTH_NAMES_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SHORT_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export function normalizeSheetMonthLabel(val) {
  if (val === null || val === undefined || val === '') return ''
  const text = String(val).trim()
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
    const parsed = new Date(text)
    if (!Number.isNaN(parsed.getTime())) {
      const shifted = new Date(parsed.getTime() + (parsed.getUTCHours() >= 12 ? 12 * 3600 * 1000 : 0))
      return `${MONTH_NAMES_FULL[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}`
    }
  }
  const isoYm = text.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/)
  if (isoYm) {
    const idx = Number(isoYm[2]) - 1
    if (idx >= 0 && idx < 12) return `${MONTH_NAMES_FULL[idx]} ${isoYm[1]}`
  }
  const wordYm = text.match(/^([A-Za-z]+)[\s-]+(\d{4})$/)
  if (wordYm) {
    const idx = SHORT_MONTHS.indexOf(wordYm[1].slice(0, 3).toLowerCase())
    if (idx >= 0) return `${MONTH_NAMES_FULL[idx]} ${wordYm[2]}`
  }
  return text
}

function monthSortKey(val) {
  const clean = normalizeSheetMonthLabel(val)
  const m = clean.match(/^([A-Za-z]+)\s+(\d{4})$/)
  if (!m) return ''
  const idx = SHORT_MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())
  if (idx < 0) return ''
  return `${m[2]}-${String(idx + 1).padStart(2, '0')}`
}

export const initialState = () => ({
  _schemaVersion: CURRENT_SCHEMA_VERSION,
  dataVersion: 0,
  students: [],
  families: [],
  bills: [],
  marks: [],
  payments: [],
  advanceCredits: [],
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
  const state = structuredClone(raw)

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
  state.dataVersion = Number(raw.dataVersion || raw.settings?.dataVersion || 0)

  const rawSettings = { ...(state.settings || {}) }
  const hasModernPrintLayout = Number(rawSettings.printLayoutVersion || 0) >= 2
  state.settings = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    slipsPerPage: hasModernPrintLayout ? (Number(rawSettings.slipsPerPage) || 3) : 3,
    resultCardsPerPage: hasModernPrintLayout ? (rawSettings.resultCardsPerPage ?? 'auto') : 'auto',
    printLayoutVersion: 2,
    schoolAddress: rawSettings.schoolAddress || rawSettings.address || '',
    schoolPhone: rawSettings.schoolPhone || rawSettings.phone || '',
    dueDateDay: rawSettings.dueDateDay ?? (rawSettings.dueDay !== undefined && rawSettings.dueDay !== '' ? Number(rawSettings.dueDay) : DEFAULT_SETTINGS.dueDateDay),
    subjectPassPercentage: rawSettings.subjectPassPercentage ?? rawSettings.defaultSubjectPassPercent ?? DEFAULT_SETTINGS.defaultSubjectPassPercent ?? 33,
    subjectsByClass: rawSettings.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass || createDefaultSubjectsByClass(),
    classAcademicYears: rawSettings.classAcademicYears || DEFAULT_SETTINGS.classAcademicYears || {},
    grades: rawSettings.grades || DEFAULT_SETTINGS.grades,
    termNames: rawSettings.termNames || DEFAULT_SETTINGS.termNames,
    feeRates: { ...DEFAULT_FEE_RATES, ...(rawSettings.feeRates || {}) },
  }

  const defaultSession = state.settings.sessionLabel || state.settings.session || '2026-27'

  state.students = (state.students || []).map((student, idx) => {
    const s = {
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
      admissionDate: student.admissionDate || `${new Date().getFullYear()}-04-01`,
      exemptionStatus: student.exemptionStatus || (/no fee|orphan|staff child/i.test(String(student.status || '')) ? student.status : ''),
      other: Number(student.other || 0),
      ...(student.discountLocked !== undefined || (Array.isArray(state.settings?.discountLockedIds) && state.settings.discountLockedIds.includes(String(student.regNo || student.id || '')))
        ? { discountLocked: student.discountLocked !== undefined ? Boolean(student.discountLocked) : true }
        : {}),
      ...(student.tuitionWaived !== undefined || (Array.isArray(state.settings?.tuitionWaivedIds) && state.settings.tuitionWaivedIds.includes(String(student.regNo || student.id || '')))
        ? { tuitionWaived: student.tuitionWaived !== undefined ? Boolean(student.tuitionWaived) : true }
        : {}),
      ...(student.nextClass ? { nextClass: String(student.nextClass) } : {}),
      ...(student.promotedClass ? { promotedClass: String(student.promotedClass) } : {}),
      ...(student.discountAmount !== undefined ? { discountAmount: Number(student.discountAmount || 0) } : {}),
      ...(student.finalFee !== undefined ? { finalFee: Number(student.finalFee || 0) } : {}),
      ...(student.previousYearArrears !== undefined ? { previousYearArrears: Number(student.previousYearArrears || 0) } : {}),
      ...(student.nextYearArrears !== undefined ? { nextYearArrears: Number(student.nextYearArrears || 0) } : {}),
      ...(student.gazetteTotal !== undefined ? { gazetteTotal: Number(student.gazetteTotal || 0) } : {}),
      ...(student.gazetteMaxMarks !== undefined ? { gazetteMaxMarks: Number(student.gazetteMaxMarks || 800) } : {}),
      ...(student.gazettePercentage !== undefined ? { gazettePercentage: Number(student.gazettePercentage || 0) } : {}),
      ...(student.gazetteGrade ? { gazetteGrade: String(student.gazetteGrade) } : {}),
      ...(student.gazettePosition !== undefined && student.gazettePosition !== '' ? { gazettePosition: student.gazettePosition } : {}),
      ...(student.gazetteRemarks ? { gazetteRemarks: String(student.gazetteRemarks) } : {}),
      ...(student.statusDate ? { statusDate: String(student.statusDate) } : {}),
      ...(student.leavingReason ? { leavingReason: String(student.leavingReason) } : {}),
    }
    delete s.classFee
    delete s.tuition
    delete s.discountedFee
    return s
  })

  state.marks = (state.marks || []).map((m) => ({
    ...m,
    session: String(m.session || state.settings.classAcademicYears?.[m.className] || defaultSession),
    className: String(m.className || 'General'),
    term: String(m.term || 'Final'),
  }))

  state.bills = (Array.isArray(state.bills) ? state.bills : []).map((b) => (
    b && b.month ? { ...b, month: normalizeSheetMonthLabel(b.month) } : b
  ))
  state.payments = (Array.isArray(state.payments) ? state.payments : []).map((p) => (
    p && p.month ? { ...p, month: normalizeSheetMonthLabel(p.month) } : p
  ))
  state.advanceCredits = Array.isArray(state.advanceCredits) && state.advanceCredits.length > 0
    ? state.advanceCredits
    : (Array.isArray(state.settings?.advanceCreditsSeed) ? structuredClone(state.settings.advanceCreditsSeed) : [])
  state.history = Array.isArray(state.history) ? state.history : []
  state.families = Array.isArray(state.families) ? state.families : []

  return state
}

function formatFamilyId(format, serial) {
  const pattern = String(format || 'F####')
  const hashes = pattern.match(/#+/)
  if (!hashes) throw new Error('Family ID format must contain at least one # placeholder.')
  return pattern.replace(hashes[0], String(serial).padStart(hashes[0].length, '0'))
}

const isRealNameValue = (value) => {
  const s = String(value ?? '').trim()
  if (!s) return false
  if (/^(?:0+|[-—_.]+|n\/?a|nil|none|unknown|null|undefined|nan|#ref!|#n\/a|#value!|#div\/0!|#name\?|#num!)$/i.test(s)) return false
  return /[a-z0-9]/i.test(s)
}
const normFatherName = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
const isRealFatherName = (value) => {
  const norm = normFatherName(value)
  return Boolean(norm && isRealNameValue(norm))
}

function protectFamilyAssignments(students = [], existingStudents = [], existingFamilies = [], payments = [], familyIdFormat = 'F####') {
  const familyMap = new Map()
  const familyFatherNorm = new Map()
  const familyIdByFather = new Map()
  let maxFamilyNum = 0
  const bumpMax = (fid) => {
    maxFamilyNum = Math.max(maxFamilyNum, Number(String(fid || '').replace(/\D/g, '')) || 0)
  }

  for (const fam of existingFamilies || []) {
    const fid = String(fam.Family_ID || fam.familyId || fam.id || '').trim()
    const fName = String(fam.Father_Name || fam.fatherName || '').trim()
    if (!fid) continue
    bumpMax(fid)
    familyMap.set(fid, {
      id: fid,
      familyId: fid,
      fatherName: fName || '—',
      contactNo: fam.Contact_No || fam.contactNo || '',
      address: fam.Address || fam.address || '',
      createdOn: fam.Created_On || fam.createdOn || new Date().toISOString(),
    })
    if (isRealFatherName(fName)) {
      const norm = normFatherName(fName)
      familyFatherNorm.set(fid, norm)
      if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
    }
  }

  for (const s of existingStudents || []) {
    const fid = String(s.familyId || '').trim()
    if (!fid) continue
    bumpMax(fid)
    const fName = String(s.fatherName || '').trim()
    if (!familyMap.has(fid)) {
      familyMap.set(fid, { id: fid, familyId: fid, fatherName: fName || '—', contactNo: '', address: '', createdOn: new Date().toISOString() })
    }
    if (isRealFatherName(fName)) {
      const norm = normFatherName(fName)
      if (!familyFatherNorm.has(fid)) familyFatherNorm.set(fid, norm)
      if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
    }
  }

  for (const s of students || []) bumpMax(s.familyId)

  const protectedStudents = (students || []).map((student) => {
    let fid = String(student.familyId || '').trim()
    const father = String(student.fatherName || '').trim()
    const norm = normFatherName(father)

    if (!fid) {
      if (isRealFatherName(father) && familyIdByFather.has(norm)) {
        fid = familyIdByFather.get(norm)
      } else {
        maxFamilyNum += 1
        fid = formatFamilyId(familyIdFormat, maxFamilyNum)
        if (isRealFatherName(father)) familyIdByFather.set(norm, fid)
      }
    }

    if (!familyMap.has(fid)) {
      familyMap.set(fid, {
        id: fid,
        familyId: fid,
        fatherName: father || '—',
        contactNo: '',
        address: '',
        createdOn: new Date().toISOString(),
      })
      if (isRealFatherName(father)) {
        familyFatherNorm.set(fid, norm)
        if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
      }
    } else if (!familyFatherNorm.has(fid) && isRealFatherName(father)) {
      familyMap.get(fid).fatherName = father
      familyFatherNorm.set(fid, norm)
      if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
    }
    return fid === student.familyId ? student : { ...student, familyId: fid }
  })

  return {
    students: protectedStudents,
    families: [...familyMap.values()],
    payments: [...(payments || [])],
  }
}

function validateAndPrepareSettingsUpdate(oldValue = {}, settings = {}) {
  const { effectiveFromMonth, ...persistedSettings } = settings || {}

  if (persistedSettings.passPercentage !== undefined && persistedSettings.passPercentage !== '') {
    const p = Number(persistedSettings.passPercentage)
    if (Number.isNaN(p) || p < 0 || p > 100) throw new Error('Overall pass percentage must be between 0 and 100.')
  }
  if (persistedSettings.subjectPassPercentage !== undefined && persistedSettings.subjectPassPercentage !== '') {
    const p = Number(persistedSettings.subjectPassPercentage)
    if (Number.isNaN(p) || p < 0 || p > 100) throw new Error('Default subject pass percentage must be between 0 and 100.')
  }
  if (persistedSettings.siblingDiscountPercent !== undefined && persistedSettings.siblingDiscountPercent !== '') {
    const p = Number(persistedSettings.siblingDiscountPercent)
    if (Number.isNaN(p) || p < 0 || p > 100) throw new Error('Sibling discount percentage must be between 0 and 100.')
  }
  if (persistedSettings.maxDiscountPercent !== undefined && persistedSettings.maxDiscountPercent !== '') {
    const p = Number(persistedSettings.maxDiscountPercent)
    if (Number.isNaN(p) || p < 0 || p > 100) throw new Error('Maximum allowed discount percentage must be between 0 and 100.')
  }
  if (persistedSettings.dueDateDay !== undefined && persistedSettings.dueDateDay !== '') {
    const d = Number(persistedSettings.dueDateDay)
    if (Number.isNaN(d) || !Number.isInteger(d) || d < 1 || d > 31) {
      throw new Error('Fee due date day must be an integer between 1 and 31.')
    }
  }
  if (persistedSettings.slipsPerPage !== undefined) {
    if (![2, 3, 4, 6].includes(Number(persistedSettings.slipsPerPage))) {
      throw new Error('Fee slips per page must be 2, 3, 4, or 6.')
    }
  }
  if (persistedSettings.resultCardsPerPage !== undefined) {
    const rcp = persistedSettings.resultCardsPerPage
    if (rcp !== 'auto' && ![1, 2].includes(Number(rcp))) {
      throw new Error('Result cards per page must be 1 or 2.')
    }
  }
  for (const rateKey of ['feeRates', 'paperFundRates', 'examFeeRates']) {
    if (persistedSettings[rateKey]) {
      for (const [cls, val] of Object.entries(persistedSettings[rateKey])) {
        const num = Number(val)
        if (Number.isNaN(num) || num < 0 || num > 1000000) {
          throw new Error(`${rateKey} for class ${cls} must be between 0 and 1,000,000.`)
        }
      }
    }
  }
  if (persistedSettings.grades) {
    const gradeRes = validateGradeBands(persistedSettings.grades)
    if (!gradeRes.valid) throw new Error(gradeRes.error)
  }
  if (persistedSettings.schoolName && String(persistedSettings.schoolName).length > 120) {
    throw new Error('School name cannot exceed 120 characters.')
  }
  if (persistedSettings.schoolHeaderText && String(persistedSettings.schoolHeaderText).length > 120) {
    throw new Error('School header text cannot exceed 120 characters.')
  }
  if (persistedSettings.schoolAddress && String(persistedSettings.schoolAddress).length > 200) {
    throw new Error('School address cannot exceed 200 characters.')
  }
  if (persistedSettings.schoolEmail && String(persistedSettings.schoolEmail).length > 120) {
    throw new Error('School email cannot exceed 120 characters.')
  }
  if (persistedSettings.principalName && String(persistedSettings.principalName).length > 120) {
    throw new Error('Principal name cannot exceed 120 characters.')
  }
  if (persistedSettings.adminName && String(persistedSettings.adminName).length > 120) {
    throw new Error('Admin name cannot exceed 120 characters.')
  }
  if (persistedSettings.schoolTagline && String(persistedSettings.schoolTagline).length > 160) {
    throw new Error('School tagline cannot exceed 160 characters.')
  }
  if (persistedSettings.urduSlipNote && String(persistedSettings.urduSlipNote).length > 300) {
    throw new Error('Urdu slip note cannot exceed 300 characters.')
  }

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
  if (persistedSettings.subjectPassPercentage !== undefined && persistedSettings.subjectPassPercentage !== '') {
    persistedSettings.defaultSubjectPassPercent = Number(persistedSettings.subjectPassPercentage)
  }
  if (persistedSettings.passPercentage !== undefined && persistedSettings.passPercentage !== '') {
    persistedSettings.overallPassPercentage = Number(persistedSettings.passPercentage)
  }

  return persistedSettings
}

export class LocalAdapter {
  constructor() {
    this.memory = null
  }

  getStorageKey() {
    return getStorageKey()
  }

  async initialize() {
    const key = this.getStorageKey()
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        this.memory = migrateAndValidateState(parsed)
        return this.memory
      } catch (err) {
        console.warn('Could not parse stored data, clearing corrupted cache...', err)
        try { localStorage.removeItem(key) } catch {}
      }
    }

    if (key === STORAGE_KEY && typeof localStorage !== 'undefined') {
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
            // Ignore corrupted legacy key
          }
        }
      }
    }

    this.memory = initialState()
    await this.persist()
    return this.memory
  }

  async resetLocalData() {
    const key = this.getStorageKey()
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key)
      if (key === STORAGE_KEY) {
        localStorage.removeItem('ams-school-data-v2')
        localStorage.removeItem('ams-school-data')
      }
    }
    this.memory = null
    return this.initialize()
  }

  async persist() {
    const key = this.getStorageKey()
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(this.memory))
    }
    return this.memory
  }

  async getState() {
    if (!this.memory) await this.initialize()
    return structuredClone(this.memory)
  }

  async login(name, password, role) {
    const identifier = name || role
    const account = await authenticateLocalUser(identifier, password, role)
    return { ...account, name: account.name || name }
  }

  async changePassword({ actorRole = 'Owner', targetRole, targetUserId, currentPassword, newPassword }) {
    if (actorRole !== 'Owner') {
      throw new Error('Only the School Owner can update or reset passwords.')
    }
    return updateLocalPassword({ actorRole, targetRole, targetUserId, currentPassword, newPassword })
  }

  async save(collection, record, user = 'Admin') {
    if (!this.memory) await this.initialize()
    if (collection === 'settings') {
      return this.updateSettings(record, user)
    }
    const rows = this.memory[collection]
    if (!Array.isArray(rows)) throw new Error(`Unknown school data collection: ${collection}`)
    const id = String(record.id || record.regNo || record.studentId || record.ledgerId || crypto.randomUUID())
    const index = rows.findIndex((item) => String(item.id || item.regNo || item.studentId || item.ledgerId) === id)
    const oldValue = index < 0 ? null : rows[index]
    const next = { ...record, id, updatedAt: new Date().toISOString() }

    if (collection === 'payments' && next.studentId && next.month) {
      const amountNum = Number(next.amount || 0)
      if (!Number.isFinite(amountNum) || amountNum < 0) {
        throw new Error('Payment amount must be zero or more.')
      }
      const student = this.memory.students.find((s) => String(s.id) === String(next.studentId) || String(s.regNo) === String(next.studentId))
      const bill = this.memory.bills.find((b) =>
        (String(b.studentId) === String(next.studentId) || String(b.regNo || '') === String(next.studentId)) && b.month === next.month
      )
      if (student && isNoFeeStudent(student, this.memory.settings)) {
        throw new Error(`Cannot receive payments for No Fee student (${student.name}).`)
      }
      if (bill) {
        const otherPayments = this.memory.payments
          .filter((p) =>
            String(p.id) !== id &&
            (String(p.studentId) === String(next.studentId) || String(p.regNo || '') === String(next.studentId)) &&
            p.month === next.month
          )
          .reduce((s, p) => s + Number(p.amount || 0), 0)
        const account = resolveStudentMonthAccount({
          student: student || { id: next.studentId, regNo: next.studentId },
          bill,
          payments: [],
          settings: this.memory.settings,
          month: next.month,
          advanceCredits: this.memory.advanceCredits,
        })
        if (otherPayments + amountNum > account.totalPayable) {
          throw new Error(`Total received (Rs. ${otherPayments + amountNum}) cannot exceed total payable (Rs. ${account.totalPayable}).`)
        }
      }
    }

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
    if (name.length > 100) throw new Error('Student name cannot exceed 100 characters.')
    if (fatherName.length > 100) throw new Error('Father name cannot exceed 100 characters.')
    if (regNo.length > 20) throw new Error('Registration number cannot exceed 20 characters.')
    if (student.rollNo && String(student.rollNo).length > 10) throw new Error('Roll number cannot exceed 10 characters.')
    const discountVal = student.discountPercent !== undefined ? student.discountPercent : student.discount
    if (discountVal !== undefined && discountVal !== null && discountVal !== '') {
      const d = Number(discountVal)
      if (Number.isNaN(d) || d < 0 || d > 100) throw new Error('Discount percentage must be between 0 and 100.')
    }
    if (student.other !== undefined && student.other !== null && student.other !== '') {
      const o = Number(student.other)
      if (Number.isNaN(o) || o < 0 || o > 1000000) throw new Error('Other charges must be between 0 and 1,000,000.')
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
    const { classFee, tuition, discountedFee, ...cleanStudent } = student
    const normalizedDiscount = discountVal !== undefined && discountVal !== null && discountVal !== ''
      ? Math.max(0, Math.min(100, Number(discountVal) || 0))
      : Number(existing?.discountPercent || 0)
    const savedStudent = await this.save('students', {
      ...cleanStudent,
      discountPercent: normalizedDiscount,
      id: regNo,
      regNo,
      name,
      fatherName,
      className,
      sex,
      familyId,
      rollNo: student.rollNo || existingRoll || String(nextRoll),
    }, user)

    if (mode === 'update' && Array.isArray(this.memory.bills) && this.memory.bills.length > 0) {
      const settings = { ...DEFAULT_SETTINGS, ...this.memory.settings }
      const activeFamily = this.memory.students.filter((s) => s.familyId === familyId && (s.status || 'Active') === 'Active')
      let billsChanged = false
      for (const bill of this.memory.bills) {
        const matches = String(bill.studentId) === String(savedStudent.id) || String(bill.regNo || '') === String(savedStudent.regNo)
        if (!matches) continue
        const paidInMonth = this.memory.payments
          .filter((p) => (String(p.studentId) === String(savedStudent.id) || String(p.regNo || '') === String(savedStudent.regNo)) && p.month === bill.month)
          .reduce((s, p) => s + Number(p.amount || 0), 0)
        if (paidInMonth === 0 || isNoFeeStudent(savedStudent, settings)) {
          const recalculated = calculateStudentMonthlyBill(savedStudent, activeFamily, settings, bill.month, {
            previousRemaining: bill.arrears,
            advanceCredit: bill.advanceCreditApplied ?? bill.advanceCredit ?? 0,
          })
          const derived = deriveStudentAccount(recalculated, paidInMonth > 0 ? [{ amount: paidInMonth }] : [], { student: savedStudent, settings })
          Object.assign(bill, {
            ...recalculated,
            received: derived.alreadyReceived,
            remaining: derived.remaining,
            paymentStatus: derived.status,
          })
          billsChanged = true
        }
      }
      if (billsChanged) await this.persist()
    }

    return savedStudent
  }

  _resolvePriorRemaining(student, targetMonth) {
    const sid = String(student?.id || '')
    const sreg = String(student?.regNo || sid)
    const cleanTarget = normalizeSheetMonthLabel(targetMonth)
    const prevMonth = previousMonthName(cleanTarget)
    const bills = this.memory?.bills || []
    let priorBill = bills.find(
      (b) => (String(b.studentId) === sid || String(b.studentId) === sreg || String(b.regNo || '') === sreg)
        && normalizeSheetMonthLabel(b.month) === prevMonth,
    )
    if (!priorBill) {
      const targetKey = monthSortKey(cleanTarget)
      let bestKey = ''
      for (const b of bills) {
        if (String(b.studentId) !== sid && String(b.studentId) !== sreg && String(b.regNo || '') !== sreg) continue
        const bk = monthSortKey(b.month)
        if (bk && targetKey && bk < targetKey && (!priorBill || bk > bestKey)) {
          priorBill = b
          bestKey = bk
        }
      }
    }
    if (priorBill) {
      return resolveStudentMonthAccount({
        student,
        bill: priorBill,
        payments: this.memory.payments || [],
        settings: { ...DEFAULT_SETTINGS, ...(this.memory.settings || {}) },
        month: normalizeSheetMonthLabel(priorBill.month),
        advanceCredits: this.memory.advanceCredits || [],
      }).remaining
    }
    return Number(student?.previousYearArrears ?? student?.previousRemaining ?? 0) || 0
  }

  async generateBills({ month, className = '' }, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const activeStudents = this.memory.students.filter((student) => (student.status || 'Active') === 'Active')
    const settings = { ...DEFAULT_SETTINGS, ...this.memory.settings }

    const previousRemainingByStudent = Object.fromEntries(
      activeStudents.map((student) => [String(student.id), this._resolvePriorRemaining(student, month)])
    )

    const advanceCreditByStudent = Object.fromEntries(
      activeStudents.map((student) => {
        const credit = (this.memory.advanceCredits || [])
          .filter((c) =>
            (String(c.studentId || '') === String(student.id) || String(c.regNo || '') === String(student.regNo)) &&
            c.toMonth === month
          )
          .reduce((s, c) => s + Number(c.amount || 0), 0)
        return [String(student.id), credit]
      })
    )

    const calculated = calculateFamilyBills(activeStudents, {
      month,
      feeRates: this.memory.settings.feeRates || DEFAULT_FEE_RATES,
      settings,
      previousRemainingByStudent,
      advanceCreditByStudent,
    })
    let generated = 0
    let skippedExisting = 0
    const generatedAt = new Date().toISOString()
    const highestReceipt = this.memory.bills.reduce((highest, bill) =>
      Math.max(highest, Number(bill.receiptNo) || 0), 0,
    )
    let receiptCounter = Math.max(Number(this.memory.settings.receiptCounter) || 1, highestReceipt + 1)
    for (const student of activeStudents) {
      if (className && student.className !== className) continue
      const existingBill = this.memory.bills.find((bill) =>
        bill.month === month && (String(bill.studentId) === String(student.id) || String(bill.studentId) === String(student.regNo))
      )

      if (existingBill) {
        skippedExisting += 1
        continue
      }

      const calcBill = calculated.get(String(student.id)) || calculated.get(String(student.regNo)) || {}
      const resolved = resolveStudentMonthAccount({
        student,
        bill: calcBill,
        payments: this.memory.payments,
        settings,
        month,
        advanceCredits: this.memory.advanceCredits,
      })

      const receiptNo = receiptCounter++
      this.memory.settings.receiptCounter = receiptCounter
      await this.save('bills', {
        ...calcBill,
        id: `${student.id}-${String(month).replace(/\s+/g, '-')}`,
        studentId: student.id,
        regNo: student.regNo,
        familyId: student.familyId,
        month,
        receiptNo,
        generatedAt,
        received: resolved.alreadyReceived,
        remaining: resolved.remaining,
        paymentStatus: resolved.status,
        paymentDate: resolved.paymentDate || '',
      }, user)
      generated += 1
    }
    this.recordHistory({
      user,
      action: 'Generated bills',
      record: `bills/${month}`,
      oldValue: null,
      newValue: { month, generated, existingCount: skippedExisting, generatedAt },
    })
    await this.persist()
    return {
      generated,
      updated: 0,
      existingCount: skippedExisting,
      alreadyGenerated: generated === 0 && skippedExisting > 0,
      generatedAt,
      month,
    }
  }

  async setReceived(target, amount, date, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const studentId = String(target?.studentId || target?.regNo || target?.id || '')
    const student = this.memory.students.find((s) => String(s.id) === studentId || String(s.regNo) === studentId)
    const actualStudentId = student ? String(student.id) : studentId
    const actualRegNo = student ? String(student.regNo) : studentId

    if ((student && isNoFeeStudent(student, this.memory.settings)) || (target && isNoFeeStudent(target, this.memory.settings))) {
      throw new Error(`${student?.name || target?.name || 'This student'} is marked as No Fee and cannot receive payments.`)
    }

    const todayIso = new Date().toISOString().slice(0, 10)
    const paymentDate = date || todayIso
    const currentMonthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date())
    const month = target?.month || currentMonthLabel

    let currentBill = this.memory.bills.find((b) =>
      (String(b.studentId) === actualStudentId || String(b.studentId) === actualRegNo) && b.month === month
    )

    if (currentBill && isNoFeeStudent(currentBill, this.memory.settings)) {
      throw new Error(`${student?.name || target?.name || 'This student'} is marked as No Fee and cannot receive payments.`)
    }

    if (!currentBill && student) {
      const previousRemaining = this._resolvePriorRemaining(student, month)

      const advanceCredit = (this.memory.advanceCredits || [])
        .filter((c) => (String(c.studentId || '') === actualStudentId || String(c.regNo || '') === actualRegNo) && c.toMonth === month)
        .reduce((s, c) => s + Number(c.amount || 0), 0)

      const calculated = calculateStudentBill(student, {
        month,
        feeRates: this.memory.settings.feeRates || DEFAULT_FEE_RATES,
        settings: { ...DEFAULT_SETTINGS, ...this.memory.settings },
        previousRemaining,
        advanceCredit,
      })

      const highestReceipt = this.memory.bills.reduce((h, b) => Math.max(h, Number(b.receiptNo) || 0), 0)
      const receiptNo = Math.max(Number(this.memory.settings.receiptCounter) || 1, highestReceipt + 1)
      this.memory.settings.receiptCounter = receiptNo + 1

      currentBill = {
        ...calculated,
        id: `${actualStudentId}-${String(month).replace(/\s+/g, '-')}`,
        studentId: actualStudentId,
        regNo: actualRegNo,
        familyId: student.familyId || '',
        month,
        receiptNo,
      }
      this.memory.bills.push(currentBill)
    }

    const resolvedBefore = resolveStudentMonthAccount({
      student: student || { id: actualStudentId, regNo: actualRegNo, ...(target || {}) },
      bill: currentBill || target,
      payments: this.memory.payments,
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })
    const totalPayable = resolvedBefore.totalPayable
    const rawNum = Number(amount)
    if (!Number.isFinite(rawNum) || rawNum < 0) throw new Error('Enter an amount of zero or more.')
    const received = rawNum
    if (received > totalPayable) {
      throw new Error(`Received (Rs. ${received.toLocaleString()}) cannot be greater than total payable (Rs. ${totalPayable.toLocaleString()}).`)
    }

    const existingPayments = this.memory.payments.filter((p) =>
      (String(p.studentId) === actualStudentId || String(p.regNo) === actualRegNo) && p.month === month
    )
    const existingReceived = resolvedBefore.alreadyReceived

    if (received > existingReceived) {
      const difference = received - existingReceived
      const newPayment = {
        id: crypto.randomUUID(),
        studentId: actualStudentId,
        regNo: actualRegNo,
        familyId: student?.familyId || currentBill?.familyId || '',
        month,
        amount: difference,
        date: paymentDate,
        receiptNo: currentBill?.receiptNo || '',
      }
      this.memory.payments.push(newPayment)
      this.recordHistory({ user, action: 'Payment received', record: `payments/${newPayment.id}`, oldValue: null, newValue: newPayment })
    } else if (received < existingReceived) {
      if (received === 0) {
        this.memory.payments = this.memory.payments.filter((p) =>
          !((String(p.studentId) === actualStudentId || String(p.regNo) === actualRegNo) && p.month === month)
        )
      } else {
        let remainingToKeep = received
        const nonMatching = this.memory.payments.filter((p) =>
          !((String(p.studentId) === actualStudentId || String(p.regNo) === actualRegNo) && p.month === month)
        )
        const adjusted = []
        for (const p of existingPayments) {
          if (remainingToKeep <= 0) break
          const pAmt = Number(p.amount || 0)
          if (pAmt <= remainingToKeep) {
            adjusted.push(p)
            remainingToKeep -= pAmt
          } else {
            adjusted.push({ ...p, amount: remainingToKeep })
            remainingToKeep = 0
          }
        }
        this.memory.payments = [...nonMatching, ...adjusted]
      }
      this.recordHistory({
        user,
        action: 'Payment adjusted downward',
        record: `bills/${currentBill?.id || actualStudentId}`,
        oldValue: { received: existingReceived },
        newValue: { received },
      })
    } else if (paymentDate && existingPayments.length) {
      const lastPayment = existingPayments[existingPayments.length - 1]
      if (lastPayment.date !== paymentDate) {
        lastPayment.date = paymentDate
      }
    }

    const resolvedAfter = resolveStudentMonthAccount({
      student: student || { id: actualStudentId, regNo: actualRegNo, ...(target || {}) },
      bill: currentBill,
      payments: this.memory.payments,
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })

    if (currentBill) {
      currentBill.received = resolvedAfter.alreadyReceived
      currentBill.remaining = resolvedAfter.remaining
      currentBill.paymentStatus = resolvedAfter.status
      currentBill.paymentDate = paymentDate
    }

    await this.persist()
    return currentBill || {
      id: `${actualStudentId}-${String(month).replace(/\s+/g, '-')}`,
      studentId: actualStudentId,
      month,
      totalPayable,
      received: resolvedAfter.alreadyReceived,
      remaining: resolvedAfter.remaining,
      paymentStatus: resolvedAfter.status,
      paymentDate,
    }
  }

  syncNextMonthArrears(studentId, fromMonth) {
    if (!this.memory || !fromMonth) return
    const cleanFrom = normalizeSheetMonthLabel(fromMonth)
    const fromKey = monthSortKey(cleanFrom)
    if (!fromKey) return
    const student = (this.memory.students || []).find(
      (s) => String(s.id) === String(studentId) || String(s.regNo) === String(studentId)
    )
    if (!student) return
    const sid = String(student.id)
    const sreg = String(student.regNo || student.id)
    const fromBill = (this.memory.bills || []).find(
      (b) => (String(b.studentId) === sid || String(b.regNo || '') === sreg) && normalizeSheetMonthLabel(b.month) === cleanFrom
    )
    if (!fromBill) return

    const subsequentBills = (this.memory.bills || [])
      .filter((b) => String(b.studentId) === sid || String(b.regNo || '') === sreg)
      .map((b) => ({ bill: b, mk: monthSortKey(b.month), month: normalizeSheetMonthLabel(b.month) }))
      .filter((item) => item.mk && item.mk > fromKey)
      .sort((a, b) => (a.mk < b.mk ? -1 : (a.mk > b.mk ? 1 : 0)))
    if (!subsequentBills.length) return

    let carryRemaining = resolveStudentMonthAccount({
      student,
      bill: fromBill,
      payments: this.memory.payments || [],
      settings: this.memory.settings,
      month: cleanFrom,
      advanceCredits: this.memory.advanceCredits || [],
    }).remaining

    for (const item of subsequentBills) {
      const nextBill = item.bill
      const nextMonth = item.month
      if (isNoFeeStudent(student, this.memory.settings) || String(nextBill.paymentStatus || '') === 'No Fee') continue
      const charges = Number(
        nextBill.charges ??
        Math.max(0, Number(nextBill.tuition || 0) - Number(nextBill.siblingDiscount ?? nextBill.discountAmount ?? 0)) +
          Number(nextBill.paperFund || 0) +
          Number(nextBill.examFee || 0) +
          Number(nextBill.other || 0)
      )
      const advCredit = Number(nextBill.advanceCreditApplied ?? nextBill.advanceCredit ?? 0)
      nextBill.arrears = carryRemaining
      const netGross = charges + carryRemaining
      nextBill.totalPayable = netGross > 0 ? Math.max(0, netGross - advCredit) : netGross
      const nextAcc = resolveStudentMonthAccount({
        student,
        bill: nextBill,
        payments: this.memory.payments || [],
        settings: this.memory.settings,
        month: nextMonth,
        advanceCredits: this.memory.advanceCredits || [],
      })
      nextBill.received = nextAcc.alreadyReceived
      nextBill.remaining = nextAcc.remaining
      nextBill.paymentStatus = nextAcc.status
      carryRemaining = nextAcc.remaining
    }
  }

  async recordStudentPayment({ studentId, month, amount, date, idempotencyKey = '' }, user = 'Admin') {
    if (!this.memory) await this.initialize()
    if (idempotencyKey && this.memory.processedIdempotencyKeys?.[idempotencyKey]) {
      return this.memory.processedIdempotencyKeys[idempotencyKey]
    }
    const paymentAmount = Number(amount || 0)
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) return null
    if (paymentAmount > 1000000) throw new Error('Payment amount cannot exceed Rs. 1,000,000.')

    const student = this.memory.students.find(
      (s) => String(s.id) === String(studentId) || String(s.regNo) === String(studentId)
    )
    if (!student) throw new Error('Student not found.')

    if (isNoFeeStudent(student, this.memory.settings)) {
      throw new Error(`Cannot receive payments for No Fee student (${student.name}).`)
    }

    const actualStudentId = String(student.id)
    const actualRegNo = String(student.regNo || student.id)
    const paymentDate = date || new Date().toISOString().slice(0, 10)

    let currentBill = this.memory.bills.find(
      (b) => (String(b.studentId) === actualStudentId || String(b.studentId) === actualRegNo) && b.month === month
    )
    if (!currentBill) {
      const previousRemaining = this._resolvePriorRemaining(student, month)
      const advanceCredit = (this.memory.advanceCredits || [])
        .filter((c) => (String(c.studentId || '') === actualStudentId || String(c.regNo || '') === actualRegNo) && c.toMonth === month)
        .reduce((s, c) => s + Number(c.amount || 0), 0)

      currentBill = {
        ...calculateStudentBill(student, {
          month,
          feeRates: this.memory.settings?.feeRates || DEFAULT_FEE_RATES,
          settings: { ...DEFAULT_SETTINGS, ...this.memory.settings },
          previousRemaining,
          advanceCredit,
        }),
        id: `${actualStudentId}-${String(month).replace(/\s+/g, '-')}`,
        studentId: actualStudentId,
        regNo: actualRegNo,
        familyId: student.familyId || '',
        month,
      }
      this.memory.bills.push(currentBill)
    }

    const resolvedBefore = resolveStudentMonthAccount({
      student,
      bill: currentBill,
      payments: this.memory.payments,
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })

    if (resolvedBefore.alreadyReceived + paymentAmount > resolvedBefore.totalPayable) {
      throw new Error(`Total received (Rs. ${(resolvedBefore.alreadyReceived + paymentAmount).toLocaleString()}) cannot exceed payable amount (Rs. ${resolvedBefore.totalPayable.toLocaleString()}).`)
    }

    const receiptCounter = Number(this.memory.settings?.receiptCounter || 1)
    const receiptNo = `R-${String(receiptCounter).padStart(5, '0')}`
    if (this.memory.settings) {
      this.memory.settings.receiptCounter = receiptCounter + 1
    }

    const newPayment = {
      id: crypto.randomUUID(),
      studentId: actualStudentId,
      regNo: actualRegNo,
      familyId: student.familyId || currentBill?.familyId || '',
      month,
      amount: paymentAmount,
      date: paymentDate,
      receiptNo,
      user,
    }

    this.memory.payments.push(newPayment)

    const resolvedAfter = resolveStudentMonthAccount({
      student,
      bill: currentBill,
      payments: this.memory.payments,
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })

    if (currentBill) {
      currentBill.received = resolvedAfter.alreadyReceived
      currentBill.remaining = resolvedAfter.remaining
      currentBill.paymentStatus = resolvedAfter.status
      currentBill.paymentDate = paymentDate
      currentBill.receiptNo = receiptNo
    }

    const result = { payment: newPayment, bill: currentBill }
    if (idempotencyKey) {
      this.memory.processedIdempotencyKeys = this.memory.processedIdempotencyKeys || {}
      this.memory.processedIdempotencyKeys[idempotencyKey] = result
    }

    this.syncNextMonthArrears(actualStudentId, month)
    this.recordHistory({
      user,
      action: 'Payment received',
      record: `payments/${newPayment.id}`,
      oldValue: null,
      newValue: newPayment,
    })

    await this.persist()
    return result
  }

  async recordPaymentsBatch({ items = [] }, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const list = Array.isArray(items) ? items : []
    const billsMap = new Map()
    const payments = []
    for (const item of list) {
      if (!item || !(Number(item.amount) > 0)) continue
      const res = await this.recordStudentPayment(item, user)
      if (res?.bill) billsMap.set(String(res.bill.id), res.bill)
      if (res?.payment) payments.push(res.payment)
    }
    return { count: payments.length, bills: Array.from(billsMap.values()), payments }
  }

  async deletePayment(paymentId, user = 'Admin', role = 'Admin', reason = '') {
    if (!this.memory) await this.initialize()
    if (role !== 'Owner') {
      throw new Error('Only the School Owner can delete a payment record.')
    }
    const index = this.memory.payments.findIndex((p) => String(p.id) === String(paymentId))
    if (index < 0) return null
    const deleted = this.memory.payments.splice(index, 1)[0]
    const studentId = String(deleted.studentId || deleted.regNo || '')
    const month = deleted.month
    const student = this.memory.students.find((s) => String(s.id) === studentId || String(s.regNo) === studentId)

    const bill = this.memory.bills.find((b) =>
      (String(b.studentId) === studentId || String(b.regNo || '') === studentId) && b.month === month
    )
    if (bill) {
      const resolved = resolveStudentMonthAccount({
        student: student || { id: studentId, regNo: studentId },
        bill,
        payments: this.memory.payments,
        settings: this.memory.settings,
        month,
        advanceCredits: this.memory.advanceCredits,
      })
      bill.received = resolved.alreadyReceived
      bill.remaining = resolved.remaining
      bill.paymentStatus = resolved.status
    }

    this.syncNextMonthArrears(studentId, month)
    this.recordHistory({
      user,
      action: 'Deleted payment',
      record: `payments/${paymentId}`,
      oldValue: deleted,
      newValue: null,
      reason: reason || 'Deleted by Owner',
    })
    await this.persist()
    return deleted
  }

  async editPayment(paymentId, newAmount, newDate, user = 'Admin', role = 'Admin', reason = '') {
    if (!this.memory) await this.initialize()
    if (role !== 'Owner') {
      throw new Error('Only the School Owner can edit a payment record.')
    }
    const payment = this.memory.payments.find((p) => String(p.id) === String(paymentId))
    if (!payment) return null
    const parsedAmount = Number(newAmount)
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      throw new Error('Payment amount must be zero or more.')
    }

    const studentId = String(payment.studentId || payment.regNo || '')
    const month = payment.month
    const student = this.memory.students.find((s) => String(s.id) === studentId || String(s.regNo) === studentId)
    const bill = this.memory.bills.find((b) =>
      (String(b.studentId) === studentId || String(b.regNo || '') === studentId) && b.month === month
    )

    const resolvedBefore = resolveStudentMonthAccount({
      student: student || { id: studentId, regNo: studentId },
      bill,
      payments: this.memory.payments.filter((p) => String(p.id) !== String(paymentId)),
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })

    if (resolvedBefore.alreadyReceived + parsedAmount > resolvedBefore.totalPayable) {
      throw new Error(`Total received (Rs. ${(resolvedBefore.alreadyReceived + parsedAmount).toLocaleString()}) cannot exceed total payable (Rs. ${resolvedBefore.totalPayable.toLocaleString()}).`)
    }

    const oldVal = { ...payment }
    payment.amount = parsedAmount
    if (newDate) payment.date = newDate

    if (bill) {
      const resolvedAfter = resolveStudentMonthAccount({
        student: student || { id: studentId, regNo: studentId },
        bill,
        payments: this.memory.payments,
        settings: this.memory.settings,
        month,
        advanceCredits: this.memory.advanceCredits,
      })
      bill.received = resolvedAfter.alreadyReceived
      bill.remaining = resolvedAfter.remaining
      bill.paymentStatus = resolvedAfter.status
      if (newDate) bill.paymentDate = newDate
    }

    this.syncNextMonthArrears(studentId, month)
    this.recordHistory({
      user,
      action: 'Edited payment',
      record: `payments/${paymentId}`,
      details: reason || 'Edited by Owner',
      oldValue: oldVal,
      newValue: { ...payment },
      reason: reason || 'Edited by Owner',
    })
    await this.persist()
    return payment
  }

  async receiveFamilyPayment({ familyId, amount, date, month, user = 'Admin', idempotencyKey = '' }) {
    if (!this.memory) await this.initialize()
    if (idempotencyKey && this.memory.processedIdempotencyKeys?.[idempotencyKey]) {
      return this.memory.processedIdempotencyKeys[idempotencyKey]
    }
    const paymentAmount = Number(amount || 0)
    if (paymentAmount <= 0) throw new Error('Enter a payment amount greater than zero.')
    if (paymentAmount > 1000000) throw new Error('Payment amount cannot exceed Rs. 1,000,000.')
    const todayIso = new Date().toISOString().slice(0, 10)
    const paymentDate = date || todayIso
    const targetMonth = month || new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date())

    const familyStudents = this.memory.students.filter(
      (s) => s.familyId === familyId && (s.status || 'Active') === 'Active'
    )
    if (!familyStudents.length) {
      throw new Error('No active students found for this family.')
    }

    const payingStudents = familyStudents.filter((s) => !isNoFeeStudent(s, this.memory.settings))
    if (!payingStudents.length) {
      throw new Error('All children in this family are marked as No Fee and cannot receive payments.')
    }

    const familyMembersWithBills = payingStudents.map((s) => {
      const sid = String(s.id)
      const sreg = String(s.regNo || '')
      let bill = this.memory.bills.find(
        (b) => (String(b.studentId) === sid || String(b.studentId) === sreg) && b.month === targetMonth
      )
      if (!bill) {
        const previousRemaining = this._resolvePriorRemaining(s, targetMonth)
        bill = calculateStudentBill(s, {
          month: targetMonth,
          feeRates: this.memory.settings?.feeRates || DEFAULT_FEE_RATES,
          settings: { ...DEFAULT_SETTINGS, ...this.memory.settings },
          previousRemaining,
        })
        this.memory.bills.push(bill)
      }

      const studentPayments = (this.memory.payments || []).filter(
        (p) => (String(p.studentId) === sid || String(p.regNo) === sid || String(p.studentId) === sreg || String(p.regNo) === sreg) &&
               p.month === targetMonth
      )
      const alreadyReceived = studentPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
      const totalPayable = Number(bill.totalPayable || 0)
      const arrears = Number(bill.arrears || 0)
      const charges = Number(bill.charges ?? Math.max(0, totalPayable - arrears))
      const remaining = Math.max(0, totalPayable - alreadyReceived)

      return {
        student: s,
        bill: {
          ...bill,
          totalPayable,
          arrears,
          charges,
          alreadyReceived,
          received: alreadyReceived,
          remaining,
        },
      }
    })

    const totalRemainingFamilyDues = familyMembersWithBills.reduce((sum, item) => sum + item.bill.remaining, 0)
    if (totalRemainingFamilyDues <= 0) {
      throw new Error('This family is already fully paid for this month.')
    }
    if (paymentAmount > totalRemainingFamilyDues) {
      throw new Error(`Payment amount (Rs. ${paymentAmount.toLocaleString()}) cannot exceed remaining family dues (Rs. ${totalRemainingFamilyDues.toLocaleString()}).`)
    }

    const distributed = distributeFamilyPayment(familyMembersWithBills, paymentAmount, {
      settings: this.memory.settings,
    })

    const receiptCounter = Number(this.memory.settings?.receiptCounter || 1)
    const receiptNo = `R-${String(receiptCounter).padStart(5, '0')}`
    if (this.memory.settings) {
      this.memory.settings.receiptCounter = receiptCounter + 1
    }
    const receiptId = `family-${familyId}-${Date.now()}`
    const results = []

    for (const alloc of distributed.allocations) {
      if (alloc.allocatedTotal > 0) {
        const payment = {
          id: crypto.randomUUID(),
          studentId: alloc.studentId,
          regNo: alloc.regNo,
          familyId,
          familyReceiptId: receiptId,
          month: targetMonth,
          amount: alloc.allocatedTotal,
          date: paymentDate,
          receiptNo,
          user: user || 'Admin',
        }
        this.memory.payments.push(payment)

        const sid = String(alloc.studentId)
        const sreg = String(alloc.regNo)
        const bill = this.memory.bills.find(
          (b) => (String(b.studentId) === sid || String(b.studentId) === sreg) && b.month === targetMonth
        )
        if (bill) {
          const paymentsForChild = this.memory.payments.filter(
            (p) => (String(p.studentId) === sid || String(p.regNo) === sid || String(p.studentId) === sreg || String(p.regNo) === sreg) &&
                   p.month === targetMonth
          )
          const derived = deriveStudentAccount(bill, paymentsForChild)
          bill.received = derived.alreadyReceived
          bill.remaining = derived.remaining
          bill.paymentStatus = derived.status
          bill.paymentDate = paymentDate
          bill.receiptNo = receiptNo
        }
        this.syncNextMonthArrears(alloc.studentId, targetMonth)
        results.push(payment)
      }
    }

    const response = { distributed, payments: results, receiptNo }
    if (idempotencyKey) {
      this.memory.processedIdempotencyKeys = this.memory.processedIdempotencyKeys || {}
      this.memory.processedIdempotencyKeys[idempotencyKey] = response
    }

    this.recordHistory({
      user,
      action: 'Family payment received',
      record: `families/${familyId}`,
      oldValue: null,
      newValue: { familyId, month: targetMonth, amount: paymentAmount, receiptNo, distributed: distributed.allocations },
    })

    await this.persist()
    return response
  }

  async previewRecalculateBills({ month }) {
    if (!this.memory) await this.initialize()
    const activeStudents = this.memory.students.filter((s) => (s.status || 'Active') === 'Active')
    const familyMap = new Map()
    for (const s of activeStudents) {
      const fid = s.familyId || 'unknown'
      if (!familyMap.has(fid)) familyMap.set(fid, [])
      familyMap.get(fid).push(s)
    }

    const changes = []
    for (const student of activeStudents) {
      const savedBill = this.memory.bills.find(
        (b) => (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === month
      )
      if (!savedBill) continue

      const siblings = familyMap.get(student.familyId) || [student]
      const recalculated = calculateStudentMonthlyBill(student, siblings, this.memory.settings, month, {
        previousRemaining: savedBill.arrears,
      })

      const oldPayable = Number(savedBill.totalPayable || 0)
      const newPayable = Number(recalculated.totalPayable || 0)
      const diff = newPayable - oldPayable

      if (diff !== 0) {
        changes.push({
          studentId: student.id,
          regNo: student.regNo,
          name: student.name,
          className: student.className,
          oldPayable,
          newPayable,
          difference: diff,
        })
      }
    }
    return changes
  }

  async recalculateBills({ month }, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const activeStudents = this.memory.students.filter((s) => (s.status || 'Active') === 'Active')
    const familyMap = new Map()
    for (const s of activeStudents) {
      const fid = s.familyId || 'unknown'
      if (!familyMap.has(fid)) familyMap.set(fid, [])
      familyMap.get(fid).push(s)
    }

    let updatedCount = 0
    for (const student of activeStudents) {
      const savedBill = this.memory.bills.find(
        (b) => (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === month
      )
      if (!savedBill) continue

      const siblings = familyMap.get(student.familyId) || [student]
      const advCredit = (this.memory.advanceCredits || [])
        .filter((c) => (String(c.studentId || '') === String(student.id) || String(c.regNo || '') === String(student.regNo)) && c.toMonth === month)
        .reduce((sum, c) => sum + Number(c.amount || 0), 0)
      const recalculated = calculateStudentMonthlyBill(student, siblings, this.memory.settings, month, {
        previousRemaining: savedBill.arrears,
        advanceCredit: advCredit,
      })

      const paymentsForStudent = this.memory.payments.filter(
        (p) => (String(p.studentId) === String(student.id) || String(p.regNo) === String(student.regNo)) && p.month === month
      )
      const derived = deriveStudentAccount(recalculated, paymentsForStudent, {
        student,
        settings: this.memory.settings,
        hasPaymentsArray: true,
        advanceCreditApplied: advCredit,
      })

      Object.assign(savedBill, {
        ...recalculated,
        received: derived.alreadyReceived,
        remaining: derived.remaining,
        paymentStatus: derived.status,
      })
      updatedCount += 1
    }

    this.recordHistory({
      user,
      action: 'Recalculated bills',
      record: `bills/${month}`,
      oldValue: null,
      newValue: { month, updatedCount },
    })

    await this.persist()
    return { updatedCount, month }
  }

  async auditFees({ month }) {
    if (!this.memory) await this.initialize()
    return auditBills(
      this.memory.students,
      this.memory.settings,
      this.memory.bills,
      this.memory.payments,
      month,
      this.memory.advanceCredits || []
    )
  }

  async carryOverpaymentForward({ studentId, month, reason = '' }, user = 'Owner', role = 'Owner') {
    if (!this.memory) await this.initialize()
    if (role !== 'Owner') {
      throw new Error('Only the School Owner can carry an overpayment forward as advance credit.')
    }
    const student = this.memory.students.find(
      (s) => String(s.id) === String(studentId) || String(s.regNo) === String(studentId)
    )
    if (!student) throw new Error('Student not found.')

    const resolved = resolveStudentMonthAccount({
      student,
      bills: this.memory.bills,
      payments: this.memory.payments,
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })
    if (resolved.excessAmount <= 0) {
      throw new Error('No overpayment balance remains to carry forward for this student and month.')
    }

    const toMonth = nextMonthName(month)
    const credit = {
      id: crypto.randomUUID(),
      studentId: String(student.id),
      regNo: String(student.regNo || student.id),
      fromMonth: month,
      toMonth,
      amount: resolved.excessAmount,
      createdBy: user,
      createdAt: new Date().toISOString(),
      reason: reason || `Overpayment of Rs. ${resolved.excessAmount} in ${month} carried forward to ${toMonth}`,
    }

    this.memory.advanceCredits = Array.isArray(this.memory.advanceCredits) ? this.memory.advanceCredits : []
    this.memory.advanceCredits.push(credit)

    const currentBill = this.memory.bills.find(
      (b) => (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === month
    )
    const updatedCurrent = resolveStudentMonthAccount({
      student,
      bill: currentBill,
      payments: this.memory.payments,
      settings: this.memory.settings,
      month,
      advanceCredits: this.memory.advanceCredits,
    })
    if (currentBill) {
      currentBill.carriedForwardCredit = updatedCurrent.carriedForwardCredit
      currentBill.received = updatedCurrent.alreadyReceived
      currentBill.remaining = updatedCurrent.remaining
      currentBill.paymentStatus = updatedCurrent.status
    }

    const nextBill = this.memory.bills.find(
      (b) => (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === toMonth
    )
    if (nextBill) {
      const updatedNext = resolveStudentMonthAccount({
        student,
        bill: nextBill,
        payments: this.memory.payments,
        settings: this.memory.settings,
        month: toMonth,
        advanceCredits: this.memory.advanceCredits,
      })
      nextBill.advanceCreditApplied = updatedNext.advanceCreditApplied
      nextBill.totalPayable = updatedNext.totalPayable
      nextBill.remaining = updatedNext.remaining
      nextBill.paymentStatus = updatedNext.status
    }

    this.recordHistory({
      user,
      action: 'Carried overpayment forward',
      record: `advanceCredits/${credit.id}`,
      details: `${student.name} (Reg. ${student.regNo}) · ${month} -> ${toMonth} · Rs. ${credit.amount}`,
      oldValue: { month, totalPayable: resolved.totalPayable, received: resolved.alreadyReceived, excessAmount: resolved.excessAmount },
      newValue: credit,
      reason: credit.reason,
    })

    await this.persist()
    return credit
  }

  async correctOverpaymentPayment({ paymentId, newAmount, newDate, reason = '' }, user = 'Owner', role = 'Owner') {
    if (!this.memory) await this.initialize()
    if (role !== 'Owner') {
      throw new Error('Only the School Owner can correct a payment record.')
    }
    const payment = this.memory.payments.find((p) => String(p.id) === String(paymentId))
    if (!payment) throw new Error('Payment record not found.')
    const oldAmount = Number(payment.amount || 0)
    return this.editPayment(
      paymentId,
      newAmount,
      newDate,
      user,
      role,
      reason || `Corrected overpayment from Rs. ${oldAmount} to Rs. ${newAmount}`,
    )
  }

  async listUsers() {
    return listLocalUsers()
  }

  async saveUser(userData, actorRole = 'Owner') {
    return saveLocalUser(userData, actorRole)
  }

  async deactivateUser(userId, actorRole = 'Owner') {
    return deactivateLocalUser(userId, actorRole)
  }

  async removeUser(userId, actorRole = 'Owner') {
    return removeLocalUser(userId, actorRole)
  }

  async saveMarks(marks, user = 'Admin') {
    if (!this.memory) await this.initialize()
    if (!Array.isArray(marks) || marks.length === 0) throw new Error('There are no marks to save.')
    const prepared = marks.map((mark) => {
      const classSubjects = lookupSubjectsForClass(this.memory.settings, mark.className)
      const subject = classSubjects.find(
        (item) => String(item.subject || '').trim().toLowerCase() === String(mark.subject || '').trim().toLowerCase(),
      )
      if (!subject) throw new Error(`${mark.subject} is not configured for ${mark.className}.`)
      const explicitOral = lookupOralFlagForClass(this.memory.settings?.oralMarksEnabledByClass, mark.className)
      const oralEnabled = explicitOral.hasExplicit
        ? explicitOral.value
        : (mark.maxOral !== undefined
          ? (Number(mark.maxOral) > 0 || Number(mark.oral || 0) > 0)
          : Number(subject.maxOral || 0) > 0)
      const classHasPositiveConfiguredOral = classSubjects.some((item) => Number(item.maxOral || 0) > 0)
      const maxWritten = (subject.maxWritten !== undefined && subject.maxWritten !== null && subject.maxWritten !== '')
        ? Number(subject.maxWritten)
        : 100
      const rawSubOral = Number(subject.maxOral || 0)
      const maxOral = oralEnabled
        ? (rawSubOral > 0 ? rawSubOral : (classHasPositiveConfiguredOral ? 0 : (mark.maxOral !== undefined && Number(mark.maxOral) > 0 ? Number(mark.maxOral) : 50)))
        : 0
      const written = Number(mark.written || 0)
      const oral = Number(mark.oral || 0)
      if (!mark.absent && (!Number.isFinite(written) || written < 0 || written > maxWritten)) {
        throw new Error(`${mark.subject} Written marks must be between 0 and ${maxWritten}.`)
      }
      if (!mark.absent && oralEnabled && maxOral > 0 && (!Number.isFinite(oral) || oral < 0 || oral > maxOral)) {
        throw new Error(`${mark.subject} Oral marks must be between 0 and ${maxOral}.`)
      }
      const writtenVal = mark.absent ? 0 : written
      const oralVal = (mark.absent || !oralEnabled || maxOral <= 0) ? 0 : oral
      return {
        ...mark,
        className: String(mark.className || '').trim(),
        maxWritten,
        maxOral,
        written: writtenVal,
        oral: oralVal,
        total: writtenVal + oralVal,
      }
    })
    const saved = []
    for (const mark of prepared) {
      const ck = [
        String(mark.studentId || '').trim().toLowerCase(),
        String(mark.session || '').trim().toLowerCase(),
        String(mark.term || '').trim().toLowerCase(),
        String(mark.subject || '').trim().toLowerCase(),
      ].join('|')
      const dupMatch = (this.memory.marks || []).find((existing) => (
        String(existing.id) !== String(mark.id)
        && [
          String(existing.studentId || '').trim().toLowerCase(),
          String(existing.session || '').trim().toLowerCase(),
          String(existing.term || '').trim().toLowerCase(),
          String(existing.subject || '').trim().toLowerCase(),
        ].join('|') === ck
      ))
      const canonicalMark = dupMatch?.id && !mark.id ? { ...mark, id: dupMatch.id } : mark
      if (dupMatch && canonicalMark.id !== dupMatch.id) {
        this.memory.marks = (this.memory.marks || []).filter((existing) => String(existing.id) !== String(dupMatch.id))
      }
      saved.push(await this.save('marks', canonicalMark, user))
    }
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
        const { classFee, tuition, discountedFee, ...cleanStudent } = student
        const updated = {
          ...cleanStudent,
          className: targetClass,
          academicYear: nextYear,
          rollNo: String(nextRollNo++),
          paperFund: settings.paperFundRates?.[targetClass] ?? settings.paperFundRate ?? 500,
          examFee: settings.examFeeRates?.[targetClass] ?? settings.examFeeRate ?? 0,
        }
        await this.save('students', updated, user)
        promoted.push(updated)
      }
    }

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

    const nextRoll = this.memory.students
      .filter((s) => s.className === targetClass && String(s.id) !== String(studentId) && (s.status || 'Active') === 'Active')
      .reduce((max, s) => Math.max(max, Number(s.rollNo) || 0), 0) + 1

    const { classFee, tuition, discountedFee, ...cleanStudent } = student
    const updatedStudent = {
      ...cleanStudent,
      status: 'Active',
      className: targetClass,
      rollNo: String(nextRoll),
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
    const duplicateMode = String(data?.duplicateMode || 'replace').toLowerCase()
    const incomingStudents = data?.students || []
    const duplicates = new Set()
    const seen = new Set()
    for (const student of incomingStudents) {
      const key = String(student.regNo || student.id || '').trim()
      if (seen.has(key)) duplicates.add(key)
      seen.add(key)
    }
    if (duplicates.size) throw new Error(`Duplicate Reg. No. values: ${[...duplicates].join(', ')}.`)

    const incomingBills = data?.bills || []
    const incomingPayments = data?.payments || []
    const incomingMarks = data?.marks || []
    const famFormat = this.memory.settings?.familyIdFormat || 'F####'
    const mergedSettings = {
      ...this.memory.settings,
      ...(data?.settings || {}),
      feeRates: { ...(this.memory.settings?.feeRates || {}), ...(data?.settings?.feeRates || {}) },
      paperFundRates: { ...(this.memory.settings?.paperFundRates || {}), ...(data?.settings?.paperFundRates || {}) },
      examFeeRates: { ...(this.memory.settings?.examFeeRates || {}), ...(data?.settings?.examFeeRates || {}) },
      subjectsByClass: data?.settings?.subjectsByClass || this.memory.settings?.subjectsByClass,
    }

    if (duplicateMode === 'skip') {
      const existingIds = new Set((this.memory.students || []).map((s) => String(s.regNo || s.id || '').trim()))
      const newStudentsRaw = incomingStudents.filter((s) => !existingIds.has(String(s.regNo || s.id || '').trim()))
      const protectedNew = protectFamilyAssignments(newStudentsRaw, this.memory.students || [], this.memory.families || [], incomingPayments, famFormat)
      const newStudents = protectedNew.students
      const newIdSet = new Set(newStudents.map((s) => String(s.regNo || s.id || '').trim()))
      const allowAllStudentLinked = incomingStudents.length === 0
      const existingBillIds = new Set((this.memory.bills || []).map((b) => String(b.id)))
      const existingPaymentIds = new Set((this.memory.payments || []).map((p) => String(p.id)))
      const existingMarkIds = new Set((this.memory.marks || []).map((m) => String(m.id)))

      this.memory.students = [...(this.memory.students || []), ...newStudents]
      this.memory.families = protectedNew.families
      this.memory.bills = [
        ...(this.memory.bills || []),
        ...incomingBills.filter((b) => (allowAllStudentLinked || newIdSet.has(String(b.studentId || b.regNo || '').trim())) && !existingBillIds.has(String(b.id))),
      ]
      this.memory.payments = [
        ...(this.memory.payments || []),
        ...protectedNew.payments.filter((p) => (allowAllStudentLinked || newIdSet.has(String(p.studentId || p.regNo || '').trim())) && !existingPaymentIds.has(String(p.id))),
      ]
      this.memory.marks = [
        ...(this.memory.marks || []),
        ...incomingMarks.filter((m) => (allowAllStudentLinked || newIdSet.has(String(m.studentId || '').trim())) && !existingMarkIds.has(String(m.id))),
      ]
      this.memory.settings = mergedSettings
      this.memory.initialized = true
      this.recordHistory({ user: 'Owner', action: 'Imported school data', record: `${newStudents.length} new students`, oldValue: null, newValue: null })
      await this.persist()
      return this.getState()
    }

    if (duplicateMode === 'overwrite') {
      const protectedIncoming = protectFamilyAssignments(incomingStudents, this.memory.students || [], this.memory.families || [], incomingPayments, famFormat)
      const safeIncomingStudents = protectedIncoming.students
      const incomingById = new Map(safeIncomingStudents.map((s) => [String(s.regNo || s.id || '').trim(), s]))
      const mergedStudents = (this.memory.students || []).map((existing) => {
        const key = String(existing.regNo || existing.id || '').trim()
        return incomingById.has(key) ? incomingById.get(key) : existing
      })
      const existingIds = new Set((this.memory.students || []).map((s) => String(s.regNo || s.id || '').trim()))
      for (const student of safeIncomingStudents) {
        const key = String(student.regNo || student.id || '').trim()
        if (!existingIds.has(key)) mergedStudents.push(student)
      }

      const incomingBillsById = new Map(incomingBills.map((b) => [String(b.id), b]))
      const mergedBills = (this.memory.bills || []).map((b) => (incomingBillsById.has(String(b.id)) ? incomingBillsById.get(String(b.id)) : b))
      const existingBillIds = new Set((this.memory.bills || []).map((b) => String(b.id)))
      for (const bill of incomingBills) {
        if (!existingBillIds.has(String(bill.id))) mergedBills.push(bill)
      }

      const incomingPayById = new Map(protectedIncoming.payments.map((p) => [String(p.id), p]))
      const mergedPayments = (this.memory.payments || []).map((p) => (incomingPayById.has(String(p.id)) ? incomingPayById.get(String(p.id)) : p))
      const existingPayIds = new Set((this.memory.payments || []).map((p) => String(p.id)))
      for (const pay of protectedIncoming.payments) {
        if (!existingPayIds.has(String(pay.id))) mergedPayments.push(pay)
      }

      const incomingMarksById = new Map(incomingMarks.map((m) => [String(m.id), m]))
      const mergedMarks = (this.memory.marks || []).map((m) => (incomingMarksById.has(String(m.id)) ? incomingMarksById.get(String(m.id)) : m))
      const existingMarkIds = new Set((this.memory.marks || []).map((m) => String(m.id)))
      for (const mark of incomingMarks) {
        if (!existingMarkIds.has(String(mark.id))) mergedMarks.push(mark)
      }

      this.memory.students = mergedStudents
      this.memory.families = protectedIncoming.families
      this.memory.bills = mergedBills
      this.memory.payments = mergedPayments
      this.memory.marks = mergedMarks
      this.memory.settings = mergedSettings
      this.memory.initialized = true
      this.recordHistory({ user: 'Owner', action: 'Imported school data', record: `${safeIncomingStudents.length} students (updated duplicates & added new)`, oldValue: null, newValue: null })
      await this.persist()
      return this.getState()
    }

    const protectedReplace = protectFamilyAssignments(incomingStudents, [], [], incomingPayments, famFormat)
    this.memory.students = protectedReplace.students
    this.memory.families = protectedReplace.families
    this.memory.bills = incomingBills
    this.memory.marks = incomingMarks
    this.memory.payments = protectedReplace.payments
    this.memory.settings = mergedSettings
    this.memory.initialized = true
    this.recordHistory({ user: 'Owner', action: 'Imported school data', record: `${this.memory.students.length} students`, oldValue: null, newValue: null })
    await this.persist()
    return this.getState()
  }

  async importResults({ marks, term }) {
    if (!this.memory) await this.initialize()
    const otherTermMarks = (this.memory.marks || []).filter((m) => m.term !== term)
    this.memory.marks = [...otherTermMarks, ...(marks || [])]

    if (this.memory.settings && !this.memory.settings.subjectsByClass) {
      this.memory.settings.subjectsByClass = createDefaultSubjectsByClass()
    }
    if (this.memory.settings?.subjectsByClass) {
      for (const mark of marks || []) {
        const student = this.memory.students.find((s) => s.regNo === mark.studentId || s.id === mark.studentId)
        const cls = mark.className || student?.className
        if (cls && this.memory.settings.subjectsByClass[cls]) {
          const exists = this.memory.settings.subjectsByClass[cls].some((s) => s.subject.toLowerCase() === mark.subject.toLowerCase())
          if (!exists) {
            this.memory.settings.subjectsByClass[cls].push({
              subject: mark.subject,
              maxWritten: mark.maxWritten || 100,
              maxOral: mark.maxOral || 0,
              passMarks: Math.floor(((mark.maxWritten || 100) + (mark.maxOral || 0)) * 0.33),
            })
          }
        }
      }
    }

    this.recordHistory({ user: 'Owner', action: 'Imported Examination Results', record: `${marks?.length || 0} marks for ${term}`, oldValue: null, newValue: null })
    await this.persist()
    return this.getState()
  }

  async clearResultsTerm({ term }) {
    if (!this.memory) await this.initialize()
    this.memory.marks = term === '__ALL__' ? [] : (this.memory.marks || []).filter((m) => m.term !== term)
    this.recordHistory({
      user: 'Owner',
      action: 'Cleared Exam Marks',
      record: term === '__ALL__' ? 'Cleared all exam marks' : `Cleared marks for ${term}`,
      oldValue: null,
      newValue: null,
    })
    await this.persist()
    return this.getState()
  }

  async clearAllMarks(user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can clear all exam marks.')
    if (!this.memory) await this.initialize()
    const oldCount = (this.memory.marks || []).length
    this.memory.marks = []
    this.recordHistory({
      user,
      action: 'Deleted all exam marks',
      record: 'Marks',
      oldValue: { count: oldCount },
      newValue: { count: 0 },
    })
    await this.persist()
    return this.getState()
  }

  async restoreBackup(data, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can restore a school backup.')
    if (!data || !Array.isArray(data.students) || !data.settings) throw new Error('Choose a complete AMS backup file.')
    if (!this.memory) await this.initialize()
    const oldValue = { students: this.memory.students.length, bills: this.memory.bills.length, marks: this.memory.marks.length }
    this.memory = migrateAndValidateState({
      ...initialState(),
      ...structuredClone(data),
      settings: { ...structuredClone(DEFAULT_SETTINGS), ...structuredClone(data.settings) },
      initialized: true,
    })
    this.recordHistory({ user, action: 'Restored backup', record: 'School data', oldValue, newValue: { students: this.memory.students.length, bills: this.memory.bills.length, marks: this.memory.marks.length } })
    await this.persist()
    return this.getState()
  }

  async updateSettings(settings, user = 'Owner') {
    if (!this.memory) await this.initialize()
    const oldValue = this.memory.settings
    const persistedSettings = validateAndPrepareSettingsUpdate(oldValue, settings)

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

  async backupNow() {
    throw new Error('Connect to Google Sheets (VITE_DATA_MODE=sheets) to save a Google Drive backup.')
  }

  async exportXlsx() {
    throw new Error('Connect to Google Sheets (VITE_DATA_MODE=sheets) to download an Excel (.xlsx) backup of your School Sheet.')
  }

  async enableDailyAutoBackup() {
    throw new Error('Connect to Google Sheets (VITE_DATA_MODE=sheets) to enable daily automatic Google Drive backups.')
  }

  async checkConnection() {
    return {
      connected: false,
      accessError: false,
      urlValid: false,
      local: true,
      host: '',
      version: '',
      sheetsReady: null,
      message: 'Running in local mode.',
      get: { ok: false, error: 'Local mode', latencyMs: 0, host: '' },
      post: { ok: false, error: 'Local mode', latencyMs: 0, host: '' },
    }
  }
}

export class SheetsAdapter extends LocalAdapter {
  constructor(url) {
    super()
    this.url = String(url || '').trim()
    this.lastSyncedAt = null
    this.dataVersion = 0
    this._lastWritePrevVersion = 0
    this._lastWriteSyncedInMemory = false
    this._needsBackgroundRefresh = false
    this._preloadedLoginState = null
    this.loadedAllYears = false
    this.loadedActiveYear = new Date().getFullYear()
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._onlineHandler = () => {
        this.syncQueue().catch(() => {})
      }
      window.addEventListener('online', this._onlineHandler)
    }
  }

  getToken() {
    try {
      return (typeof localStorage !== 'undefined' ? localStorage.getItem('ams-sheets-token') : '') || ''
    } catch {
      return ''
    }
  }

  getLastSyncedAt() {
    return this.lastSyncedAt
  }

  getDataVersion() {
    return this.dataVersion
  }

  isOnline() {
    return typeof navigator === 'undefined' ? true : navigator.onLine !== false
  }

  async checkConnection() {
    const check = validateAppsScriptUrl(this.url)
    if (!check.valid) {
      return {
        connected: false,
        accessError: false,
        urlValid: false,
        host: check.host,
        version: '',
        sheetsReady: null,
        message: check.error,
        get: { ok: false, error: check.error, latencyMs: 0, host: check.host },
        post: { ok: false, error: check.error, latencyMs: 0, host: check.host },
      }
    }

    if (!this.isOnline()) {
      const offlineMessage = formatFriendlyError(null, true)
      return {
        connected: false,
        offline: true,
        accessError: false,
        urlValid: true,
        host: check.host,
        version: '',
        sheetsReady: null,
        message: offlineMessage,
        get: { ok: false, error: offlineMessage, latencyMs: 0, host: check.host },
        post: { ok: false, error: offlineMessage, latencyMs: 0, host: check.host },
      }
    }

    const [getPing, postPing] = await Promise.all([
      testPingGet(check.url),
      testPingPost(check.url),
    ])

    const ver = String(postPing.version || getPing.version || '').trim()
    const isLegacyPingAuthError = Boolean(
      getPing.ok && !postPing.ok && /sign in to the school office/i.test(String(postPing.error || '')),
    )
    const isOutdatedBackend = Boolean(
      (getPing.ok && (/^1\./.test(ver) || /^2\.0\./.test(ver) || isLegacyPingAuthError))
      || (postPing.ok && (/^1\./.test(ver) || /^2\.0\./.test(ver))),
    )
    const connected = Boolean(postPing.ok && !isOutdatedBackend)
    const isOfflineNow = !this.isOnline()
    const message = connected
      ? ''
      : isOutdatedBackend
        ? `Apps Script Web App is still on v${ver || '1.0.0'}. In Google Sheet -> Extensions -> Apps Script, save the latest Code.gs (v2.6.0), then click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.`
        : (getPing.ok && !postPing.ok)
          ? `Apps Script${getPing.version ? ` v${getPing.version}` : ''} responded to read test (GET), but browser write test (POST) failed: ${postPing.error || 'Network error'}`
          : formatFriendlyError(postPing.error || getPing.error, isOfflineNow)

    return {
      connected,
      offline: isOfflineNow,
      accessError: !connected && !isOfflineNow && !isOutdatedBackend,
      outdatedBackend: isOutdatedBackend,
      urlValid: true,
      host: check.host,
      version: postPing.version || getPing.version || '',
      sheetsReady: postPing.sheetsReady ?? getPing.sheetsReady ?? null,
      get: getPing,
      post: postPing,
      message,
    }
  }

  consumePreloadedLoginState() {
    if (!this._preloadedLoginState) return null
    const copy = structuredClone(this._preloadedLoginState)
    this._preloadedLoginState = null
    return copy
  }

  consumeInMemorySyncedState() {
    if (!this._lastWriteSyncedInMemory || !this.memory) return null
    this._lastWriteSyncedInMemory = false
    return structuredClone(this.memory)
  }

  consumeNeedsBackgroundRefresh() {
    const needed = Boolean(this._needsBackgroundRefresh)
    this._needsBackgroundRefresh = false
    return needed
  }

  _upsertBillInMemory(billObj) {
    if (!this.memory || !billObj || typeof billObj !== 'object') return false
    const list = this.memory.bills || (this.memory.bills = [])
    const normalized = {
      ...billObj,
      month: normalizeSheetMonthLabel(billObj.month),
    }
    const idx = list.findIndex((b) =>
      (normalized.id && String(b.id) === String(normalized.id))
      || (String(b.studentId) === String(normalized.studentId) && normalizeSheetMonthLabel(b.month) === normalized.month),
    )
    if (idx >= 0) list[idx] = { ...list[idx], ...normalized }
    else list.push(normalized)
    return true
  }

  _upsertPaymentInMemory(payObj) {
    if (!this.memory || !payObj || typeof payObj !== 'object') return false
    const list = this.memory.payments || (this.memory.payments = [])
    const normalized = {
      ...payObj,
      month: normalizeSheetMonthLabel(payObj.month),
    }
    const idx = list.findIndex((p) => String(p.id) === String(normalized.id))
    if (idx >= 0) list[idx] = { ...list[idx], ...normalized }
    else list.push(normalized)
    if (normalized.studentId && normalized.month && normalized.date) {
      const bill = (this.memory.bills || []).find(
        (b) => String(b.studentId) === String(normalized.studentId) && normalizeSheetMonthLabel(b.month) === normalized.month,
      )
      if (bill) bill.paymentDate = normalized.date
    }
    return true
  }

  _upsertMarkInMemory(markObj) {
    if (!this.memory || !markObj || typeof markObj !== 'object') return false
    const list = this.memory.marks || (this.memory.marks = [])
    const normalizedMark = {
      ...markObj,
      studentId: String(markObj.studentId || '').trim(),
      className: String(markObj.className || '').trim(),
      term: String(markObj.term || '').trim(),
      subject: String(markObj.subject || '').trim(),
      written: markObj.absent ? 0 : Number(markObj.written || 0),
      oral: markObj.absent ? 0 : Number(markObj.oral || 0),
      total: markObj.absent ? 0 : (markObj.total !== undefined ? Number(markObj.total || 0) : (Number(markObj.written || 0) + Number(markObj.oral || 0))),
    }
    const makeKey = (m) => [
      String(m?.studentId || '').trim().toLowerCase(),
      String(m?.session || '').trim().toLowerCase(),
      String(m?.term || '').trim().toLowerCase(),
      String(m?.subject || '').trim().toLowerCase(),
    ].join('|')
    const targetComposite = makeKey(normalizedMark)
    const idx = list.findIndex((m) => (
      (normalizedMark.id !== undefined && String(m.id) === String(normalizedMark.id))
      || (normalizedMark.studentId && normalizedMark.subject && makeKey(m) === targetComposite)
    ))
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...normalizedMark }
      this.memory.marks = list.filter((m, i) => i === idx || (makeKey(m) !== targetComposite && (!normalizedMark.id || String(m.id) !== String(normalizedMark.id))))
    } else {
      list.push(normalizedMark)
    }
    return true
  }

  _upsertStudentInMemory(studentObj, rawInput = null) {
    if (!this.memory || !studentObj || typeof studentObj !== 'object') return false
    const { updatedBills, ...cleanStudent } = studentObj
    const students = this.memory.students || (this.memory.students = [])
    const sid = String(cleanStudent.id || cleanStudent.regNo || '')
    if (!sid) return false
    const idx = students.findIndex((s) => String(s.id) === sid || String(s.regNo) === sid)
    if (idx >= 0) students[idx] = { ...students[idx], ...cleanStudent }
    else students.push(cleanStudent)

    if (cleanStudent.familyId) {
      const families = this.memory.families || (this.memory.families = [])
      if (!families.some((f) => String(f.familyId || f.id) === String(cleanStudent.familyId))) {
        families.push({
          id: cleanStudent.familyId,
          familyId: cleanStudent.familyId,
          fatherName: cleanStudent.fatherName || '',
          contactNo: '',
          address: '',
        })
      }
    }
    if (rawInput && this.memory.settings) {
      if (rawInput.discountLocked !== undefined) {
        const set = new Set((this.memory.settings.discountLockedIds || []).map(String))
        if (rawInput.discountLocked) set.add(sid)
        else set.delete(sid)
        this.memory.settings.discountLockedIds = Array.from(set)
      }
      if (rawInput.tuitionWaived !== undefined) {
        const set = new Set((this.memory.settings.tuitionWaivedIds || []).map(String))
        if (rawInput.tuitionWaived) set.add(sid)
        else set.delete(sid)
        this.memory.settings.tuitionWaivedIds = Array.from(set)
      }
    }
    if (Array.isArray(updatedBills)) {
      updatedBills.forEach((b) => this._upsertBillInMemory(b))
    }
    return true
  }

  async _tryFinishInMemorySync(remoteResult, patchFn) {
    const prevVer = Number(this._lastWritePrevVersion || 0)
    const nextVer = Number(remoteResult?.dataVersion || 0)
    if (!this.isOnline() || !this.memory?.initialized || nextVer <= 0) {
      this._lastWriteSyncedInMemory = false
      return false
    }
    try {
      const ok = patchFn()
      if (ok === false) {
        this._lastWriteSyncedInMemory = false
        return false
      }
      this.memory.dataVersion = nextVer
      await this.persist()
      this._lastWriteSyncedInMemory = true
      if (prevVer > 0 && nextVer !== prevVer + 1) {
        this._needsBackgroundRefresh = true
      }
      return true
    } catch {
      this._lastWriteSyncedInMemory = false
      return false
    }
  }

  async request(action, data = {}, token = '', options = {}) {
    const result = await postAction(this.url, action, data, token, options)
    return result.data
  }

  async executeWrite(action, data, { retryable = true, fallbackLocal = null, timeoutMs } = {}) {
    this._lastWriteSyncedInMemory = false
    const prevVer = Number(this.dataVersion || 0)
    this._lastWritePrevVersion = prevVer
    const token = this.getToken()
    const payloadData = (
      data
      && typeof data === 'object'
      && !Array.isArray(data)
      && this.dataVersion > 0
      && data.expectedDataVersion === undefined
    )
      ? { ...data, expectedDataVersion: this.dataVersion }
      : data

    if (!this.isOnline()) {
      if (!retryable) {
        throw new Error('Connect to the internet before completing this action.')
      }
      const localResult = fallbackLocal ? await fallbackLocal() : null
      this.enqueue(action, payloadData, 'Offline: queued for sync')
      return localResult
    }

    try {
      const result = await this.request(action, payloadData, token, timeoutMs ? { timeoutMs } : {})
      this.lastSyncedAt = new Date().toISOString()
      if (result && typeof result === 'object' && result.dataVersion !== undefined) {
        this.dataVersion = Number(result.dataVersion)
      }
      return result
    } catch (err) {
      if (err?.code === 'CONFLICT') {
        throw err
      }
      // Only queue offline writes; online failures must fail immediately instead of stacking phantom pending writes
      if (retryable && !this.isOnline() && ['NETWORK_ERROR', 'TIMEOUT', 'HTTP_ERROR'].includes(err?.code)) {
        this.enqueue(action, payloadData, err.message)
      }
      throw err
    }
  }

  async login(name, password, role) {
    const targetYear = Number(this.loadedActiveYear || new Date().getFullYear())
    const res = await this.request('login', {
      name,
      password,
      role,
      includeInitialData: true,
      year: targetYear,
    })
    const { initialData, ...user } = (res && typeof res === 'object') ? res : {}
    if (typeof localStorage !== 'undefined' && user?.token) {
      localStorage.setItem('ams-sheets-token', user.token)
      localStorage.setItem('ams-sheets-user', JSON.stringify(user))
    }
    if (initialData && typeof initialData === 'object') {
      this.loadedAllYears = false
      this.loadedActiveYear = Number(initialData.activeYear || targetYear)
      this.memory = migrateAndValidateState({
        ...initialState(),
        ...initialData,
        initialized: true,
      })
      this.lastSyncedAt = new Date().toISOString()
      this.dataVersion = Number(initialData.dataVersion ?? initialData.settings?.dataVersion ?? 0)
      this._preloadedLoginState = structuredClone(this.memory)
      await this.persist()
    } else {
      this._preloadedLoginState = null
    }
    return user
  }

  async initialize() {
    const key = this.getStorageKey()
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        this.memory = migrateAndValidateState(parsed)
        return this.memory
      } catch {
        // Ignore invalid cached state
      }
    }
    this.memory = initialState()
    return this.memory
  }

  async getVersion() {
    const res = await fetchRemoteVersion(this.url, this.getToken())
    return res
  }

  setDataVersion(version) {
    const next = Number(version || 0)
    if (Number.isFinite(next) && next > 0) {
      this.dataVersion = next
      if (this.memory && typeof this.memory === 'object') {
        this.memory.dataVersion = next
      }
    }
  }

  async getState(options = {}) {
    if (!this.isOnline()) {
      if (!this.memory) await this.initialize()
      const hasCached = typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(this.getStorageKey()))
      if (!hasCached && !this.memory?.initialized) {
        throw new Error('School records are not available offline on this device yet. Connect to the internet and sign in first.')
      }
      return structuredClone(this.memory)
    }

    const targetYear = Number(options?.year || this.loadedActiveYear || new Date().getFullYear())
    const allYears = Boolean(options?.allYears ?? this.loadedAllYears)
    const fullHistory = Boolean(options?.fullHistory ?? (this.loadedAllYears && !this.memory?.historyTrimmed))
    const result = await getAllData(this.url, this.getToken(), {
      year: targetYear,
      allYears,
      fullHistory,
    })
    this.loadedAllYears = allYears
    this.loadedActiveYear = Number(result?.activeYear || targetYear)
    this.memory = migrateAndValidateState({
      ...initialState(),
      ...result,
      initialized: true,
    })
    this.lastSyncedAt = new Date().toISOString()
    this.dataVersion = Number(result?.dataVersion ?? result?.settings?.dataVersion ?? 0)
    await this.persist()
    return structuredClone(this.memory)
  }

  async save(collection, record, user = 'Admin') {
    if (collection === 'settings') {
      return this.updateSettings(record, user)
    }
    if (collection === 'payments') {
      return this.recordStudentPayment(record, user)
    }
    return this.executeWrite('saveRecord', { collection, record, user }, {
      retryable: true,
      fallbackLocal: () => super.save(collection, record, user),
    })
  }

  async saveStudent(student, user = 'Admin', mode = 'update') {
    const res = await this.executeWrite(
      'saveStudent',
      { student, mode },
      {
        retryable: true,
        fallbackLocal: () => super.saveStudent(student, user, mode),
      },
    )
    await this._tryFinishInMemorySync(res, () => this._upsertStudentInMemory(res, student))
    return res
  }

  async saveMarks(marks, user = 'Admin') {
    const res = await this.executeWrite(
      'saveMarks',
      { marks },
      {
        retryable: true,
        fallbackLocal: () => super.saveMarks(marks, user),
      },
    )
    const list = Array.isArray(res) ? res : res?.marks
    await this._tryFinishInMemorySync(res, () => {
      if (!Array.isArray(list)) return false
      list.forEach((m) => this._upsertMarkInMemory(m))
      return true
    })
    return res
  }

  async setStudentStatus(id, status, reason = '', user = 'Admin', role = 'Admin') {
    const res = await this.executeWrite(
      'setStatus',
      { studentId: id, status, reason },
      {
        retryable: true,
        fallbackLocal: () => super.setStudentStatus(id, status, reason, user, role),
      },
    )
    await this._tryFinishInMemorySync(res, () => {
      const sid = String(id || '')
      const target = (this.memory?.students || []).find((s) => String(s.id) === sid || String(s.regNo) === sid)
      if (!target) return false
      target.status = status
      target.leavingReason = String(reason || '')
      return true
    })
    return res
  }

  async readmitStudent(studentIdOrPayload, options = {}) {
    const payload = typeof studentIdOrPayload === 'object' && studentIdOrPayload !== null
      ? studentIdOrPayload
      : { studentId: studentIdOrPayload, ...options }
    const res = await this.executeWrite(
      'readmitStudent',
      payload,
      {
        retryable: true,
        fallbackLocal: () => super.readmitStudent(studentIdOrPayload, options),
      },
    )
    await this._tryFinishInMemorySync(res, () => this._upsertStudentInMemory(res))
    return res
  }

  async removeStudent(id, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can permanently delete a student.')
    const res = await this.executeWrite(
      'deleteStudent',
      { studentId: id },
      {
        retryable: true,
        fallbackLocal: () => super.removeStudent(id, user, role),
      },
    )
    await this._tryFinishInMemorySync(res, () => {
      const sid = String(id || '')
      this.memory.students = (this.memory?.students || []).filter((s) => String(s.id) !== sid && String(s.regNo) !== sid)
      return true
    })
    return res
  }

  async generateBills({ month, className = '' }, user = 'Admin') {
    return this.executeWrite(
      'generateBills',
      { month, className },
      {
        retryable: true,
        fallbackLocal: () => super.generateBills({ month, className }, user),
      },
    )
  }

  async setReceived(bill, amount, date) {
    const currentBill = this.memory?.bills?.find((entry) => String(entry.id) === String(bill.id)) || bill
    const received = Number(amount)
    if (!Number.isFinite(received) || received < 0) throw new Error('Enter an amount of zero or more.')
    if (received < Number(currentBill.received || 0)) {
      throw new Error('Received amounts cannot be reduced here. Contact the Owner to correct a payment.')
    }
    if (received > Number(currentBill.totalPayable || 0)) {
      throw new Error('Received cannot be greater than the bill total.')
    }
    const difference = received - Number(currentBill.received || 0)
    if (!difference) {
      if (!date || date === currentBill.paymentDate) return currentBill
      const dateRes = await this.executeWrite(
        'updatePaymentDate',
        { studentId: currentBill.studentId, month: currentBill.month, date },
        {
          retryable: true,
          fallbackLocal: async () => {
            if (!this.memory) await this.initialize()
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
          },
        },
      )
      await this._tryFinishInMemorySync(dateRes, () => {
        const nextBill = { ...currentBill, paymentDate: date }
        this._upsertBillInMemory(nextBill)
        const payment = [...(this.memory?.payments || [])].reverse().find(
          (p) => String(p.studentId) === String(currentBill.studentId) && normalizeSheetMonthLabel(p.month) === normalizeSheetMonthLabel(currentBill.month),
        )
        if (payment) payment.date = date
        return true
      })
      return dateRes
    }

    const matchedStudent = this.memory?.students?.find((s) => String(s.id) === String(currentBill.studentId) || String(s.regNo) === String(currentBill.studentId))
    const payload = {
      studentId: currentBill.studentId,
      month: currentBill.month,
      amount: difference,
      date: date || new Date().toISOString().slice(0, 10),
      familyId: currentBill.familyId || matchedStudent?.familyId || '',
    }
    const payRes = await this.executeWrite(
      'recordPayment',
      payload,
      {
        retryable: true,
        fallbackLocal: async () => {
          if (!this.memory) await this.initialize()
          const next = { ...currentBill, ...getPaymentStatus(currentBill.totalPayable, received), paymentDate: payload.date }
          const index = this.memory.bills.findIndex((entry) => String(entry.id) === String(currentBill.id))
          if (index >= 0) this.memory.bills[index] = next
          else this.memory.bills.push(next)
          this.memory.payments.push({ id: crypto.randomUUID(), studentId: currentBill.studentId, month: currentBill.month, amount: difference, date: payload.date })
          this.recordHistory({ user: 'Admin', action: 'Queued payment', record: `bills/${currentBill.id}`, oldValue: currentBill, newValue: next })
          await this.persist()
          return next
        },
      },
    )
    await this._tryFinishInMemorySync(payRes, () => {
      if (!payRes || typeof payRes !== 'object') return false
      if (Array.isArray(payRes.updatedBills)) {
        payRes.updatedBills.forEach((b) => this._upsertBillInMemory(b))
      } else if (payRes.bill) {
        this._upsertBillInMemory(payRes.bill)
        if (payRes.nextBill) this._upsertBillInMemory(payRes.nextBill)
      } else {
        return false
      }
      if (payRes.payment) this._upsertPaymentInMemory(payRes.payment)
      return true
    })
    return payRes
  }

  async updateSettings(settings, user = 'Owner') {
    if (!this.memory) await this.initialize()
    const oldValue = this.memory.settings || DEFAULT_SETTINGS
    const persistedSettings = validateAndPrepareSettingsUpdate(oldValue, settings)

    if (!this.isOnline()) {
      const updated = await super.updateSettings(settings, user)
      this.enqueue('saveSettings', { settings: persistedSettings, user }, 'Offline: queued for sync')
      return updated
    }

    // Never mutate this.memory.settings before server confirmation when online!
    const remoteResult = await this.executeWrite(
      'saveSettings',
      { settings: persistedSettings, user },
      { retryable: true },
    )
    const { dataVersion: remoteVer, ...remoteSettingsOnly } = (remoteResult && typeof remoteResult === 'object') ? remoteResult : {}
    this.memory.settings = {
      ...this.memory.settings,
      ...persistedSettings,
      ...remoteSettingsOnly,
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
    await this._tryFinishInMemorySync(remoteResult, () => true)
    await this.persist()
    return structuredClone(this.memory.settings)
  }

  async changePassword(data) {
    let storedRole = ''
    try {
      const rawUser = typeof localStorage !== 'undefined' ? localStorage.getItem('ams-sheets-user') : ''
      storedRole = rawUser ? String(JSON.parse(rawUser)?.role || '') : ''
    } catch {}
    const effectiveActorRole = String(data?.actorRole || storedRole || '').trim()
    if (effectiveActorRole && effectiveActorRole !== 'Owner') {
      throw new Error('Only the School Owner can update or reset passwords.')
    }
    if (!this.isOnline()) throw new Error('Connect to the internet before changing a school password.')
    return this.request('changePassword', data, this.getToken())
  }

  async importData(data) {
    const duplicateMode = String(data?.duplicateMode || 'overwrite').toLowerCase()
    const payload = {
      students: data?.students || [],
      bills: data?.bills || [],
      payments: data?.payments || [],
      marks: data?.marks || [],
      duplicateMode,
      ...(data?.settings ? { settings: data.settings } : {}),
    }
    return this.executeWrite(
      'importData',
      { ...payload, user: 'Owner' },
      {
        retryable: true,
        fallbackLocal: () => super.importData({ ...data, duplicateMode }),
      },
    )
  }

  async importResults({ marks, term }) {
    return this.executeWrite(
      'importResults',
      { marks, term, user: 'Owner' },
      {
        retryable: true,
        fallbackLocal: () => super.importResults({ marks, term }),
      },
    )
  }

  async clearResultsTerm({ term }) {
    return this.executeWrite(
      'clearResultsTerm',
      { term, user: 'Owner' },
      {
        retryable: true,
        fallbackLocal: () => super.clearResultsTerm({ term }),
      },
    )
  }

  async recordStudentPayment({ studentId, month, amount, date, idempotencyKey = '', familyId = '' }, user = 'Admin') {
    const matchedStudent = this.memory?.students?.find((s) => String(s.id) === String(studentId) || String(s.regNo) === String(studentId))
    const payload = {
      studentId,
      month,
      amount: Number(amount),
      date: date || new Date().toISOString().slice(0, 10),
      idempotencyKey,
      familyId: familyId || matchedStudent?.familyId || '',
    }
    const res = await this.executeWrite(
      'recordPayment',
      payload,
      {
        retryable: true,
        fallbackLocal: () => super.recordStudentPayment(payload, user),
      },
    )
    await this._tryFinishInMemorySync(res, () => {
      if (!res || typeof res !== 'object') return false
      if (Array.isArray(res.updatedBills)) {
        res.updatedBills.forEach((b) => this._upsertBillInMemory(b))
      } else if (res.bill) {
        this._upsertBillInMemory(res.bill)
        if (res.nextBill) this._upsertBillInMemory(res.nextBill)
      } else {
        return false
      }
      if (res.payment) this._upsertPaymentInMemory(res.payment)
      return true
    })
    return res
  }

  async recordPaymentsBatch({ items = [] }, user = 'Admin') {
    const todayIso = new Date().toISOString().slice(0, 10)
    const normalizedItems = (Array.isArray(items) ? items : [])
      .filter((item) => item && Number(item.amount) > 0)
      .map((item) => {
        const matchedStudent = this.memory?.students?.find(
          (s) => String(s.id) === String(item.studentId) || String(s.regNo) === String(item.studentId),
        )
        return {
          studentId: item.studentId,
          month: item.month,
          amount: Number(item.amount),
          date: item.date || todayIso,
          idempotencyKey: item.idempotencyKey || '',
          familyId: item.familyId || matchedStudent?.familyId || '',
        }
      })
    if (!normalizedItems.length) return { count: 0, bills: [], payments: [] }

    try {
      const res = await this.executeWrite(
        'recordPaymentsBatch',
        { items: normalizedItems },
        {
          retryable: true,
          fallbackLocal: () => super.recordPaymentsBatch({ items: normalizedItems }, user),
        },
      )
      await this._tryFinishInMemorySync(res, () => {
        if (!res || !Array.isArray(res.bills) || !Array.isArray(res.payments)) return false
        res.bills.forEach((b) => this._upsertBillInMemory(b))
        res.payments.forEach((p) => this._upsertPaymentInMemory(p))
        return true
      })
      return res
    } catch (err) {
      // Graceful fallback if Apps Script deployment is still on v2.2.0 without recordPaymentsBatch
      if (/Unknown write action/i.test(err?.message || '')) {
        const billsMap = new Map()
        const payments = []
        for (const item of normalizedItems) {
          const single = await this.recordStudentPayment(item, user)
          if (single?.bill) billsMap.set(String(single.bill.id), single.bill)
          else if (single?.id) billsMap.set(String(single.id), single)
          if (single?.nextBill) billsMap.set(String(single.nextBill.id), single.nextBill)
          if (single?.payment) payments.push(single.payment)
        }
        return { count: payments.length || normalizedItems.length, bills: Array.from(billsMap.values()), payments }
      }
      throw err
    }
  }

  async receiveFamilyPayment({ familyId, amount, date, month, user = 'Admin', idempotencyKey = '' }) {
    const payload = {
      familyId,
      amount: Number(amount),
      date: date || new Date().toISOString().slice(0, 10),
      month,
      user,
      idempotencyKey,
    }
    const res = await this.executeWrite(
      'receiveFamilyPayment',
      payload,
      {
        retryable: true,
        fallbackLocal: () => super.receiveFamilyPayment(payload),
      },
    )
    await this._tryFinishInMemorySync(res, () => {
      if (!res || !Array.isArray(res.bills) || !Array.isArray(res.payments)) return false
      res.bills.forEach((b) => this._upsertBillInMemory(b))
      res.payments.forEach((p) => this._upsertPaymentInMemory(p))
      return true
    })
    return res
  }

  async deletePayment(paymentId, user = 'Admin', role = 'Admin', reason = '') {
    if (role !== 'Owner') throw new Error('Only the Owner can delete a recorded payment.')
    return this.executeWrite(
      'deletePayment',
      { paymentId, reason },
      {
        retryable: true,
        fallbackLocal: () => super.deletePayment(paymentId, user, role, reason),
      },
    )
  }

  async editPayment(paymentId, newAmount, newDate, user = 'Admin', role = 'Admin', reason = '') {
    if (role !== 'Owner') throw new Error('Only the Owner can edit a recorded payment.')
    return this.executeWrite(
      'editPayment',
      { paymentId, newAmount: Number(newAmount), newDate, reason },
      {
        retryable: true,
        fallbackLocal: () => super.editPayment(paymentId, newAmount, newDate, user, role, reason),
      },
    )
  }

  async recalculateBills({ month }, user = 'Admin') {
    const res = await this.executeWrite(
      'recalculateBills',
      { month },
      {
        retryable: true,
        fallbackLocal: () => super.recalculateBills({ month }, user),
      },
    )
    return { ...res, updatedCount: res?.updatedCount ?? res?.updated ?? 0 }
  }

  async carryOverpaymentForward({ studentId, month, reason = '' }, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') {
      throw new Error('Only the School Owner can carry an overpayment forward as advance credit.')
    }
    const credit = await super.carryOverpaymentForward({ studentId, month, reason }, user, role)
    const payload = {
      studentId,
      month,
      reason,
      credit,
      toMonth: credit?.toMonth,
      amount: credit?.amount,
      regNo: credit?.regNo,
    }
    await this.executeWrite('carryOverpaymentForward', payload, { retryable: true })
    return credit
  }

  async listUsers() {
    if (!this.isOnline()) return super.listUsers()
    return this.request('listUsers', {}, this.getToken())
  }

  async saveUser(userData, actorRole = 'Owner') {
    if (actorRole !== 'Owner') throw new Error('Only the Owner can manage user accounts.')
    if (!this.isOnline()) throw new Error('Connect to the internet before updating user accounts.')
    return this.request('saveUser', userData, this.getToken())
  }

  async deactivateUser(userId, actorRole = 'Owner') {
    if (actorRole !== 'Owner') throw new Error('Only the Owner can deactivate user accounts.')
    if (!this.isOnline()) throw new Error('Connect to the internet before deactivating user accounts.')
    return this.request('deactivateUser', { userId }, this.getToken())
  }

  async removeUser(userId, actorRole = 'Owner') {
    if (actorRole !== 'Owner') throw new Error('Only the Owner can remove user accounts.')
    if (!this.isOnline()) throw new Error('Connect to the internet before removing user accounts.')
    return this.request('removeUser', { userId }, this.getToken())
  }

  async promoteClass({ fromClass, targetClass, heldIds = [], user = 'Admin', overrideDestination = false }) {
    const payload = { fromClass, toClass: targetClass, holdStudentIds: heldIds, overrideDestination }
    return this.executeWrite(
      'promoteClass',
      payload,
      {
        retryable: true,
        fallbackLocal: () => super.promoteClass({ fromClass, targetClass, heldIds, user, overrideDestination }),
      },
    )
  }

  async backupNow() {
    if (!this.isOnline()) throw new Error('Connect to the internet to save a Google Drive backup.')
    const res = await this.executeWrite('backupNow', {}, { retryable: false, timeoutMs: 60000 })
    if (this.memory?.settings && res && typeof res === 'object') {
      this.memory.settings = {
        ...this.memory.settings,
        ...(res.lastAutoBackupAt ? { lastAutoBackupAt: res.lastAutoBackupAt } : {}),
        ...(res.folderUrl ? { backupFolderUrl: res.folderUrl } : {}),
        ...(res.url ? { lastBackupUrl: res.url } : {}),
      }
      await this.persist()
    }
    return res
  }

  async exportXlsx() {
    if (!this.isOnline()) throw new Error('Connect to the internet to download an Excel backup.')
    return this.executeWrite('exportXlsx', {}, { retryable: false, timeoutMs: 60000 })
  }

  async enableDailyAutoBackup() {
    if (!this.isOnline()) throw new Error('Connect to the internet to enable daily automatic Google Drive backups.')
    const res = await this.executeWrite('enableDailyAutoBackup', {}, { retryable: false, timeoutMs: 30000 })
    if (this.memory?.settings) {
      this.memory.settings = {
        ...this.memory.settings,
        dailyAutoBackupEnabled: true,
        ...(res?.folderUrl ? { backupFolderUrl: res.folderUrl } : {}),
      }
      await this.persist()
    }
    return res
  }

  async clearAllMarks(user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can clear all exam marks.')
    if (!this.isOnline()) {
      const res = await super.clearAllMarks(user, role)
      this.enqueue('clearResultsTerm', { term: '__ALL__', user }, 'Offline: queued for sync')
      return res
    }
    await this.executeWrite('clearResultsTerm', { term: '__ALL__', user }, { retryable: true })
    return this.getState()
  }

  async restoreBackup(data, user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can restore a school backup.')
    return this.executeWrite(
      'restoreBackup',
      { backup: data },
      {
        retryable: true,
        fallbackLocal: () => super.restoreBackup(data, user, role),
      },
    )
  }

  enqueue(action, data, errorMessage = '') {
    return enqueuePendingWrite(action, data, errorMessage)
  }

  getPendingCount() {
    return getPendingWrites().length
  }

  clearQueue() {
    clearPendingWrites()
  }

  async syncQueue() {
    const token = this.getToken()
    if (!this.isOnline() || !token) return { flushed: 0, remaining: getPendingWrites().length }
    const result = await retryFailedWrites(this.url, token)
    if (result.error && typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ams-sync-error', { detail: result.error }))
    }
    if (result.flushed > 0 && result.remaining === 0) {
      await this.getState()
    }
    return result
  }
}

export const dataAdapter = environment.VITE_DATA_MODE === 'sheets'
  ? new SheetsAdapter(environment.VITE_APPS_SCRIPT_URL)
  : new LocalAdapter()
