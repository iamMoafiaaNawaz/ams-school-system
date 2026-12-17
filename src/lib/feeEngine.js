/**
 * AMS Model School - Pure Fee Engine
 * Zero UI, zero storage, pure business logic module.
 * Source of truth for all fee calculations, sibling discounts,
 * arrears carry-forward, family payment distribution, and fee audits.
 */

export const DEFAULT_FEE_RATES = {
  Nursery: 1200, KG: 1200, PGJ: 1200, PGS: 1200, PGL: 1200,
  One: 1500, Two: 1500, Three: 1500, Four: 1500, Five: 1500,
  Six: 1500, Seven: 1500, Eight: 1800, Nine: 2000, Ten: 2000,
}

export const DEFAULT_CLASS_ORDER = [
  'Nursery', 'KG', 'PGJ', 'PGS', 'One', 'Two', 'Three', 'Four', 'Five',
  'Six', 'Seven', 'Eight', 'Nine', 'Ten',
]

export const DEFAULT_SETTINGS = {
  classOrder: DEFAULT_CLASS_ORDER,
  feeRates: DEFAULT_FEE_RATES,
  paperFundMonths: ['October', 'January', 'April'],
  paperFundRates: Object.fromEntries(DEFAULT_CLASS_ORDER.map((name) => [name, 500])),
  paperFundRate: 500,
  examFeeMonths: [],
  examFeeRates: Object.fromEntries(DEFAULT_CLASS_ORDER.map((name) => [name, 0])),
  examFeeRate: 0,
  siblingDiscountEnabled: true,
  siblingDiscountChild: 3,
  siblingDiscountPercent: 50,
  maxDiscountPercent: 100,
  noFeeStatuses: ['Orphan', 'Staff Child'],
  receiptCounter: 1,
}

