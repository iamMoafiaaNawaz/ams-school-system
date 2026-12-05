import * as XLSX from 'xlsx'
import {
  calculateFamilyBills,
  calculateStudentBill,
  calculateStudentMonthlyBill,
  deriveStudentAccount,
  resolveStudentMonthAccount,
  nextMonthName,
  previousMonthName,
  createDefaultSubjectsByClass,
  DEFAULT_CLASS_ORDER,
  DEFAULT_FEE_RATES,
  DEFAULT_SETTINGS,
  getPaymentStatus,
  nextAcademicYear,
  isNoFeeStudent,
  canPrintVoucher,
  distributeFamilyPayment,
  auditBills,
  naturalCompare,
  validateGradeBands,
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
  IMPORT_SCOPE,
  ACTIVE_2026_CONFIG,
  ACTIVE_2026_COLUMN_HOOKS,
  createWorkbook2026Hooks,
  detectActive2026WorkbookProfile,
} from './workbook2026Profile.js'

export { IMPORT_SCOPE, ACTIVE_2026_CONFIG, createWorkbook2026Hooks } from './workbook2026Profile.js'

import officialData from '../../public/AMS_Official_NovDec_2026.json'

export const STORAGE_KEY = 'ams-school-data-v3'
export const getStorageKey = () => getNamespacedKey(STORAGE_KEY)
export const CURRENT_SCHEMA_VERSION = 5
export const OFFICIAL_SEED_VERSION = 'nov-dec-2026-v1'
const OFFICIAL_SEED_PATH = '/AMS_Official_NovDec_2026.json'
const SAMPLE_PATH = '/AMS_Dummy_Data.xlsx'
const environment = import.meta.env || {}

const isDummyOrStaleSeed = (parsed) => {
  if (!parsed || typeof parsed !== 'object') return false
  const seedVer = parsed._officialSeedVersion || parsed.settings?.officialSeedVersion
  if (seedVer === OFFICIAL_SEED_VERSION) return false
  const students = Array.isArray(parsed.students) ? parsed.students : []
  const hasAliAslam = students.some((s) => String(s?.regNo || '') === '22001' && /^ali aslam$/i.test(String(s?.name || '').trim()))
  return Boolean(!seedVer && hasAliAslam)
}

export const initialState = () => ({
  _schemaVersion: CURRENT_SCHEMA_VERSION,
  _officialSeedVersion: '',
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
  if (raw._officialSeedVersion || raw.settings?.officialSeedVersion) {
    state._officialSeedVersion = String(raw._officialSeedVersion || raw.settings?.officialSeedVersion)
  }

  state.settings = {
    ...DEFAULT_SETTINGS,
    ...(state.settings || {}),
    schoolAddress: state.settings?.schoolAddress || state.settings?.address || '',
    schoolPhone: state.settings?.schoolPhone || state.settings?.phone || '',
    dueDateDay: state.settings?.dueDateDay ?? (state.settings?.dueDay !== undefined && state.settings?.dueDay !== '' ? Number(state.settings.dueDay) : DEFAULT_SETTINGS.dueDateDay),
    subjectPassPercentage: state.settings?.subjectPassPercentage ?? state.settings?.defaultSubjectPassPercent ?? DEFAULT_SETTINGS.defaultSubjectPassPercent ?? 33,
    subjectsByClass: state.settings?.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass || createDefaultSubjectsByClass(),
    classAcademicYears: state.settings?.classAcademicYears || DEFAULT_SETTINGS.classAcademicYears || {},
    grades: state.settings?.grades || DEFAULT_SETTINGS.grades,
    termNames: state.settings?.termNames || DEFAULT_SETTINGS.termNames,
    feeRates: { ...DEFAULT_FEE_RATES, ...(state.settings?.feeRates || {}) },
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

  state.bills = Array.isArray(state.bills) ? state.bills : []
  state.payments = Array.isArray(state.payments) ? state.payments : []
  state.advanceCredits = Array.isArray(state.advanceCredits) && state.advanceCredits.length > 0
    ? state.advanceCredits
    : (Array.isArray(state.settings?.advanceCreditsSeed) ? structuredClone(state.settings.advanceCreditsSeed) : [])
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
    paperFund: numeric(student.paperfund),
    other: numeric(student.other),
    photoLink: student.photolink || '',
  }
}

const HEADER_FIELD_ALIASES = {
  name: ['studentname', 'student name', 'studentsname', "student's name", 'nameofstudent', 'studentfullname', 'name', 'pupilname', 'fullname', 'childname', 'childsname', 'sname', 'student'],
  fatherName: ['fathersname', 'fathername', "father's name", 'father name', 'father', 'fname', 'guardianname', 'guardian', 'parentname', 'fatherguardianname', 'fatherhusbandname', 'nameofather'],
  regNo: ['regno', 'reg. no.', 'reg no', 'reg', 'regdno', 'regd', 'rno', 'regid', 'regcode', 'regnum', 'registrationno', 'registrationnumber', 'registrationid', 'registration', 'admissionno', 'admno', 'admnno', 'admn', 'adm', 'studentid', 'studentreg', 'rollreg', 'grno', 'gr', 'id'],
  className: ['class', 'classname', 'class name', 'classsec', 'classsection', 'grade', 'standard', 'std', 'cls', 'section', 'admclass'],
  nextClass: ['nextclass', 'next class', 'promotedclass', 'promoted class', 'promotedto', 'nextcls', 'promotionclass'],
  sex: ['sex', 'gender', 'mf', 'boygirl', 'boysgirls'],
  familyId: ['familyid', 'family id', 'family_id', 'familyno', 'familycode', 'familynumber', 'householdid', 'famid', 'famno', 'famcode', 'fid', 'fcode', 'family'],
  rollNo: ['rollno', 'roll no', 'rollnumber', 'roll', 'srno', 'sr', 'sno', 'serial', 'serialno'],
  status: ['status', 'enrolment', 'enrollment', 'state'],
  exemptionStatus: ['exemptionstatus', 'exemption', 'feecategory', 'category', 'concessiontype', 'waiver'],
  discountPercent: ['discount', 'discountpercent', 'discount%', 'concession', 'concession%'],
  discountAmount: ['discountamt', 'discountamount', 'discount amount', 'concessionamt', 'less'],
  admissionDate: ['admissiondate', 'admdate', 'doa', 'dateofadmission', 'joined'],
  monthlyFee: ['classfee', 'tuition', 'tuitionfee', 'monthlyfee', 'fee', 'basefee'],
  finalFee: ['finalfee', 'final fee', 'netfee', 'nettuition', 'payablefee', 'afterdiscount'],
  previousYearArrears: ['prvyeararrs', 'prv year arrs', 'prevyeararrs', 'previousyeararrears', 'prvyeararrears', 'prevyeararrears', 'prvyeararr', 'openingarrears'],
  nextYearArrears: ['nextyeararrs', 'next year arrs', 'nextyeararrears', 'closingarrears', 'nextyeararr', 'closingbal'],
  paperFund: ['paperfund', 'paper fund'],
  other: ['other', 'othercharges', 'misc'],
  totalPayable: ['finalfee', 'totalpayable', 'totaldue', 'netfee', 'payable', 'total', 'bill'],
  arrears: ['arrears', 'previousbalance', 'prevdues', 'balancebf', 'previousarrears', 'prevarrears', 'oldarrears', 'arrearsbalance', 'arrs'],
  received: ['received', 'paid', 'amountreceived', 'paidamount', 'deposited'],
  paymentDate: ['paymentdate', 'paiddate', 'receiptdate', 'entrydate', 'date'],
  comment: ['comment', 'comments', 'remarks', 'note', 'notes'],
}

const cleanHeaderKey = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '')

const CLASS_TAB_NAME_REGEX = /^(?:class\s*[-:]?\s*|grade\s*[-:]?\s*|std\s*[-:]?\s*)?(?:play\s*group|pg[jsl]?|p\.?g\.?|nursery|nur|prep|montessori|kg|k\.?g\.?(?:\s*[12i]+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleventh|twelfth|1st|2nd|3rd|[4-9]th|10th|[1-9]|10)(?:\s*[a-d])?$/i
const NON_STUDENT_SHEET_REGEX = /(?:^|\b)(?:result|results|gazz?ett?e?|gu?azz?ett?e?|marks?|exam|assessment|fee\s*structure|fee\s*rates?|fee\s*hist(?:ory|ry)|arr?e?ars?|arrers?|settings|summary|instructions|read\s*me|overview)(?:\b|$)/i
const YEAR_TAB_REGEX = /^(?:session\s*|year\s*|fy\s*)?(20\d{2})(?:\s*[-–/]\s*(?:20)?\d{2})?$/i

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const MONTH_PATTERNS = [
  ['January', /(?:^|[^a-z])(?:january|jan)(?![a-z])/i],
  ['February', /(?:^|[^a-z])(?:february|feb)(?![a-z])/i],
  ['March', /(?:^|[^a-z])(?:march|mar)(?![a-z])/i],
  ['April', /(?:^|[^a-z])(?:april|apr)(?![a-z])/i],
  ['May', /(?:^|[^a-z])(?:may)(?![a-z])/i],
  ['June', /(?:^|[^a-z])(?:june|jun)(?![a-z])/i],
  ['July', /(?:^|[^a-z])(?:july|jul)(?![a-z])/i],
  ['August', /(?:^|[^a-z])(?:august|aug)(?![a-z])/i],
  ['September', /(?:^|[^a-z])(?:september|sept|sep)(?![a-z])/i],
  ['October', /(?:^|[^a-z])(?:october|oct)(?![a-z])/i],
  ['November', /(?:^|[^a-z])(?:november|nov)(?![a-z])/i],
  ['December', /(?:^|[^a-z])(?:december|dec)(?![a-z])/i],
]

export function detectMonthFromText(text = '', fallbackYear = new Date().getFullYear()) {
  const str = String(text || '').trim()
  if (!str) return ''
  for (const [monthName, regex] of MONTH_PATTERNS) {
    if (regex.test(str)) {
      const yearMatch = str.match(/(?:^|[^0-9])(20\d{2})(?![0-9])/) || str.match(/(?:^|[-/_a-z])(1[5-9]|[2-4]\d)(?![0-9])/i)
      let year = fallbackYear
      if (yearMatch) {
        const rawYear = Number(yearMatch[1])
        year = yearMatch[1].length === 4 ? rawYear : 2000 + rawYear
      }
      return `${monthName} ${year}`
    }
  }

  // ISO dates: 2026-04-01, 2026/04/01, 2026-04
  const isoMatch = str.match(/^(20\d{2})[-/](\d{1,2})(?:[-/]\d{1,2})?(?:\s.*)?$/)
  if (isoMatch) {
    const year = Number(isoMatch[1])
    const m = Number(isoMatch[2])
    if (m >= 1 && m <= 12 && year >= 2005 && year <= 2045) {
      return `${MONTH_NAMES[m - 1]} ${year}`
    }
  }

  // Month/Year numeric: 04/2026, 4-2026, 04/26, 4-26
  const monthYearMatch = str.match(/^(\d{1,2})([-/.])(20\d{2}|1[5-9]|[2-4]\d)$/)
  if (monthYearMatch) {
    const m = Number(monthYearMatch[1])
    const rawY = Number(monthYearMatch[3])
    const year = monthYearMatch[3].length === 4 ? rawY : 2000 + rawY
    if (m >= 1 && m <= 12 && year >= 2005 && year <= 2045) {
      return `${MONTH_NAMES[m - 1]} ${year}`
    }
  }

  // Full numeric dates from Excel ({ raw: false } -> M/D/YY) or DD-MM-YYYY
  const fullDateMatch = str.match(/^(\d{1,2})([-/.])(\d{1,2})\2(20\d{2}|1[5-9]|[2-4]\d)(?:\s.*)?$/)
  if (fullDateMatch) {
    const [, p1, sep, p2, pYear] = fullDateMatch
    const a = Number(p1)
    const b = Number(p2)
    const rawY = Number(pYear)
    const year = pYear.length === 4 ? rawY : 2000 + rawY
    if (year >= 2005 && year <= 2045) {
      let monthNum = 0
      if (a > 12 && b >= 1 && b <= 12) {
        monthNum = b
      } else if (b > 12 && a >= 1 && a <= 12) {
        monthNum = a
      } else if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
        // SheetJS default SSF formats dates as M/D/YY; padded DD-MM-YYYY uses '-' with 2-digit day/month and 4-digit year
        const looksLikeDmyHyphen = sep === '-' && p1.length === 2 && p2.length === 2 && pYear.length === 4
        monthNum = looksLikeDmyHyphen ? b : a
      }
      if (monthNum >= 1 && monthNum <= 12) {
        return `${MONTH_NAMES[monthNum - 1]} ${year}`
      }
    }
  }

  return ''
}

