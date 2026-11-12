export const DEFAULT_FEE_RATES = {
  Nursery: 1200, KG: 1200, PGJ: 1200, PGS: 1200, PGL: 1200,
  One: 1500, Two: 1500, Three: 1500, Four: 1500, Five: 1500,
  Six: 1500, Seven: 1500, Eight: 1800, Nine: 2000, Ten: 2000,
}

export const DEFAULT_CLASS_ORDER = [
  'Nursery', 'KG', 'PGJ', 'PGS', 'One', 'Two', 'Three', 'Four', 'Five',
  'Six', 'Seven', 'Eight', 'Nine', 'Ten',
]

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

export function nextRegistrationNumber(students, year = new Date().getFullYear(), format = 'year2-serial3') {
  if (format !== 'year2-serial3') throw new Error(`Unsupported registration number format: ${format}`)
  const yearPrefix = String(year).slice(-2)
  const serials = students.map((student) => String(student.regNo || student.reg_no || student.id || ''))
    .filter((value) => new RegExp(`^${yearPrefix}\\d{3}$`).test(value))
    .map((value) => Number(value.slice(2)))
  return `${yearPrefix}${String(Math.max(0, ...serials) + 1).padStart(3, '0')}`
}

export function nextAcademicYear(yearLabel) {
  const match = String(yearLabel || '').match(/^(\d{4})-(\d{2,4})$/)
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
  classOrder: DEFAULT_CLASS_ORDER,
  classAcademicYears: Object.fromEntries(
    DEFAULT_CLASS_ORDER.map((name) => [name, `${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`])
  ),
  classPromotions: {},
  subjectsByClass: createDefaultSubjectsByClass(),
  paperFundMonths: ['October', 'January', 'April'],
  paperFundRates: Object.fromEntries(DEFAULT_CLASS_ORDER.map((name) => [name, 500])),
  paperFundRate: 500,
  examFeeRates: Object.fromEntries(DEFAULT_CLASS_ORDER.map((name) => [name, 0])),
  examFeeRate: 0,
  examFeeMonths: [],
  siblingDiscountEnabled: true,
  siblingDiscountChild: 3,
  siblingDiscountPercent: 50,
  maxDiscountPercent: 100,
  noFeeStatuses: ['Orphan', 'Staff Child'],
  passPercentage: 40,
  termNames: ['1st', '2nd', 'Final'],
  absentRule: 'zero',
  receiptCounter: 1,
  regNoFormat: 'year2-serial3',
  rollNoRule: 'next-in-class',
  familyIdFormat: 'F####',
  slipsPerPage: 4,
  resultCardsPerPage: 1,
  dueDateDay: 10,
  sessionTimeoutMinutes: 60,
  rememberMe: false,
  showUrduSlipNote: true,
  schoolName: 'AMS Model School',
  schoolAddress: '',
  schoolPhone: '',
  sessionLabel: `${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`,
  sessionStartMonth: 'April',
  logo: '',
  schoolHeaderText: 'AMS MODEL SCHOOL',
  sessionTimeoutMinutes: 60,
  grades: [
    { grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 },
    { grade: 'B', minimum: 60 }, { grade: 'C', minimum: 50 },
    { grade: 'D', minimum: 40 }, { grade: 'F', minimum: 0 },
  ],
  feeRates: DEFAULT_FEE_RATES,
  urduSlipNote: 'براہِ کرم مقررہ تاریخ تک فیس جمع کروائیں۔',
  subjectsByClass: createDefaultSubjectsByClass(),
}

const money = (value) => Math.max(0, Number(value) || 0)

