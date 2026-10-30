export const SCHOOL_CLASSES = [
  'Nursery', 'KG', 'PGJ', 'PGS', 'PGL',
  'One', 'Two', 'Three', 'Four', 'Five',
  'Six', 'Seven', 'Eight', 'Nine', 'Ten',
]

export const DEFAULT_FEE_RATES = {
  Nursery: 1200,
  KG: 1200,
  PGJ: 1200,
  PGS: 1200,
  PGL: 1200,
  One: 1500,
  Two: 1500,
  Three: 1500,
  Four: 1500,
  Five: 1500,
  Six: 1500,
  Seven: 1500,
  Eight: 1800,
  Nine: 2000,
  Ten: 2000,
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
  const result = {}
  for (const className of SCHOOL_CLASSES) {
    result[className] = DEFAULT_SUBJECTS.map((item, index) => ({
      ...item,
      order: index + 1,
    }))
  }
  return result
}

export const DEFAULT_SETTINGS = {
  schoolName: 'AMS Model School',
  tagline: 'Student Management System',
  address: 'Main Campus, Lahore, Pakistan',
  phone: '+92 300 1234567',
  email: 'info@amsmodelschool.edu.pk',
  classes: [...SCHOOL_CLASSES],
  paperFundMonths: ['October', 'January', 'April'],
  paperFundRate: 500,
  examFeeRate: 0,
  examFeeMonths: [],
  siblingDiscountPercent: 50,
  slipsPerPage: 4,
  dueDay: '07',
  receiptCounter: 1,
  regNoPrefix: '26',
  familyIdPrefix: 'F',
  session: String(new Date().getFullYear()),
  grades: [
    { grade: 'A+', minimum: 80 },
    { grade: 'A', minimum: 70 },
    { grade: 'B', minimum: 60 },
    { grade: 'C', minimum: 50 },
    { grade: 'D', minimum: 40 },
    { grade: 'F', minimum: 0 },
  ],
  feeRates: { ...DEFAULT_FEE_RATES },
  subjectsByClass: createDefaultSubjectsByClass(),
  urduSlipNote: '',
}

export function getPaymentStatus(totalPayable, received) {
  const total = Number(totalPayable || 0)
  const paid = Number(received || 0)
  const remaining = Math.max(0, total - paid)
  let paymentStatus = 'Unpaid'
  if (paid >= total && total > 0) {
    paymentStatus = 'Paid'
  } else if (paid > 0) {
    paymentStatus = 'Partial'
  } else if (total === 0) {
    paymentStatus = 'Paid'
  }
  return {
    received: paid,
    remaining,
    paymentStatus,
  }
}

export function calculateGrade(percentage, gradeBands = DEFAULT_SETTINGS.grades) {
  const bands = [...(gradeBands || DEFAULT_SETTINGS.grades)].sort((a, b) => b.minimum - a.minimum)
  for (const band of bands) {
    if (percentage >= band.minimum) {
      return band.grade
    }
  }
  return 'F'
}

