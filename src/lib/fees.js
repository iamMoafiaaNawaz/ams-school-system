export * from './feeEngine.js'
import {
  DEFAULT_FEE_RATES as ENGINE_FEE_RATES,
  DEFAULT_CLASS_ORDER as ENGINE_CLASS_ORDER,
  DEFAULT_SETTINGS as ENGINE_SETTINGS,
  isNoFeeStudent,
  canPrintVoucher,
  getStudentTuition,
  sortSiblingsByAdmission,
  calculateDiscounts,
  calculateAncillaryCharges,
  calculateStudentMonthlyBill,
  deriveStudentAccount,
  resolveStudentMonthAccount,
  distributeFamilyPayment,
  auditBills,
  naturalCompare,
  lookupClassRate,
} from './feeEngine.js'

export const DEFAULT_FEE_RATES = ENGINE_FEE_RATES
export const DEFAULT_CLASS_ORDER = ENGINE_CLASS_ORDER

export function mergeClassOrder(configuredOrder = DEFAULT_CLASS_ORDER, usedClasses = []) {
  const order = [...configuredOrder]
  const additional = [...new Set(usedClasses.filter((name) => name && !order.includes(name)))]
  const insertAt = order.indexOf('One')
  order.splice(insertAt < 0 ? order.length : insertAt, 0, ...additional)
  return order
}

export const DEFAULT_SUBJECTS = [
  { subject: 'English', maxWritten: 100, maxOral: 50 },
  { subject: 'Mathematics', maxWritten: 100, maxOral: 50 },
  { subject: 'Urdu', maxWritten: 100, maxOral: 50 },
  { subject: 'Islamic Studies', maxWritten: 100, maxOral: 50 },
  { subject: 'Science', maxWritten: 100, maxOral: 50 },
  { subject: 'Social Studies', maxWritten: 100, maxOral: 50 },
]

export function createDefaultSubjectsByClass() {
  return Object.fromEntries(Object.keys(DEFAULT_FEE_RATES).map((className) => [
    className,
    DEFAULT_SUBJECTS.map((subject, index) => ({ ...subject, order: index + 1 })),
  ]))
}

export function nextRegistrationNumber(students = [], year = new Date().getFullYear(), formatOrSettings = 'year2-serial3') {
  let prefix = ''
  let yearDigits = 2
  let serialLen = 3

  if (typeof formatOrSettings === 'object' && formatOrSettings !== null) {
    prefix = formatOrSettings.regNoFormat === 'year2-serial3'
      ? ''
      : String(formatOrSettings.numberingPrefix ?? (formatOrSettings.regNoFormat?.startsWith('prefix-') ? 'A' : '')).trim()
    yearDigits = formatOrSettings.numberingYearFormat === 'year4' ? 4 : 2
    serialLen = Number(formatOrSettings.numberingSerialLength ?? 3)
  } else if (typeof formatOrSettings === 'string') {
    if (formatOrSettings === 'prefix-year2-serial3' || formatOrSettings === 'alphanumeric') {
      prefix = 'A'
      yearDigits = 2
      serialLen = 3
    } else if (formatOrSettings === 'year2-serial3') {
      const hasPrefixA = students.some((s) => /^[A-Za-z]/.test(String(s.regNo || '')))
      prefix = hasPrefixA ? 'A' : ''
      yearDigits = 2
      serialLen = 3
    }
  }

  const yrStr = yearDigits === 4 ? String(year) : String(year).slice(-2)
  const escapedPrefix = prefix ? prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '[A-Za-z]?'
  const pattern = new RegExp(`^${escapedPrefix}${yrStr}(\\d+)$`, 'i')

  let maxSerial = 0
  for (const s of students) {
    const reg = String(s.regNo || s.reg_no || s.id || '').trim()
    const match = reg.match(pattern)
    if (match) {
      const num = parseInt(match[1], 10)
      if (num > maxSerial) maxSerial = num
    } else {
      // Legacy fallback
      const legacyMatch = reg.match(new RegExp(`^[A-Za-z]?${yrStr}(\\d{3,})$`, 'i'))
      if (legacyMatch) {
        const num = parseInt(legacyMatch[1], 10)
        if (num > maxSerial) maxSerial = num
      }
    }
  }

  const next = maxSerial + 1
  return `${prefix}${yrStr}${String(next).padStart(serialLen, '0')}`
}

