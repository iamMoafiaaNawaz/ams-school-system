// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App, { FeeRegister, Login, PrintPreview, ResultsPage, SettingsPage } from './App.jsx'
import { dataAdapter } from './data/adapter.js'
import {
  DEFAULT_SETTINGS,
  canPrintVoucher,
  getStudentArrearsBreakdown,
  isNoFeeStudent,
  resolveStudentMonthAccount,
} from './lib/fees.js'
import { setActiveSession } from './lib/auth.js'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('PART 14: Oral Marks Toggle, 100% Concession Voucher Blocking & Arrears Register Tab', () => {
  describe('14.1 Oral Marks Toggle Button in ResultsPage', () => {
    it('toggles oral marks inputs ON and OFF immediately when clicking the Oral button', async () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: { Five: false },
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          Five: [
            { subject: 'English', maxWritten: 100, maxOral: 0, order: 1 },
            { subject: 'Mathematics', maxWritten: 100, maxOral: 0, order: 2 },
          ],
        },
      }
      const student = { id: 'f1', regNo: '26501', name: 'Class 5 Student', fatherName: 'F5', className: 'Five', status: 'Active' }
      const state = { students: [student], marks: [], settings }

      render(
        <ResultsPage
          students={[student]}
          state={state}
          onSaveMarks={vi.fn()}
          onPreview={vi.fn()}
          classFilter="Five"
          classes={['All Classes', 'Five']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
          refresh={vi.fn()}
        />
      )

      // Initially OFF: no oral input
      expect(document.getElementById('score-0-oral')).toBeNull()
      const toggleBtn = screen.getByRole('button', { name: /Enable Oral Exam/i })
      expect(toggleBtn.getAttribute('aria-pressed')).toBe('false')

      // Click to turn ON
      fireEvent.click(toggleBtn)
      expect(screen.getByRole('button', { name: /Oral Included: ON/i }).getAttribute('aria-pressed')).toBe('true')
      expect(document.getElementById('score-0-oral')).toBeTruthy()
      expect(document.getElementById('score-1-oral')).toBeTruthy()

      // Click again to turn OFF
      fireEvent.click(screen.getByRole('button', { name: /Oral Included: ON/i }))
      expect(screen.getByRole('button', { name: /Enable Oral Exam/i }).getAttribute('aria-pressed')).toBe('false')
      expect(document.getElementById('score-0-oral')).toBeNull()
    })
  })

  describe('14.2 100% Concession & Already Given Concession', () => {
    it('treats 100% concession (numeric, percentage string, or exemptionStatus) as No Fee and blocks vouchers', () => {
      const sNumeric = { id: 'c1', regNo: '26011', name: 'Zaid', className: 'One', discountPercent: 100 }
      const sString = { id: 'c2', regNo: '26012', name: 'Bilal', className: 'One', discount: '100%' }
      const sLabel = { id: 'c3', regNo: '26013', name: 'Hina', className: 'One', exemptionStatus: 'No Fee (100% Concession)' }

      for (const s of [sNumeric, sString, sLabel]) {
        expect(isNoFeeStudent(s, DEFAULT_SETTINGS)).toBe(true)
        expect(canPrintVoucher(s, 'November 2026', { settings: DEFAULT_SETTINGS })).toBe(false)
        const acc = resolveStudentMonthAccount({ student: s, settings: DEFAULT_SETTINGS, month: 'November 2026' })
        expect(acc.noFee).toBe(true)
        expect(acc.totalPayable).toBe(0)
        expect(acc.status).toBe('No Fee')
      }
    })

    it('blocks single voucher printing in PrintPreview with 100% Concession message', () => {
      const student = { id: 'c1', regNo: '26011', name: 'Zaid', className: 'One', discountPercent: 100 }
      render(
        <PrintPreview
          preview={{ type: 'vouchers', students: [student], month: 'November 2026', title: 'Voucher' }}
          students={[student]}
          state={{ students: [student], bills: [], payments: [], settings: DEFAULT_SETTINGS }}
          month="November 2026"
          onClose={vi.fn()}
        />
      )
      expect(screen.getAllByText(/Voucher cannot be printed/i).length).toBeGreaterThan(0)
      expect(screen.getByText(/100% Concession/i)).toBeTruthy()
    })
  })

  describe('14.3 Arrears Breakdown & Arrears Register Tab', () => {
    it('computes month-by-month arrears breakdown and displays it in Arrears Register tab', () => {
      const students = [
        { id: 's1', regNo: '26001', name: 'Ali Raza', fatherName: 'Raza', className: 'One', familyId: 'F0001', discountPercent: 50, status: 'Active' },
        { id: 's2', regNo: '26002', name: 'Sara Khan', fatherName: 'Khan', className: 'One', familyId: 'F0002', discountPercent: 100, status: 'Active' },
      ]
      const bills = [
        { id: 'b-sep', studentId: 's1', regNo: '26001', month: 'September 2026', tuition: 1500, charges: 750, arrears: 0, totalPayable: 750 },
        { id: 'b-oct', studentId: 's1', regNo: '26001', month: 'October 2026', tuition: 1500, charges: 750, arrears: 750, totalPayable: 1500 },
        { id: 'b-nov', studentId: 's1', regNo: '26001', month: 'November 2026', tuition: 1500, charges: 750, arrears: 1250, totalPayable: 2000 },
        { id: 'b-nov2', studentId: 's2', regNo: '26002', month: 'November 2026', tuition: 0, charges: 0, arrears: 0, totalPayable: 0, noFee: true },
      ]
      const payments = [
        { id: 'p1', studentId: 's1', month: 'October 2026', amount: 250, date: '2026-10-10' },
      ]

      const breakdown = getStudentArrearsBreakdown(students[0], 'November 2026', {
        bills,
        payments,
        settings: DEFAULT_SETTINGS,
      })
      expect(breakdown.totalArrears).toBe(1250)
      expect(breakdown.breakdown.length).toBe(2)
      expect(breakdown.breakdown.some((b) => b.month === 'September 2026' && b.unpaid === 750)).toBe(true)
      expect(breakdown.breakdown.some((b) => b.month === 'October 2026' && b.unpaid === 500)).toBe(true)

      const billsMap = new Map()
      billsMap.set('s1', bills[2])
      billsMap.set('s2', bills[3])

      render(
        <FeeRegister
          students={students}
          allStudents={students}
          state={{ students, bills, payments, settings: DEFAULT_SETTINGS, advanceCredits: [] }}
          month="November 2026"
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'One']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          onSave={vi.fn()}
          onSetReceived={vi.fn()}
          refresh={vi.fn()}
          flash={vi.fn()}
          onProfile={vi.fn()}
          expanded={{}}
          setExpanded={vi.fn()}
          onPreview={vi.fn()}
          onMakeBills={vi.fn()}
          role="Owner"
        />
      )

      // Fee Register tab shows concession labels for both 50% and 100% students
      expect(screen.getByText(/Already given concession: 50%/i)).toBeTruthy()
      expect(screen.getByText(/100% Concession/i)).toBeTruthy()

      // Switch to Arrears Register tab
      const arrearsTabBtn = screen.getByRole('button', { name: /Arrears Register/i })
      fireEvent.click(arrearsTabBtn)

      expect(screen.getByText(/Month-by-Month Arrears Detail/i)).toBeTruthy()
      expect(screen.getAllByText(/September 2026/i).length).toBeGreaterThan(0)
    })
  })

  describe('14.4 Login Sheets Mode & Owner Connection Diagnostics', () => {
    it('renders Login in sheets mode without leaking setup booleans, displays sessionBanner, and shows sheetsReady notice', async () => {
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')
      const checkSpy = vi.spyOn(dataAdapter, 'checkConnection').mockResolvedValue({
        connected: true,
        urlValid: true,
        host: 'script.google.com',
        version: '2.1.0',
        sheetsReady: false,
        get: { ok: true, version: '2.1.0', sheetsReady: false, latencyMs: 120 },
        post: { ok: true, version: '2.1.0', sheetsReady: false, latencyMs: 145 },
        message: '',
      })

      render(
        <Login
          onLogin={vi.fn()}
          settings={DEFAULT_SETTINGS}
          sessionBanner="Your session expired, please sign in again"
        />
      )

      expect(screen.getByRole('alert').textContent).toContain('Your session expired, please sign in again')
      await waitFor(() => {
        expect(checkSpy).toHaveBeenCalled()
        expect(screen.getByText(/Connected to School Google Sheet/i)).toBeTruthy()
        expect(screen.getByText(/School Google Sheet tabs are not initialized yet/i)).toBeTruthy()
      })
      expect(screen.queryByText(/hasOwner/i)).toBeNull()
      expect(screen.queryByText(/hasAdmin/i)).toBeNull()
    })

    it('lets Owner run GET and POST Connection diagnostics inside SettingsPage', async () => {
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')
      const checkSpy = vi.spyOn(dataAdapter, 'checkConnection').mockResolvedValue({
        connected: true,
        urlValid: true,
        host: 'script.google.com',
        version: '2.1.0',
        sheetsReady: true,
        get: { ok: true, version: '2.1.0', sheetsReady: true, host: 'script.google.com', latencyMs: 112 },
        post: { ok: true, version: '2.1.0', sheetsReady: true, host: 'script.google.com', latencyMs: 184 },
        message: '',
      })

      render(
        <SettingsPage
          state={{ settings: DEFAULT_SETTINGS, students: [], bills: [], payments: [], marks: [], history: [] }}
          refresh={vi.fn()}
          flash={vi.fn()}
          role="Owner"
          username="School Owner"
          onDirtyChange={vi.fn()}
          initialSection="Connection"
        />
      )

      const btn = screen.getByRole('button', { name: 'Test connection' })
      fireEvent.click(btn)

      await waitFor(() => {
        expect(checkSpy).toHaveBeenCalledTimes(1)
        expect(screen.getByText(/Connected cleanly · Script v2\.1\.0 · Sheets Ready/i)).toBeTruthy()
        expect(screen.getByText('GET (JSONP Read Path)')).toBeTruthy()
        expect(screen.getByText('POST (Write Path)')).toBeTruthy()
        expect(screen.getByText('112 ms')).toBeTruthy()
        expect(screen.getByText('184 ms')).toBeTruthy()
      })
    })
  })

  describe('14.5 Live Sync Guards: Login Sheet Load Order, Clear Stuck Queue & Outdated Backend Handling', () => {
    afterEach(() => {
      setActiveSession(null)
      localStorage.clear()
      sessionStorage.clear()
      delete dataAdapter.getVersion
      delete dataAdapter.clearQueue
      delete dataAdapter.getPendingCount
      delete dataAdapter.getLastSyncedAt
      delete dataAdapter.getDataVersion
    })

    it('keeps user on Login if initial Google Sheet getAllData fails during sign-in instead of showing a 0-student Dashboard', async () => {
      localStorage.clear()
      sessionStorage.clear()
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')

      vi.spyOn(dataAdapter, 'checkConnection').mockResolvedValue({
        connected: true, urlValid: true, version: '2.2.0', sheetsReady: true,
        get: { ok: true, version: '2.2.0', latencyMs: 50 },
        post: { ok: true, version: '2.2.0', latencyMs: 60 },
        message: '',
      })
      vi.spyOn(dataAdapter, 'initialize').mockResolvedValue({
        students: [], families: [], bills: [], payments: [], marks: [], history: [], settings: DEFAULT_SETTINGS,
      })
      vi.spyOn(dataAdapter, 'login').mockImplementation(async () => {
        localStorage.setItem('ams-sheets-token', 'tok-temp')
        localStorage.setItem('ams-sheets-user', JSON.stringify({ role: 'Admin', name: 'Admin User' }))
        return { token: 'tok-temp', role: 'Admin', name: 'Admin User' }
      })
      vi.spyOn(dataAdapter, 'getState').mockRejectedValue(new Error('Google Sheet read timed out after 60 seconds.'))

      render(<App />)

      await waitFor(() => expect(screen.getByText(/Open school office/i)).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: /Admin/i }))
      fireEvent.change(screen.getByPlaceholderText(/Enter Admin name/i), { target: { value: 'Admin User' } })
      fireEvent.change(screen.getByPlaceholderText(/Enter password/i), { target: { value: 'secret123' } })
      fireEvent.click(screen.getByRole('button', { name: /Open school office/i }))

      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toMatch(/could not load school data from Google Sheet/i)
      })
      expect(screen.queryByText(/Active students/i)).toBeNull()
      expect(localStorage.getItem('ams-sheets-token')).toBeNull()
    })

    it('clears stuck pending writes with Clear button and handles Unknown read action cleanly without spamming Sync error', async () => {
      localStorage.clear()
      sessionStorage.clear()
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')

      localStorage.setItem('ams-sheets-token', 'tok-owner')
      setActiveSession({ role: 'Owner', username: 'Owner User' })
      localStorage.setItem('ams-pending-writes', JSON.stringify([
        { id: 'q1', action: 'saveStudent', data: {} },
        { id: 'q2', action: 'recordPayment', data: {} },
      ]))

      vi.spyOn(dataAdapter, 'getState').mockResolvedValue({
        students: [{ id: '26001', regNo: '26001', name: 'Pupil One', fatherName: 'Parent', className: 'One', status: 'Active' }],
        families: [{ id: 'F0001', familyId: 'F0001', fatherName: 'Parent' }],
        bills: [],
        payments: [],
        marks: [],
        history: [],
        settings: DEFAULT_SETTINGS,
      })
      dataAdapter.getVersion = vi.fn().mockRejectedValue(new Error('Unknown read action.'))
      dataAdapter.clearQueue = vi.fn(() => {
        localStorage.setItem('ams-pending-writes', '[]')
      })
      dataAdapter.getPendingCount = vi.fn(() => JSON.parse(localStorage.getItem('ams-pending-writes') || '[]').length)
      dataAdapter.getLastSyncedAt = vi.fn(() => new Date().toISOString())
      dataAdapter.getDataVersion = vi.fn(() => 1)

      render(<App />)

      await waitFor(() => {
        expect(screen.getByText(/2 changes not saved yet/i)).toBeTruthy()
      })

      // Trigger visibilitychange so checkVersion runs immediately
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      fireEvent(document, new Event('visibilitychange'))

      await waitFor(() => {
        expect(screen.getByText(/Google Apps Script is still on v2\.0\.0/i)).toBeTruthy()
      })
      expect(screen.queryByText(/^Unknown read action\.$/i)).toBeNull()

      // Clicking Clear dismisses the stuck pending-writes banner
      fireEvent.click(screen.getByRole('button', { name: /^Clear$/i }))
      await waitFor(() => {
        expect(screen.queryByText(/changes not saved yet/i)).toBeNull()
      })
      expect(dataAdapter.clearQueue).toHaveBeenCalledTimes(1)
    })
  })

  describe('14.6 ResultsPage Editing, Update Marks vs Save & Next & Class Oral Summary', () => {
    it('shows Update Marks (and hides Save & Next) when editing saved marks, preserves edits across background state refreshes, and saves edited values', async () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: { PGJ: false },
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          PGJ: [
            { subject: 'English', maxWritten: 100, maxOral: 50, order: 1 },
            { subject: 'Mathematics', maxWritten: 100, maxOral: 50, order: 2 },
            { subject: 'Urdu', maxWritten: 100, maxOral: 50, order: 3 },
          ],
        },
      }
      const stu1 = { id: 'p1', regNo: '26045', name: 'Ali Abbas', fatherName: 'Iqbal', className: 'PGJ', status: 'Active' }
      const stu2 = { id: 'p2', regNo: '26046', name: 'Sara Abbas', fatherName: 'Iqbal', className: 'PGJ', status: 'Active' }
      const savedMarks = [
        { id: 'm1', studentId: 'p1', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'English', written: 57, oral: 0, maxWritten: 100, maxOral: 0 },
        { id: 'm2', studentId: 'p1', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'Mathematics', written: 85, oral: 0, maxWritten: 100, maxOral: 0 },
        { id: 'm3', studentId: 'p1', className: 'PGJ', session: '2026-27', term: 'Final', subject: 'Urdu', written: 91, oral: 0, maxWritten: 100, maxOral: 0 },
      ]
      const onSaveMarks = vi.fn().mockResolvedValue(true)

      const { rerender } = render(
        <ResultsPage
          students={[stu1, stu2]}
          state={{ students: [stu1, stu2], marks: savedMarks, settings }}
          onSaveMarks={onSaveMarks}
          onPreview={vi.fn()}
          classFilter="PGJ"
          classes={['All Classes', 'PGJ']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
          refresh={vi.fn()}
        />
      )

      // Existing marks: button must read "Update Marks", Save & Next must NOT appear
      expect(screen.getByRole('button', { name: /Update Marks/i })).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Save & Next/i })).toBeNull()

      // Edit English from 57 -> 88
      const engInput = document.getElementById('score-0-written')
      expect(engInput.value).toBe('57')
      fireEvent.change(engInput, { target: { value: '88' } })
      expect(engInput.value).toBe('88')

      // Simulate a background state.marks array refresh while dirty: edit must NOT be wiped back to 57!
      rerender(
        <ResultsPage
          students={[stu1, stu2]}
          state={{ students: [stu1, stu2], marks: savedMarks.map((m) => ({ ...m })), settings }}
          onSaveMarks={onSaveMarks}
          onPreview={vi.fn()}
          classFilter="PGJ"
          classes={['All Classes', 'PGJ']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
          refresh={vi.fn()}
        />
      )
      expect(document.getElementById('score-0-written').value).toBe('88')

      // Click Update Marks -> sends 88 (not 57), keeps Ali Abbas active, shows Marks updated badge
      fireEvent.click(screen.getByRole('button', { name: /Update Marks/i }))
      await waitFor(() => {
        expect(onSaveMarks).toHaveBeenCalledTimes(1)
      })
      const savedPayload = onSaveMarks.mock.calls[0][0]
      expect(savedPayload.find((r) => r.subject === 'English').written).toBe(88)
      expect(screen.getByRole('button', { name: 'Ali Abbas' })).toBeTruthy()
      expect(screen.getByText(/Marks updated/i)).toBeTruthy()
    })

    it('shows Save Marks & Save & Next only for unentered students and respects per-class oral setting in Class Performance summary', async () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: { PGJ: false },
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          PGJ: [
            { subject: 'English', maxWritten: 100, maxOral: 50, order: 1 },
            { subject: 'Mathematics', maxWritten: 100, maxOral: 50, order: 2 },
            { subject: 'Urdu', maxWritten: 100, maxOral: 50, order: 3 },
          ],
        },
      }
      const stu1 = { id: 'p1', regNo: '26045', name: 'Ali Abbas', fatherName: 'Iqbal', className: 'PGJ', status: 'Active' }
      const stu2 = { id: 'p2', regNo: '26046', name: 'Sara Abbas', fatherName: 'Iqbal', className: 'PGJ', status: 'Active' }

      render(
        <ResultsPage
          students={[stu1, stu2]}
          state={{ students: [stu1, stu2], marks: [], settings }}
          onSaveMarks={vi.fn()}
          onPreview={vi.fn()}
          classFilter="PGJ"
          classes={['All Classes', 'PGJ']}
          setClassFilter={vi.fn()}
          flash={vi.fn()}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
          refresh={vi.fn()}
        />
      )

      // Unentered student shows Save Marks & Save & Next
      expect(screen.getByRole('button', { name: /^Save Marks$/i })).toBeTruthy()
      expect(screen.getByRole('button', { name: /Save & Next/i })).toBeTruthy()

      // Print Result Cards with no marks entered shows "No Marks Entered" modal instead of counting 0s as entered
      fireEvent.click(screen.getByRole('button', { name: /Print Result Cards/i }))
      expect(screen.getByRole('dialog')).toBeTruthy()
      expect(screen.getByRole('heading', { name: /No Marks Entered/i })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: /^OK$/i }))

      // Grand total maximum for PGJ (3 subjects, Oral OFF) is 300, not 450
      expect(screen.getByText('/ 300')).toBeTruthy()
    })
  })
})



