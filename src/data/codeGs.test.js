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

  function makeRange(sheetObj, startRow, startCol, numRows = 1, numCols = 1) {
    return {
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
    }
  }

  function makeSheet(name) {
    const obj = {
      _rows: [],
      getName: () => name,
      setFrozenRows: () => {},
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
    getSpreadsheetTimeZone: () => 'Asia/Karachi',
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet(name) {
      const s = makeSheet(name)
      sheets.set(name, s)
      sheetOrder.push(name)
      return s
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
      base64EncodeWebSafe: (buf) =>
        Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      formatDate: (date) => {
        const d = new Date(date)
        return d.toISOString().slice(0, 10)
      },
    },
    DriveApp: {
      getFoldersByName: () => ({ hasNext: () => false }),
      createFolder: () => ({ getUrl: () => 'https://drive.google.com/folder' }),
    },
    ScriptApp: {
      getProjectTriggers: () => [],
    },
  }

  const source = readFileSync(resolve(process.cwd(), 'backend/Code.gs'), 'utf8')
  vm.createContext(context)
  vm.runInContext(source, context)

  return {
    api: context,
    sheets,
    getFlushCount: () => flushCount,
    callGet(params) {
      const out = context.doGet({ parameter: params })
      return JSON.parse(out.getContent())
    },
    callPost(action, data = {}, token = '') {
      const out = context.doPost({
        postData: { contents: JSON.stringify({ action, data, token }) },
      })
      return JSON.parse(out.getContent())
    },
  }
}

describe('backend/Code.gs end-to-end simulation', () => {
  it('initializes sheets, Owner + Admin auth, restores 268-student seed, preserves string settings & Fee_Structure rates across getAllData', () => {
    const gas = createAppsScriptHarness()

    // Before setup: ping reports sheets not ready
    const initialPing = gas.callGet({ action: 'ping' })
    expect(initialPing).toMatchObject({ ok: true, sheetsReady: false, hasOwner: false, hasAdmin: false })

    // Run setupQuickStart (creates tabs, Owner & Admin)
    gas.api.setupQuickStart('Rizwan', 'owner@1234', 'Clerk', 'admin@1234')
    const readyPing = gas.callGet({ action: 'ping' })
    expect(readyPing).toMatchObject({ ok: true, sheetsReady: true, hasOwner: true, hasAdmin: true })

    // Rejects wrong password and cross-role login
    expect(gas.callPost('login', { name: 'Rizwan', password: 'wrong', role: 'Owner' }).ok).toBe(false)
    expect(gas.callPost('login', { name: 'Clerk', password: 'admin@1234', role: 'Owner' }).ok).toBe(false)

    const ownerLogin = gas.callPost('login', { name: 'Rizwan', password: 'owner@1234', role: 'Owner' })
    expect(ownerLogin.ok).toBe(true)
    const ownerToken = ownerLogin.data.token

    const adminLogin = gas.callPost('login', { name: 'Clerk', password: 'admin@1234', role: 'Admin' })
    expect(adminLogin.ok).toBe(true)
    const adminToken = adminLogin.data.token

    // Restore full official 268-student dataset as Owner
    const official = JSON.parse(
      readFileSync(resolve(process.cwd(), 'public/AMS_Official_NovDec_2026.json'), 'utf8'),
    )
    const restoreRes = gas.callPost('restoreBackup', { backup: official }, ownerToken)
    expect(restoreRes.ok).toBe(true)
    expect(restoreRes.data.students).toBe(268)
    expect(restoreRes.data.bills).toBe(536)

    // Save Settings with string leading zeros, fee rates, paperFundRates, examFeeRates, pass percentages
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
          feeRates: { ...official.settings.feeRates, Eight: 2250 },
          paperFundRates: { ...(official.settings.paperFundRates || {}), Eight: 650 },
          examFeeRates: { ...(official.settings.examFeeRates || {}), Eight: 350 },
        },
      },
      ownerToken,
    )
    expect(saveRes.ok).toBe(true)

    // Admin is blocked from changing Owner-only settings
    const blockedAdminSave = gas.callPost('saveSettings', { settings: { schoolName: 'Hijacked' } }, adminToken)
    expect(blockedAdminSave.ok).toBe(false)
    expect(blockedAdminSave.error).toMatch(/Owner/i)

    // Admin IS allowed to save Admin evaluation / fee settings
    const allowedAdminSave = gas.callPost(
      'saveSettings',
      { settings: { overallPassPercentage: 42, defaultSubjectPassPercent: 35 } },
      adminToken,
    )
    expect(allowedAdminSave.ok).toBe(true)

    // Read full state back as another device and confirm exact parity
    const allDataRes = gas.callPost('getAllData', {}, ownerToken)
    expect(allDataRes.ok).toBe(true)
    const loaded = allDataRes.data
    expect(loaded.students).toHaveLength(268)
    expect(loaded.families).toHaveLength(158)
    expect(loaded.bills).toHaveLength(536)
    expect(loaded.marks).toHaveLength(0)
    expect(loaded.advanceCredits).toHaveLength(9)
    expect(loaded._officialSeedVersion).toBe(official._officialSeedVersion || 'nov-dec-2026-v1')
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
})