export function detectTermFromText(text = '') {
  const str = String(text || '').trim()
  if (!str) return ''
  if (/(?:first|1st)\s*term|\bterm\s*1\b/i.test(str)) return 'First Term'
  if (/(?:mid|second|2nd|half\s*yearly)\s*term|\bmid\s*term\b|\bterm\s*2\b/i.test(str)) return 'Mid Term'
  if (/(?:final|annual|third|3rd)\s*term|\bfinal\b|\bannual\b/i.test(str)) return 'Final Term'
  return ''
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
const cleanPersonMatchKey = (value) => {
  if (!isRealNameValue(value)) return ''
  return String(value)
    .toLowerCase()
    .replace(/\b(?:s\/o|d\/o|w\/o|son\s+of|daughter\s+of|mr\.?|mrs\.?|ms\.?|miss|dr\.?|haji|prof\.?|master|baby)\b/gi, ' ')
    .replace(/\b(?:mohd|mohammad|mohammed|muhammed|md|m)\.?\b/gi, 'muhammad')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function inferClassNameFromSheetTitle(sheetName = '') {
  const trimmed = String(sheetName || '').trim()
  if (!trimmed) return ''
  if (CLASS_TAB_NAME_REGEX.test(trimmed)) {
    return trimmed.replace(/^class\s*[-:]?\s*/i, '').trim()
  }
  const stripped = trimmed
    .replace(/\b(?:result|results|gazz?ett?e?|guzz?ett?e?|marks?|exam|exams|asses+ment|fee\s*hist(?:ory|ry)|arrears?|arrers?|fee\s*entry|entry|sheet|list|register)\b/gi, '')
    .replace(/[-_()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (stripped && CLASS_TAB_NAME_REGEX.test(stripped)) {
    return stripped.replace(/^class\s*[-:]?\s*/i, '').trim()
  }
  return ''
}

function classifyWorkbookSheet(name = '', headers = [], rows = [], mapping = {}, context = {}) {
  const {
    hasPrimaryStudentSheet = false,
    latestYearTab = 0,
    hasGazetteSheet = false,
    importScope = IMPORT_SCOPE.ALL_YEARS,
    hooks = createWorkbook2026Hooks(),
  } = typeof context === 'boolean' ? { hasPrimaryStudentSheet: context } : (context || {})

  const trimmed = String(name || '').trim()
  const lowerHeaders = headers.map((h) => cleanHeaderKey(h))
  const yearMatch = trimmed.match(YEAR_TAB_REGEX)
  const detectedYear = yearMatch ? Number(yearMatch[1]) : 0
  const detectedMonth = detectMonthFromText(trimmed, detectedYear || undefined)
  const detectedTerm = detectTermFromText(trimmed)

  if (!rows.length || /^(?:read\s*me|instruction|instructions|overview|guide|notes|settings|summary)$/i.test(trimmed)) {
    return { role: 'ignore', detectedMonth: '', detectedTerm: '', detectedYear, reason: !rows.length ? 'Empty sheet' : 'Info / summary sheet' }
  }

  // Strict 2026-only active integration rules ("2026" master + "Fee Entry" Nov 2026 ref + "Result Guazette"; exclude 2025/2024/2023/Fee/Class Result/Class Position Calc)
  if (importScope === IMPORT_SCOPE.ACTIVE_2026) {
    if (ACTIVE_2026_CONFIG.activeYearSheetRegex.test(trimmed)) {
      return {
        role: 'students',
        detectedMonth: '',
        detectedTerm: '',
        detectedYear: ACTIVE_2026_CONFIG.targetYear,
        isActiveYearMaster: true,
        reason: '2026 active student master & MAR–FEB fee ledger',
      }
    }
    if (hooks.shouldExcludeSheet(trimmed)) {
      const isHistYear = ACTIVE_2026_CONFIG.historicalYearSheetRegex.test(trimmed)
      return {
        role: 'ignore',
        detectedMonth: '',
        detectedTerm: '',
        detectedYear,
        reason: isHistYear
          ? `Historical year (${trimmed}) excluded by 2026-only active policy`
          : `Helper / non-2026 sheet (${trimmed}) excluded by 2026-only active policy`,
      }
    }
    if (ACTIVE_2026_CONFIG.feeEntrySheetRegex.test(trimmed) || /fee\s*entry/i.test(trimmed)) {
      return {
        role: 'fee_history',
        detectedMonth: detectedMonth || ACTIVE_2026_CONFIG.feeEntryDefaultMonth,
        detectedTerm: '',
        detectedYear: ACTIVE_2026_CONFIG.targetYear,
        reason: 'Nov 2026 fee entry / collection reference (aligned to 2026 students, no duplicate students)',
      }
    }
    if (ACTIVE_2026_CONFIG.resultGazetteSheetRegex.test(trimmed) || /result|gazz?ett?e?|gu?azz?ett?e?|marks|exam/i.test(trimmed)) {
      return {
        role: 'results',
        detectedMonth: '',
        detectedTerm: detectedTerm || 'Final Term',
        detectedYear: ACTIVE_2026_CONFIG.targetYear,
        reason: '2026 Result Gazette marks & promotions',
      }
    }
    if (/fee\s*structure|fee\s*rates?|tuition\s*rates?|fee\s*chart|tariff/i.test(trimmed)) {
      return { role: 'fee_structure', detectedMonth: '', detectedTerm: '', detectedYear, reason: 'Fee structure rates sheet' }
    }
    return {
      role: 'ignore',
      detectedMonth: '',
      detectedTerm: '',
      detectedYear,
      reason: `Non-2026 sheet (${trimmed}) excluded by 2026-only active policy`,
    }
  }

  if (/fee\s*structure|fee\s*rates?|tuition\s*rates?|fee\s*chart|tariff/i.test(trimmed)) {
    return { role: 'fee_structure', detectedMonth: '', detectedTerm: '', detectedYear, reason: 'Fee structure rates sheet' }
  }
  const hasClassHeader = lowerHeaders.some((h) => h === 'class' || h === 'classname')
  const hasBaseFeeHeader = lowerHeaders.some((h) => /basetuition|tuitionfee|paperfundrate|examfeerate/.test(h))
  if (hasClassHeader && hasBaseFeeHeader && !mapping.name && !mapping.regNo) {
    return { role: 'fee_structure', detectedMonth: '', detectedTerm: '', detectedYear, reason: 'Class fee rate table' }
  }

  // Class summary sheets (e.g. "Class Result" with ~12 rows alongside "Result Guazette")
  const hasSummaryMetrics = lowerHeaders.some((h) => /pass|fail|appeared|totalstudents|passpercent/.test(h))
  if (
    (/^class\s*results?$/i.test(trimmed) && hasGazetteSheet)
    || /class\s*position\s*calc/i.test(trimmed)
    || (hasGazetteSheet && rows.length <= 25 && !mapping.name && !mapping.regNo && (hasClassHeader || hasSummaryMetrics))
  ) {
    return { role: 'ignore', detectedMonth: '', detectedTerm: '', detectedYear, reason: 'Class-wise result / position helper sheet' }
  }

  const subjectHeaderCount = lowerHeaders.filter((h) => /(english|math|urdu|islamic|islamiyat|science|social|pakstudy|computer|arabic|written|oral|obtained|percentage|grade|position)/.test(h)).length
  const hasFeeColumns = Boolean(mapping.monthlyFee || mapping.arrears || mapping.received || mapping.totalPayable)
  if (/result|gazz?ett?e?|gu?azz?ett?e?|marks|exam|report\s*card|assessment/i.test(trimmed) || (subjectHeaderCount >= 2 && !hasFeeColumns)) {
    return { role: 'results', detectedMonth: '', detectedTerm: detectedTerm || 'First Term', detectedYear, reason: 'Examination marks / gazette sheet' }
  }

  // Check for Family-Grouped Register format ("* ... [F0001]" / "[26001]")
  const sampleFirstCols = rows.slice(0, 10).map((r) => String(Object.values(r)[0] ?? '').trim())
  const isFamilyGroupedRegister = sampleFirstCols.some((val) => /\[\d+\]\s*$/.test(val) || (/^\*/.test(val) && /\[F\d+\]/i.test(val)))
  if (isFamilyGroupedRegister) {
    return { role: 'fee_history', detectedMonth: detectedMonth || '', detectedTerm: '', detectedYear, reason: 'Monthly family fee register' }
  }

  const isFeeHistoryName = /fee\s*register|fee\s*hist(?:ory|ry)|arr?e?ars?|arrers?|collection|ledger|monthly\s*fee|dues|challan|voucher|history/i.test(trimmed)
  const hasMonthHeader = lowerHeaders.some((h) => h === 'month' || h === 'monthyear' || h === 'feemonth' || h === 'billingmonth' || h === 'period')
  const hasWideMonthHeaders = headers.filter((h) => Boolean(detectMonthFromText(h, detectedYear || undefined))).length >= 2
  const isClassTab = Boolean(inferClassNameFromSheetTitle(trimmed))
  const isPrimaryRosterName = /(?:^|\b)(?:fee\s*entry|student\s*entry|data\s*entry|entry|students?|admission|enrol?l?ment|master|roster)(?:\b|$)/i.test(trimmed)

  // Year-named tabs ("2026", "2025", "2024", "2023") are yearly fee ledgers / archives, NOT duplicate student rosters
  if (detectedYear && (hasPrimaryStudentSheet || (latestYearTab && detectedYear < latestYearTab))) {
    const hasLedgerCols = hasWideMonthHeaders || hasMonthHeader || hasFeeColumns || lowerHeaders.some((h) => /fee|paid|recv|arrear|dues|bal|total|receipt/.test(h))
    if (hasLedgerCols) {
      return {
        role: 'fee_history',
        detectedMonth: detectedMonth || '',
        detectedTerm: '',
        detectedYear,
        reason: `Yearly fee history (${trimmed})`,
      }
    }
    return {
      role: 'ignore',
      detectedMonth: '',
      detectedTerm: '',
      detectedYear,
      reason: `Historical year archive (${trimmed})`,
    }
  }

  if (
    isFeeHistoryName
    || (!isPrimaryRosterName && (
      hasWideMonthHeaders
      || (hasMonthHeader && hasFeeColumns)
      || (detectedMonth && !isClassTab && (hasFeeColumns || hasPrimaryStudentSheet))
    ))
  ) {
    return { role: 'fee_history', detectedMonth: detectedMonth || '', detectedTerm: '', detectedYear, reason: detectedMonth ? `Monthly fee / arrears (${detectedMonth})` : 'Monthly fee / arrears history' }
  }

  if (mapping.name || mapping.regNo || isClassTab || isPrimaryRosterName) {
    return { role: 'students', detectedMonth: '', detectedTerm: '', detectedYear, reason: isClassTab ? `Class roster (${inferClassNameFromSheetTitle(trimmed)})` : 'Student & fee entry sheet' }
  }

  return { role: 'ignore', detectedMonth: '', detectedTerm: '', detectedYear, reason: 'Unrecognized layout' }
}

function detectHeaderRowIndex(matrix = []) {
  const limit = Math.min(matrix.length, 30)
  let bestRow = 0
  let bestScore = -1
  const keywordSet = new Set(Object.values(HEADER_FIELD_ALIASES).flat().map(cleanHeaderKey))

  for (let r = 0; r < limit; r++) {
    const row = Array.isArray(matrix[r]) ? matrix[r] : []
    const nonEmpty = row.map((cell) => String(cell ?? '').trim()).filter(Boolean)
    if (nonEmpty.length < 2) continue
    let keywordMatches = 0
    for (const cell of nonEmpty) {
      const cleaned = cleanHeaderKey(cell)
      if (keywordSet.has(cleaned)) keywordMatches += 3
      else if (/(name|reg|class|father|family|roll|fee|paid|arrears|gender|sex|adm)/.test(cleaned)) keywordMatches += 1
    }
    const score = keywordMatches * 10 + nonEmpty.length
    if (score > bestScore) {
      bestScore = score
      bestRow = r
    }
  }
  return bestRow
}

const SUB_HEADER_TOKEN_REGEX = /^(?:fee|tuition|tuition\s*fee|monthly\s*fee|paid|received|recv|recvd|deposit|deposited|arrear|arrears|arr|arrs|prev|due|dues|bal|balance|rem|remaining|total|payable|net|bill|date|paid\s*date|comment|comments|remark|remarks|note|notes|w|o|written|oral|theory|practical|viva|obt|obtained|max|status)$/i

function buildMergedHeaderValueMap(merges = [], matrix = [], rowIdx) {
  const map = new Map()
  for (const merge of merges) {
    if (merge.s.r <= rowIdx && merge.e.r >= rowIdx) {
      const val = String(matrix[merge.s.r]?.[merge.s.c] ?? '').trim()
      if (!val) continue
      const spanCols = merge.e.c - merge.s.c + 1
      // Ignore full-width report title banners merged across >6 cols when not a month header
      if (spanCols > 6 && !detectMonthFromText(val) && /(?:school|statement|register|gazette|report|academy|model)/i.test(val)) {
        continue
      }
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        map.set(c, val)
      }
    }
  }
  return map
}

function sheetToHeaderRows(sheet, explicitHeaderRow) {
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false })
  if (!matrix.length) return { headerRowIndex: 0, headers: [], rows: [], matrix: [] }
  const merges = sheet?.['!merges'] || []
  const detectedRow = explicitHeaderRow !== undefined ? Number(explicitHeaderRow) : detectHeaderRowIndex(matrix)
  let effectiveHeaderRow = detectedRow
  let dataStartRow = detectedRow + 1

  const rawRow = Array.isArray(matrix[detectedRow]) ? matrix[detectedRow] : []
  const maxCols = Math.max(
    rawRow.length,
    detectedRow > 0 && Array.isArray(matrix[detectedRow - 1]) ? matrix[detectedRow - 1].length : 0,
    detectedRow + 1 < matrix.length && Array.isArray(matrix[detectedRow + 1]) ? matrix[detectedRow + 1].length : 0,
  )

  let combinedHeaderCells = Array.from({ length: maxCols }, (_, idx) => String(rawRow[idx] ?? '').trim())

  if (explicitHeaderRow === undefined) {
    // Case A: Row above detectedRow is a group header row (e.g. merged "April 2026" above Fee/Paid/Bal, or vertical Name/Reg)
    if (detectedRow > 0) {
      const parentRow = Array.isArray(matrix[detectedRow - 1]) ? matrix[detectedRow - 1] : []
      const parentMergeMap = buildMergedHeaderValueMap(merges, matrix, detectedRow - 1)
      const parentNonEmptyCount = parentRow.map((c) => String(c ?? '').trim()).filter(Boolean).length
      const hasVerticalMergeIntoCurrent = merges.some((m) => m.s.r === detectedRow - 1 && m.e.r >= detectedRow)
      const subHeaderHits = combinedHeaderCells.filter((cell) => SUB_HEADER_TOKEN_REGEX.test(cell)).length
      const parentLooksLikeTitleBanner = parentNonEmptyCount === 1
        && !hasVerticalMergeIntoCurrent
        && !detectMonthFromText(String(parentRow.find((c) => String(c ?? '').trim()) || ''))
        && /(?:school|statement|register|gazette|report|academy|model)/i.test(String(parentRow.find((c) => String(c ?? '').trim()) || ''))

      if (!parentLooksLikeTitleBanner && (hasVerticalMergeIntoCurrent || subHeaderHits >= 2 || (parentNonEmptyCount >= 2 && combinedHeaderCells.some((c) => !c)))) {
        let lastParentGroup = ''
        let lastGroupStart = -1
        combinedHeaderCells = combinedHeaderCells.map((childVal, idx) => {
          const directOrMergedParent = parentMergeMap.get(idx) ?? String(parentRow[idx] ?? '').trim()
          let parentVal = directOrMergedParent
          if (directOrMergedParent) {
            lastParentGroup = directOrMergedParent
            lastGroupStart = idx
          } else if (SUB_HEADER_TOKEN_REGEX.test(childVal) && lastParentGroup && idx - lastGroupStart <= 6) {
            parentVal = lastParentGroup
          } else if (!SUB_HEADER_TOKEN_REGEX.test(childVal)) {
            lastParentGroup = ''
          }
          if (!childVal && parentVal) return parentVal
          if (childVal && parentVal && cleanHeaderKey(childVal) !== cleanHeaderKey(parentVal)) {
            if (!childVal.toLowerCase().includes(parentVal.toLowerCase())) {
              return `${parentVal} ${childVal}`
            }
          }
          return childVal
        })
      }
    }

    // Case B: Row immediately below detectedRow is a sub-header row (e.g. Fee | Paid | Bal or Written | Oral)
    if (dataStartRow < matrix.length) {
      const nextRow = Array.isArray(matrix[dataStartRow]) ? matrix[dataStartRow] : []
      const nextCells = Array.from({ length: maxCols }, (_, idx) => String(nextRow[idx] ?? '').trim())
      const nextSubHits = nextCells.filter((c) => SUB_HEADER_TOKEN_REGEX.test(c)).length
      const headerMergeMap = buildMergedHeaderValueMap(merges, matrix, detectedRow)
      const identityColsEmptyInNext = combinedHeaderCells.every((h, idx) => {
        const clean = cleanHeaderKey(h)
        if (/^(?:studentname|name|regno|registrationno|fathersname|fathername|srno|rollno)$/.test(clean)) {
          return !nextCells[idx] || SUB_HEADER_TOKEN_REGEX.test(nextCells[idx])
        }
        return true
      })
      if (nextSubHits >= 2 && identityColsEmptyInNext) {
        let lastGroup = ''
        let lastGroupCol = -1
        combinedHeaderCells = combinedHeaderCells.map((parentCell, idx) => {
          const baseParent = headerMergeMap.get(idx) ?? parentCell
          const subCell = nextCells[idx]
          if (baseParent) {
            lastGroup = baseParent
            lastGroupCol = idx
          } else if (SUB_HEADER_TOKEN_REGEX.test(subCell) && lastGroup && idx - lastGroupCol <= 6) {
            lastGroup = lastGroup
          } else if (!SUB_HEADER_TOKEN_REGEX.test(subCell)) {
            lastGroup = ''
          }
          const effectiveParent = baseParent || (SUB_HEADER_TOKEN_REGEX.test(subCell) ? lastGroup : '')
          if (!subCell) return effectiveParent
          if (!effectiveParent) return subCell
          if (cleanHeaderKey(subCell) === cleanHeaderKey(effectiveParent)) return effectiveParent
          if (subCell.toLowerCase().includes(effectiveParent.toLowerCase())) return subCell
          return `${effectiveParent} ${subCell}`
        })
        dataStartRow += 1
      }
    }
  }

  const seen = new Map()
  const headers = combinedHeaderCells.map((cell, idx) => {
    const base = String(cell ?? '').trim() || `Column ${idx + 1}`
    const count = (seen.get(base) || 0) + 1
    seen.set(base, count)
    return count === 1 ? base : `${base} (${count})`
  })

  // Record vertical merges (s.c === e.c) so callers can fill merged class/father/family cells safely
  const verticalMergeValues = new Map()
  for (const merge of merges) {
    if (merge.s.c !== merge.e.c || merge.s.r < dataStartRow) continue
    const val = String(matrix[merge.s.r]?.[merge.s.c] ?? '').trim()
    if (!val) continue
    for (let r = merge.s.r + 1; r <= merge.e.r; r++) {
      verticalMergeValues.set(`${r}:${merge.s.c}`, val)
    }
  }

  const rows = []
  for (let r = dataStartRow; r < matrix.length; r++) {
    const rawDataRow = Array.isArray(matrix[r]) ? matrix[r] : []
    const hasAnyValue = rawDataRow.some((cell) => String(cell ?? '').trim() !== '')
    if (!hasAnyValue) continue
    const obj = {}
    const mergedFallback = {}
    headers.forEach((h, idx) => {
      obj[h] = rawDataRow[idx] ?? ''
      if (!String(obj[h]).trim() && verticalMergeValues.has(`${r}:${idx}`)) {
        mergedFallback[h] = verticalMergeValues.get(`${r}:${idx}`)
      }
    })
    Object.defineProperty(obj, '__mergedFallback', { value: mergedFallback, enumerable: false })
    rows.push(obj)
  }
  return { headerRowIndex: effectiveHeaderRow, headers, rows, matrix }
}

function suggestMappingFromHeaders(headers = []) {
  const mapping = {}
  const used = new Set()
  const cleanedHeaders = headers.map((h) => ({ raw: h, clean: cleanHeaderKey(h) }))
  const fieldOrder = [
    'name', 'fatherName', 'regNo', 'className', 'nextClass', 'familyId', 'sex', 'rollNo',
    'status', 'exemptionStatus', 'discountPercent', 'discountAmount', 'admissionDate',
    'previousYearArrears', 'nextYearArrears', 'finalFee',
    'monthlyFee', 'paperFund', 'other', 'totalPayable', 'arrears', 'received', 'paymentDate', 'comment',
  ]

  // Pass 1: exact alias matches across all fields (prevents generic partial matches stealing exact columns)
  for (const field of fieldOrder) {
    const cleanedAliases = (HEADER_FIELD_ALIASES[field] || []).map(cleanHeaderKey)
    const exact = cleanedHeaders.find((h) => !used.has(h.raw) && cleanedAliases.includes(h.clean))
    if (exact) {
      mapping[field] = exact.raw
      used.add(exact.raw)
    }
  }

  // Pass 2: safe partial matches for remaining unmapped fields
  for (const field of fieldOrder) {
    if (mapping[field]) continue
    const cleanedAliases = (HEADER_FIELD_ALIASES[field] || []).map(cleanHeaderKey)
    const partial = cleanedHeaders.find((h) => {
      if (used.has(h.raw)) return false
      if (ACTIVE_2026_CONFIG.separatorHeaderRegex.test(h.raw)) return false
      if (field === 'name' && /(father|guardian|parent|mother|class|section|subject|file|sheet)/.test(h.clean)) {
        return false
      }
      if (field === 'arrears' && /(prvyear|prevyear|nextyear)/.test(h.clean)) {
        return false
      }
      return cleanedAliases.some((a) => a.length >= 4 && h.clean.includes(a))
    })
    if (partial) {
      mapping[field] = partial.raw
      used.add(partial.raw)
    }
  }
  return mapping
}

export function inspectWorkbook(buffer, options = {}) {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const sheetNames = workbook.SheetNames || []
  const hooks = createWorkbook2026Hooks(options.hooks)
  const isStandardTemplate = sheetNames.some((name) => /fee entry/i.test(name))
  const hasPrimaryStudentSheet = sheetNames.some((name) => /(?:^|\b)(?:fee\s*entry|student\s*entry|data\s*entry|entry|students?|admission|master|roster)(?:\b|$)/i.test(name))
  const hasGazetteSheet = sheetNames.some((name) => /gazz?ett?e?|gu?azz?ett?e?/i.test(name))
  const latestYearTab = sheetNames.reduce((maxY, name) => {
    const m = String(name || '').trim().match(YEAR_TAB_REGEX)
    return m ? Math.max(maxY, Number(m[1])) : maxY
  }, 0)

  const parsedSheetsCache = {}
  const sheetHeaders = {}
  const suggestedMappingBySheet = {}
  for (const name of sheetNames) {
    const parsed = sheetToHeaderRows(workbook.Sheets[name])
    parsedSheetsCache[name] = parsed
    sheetHeaders[name] = parsed.headers
    suggestedMappingBySheet[name] = suggestMappingFromHeaders(parsed.headers)
  }

  const isActive2026Profile = detectActive2026WorkbookProfile({
    sheetNames,
    sheetHeaders,
    sheetMappings: suggestedMappingBySheet,
  })
  const importScope = options.importScope
    || (isActive2026Profile ? IMPORT_SCOPE.ACTIVE_2026 : IMPORT_SCOPE.ALL_YEARS)

  const sheetsMeta = {}
  const sheetRoles = {}

  for (const name of sheetNames) {
    const { headerRowIndex, headers, rows } = parsedSheetsCache[name]
    const mapping = suggestedMappingBySheet[name]
    const classified = classifyWorkbookSheet(name, headers, rows, mapping, {
      hasPrimaryStudentSheet,
      latestYearTab,
      hasGazetteSheet,
      importScope,
      hooks,
    })
    const isNonStudentTab = classified.role !== 'students'
      || (importScope !== IMPORT_SCOPE.ACTIVE_2026 && NON_STUDENT_SHEET_REGEX.test(name.trim()))
    const hasStudentIdentity = Boolean(mapping.name || mapping.regNo)
    const score = isNonStudentTab
      ? 0
      : (mapping.name ? 4 : 0) + (mapping.regNo ? 3 : 0) + (mapping.className ? 3 : 0) + (mapping.fatherName ? 2 : 0) + (rows.length > 0 ? 1 : 0)
    sheetsMeta[name] = {
      name,
      headerRowIndex,
      headers,
      rowCount: rows.length,
      sampleRows: rows.slice(0, 5),
      score,
      isStudentCandidate: !isNonStudentTab && hasStudentIdentity && rows.length > 0,
      isClassTab: Boolean(inferClassNameFromSheetTitle(name)),
      isActiveYearMaster: Boolean(classified.isActiveYearMaster),
      role: classified.role,
      detectedMonth: classified.detectedMonth,
      detectedTerm: classified.detectedTerm,
      detectedYear: classified.detectedYear || 0,
      roleReason: classified.reason,
    }
    sheetRoles[name] = {
      role: classified.role,
      detectedMonth: classified.detectedMonth,
      detectedTerm: classified.detectedTerm,
      detectedYear: classified.detectedYear || 0,
      isActiveYearMaster: Boolean(classified.isActiveYearMaster),
      rowCount: rows.length,
      reason: classified.reason,
    }
  }

  const feeEntrySheet = sheetNames.find((n) => /fee entry/i.test(n))
  const activeYear2026Sheet = sheetNames.find((n) => sheetRoles[n]?.isActiveYearMaster || (importScope === IMPORT_SCOPE.ACTIVE_2026 && sheetRoles[n]?.role === 'students'))
  const candidateStudentSheets = sheetNames.filter((n) => sheetsMeta[n]?.isStudentCandidate)
  const combinedRowCount = candidateStudentSheets.reduce((sum, n) => sum + (sheetsMeta[n]?.rowCount || 0), 0)
  const classTabCount = candidateStudentSheets.filter((n) => sheetsMeta[n]?.isClassTab).length
  const shouldDefaultCombine = !feeEntrySheet && !activeYear2026Sheet && candidateStudentSheets.length > 1 && (classTabCount >= 2 || candidateStudentSheets.length >= 3)

  const sortedByScore = [...sheetNames].sort((a, b) => (sheetsMeta[b]?.score || 0) - (sheetsMeta[a]?.score || 0))
  const suggestedStudentSheet = activeYear2026Sheet || feeEntrySheet || (shouldDefaultCombine ? '__ALL__' : sortedByScore[0] || '')
  const suggestedResultSheet = sheetNames.find((n) => sheetRoles[n]?.role === 'results') || sheetNames.find((n) => /result|gazz?ett?e?|gu?azz?ett?e?|marks/i.test(n)) || ''

  const activeRoles = new Set(Object.values(sheetRoles).map((r) => r.role).filter((r) => r !== 'ignore'))
  const feeHistoryCount = Object.values(sheetRoles).filter((r) => r.role === 'fee_history').length
  const resultSheetCount = Object.values(sheetRoles).filter((r) => r.role === 'results').length
  const hasWideMonthData = sheetNames.some((n) =>
    (sheetHeaders[n] || []).filter((h) => !/(?:prv|prev|previous|next)\s*year/i.test(h) && Boolean(detectMonthFromText(h, sheetRoles[n]?.detectedYear || undefined))).length >= 2
  )
  const hasMultiSheetData = activeRoles.size > 1 || feeHistoryCount >= 1 || resultSheetCount >= 1 || sheetNames.length >= 3 || isActive2026Profile || hasWideMonthData

  return {
    sheetNames,
    sheetsMeta,
    sheetRoles,
    hasMultiSheetData,
    isStandardTemplate,
    isActive2026Profile,
    importScope,
    candidateStudentSheets,
    combinedRowCount,
    shouldDefaultCombine,
    suggestedStudentSheet,
    suggestedResultSheet,
    suggestedMappingBySheet,
  }
}

export function parseWorkbook(buffer, options = {}) {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const output = { students: [], bills: [], marks: [], settings: structuredClone(DEFAULT_SETTINGS), errors: [] }
  const useCustomOptions = Boolean(options && (options.sheetName || options.mapping || options.headerRowIndex !== undefined))
  const feeSheetName = workbook.SheetNames.find((name) => /fee entry/i.test(name))
  const feeSheet = feeSheetName && workbook.Sheets[feeSheetName]

  if (feeSheet && !useCustomOptions) {
    const rows = XLSX.utils.sheet_to_json(feeSheet, { defval: '', raw: false })
    output.students = rows
      .filter((row) => row.Name || row['Reg. No.'])
      .map(normalizeStudent)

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
    const inspection = inspectWorkbook(buffer)
    const requestedSheet = options.sheetName || inspection.suggestedStudentSheet
    const isCombinedAll = requestedSheet === '__ALL__' && inspection.candidateStudentSheets.length > 0
    const sheetsToParse = isCombinedAll
      ? inspection.candidateStudentSheets
      : [
          requestedSheet && workbook.Sheets[requestedSheet]
            ? requestedSheet
            : (inspection.candidateStudentSheets[0] || inspection.sheetNames[0] || ''),
        ].filter((n) => n && workbook.Sheets[n])

    if (!sheetsToParse.length) {
      output.errors.push({ row: 1, message: 'No worksheet with student records was found in this file.' })
      return output
    }

    const chosenSheetName = isCombinedAll ? '__ALL__' : sheetsToParse[0]
    const yearPrefix = String(new Date().getFullYear()).slice(-2)
    let autoRegSerial = 1
    let autoGeneratedRegNos = false
    const classCounters = {}
    const rawMappedRows = []
    let primaryMeta = { headerRowIndex: 0, headers: [], mapping: {} }

    for (let sIdx = 0; sIdx < sheetsToParse.length; sIdx++) {
      const sheetName = sheetsToParse[sIdx]
      const sheetObj = workbook.Sheets[sheetName]
      const { headerRowIndex, headers, rows } = sheetToHeaderRows(sheetObj, options.headerRowIndex)
      const baseMapping = inspection.suggestedMappingBySheet[sheetName] || {}
      const overrideMapping = {}
      if (options.mapping) {
        const headerSet = new Set(headers)
        for (const [k, col] of Object.entries(options.mapping)) {
          if (!col || headerSet.has(col)) overrideMapping[k] = col
        }
      }
      const mapping = { ...baseMapping, ...overrideMapping }
      if (sIdx === 0) primaryMeta = { headerRowIndex, headers, mapping }

      const sheetFallbackClass = inferClassNameFromSheetTitle(sheetName)
      let currentSectionClass = ''

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx]
        const merged = row.__mergedFallback || {}
        const getVal = (field, allowVerticalMerge = false) => {
          const col = mapping[field]
          if (!col) return ''
          const direct = String(row[col] ?? '').trim()
          if (direct) return direct
          return allowVerticalMerge ? String(merged[col] ?? '').trim() : ''
        }

        const rawNameCell = getVal('name')
        const rawRegCell = getVal('regNo')
        const name = isRealNameValue(rawNameCell) ? rawNameCell : ''
        const rawRegNo = isRealNameValue(rawRegCell) ? rawRegCell : ''
        const nonEmptyCells = Object.values(row).map((v) => String(v ?? '').trim()).filter(Boolean)
        const bannerText = nonEmptyCells.length <= 2 ? nonEmptyCells[0] || '' : ''
        const rawFatherCandidate = getVal('fatherName', true)
        const fatherCandidate = isRealFatherName(rawFatherCandidate) ? rawFatherCandidate : ''

        // Skip repeated header rows inside large registers
        if (
          (name && mapping.name && cleanHeaderKey(name) === cleanHeaderKey(mapping.name))
          || (rawRegNo && mapping.regNo && cleanHeaderKey(rawRegNo) === cleanHeaderKey(mapping.regNo))
        ) {
          continue
        }

        // Detect inline class section heading rows (e.g. "Class One", "Nursery")
        if (
          bannerText
          && !fatherCandidate
          && !rawRegNo
          && numeric(getVal('monthlyFee')) === 0
          && numeric(getVal('totalPayable')) === 0
          && CLASS_TAB_NAME_REGEX.test(bannerText)
        ) {
          currentSectionClass = bannerText.replace(/^class\s*[-:]?\s*/i, '').trim()
          continue
        }

        if (!name && !rawRegNo) continue
        // Skip empty-name template/formula rows when the sheet has a Student Name column
        if (mapping.name && !name && (!fatherCandidate || !rawRegNo)) continue
        // Skip summary/total rows and "* Father [F0001]" family headers inside student sheets
        if (
          /^(?:total|grand\s*total|sub\s*total|net\s*total|summary|page\s*total|monthly\s*total|class\s*total|total\s*students?|total\s*fee|balance(?:\s*[bc]\/f)?|brought\s*forward|carried\s*forward|b\/f|c\/f|average|sr\.?\s*no\.?|s\.?\s*no\.?|prepared\s*by|checked\s*by)$/i.test(name)
          || (/^\*/.test(name) && /\[F?\d+\]/i.test(name))
        ) {
          continue
        }

        let regNo = rawRegNo
        if (!regNo) {
          regNo = `${yearPrefix}${String(autoRegSerial++).padStart(3, '0')}`
          autoGeneratedRegNos = true
        }
        const rawSex = getVal('sex').toLowerCase()
        const sex = rawSex.startsWith('f') || rawSex === 'girl' ? 'Female' : 'Male'
        const className = getVal('className', true) || currentSectionClass || sheetFallbackClass || 'General'
        classCounters[className] = (classCounters[className] || 0) + 1
        const rawStatus = getVal('status')
        const rawExemption = getVal('exemptionStatus')
        const status = /passed/i.test(rawStatus)
          ? 'Passed Out'
          : /(?:left|withdraw|struck\s*off|slc|dropout|inactive)/i.test(rawStatus)
            ? 'Left School'
            : 'Active'
        const exemptionStatus = rawExemption || (/no fee|orphan|staff child/i.test(rawStatus) ? rawStatus : '')
        const fatherName = fatherCandidate
        const familyId = getVal('familyId', true)

        const rawNextClass = getVal('nextClass')
        const rawMonthlyFee = numeric(getVal('monthlyFee'))
        const rawDiscountVal = numeric(getVal('discountPercent'))
        const rawDiscountAmt = numeric(getVal('discountAmount'))
        const rawFinalFee = numeric(getVal('finalFee'))
        const rawPrevYearArrs = getVal('previousYearArrears')
        const rawNextYearArrs = getVal('nextYearArrears')

        let discountPercent = rawDiscountVal
        let discountAmount = rawDiscountAmt
        if (
          rawMonthlyFee > 0
          && rawFinalFee > 0
          && rawFinalFee <= rawMonthlyFee
          && !discountAmount
          && rawDiscountVal > 0
          && Math.abs((rawMonthlyFee - rawDiscountVal) - rawFinalFee) <= 1
        ) {
          discountAmount = rawDiscountVal
          discountPercent = Math.round((rawDiscountVal / rawMonthlyFee) * 10000) / 100
        }

        const studentObj = {
          id: regNo,
          regNo,
          name: name || `Student ${regNo}`,
          sex,
          fatherName,
          familyId,
          className,
          rollNo: getVal('rollNo') || String(classCounters[className]),
          status,
          exemptionStatus,
          discountPercent,
          ...(rawNextClass ? { nextClass: rawNextClass } : {}),
          ...(discountAmount ? { discountAmount } : {}),
          ...(rawFinalFee ? { finalFee: rawFinalFee } : {}),
          ...(rawPrevYearArrs !== '' ? { previousYearArrears: numeric(rawPrevYearArrs) } : {}),
          ...(rawNextYearArrs !== '' ? { nextYearArrears: numeric(rawNextYearArrs) } : {}),
          admissionDate: getVal('admissionDate') || `${new Date().getFullYear()}-04-01`,
          paperFund: numeric(getVal('paperFund')),
          other: numeric(getVal('other')),
          photoLink: '',
          _sourceRow: headerRowIndex + idx + 2,
          _sourceSheet: sheetName,
        }
        output.students.push(studentObj)
        rawMappedRows.push({
          student: studentObj,
          monthlyFee: rawMonthlyFee,
          finalFee: rawFinalFee,
          totalPayable: numeric(getVal('totalPayable')),
          arrears: numeric(getVal('arrears')),
          received: numeric(getVal('received')),
          paymentDate: getVal('paymentDate'),
          comment: getVal('comment'),
        })
      }
    }

    // Extract class fee rates if monthlyFee column exists
    const ratesByClass = new Map()
    for (const item of rawMappedRows) {
      if (item.monthlyFee > 0 && item.student.className) {
        if (!ratesByClass.has(item.student.className)) ratesByClass.set(item.student.className, item.monthlyFee)
      }
    }
    for (const [cls, rate] of ratesByClass.entries()) {
      output.settings.feeRates[cls] = rate
    }

    const regIds = new Set()
    const duplicateIds = new Set()
    output.students.forEach((student) => {
      if (regIds.has(student.regNo)) duplicateIds.add(student.regNo)
      regIds.add(student.regNo)
    })
    output.students.forEach((student, index) => {
      const rowNum = student._sourceRow || (primaryMeta.headerRowIndex + index + 2)
      const rowLabel = isCombinedAll && student._sourceSheet ? `${student._sourceSheet} #${rowNum}` : rowNum
      if (!student.name || !student.regNo) output.errors.push({ row: rowLabel, message: 'Student name and Reg. No. are required.' })
      if (!student.familyId) output.errors.push({ row: rowLabel, message: 'Family ID is missing.' })
      delete student._sourceRow
      delete student._sourceSheet
    })
    for (const regNo of duplicateIds) output.errors.push({ row: 'multiple', message: `Reg. No. ${regNo} appears more than once.` })

    const defaultDate = new Date()
    const defaultMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(defaultDate)
    const defaultMonthKey = defaultMonth.replace(/\s+/g, '-')

    output.payments = []
    output.bills = rawMappedRows.map(({ student, monthlyFee, finalFee, totalPayable, arrears, received, paymentDate, comment }) => {
      const noFee = isNoFeeStudent(student, output.settings)
      const tuition = noFee ? 0 : (finalFee || monthlyFee || output.settings.feeRates?.[student.className] || 0)
      const discountAmt = noFee || finalFee ? 0 : Math.round(tuition * numeric(student.discountPercent) / 100)
      const payable = noFee ? 0 : (totalPayable || Math.max(0, tuition - discountAmt + numeric(student.paperFund) + numeric(student.other) + arrears))
      const cappedReceived = noFee ? 0 : Math.min(payable, Math.max(0, received))
      if (cappedReceived > 0) {
        output.payments.push({
          id: `${student.id}-${defaultMonthKey}-imported-payment`,
          studentId: student.id,
          regNo: student.regNo,
          familyId: student.familyId,
          month: defaultMonth,
          amount: cappedReceived,
          date: paymentDate || defaultDate.toISOString().slice(0, 10),
          ...(comment ? { comment } : {}),
        })
      }
      const remaining = Math.max(0, payable - cappedReceived)
      return {
        id: `${student.id}-${defaultMonthKey}`,
        studentId: student.id,
        regNo: student.regNo,
        month: defaultMonth,
        tuition,
        siblingDiscount: discountAmt,
        paperFund: numeric(student.paperFund),
        examFee: 0,
        other: numeric(student.other),
        arrears,
        totalPayable: payable,
        received: cappedReceived,
        remaining,
        paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || cappedReceived > 0) ? 'Paid' : cappedReceived > 0 ? 'Partial' : 'Unpaid',
        noFee,
        paymentDate: paymentDate || '',
        ...(comment ? { comment } : {}),
      }
    })

    output.meta = {
      sheetName: chosenSheetName,
      includedSheets: sheetsToParse,
      headerRowIndex: primaryMeta.headerRowIndex,
      headers: primaryMeta.headers,
      mapping: primaryMeta.mapping,
      autoGeneratedRegNos,
      sheetNames: inspection.sheetNames,
      isStandardTemplate: inspection.isStandardTemplate,
    }
    return output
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
    const tuition = numeric(row.classfee || output.settings.feeRates[student.className] || 0)
    const siblingDiscount = siblingDiscountApplied ? Math.round(tuition * 0.5) : Math.round(tuition * numeric(row.discount) / 100)
    const feeTotal = numeric(row.finalfee)
    const totalPayable = noFee ? 0 : (previous.total || feeTotal)
    const received = noFee ? 0 : Math.min(totalPayable, previous.received || 0)
    return {
      id: `${student.id}-${defaultMonthKey}`,
      studentId: student.id,
      regNo: student.regNo,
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
      paymentStatus: noFee ? 'No Fee' : received === totalPayable && (totalPayable > 0 || received > 0) ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid',
      noFee,
      importedMarksTotal: result?.total || 0,
      importedMarksPercentage: result?.percentage || 0,
      importedMarksGrade: result?.grade || '',
      importedMarksPosition: result?.classposition || 0,
      paymentDate: previous.date || '',
    }
  })

  const billByStudentId = new Map(output.bills.map((b) => [String(b.studentId), b]))
  output.payments = output.students.flatMap((student) => {
    const payment = registerByRegNo.get(student.regNo)
    const bill = billByStudentId.get(String(student.id))
    const cappedAmount = bill ? Math.min(Number(bill.totalPayable || 0), Number(payment?.received || 0)) : Number(payment?.received || 0)
    if (!cappedAmount || cappedAmount <= 0) return []
    const date = /^\d{1,2}\s+[a-z]{3,}/i.test(String(payment.date))
      ? new Date(`${payment.date} ${defaultYear}`).toISOString().slice(0, 10)
      : payment.date
    return [{
      id: `${student.id}-${defaultMonthKey}-imported-payment`,
      studentId: student.id,
      regNo: student.regNo,
      familyId: student.familyId,
      month: defaultMonth,
      amount: cappedAmount,
      date,
    }]
  })
  return output
}

