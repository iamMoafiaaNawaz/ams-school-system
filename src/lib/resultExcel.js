import * as XLSX from 'xlsx-js-style'
import { calculateClassResults } from './fees.js'
import { naturalCompare } from './feeEngine.js'

// Coordinated color palettes for subjects to make the sheet visually rich & professional
const SUBJECT_PALETTES = [
  { header: '3730A3', sub: 'EEF2FF', text: '1E1B4B' }, // Indigo (English)
  { header: '065F46', sub: 'ECFDF5', text: '064E3B' }, // Emerald (Math)
  { header: '5B21B6', sub: 'F5F3FF', text: '3B0764' }, // Purple (Urdu)
  { header: '115E59', sub: 'F0FDFA', text: '134E4A' }, // Teal (Islamiyat)
  { header: '0369A1', sub: 'F0F9FF', text: '0C4A6E' }, // Sky Blue (Science)
  { header: 'B45309', sub: 'FFFBEB', text: '78350F' }, // Amber (Social Studies)
  { header: '475569', sub: 'F1F5F9', text: '0F172A' }, // Slate (Extra 1)
  { header: '64748B', sub: 'F8FAFC', text: '1E293B' }, // Slate Light (Extra 2)
]

const CELL_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

const HEADER_BORDER = {
  top: { style: 'medium', color: { rgb: '0F172A' } },
  bottom: { style: 'medium', color: { rgb: '0F172A' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

export function generateClassResultWorkbook({
  state,
  className = 'Class 1',
  term = 'First Term',
  session = '2026-27',
  oralMarksEnabled: explicitOralEnabled,
}) {
  const settings = state?.settings || {}
  const allStudents = state?.students || []
  const classStudents = className === 'All Classes'
    ? allStudents.filter((s) => s.status !== 'Passed').sort((a, b) => naturalCompare(a.regNo, b.regNo))
    : allStudents.filter((s) => s.className === className && s.status !== 'Passed').sort((a, b) => naturalCompare(a.regNo, b.regNo))

  const defaultSubs = [
    { subject: 'English', maxWritten: 100, maxOral: 50 },
    { subject: 'Mathematics', maxWritten: 100, maxOral: 50 },
    { subject: 'Urdu', maxWritten: 100, maxOral: 50 },
    { subject: 'Islamic Studies', maxWritten: 100, maxOral: 50 },
    { subject: 'Science', maxWritten: 100, maxOral: 50 },
    { subject: 'Social Studies', maxWritten: 100, maxOral: 50 },
  ]

  const baseSubjects = className === 'All Classes'
    ? defaultSubs
    : (settings.subjectsByClass?.[className] || defaultSubs)

  // Find any extra subjects already in state.marks for this class & term
  const classStudentIds = new Set(classStudents.map((s) => String(s.id)))
  const classMarks = (state?.marks || []).filter(
    (m) => m.term === term && String(m.session || session) === session && (className === 'All Classes' || m.className === className || classStudentIds.has(String(m.studentId)))
  )

  const distinctMarkSubjects = new Set(classMarks.map((m) => m.subject).filter(Boolean))
  const subjects = [...baseSubjects]
  for (const sName of distinctMarkSubjects) {
    if (!subjects.some((s) => s.subject.toLowerCase() === sName.toLowerCase())) {
      const sampleMark = classMarks.find((m) => m.subject === sName)
      subjects.push({
        subject: sName,
        maxWritten: sampleMark?.maxWritten || 100,
        maxOral: sampleMark?.maxOral || 0,
      })
    }
  }

  const oralMarksEnabledByClass = settings.oralMarksEnabledByClass || {}
  const hasMarksWithOral = classMarks.some((m) => Number(m.oral || 0) > 0)
  const oralMarksEnabled = explicitOralEnabled !== undefined
    ? explicitOralEnabled
    : (className !== 'All Classes'
        ? (oralMarksEnabledByClass[className] ?? (hasMarksWithOral || false))
        : true)

  // Pre-calculate live results if marks exist
  const studentResults = calculateClassResults(
    classStudents.map((student) => ({
      id: student.id,
      student,
      marks: subjects.map((subj) => {
        const found = classMarks.find(
          (m) => String(m.studentId) === String(student.id) && m.subject === subj.subject
        )
        const hasOral = oralMarksEnabled && (subj.maxOral > 0 || subj.maxOral === undefined)
        return {
          subject: subj.subject,
          written: Number(found?.written || 0),
          oral: hasOral ? Number(found?.oral || 0) : 0,
          maxWritten: Number(subj.maxWritten),
          maxOral: hasOral ? Number(subj.maxOral || 50) : 0,
          absent: Boolean(found?.absent),
        }
      }),
    })),
    settings.grades,
    settings.absentRule,
    {
      overallPassPercentage: settings.passPercentage,
      failedStudentsGetPosition: settings.failedStudentsGetPosition,
      defaultSubjectPassPercent: settings.subjectPassPercentage ?? 33,
    }
  )

  // Build the Array of Arrays (aoa)
  const aoa = []

  // Row 0: School Banner
  aoa.push(['AMS MODEL SCHOOL — EXAMINATION RESULT & MARKS ENTRY REGISTER'])

  // Row 1: Class, Term, and Subject summary info bar
  aoa.push([`Class: ${className}   |   Examination Term: ${term}   |   Session: ${session}   |   Enrolled Students: ${classStudents.length}   |   Configured Subjects: ${subjects.length}`])

  // Row 2: Clear user guide / instructions
  aoa.push(['HIDAYAT: Row 4 mein subjects define hain. Neechay student rows mein Written aur Oral marks enter karein. Naya subject add karne ke liye Column mein naye subject ka naam likhein. Total Marks, Percentage, Grade aur Position system khud bakhud calculate karega!'])

  // Row 3: Dedicated SUBJECTS Row (User requested: "her class ka liay subjects ki alag row ho jo upar define karay teacher")
  const subjectRow = ['Reg. No.', 'Roll No.', 'Student Name', 'Father Name', 'Class']
  const componentRow = ['', '', '', '', '']
  const colWidths = [
    { wch: 14 }, // Reg. No.
    { wch: 10 }, // Roll No.
    { wch: 24 }, // Student Name
    { wch: 22 }, // Father Name
    { wch: 12 }, // Class
  ]
  const merges = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } }, // Will update end col after building row
    { s: { r: 1, c: 0 }, e: { r: 1, c: 0 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 0 } },
    { s: { r: 3, c: 0 }, e: { r: 4, c: 0 } }, // Merge Reg. No. vertically
    { s: { r: 3, c: 1 }, e: { r: 4, c: 1 } }, // Merge Roll No. vertically
    { s: { r: 3, c: 2 }, e: { r: 4, c: 2 } }, // Merge Student Name vertically
    { s: { r: 3, c: 3 }, e: { r: 4, c: 3 } }, // Merge Father Name vertically
    { s: { r: 3, c: 4 }, e: { r: 4, c: 4 } }, // Merge Class vertically
  ]

  const subjectColMap = [] // [{ subj, isOral, colIdx, palette }]

  subjects.forEach((subj, idx) => {
    const palette = SUBJECT_PALETTES[idx % SUBJECT_PALETTES.length]
    const hasOral = oralMarksEnabled && (subj.maxOral > 0 || subj.maxOral === undefined)
    const startCol = subjectRow.length

    subjectRow.push(subj.subject)
    componentRow.push(`Written (Max: ${subj.maxWritten || 100})`)
    colWidths.push({ wch: 16 })
    subjectColMap.push({ subject: subj.subject, isOral: false, maxWritten: subj.maxWritten || 100, maxOral: hasOral ? (subj.maxOral || 50) : 0, palette })

    if (hasOral) {
      subjectRow.push(subj.subject)
      componentRow.push(`Oral (Max: ${subj.maxOral || 50})`)
      colWidths.push({ wch: 15 })
      subjectColMap.push({ subject: subj.subject, isOral: true, maxWritten: subj.maxWritten || 100, maxOral: subj.maxOral || 50, palette })
      merges.push({ s: { r: 3, c: startCol }, e: { r: 3, c: startCol + 1 } })
    }
  })

  // Add 1 optional blank customizable slot for teacher to define any new subject right away
  const newSubjCol = subjectRow.length
  const newSubjPalette = SUBJECT_PALETTES[6]
  if (oralMarksEnabled) {
    subjectRow.push('[New Subject 1]', '[New Subject 1]')
    componentRow.push('Written (Max: 100)', 'Oral (Max: 50)')
    colWidths.push({ wch: 16 }, { wch: 15 })
    merges.push({ s: { r: 3, c: newSubjCol }, e: { r: 3, c: newSubjCol + 1 } })
    subjectColMap.push(
      { subject: '[New Subject 1]', isOral: false, maxWritten: 100, maxOral: 50, palette: newSubjPalette, isPlaceholder: true },
      { subject: '[New Subject 1]', isOral: true, maxWritten: 100, maxOral: 50, palette: newSubjPalette, isPlaceholder: true }
    )
  } else {
    subjectRow.push('[New Subject 1]')
    componentRow.push('Written (Max: 100)')
    colWidths.push({ wch: 16 })
    subjectColMap.push(
      { subject: '[New Subject 1]', isOral: false, maxWritten: 100, maxOral: 0, palette: newSubjPalette, isPlaceholder: true }
    )
  }

  // Add System-Calculated Output Columns
  const calcStartCol = subjectRow.length
  const calcCols = ['Total Marks', 'Obtained Marks', 'Percentage (%)', 'Grade', 'Position']
  calcCols.forEach((title, idx) => {
    subjectRow.push(title)
    componentRow.push('Auto Computed')
    colWidths.push({ wch: 15 })
    merges.push({ s: { r: 3, c: calcStartCol + idx }, e: { r: 4, c: calcStartCol + idx } })
  })

  // Update top banner merges across all columns
  const lastColIdx = subjectRow.length - 1
  merges[0].e.c = lastColIdx
  merges[1].e.c = lastColIdx
  merges[2].e.c = lastColIdx

  aoa.push(subjectRow)
  aoa.push(componentRow)

  // Row 5+: Enrolled Student Data Rows
  classStudents.forEach((student) => {
    const res = studentResults.find((r) => String(r.id) === String(student.id))
    const hasAnyMarks = classMarks.some((m) => String(m.studentId) === String(student.id))

    const row = [
      student.regNo || '',
      student.rollNo || '',
      student.name || '',
      student.fatherName || '',
      student.className || className,
    ]

    // Fill each subject's written and oral marks
    subjectColMap.forEach((col) => {
      if (col.isPlaceholder) {
        row.push('')
        return
      }
      const mark = classMarks.find(
        (m) => String(m.studentId) === String(student.id) && m.subject === col.subject
      )
      if (!mark) {
        row.push('')
      } else {
        row.push(col.isOral ? (mark.oral ?? '') : (mark.written ?? ''))
      }
    })

    // Calculated summary columns
    if (hasAnyMarks && res) {
      row.push(
        res.maximum || 0,
        res.total || 0,
        res.percentage ? `${res.percentage.toFixed(1)}%` : '0%',
        res.grade || '—',
        res.position ? `${res.position}` : '—'
      )
    } else {
      const maxSubTotal = subjects.reduce((sum, s) => sum + Number(s.maxWritten || 0) + Number(s.maxOral || 0), 0)
      row.push(maxSubTotal, '', '', '', '')
    }

    aoa.push(row)
  })

  // Create Worksheet
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!merges'] = merges
  ws['!cols'] = colWidths
  ws['!rows'] = [
    { hpt: 34 }, // Row 1 (Banner)
    { hpt: 24 }, // Row 2 (Info)
    { hpt: 22 }, // Row 3 (Instructions)
    { hpt: 26 }, // Row 4 (Subjects Row)
    { hpt: 22 }, // Row 5 (Components Row)
    ...Array(classStudents.length).fill({ hpt: 20 }), // Data rows
  ]

  // Apply Rich Colors & Visual Styling via xlsx-js-style
  // Top Banner (Row 0)
  for (let c = 0; c <= lastColIdx; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c })
    if (!ws[addr]) ws[addr] = { t: 's', v: '' }
    ws[addr].s = {
      fill: { fgColor: { rgb: '1E3A8A' } }, // Deep Royal Navy Blue
      font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    }
  }

  // Info Bar (Row 1)
  for (let c = 0; c <= lastColIdx; c++) {
    const addr = XLSX.utils.encode_cell({ r: 1, c })
    if (!ws[addr]) ws[addr] = { t: 's', v: '' }
    ws[addr].s = {
      fill: { fgColor: { rgb: 'E0E7FF' } }, // Soft Indigo
      font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '1E1B4B' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    }
  }

  // Instructions Note (Row 2)
  for (let c = 0; c <= lastColIdx; c++) {
    const addr = XLSX.utils.encode_cell({ r: 2, c })
    if (!ws[addr]) ws[addr] = { t: 's', v: '' }
    ws[addr].s = {
      fill: { fgColor: { rgb: 'FEF3C7' } }, // Light Gold
      font: { name: 'Calibri', sz: 9.5, italic: true, bold: false, color: { rgb: '92400E' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    }
  }

  // Row 3 & 4 (Table Headers)
  // Student Profile Columns (Cols 0-4)
  for (let r = 3; r <= 4; r++) {
    for (let c = 0; c < 5; c++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      if (!ws[addr]) ws[addr] = { t: 's', v: '' }
      ws[addr].s = {
        fill: { fgColor: { rgb: '1E293B' } }, // Dark Slate
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: HEADER_BORDER,
      }
    }
  }

  // Subject Columns
  subjectColMap.forEach((col, idx) => {
    const c = 5 + idx
    const subjAddr = XLSX.utils.encode_cell({ r: 3, c })
    if (!ws[subjAddr]) ws[subjAddr] = { t: 's', v: '' }
    ws[subjAddr].s = {
      fill: { fgColor: { rgb: col.palette.header } },
      font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: HEADER_BORDER,
    }

    const compAddr = XLSX.utils.encode_cell({ r: 4, c })
    if (!ws[compAddr]) ws[compAddr] = { t: 's', v: '' }
    ws[compAddr].s = {
      fill: { fgColor: { rgb: col.palette.sub } },
      font: { name: 'Calibri', sz: 9.5, bold: true, color: { rgb: col.palette.text } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: HEADER_BORDER,
    }
  })

  // Calculated Summary Columns Header
  calcCols.forEach((_, idx) => {
    const c = calcStartCol + idx
    for (let r = 3; r <= 4; r++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      if (!ws[addr]) ws[addr] = { t: 's', v: '' }
      ws[addr].s = {
        fill: { fgColor: { rgb: '0F172A' } }, // Very dark navy
        font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: HEADER_BORDER,
      }
    }
  })

  // Student Data Rows (Row 5+)
  for (let r = 5; r < aoa.length; r++) {
    const isEven = (r - 5) % 2 === 0
    const rowBg = isEven ? 'FFFFFF' : 'F8FAFC' // Zebra striping

    for (let c = 0; c <= lastColIdx; c++) {
      const addr = XLSX.utils.encode_cell({ r, c })
      if (!ws[addr]) ws[addr] = { t: 's', v: '' }

      // Custom highlight for calculated columns
      const isCalcCol = c >= calcStartCol
      const cellBg = isCalcCol ? 'F0FDF4' : rowBg
      const isStudentText = c === 2 || c === 3 // Name & Father Name

      ws[addr].s = {
        fill: { fgColor: { rgb: cellBg } },
        font: {
          name: 'Calibri',
          sz: 10,
          bold: c === 0 || c === 2 || isCalcCol,
          color: { rgb: isCalcCol ? '14532D' : '0F172A' },
        },
        alignment: {
          horizontal: isStudentText ? 'left' : 'center',
          vertical: 'center',
        },
        border: CELL_BORDER,
      }
    }
  }

  const sheetTitle = (className === 'All Classes' ? 'All Classes' : className).replace(/[\\/?*[\]]/g, '_')
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle)

  return wb
}

export function downloadClassResultExcel(params) {
  const wb = generateClassResultWorkbook(params)
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const cleanClass = (params.className || 'Class').replace(/\s+/g, '_')
  const cleanTerm = (params.term || 'Term').replace(/\s+/g, '_')
  link.href = url
  link.download = `AMS_${cleanClass}_${cleanTerm}_Marks.xlsx`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