export function feeScheduleForMonth(settings = DEFAULT_SETTINGS, month, fallback = DEFAULT_FEE_RATES) {
  const history = [...(settings.feeRateHistory || [])]
    .filter((entry) => entry.effectiveFrom && entry.feeRates)
    .sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)))
  const monthDate = normalizeMonth(month)
  const matching = history.filter((entry) => normalizeMonth(entry.effectiveFrom) <= monthDate).at(-1)
  return matching || {
    feeRates: settings.feeRates || fallback,
    paperFundRates: settings.paperFundRates || {},
    examFeeRates: settings.examFeeRates || {},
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

export function computeBillPaymentFields(totalPayable, receivedAmount, noFee = false) {
  const total = money(totalPayable)
  const received = money(receivedAmount)
  const remaining = noFee ? 0 : Math.max(0, total - received)
  const paymentStatus = noFee
    ? 'No Fee'
    : remaining === 0 && (total > 0 || received > 0)
    ? 'Paid'
    : received > 0
    ? 'Partial'
    : 'Unpaid'
  return { received, remaining, paymentStatus }
}

export function calculateStudentBill(student, options = {}) {
  const { month, feeRates = DEFAULT_FEE_RATES, settings = DEFAULT_SETTINGS, previousRemaining = 0, siblingIndex, payments = [] } = options
  const status = student.exemptionStatus || student.exemption_status || student.statusType || ''
  const noFeeStatuses = settings.noFeeStatuses || ['Orphan', 'Staff Child']
  const noFee = /^no fee$/i.test(status) || noFeeStatuses.some((item) => new RegExp(item, 'i').test(status))
  const className = student.className || student.class || ''
  const ratesForMonth = feeScheduleForMonth(settings, month, feeRates)
  const tuition = money(ratesForMonth.feeRates[className] ?? feeRates[className] ?? student.tuition ?? student.classFee ?? student.class_fee ?? 0)
  const explicitDiscount = Math.min(100, money(student.discountPercent ?? student.discount_percent ?? 0))
  const isThirdSibling = siblingIndex === (Number(settings.siblingDiscountChild ?? 3) - 1)
  const siblingDiscountEnabled = settings.siblingDiscountEnabled !== false
  const maxDiscount = Math.max(0, Math.min(100, Number(settings.maxDiscountPercent ?? 100)))
  const discountRate = isThirdSibling && siblingDiscountEnabled
    ? Math.max(0, Math.min(maxDiscount, Number(settings.siblingDiscountPercent ?? 50)))
    : Math.min(explicitDiscount, maxDiscount)
  const tuitionAfterDiscount = Math.round(tuition * (1 - discountRate / 100))
  const months = settings.paperFundMonths || []
  const monthName = String(month || '').split(' ')[0].toLowerCase()
  const paperFund = monthName && months.some((item) => item.toLowerCase() === monthName)
    ? money(ratesForMonth.paperFundRates?.[className] ?? settings.paperFundRates?.[className] ?? student.paperFund ?? settings.paperFundRate)
    : 0
  const examFee = settings.examFeeMonths?.some((item) => item.toLowerCase() === monthName)
    ? money(ratesForMonth.examFeeRates?.[className] ?? settings.examFeeRates?.[className] ?? student.examFee ?? settings.examFeeRate)
    : 0
  const other = money(student.other)
  const arrears = money(previousRemaining ?? student.previousRemaining)
  const net = noFee ? 0 : tuitionAfterDiscount + paperFund + examFee + other + arrears

  const computedReceived = options.received !== undefined
    ? money(options.received)
    : calculateReceivedFromPayments(payments, student.id || student.regNo, month)
  const { received, remaining, paymentStatus } = computeBillPaymentFields(net, computedReceived, noFee)

  return {
    tuition: noFee ? 0 : tuition,
    siblingDiscount: noFee ? 0 : Math.round(tuition * discountRate / 100),
    discountRate,
    paperFund: noFee ? 0 : paperFund,
    examFee: noFee ? 0 : examFee,
    other: noFee ? 0 : other,
    arrears: noFee ? 0 : arrears,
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
  const familyGroups = new Map()
  for (const student of students) {
    const familyId = student.familyId || student.family_ID || student.family_id || student.fatherName || student.father_name || 'unknown'
    if (!familyGroups.has(familyId)) familyGroups.set(familyId, [])
    familyGroups.get(familyId).push(student)
  }
  const bills = new Map()
  for (const siblings of familyGroups.values()) {
    siblings.sort((a, b) => String(a.regNo || a.reg_no || a.id || '')
      .localeCompare(String(b.regNo || b.reg_no || b.id || ''), undefined, { numeric: true }))
    siblings.forEach((student, index) => {
      const id = String(student.regNo || student.reg_no || student.id || student.studentId || '')
      const bill = calculateStudentBill(student, {
        ...options,
        previousRemaining: previousRemainingByStudent[student.id] ?? previousRemainingByStudent[student.regNo] ?? previousRemainingByStudent[id] ?? student.previousRemaining ?? options.previousRemaining ?? 0,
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

export function calculateClassResults(results, gradeBands = DEFAULT_SETTINGS.grades, absentRule = 'zero') {
  const normalized = results.map((result) => {
    const countedMarks = (result.marks || []).filter((mark) => !(mark.absent && absentRule === 'excluded'))
    const total = countedMarks.reduce((sum, mark) => sum + (mark.absent ? 0 : Number(mark.written || 0) + Number(mark.oral || 0)), 0)
    const maximum = countedMarks.reduce((sum, mark) => sum + Number(mark.maxWritten ?? 0) + Number(mark.maxOral ?? 0), 0)
    const percentage = maximum > 0 ? total / maximum * 100 : 0
    return { ...result, total, maximum, percentage }
  })
  const average = normalized.length ? normalized.reduce((sum, item) => sum + item.percentage, 0) / normalized.length : 0
  const ranked = [...normalized].sort((a, b) => b.total - a.total)
  let previousTotal
  let position = 0
  const positions = new Map()
  ranked.forEach((item, index) => {
    if (item.total !== previousTotal) position = index + 1
    positions.set(item.id, position)
    previousTotal = item.total
  })
  return normalized.map((item) => ({
    ...item,
    grade: calculateGrade(item.percentage, gradeBands),
    position: positions.get(item.id),
    classAverage: average,
  }))
}