export function detectFamilyConflicts(students = [], existingStudents = [], existingFamilies = []) {
  const incomingByRegNo = new Map()
  for (const s of students || []) {
    const reg = String(s.regNo || s.id || '').trim()
    if (reg) incomingByRegNo.set(reg, s)
  }

  const fathersByFamilyId = new Map()
  const addEntry = (familyId, fatherName, studentName, source) => {
    const fid = String(familyId || '').trim()
    if (!fid || !isRealFatherName(fatherName)) return
    const norm = normFatherName(fatherName)
    if (!fathersByFamilyId.has(fid)) fathersByFamilyId.set(fid, new Map())
    const fMap = fathersByFamilyId.get(fid)
    if (!fMap.has(norm)) {
      fMap.set(norm, { fatherName: String(fatherName).trim(), students: [], sources: new Set() })
    }
    const entry = fMap.get(norm)
    if (studentName) entry.students.push(studentName)
    entry.sources.add(source)
  }

  // Only include existingFamilies when not shadowed purely by an incoming student updating their own single-student family
  const existingStudentsByFamily = new Map()
  for (const s of existingStudents || []) {
    const fid = String(s.familyId || '').trim()
    if (!fid) continue
    if (!existingStudentsByFamily.has(fid)) existingStudentsByFamily.set(fid, [])
    existingStudentsByFamily.get(fid).push(s)
  }

  for (const fam of existingFamilies || []) {
    const fid = String(fam.Family_ID || fam.familyId || fam.id || '').trim()
    const famMembers = existingStudentsByFamily.get(fid) || []
    const onlyMemberBeingUpdated = famMembers.length === 1 && incomingByRegNo.has(String(famMembers[0].regNo || famMembers[0].id || '').trim())
    if (!onlyMemberBeingUpdated) {
      addEntry(fid, fam.Father_Name || fam.fatherName, '', 'existing')
    }
  }
  for (const s of existingStudents || []) {
    const reg = String(s.regNo || s.id || '').trim()
    const fid = String(s.familyId || '').trim()
    // Skip stale existing father only if the exact same student is being updated AND no other existing member uses this familyId
    const otherMemberExists = (existingStudentsByFamily.get(fid) || []).some((m) => String(m.regNo || m.id || '').trim() !== reg)
    if (incomingByRegNo.has(reg) && !otherMemberExists) continue
    addEntry(fid, s.fatherName, s.name, 'existing')
  }
  for (const s of students || []) {
    addEntry(s.familyId, s.fatherName, s.name, 'import')
  }

  const conflicts = []
  const conflictFamilyIds = new Set()
  for (const [familyId, fMap] of fathersByFamilyId.entries()) {
    if (fMap.size > 1) {
      conflictFamilyIds.add(familyId)
      const entries = [...fMap.values()]
      conflicts.push({
        familyId,
        fathers: entries.map((e) => e.fatherName),
        students: entries.flatMap((e) => e.students).slice(0, 6),
      })
    }
  }
  return { conflicts, conflictFamilyIds }
}

export function resolveFamilyIdConflicts(data, existingStudents = [], existingFamilies = []) {
  if (!data || !Array.isArray(data.students)) return data
  let nextNumber = 0
  const bumpMax = (fid) => {
    nextNumber = Math.max(nextNumber, Number(String(fid || '').replace(/\D/g, '')) || 0)
  }
  for (const f of existingFamilies || []) bumpMax(f.Family_ID || f.familyId || f.id)
  for (const s of existingStudents || []) bumpMax(s.familyId)
  for (const s of data.students || []) bumpMax(s.familyId)

  const incomingIds = new Set(data.students.map((s) => String(s.regNo || s.id || '').trim()).filter(Boolean))
  const existingMembersByFamily = new Map()
  for (const s of existingStudents || []) {
    const fid = String(s.familyId || '').trim()
    if (!fid) continue
    if (!existingMembersByFamily.has(fid)) existingMembersByFamily.set(fid, [])
    existingMembersByFamily.get(fid).push(s)
  }

  const primaryFatherByFamily = new Map()
  const familyIdByFather = new Map()
  const seed = (fid, fatherName) => {
    const id = String(fid || '').trim()
    if (!id || !isRealFatherName(fatherName)) return
    const norm = normFatherName(fatherName)
    if (!primaryFatherByFamily.has(id)) primaryFatherByFamily.set(id, norm)
    if (!familyIdByFather.has(norm) && primaryFatherByFamily.get(id) === norm) {
      familyIdByFather.set(norm, id)
    }
  }
  for (const f of existingFamilies || []) {
    const fid = String(f.Family_ID || f.familyId || f.id || '').trim()
    const members = existingMembersByFamily.get(fid) || []
    const onlyUpdatingSoleMember = members.length === 1 && incomingIds.has(String(members[0].regNo || members[0].id || '').trim())
    if (!onlyUpdatingSoleMember) {
      seed(fid, f.Father_Name || f.fatherName)
    }
  }
  for (const s of existingStudents || []) {
    const fid = String(s.familyId || '').trim()
    const reg = String(s.regNo || s.id || '').trim()
    const hasOther = (existingMembersByFamily.get(fid) || []).some((m) => String(m.regNo || m.id || '').trim() !== reg)
    if (incomingIds.has(reg) && !hasOther) continue
    seed(fid, s.fatherName)
  }

  let fixedCount = 0
  const reassignedFamilyByStudent = new Map()
  const students = data.students.map((student) => {
    const fid = String(student.familyId || '').trim()
    const father = String(student.fatherName || '').trim()
    if (!fid || !isRealFatherName(father)) return student
    const norm = normFatherName(father)

    if (!primaryFatherByFamily.has(fid)) {
      primaryFatherByFamily.set(fid, norm)
      if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
      return student
    }

    if (primaryFatherByFamily.get(fid) === norm) {
      return student
    }

    // Conflict detected: this Family ID already belongs to a different Father Name!
    fixedCount += 1
    let newFid = familyIdByFather.get(norm)
    if (!newFid) {
      nextNumber += 1
      newFid = formatFamilyId(data.settings?.familyIdFormat, nextNumber)
      primaryFatherByFamily.set(newFid, norm)
      familyIdByFather.set(norm, newFid)
    }
    reassignedFamilyByStudent.set(String(student.regNo || student.id || '').trim(), newFid)
    return { ...student, familyId: newFid }
  })

  const payments = (data.payments || []).map((payment) => {
    const sid = String(payment.studentId || payment.regNo || '').trim()
    return reassignedFamilyByStudent.has(sid)
      ? { ...payment, familyId: reassignedFamilyByStudent.get(sid) }
      : payment
  })

  return {
    ...data,
    students,
    payments,
    familyConflicts: [],
    meta: {
      ...(data.meta || {}),
      resolvedFamilyConflicts: fixedCount,
    },
  }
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

  const reassigned = new Map()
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

    const existingFam = familyMap.get(fid)
    if (existingFam) {
      const existingNorm = familyFatherNorm.get(fid)
      if (existingNorm && isRealFatherName(father) && existingNorm !== norm) {
        let safeFid = familyIdByFather.get(norm)
        if (!safeFid) {
          maxFamilyNum += 1
          safeFid = formatFamilyId(familyIdFormat, maxFamilyNum)
          familyIdByFather.set(norm, safeFid)
          familyFatherNorm.set(safeFid, norm)
          familyMap.set(safeFid, {
            id: safeFid,
            familyId: safeFid,
            fatherName: father,
            contactNo: '',
            address: '',
            createdOn: new Date().toISOString(),
          })
        }
        fid = safeFid
        reassigned.set(String(student.regNo || student.id || '').trim(), safeFid)
      } else if (!existingNorm && isRealFatherName(father)) {
        existingFam.fatherName = father
        familyFatherNorm.set(fid, norm)
        if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
      }
    } else {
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
    }
    return fid === student.familyId ? student : { ...student, familyId: fid }
  })

  const protectedPayments = (payments || []).map((p) => {
    const sid = String(p.studentId || p.regNo || '').trim()
    return reassigned.has(sid) ? { ...p, familyId: reassigned.get(sid) } : p
  })

  return {
    students: protectedStudents,
    families: [...familyMap.values()],
    payments: protectedPayments,
  }
}

export function assignMissingFamilyIds(data, existingStudents = [], existingFamilies = []) {
  let nextNumber = 0
  const bumpMax = (fid) => {
    nextNumber = Math.max(nextNumber, Number(String(fid || '').replace(/\D/g, '')) || 0)
  }
  for (const f of existingFamilies || []) bumpMax(f.Family_ID || f.familyId || f.id)
  for (const s of existingStudents || []) bumpMax(s.familyId)
  for (const s of data.students || []) bumpMax(s.familyId)

  const knownFamilies = new Map()
  const registerKnown = (fatherName, fid) => {
    if (!fid || !isRealFatherName(fatherName)) return
    const norm = normFatherName(fatherName)
    if (!knownFamilies.has(norm)) knownFamilies.set(norm, String(fid).trim())
  }
  for (const f of existingFamilies || []) registerKnown(f.Father_Name || f.fatherName, f.Family_ID || f.familyId || f.id)
  for (const s of existingStudents || []) registerKnown(s.fatherName, s.familyId)
  for (const s of data.students || []) registerKnown(s.fatherName, s.familyId)

  const students = data.students.map((student) => {
    if (student.familyId) return student
    const father = String(student.fatherName || '').trim()
    const norm = normFatherName(father)
    if (isRealFatherName(father) && knownFamilies.has(norm)) {
      return { ...student, familyId: knownFamilies.get(norm) }
    }
    nextNumber += 1
    const familyId = formatFamilyId(data.settings?.familyIdFormat, nextNumber)
    if (isRealFatherName(father)) knownFamilies.set(norm, familyId)
    return { ...student, familyId }
  })

  const { conflicts } = detectFamilyConflicts(students, existingStudents, existingFamilies)
  return {
    ...data,
    students,
    familyConflicts: conflicts,
    errors: (data.errors || []).filter((error) => error.message !== 'Family ID is missing.'),
  }
}

