import * as XLSX from 'xlsx'
import { calculateClassResults } from './fees.js'
import { naturalCompare } from './feeEngine.js'

export function generateClassResultWorkbook({
  state,
  className = 'Class 1',
  term = 'First Term',
  session = '2026-27',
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

  const subjects = className === 'All Classes'
    ? defaultSubs
    : (settings.subjectsByClass?.[className] || defaultSubs)

  // Get existing marks
  const classStudentIds = new Set(classStudents.map((s) => String(s.id)))
  const classMarks = (state?.marks || []).filter(
    (m) => m.term === term && String(m.session || session) === session && (className === 'All Classes' || m.className === className || classStudentIds.has(String(m.studentId)))
  )

  // Compute results if any marks exist
  const studentResults = calculateClassResults(
    classStudents.map((student) => ({
      id: student.id,
      student,
      marks: subjects.map((subj) => {
        const found = classMarks.find(
          (m) => String(m.studentId) === String(student.id) && m.subject === subj.subject
        )
        return {
          subject: subj.subject,
          written: Number(found?.written || 0),
          oral: Number(found?.oral || 0),
          maxWritten: Number(subj.maxWritten),
          maxOral: Number(subj.maxOral),
          absent: Boolean(found?.absent),
        }
      }),
    })),
    settings.grades,
    settings.absentRule
  )

  const subjectListSummary = subjects
    .map((s) => `${s.subject} (Written:${s.maxWritten}${s.maxOral ? `, Oral:${s.maxOral}` : ''})`)
    .join(', ')

  const aoa = [
    ['AMS Model School — Examination Result Gazette & Marks Entry Sheet'],
    [`Class: ${className}`, `Term: ${term}`, `Academic Session: ${session}`, `Total Students: ${classStudents.length}`, `Total Subjects: ${subjects.length}`],
    [`Configured Subjects (${subjects.length}): ${subjectListSummary}`],
    ['Instructions: Enter student marks in Written and Oral columns. Extra subject columns can be added if needed. Percentage, Grade, and Position are calculated automatically by the system upon viewing or importing.'],
    [], // empty spacer row
  ]

  // Table headers
  const headerRow = [
    'Reg. No.',
    'Roll No.',
    'Student Name',
    'Father Name',
    'Class',
  ]

  subjects.forEach((subj) => {
    headerRow.push(`${subj.subject} Written`)
    if (subj.maxOral > 0 || subj.maxOral === undefined) {
      headerRow.push(`${subj.subject} Oral`)
    }
  })

  headerRow.push('Total Marks', 'Obtained Marks', 'Percentage (%)', 'Grade', 'Position')
  aoa.push(headerRow)

  // Rows for each student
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

    subjects.forEach((subj) => {
      const mark = classMarks.find(
        (m) => String(m.studentId) === String(student.id) && m.subject === subj.subject
      )
      row.push(mark ? mark.written : '')
      if (subj.maxOral > 0 || subj.maxOral === undefined) {
        row.push(mark ? mark.oral : '')
      }
    })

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

  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(aoa)

  // Column widths
  const colWidths = [
    { wch: 12 }, // Reg. No.
    { wch: 10 }, // Roll No.
    { wch: 22 }, // Student Name
    { wch: 22 }, // Father Name
    { wch: 12 }, // Class
  ]
  subjects.forEach(() => {
    colWidths.push({ wch: 16 }) // Written
    colWidths.push({ wch: 14 }) // Oral
  })
  colWidths.push({ wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 10 }, { wch: 12 })
  ws['!cols'] = colWidths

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
