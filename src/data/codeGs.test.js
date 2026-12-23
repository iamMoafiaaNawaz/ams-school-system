import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

function createAppsScriptHarness() {
  const sheets = new Map()
  const sheetOrder = []
  const cache = new Map()
  let flushCount = 0
  let activeSheetName = null

  function makeRange(sheetObj, startRow, startCol, numRows = 1, numCols = 1) {
    return {
      getValue() {
        const rowArr = sheetObj._rows[startRow - 1] || []
        const val = rowArr[startCol - 1]
        return val === undefined ? '' : val
      },
      getValues() {
        const out = []
        for (let r = 0; r < numRows; r += 1) {
          const rowArr = sheetObj._rows[startRow - 1 + r] || []
          const sliced = []
          for (let c = 0; c < numCols; c += 1) {
            const val = rowArr[startCol - 1 + c]
            sliced.push(val === undefined ? '' : val)
          }
          out.push(sliced)
        }
        return out
      },
      setValues(values) {
        values.forEach((vals, rIdx) => {
          const targetRow = startRow - 1 + rIdx
          while (sheetObj._rows.length <= targetRow) sheetObj._rows.push([])
          vals.forEach((v, cIdx) => {
            sheetObj._rows[targetRow][startCol - 1 + cIdx] = v
          })
        })
      },
      setValue(value) {
        const targetRow = startRow - 1
        while (sheetObj._rows.length <= targetRow) sheetObj._rows.push([])
        sheetObj._rows[targetRow][startCol - 1] = value
      },
      clearContent() {
        for (let r = 0; r < numRows; r += 1) {
          const targetRow = startRow - 1 + r
          if (!sheetObj._rows[targetRow]) continue
          for (let c = 0; c < numCols; c += 1) {
            sheetObj._rows[targetRow][startCol - 1 + c] = ''
          }
        }
        while (
          sheetObj._rows.length > 1 &&
          sheetObj._rows[sheetObj._rows.length - 1].every((cell) => cell === '' || cell === undefined)
        ) {
          sheetObj._rows.pop()
        }
      },
      createFilter() {
        sheetObj._filter = {
          getRange: () => ({ getRow: () => startRow }),
          remove: () => {
            sheetObj._filter = null
          },
        }
        return sheetObj._filter
      },
    }
  }

  function makeSheet(initialName) {
    let sheetName = initialName
    const obj = {
      _rows: [],
      _filter: null,
      getName: () => sheetName,
      setName: (newName) => {
        if (!newName || newName === sheetName) return
        sheets.delete(sheetName)
        sheets.set(newName, obj)
        const idx = sheetOrder.indexOf(sheetName)
        if (idx >= 0) sheetOrder[idx] = newName
        if (activeSheetName === sheetName) activeSheetName = newName
        sheetName = newName
      },
      setFrozenRows: () => {},
      getFilter: () => obj._filter,
      getMaxRows: () => Math.max(obj._rows.length, 1),
      protect: () => ({
        setDescription: () => {},
        setWarningOnly: () => {},
        getEditors: () => [],
        removeEditors: () => {},
        canDomainEdit: () => true,
        setDomainEdit: () => {},
      }),
      getLastRow: () => obj._rows.length,
      getLastColumn: () => obj._rows.reduce((max, r) => Math.max(max, r.length), 0),
      appendRow(rowArr) {
        obj._rows.push([...rowArr])
      },
      deleteRow(rowNumber) {
        obj._rows.splice(rowNumber - 1, 1)
      },
      getRange(r, c, nr = 1, nc = 1) {
        return makeRange(obj, r, c, nr, nc)
      },
      getDataRange() {
        const lr = obj.getLastRow() || 1
        const lc = obj.getLastColumn() || 1
        return makeRange(obj, 1, 1, lr, lc)
      },
    }
    return obj
  }

  const spreadsheet = {
    getId: () => 'mock-spreadsheet-id',
    copy: () => ({ getId: () => 'mock-copy-id', getUrl: () => 'https://drive.google.com/copy' }),
    getSpreadsheetTimeZone: () => 'Asia/Karachi',
    getSheetByName: (name) => sheets.get(name) || null,
    getSheets: () => sheetOrder.map((n) => sheets.get(n)).filter(Boolean),
    setActiveSheet: (targetSheet) => {
      activeSheetName = typeof targetSheet?.getName === 'function' ? targetSheet.getName() : null
      return targetSheet
    },
    moveActiveSheet: (pos) => {
      if (!activeSheetName) return
      const curIdx = sheetOrder.indexOf(activeSheetName)
      if (curIdx < 0) return
      sheetOrder.splice(curIdx, 1)
      const destIdx = Math.max(0, Math.min(sheetOrder.length, Number(pos) - 1))
      sheetOrder.splice(destIdx, 0, activeSheetName)
    },
    insertSheet(name) {
      const s = makeSheet(name)
      sheets.set(name, s)
      sheetOrder.push(name)
      return s
    },
    deleteSheet(targetSheet) {
      const name = typeof targetSheet?.getName === 'function' ? targetSheet.getName() : ''
      if (!name || !sheets.has(name)) return
      sheets.delete(name)
      const idx = sheetOrder.indexOf(name)
      if (idx >= 0) sheetOrder.splice(idx, 1)
    },
  }

  const context = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Set,
    Map,
    Error,
    RegExp,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      flush: () => {
        flushCount += 1
      },
      getUi: () => {
        throw new Error('No interactive UI in headless test')
      },
    },
    Session: {
      getScriptTimeZone: () => 'Asia/Karachi',
      getEffectiveUser: () => ({ getEmail: () => 'owner@school.com' }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {},
        tryLock: () => true,
        releaseLock: () => {},
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) || null,
        put: (k, v) => cache.set(k, String(v)),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json', JAVASCRIPT: 'application/javascript' },
      createTextOutput(text) {
        return {
          _text: text,
          setMimeType() {
            return this
          },
          getContent() {
            return text
          },
        }
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA-256' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg, input) => crypto.createHash('sha256').update(String(input)).digest(),
      base64Encode: (buf) => Buffer.from(buf).toString('base64'),
      base64EncodeWebSafe: (buf) =>
        Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      formatDate: (date, tz, pattern) => {
        const d = new Date(date)
        const zone = tz || 'Asia/Karachi'
        if (pattern === 'yyyy') {
          return new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: zone }).format(d)
        }
        if (pattern === 'MM') {
          return new Intl.DateTimeFormat('en-US', { month: '2-digit', timeZone: zone }).format(d)
        }
        if (pattern === 'MMMM yyyy') {
          return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: zone }).format(d)
        }
        if (pattern === 'EEEE') {
          return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: zone }).format(d)
        }
        if (pattern === 'hh:mm:ss a') {
          return new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: zone }).format(d)
        }
        if (pattern === 'yyyy-MM-dd_HH-mm') {
          const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).formatToParts(d)
          const map = Object.fromEntries(parts.map((p) => [p.type, p.value]))
          return `${map.year}-${map.month}-${map.day}_${map.hour}-${map.minute}`
        }
        return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: zone }).format(d)
      },
    },
    DriveApp: {
      getFoldersByName: () => ({ hasNext: () => false }),
      createFolder: () => ({ getUrl: () => 'https://drive.google.com/folder' }),
    },
    ScriptApp: {
      getProjectTriggers: () => [],
      getOAuthToken: () => 'mock-oauth-token',
    },
    UrlFetchApp: {
      fetch: () => ({
        getResponseCode: () => 200,
        getContent: () => Buffer.from('mock-xlsx-workbook-bytes'),
        getContentText: () => '',
      }),
    },
  }

  const source = readFileSync(resolve(process.cwd(), 'backend/Code.gs'), 'utf8')
  vm.createContext(context)
  vm.runInContext(source, context)

  return {
    api: context,
    sheets,
    sheetOrder,
    cache,
    getFlushCount: () => flushCount,
    callGet(params) {
      const out = context.doGet({ parameter: params })
      const text = out.getContent()
      if (params.callback && text.startsWith(params.callback + '(')) {
        return JSON.parse(text.slice(params.callback.length + 1, -2))
      }
      return JSON.parse(text)
    },
    callPost(action, data = {}, token = '') {
      const out = context.doPost({
        postData: { contents: JSON.stringify({ action, data, token }) },
      })
      return JSON.parse(out.getContent())
    },
  }
}