export function parseFullWorkbook(buffer, options = {}) {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const hooks = createWorkbook2026Hooks(options.hooks)
  const inspection = inspectWorkbook(buffer, { importScope: options.importScope, hooks })
  const importScope = options.importScope || inspection.importScope || IMPORT_SCOPE.ALL_YEARS
  const existingStudents = options.existingStudents || []
  const existingFamilies = options.existingFamilies || []
  const defaultDate = new Date()
  const fallbackYear = importScope === IMPORT_SCOPE.ACTIVE_2026
    ? ACTIVE_2026_CONFIG.targetYear
    : defaultDate.getFullYear()
  const defaultMonth = options.defaultMonth || (
    importScope === IMPORT_SCOPE.ACTIVE_2026
      ? ACTIVE_2026_CONFIG.feeEntryDefaultMonth
      : new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(defaultDate)
  )
  const defaultTerm = options.defaultTerm || 'First Term'
  const sessionLabel = options.sessionLabel || (
    importScope === IMPORT_SCOPE.ACTIVE_2026
      ? ACTIVE_2026_CONFIG.sessionLabel
      : `${fallbackYear}-${String(fallbackYear + 1).slice(-2)}`
  )

  const output = {
    students: [],
    bills: [],
    payments: [],
    marks: [],
    settings: structuredClone(DEFAULT_SETTINGS),
    errors: [],
    familyConflicts: [],
    meta: {
      isMultiSheetImport: true,
      importScope,
      isActive2026Profile: Boolean(inspection.isActive2026Profile),
      hooksReady: true,
      sheetConfig: {},
      studentSheets: [],
      feeHistorySheets: [],
      resultSheets: [],
      feeStructureSheets: [],
      ignoredSheets: [],
      excludedSheets: [],
      excludedInactiveCount: 0,
      uniqueFamiliesCount: 0,
      classDistribution: {},
      monthsDetected: [],
      termsDetected: [],
    },
  }

  const sheetConfig = {}
  for (const name of inspection.sheetNames) {
    const auto = inspection.sheetRoles[name] || { role: 'ignore', detectedMonth: '', detectedTerm: '' }
    const override = options.sheetConfig?.[name] || {}
    sheetConfig[name] = {
      role: override.role || auto.role || 'ignore',
      month: override.month !== undefined ? override.month : (auto.detectedMonth || ''),
      term: override.term !== undefined ? override.term : (auto.detectedTerm || defaultTerm),
      detectedYear: auto.detectedYear || 0,
      isActiveYearMaster: Boolean(auto.isActiveYearMaster),
      rowCount: inspection.sheetsMeta[name]?.rowCount || 0,
      reason: auto.reason || '',
    }
  }
  output.meta.sheetConfig = sheetConfig

  // 1. Parse Fee Structure sheets
  const feeStructureSheets = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'fee_structure')
  output.meta.feeStructureSheets = feeStructureSheets
  for (const name of feeStructureSheets) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '', raw: false })
    for (const row of rows) {
      const entries = Object.entries(row).map(([k, v]) => [cleanHeaderKey(k), v])
      const className = String(entries.find(([k]) => k === 'class' || k === 'classname')?.[1] || '').trim()
      if (!className) continue
      const tuitionVal = entries.find(([k]) => /basetuition|tuition|monthlyfee|fee/.test(k) && !/paper|exam/.test(k))?.[1]
      const paperVal = entries.find(([k]) => /paperfund/.test(k))?.[1]
      const examVal = entries.find(([k]) => /examfee/.test(k))?.[1]
      if (tuitionVal !== undefined && String(tuitionVal).trim() !== '') {
        output.settings.feeRates[className] = numeric(tuitionVal)
      }
      if (paperVal !== undefined && String(paperVal).trim() !== '') {
        output.settings.paperFundRates = output.settings.paperFundRates || {}
        output.settings.paperFundRates[className] = numeric(paperVal)
      }
      if (examVal !== undefined && String(examVal).trim() !== '') {
        output.settings.examFeeRates = output.settings.examFeeRates || {}
        output.settings.examFeeRates[className] = numeric(examVal)
      }
    }
  }

  // 2. Parse Student sheets
  const studentSheets = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'students')
  output.meta.studentSheets = studentSheets
  const billById = new Map()
  const paymentById = new Map()
  const addBill = (bill) => {
    if (!bill || !bill.id) return
    const key = String(bill.id)
    const prev = billById.get(key)
    if (!prev) {
      billById.set(key, bill)
      return
    }
    const noFee = Boolean(prev.noFee || bill.noFee)
    const tuition = noFee ? 0 : (Number(bill.tuition || 0) || Number(prev.tuition || 0))
    const siblingDiscount = noFee ? 0 : (Number(bill.siblingDiscount || 0) || Number(prev.siblingDiscount || 0))
    const paperFund = noFee ? 0 : (Number(bill.paperFund || 0) || Number(prev.paperFund || 0))
    const examFee = noFee ? 0 : (Number(bill.examFee || 0) || Number(prev.examFee || 0))
    const other = noFee ? 0 : (Number(bill.other || 0) || Number(prev.other || 0))
    const arrears = noFee ? 0 : (Number(bill.arrears || 0) || Number(prev.arrears || 0))
    const computedPayable = noFee ? 0 : Math.max(0, tuition - siblingDiscount + paperFund + examFee + other + arrears)
    const totalPayable = noFee ? 0 : (bill.tuition > 0 && bill.totalPayable > 0 ? Number(bill.totalPayable) : Math.max(computedPayable, Number(bill.totalPayable || 0), Number(prev.totalPayable || 0)))
    const received = noFee ? 0 : Math.min(totalPayable, Math.max(0, Number(bill.received || 0) || Number(prev.received || 0)))
    const remaining = noFee ? 0 : Math.max(0, totalPayable - received)
    billById.set(key, {
      ...prev,
      ...bill,
      tuition,
      siblingDiscount,
      paperFund,
      examFee,
      other,
      arrears,
      totalPayable,
      received,
      remaining,
      noFee,
      paymentStatus: noFee ? 'No Fee' : remaining === 0 && (totalPayable > 0 || received > 0) ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid',
      paymentDate: bill.paymentDate || prev.paymentDate || '',
      ...((bill.comment || prev.comment) ? { comment: bill.comment || prev.comment } : {}),
    })
  }
  const addPayment = (payment) => {
    if (!payment || !payment.id) return
    paymentById.set(String(payment.id), payment)
  }

  const monthsDetectedSet = new Set()

  if (studentSheets.length > 0) {
    const primaryStudentSheetName = studentSheets.find((n) => /fee entry/i.test(n)) || studentSheets[0]
    const mappingBySheet = options.mappingBySheet || {}

    const canonicalByExplicitReg = new Map()
    const canonicalByNameFather = new Map()
    const canonicalByCleanNameFather = new Map()
    const canonicalByNameClass = new Map()
    const canonicalByNameOnly = new Map()
    const ambiguousCanonNames = new Set()
    const aliasStudentIdMap = new Map()

    const registerCanonicalStudent = (stu, hasExplicitRegNo) => {
      const regKey = String(stu.regNo || stu.id || '').trim()
      if (hasExplicitRegNo && regKey) canonicalByExplicitReg.set(regKey, stu)
      const sKey = String(stu.name || '').trim().toLowerCase().replace(/\s+/g, ' ')
      const fKey = normFatherName(stu.fatherName)
      const cName = cleanPersonMatchKey(stu.name)
      const cFather = cleanPersonMatchKey(stu.fatherName)
      const cClass = String(stu.className || '').trim().toLowerCase()
      if (sKey) {
        if (isRealFatherName(fKey) && !canonicalByNameFather.has(`${sKey}|${fKey}`)) {
          canonicalByNameFather.set(`${sKey}|${fKey}`, stu)
        }
        if (cName && cFather && !canonicalByCleanNameFather.has(`${cName}|${cFather}`)) {
          canonicalByCleanNameFather.set(`${cName}|${cFather}`, stu)
        }
        if (cClass && cClass !== 'general' && !canonicalByNameClass.has(`${sKey}|${cClass}`)) {
          canonicalByNameClass.set(`${sKey}|${cClass}`, stu)
        }
        if (canonicalByNameOnly.has(sKey) && canonicalByNameOnly.get(sKey) !== stu) ambiguousCanonNames.add(sKey)
        else canonicalByNameOnly.set(sKey, stu)
      }
    }

    const findMatchingCanonical = (stu, hasExplicitRegNo) => {
      const regKey = String(stu.regNo || stu.id || '').trim()
      if (hasExplicitRegNo && regKey && canonicalByExplicitReg.has(regKey)) {
        return canonicalByExplicitReg.get(regKey)
      }
      const sKey = String(stu.name || '').trim().toLowerCase().replace(/\s+/g, ' ')
      const fKey = normFatherName(stu.fatherName)
      const cName = cleanPersonMatchKey(stu.name)
      const cFather = cleanPersonMatchKey(stu.fatherName)
      const cClass = String(stu.className || '').trim().toLowerCase()
      if (sKey && isRealFatherName(fKey)) {
        if (canonicalByNameFather.has(`${sKey}|${fKey}`)) return canonicalByNameFather.get(`${sKey}|${fKey}`)
        if (cName && cFather && canonicalByCleanNameFather.has(`${cName}|${cFather}`)) return canonicalByCleanNameFather.get(`${cName}|${cFather}`)
        return null
      }
      if (sKey && cClass && cClass !== 'general' && canonicalByNameClass.has(`${sKey}|${cClass}`)) {
        return canonicalByNameClass.get(`${sKey}|${cClass}`)
      }
      if (sKey && !ambiguousCanonNames.has(sKey) && canonicalByNameOnly.has(sKey)) {
        const candidate = canonicalByNameOnly.get(sKey)
        if (!isRealFatherName(fKey) || !isRealFatherName(candidate.fatherName) || normFatherName(candidate.fatherName) === fKey) {
          return candidate
        }
      }
      return null
    }

    const mergeIntoCanonical = (target, incoming, hasExplicitRegNo) => {
      if (hasExplicitRegNo && incoming.regNo) {
        target.id = incoming.regNo
        target.regNo = incoming.regNo
      }
      if (isRealFatherName(incoming.fatherName) && !isRealFatherName(target.fatherName)) target.fatherName = incoming.fatherName
      if (incoming.familyId && !target.familyId) target.familyId = incoming.familyId
      if (incoming.className && incoming.className !== 'General') target.className = incoming.className
      if (incoming.status && incoming.status !== 'Active') target.status = incoming.status
      if (incoming.exemptionStatus && !target.exemptionStatus) target.exemptionStatus = incoming.exemptionStatus
      if (incoming.discountPercent && !target.discountPercent) target.discountPercent = incoming.discountPercent
      if (incoming.discountAmount && !target.discountAmount) target.discountAmount = incoming.discountAmount
      if (incoming.finalFee && !target.finalFee) target.finalFee = incoming.finalFee
      if (incoming.nextClass && !target.nextClass) target.nextClass = incoming.nextClass
      if (incoming.previousYearArrears !== undefined && target.previousYearArrears === undefined) target.previousYearArrears = incoming.previousYearArrears
      if (incoming.nextYearArrears !== undefined && target.nextYearArrears === undefined) target.nextYearArrears = incoming.nextYearArrears
      if (incoming.admissionDate && !target.admissionDate) target.admissionDate = incoming.admissionDate
    }

    const perSheetRowMeta = new Map()
    for (const sName of studentSheets) {
      const sheetMapOverride = mappingBySheet[sName] || (sName === primaryStudentSheetName ? options.mapping : undefined)
      const parsedSheet = parseWorkbook(buffer, {
        sheetName: sName,
        ...(sheetMapOverride ? { mapping: sheetMapOverride } : {}),
      })
      const hasExplicitRegNo = !parsedSheet.meta?.autoGeneratedRegNos
      const localIdToCanon = new Map()

      for (const rawStu of parsedSheet.students || []) {
        if (importScope === IMPORT_SCOPE.ACTIVE_2026 && !options.includeInactive && !hooks.shouldKeepStudentRow(rawStu)) {
          output.meta.excludedInactiveCount += 1
          continue
        }
        const s = importScope === IMPORT_SCOPE.ACTIVE_2026
          ? hooks.afterParse2026Student(rawStu)
          : rawStu
        const match = findMatchingCanonical(s, hasExplicitRegNo)
        if (match) {
          mergeIntoCanonical(match, s, hasExplicitRegNo)
          aliasStudentIdMap.set(String(s.id), String(match.id))
          localIdToCanon.set(String(s.id), match)
          registerCanonicalStudent(match, hasExplicitRegNo)
        } else {
          output.students.push(s)
          aliasStudentIdMap.set(String(s.id), String(s.id))
          localIdToCanon.set(String(s.id), s)
          registerCanonicalStudent(s, hasExplicitRegNo)
        }
      }

      if (sName === primaryStudentSheetName && parsedSheet.meta) {
        output.meta.sheetName = sName
        output.meta.headers = parsedSheet.meta.headers || []
        output.meta.mapping = parsedSheet.meta.mapping || {}
        output.meta.autoGeneratedRegNos = Boolean(parsedSheet.meta.autoGeneratedRegNos)
        output.meta.isStandardTemplate = Boolean(parsedSheet.meta.isStandardTemplate || inspection.isStandardTemplate)
      }
      if (parsedSheet.settings?.feeRates) {
        output.settings.feeRates = { ...parsedSheet.settings.feeRates, ...output.settings.feeRates }
      }

      // Check if this student sheet itself carries Month / Payment Date / wide monthly columns (e.g. "2026" MAR..FEB ledger)
      const { headers: rawHeaders, rows: rawSheetRows } = sheetToHeaderRows(workbook.Sheets[sName])
      const sMapping = sheetMapOverride || inspection.suggestedMappingBySheet[sName] || suggestMappingFromHeaders(rawHeaders)
      const sheetBaseYear = sheetConfig[sName]?.detectedYear || (ACTIVE_2026_CONFIG.activeYearSheetRegex.test(sName.trim()) ? 2026 : fallbackYear)
      const sMonthCol = rawHeaders.find((h) => /^(?:month(?:\s*(?:name|year))?|fee\s*month|billing\s*month|for\s*(?:the\s*)?month|period|monthyear)$/i.test(h.trim()))
      const sRemainingCol = rawHeaders.find((h) => /remaining|balance|due/i.test(h) && !/prev|prv|next|arrears|arrs/i.test(h))
      const sWideMonthHeaders = rawHeaders.filter((h) => {
        if (/(?:prv|prev|previous|next)\s*year/i.test(h)) return false
        return Boolean(detectMonthFromText(h, sheetBaseYear))
      })

      if (sMonthCol || sWideMonthHeaders.length >= 2) {
        perSheetRowMeta.set(sName, { rawHeaders, rawSheetRows, sMapping, sMonthCol, sRemainingCol, sWideMonthHeaders, localIdToCanon, hasExplicitRegNo, sheetBaseYear })
      } else {
        const payDateMonthMap = new Map()
        for (const p of parsedSheet.payments || []) {
          const canonId = aliasStudentIdMap.get(String(p.studentId)) || p.studentId
          const inferredM = detectMonthFromText(p.date, fallbackYear) || p.month || defaultMonth
          if (inferredM && inferredM !== defaultMonth) payDateMonthMap.set(String(p.studentId), inferredM)
          const mKey = inferredM.replace(/\s+/g, '-')
          addPayment({
            ...p,
            id: `${canonId}-${mKey}-imported-payment`,
            studentId: canonId,
            regNo: canonId,
            month: inferredM,
          })
          monthsDetectedSet.add(inferredM)
        }
        for (const b of parsedSheet.bills || []) {
          const canonId = aliasStudentIdMap.get(String(b.studentId)) || b.studentId
          const inferredM = payDateMonthMap.get(String(b.studentId)) || detectMonthFromText(b.paymentDate, fallbackYear) || b.month || defaultMonth
          const mKey = inferredM.replace(/\s+/g, '-')
          addBill({
            ...b,
            id: `${canonId}-${mKey}`,
            studentId: canonId,
            regNo: canonId,
            month: inferredM,
          })
          monthsDetectedSet.add(inferredM)
        }
      }
    }

    // Extract multi-month rows/columns when Fee Entry / 2026 master contains Month column or wide MAR..FEB monthly columns
    for (const [sName, info] of perSheetRowMeta.entries()) {
      const { rawSheetRows, sMapping, sMonthCol, sRemainingCol, sWideMonthHeaders, sheetBaseYear = fallbackYear } = info
      const wideGroups = new Map()
      if (sWideMonthHeaders.length >= 2) {
        let seenMarToDec = false
        for (const h of sWideMonthHeaders) {
          let mLabel = detectMonthFromText(h, sheetBaseYear)
          const hasExplicitFourDigitYear = /(?:^|[^0-9])20\d{2}(?![0-9])/.test(h)
          const monthOnly = mLabel.split(' ')[0]
          if (/^(?:March|April|May|June|July|August|September|October|November|December)$/i.test(monthOnly)) {
            seenMarToDec = true
          } else if (seenMarToDec && !hasExplicitFourDigitYear && /^(?:January|February)$/i.test(monthOnly)) {
            mLabel = `${monthOnly} ${sheetBaseYear + 1}`
          }
          if (!wideGroups.has(mLabel)) wideGroups.set(mLabel, {})
          const grp = wideGroups.get(mLabel)
          if (/comment|remark|note/i.test(h)) grp.comment = h
          else if (/paid|received|recv|deposit/i.test(h)) grp.received = h
          else if (/arrear|arrs?\b|prev|bf/i.test(h)) grp.arrears = h
          else if (/payable|total|net|bill/i.test(h)) grp.totalPayable = h
          else if (/remain|balance/i.test(h)) grp.remaining = h
          else if (/date/i.test(h)) grp.date = h
          else if (!grp.monthlyFee) grp.monthlyFee = h
        }
      }
      const hasAnyExplicitPaid = [...wideGroups.values()].some((g) => Boolean(g.received))
      const hasSheetFeeCol = Boolean(sMapping.monthlyFee && !detectMonthFromText(sMapping.monthlyFee, sheetBaseYear))

      let currentInlineMonth = ''
      for (const row of rawSheetRows) {
        const merged = row.__mergedFallback || {}
        const getVal = (col, allowMerge = false) => {
          if (!col) return ''
          const direct = String(row[col] ?? '').trim()
          return direct || (allowMerge ? String(merged[col] ?? '').trim() : '')
        }
        const regNo = getVal(sMapping.regNo)
        const sNameVal = getVal(sMapping.name)
        const fNameVal = getVal(sMapping.fatherName, true)
        const cNameVal = getVal(sMapping.className, true)
        const nonEmptyCells = Object.values(row).map((v) => String(v ?? '').trim()).filter(Boolean)
        if (!regNo && !sNameVal && nonEmptyCells.length === 1) {
          const inlineM = detectMonthFromText(nonEmptyCells[0], sheetBaseYear)
          if (inlineM) currentInlineMonth = inlineM
          continue
        }
        if (!isRealNameValue(sNameVal) && !isRealNameValue(regNo)) continue
        const probeStu = {
          regNo: isRealNameValue(regNo) ? regNo : '',
          id: isRealNameValue(regNo) ? regNo : '',
          name: isRealNameValue(sNameVal) ? sNameVal : '',
          fatherName: isRealFatherName(fNameVal) ? fNameVal : '',
          className: cNameVal,
        }
        const canonStu = findMatchingCanonical(probeStu, info.hasExplicitRegNo)
        if (!canonStu) continue

        if (wideGroups.size >= 2 && !sMonthCol) {
          for (const [mLabel, cols] of wideGroups.entries()) {
            const rawFeeCell = getVal(cols.monthlyFee)
            const rawRecvCell = getVal(cols.received)
            const isPaidWord = /^(?:paid|yes|ok|done|✓|✔)$/i.test(rawFeeCell)
            const isNoFeeWord = /^(?:free|no\s*fee|exempt)$/i.test(rawFeeCell)
            const isBareCollectionCol = Boolean(!cols.received && cols.monthlyFee && !/fee|tuition|bill|due|payable|demand/i.test(cols.monthlyFee) && (hasSheetFeeCol || !hasAnyExplicitPaid))
            const rowClassFee = cNameVal ? Number(output.settings.feeRates?.[cNameVal] || 0) : Number(output.settings.feeRates?.[canonStu.className] || 0)
            const sheetBaseTuition = numeric(canonStu.finalFee) || numeric(getVal(sMapping.finalFee)) || numeric(getVal(sMapping.monthlyFee)) || rowClassFee
            let tuition = isPaidWord ? sheetBaseTuition : numeric(rawFeeCell) || sheetBaseTuition
            let received = numeric(rawRecvCell)
            if (isBareCollectionCol) {
              received = isPaidWord ? sheetBaseTuition : (isNoFeeWord ? 0 : numeric(rawFeeCell))
              tuition = sheetBaseTuition || received
            }
            const explicitArrearsCell = cols.arrears ? getVal(cols.arrears) : ''
            const arrears = explicitArrearsCell !== ''
              ? numeric(explicitArrearsCell)
              : (mLabel === `March ${sheetBaseYear}` && !cols.arrears ? numeric(canonStu.previousYearArrears) : 0)
            const explicitPayable = numeric(getVal(cols.totalPayable))
            const payable = explicitPayable || Math.max(0, tuition + arrears)
            const comment = getVal(cols.comment)
            if (payable === 0 && received === 0 && arrears === 0 && !comment) continue
            monthsDetectedSet.add(mLabel)
            const monthKey = mLabel.replace(/\s+/g, '-')
            const noFee = isNoFeeWord || isNoFeeStudent(canonStu, output.settings)
            const cappedRecv = noFee ? 0 : Math.min(payable || received, Math.max(0, received))
            const remaining = cols.remaining ? Math.max(0, numeric(getVal(cols.remaining))) : Math.max(0, payable - cappedRecv)
            const payDate = getVal(cols.date)
            addBill({
              id: `${canonStu.id}-${monthKey}`,
              studentId: canonStu.id,
              regNo: canonStu.regNo || canonStu.id,
              month: mLabel,
              tuition: noFee ? 0 : tuition,
              siblingDiscount: 0,
              paperFund: 0,
              examFee: 0,
              other: 0,
              arrears: noFee ? 0 : arrears,
              totalPayable: noFee ? 0 : payable,
              received: cappedRecv,
              remaining: noFee ? 0 : remaining,
              paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || cappedRecv > 0) ? 'Paid' : cappedRecv > 0 ? 'Partial' : 'Unpaid',
              noFee,
              paymentDate: payDate,
              ...(comment ? { comment } : {}),
            })
            if (cappedRecv > 0) {
              addPayment({
                id: `${canonStu.id}-${monthKey}-imported-payment`,
                studentId: canonStu.id,
                regNo: canonStu.regNo || canonStu.id,
                familyId: canonStu.familyId || '',
                month: mLabel,
                amount: cappedRecv,
                date: payDate || defaultDate.toISOString().slice(0, 10),
                ...(comment ? { comment } : {}),
              })
            }
          }
        } else {
          const payDate = getVal(sMapping.paymentDate)
          const rowMonth = (sMonthCol ? detectMonthFromText(getVal(sMonthCol), sheetBaseYear) : '')
            || (payDate ? detectMonthFromText(payDate, sheetBaseYear) : '')
            || currentInlineMonth
            || defaultMonth
          const monthKey = rowMonth.replace(/\s+/g, '-')
          monthsDetectedSet.add(rowMonth)
          const noFee = isNoFeeStudent(canonStu, output.settings)
          const tuition = noFee ? 0 : (numeric(getVal(sMapping.monthlyFee)) || Number(output.settings.feeRates?.[canonStu.className] || 0))
          const discountAmt = noFee ? 0 : Math.round(tuition * numeric(canonStu.discountPercent || getVal(sMapping.discountPercent)) / 100)
          const paperFund = numeric(getVal(sMapping.paperFund))
          const other = numeric(getVal(sMapping.other))
          const arrears = numeric(getVal(sMapping.arrears))
          const explicitPayable = numeric(getVal(sMapping.totalPayable))
          const payable = noFee ? 0 : (explicitPayable || Math.max(0, tuition - discountAmt + paperFund + other + arrears))
          const received = noFee ? 0 : Math.min(payable || numeric(getVal(sMapping.received)), Math.max(0, numeric(getVal(sMapping.received))))
          const explicitRemaining = sRemainingCol ? getVal(sRemainingCol) : ''
          const remaining = noFee ? 0 : (explicitRemaining !== '' ? Math.max(0, numeric(explicitRemaining)) : Math.max(0, payable - received))
          addBill({
            id: `${canonStu.id}-${monthKey}`,
            studentId: canonStu.id,
            regNo: canonStu.regNo || canonStu.id,
            month: rowMonth,
            tuition,
            siblingDiscount: discountAmt,
            paperFund,
            examFee: 0,
            other,
            arrears,
            totalPayable: payable,
            received,
            remaining,
            paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || received > 0) ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid',
            noFee,
            paymentDate: payDate,
          })
          if (received > 0) {
            addPayment({
              id: `${canonStu.id}-${monthKey}-imported-payment`,
              studentId: canonStu.id,
              regNo: canonStu.regNo || canonStu.id,
              familyId: canonStu.familyId || '',
              month: rowMonth,
              amount: received,
              date: payDate || defaultDate.toISOString().slice(0, 10),
            })
          }
        }
      }
    }

    // If Student Entry lacked a Reg No column, backfill real Reg Nos from Result Gazette / Fee History (matched by Name + Father Name)
    const resultSheetsEarly = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'results')
    const feeHistoryEarly = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'fee_history')
    if (output.meta.autoGeneratedRegNos && (resultSheetsEarly.length > 0 || feeHistoryEarly.length > 0) && output.students.length > 0) {
      const regByNameFather = new Map()
      const regByCleanNameFather = new Map()
      const regByNameOnly = new Map()
      const dupNames = new Set()
      const addBackfillSource = (rNo, rawName, rawFather) => {
        const reg = String(rNo || '').trim()
        if (!isRealNameValue(reg) || !isRealNameValue(rawName)) return
        const sNameKey = String(rawName).trim().toLowerCase().replace(/\s+/g, ' ')
        const fKey = normFatherName(rawFather)
        const cName = cleanPersonMatchKey(rawName)
        const cFather = cleanPersonMatchKey(rawFather)
        if (isRealFatherName(fKey)) regByNameFather.set(`${sNameKey}|${fKey}`, reg)
        if (cName && cFather) regByCleanNameFather.set(`${cName}|${cFather}`, reg)
        if (regByNameOnly.has(sNameKey) && regByNameOnly.get(sNameKey) !== reg) dupNames.add(sNameKey)
        else regByNameOnly.set(sNameKey, reg)
      }
      for (const rName of resultSheetsEarly) {
        const res = parseResultWorkbook(buffer, { sheetName: rName, term: sheetConfig[rName].term || defaultTerm })
        for (const m of res.marks || []) {
          addBackfillSource(m.studentId, m.studentName, m.fatherName)
        }
      }
      for (const fhName of feeHistoryEarly) {
        const { headers: fhHeaders, rows: fhRows } = sheetToHeaderRows(workbook.Sheets[fhName])
        const fhMap = inspection.suggestedMappingBySheet[fhName] || suggestMappingFromHeaders(fhHeaders)
        if (fhMap.regNo && fhMap.name) {
          for (const row of fhRows) {
            const merged = row.__mergedFallback || {}
            addBackfillSource(row[fhMap.regNo], row[fhMap.name], row[fhMap.fatherName] || merged[fhMap.fatherName])
          }
        }
      }
      const renamedIds = new Map()
      const claimedBackfillRegs = new Set()
      for (const stu of output.students) {
        const sKey = String(stu.name || '').trim().toLowerCase().replace(/\s+/g, ' ')
        const fKey = normFatherName(stu.fatherName)
        const cName = cleanPersonMatchKey(stu.name)
        const cFather = cleanPersonMatchKey(stu.fatherName)
        const matchedReg = (sKey && isRealFatherName(fKey) && regByNameFather.get(`${sKey}|${fKey}`))
          || (cName && cFather && regByCleanNameFather.get(`${cName}|${cFather}`))
          || (sKey && !dupNames.has(sKey) && regByNameOnly.get(sKey))
          || ''
        if (matchedReg && matchedReg !== stu.regNo && !claimedBackfillRegs.has(matchedReg)) {
          claimedBackfillRegs.add(matchedReg)
          renamedIds.set(String(stu.id), matchedReg)
          stu.id = matchedReg
          stu.regNo = matchedReg
        }
      }
      if (renamedIds.size > 0) {
        for (const [bKey, bVal] of [...billById.entries()]) {
          const newSid = renamedIds.get(String(bVal.studentId))
          if (newSid) {
            billById.delete(bKey)
            const monthKey = String(bVal.month || defaultMonth).replace(/\s+/g, '-')
            addBill({ ...bVal, id: `${newSid}-${monthKey}`, studentId: newSid, regNo: newSid })
          }
        }
        for (const [pKey, pVal] of [...paymentById.entries()]) {
          const newSid = renamedIds.get(String(pVal.studentId))
          if (newSid) {
            paymentById.delete(pKey)
            const monthKey = String(pVal.month || defaultMonth).replace(/\s+/g, '-')
            addPayment({ ...pVal, id: `${newSid}-${monthKey}-imported-payment`, studentId: newSid, regNo: newSid })
          }
        }
        output.meta.autoGeneratedRegNos = false
      }
    }
  }

  // Build student lookup maps from BOTH newly parsed students AND existing school students
  const byRegNo = new Map()
  const byNameAndFather = new Map()
  const byCleanNameFather = new Map()
  const byNameAndClass = new Map()
  const byNameOnly = new Map()
  const ambiguousNames = new Set()

  const indexStudent = (s) => {
    const reg = String(s.regNo || s.id || '').trim()
    if (reg && !byRegNo.has(reg)) {
      byRegNo.set(reg, s)
      const noZero = reg.replace(/^0+/, '')
      if (noZero && !byRegNo.has(noZero)) byRegNo.set(noZero, s)
    }
    const nameKey = String(s.name || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const fatherKey = normFatherName(s.fatherName)
    const cName = cleanPersonMatchKey(s.name)
    const cFather = cleanPersonMatchKey(s.fatherName)
    const cClass = String(s.className || '').trim().toLowerCase()
    if (nameKey) {
      if (isRealFatherName(fatherKey)) {
        const nf = `${nameKey}|${fatherKey}`
        if (!byNameAndFather.has(nf)) byNameAndFather.set(nf, s)
      }
      if (cName && cFather && !byCleanNameFather.has(`${cName}|${cFather}`)) {
        byCleanNameFather.set(`${cName}|${cFather}`, s)
      }
      if (cClass && cClass !== 'general' && !byNameAndClass.has(`${nameKey}|${cClass}`)) {
        byNameAndClass.set(`${nameKey}|${cClass}`, s)
      }
      if (byNameOnly.has(nameKey)) ambiguousNames.add(nameKey)
      else byNameOnly.set(nameKey, s)
    }
  }
  for (const s of output.students) indexStudent(s)
  for (const s of existingStudents) indexStudent(s)

  const resolveStudentFromRow = (regNo, name, fatherName, className = '') => {
    const r = String(regNo || '').trim()
    if (r) {
      if (byRegNo.has(r)) return byRegNo.get(r)
      const noZero = r.replace(/^0+/, '')
      if (noZero && byRegNo.has(noZero)) return byRegNo.get(noZero)
    }
    const nameKey = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ')
    const fatherKey = normFatherName(fatherName)
    const cName = cleanPersonMatchKey(name)
    const cFather = cleanPersonMatchKey(fatherName)
    const cClass = String(className || '').trim().toLowerCase()
    if (nameKey && isRealFatherName(fatherKey) && byNameAndFather.has(`${nameKey}|${fatherKey}`)) {
      return byNameAndFather.get(`${nameKey}|${fatherKey}`)
    }
    if (cName && cFather && byCleanNameFather.has(`${cName}|${cFather}`)) {
      return byCleanNameFather.get(`${cName}|${cFather}`)
    }
    if (nameKey && !isRealFatherName(fatherKey) && cClass && cClass !== 'general' && byNameAndClass.has(`${nameKey}|${cClass}`)) {
      return byNameAndClass.get(`${nameKey}|${cClass}`)
    }
    if (nameKey && !ambiguousNames.has(nameKey) && byNameOnly.has(nameKey)) {
      return byNameOnly.get(nameKey)
    }
    return null
  }

  // 3. Parse Monthly Fee History & Arrears sheets
  const feeHistorySheets = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'fee_history')
  output.meta.feeHistorySheets = feeHistorySheets

  for (const name of feeHistorySheets) {
    const sheetObj = workbook.Sheets[name]
    const sheetYear = sheetConfig[name].detectedYear || Number(String(name).match(YEAR_TAB_REGEX)?.[1] || 0) || fallbackYear
    const isFeeEntrySheet = ACTIVE_2026_CONFIG.feeEntrySheetRegex.test(name.trim()) || /fee\s*entry/i.test(name)
    const sheetMonth = sheetConfig[name].month
      || detectMonthFromText(name, sheetYear)
      || (isFeeEntrySheet ? ACTIVE_2026_CONFIG.feeEntryDefaultMonth : '')
      || (sheetYear && YEAR_TAB_REGEX.test(name.trim()) ? `December ${sheetYear}` : defaultMonth)
    const rawMatrix = XLSX.utils.sheet_to_json(sheetObj, { header: 1, defval: '', raw: false })
    const isFamilyRegisterFormat = rawMatrix.slice(0, 15).some((r) => {
      const firstCell = String(r?.[0] ?? '').trim()
      return /\[\d+\]\s*$/.test(firstCell) || (/^\*/.test(firstCell) && /\[F\d+\]/i.test(firstCell))
    })

    if (isFamilyRegisterFormat) {
      monthsDetectedSet.add(sheetMonth)
      const monthKey = sheetMonth.replace(/\s+/g, '-')
      const regByRegNo = new Map()
      const famPayments = new Map()
      for (const row of rawMatrix.slice(1)) {
        const line = String(row?.[0] ?? '').trim()
        if (!line) continue
        if (line.startsWith('*')) {
          const fid = line.match(/\[(F\d+)\]/i)?.[1]
          if (fid) famPayments.set(fid, { received: numeric(row[4]), date: String(row[5] || '').trim() })
          continue
        }
        const m = line.match(/\[([^\]]+)\]\s*$/)
        if (m) {
          regByRegNo.set(String(m[1]).trim(), {
            fee: numeric(row[1]),
            arrears: numeric(row[2]),
            total: numeric(row[3]),
            received: numeric(row[4]),
            date: String(row[5] || '').trim(),
          })
        }
      }
      // Distribute family payments across siblings for this month
      const allKnown = [...byRegNo.values()]
      for (const [fid, famPay] of famPayments.entries()) {
        if (!famPay.received) continue
        const siblings = allKnown
          .filter((s) => String(s.familyId || '').trim() === fid)
          .sort((a, b) => String(a.regNo).localeCompare(String(b.regNo), undefined, { numeric: true }))
        let rem = famPay.received
        for (const sib of siblings) {
          const entry = regByRegNo.get(String(sib.regNo))
          if (!entry) continue
          const alloc = Math.min(rem, Math.max(0, entry.total - entry.received))
          entry.received += alloc
          if (famPay.date) entry.date = famPay.date
          rem -= alloc
          if (rem <= 0) break
        }
      }
      for (const [regNo, entry] of regByRegNo.entries()) {
        const stu = byRegNo.get(regNo)
        if (importScope === IMPORT_SCOPE.ACTIVE_2026 && !stu) continue
        const studentId = stu ? stu.id : regNo
        const noFee = stu ? isNoFeeStudent(stu, output.settings) : false
        const payable = noFee ? 0 : entry.total
        const received = noFee ? 0 : Math.min(payable, Math.max(0, entry.received))
        const remaining = Math.max(0, payable - received)
        addBill({
          id: `${studentId}-${monthKey}`,
          studentId,
          regNo,
          month: sheetMonth,
          tuition: entry.fee,
          siblingDiscount: 0,
          paperFund: 0,
          examFee: 0,
          other: 0,
          arrears: entry.arrears,
          totalPayable: payable,
          received,
          remaining,
          paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || received > 0) ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid',
          noFee,
          paymentDate: entry.date || '',
        })
        if (received > 0) {
          addPayment({
            id: `${studentId}-${monthKey}-imported-payment`,
            studentId,
            regNo,
            familyId: stu?.familyId || '',
            month: sheetMonth,
            amount: received,
            date: entry.date || defaultDate.toISOString().slice(0, 10),
          })
        }
      }
      continue
    }

    const { headers, rows } = sheetToHeaderRows(sheetObj)
    const mapping = inspection.suggestedMappingBySheet[name] || suggestMappingFromHeaders(headers)
    const monthCol = headers.find((h) => /^(?:month(?:\s*(?:name|year))?|fee\s*month|billing\s*month|for\s*(?:the\s*)?month|period|monthyear)$/i.test(h.trim()))
    const remainingCol = headers.find((h) => /remaining|balance|due/i.test(h) && !/prev|prv|next|arrears|arrs/i.test(h))
    const wideMonthHeaders = headers.filter((h) => {
      if (/(?:prv|prev|previous|next)\s*year/i.test(h)) return false
      return Boolean(detectMonthFromText(h, sheetYear))
    })

    // Wide multi-month sheet (e.g. Oct Paid, Oct Arrears, Nov Fee, Nov Paid, or 12-month Jan..Dec yearly registers)
    if (wideMonthHeaders.length >= 2 && !monthCol) {
      const monthGroups = new Map()
      let seenMarToDec = false
      for (const h of wideMonthHeaders) {
        let mName = detectMonthFromText(h, sheetYear)
        const hasExplicitFourDigitYear = /(?:^|[^0-9])20\d{2}(?![0-9])/.test(h)
        const monthOnly = mName.split(' ')[0]
        if (/^(?:March|April|May|June|July|August|September|October|November|December)$/i.test(monthOnly)) {
          seenMarToDec = true
        } else if (seenMarToDec && !hasExplicitFourDigitYear && /^(?:January|February)$/i.test(monthOnly)) {
          mName = `${monthOnly} ${sheetYear + 1}`
        }
        if (!monthGroups.has(mName)) monthGroups.set(mName, {})
        const grp = monthGroups.get(mName)
        if (/comment|remark|note/i.test(h)) grp.comment = h
        else if (/paid|received|recv|deposit/i.test(h)) grp.received = h
        else if (/arrear|arrs?\b|prev|bf/i.test(h)) grp.arrears = h
        else if (/payable|total|net|bill/i.test(h)) grp.totalPayable = h
        else if (/remain|balance/i.test(h)) grp.remaining = h
        else if (/date/i.test(h)) grp.date = h
        else if (!grp.monthlyFee) grp.monthlyFee = h
      }

      const hasAnyExplicitPaidCols = [...monthGroups.values()].some((g) => Boolean(g.received))
      const hasSheetWideFeeCol = Boolean(mapping.monthlyFee && !detectMonthFromText(mapping.monthlyFee, sheetYear))
      const isArrearsSheetTitle = /arrear|due|bal|outstanding/i.test(name)

      for (const row of rows) {
        const merged = row.__mergedFallback || {}
        const getVal = (col, allowMerge = false) => {
          if (!col) return ''
          const direct = String(row[col] ?? '').trim()
          return direct || (allowMerge ? String(merged[col] ?? '').trim() : '')
        }
        const regNo = getVal(mapping.regNo)
        const sName = getVal(mapping.name)
        const fName = getVal(mapping.fatherName, true)
        const cName = getVal(mapping.className, true)
        if (!isRealNameValue(regNo) && !isRealNameValue(sName)) continue
        if (mapping.name && !isRealNameValue(sName) && !isRealFatherName(fName)) continue
        if (/^(?:total|grand\s*total|summary|sub\s*total|page\s*total|monthly\s*total)$/i.test(sName) || /^\*/.test(sName)) continue
        const stu = resolveStudentFromRow(regNo, sName, fName, cName)
        if (importScope === IMPORT_SCOPE.ACTIVE_2026 && !stu) continue
        const studentId = stu ? stu.id : (isRealNameValue(regNo) ? regNo : '')
        if (!studentId) continue

        const sheetWideFee = hasSheetWideFeeCol ? numeric(getVal(mapping.monthlyFee)) : 0
        const rowClassFee = cName ? Number(output.settings.feeRates?.[cName] || 0) : Number(output.settings.feeRates?.[stu?.className] || 0)
        const isPastYearWithoutRate = Boolean(sheetYear && sheetYear < fallbackYear && !sheetWideFee && (!cName || !rowClassFee))
        const stuBaseTuition = sheetWideFee || (isPastYearWithoutRate ? 0 : rowClassFee)

        for (const [mLabel, cols] of monthGroups.entries()) {
          const rawFeeCell = getVal(cols.monthlyFee)
          const rawRecvCell = getVal(cols.received)
          const isPaidWord = /^(?:paid|yes|ok|done|✓|✔)$/i.test(rawFeeCell)
          const isNoFeeWord = /^(?:free|no\s*fee|exempt)$/i.test(rawFeeCell)
          const isSingleBareMonthCol = Boolean(
            !cols.received
            && cols.monthlyFee
            && !/fee|tuition|bill|due|payable|demand/i.test(cols.monthlyFee)
            && (hasSheetWideFeeCol || !hasAnyExplicitPaidCols)
            && !isArrearsSheetTitle
          )

          let tuition = isPaidWord ? (stuBaseTuition || rowClassFee) : (numeric(rawFeeCell) || stuBaseTuition || rowClassFee)
          let received = numeric(rawRecvCell)
          if (isSingleBareMonthCol) {
            received = isPaidWord ? (stuBaseTuition || rowClassFee) : (isNoFeeWord ? 0 : numeric(rawFeeCell))
            tuition = stuBaseTuition || (received > 0 ? received : rowClassFee)
          }

          const arrears = numeric(getVal(cols.arrears))
          const explicitPayable = numeric(getVal(cols.totalPayable))
          const explicitRemaining = cols.remaining && getVal(cols.remaining) !== '' ? numeric(getVal(cols.remaining)) : null
          const payable = explicitPayable || Math.max(0, tuition + arrears)
          const comment = getVal(cols.comment)
          if (payable === 0 && received === 0 && arrears === 0 && !isNoFeeWord && !comment) continue
          monthsDetectedSet.add(mLabel)
          const monthKey = mLabel.replace(/\s+/g, '-')
          const noFee = isNoFeeWord || (stu ? isNoFeeStudent(stu, output.settings) : false)
          const cappedRecv = noFee ? 0 : Math.min(payable || received, Math.max(0, received))
          const remaining = explicitRemaining !== null ? Math.max(0, explicitRemaining) : Math.max(0, payable - cappedRecv)
          const payDate = getVal(cols.date)
          addBill({
            id: `${studentId}-${monthKey}`,
            studentId,
            regNo: stu?.regNo || regNo || studentId,
            month: mLabel,
            tuition: noFee ? 0 : tuition,
            siblingDiscount: 0,
            paperFund: 0,
            examFee: 0,
            other: 0,
            arrears: noFee ? 0 : arrears,
            totalPayable: noFee ? 0 : payable,
            received: cappedRecv,
            remaining: noFee ? 0 : remaining,
            paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || cappedRecv > 0) ? 'Paid' : cappedRecv > 0 ? 'Partial' : 'Unpaid',
            noFee,
            paymentDate: payDate,
            ...(comment ? { comment } : {}),
          })
          if (cappedRecv > 0) {
            addPayment({
              id: `${studentId}-${monthKey}-imported-payment`,
              studentId,
              regNo: stu?.regNo || regNo || studentId,
              familyId: stu?.familyId || '',
              month: mLabel,
              amount: cappedRecv,
              date: payDate || defaultDate.toISOString().slice(0, 10),
              ...(comment ? { comment } : {}),
            })
          }
        }
      }
      continue
    }

    // Standard Tabular Monthly Fee / Arrears / Fee Entry sheet (aligned to active 2026 students when importScope === 'active_2026')
    const feeEntryAggregates = new Map()
    let currentInlineMonth = ''
    for (const row of rows) {
      const merged = row.__mergedFallback || {}
      const getVal = (col, allowMerge = false) => {
        if (!col) return ''
        const direct = String(row[col] ?? '').trim()
        return direct || (allowMerge ? String(merged[col] ?? '').trim() : '')
      }
      const regNo = getVal(mapping.regNo)
      const sName = getVal(mapping.name)
      const fName = getVal(mapping.fatherName, true)
      const cName = getVal(mapping.className, true)
      const famIdVal = getVal(mapping.familyId, true)
      const nonEmptyCells = Object.values(row).map((v) => String(v ?? '').trim()).filter(Boolean)
      if (!isRealNameValue(regNo) && !isRealNameValue(sName)) {
        if (nonEmptyCells.length === 1) {
          const inlineM = detectMonthFromText(nonEmptyCells[0], sheetYear)
          if (inlineM) currentInlineMonth = inlineM
        }
        // In active_2026 "Fee Entry", also support family-level collection rows matched by Family ID without duplicating students
        if (importScope === IMPORT_SCOPE.ACTIVE_2026 && isFeeEntrySheet && famIdVal && numeric(getVal(mapping.received)) > 0) {
          const famSiblings = output.students
            .filter((st) => String(st.familyId || '').trim().toLowerCase() === famIdVal.toLowerCase())
            .sort((a, b) => String(a.regNo || a.id).localeCompare(String(b.regNo || b.id), undefined, { numeric: true }))
          if (famSiblings.length > 0) {
            const payDate = getVal(mapping.paymentDate) || ACTIVE_2026_CONFIG.feeEntryReferenceDate
            const rowMonthRaw = monthCol ? getVal(monthCol) : ''
            const rowMonth = detectMonthFromText(rowMonthRaw, sheetYear)
              || (payDate ? detectMonthFromText(payDate, sheetYear) : '')
              || currentInlineMonth
              || sheetMonth
            const monthKey = rowMonth.replace(/\s+/g, '-')
            let remAlloc = numeric(getVal(mapping.received))
            for (const sib of famSiblings) {
              if (remAlloc <= 0) break
              const existingBill = billById.get(`${sib.id}-${monthKey}`)
              const need = existingBill ? Math.max(0, existingBill.totalPayable - existingBill.received) : (numeric(sib.finalFee) || Number(output.settings.feeRates?.[sib.className] || 0))
              const take = famSiblings.length === 1 ? remAlloc : Math.min(remAlloc, need || remAlloc)
              if (take <= 0) continue
              const aggKey = `${sib.id}::${monthKey}`
              const prevAgg = feeEntryAggregates.get(aggKey) || { stu: sib, month: rowMonth, monthKey, received: 0, tuition: 0, arrears: 0, payable: 0, paperFund: 0, other: 0, discountAmt: 0, payDate: '', comment: '' }
              prevAgg.received += take
              prevAgg.payDate = payDate || prevAgg.payDate
              prevAgg.comment = getVal(mapping.comment) || prevAgg.comment
              feeEntryAggregates.set(aggKey, prevAgg)
              remAlloc -= take
            }
          }
        }
        continue
      }
      if (mapping.name && !isRealNameValue(sName) && !isRealFatherName(fName) && !isRealNameValue(regNo)) continue
      if (/^(?:total|grand\s*total|summary|sub\s*total|page\s*total|monthly\s*total)$/i.test(sName) || /^\*/.test(sName)) continue

      const stu = resolveStudentFromRow(regNo, sName, fName, cName)
      if (importScope === IMPORT_SCOPE.ACTIVE_2026 && !stu) continue
      const studentId = stu ? stu.id : (isRealNameValue(regNo) ? regNo : '')
      if (!studentId) continue

      const payDate = getVal(mapping.paymentDate) || (isFeeEntrySheet && importScope === IMPORT_SCOPE.ACTIVE_2026 ? ACTIVE_2026_CONFIG.feeEntryReferenceDate : '')
      const rowMonthRaw = monthCol ? getVal(monthCol) : ''
      const rowMonth = detectMonthFromText(rowMonthRaw, sheetYear)
        || (payDate ? detectMonthFromText(payDate, sheetYear) : '')
        || currentInlineMonth
        || sheetMonth
      monthsDetectedSet.add(rowMonth)
      const monthKey = rowMonth.replace(/\s+/g, '-')

      const noFee = stu ? isNoFeeStudent(stu, output.settings) : false
      const tuition = noFee ? 0 : (numeric(getVal(mapping.finalFee)) || numeric(getVal(mapping.monthlyFee)) || (stu ? (numeric(stu.finalFee) || Number(output.settings.feeRates?.[stu.className] || 0)) : 0))
      const discountAmt = noFee ? 0 : Math.round(tuition * numeric(stu?.discountPercent || getVal(mapping.discountPercent)) / 100)
      const paperFund = numeric(getVal(mapping.paperFund))
      const other = numeric(getVal(mapping.other))
      const arrears = numeric(getVal(mapping.arrears))
      const explicitTotal = numeric(getVal(mapping.totalPayable))
      const rawComment = getVal(mapping.comment)
      const parsedEntry = hooks.afterParseFeeEntryRow({
        studentId,
        regNo: stu?.regNo || regNo || studentId,
        month: rowMonth,
        tuition,
        arrears,
        totalPayable: explicitTotal,
        received: noFee ? 0 : Math.max(0, numeric(getVal(mapping.received))),
        paymentDate: payDate,
        comment: rawComment,
        rawRow: row,
      })

      if (isFeeEntrySheet && importScope === IMPORT_SCOPE.ACTIVE_2026) {
        const aggKey = `${studentId}::${monthKey}`
        const prevAgg = feeEntryAggregates.get(aggKey) || {
          stu,
          month: rowMonth,
          monthKey,
          received: 0,
          tuition: 0,
          arrears: 0,
          payable: 0,
          paperFund: 0,
          other: 0,
          discountAmt: 0,
          payDate: '',
          comment: '',
        }
        prevAgg.received += numeric(parsedEntry.received)
        prevAgg.tuition = prevAgg.tuition || numeric(parsedEntry.tuition)
        prevAgg.arrears = prevAgg.arrears || numeric(parsedEntry.arrears)
        prevAgg.payable = Math.max(prevAgg.payable, numeric(parsedEntry.totalPayable))
        prevAgg.paperFund = Math.max(prevAgg.paperFund, paperFund)
        prevAgg.other = Math.max(prevAgg.other, other)
        prevAgg.discountAmt = Math.max(prevAgg.discountAmt, discountAmt)
        prevAgg.payDate = parsedEntry.paymentDate || prevAgg.payDate
        prevAgg.comment = [prevAgg.comment, parsedEntry.comment].filter(Boolean).join('; ')
        feeEntryAggregates.set(aggKey, prevAgg)
        continue
      }

      const payable = noFee ? 0 : (parsedEntry.totalPayable || Math.max(0, tuition - discountAmt + paperFund + other + arrears))
      const received = noFee ? 0 : Math.min(payable || parsedEntry.received, Math.max(0, parsedEntry.received))
      const explicitRemaining = remainingCol ? getVal(remainingCol) : ''
      const remaining = noFee ? 0 : (explicitRemaining !== '' ? Math.max(0, numeric(explicitRemaining)) : Math.max(0, payable - received))

      addBill({
        id: `${studentId}-${monthKey}`,
        studentId,
        regNo: stu?.regNo || regNo || studentId,
        month: rowMonth,
        tuition,
        siblingDiscount: discountAmt,
        paperFund,
        examFee: 0,
        other,
        arrears,
        totalPayable: payable,
        received,
        remaining,
        paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || received > 0) ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid',
        noFee,
        paymentDate: parsedEntry.paymentDate,
        ...(parsedEntry.comment ? { comment: parsedEntry.comment } : {}),
      })
      if (received > 0) {
        addPayment({
          id: `${studentId}-${monthKey}-imported-payment`,
          studentId,
          regNo: stu?.regNo || regNo || studentId,
          familyId: stu?.familyId || '',
          month: rowMonth,
          amount: received,
          date: parsedEntry.paymentDate || defaultDate.toISOString().slice(0, 10),
          ...(parsedEntry.comment ? { comment: parsedEntry.comment } : {}),
        })
      }
    }

    if (feeEntryAggregates.size > 0) {
      for (const agg of feeEntryAggregates.values()) {
        const stu = agg.stu
        const noFee = stu ? isNoFeeStudent(stu, output.settings) : false
        const prevBill = billById.get(`${stu.id}-${agg.monthKey}`)
        const tuition = noFee ? 0 : (prevBill?.tuition || agg.tuition)
        const arrears = noFee ? 0 : (prevBill?.arrears || agg.arrears)
        const payable = noFee ? 0 : (prevBill?.totalPayable || agg.payable || Math.max(0, tuition - agg.discountAmt + agg.paperFund + agg.other + arrears))
        const combinedReceived = noFee ? 0 : Math.min(payable || Math.max(prevBill?.received || 0, agg.received), Math.max(prevBill?.received || 0, agg.received))
        const remaining = noFee ? 0 : Math.max(0, payable - combinedReceived)
        monthsDetectedSet.add(agg.month)
        addBill({
          id: `${stu.id}-${agg.monthKey}`,
          studentId: stu.id,
          regNo: stu.regNo || stu.id,
          month: agg.month,
          tuition,
          siblingDiscount: prevBill?.siblingDiscount || agg.discountAmt,
          paperFund: prevBill?.paperFund || agg.paperFund,
          examFee: 0,
          other: prevBill?.other || agg.other,
          arrears,
          totalPayable: payable,
          received: combinedReceived,
          remaining,
          paymentStatus: noFee ? 'No Fee' : remaining === 0 && (payable > 0 || combinedReceived > 0) ? 'Paid' : combinedReceived > 0 ? 'Partial' : 'Unpaid',
          noFee,
          paymentDate: agg.payDate || prevBill?.paymentDate || '',
          ...(agg.comment ? { comment: agg.comment } : {}),
        })
        if (combinedReceived > 0) {
          addPayment({
            id: `${stu.id}-${agg.monthKey}-imported-payment`,
            studentId: stu.id,
            regNo: stu.regNo || stu.id,
            familyId: stu.familyId || '',
            month: agg.month,
            amount: combinedReceived,
            date: agg.payDate || defaultDate.toISOString().slice(0, 10),
            ...(agg.comment ? { comment: agg.comment } : {}),
          })
        }
      }
    }
  }

  output.bills = [...billById.values()]
  output.payments = [...paymentById.values()]
  output.meta.monthsDetected = [...monthsDetectedSet]

  // 4. Parse Result / Gazette sheets
  const resultSheets = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'results')
  output.meta.resultSheets = resultSheets
  const markById = new Map()
  const termsDetectedSet = new Set()
  if (!output.settings.subjectsByClass) {
    output.settings.subjectsByClass = createDefaultSubjectsByClass()
  }

  for (const name of resultSheets) {
    const term = sheetConfig[name].term || detectTermFromText(name) || defaultTerm
    termsDetectedSet.add(term)
    const sheetClass = inferClassNameFromSheetTitle(name)
    const parsedRes = parseResultWorkbook(buffer, { sheetName: name, term, hooks })
    for (const mark of parsedRes.marks || []) {
      const stu = resolveStudentFromRow(mark.studentId, mark.studentName, mark.fatherName, mark.className)
      if (importScope === IMPORT_SCOPE.ACTIVE_2026 && !stu) continue
      const resolvedStudentId = stu ? stu.id : mark.studentId
      const cls = mark.className || sheetClass || stu?.className || 'General'
      const { studentName: _sn, fatherName: _fn, ...cleanMark } = mark
      const enriched = {
        ...cleanMark,
        id: `${resolvedStudentId}-${term}-${mark.subject}`,
        studentId: resolvedStudentId,
        className: cls,
        session: mark.session || sessionLabel,
        term,
      }
      markById.set(String(enriched.id), enriched)
      if (cls && output.settings.subjectsByClass) {
        if (!output.settings.subjectsByClass[cls]) output.settings.subjectsByClass[cls] = []
        const exists = output.settings.subjectsByClass[cls].some((s) => s.subject.toLowerCase() === enriched.subject.toLowerCase())
        if (!exists) {
          output.settings.subjectsByClass[cls].push({
            subject: enriched.subject,
            maxWritten: enriched.maxWritten || 100,
            maxOral: enriched.maxOral || 0,
            passMarks: Math.floor(((enriched.maxWritten || 100) + (enriched.maxOral || 0)) * 0.33),
          })
        }
      }
    }

    for (const summary of parsedRes.studentSummaries || []) {
      const stu = resolveStudentFromRow(summary.studentId, summary.studentName, summary.fatherName, summary.className)
      if (!stu) continue
      if (summary.totalObtained !== undefined) stu.gazetteTotal = summary.totalObtained
      if (summary.maxTotal !== undefined) stu.gazetteMaxMarks = summary.maxTotal
      if (summary.percentage !== undefined) stu.gazettePercentage = summary.percentage
      if (summary.grade) stu.gazetteGrade = summary.grade
      if (summary.classPosition !== undefined && summary.classPosition !== '') stu.gazettePosition = summary.classPosition
      if (summary.remarks) stu.gazetteRemarks = summary.remarks
      if (summary.promotedClass) {
        stu.promotedClass = summary.promotedClass
        if (!stu.nextClass) stu.nextClass = summary.promotedClass
      }
    }
  }
  output.marks = [...markById.values()]
  output.meta.termsDetected = [...termsDetectedSet]
  const ignoredList = inspection.sheetNames.filter((n) => sheetConfig[n].role === 'ignore')
  output.meta.ignoredSheets = ignoredList
  output.meta.excludedSheets = ignoredList

  // 5. Validate student rows & check Family ID / Father Name conflicts
  output.errors = buildImportRowErrors(output.students)
  const { conflicts } = detectFamilyConflicts(output.students, existingStudents, existingFamilies)
  output.familyConflicts = conflicts
  const famIds = new Set(output.students.map((s) => String(s.familyId || '').trim()).filter(Boolean))
  const classDist = {}
  for (const s of output.students) {
    const c = s.className || 'General'
    classDist[c] = (classDist[c] || 0) + 1
  }
  output.meta.uniqueFamiliesCount = famIds.size
  output.meta.classDistribution = classDist
  output.meta.billsCount = output.bills.length
  output.meta.paymentsCount = output.payments.length
  output.meta.marksCount = output.marks.length

  return output
}

