import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  Activity, ArrowDownToLine, BarChart3, BookOpen, CheckCircle2, ChevronDown, ChevronRight,
  CircleDollarSign, ClipboardList, Eye, EyeOff, GraduationCap, Home, Key, Lock, LogOut, Menu, Plus, Printer,
  Search, Settings, Shield, Upload, Users, WalletCards, X,
} from 'lucide-react'
import { assignMissingFamilyIds, dataAdapter, parseWorkbook } from './data/adapter.js'
import { calculateClassResults, calculateFamilyBills, calculateStudentBill, DEFAULT_FEE_RATES, DEFAULT_SETTINGS, mergeClassOrder, nextRegistrationNumber } from './lib/fees.js'
import NumberField from './NumberField.jsx'
import { guardSelectWheel } from './lib/inputBehavior.js'
import { getActiveSession, setActiveSession, getLocalAuth, initializeFirstRunPasswords, getLockoutState } from './lib/auth.js'
import ToastViewport from './ToastViewport.jsx'

const NAVIGATION = [
  ['Dashboard', Home], ['Students', Users], ['Fee Register', CircleDollarSign],
  ['Bills & Print', Printer], ['Results', GraduationCap], ['Promotion', ArrowDownToLine],
  ['Reports', BarChart3], ['History', Activity], ['Settings', Settings],
]

const PAGE_DESCRIPTIONS = {
  Dashboard: 'Your school at a glance. Everything you need to start today.',
  Students: 'Find students and families, review records, and add a new admission.',
  'Fee Register': 'Enter payments just like your paper register. Changes save as you go.',
  'Bills & Print': 'Make this month’s bills, preview fee slips and print your vouchers.',
  Results: 'Enter subject marks and prepare class results and result cards.',
  Promotion: 'Move students to their next class while keeping every record safe.',
  Reports: 'Check outstanding balances and review your fee collections.',
  History: 'Owner-only record of who changed school records and when.',
  Settings: 'Set your school’s class fees, paper fund months and print preferences.',
  'Excel Import': 'Preview your workbook and fix any issues before importing.',
  'Student Profile': 'One place for a student’s family, fee and result history.',
  'Add Student': 'Add a new student to your register.',
}

const formatMoney = (value) => `Rs. ${Number(value || 0).toLocaleString('en-PK')}`
const monthForDate = (date) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(date)
const thisMonth = monthForDate(new Date())
const MONTH_OPTIONS = Array.from({ length: 36 }, (_, i) => new Date(new Date().getFullYear() - 1, i, 1).toLocaleString('en', { month: 'long', year: 'numeric' }))
const MONTH_NAMES = Array.from({ length: 12 }, (_, i) => new Date(2020, i, 1).toLocaleString('en', { month: 'long' }))
const getQueuedWriteCount = () => {
  try { return JSON.parse(localStorage.getItem('ams-pending-writes') || '[]').length }
  catch { return 0 }
}

