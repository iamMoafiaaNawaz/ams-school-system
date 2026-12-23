// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App, { BillsPage, FeeRegister, Login, PrintPreview, ProfilePage, ReportsPage, ResultsPage, SettingsPage } from './App.jsx'
import { dataAdapter } from './data/adapter.js'
import {
  DEFAULT_SETTINGS,
  canPrintVoucher,
  getStudentArrearsBreakdown,
  getStudentTuition,
  isNoFeeStudent,
  lookupClassRate,
  resolveStudentMonthAccount,
} from './lib/fees.js'
import { formatFriendlyError } from './lib/apiClient.js'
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

      // Wait for async save to finish, then click again to turn OFF
      await waitFor(() => expect(screen.getByRole('button', { name: /Oral Included: ON/i }).disabled).toBe(false))
      fireEvent.click(screen.getByRole('button', { name: /Oral Included: ON/i }))
      expect(screen.getByRole('button', { name: /Enable Oral Exam/i }).getAttribute('aria-pressed')).toBe('false')
      expect(document.getElementById('score-0-oral')).toBeNull()
      await waitFor(() => expect(screen.getByRole('button', { name: /Enable Oral Exam/i }).disabled).toBe(false))
    })

    it('persists both oralMarksEnabledByClass and subjectsByClass maxOral to settings and rolls back on save failure', async () => {
      const saveSpy = vi.spyOn(dataAdapter, 'save')
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new Error('Network error'))
      const flash = vi.fn()
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: { PGJ: true },
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          PGJ: [
            { subject: 'English', maxWritten: 100, maxOral: 50, passMarks: 49, order: 1 },
            { subject: 'Urdu', maxWritten: 100, maxOral: 50, order: 2 },
          ],
        },
      }
      const student = { id: 'p1', regNo: '26045', name: 'Ali Abbas', fatherName: 'Iqbal', className: 'PGJ', status: 'Active' }

      render(
        <ResultsPage
          students={[student]}
          state={{ students: [student], marks: [], settings }}
          onSaveMarks={vi.fn()}
          onPreview={vi.fn()}
          classFilter="PGJ"
          classes={['All Classes', 'PGJ']}
          setClassFilter={vi.fn()}
          flash={flash}
          onDirtyChange={vi.fn()}
          onProfile={vi.fn()}
          refresh={vi.fn()}
        />
      )

      // Initially ON -> click to disable Oral
      const btn = screen.getByRole('button', { name: /Oral Included: ON/i })
      fireEvent.click(btn)

      await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1))
      const [resource, payload] = saveSpy.mock.calls[0]
      expect(resource).toBe('settings')
      expect(payload.oralMarksEnabledByClass.PGJ).toBe(false)
      expect(payload.subjectsByClass.PGJ.every((s) => s.maxOral === 0)).toBe(true)
      expect(document.getElementById('score-0-oral')).toBeNull()

      // Second click (re-enable) rejects -> UI rolls back to OFF and shows friendly error
      await waitFor(() => expect(screen.getByRole('button', { name: /Enable Oral Exam/i }).disabled).toBe(false))
      fireEvent.click(screen.getByRole('button', { name: /Enable Oral Exam/i }))

      await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(2))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Enable Oral Exam/i }).getAttribute('aria-pressed')).toBe('false')
        expect(flash).toHaveBeenCalledWith(expect.stringMatching(/Could not update oral setting/i), 'error')
      })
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

    it('shows Apps Script New version notice instead of Unable to Connect when backend responds on v1.0.0', async () => {
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')
      vi.spyOn(dataAdapter, 'checkConnection').mockResolvedValue({
        connected: false,
        offline: false,
        accessError: false,
        outdatedBackend: true,
        urlValid: true,
        host: 'script.google.com',
        version: '1.0.0',
        sheetsReady: null,
        get: { ok: true, version: '1.0.0', latencyMs: 95 },
        post: { ok: false, version: '', error: 'Sign in to the school office to continue.', latencyMs: 110 },
        message: 'Apps Script Web App is still on v1.0.0. In Google Sheet -> Extensions -> Apps Script, save the latest Code.gs (v2.5.0), then click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.',
      })

      render(<Login onLogin={vi.fn()} settings={DEFAULT_SETTINGS} />)

      await waitFor(() => {
        expect(screen.getByText(/Google Sheet Script Update Needed \(v1\.0\.0\)/i)).toBeTruthy()
        expect(screen.getByText(/Version: New version/i)).toBeTruthy()
      })
      expect(screen.queryByText(/Unable to reach the school server/i)).toBeNull()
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
        expect(screen.getByText(/Google Apps Script is running an older deployment version/i)).toBeTruthy()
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

  describe('14.5 Billing Guardrails, Month Labels, Tuition Fallbacks & Friendly Errors', () => {
    it('preserves per-class tuition when feeRateHistory has partial class entries or trailing spaces', () => {
      const settingsWithPartialHistory = {
        ...DEFAULT_SETTINGS,
        feeRates: { 'Six ': 1500 },
        feeRateHistory: [
          {
            effectiveFrom: '2026-10',
            feeRates: { One: 1600 }, // Six omitted from snapshot!
            paperFundRates: {},
            examFeeRates: {},
          },
        ],
      }
      const adeel = { id: '25082', regNo: '25082', name: 'Adeel Akhtar', className: 'Six', status: 'Active' }
      expect(lookupClassRate({ ' Six ': 1500 }, 'six')).toBe(1500)
      expect(getStudentTuition(adeel, settingsWithPartialHistory, 'December 2026')).toBe(1500)
    })

    it('locks duplicate monthly bill generation on BillsPage and shows clear ready-to-print banner', () => {
      const student = { id: '25082', regNo: '25082', name: 'Adeel Akhtar', fatherName: 'Akhtar Ali', className: 'Six', familyId: 'F0249', status: 'Active' }
      const decBill = {
        id: '25082-December-2026',
        studentId: '25082',
        regNo: '25082',
        month: 'December 2026',
        tuition: 1500,
        charges: 1500,
        arrears: 500,
        totalPayable: 2000,
        received: 0,
        remaining: 2000,
        paymentStatus: 'Unpaid',
      }
      const billsMap = new Map([['25082', decBill]])
      const onMakeBills = vi.fn()

      render(
        <BillsPage
          students={[student]}
          month="December 2026"
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'Six']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          state={{ students: [student], bills: [decBill], payments: [], advanceCredits: [], settings: DEFAULT_SETTINGS }}
          onMakeBills={onMakeBills}
          onPreview={vi.fn()}
          role="Owner"
        />
      )

      expect(screen.getByText(/Vouchers & bills for December 2026 are already calculated and ready\./i)).toBeTruthy()
      const genBtn = screen.getByRole('button', { name: /Generated for December 2026/i })
      expect(genBtn.disabled).toBe(true)
      fireEvent.click(genBtn)
      expect(onMakeBills).not.toHaveBeenCalled()
    })

    it('highlights saved Rs. 0 tuition anomalies on FeeRegister and ProfilePage for December 2026', () => {
      const adeel = { id: '25082', regNo: '25082', name: 'Adeel Akhtar', fatherName: 'Akhtar Ali', className: 'Six', familyId: 'F0249', status: 'Active' }
      const brokenDecBill = {
        id: '25082-December-2026',
        studentId: '25082',
        regNo: '25082',
        month: 'December 2026',
        tuition: 0,
        charges: 0,
        arrears: 500,
        totalPayable: 500,
        received: 0,
        remaining: 500,
        paymentStatus: 'Unpaid',
      }
      const state = { students: [adeel], bills: [brokenDecBill], payments: [], marks: [], history: [], advanceCredits: [], settings: DEFAULT_SETTINGS }
      const billsMap = new Map([['25082', brokenDecBill]])

      const { unmount } = render(
        <FeeRegister
          students={[adeel]}
          allStudents={[adeel]}
          state={state}
          month="December 2026"
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'Six']}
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
        />
      )
      expect(screen.getByText(/Rs\. 0 tuition saved on their December 2026 bill/i)).toBeTruthy()
      expect(screen.getByText('December 2026 charges')).toBeTruthy()
      unmount()

      render(
        <ProfilePage
          student={adeel}
          state={state}
          month="December 2026"
          billsMap={billsMap}
          onPreview={vi.fn()}
          onBack={vi.fn()}
          role="Owner"
        />
      )
      expect(screen.getByText('December 2026 Fee Status')).toBeTruthy()
      expect(screen.getByText(/currently has/i).textContent).toContain('Rs. 0 tuition')
    })

    it('formats raw network/JSONP/Apps Script errors into simple user-friendly messages', () => {
      expect(
        formatFriendlyError(
          new Error('Cannot reach Google Apps Script. Check internet connection and verify Deploy -> Manage deployments has "Who has access" set to "Anyone". (Failed to fetch)'),
          false,
        )
      ).toMatch(/Unable to reach the school server\. Please check your internet connection/i)

      expect(
        formatFriendlyError(new Error('JSONP read failed or was blocked'), true)
      ).toMatch(/No internet connection\. Please check your Wi-Fi or mobile data/i)

      expect(
        formatFriendlyError(
          new Error('Google Apps Script returned an HTML page instead of JSON. In Deploy -> Manage deployments -> Edit, set "Who has access" to "Anyone" and deploy a new version.'),
          false,
        )
      ).toMatch(/Could not connect to the school server/i)

      expect(
        formatFriendlyError(
          new Error('Apps Script v2.5.0 responded to read test (GET), but browser write test (POST) failed: Failed to fetch'),
          false,
        )
      ).toMatch(/Unable to reach the school server/i)

      expect(
        formatFriendlyError(new Error('TypeError: Cannot read properties of undefined'), false)
      ).toMatch(/Something went wrong\. Please refresh/i)
    })
  })

  describe('14.7 Founder Hero Login & End-to-End Dynamic Marks Synchronization', () => {
    it('renders Login with founder hero portal layout, white-medallion crest, and mobile portrait banner', () => {
      const { container } = render(<Login onLogin={vi.fn()} settings={DEFAULT_SETTINGS} />)
      expect(container.querySelector('.login-portal-shell')).toBeTruthy()
      expect(container.querySelector('.login-hero-img')).toBeTruthy()
      expect(container.querySelector('.login-editorial-panel')).toBeTruthy()
      expect(container.querySelector('.login-brand-logo img')).toBeTruthy()
      expect(container.querySelector('.login-form-card')).toBeTruthy()
      expect(container.querySelector('.login-mobile-portrait')).toBeTruthy()
    })

    it('synchronizes written-only class marks across ResultsPage and ProfilePage with dynamic pass marks (266/300 = 88.67%, 45/100 PASS)', () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: {}, // unset — should infer written-only from existing oral=0 marks instead of forcing /50
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          PGJ: [
            { subject: 'English', maxWritten: 100, maxOral: 50, order: 1 },
            { subject: 'Mathematics', maxWritten: 100, maxOral: 50, order: 2 },
            { subject: 'Urdu', maxWritten: 100, maxOral: 50, order: 3 },
          ],
        },
      }
      const rajab = { id: '25021', regNo: '25021', name: 'Muhammad Rajab', fatherName: 'Muhammad Shoiab', className: 'PGJ', rollNo: '3', status: 'Active' }
      const kiswah = { id: '25062', regNo: '25062', name: 'Kiswah Fatima', fatherName: 'Fawad', className: 'PGJ', rollNo: '10', status: 'Active' }
      const marks = [
        { id: 'r-eng', studentId: '25021', className: 'PGJ', session: '2026', term: 'Final', subject: 'English', written: 78, oral: 0 },
        { id: 'r-math', studentId: '25021', className: 'PGJ', session: '2026', term: 'Final', subject: 'Mathematics', written: 98, oral: 0 },
        { id: 'r-urdu', studentId: '25021', className: 'PGJ', session: '2026', term: 'Final', subject: 'Urdu', written: 90, oral: 0 },
        { id: 'k-eng', studentId: '25062', className: 'PGJ', session: '2026', term: 'Final', subject: 'English', written: 45, oral: 0 },
        { id: 'k-math', studentId: '25062', className: 'PGJ', session: '2026', term: 'Final', subject: 'Mathematics', written: 67, oral: 0 },
        { id: 'k-urdu', studentId: '25062', className: 'PGJ', session: '2026', term: 'Final', subject: 'Urdu', written: 87, oral: 0 },
      ]
      const state = { students: [rajab, kiswah], bills: [], payments: [], marks, history: [], settings }

      const { unmount } = render(
        <ResultsPage
          students={[rajab, kiswah]}
          state={state}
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

      // Grand Total must be 266 / 300 (88.67%, A+ PASS), not 266 / 450 (59.11% C)
      expect(screen.getByText('/ 300')).toBeTruthy()
      expect(screen.getByText('88.67%')).toBeTruthy()
      expect(screen.getByText('A+')).toBeTruthy()
      expect(document.getElementById('score-0-oral')).toBeNull()
      unmount()

      // ProfilePage must agree identically (199/300 = 66.33% PASS for Kiswah too, since 45 >= 33)
      render(
        <ProfilePage
          student={kiswah}
          state={state}
          month="December 2026"
          onPreview={vi.fn()}
          onBack={vi.fn()}
          role="Owner"
        />
      )
      expect(screen.getByText('66.3%')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Results' }))
      expect(screen.getAllByText(/199 \/ 300/i).length).toBeGreaterThan(0)
      expect(screen.getByText('66.33%')).toBeTruthy()
      expect(screen.queryByText(/^F$/)).toBeNull()
    })

    it('syncs oralMarksEnabledByClass and clears stale passMarks when toggling Class has oral exam in SettingsPage', async () => {
      const saveSpy = vi.spyOn(dataAdapter, 'updateSettings').mockResolvedValue({})
      const settings = {
        ...DEFAULT_SETTINGS,
        oralMarksEnabledByClass: { PGJ: true },
        subjectsByClass: {
          ...DEFAULT_SETTINGS.subjectsByClass,
          PGJ: [
            { subject: 'English', maxWritten: 100, maxOral: 50, passMarks: 49, order: 1 },
          ],
        },
      }

      render(
        <SettingsPage
          state={{ settings, students: [], bills: [], payments: [], marks: [], history: [] }}
          refresh={vi.fn()}
          flash={vi.fn()}
          role="Owner"
          username="Owner"
          onDirtyChange={vi.fn()}
          initialSection="Results"
        />
      )

      fireEvent.change(screen.getByLabelText('Class subject settings'), { target: { value: 'PGJ' } })
      const oralSwitch = screen.getByRole('switch', { name: /Class has oral exam/i })
      expect(oralSwitch.getAttribute('aria-checked')).toBe('true')
      fireEvent.click(oralSwitch)

      expect(screen.getByLabelText('English pass marks').value).toBe('33')
      fireEvent.click(screen.getByRole('button', { name: /Save Settings/i }))

      await waitFor(() => expect(saveSpy).toHaveBeenCalled())
      const savedSettings = saveSpy.mock.calls[0][0]
      expect(savedSettings.oralMarksEnabledByClass.PGJ).toBe(false)
      expect(savedSettings.subjectsByClass.PGJ[0].maxOral).toBe(0)
      expect(savedSettings.subjectsByClass.PGJ[0].passMarks).toBeUndefined()
    })
  })

  describe('14.8 Family Grouping Visibility, Single Toast Discipline & Login Hero Polish', () => {
    afterEach(() => {
      setActiveSession(null)
      localStorage.clear()
      sessionStorage.clear()
    })

    it('always expands multi-child families in FeeRegister with no dropdown and colors only Column 1 while keeping numeric columns white', () => {
      const students = [
        { id: 's1', regNo: '26047', rollNo: '6', name: 'Shah Zain Abbas', fatherName: 'Azhar Ali', familyId: 'F297', className: 'PGJ', status: 'Active' },
        { id: 's2', regNo: '26044', rollNo: '7', name: 'Hafsa Fatima', fatherName: 'Azhar Ali', familyId: 'F297', className: 'PGJ', status: 'Active' },
        { id: 's3', regNo: '26001', rollNo: '8', name: 'Hafsa Shakeel', fatherName: 'Shakeel Ahmad', familyId: 'F0271', className: 'PGJ', status: 'Active' },
        { id: 's4', regNo: '26002', rollNo: '9', name: 'Bilal Shakeel', fatherName: 'Shakeel Ahmad', familyId: 'F0271', className: 'PGJ', status: 'Active' },
      ]
      const bills = students.map((s) => ({
        id: `b-${s.id}`,
        studentId: s.id,
        month: 'December 2026',
        tuition: 1200,
        charges: 0,
        arrears: 0,
        totalPayable: 1200,
      }))
      const billsMap = new Map(bills.map((b) => [b.studentId, b]))

      render(
        <FeeRegister
          students={students}
          allStudents={students}
          state={{ students, bills, payments: [], settings: DEFAULT_SETTINGS, advanceCredits: [] }}
          month="December 2026"
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'PGJ']}
          setClassFilter={vi.fn()}
          bills={billsMap}
          onSave={vi.fn()}
          onSetReceived={vi.fn()}
          refresh={vi.fn()}
          flash={vi.fn()}
          onProfile={vi.fn()}
          expanded={{ F297: false, F0271: false }}
          setExpanded={vi.fn()}
          onPreview={vi.fn()}
          onMakeBills={vi.fn()}
          role="Owner"
        />
      )

      const azharHeader = document.querySelector('[data-family-header="F297"]')
      expect(azharHeader).toBeTruthy()
      expect(document.querySelector('[data-family-header="F0271"]')).toBeTruthy()

      // Children must remain visible even when expanded prop contains false (no dropdown collapse)
      const f297Children = document.querySelectorAll('[data-family-child="F297"]')
      const f0271Children = document.querySelectorAll('[data-family-child="F0271"]')
      expect(f297Children.length).toBe(2)
      expect(f0271Children.length).toBe(2)
      expect(screen.getAllByText(/Child of Azhar Ali \(F297\)/i).length).toBe(2)
      expect(screen.getAllByText(/Child of Shakeel Ahmad \(F0271\)/i).length).toBe(2)
      expect(f297Children[1].className).toContain('border-b-indigo-200')

      // Column 1 gets Father amber tint / Child light tint; all data columns stay pure white
      const headerCells = azharHeader.querySelectorAll('td')
      expect(headerCells[0].className).toContain('bg-amber-100')
      for (let i = 1; i < headerCells.length; i++) {
        expect(headerCells[i].className).toContain('bg-white')
      }

      const childCells = f297Children[0].querySelectorAll('td')
      expect(childCells[0].className).toContain('bg-sky-50')
      for (let i = 1; i < childCells.length; i++) {
        expect(childCells[i].className).toContain('bg-white')
      }
    })

    it('renders Login hero headline and retouched founder portrait cleanly', () => {
      render(
        <Login
          onLogin={vi.fn()}
          settings={DEFAULT_SETTINGS}
        />
      )

      const heading = screen.getByRole('heading', { level: 2, name: /Quality Education\.\s*Disciplined Future\./i })
      expect(heading).toBeTruthy()
      const accent = document.querySelector('.login-headline-accent')
      expect(accent).toBeTruthy()
      expect(accent.textContent).toMatch(/Disciplined Future\./i)
      const founderImgs = screen.getAllByAltText(/AMS Model School Founder/i)
      expect(founderImgs.length).toBeGreaterThan(0)
      expect(founderImgs[0].getAttribute('src')).toContain('founder_centered_makeup')
    })

    it('emits only a single error toast when saving dirty Settings via Sticky Unsaved Bar fails, and clears it on success retry', async () => {
      localStorage.clear()
      sessionStorage.clear()
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')

      localStorage.setItem('ams-sheets-token', 'tok-owner')
      setActiveSession({ role: 'Owner', username: 'Owner User' })

      vi.spyOn(dataAdapter, 'getState').mockResolvedValue({
        students: [],
        families: [],
        bills: [],
        payments: [],
        marks: [],
        history: [],
        settings: DEFAULT_SETTINGS,
      })
      const updateSpy = vi.spyOn(dataAdapter, 'updateSettings')
        .mockRejectedValueOnce(new Error('Use the school app or include a JSONP callback.'))
        .mockResolvedValueOnce({ ...DEFAULT_SETTINGS, schoolName: 'AMS Model School Updated' })

      render(<App />)

      await waitFor(() => expect(screen.getByRole('button', { name: /Settings/i })).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: /Settings/i }))

      await waitFor(() => expect(screen.getByLabelText(/School name/i)).toBeTruthy())
      fireEvent.change(screen.getByLabelText(/School name/i), { target: { value: 'AMS Model School Updated' } })

      await waitFor(() => expect(document.querySelector('.btn-sticky-save')).toBeTruthy())
      fireEvent.click(document.querySelector('.btn-sticky-save'))

      await waitFor(() => {
        const alerts = screen.getAllByText(/Could not save: The server redirected the save request\. Please try again\./i)
        expect(alerts.length).toBe(1)
      })
      expect(screen.queryByText(/Could not save settings:/i)).toBeNull()

      fireEvent.click(document.querySelector('.btn-sticky-save'))
      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledTimes(2)
        expect(screen.getByText(/All changes saved successfully\./i)).toBeTruthy()
      })
      expect(screen.queryByText(/The server redirected the save request/i)).toBeNull()
    })

    it('returns to Dashboard on mobile/browser Back (popstate) while signed in and only opens Login on Sign out', async () => {
      localStorage.clear()
      sessionStorage.clear()
      window.history.replaceState(null, '')
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')

      localStorage.setItem('ams-sheets-token', 'tok-owner')
      setActiveSession({ role: 'Owner', username: 'Owner User' })

      vi.spyOn(dataAdapter, 'getState').mockResolvedValue({
        students: [],
        families: [],
        bills: [],
        payments: [],
        marks: [],
        history: [],
        settings: DEFAULT_SETTINGS,
      })

      render(<App />)

      await waitFor(() => expect(screen.getByRole('button', { name: /Settings/i })).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: /Settings/i }))

      await waitFor(() => expect(screen.getByLabelText(/School name/i)).toBeTruthy())

      // Case 1: popstate with __amsNav history state pointing back to Dashboard
      fireEvent(window, new PopStateEvent('popstate', {
        state: { __amsNav: true, page: 'Dashboard', studentId: null },
      }))

      await waitFor(() => {
        expect(screen.queryByLabelText(/School name/i)).toBeNull()
        expect(document.querySelector('.nav-link.active')?.textContent).toContain('Dashboard')
      })
      expect(screen.queryByText(/Opening your school register/i)).toBeNull()
      expect(screen.queryByRole('heading', { level: 2, name: /Quality Education\./i })).toBeNull()

      // Case 2: Navigate to Settings again and dispatch null-state popstate (e.g., initial history entry on mobile)
      fireEvent.click(screen.getByRole('button', { name: /Settings/i }))
      await waitFor(() => expect(screen.getByLabelText(/School name/i)).toBeTruthy())

      fireEvent(window, new PopStateEvent('popstate', { state: null }))

      await waitFor(() => {
        expect(screen.queryByLabelText(/School name/i)).toBeNull()
        expect(document.querySelector('.nav-link.active')?.textContent).toContain('Dashboard')
      })
      expect(screen.queryByText(/Opening your school register/i)).toBeNull()
      expect(screen.queryByRole('heading', { level: 2, name: /Quality Education\./i })).toBeNull()

      // Case 3: User menu Text Size selection and outside/Escape dismissal + Dashboard star showcase
      expect(document.querySelector('.welcome-showcase .welcome-stars')).toBeTruthy()
      expect(document.querySelector('.welcome-art img')).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: /User menu/i }))
      expect(document.querySelector('.user-dropdown')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Extra Large' }))
      await waitFor(() => {
        expect(document.documentElement.getAttribute('data-text-size')).toBe('xlarge')
        expect(document.querySelector('.user-dropdown')).toBeNull()
      })

      fireEvent.click(screen.getByRole('button', { name: /User menu/i }))
      expect(document.querySelector('.user-dropdown')).toBeTruthy()
      fireEvent(document.body, new Event('touchstart', { bubbles: true }))
      await waitFor(() => expect(document.querySelector('.user-dropdown')).toBeNull())

      fireEvent.click(screen.getByRole('button', { name: /User menu/i }))
      expect(document.querySelector('.user-dropdown')).toBeTruthy()
      fireEvent.keyDown(document, { key: 'Escape' })
      await waitFor(() => expect(document.querySelector('.user-dropdown')).toBeNull())

      // Case 4: Explicit Sign out transitions cleanly to Login
      fireEvent.click(screen.getByRole('button', { name: /User menu/i }))
      const signOutBtn = document.querySelector('.signout-item')
      expect(signOutBtn).toBeTruthy()
      fireEvent.click(signOutBtn)

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 2, name: /Quality Education\.\s*Disciplined Future\./i })).toBeTruthy()
      })
    })

    it('restricts Users & security and password changes strictly to Owner and lets Owner update password directly', async () => {
      vi.stubEnv('VITE_DATA_MODE', 'local')
      const listUsersSpy = vi.spyOn(dataAdapter, 'listUsers').mockResolvedValue([
        { id: 'owner-1', name: 'Mazhar Qayyum', role: 'Owner', active: true },
        { id: 'admin-1', name: 'Clerk', role: 'Admin', active: true },
      ])
      const changePassSpy = vi.spyOn(dataAdapter, 'changePassword').mockResolvedValue({ changed: true, name: 'Mazhar Qayyum', role: 'Owner' })

      // Admin must NOT see Users & security tab or password reset/update controls
      const { unmount } = render(
        <SettingsPage
          state={{ settings: DEFAULT_SETTINGS, students: [], bills: [], payments: [], marks: [], history: [] }}
          refresh={vi.fn()}
          flash={vi.fn()}
          role="Admin"
          username="Clerk"
          onDirtyChange={vi.fn()}
          initialSection="Users and security"
        />
      )
      expect(screen.queryByRole('button', { name: /Users & security/i })).toBeNull()
      expect(screen.queryByText(/Change Admin Password/i)).toBeNull()
      expect(screen.queryByText(/Change Owner Password/i)).toBeNull()
      unmount()

      // Owner DOES see Users & security and can update Owner password without needing Current password
      render(
        <SettingsPage
          state={{ settings: DEFAULT_SETTINGS, students: [], bills: [], payments: [], marks: [], history: [] }}
          refresh={vi.fn()}
          flash={vi.fn()}
          role="Owner"
          username="Mazhar Qayyum"
          onDirtyChange={vi.fn()}
          initialSection="Users and security"
        />
      )
      await waitFor(() => expect(listUsersSpy).toHaveBeenCalled())
      expect(screen.getByText(/Change Owner Password/i)).toBeTruthy()
      fireEvent.change(screen.getByLabelText('Owner new password'), { target: { value: 'Mazhar@1234' } })
      fireEvent.change(screen.getByLabelText('Owner confirm new password'), { target: { value: 'Mazhar@1234' } })
      fireEvent.click(screen.getByRole('button', { name: /Update Owner Password/i }))

      await waitFor(() => {
        expect(changePassSpy).toHaveBeenCalledWith(expect.objectContaining({
          actorRole: 'Owner',
          targetRole: 'Owner',
          targetUserId: 'owner-1',
          newPassword: 'Mazhar@1234',
        }))
        expect(screen.getByText(/Mazhar Qayyum password updated successfully/i)).toBeTruthy()
      })
    })

    it('automatically retries an initial transient connection error on Login before showing Unable to Connect', async () => {
      vi.stubEnv('VITE_DATA_MODE', 'sheets')
      vi.stubEnv('VITE_APPS_SCRIPT_URL', 'https://script.google.com/macros/s/AKfycbTestDeploy/exec')
      const checkSpy = vi.spyOn(dataAdapter, 'checkConnection')
        .mockResolvedValueOnce({
          connected: false,
          offline: false,
          accessError: true,
          outdatedBackend: false,
          urlValid: true,
          message: 'Cannot reach Google Apps Script.',
        })
        .mockResolvedValueOnce({
          connected: true,
          offline: false,
          accessError: false,
          outdatedBackend: false,
          urlValid: true,
          version: '2.6.0',
          sheetsReady: true,
          message: '',
        })

      render(<Login onLogin={vi.fn()} settings={DEFAULT_SETTINGS} />)

      await waitFor(() => {
        expect(checkSpy).toHaveBeenCalledTimes(2)
        expect(screen.getByText(/Connected to School Google Sheet/i)).toBeTruthy()
      }, { timeout: 3500 })
      expect(screen.queryByText(/Unable to Connect/i)).toBeNull()
    })

    it('sorts families alphabetically A-Z in FeeRegister by default and sorts children alphabetically within each family', () => {
      const students = [
        { id: 's1', regNo: '26001', rollNo: '1', name: 'Zainab Shakeel', fatherName: 'Shakeel Ahmad', familyId: 'F0271', className: 'PGJ', status: 'Active' },
        { id: 's2', regNo: '26002', rollNo: '2', name: 'Bilal Shakeel', fatherName: 'Shakeel Ahmad', familyId: 'F0271', className: 'PGJ', status: 'Active' },
        { id: 's3', regNo: '26003', rollNo: '3', name: 'Hafsa Fatima', fatherName: 'Abdul Ghaffar', familyId: 'F0001', className: 'PGJ', status: 'Active' },
        { id: 's4', regNo: '26004', rollNo: '4', name: 'Ayesha Ghaffar', fatherName: 'Abdul Ghaffar', familyId: 'F0001', className: 'PGJ', status: 'Active' },
        { id: 's5', regNo: '26005', rollNo: '5', name: 'Umar Azhar', fatherName: 'Azhar Ali', familyId: 'F0100', className: 'One', status: 'Active' },
      ]
      const bills = students.map((s) => ({
        id: `b-${s.id}`,
        studentId: s.id,
        month: 'December 2026',
        tuition: 1200,
        charges: 0,
        arrears: 0,
        totalPayable: 1200,
      }))
      const billsMap = new Map(bills.map((b) => [b.studentId, b]))

      render(
        <FeeRegister
          students={students}
          allStudents={students}
          state={{ students, bills, payments: [], settings: DEFAULT_SETTINGS, advanceCredits: [] }}
          month="December 2026"
          setMonth={vi.fn()}
          classFilter="All Classes"
          classes={['All Classes', 'PGJ', 'One']}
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

      const rowFamilyOrder = [...document.querySelectorAll('tbody tr[data-family-header]')].map((row) =>
        row.getAttribute('data-family-header')
      )
      expect(rowFamilyOrder).toEqual(['F0001', 'F0100', 'F0271'])

      // Single-child family (F0100) also renders with amber Father header Col-1 & sky Child Col-1 + white numeric columns
      const singleFamHeader = document.querySelector('tr[data-family-header="F0100"]')
      expect(singleFamHeader.querySelectorAll('td')[0].className).toContain('bg-amber-100')
      expect(singleFamHeader.querySelectorAll('td')[1].className).toContain('bg-white')
      const singleFamChild = document.querySelector('tr[data-family-child="F0100"]')
      expect(singleFamChild.querySelectorAll('td')[0].className).toContain('bg-sky-50')
      expect(singleFamChild.querySelectorAll('td')[1].className).toContain('bg-white')

      const f0001ChildNames = [...document.querySelectorAll('tr[data-family-child="F0001"]')].map((r) => r.textContent)
      expect(f0001ChildNames[0]).toContain('Ayesha Ghaffar')
      expect(f0001ChildNames[1]).toContain('Hafsa Fatima')

      const f0271ChildNames = [...document.querySelectorAll('tr[data-family-child="F0271"]')].map((r) => r.textContent)
      expect(f0271ChildNames[0]).toContain('Bilal Shakeel')
      expect(f0271ChildNames[1]).toContain('Zainab Shakeel')
    })

    it('renders alphabetical Fee Defaulters List in ReportsPage and PrintPreview with Total Fee, Amount Received, Date Received, Remaining Fee and blank offline columns', () => {
      const month = 'December 2026'
      const students = [
        { id: 's1', regNo: '26011', name: 'Zainab Tariq', fatherName: 'Tariq Mehmood', className: 'Two', status: 'Active', familyId: 'F10' },
        { id: 's2', regNo: '26012', name: 'Ayesha Bilal', fatherName: 'Bilal Khan', className: 'One', status: 'Active', familyId: 'F11' },
      ]
      const bills = [
        { id: 'b1', studentId: 's1', month, tuition: 1500, arrears: 500, totalPayable: 2000 },
        { id: 'b2', studentId: 's2', month, tuition: 1200, arrears: 0, totalPayable: 1200 },
      ]
      const payments = [
        { id: 'p1', studentId: 's1', month, amount: 700, date: '2026-12-05' },
      ]
      const billsMap = new Map(bills.map((b) => [b.studentId, b]))
      const onPreview = vi.fn()

      const { unmount } = render(
        <ReportsPage
          students={students}
          bills={billsMap}
          payments={payments}
          settings={DEFAULT_SETTINGS}
          month={month}
          setMonth={vi.fn()}
          onPreview={onPreview}
          role="Owner"
        />
      )

      const defaultersSection = screen.getByRole('heading', { name: 'Fee defaulters' }).closest('section')
      const bodyRows = [...defaultersSection.querySelectorAll('tbody tr')]
      expect(bodyRows.length).toBe(2)
      // Strict A-Z order: Ayesha Bilal before Zainab Tariq
      expect(bodyRows[0].textContent).toContain('Ayesha Bilal')
      expect(bodyRows[1].textContent).toContain('Zainab Tariq')
      expect(defaultersSection.textContent).toContain('Total Fee')
      expect(defaultersSection.textContent).toContain('Amount Received')
      expect(defaultersSection.textContent).toContain('Date Received')
      expect(defaultersSection.textContent).toContain('Remaining Fee')
      expect(bodyRows[1].textContent).toContain('Rs. 2,000')
      expect(bodyRows[1].textContent).toContain('Rs. 700')
      expect(bodyRows[1].textContent).toContain('Rs. 1,300')
      expect(bodyRows[1].querySelectorAll('td')[5].style.textAlign).toBe('left')
      expect(bodyRows[1].querySelectorAll('td')[6].style.textAlign).toBe('left')
      expect(bodyRows[1].querySelectorAll('td')[8].style.textAlign).toBe('left')

      fireEvent.click(defaultersSection.querySelector('button.print-button'))
      expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({
        type: 'defaulters',
        month,
      }))
      const previewPayload = onPreview.mock.calls[0][0]
      unmount()

      render(
        <PrintPreview
          preview={previewPayload}
          students={students}
          state={{ students, bills, payments, settings: DEFAULT_SETTINGS, advanceCredits: [] }}
          month={month}
          onClose={vi.fn()}
        />
      )

      const printTable = document.querySelector('.defaulters-print-table')
      expect(printTable).toBeTruthy()
      const printRows = [...printTable.querySelectorAll('tbody tr')]
      expect(printRows.length).toBe(2)
      expect(printRows[0].textContent).toContain('Ayesha Bilal')
      expect(printRows[1].textContent).toContain('Zainab Tariq')
      expect(printTable.textContent).toContain('Amount Received (Offline)')
      expect(printTable.textContent).toContain('Date Received')
      expect(printTable.textContent).toContain('Remaining Fee')
      expect(printRows[0].querySelectorAll('td')[4].style.textAlign).toBe('left')
      expect(printRows[0].querySelectorAll('td')[5].style.textAlign).toBe('left')
      expect(printRows[0].querySelectorAll('td')[6].style.textAlign).toBe('left')
      expect(printTable.querySelectorAll('td.defaulters-write-cell').length).toBe(6)
    })
  })
})




