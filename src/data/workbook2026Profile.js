/**
 * AMS Model School — 2026 Active Integration Profile & Schema Hooks
 *
 * Prepared for workbooks matching the multi-year "Nov 2026.xlsx" structure:
 *   - Included Active Master: "2026" (active students, families, Prv Year Arrs, MAR..FEB monthly columns, Next Year Arrs)
 *   - Included Fee Reference:  "Fee Entry" (Nov 2026 collection/entry reference aligned to 2026 students without duplicating students)
 *   - Included Exam Results:   "Result Guazette" (2026 student subject marks, out-of-800 totals, grades, positions, remarks, promoted class)
 *   - Excluded Sheets:         "2025", "2024", "2023" (historical years) and "Fee", "Class Result", "Class Position Calc" (helper/summary tabs)
 *
 * Attach your workbook later via Excel Import (or invoke `parseFullWorkbook(buffer, { importScope: 'active_2026', hooks })`)
 * and override any hook/column alias below if the final file uses custom header labels.
 */

export const IMPORT_SCOPE = {
  ACTIVE_2026: 'active_2026',
  ALL_YEARS: 'all_years',
}

export const ACTIVE_2026_CONFIG = {
  targetYear: 2026,
  sessionLabel: '2026-27',
  classes: [
    'PGJ', 'PGS', 'Nursery', 'KG',
    'One', 'Two', 'Three', 'Four', 'Five',
    'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  ],
  feeEntryDefaultMonth: 'November 2026',
  feeEntryReferenceDate: '2026-11-20',
  gazetteMaxTotalMarks: 800,
  academicMonthsOrder: [
    'March 2026',
    'April 2026',
    'May 2026',
    'June 2026',
    'July 2026',
    'August 2026',
    'September 2026',
    'October 2026',
    'November 2026',
    'December 2026',
    'January 2027',
    'February 2027',
  ],
  monthSubColumns: ['arrears', 'fee', 'total', 'received', 'date', 'comment'],
  excludedHelperSheetRegex: /^(?:fee|class\s*results?|class\s*position\s*calc(?:ulation)?|position\s*calc(?:ulation)?|summary|read\s*me|instructions?|notes?|settings|overview)$/i,
  historicalYearSheetRegex: /^(?:session\s*|year\s*|fy\s*)?(20(?:1\d|2[0-5]))(?:\s*[-–/]\s*(?:20)?\d{2})?$/i,
  activeYearSheetRegex: /^(?:session\s*|year\s*|fy\s*)?2026(?:\s*[-–/]\s*(?:20)?27)?$/i,
  feeEntrySheetRegex: /^(?:fee\s*entry|nov(?:ember)?\s*2026\s*fee\s*entry)$/i,
  resultGazetteSheetRegex: /^(?:result\s*gazz?ett?e?|result\s*gu?azz?ett?e?|gazz?ett?e?|gu?azz?ett?e?)$/i,
  separatorHeaderRegex: /^(?:column\s*\d+|[-|_.*•/\\]+)$/i,
}

export const ACTIVE_2026_COLUMN_HOOKS = {
  studentMasterAliases: {
    status: ['status', 'enrolment', 'enrollment', 'state', 'active'],
    regNo: ['regno', 'reg. no.', 'reg no', 'registrationno', 'registrationnumber', 'registration no', 'reg#', 'regdno'],
    name: ['name', 'studentname', 'student name', "student's name", 'name of student'],
    sex: ['gender', 'sex', 'mf'],
    fatherName: ["father's name", 'father name', 'fathersname', 'fathername', 'father'],
    familyId: ['family id', 'familyid', 'family_id', 'fam id', 'fid'],
    className: ['class', 'classname', 'current class', 'adm class'],
    nextClass: ['next class', 'nextclass', 'promoted class', 'promotedclass', 'promoted to', 'next cls'],
    monthlyFee: ['fee', 'class fee', 'tuition', 'tuition fee', 'monthly fee', 'base fee'],
    discountPercent: ['discount', 'discount %', 'discountpercent', 'concession', 'concession %'],
    discountAmount: ['discount amt', 'discount amount', 'discountamount', 'concession amt', 'less'],
    finalFee: ['final fee', 'finalfee', 'net fee', 'netfee', 'payable fee', 'after discount'],
    previousYearArrears: ['prv year arrs', 'prvyeararrs', 'prev year arrs', 'previous year arrears', 'prv year arrears', 'prev arrears'],
    nextYearArrears: ['next year arrs', 'nextyeararrs', 'next year arrears', 'closing arrears', 'closing bal'],
  },
  feeEntryAliases: {
    date: ['date', 'entry date', 'payment date', 'receipt date', 'paid date'],
    month: ['month', 'fee month', 'billing month', 'for month', 'period'],
    regNo: ['reg no', 'reg. no.', 'registration number', 'student id'],
    familyId: ['family id', 'familyid', 'fid'],
    name: ['name', 'student name'],
    fatherName: ["father's name", 'father name', 'father'],
    className: ['class', 'classname'],
    received: ['received', 'paid', 'amount received', 'collection', 'deposit', 'amount'],
    arrears: ['arrears', 'prv arrears', 'balance bf'],
    totalPayable: ['total', 'total payable', 'net payable', 'payable'],
    comment: ['comment', 'comments', 'remarks', 'note', 'notes'],
  },
  gazetteSummaryAliases: {
    totalObtained: ['total', 'total marks', 'obtained', 'obtained marks', 'total obtained', 'grand total'],
    maxTotal: ['max marks', 'total out of', 'out of', 'full marks'],
    percentage: ['percentage', 'percent', '%age', '%', 'overall %', 'total %'],
    grade: ['grade', 'grd'],
    classPosition: ['position', 'class position', 'pos', 'rank', 'class rank'],
    remarks: ['remarks', 'result', 'pass/fail', 'status'],
    promotedClass: ['promoted class', 'next class', 'promoted to', 'promoted'],
  },
}

/**
 * Default extensible lifecycle hooks for "Nov 2026.xlsx"-style multi-sheet workbooks.
 * Callers can pass overrides into `parseFullWorkbook(buffer, { hooks: { ... } })`
 * once the real Excel file is attached without modifying core parsing code.
 */
export function createWorkbook2026Hooks(overrides = {}) {
  return {
    shouldExcludeSheet: (sheetName) => {
      const trimmed = String(sheetName || '').trim()
      return ACTIVE_2026_CONFIG.historicalYearSheetRegex.test(trimmed)
        || ACTIVE_2026_CONFIG.excludedHelperSheetRegex.test(trimmed)
    },
    shouldKeepStudentRow: (student) => {
      const raw = String(student?.status || '').trim()
      if (!raw) return true
      return !/(?:left|withdraw|struck\s*off|slc|dropout|inactive|passed\s*out)/i.test(raw)
    },
    afterParse2026Student: (student) => student,
    afterParseFeeEntryRow: (entry) => entry,
    afterParseGazetteSummary: (summary) => summary,
    ...overrides,
  }
}

/**
 * Detects whether an inspected workbook matches the "2026 Active Master + Fee Entry + Result Guazette + Historical Tabs" architecture.
 */
export function detectActive2026WorkbookProfile({ sheetNames = [], sheetHeaders = {}, sheetMappings = {} } = {}) {
  const has2026Sheet = sheetNames.some((n) => ACTIVE_2026_CONFIG.activeYearSheetRegex.test(String(n || '').trim()))
  if (!has2026Sheet) return false

  const sheet2026Name = sheetNames.find((n) => ACTIVE_2026_CONFIG.activeYearSheetRegex.test(String(n || '').trim()))
  const headers2026 = (sheetHeaders[sheet2026Name] || []).map((h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
  const mapping2026 = sheetMappings[sheet2026Name] || {}

  const hasMasterIdentity = Boolean(
    (mapping2026.name || headers2026.includes('name'))
    && (
      mapping2026.familyId
      || mapping2026.regNo
      || mapping2026.status
      || headers2026.some((h) => /prvyeararr|nextyeararr|nextclass|finalfee|familyid|regno|gender/.test(h))
    ),
  )

  const hasExcludedHelpersOrOlderYears = sheetNames.some((n) => {
    const t = String(n || '').trim()
    return ACTIVE_2026_CONFIG.historicalYearSheetRegex.test(t)
      || /^(?:fee|class\s*position\s*calc(?:ulation)?)$/i.test(t)
  })

  return Boolean(hasMasterIdentity)
}