export function nextAcademicYear(yearLabel) {
  const match = String(yearLabel || '').match(/^(\d{4})\s*[-\u2013\u2014]\s*(\d{2,4})$/)
  if (match) {
    const start = parseInt(match[1], 10) + 1
    const end = parseInt(match[2], 10) + 1
    return `${start}-${String(end).slice(-2)}`
  }
  const single = parseInt(yearLabel, 10)
  if (!Number.isNaN(single)) return `${single + 1}`
  const now = new Date().getFullYear()
  return `${now + 1}-${String(now + 2).slice(-2)}`
}

export const DEFAULT_SETTINGS = {
  ...ENGINE_SETTINGS,
  classOrder: DEFAULT_CLASS_ORDER,
  classAcademicYears: Object.fromEntries(
    DEFAULT_CLASS_ORDER.map((name) => [name, `${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`])
  ),
  classPromotions: {},
  subjectsByClass: createDefaultSubjectsByClass(),
  termNames: ['1st', '2nd', 'Final'],
  absentRule: 'zero',
  receiptCounter: 1,
  regNoFormat: 'prefix-year2-serial3',
  rollNoRule: 'next-in-class',
  familyIdFormat: 'F####',
  slipsPerPage: 3,
  resultCardsPerPage: 'auto',
  printLayoutVersion: 2,
  dueDateDay: 18,
  sessionTimeoutMinutes: 60,
  rememberMe: false,
  showUrduSlipNote: true,
  schoolName: 'AMS Model School',
  schoolAddress: '',
  schoolPhone: '',
  schoolEmail: 'mazharqayyumsial@gmail.com',
  principalName: 'Mrs. Mazhar Qayyum Sial',
  adminName: 'M. Rizwan Khalid Sial',
  schoolTagline: "TODAY'S READERS, TOMORROW'S LEADERS",
  sessionLabel: `${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`,
  sessionStartMonth: 'April',
  logo: '',
  schoolHeaderText: 'AMS MODEL SCHOOL',
  grades: [
    { grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 },
    { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 },
    { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 },
  ],
  feeRates: DEFAULT_FEE_RATES,
  urduSlipNote: 'اگر مقررہ تاریخ تک فیس جمع نہیں کروائی گئی تو جرمانہ عائد کیا جائے گا۔',
  passPercentage: 33,
  overallPassPercentage: 33,
  defaultSubjectPassPercent: 33,
  failedStudentsGetPosition: false,
  numberingPrefix: 'A',
  numberingYearFormat: 'year2',
  numberingSerialLength: 3,
}

const money = (value) => Math.max(0, Number(value) || 0)
const signedAmount = (value) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function feeScheduleForMonth(settings = DEFAULT_SETTINGS, month, fallback = DEFAULT_FEE_RATES) {
  const history = [...(settings?.feeRateHistory || [])]
    .filter((entry) => entry.effectiveFrom && entry.feeRates)
    .sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)))
  const monthDate = normalizeMonth(month)
  const matching = history.filter((entry) => normalizeMonth(entry.effectiveFrom) <= monthDate).at(-1)
  return {
    ...(matching || {}),
    feeRates: {
      ...(fallback || {}),
      ...(settings?.feeRates || {}),
      ...(matching?.feeRates || {}),
    },
    paperFundRates: {
      ...(settings?.paperFundRates || {}),
      ...(matching?.paperFundRates || {}),
    },
    examFeeRates: {
      ...(settings?.examFeeRates || {}),
      ...(matching?.examFeeRates || {}),
    },
  }
}

export function feeRatesForMonth(settings = DEFAULT_SETTINGS, month, fallback = DEFAULT_FEE_RATES) {
  return feeScheduleForMonth(settings, month, fallback).feeRates
}