const money = (v) => Math.max(0, Number(v) || 0)
const signedAmount = (v) => {
  const parsed = Number(v)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Natural alphanumeric comparator (e.g. 'A26002' before 'A26010')
 */
export function naturalCompare(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}

/**
 * Check if a student is categorized as 'No Fee' (Orphan, Staff Child, or explicit No Fee)
 */
export function isNoFeeStudent(student, settings = DEFAULT_SETTINGS) {
  if (!student) return false
  if (student.noFee === true) return true
  const exemption = String(
    student.exemptionStatus ||
    student.exemption_status ||
    student.feeCategory ||
    student.category ||
    student.status ||
    student.remarks ||
    student.feeRemarks ||
    ''
  ).trim()
  if (/^no\s*fee$/i.test(exemption)) return true
  if (/100\s*%|full\s*concession|free\s*education|concession\s*100|waived/i.test(exemption)) return true
  const list = settings?.noFeeStatuses || ['Orphan', 'Staff Child']
  if (list.some((status) => new RegExp(`^${status}$|${status}`, 'i').test(exemption))) return true
  if (student.isFullConcession === true) return true

  // 100% concession / discount (handles numbers and strings like "100" or "100%")
  const rawDiscount =
    student.discountPercent ??
    student.discount_percent ??
    student.discount ??
    student.concession ??
    student.concessionPercent ??
    student.feeConcession ??
    0
  const discount = typeof rawDiscount === 'string'
    ? parseFloat(rawDiscount.replace(/%/g, '').trim())
    : Number(rawDiscount)
  if (Number.isFinite(discount) && discount >= 100) return true

  return false
}

/**
 * Check if fee voucher can be printed for this student (and optionally month/account).
 * Eligible: Unpaid or Partial.
 * NOT eligible: Paid (already received in full) and No Fee.
 *
 * Supports:
 * - canPrintVoucher(student)
 * - canPrintVoucher(student, settings)
 * - canPrintVoucher(student, month, { bills, payments, settings, advanceCredits, account })
 * - canPrintVoucher(student, { month, bills, payments, settings, advanceCredits, account })
 */
export function canPrintVoucher(student, monthOrContext = DEFAULT_SETTINGS, maybeContext = undefined) {
  if (!student) return false

  let month = ''
  let context = {}

  if (typeof monthOrContext === 'string') {
    month = monthOrContext
    if (maybeContext && typeof maybeContext === 'object') {
      if ('noFeeStatuses' in maybeContext || 'feeRates' in maybeContext) {
        context = { settings: maybeContext }
      } else {
        context = maybeContext
      }
    }
  } else if (monthOrContext && typeof monthOrContext === 'object') {
    if ('noFeeStatuses' in monthOrContext || 'feeRates' in monthOrContext) {
      context = { settings: monthOrContext, ...(typeof maybeContext === 'object' ? maybeContext : {}) }
    } else {
      context = monthOrContext
      month = context.month || ''
    }
  }

  const settings = context.settings || DEFAULT_SETTINGS
  if (isNoFeeStudent(student, settings)) return false

  if (context.account) {
    const status = context.account.status || context.account.paymentStatus
    if (status === 'Paid' || status === 'No Fee' || context.account.noFee) return false
    if (status === 'Unpaid' || status === 'Partial') return true
  }

  if (context.bills !== undefined || context.payments !== undefined || context.bill !== undefined) {
    const account = resolveStudentMonthAccount({
      student,
      bill: context.bill,
      bills: context.bills,
      payments: context.payments,
      settings,
      month,
      advanceCredits: context.advanceCredits,
    })
    return !account.noFee && (account.status === 'Unpaid' || account.status === 'Partial')
  }

  if (context.status || context.paymentStatus) {
    const status = context.status || context.paymentStatus
    return status === 'Unpaid' || status === 'Partial'
  }

  const embeddedStatus = student.paymentStatus || student.accountStatus
  if (embeddedStatus === 'Paid' || embeddedStatus === 'No Fee') return false
  if (embeddedStatus === 'Unpaid' || embeddedStatus === 'Partial') return true

  return true
}

/**
 * Normalizes month to 'YYYY-MM' or 'MonthName'
 */
export function parseMonthName(month) {
  if (!month) return ''
  const str = String(month).trim()
  const match = str.match(/^(\d{4})-(\d{1,2})$/)
  if (match) {
    const d = new Date(Number(match[1]), Number(match[2]) - 1, 1)
    return new Intl.DateTimeFormat('en', { month: 'long' }).format(d)
  }
  return str.split(/[\s-]+/)[0]
}

export function normalizeMonth(value) {
  const text = String(value || '').trim()
  const yearMonth = text.match(/^(\d{4})-(\d{1,2})$/)
  if (yearMonth) return `${yearMonth[1]}-${yearMonth[2].padStart(2, '0')}`
  const parsed = new Date(`${text} 1`)
  return Number.isNaN(parsed.getTime())
    ? text
    : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`
}

export function nextMonthName(month) {
  if (!month) return ''
  const normalized = normalizeMonth(month)
  const ymMatch = normalized.match(/^(\d{4})-(\d{2})$/)
  const date = ymMatch
    ? new Date(Number(ymMatch[1]), Number(ymMatch[2]) - 1, 1)
    : new Date(`${month} 1`)
  if (Number.isNaN(date.getTime())) return month
  date.setMonth(date.getMonth() + 1)
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(date)
}

export function previousMonthName(month) {
  if (!month) return ''
  const normalized = normalizeMonth(month)
  const ymMatch = normalized.match(/^(\d{4})-(\d{2})$/)
  const date = ymMatch
    ? new Date(Number(ymMatch[1]), Number(ymMatch[2]) - 1, 1)
    : new Date(`${month} 1`)
  if (Number.isNaN(date.getTime())) return month
  date.setMonth(date.getMonth() - 1)
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(date)
}

export function lookupClassRate(ratesObj, className) {
  if (!ratesObj || typeof ratesObj !== 'object') return undefined
  const raw = String(className || '')
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (ratesObj[raw] !== undefined && ratesObj[raw] !== '') return ratesObj[raw]
  if (ratesObj[trimmed] !== undefined && ratesObj[trimmed] !== '') return ratesObj[trimmed]
  const lower = trimmed.toLowerCase()
  for (const key of Object.keys(ratesObj)) {
    if (String(key || '').trim().toLowerCase() === lower && ratesObj[key] !== undefined && ratesObj[key] !== '') {
      return ratesObj[key]
    }
  }
  return undefined
}

/**
 * Get effective fee schedule for a given month
 */
export function getEffectiveFeeSchedule(settings = DEFAULT_SETTINGS, month) {
  const history = [...(settings?.feeRateHistory || [])]
    .filter((entry) => entry.effectiveFrom && entry.feeRates)
    .sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)))
  const monthDate = normalizeMonth(month)
  const matching = history.filter((entry) => normalizeMonth(entry.effectiveFrom) <= monthDate).at(-1)
  return {
    ...(matching || {}),
    feeRates: {
      ...DEFAULT_FEE_RATES,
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

/**
 * Base tuition fee of student's class for the month.
 * Rule: The student record must NOT store its own class fee; it is looked up from Settings.
 */
export function getStudentTuition(student, settings = DEFAULT_SETTINGS, month) {
  if (isNoFeeStudent(student, settings) || student?.tuitionWaived === true) return 0
  const className = student?.className || student?.class || ''
  const schedule = getEffectiveFeeSchedule(settings, month)
  const rate =
    lookupClassRate(schedule.feeRates, className)
    ?? lookupClassRate(settings?.feeRates, className)
    ?? lookupClassRate(DEFAULT_FEE_RATES, className)
    ?? 0
  return money(rate)
}

/**
 * Sorts siblings by admission date ascending, then Reg. No. naturally
 */
export function sortSiblingsByAdmission(siblings = []) {
  return [...siblings].sort((a, b) => {
    const dateA = String(a.admissionDate || a.admission_date || '').trim()
    const dateB = String(b.admissionDate || b.admission_date || '').trim()
    if (dateA && dateB && dateA !== dateB) {
      return dateA.localeCompare(dateB)
    }
    const regA = String(a.regNo || a.reg_no || a.id || '')
    const regB = String(b.regNo || b.reg_no || b.id || '')
    return naturalCompare(regA, regB)
  })
}

/**
 * Calculate sibling and individual discounts on tuition.
 * Sibling discount: 3rd child of active family (ordered by admission date then Reg. No.)
 * gets configured sibling discount % (default 50%) on TUITION ONLY.
 */
export function calculateDiscounts(student, activeFamilyStudents = [], settings = DEFAULT_SETTINGS, tuition = 0) {
  if (isNoFeeStudent(student, settings) || tuition === 0) {
    return {
      discountPercent: 0,
      discountAmount: 0,
      isSiblingDiscount: false,
      siblingRank: 0,
      netTuition: 0,
    }
  }

  const baseTuition = money(tuition)
  const activeSiblings = sortSiblingsByAdmission(
    activeFamilyStudents.filter((s) => (s.status || 'Active') === 'Active')
  )
  const studentKey = String(student.id || student.regNo || '')
  const siblingIdx = activeSiblings.findIndex((s) => String(s.id || s.regNo || '') === studentKey)
  const siblingRank = siblingIdx >= 0 ? siblingIdx + 1 : 1

  const siblingTargetRank = Number(settings?.siblingDiscountChild ?? 3)
  const isSiblingDiscountEnabled = settings?.siblingDiscountEnabled !== false
  const isThirdChild = isSiblingDiscountEnabled && siblingRank === siblingTargetRank

  const rawStudentDiscount = student.discountPercent ?? student.discount_percent ?? student.concession ?? student.concessionPercent ?? student.discount ?? 0
  const studentDiscount = money(typeof rawStudentDiscount === 'string' ? parseFloat(rawStudentDiscount.replace(/%/g, '').trim()) : rawStudentDiscount)

  let discountPercent = 0
  let isSiblingDiscount = false

  if (student?.discountLocked === true) {
    discountPercent = studentDiscount
  } else if (isThirdChild) {
    const siblingPct = money(settings?.siblingDiscountPercent ?? 50)
    if (studentDiscount > siblingPct) {
      discountPercent = studentDiscount
      isSiblingDiscount = false
    } else {
      discountPercent = siblingPct
      isSiblingDiscount = true
    }
  } else {
    discountPercent = studentDiscount
  }

  const maxDiscount = money(settings?.maxDiscountPercent ?? 100)
  discountPercent = Math.min(discountPercent, maxDiscount)
  const discountAmount = Math.round(baseTuition * (discountPercent / 100))
  const netTuition = Math.max(0, baseTuition - discountAmount)

  return {
    discountPercent,
    discountAmount,
    isSiblingDiscount,
    siblingRank,
    netTuition,
  }
}

/**
 * Calculates Paper Fund, Exam Fee, and Other charges for a student in a month.
 * Paper fund and Exam fee are charged ONLY in ticked months.
 */
export function calculateAncillaryCharges(student, settings = DEFAULT_SETTINGS, month) {
  if (isNoFeeStudent(student, settings)) {
    return { paperFund: 0, examFee: 0, other: 0 }
  }

  const className = student?.className || student?.class || ''
  const schedule = getEffectiveFeeSchedule(settings, month)
  const monthName = parseMonthName(month).toLowerCase()

  const paperMonths = (settings?.paperFundMonths || []).map((m) => String(m).toLowerCase())
  const hasPaperFund = paperMonths.includes(monthName)
  const paperFund = hasPaperFund
    ? money(schedule.paperFundRates?.[className] ?? settings?.paperFundRates?.[className] ?? settings?.paperFundRate ?? 500)
    : 0

  const examMonths = (settings?.examFeeMonths || []).map((m) => String(m).toLowerCase())
  const hasExamFee = examMonths.includes(monthName)
  const examFee = hasExamFee
    ? money(schedule.examFeeRates?.[className] ?? settings?.examFeeRates?.[className] ?? settings?.examFeeRate ?? 0)
    : 0

  const other = money(student?.other ?? student?.otherFee ?? 0)

  return { paperFund, examFee, other }
}

/**
 * Pure calculation of a student's monthly bill.
 * TotalPayable = Charges + Arrears
 * Arrears(M) = max(0, TotalPayable(M-1) - Received(M-1))
 */
export function calculateStudentMonthlyBill(student, activeFamilyStudents = [], settings = DEFAULT_SETTINGS, month, options = {}) {
  const noFee = isNoFeeStudent(student, settings)
  const className = student?.className || student?.class || ''
  const regNo = String(student?.regNo || student?.id || '')
  const studentId = String(student?.id || regNo)
  const familyId = String(student?.familyId || '')

  if (noFee) {
    const openingArrears = money(options.openingArrears ?? options.previousRemaining ?? 0)
    return {
      studentId,
      regNo,
      name: student.name,
      className,
      familyId,
      month,
      tuition: 0,
      discountPercent: 0,
      discountAmount: 0,
      siblingDiscount: 0,
      isSiblingDiscount: false,
      netTuition: 0,
      paperFund: 0,
      examFee: 0,
      other: 0,
      charges: 0,
      arrears: openingArrears,
      totalPayable: openingArrears,
      alreadyReceived: 0,
      remaining: openingArrears,
      status: 'No Fee',
      noFee: true,
    }
  }

  const tuition = getStudentTuition(student, settings, month)
  const { discountPercent, discountAmount, isSiblingDiscount, siblingRank, netTuition } =
    calculateDiscounts(student, activeFamilyStudents, settings, tuition)
  const { paperFund, examFee, other } = calculateAncillaryCharges(student, settings, month)

  const charges = netTuition + paperFund + examFee + other

  // Arrears computation: from previousBill or openingArrears (supports negative advance credit carry-over)
  let arrears = 0
  if (options.previousBill) {
    const prevTotal = signedAmount(options.previousBill.totalPayable)
    const prevRecv = money(options.previousBill.received ?? options.previousBill.alreadyReceived)
    arrears = prevTotal < 0 ? prevTotal - prevRecv : Math.max(0, prevTotal - prevRecv)
  } else if (options.previousRemaining !== undefined) {
    arrears = signedAmount(options.previousRemaining)
  } else if (options.openingArrears !== undefined) {
    arrears = signedAmount(options.openingArrears)
  } else {
    arrears = signedAmount(student.previousRemaining ?? 0)
  }

  const grossNet = charges + arrears
  const advanceCredit = grossNet > 0 ? Math.min(grossNet, money(options.advanceCredit ?? 0)) : 0
  const totalPayable = grossNet - advanceCredit

  // Single source of truth for payments
  let alreadyReceived = 0
  if (Array.isArray(options.payments)) {
    alreadyReceived = options.payments
      .filter((p) => (String(p.studentId) === studentId || String(p.regNo) === regNo) && p.month === month)
      .reduce((sum, p) => sum + money(p.amount), 0)
  } else if (options.received !== undefined) {
    alreadyReceived = money(options.received)
  }

  const remaining = totalPayable < 0 ? totalPayable - alreadyReceived : Math.max(0, totalPayable - alreadyReceived)
  const excessAmount = totalPayable < 0 ? alreadyReceived : Math.max(0, alreadyReceived - totalPayable)
  const status = totalPayable < 0
    ? 'Paid'
    : remaining === 0 && (totalPayable > 0 || alreadyReceived > 0 || advanceCredit > 0 || arrears < 0)
    ? 'Paid'
    : alreadyReceived > 0
    ? 'Partial'
    : 'Unpaid'

  return {
    studentId,
    regNo,
    name: student.name,
    className,
    familyId,
    month,
    tuition,
    discountPercent,
    discountAmount,
    siblingDiscount: isSiblingDiscount ? discountAmount : 0,
    isSiblingDiscount,
    siblingRank,
    netTuition,
    paperFund,
    examFee,
    other,
    charges,
    arrears,
    advanceCredit,
    advanceCreditApplied: advanceCredit,
    totalPayable,
    alreadyReceived,
    remaining,
    excessAmount,
    isOverpaid: excessAmount > 0,
    status,
    noFee: false,
  }
}

/**
 * Derive account summary dynamically from bill and payments table.
 * All UI values (alreadyReceived, remaining, status) must be derived here.
 */
export function deriveStudentAccount(bill = {}, paymentsForStudentMonth = [], options = {}) {
  const b = bill || {}
  const noFee = Boolean(b.noFee) || (options.student ? isNoFeeStudent(options.student, options.settings) : false)
  const carriedForwardCredit = money(options.carriedForwardCredit ?? b.carriedForwardCredit ?? 0)
  const grossReceived = Array.isArray(paymentsForStudentMonth) && paymentsForStudentMonth.length > 0
    ? paymentsForStudentMonth.reduce((sum, p) => sum + money(p.amount), 0)
    : money(b.received ?? b.alreadyReceived ?? 0)
  const alreadyReceived = Math.max(0, grossReceived - carriedForwardCredit)

  if (noFee) {
    const excessAmount = alreadyReceived > 0 ? alreadyReceived : 0
    return {
      totalPayable: 0,
      charges: 0,
      arrears: 0,
      advanceCreditApplied: 0,
      carriedForwardCredit,
      grossReceived,
      alreadyReceived,
      received: alreadyReceived,
      remaining: 0,
      excessAmount,
      isOverpaid: excessAmount > 0,
      status: 'No Fee',
      paymentStatus: 'No Fee',
      noFee: true,
    }
  }

  const arrears = signedAmount(b.arrears)
  const rawCharges = b.charges !== undefined
    ? money(b.charges)
    : Math.max(0, money(b.tuition) - money(b.siblingDiscount ?? b.discountAmount))
      + money(b.paperFund) + money(b.examFee) + money(b.other ?? b.otherCharges)
  const billHasAdvanceCredit = b.advanceCreditApplied !== undefined || b.advanceCredit !== undefined
  const advanceCreditApplied = money(b.advanceCreditApplied ?? b.advanceCredit ?? options.advanceCreditApplied ?? 0)
  const basePayable = b.totalPayable !== undefined
    ? signedAmount(b.totalPayable)
    : (rawCharges + arrears - (billHasAdvanceCredit ? advanceCreditApplied : 0))
  const extraCreditToApply = billHasAdvanceCredit ? 0 : money(options.advanceCreditApplied ?? 0)
  const totalPayable = extraCreditToApply > 0
    ? (basePayable > 0 ? Math.max(0, basePayable - extraCreditToApply) : basePayable)
    : basePayable

  const remaining = totalPayable < 0 ? totalPayable - alreadyReceived : Math.max(0, totalPayable - alreadyReceived)
  const excessAmount = totalPayable < 0 ? alreadyReceived : Math.max(0, alreadyReceived - totalPayable)
  const status = totalPayable < 0
    ? 'Paid'
    : remaining === 0 && (totalPayable > 0 || alreadyReceived > 0 || advanceCreditApplied > 0)
    ? 'Paid'
    : alreadyReceived > 0
    ? 'Partial'
    : 'Unpaid'

  return {
    totalPayable,
    charges: rawCharges,
    arrears,
    advanceCreditApplied,
    carriedForwardCredit,
    grossReceived,
    alreadyReceived,
    received: alreadyReceived,
    remaining,
    excessAmount,
    isOverpaid: excessAmount > 0,
    status,
    paymentStatus: status,
    noFee: false,
  }
}

/**
 * Single cross-screen selector: resolves a student's complete account for a given month
 * directly from bills, payments, advanceCredits, and settings.
 */
export function resolveStudentMonthAccount({
  student,
  bill = null,
  bills = null,
  payments = null,
  settings = DEFAULT_SETTINGS,
  month = '',
  advanceCredits = [],
} = {}) {
  if (!student) {
    return deriveStudentAccount({}, [], { hasPaymentsArray: Array.isArray(payments) })
  }
  const sid = String(student.id ?? student.regNo ?? '')
  const sreg = String(student.regNo ?? student.id ?? '')

  let matchedBill = bill
  if (!matchedBill && bills) {
    if (typeof bills.get === 'function') {
      const candidate = bills.get(sid) || bills.get(sreg) || null
      if (candidate && (!month || !candidate.month || candidate.month === month)) {
        matchedBill = candidate
      }
    } else if (Array.isArray(bills)) {
      matchedBill = bills.find((b) =>
        (String(b.studentId) === sid || String(b.studentId) === sreg || String(b.regNo || '') === sreg) &&
        (!month || b.month === month)
      ) || null
    }
  }

  const hasPaymentsArray = Array.isArray(payments)
  const matchingPayments = hasPaymentsArray
    ? payments.filter((p) => {
        const matchesStudent =
          String(p.studentId || '') === sid ||
          String(p.regNo || '') === sid ||
          String(p.studentId || '') === sreg ||
          String(p.regNo || '') === sreg
        const matchesMonth = !month || p.month === month
        return matchesStudent && matchesMonth
      })
    : []

  const credits = Array.isArray(advanceCredits) ? advanceCredits : []
  const carriedForwardCredit = credits
    .filter((c) =>
      (String(c.studentId || '') === sid || String(c.regNo || '') === sreg) &&
      (!month || c.fromMonth === month)
    )
    .reduce((sum, c) => sum + money(c.amount), 0)
  const advanceCreditApplied = credits
    .filter((c) =>
      (String(c.studentId || '') === sid || String(c.regNo || '') === sreg) &&
      (!month || c.toMonth === month)
    )
    .reduce((sum, c) => sum + money(c.amount), 0)

  const noFee = isNoFeeStudent(student, settings) || Boolean(matchedBill?.noFee)
  const effectiveBill = matchedBill || {
    studentId: sid,
    regNo: sreg,
    month,
    noFee,
    tuition: noFee ? 0 : getStudentTuition(student, settings, month),
    totalPayable: noFee ? 0 : getStudentTuition(student, settings, month),
    charges: noFee ? 0 : getStudentTuition(student, settings, month),
    arrears: 0,
  }

  const derived = deriveStudentAccount(effectiveBill, matchingPayments, {
    student,
    settings,
    hasPaymentsArray,
    carriedForwardCredit,
    advanceCreditApplied,
  })

  const latestPaymentDate = matchingPayments.length
    ? matchingPayments[matchingPayments.length - 1].date
    : (matchedBill?.paymentDate || '')

  return {
    ...derived,
    studentId: sid,
    regNo: sreg,
    month,
    bill: matchedBill,
    payments: matchingPayments,
    paymentDate: latestPaymentDate,
  }
}

/**
 * Distribute a lump-sum family payment across eligible paying children:
 * Order:
 * 1. Oldest arrears first
 * 2. Current month charges in admission order
 *
 * Example: 3000 -> 500 A arrears, 2000 A charges, 500 B charges, 1500 B remaining.
 */
export function distributeFamilyPayment(familyMembersWithBills, totalPaymentAmount, options = {}) {
  const amountToDistribute = money(totalPaymentAmount)
  const payingMembers = familyMembersWithBills
    .filter((item) => !item.bill?.noFee && !isNoFeeStudent(item.student, options.settings))

  // Sort by admission order
  const sorted = sortSiblingsByAdmission(payingMembers.map((m) => m.student))
    .map((student) => payingMembers.find((m) => String(m.student.id || m.student.regNo) === String(student.id || student.regNo)))

  const totalDues = sorted.reduce((sum, item) => {
    const b = item.bill || {}
    const rem = b.remaining !== undefined
      ? money(b.remaining)
      : Math.max(0, money(b.totalPayable) - money(b.alreadyReceived ?? b.received ?? 0))
    return sum + rem
  }, 0)

  if (amountToDistribute > totalDues) {
    throw new Error(`Payment of Rs. ${amountToDistribute.toLocaleString()} exceeds family total remaining dues of Rs. ${totalDues.toLocaleString()}.`)
  }

  let unallocated = amountToDistribute
  const allocations = sorted.map((item) => {
    const student = item.student
    const bill = item.bill || {}
    const arrears = money(bill.arrears)
    const alreadyReceived = money(bill.alreadyReceived ?? bill.received ?? 0)
    const totalPayable = money(bill.totalPayable)
    // Derive current month charges: bill.charges if present, otherwise totalPayable minus arrears
    const charges = money(bill.charges ?? Math.max(0, totalPayable - arrears))

    // How much of arrears is already paid vs remaining
    const arrearsPaidAlready = Math.min(arrears, alreadyReceived)
    const arrearsUnpaid = Math.max(0, arrears - arrearsPaidAlready)

    // How much of charges is already paid vs remaining
    const chargesPaidAlready = Math.max(0, alreadyReceived - arrears)
    const chargesUnpaid = Math.max(0, charges - chargesPaidAlready)

    const remainingDues = Math.max(0, totalPayable - alreadyReceived)

    return {
      studentId: String(student.id || student.regNo),
      regNo: String(student.regNo || student.id),
      name: student.name,
      className: student.className,
      arrears,
      charges,
      arrearsUnpaid,
      chargesUnpaid,
      totalPayable,
      alreadyReceived,
      allocatedArrears: 0,
      allocatedCharges: 0,
      allocatedTotal: 0,
      finalReceived: alreadyReceived,
      remainingDues,
    }
  })

  // Phase 1: Distribute to oldest arrears first (in admission order)
  for (const item of allocations) {
    if (unallocated <= 0) break
    if (item.arrearsUnpaid > 0) {
      const take = Math.min(unallocated, item.arrearsUnpaid)
      item.allocatedArrears += take
      item.allocatedTotal += take
      unallocated -= take
    }
  }

  // Phase 2: Distribute to current month charges in admission order
  for (const item of allocations) {
    if (unallocated <= 0) break
    if (item.chargesUnpaid > 0) {
      const take = Math.min(unallocated, item.chargesUnpaid)
      item.allocatedCharges += take
      item.allocatedTotal += take
      unallocated -= take
    }
  }

  // Finalize totals & remaining dues
  for (const item of allocations) {
    item.finalReceived = item.alreadyReceived + item.allocatedTotal
    item.remainingDues = Math.max(0, item.totalPayable - item.finalReceived)
  }

  return {
    allocations,
    totalAllocated: amountToDistribute - unallocated,
    unallocated,
    totalRemainingFamilyDues: allocations.reduce((sum, a) => sum + a.remainingDues, 0),
  }
}

/**
 * Owner-only Fee Audit:
 * 1. Recalculates every student's bill from first principles and compares against saved bills.
 * 2. Checks for any overpayments (Received > Total payable) across saved bills and payments.
 */
export function auditBills(students = [], settings = DEFAULT_SETTINGS, savedBills = [], payments = [], month, advanceCredits = []) {
  const activeStudents = students.filter((s) => (s.status || 'Active') === 'Active')
  const familyGroups = new Map()

  for (const s of activeStudents) {
    const fid = String(s.familyId || s.fatherName || 'unknown')
    if (!familyGroups.has(fid)) familyGroups.set(fid, [])
    familyGroups.get(fid).push(s)
  }

  const discrepancies = []
  const overpayments = []
  const seenOverpaymentKeys = new Set()
  let verifiedCount = 0

  for (const student of activeStudents) {
    const fid = String(student.familyId || student.fatherName || 'unknown')
    const siblings = familyGroups.get(fid) || [student]

    // Find saved bill for target month
    const savedBill = savedBills.find(
      (b) => (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === month
    )

    // Recompute previous month arrears from payments
    const previousDate = new Date(`${month} 1`)
    previousDate.setMonth(previousDate.getMonth() - 1)
    const previousMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(previousDate)
    const prevBill = savedBills.find(
      (b) => (String(b.studentId) === String(student.id) || String(b.studentId) === String(student.regNo)) && b.month === previousMonth
    )
    const prevCreditsApplied = (advanceCredits || [])
      .filter((c) => (String(c.studentId || '') === String(student.id) || String(c.regNo || '') === String(student.regNo)) && c.toMonth === month)
      .reduce((s, c) => s + money(c.amount), 0)

    const expectedBill = calculateStudentMonthlyBill(student, siblings, settings, month, {
      previousBill: prevBill,
      payments,
      advanceCredit: prevCreditsApplied,
    })

    // Check overpayment for target month using single source of truth
    const resolvedCurrent = resolveStudentMonthAccount({
      student,
      bill: savedBill || expectedBill,
      payments,
      settings,
      month,
      advanceCredits,
    })

    if (resolvedCurrent.excessAmount > 0) {
      const key = `${student.id}|${month}`
      seenOverpaymentKeys.add(key)
      overpayments.push({
        id: key,
        studentId: String(student.id),
        regNo: String(student.regNo || student.id),
        name: student.name,
        className: student.className,
        fatherName: student.fatherName || '',
        familyId: student.familyId || '',
        month,
        totalPayable: resolvedCurrent.totalPayable,
        received: resolvedCurrent.alreadyReceived,
        grossReceived: resolvedCurrent.grossReceived,
        excessAmount: resolvedCurrent.excessAmount,
        payments: resolvedCurrent.payments,
      })
    }

    if (!savedBill) {
      discrepancies.push({
        studentId: student.id,
        regNo: student.regNo,
        name: student.name,
        issue: 'Missing bill in saved state',
        expected: expectedBill.totalPayable,
        saved: null,
        difference: expectedBill.totalPayable,
      })
      continue
    }

    const savedPayable = money(savedBill.totalPayable)
    const savedCharges = money(savedBill.charges ?? (savedBill.tuition - (savedBill.siblingDiscount || 0) + (savedBill.paperFund || 0) + (savedBill.examFee || 0) + (savedBill.other || 0)))

    const payableMatch = savedPayable === expectedBill.totalPayable
    const chargesMatch = Math.abs(savedCharges - expectedBill.charges) <= 1

    if (payableMatch && chargesMatch) {
      verifiedCount += 1
    } else {
      discrepancies.push({
        studentId: student.id,
        regNo: student.regNo,
        name: student.name,
        className: student.className,
        issue: 'Total payable or charges mismatch',
        expectedTotal: expectedBill.totalPayable,
        savedTotal: savedPayable,
        expectedCharges: expectedBill.charges,
        savedCharges,
        difference: Math.abs(savedPayable - expectedBill.totalPayable),
      })
    }
  }

  // Also check any other months in savedBills or payments for overpayments so none slip through!
  const extraMonthPairs = new Map()
  for (const b of savedBills || []) {
    if (b.month) extraMonthPairs.set(`${b.studentId}|${b.month}`, { studentId: String(b.studentId), month: b.month, bill: b })
  }
  for (const p of payments || []) {
    const sid = String(p.studentId || p.regNo || '')
    if (sid && p.month && !extraMonthPairs.has(`${sid}|${p.month}`)) {
      extraMonthPairs.set(`${sid}|${p.month}`, { studentId: sid, month: p.month, bill: null })
    }
  }
  for (const [key, item] of extraMonthPairs.entries()) {
    const student = students.find((s) => String(s.id) === item.studentId || String(s.regNo) === item.studentId)
    if (!student) continue
    const canonicalKey = `${student.id}|${item.month}`
    if (seenOverpaymentKeys.has(canonicalKey)) continue
    const resolved = resolveStudentMonthAccount({
      student,
      bill: item.bill,
      bills: savedBills,
      payments,
      settings,
      month: item.month,
      advanceCredits,
    })
    if (resolved.excessAmount > 0) {
      seenOverpaymentKeys.add(canonicalKey)
      overpayments.push({
        id: canonicalKey,
        studentId: String(student.id),
        regNo: String(student.regNo || student.id),
        name: student.name,
        className: student.className,
        fatherName: student.fatherName || '',
        familyId: student.familyId || '',
        month: item.month,
        totalPayable: resolved.totalPayable,
        received: resolved.alreadyReceived,
        grossReceived: resolved.grossReceived,
        excessAmount: resolved.excessAmount,
        payments: resolved.payments,
      })
    }
  }

  const matches = discrepancies.length === 0 && overpayments.length === 0
  let message = `All fees verified: ${verifiedCount} of ${activeStudents.length} students match the fee engine rules`
  if (!matches) {
    const parts = []
    if (discrepancies.length) parts.push(`${discrepancies.length} discrepancy(ies)`)
    if (overpayments.length) parts.push(`${overpayments.length} overpayment(s)`)
    message = `Fee audit found ${parts.join(' and ')} out of ${activeStudents.length} students`
  }

  return {
    verifiedCount,
    totalCount: activeStudents.length,
    matches,
    message,
    discrepancies,
    overpayments,
  }
}