function App() {
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [page, setPage] = useState('Dashboard')
  const [authInitialized, setAuthInitialized] = useState(() => import.meta.env.VITE_DATA_MODE === 'sheets' || getLocalAuth().initialized)
  const [role, setRole] = useState(() => getActiveSession()?.role || '')
  const [username, setUsername] = useState(() => getActiveSession()?.username || 'School Administrator')
  const [textSize, setTextSize] = useState(() => localStorage.getItem('ams-text-size') || 'large')
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedStudent, setSelectedStudent] = useState(null)
  const [toasts, setToasts] = useState([])
  const [offline, setOffline] = useState(!navigator.onLine)
  const [month, setMonth] = useState(thisMonth)
  const [classFilter, setClassFilter] = useState('All Classes')
  const [expandedFamilies, setExpandedFamilies] = useState({})
  const [showAdmission, setShowAdmission] = useState(false)
  const [preview, setPreview] = useState(null)
  const [importRows, setImportRows] = useState(null)
  const [importErrors, setImportErrors] = useState([])
  const [tab, setTab] = useState('Students')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [queuedWrites, setQueuedWrites] = useState(getQueuedWriteCount)
  const [editingStudent, setEditingStudent] = useState(null)
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [resultsDirty, setResultsDirty] = useState(false)
  const [settingsInitialSection, setSettingsInitialSection] = useState('')

  useEffect(() => {
    document.documentElement.setAttribute('data-text-size', textSize)
    localStorage.setItem('ams-text-size', textSize)
  }, [textSize])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        document.querySelector('.top-search input')?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    const onWheel = (event) => guardSelectWheel(event, (_select, deltaX, deltaY) => {
      window.scrollBy({ left: deltaX, top: deltaY, behavior: 'auto' })
    })
    document.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => document.removeEventListener('wheel', onWheel, { capture: true })
  }, [])

  useEffect(() => {
    let cancelled = false
    dataAdapter.initialize()
      .then((next) => {
        if (!cancelled) {
          setState(next)
          setLoadError('')
        }
      })
      .catch((error) => {
        if (!cancelled) setLoadError(error.message || 'Could not open the school register.')
      })
    const queueChanged = (event) => setQueuedWrites(event.detail.count)
    const syncError = (event) => flash(`Sync needs attention: ${event.detail}`, 'error')
    window.addEventListener('ams-queue-change', queueChanged)
    window.addEventListener('ams-sync-error', syncError)
    const online = () => setOffline(false)
    const offlineHandler = () => setOffline(true)
    window.addEventListener('online', online)
    window.addEventListener('offline', offlineHandler)
    return () => {
      cancelled = true
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offlineHandler)
      window.removeEventListener('ams-queue-change', queueChanged)
      window.removeEventListener('ams-sync-error', syncError)
    }
  }, [loadAttempt])

  useEffect(() => {
    if (!role) return undefined
    let timeout
    const resetTimeout = () => {
      window.clearTimeout(timeout)
      const minutes = Number(state?.settings?.sessionTimeoutMinutes) || 60
      timeout = window.setTimeout(() => {
        setActiveSession(null)
        setRole('')
        flash('Your session has expired due to inactivity. Please sign in again.', 'warning')
      }, minutes * 60 * 1000)
    }
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll']
    activityEvents.forEach((name) => window.addEventListener(name, resetTimeout, { passive: true }))
    resetTimeout()
    return () => {
      window.clearTimeout(timeout)
      activityEvents.forEach((name) => window.removeEventListener(name, resetTimeout))
    }
  }, [role, state?.settings?.sessionTimeoutMinutes])

  const refresh = async () => {
    const next = await dataAdapter.getState()
    setState(next)
    return next
  }
  const allStudents = state?.students || []
  const activeStudents = allStudents.filter((student) => (student.status || 'Active') === 'Active')
  const classes = useMemo(() => {
    const configured = state?.settings?.classOrder || Object.keys(state?.settings?.feeRates || DEFAULT_FEE_RATES)
    const used = allStudents.map((student) => student.className).filter(Boolean)
    return ['All Classes', ...mergeClassOrder(configured, used)]
  }, [allStudents, state?.settings?.classOrder, state?.settings?.feeRates])
  const matchesStudentFilter = (student) => {
    const searchText = `${student.name} ${student.regNo} ${student.familyId} ${student.fatherName}`.toLowerCase()
    return searchText.includes(query.toLowerCase()) && (classFilter === 'All Classes' || student.className === classFilter)
  }
  const visibleStudents = activeStudents.filter((student) => {
    return matchesStudentFilter(student)
  })
  const visibleStudentRecords = allStudents.filter(matchesStudentFilter)
  const currentBills = useMemo(() => {
    if (!state) return new Map()
    const lastMonth = new Date(`${month} 1`)
    lastMonth.setMonth(lastMonth.getMonth() - 1)
    const lastMonthKey = monthForDate(lastMonth)
    const calculated = calculateFamilyBills(activeStudents, {
      month,
      feeRates: state.settings?.feeRates || DEFAULT_FEE_RATES,
      settings: { ...DEFAULT_SETTINGS, ...state.settings },
      previousRemainingByStudent: Object.fromEntries(
        state.bills.filter((bill) => bill.month === lastMonthKey).map((bill) => [String(bill.studentId), bill.remaining]),
      ),
    })
    const existing = new Map(state.bills
      .filter((bill) => bill.month === month)
      .map((bill) => [String(bill.studentId), bill]))
    return new Map(activeStudents.map((student) => {
      const key = String(student.id)
      const bill = calculated.get(key)
      return [key, existing.has(key) ? { ...bill, ...existing.get(key) } : { ...bill, studentId: student.id, month }]
    }))
  }, [state, month, activeStudents])
  const billFor = (student) => currentBills.get(String(student.id)) || currentBills.get(String(student.regNo)) || calculateStudentBill(student, {
    month,
    feeRates: state?.settings?.feeRates,
    settings: { ...DEFAULT_SETTINGS, ...state?.settings },
  })
  const expected = visibleStudents.reduce((sum, student) => sum + billFor(student).totalPayable, 0)
  const receivedTotal = visibleStudents.reduce((sum, student) => sum + Number(billFor(student).received || 0), 0)
  const waived = visibleStudents.filter((student) => billFor(student).noFee).length
  const navigate = (nextPage) => {
    if (page === 'Settings' && settingsDirty && !window.confirm('You have unsaved settings. Leave without saving?')) return false
    if (page === 'Results' && resultsDirty && !window.confirm('You have unsaved marks. Leave without saving?')) return false
    setSettingsDirty(false)
    setResultsDirty(false)
    setPage(nextPage)
    return true
  }

  const flash = useCallback((message, type = 'success') => {
    const id = crypto.randomUUID()
    setToasts((current) => [...current, { id, message, type }])
  }, [])
  const dismissToast = useCallback((id) => setToasts((current) => current.filter((toast) => toast.id !== id)), [])
  const save = async (collection, record) => {
    try {
      await dataAdapter.save(collection, record, username)
      await refresh()
      flash('Saved successfully.')
    } catch (error) {
      flash(`Could not save: ${error.message}`, 'error')
    }
    const saveMarks = async (marks) => {
      try {
        await dataAdapter.saveMarks(marks, username)
        await refresh()
        flash('Marks saved successfully.')
        return true
      } catch (error) {
        flash(`Could not save marks: ${error.message}`, 'error')
        return false
      }
    }
  }
  const setReceived = async (bill, amount, date) => {
    try {
      await dataAdapter.setReceived(bill, amount, date, username)
      await refresh()
      flash('Payment saved and remaining balance updated.')
    } catch (error) {
      flash(`Could not save payment: ${error.message}`, 'error')
    }
  }
  const addStudent = async (form) => {
    try {
      const classFee = Number(state.settings.feeRates?.[form.className] ?? DEFAULT_FEE_RATES[form.className] ?? 0)
      await dataAdapter.saveStudent({
        ...form,
        discountPercent: Number(form.discountPercent || 0),
        classFee,
        status: 'Active',
        admissionDate: new Date().toISOString().slice(0, 10),
      }, username, 'create')
      await refresh()
      setPage('Students')
      setQuery('')
      setClassFilter('All Classes')
      setShowAdmission(false)
      flash('Student added successfully.')
      return true
    } catch (error) {
      flash(`Could not add student: ${error.message}`, 'error')
      return false
    }
  }

  const editStudent = async (form) => {
    try {
      await dataAdapter.saveStudent({ ...editingStudent, ...form, id: editingStudent.id }, username, 'update')
      const next = await refresh()
      setSelectedStudent(next.students.find((student) => String(student.id) === String(editingStudent.id)) || null)
      setEditingStudent(null)
      flash('Student details updated successfully.')
      return true
    } catch (error) {
      flash(`Could not update student: ${error.message}`, 'error')
      return false
    }
  }

  const changeStudentStatus = async (student, status) => {
    let reason = ''
    if (status === 'Left School') {
      const answer = window.prompt(`Why is ${student.name} leaving the school?`)
      if (answer === null) return
      reason = answer
      if (!reason.trim()) {
        flash('Enter a reason before marking this student as Left School.', 'error')
        return
      }
    }
    const message = status === 'Left School'
      ? `Mark ${student.name} as Left School? The date and reason will be saved and their fee/result history will remain.`
      : `Mark ${student.name} as ${status}? Their fee and result history will remain.`
    if (!window.confirm(message)) return
    try {
      await dataAdapter.setStudentStatus(student.id, status, reason, username, role)
      await refresh()
      setPage('Students')
      flash(`${student.name} marked as ${status}.`)
    } catch (error) {
      flash(`Could not update student status: ${error.message}`, 'error')
    }
  }

  const deleteStudent = async (student) => {
    if (!window.confirm(`Permanently delete ${student.name} (Reg. No. ${student.regNo})? The student record will be removed; existing fee, payment and marks history will be retained.`)) return
    try {
      await dataAdapter.removeStudent(student.id, username, role)
      await refresh()
      setSelectedStudent(null)
      setPage('Students')
      flash(`${student.name} was deleted.`)
    } catch (error) {
      flash(`Could not delete student: ${error.message}`, 'error')
    }
  }

  const makeBills = async () => {
    try {
      const result = await dataAdapter.generateBills({ month, className: classFilter === 'All Classes' ? '' : classFilter }, username)
      await refresh()
      flash(`${result.generated} new student bills are ready for ${month}.`)
    } catch (error) {
      flash(`Could not make bills: ${error.message}`, 'error')
    }
  }

  const handleExcelFile = async (file) => {
    if (!file) return
    try {
      const parsed = parseWorkbook(await file.arrayBuffer())
      setImportRows(parsed)
      setImportErrors(parsed.errors)
    } catch (error) {
      flash(`Could not read this workbook: ${error.message}`, 'error')
    }
  }

  const fixMissingFamilies = () => {
    if (!importRows) return
    const corrected = assignMissingFamilyIds(importRows)
    setImportRows(corrected)
    setImportErrors(corrected.errors)
    flash('Missing family IDs were assigned using each father’s name. Review the updated preview before importing.')
  }

  const importWorkbook = async () => {
    if (!importRows || importErrors.length) return
    try {
      await dataAdapter.importData(importRows)
      await refresh()
      setImportRows(null)
      setImportErrors([])
      setPage('Students')
      flash(`${importRows.students.length} student records imported successfully.`)
    } catch (error) {
      flash(`Import failed: ${error.message}`, 'error')
    }
  }

  const downloadBackup = () => {
    const workbook = XLSXBook(state)
    const fileName = `AMS-Backup-${new Date().toISOString().slice(0, 10)}.xlsx`
    const url = URL.createObjectURL(workbook)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.click()
    URL.revokeObjectURL(url)
    flash('Your Excel backup has been downloaded.')
  }

  const handleSignOut = () => {
    setActiveSession(null)
    setRole('')
    setUsername('School Administrator')
    setUserMenuOpen(false)
  }

  if (!state) return <div className="loading-screen"><img src="/ams_logo.png" alt="AMS Model School" />{loadError ? <div className="loading-error" role="alert"><p>Could not open the school register: {loadError}</p><button className="primary-button" onClick={() => { setLoadError(''); setLoadAttempt((attempt) => attempt + 1) }}>Try again</button></div> : <p>Opening your school register…</p>}</div>
  if (!role) {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets' && !authInitialized) {
      return (
        <FirstRunSetup
          settings={state.settings}
          onComplete={({ role: newRole, name: newName }) => {
            setAuthInitialized(true)
            setRole(newRole)
            setUsername(newName)
            setActiveSession({ role: newRole, username: newName })
          }}
        />
      )
    }
    return (
      <Login
        settings={state.settings}
        onLogin={async (selectedRole, name, password) => {
          try {
            const account = await dataAdapter.login(name, password, selectedRole)
            const effectiveRole = account.role || selectedRole
            const effectiveName = account.name || name || effectiveRole
            setRole(effectiveRole)
            setUsername(effectiveName)
            setActiveSession({ role: effectiveRole, username: effectiveName })
            if (import.meta.env.VITE_DATA_MODE === 'sheets') {
              await refresh()
            }
          } catch (error) {
            throw new Error(error.message)
          }
        }}
      />
    )
  }

  const visibleNavigation = NAVIGATION.filter(([label]) => !(label === 'History' && role !== 'Owner'))
  const openProfile = (student) => { setSelectedStudent(student); setPage('Student Profile') }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block"><img src={state.settings.logo || '/ams_logo.png'} alt="AMS logo" /><span>{state.settings.schoolName || 'AMS Model School'}<small>Student management</small></span></div>
        <nav>{visibleNavigation.map(([label, Icon]) => <button className={page === label ? 'nav-link active' : 'nav-link'} key={label} onClick={() => { if (label === 'Settings') setSettingsInitialSection(''); navigate(label); setImportRows(null) }}><Icon size={19} />{label}</button>)}</nav>
        <div className="sidebar-bottom"><span className="role-pill"><Shield size={15} />{role} access</span><button className="nav-link" onClick={() => { if (page === 'Settings' && settingsDirty && !window.confirm('You have unsaved settings. Leave without saving?')) return; if (page === 'Results' && resultsDirty && !window.confirm('You have unsaved marks. Leave without saving?')) return; setSettingsDirty(false); setResultsDirty(false); handleSignOut() }}><LogOut size={18} />Sign out</button></div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}><Menu /></button>
          <img className="mobile-logo" src={state.settings.logo || '/ams_logo.png'} alt="" />
          <div className="top-brand"><img src={state.settings.logo || '/ams_logo.png'} alt="" /><strong>{state.settings.schoolName || 'AMS Model School'}</strong></div>
          <div className="top-search"><Search size={19} /><input placeholder="Search name, Reg. No. or family…" value={query} onChange={(event) => { setQuery(event.target.value); if (event.target.value) navigate('Students') }} /><kbd>⌘ K</kbd></div>
          <div className="top-actions">
            <button className="backup-button" onClick={downloadBackup}><ArrowDownToLine size={18} /><span>Excel Backup</span></button>
            <span className="top-divider" />
            <div className="user-menu-wrap">
              <button className="user-menu-btn" onClick={() => setUserMenuOpen(!userMenuOpen)} aria-label="User menu" aria-expanded={userMenuOpen}>
                <span className="user-avatar">{username[0]}</span>
                <span className="user-label">{username}<small>{role}</small></span>
                <ChevronDown size={14} className="text-slate-400" />
              </button>
              {userMenuOpen && (
                <div className="user-dropdown">
                  <div className="user-dropdown-header">
                    <strong className="text-sm text-slate-800">{username}</strong>
                    <span className="text-xs text-slate-500 font-medium">{role} Access</span>
                  </div>
                  <div className="text-size-section">
                    <span className="text-size-title">Text Size</span>
                    <div className="text-size-options">
                      <button type="button" className={`text-size-opt ${textSize === 'normal' ? 'active' : ''}`} onClick={() => setTextSize('normal')}>Normal</button>
                      <button type="button" className={`text-size-opt ${textSize === 'large' ? 'active' : ''}`} onClick={() => setTextSize('large')}>Large</button>
                      <button type="button" className={`text-size-opt ${textSize === 'xlarge' ? 'active' : ''}`} onClick={() => setTextSize('xlarge')}>Extra Large</button>
                    </div>
                  </div>
                  <button type="button" className="signout-item" onClick={() => {
                    if (page === 'Settings' && settingsDirty && !window.confirm('You have unsaved settings. Leave without saving?')) return
                    if (page === 'Results' && resultsDirty && !window.confirm('You have unsaved marks. Leave without saving?')) return
                    setSettingsDirty(false)
                    setResultsDirty(false)
                    handleSignOut()
                  }}><LogOut size={16} /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>
        {mobileMenuOpen && <div className="mobile-menu-panel">{visibleNavigation.map(([label, Icon]) => <button key={label} onClick={() => { if (label === 'Settings') setSettingsInitialSection(''); if (navigate(label)) setMobileMenuOpen(false) }}><Icon size={17} />{label}</button>)}</div>}
        {(offline || queuedWrites > 0) && <div className="offline-banner">{offline ? 'You’re offline — your school data is safely stored on this device.' : `Internet restored — syncing ${queuedWrites} saved change${queuedWrites === 1 ? '' : 's'}…`}</div>}
        <ToastViewport toasts={toasts} onClose={dismissToast} />
        <main className={`page-content${toasts.length ? ' has-toasts' : ''}`} style={toasts.length ? { '--toast-count': Math.min(toasts.length, 5) } : undefined}>
          <div className="page-heading"><div><div className="eyebrow">{state.settings.schoolName || 'AMS MODEL SCHOOL'} <span>/</span> SCHOOL OFFICE</div><h1>{page === 'Student Profile' && selectedStudent ? selectedStudent.name : page}</h1><p>{PAGE_DESCRIPTIONS[page] || PAGE_DESCRIPTIONS.Dashboard}</p></div>
            {page === 'Students' && <button className="primary-button" onClick={() => setShowAdmission(true)}><Plus size={18} />Add student</button>}
            {page === 'Students' && <button className="secondary-button" onClick={() => setPage('Excel Import')}><Upload size={18} />Import Excel</button>}
            {page === 'Results' && <button className="secondary-button" onClick={() => { setSettingsInitialSection('Results'); navigate('Settings') }}>Manage class subjects</button>}
            {page === 'Student Profile' && selectedStudent && <button className="secondary-button" onClick={() => setEditingStudent(selectedStudent)}>Edit student</button>}
            {page === 'Student Profile' && selectedStudent && <button className="secondary-button" onClick={() => changeStudentStatus(selectedStudent, selectedStudent.status === 'Passed Out' ? 'Active' : 'Passed Out')}>{selectedStudent.status === 'Passed Out' ? 'Return to active' : 'Mark Passed Out'}</button>}
            {page === 'Student Profile' && selectedStudent && <button className="secondary-button" onClick={() => changeStudentStatus(selectedStudent, 'Left School')}>Mark Left School</button>}
            {page === 'Student Profile' && selectedStudent && role === 'Owner' && <button className="danger-button" onClick={() => deleteStudent(selectedStudent)}>Delete student</button>}
          </div>
          {page === 'Dashboard' && <Dashboard students={activeStudents} bills={currentBills} expected={expected} received={receivedTotal} waived={waived} settings={state.settings} onNavigate={setPage} onAdd={() => setShowAdmission(true)} onSearch={() => document.querySelector('.top-search input')?.focus()} />}
          {page === 'Students' && <StudentsPage students={visibleStudentRecords} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} onProfile={openProfile} onNavigate={setPage} onAdd={() => setShowAdmission(true)} />}
          {page === 'Student Profile' && selectedStudent && <ProfilePage student={selectedStudent} state={state} month={month} onPreview={setPreview} onBack={() => setPage('Students')} />}
          {page === 'Fee Register' && <FeeRegister students={visibleStudents} allStudents={activeStudents} state={state} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onSave={save} onSetReceived={setReceived} expanded={expandedFamilies} setExpanded={setExpandedFamilies} />}
          {page === 'Bills & Print' && <BillsPage students={visibleStudents} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onMakeBills={makeBills} onPreview={setPreview} />}
          {page === 'Results' && <ResultsPage students={visibleStudents} state={state} onSaveMarks={saveMarks} onPreview={setPreview} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} flash={flash} onDirtyChange={setResultsDirty} />}
          {page === 'Promotion' && <PromotionPage students={activeStudents} state={state} onSave={save} refresh={refresh} flash={flash} />}
          {page === 'Reports' && <ReportsPage students={activeStudents} bills={currentBills} payments={state.payments || []} month={month} setMonth={setMonth} onPreview={setPreview} />}
          {page === 'History' && role === 'Owner' && <HistoryPage history={state.history || []} />}
          {page === 'Settings' && <SettingsPage state={state} refresh={refresh} flash={flash} role={role} onDirtyChange={setSettingsDirty} initialSection={settingsInitialSection} />}
          {page === 'Excel Import' && <ImportPage imported={importRows} errors={importErrors} onFile={handleExcelFile} onImport={importWorkbook} onFixFamilies={fixMissingFamilies} />}
          <button className="help-button no-print" title={`Help for ${page}`} onClick={() => flash(`${PAGE_DESCRIPTIONS[page] || 'Choose a school task from the menu.'} If you need help, contact the school Owner.`)}> ? <span>Help</span></button>
        </main>
      </div>
      {showAdmission && <AdmissionModal students={activeStudents} classOrder={state.settings.classOrder} settings={state.settings} onClose={() => setShowAdmission(false)} onSubmit={addStudent} />}
      {editingStudent && <AdmissionModal key={editingStudent.id} students={activeStudents} classOrder={state.settings.classOrder} settings={state.settings} initialStudent={editingStudent} title="Edit student" submitLabel="Save changes" onClose={() => setEditingStudent(null)} onSubmit={editStudent} />}
      {preview && <PrintPreview preview={preview} students={activeStudents} state={state} month={month} onClose={() => setPreview(null)} />}
      <nav className="mobile-tabs">{[['Dashboard', Home], ['Students', Users], ['Fee Register', CircleDollarSign], ['Bills & Print', Printer]].map(([label, Icon]) => <button key={label} className={tab === label ? 'selected' : ''} onClick={() => { if (navigate(label)) setTab(label) }}><Icon size={19} /><span>{label === 'Fee Register' ? 'Fees' : label.split(' ')[0]}</span></button>)}</nav>
    </div>
  )
}

function XLSXBook(state) {
  const workbook = XLSX.utils.book_new()
  const sheets = [
    ['Students', state.students],
    ['Monthly_Billing', state.bills],
    ['Marks', state.marks],
    ['Payments', state.payments],
    ['Families', [...new Map(state.students.map((student) => [student.familyId, { Family_ID: student.familyId, Father_Name: student.fatherName }])).values()]],
    ['Settings', Object.entries(state.settings).map(([Key, Value]) => ({ Key, Value: typeof Value === 'object' ? JSON.stringify(Value) : Value }))],
  ]
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), name)
  const serialized = JSON.stringify(state)
  const chunks = Array.from({ length: Math.ceil(serialized.length / 30000) }, (_, index) => [serialized.slice(index * 30000, (index + 1) * 30000)])
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Backup data; do not edit'], ...chunks]), 'AMS_BACKUP')
  workbook.Workbook = { Sheets: workbook.SheetNames.map((name) => ({ Hidden: name === 'AMS_BACKUP' ? 1 : 0 })) }
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