function buildImportRowErrors(students = []) {
  const errors = []
  const regIds = new Set()
  const duplicateIds = new Set()
  students.forEach((student) => {
    const regNo = String(student.regNo || student.id || '').trim()
    if (regNo) {
      if (regIds.has(regNo)) duplicateIds.add(regNo)
      regIds.add(regNo)
    }
  })
  students.forEach((student, index) => {
    const regNo = String(student.regNo || student.id || '').trim()
    if (!student.name || !regNo) errors.push({ row: index + 2, message: 'Student name and Reg. No. are required.' })
    if (!student.familyId) errors.push({ row: index + 2, message: 'Family ID is missing.' })
  })
  for (const regNo of duplicateIds) {
    errors.push({ row: 'multiple', message: `Reg. No. ${regNo} appears more than once.` })
  }
  return errors
}

export function removeWorkbookDuplicates(data) {
  if (!data || !Array.isArray(data.students)) return data
  const seenStudents = new Set()
  const keptStudents = []
  let removedCount = 0

  for (const student of data.students) {
    const key = String(student.regNo || student.id || '').trim()
    if (key && seenStudents.has(key)) {
      removedCount += 1
      continue
    }
    if (key) seenStudents.add(key)
    keptStudents.push(student)
  }

  const seenBills = new Set()
  const keptBills = (data.bills || []).filter((bill) => {
    const key = String(bill.id || `${bill.studentId}-${bill.month}`)
    if (seenBills.has(key)) return false
    seenBills.add(key)
    return true
  })

  const seenPayments = new Set()
  const keptPayments = (data.payments || []).filter((payment) => {
    const key = String(payment.id || '')
    if (key && seenPayments.has(key)) return false
    if (key) seenPayments.add(key)
    return true
  })

  const seenMarks = new Set()
  const keptMarks = (data.marks || []).filter((mark) => {
    const key = String(mark.id || '')
    if (key && seenMarks.has(key)) return false
    if (key) seenMarks.add(key)
    return true
  })

  return {
    ...data,
    students: keptStudents,
    bills: keptBills,
    payments: keptPayments,
    marks: keptMarks,
    errors: buildImportRowErrors(keptStudents),
    meta: {
      ...(data.meta || {}),
      removedWorkbookDuplicates: removedCount,
    },
  }
}