function normalizeMonth(value) {
  const text = String(value || '')
  const yearMonth = text.match(/^(\d{4})-(\d{1,2})$/)
  if (yearMonth) return `${yearMonth[1]}-${yearMonth[2].padStart(2, '0')}`
  const parsed = new Date(`${text} 1`)
  return Number.isNaN(parsed.getTime()) ? text : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`
}

export function getPaymentsForStudentMonth(payments, studentIdOrRegNo, month) {
  if (!Array.isArray(payments) || !month) return []
  const idStr = String(studentIdOrRegNo || '')
  return payments.filter((p) => {
    const matchId = String(p.studentId || '') === idStr || String(p.regNo || '') === idStr
    return matchId && p.month === month
  })
}

export function calculateReceivedFromPayments(payments, studentIdOrRegNo, month) {
  const matching = getPaymentsForStudentMonth(payments, studentIdOrRegNo, month)
  return matching.reduce((sum, p) => sum + Number(p.amount || 0), 0)
}

export function computeBillPaymentFields(totalPayable, receivedAmount, noFee = false, arrears = 0) {
  const total = signedAmount(totalPayable)
  const received = money(receivedAmount)
  const remaining = noFee ? 0 : (total < 0 ? total - received : Math.max(0, total - received))
  const paymentStatus = noFee
    ? 'No Fee'
    : (total < 0 || (remaining === 0 && (total > 0 || received > 0 || signedAmount(arrears) < 0)))
    ? 'Paid'
    : received > 0
    ? 'Partial'
    : 'Unpaid'
  return { received, remaining, paymentStatus }
}

export function calculateStudentBill(student, options = {}) {
  const { month, feeRates = DEFAULT_FEE_RATES, settings = DEFAULT_SETTINGS, previousRemaining = 0, siblingIndex, payments = [], advanceCredit = 0 } = options
  const explicitDiscount = Math.min(100, money(student.discountPercent ?? student.discount_percent ?? student.concession ?? student.concessionPercent ?? student.discount ?? 0))
  const noFee = isNoFeeStudent(student, settings) || explicitDiscount >= 100
  const tuitionWaived = Boolean(student.tuitionWaived) && !noFee
  const className = student.className || student.class || ''
  const ratesForMonth = feeScheduleForMonth(settings, month, feeRates)
  const tuition = tuitionWaived
    ? 0
    : money(
        lookupClassRate(ratesForMonth.feeRates, className)
        ?? lookupClassRate(feeRates, className)
        ?? student.tuition
        ?? student.classFee
        ?? student.class_fee
        ?? 0
      )
  const isThirdSibling = siblingIndex === (Number(settings.siblingDiscountChild ?? 3) - 1)
  const siblingDiscountEnabled = settings.siblingDiscountEnabled !== false && student.discountLocked !== true
  const maxDiscount = Math.max(0, Math.min(100, Number(settings.maxDiscountPercent ?? 100)))
  const discountRate = tuitionWaived
    ? 0
    : isThirdSibling && siblingDiscountEnabled
      ? Math.max(0, Math.min(maxDiscount, Number(settings.siblingDiscountPercent ?? 50)))
      : Math.min(explicitDiscount, maxDiscount)
  const tuitionAfterDiscount = Math.round(tuition * (1 - discountRate / 100))
  const months = settings.paperFundMonths || []
  const monthName = String(month || '').split(' ')[0].toLowerCase()
  const paperFund = monthName && months.some((item) => item.toLowerCase() === monthName)
    ? money(
        lookupClassRate(ratesForMonth.paperFundRates, className)
        ?? lookupClassRate(settings.paperFundRates, className)
        ?? student.paperFund
        ?? settings.paperFundRate
      )
    : 0
  const examFee = settings.examFeeMonths?.some((item) => item.toLowerCase() === monthName)
    ? money(
        lookupClassRate(ratesForMonth.examFeeRates, className)
        ?? lookupClassRate(settings.examFeeRates, className)
        ?? student.examFee
        ?? settings.examFeeRate
      )
    : 0
  const other = money(student.other)
  const arrears = signedAmount(previousRemaining ?? student.previousRemaining ?? 0)
  const charges = noFee ? 0 : tuitionAfterDiscount + paperFund + examFee + other
  const grossPayable = noFee ? 0 : charges + arrears
  const appliedCredit = noFee || grossPayable <= 0 ? 0 : Math.min(grossPayable, money(advanceCredit))
  const net = noFee ? 0 : grossPayable - appliedCredit

  const computedReceived = options.received !== undefined
    ? money(options.received)
    : calculateReceivedFromPayments(payments, student.id || student.regNo, month)
  const { received, remaining, paymentStatus } = computeBillPaymentFields(net, computedReceived, noFee, arrears)

  return {
    tuition: noFee ? 0 : tuition,
    siblingDiscount: noFee ? 0 : Math.round(tuition * discountRate / 100),
    discountRate,
    paperFund: noFee ? 0 : paperFund,
    examFee: noFee ? 0 : examFee,
    other: noFee ? 0 : other,
    charges,
    arrears: noFee ? 0 : arrears,
    advanceCredit: appliedCredit,
    advanceCreditApplied: appliedCredit,
    totalPayable: net,
    received,
    remaining,
    paymentStatus,
    noFee,
    siblingDiscountApplied: isThirdSibling && siblingDiscountEnabled && !noFee,
  }
}

export function getPaymentStatus(totalPayable, received) {
  const total = money(totalPayable)
  const paid = Math.min(money(received), total)
  const remaining = Math.max(0, total - paid)
  return {
    received: paid,
    remaining,
    paymentStatus: remaining === 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid',
  }
}

export function calculateFamilyBills(students, options = {}) {
  const previousRemainingByStudent = options.previousRemainingByStudent || {}
  const advanceCreditByStudent = options.advanceCreditByStudent || {}
  const familyGroups = new Map()
  for (const student of students) {
    const familyId = student.familyId || student.family_ID || student.family_id || student.fatherName || student.father_name || 'unknown'
    if (!familyGroups.has(familyId)) familyGroups.set(familyId, [])
    familyGroups.get(familyId).push(student)
  }
  const bills = new Map()
  for (const siblings of familyGroups.values()) {
    siblings.sort((a, b) => {
      const dateA = String(a.admissionDate || a.admission_date || '').trim()
      const dateB = String(b.admissionDate || b.admission_date || '').trim()
      if (dateA && dateB && dateA !== dateB) {
        return dateA.localeCompare(dateB)
      }
      return String(a.regNo || a.reg_no || a.id || '')
        .localeCompare(String(b.regNo || b.reg_no || b.id || ''), undefined, { numeric: true })
    })
    siblings.forEach((student, index) => {
      const id = String(student.regNo || student.reg_no || student.id || student.studentId || '')
      const advanceCredit = advanceCreditByStudent[student.id] ?? advanceCreditByStudent[student.regNo] ?? advanceCreditByStudent[id] ?? 0
      const bill = calculateStudentBill(student, {
        ...options,
        previousRemaining: previousRemainingByStudent[student.id] ?? previousRemainingByStudent[student.regNo] ?? previousRemainingByStudent[id] ?? student.previousRemaining ?? options.previousRemaining ?? 0,
        advanceCredit,
        siblingIndex: index,
      })
      if (student.id) bills.set(String(student.id), bill)
      if (student.regNo) bills.set(String(student.regNo), bill)
      if (student.reg_no) bills.set(String(student.reg_no), bill)
      bills.set(id, bill)
    })
  }
  return bills
}

export function calculateGrade(percentage, gradeBands = DEFAULT_SETTINGS.grades) {
  const score = Number(percentage)
  if (!Number.isFinite(score)) return ''
  return [...gradeBands].sort((a, b) => b.minimum - a.minimum).find((band) => score >= band.minimum)?.grade || ''
}

/**
 * Calculates a valid due date string (e.g. "18 Nov 2026") from a configured day (1-31) and a month.
 * It clamps to the month's maximum days so that 30 Feb becomes 28 Feb (or 29 Feb in leap year),
 * and 31 Apr becomes 30 Apr.
 */
export function calculateDueDate(dayInput, monthInput) {
  const parsed = Number(dayInput)
  const fallback = (dayInput === null || dayInput === undefined || dayInput === '' || Number.isNaN(parsed)) ? 18 : parsed
  const day = Math.max(1, Math.min(31, Math.floor(fallback)))
  let year = new Date().getFullYear()
  let monthIndex = new Date().getMonth()

  if (monthInput instanceof Date) {
    year = monthInput.getFullYear()
    monthIndex = monthInput.getMonth()
  } else if (typeof monthInput === 'string') {
    const yyyymm = monthInput.match(/^(\d{4})-(\d{1,2})/)
    if (yyyymm) {
      year = parseInt(yyyymm[1], 10)
      monthIndex = parseInt(yyyymm[2], 10) - 1
    } else {
      const parts = monthInput.trim().split(/[\s-]+/)
      const monthNames = ['january','february','march','april','may','june','july','august','september','october','november','december']
      const shortNames = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
      for (const part of parts) {
        const lower = part.toLowerCase()
        const idx = monthNames.indexOf(lower) !== -1 ? monthNames.indexOf(lower) : shortNames.indexOf(lower)
        if (idx !== -1) monthIndex = idx
        const yMatch = part.match(/^\d{4}$/)
        if (yMatch) year = parseInt(yMatch[0], 10)
      }
    }
  }

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const actualDay = Math.min(day, daysInMonth)
  const dateObj = new Date(year, monthIndex, actualDay)
  const shortMonth = new Intl.DateTimeFormat('en', { month: 'short' }).format(dateObj)
  return `${actualDay} ${shortMonth} ${year}`
}

/**
 * Validates grade bands:
 * - Rows must have minimums that strictly decrease from top to bottom.
 * - The lowest grade must start at 0 (minimum === 0).
 * - Grade names must be non-empty and unique.
 * Returns { valid: boolean, error?: string }
 */
export function validateGradeBands(grades) {
  if (!Array.isArray(grades) || grades.length < 2) {
    return { valid: false, error: 'At least two grade bands are required.' }
  }
  const seenNames = new Set()
  for (let i = 0; i < grades.length; i++) {
    const band = grades[i]
    const name = String(band.grade || '').trim()
    if (!name) {
      return { valid: false, error: `Grade at row ${i + 1} must have a name.` }
    }
    if (seenNames.has(name.toLowerCase())) {
      return { valid: false, error: `Duplicate grade name "${name}".` }
    }
    seenNames.add(name.toLowerCase())

    const min = Number(band.minimum)
    if (Number.isNaN(min) || min < 0 || min > 100) {
      return { valid: false, error: `Minimum percentage for ${name} must be between 0 and 100.` }
    }
    if (i > 0) {
      const prevMin = Number(grades[i - 1].minimum)
      if (min >= prevMin) {
        return { valid: false, error: `Minimums must strictly decrease: "${grades[i - 1].grade}" (${prevMin}%) must be higher than "${name}" (${min}%).` }
      }
    }
  }
  const lowest = grades[grades.length - 1]
  if (Number(lowest.minimum) !== 0) {
    return { valid: false, error: `The lowest grade ("${lowest.grade}") must start at 0%.` }
  }
  return { valid: true }
}

/**
 * Result calculations conforming to Part 2:
 * - Pass marks per subject (default 33% of max)
 * - Overall pass percentage (default 33%)
 * - A student FAILS a subject if obtained < pass marks
 * - A student FAILS exam if: fails ANY subject OR absent in any subject OR percentage < overall pass percentage
 * - Absent always means FAIL
 * - Setting 'Failed students get a class position' (default No: show '-')
 */
export function calculateClassResults(results, gradeBands = DEFAULT_SETTINGS.grades, absentRule = 'zero', options = {}) {
  const overallPassPercent = Number(options.overallPassPercentage ?? options.passPercentage ?? 33)
  const failedStudentsGetPosition = options.failedStudentsGetPosition === true

  const normalized = results.map((result) => {
    const rawMarks = result.marks || []
    let hasAbsent = false
    let hasSubjectFail = false
    const failedSubjects = []

    const subjectBreakdown = rawMarks.map((mark) => {
      const isAbsent = Boolean(mark.absent)
      if (isAbsent) hasAbsent = true
      const maxW = (mark.maxWritten !== undefined && mark.maxWritten !== null && mark.maxWritten !== '') ? Number(mark.maxWritten) : 100
      const maxO = (mark.maxOral !== undefined && mark.maxOral !== null && mark.maxOral !== '') ? Number(mark.maxOral) : 0
      const maxSub = maxW + maxO

      const written = isAbsent ? 0 : Number(mark.written || 0)
      const oral = isAbsent ? 0 : Number(mark.oral || 0)
      const subTotal = written + oral

      const passMarks = (mark.passMarks !== undefined && mark.passMarks !== null && mark.passMarks !== '')
        ? Number(mark.passMarks)
        : Math.floor(maxSub * (Number(options.defaultSubjectPassPercent ?? 33) / 100))

      const subjectFailed = isAbsent || subTotal < passMarks
      if (subjectFailed) {
        hasSubjectFail = true
        failedSubjects.push(mark.subject || 'Unknown')
      }

      return {
        ...mark,
        written,
        oral,
        total: subTotal,
        maxWritten: maxW,
        maxOral: maxO,
        maxTotal: maxSub,
        passMarks,
        isAbsent,
        subjectFailed,
      }
    })

    const isAllAbsent = rawMarks.length > 0 && rawMarks.every((m) => m.absent)

    const countedMarks = subjectBreakdown.filter((mark) => !(mark.isAbsent && absentRule === 'excluded'))
    const total = countedMarks.reduce((sum, mark) => sum + (mark.isAbsent ? 0 : mark.total), 0)
    const maximum = countedMarks.reduce((sum, mark) => sum + mark.maxTotal, 0)
    const percentage = maximum > 0 ? (total / maximum) * 100 : 0

    const overallFailed = percentage < overallPassPercent
    const isPassed = !isAllAbsent && !hasAbsent && !hasSubjectFail && !overallFailed

    let failReason = ''
    if (isAllAbsent) failReason = 'All subjects absent'
    else if (hasAbsent) failReason = 'Absent in one or more subjects'
    else if (hasSubjectFail) failReason = `Failed in: ${failedSubjects.join(', ')}`
    else if (overallFailed) failReason = `Overall percentage ${percentage.toFixed(1)}% < ${overallPassPercent}%`

    return {
      ...result,
      marks: subjectBreakdown,
      total,
      maximum,
      percentage,
      isPassed,
      isAllAbsent,
      hasAbsent,
      hasSubjectFail,
      overallFailed,
      failedSubjects,
      failReason,
      resultStatus: isPassed ? 'Pass' : isAllAbsent ? 'Absent' : 'Fail',
    }
  })

  // Class Average (based on non-absent students)
  const appeared = normalized.filter((item) => !item.isAllAbsent)
  const average = appeared.length
    ? appeared.reduce((sum, item) => sum + item.percentage, 0) / appeared.length
    : 0

  // Separate passing students and failing students
  const passingStudents = normalized.filter((item) => item.isPassed)
  const failedStudents = normalized.filter((item) => !item.isPassed)

  // Rank passing students: highest total/percentage first (dense tie ranking: 1, 1, 2, 3)
  passingStudents.sort((a, b) => b.total - a.total || b.percentage - a.percentage)
  const positions = new Map()
  let prevScoreKey = null
  let currentRank = 0

  passingStudents.forEach((item) => {
    const scoreKey = `${item.total}|${item.percentage.toFixed(2)}`
    if (scoreKey !== prevScoreKey) {
      currentRank += 1
      prevScoreKey = scoreKey
    }
    positions.set(item.id, currentRank)
  })

  // Failed students ranking
  if (failedStudentsGetPosition) {
    failedStudents.sort((a, b) => {
      if (a.isAllAbsent && !b.isAllAbsent) return 1
      if (!a.isAllAbsent && b.isAllAbsent) return -1
      return b.total - a.total || b.percentage - a.percentage
    })
    let failedRank = currentRank
    let prevFailScoreKey = null
    failedStudents.forEach((item) => {
      const failKey = `${item.total}|${item.percentage.toFixed(2)}`
      if (failKey !== prevFailScoreKey) {
        failedRank += 1
        prevFailScoreKey = failKey
      }
      positions.set(item.id, failedRank)
    })
  } else {
    failedStudents.forEach((item) => {
      positions.set(item.id, '-')
    })
  }

  return normalized.map((item) => ({
    ...item,
    grade: calculateGrade(item.percentage, gradeBands),
    position: positions.get(item.id),
    classAverage: average,
  }))
}

/**
 * Class performance metrics and percentage distribution
 */
export function calculateClassStats(classResults = []) {
  const total = classResults.length
  const appeared = classResults.filter((r) => !r.isAllAbsent)
  const appearedCount = appeared.length
  const passed = classResults.filter((r) => r.isPassed)
  const passedCount = passed.length
  const failedCount = appearedCount - passedCount
  const absentCount = total - appearedCount

  const passPercentage = appearedCount > 0 ? (passedCount / appearedCount) * 100 : 0
  const classAverage = appearedCount > 0
    ? appeared.reduce((s, r) => s + (r.percentage || 0), 0) / appearedCount
    : 0

  const highestScore = appearedCount > 0
    ? Math.max(...appeared.map((r) => r.percentage || 0))
    : 0
  const lowestScore = appearedCount > 0
    ? Math.min(...appeared.map((r) => r.percentage || 0))
    : 0

  // Top 3 passed students and all students holding 1st, 2nd, or 3rd position (including ties)
  const sortedPassed = [...passed].sort((a, b) => b.total - a.total || b.percentage - a.percentage)
  const top3 = sortedPassed.slice(0, 3)
  const topPositions = sortedPassed.filter((r) => {
    const pos = Number(r.position)
    return Number.isFinite(pos) && pos >= 1 && pos <= 3
  })

  // Percentage distribution bins
  const distribution = {
    under33: 0,
    from33to49: 0,
    from50to59: 0,
    from60to69: 0,
    from70to79: 0,
    from80plus: 0,
  }

  appeared.forEach((r) => {
    const p = r.percentage || 0
    if (p < 33) distribution.under33 += 1
    else if (p < 50) distribution.from33to49 += 1
    else if (p < 60) distribution.from50to59 += 1
    else if (p < 70) distribution.from60to69 += 1
    else if (p < 80) distribution.from70to79 += 1
    else distribution.from80plus += 1
  })

  return {
    total,
    appearedCount,
    passedCount,
    failedCount,
    absentCount,
    passPercentage,
    classAverage,
    highestScore,
    lowestScore,
    top3,
    topPositions,
    distribution,
  }
}

/**
 * Standard month parser: converts "October 2026", "2026-10", or Date string to a Date object
 */
export function parseMonthYear(str) {
  if (!str) return new Date()
  const parts = String(str).trim().split(/\s+/)
  if (parts.length >= 2) {
    const monthNames = [
      'january', 'february', 'march', 'april', 'may', 'june',
      'july', 'august', 'september', 'october', 'november', 'december',
    ]
    const mIdx = monthNames.findIndex((m) => m.startsWith(parts[0].toLowerCase()))
    const y = parseInt(parts[1], 10)
    if (mIdx !== -1 && !Number.isNaN(y)) {
      return new Date(y, mIdx, 1)
    }
  }
  const d = new Date(str)
  return Number.isNaN(d.getTime()) ? new Date() : d
}

/**
 * Computes exact month-by-month breakdown of arrears for a student up to currentMonth.
 * Returns breakdown of each prior month's charges, already received, and remaining dues.
 */
export function getStudentArrearsBreakdown(student, currentMonth, options = {}) {
  const { bills = [], payments = [], settings = DEFAULT_SETTINGS, advanceCredits = [] } = options
  if (!student) {
    return {
      totalArrears: 0,
      overdueMonthsCount: 0,
      breakdown: [],
      summaryText: '',
      hasArrears: false,
    }
  }

  // Account for current month
  const currentAcc = resolveStudentMonthAccount({
    student,
    bills,
    payments,
    settings,
    month: currentMonth,
    advanceCredits,
  })

  const totalArrears = currentAcc.noFee ? 0 : Number(currentAcc.arrears || 0)
  if (totalArrears <= 0) {
    return {
      totalArrears: 0,
      overdueMonthsCount: 0,
      breakdown: [],
      summaryText: '',
      hasArrears: false,
      currentAcc,
    }
  }

  // Collect distinct months from bills and payments
  const allMonthsSet = new Set()
  if (Array.isArray(bills)) {
    bills.forEach((b) => { if (b.month) allMonthsSet.add(b.month) })
  } else if (bills && typeof bills.values === 'function') {
    for (const b of bills.values()) {
      if (b.month) allMonthsSet.add(b.month)
    }
  }
  if (Array.isArray(payments)) {
    payments.forEach((p) => { if (p.month) allMonthsSet.add(p.month) })
  }
  if (currentMonth) allMonthsSet.add(currentMonth)

  const targetDate = parseMonthYear(currentMonth)
  const priorMonths = Array.from(allMonthsSet)
    .filter((m) => {
      if (!m || m === currentMonth) return false
      if (currentMonth === 'December 2026' && m !== 'November 2026') return false
      try {
        const d = parseMonthYear(m)
        return d < targetDate
      } catch {
        return false
      }
    })
    .sort((a, b) => parseMonthYear(a) - parseMonthYear(b))

  const rawBreakdown = []

  for (const m of priorMonths) {
    const acc = resolveStudentMonthAccount({
      student,
      bills,
      payments,
      settings,
      month: m,
      advanceCredits,
    })
    if (acc.noFee) continue

    const monthCharges = Number(acc.charges || 0)
    const monthPaid = Number(acc.alreadyReceived || 0) + Number(acc.advanceCreditApplied || 0)

    if (monthPaid <= monthCharges) {
      const monthUnpaid = Math.max(0, monthCharges - monthPaid)
      if (monthUnpaid > 0) {
        rawBreakdown.push({
          month: m,
          charges: monthCharges,
          paid: monthPaid,
          unpaid: monthUnpaid,
          status: monthPaid > 0 ? 'Partial' : 'Unpaid',
        })
      }
    } else {
      // Excess paid in this month clears earlier unpaid months in FIFO order
      let excess = monthPaid - monthCharges
      for (const prev of rawBreakdown) {
        if (excess <= 0) break
        if (prev.unpaid > 0) {
          const payPrev = Math.min(prev.unpaid, excess)
          prev.paid += payPrev
          prev.unpaid -= payPrev
          prev.status = prev.unpaid > 0 ? 'Partial' : 'Paid'
          excess -= payPrev
        }
      }
    }
  }

  const overdueMonths = rawBreakdown.filter((b) => b.unpaid > 0)

  // Reconcile / cap with current totalArrears
  const adjusted = []
  let allocated = 0

  for (let i = overdueMonths.length - 1; i >= 0; i--) {
    if (allocated >= totalArrears) break
    const item = overdueMonths[i]
    const needed = totalArrears - allocated
    const take = Math.min(item.unpaid, needed)
    if (take > 0) {
      adjusted.unshift({
        ...item,
        unpaid: take,
      })
      allocated += take
    }
  }

  if (totalArrears > allocated) {
    const unallocated = totalArrears - allocated
    adjusted.unshift({
      month: 'Prior Session / Opening Balance',
      charges: unallocated,
      paid: 0,
      unpaid: unallocated,
      status: 'Unpaid',
    })
  }

  const overdueMonthsCount = adjusted.length
  const summaryParts = adjusted.map((b) => `${b.month.split(' ')[0]}: Rs. ${b.unpaid.toLocaleString()}`)
  const summaryText = summaryParts.join(' · ')

  return {
    totalArrears,
    overdueMonthsCount,
    breakdown: adjusted,
    summaryText,
    hasArrears: true,
    currentAcc,
  }
}

export function lookupSubjectsForClass(settings = DEFAULT_SETTINGS, className = '') {
  const target = String(className || '').trim().toLowerCase()
  const map = settings?.subjectsByClass || {}
  if (target) {
    for (const [key, list] of Object.entries(map)) {
      if (String(key || '').trim().toLowerCase() === target && Array.isArray(list)) {
        return list
      }
    }
    const defMap = DEFAULT_SETTINGS.subjectsByClass || {}
    for (const [key, list] of Object.entries(defMap)) {
      if (String(key || '').trim().toLowerCase() === target && Array.isArray(list)) {
        return list
      }
    }
  }
  return []
}

export function lookupOralFlagForClass(oralByClass = {}, className = '') {
  const target = String(className || '').trim().toLowerCase()
  if (!target || !oralByClass || typeof oralByClass !== 'object') return { hasExplicit: false, value: false }
  for (const [key, val] of Object.entries(oralByClass)) {
    if (String(key || '').trim().toLowerCase() === target) {
      return { hasExplicit: true, value: val === true || String(val).toLowerCase() === 'true' }
    }
  }
  return { hasExplicit: false, value: false }
}

export function matchesStudentId(mark, sid, regNo = '') {
  const mSid = String(mark?.studentId || '').trim()
  const sidStr = String(sid || '').trim()
  const regStr = String(regNo || '').trim()
  return Boolean(mSid && ((sidStr && mSid === sidStr) || (regStr && mSid === regStr)))
}

export function sessionsMatch(markSession, targetSession, fallbackSession = '') {
  const target = String(targetSession || '').trim()
  if (!target) return true
  const rawMark = String(markSession || '').trim()
  if (!rawMark) {
    if (!fallbackSession) return true
    return sessionsMatch(fallbackSession, target)
  }
  const mLower = rawMark.toLowerCase()
  const tLower = target.toLowerCase()
  if (mLower === tLower) return true
  const parseSpan = (val) => {
    const m = String(val || '').trim().match(/^(\d{4})(?:\s*[-/]\s*(\d{2,4}))?$/)
    if (!m) return null
    const start = Number(m[1])
    if (!m[2]) return { start, end: null }
    const end = m[2].length === 2 ? (Math.floor(start / 100) * 100 + Number(m[2])) : Number(m[2])
    return { start, end }
  }
  const mSpan = parseSpan(rawMark)
  const tSpan = parseSpan(target)
  if (mSpan && tSpan && mSpan.start === tSpan.start) {
    if (mSpan.end === null || tSpan.end === null) return true
    if (mSpan.end === tSpan.end) return true
  }
  return false
}

export function isClassOralEnabled(className = '', settings = DEFAULT_SETTINGS, classMarks = []) {
  const explicit = lookupOralFlagForClass(settings?.oralMarksEnabledByClass, className)
  if (explicit.hasExplicit) return explicit.value
  if (Array.isArray(classMarks) && classMarks.length > 0) {
    return classMarks.some((m) => Number(m?.oral || 0) > 0 || Number(m?.maxOral || 0) > 0)
  }
  return false
}

export function resolveClassSubjectsForMarks(className = '', settings = DEFAULT_SETTINGS, classMarks = [], fallbackSubjects = []) {
  const configured = lookupSubjectsForClass(settings, className)
  const rawSubjects = configured.length ? configured : (Array.isArray(fallbackSubjects) ? fallbackSubjects : [])
  const oralEnabled = isClassOralEnabled(className, settings, classMarks)
  const classHasPositiveConfiguredOral = rawSubjects.some((s) => Number(s?.maxOral || 0) > 0)
  return rawSubjects.map((sub) => {
    const maxWritten = (sub?.maxWritten !== undefined && sub?.maxWritten !== null && sub?.maxWritten !== '')
      ? Number(sub.maxWritten)
      : 100
    const rawOral = Number(sub?.maxOral || 0)
    const maxOral = oralEnabled
      ? (rawOral > 0 ? rawOral : (classHasPositiveConfiguredOral ? 0 : 50))
      : 0
    const unchangedMax = (maxWritten + maxOral) === (maxWritten + rawOral)
    const hasExplicitPass = sub?.passMarks !== undefined && sub?.passMarks !== null && sub?.passMarks !== ''
    return {
      ...sub,
      maxWritten,
      maxOral,
      passMarks: (hasExplicitPass && unchangedMax) ? Number(sub.passMarks) : undefined,
    }
  })
}


