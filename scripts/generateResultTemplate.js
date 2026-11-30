import * as XLSX from 'xlsx'
import fs from 'fs'

const wb = XLSX.utils.book_new()
const wsData = [
  ['Reg. No.', 'Student Name', 'Class', 'English Written', 'English Oral', 'Math Written', 'Math Oral', 'Urdu Written', 'Urdu Oral', 'Islamiyat Written', 'Islamiyat Oral', 'Science Written', 'Science Oral', 'Social Studies Written', 'Social Studies Oral'],
  ['26001', 'Ali Ahmed', 'Class 1', 85, 40, 90, 45, 80, 38, 88, 42, 82, 40, 86, 41],
  ['26002', 'Fatima Bibi', 'Class 1', 92, 45, 95, 48, 89, 44, 94, 46, 90, 43, 91, 45],
]
const ws = XLSX.utils.aoa_to_sheet(wsData)
XLSX.utils.book_append_sheet(wb, ws, 'Result Gazette')
const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
fs.writeFileSync('public/AMS_Result_Template.xlsx', buf)
console.log('Generated public/AMS_Result_Template.xlsx successfully')