function FirstRunSetup({ settings = DEFAULT_SETTINGS, onComplete }) {
  const [ownerPassword, setOwnerPassword] = useState('')
  const [confirmOwnerPassword, setConfirmOwnerPassword] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    if (ownerPassword.length < 4) {
      setError('Owner password must be at least 4 characters long.')
      return
    }
    if (ownerPassword !== confirmOwnerPassword) {
      setError('Owner passwords do not match.')
      return
    }
    if (adminPassword.length < 4) {
      setError('Admin password must be at least 4 characters long.')
      return
    }
    if (adminPassword !== confirmAdminPassword) {
      setError('Admin passwords do not match.')
      return
    }
    setSaving(true)
    try {
      await initializeFirstRunPasswords({ ownerPassword, adminPassword })
      onComplete?.({ role: 'Owner', name: 'School Owner' })
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-split-container">
        <div className="login-brand-panel">
          <div className="brand-glow-circle circle-1" />
          <div className="brand-glow-circle circle-2" />
          <div className="login-brand-content">
            <div className="login-logo-wrap">
              <img src={settings.logo || '/ams_logo.png'} alt={`${settings.schoolName || 'AMS Model School'} logo`} />
            </div>
            <h1>{settings.schoolName || 'AMS Model School'}</h1>
            <p className="login-brand-tagline">Student Management & School Office Engine</p>
            <div className="login-brand-points">
              <div className="point-item">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <span>Web Crypto PBKDF2 Encrypted Security</span>
              </div>
              <div className="point-item">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <span>Protected Student & Financial Records</span>
              </div>
              <div className="point-item">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <span>Zero Server Hassle — Offline Ready</span>
              </div>
            </div>
          </div>
        </div>

        <div className="login-form-panel">
          <div className="login-card-content">
            <div className="login-form-header">
              <span className="eyebrow">FIRST-TIME SECURITY SETUP</span>
              <h2>Set school passwords</h2>
              <p>Configure secure passwords for the Owner and Administrator accounts before entering.</p>
            </div>

            <form onSubmit={handleSubmit} className="login-fields-form">
              <div className="first-run-section">
                <h4>School Owner (Full Access)</h4>
                <label>Owner password
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={ownerPassword}
                    onChange={(e) => { setOwnerPassword(e.target.value); setError('') }}
                    placeholder="At least 4 characters"
                    required
                  />
                </label>
                <label>Confirm Owner password
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmOwnerPassword}
                    onChange={(e) => { setConfirmOwnerPassword(e.target.value); setError('') }}
                    placeholder="Repeat Owner password"
                    required
                  />
                </label>
              </div>

              <div className="first-run-section">
                <h4>School Administrator</h4>
                <label>Admin password
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={adminPassword}
                    onChange={(e) => { setAdminPassword(e.target.value); setError('') }}
                    placeholder="At least 4 characters"
                    required
                  />
                </label>
                <label>Confirm Admin password
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmAdminPassword}
                    onChange={(e) => { setConfirmAdminPassword(e.target.value); setError('') }}
                    placeholder="Repeat Admin password"
                    required
                  />
                </label>
              </div>

              <div className="show-pw-toggle">
                <button
                  type="button"
                  className="toggle-text-btn"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  <span>{showPassword ? 'Hide passwords' : 'Show passwords'}</span>
                </button>
              </div>

              {error && <div className="form-error" role="alert">{error}</div>}

              <button type="submit" className="primary-button login-submit" disabled={saving}>
                <Shield size={18} />
                {saving ? 'Saving...' : 'Save passwords and open office'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

function Login({ onLogin, settings = DEFAULT_SETTINGS }) {
  const [role, setRole] = useState('Admin')
  const [name, setName] = useState('School Administrator')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [lockout, setLockout] = useState(getLockoutState)

  useEffect(() => {
    if (!lockout.isLocked) return undefined
    const timer = setInterval(() => {
      const state = getLockoutState()
      setLockout(state)
      if (!state.isLocked) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [lockout.isLocked])

  const handleRoleChange = (newRole) => {
    setRole(newRole)
    setName(newRole === 'Owner' ? 'School Owner' : 'School Administrator')
    setError('')
  }

  const submit = async (event) => {
    event.preventDefault()
    if (lockout.isLocked) {
      setError(`Login is locked. Please wait ${lockout.remainingSeconds} seconds.`)
      return
    }
    if (!password.trim()) {
      setError('Enter your password to open the school office.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await onLogin(role, name.trim() || role, password)
    } catch (loginError) {
      setError(loginError.message)
      setLockout(getLockoutState())
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-split-container">
        <div className="login-brand-panel">
          <div className="brand-glow-circle circle-1" />
          <div className="brand-glow-circle circle-2" />
          <div className="login-brand-content">
            <div className="login-logo-wrap">
              <img src={settings.logo || '/ams_logo.png'} alt={`${settings.schoolName || 'AMS Model School'} logo`} />
            </div>
            <h1>{settings.schoolName || 'AMS Model School'}</h1>
            <p className="login-brand-tagline">Student Management & School Office Engine</p>
            <div className="login-brand-points">
              <div className="point-item">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <span>Instant Admissions & Family Ledger</span>
              </div>
              <div className="point-item">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <span>Monthly Fee Register & Vouchers</span>
              </div>
              <div className="point-item">
                <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
                <span>Examinations, Marks & Gazette Rankings</span>
              </div>
            </div>
          </div>
        </div>

        <div className="login-form-panel">
          <div className="login-card-content">
            <div className="login-form-header">
              <span className="eyebrow">SCHOOL OFFICE</span>
              <h2>Welcome back</h2>
              <p>Sign in to your school workspace.</p>
            </div>

            {lockout.isLocked && (
              <div className="lockout-alert" role="alert">
                <Shield size={18} className="text-red-600 shrink-0" />
                <div>
                  <strong>Account temporarily locked</strong>
                  <p>Too many failed attempts. Try again in {lockout.remainingSeconds} seconds.</p>
                </div>
              </div>
            )}

            <form onSubmit={submit} className="login-fields-form">
              <label>Your role
                <select
                  value={role}
                  onChange={(event) => handleRoleChange(event.target.value)}
                  disabled={lockout.isLocked}
                >
                  <option value="Admin">Administrator</option>
                  <option value="Owner">Owner</option>
                </select>
              </label>

              <label>Your name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={lockout.isLocked}
                />
              </label>

              <label>Password
                <div className="password-input-wrapper">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    placeholder="Enter your password"
                    disabled={lockout.isLocked}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      setError('')
                    }}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>

              {error && <div className="form-error" role="alert">{error}</div>}

              <button
                type="submit"
                className="primary-button login-submit"
                disabled={submitting || lockout.isLocked}
              >
                {submitting ? 'Verifying...' : 'Open school office'}
                <ChevronRight size={18} />
              </button>
            </form>

            <div className="login-secure">
              <Shield size={16} />
              <span>Secure PBKDF2 authentication · Private local records</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Dashboard({ students, bills, expected, received, waived, settings, onNavigate, onAdd, onSearch }) {
  const pending = Math.max(0, expected - received)
  const cardData = [
    { title: 'Active students', value: students.length.toLocaleString(), foot: 'Currently enrolled', icon: Users, accent: 'blue' },
    { title: 'Expected this month', value: formatMoney(expected), foot: 'Total school billing', icon: WalletCards, accent: 'gold' },
    { title: 'Fees received', value: formatMoney(received), foot: 'Recorded this month', icon: CircleDollarSign, accent: 'green' },
    { title: 'Pending balance', value: formatMoney(pending), foot: `${students.filter((student) => (bills.get(String(student.id))?.remaining || 0) > 0).length} students outstanding`, icon: Activity, accent: 'red' },
  ]
  const quickActions = [
    { title: 'Add a student', text: 'Start a new admission', icon: Plus, onClick: onAdd, className: 'qa-blue' },
    { title: 'Make this month’s bills', text: 'Prepare student fee bills', icon: CircleDollarSign, onClick: () => onNavigate('Bills & Print'), className: 'qa-green' },
    { title: 'Print fee vouchers', text: 'Preview and print slips', icon: Printer, onClick: () => onNavigate('Bills & Print'), className: 'qa-gold' },
    { title: 'Enter exam results', text: 'Record class marks', icon: BookOpen, onClick: () => onNavigate('Results'), className: 'qa-slate' },
    { title: 'Find a student', text: 'Search your register', icon: Search, onClick: onSearch, className: 'qa-slate' },
  ]
  return <div className="dashboard-content"><section className="welcome-banner"><div><span className="welcome-label">YOUR SCHOOL, AT A GLANCE</span><h2>A great day to make a difference.</h2><p>Welcome back. Your school office is ready to go.</p><button onClick={() => onNavigate('Students')}>View student register <ChevronRight size={17} /></button></div><div className="welcome-art"><img src={settings.logo || '/ams_logo.png'} alt="" /><span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✳</span><span className="art-spark spark-three">✦</span></div><div className="welcome-index">01 <span>/ 04</span></div></section>
    <div className="section-title"><div><h2>Your school today</h2><p>A clear picture of how things are going.</p></div><span className="update-tag"><span /> LIVE SNAPSHOT</span></div>
    <section className="stat-grid">{cardData.map(({ title, value, foot, icon: Icon, accent }) => <article className="stat-card" key={title}><div className={`stat-icon ${accent}`}><Icon size={19} /></div><span className="stat-label">{title}</span><strong>{value}</strong><small>{foot}</small></article>)}</section>
    <section className="quick-section"><div className="section-title"><div><h2>What would you like to do?</h2><p>Your everyday school tasks, all in one place.</p></div></div><div className="quick-grid">{quickActions.map(({ title, text, icon: Icon, onClick, className }) => <button className={`quick-card ${className}`} key={title} onClick={onClick}><div className="quick-icon"><Icon size={20} /></div><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={18} className="quick-chevron" /></button>)}</div></section>
    <div className="dashboard-bottom"><section className="panel latest-panel"><div className="panel-heading"><div><h3>Recently enrolled</h3><p>The latest students added to your register.</p></div><button onClick={() => onNavigate('Students')}>View all <ChevronRight size={15} /></button></div><div className="recent-list">{students.slice(-5).reverse().map((student) => <div className="recent-row" key={student.id}><img src={student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{student.name}</strong><small>{student.fatherName || 'Family'} · Reg. {student.regNo}</small></span><span className="class-tag">{student.className || '—'}</span></div>)}</div></section><section className="panel welcome-side"><div className="side-top"><div className="side-icon"><GraduationCap size={21} /></div><span>THE AMS PROMISE</span></div><h3>Good records.<br />Brighter futures.</h3><p>Keep admissions, fees and results together in one easy-to-use school register.</p><button onClick={() => onNavigate('Students')}>Explore your students <ChevronRight size={16} /></button><span className="side-number">AMS</span></section></div>
    <div className="waived-note"><span className="waived-dot" />{waived} students currently have No Fee status</div>
  </div>
}

function StudentsPage({ students, classes, classFilter, setClassFilter, onProfile, onNavigate, onAdd }) {
  const [sort, setSort] = useState('name')
  const [statusFilter, setStatusFilter] = useState('Active')
  const filteredStudents = students.filter((student) =>
    statusFilter === 'All statuses' || (student.status || 'Active') === statusFilter,
  )
  const sorted = [...filteredStudents].sort((a, b) => String(a[sort] || '').localeCompare(String(b[sort] || ''), undefined, { numeric: true }))
  return <section className="panel grid-panel"><div className="grid-toolbar"><div className="filter-group"><label>Class</label><select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>{classes.map((name) => <option key={name}>{name}</option>)}</select></div><div className="filter-group"><label>Status</label><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>Active</option><option>Passed Out</option><option>Left School</option><option>All statuses</option></select></div><span className="result-count">{filteredStudents.length} students</span><button className="secondary-button compact-button" onClick={() => onNavigate('Excel Import')}><Upload size={16} />Import Excel</button></div>{filteredStudents.length ? <div className="table-wrap"><table className="data-table"><thead><tr>{[['name', 'Student name'], ['regNo', 'Reg. No.'], ['fatherName', 'Father / family'], ['className', 'Class'], ['familyId', 'Family ID']].map(([key, title]) => <th key={key} onClick={() => setSort(key)}>{title} <ChevronDown size={13} /></th>)}<th>Status</th></tr></thead><tbody>{sorted.map((student) => <tr key={student.id} onDoubleClick={() => onProfile(student)}><td><button className="student-name-link" onClick={() => onProfile(student)}><img src={student.photoLink || (student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg')} alt="" /><span>{student.name}<small>Reg. No. {student.regNo}</small></span></button></td><td className="mono-cell">{student.regNo}</td><td>{student.fatherName || '—'}</td><td><span className="class-tag">{student.className || '—'}</span></td><td className="mono-cell">{student.familyId || '—'}</td><td><span className={`status-chip ${(student.status || 'Active') === 'Active' ? 'status-paid' : 'status-no-fee'}`}>{student.status || 'Active'}</span></td></tr>)}</tbody></table></div> : <EmptyState title="No students found" message="Try a different search or status, or add a new student." action="Add student" onClick={onAdd} />}</section>
}

function AdmissionModal({ students, classOrder = Object.keys(DEFAULT_FEE_RATES), settings = DEFAULT_SETTINGS, onClose, onSubmit, initialStudent = null, title = 'New admission', submitLabel = 'Add student' }) {
  const [form, setForm] = useState(() => initialStudent
    ? { ...initialStudent, discountPercent: Number(initialStudent.discountPercent || 0) }
    : { name: '', regNo: nextRegistrationNumber(students, new Date().getFullYear(), settings.regNoFormat), sex: 'Male', fatherName: '', className: classOrder[0] || 'Nursery', rollNo: '', exemptionStatus: '', discountPercent: 0 })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const update = (event) => {
    setError('')
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }))
  }
  const family = students.find((student) => String(student.fatherName || '').trim().toLowerCase() === form.fatherName.trim().toLowerCase())
  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      const saved = await onSubmit(form)
      if (saved === false) setError('The record was not saved. Review the error notification and try again.')
    } catch (submitError) {
      setError(submitError.message || 'The student could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }
  return <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="modal-card admission-card"><div className="modal-heading"><div><span className="eyebrow">STUDENT REGISTER</span><h2>{title}</h2><p>{initialStudent ? 'Update student details. The registration number cannot be changed.' : 'Enter the student details to add them to your register.'}</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button></div><form onSubmit={submit}><div className="form-grid"><label>Student name *<input required name="name" value={form.name} onChange={update} placeholder="Full name" /></label><label>Reg. No. *<input required name="regNo" value={form.regNo} disabled={Boolean(initialStudent)} onChange={update} placeholder="e.g. 26001" /></label><label>Father’s name *<input required name="fatherName" value={form.fatherName} onChange={update} placeholder="Father or guardian" />{form.fatherName && <small className={family ? 'family-hint' : 'field-hint'}>{family ? `Existing family ${family.familyId} found — this student will be added to the family.` : 'A new family ID will be created.'}</small>}</label><label>Class<select name="className" value={form.className} onChange={update}>{classOrder.map((item) => <option key={item}>{item}</option>)}</select></label><label>Sex<select name="sex" value={form.sex} onChange={update}><option>Male</option><option>Female</option></select></label><label>Roll No.<input name="rollNo" value={form.rollNo} onChange={update} placeholder="Optional" /></label><label>Fee status<select name="exemptionStatus" value={form.exemptionStatus || ''} onChange={update}><option value="">Regular fee</option><option>No Fee (Orphan)</option><option>No Fee (Staff Child)</option></select></label><label>Discount %<NumberField name="discountPercent" value={form.discountPercent} onChange={update} /></label></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-footer"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}><Plus size={17} />{saving ? 'Saving…' : submitLabel}</button></div></form></section></div>
}

function ProfilePage({ student, state, month, onPreview, onBack }) {
  const avatar = student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'
  const family = state.students.filter((item) => item.familyId === student.familyId && item.id !== student.id)
  const bills = state.bills.filter((bill) => String(bill.studentId) === String(student.id))
  const studentMarks = state.marks.filter((mark) => String(mark.studentId) === String(student.id))
  const periods = [...new Map(studentMarks.map((mark) => {
    const session = String(mark.session || state.settings.session || state.settings.Session || new Date().getFullYear())
    return [`${session}|${mark.term}|${mark.className}`, { session, term: mark.term, className: mark.className }]
  })).values()]
  const results = periods.flatMap((period) => {
    const classStudents = state.students.filter((item) => item.className === period.className)
    const subjects = state.settings.subjectsByClass?.[period.className] || DEFAULT_SETTINGS.subjectsByClass[period.className] || []
    const classMarks = state.marks.filter((mark) =>
      mark.className === period.className
      && mark.term === period.term
      && String(mark.session || period.session) === period.session,
    )
    return calculateClassResults(classStudents.map((item) => ({
      id: item.id,
      student: item,
      marks: subjects.map((subject) => {
        const mark = classMarks.find((row) => String(row.studentId) === String(item.id) && row.subject === subject.subject)
        return {
          subject: subject.subject,
          written: Number(mark?.written || 0),
          oral: Number(mark?.oral || 0),
          maxWritten: Number(subject.maxWritten),
          maxOral: Number(subject.maxOral),
        }
      }),
    })), state.settings.grades || DEFAULT_SETTINGS.grades)
      .filter((result) => String(result.id) === String(student.id))
      .map((result) => ({ ...result, session: period.session, term: period.term }))
  })
  const latestBill = [...bills].sort((a, b) => new Date(`${a.month} 1`) - new Date(`${b.month} 1`)).at(-1)
  const latestResult = [...results].sort((a, b) => String(a.session).localeCompare(String(b.session)) || String(a.term).localeCompare(String(b.term))).at(-1)
  const openVoucher = (billMonth, title) => onPreview({
    type: 'vouchers',
    students: [student],
    month: billMonth,
    title,
    summary: `${student.name} · ${billMonth}`,
  })
  return <div className="profile-layout"><section className="panel profile-hero"><button className="back-link" onClick={onBack}><ChevronRight className="back-arrow" size={16} /> Back to Students</button><div className="profile-main"><img src={student.photoLink || avatar} alt="" /><div><span className="status-chip status-paid">{student.status || 'Active'}</span><h2>{student.name}</h2><p>{student.fatherName || 'Family details not recorded'} · Reg. No. {student.regNo}</p><div className="profile-tags"><span><GraduationCap size={14} />Class {student.className}</span><span><Users size={14} />Family {student.familyId || 'Not assigned'}</span></div></div></div></section><div className="profile-quick-actions">
    <button className="secondary-button" onClick={() => openVoucher(month, 'Student fee voucher')}><Printer size={16} />Print voucher</button>
    <button className="secondary-button" disabled={!latestResult} onClick={() => onPreview({ type: 'results', students: [student], results: [latestResult], term: latestResult.term, session: latestResult.session, title: 'Student result card', summary: `${student.name} · ${latestResult.term} · ${latestResult.session}` })}><BookOpen size={16} />Print result card</button>
    <button className="secondary-button" disabled={!latestBill} onClick={() => latestBill && openVoucher(latestBill.month, 'Student fee receipt')}><WalletCards size={16} />Print fee receipt</button>
  </div><div className="profile-panels"><section className="panel profile-panel"><div className="panel-heading"><div><h3>Fee history</h3><p>Monthly bills and recorded payments.</p></div></div>{bills.length ? <div className="mini-list">{bills.map((bill) => <div className="mini-row" key={bill.id}><span>{bill.month}</span><strong>{formatMoney(bill.totalPayable)}</strong><span className={`status-chip ${bill.paymentStatus === 'Paid' ? 'status-paid' : 'status-unpaid'}`}>{bill.paymentStatus}</span><button className="secondary-button compact-button" onClick={() => openVoucher(bill.month, `Fee receipt · ${bill.month}`)}>Reprint</button></div>)}</div> : <p className="muted">No bills have been generated yet.</p>}</section><section className="panel profile-panel"><div className="panel-heading"><div><h3>Family members</h3><p>Students registered with this family.</p></div></div>{family.length ? family.map((sibling) => <div className="recent-row" key={sibling.id}><img src={sibling.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{sibling.name}</strong><small>Class {sibling.className} · Reg. {sibling.regNo}</small></span></div>) : <p className="muted">No other students in this family.</p>}</section><section className="panel profile-panel"><div className="panel-heading"><div><h3>Results</h3><p>Examination history and class position.</p></div></div>{results.length ? results.map((result) => <div className="mini-row" key={result.id}><span>{result.term || 'Examination'}</span><strong>{result.percentage.toFixed(1)}% · {result.grade}</strong><span>#{result.position}</span></div>) : <p className="muted">No examination results recorded yet.</p>}</section></div></div>
}

function FeeRegister({ students, allStudents = students, month, setMonth, classFilter, classes, setClassFilter, bills, onSetReceived, expanded, setExpanded }) {
  const familyGroups = new Map()
  const visibleIds = new Set(students.map((student) => String(student.id)))
  for (const student of allStudents) {
    const id = student.familyId || student.fatherName || student.id
    if (!familyGroups.has(id)) familyGroups.set(id, [])
    familyGroups.get(id).push(student)
  }
  const recordReceived = (event, bill) => {
    const row = event.currentTarget.closest('tr')
    const amount = Number(event.currentTarget.value || 0)
    const date = row.querySelector('input[type="date"]').value
    onSetReceived(bill, amount, date)
  }
  const recordDate = (event, bill) => {
    if (bill.received > 0 && event.currentTarget.value) onSetReceived(bill, bill.received, event.currentTarget.value)
  }

  return (
    <section className="panel grid-panel">
      <GridToolbar month={month} setMonth={setMonth} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} count={`${students.length} students`} />
      <div className="grid-summary">
        <span>Expected <strong>{formatMoney(students.reduce((sum, student) => sum + (bills.get(String(student.id))?.totalPayable || 0), 0))}</strong></span>
        <span>Active <strong>{students.length}</strong></span>
        <span>No Fee <strong>{students.filter((student) => bills.get(String(student.id))?.noFee).length}</strong></span>
        <button onClick={() => window.print()}><Printer size={15} /> Print register</button>
      </div>
      <div className="table-wrap">
        <table className="data-table fee-table">
          <thead><tr><th>Student / Family</th><th>Fee</th><th>Arrears</th><th>Total</th><th>Received · type here</th><th>Date</th><th>Remaining</th><th>Status</th></tr></thead>
          <tbody>
            {[...familyGroups.entries()].map(([familyId, group]) => {
              const visibleGroup = group.filter((student) => visibleIds.has(String(student.id)))
              if (!visibleGroup.length) return null
              const familyOpen = expanded[familyId] !== false
              const familyTotal = group.reduce((sum, student) => sum + (bills.get(String(student.id))?.totalPayable || 0), 0)
              return (
                <Fragment key={familyId}>
                  <tr className="family-row" onClick={() => setExpanded({ ...expanded, [familyId]: !familyOpen })}>
                    <td><button className="family-expand">{familyOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />} {group[0].fatherName || 'Family'} <span>[{group[0].familyId || '—'}]</span></button></td>
                    <td>{formatMoney(group.reduce((sum, student) => { const bill = bills.get(String(student.id)); return sum + Math.max(0, Number(bill?.tuition || 0) - Number(bill?.siblingDiscount || 0)) }, 0))}</td>
                    <td>{formatMoney(group.reduce((sum, student) => sum + (bills.get(String(student.id))?.arrears || 0), 0))}</td>
                    <td className="strong-cell">{formatMoney(familyTotal)}</td>
                    <td colSpan="4">{group.length} student{group.length === 1 ? '' : 's'} in family</td>
                  </tr>
                  {familyOpen && visibleGroup.map((student) => {
                    const bill = bills.get(String(student.id)) || {}
                    const paid = Number(bill.received || 0)
                    const remaining = Math.max(0, bill.totalPayable - paid)
                    return (
                      <tr key={student.id}>
                        <td className="indented-name">{student.name}<small>{student.className} · {student.regNo}</small></td>
                        <td>{formatMoney(Math.max(0, Number(bill.tuition || 0) - Number(bill.siblingDiscount || 0)))}</td>
                        <td>{formatMoney(bill.arrears)}</td>
                        <td>{formatMoney(bill.totalPayable)}</td>
                        <td><NumberField className="grid-input" aria-label={`Received for ${student.name}`} disabled={bill.noFee} defaultValue={paid || ''} onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            recordReceived(event, bill)
                            const inputs = [...event.currentTarget.closest('table').querySelectorAll('[data-number-field="true"]')]
                            inputs[inputs.indexOf(event.currentTarget) + 1]?.focus()
                          }
                        }} onBlur={(event) => recordReceived(event, bill)} /></td>
                        <td><input className="grid-input date-input" type="date" aria-label={`Payment date for ${student.name}`} disabled={bill.noFee} defaultValue={bill.paymentDate || ''} onBlur={(event) => recordDate(event, bill)} /></td>
                        <td className="strong-cell">{formatMoney(remaining)}</td>
                        <td><span className={`status-chip ${bill.noFee ? 'status-no-fee' : remaining === 0 ? 'status-paid' : paid ? 'status-partial' : 'status-unpaid'}`}>{bill.noFee ? 'No Fee' : remaining === 0 ? 'Paid' : paid ? 'Partial' : 'Unpaid'}</span></td>
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function GridToolbar({ month, setMonth, classes, classFilter, setClassFilter, count }) {
  return <div className="grid-toolbar"><div className="filter-group"><label>Month</label><select value={month} onChange={(event) => setMonth(event.target.value)}>{[...new Set([thisMonth, ...MONTH_OPTIONS])].map((item) => <option key={item}>{item}</option>)}</select></div><div className="filter-group"><label>Class</label><select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>{classes.map((item) => <option key={item}>{item}</option>)}</select></div><span className="result-count">{count}</span></div>
}

function BillsPage({ students, month, setMonth, classFilter, classes, setClassFilter, bills, onMakeBills, onPreview }) {
  const eligible = students.filter((student) => !bills.get(String(student.id))?.noFee && bills.get(String(student.id))?.totalPayable > 0)
  const skipped = students.length - eligible.length
  const [selected, setSelected] = useState([])
  const toggle = (id) => setSelected(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id])
  const selectedEligible = selected.length ? eligible.filter((student) => selected.includes(student.id)) : eligible
  const previewData = { type: 'vouchers', students: selectedEligible, title: 'Fee slip preview', summary: `${selectedEligible.length} vouchers · ${skipped} skipped (No Fee or zero amount)` }
  return <div className="stacked-panels"><section className="panel grid-panel"><GridToolbar month={month} setMonth={setMonth} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} count={`${students.length} students`} /><div className="billing-callout"><div className="billing-symbol"><CircleDollarSign size={20} /></div><div><strong>Ready to prepare bills for {month}?</strong><p>Use the class fee rates and carry forward any remaining balance from last month.</p></div><button className="primary-button" onClick={onMakeBills}><CircleDollarSign size={17} />Make bills</button></div></section><section className="panel grid-panel print-station"><div className="panel-heading"><div><span className="eyebrow">PRINT STATION</span><h3>Fee vouchers</h3><p>Preview your student slips before you send them to the printer.</p></div><button className="print-button" onClick={() => onPreview(previewData)}><Printer size={18} />Preview & print</button></div><div className="print-counts"><span><strong>{selected.length ? selectedEligible.length : eligible.length}</strong> vouchers ready</span><span><strong>{skipped}</strong> skipped (No Fee)</span><span><strong>{stateMoney(selected.length ? selectedEligible : eligible, bills)}</strong> total billed</span></div><div className="voucher-list">{students.map((student) => <label key={student.id} className="voucher-row"><input type="checkbox" checked={selected.includes(student.id)} disabled={!eligible.includes(student)} onChange={() => toggle(student.id)} /><span>{student.name}<small>{student.className} · {student.regNo}</small></span><strong>{formatMoney(bills.get(String(student.id))?.totalPayable || 0)}</strong><span className={`status-chip ${eligible.includes(student) ? 'status-unpaid' : 'status-no-fee'}`}>{eligible.includes(student) ? 'Ready' : 'Skipped'}</span></label>)}</div></section></div>
}

const stateMoney = (students, bills) => formatMoney(students.reduce((sum, student) => sum + (bills.get(String(student.id))?.totalPayable || 0), 0))

function ResultsPage({ students, state, onSaveMarks, onPreview, classFilter, classes, setClassFilter, flash, onDirtyChange }) {
  const settings = { ...DEFAULT_SETTINGS, ...state.settings }
  const availableClasses = mergeClassOrder(settings.classOrder, classes.filter((name) => name !== 'All Classes'))
  const [selectedClass, setSelectedClass] = useState(availableClasses[0] || 'Nursery')
  const className = classFilter !== 'All Classes' ? classFilter : selectedClass
  const classStudents = students.filter((student) => student.className === className)
    .sort((a, b) => String(a.regNo).localeCompare(String(b.regNo), undefined, { numeric: true }))
  const terms = settings.termNames?.length ? settings.termNames : DEFAULT_SETTINGS.termNames
  const [term, setTerm] = useState(terms.at(-1) || 'Final')
  const session = String(settings.sessionLabel || settings.session || settings.Session || new Date().getFullYear())
  const sessions = [...new Set([session, ...state.marks.map((mark) => String(mark.session || '')).filter(Boolean)])]
  const [selectedSession, setSelectedSession] = useState(session)
  const [selectedStudentId, setSelectedStudentId] = useState('')
  const [studentSearch, setStudentSearch] = useState('')
  const subjects = settings.subjectsByClass?.[className] || DEFAULT_SETTINGS.subjectsByClass[className] || []
  const classMarks = state.marks.filter((mark) =>
    mark.className === className && mark.term === term && String(mark.session || session) === selectedSession,
  )
  const activeStudent = classStudents.find((student) => String(student.id) === String(selectedStudentId)) || classStudents[0]
  const selectionKey = `${className}|${term}|${selectedSession}|${activeStudent?.id || ''}`
  const readRows = () => subjects.map((subject) => {
    const existing = classMarks.find((mark) =>
      String(mark.studentId) === String(activeStudent?.id) && mark.subject === subject.subject,
    )
    return {
      subject: subject.subject,
      written: existing?.written === undefined ? '' : String(existing.written),
      oral: existing?.oral === undefined ? '' : String(existing.oral),
      absent: Boolean(existing?.absent || existing?.wholeTermAbsent),
      wholeTermAbsent: Boolean(existing?.wholeTermAbsent),
      maxWritten: Number(subject.maxWritten),
      maxOral: Number(subject.maxOral),
    }
  })
  const [draftMarks, setDraftMarks] = useState([])
  const [originalMarks, setOriginalMarks] = useState([])
  const [wholeTermAbsent, setWholeTermAbsent] = useState(false)
  const [errors, setErrors] = useState({})
  const dirty = JSON.stringify(draftMarks) !== JSON.stringify(originalMarks)
  useEffect(() => {
    const rows = readRows()
    setDraftMarks(rows)
    setOriginalMarks(rows)
    setWholeTermAbsent(Boolean(rows.length && rows.every((mark) => mark.wholeTermAbsent)))
    setErrors({})
    onDirtyChange(false)
  // Selection changes are guarded before the key is updated.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, state.marks])
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => {
    if (!dirty) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [dirty])
  const changeSelection = (change) => {
    if (dirty && !window.confirm('You have unsaved marks. Leave without saving?')) return false
    onDirtyChange(false)
    change()
    return true
  }
  const updateScore = (index, field, rawValue) => {
    const value = rawValue.replace(/[^\d.]/g, '')
    const maximum = field === 'written' ? draftMarks[index].maxWritten : draftMarks[index].maxOral
    const errorKey = `${draftMarks[index].subject}:${field}`
    const score = value === '' ? 0 : Number(value)
    const error = !Number.isFinite(score) ? 'Enter a valid mark.' : score > maximum ? `Must be ${maximum} or less.` : ''
    setErrors((current) => ({ ...current, [errorKey]: error }))
    setDraftMarks((current) => current.map((mark, row) => row === index ? { ...mark, [field]: value } : mark))
  }
  const toggleAbsent = (index, absent) => {
    setDraftMarks((current) => current.map((mark, row) => row === index
      ? { ...mark, absent, wholeTermAbsent: false }
      : mark))
    setWholeTermAbsent(false)
    setErrors({})
  }
  const toggleWholeTermAbsent = (absent) => {
    setWholeTermAbsent(absent)
    setDraftMarks((current) => current.map((mark) => ({ ...mark, absent, wholeTermAbsent: absent })))
    setErrors({})
  }
  const classResults = calculateClassResults(classStudents.map((student) => ({
    id: student.id,
    student,
    marks: subjects.map((subject) => {
      const isSelected = String(student.id) === String(activeStudent?.id)
      const mark = isSelected
        ? draftMarks.find((entry) => entry.subject === subject.subject)
        : classMarks.find((entry) => String(entry.studentId) === String(student.id) && entry.subject === subject.subject)
      return {
        subject: subject.subject,
        written: Number(mark?.written || 0),
        oral: Number(mark?.oral || 0),
        maxWritten: Number(subject.maxWritten),
        maxOral: Number(subject.maxOral),
        absent: Boolean(mark?.absent || mark?.wholeTermAbsent),
      }
    }),
  })), settings.grades || DEFAULT_SETTINGS.grades, settings.absentRule)
  const selectedResult = classResults.find((result) => String(result.id) === String(activeStudent?.id))
  const fieldErrors = Object.values(errors).some(Boolean)
  const saveCurrent = async () => {
    if (!activeStudent || fieldErrors) return false
    const records = draftMarks.map((mark) => {
      const existing = classMarks.find((item) => String(item.studentId) === String(activeStudent.id) && item.subject === mark.subject)
      return {
        ...existing,
        id: existing?.id || `${activeStudent.id}-${selectedSession}-${term}-${mark.subject}`,
        studentId: activeStudent.id,
        className,
        session: selectedSession,
        term,
        subject: mark.subject,
        written: mark.absent ? 0 : Number(mark.written || 0),
        oral: mark.absent ? 0 : Number(mark.oral || 0),
        maxWritten: mark.maxWritten,
        maxOral: mark.maxOral,
        absent: mark.absent,
        wholeTermAbsent: wholeTermAbsent,
      }
    })
    const success = await onSaveMarks(records)
    if (success) onDirtyChange(false)
    return success
  }
  const filteredStudents = classStudents.filter((student) =>
    `${student.name} ${student.regNo}`.toLowerCase().includes(studentSearch.toLowerCase()),
  )
  const visibleStudentOptions = activeStudent && !filteredStudents.some((student) => student.id === activeStudent.id)
    ? [activeStudent, ...filteredStudents]
    : filteredStudents
  const studentIndex = classStudents.findIndex((student) => String(student.id) === String(activeStudent?.id))
  const selectStudent = (id) => changeSelection(() => setSelectedStudentId(id))
  const changeClass = (name) => changeSelection(() => {
    setSelectedClass(name)
    setSelectedStudentId('')
    setClassFilter(name)
  })
  const changeTerm = (value) => changeSelection(() => setTerm(value))
  const changeSession = (value) => changeSelection(() => setSelectedSession(value))
  return <section className="panel grid-panel results-editor">
    <div className="grid-toolbar">
      <div className="filter-group"><label>Class</label><select value={className} onChange={(event) => changeClass(event.target.value)}>{availableClasses.map((item) => <option key={item}>{item}</option>)}</select></div>
      <div className="filter-group"><label>Term</label><select value={term} onChange={(event) => changeTerm(event.target.value)}>{terms.map((item) => <option key={item}>{item}</option>)}</select></div>
      <div className="filter-group"><label>Session</label><select value={selectedSession} onChange={(event) => changeSession(event.target.value)}>{sessions.map((item) => <option key={item}>{item}</option>)}</select></div>
      <span className="result-count">{classStudents.length} students</span>
    </div>
    <div className="results-intro">
      <div><h3>Examination marks</h3><p>Enter marks for one student. Changes are saved only when you press Save marks.</p></div>
      <div className="results-print-actions">
        <button className="secondary-button" onClick={() => onPreview({ type: 'gazette', students: classStudents, results: classResults, term, session: selectedSession, title: `${className} ${term} Result Gazette`, summary: `${classStudents.length} students` })}><Printer size={17} />Result Gazette</button>
        <button className="print-button" onClick={() => onPreview({ type: 'results', students: classStudents, results: classResults, term, session: selectedSession, title: `${term} examination result cards`, summary: `${classStudents.length} result cards` })}><Printer size={17} />Print result cards</button>
      </div>
    </div>
    <div className="student-mark-selector">
      <label>Find student<input type="search" placeholder="Search name or Reg. No." value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} /></label>
      <label>Student<select value={activeStudent?.id || ''} onChange={(event) => selectStudent(event.target.value)}>{visibleStudentOptions.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.regNo}</option>)}</select></label>
      <button className="secondary-button" disabled={studentIndex <= 0} onClick={() => selectStudent(classStudents[studentIndex - 1]?.id)}>Previous student</button>
      <span className="student-position">{classStudents.length ? `${studentIndex + 1} of ${classStudents.length}` : '0 of 0'}</span>
      <button className="secondary-button" disabled={studentIndex < 0 || studentIndex >= classStudents.length - 1} onClick={() => selectStudent(classStudents[studentIndex + 1]?.id)}>Next student</button>
    </div>
    {activeStudent ? <>
      {dirty && <p className="unsaved-indicator" role="status">Unsaved changes</p>}
      <div className="whole-term-toggle"><label><input type="checkbox" checked={wholeTermAbsent} onChange={(event) => toggleWholeTermAbsent(event.target.checked)} />Absent in whole term</label></div>
      <div className="table-wrap"><table className="data-table marks-entry-table">
        <thead><tr><th>Subject</th><th>Written</th><th>Oral</th><th>Subject Total</th><th>Absent</th></tr></thead>
        <tbody>{draftMarks.map((mark, index) => {
          const total = mark.absent ? 0 : Number(mark.written || 0) + Number(mark.oral || 0)
          const maximum = mark.maxWritten + mark.maxOral
          return <tr key={mark.subject}>
            <td>{mark.subject}</td>
            <td><div className="mark-field"><NumberField allowDecimal aria-label={`${mark.subject} Written marks`} value={mark.written} disabled={mark.absent} onChange={(event) => updateScore(index, 'written', event.target.value)} /><span>/ {mark.maxWritten}</span></div>{errors[`${mark.subject}:written`] && <small className="field-error">{errors[`${mark.subject}:written`]}</small>}</td>
            <td><div className="mark-field"><NumberField allowDecimal aria-label={`${mark.subject} Oral marks`} value={mark.oral} disabled={mark.absent} onChange={(event) => updateScore(index, 'oral', event.target.value)} /><span>/ {mark.maxOral}</span></div>{errors[`${mark.subject}:oral`] && <small className="field-error">{errors[`${mark.subject}:oral`]}</small>}</td>
            <td>{mark.absent ? 'ABS' : `${total} / ${maximum}`}</td>
            <td><input type="checkbox" aria-label={`${mark.subject} absent`} checked={mark.absent} onChange={(event) => toggleAbsent(index, event.target.checked)} /></td>
          </tr>
        })}</tbody>
      </table></div>
      <div className="marks-summary">
        <span>Grand Total <strong>{selectedResult?.total || 0} / {selectedResult?.maximum || 0}</strong></span>
        <span>Percentage <strong>{selectedResult ? `${selectedResult.percentage.toFixed(2)}%` : '0.00%'}</strong></span>
        <span>Grade <strong>{selectedResult?.grade || '—'}</strong></span>
        <span>Position <strong>{selectedResult?.position ? `#${selectedResult.position}` : '—'}</strong></span>
        <span>Class average <strong>{selectedResult ? `${selectedResult.classAverage.toFixed(2)}%` : '0.00%'}</strong></span>
      </div>
      <div className="marks-save-actions"><button className="primary-button" disabled={!dirty || fieldErrors} onClick={saveCurrent}>Save marks</button><button className="primary-button" disabled={!dirty || fieldErrors} onClick={async () => { if (await saveCurrent() && studentIndex < classStudents.length - 1) setSelectedStudentId(classStudents[studentIndex + 1].id) }}>Save and next student</button></div>
    </> : <EmptyState title="No students in this class" message="Choose a class with active students to enter marks." />}
  </section>
}

function PromotionPage({ students, state, onSave, refresh, flash }) {
  const [fromClass, setFromClass] = useState('')
  const [held, setHeld] = useState([])
  const configuredClasses = state.settings.classOrder || Object.keys(state.settings.feeRates || DEFAULT_FEE_RATES)
  const classList = mergeClassOrder(configuredClasses, students.map((student) => student.className))
  const choices = students.filter((student) => !fromClass || student.className === fromClass)
  const promote = async () => {
    if (!fromClass || !window.confirm(`Promote ${choices.length - held.length} students from ${fromClass}? A backup should be saved before changes.`)) return
    const targetClass = classList[classList.indexOf(fromClass) + 1]
    if (!targetClass && classList.indexOf(fromClass) !== classList.length - 1) { flash('There is no next class in the configured class list.', 'error'); return }
    const backup = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(backup)
    link.download = `AMS-before-promotion-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    if (!targetClass) {
      for (const student of choices.filter((item) => !held.includes(item.id))) await onSave('students', { ...student, status: 'Passed Out', statusDate: new Date().toISOString().slice(0, 10) })
      await refresh()
      flash(`${choices.length - held.length} students marked as Passed Out.`)
      return
    }
    const targetRolls = state.students.filter((student) => student.className === targetClass).map((student) => Number(student.rollNo) || 0)
    let nextRollNo = Math.max(0, ...targetRolls) + 1
    for (const student of choices.filter((item) => !held.includes(item.id))) {
      await onSave('students', {
        ...student,
        className: targetClass,
        rollNo: String(nextRollNo++),
        classFee: state.settings.feeRates?.[targetClass] ?? DEFAULT_FEE_RATES[targetClass] ?? 0,
      })
    }
    await refresh()
    flash(`${choices.length - held.length} students promoted to ${targetClass}.`)
  }
  return <section className="panel grid-panel"><div className="grid-toolbar"><div className="filter-group"><label>Promote from</label><select value={fromClass} onChange={(event) => setFromClass(event.target.value)}><option value="">Choose a class</option>{classList.map((item) => <option key={item}>{item}</option>)}</select></div><span className="result-count">{choices.length} students</span><button className="danger-button" onClick={promote}>Promote class</button></div><p className="promotion-notice">Tick students to hold them back. Each promotion first saves a copy of the current records.</p><div className="table-wrap"><table className="data-table"><thead><tr><th>Hold student back</th><th>Student</th><th>Reg. No.</th><th>Class</th><th>Next class</th></tr></thead><tbody>{choices.map((student) => <tr key={student.id}><td><input type="checkbox" checked={held.includes(student.id)} onChange={() => setHeld(held.includes(student.id) ? held.filter((id) => id !== student.id) : [...held, student.id])} /></td><td>{student.name}</td><td>{student.regNo}</td><td>{student.className}</td><td>{classList[classList.indexOf(student.className) + 1] || 'Passed Out'}</td></tr>)}</tbody></table></div></section>
}

function ReportsPage({ students, bills, payments, month, setMonth, onPreview }) {
  const defaulters = students.filter((student) => (bills.get(String(student.id))?.remaining || 0) > 0)
  const collected = students.reduce((sum, student) => sum + Number(bills.get(String(student.id))?.received || 0), 0)
  const monthPayments = payments.filter((payment) => payment.month === month)
  const dailyCollections = [...monthPayments.reduce((grouped, payment) => {
    const date = String(payment.date || '').slice(0, 10) || 'Date not recorded'
    grouped.set(date, (grouped.get(date) || 0) + Number(payment.amount || 0))
    return grouped
  }, new Map())].sort(([left], [right]) => right.localeCompare(left))
  const classSummaries = [...students.reduce((grouped, student) => {
    const summary = grouped.get(student.className) || { count: 0, expected: 0, received: 0, remaining: 0 }
    const bill = bills.get(String(student.id)) || {}
    summary.count += 1
    summary.expected += Number(bill.totalPayable || 0)
    summary.received += Number(bill.received || 0)
    summary.remaining += Math.max(0, Number(bill.totalPayable || 0) - Number(bill.received || 0))
    grouped.set(student.className, summary)
    return grouped
  }, new Map())]
  return <div className="report-layout">
    <div className="report-cards">
      <article className="stat-card"><span className="stat-label">Students with a balance</span><strong>{defaulters.length}</strong><small>{month}</small></article>
      <article className="stat-card"><span className="stat-label">Outstanding total</span><strong>{formatMoney(defaulters.reduce((sum, student) => sum + bills.get(String(student.id)).remaining, 0))}</strong><small>Remaining to collect</small></article>
      <article className="stat-card"><span className="stat-label">Payments received</span><strong>{formatMoney(collected)}</strong><small>{month}</small></article>
    </div>
    <section className="panel grid-panel">
      <div className="panel-heading"><div><h3>Daily collection · {month}</h3><p>Recorded payments grouped by payment date.</p></div><label className="report-month">Report month<select aria-label="Report month" value={month} onChange={(event) => setMonth(event.target.value)}>{[...new Set([thisMonth, ...MONTH_OPTIONS])].map((item) => <option key={item}>{item}</option>)}</select></label></div>
      {dailyCollections.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Transactions</th><th>Collected</th></tr></thead><tbody>{dailyCollections.map(([date, amount]) => <tr key={date}><td>{date === 'Date not recorded' ? date : new Date(`${date}T00:00:00`).toLocaleDateString()}</td><td>{monthPayments.filter((payment) => String(payment.date || '').slice(0, 10) === date).length}</td><td>{formatMoney(amount)}</td></tr>)}</tbody></table></div> : <p className="muted">No payments have been recorded for {month}.</p>}
    </section>
    <section className="panel grid-panel">
      <div className="panel-heading"><div><h3>Monthly class summary · {month}</h3><p>Current active-student bills and payments, grouped by class.</p></div></div>
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Class</th><th>Students</th><th>Expected</th><th>Received</th><th>Remaining</th></tr></thead><tbody>{classSummaries.map(([className, summary]) => <tr key={className}><td>{className}</td><td>{summary.count}</td><td>{formatMoney(summary.expected)}</td><td>{formatMoney(summary.received)}</td><td>{formatMoney(summary.remaining)}</td></tr>)}</tbody></table></div>
    </section>
    <section className="panel grid-panel">
      <div className="panel-heading"><div><h3>Fee defaulters</h3><p>Students whose {month} bill still has a balance.</p></div><button className="print-button" onClick={() => onPreview({ type: 'defaulters', students: defaulters, title: 'Fee defaulters report', summary: `${defaulters.length} students with outstanding balances` })}><Printer size={16} />Print report</button></div>
      {defaulters.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Student</th><th>Father</th><th>Class</th><th>Reg. No.</th><th>Remaining</th></tr></thead><tbody>{defaulters.map((student) => <tr key={student.id}><td>{student.name}</td><td>{student.fatherName}</td><td>{student.className}</td><td>{student.regNo}</td><td className="amount-red">{formatMoney(bills.get(String(student.id)).remaining)}</td></tr>)}</tbody></table></div> : <EmptyState title="No fee defaulters" message={`Every active student is up to date for ${month}.`} />}
    </section>
  </div>
}

function HistoryPage({ history }) {
  const [userFilter, setUserFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const users = [...new Set(history.map((entry) => entry.user).filter(Boolean))].sort()
  const actions = [...new Set(history.map((entry) => entry.action).filter(Boolean))].sort()
  const filtered = [...history].reverse().filter((entry) => {
    const date = String(entry.time || '').slice(0, 10)
    return (!userFilter || entry.user === userFilter)
      && (!actionFilter || entry.action === actionFilter)
      && (!fromDate || date >= fromDate)
      && (!toDate || date <= toDate)
  })
  const formatValue = (value) => {
    if (value === null || value === undefined || value === '') return '—'
    if (typeof value === 'string') {
      try { return JSON.stringify(JSON.parse(value), null, 2) } catch { return value }
    }
    return JSON.stringify(value, null, 2)
  }
  return <section className="panel grid-panel"><div className="panel-heading"><div><h3>Activity history</h3><p>A record of changes made in the school office.</p></div><span className="status-chip status-no-fee"><Shield size={13} />Owner only</span></div>
    <div className="history-filters">
      <label>From<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
      <label>To<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
      <label>User<select value={userFilter} onChange={(event) => setUserFilter(event.target.value)}><option value="">All users</option>{users.map((user) => <option key={user}>{user}</option>)}</select></label>
      <label>Action<select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}><option value="">All actions</option>{actions.map((action) => <option key={action}>{action}</option>)}</select></label>
      <span className="result-count">{filtered.length} records</span>
    </div>
    {filtered.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date & time</th><th>Person</th><th>Action</th><th>Record</th><th>Old value</th><th>New value</th></tr></thead><tbody>{filtered.map((entry) => <tr key={entry.id}><td>{new Date(entry.time).toLocaleString()}</td><td>{entry.user || '—'}</td><td>{entry.action || '—'}</td><td>{entry.record || '—'}</td><td><details><summary>View</summary><pre>{formatValue(entry.oldValue)}</pre></details></td><td><details><summary>View</summary><pre>{formatValue(entry.newValue)}</pre></details></td></tr>)}</tbody></table></div> : <EmptyState title="No matching activity" message={history.length ? 'Try widening the dates or clearing the user/action filters.' : 'Changes and payments will appear here as the school register is used.'} />}
  </section>
}

function SubjectsConfigEditor({ subjectsByClass, onChange, flash, classNames = Object.keys(DEFAULT_FEE_RATES) }) {
  const [className, setClassName] = useState(classNames[0])
  const [copyFrom, setCopyFrom] = useState('')
  const subjects = subjectsByClass[className] || []
  const update = (index, changes) => onChange({
    ...subjectsByClass,
    [className]: subjects.map((subject, row) => row === index ? { ...subject, ...changes } : subject),
  })
  const add = () => onChange({
    ...subjectsByClass,
    [className]: [...subjects, { subject: '', maxWritten: 100, maxOral: 50, order: subjects.length + 1 }],
  })
  const remove = (index) => {
    const subject = subjects[index]
    if (!window.confirm(`Delete “${subject.subject || 'this subject'}” from ${className}? Marks already entered will remain saved, but will no longer be included in this class’s results.`)) return
    onChange({ ...subjectsByClass, [className]: subjects.filter((_, row) => row !== index) })
  }
  const move = (index, direction) => {
    const target = index + direction
    if (target < 0 || target >= subjects.length) return
    const reordered = [...subjects]
    ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
    onChange({ ...subjectsByClass, [className]: reordered.map((subject, row) => ({ ...subject, order: row + 1 })) })
  }
  const copy = () => {
    if (!copyFrom) {
      flash('Choose a class to copy subjects from.', 'error')
      return
    }
    onChange({
      ...subjectsByClass,
      [className]: (subjectsByClass[copyFrom] || []).map((subject, index) => ({ ...subject, order: index + 1 })),
    })
    flash(`Subjects copied from ${copyFrom} to ${className}.`)
  }
  return <section className="panel settings-panel">
    <div className="panel-heading"><div><h3>Subjects by class</h3><p>Set each class’s subjects, mark limits and display order.</p></div></div>
    <div className="subject-config-toolbar">
      <label>Class<select aria-label="Class subject settings" value={className} onChange={(event) => { setClassName(event.target.value); if (copyFrom === event.target.value) setCopyFrom('') }}>{classNames.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label>Copy subjects from<select aria-label="Copy subjects from another class" value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}><option value="">Choose a class</option>{classNames.filter((item) => item !== className).map((item) => <option key={item}>{item}</option>)}</select></label>
      <button type="button" className="secondary-button" onClick={copy}>Copy subjects</button>
      <button type="button" className="secondary-button" onClick={add}><Plus size={16} />Add subject</button>
    </div>
    {subjects.length ? <div className="table-wrap"><table className="data-table subjects-table">
      <thead><tr><th>Order</th><th>Subject name</th><th>Max Written</th><th>Max Oral</th><th>Actions</th></tr></thead>
      <tbody>{subjects.map((subject, index) => <tr key={`${className}-${index}`}>
        <td>{index + 1}</td>
        <td><input aria-label={`Subject ${index + 1} name`} value={subject.subject} onChange={(event) => update(index, { subject: event.target.value })} /></td>
        <td><NumberField aria-label={`${subject.subject || 'Subject'} maximum written marks`} value={subject.maxWritten} onChange={(event) => update(index, { maxWritten: Number(event.target.value || 0) })} /></td>
        <td><NumberField aria-label={`${subject.subject || 'Subject'} maximum oral marks`} value={subject.maxOral} onChange={(event) => update(index, { maxOral: Number(event.target.value || 0) })} /></td>
        <td><div className="subject-row-actions">
          <button type="button" className="secondary-button compact-button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
          <button type="button" className="secondary-button compact-button" disabled={index === subjects.length - 1} onClick={() => move(index, 1)}>Move down</button>
          <button type="button" className="danger-button compact-button" onClick={() => remove(index)}>Delete</button>
        </div></td>
      </tr>)}</tbody>
    </table></div> : <p className="muted">No subjects configured for {className}. Add a subject to enter marks.</p>}
  </section>
}

function SettingsPage({ state, refresh, flash, role, onDirtyChange, initialSection }) {
  const fromState = () => ({ ...structuredClone(DEFAULT_SETTINGS), ...state.settings })
  const [saved, setSaved] = useState(fromState)
  const [draft, setDraft] = useState(fromState)
  const [section, setSection] = useState(initialSection || (role === 'Owner' ? 'School info' : 'Fees'))
  const [effectiveFromMonth, setEffectiveFromMonth] = useState(new Date().toISOString().slice(0, 7))
  const [copyClass, setCopyClass] = useState('')
  const [sameTuition, setSameTuition] = useState('')
  const [sameFeeType, setSameFeeType] = useState('feeRates')
  const [restoreFile, setRestoreFile] = useState(null)
  const [passwordDraft, setPasswordDraft] = useState({})
  const isOwner = role === 'Owner'
  const classOrder = draft.classOrder || DEFAULT_SETTINGS.classOrder
  const availableSections = [
    ['School info', false], ['Classes', false], ['Fees', true], ['Paper fund months', true],
    ['Discounts and No Fee', true], ['Results', true], ['Numbering', false],
    ['Printing', true], ['Users and security', false], ['Backup', false],
  ].filter(([, admins]) => isOwner || admins).map(([name]) => name)
  const keysBySection = {
    'School info': ['schoolName', 'schoolAddress', 'schoolPhone', 'sessionLabel', 'sessionStartMonth', 'logo', 'schoolHeaderText'],
    Classes: ['classOrder'],
    Fees: ['feeRates', 'paperFundRates', 'examFeeRates'],
    'Paper fund months': ['paperFundMonths', 'examFeeMonths'],
    'Discounts and No Fee': ['siblingDiscountEnabled', 'siblingDiscountChild', 'siblingDiscountPercent', 'maxDiscountPercent', 'noFeeStatuses'],
    Results: ['subjectsByClass', 'grades', 'passPercentage', 'termNames', 'absentRule'],
    Numbering: ['regNoFormat', 'rollNoRule', 'familyIdFormat', 'receiptCounter'],
    Printing: ['slipsPerPage', 'resultCardsPerPage', 'dueDateDay', 'urduSlipNote', 'showUrduSlipNote', 'schoolHeaderText'],
    'Users and security': ['sessionTimeoutMinutes'],
    Backup: [],
  }
  const baselineEffectiveMonth = saved.feeRateHistory?.at(-1)?.effectiveFrom || new Date().toISOString().slice(0, 7)
  const changed = (keysBySection[section] || []).some((key) => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]))
    || (section === 'Fees' && effectiveFromMonth !== baselineEffectiveMonth)
  useEffect(() => onDirtyChange(changed), [changed, onDirtyChange])
  useEffect(() => {
    if (!changed) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [changed])
  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }))
  const moveClass = (index, direction) => {
    const next = [...classOrder]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    update('classOrder', next)
  }
  const save = async () => {
    try {
      const subjectsByClass = draft.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass
      for (const [className, subjects] of Object.entries(subjectsByClass)) {
        const names = subjects.map((subject) => subject.subject.trim().toLowerCase())
        if (names.some((name) => !name) || new Set(names).size !== names.length) {
          throw new Error(`${className} needs a name for every subject, with no duplicate names.`)
        }
        if (subjects.some((subject) => !Number.isFinite(Number(subject.maxWritten)) || Number(subject.maxWritten) < 0 || !Number.isFinite(Number(subject.maxOral)) || Number(subject.maxOral) < 0)) {
          throw new Error(`${className} subject maximums must be zero or greater.`)
        }
      }
      if (section === 'Backup') {
        if (restoreFile) {
          if (!window.confirm('Restoring replaces the current students, bills, marks, payments, settings and history. Continue?')) return
          let restored
          if (restoreFile.name.toLowerCase().endsWith('.json')) restored = JSON.parse(await restoreFile.text())
          else {
            const workbook = XLSX.read(await restoreFile.arrayBuffer(), { type: 'array' })
            const backupSheet = workbook.Sheets.AMS_BACKUP
            if (!backupSheet) throw new Error('This workbook has no embedded AMS backup data.')
            const chunks = XLSX.utils.sheet_to_json(backupSheet, { header: 1 }).slice(1).map((row) => row[0] || '')
            restored = JSON.parse(chunks.join(''))
          }
          if (!restored || !Array.isArray(restored.students) || !restored.settings) throw new Error('This is not a complete AMS backup.')
          await dataAdapter.restoreBackup(restored, role, role)
          await refresh()
          flash('Backup restored successfully.')
        } else {
          const backup = XLSXBook(state)
          const url = URL.createObjectURL(backup)
          const link = document.createElement('a')
          link.href = url
          link.download = `AMS-Backup-${new Date().toISOString().slice(0, 10)}.xlsx`
          link.click()
          URL.revokeObjectURL(url)
          flash('Your Excel backup has been downloaded.')
        }
        return
      }
      const keys = keysBySection[section].filter((key) => key !== 'effectiveFromMonth' && key !== 'feeRateHistory')
      const payload = Object.fromEntries(keys.map((key) => [key, draft[key]]))
      if (section === 'Fees') payload.effectiveFromMonth = effectiveFromMonth
      await dataAdapter.updateSettings(payload, role)
      await refresh()
      const next = { ...saved, ...payload, ...(section === 'Fees' ? { feeRateHistory: (await dataAdapter.getState()).settings.feeRateHistory } : {}) }
      setSaved(next)
      setDraft(next)
      flash('School settings saved successfully.')
    } catch (error) {
      flash(`Could not save settings: ${error.message}`, 'error')
    }
  }
  const toggleMonth = (key, month) => update(key, (draft[key] || []).includes(month)
    ? draft[key].filter((item) => item !== month)
    : [...(draft[key] || []), month])
  const reset = () => {
    if (!window.confirm(`Reset ${section} to defaults? Unsaved changes will be discarded.`)) return
    if (section === 'Backup') { setRestoreFile(null); return }
    const defaults = structuredClone(DEFAULT_SETTINGS)
    setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, defaults[key]])) }))
    if (section === 'Fees') setEffectiveFromMonth(new Date().toISOString().slice(0, 7))
  }
  const changeSection = (next) => {
    if (changed && !window.confirm('You have unsaved changes. Leave without saving?')) return
    if (changed) setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, saved[key]])) }))
    setSection(next)
  }
  const loadLogo = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { flash('Choose an image file.', 'error'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const image = new Image()
      image.onload = () => {
        const scale = Math.min(1, 512 / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const context = canvas.getContext('2d')
        if (!context) { flash('Could not prepare the selected logo.', 'error'); return }
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        const compressed = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.82)
        if (compressed.length > 45000) { flash('The logo is still too large after compression. Choose a smaller image.', 'error'); return }
        update('logo', compressed)
      }
      image.onerror = () => flash('The selected file could not be decoded as an image.', 'error')
      image.src = String(reader.result)
    }
    reader.onerror = () => flash('Could not read the selected logo.', 'error')
    reader.readAsDataURL(file)
  }
  const savePassword = async (targetRole) => {
    const value = passwordDraft[targetRole] || {}
    if (value.newPassword !== value.confirmPassword) { flash('The new passwords do not match.', 'error'); return }
    try {
      await dataAdapter.changePassword({ targetRole, currentPassword: value.currentPassword, newPassword: value.newPassword })
      setPasswordDraft((current) => ({ ...current, [targetRole]: {} }))
      flash(`${targetRole} password changed successfully.`)
    } catch (error) {
      flash(`Could not change password: ${error.message}`, 'error')
    }
  }
  return <div className="settings-layout">
    <nav className="settings-sections" aria-label="Settings sections">{availableSections.map((name) => <button key={name} className={section === name ? 'selected' : ''} onClick={() => changeSection(name)}>{name}</button>)}</nav>
    <div className="settings-content">
      {changed && <p className="unsaved-indicator" role="status">Unsaved changes</p>}
      {section === 'School info' && <section className="panel settings-panel"><h3>School information</h3><div className="form-grid">{[['schoolName', 'School name'], ['schoolAddress', 'Address'], ['schoolPhone', 'Phone'], ['sessionLabel', 'Session label'], ['schoolHeaderText', 'School header text']].map(([key, label]) => <label key={key}>{label}<input value={draft[key] || ''} onChange={(event) => update(key, event.target.value)} /></label>)}<label>Session starts in<select value={draft.sessionStartMonth} onChange={(event) => update('sessionStartMonth', event.target.value)}>{MONTH_NAMES.map((name) => <option key={name}>{name}</option>)}</select></label><label>School logo<input type="file" accept="image/*" onChange={(event) => loadLogo(event.target.files?.[0])} /></label>{draft.logo && <img className="settings-logo-preview" src={draft.logo} alt="School logo preview" />}</div></section>}
      {section === 'Classes' && <section className="panel settings-panel"><h3>Class order</h3><p>Promotion follows this order. The last class promotes to Passed Out.</p>{classOrder.map((name, index) => <div className="class-order-row" key={`${name}-${index}`}><span>{index + 1}. {name}</span><button disabled={!index} onClick={() => moveClass(index, -1)}>Move up</button><button disabled={index === classOrder.length - 1} onClick={() => moveClass(index, 1)}>Move down</button></div>)}<button className="secondary-button" onClick={() => update('classOrder', [...classOrder, 'New class'])}>Add class</button></section>}
      {section === 'Fees' && <section className="panel settings-panel"><h3>Fees per class</h3><p>Rate changes apply to bills generated from the effective month onward. Existing bills are never changed.</p><label>Effective from month<input type="month" value={effectiveFromMonth} onChange={(event) => setEffectiveFromMonth(event.target.value)} /></label><label>Set same value for all classes<select value={sameFeeType} onChange={(event) => setSameFeeType(event.target.value)}><option value="feeRates">Monthly tuition</option><option value="paperFundRates">Paper fund</option><option value="examFeeRates">Exam fee</option></select><NumberField value={sameTuition} onChange={(event) => setSameTuition(event.target.value)} /></label><button className="secondary-button" onClick={() => { if (/^\d+$/.test(sameTuition)) { update(sameFeeType, Object.fromEntries(classOrder.map((name) => [name, Number(sameTuition)]))); setSameTuition('') } }}>Apply to all classes</button><div className="table-wrap"><table className="data-table"><thead><tr><th>Class</th><th>Monthly tuition</th><th>Paper fund</th><th>Exam fee</th><th>Copy from</th></tr></thead><tbody>{classOrder.map((name) => <tr key={name}><td>{name}</td>{[['feeRates', 1200], ['paperFundRates', 500], ['examFeeRates', 0]].map(([key, fallback]) => <td key={key}><NumberField aria-label={`${name} ${key}`} value={draft[key]?.[name] ?? fallback} onChange={(event) => update(key, { ...draft[key], [name]: Number(event.target.value || 0) })} /></td>)}<td><select value={copyClass} onChange={(event) => setCopyClass(event.target.value)}><option value="">Choose class</option>{classOrder.filter((item) => item !== name).map((item) => <option key={item}>{item}</option>)}</select><button onClick={() => { if (copyClass) for (const key of ['feeRates', 'paperFundRates', 'examFeeRates']) update(key, { ...draft[key], [name]: draft[key]?.[copyClass] ?? 0 }) }}>Copy</button></td></tr>)}</tbody></table></div></section>}
      {section === 'Paper fund months' && <section className="panel settings-panel"><h3>Paper fund and exam fee months</h3>{[['paperFundMonths', 'Paper Fund'], ['examFeeMonths', 'Exam Fee']].map(([key, title]) => <div key={key}><h4>{title} months</h4><p>Usually 3 months</p><div className="month-checks">{MONTH_NAMES.map((name) => <label key={name}><input type="checkbox" checked={(draft[key] || []).includes(name)} onChange={() => toggleMonth(key, name)} />{name}</label>)}</div></div>)}</section>}
      {section === 'Discounts and No Fee' && <section className="panel settings-panel"><h3>Discounts and No Fee</h3><label><input type="checkbox" checked={draft.siblingDiscountEnabled} onChange={(event) => update('siblingDiscountEnabled', event.target.checked)} />Sibling discount enabled</label><label>Child receiving sibling discount (admission order)<NumberField value={draft.siblingDiscountChild} onChange={(event) => update('siblingDiscountChild', Number(event.target.value || 1))} /></label><label>Discount % (tuition only)<NumberField value={draft.siblingDiscountPercent} onChange={(event) => update('siblingDiscountPercent', Number(event.target.value || 0))} /></label><label>Maximum allowed discount %<NumberField value={draft.maxDiscountPercent} onChange={(event) => update('maxDiscountPercent', Number(event.target.value || 0))} /></label><h4>No Fee statuses</h4>{['Orphan', 'Staff Child'].map((name) => <label key={name}><input type="checkbox" checked={draft.noFeeStatuses.includes(name)} onChange={(event) => update('noFeeStatuses', event.target.checked ? [...draft.noFeeStatuses, name] : draft.noFeeStatuses.filter((item) => item !== name))} />{name}</label>)}<p>No late fee or fine is charged.</p></section>}
      {section === 'Results' && <>
        <SubjectsConfigEditor classNames={classOrder} subjectsByClass={draft.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass} onChange={(value) => update('subjectsByClass', value)} flash={flash} />
        <section className="panel settings-panel">
          <h3>Grade bands and result rules</h3>
          {draft.grades.map((grade, index) => <div className="grade-row" key={index}>
            <input aria-label="Grade name" value={grade.grade} onChange={(event) => update('grades', draft.grades.map((item, row) => row === index ? { ...item, grade: event.target.value } : item))} />
            <label>From %<NumberField allowDecimal value={grade.minimum} onChange={(event) => update('grades', draft.grades.map((item, row) => row === index ? { ...item, minimum: Number(event.target.value || 0) } : item))} /></label>
          </div>)}
          <label>Pass percentage<NumberField allowDecimal value={draft.passPercentage} onChange={(event) => update('passPercentage', Number(event.target.value || 0))} /></label>
          <label>Term names<input value={draft.termNames.join(', ')} onChange={(event) => update('termNames', event.target.value.split(',').map((name) => name.trim()))} /></label>
          <label>Absent subject counts as<select value={draft.absentRule} onChange={(event) => update('absentRule', event.target.value)}><option value="zero">0 marks</option><option value="excluded">Excluded from total</option></select></label>
        </section>
      </>}
      {section === 'Numbering' && <section className="panel settings-panel"><h3>Numbering rules</h3><label>Reg. No. format<select value={draft.regNoFormat} onChange={(event) => update('regNoFormat', event.target.value)}><option value="year2-serial3">Last 2 admission year digits + 3-digit serial</option></select></label><label>Roll No. rule<select value={draft.rollNoRule} onChange={(event) => update('rollNoRule', event.target.value)}><option value="next-in-class">Next number within class</option></select></label><label>Family ID format<input value={draft.familyIdFormat} onChange={(event) => update('familyIdFormat', event.target.value)} /></label><label>Receipt No. starting number<NumberField value={draft.receiptCounter} onChange={(event) => update('receiptCounter', Number(event.target.value || 1))} /></label></section>}
      {section === 'Printing' && <section className="panel settings-panel"><h3>Printing</h3><label>Fee slips per A4<select value={draft.slipsPerPage} onChange={(event) => update('slipsPerPage', Number(event.target.value))}><option value="2">2</option><option value="4">4</option><option value="6">6</option></select></label><label>Result cards per A4<select value={draft.resultCardsPerPage} onChange={(event) => update('resultCardsPerPage', Number(event.target.value))}><option value="1">1</option><option value="2">2</option></select></label><label>Due date day<NumberField value={draft.dueDateDay} onChange={(event) => update('dueDateDay', Number(event.target.value || 1))} /></label><label><input type="checkbox" checked={draft.showUrduSlipNote} onChange={(event) => update('showUrduSlipNote', event.target.checked)} />Show Urdu note</label><textarea value={draft.urduSlipNote} onChange={(event) => update('urduSlipNote', event.target.value)} rows="3" /></section>}
      {section === 'Users and security' && <section className="panel settings-panel"><h3>Users and security</h3><label>Session timeout (minutes)<NumberField value={draft.sessionTimeoutMinutes} onChange={(event) => update('sessionTimeoutMinutes', Number(event.target.value || 1))} /></label>{(isOwner ? ['Owner', 'Admin'] : ['Admin']).map((targetRole) => <div className="password-change" key={targetRole}><h4>{targetRole} password</h4>{(targetRole === role ? [['currentPassword', 'Current password']] : []).concat([['newPassword', 'New password'], ['confirmPassword', 'Confirm new password']]).map(([key, label]) => <label key={key}>{label}<input type="password" autoComplete="new-password" value={passwordDraft[targetRole]?.[key] || ''} onChange={(event) => setPasswordDraft((current) => ({ ...current, [targetRole]: { ...current[targetRole], [key]: event.target.value } }))} /></label>)}<button className="secondary-button" onClick={() => savePassword(targetRole)}>Change {targetRole} password</button></div>)}</section>}
      {section === 'Backup' && <section className="panel settings-panel"><h3>Backup and restore</h3><p>Download a workbook with students, bills, payments, marks, settings and history. Only the Owner can restore a backup.</p>{isOwner && <label>Restore from AMS Excel or JSON backup<input type="file" accept=".xlsx,.json,application/json" onChange={(event) => setRestoreFile(event.target.files?.[0] || null)} /></label>}</section>}
      <div className="settings-actions"><button className="secondary-button" onClick={reset}>Reset to defaults</button><button className="primary-button" onClick={save}>{section === 'Backup' ? (restoreFile ? 'Restore backup' : 'Excel backup now') : 'Save settings'}</button></div>
    </div>
  </div>
}

function ImportPage({ imported, errors, onFile, onImport, onFixFamilies }) {
  return <section className="panel import-panel"><div className="import-illustration"><div><Upload size={28} /></div></div><h2>Bring your Excel register along</h2><p>Choose the school workbook. We’ll check it first so you can fix any mistakes before the import.</p><label className="upload-zone"><Upload size={20} /><span><strong>Choose an Excel workbook</strong><small>.xlsx or .xls format · Your original file stays unchanged</small></span><input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => onFile(event.target.files?.[0])} /></label>{imported && <div className="import-preview"><div className="preview-toolbar"><strong>Preview: {imported.students.length} students found</strong><span className={errors.length ? 'error-indicator' : 'success-indicator'}>{errors.length ? `${errors.length} item${errors.length === 1 ? '' : 's'} need attention` : 'Ready to import'}</span></div>{errors.length > 0 && <div className="import-errors">{errors.map((error, index) => <p key={index}><strong>Row {error.row}:</strong> {error.message}</p>)}</div>}{errors.some((error) => error.message === 'Family ID is missing.') && <button className="secondary-button" onClick={onFixFamilies}>Assign missing family IDs from father names</button>}<div className="table-wrap"><table className="data-table"><thead><tr><th>Name</th><th>Father name</th><th>Family ID</th><th>Class</th><th>Reg. No.</th><th>Status</th></tr></thead><tbody>{imported.students.slice(0, 10).map((student) => <tr key={student.id}><td>{student.name}</td><td>{student.fatherName}</td><td>{student.familyId || <span className="amount-red">Missing</span>}</td><td>{student.className}</td><td>{student.regNo}</td><td>{student.status}</td></tr>)}</tbody></table></div><button className="primary-button import-submit" disabled={errors.length > 0 || !imported.students.length} onClick={onImport}><CheckCircle2 size={17} />Import {imported.students.length} students</button></div>}<a className="sample-link" href="/AMS_Dummy_Data.xlsx" download>Try the sample workbook first <ChevronRight size={14} /></a></section>
}

function PrintPreview({ preview, students: allStudents, state, month, onClose }) {
  const students = preview.students || []
  const printMonth = preview.month || month
  const slips = students.map((student) => ({
    student,
    bill: state.bills.find((item) => String(item.studentId) === String(student.id) && item.month === printMonth)
      || calculateStudentBill(student, { month: printMonth, feeRates: state.settings.feeRates, settings: { ...DEFAULT_SETTINGS, ...state.settings } }),
  })).filter(({ bill }) => Number(bill.totalPayable) > 0)
  const recordCount = preview.type === 'vouchers' ? slips.length : students.length
  return <div className="modal-overlay print-modal" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="print-preview-modal"><div className="print-modal-heading"><div><span className="eyebrow">PRINT STATION</span><h2>{preview.title}</h2><p>{preview.summary}</p></div><div><button className="print-button" onClick={() => window.print()}><Printer size={17} />Print now</button><button className="icon-button" onClick={onClose}><X size={20} /></button></div></div><div className={`print-preview-content ${preview.type === 'vouchers' ? 'voucher-sheet' : ''}`} data-slips={preview.type === 'vouchers' ? state.settings.slipsPerPage || 4 : undefined}>{preview.type === 'vouchers' ? slips.map(({ student, bill }) => <FeeSlip key={student.id} student={student} bill={bill} settings={state.settings} month={printMonth} />) : preview.type === 'results' ? students.map((student) => <ResultCard key={student.id} student={student} result={preview.results?.find((item) => item.id === student.id)} term={preview.term || preview.title} session={preview.session} settings={state.settings} />) : preview.type === 'gazette' ? <ResultGazette results={preview.results || []} term={preview.term || preview.title} session={preview.session} settings={state.settings} /> : <div className="print-report"><img src={state.settings.logo || '/ams_logo.png'} alt="" /><h1>{state.settings.schoolHeaderText || state.settings.schoolName || 'AMS Model School'}</h1><h2>{preview.title}</h2><p>{preview.summary}</p><table className="data-table"><thead><tr><th>Student</th><th>Class</th><th>Reg. No.</th><th>Amount due</th></tr></thead><tbody>{students.map((student) => <tr key={student.id}><td>{student.name}</td><td>{student.className}</td><td>{student.regNo}</td><td>{formatMoney(state.bills.find((item) => String(item.studentId) === String(student.id))?.remaining || 0)}</td></tr>)}</tbody></table></div>}</div><div className="print-footer"><span>Page preview · {recordCount} record{recordCount === 1 ? '' : 's'}</span><button className="secondary-button" onClick={onClose}>Done</button></div></section></div>
}

function FeeSlip({ student, bill, settings, month }) {
  const printDate = new Date().toLocaleDateString('en-GB')
  return <article className="fee-slip"><div className="slip-header"><img src={settings.logo || '/ams_logo.png'} alt="" /><div><strong>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</strong><b>Fee Slip</b></div></div><div className="slip-meta"><span>Receipt No. {bill.receiptNo || 'Pending'}</span><span>Due: {settings.dueDateDay || 10} {month}</span><span>Print Date: {printDate}</span></div><h2>{student.name}</h2><div className="slip-details"><span>Father: <strong>{student.fatherName}</strong></span><span>Class: <strong>{student.className}</strong></span><span>Reg. No: <strong>{student.regNo}</strong></span></div><table><tbody><tr><td>1. Arrears</td><td>{formatMoney(bill.arrears)}</td></tr><tr><td>2. Monthly Fee</td><td>{formatMoney(bill.tuition - bill.siblingDiscount)}</td></tr><tr><td>3. Exam Fee</td><td>{formatMoney(bill.examFee)}</td></tr><tr><td>4. Paper Fund</td><td>{formatMoney(bill.paperFund)}</td></tr><tr className="slip-total"><td>Total amount</td><td>{formatMoney(bill.totalPayable)}</td></tr><tr><td>Received amount</td><td>{formatMoney(bill.received || 0)}</td></tr><tr><td>Remaining amount</td><td>{formatMoney(bill.remaining ?? bill.totalPayable)}</td></tr></tbody></table><div className="slip-signatures"><span>Signature: ______________</span><span>Received on: ___________</span></div>{settings.showUrduSlipNote !== false && <p className="urdu-note">{settings.urduSlipNote || DEFAULT_SETTINGS.urduSlipNote}</p>}</article>
}

function ResultCard({ student, result, term, session, settings = DEFAULT_SETTINGS }) {
  const avatar = student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'
  const status = result ? (result.grade === 'F' ? 'Fail' : 'Pass') : 'Pending'
  return <article className="result-card-print"><div className="print-school-header"><img src={settings.logo || '/ams_logo.png'} alt="" /><div><h1>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</h1><p>Student Result Card · {term} · Session {session || '—'}</p></div></div><div className="result-student"><img src={student.photoLink || avatar} alt="" /><div><h2>{student.name}</h2><p>Father: {student.fatherName} · Class: {student.className} · Reg. No: {student.regNo} · Roll No: {student.rollNo || '—'}</p></div></div><table><thead><tr><th>Subject</th><th>Written</th><th>Oral</th><th>Subject Total</th></tr></thead><tbody>{(result?.marks || []).map((mark) => {
    const absent = Boolean(mark.absent || mark.wholeTermAbsent)
    const maxWritten = Number(mark.maxWritten || 0)
    const maxOral = Number(mark.maxOral || 0)
    const obtained = Number(mark.written || 0) + Number(mark.oral || 0)
    return <tr key={mark.subject}><td>{mark.subject || 'Subject'}</td><td>{absent ? 'ABS' : `${mark.written || 0} / ${maxWritten}`}</td><td>{absent ? 'ABS' : `${mark.oral || 0} / ${maxOral}`}</td><td>{absent ? 'ABS' : `${obtained} / ${maxWritten + maxOral}`}</td></tr>
  })}</tbody><tfoot><tr><th>Grand Total</th><th>{result?.total || 0} / {result?.maximum || 0}</th><th>Percentage</th><th>{result?.percentage?.toFixed(2) || '0.00'}% · Grade {result?.grade || '—'}</th></tr><tr><th>Position</th><th colSpan="3">{result?.position ? `#${result.position}` : '—'}</th></tr></tfoot></table><div className="result-summary"><span>Result status: <strong>{status}</strong></span><span>Class average: <strong>{result ? `${result.classAverage.toFixed(1)}%` : '—'}</strong></span></div><p>Teacher remarks: ____________________________________</p><p className="signature-row">Class Teacher: _______________ Principal: _______________</p></article>
}

function ResultGazette({ results, term, session, settings }) {
  const subjects = [...new Set(results.flatMap((result) => (result.marks || []).map((mark) => mark.subject)))]
  return <article className="result-gazette-print">
    <header><img src={settings.logo || '/ams_logo.png'} alt="" /><div><h1>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</h1><h2>{term} Result Gazette · {session}</h2></div></header>
    <div className="table-wrap"><table><thead><tr><th rowSpan="2">Reg. No.</th><th rowSpan="2">Student</th>{subjects.map((subject) => <th key={subject} colSpan="3">{subject}</th>)}<th rowSpan="2">Grand Total</th><th rowSpan="2">%</th><th rowSpan="2">Grade</th><th rowSpan="2">Position</th></tr><tr>{subjects.flatMap((subject) => [<th key={`${subject}-written`}>Written</th>, <th key={`${subject}-oral`}>Oral</th>, <th key={`${subject}-total`}>Total</th>])}</tr></thead>
      <tbody>{results.map((result) => <tr key={result.id}><td>{result.student.regNo}</td><td>{result.student.name}</td>{subjects.flatMap((name) => {
        const mark = result.marks.find((item) => item.subject === name)
        const absent = Boolean(mark?.absent)
        const totalMaximum = Number(mark?.maxWritten || 0) + Number(mark?.maxOral || 0)
        return [
          <td key={`${result.id}-${name}-written`}>{absent ? 'ABS' : `${mark?.written || 0} / ${mark?.maxWritten || 0}`}</td>,
          <td key={`${result.id}-${name}-oral`}>{absent ? 'ABS' : `${mark?.oral || 0} / ${mark?.maxOral || 0}`}</td>,
          <td key={`${result.id}-${name}-total`}>{absent ? 'ABS' : `${Number(mark?.written || 0) + Number(mark?.oral || 0)} / ${totalMaximum}`}</td>,
        ]
      })}<td>{result.total} / {result.maximum}</td><td>{result.percentage.toFixed(2)}%</td><td>{result.grade || '—'}</td><td>{result.position ? `#${result.position}` : '—'}</td></tr>)}</tbody>
    </table></div>
  </article>
}

function EmptyState({ title, message, action, onClick }) {
  return <div className="empty-state"><div><ClipboardList size={27} /></div><h3>{title}</h3><p>{message}</p>{action && <button className="primary-button" onClick={onClick}><Plus size={16} />{action}</button>}</div>
}

export default App