export function removeExistingDuplicatesFromImport(data, existingStudents = []) {
  if (!data || !Array.isArray(data.students)) return data
  const existingIds = new Set(
    (existingStudents || []).map((s) => String(s.regNo || s.id || '').trim()).filter(Boolean),
  )
  const keptStudents = []
  const keptIdSet = new Set()
  let removedCount = 0

  for (const student of data.students) {
    const key = String(student.regNo || student.id || '').trim()
    if (key && existingIds.has(key)) {
      removedCount += 1
      continue
    }
    if (key) keptIdSet.add(key)
    keptStudents.push(student)
  }

  const keptBills = (data.bills || []).filter((bill) => {
    const sid = String(bill.studentId || bill.regNo || '').trim()
    return sid && keptIdSet.has(sid)
  })
  const keptPayments = (data.payments || []).filter((payment) => {
    const sid = String(payment.studentId || payment.regNo || '').trim()
    return sid && keptIdSet.has(sid)
  })
  const keptMarks = (data.marks || []).filter((mark) => {
    const sid = String(mark.studentId || '').trim()
    return sid && keptIdSet.has(sid)
  })

  return {
    ...data,
    students: keptStudents,
    bills: keptBills,
    payments: keptPayments,
    marks: keptMarks,
    errors: buildImportRowErrors(keptStudents),
    meta: {
      ...(data.meta || {}),
      removedExistingDuplicates: removedCount,
    },
  }
}

export class LocalAdapter {
  constructor() {
    this.memory = null
  }

  getStorageKey() {
    return getStorageKey()
  }

