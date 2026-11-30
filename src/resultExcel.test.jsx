import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { generateClassResultWorkbook } from './lib/resultExcel.js'
import { parseResultWorkbook } from './data/adapter.js'

describe('Class Result Excel Generator & Dynamic Parser', () => {
  const dummyState = {
    settings: {
      subjectsByClass: {
        'Class 1': [
          { subject: 'English', maxWritten: 100, maxOral: 50 },
          { subject: 'Mathematics', maxWritten: 100, maxOral: 50 },
          { subject: 'Urdu', maxWritten: 100, maxOral: 50 },
        ],
      },
      grades: [
        { grade: 'A+', min: 90, max: 100 },
        { grade: 'A', min: 80, max: 89.9 },
        { grade: 'B', min: 70, max: 79.9 },
        { grade: 'F', min: 0, max: 69.9 },
      ],
      absentRule: 'zero',
    },
    students: [
      { id: '26001', regNo: '26001', rollNo: '1', name: 'Ali Ahmed', fatherName: 'Tariq', className: 'Class 1', status: 'Active' },
      { id: '26002', regNo: '26002', rollNo: '2', name: 'Fatima Bibi', fatherName: 'Rashid', className: 'Class 1', status: 'Active' },
    ],
    marks: [
      { studentId: '26001', subject: 'English', term: 'First Term', written: 80, oral: 40, session: '2026-27' },
      { studentId: '26001', subject: 'Mathematics', term: 'First Term', written: 85, oral: 45, session: '2026-27' },
      { studentId: '26001', subject: 'Urdu', term: 'First Term', written: 75, oral: 35, session: '2026-27' },
    ],
  }

  it('generates a workbook with class info, subject details, and enrolled students', () => {
    const wb = generateClassResultWorkbook({
      state: dummyState,
      className: 'Class 1',
      term: 'First Term',
      session: '2026-27',
    })

    expect(wb.SheetNames).toContain('Class 1')
    const sheet = wb.Sheets['Class 1']
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 })

    // Check title & info rows
    expect(rows[0][0]).toContain('AMS Model School — Examination Result Gazette & Marks Entry Sheet')
    expect(rows[1][0]).toContain('Class: Class 1')
    expect(rows[1][3]).toContain('Total Students: 2')
    expect(rows[1][4]).toContain('Total Subjects: 3')
    expect(rows[2][0]).toContain('Configured Subjects (3):')
    expect(rows[3][0]).toContain('Percentage, Grade, and Position are calculated automatically')

    // Check header row (row 5 in 0-indexed array)
    const headerRow = rows[5]
    expect(headerRow).toContain('Reg. No.')
    expect(headerRow).toContain('Student Name')
    expect(headerRow).toContain('English Written')
    expect(headerRow).toContain('English Oral')
    expect(headerRow).toContain('Total Marks')
    expect(headerRow).toContain('Percentage (%)')
    expect(headerRow).toContain('Position')

    // Check data row for Ali Ahmed
    const student1Row = rows[6]
    expect(student1Row[0]).toBe('26001')
    expect(student1Row[2]).toBe('Ali Ahmed')
    expect(student1Row[5]).toBe(80) // English Written
    expect(student1Row[6]).toBe(40) // English Oral
  })

  it('parses exported workbook correctly back into mark records and handles custom subjects', () => {
    const wb = generateClassResultWorkbook({
      state: dummyState,
      className: 'Class 1',
      term: 'First Term',
      session: '2026-27',
    })

    // Add a custom subject column "Drawing Written" to sheet
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets['Class 1'], { header: 1 })
    aoa[5].push('Drawing Written')
    aoa[6].push(95) // Ali Ahmed's drawing marks
    aoa[7].push(88) // Fatima Bibi's drawing marks
    wb.Sheets['Class 1'] = XLSX.utils.aoa_to_sheet(aoa)

    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const parsed = parseResultWorkbook(buffer, { term: 'First Term' })

    expect(parsed.marks.length).toBeGreaterThan(0)
    const aliDrawing = parsed.marks.find((m) => m.studentId === '26001' && m.subject === 'Drawing')
    expect(aliDrawing).toBeDefined()
    expect(aliDrawing.written).toBe(95)

    const fatimaDrawing = parsed.marks.find((m) => m.studentId === '26002' && m.subject === 'Drawing')
    expect(fatimaDrawing).toBeDefined()
    expect(fatimaDrawing.written).toBe(88)
  })
})
