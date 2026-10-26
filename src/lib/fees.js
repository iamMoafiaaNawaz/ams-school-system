export const DEFAULT_FEE_RATES = {
  Nursery: 1200, KG: 1200, PGL: 1200, PGS: 1200, PGJ: 1200,
  One: 1500, Two: 1500, Three: 1500, Four: 1500, Five: 1500,
  Six: 1500, Seven: 1500, Eight: 1800, Nine: 2000, Ten: 2000,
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

export const DEFAULT_SETTINGS = {
  paperFundMonths: ['October', 'January', 'April'],
  paperFundRate: 500,
  examFeeRate: 0,
  examFeeMonths: [],
  slipsPerPage: 4,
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

export function calculateStudentBill(student, options = {}) {
  const { month, feeRates = DEFAULT_FEE_RATES, settings = DEFAULT_SETTINGS, previousRemaining = 0, siblingIndex } = options
  const status = student.exemptionStatus || student.exemption_status || student.statusType || ''
  const noFee = /no fee|orphan|staff child/i.test(status)
  const className = student.className || student.class || ''
  const tuition = money(student.tuition ?? feeRates[className] ?? student.classFee ?? student.class_fee ?? 0)
  const explicitDiscount = Math.min(100, money(student.discountPercent ?? student.discount_percent ?? 0))
  const isThirdSibling = siblingIndex === 2
  const discountRate = isThirdSibling ? 50 : explicitDiscount
  const tuitionAfterDiscount = Math.round(tuition * (1 - discountRate / 100))
  const months = settings.paperFundMonths || []
  const monthName = String(month || '').split(' ')[0].toLowerCase()
  const paperFund = monthName && months.some((item) => item.toLowerCase() === monthName)
    ? money(student.paperFund ?? settings.paperFundRate)
    : 0
  const examFee = settings.examFeeMonths?.some((item) => item.toLowerCase() === monthName)
    ? money(student.examFee ?? settings.examFeeRate)
    : 0
  const other = money(student.other)
  const arrears = money(previousRemaining)
  const net = noFee ? 0 : tuitionAfterDiscount + paperFund + examFee + other + arrears

  return {
    tuition: noFee ? 0 : tuition,
    siblingDiscount: noFee ? 0 : isThirdSibling ? Math.round(tuition * 0.5) : Math.round(tuition * explicitDiscount / 100),
    discountRate,
    paperFund: noFee ? 0 : paperFund,
    examFee: noFee ? 0 : examFee,
    other: noFee ? 0 : other,
    arrears: noFee ? 0 : arrears,
    totalPayable: net,
    received: 0,
    remaining: net,
    paymentStatus: net === 0 ? (noFee ? 'No Fee' : 'Paid') : 'Unpaid',
    noFee,
    siblingDiscountApplied: isThirdSibling && !noFee,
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
    siblings.sort((a, b) => String(a.admissionDate || a.admission_date || a.regNo || a.reg_no || a.id || '')
      .localeCompare(String(b.admissionDate || b.admission_date || b.regNo || b.reg_no || b.id || ''), undefined, { numeric: true }))
    siblings.forEach((student, index) => {
      const id = String(student.regNo || student.reg_no || student.id || student.studentId || '')
      bills.set(id, calculateStudentBill(student, {
        ...options,
        previousRemaining: previousRemainingByStudent[id] ?? student.previousRemaining ?? options.previousRemaining ?? 0,
        siblingIndex: index,
      }))
    })
  }
  return bills
}

export function calculateGrade(percentage, gradeBands = DEFAULT_SETTINGS.grades) {
  const score = Number(percentage)
  if (!Number.isFinite(score)) return ''
  return [...gradeBands].sort((a, b) => b.minimum - a.minimum).find((band) => score >= band.minimum)?.grade || ''
}

export function calculateClassResults(results, gradeBands = DEFAULT_SETTINGS.grades) {
  const normalized = results.map((result) => {
    const total = (result.marks || []).reduce((sum, mark) => sum + Number(mark.written || 0) + Number(mark.oral || 0), 0)
    const maximum = (result.marks || []).reduce((sum, mark) => sum + Number(mark.maxWritten ?? 100) + Number(mark.maxOral ?? 50), 0)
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
