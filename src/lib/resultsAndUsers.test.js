import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  calculateClassResults,
  calculateClassStats,
  nextRegistrationNumber,
  naturalCompare,
  DEFAULT_SETTINGS,
} from './fees.js'
import {
  initializeFirstRunPasswords,
  authenticateLocalUser,
  listLocalUsers,
  saveLocalUser,
  deactivateLocalUser,
} from './auth.js'
import { LocalAdapter } from '../data/adapter.js'

function createStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  }
}

describe('PART 2: Results Pass / Fail Rules & Class Performance', () => {
  it('fails a student who failed one subject even if overall score is 90%', () => {
    // 6 subjects, max 150 each (total 900)
    // 5 subjects scored 140/150, 1 subject scored 40/150 (pass marks 49)
    // Total = 740 / 900 = 82.2% (or higher), but failed 1 subject
    const studentMarks = [
      { subject: 'English', written: 95, oral: 45, maxWritten: 100, maxOral: 50, passMarks: 49 },
      { subject: 'Mathematics', written: 95, oral: 45, maxWritten: 100, maxOral: 50, passMarks: 49 },
      { subject: 'Urdu', written: 95, oral: 45, maxWritten: 100, maxOral: 50, passMarks: 49 },
      { subject: 'Islamic Studies', written: 95, oral: 45, maxWritten: 100, maxOral: 50, passMarks: 49 },
      { subject: 'Science', written: 95, oral: 45, maxWritten: 100, maxOral: 50, passMarks: 49 },
      { subject: 'Social Studies', written: 30, oral: 10, maxWritten: 100, maxOral: 50, passMarks: 49 }, // 40 < 49 => FAIL
    ]

    const results = [
      { id: 's1', studentId: 's1', name: 'High scorer but failed 1 subject', marks: studentMarks },
    ]

    const calculated = calculateClassResults(results, DEFAULT_SETTINGS.grades, 'zero', {
      overallPassPercentage: 33,
      failedStudentsGetPosition: false,
    })

    expect(calculated[0].isPassed).toBe(false)
    expect(calculated[0].resultStatus).toBe('Fail')
    expect(calculated[0].failedSubjects).toContain('Social Studies')
    expect(calculated[0].position).toBe('-')
  })

  it('marks a student with any absent subject as FAIL', () => {
    const studentMarks = [
      { subject: 'English', written: 90, oral: 45, maxWritten: 100, maxOral: 50, passMarks: 49 },
      { subject: 'Mathematics', absent: true, maxWritten: 100, maxOral: 50, passMarks: 49 },
    ]

    const results = [{ id: 's2', studentId: 's2', name: 'Absent in math', marks: studentMarks }]
    const calculated = calculateClassResults(results, DEFAULT_SETTINGS.grades, 'zero', {
      overallPassPercentage: 33,
      failedStudentsGetPosition: false,
    })

    expect(calculated[0].isPassed).toBe(false)
    expect(calculated[0].resultStatus).toBe('Fail')
    expect(calculated[0].hasAbsent).toBe(true)
    expect(calculated[0].position).toBe('-')
  })

  it('assigns positions to passing students and assigns "-" to failed students when setting is false', () => {
    const students = [
      {
        id: 's1',
        name: 'Pass 1',
        marks: [{ subject: 'English', written: 80, oral: 40, maxWritten: 100, maxOral: 50, passMarks: 49 }], // 120
      },
      {
        id: 's2',
        name: 'Pass 2 (Tie)',
        marks: [{ subject: 'English', written: 80, oral: 40, maxWritten: 100, maxOral: 50, passMarks: 49 }], // 120
      },
      {
        id: 's3',
        name: 'Pass 3',
        marks: [{ subject: 'English', written: 60, oral: 30, maxWritten: 100, maxOral: 50, passMarks: 49 }], // 90
      },
      {
        id: 's4',
        name: 'Fail Student',
        marks: [{ subject: 'English', written: 20, oral: 10, maxWritten: 100, maxOral: 50, passMarks: 49 }], // 30 < 49
      },
    ]

    // With failedStudentsGetPosition = false (default)
    const resNoPos = calculateClassResults(students, DEFAULT_SETTINGS.grades, 'zero', {
      overallPassPercentage: 33,
      failedStudentsGetPosition: false,
    })

    expect(resNoPos.find((s) => s.id === 's1').position).toBe(1)
    expect(resNoPos.find((s) => s.id === 's2').position).toBe(1) // Tie at 1
    expect(resNoPos.find((s) => s.id === 's3').position).toBe(2) // 2nd position follows cleanly
    expect(resNoPos.find((s) => s.id === 's4').position).toBe('-')

    // With failedStudentsGetPosition = true
    const resWithPos = calculateClassResults(students, DEFAULT_SETTINGS.grades, 'zero', {
      overallPassPercentage: 33,
      failedStudentsGetPosition: true,
    })
    expect(resWithPos.find((s) => s.id === 's4').position).toBe(3) // Ranked sequentially after passing
  })

  it('calculates class performance statistics, topPositions (including ties), and distribution correctly', () => {
    const results = [
      { id: '1', percentage: 86.67, isPassed: true, isAllAbsent: false, total: 260, position: 1 },
      { id: '1b', percentage: 86.67, isPassed: true, isAllAbsent: false, total: 260, position: 1 },
      { id: '2', percentage: 83.33, isPassed: true, isAllAbsent: false, total: 250, position: 2 },
      { id: '3', percentage: 55, isPassed: true, isAllAbsent: false, total: 330, position: 3 },
      { id: '4', percentage: 25, isPassed: false, isAllAbsent: false, total: 150, position: '-' },
      { id: '5', percentage: 0, isPassed: false, isAllAbsent: true, total: 0, position: '-' },
    ]

    const stats = calculateClassStats(results)
    expect(stats.total).toBe(6)
    expect(stats.appearedCount).toBe(5)
    expect(stats.passedCount).toBe(4)
    expect(stats.failedCount).toBe(1)
    expect(stats.absentCount).toBe(1)
    expect(stats.passPercentage).toBe(80)
    expect(stats.top3).toHaveLength(3)
    expect(stats.topPositions.map((r) => ({ id: r.id, pos: r.position }))).toEqual([
      { id: '3', pos: 3 },
      { id: '1', pos: 1 },
      { id: '1b', pos: 1 },
      { id: '2', pos: 2 },
    ])
    expect(stats.distribution.under33).toBe(1)
    expect(stats.distribution.from80plus).toBe(3)
  })
})