export function calculateStudentBill(student = {}, options = {}) {
  const monthName = String(options.month || '').split(' ')[0]
  const settings = options.settings || DEFAULT_SETTINGS
  const feeRates = options.feeRates || settings.feeRates || DEFAULT_FEE_RATES
  const className = student.className || student.class || student.Class || ''
  const noFee = /no fee|orphan|staff child/i.test(String(student.exemptionStatus || student.status || ''))

  const classRate = feeRates[className] !== undefined
    ? Number(feeRates[className])
    : student.classFee !== undefined
      ? Number(student.classFee)
      : student.tuition !== undefined
        ? Number(student.tuition)
        : 0

  const tuition = noFee ? 0 : classRate
  const siblingDiscountApplied = Boolean(options.siblingDiscountApplied || options.isThirdSibling)
  const discountPercent = Math.min(100, Math.max(0, Number(student.discountPercent ?? student.discount ?? 0)))
  const siblingDiscount = noFee
    ? 0
    : siblingDiscountApplied
      ? Math.round(tuition * 0.5)
      : Math.round((tuition * discountPercent) / 100)

  const paperMonths = (settings.paperFundMonths || []).map((m) => String(m).toLowerCase())
  const isPaperMonth = paperMonths.includes(monthName.toLowerCase())
  const paperFund = !noFee && isPaperMonth ? Number(settings.paperFundRate ?? 500) : 0

  const examMonths = (settings.examFeeMonths || []).map((m) => String(m).toLowerCase())
  const isExamMonth = examMonths.includes(monthName.toLowerCase())
  const defaultExamRate = Number(settings.examFeeRate ?? 0)
  const studentExamFee = student.examFee !== undefined ? Number(student.examFee) : defaultExamRate
  const examFee = !noFee && isExamMonth ? (studentExamFee || defaultExamRate) : 0

  const arrears = noFee ? 0 : Number(options.previousRemaining ?? options.arrears ?? student.arrears ?? 0)
  const other = noFee ? 0 : Number(student.other ?? 0)
  const totalPayable = noFee ? 0 : Math.max(0, tuition - siblingDiscount) + paperFund + examFee + other + arrears

  const received = Math.min(totalPayable, Number(options.received ?? student.received ?? 0))
  const remaining = Math.max(0, totalPayable - received)
  const paymentStatus = noFee ? 'No Fee' : totalPayable === 0 ? 'Paid' : received >= totalPayable ? 'Paid' : received > 0 ? 'Partial' : 'Unpaid'

  return {
    tuition,
    siblingDiscount,
    siblingDiscountApplied,
    paperFund,
    examFee,
    other,
    arrears,
    totalPayable,
    received,
    remaining,
    paymentStatus,
    noFee,
  }
}

export function calculateFamilyBills(students = [], options = {}) {
  const families = new Map()
  for (const student of students) {
    const familyKey = String(student.familyId || student.fatherName || student.id || student.regNo || '')
    if (!families.has(familyKey)) {
      families.set(familyKey, [])
    }
    families.get(familyKey).push(student)
  }

  const bills = new Map()
  for (const group of families.values()) {
    const sorted = [...group].sort((a, b) => {
      const dateA = String(a.admissionDate || a.regNo || a.id || '')
      const dateB = String(b.admissionDate || b.regNo || b.id || '')
      return dateA.localeCompare(dateB, undefined, { numeric: true })
    })

    sorted.forEach((student, index) => {
      const isThirdSibling = index === 2
      const studentId = String(student.id ?? student.regNo ?? '')
      const prevRemaining = options.previousRemainingByStudent?.[studentId] ?? options.previousRemaining
      const bill = calculateStudentBill(student, {
        ...options,
        siblingDiscountApplied: isThirdSibling,
        isThirdSibling,
        previousRemaining: prevRemaining,
      })

      if (student.id !== undefined) bills.set(String(student.id), bill)
      if (student.regNo !== undefined) bills.set(String(student.regNo), bill)
    })
  }

  return bills
}

export function calculateClassResults(studentsWithMarks = [], gradeBands = DEFAULT_SETTINGS.grades) {
  const computed = studentsWithMarks.map((entry) => {
    const total = (entry.marks || []).reduce(
      (sum, m) => sum + (m.absentWritten ? 0 : Number(m.written || 0)) + (m.absentOral ? 0 : Number(m.oral || 0)),
      0,
    )
    const maximum = (entry.marks || []).reduce(
      (sum, m) => sum + Number(m.maxWritten || 0) + Number(m.maxOral || 0),
      0,
    )
    const percentage = maximum > 0 ? (total / maximum) * 100 : 0
    const grade = calculateGrade(percentage, gradeBands)

    return {
      ...entry,
      total,
      maximum,
      percentage,
      grade,
    }
  })

  const classAverage =
    computed.length > 0
      ? computed.reduce((sum, item) => sum + item.percentage, 0) / computed.length
      : 0

  const sorted = [...computed].sort((a, b) => b.total - a.total)
  const positionMap = new Map()

  sorted.forEach((item, index) => {
    if (index > 0 && item.total === sorted[index - 1].total) {
      positionMap.set(item.id, positionMap.get(sorted[index - 1].id))
    } else {
      positionMap.set(item.id, index + 1)
    }
  })

  return computed.map((item) => ({
    ...item,
    position: positionMap.get(item.id) || 1,
    classAverage,
  }))
}