describe('backend/Code.gs v2.6.0 simulation', () => {
  it('exposes minimal public ping without hasOwner/hasAdmin, supports Owner/Admin login, synthetic restore, and settings sync', () => {
    const gas = createAppsScriptHarness()

    const initialPing = gas.callGet({ action: 'ping' })
    expect(initialPing).toEqual({ ok: true, version: '2.6.0', sheetsReady: false })
    expect(initialPing.hasOwner).toBeUndefined()
    expect(initialPing.hasAdmin).toBeUndefined()

    const initialJsonpPing = gas.callGet({ action: 'ping', callback: 'cbTest' })
    expect(initialJsonpPing).toEqual({ ok: true, version: '2.6.0', sheetsReady: false })

    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const readyPing = gas.callGet({ action: 'ping' })
    expect(readyPing).toEqual({ ok: true, version: '2.6.0', sheetsReady: true })
    expect(gas.callPost('ping')).toEqual({ ok: true, version: '2.6.0', sheetsReady: true })

    // Rejects wrong password and cross-role login
    expect(gas.callPost('login', { name: 'Rizwan', password: 'wrong', role: 'Owner' }).ok).toBe(false)
    expect(gas.callPost('login', { name: 'Clerk', password: 'admin@1234', role: 'Owner' }).ok).toBe(false)

    const ownerLogin = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })
    expect(ownerLogin.ok).toBe(true)
    expect(ownerLogin.data.expiresAt).toBeTruthy()
    const ownerToken = ownerLogin.data.token

    const adminLogin = gas.callPost('login', { name: 'Clerk', password: 'admin@1234', role: 'Admin' })
    expect(adminLogin.ok).toBe(true)
    const adminToken = adminLogin.data.token

    const syntheticBackup = {
      families: [
        { Family_ID: 'F0001', Father_Name: 'Synthetic Father 1', Contact_No: '03000000001', Address: 'Campus Road' },
        { Family_ID: 'F0002', Father_Name: 'Synthetic Father 2', Contact_No: '03000000002', Address: 'Model Town' },
      ],
      students: [
        { id: '26001', regNo: '26001', name: 'Synthetic Student A', sex: 'Male', familyId: 'F0001', className: 'Eight', rollNo: '1', status: 'Active' },
        { id: '26002', regNo: '26002', name: 'Synthetic Student B', sex: 'Female', familyId: 'F0002', className: 'One', rollNo: '1', status: 'Active' },
      ],
      bills: [
        { id: '26001-November-2026', studentId: '26001', month: 'November 2026', tuition: 1800, siblingDiscount: 0, paperFund: 0, examFee: 0, other: 0, arrears: 0, totalPayable: 1800, received: 0, remaining: 1800, paymentStatus: 'Unpaid', receiptNo: 1 },
        { id: '26002-November-2026', studentId: '26002', month: 'November 2026', tuition: 1500, siblingDiscount: 0, paperFund: 0, examFee: 0, other: 0, arrears: -5000, totalPayable: -3500, received: 0, remaining: -3500, paymentStatus: 'Paid', receiptNo: 2 },
      ],
      payments: [],
      marks: [],
      settings: {
        feeRates: { Nursery: 1200, KG: 1200, One: 1500, Eight: 1800 },
        paperFundRates: { One: 500, Eight: 500 },
        examFeeRates: { One: 0, Eight: 0 },
      },
    }

    const restoreRes = gas.callPost('restoreBackup', { backup: syntheticBackup }, ownerToken)
    expect(restoreRes.ok).toBe(true)
    expect(restoreRes.data.students).toBe(2)

    // Save Settings with leading zeros, feeRates, paperFundRates, examFeeRates
    const saveRes = gas.callPost(
      'saveSettings',
      {
        settings: {
          schoolName: 'AMS Model School Main',
          schoolPhone: '03001234567',
          numberingPrefix: '01',
          overallPassPercentage: 45,
          passPercentage: 45,
          defaultSubjectPassPercent: 40,
          subjectPassPercentage: 40,
          feeRates: { ...syntheticBackup.settings.feeRates, Eight: 2250 },
          paperFundRates: { ...syntheticBackup.settings.paperFundRates, Eight: 650 },
          examFeeRates: { ...syntheticBackup.settings.examFeeRates, Eight: 350 },
        },
      },
      ownerToken,
    )
    expect(saveRes.ok).toBe(true)

    // Admin blocked from Owner-only settings
    const blockedAdminSave = gas.callPost('saveSettings', { settings: { schoolName: 'Hijacked' } }, adminToken)
    expect(blockedAdminSave.ok).toBe(false)
    expect(blockedAdminSave.error).toMatch(/Owner/i)

    // Admin allowed to save evaluation settings
    const allowedAdminSave = gas.callPost(
      'saveSettings',
      { settings: { overallPassPercentage: 42, defaultSubjectPassPercent: 35 } },
      adminToken,
    )
    expect(allowedAdminSave.ok).toBe(true)

    // Cross-device JSONP read confirms exact parity and dataVersion
    const allDataRes = gas.callGet({ action: 'getAllData', token: ownerToken, callback: 'cbAll' })
    expect(allDataRes.ok).toBe(true)
    const loaded = allDataRes.data
    expect(loaded.students).toHaveLength(2)
    expect(loaded.families).toHaveLength(2)
    expect(loaded.bills).toHaveLength(2)
    expect(loaded.dataVersion).toBeGreaterThanOrEqual(3)
    expect(loaded.settings.schoolName).toBe('AMS Model School Main')
    expect(loaded.settings.schoolPhone).toBe('03001234567')
    expect(loaded.settings.numberingPrefix).toBe('01')
    expect(loaded.settings.overallPassPercentage).toBe(42)
    expect(loaded.settings.defaultSubjectPassPercent).toBe(35)
    expect(loaded.settings.feeRates.Eight).toBe(2250)
    expect(loaded.settings.paperFundRates.Eight).toBe(650)
    expect(loaded.settings.examFeeRates.Eight).toBe(350)
    expect(gas.getFlushCount()).toBeGreaterThanOrEqual(3)
  })

  it('tracks dataVersion across writes, refreshes sliding TTL, and returns SESSION_EXPIRED on evicted tokens', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Owner User', 'secret123', 'Admin User', 'secret456')
    const { data: { token } } = gas.callPost('login', { name: 'Owner User', password: 'secret123', role: 'Owner' })

    const v1 = gas.callGet({ action: 'getVersion', token, callback: 'cbV1' })
    expect(v1.ok).toBe(true)
    const initialVer = v1.data.dataVersion

    const s1 = gas.callPost('saveStudent', {
      mode: 'create',
      student: { id: '26101', regNo: '26101', name: 'Test Pupil', fatherName: 'Test Parent', className: 'One', sex: 'Male' },
    }, token)
    expect(s1.ok).toBe(true)

    const v2 = gas.callGet({ action: 'getVersion', token, callback: 'cbV2' })
    expect(v2.data.dataVersion).toBeGreaterThan(initialVer)

    // Evict token from cache -> SESSION_EXPIRED code returned cleanly
    gas.cache.delete('ams-session-' + token)
    const expiredGet = gas.callGet({ action: 'getAllData', token, callback: 'cbExpired' })
    expect(expiredGet).toMatchObject({ ok: false, code: 'SESSION_EXPIRED' })
    const expiredPost = gas.callPost('saveSettings', { settings: { schoolName: 'Blocked' } }, token)
    expect(expiredPost).toMatchObject({ ok: false, code: 'SESSION_EXPIRED' })
  })

  it('maps columns by header name cleanly when sheet columns are reordered or contain extra columns', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Owner User', 'secret123', 'Admin User', 'secret456')
    const { data: { token } } = gas.callPost('login', { name: 'Owner User', password: 'secret123', role: 'Owner' })

    // Reorder Students headers and insert an extra custom column
    const studentsSheet = gas.sheets.get('Students')
    studentsSheet._rows[0] = ['Class', 'Extra_Notes', 'Name', 'Student_ID', 'Family_ID', 'Sex', 'Status', 'Roll_No', 'Discount_Percent', 'Exemption_Status']
    studentsSheet._rows.push(['Four', 'Scholarship', 'Reordered Pupil', '26201', 'F010', 'Female', 'Active', '3', '0', ''])

    const allData = gas.callGet({ action: 'getAllData', token, callback: 'cbReordered' })
    expect(allData.ok).toBe(true)
    const found = allData.data.students.find((s) => s.regNo === '26201')
    expect(found).toMatchObject({
      regNo: '26201',
      name: 'Reordered Pupil',
      className: 'Four',
      familyId: 'F010',
      sex: 'Female',
      rollNo: '3',
    })
  })

  it('carries negative Remaining/Arrears credit across months during generateBills and recalculateBills', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Owner User', 'secret123', 'Admin User', 'secret456')
    const { data: { token } } = gas.callPost('login', { name: 'Owner User', password: 'secret123', role: 'Owner' })

    const restoreRes = gas.callPost('restoreBackup', {
      backup: {
        settings: { feeRates: { One: 1500, KG: 1200 }, paperFundMonths: [], examFeeMonths: [] },
        families: [
          { Family_ID: 'F1', Father_Name: 'Parent 1' },
          { Family_ID: 'F2', Father_Name: 'Parent 2' },
          { Family_ID: 'F3', Father_Name: 'Parent 3' },
        ],
        students: [
          { id: '26301', regNo: '26301', name: 'Heavy Credit', fatherName: 'Parent 1', familyId: 'F1', className: 'One', sex: 'Male', status: 'Active' },
          { id: '26302', regNo: '26302', name: 'Exact Credit', fatherName: 'Parent 2', familyId: 'F2', className: 'One', sex: 'Male', status: 'Active' },
          { id: '26303', regNo: '26303', name: 'Small Credit', fatherName: 'Parent 3', familyId: 'F3', className: 'KG', sex: 'Female', status: 'Active' },
        ],
        bills: [
          { id: '26301-November-2026', studentId: '26301', month: 'November 2026', tuition: 1500, totalPayable: -5000, received: 0, remaining: -5000, paymentStatus: 'Paid', receiptNo: 1 },
          { id: '26302-November-2026', studentId: '26302', month: 'November 2026', tuition: 1500, totalPayable: -1500, received: 0, remaining: -1500, paymentStatus: 'Paid', receiptNo: 2 },
          { id: '26303-November-2026', studentId: '26303', month: 'November 2026', tuition: 1200, totalPayable: -100, received: 0, remaining: -100, paymentStatus: 'Paid', receiptNo: 3 },
        ],
        payments: [],
        marks: [],
      },
    }, token)
    expect(restoreRes.ok).toBe(true)

    const genRes = gas.callPost('generateBills', { month: 'December 2026' }, token)
    expect(genRes.ok).toBe(true)
    expect(genRes.data.generated).toBe(3)

    const loaded = gas.callGet({ action: 'getAllData', token, callback: 'cbNeg' }).data
    const dec1 = loaded.bills.find((b) => b.studentId === '26301' && b.month === 'December 2026')
    const dec2 = loaded.bills.find((b) => b.studentId === '26302' && b.month === 'December 2026')
    const dec3 = loaded.bills.find((b) => b.studentId === '26303' && b.month === 'December 2026')

    // -5000 + 1500 = -3500
    expect(dec1).toMatchObject({ arrears: -5000, totalPayable: -3500, remaining: -3500, paymentStatus: 'Paid' })
    // -1500 + 1500 = 0 Paid
    expect(dec2).toMatchObject({ arrears: -1500, totalPayable: 0, remaining: 0, paymentStatus: 'Paid' })
    // -100 + 1200 = 1100 Unpaid
    expect(dec3).toMatchObject({ arrears: -100, totalPayable: 1100, remaining: 1100, paymentStatus: 'Unpaid' })

    // Recalculate preserves negative arrears math
    const recalcRes = gas.callPost('recalculateBills', { month: 'December 2026' }, token)
    expect(recalcRes.ok).toBe(true)
    const afterRecalc = gas.callGet({ action: 'getAllData', token, callback: 'cbRecalc' }).data
    expect(afterRecalc.bills.find((b) => b.studentId === '26301' && b.month === 'December 2026')).toMatchObject({
      arrears: -5000,
      totalPayable: -3500,
      remaining: -3500,
      paymentStatus: 'Paid',
    })
  })

  it('supports lockSheetAppOnly, checkSheet, repairBillsFromPayments, exportXlsx, and expectedDataVersion conflicts', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Owner User', 'secret123', 'Admin User', 'secret456')
    const { data: { token } } = gas.callPost('login', { name: 'Owner User', password: 'secret123', role: 'Owner' })
    const ownerIdentity = { name: 'Owner User', role: 'Owner' }

    // Insert sample students, bills, and payments
    gas.callPost('saveStudent', {
      mode: 'create',
      student: { id: '26401', regNo: '26401', name: 'Check Pupil', fatherName: 'Parent C', className: 'One', sex: 'Male' },
    }, token)

    // Export Excel test
    const exportRes = gas.api.exportXlsx(ownerIdentity)
    expect(exportRes.filename).toMatch(/^AMS-School-Backup-.*\.xlsx$/)
    expect(exportRes.base64).toBeTruthy()

    // Lock Sheet App-Only mode test
    const lockRes = gas.api.lockSheetAppOnly()
    expect(lockRes.sheetLocked).toBe(true)
    expect(lockRes.lockedTabs).toBeGreaterThan(0)

    // Check Sheet test
    const checkRes = gas.api.checkSheet()
    expect(checkRes).toHaveProperty('issueCount')

    // Repair bills from payments test
    const repairRes = gas.api.repairBillsFromPayments('December 2026')
    expect(repairRes.month).toBe('December 2026')

    // Conflict test: saving with stale expectedDataVersion returns CONFLICT code
    const v1 = gas.callGet({ action: 'getVersion', token, callback: 'cbVer' }).data.dataVersion
    gas.callPost('saveSettings', { settings: { schoolName: 'Tab A Save' } }, token)
    const conflictRes = gas.callPost('saveSettings', { settings: { schoolName: 'Tab B Stale Save' }, expectedDataVersion: v1 }, token)
    expect(conflictRes.ok).toBe(false)
    expect(conflictRes.code).toBe('CONFLICT')
    expect(conflictRes.error).toMatch(/updated in another tab/i)
  })

  it('records Student_Name and separate audit columns across sheets, batches payments/marks, and backfills missing names via checkSheet', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    const restoreRes = gas.callPost('restoreBackup', {
      backup: {
        settings: {
          feeRates: { One: 1500, Two: 1600 },
          paperFundMonths: [],
          examFeeMonths: [],
          subjectsByClass: {
            One: [{ subject: 'English', maxWritten: 100, maxOral: 50 }],
          },
        },
        families: [{ Family_ID: 'F1', Father_Name: 'Tariq Mahmood' }],
        students: [
          { id: '26501', regNo: '26501', name: 'Ayesha Tariq', fatherName: 'Tariq Mahmood', familyId: 'F1', className: 'One', sex: 'Female', status: 'Active' },
          { id: '26502', regNo: '26502', name: 'Bilal Tariq', fatherName: 'Tariq Mahmood', familyId: 'F1', className: 'Two', sex: 'Male', status: 'Active' },
        ],
        bills: [
          { id: '26501-November-2026', studentId: '26501', month: 'November 2026', tuition: 1500, totalPayable: 1500, received: 0, remaining: 1500, paymentStatus: 'Unpaid', receiptNo: 10 },
          { id: '26501-December-2026', studentId: '26501', month: 'December 2026', tuition: 1500, arrears: 1500, totalPayable: 3000, received: 0, remaining: 3000, paymentStatus: 'Unpaid', receiptNo: 11 },
          { id: '26502-November-2026', studentId: '26502', month: 'November 2026', tuition: 1600, totalPayable: 1600, received: 0, remaining: 1600, paymentStatus: 'Unpaid', receiptNo: 12 },
        ],
        payments: [],
        marks: [],
      },
    }, token)
    expect(restoreRes.ok).toBe(true)

    // Batch save settings + subject setup for Class One
    const settingsSave = gas.callPost('saveSettings', {
      settings: {
        schoolName: 'AMS Batch Campus',
        feeRates: { One: 1550, Two: 1600 },
        subjectsByClass: {
          One: [{ subject: 'English', maxWritten: 100, maxOral: 50 }],
        },
      },
    }, token)
    expect(settingsSave.ok).toBe(true)

    const verBeforePay = gas.callGet({ action: 'getVersion', token, callback: 'cbBeforeBatch' }).data.dataVersion
    const batchPayRes = gas.callPost('recordPaymentsBatch', {
      items: [
        { studentId: '26501', month: 'November 2026', amount: 1000, date: '2026-11-15', idempotencyKey: 'batch-1' },
        { studentId: '26502', month: 'November 2026', amount: 1600, date: '2026-11-15', idempotencyKey: 'batch-2' },
      ],
      expectedDataVersion: verBeforePay,
    }, token)
    expect(batchPayRes.ok).toBe(true)
    expect(batchPayRes.data.count).toBe(2)
    expect(batchPayRes.data.payments).toHaveLength(2)
    expect(batchPayRes.data.dataVersion).toBe(verBeforePay + 1)

    // Next-month arrears for 26501 December 2026 should have synced down to 500 + 1500 = 2000
    const updatedDec = batchPayRes.data.bills.find((b) => b.id === '26501-December-2026')
    expect(updatedDec).toMatchObject({ arrears: 500, totalPayable: 2000, remaining: 2000 })

    // Verify Payments sheet has clean Date / Time / Received_By + Student_Name (no Updated_* clutter)
    const paymentsSheet = gas.sheets.get('Payments')
    const payHeaders = paymentsSheet._rows[0]
    expect(payHeaders).toEqual(expect.arrayContaining(['Student_ID', 'Student_Name', 'Date', 'Time', 'Received_By']))
    expect(payHeaders).not.toContain('Updated_By')
    expect(payHeaders).not.toContain('Updated_Date')
    expect(payHeaders).not.toContain('Updated_Day')
    expect(payHeaders).not.toContain('Updated_Time')
    const payNameIdx = payHeaders.indexOf('Student_Name')
    const payDateIdx = payHeaders.indexOf('Date')
    const payTimeIdx = payHeaders.indexOf('Time')
    const payByIdx = payHeaders.indexOf('Received_By')
    const ayeshaPayRow = paymentsSheet._rows.slice(1).find((r) => r[payHeaders.indexOf('Student_ID')] === '26501')
    expect(ayeshaPayRow[payNameIdx]).toBe('Ayesha Tariq')
    expect(ayeshaPayRow[payDateIdx]).toBe('2026-11-15')
    expect(ayeshaPayRow[payTimeIdx]).toMatch(/\d{1,2}:\d{2}/)
    expect(ayeshaPayRow[payByIdx]).toContain('Rizwan')

    // Confirm automatic yearly visual registers (2026 & 2027) ARE maintained and ordered before the 10 canonical tabs (14 tabs total)
    const fee2026 = gas.sheets.get('Fee Register 2026')
    const fee2027 = gas.sheets.get('Fee Register 2027')
    const res2026 = gas.sheets.get('Result Register 2026')
    const res2027 = gas.sheets.get('Result Register 2027')
    expect(fee2026).toBeDefined()
    expect(fee2027).toBeDefined()
    expect(res2026).toBeDefined()
    expect(res2027).toBeDefined()
    expect(String(fee2026._rows[0][0])).toContain('FEE REGISTER 2026 (SESSION 2026-2027)')
    expect(String(fee2027._rows[0][0])).toContain('FEE REGISTER 2027 (SESSION 2027-2028)')
    expect(String(res2026._rows[0][0])).toContain('RESULT REGISTER 2026 (SESSION 2026-2027)')
    expect(String(res2027._rows[0][0])).toContain('RESULT REGISTER 2027 (SESSION 2027-2028)')
    expect(gas.sheets.get('Sheet Check')).toBeUndefined()
    expect(gas.sheetOrder.slice(0, 4)).toEqual([
      'Fee Register 2026',
      'Result Register 2026',
      'Fee Register 2027',
      'Result Register 2027',
    ])
    expect(gas.sheetOrder).toHaveLength(14)

    // Verify Monthly Billing ledger holds updated Received/Remaining directly AND Fee Register 2026 matches Nov/Dec
    const billingSheetPreCheck = gas.sheets.get('Monthly Billing')
    const bHdrs = billingSheetPreCheck._rows[0]
    const ayeshaNovBillRow = billingSheetPreCheck._rows.slice(1).find(
      (r) => r[bHdrs.indexOf('Student_ID')] === '26501' && r[bHdrs.indexOf('Month_Year')] === 'November 2026'
    )
    expect(ayeshaNovBillRow).toBeDefined()
    expect(ayeshaNovBillRow[bHdrs.indexOf('Received')]).toBe(1000)
    expect(ayeshaNovBillRow[bHdrs.indexOf('Remaining')]).toBe(500)

    // Verify saveMarks keeps clean headers (no Updated_* columns), writes Student_Name cleanly in Exam Marks, and syncs Result Register 2026
    const marksRes = gas.callPost('saveMarks', {
      marks: [
        { id: '26501-2026-27-1st-English', studentId: '26501', className: 'One', session: '2026-27', term: '1st', subject: 'English', written: 70, oral: 35 },
        { id: '26501-2026-27-Final-English', studentId: '26501', className: 'One', session: '2026-2027', term: 'Final', subject: 'English', written: 82, oral: 41 },
      ],
    }, token)
    expect(marksRes.ok).toBe(true)
    expect(marksRes.data.saved).toBe(2)
    expect(marksRes.data.marks[1]).toMatchObject({ id: '26501-2026-27-Final-English', written: 82, oral: 41 })

    const marksSheet = gas.sheets.get('Exam Marks')
    const marksHeaders = marksSheet._rows[0]
    const marksRow = marksSheet._rows[1]
    expect(marksHeaders).not.toContain('Updated_By')
    expect(marksRow[marksHeaders.indexOf('Student_Name')]).toBe('Ayesha Tariq')
    expect(gas.sheets.get('Result_Register')).toBeUndefined()
    expect(gas.sheets.get('Marks 2026')).toBeUndefined()
    const res2026Flat = res2026._rows.map((r) => r.join(' | ')).join('\n')
    expect(res2026Flat).toContain('ANNUAL LINK (2026-2027)')
    expect(res2026Flat).toContain('Ayesha Tariq')

    // Verify Students and Monthly Billing have clean headers too
    expect(gas.sheets.get('Students')._rows[0]).not.toContain('Updated_By')
    expect(gas.sheets.get('Monthly Billing')._rows[0]).not.toContain('Updated_By')

    // Verify Activity History has Date, Day, Change_Time, Student_Name, User, Time
    const histSheet = gas.sheets.get('Activity History')
    const histHeaders = histSheet._rows[0]
    expect(histHeaders).toEqual(['Log_ID', 'Time', 'Date', 'Day', 'Change_Time', 'User', 'Action', 'Record', 'Student_Name', 'Old_Value', 'New_Value'])
    const payLogRow = histSheet._rows.slice(1).find((r) => r[histHeaders.indexOf('Action')] === 'Recorded payment' && r[histHeaders.indexOf('Student_Name')] === 'Ayesha Tariq')
    expect(payLogRow).toBeDefined()
    expect(payLogRow[histHeaders.indexOf('Date')]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(payLogRow[histHeaders.indexOf('Day')]).toMatch(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/)
    expect(payLogRow[histHeaders.indexOf('Change_Time')]).toMatch(/\d{1,2}:\d{2}/)

    // Blank out Student_Name on a Monthly Billing row and verify checkSheet() backfills it
    const billingSheet = gas.sheets.get('Monthly Billing')
    const billHeaders = billingSheet._rows[0]
    const billNameCol = billHeaders.indexOf('Student_Name')
    billingSheet._rows[1][billNameCol] = ''
    const checkAfter = gas.api.checkSheet()
    expect(checkAfter).toHaveProperty('backfilledNames')
    expect(billingSheet._rows[1][billNameCol]).toBe('Ayesha Tariq')

    // Active-year filtering in getAllData (Dec prev + active + next included; older archived year excluded unless allYears=1)
    billingSheet.appendRow(['26501-January-2024', '26501', 'Ayesha Tariq', 'January 2024', 1000, 0, 0, 0, 0, 0, 1000, 1000, 0, 'Paid', 1])
    billingSheet.appendRow(['26501-December-2025', '26501', 'Ayesha Tariq', 'December 2025', 1000, 0, 0, 0, 0, 0, 1000, 1000, 0, 'Paid', 2])
    const activeWindowData = gas.callGet({ action: 'getAllData', year: '2026', token, callback: 'cbWin' }).data
    expect(activeWindowData.activeYear).toBe(2026)
    expect(activeWindowData.bills.some((b) => b.month === 'December 2025')).toBe(true)
    expect(activeWindowData.bills.some((b) => b.month === 'January 2024')).toBe(false)
    const allYearsData = gas.callGet({ action: 'getAllData', year: '2026', allYears: '1', token, callback: 'cbAllYr' }).data
    expect(allYearsData.bills.some((b) => b.month === 'January 2024')).toBe(true)
  })

  it('carries arrears forward across year boundaries and skipped months in Monthly Billing & cascading payments while cleaning obsolete mirror tabs', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    const restoreRes = gas.callPost('restoreBackup', {
      backup: {
        settings: { feeRates: { One: 1500 }, paperFundMonths: [], examFeeMonths: [] },
        families: [{ Family_ID: 'F9', Father_Name: 'Saeed Ahmad' }],
        students: [
          { id: '26801', regNo: '26801', name: 'Zain Saeed', fatherName: 'Saeed Ahmad', familyId: 'F9', className: 'One', sex: 'Male', status: 'Active' },
        ],
        // Note: November 2026 has Rs. 900 unpaid, and December 2026 is intentionally skipped!
        bills: [
          { id: '26801-November-2026', studentId: '26801', month: 'November 2026', tuition: 1500, totalPayable: 1500, received: 600, remaining: 900, paymentStatus: 'Partial', receiptNo: 1 },
        ],
        payments: [
          { id: 'p-26801-nov', studentId: '26801', familyId: 'F9', month: 'November 2026', amount: 600, date: '2026-11-10' },
        ],
        marks: [],
      },
    }, token)
    expect(restoreRes.ok).toBe(true)

    // 1. Yearly visual sheets for 2026 and 2027 are synced on restore
    expect(gas.sheets.get('Fee Register 2026')).toBeDefined()
    expect(gas.sheets.get('Fee Register 2027')).toBeDefined()

    // 2. getAllData(year=2027) must preserve Zain's latest closing 2026 bill (Nov 2026) even though Dec 2026 was skipped
    const data2027 = gas.callGet({ action: 'getAllData', year: '2027', token, callback: 'cb2027' }).data
    expect(data2027.bills.some((b) => b.studentId === '26801' && b.month === 'November 2026' && b.remaining === 900)).toBe(true)

    // 3. Generating January 2027 & February 2027 bills must carry forward Nov 2026 remaining (900) across the skipped December!
    const genJan = gas.callPost('generateBills', { month: 'January 2027' }, token)
    expect(genJan.ok).toBe(true)
    const genFeb = gas.callPost('generateBills', { month: 'February 2027' }, token)
    expect(genFeb.ok).toBe(true)

    const afterGen = gas.callGet({ action: 'getAllData', year: '2027', token, callback: 'cbAfterGen' }).data
    const janBill = afterGen.bills.find((b) => b.month === 'January 2027')
    const febBill = afterGen.bills.find((b) => b.month === 'February 2027')
    expect(janBill).toMatchObject({ arrears: 900, totalPayable: 2400, remaining: 2400 })
    expect(febBill).toMatchObject({ arrears: 2400, totalPayable: 3900, remaining: 3900 })

    // 4. Paying Rs. 400 on November 2026 must cascade across BOTH January 2027 and February 2027!
    const cascadePay = gas.callPost('recordPayment', { studentId: '26801', month: 'November 2026', amount: 400, date: '2026-11-25' }, token)
    expect(cascadePay.ok).toBe(true)
    expect(cascadePay.data.updatedBills).toEqual(expect.arrayContaining([
      expect.objectContaining({ month: 'November 2026', remaining: 500 }),
      expect.objectContaining({ month: 'January 2027', arrears: 500, totalPayable: 2000, remaining: 2000 }),
      expect.objectContaining({ month: 'February 2027', arrears: 2000, totalPayable: 3500, remaining: 3500 }),
    ]))

    // 5. Refresh Visual Sheets removes legacy duplicate tabs while keeping Fee/Result Register YYYY and all 10 core tabs
    const ss = gas.api.SpreadsheetApp.getActiveSpreadsheet()
    ss.insertSheet('Result_Register')
    ss.insertSheet('Fee_Register')
    ss.insertSheet('Marks_2026')
    ss.insertSheet('Sheet Check')
    const refreshRes = gas.api.refreshVisualSheets({ name: 'Rizwan', role: 'Owner' })
    expect(refreshRes.refreshed).toBe(true)
    expect(refreshRes.removedTabs).toEqual(expect.arrayContaining(['Result_Register', 'Fee_Register', 'Marks_2026', 'Sheet Check']))
    expect(gas.sheets.get('Result_Register')).toBeUndefined()
    expect(gas.sheets.get('Fee_Register')).toBeUndefined()
    expect(gas.sheets.get('Marks_2026')).toBeUndefined()
    expect(gas.sheets.get('Sheet Check')).toBeUndefined()
    expect(gas.sheets.get('Fee Register 2026')).toBeDefined()
    expect(gas.sheets.get('Result Register 2026')).toBeDefined()
    expect(gas.sheets.get('Fee Register 2027')).toBeDefined()
    expect(gas.sheets.get('Result Register 2027')).toBeDefined()
    expect(gas.sheetOrder).toHaveLength(14)
  })

  it('uses CacheService header cache, skips blocking flush on incremental writes, and fast-bumps PropertiesService version', () => {
    const gas = createAppsScriptHarness()
    const propsStore = new Map()
    gas.api.PropertiesService = {
      getScriptProperties: () => ({
        getProperty: (k) => (propsStore.has(k) ? propsStore.get(k) : null),
        setProperty: (k, v) => propsStore.set(k, String(v)),
        deleteProperty: (k) => propsStore.delete(k),
      }),
    }
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    expect(propsStore.get('ams_data_version')).toBe('1')
    expect(gas.cache.get('ams-hdr-2.6.0-Students')).toBe('1')

    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })
    const flushesBeforeWrite = gas.getFlushCount()

    const addRes = gas.callPost('saveStudent', {
      mode: 'create',
      student: { id: '26901', regNo: '26901', name: 'Fast Pupil', fatherName: 'Parent F', className: 'One', sex: 'Male', tuitionWaived: false, discountLocked: true },
    }, token)
    expect(addRes.ok).toBe(true)
    expect(addRes.data.dataVersion).toBe(2)
    expect(propsStore.get('ams_data_version')).toBe('2')
    // Incremental daily write must not trigger a blocking SpreadsheetApp.flush()
    expect(gas.getFlushCount()).toBe(flushesBeforeWrite)
    // Settings sheet should NOT have been re-written with dataVersion='2' when PropertiesService handled it
    const settingsRows = gas.sheets.get('Settings')._rows
    const dvRow = settingsRows.find((r) => r[0] === 'dataVersion')
    expect(dvRow?.[1]).toBe('1')
    expect(gas.callGet({ action: 'getVersion', token, callback: 'cbFastVer' }).data.dataVersion).toBe(2)

    // Regression: getAllData must report version 2 (max of PropertiesService & Settings sheet) so writes never 409
    const allAfter = gas.callGet({ action: 'getAllData', token, callback: 'cbAllAfterWrite' })
    expect(allAfter.ok).toBe(true)
    expect(allAfter.data.dataVersion).toBe(2)

    const saveRes = gas.callPost('saveSettings', {
      settings: { schoolName: 'AMS Model School', schoolMotto: 'Quality Education. Disciplined Future.' },
      expectedDataVersion: allAfter.data.dataVersion,
    }, token)
    expect(saveRes.ok).toBe(true)
    expect(saveRes.data.dataVersion).toBe(3)
  })

  it('supports login includeInitialData, respects oralMarksEnabledByClass in saveMarks, and handles promoteClass graduation without creating duplicate register sheets', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')

    // 1. Login with includeInitialData updates Last_Login and embeds initialData
    const loginRes = gas.callPost('login', {
      name: 'Rizwan',
      password: 'owner@1234',
      role: 'Owner',
      includeInitialData: true,
      year: 2026,
    })
    expect(loginRes.ok).toBe(true)
    const token = loginRes.data.token
    expect(loginRes.data.initialData).toBeDefined()
    expect(loginRes.data.initialData.activeYear).toBe(2026)
    const usersSheet = gas.sheets.get('Users')
    const lastLoginIdx = usersSheet._rows[0].indexOf('Last_Login')
    expect(usersSheet._rows[1][lastLoginIdx]).toBeTruthy()

    // Seed students in Class One, Eight, Ten and subjects with oralMarksEnabledByClass: { One: false }
    const restoreRes = gas.callPost('restoreBackup', {
      backup: {
        settings: {
          sessionLabel: '2026-27',
          feeRates: { One: 1500, Eight: 1800, Nine: 2000, Ten: 2200 },
          paperFundMonths: [],
          examFeeMonths: [],
          oralMarksEnabledByClass: { One: false, Nine: false, Ten: true },
          subjectsByClass: {
            One: [{ subject: 'English', maxWritten: 100, maxOral: 50 }],
            Two: [{ subject: 'English', maxWritten: 100, maxOral: 50 }],
            Nine: [{ subject: 'English', maxWritten: 100, maxOral: 50 }],
          },
        },
        families: [
          { Family_ID: 'F1', Father_Name: 'Akram Khan' },
          { Family_ID: 'F2', Father_Name: 'Saleem Raza' },
        ],
        students: [
          { id: '26911', regNo: '26911', name: 'Hina Akram', fatherName: 'Akram Khan', familyId: 'F1', className: 'One', rollNo: '1', sex: 'Female', status: 'Active' },
          { id: '26912', regNo: '26912', name: 'Usman Saleem', fatherName: 'Saleem Raza', familyId: 'F2', className: 'Eight', rollNo: '1', sex: 'Male', status: 'Active' },
          { id: '26913', regNo: '26913', name: 'Bilal Raza', fatherName: 'Saleem Raza', familyId: 'F2', className: 'Ten', rollNo: '1', sex: 'Male', status: 'Active' },
        ],
        bills: [],
        payments: [],
        marks: [],
      },
    }, token)
    expect(restoreRes.ok).toBe(true)

    // 2. saveMarks honors oralMarksEnabledByClass: { One: false } even when Subjects_Config has Max_Oral = 50
    const marksOneRes = gas.callPost('saveMarks', {
      marks: [
        { id: '26911-2026-27-1st-English', studentId: '26911', className: 'One', session: '2026-27', term: '1st', subject: 'English', written: 80, oral: 20 },
        { id: '26911-2026-27-2nd-English', studentId: '26911', className: 'One', session: '2026-27', term: '2nd', subject: 'English', written: 70, oral: 0 },
        { id: '26911-2026-27-Final-English', studentId: '26911', className: 'One', session: '2026-27', term: 'Final', subject: 'English', written: 90, oral: 0 },
      ],
    }, token)
    expect(marksOneRes.ok).toBe(true)
    expect(marksOneRes.data.marks[0]).toMatchObject({ written: 80, oral: 0, total: 80 })
    expect(gas.sheets.get('Result Register 2026')).toBeDefined()
    expect(gas.sheets.get('Marks 2026')).toBeUndefined()
    expect(gas.sheets.get('Exam Marks')._rows.slice(1)).toHaveLength(3)

    // 3. promoteClass handles normal promotion (Eight -> Nine) and graduation (Ten -> Passed Out)
    const promoNormal = gas.callPost('promoteClass', { fromClass: 'Eight', toClass: 'Nine', holdStudentIds: [] }, token)
    expect(promoNormal.ok).toBe(true)
    expect(promoNormal.data).toHaveLength(1)
    expect(promoNormal.data[0]).toMatchObject({ Student_ID: '26912', Class: 'Nine', Roll_No: '1', Status: 'Active' })

    const promoGrad = gas.callPost('promoteClass', { fromClass: 'Ten', toClass: 'Passed Out', holdStudentIds: [] }, token)
    expect(promoGrad.ok).toBe(true)
    expect(promoGrad.data[0]).toMatchObject({ Student_ID: '26913', Class: 'Ten', Status: 'Passed Out' })

    const afterPromoData = gas.callGet({ action: 'getAllData', year: '2026', token, callback: 'cbPromo' }).data
    expect(afterPromoData.settings.classAcademicYears.Eight).toBe('2027-28')
    expect(afterPromoData.settings.classPromotions.Ten.count).toBe(1)

    const refreshAll = gas.api.refreshVisualSheets({ name: 'Rizwan', role: 'Owner' })
    expect(refreshAll.canonicalTabs).toHaveLength(14)
    expect(refreshAll.years).toEqual(expect.arrayContaining([2026, 2027]))
    expect(refreshAll.marksYears).toEqual(expect.arrayContaining([2026, 2027]))
    expect(refreshAll.removedTabs).toEqual([])
  })

  it('shows N/A for unconfigured class subjects, computes 300 Max when Oral is OFF, and deduplicates edited marks regardless of Marks_ID', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    const restoreRes = gas.callPost('restoreBackup', {
      backup: {
        settings: {
          sessionLabel: '2026-27',
          feeRates: { PGJ: 1200, One: 1500 },
          paperFundMonths: [],
          examFeeMonths: [],
          oralMarksEnabledByClass: {},
          subjectsByClass: {
            PGJ: [
              { subject: 'English', maxWritten: 100, maxOral: 50, order: 1 },
              { subject: 'Mathematics', maxWritten: 100, maxOral: 50, order: 2 },
              { subject: 'Urdu', maxWritten: 100, maxOral: 50, order: 3 },
            ],
            One: [
              { subject: 'English', maxWritten: 100, maxOral: 50, order: 1 },
              { subject: 'Mathematics', maxWritten: 100, maxOral: 50, order: 2 },
              { subject: 'Urdu', maxWritten: 100, maxOral: 50, order: 3 },
              { subject: 'Islamic Studies', maxWritten: 100, maxOral: 50, order: 4 },
              { subject: 'Science', maxWritten: 100, maxOral: 50, order: 5 },
              { subject: 'Social Studies', maxWritten: 100, maxOral: 50, order: 6 },
            ],
          },
        },
        families: [{ Family_ID: 'F298', Father_Name: 'Muhammad Iqbal' }],
        students: [
          { id: '26045', regNo: '26045', name: 'Ali Abbas', fatherName: 'Muhammad Iqbal', familyId: 'F298', className: 'PGJ', rollNo: '1', sex: 'Male', status: 'Active' },
        ],
        bills: [],
        payments: [],
        marks: [],
      },
    }, token)
    expect(restoreRes.ok).toBe(true)

    // Pre-seed two legacy/duplicate Exam Marks rows with different Marks_IDs for Final English (57 old, 57 dup)
    const marksSheet = gas.sheets.get('Exam Marks')
    marksSheet.appendRow(['legacy-id-1', '26045', 'Ali Abbas', 'PGJ', '2026-27', 'Final', 'English', 57, 0, 57, 0, false, false])
    marksSheet.appendRow(['legacy-id-2', '26045', 'Ali Abbas', 'PGJ', '2026-27', 'Final', 'English', 57, 0, 57, 0, false, false])

    const flushesBeforeMarksEdit = gas.getFlushCount()

    // Edit Final marks with a new frontend Marks_ID: should update in-place, delete duplicate, avoid flush, and save 77 (not revert to 57)
    const saveEditRes = gas.callPost('saveMarks', {
      marks: [
        { id: '26045-2026-27-Final-English', studentId: '26045', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'English', written: 77, oral: 0, maxWritten: 100, maxOral: 0 },
        { id: '26045-2026-27-Final-Mathematics', studentId: '26045', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'Mathematics', written: 85, oral: 0, maxWritten: 100, maxOral: 0 },
        { id: '26045-2026-27-Final-Urdu', studentId: '26045', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'Urdu', written: 91, oral: 0, maxWritten: 100, maxOral: 0 },
      ],
    }, token)
    expect(saveEditRes.ok).toBe(true)
    expect(gas.getFlushCount()).toBe(flushesBeforeMarksEdit)

    const reloaded = gas.callGet({ action: 'getAllData', year: '2026', token, callback: 'cbPgj' }).data
    const engMarks = reloaded.marks.filter((m) => m.studentId === '26045' && m.term === 'Final' && m.subject === 'English')
    expect(engMarks).toHaveLength(1)
    expect(engMarks[0].written).toBe(77)
    expect(gas.sheets.get('Result Register 2026')).toBeDefined()
    const rr2026Text = gas.sheets.get('Result Register 2026')._rows.map((r) => r.join(' | ')).join('\n')
    expect(rr2026Text).toContain('Ali Abbas')
    expect(rr2026Text).toContain('253')

    // Saving Final English with session '2026-2027' updates the same Exam Marks row cleanly without duplicate creation
    const spanEditRes = gas.callPost('saveMarks', {
      marks: [
        { studentId: '26045', className: 'PGJ', session: '2026-2027', term: 'Final', subject: 'English', written: 79, oral: 0, maxWritten: 100, maxOral: 0 },
      ],
    }, token)
    expect(spanEditRes.ok).toBe(true)
    const afterSpanReload = gas.callGet({ action: 'getAllData', year: '2026', token, callback: 'cbPgjSpan' }).data
    const engSpanMarks = afterSpanReload.marks.filter((m) => m.studentId === '26045' && m.term === 'Final' && m.subject === 'English')
    expect(engSpanMarks).toHaveLength(1)
    expect(engSpanMarks[0].written).toBe(79)
  })

  it('eliminates Settings structural and synonymous key redundancy, migrates legacy Marks/Monthly_Billing without data loss, and cleans duplicate mirror tabs automatically', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    // 1. Seed Settings with legacy redundant structural blobs + synonymous duplicate keys
    const settingsSheet = gas.sheets.get('Settings')
    settingsSheet.appendRow(['feeRates', JSON.stringify({ One: 9999 })])
    settingsSheet.appendRow(['paperFundRates', JSON.stringify({ One: 999 })])
    settingsSheet.appendRow(['examFeeRates', JSON.stringify({ One: 888 })])
    settingsSheet.appendRow(['subjectsByClass', JSON.stringify({ One: [{ subject: 'OldBlobSubject', maxWritten: 50, maxOral: 0 }] })])
    settingsSheet.appendRow(['passPercentage', '41'])
    settingsSheet.appendRow(['subjectPassPercentage', '36'])
    settingsSheet.appendRow(['Receipt_Counter', '3'])
    settingsSheet.appendRow(['receiptCounter', '17'])
    settingsSheet.appendRow(['Session', '2025-26'])

    const saveRes = gas.callPost('saveSettings', {
      settings: {
        schoolName: 'AMS Clean Campus',
        overallPassPercentage: 45,
        passPercentage: 45,
        defaultSubjectPassPercent: 40,
        subjectPassPercentage: 40,
        sessionLabel: '2026-27',
        feeRates: { One: 1700 },
        paperFundRates: { One: 400 },
        examFeeRates: { One: 300 },
        subjectsByClass: { One: [{ subject: 'English', maxWritten: 100, maxOral: 0 }] },
      },
    }, token)
    expect(saveRes.ok).toBe(true)

    const settingsRows = gas.sheets.get('Settings')._rows
    const settingsKeys = settingsRows.slice(1).map((r) => r[0])
    expect(settingsKeys).not.toContain('feeRates')
    expect(settingsKeys).not.toContain('paperFundRates')
    expect(settingsKeys).not.toContain('examFeeRates')
    expect(settingsKeys).not.toContain('subjectsByClass')
    expect(settingsKeys).not.toContain('passPercentage')
    expect(settingsKeys).not.toContain('subjectPassPercentage')
    expect(settingsKeys).not.toContain('Receipt_Counter')
    expect(settingsKeys).not.toContain('Session')
    expect(settingsRows.find((r) => r[0] === 'receiptCounter')?.[1]).toBe('17')
    expect(settingsRows.find((r) => r[0] === 'sessionLabel')?.[1]).toBe('2026-27')
    // Ensure every key in Settings is strictly unique
    expect(new Set(settingsKeys).size).toBe(settingsKeys.length)

    // Verify canonical tables hold authoritative rates & subjects
    const feeRows = gas.sheets.get('Fee Structure')._rows
    expect(feeRows.some((r) => r[0] === 'One' && Number(r[1]) === 1700)).toBe(true)
    const subRows = gas.sheets.get('Subjects Config')._rows
    expect(subRows.some((r) => r[0] === 'One' && r[1] === 'English')).toBe(true)

    // 2. Simulate legacy Marks / 2026 / Marks 2026 plus duplicate clutter tabs & confirm zero data loss + automatic yearly register preservation
    const ss = gas.api.SpreadsheetApp.getActiveSpreadsheet()
    const legacyMarks = ss.insertSheet('Marks')
    legacyMarks.appendRow(['Marks_ID', 'Student_ID', 'Student_Name', 'Class', 'Session', 'Term_Type', 'Subject', 'Written', 'Oral', 'Total', 'Position', 'Absent', 'Whole_Term_Absent'])
    legacyMarks.appendRow(['25062-2026-27-Final-English', '25062', 'Kiswah Fatima', 'PGJ', '2026-27', 'Final', 'English', 88, 0, 88, 1, false, false])
    ss.insertSheet('Marks_2026')
    ss.insertSheet('Marks 2026')
    ss.insertSheet('2026')
    ss.insertSheet('Sheet Check')
    ss.insertSheet('Sheet1')
    ss.insertSheet('Result_Register')

    // Remove yearly tabs & simulate upgrading from non-register 2.6.0 rollover marker so automatic new-year creation runs
    ss.deleteSheet(ss.getSheetByName('Fee Register 2026'))
    ss.deleteSheet(ss.getSheetByName('Result Register 2026'))
    gas.cache.set('ams-rollover-marker', '2.6.0:2026')
    const afterCleanupLoad = gas.callGet({ action: 'getAllData', year: '2026', token, callback: 'cbClean' })
    expect(afterCleanupLoad.ok).toBe(true)
    expect(afterCleanupLoad.data.marks.some((m) => m.studentId === '25062' && m.written === 88)).toBe(true)
    expect(afterCleanupLoad.data.settings.overallPassPercentage).toBe(45)
    expect(afterCleanupLoad.data.settings.passPercentage).toBe(45)

    // Duplicate/obsolete tabs are gone while Fee Register YYYY & Result Register YYYY (2026 & 2027) are auto-created and ordered first
    expect(gas.sheets.get('Marks')).toBeUndefined()
    expect(gas.sheets.get('Marks 2026')).toBeUndefined()
    expect(gas.sheets.get('Marks_2026')).toBeUndefined()
    expect(gas.sheets.get('2026')).toBeUndefined()
    expect(gas.sheets.get('Sheet Check')).toBeUndefined()
    expect(gas.sheets.get('Sheet1')).toBeUndefined()
    expect(gas.sheets.get('Result_Register')).toBeUndefined()
    expect(gas.sheets.get('Fee Register 2026')).toBeDefined()
    expect(gas.sheets.get('Result Register 2026')).toBeDefined()
    expect(gas.sheets.get('Fee Register 2027')).toBeDefined()
    expect(gas.sheets.get('Result Register 2027')).toBeDefined()
    expect(gas.sheetOrder).toEqual([
      'Fee Register 2026',
      'Result Register 2026',
      'Fee Register 2027',
      'Result Register 2027',
      'Students',
      'Families',
      'Monthly Billing',
      'Payments',
      'Exam Marks',
      'Fee Structure',
      'Subjects Config',
      'Users',
      'Settings',
      'Activity History',
    ])
  })

  it('supports Owner login with extra spaces/duplicate rows, restricts changePassword to Owner, and persists password updates immediately even with blank User_ID', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Mazhar Qayyum', 'OldPass@123', 'Clerk', 'admin@1234')

    // Simulate a legacy/manually edited Users row with double spaces and missing User_ID alongside an older Owner row
    const usersSheet = gas.sheets.get('Users')
    const headers = usersSheet._rows[0]
    const idCol = headers.indexOf('User_ID')
    const nameCol = headers.indexOf('Name')
    const roleCol = headers.indexOf('Role')
    const hashCol = headers.indexOf('Password_Hash')
    const activeCol = headers.indexOf('Active')

    // Clear User_ID on Row 2 and insert double space in Name
    usersSheet._rows[1][idCol] = ''
    usersSheet._rows[1][nameCol] = 'Mazhar  Qayyum'

    // Also add an older stale duplicate Owner row above or below with a different password
    const dupRow = ['', 'Mazhar Qayyum', 'Owner', 'oldsalt$wronghash', 'true', '']
    usersSheet._rows.splice(1, 0, dupRow)

    // Admin must NOT be allowed to changePassword or saveUser
    const adminLogin = gas.callPost('login', { name: 'Clerk', password: 'admin@1234', role: 'Admin' })
    expect(adminLogin.ok).toBe(true)
    const adminToken = adminLogin.data.token
    const adminChangePass = gas.callPost('changePassword', { targetRole: 'Admin', currentPassword: 'admin@1234', newPassword: 'NewAdmin@99' }, adminToken)
    expect(adminChangePass.ok).toBe(false)
    expect(adminChangePass.error).toMatch(/restricted to Owner/i)

    // Owner login still succeeds despite duplicate row, double space in sheet, and empty User_ID (and backfills User_ID)
    const ownerLogin = gas.callPost('login', { name: 'Mazhar Qayyum', password: 'OldPass@123', role: 'Owner' })
    expect(ownerLogin.ok).toBe(true)
    const ownerToken = ownerLogin.data.token
    expect(usersSheet._rows[2][idCol]).toBeTruthy()

    // Owner updates Owner password directly without needing currentPassword (Settings -> Change Owner Password)
    const updRes = gas.callPost('changePassword', {
      targetRole: 'Owner',
      targetUserId: usersSheet._rows[2][idCol],
      newPassword: 'Mazhar@1234',
    }, ownerToken)
    expect(updRes.ok).toBe(true)

    // Owner can immediately sign in with the updated password
    const reLogin = gas.callPost('login', { name: 'Mazhar Qayyum', password: 'Mazhar@1234', role: 'Owner' })
    expect(reLogin.ok).toBe(true)

    // Owner can also reset Admin password via saveUser even when Admin row had empty User_ID initially
    const adminRowIdx = usersSheet._rows.findIndex((r, idx) => idx > 0 && r[roleCol] === 'Admin')
    expect(adminRowIdx).toBeGreaterThan(0)
    usersSheet._rows[adminRowIdx][idCol] = ''
    const listed = gas.callPost('listUsers', {}, ownerToken)
    expect(listed.ok).toBe(true)
    const clerkUser = listed.data.find((u) => u.role === 'Admin')
    expect(clerkUser.id).toBeTruthy()

    const resetAdmin = gas.callPost('saveUser', { id: clerkUser.id, password: 'ClerkNew@2026' }, ownerToken)
    expect(resetAdmin.ok).toBe(true)
    expect(gas.callPost('login', { name: 'Clerk', password: 'ClerkNew@2026', role: 'Admin' }).ok).toBe(true)
    expect(usersSheet._rows[2][hashCol]).toBeTruthy()
    expect(usersSheet._rows[2][activeCol]).toBe('true')
  })

  it('skips yearly register rebuilds and flushes when saveSettings only updates non-structural fields like schoolAddress', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    // Baseline settings payload containing unchanged sessionLabel, classOrder, grades, feeRates, subjectsByClass
    const baseline = {
      schoolName: 'AMS Model School',
      schoolAddress: 'Ada Lona Mor',
      schoolPhone: '+92 3011234567',
      sessionLabel: '2026-27',
      classOrder: ['Nursery', 'KG', 'PGJ', 'PGS', 'One', 'Two'],
      grades: [{ grade: 'A+', minimum: 80 }, { grade: 'A', minimum: 70 }, { grade: 'F', minimum: 0 }],
      overallPassPercentage: 33,
      feeRates: { One: 1500 },
      subjectsByClass: { One: [{ subject: 'English', maxWritten: 100, maxOral: 0 }] },
    }
    expect(gas.callPost('saveSettings', { settings: baseline }, token).ok).toBe(true)

    const histBefore = gas.sheets.get('Activity History')._rows.length
    const flushesBefore = gas.getFlushCount()
    // Simulate sentinel marker in Fee Register 2026 cell Z4 — if full rebuild ran, Z4 would be overwritten
    const fee2026 = gas.sheets.get('Fee Register 2026')
    fee2026._rows[0][0] = 'SENTINEL_KEEP'

    // Resend full baseline object with ONLY schoolAddress changed
    const quickSave = gas.callPost('saveSettings', {
      settings: {
        ...baseline,
        schoolAddress: 'Ada Lona Mor near Fast University',
      },
    }, token)
    expect(quickSave.ok).toBe(true)
    expect(gas.getFlushCount()).toBe(flushesBefore)
    // Fee Register 2026 was NOT rebuilt because sessionLabel & classOrder were unchanged
    expect(fee2026._rows[0][0]).toBe('SENTINEL_KEEP')
    // Only 1 Activity History entry (for schoolAddress), not 10+ unchanged keys or Subjects_Config
    const histAfter = gas.sheets.get('Activity History')._rows.slice(histBefore)
    expect(histAfter).toHaveLength(1)
    expect(histAfter[0][histAfter[0].length - 4]).toBe('Settings/schoolAddress')
  })

  it('updates only session banners on sessionLabel change (including en-dash) and appends new students & bills incrementally', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    // Create initial student so Fee Register 2026 & Result Register 2026 have row 4 populated
    const stu1 = gas.callPost('saveStudent', {
      mode: 'create',
      student: { regNo: '26001', name: 'Amina Tariq', fatherName: 'Tariq Mehmood', sex: 'Female', className: 'One', rollNo: '1', status: 'Active' },
    }, token)
    expect(stu1.ok).toBe(true)

    // Place a sentinel in row 4 col 9 (Jan Arrs) on Fee Register 2026 and col 9 on Result Register 2026
    const fee2026 = gas.sheets.get('Fee Register 2026')
    const res2026 = gas.sheets.get('Result Register 2026')
    fee2026._rows[3][8] = 'KEEP_ROW4'
    res2026._rows[3][8] = 'KEEP_RES4'

    // Changing sessionLabel to en-dash '2026–27' updates Row 1/2 banners WITHOUT rebuilding row 4+
    const sessSave = gas.callPost('saveSettings', {
      settings: { sessionLabel: '2026–27', schoolAddress: 'Ada Lona Mor' },
    }, token)
    expect(sessSave.ok).toBe(true)
    expect(fee2026._rows[3][8]).toBe('KEEP_ROW4')
    expect(res2026._rows[3][8]).toBe('KEEP_RES4')
    expect(String(fee2026._rows[0][0])).toContain('2026-2027')
    expect(String(res2026._rows[0][0])).toContain('2026-2027')

    // Adding a second student appends row 5 incrementally WITHOUT overwriting row 4 sentinel
    const stu2 = gas.callPost('saveStudent', {
      mode: 'create',
      student: { regNo: '26002', name: 'Bilal Khan', fatherName: 'Imran Khan', sex: 'Male', className: 'One', rollNo: '2', status: 'Active' },
    }, token)
    expect(stu2.ok).toBe(true)
    expect(fee2026._rows[3][8]).toBe('KEEP_ROW4')
    expect(fee2026._rows[4][1]).toBe('26002')
    expect(res2026._rows[3][8]).toBe('KEEP_RES4')
    expect(res2026._rows[4][1]).toBe('26002')

    // Generating May 2026 bills updates ONLY May block (col index 8 + 4*9 = 44) without wiping Jan sentinel
    const genRes = gas.callPost('generateBills', { month: 'May 2026' }, token)
    expect(genRes.ok).toBe(true)
    expect(genRes.data.generated).toBe(2)
    expect(fee2026._rows[3][8]).toBe('KEEP_ROW4')
    expect(Number(fee2026._rows[3][45])).toBeGreaterThan(0)
    expect(Number(fee2026._rows[4][45])).toBeGreaterThan(0)
  })

  it('automatically upgrades legacy Slips_Per_Page=4 spreadsheets without printLayoutVersion to 3-up Landscape and auto result cards', () => {
    const gas = createAppsScriptHarness()
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const { data: { token } } = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })

    // Simulate an older spreadsheet whose Settings tab had Slips_Per_Page = 4 and no printLayoutVersion row
    const settingsSheet = gas.sheets.get('Settings')
    const filteredRows = settingsSheet._rows.filter(
      (row) => String(row[0] || '') !== 'printLayoutVersion'
        && String(row[0] || '') !== 'slipsPerPage'
        && String(row[0] || '') !== 'Slips_Per_Page'
    )
    filteredRows.push(['Slips_Per_Page', '4'])
    settingsSheet._rows = filteredRows

    const allDataRes = gas.callGet({ action: 'getAllData', token, callback: 'cbLegacyPrint' })
    expect(allDataRes.ok).toBe(true)
    expect(allDataRes.data.settings.slipsPerPage).toBe(3)
    expect(allDataRes.data.settings.resultCardsPerPage).toBe('auto')
    expect(allDataRes.data.settings.printLayoutVersion).toBe(2)
  })
})