describe('PART 5: User Management with Names & Roles', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('initializes first-run passwords with names and allows authenticating with display names or roles', async () => {
    await initializeFirstRunPasswords({
      ownerPassword: 'ownerPass123',
      adminPassword: 'adminPass123',
      ownerName: 'Zafar Ali',
      adminName: 'Sara Bibi',
    })

    const users = listLocalUsers()
    expect(users).toHaveLength(2)
    expect(users.find((u) => u.role === 'Owner').name).toBe('Zafar Ali')
    expect(users.find((u) => u.role === 'Admin').name).toBe('Sara Bibi')

    // Login with role
    const loginRole = await authenticateLocalUser('Owner', 'ownerPass123')
    expect(loginRole.name).toBe('Zafar Ali')

    // Login with name
    const loginName = await authenticateLocalUser('Zafar Ali', 'ownerPass123')
    expect(loginName.role).toBe('Owner')

    const adminLogin = await authenticateLocalUser('Sara Bibi', 'adminPass123')
    expect(adminLogin.role).toBe('Admin')
  })

  it('allows the Owner to create and deactivate additional Admin accounts', async () => {
    await initializeFirstRunPasswords({
      ownerPassword: 'ownerPass123',
      adminPassword: 'adminPass123',
    })

    // Owner creates a new Admin account
    await saveLocalUser({
      name: 'Bilal Ahmed',
      role: 'Admin',
      password: 'bilalPass123',
    }, 'Owner')

    const usersAfterAdd = listLocalUsers()
    expect(usersAfterAdd).toHaveLength(3)
    const bilal = usersAfterAdd.find((u) => u.name === 'Bilal Ahmed')
    expect(bilal).toBeDefined()
    expect(bilal.active).toBe(true)

    // Authenticate as new Admin
    const bilalLogin = await authenticateLocalUser('Bilal Ahmed', 'bilalPass123')
    expect(bilalLogin.role).toBe('Admin')

    // Deactivate Bilal
    await deactivateLocalUser(bilal.id, 'Owner')
    await expect(authenticateLocalUser('Bilal Ahmed', 'bilalPass123'))
      .rejects.toThrow(/deactivated/)
  })
})

describe('PART 6: Alphanumeric Registration Numbers & Sorting', () => {
  it('generates alphanumeric registration numbers according to configured prefix, year, and serial length', () => {
    const students = [
      { regNo: 'A26001' },
      { regNo: 'A26002' },
      { regNo: 'A26012' },
    ]

    const next = nextRegistrationNumber(students, 2026, {
      numberingPrefix: 'A',
      numberingYearFormat: 'year2',
      numberingSerialLength: 3,
    })

    expect(next).toBe('A26013')
  })

  it('sorts alphanumeric registration numbers in natural order', () => {
    const list = ['A26010', 'A26002', 'A26001', 'A26020', 'A26009']
    const sorted = [...list].sort(naturalCompare)
    expect(sorted).toEqual(['A26001', 'A26002', 'A26009', 'A26010', 'A26020'])
  })
})

describe('PART 1: Adapter No-Fee Payment Enforcement', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage())
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('strictly rejects receiving money for a No Fee student in the data layer', async () => {
    const adapter = new LocalAdapter()
    await adapter.initialize()

    const orphan = await adapter.saveStudent({
      name: 'Orphan Child',
      regNo: 'A26099',
      fatherName: 'Late Father',
      className: 'Nursery',
      sex: 'Male',
      exemptionStatus: 'Orphan',
    }, 'Admin', 'create')

    await expect(adapter.setReceived(orphan, 1000, '2026-10-10', 'Admin'))
      .rejects.toThrow(/marked as No Fee and cannot receive payments/)
  })
})
