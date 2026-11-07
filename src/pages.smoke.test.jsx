import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { render } from '@testing-library/react'
import { LocalAdapter } from './data/adapter.js'
import {
  Dashboard,
  StudentsPage,
  ProfilePage,
  FeeRegister,
  BillsPage,
  ResultsPage,
  PromotionPage,
  SettingsPage,
  ReportsPage,
  HistoryPage,
  ImportPage,
} from './App.jsx'

describe('Smoke test all 11 pages with demo data', () => {
  let state
  let adapter
  let activeStudents
  let classes
  let billsMap
  let consoleErrorSpy

  beforeEach(async () => {
    // Intercept console.error to fail if anything logs error
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      // Ignore known benign jsdom navigation/fetch notices if any
      const msg = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ')
      if (msg.includes('Not implemented') || msg.includes('Failed to parse URL')) return
      console.warn('Captured console.error:', ...args)
    })

    const storage = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k) => storage.get(k) || null,
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
      clear: () => storage.clear(),
    })
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => storage.get(`session:${k}`) || null,
      setItem: (k, v) => storage.set(`session:${k}`, String(v)),
      removeItem: (k) => storage.delete(`session:${k}`),
      clear: () => storage.clear(),
    })

    adapter = new LocalAdapter()
    await adapter.initialize()
    state = await adapter.getState()

    activeStudents = (state.students || []).filter((s) => (s.status || 'Active') === 'Active')
    classes = ['All Classes', 'Nursery', 'KG', 'PGJ', 'PGS', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
    billsMap = new Map((state.bills || []).map((b) => [String(b.studentId), b]))
  })

  afterEach(() => {
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    consoleErrorSpy.mockRestore()
  })

  it('renders Dashboard without throwing or logging console.error', () => {
    const { container } = render(
      <Dashboard
        students={activeStudents}
        bills={billsMap}
        expected={50000}
        received={30000}
        waived={2}
        settings={state.settings}
        onNavigate={vi.fn()}
        onAdd={vi.fn()}
        onSearch={vi.fn()}
        onProfile={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('.dashboard-content')).toBeTruthy()
  })

  it('renders StudentsPage without throwing or logging console.error', () => {
    const { container } = render(
      <StudentsPage
        students={activeStudents}
        classes={classes}
        classFilter="All Classes"
        setClassFilter={vi.fn()}
        onProfile={vi.fn()}
        onNavigate={vi.fn()}
        onAdd={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Students')
  })

  it('renders Student Profile (ProfilePage) without throwing or logging console.error', () => {
    const student = activeStudents[0] || {
      id: 'demo-1',
      name: 'Demo Student',
      regNo: '26001',
      className: 'Nursery',
      rollNo: '1',
      sex: 'Male',
      status: 'Active',
      familyId: 'F1001',
    }

    const { container } = render(
      <ProfilePage
        student={student}
        state={state}
        month="October 2026"
        onPreview={vi.fn()}
        onBack={vi.fn()}
        onSelectStudent={vi.fn()}
        onEditStudent={vi.fn()}
        onReadmit={vi.fn()}
        role="Owner"
        username="School Owner"
        onChangeStatus={vi.fn()}
        onDeleteStudent={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.textContent).toContain(student.name)
  })

  it('renders Fee Register (FeeRegister) without throwing or logging console.error', () => {
    const { container } = render(
      <FeeRegister
        students={activeStudents}
        allStudents={activeStudents}
        state={state}
        month="October 2026"
        setMonth={vi.fn()}
        classFilter="All Classes"
        classes={classes}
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
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Fee Register')
  })

  it('renders Bills & Print (BillsPage) without throwing or logging console.error', () => {
    const { container } = render(
      <BillsPage
        students={activeStudents}
        month="October 2026"
        setMonth={vi.fn()}
        classFilter="All Classes"
        classes={classes}
        setClassFilter={vi.fn()}
        bills={billsMap}
        onMakeBills={vi.fn()}
        onPreview={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Bills')
  })

  it('renders Results (ResultsPage) without throwing or logging console.error', () => {
    const { container } = render(
      <ResultsPage
        students={activeStudents}
        state={state}
        onSaveMarks={vi.fn()}
        onPreview={vi.fn()}
        classFilter="All Classes"
        classes={classes}
        setClassFilter={vi.fn()}
        flash={vi.fn()}
        onDirtyChange={vi.fn()}
        onProfile={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Examination Results')
  })

  it('renders Promotion (PromotionPage) without throwing or logging console.error', () => {
    const { container } = render(
      <PromotionPage
        students={activeStudents}
        state={state}
        onSave={vi.fn()}
        refresh={vi.fn()}
        flash={vi.fn()}
        role="Owner"
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Annual Promotion')
  })

  it('renders Settings (SettingsPage) without throwing or logging console.error', () => {
    const { container } = render(
      <SettingsPage
        state={state}
        refresh={vi.fn()}
        flash={vi.fn()}
        role="Owner"
        onDirtyChange={vi.fn()}
        initialSection=""
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Settings')
  })

  it('renders Reports (ReportsPage) without throwing or logging console.error', () => {
    const { container } = render(
      <ReportsPage
        students={activeStudents}
        bills={billsMap}
        payments={state.payments || []}
        month="October 2026"
        setMonth={vi.fn()}
        onPreview={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('Reports')
  })

  it('renders History (HistoryPage) without throwing or logging console.error', () => {
    const { container } = render(
      <HistoryPage history={state.history || []} />
    )
    expect(container).toBeDefined()
    expect(container.querySelector('h1')?.textContent).toContain('History')
  })

  it('renders Excel Import (ImportPage) without throwing or logging console.error', () => {
    const { container } = render(
      <ImportPage
        imported={null}
        errors={[]}
        onFile={vi.fn()}
        onImport={vi.fn()}
        onFixFamilies={vi.fn()}
      />
    )
    expect(container).toBeDefined()
    expect(container.textContent.toLowerCase()).toContain('import')
  })
})

describe('Smoke test all 11 pages with legacy / old-shape data missing fields', () => {
  let legacyState
  let legacyStudents
  let classes
  let billsMap
  let consoleErrorSpy

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      const msg = args.map((a) => (a instanceof Error ? a.message : String(a))).join(' ')
      if (msg.includes('Not implemented') || msg.includes('Failed to parse URL')) return
      console.warn('Captured console.error in legacy test:', ...args)
    })

    // Old-shape data with missing fields:
    // - marks missing `session`
    // - students missing `rollNo`, `familyId`, `status`
    // - settings missing `subjectsByClass`, `classesConfig`, `classAcademicYears`
    legacyStudents = [
      {
        id: 'legacy-1',
        name: 'Legacy Pupil 1',
        className: 'Nursery',
        // rollNo is undefined
        // familyId is undefined
        // status is undefined
      },
      {
        id: 'legacy-2',
        name: 'Legacy Pupil 2',
        className: 'One',
      }
    ]

    legacyState = {
      _schemaVersion: 1, // legacy schema
      students: legacyStudents,
      bills: [
        {
          id: 'b-1',
          studentId: 'legacy-1',
          month: 'October 2026',
          // items missing
          total: 1500,
          status: 'Unpaid'
        }
      ],
      payments: [
        {
          id: 'p-1',
          studentId: 'legacy-1',
          amount: 1500,
          date: '2026-10-05'
        }
      ],
      marks: [
        {
          studentId: 'legacy-1',
          className: 'Nursery',
          term: 'First Term',
          // NO session field! (The previous crash bug)
          marks: { English: 85 }
        }
      ],
      history: [],
      settings: {
        schoolName: 'AMS Model School',
        // subjectsByClass missing
        // classesConfig missing
        // classAcademicYears missing
        feeDefaults: { tuition: 1500 }
      }
    }

    classes = ['All Classes', 'Nursery', 'KG', 'One']
    billsMap = new Map(legacyState.bills.map((b) => [String(b.studentId), b]))
  })

  afterEach(() => {
    expect(consoleErrorSpy).not.toHaveBeenCalled()
    consoleErrorSpy.mockRestore()
  })

  it('renders Dashboard with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <Dashboard
        students={legacyStudents}
        bills={billsMap}
        expected={3000}
        received={1500}
        waived={0}
        settings={legacyState.settings}
        onNavigate={vi.fn()}
        onAdd={vi.fn()}
        onSearch={vi.fn()}
        onProfile={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })

  it('renders StudentsPage with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <StudentsPage
        students={legacyStudents}
        classes={classes}
        classFilter="All Classes"
        setClassFilter={vi.fn()}
        onProfile={vi.fn()}
        onNavigate={vi.fn()}
        onAdd={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })

  it('renders ProfilePage with legacy student without throwing or logging console.error', () => {
    const { container } = render(
      <ProfilePage
        student={legacyStudents[0]}
        state={legacyState}
        month="October 2026"
        onPreview={vi.fn()}
        onBack={vi.fn()}
        onSelectStudent={vi.fn()}
        onEditStudent={vi.fn()}
        onReadmit={vi.fn()}
        role="Owner"
        username="School Owner"
        onChangeStatus={vi.fn()}
        onDeleteStudent={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })

  it('renders FeeRegister with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <FeeRegister
        students={legacyStudents}
        allStudents={legacyStudents}
        state={legacyState}
        month="October 2026"
        setMonth={vi.fn()}
        classFilter="All Classes"
        classes={classes}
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
    expect(container).toBeDefined()
  })

  it('renders BillsPage with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <BillsPage
        students={legacyStudents}
        month="October 2026"
        setMonth={vi.fn()}
        classFilter="All Classes"
        classes={classes}
        setClassFilter={vi.fn()}
        bills={billsMap}
        onMakeBills={vi.fn()}
        onPreview={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })

  it('renders ResultsPage with legacy data (missing session) without throwing or logging console.error', () => {
    const { container } = render(
      <ResultsPage
        students={legacyStudents}
        state={legacyState}
        onSaveMarks={vi.fn()}
        onPreview={vi.fn()}
        classFilter="All Classes"
        classes={classes}
        setClassFilter={vi.fn()}
        flash={vi.fn()}
        onDirtyChange={vi.fn()}
        onProfile={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })

  it('renders PromotionPage with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <PromotionPage
        students={legacyStudents}
        state={legacyState}
        onSave={vi.fn()}
        refresh={vi.fn()}
        flash={vi.fn()}
        role="Owner"
      />
    )
    expect(container).toBeDefined()
  })

  it('renders SettingsPage with legacy settings without throwing or logging console.error', () => {
    const { container } = render(
      <SettingsPage
        state={legacyState}
        refresh={vi.fn()}
        flash={vi.fn()}
        role="Owner"
        onDirtyChange={vi.fn()}
        initialSection=""
      />
    )
    expect(container).toBeDefined()
  })

  it('renders ReportsPage with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <ReportsPage
        students={legacyStudents}
        bills={billsMap}
        payments={legacyState.payments || []}
        month="October 2026"
        setMonth={vi.fn()}
        onPreview={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })

  it('renders HistoryPage with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <HistoryPage history={legacyState.history || []} />
    )
    expect(container).toBeDefined()
  })

  it('renders ImportPage with legacy data without throwing or logging console.error', () => {
    const { container } = render(
      <ImportPage
        imported={null}
        errors={[]}
        onFile={vi.fn()}
        onImport={vi.fn()}
        onFixFamilies={vi.fn()}
      />
    )
    expect(container).toBeDefined()
  })
})