  async fetchOfficialSeed({ allowFallback = false } = {}) {
    try {
      const response = await fetch(OFFICIAL_SEED_PATH)
      if (response.ok) {
        const json = await response.json()
        if (json && Array.isArray(json.students) && json.students.length > 0) {
          return migrateAndValidateState({
            ...initialState(),
            ...json,
            _officialSeedVersion: OFFICIAL_SEED_VERSION,
            settings: {
              ...DEFAULT_SETTINGS,
              ...(json.settings || {}),
              officialSeedVersion: OFFICIAL_SEED_VERSION,
            },
            initialized: true,
          })
        }
      }
    } catch {
      // Ignore fetch failure unless explicit fallback is requested
    }
    if (allowFallback && officialData && Array.isArray(officialData.students) && officialData.students.length > 0) {
      const cloned = structuredClone(officialData)
      return migrateAndValidateState({
        ...initialState(),
        ...cloned,
        _officialSeedVersion: OFFICIAL_SEED_VERSION,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(cloned.settings || {}),
          officialSeedVersion: OFFICIAL_SEED_VERSION,
        },
        initialized: true,
      })
    }
    return null
  }

  async initialize() {
    const key = this.getStorageKey()
    const stored = localStorage.getItem(key)
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        if (isDummyOrStaleSeed(parsed)) {
          const official = await this.fetchOfficialSeed()
          if (official) {
            this.memory = official
            await this.persist()
            return this.memory
          }
        }
        this.memory = migrateAndValidateState(parsed)
        return this.memory
      } catch (err) {
        console.warn('Could not parse stored data, clearing corrupted cache and reloading...', err)
        try { localStorage.removeItem(key) } catch {}
      }
    }

    // Check older keys for migration if primary key is not found (only in non-test mode)
    if (key === STORAGE_KEY) {
      const legacyKeys = ['ams-school-data-v2', 'ams-school-data']
      for (const legacyKey of legacyKeys) {
        const legacyStored = localStorage.getItem(legacyKey)
        if (legacyStored) {
          try {
            const parsed = JSON.parse(legacyStored)
            if (isDummyOrStaleSeed(parsed)) {
              const official = await this.fetchOfficialSeed()
              if (official) {
                this.memory = official
                await this.persist()
                return this.memory
              }
            }
            this.memory = migrateAndValidateState(parsed)
            await this.persist()
            return this.memory
          } catch {
            // ignore corrupted legacy key
          }
        }
      }
    }

    const official = await this.fetchOfficialSeed()
    if (official) {
      this.memory = official
      await this.persist()
      return this.memory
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
      // Sample workbook could not be loaded via fetch
    }
    await this.persist()
    return this.memory
  }

  async resetLocalData() {
    const key = this.getStorageKey()
    localStorage.removeItem(key)
    if (key === STORAGE_KEY) {
      localStorage.removeItem('ams-school-data-v2')
      localStorage.removeItem('ams-school-data')
    }
    this.memory = null
    return this.initialize()
  }

  async resetToDemoData(user = 'Owner') {
    const key = this.getStorageKey()
    localStorage.removeItem(key)
    this.memory = null
    await this.initialize()
    if (this.memory && this.memory.settings) {
      this.memory.settings.classAcademicYears = Object.fromEntries(
        DEFAULT_CLASS_ORDER.map((name) => [name, '2026-27'])
      )
      this.memory.settings.classPromotions = {}
      this.memory.settings.sessionLabel = '2026-27'
      this.memory.students = (this.memory.students || []).map((s) => ({
        ...s,
        status: /left/i.test(s.status) ? s.status : 'Active',
      }))
    }
    this.recordHistory({
      user,
      action: 'Reset to demo data',
      record: 'All collections',
      oldValue: null,
      newValue: { message: 'Reset all students, fee rates, bills and results back to original demo dataset (2026-27).' },
    })
    await this.persist()
    return this.getState()
  }

  async persist() {
    const key = this.getStorageKey()
    localStorage.setItem(key, JSON.stringify(this.memory))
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

  async changePassword({ actorRole = 'Owner', targetRole, currentPassword, newPassword }) {
    return updateLocalPassword({ actorRole, targetRole, currentPassword, newPassword })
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
      if (isNaN(d) || d < 0 || d > 100) throw new Error('Discount percentage must be between 0 and 100.')
    }
    if (student.other !== undefined && student.other !== null && student.other !== '') {
      const o = Number(student.other)
      if (isNaN(o) || o < 0 || o > 1000000) throw new Error('Other charges must be between 0 and 1,000,000.')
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

    // Keep unpaid / No-Fee bills in sync when student concession or exemption changes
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

  async generateBills({ month, className = '' }, user = 'Admin') {
    if (!this.memory) await this.initialize()
    const previousMonth = previousMonthName(month)
    const activeStudents = this.memory.students.filter((student) => (student.status || 'Active') === 'Active')
    const settings = { ...DEFAULT_SETTINGS, ...this.memory.settings }

    const previousRemainingByStudent = Object.fromEntries(
      activeStudents.map((student) => {
        const lastMonthBill = this.memory.bills.find((b) =>
          (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === previousMonth
        )
        const prevAccount = lastMonthBill
          ? resolveStudentMonthAccount({
              student,
              bill: lastMonthBill,
              payments: this.memory.payments,
              settings,
              month: previousMonth,
              advanceCredits: this.memory.advanceCredits,
            })
          : { remaining: 0 }
        return [String(student.id), prevAccount.remaining]
      })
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
    let updated = 0
    const generatedAt = new Date().toISOString()
    const highestReceipt = this.memory.bills.reduce((highest, bill) =>
      Math.max(highest, Number(bill.receiptNo) || 0), 0,
    )
    let receiptCounter = Math.max(Number(this.memory.settings.receiptCounter) || 1, highestReceipt + 1)
    for (const student of activeStudents) {
      if (className && student.className !== className) continue
      const calcBill = calculated.get(String(student.id)) || calculated.get(String(student.regNo)) || {}
      const resolved = resolveStudentMonthAccount({
        student,
        bill: calcBill,
        payments: this.memory.payments,
        settings,
        month,
        advanceCredits: this.memory.advanceCredits,
      })

      const existingBill = this.memory.bills.find((bill) =>
        bill.month === month && (String(bill.studentId) === String(student.id) || String(bill.studentId) === String(student.regNo))
      )

      if (existingBill) {
        Object.assign(existingBill, {
          ...calcBill,
          generatedAt,
          received: resolved.alreadyReceived,
          remaining: resolved.remaining,
          paymentStatus: resolved.status,
          paymentDate: resolved.paymentDate || existingBill.paymentDate,
        })
        updated += 1
      } else {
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
    }
    this.recordHistory({
      user,
      action: 'Generated bills',
      record: `bills/${month}`,
      oldValue: null,
      newValue: { month, generated, updated, generatedAt },
    })
    await this.persist()
    return { generated, updated, generatedAt, month }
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

    // Find or compute current bill
    let currentBill = this.memory.bills.find((b) =>
      (String(b.studentId) === actualStudentId || String(b.studentId) === actualRegNo) && b.month === month
    )

    if (currentBill && isNoFeeStudent(currentBill, this.memory.settings)) {
      throw new Error(`${student?.name || target?.name || 'This student'} is marked as No Fee and cannot receive payments.`)
    }

    if (!currentBill && student) {
      const lastMonthName = previousMonthName(month)
      const lastMonthBill = this.memory.bills.find((b) =>
        (String(b.studentId) === actualStudentId || String(b.studentId) === actualRegNo) && b.month === lastMonthName
      )
      const previousRemaining = lastMonthBill
        ? resolveStudentMonthAccount({
            student,
            bill: lastMonthBill,
            payments: this.memory.payments,
            settings: this.memory.settings,
            month: lastMonthName,
            advanceCredits: this.memory.advanceCredits,
          }).remaining
        : 0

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

    // Existing payments for this student and month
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
    const nextMonth = nextMonthName(fromMonth)
    if (!nextMonth || nextMonth === fromMonth) return
    const student = (this.memory.students || []).find(
      (s) => String(s.id) === String(studentId) || String(s.regNo) === String(studentId)
    )
    if (!student) return
    const sid = String(student.id)
    const sreg = String(student.regNo || student.id)
    const fromBill = (this.memory.bills || []).find(
      (b) => (String(b.studentId) === sid || String(b.regNo || '') === sreg) && b.month === fromMonth
    )
    const nextBill = (this.memory.bills || []).find(
      (b) => (String(b.studentId) === sid || String(b.regNo || '') === sreg) && b.month === nextMonth
    )
    if (!fromBill || !nextBill) return
    const prevAcc = resolveStudentMonthAccount({
      student,
      bill: fromBill,
      payments: this.memory.payments || [],
      settings: this.memory.settings,
      month: fromMonth,
      advanceCredits: this.memory.advanceCredits || [],
    })
    const charges = Number(
      nextBill.charges ??
      Math.max(0, Number(nextBill.tuition || 0) - Number(nextBill.siblingDiscount ?? nextBill.discountAmount ?? 0)) +
        Number(nextBill.paperFund || 0) +
        Number(nextBill.examFee || 0) +
        Number(nextBill.other || 0)
    )
    const advCredit = Number(nextBill.advanceCreditApplied ?? nextBill.advanceCredit ?? 0)
    nextBill.arrears = prevAcc.remaining
    nextBill.totalPayable = Math.max(0, charges + prevAcc.remaining - advCredit)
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
      const lastMonthName = previousMonthName(month)
      const lastMonthBill = this.memory.bills.find((b) =>
        (String(b.studentId) === actualStudentId || String(b.studentId) === actualRegNo) && b.month === lastMonthName
      )
      const previousRemaining = lastMonthBill
        ? resolveStudentMonthAccount({
            student,
            bill: lastMonthBill,
            payments: this.memory.payments,
            settings: this.memory.settings,
            month: lastMonthName,
            advanceCredits: this.memory.advanceCredits,
          }).remaining
        : 0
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
        bill = calculateStudentBill(s, {
          month: targetMonth,
          feeRates: this.memory.settings?.feeRates || DEFAULT_FEE_RATES,
          settings: { ...DEFAULT_SETTINGS, ...this.memory.settings },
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
    const updated = await this.editPayment(
      paymentId,
      newAmount,
      newDate,
      user,
      role,
      reason || `Corrected overpayment from Rs. ${oldAmount} to Rs. ${newAmount}`
    )
    return updated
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
    const duplicateMode = String(data.duplicateMode || 'replace').toLowerCase()
    const workingData = data.removeDuplicates ? removeWorkbookDuplicates(data) : data
    const incomingStudents = workingData.students || []
    const duplicates = new Set()
    const seen = new Set()
    for (const student of incomingStudents) {
      const key = String(student.regNo || student.id || '').trim()
      if (seen.has(key)) duplicates.add(key)
      seen.add(key)
    }
    if (duplicates.size) throw new Error(`Duplicate Reg. No. values: ${[...duplicates].join(', ')}. Fix the Excel file or click Remove Duplicates before importing.`)

    const incomingBills = workingData.bills || []
    const incomingPayments = workingData.payments || []
    const incomingMarks = workingData.marks || []
    const famFormat = this.memory.settings?.familyIdFormat || 'F####'
    const mergedSettings = {
      ...this.memory.settings,
      ...(workingData.settings || {}),
      feeRates: { ...(this.memory.settings?.feeRates || {}), ...(workingData.settings?.feeRates || {}) },
      paperFundRates: { ...(this.memory.settings?.paperFundRates || {}), ...(workingData.settings?.paperFundRates || {}) },
      examFeeRates: { ...(this.memory.settings?.examFeeRates || {}), ...(workingData.settings?.examFeeRates || {}) },
      subjectsByClass: workingData.settings?.subjectsByClass || this.memory.settings?.subjectsByClass,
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
      this.recordHistory({ user: 'Owner', action: 'Imported Excel workbook', record: `${newStudents.length} new students (${incomingStudents.length - newStudents.length} duplicates skipped)`, oldValue: null, newValue: null })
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
      this.recordHistory({ user: 'Owner', action: 'Imported Excel workbook', record: `${safeIncomingStudents.length} students (updated duplicates & added new)`, oldValue: null, newValue: null })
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
    this.recordHistory({ user: 'Owner', action: 'Imported Excel workbook', record: `${this.memory.students.length} students`, oldValue: null, newValue: null })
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

  async loadOfficialNovDec2026Data(user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can sync the official school fee data.')
    const official = await this.fetchOfficialSeed({ allowFallback: true })
    if (!official) throw new Error('Could not load the official Nov–Dec 2026 fee dataset.')
    official.marks = []
    return this.restoreBackup(official, user, role)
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
    const { effectiveFromMonth, ...persistedSettings } = settings

    // Validate settings ranges
    if (persistedSettings.passPercentage !== undefined && persistedSettings.passPercentage !== '') {
      const p = Number(persistedSettings.passPercentage)
      if (isNaN(p) || p < 0 || p > 100) throw new Error('Overall pass percentage must be between 0 and 100.')
    }
    if (persistedSettings.subjectPassPercentage !== undefined && persistedSettings.subjectPassPercentage !== '') {
      const p = Number(persistedSettings.subjectPassPercentage)
      if (isNaN(p) || p < 0 || p > 100) throw new Error('Default subject pass percentage must be between 0 and 100.')
    }
    if (persistedSettings.siblingDiscountPercent !== undefined && persistedSettings.siblingDiscountPercent !== '') {
      const p = Number(persistedSettings.siblingDiscountPercent)
      if (isNaN(p) || p < 0 || p > 100) throw new Error('Sibling discount percentage must be between 0 and 100.')
    }
    if (persistedSettings.maxDiscountPercent !== undefined && persistedSettings.maxDiscountPercent !== '') {
      const p = Number(persistedSettings.maxDiscountPercent)
      if (isNaN(p) || p < 0 || p > 100) throw new Error('Maximum allowed discount percentage must be between 0 and 100.')
    }
    if (persistedSettings.dueDateDay !== undefined && persistedSettings.dueDateDay !== '') {
      const d = Number(persistedSettings.dueDateDay)
      if (isNaN(d) || !Number.isInteger(d) || d < 1 || d > 31) {
        throw new Error('Fee due date day must be an integer between 1 and 31.')
      }
    }
    if (persistedSettings.slipsPerPage !== undefined) {
      if (![2, 4, 6].includes(Number(persistedSettings.slipsPerPage))) {
        throw new Error('Fee slips per page must be 2, 4, or 6.')
      }
    }
    if (persistedSettings.resultCardsPerPage !== undefined) {
      if (![1, 2].includes(Number(persistedSettings.resultCardsPerPage))) {
        throw new Error('Result cards per page must be 1 or 2.')
      }
    }
    for (const rateKey of ['feeRates', 'paperFundRates', 'examFeeRates']) {
      if (persistedSettings[rateKey]) {
        for (const [cls, val] of Object.entries(persistedSettings[rateKey])) {
          const num = Number(val)
          if (isNaN(num) || num < 0 || num > 1000000) {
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

  async checkConnection() {
    if (!this.url) {
      return { connected: false, accessError: false, message: 'VITE_APPS_SCRIPT_URL is not configured.' }
    }
    try {
      const separator = this.url.includes('?') ? '&' : '?'
      const response = await fetch(`${this.url}${separator}action=ping`, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'follow',
      })
      const contentType = response.headers?.get?.('content-type') || ''
      if (response.url && /accounts\.google\.com/i.test(response.url)) {
        return {
          connected: false,
          accessError: true,
          message: 'Apps Script access is set to "Only myself". Open Deploy -> Manage deployments -> Edit -> set "Who has access" to "Anyone" -> Deploy.',
        }
      }
      if (!response.ok || (contentType && /text\/html/i.test(contentType))) {
        return {
          connected: false,
          accessError: true,
          message: 'Google Apps Script returned a login/HTML page instead of JSON. In Apps Script Deploy -> Manage deployments -> Edit, set "Who has access" to "Anyone".',
        }
      }
      const payload = await response.json()
      if (!payload?.ok) {
        return { connected: false, accessError: false, message: payload?.error || 'Apps Script ping failed.' }
      }
      const isLegacyScript = payload.hasOwner === undefined
      return {
        connected: true,
        accessError: false,
        version: payload.version || '',
        isLegacyScript,
        sheetsReady: payload.sheetsReady === undefined ? null : Boolean(payload.sheetsReady),
        hasOwner: payload.hasOwner === undefined ? null : Boolean(payload.hasOwner),
        hasAdmin: payload.hasAdmin === undefined ? null : Boolean(payload.hasAdmin),
      }
    } catch {
      return {
        connected: false,
        accessError: true,
        message: 'Could not reach School Google Sheet. Make sure Apps Script Deploy -> "Who has access" is set to "Anyone" (Execute as: Me) and internet is online.',
      }
    }
  }

  async request(action, data = {}, token = '') {
    if (!this.url) throw new Error('Set VITE_APPS_SCRIPT_URL to your deployed Google Apps Script URL before using Sheets mode.')
    let response
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, data, token }),
        credentials: 'omit',
        redirect: 'follow',
      })
    } catch {
      throw new Error('Cannot reach Google Apps Script. Check your internet connection and verify Deploy -> Manage deployments has "Who has access" set to "Anyone".')
    }
    if (response.url && /accounts\.google\.com/i.test(response.url)) {
      throw new Error('Google Apps Script is blocking access (redirected to Google Sign-In). Set Deploy -> Manage deployments -> "Who has access" to "Anyone".')
    }
    if (!response.ok) throw new Error(`Google Sheets request failed (${response.status}). Check your Apps Script deployment URL and ensure "Who has access" is "Anyone".`)
    let result
    try {
      result = await response.json()
    } catch {
      throw new Error('Google Apps Script returned an HTML page instead of JSON. In Deploy -> Manage deployments -> Edit, set "Who has access" to "Anyone" and redeploy.')
    }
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
    const key = this.getStorageKey()
    const stored = localStorage.getItem(key)
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        if (!isDummyOrStaleSeed(parsed)) {
          this.memory = migrateAndValidateState(parsed)
          return this.memory
        }
      } catch {
        // ignore invalid cached state
      }
    }
    this.memory = (await this.fetchOfficialSeed()) || initialState()
    return this.memory
  }

  async getState() {
    try {
      const result = await this.request('getAllData', {}, localStorage.getItem('ams-sheets-token') || '')
      this.memory = migrateAndValidateState({ ...initialState(), ...result })
      await this.persist()
    } catch (error) {
      if (navigator.onLine) throw error
      if (!this.memory) await this.initialize()
      if (!localStorage.getItem(this.getStorageKey()) && !this.memory?.initialized) {
        throw new Error('School records are not available offline on this device yet. Connect to the internet and sign in first.')
      }
    }
    return structuredClone(this.memory)
  }

  async save(collection, record, user = 'Admin') {
    if (collection === 'settings') {
      return this.updateSettings(record, user)
    }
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

  async readmitStudent(studentIdOrPayload, options = {}) {
    const payload = typeof studentIdOrPayload === 'object' && studentIdOrPayload !== null
      ? studentIdOrPayload
      : { studentId: studentIdOrPayload, ...options }
    if (!navigator.onLine) {
      const updated = await super.readmitStudent(studentIdOrPayload, options)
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
    const matchedStudent = this.memory?.students?.find((s) => String(s.id) === String(currentBill.studentId) || String(s.regNo) === String(currentBill.studentId))
    const request = {
      studentId: currentBill.studentId,
      month: currentBill.month,
      amount: difference,
      date: date || new Date().toISOString().slice(0, 10),
      familyId: currentBill.familyId || matchedStudent?.familyId || '',
    }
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
    const remoteResult = await this.request('saveSettings', { settings: persistedSettings, user }, localStorage.getItem('ams-sheets-token') || '')
    this.memory.settings = { ...this.memory.settings, ...(remoteResult && typeof remoteResult === 'object' ? remoteResult : {}), ...updated }
    await this.persist()
    return structuredClone(this.memory.settings)
  }

  async changePassword(data) {
    if (!navigator.onLine) throw new Error('Connect to the internet before changing a school password.')
    return this.request('changePassword', data, localStorage.getItem('ams-sheets-token') || '')
  }

  async importData(data) {
    const duplicateMode = String(data.duplicateMode || 'overwrite').toLowerCase()
    const cleanInput = data.removeDuplicates ? removeWorkbookDuplicates(data) : data
    const token = localStorage.getItem('ams-sheets-token') || ''

    const buildPayload = (dataset) => {
      const settings = dataset.settings || {}
      const hasSettings =
        (settings.feeRates && Object.keys(settings.feeRates).length)
        || (settings.paperFundRates && Object.keys(settings.paperFundRates).length)
        || (settings.examFeeRates && Object.keys(settings.examFeeRates).length)
        || Boolean(settings.subjectsByClass)
      return {
        students: dataset.students || [],
        bills: dataset.bills || [],
        payments: dataset.payments || [],
        marks: dataset.marks || [],
        duplicateMode,
        removeDuplicates: Boolean(data.removeDuplicates),
        ...(hasSettings
          ? {
              settings: {
                ...(settings.feeRates && Object.keys(settings.feeRates).length ? { feeRates: settings.feeRates } : {}),
                ...(settings.paperFundRates && Object.keys(settings.paperFundRates).length ? { paperFundRates: settings.paperFundRates } : {}),
                ...(settings.examFeeRates && Object.keys(settings.examFeeRates).length ? { examFeeRates: settings.examFeeRates } : {}),
                ...(settings.subjectsByClass ? { subjectsByClass: settings.subjectsByClass } : {}),
              },
            }
          : {}),
      }
    }

    if (!navigator.onLine) {
      await super.importData({ ...cleanInput, duplicateMode })
      this.enqueue('importData', { ...buildPayload(cleanInput), user: 'Owner' })
      return this.getState()
    }

    let initialData = cleanInput
    if (duplicateMode === 'skip' && (cleanInput.students || []).length > 0) {
      const knownStudents = this.memory?.students?.length
        ? this.memory.students
        : ((await this.getState()).students || [])
      initialData = removeExistingDuplicatesFromImport(cleanInput, knownStudents)
      if (!initialData.students.length && !initialData.bills?.length && !initialData.marks?.length) {
        return { imported: 0, updated: 0, skipped: (cleanInput.students || []).length }
      }
    }

    const syncMarksAndSubjectsIfNeeded = async (res, dataset) => {
      const incomingMarks = dataset.marks || []
      if (incomingMarks.length && !res?.marksImported) {
        const byTerm = new Map()
        for (const m of incomingMarks) {
          const t = m.term || 'First Term'
          if (!byTerm.has(t)) byTerm.set(t, [])
          byTerm.get(t).push(m)
        }
        for (const [term, termMarks] of byTerm.entries()) {
          await this.request('importResults', { marks: termMarks, term, user: 'Owner' }, token)
        }
      }
      if (dataset.settings?.subjectsByClass && !res?.settingsSynced) {
        try {
          await this.request('saveSettings', {
            settings: {
              ...(dataset.settings.paperFundRates ? { paperFundRates: dataset.settings.paperFundRates } : {}),
              ...(dataset.settings.examFeeRates ? { examFeeRates: dataset.settings.examFeeRates } : {}),
              subjectsByClass: dataset.settings.subjectsByClass,
            },
            user: 'Owner',
          }, token)
        } catch {
          // Ignore if non-owner or legacy Apps Script does not allow extra settings keys
        }
      }
    }

    const payload = buildPayload(initialData)
    try {
      const res = await this.request('importData', { ...payload, user: 'Owner' }, token)
      // If deployed Apps Script is a legacy version (marksImported === undefined) and we have multi-month bills/payments,
      // replay the full unified dataset via restoreBackup so fee history is preserved too.
      if (res && res.marksImported === undefined && ((initialData.bills || []).length > 1 || (initialData.payments || []).length > 0)) {
        try {
          const liveState = await this.getState()
          const liveStudents = liveState.students || []
          const liveIds = new Set(liveStudents.map((s) => String(s.regNo || s.id || '').trim()).filter(Boolean))
          const incStudents = initialData.students || []
          const mergedStudents = duplicateMode === 'replace'
            ? incStudents
            : [
                ...liveStudents.map((ex) => {
                  const k = String(ex.regNo || ex.id || '').trim()
                  const hit = incStudents.find((s) => String(s.regNo || s.id || '').trim() === k)
                  return hit ? { ...ex, ...hit, id: k, regNo: k } : ex
                }),
                ...incStudents.filter((s) => !liveIds.has(String(s.regNo || s.id || '').trim())),
              ]
          const billMap = new Map(duplicateMode === 'replace' ? [] : (liveState.bills || []).map((b) => [String(b.id), b]))
          for (const b of initialData.bills || []) billMap.set(String(b.id), b)
          const payMap = new Map(duplicateMode === 'replace' ? [] : (liveState.payments || []).map((p) => [String(p.id), p]))
          for (const p of initialData.payments || []) payMap.set(String(p.id), p)
          const markMap = new Map(duplicateMode === 'replace' && (initialData.marks || []).length ? [] : (liveState.marks || []).map((m) => [String(m.id), m]))
          for (const m of initialData.marks || []) markMap.set(String(m.id), m)
          const famProtected = protectFamilyAssignments(
            mergedStudents,
            duplicateMode === 'replace' ? [] : liveStudents,
            duplicateMode === 'replace' ? [] : (liveState.families || []),
            [...payMap.values()],
            liveState.settings?.familyIdFormat || 'F####',
          )
          await this.request('restoreBackup', {
            backup: {
              ...liveState,
              students: famProtected.students,
              families: famProtected.families,
              bills: [...billMap.values()],
              payments: famProtected.payments,
              marks: [...markMap.values()],
              settings: {
                ...(liveState.settings || {}),
                feeRates: { ...(liveState.settings?.feeRates || {}), ...(initialData.settings?.feeRates || {}) },
                paperFundRates: { ...(liveState.settings?.paperFundRates || {}), ...(initialData.settings?.paperFundRates || {}) },
                examFeeRates: { ...(liveState.settings?.examFeeRates || {}), ...(initialData.settings?.examFeeRates || {}) },
                subjectsByClass: initialData.settings?.subjectsByClass || liveState.settings?.subjectsByClass,
              },
            },
          }, token)
          return res
        } catch {
          // Fall through to legacy marks/settings sync if restoreBackup isn't available
        }
      }
      await syncMarksAndSubjectsIfNeeded(res, initialData)
      return res
    } catch (error) {
      const msg = String(error?.message || '')
      if (!/Missing or duplicate Reg\. No\.|already exists|Duplicate Reg\. No\.|No student rows found/i.test(msg)) {
        throw error
      }

      const liveState = await this.getState()
      const liveStudents = liveState.students || []
      const liveExistingIds = new Set(
        liveStudents.map((s) => String(s.regNo || s.id || '').trim()).filter(Boolean),
      )

      if (duplicateMode === 'skip') {
        const filtered = (cleanInput.students || []).length
          ? removeExistingDuplicatesFromImport(cleanInput, liveStudents)
          : cleanInput
        if (!filtered.students.length && !filtered.bills?.length && !filtered.marks?.length) {
          return { imported: 0, updated: 0, skipped: (cleanInput.students || []).length }
        }
        const retryRes = await this.request('importData', { ...buildPayload(filtered), user: 'Owner' }, token)
        await syncMarksAndSubjectsIfNeeded(retryRes, filtered)
        return {
          imported: retryRes?.imported ?? filtered.students.length,
          updated: 0,
          skipped: (cleanInput.students || []).length - filtered.students.length,
        }
      }

      const incomingStudents = cleanInput.students || []
      const incomingBills = cleanInput.bills || []
      const incomingPayments = cleanInput.payments || []
      const incomingMarks = cleanInput.marks || []

      let nextStudents = []
      let nextBills = []
      let nextPayments = []
      let nextMarks = []
      let updatedCount = 0
      let addedCount = 0

      if (duplicateMode === 'replace') {
        nextStudents = incomingStudents
        nextBills = incomingBills
        nextPayments = incomingPayments
        nextMarks = incomingMarks.length ? incomingMarks : (liveState.marks || [])
        addedCount = incomingStudents.length
      } else {
        const incomingById = new Map(
          incomingStudents.map((s) => [String(s.regNo || s.id || '').trim(), s]),
        )
        nextStudents = liveStudents.map((existing) => {
          const key = String(existing.regNo || existing.id || '').trim()
          if (incomingById.has(key)) {
            updatedCount += 1
            return { ...existing, ...incomingById.get(key), id: key, regNo: key }
          }
          return existing
        })
        for (const student of incomingStudents) {
          const key = String(student.regNo || student.id || '').trim()
          if (!liveExistingIds.has(key)) {
            addedCount += 1
            nextStudents.push(student)
          }
        }

        const incomingBillsById = new Map(incomingBills.map((b) => [String(b.id), b]))
        nextBills = (liveState.bills || []).map((b) => (incomingBillsById.has(String(b.id)) ? incomingBillsById.get(String(b.id)) : b))
        const existingBillIds = new Set((liveState.bills || []).map((b) => String(b.id)))
        for (const bill of incomingBills) {
          if (!existingBillIds.has(String(bill.id))) nextBills.push(bill)
        }

        const incomingPayById = new Map(incomingPayments.map((p) => [String(p.id), p]))
        nextPayments = (liveState.payments || []).map((p) => (incomingPayById.has(String(p.id)) ? incomingPayById.get(String(p.id)) : p))
        const existingPayIds = new Set((liveState.payments || []).map((p) => String(p.id)))
        for (const pay of incomingPayments) {
          if (!existingPayIds.has(String(pay.id))) nextPayments.push(pay)
        }

        const incomingMarksById = new Map(incomingMarks.map((m) => [String(m.id), m]))
        nextMarks = (liveState.marks || []).map((m) => (incomingMarksById.has(String(m.id)) ? incomingMarksById.get(String(m.id)) : m))
        const existingMarkIds = new Set((liveState.marks || []).map((m) => String(m.id)))
        for (const mark of incomingMarks) {
          if (!existingMarkIds.has(String(mark.id))) nextMarks.push(mark)
        }
      }

      const familyMap = new Map()
      const familyFatherNorm = new Map()
      const familyIdByFather = new Map()
      let maxFamilyNum = 0
      const trackFamMax = (fid) => {
        maxFamilyNum = Math.max(maxFamilyNum, Number(String(fid || '').replace(/\D/g, '')) || 0)
      }

      if (duplicateMode !== 'replace') {
        for (const fam of liveState.families || []) {
          const fid = String(fam.Family_ID || fam.familyId || fam.id || '').trim()
          const fName = String(fam.Father_Name || fam.fatherName || '').trim()
          if (fid) {
            trackFamMax(fid)
            familyMap.set(fid, {
              id: fid,
              familyId: fid,
              fatherName: fName,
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
        }
        for (const s of liveStudents) {
          const fid = String(s.familyId || '').trim()
          const fName = String(s.fatherName || '').trim()
          if (!fid) continue
          trackFamMax(fid)
          if (!familyMap.has(fid)) {
            familyMap.set(fid, { id: fid, familyId: fid, fatherName: fName || '—', contactNo: '', address: '', createdOn: new Date().toISOString() })
          }
          if (isRealFatherName(fName)) {
            const norm = normFatherName(fName)
            if (!familyFatherNorm.has(fid)) familyFatherNorm.set(fid, norm)
            if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
          }
        }
      }

      for (const s of nextStudents) trackFamMax(s.familyId)

      const famFormat = liveState.settings?.familyIdFormat || 'F####'
      const reassignedStudentFam = new Map()
      const protectedStudents = nextStudents.map((student) => {
        let fid = String(student.familyId || '').trim()
        const father = String(student.fatherName || '').trim()
        const norm = normFatherName(father)

        if (!fid) {
          if (isRealFatherName(father) && familyIdByFather.has(norm)) {
            fid = familyIdByFather.get(norm)
          } else {
            maxFamilyNum += 1
            fid = formatFamilyId(famFormat, maxFamilyNum)
            if (isRealFatherName(father)) familyIdByFather.set(norm, fid)
          }
        }

        const existingFam = familyMap.get(fid)
        if (existingFam) {
          const existingNorm = familyFatherNorm.get(fid)
          // Protect existing families: NEVER overwrite a family's Father_Name with a DIFFERENT father's name
          if (existingNorm && isRealFatherName(father) && existingNorm !== norm) {
            let safeFid = familyIdByFather.get(norm)
            if (!safeFid) {
              maxFamilyNum += 1
              safeFid = formatFamilyId(famFormat, maxFamilyNum)
              familyIdByFather.set(norm, safeFid)
              familyFatherNorm.set(safeFid, norm)
              familyMap.set(safeFid, {
                id: safeFid,
                familyId: safeFid,
                fatherName: father,
                contactNo: '',
                address: '',
                createdOn: new Date().toISOString(),
              })
            }
            fid = safeFid
            reassignedStudentFam.set(String(student.regNo || student.id || '').trim(), safeFid)
          } else if (!existingNorm && isRealFatherName(father)) {
            existingFam.fatherName = father
            familyFatherNorm.set(fid, norm)
            if (!familyIdByFather.has(norm)) familyIdByFather.set(norm, fid)
          }
        } else {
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
        }
        return fid === student.familyId ? student : { ...student, familyId: fid }
      })

      const protectedPayments = nextPayments.map((p) => {
        const sid = String(p.studentId || p.regNo || '').trim()
        return reassignedStudentFam.has(sid) ? { ...p, familyId: reassignedStudentFam.get(sid) } : p
      })

      const backup = {
        ...liveState,
        students: protectedStudents,
        families: [...familyMap.values()],
        bills: nextBills,
        payments: protectedPayments,
        marks: nextMarks,
        settings: {
          ...(liveState.settings || {}),
          feeRates: { ...(liveState.settings?.feeRates || {}), ...(cleanInput.settings?.feeRates || {}) },
          paperFundRates: { ...(liveState.settings?.paperFundRates || {}), ...(cleanInput.settings?.paperFundRates || {}) },
          examFeeRates: { ...(liveState.settings?.examFeeRates || {}), ...(cleanInput.settings?.examFeeRates || {}) },
          subjectsByClass: cleanInput.settings?.subjectsByClass || liveState.settings?.subjectsByClass,
        },
      }

      try {
        await this.request('restoreBackup', { backup }, token)
        return { imported: addedCount, updated: updatedCount, skipped: 0 }
      } catch (restoreError) {
        if (duplicateMode === 'overwrite') {
          const toUpdate = incomingStudents.filter((s) => liveExistingIds.has(String(s.regNo || s.id || '').trim()))
          for (const student of toUpdate) {
            await this.request('saveStudent', { student, mode: 'update' }, token)
          }
          const newOnly = removeExistingDuplicatesFromImport(cleanInput, liveStudents)
          if (newOnly.students.length) {
            await this.request('importData', { ...buildPayload(newOnly), user: 'Owner' }, token)
          }
          if (incomingMarks.length) {
            const byTerm = new Map()
            for (const m of incomingMarks) {
              const t = m.term || 'First Term'
              if (!byTerm.has(t)) byTerm.set(t, [])
              byTerm.get(t).push(m)
            }
            for (const [term, termMarks] of byTerm.entries()) {
              await this.request('importResults', { marks: termMarks, term, user: 'Owner' }, token)
            }
          }
          return { imported: newOnly.students.length, updated: toUpdate.length, skipped: 0 }
        }
        throw restoreError
      }
    }
  }

  async importResults({ marks, term }) {
    if (!navigator.onLine) {
      await super.importResults({ marks, term })
      this.enqueue('importResults', { marks, term, user: 'Owner' })
      return this.getState()
    }
    return this.request('importResults', { marks, term, user: 'Owner' }, localStorage.getItem('ams-sheets-token') || '')
  }

  async clearResultsTerm({ term }) {
    if (!navigator.onLine) {
      await super.clearResultsTerm({ term })
      this.enqueue('clearResultsTerm', { term, user: 'Owner' })
      return this.getState()
    }
    return this.request('clearResultsTerm', { term, user: 'Owner' }, localStorage.getItem('ams-sheets-token') || '')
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
    if (!navigator.onLine) {
      const res = await super.recordStudentPayment(payload, user)
      this.enqueue('recordPayment', payload)
      return res
    }
    return this.request('recordPayment', payload, localStorage.getItem('ams-sheets-token') || '')
  }

  async receiveFamilyPayment({ familyId, amount, date, month, user = 'Admin', idempotencyKey = '' }) {
    const payload = { familyId, amount: Number(amount), date: date || new Date().toISOString().slice(0, 10), month, user, idempotencyKey }
    if (!navigator.onLine) {
      const res = await super.receiveFamilyPayment(payload)
      this.enqueue('receiveFamilyPayment', payload)
      return res
    }
    return this.request('receiveFamilyPayment', payload, localStorage.getItem('ams-sheets-token') || '')
  }

  async deletePayment(paymentId, user = 'Admin', role = 'Admin', reason = '') {
    if (role !== 'Owner') throw new Error('Only the Owner can delete a recorded payment.')
    if (!navigator.onLine) {
      const res = await super.deletePayment(paymentId, user, role, reason)
      this.enqueue('deletePayment', { paymentId, reason })
      return res
    }
    return this.request('deletePayment', { paymentId, reason }, localStorage.getItem('ams-sheets-token') || '')
  }

  async editPayment(paymentId, newAmount, newDate, user = 'Admin', role = 'Admin', reason = '') {
    if (role !== 'Owner') throw new Error('Only the Owner can edit a recorded payment.')
    if (!navigator.onLine) {
      const res = await super.editPayment(paymentId, newAmount, newDate, user, role, reason)
      this.enqueue('editPayment', { paymentId, newAmount: Number(newAmount), newDate, reason })
      return res
    }
    return this.request('editPayment', { paymentId, newAmount: Number(newAmount), newDate, reason }, localStorage.getItem('ams-sheets-token') || '')
  }

  async recalculateBills({ month }, user = 'Admin') {
    if (!navigator.onLine) {
      const res = await super.recalculateBills({ month }, user)
      this.enqueue('recalculateBills', { month })
      return res
    }
    const res = await this.request('recalculateBills', { month }, localStorage.getItem('ams-sheets-token') || '')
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
    if (!navigator.onLine) {
      this.enqueue('carryOverpaymentForward', payload)
      return credit
    }
    await this.request('carryOverpaymentForward', payload, localStorage.getItem('ams-sheets-token') || '')
    return credit
  }

  async listUsers() {
    if (!navigator.onLine) return super.listUsers()
    return this.request('listUsers', {}, localStorage.getItem('ams-sheets-token') || '')
  }

  async saveUser(userData, actorRole = 'Owner') {
    if (actorRole !== 'Owner') throw new Error('Only the Owner can manage user accounts.')
    if (!navigator.onLine) throw new Error('Connect to the internet before updating user accounts.')
    return this.request('saveUser', userData, localStorage.getItem('ams-sheets-token') || '')
  }

  async deactivateUser(userId, actorRole = 'Owner') {
    if (actorRole !== 'Owner') throw new Error('Only the Owner can deactivate user accounts.')
    if (!navigator.onLine) throw new Error('Connect to the internet before deactivating user accounts.')
    return this.request('deactivateUser', { userId }, localStorage.getItem('ams-sheets-token') || '')
  }

  async removeUser(userId, actorRole = 'Owner') {
    if (actorRole !== 'Owner') throw new Error('Only the Owner can remove user accounts.')
    if (!navigator.onLine) throw new Error('Connect to the internet before removing user accounts.')
    return this.request('removeUser', { userId }, localStorage.getItem('ams-sheets-token') || '')
  }

  async promoteClass({ fromClass, targetClass, heldIds = [], user = 'Admin', overrideDestination = false }) {
    const payload = { fromClass, toClass: targetClass, holdStudentIds: heldIds, overrideDestination }
    if (!navigator.onLine) {
      const res = await super.promoteClass({ fromClass, targetClass, heldIds, user, overrideDestination })
      this.enqueue('promoteClass', payload)
      return res
    }
    return this.request('promoteClass', payload, localStorage.getItem('ams-sheets-token') || '')
  }

  async backupNow() {
    if (!navigator.onLine) throw new Error('Connect to the internet to save a Google Drive backup.')
    return this.request('backupNow', {}, localStorage.getItem('ams-sheets-token') || '')
  }

  async clearAllMarks(user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can clear all exam marks.')
    if (!navigator.onLine) {
      const res = await super.clearAllMarks(user, role)
      this.enqueue('clearResultsTerm', { term: '__ALL__', user })
      return res
    }
    const token = localStorage.getItem('ams-sheets-token') || ''
    const existingTerms = Array.from(new Set((this.memory?.marks || []).map((m) => String(m.term || '')).filter(Boolean)))
    await this.request('clearResultsTerm', { term: '__ALL__', user }, token)
    const afterAll = await this.getState()
    if ((afterAll.marks || []).length > 0 && existingTerms.length > 0) {
      for (const t of existingTerms) {
        await this.request('clearResultsTerm', { term: t, user }, token)
      }
      return this.getState()
    }
    return afterAll
  }

  async loadOfficialNovDec2026Data(user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can sync the official school fee data.')
    const official = await this.fetchOfficialSeed({ allowFallback: true })
    if (!official) throw new Error('Could not load the official Nov–Dec 2026 fee dataset.')
    official.marks = []
    official._officialSeedVersion = OFFICIAL_SEED_VERSION
    try {
      const liveState = await this.getState()
      const liveSettings = liveState?.settings || {}
      const preservedKeys = ['schoolName', 'schoolHeaderText', 'schoolAddress', 'schoolPhone', 'logo', 'sessionTimeoutMinutes', 'rememberMe']
      for (const k of preservedKeys) {
        if (liveSettings[k] !== undefined && liveSettings[k] !== '' && liveSettings[k] !== DEFAULT_SETTINGS[k]) {
          official.settings[k] = liveSettings[k]
        }
      }
    } catch {
      // Proceed with official settings if remote state read failed
    }
    official.settings.officialSeedVersion = OFFICIAL_SEED_VERSION
    await this.restoreBackup(official, user, role)
    this.memory = migrateAndValidateState(official)
    await this.persist()
    return this.getState().catch(() => structuredClone(this.memory))
  }

  async resetToDemoData(user = 'Owner', role = 'Owner') {
    if (role !== 'Owner') throw new Error('Only the Owner can reset the school database.')
    await super.resetToDemoData(user)
    if (!navigator.onLine) {
      this.enqueue('restoreBackup', { backup: this.memory, user })
      return structuredClone(this.memory)
    }
    await this.request('restoreBackup', { backup: this.memory }, localStorage.getItem('ams-sheets-token') || '')
    return this.getState().catch(() => structuredClone(this.memory))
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
    const token = localStorage.getItem('ams-sheets-token') || ''
    if (!navigator.onLine || !token) return
    const queue = JSON.parse(localStorage.getItem('ams-pending-writes') || '[]')
    if (!queue.length) return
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

export function parseResultWorkbook(buffer, options = {}) {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const hooks = createWorkbook2026Hooks(options.hooks)
  const output = { marks: [], studentSummaries: [], errors: [], meta: {} }
  const sheetNames = workbook.SheetNames || []
  const chosenSheetName = options.sheetName && workbook.Sheets[options.sheetName]
    ? options.sheetName
    : (sheetNames.find((n) => /result|gazz?ett?e?|gu?azz?ett?e?|marks|exam/i.test(n)) || sheetNames[0] || '')
  const chosenSheet = chosenSheetName && workbook.Sheets[chosenSheetName]
  if (!chosenSheet) {
    output.errors.push({ row: 1, message: 'No result worksheet found in this file.' })
    return output
  }

  const { headerRowIndex, headers, rows } = sheetToHeaderRows(chosenSheet)
  const term = options.term || 'First Term'

  const marks = []
  const studentSummaries = []
  const subjectsMap = [
    ['English', ['english', 'eng']],
    ['Mathematics', ['math', 'mathematics', 'maths']],
    ['Urdu', ['urdu']],
    ['Islamic Studies', ['islamic', 'islamiyat', 'islam', 'deyat']],
    ['Science', ['science', 'sci']],
    ['Social Studies', ['social', 'pakstudy', 'pakstudies', 'history', 'geography', 'sst']],
  ]

  for (let idx = 0; idx < rows.length; idx++) {
    const row = rows[idx]
    const rowEntries = Object.entries(row)
      .filter(([k]) => !ACTIVE_2026_CONFIG.separatorHeaderRegex.test(String(k || '').trim()))
      .map(([k, v]) => [k.toLowerCase().replace(/[^a-z0-9]/g, ''), v, k])

    const regPriority = [
      (k) => /^(?:regno|registrationno|registrationnumber|studentid|admno|admissionno|grno)$/.test(k),
      (k) => /(?:regno|registration|admno|studentid)/.test(k),
      (k) => /^(?:id|reg|adm)$/.test(k),
      (k) => /^(?:rollno|rollnumber|roll)$/.test(k),
      (k) => /^(?:serial|sno|srno)$/.test(k),
    ]
    let regNo = ''
    for (const matcher of regPriority) {
      const hit = rowEntries.find(([cleanK, v]) => matcher(cleanK) && String(v ?? '').trim() !== '')
      if (hit) {
        regNo = String(hit[1]).trim()
        break
      }
    }
    if (!regNo) {
      regNo = String(Object.values(row)[0] ?? '').trim()
    }
    const name = String(rowEntries.find(([cleanK]) => /(?:studentname|name|pupilname)$/.test(cleanK) && !/father|guardian/.test(cleanK))?.[1] || '').trim()
    const fatherName = String(rowEntries.find(([cleanK]) => /father|guardian/.test(cleanK))?.[1] || '').trim()
    const rowClassName = String(rowEntries.find(([cleanK]) => /^(?:class|classname|grade|std)$/.test(cleanK))?.[1] || '').trim()
    if (!regNo && !name) continue
    if (/^(?:total|grand\s*total|summary|average)$/i.test(name || regNo)) continue

    const processedSubjects = new Set()

    for (const [subjName, aliases] of subjectsMap) {
      const matchingEntries = rowEntries.filter(([cleanK]) =>
        aliases.some((alias) => cleanK.includes(alias))
      )
      if (matchingEntries.length > 0) {
        let written = 0
        let oral = 0
        let subjectTotal = null
        let subjectPercent = null
        let maxWritten = 100
        let maxOral = 50
        let absent = false
        let hasValue = false

        for (const [cleanK, v, rawK] of matchingEntries) {
          const rawStr = String(v ?? '').trim()
          if (!rawStr) continue
          if (/^(?:abs|absent|a)$/i.test(rawStr)) {
            absent = true
            hasValue = true
            continue
          }
          const num = numeric(rawStr)
          if (!Number.isFinite(num) || (num === 0 && !/^0+(?:\.0+)?%?$/.test(rawStr))) continue
          if (/%|\bpercent/i.test(rawK) || /percent|pct|age/.test(cleanK)) {
            subjectPercent = num
          } else if (/total|obt/i.test(cleanK) && !/max|outof/.test(cleanK)) {
            subjectTotal = num
            hasValue = true
          } else if (/writ|theory|paper|marks/.test(cleanK) && !/oral|practical|viva|total|max|outof|percent/i.test(cleanK)) {
            written = num
            hasValue = true
          } else if (/oral|practical|viva/.test(cleanK)) {
            oral = num
            hasValue = true
          } else if (!/grade|status|max|outof/i.test(cleanK) && (!hasValue || written === 0)) {
            written = num
            hasValue = true
          }
        }

        if (hasValue && written === 0 && oral === 0 && subjectTotal !== null && subjectTotal > 0) {
          written = subjectTotal
        }

        if (hasValue && (written > 0 || oral > 0 || subjectTotal > 0 || absent)) {
          marks.push({
            id: `${regNo}-${term}-${subjName}`,
            studentId: regNo,
            ...(name ? { studentName: name } : {}),
            ...(fatherName ? { fatherName } : {}),
            ...(rowClassName ? { className: rowClassName } : {}),
            term,
            subject: subjName,
            written: absent ? 0 : written,
            oral: absent ? 0 : oral,
            maxWritten,
            maxOral,
            ...(subjectTotal !== null ? { total: subjectTotal } : {}),
            ...(subjectPercent !== null ? { subjectPercent } : {}),
            ...(absent ? { absent: true } : {}),
          })
          processedSubjects.add(subjName.toLowerCase())
        }
      }
    }

    // Support dynamically added subject columns (e.g. Computer, Drawing, Arabic, Nazra) + subject total/% columns
    const ignoreRegex = /^(reg|roll|id|adm|admn|serial|sno|srno|name|student|father|guardian|class|nextclass|promoted|total|grandtotal|obtained|max|outof|percent|percentage|overall|grade|pos|position|rank|status|remark|remarks|passed|result)/i
    const rawKeys = Object.keys(row)
    for (const rawKey of rawKeys) {
      if (ACTIVE_2026_CONFIG.separatorHeaderRegex.test(String(rawKey || '').trim())) continue
      const cleanK = rawKey.toLowerCase().replace(/[^a-z0-9]/g, '')
      if (!cleanK || ignoreRegex.test(cleanK)) continue
      if (subjectsMap.some(([_, aliases]) => aliases.some((a) => cleanK.includes(a)))) continue

      const oralMatch = /oral|practical|viva/i.test(rawKey)
      const totalMatch = /\btotal\b|\bobt(?:ained)?\b/i.test(rawKey) && !/max|out\s*of/i.test(rawKey)
      const percentMatch = /%|\bpercent(?:age)?\b/i.test(rawKey)
      const subjectName = rawKey.replace(/\s*(?:-|\()?\s*(written|oral|theory|practical|viva|total|percent|percentage|%|max|\d+).*$/i, '').trim()
      if (!subjectName || ACTIVE_2026_CONFIG.separatorHeaderRegex.test(subjectName)) continue

      const rawCell = String(row[rawKey] ?? '').trim()
      if (!rawCell) continue
      const isAbsent = /^(?:abs|absent|a)$/i.test(rawCell)
      const numVal = isAbsent ? 0 : numeric(rawCell)
      if (!isAbsent && (!Number.isFinite(numVal) || (numVal === 0 && !/^0+(?:\.0+)?%?$/.test(rawCell)))) continue

      const existingMark = marks.find((m) => m.studentId === regNo && m.subject.toLowerCase() === subjectName.toLowerCase())
      if (existingMark) {
        if (percentMatch) existingMark.subjectPercent = numVal
        else if (totalMatch) {
          existingMark.total = numVal
          if (existingMark.written === 0 && existingMark.oral === 0 && numVal > 0) existingMark.written = numVal
        } else if (oralMatch) existingMark.oral = numVal
        else existingMark.written = numVal
      } else if (!processedSubjects.has(subjectName.toLowerCase()) && (numVal > 0 || isAbsent)) {
        marks.push({
          id: `${regNo}-${term}-${subjectName}`,
          studentId: regNo,
          ...(name ? { studentName: name } : {}),
          ...(fatherName ? { fatherName } : {}),
          ...(rowClassName ? { className: rowClassName } : {}),
          term,
          subject: subjectName,
          written: oralMatch || percentMatch || isAbsent ? 0 : numVal,
          oral: oralMatch && !isAbsent ? numVal : 0,
          maxWritten: 100,
          maxOral: oralMatch ? 50 : 0,
          ...(totalMatch ? { total: numVal } : {}),
          ...(percentMatch ? { subjectPercent: numVal } : {}),
          ...(isAbsent ? { absent: true } : {}),
        })
        processedSubjects.add(subjectName.toLowerCase())
      }
    }

    // Extract Gazette overall summary row (Total out of 800, %, Grade, Position, Remarks, Promoted Class)
    const isSubjectEntry = (cleanK) => subjectsMap.some(([_, aliases]) => aliases.some((a) => cleanK.includes(a)))
    const summaryEntry = (pattern) => rowEntries.find(([cleanK, v]) => !isSubjectEntry(cleanK) && pattern.test(cleanK) && String(v ?? '').trim() !== '')
    const totalHit = summaryEntry(/^(?:total|totalmarks|obtained|obtainedmarks|totalobtained|grandtotal|marks800)$/)
    const maxHit = summaryEntry(/^(?:maxmarks|totaloutof|outof|fullmarks|maxtotal)$/)
    const pctHit = summaryEntry(/^(?:percentage|percent|overallpercent|totalpercent|pct|age)$/) || rowEntries.find(([cleanK, v, rawK]) => !isSubjectEntry(cleanK) && /%|percent/i.test(rawK) && !/english|math|urdu|islamic|science|social|computer|arabic|drawing/i.test(rawK) && String(v ?? '').trim() !== '')
    const gradeHit = summaryEntry(/^(?:grade|grd|overallgrade)$/)
    const posHit = summaryEntry(/^(?:position|classposition|pos|rank|classrank)$/)
    const remarksHit = summaryEntry(/^(?:remarks|remark|result|passfail|finalremarks)$/)
    const promotedHit = summaryEntry(/^(?:promotedclass|promotedto|promoted|nextclass|nextcls)$/)

    if (totalHit || pctHit || gradeHit || posHit || remarksHit || promotedHit) {
      const summaryObj = hooks.afterParseGazetteSummary({
        studentId: regNo,
        ...(name ? { studentName: name } : {}),
        ...(fatherName ? { fatherName } : {}),
        ...(rowClassName ? { className: rowClassName } : {}),
        term,
        ...(totalHit ? { totalObtained: numeric(totalHit[1]) } : {}),
        maxTotal: maxHit ? numeric(maxHit[1]) : ACTIVE_2026_CONFIG.gazetteMaxTotalMarks,
        ...(pctHit ? { percentage: numeric(pctHit[1]) } : {}),
        ...(gradeHit ? { grade: String(gradeHit[1]).trim() } : {}),
        ...(posHit ? { classPosition: String(posHit[1]).trim() } : {}),
        ...(remarksHit ? { remarks: String(remarksHit[1]).trim() } : {}),
        ...(promotedHit ? { promotedClass: String(promotedHit[1]).trim() } : {}),
      })
      studentSummaries.push(summaryObj)
    }
  }

  output.marks = marks
  output.studentSummaries = studentSummaries
  output.meta = {
    sheetName: chosenSheetName,
    headerRowIndex,
    headers,
    sheetNames,
  }
  return output
}

export const dataAdapter = environment.VITE_DATA_MODE === 'sheets'
  ? new SheetsAdapter(environment.VITE_APPS_SCRIPT_URL)
  : new LocalAdapter()
