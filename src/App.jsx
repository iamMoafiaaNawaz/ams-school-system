import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  Activity, AlertCircle, AlertTriangle, ArrowDown, ArrowDownToLine, ArrowUp, BarChart3, BookOpen,
  Building, Calendar, Check, CheckCircle2, ChevronDown, ChevronRight, CircleDollarSign,
  ClipboardList, Copy, Download, Eye, EyeOff, FileSpreadsheet, GraduationCap, Hash, Home,
  Key, Lock, LogOut, Menu, Percent, Plus, Printer, RefreshCw, RotateCcw, Save, Search,
  Settings, Shield, Trash2, Upload, Users, WalletCards, X,
} from 'lucide-react'
import { assignMissingFamilyIds, dataAdapter, parseWorkbook } from './data/adapter.js'
import { calculateClassResults, calculateFamilyBills, calculateStudentBill, DEFAULT_FEE_RATES, DEFAULT_SETTINGS, mergeClassOrder, nextRegistrationNumber } from './lib/fees.js'
import NumberField from './NumberField.jsx'
import { guardSelectWheel } from './lib/inputBehavior.js'
import { getActiveSession, setActiveSession, getLocalAuth, initializeFirstRunPasswords, getLockoutState } from './lib/auth.js'
import ToastViewport from './ToastViewport.jsx'
import {
  Button, Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter,
  PageHeader, Input, Select, Switch, Checkbox, StatusChip, Badge, StatCard, Tabs,
  DataTable, TableHead, TableBody, TableRow, TableHeaderCell, TableCell,
  Modal, Drawer, EmptyState, Skeleton, InlineMessage,
} from './components/ui/index.js'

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
          {page === 'Dashboard' && <Dashboard students={activeStudents} bills={currentBills} expected={expected} received={receivedTotal} waived={waived} settings={state.settings} onNavigate={setPage} onAdd={() => setShowAdmission(true)} onSearch={() => document.querySelector('.top-search input')?.focus()} onProfile={openProfile} />}
          {page === 'Students' && <StudentsPage students={visibleStudentRecords} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} onProfile={openProfile} onNavigate={setPage} onAdd={() => setShowAdmission(true)} />}
          {page === 'Student Profile' && selectedStudent && <ProfilePage student={selectedStudent} state={state} month={month} onPreview={setPreview} onBack={() => setPage('Students')} onSelectStudent={setSelectedStudent} onEditStudent={() => setEditingStudent(selectedStudent)} />}
          {page === 'Fee Register' && <FeeRegister students={visibleStudents} allStudents={activeStudents} state={state} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onSave={save} onSetReceived={setReceived} refresh={refresh} flash={flash} onProfile={openProfile} expanded={expandedFamilies} setExpanded={setExpandedFamilies} />}
          {page === 'Bills & Print' && <BillsPage students={visibleStudents} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onMakeBills={makeBills} onPreview={setPreview} />}
          {page === 'Results' && <ResultsPage students={visibleStudents} state={state} onSaveMarks={saveMarks} onPreview={setPreview} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} flash={flash} onDirtyChange={setResultsDirty} onProfile={openProfile} />}
          {page === 'Promotion' && <PromotionPage students={activeStudents} state={state} onSave={save} refresh={refresh} flash={flash} role={role} />}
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

function Dashboard({ students, bills, expected, received, waived, settings, onNavigate, onAdd, onSearch, onProfile }) {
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
    <div className="dashboard-bottom"><section className="panel latest-panel"><div className="panel-heading"><div><h3>Recently enrolled</h3><p>The latest students added to your register.</p></div><button onClick={() => onNavigate('Students')}>View all <ChevronRight size={15} /></button></div><div className="recent-list">{students.slice(-5).reverse().map((student) => <div className="recent-row cursor-pointer" key={student.id} onClick={() => onProfile && onProfile(student)} title="Click to view student profile"><img src={student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{student.name}</strong><small>{student.fatherName || 'Family'} · Reg. {student.regNo}</small></span><span className="class-tag">{student.className || '—'}</span></div>)}</div></section><section className="panel welcome-side"><div className="side-top"><div className="side-icon"><GraduationCap size={21} /></div><span>THE AMS PROMISE</span></div><h3>Good records.<br />Brighter futures.</h3><p>Keep admissions, fees and results together in one easy-to-use school register.</p><button onClick={() => onNavigate('Students')}>Explore your students <ChevronRight size={16} /></button><span className="side-number">AMS</span></section></div>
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

function ProfilePage({
  student,
  state,
  month,
  onPreview,
  onBack,
  onSelectStudent,
  onEditStudent,
}) {
  const [activeTab, setActiveTab] = useState('Overview')
  const avatar = student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'
  const family = state.students.filter((item) => item.familyId === student.familyId && item.id !== student.id)
  const bills = state.bills.filter((bill) => String(bill.studentId) === String(student.id))
  const payments = (state.payments || []).filter((p) => String(p.studentId) === String(student.id))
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
          absent: Boolean(mark?.absent || mark?.wholeTermAbsent),
        }
      }),
    })), state.settings.grades || DEFAULT_SETTINGS.grades, state.settings.absentRule)
      .filter((result) => String(result.id) === String(student.id))
      .map((result) => ({ ...result, session: period.session, term: period.term }))
  })

  const latestBill = [...bills].sort((a, b) => new Date(`${a.month} 1`) - new Date(`${b.month} 1`)).at(-1)
  const latestResult = [...results].sort((a, b) => String(a.session).localeCompare(String(b.session)) || String(a.term).localeCompare(String(b.term))).at(-1)
  const currentMonthBill = bills.find((b) => b.month === month) || latestBill

  // Sibling discount calculation
  const allFamilyStudents = state.students.filter((item) => item.familyId === student.familyId)
    .sort((a, b) => String(a.regNo).localeCompare(String(b.regNo), undefined, { numeric: true }))
  const studentSiblingIndex = allFamilyStudents.findIndex((s) => s.id === student.id)
  const siblingDiscountIndex = Number(state.settings.siblingDiscountChild ?? 3) - 1
  const isThirdSibling = studentSiblingIndex === siblingDiscountIndex
  const siblingDiscountEnabled = state.settings.siblingDiscountEnabled !== false
  const classTuition = state.settings.feeRates?.[student.className] ?? DEFAULT_FEE_RATES[student.className] ?? student.classFee ?? 0
  const paperFund = state.settings.paperFundRates?.[student.className] ?? state.settings.paperFundRate ?? 500
  const examFee = state.settings.examFeeRates?.[student.className] ?? state.settings.examFeeRate ?? 0

  // Combined family dues
  const familyBills = allFamilyStudents.map((s) => bills.find((b) => String(b.studentId) === String(s.id) && b.month === month))
  const familyTotalPayable = familyBills.reduce((sum, b) => sum + Number(b?.totalPayable || 0), 0)
  const familyTotalRemaining = familyBills.reduce((sum, b) => sum + Number(b?.remaining || 0), 0)

  // Student audit history
  const studentHistory = (state.history || []).filter((h) => {
    const rec = String(h.record || '')
    const details = String(h.details || '')
    const oldStr = JSON.stringify(h.oldValue || '')
    const newStr = JSON.stringify(h.newValue || '')
    const id = String(student.id)
    const regNo = String(student.regNo)
    return rec.includes(id) || rec.includes(regNo) || details.includes(regNo) || oldStr.includes(regNo) || newStr.includes(regNo)
  })

  const openVoucher = (billMonth, title) => onPreview({
    type: 'vouchers',
    students: [student],
    month: billMonth,
    title,
    summary: `${student.name} · ${billMonth}`,
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Profile"
        subtitle="Comprehensive academic, family, and financial records for AMS Model School students."
        breadcrumbs={[
          { label: 'Students', onClick: onBack },
          { label: student.name },
        ]}
      />

      {/* Profile Header Hero Card */}
      <Card className="p-6 md:p-8 bg-gradient-to-r from-blue-900 to-indigo-950 text-white rounded-2xl border-0 shadow-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <img
              src={student.photoLink || avatar}
              alt={student.name}
              className="w-24 h-24 rounded-2xl bg-white/10 p-1.5 border border-white/20 object-contain shadow-inner"
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl md:text-3xl font-black tracking-tight">{student.name}</h2>
                <Badge variant={student.status === 'Active' ? 'green' : 'warning'} className="font-bold">
                  {student.status || 'Active'}
                </Badge>
              </div>

              <p className="text-sm text-blue-200">
                Father: <strong className="text-white">{student.fatherName || 'Not recorded'}</strong> ·{' '}
                Admission Date: <strong className="text-white">{student.admissionDate ? toDisplayDate(student.admissionDate) : '—'}</strong>
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-lg text-xs font-bold text-white">
                  <GraduationCap size={15} className="text-amber-300" /> Class {student.className}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-lg text-xs font-bold text-white">
                  Roll #{student.rollNo || '—'}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-lg text-xs font-bold font-mono text-white">
                  Reg. #{student.regNo}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-lg text-xs font-bold font-mono text-white">
                  <Users size={14} className="text-blue-300" /> Family {student.familyId || '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-center">
            {onEditStudent && (
              <Button
                variant="secondary"
                icon={Settings}
                onClick={onEditStudent}
              >
                Edit Student
              </Button>
            )}
            <Button
              variant="print"
              icon={Printer}
              onClick={() => openVoucher(month, 'Student fee voucher')}
            >
              Print Voucher
            </Button>
            {latestResult && (
              <Button
                variant="secondary"
                icon={BookOpen}
                onClick={() => onPreview({
                  type: 'results',
                  students: [student],
                  results: [latestResult],
                  term: latestResult.term,
                  session: latestResult.session,
                  title: 'Student result card',
                  summary: `${student.name} · ${latestResult.term} · ${latestResult.session}`,
                })}
              >
                Result Card
              </Button>
            )}
            {latestBill && (
              <Button
                variant="secondary"
                icon={WalletCards}
                onClick={() => openVoucher(latestBill.month, 'Student fee receipt')}
              >
                Print Receipt
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Tabs navigation */}
      <Tabs
        tabs={[
          { id: 'Overview', label: 'Overview' },
          { id: 'Fee Structure', label: 'Fee Structure' },
          { id: 'Fee History', label: 'Fee History & Payments' },
          { id: 'Results', label: 'Examination Results' },
          { id: 'Family', label: `Family (${family.length} siblings)` },
          { id: 'History', label: 'Audit History' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {/* TAB 1: Overview */}
      {activeTab === 'Overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="This Month Payable"
              value={formatMoney(currentMonthBill?.totalPayable || 0)}
              caption={month}
              icon={CircleDollarSign}
              color="blue"
            />
            <StatCard
              title="Recorded Payments"
              value={formatMoney(currentMonthBill?.received || 0)}
              caption={currentMonthBill?.paymentStatus || 'Pending'}
              icon={CheckCircle2}
              color="emerald"
            />
            <StatCard
              title="Latest Exam Result"
              value={latestResult ? `${latestResult.percentage.toFixed(1)}%` : '—'}
              caption={latestResult ? `Grade ${latestResult.grade} · #${latestResult.position} in class` : 'No results recorded'}
              icon={GraduationCap}
              color="amber"
            />
            <StatCard
              title="Family Dues Remaining"
              value={formatMoney(familyTotalRemaining)}
              caption={`${allFamilyStudents.length} students in family`}
              icon={Users}
              color="slate"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Fee Concession & Category</CardTitle>
                <CardDescription>Concession breakdown applicable to this student account.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex justify-between py-2 border-b border-slate-100 text-sm">
                  <span className="text-slate-600 font-medium">Exemption Category</span>
                  <span className="font-bold text-slate-900">{student.exemptionStatus || 'Standard Paying'}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100 text-sm">
                  <span className="text-slate-600 font-medium">Individual Concession</span>
                  <span className="font-bold text-slate-900">{student.discountPercent ? `${student.discountPercent}%` : '0%'}</span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-100 text-sm">
                  <span className="text-slate-600 font-medium">Sibling Concession</span>
                  <span className="font-bold text-slate-900">
                    {isThirdSibling && siblingDiscountEnabled ? `${state.settings.siblingDiscountPercent ?? 50}% (3rd Sibling)` : 'Not applicable'}
                  </span>
                </div>
                <div className="flex justify-between py-2 text-sm">
                  <span className="text-slate-600 font-medium">Monthly Tuition Fee</span>
                  <span className="font-black text-blue-700">{formatMoney(classTuition)}</span>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Family Members at AMS</CardTitle>
                <CardDescription>Siblings enrolled in AMS Model School under Family ID {student.familyId || '—'}.</CardDescription>
              </CardHeader>
              <CardContent>
                {family.length ? (
                  <div className="space-y-2">
                    {family.map((sib) => (
                      <div
                        key={sib.id}
                        className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200/80 hover:bg-slate-100 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={sib.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'}
                            alt=""
                            className="w-10 h-10 rounded-xl bg-white p-1 border border-slate-200 object-contain"
                          />
                          <div>
                            <div className="font-bold text-slate-900 text-sm">{sib.name}</div>
                            <div className="text-xs text-slate-400">Class {sib.className} · Reg. #{sib.regNo}</div>
                          </div>
                        </div>
                        {onSelectStudent && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onSelectStudent(sib)}
                          >
                            View
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 italic py-4">No other siblings registered under this family.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: Fee Structure */}
      {activeTab === 'Fee Structure' && (
        <Card>
          <CardHeader>
            <CardTitle>Fee Structure & Billing Rates</CardTitle>
            <CardDescription>Applicable rate card, ancillary funds, and monthly calculation breakdown.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <DataTable>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Fee Component</TableHeaderCell>
                  <TableHeaderCell>Rate / Schedule</TableHeaderCell>
                  <TableHeaderCell>Student Concession</TableHeaderCell>
                  <TableHeaderCell className="text-right">Net Amount</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell className="font-bold text-slate-800">Class Monthly Tuition</TableCell>
                  <TableCell>Standard rate for Class {student.className}</TableCell>
                  <TableCell>
                    {isThirdSibling && siblingDiscountEnabled
                      ? `Sibling Concession (${state.settings.siblingDiscountPercent ?? 50}%)`
                      : student.discountPercent
                      ? `Concession (${student.discountPercent}%)`
                      : 'None'}
                  </TableCell>
                  <TableCell className="text-right font-bold text-slate-900">
                    {formatMoney(currentMonthBill?.tuition ? currentMonthBill.tuition - (currentMonthBill.siblingDiscount || 0) : classTuition)}
                  </TableCell>
                </TableRow>
                <TableRow isZebra>
                  <TableCell className="font-bold text-slate-800">Paper Fund</TableCell>
                  <TableCell>Charged in: {(state.settings.paperFundMonths || []).join(', ') || 'None'}</TableCell>
                  <TableCell>Full amount applies</TableCell>
                  <TableCell className="text-right font-bold text-slate-900">{formatMoney(paperFund)}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="font-bold text-slate-800">Examination Fee</TableCell>
                  <TableCell>Charged in: {(state.settings.examFeeMonths || []).join(', ') || 'None'}</TableCell>
                  <TableCell>Full amount applies</TableCell>
                  <TableCell className="text-right font-bold text-slate-900">{formatMoney(examFee)}</TableCell>
                </TableRow>
                <TableRow isZebra>
                  <TableCell className="font-bold text-slate-800">Other Miscellaneous Charges</TableCell>
                  <TableCell>Per-student additional charge</TableCell>
                  <TableCell>—</TableCell>
                  <TableCell className="text-right font-bold text-slate-900">{formatMoney(student.other || 0)}</TableCell>
                </TableRow>
                <TableRow className="bg-blue-50/60 font-black">
                  <TableCell colSpan={3} className="text-blue-900 font-extrabold">Current Month Total Payable ({month})</TableCell>
                  <TableCell className="text-right text-[#1e3a8a] text-base font-black">
                    {formatMoney(currentMonthBill?.totalPayable || 0)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </DataTable>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: Fee History & Payments */}
      {activeTab === 'Fee History' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Monthly Fee Invoices</CardTitle>
                  <CardDescription>Historical bill generation, arrears roll-forward, and status.</CardDescription>
                </div>
                <Button
                  variant="print"
                  icon={Printer}
                  size="sm"
                  onClick={() => openVoucher(month, 'Student fee voucher')}
                >
                  Print Current Voucher
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {bills.length ? (
                <DataTable>
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>Month</TableHeaderCell>
                      <TableHeaderCell className="text-right">Tuition</TableHeaderCell>
                      <TableHeaderCell className="text-right">Arrears</TableHeaderCell>
                      <TableHeaderCell className="text-right">Total Payable</TableHeaderCell>
                      <TableHeaderCell className="text-right">Received</TableHeaderCell>
                      <TableHeaderCell className="text-right">Remaining</TableHeaderCell>
                      <TableHeaderCell className="text-center">Status</TableHeaderCell>
                      <TableHeaderCell className="text-right">Action</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {[...bills]
                      .sort((a, b) => new Date(`${b.month} 1`) - new Date(`${a.month} 1`))
                      .map((bill, i) => (
                        <TableRow key={bill.id} isZebra={i % 2 === 1}>
                          <TableCell className="font-bold text-slate-800">{bill.month}</TableCell>
                          <TableCell className="text-right">{formatMoney(bill.tuition)}</TableCell>
                          <TableCell className="text-right text-slate-500">{formatMoney(bill.arrears)}</TableCell>
                          <TableCell className="text-right font-bold text-slate-900">{formatMoney(bill.totalPayable)}</TableCell>
                          <TableCell className="text-right text-emerald-700 font-bold">{formatMoney(bill.received)}</TableCell>
                          <TableCell className="text-right text-rose-700 font-bold">{formatMoney(bill.remaining)}</TableCell>
                          <TableCell className="text-center">
                            <StatusChip status={bill.paymentStatus} label={bill.paymentStatus} />
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Printer}
                              onClick={() => openVoucher(bill.month, `Fee receipt · ${bill.month}`)}
                            >
                              Reprint
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </DataTable>
              ) : (
                <EmptyState
                  title="No bills generated"
                  message="Bills generated for this student will appear here."
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Payment Transaction Receipts</CardTitle>
              <CardDescription>Individual recorded fee collections for this student account.</CardDescription>
            </CardHeader>
            <CardContent>
              {payments.length ? (
                <DataTable>
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>Date</TableHeaderCell>
                      <TableHeaderCell>Month</TableHeaderCell>
                      <TableHeaderCell className="text-right">Amount Received</TableHeaderCell>
                      <TableHeaderCell>Receipt No.</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {[...payments]
                      .sort((a, b) => new Date(b.date) - new Date(a.date))
                      .map((payment, i) => (
                        <TableRow key={payment.id || i} isZebra={i % 2 === 1}>
                          <TableCell className="font-bold text-slate-800">{toDisplayDate(payment.date)}</TableCell>
                          <TableCell>{payment.month}</TableCell>
                          <TableCell className="text-right font-black text-emerald-700">{formatMoney(payment.amount)}</TableCell>
                          <TableCell className="font-mono text-xs font-bold text-slate-600">#{payment.receiptNo || '—'}</TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </DataTable>
              ) : (
                <p className="text-xs text-slate-500 italic py-4">No recorded payments on file for this student.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: Results */}
      {activeTab === 'Results' && (
        <div className="space-y-6">
          {results.length ? (
            results.map((result) => (
              <Card key={`${result.session}-${result.term}-${result.className}`}>
                <CardHeader className="border-b border-slate-100 pb-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <CardTitle>{result.term} Examination · Class {result.className}</CardTitle>
                        <Badge variant="blue">Session {result.session}</Badge>
                      </div>
                      <CardDescription>Detailed subject marks and class ranking.</CardDescription>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Printer}
                      onClick={() => onPreview({
                        type: 'results',
                        students: [student],
                        results: [result],
                        term: result.term,
                        session: result.session,
                        title: 'Student result card',
                        summary: `${student.name} · ${result.term} · ${result.session}`,
                      })}
                    >
                      Print Result Card
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 pt-2">
                  <DataTable>
                    <TableHead>
                      <TableRow>
                        <TableHeaderCell>Subject</TableHeaderCell>
                        <TableHeaderCell className="text-right">Written Marks</TableHeaderCell>
                        <TableHeaderCell className="text-right">Oral Marks</TableHeaderCell>
                        <TableHeaderCell className="text-right">Subject Total</TableHeaderCell>
                        <TableHeaderCell className="text-center">Status</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(result.marks || []).map((mark, i) => {
                        const absent = Boolean(mark.absent || mark.wholeTermAbsent)
                        const total = absent ? 0 : Number(mark.written || 0) + Number(mark.oral || 0)
                        const maximum = Number(mark.maxWritten || 0) + Number(mark.maxOral || 0)
                        return (
                          <TableRow key={mark.subject} isZebra={i % 2 === 1}>
                            <TableCell className="font-bold text-slate-800">{mark.subject}</TableCell>
                            <TableCell className="text-right font-medium">
                              {absent ? 'ABS' : `${mark.written || 0} / ${mark.maxWritten}`}
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {absent ? 'ABS' : `${mark.oral || 0} / ${mark.maxOral}`}
                            </TableCell>
                            <TableCell className="text-right font-extrabold text-slate-900">
                              {absent ? 'ABS' : `${total} / ${maximum}`}
                            </TableCell>
                            <TableCell className="text-center">
                              {absent ? (
                                <Badge variant="danger">ABS</Badge>
                              ) : (
                                <Badge variant="green">Present</Badge>
                              )}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </DataTable>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-4 bg-slate-50 border border-slate-200/90 rounded-xl">
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 uppercase block">Grand Total</span>
                      <span className="text-base font-black text-slate-900">{result.total} / {result.maximum}</span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 uppercase block">Percentage</span>
                      <span className="text-base font-black text-blue-700">{result.percentage.toFixed(2)}%</span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 uppercase block">Grade</span>
                      <span className="text-base font-black text-slate-900">{result.grade || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 uppercase block">Position</span>
                      <span className="text-base font-black text-amber-600">#{result.position || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold text-slate-500 uppercase block">Class Average</span>
                      <span className="text-base font-black text-slate-700">{result.classAverage ? `${result.classAverage.toFixed(2)}%` : '—'}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <EmptyState
              title="No examination results"
              message="No recorded examination results found for this student."
            />
          )}
        </div>
      )}

      {/* TAB 5: Family */}
      {activeTab === 'Family' && (
        <div className="space-y-6">
          <Card className="p-5 md:p-6 bg-blue-50/40 border border-blue-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-lg font-black text-slate-900">Family Account: {student.fatherName || 'Family'}</h4>
                  <Badge variant="blue" className="font-mono">#{student.familyId || '—'}</Badge>
                </div>
                <p className="text-xs text-slate-500 mt-1">Combined monthly dues for all {allFamilyStudents.length} sibling(s) at AMS.</p>
              </div>
              <div className="flex items-center gap-4">
                <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Combined Dues ({month})</span>
                  <span className="text-base font-black text-[#1e3a8a]">{formatMoney(familyTotalPayable)}</span>
                </div>
                <div className="p-3 bg-white rounded-xl border border-rose-200 shadow-xs">
                  <span className="text-[10px] font-bold text-rose-600 uppercase block">Total Remaining</span>
                  <span className="text-base font-black text-rose-700">{formatMoney(familyTotalRemaining)}</span>
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Family Siblings List</CardTitle>
              <CardDescription>Click &ldquo;View Profile&rdquo; to jump directly to any sibling account.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {allFamilyStudents.map((sib) => {
                  const isCurrent = sib.id === student.id
                  return (
                    <div
                      key={sib.id}
                      className={`p-4 rounded-2xl border transition-all ${
                        isCurrent
                          ? 'bg-blue-50/60 border-blue-300 ring-2 ring-blue-200'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={sib.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'}
                            alt=""
                            className="w-12 h-12 rounded-xl bg-slate-50 p-1 border border-slate-200 object-contain"
                          />
                          <div>
                            <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                              {sib.name}
                              {isCurrent && <Badge variant="blue" className="text-[10px]">Current</Badge>}
                            </div>
                            <div className="text-xs text-slate-500">
                              Class {sib.className} · Roll #{sib.rollNo || '—'} · Reg. #{sib.regNo}
                            </div>
                          </div>
                        </div>

                        {!isCurrent && onSelectStudent && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onSelectStudent(sib)}
                          >
                            View Profile
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 6: History */}
      {activeTab === 'History' && (
        <Card>
          <CardHeader>
            <CardTitle>Student Audit History</CardTitle>
            <CardDescription>Recorded system events, status transitions, class promotions, and edits.</CardDescription>
          </CardHeader>
          <CardContent>
            {studentHistory.length ? (
              <div className="space-y-3">
                {studentHistory.map((entry) => (
                  <div key={entry.id} className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{new Date(entry.time).toLocaleString()}</span>
                      <span className="font-bold text-slate-700">By: {entry.user || 'System'}</span>
                    </div>
                    <div className="font-bold text-slate-800 text-sm">
                      {entry.action} {entry.details ? `— ${entry.details}` : ''}
                    </div>
                    {entry.record && (
                      <div className="text-xs font-mono text-slate-400">Record: {entry.record}</div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-6 text-center text-slate-500 text-sm italic">
                No historical audit events logged for this student yet.
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function toDisplayDate(isoDate) {
  if (!isoDate) return ''
  const parts = String(isoDate).slice(0, 10).split('-')
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`
  return String(isoDate)
}

function toIsoDate(displayDate) {
  if (!displayDate) return ''
  const parts = String(displayDate).trim().split('/')
  if (parts.length === 3) return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
  return String(displayDate)
}

function FeeRegister({
  students,
  allStudents = students,
  month,
  setMonth,
  classFilter,
  classes,
  setClassFilter,
  bills,
  onSetReceived,
  refresh,
  flash,
  onProfile,
  expanded,
  setExpanded,
}) {
  const [drafts, setDrafts] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [showDefaulters, setShowDefaulters] = useState(false)

  // Initialize or re-sync draft values when month or bills change
  useEffect(() => {
    const nextDrafts = {}
    for (const student of allStudents) {
      const bill = bills.get(String(student.id)) || {}
      nextDrafts[student.id] = {
        received: bill.received ? String(bill.received) : '',
        date: toDisplayDate(bill.paymentDate || new Date().toISOString().slice(0, 10)),
        receivedError: '',
        dateError: '',
      }
    }
    setDrafts(nextDrafts)
  }, [month, bills, allStudents])

  const familyGroups = new Map()
  const visibleIds = new Set(students.map((student) => String(student.id)))
  for (const student of allStudents) {
    const id = student.familyId || student.fatherName || student.id
    if (!familyGroups.has(id)) familyGroups.set(id, [])
    familyGroups.get(id).push(student)
  }

  // Check if any draft field differs from the bill
  const isDirty = useMemo(() => {
    return students.some((student) => {
      const bill = bills.get(String(student.id)) || {}
      const draft = drafts[student.id]
      if (!draft) return false
      const origPaid = bill.received ? String(bill.received) : ''
      const origDate = toDisplayDate(bill.paymentDate || '')
      return (draft.received !== origPaid && !(draft.received === '' && !origPaid))
        || (draft.received && draft.date !== origDate)
    })
  }, [students, bills, drafts])

  const hasErrors = useMemo(() => {
    return Object.values(drafts).some((d) => Boolean(d.receivedError || d.dateError))
  }, [drafts])

  useEffect(() => {
    if (!isDirty) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [isDirty])

  const handleReceivedChange = (studentId, rawValue, totalPayable) => {
    const cleanValue = rawValue.replace(/[^\d]/g, '')
    const num = cleanValue === '' ? 0 : Number(cleanValue)
    let error = ''
    if (num > totalPayable) {
      error = `Exceeds total of ${formatMoney(totalPayable)}`
    }
    setDrafts((curr) => ({
      ...curr,
      [studentId]: {
        ...curr[studentId],
        received: cleanValue,
        receivedError: error,
      },
    }))
  }

  const handleDateChange = (studentId, rawValue) => {
    let error = ''
    if (rawValue && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(rawValue.trim())) {
      error = 'Enter dd/mm/yyyy'
    }
    setDrafts((curr) => ({
      ...curr,
      [studentId]: {
        ...curr[studentId],
        date: rawValue,
        dateError: error,
      },
    }))
  }

  const savePayments = async () => {
    if (hasErrors) return
    try {
      setSaving(true)
      let count = 0
      for (const student of students) {
        const bill = bills.get(String(student.id)) || {}
        const draft = drafts[student.id]
        if (!draft) continue
        const origPaid = bill.received ? String(bill.received) : ''
        const origDate = toDisplayDate(bill.paymentDate || '')
        const changed = (draft.received !== origPaid && !(draft.received === '' && !origPaid))
          || (draft.received && draft.date !== origDate)
        if (changed) {
          const amount = Number(draft.received || 0)
          const isoDate = toIsoDate(draft.date)
          await dataAdapter.setReceived(bill, amount, isoDate)
          count++
        }
      }
      if (refresh) await refresh()
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 3000)
      if (flash) flash(`${count} payment record${count === 1 ? '' : 's'} saved successfully.`)
    } catch (error) {
      if (flash) flash(`Could not save payments: ${error.message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const discardChanges = () => {
    if (!window.confirm('Discard all unsaved payments in this register view?')) return
    const nextDrafts = {}
    for (const student of allStudents) {
      const bill = bills.get(String(student.id)) || {}
      nextDrafts[student.id] = {
        received: bill.received ? String(bill.received) : '',
        date: toDisplayDate(bill.paymentDate || new Date().toISOString().slice(0, 10)),
        receivedError: '',
        dateError: '',
      }
    }
    setDrafts(nextDrafts)
  }

  // Summary statistics for the compact card
  const summary = useMemo(() => {
    let totalExpected = 0
    let totalReceived = 0
    let paidCount = 0
    let partialCount = 0
    let unpaidCount = 0
    let noFeeCount = 0
    const defaulters = []

    for (const student of students) {
      const bill = bills.get(String(student.id)) || {}
      const payable = Number(bill.totalPayable || 0)
      const draft = drafts[student.id]
      const received = draft?.received !== undefined && draft.received !== ''
        ? Number(draft.received)
        : Number(bill.received || 0)
      const remaining = Math.max(0, payable - received)

      totalExpected += payable
      totalReceived += received

      if (bill.noFee) {
        noFeeCount++
      } else if (remaining === 0) {
        paidCount++
      } else if (received > 0) {
        partialCount++
        defaulters.push({ student, bill, remaining, payable, received })
      } else {
        unpaidCount++
        defaulters.push({ student, bill, remaining, payable, received })
      }
    }

    const totalRemaining = Math.max(0, totalExpected - totalReceived)
    const rate = totalExpected > 0 ? (totalReceived / totalExpected * 100).toFixed(1) : '100'

    return {
      expected: totalExpected,
      received: totalReceived,
      remaining: totalRemaining,
      rate,
      paidCount,
      partialCount,
      unpaidCount,
      noFeeCount,
      defaulters,
    }
  }, [students, bills, drafts])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fee Register"
        subtitle="Review family fee accounts, record monthly collections, and track pending dues."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Fee Register' }]}
      />

      {/* Top Filter and Action Bar */}
      <Card className="p-4 md:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-52">
              <Select
                label="Billing Month"
                value={month}
                onChange={(e) => {
                  if (isDirty && !window.confirm('You have unsaved payments. Change month without saving?')) return
                  setMonth(e.target.value)
                }}
                options={[...new Set([thisMonth, ...MONTH_OPTIONS])]}
              />
            </div>
            <div className="w-44">
              <Select
                label="Class Filter"
                value={classFilter}
                onChange={(e) => {
                  if (isDirty && !window.confirm('You have unsaved payments. Change class without saving?')) return
                  setClassFilter(e.target.value)
                }}
                options={classes}
              />
            </div>
            <div className="pt-6">
              <Badge variant="blue" className="px-3 py-1.5 text-xs font-bold">
                {students.length} students shown
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2 lg:pt-0">
            {saveSuccess && (
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl flex items-center gap-1.5">
                <Check size={16} className="text-emerald-600" /> Payments saved
              </span>
            )}
            {isDirty && (
              <Button
                variant="secondary"
                icon={RotateCcw}
                onClick={discardChanges}
              >
                Discard Changes
              </Button>
            )}
            <Button
              variant="primary"
              icon={Save}
              loading={saving}
              disabled={!isDirty || hasErrors}
              onClick={savePayments}
            >
              Save Payments
            </Button>
            <Button
              variant="print"
              icon={Printer}
              onClick={() => window.print()}
            >
              Print Register
            </Button>
          </div>
        </div>
      </Card>

      {/* Fee Table Card */}
      <Card className="p-0 overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-extrabold text-slate-900 text-base">Monthly Register Sheet · {month}</h3>
            <p className="text-xs text-slate-500">Grouped by family. Enter received amount and date (dd/mm/yyyy), then click Save Payments.</p>
          </div>
          {isDirty && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
              <AlertCircle size={14} className="text-amber-700" /> Unsaved payment drafts
            </span>
          )}
        </div>

        <DataTable wrapClassName="border-0 shadow-none rounded-none">
          <TableHead>
            <TableRow>
              <TableHeaderCell>Student / Family</TableHeaderCell>
              <TableHeaderCell className="text-right">Tuition Fee</TableHeaderCell>
              <TableHeaderCell className="text-right">Arrears</TableHeaderCell>
              <TableHeaderCell className="text-right">Total Payable</TableHeaderCell>
              <TableHeaderCell className="w-44">Received (Rs.)</TableHeaderCell>
              <TableHeaderCell className="w-36">Payment Date</TableHeaderCell>
              <TableHeaderCell className="text-right">Remaining</TableHeaderCell>
              <TableHeaderCell className="text-center">Status</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {[...familyGroups.entries()].map(([familyId, group]) => {
              const visibleGroup = group.filter((student) => visibleIds.has(String(student.id)))
              if (!visibleGroup.length) return null
              const familyOpen = expanded[familyId] !== false
              const familyTotal = group.reduce(
                (sum, student) => sum + (bills.get(String(student.id))?.totalPayable || 0),
                0
              )
              const familyTuition = group.reduce((sum, student) => {
                const bill = bills.get(String(student.id))
                return sum + Math.max(0, Number(bill?.tuition || 0) - Number(bill?.siblingDiscount || 0))
              }, 0)
              const familyArrears = group.reduce(
                (sum, student) => sum + (bills.get(String(student.id))?.arrears || 0),
                0
              )

              return (
                <Fragment key={familyId}>
                  <TableRow
                    className="bg-slate-50/80 font-bold border-t border-b border-slate-200 cursor-pointer hover:bg-slate-100"
                    onClick={() => setExpanded({ ...expanded, [familyId]: !familyOpen })}
                  >
                    <TableCell>
                      <button
                        type="button"
                        className="flex items-center gap-2 font-bold text-slate-800 hover:text-blue-700 text-left"
                      >
                        {familyOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        <span>{group[0].fatherName || 'Family'}</span>
                        <Badge variant="neutral" className="text-[11px] font-mono">
                          {group[0].familyId || '—'}
                        </Badge>
                      </button>
                    </TableCell>
                    <TableCell className="text-right text-slate-700">{formatMoney(familyTuition)}</TableCell>
                    <TableCell className="text-right text-slate-700">{formatMoney(familyArrears)}</TableCell>
                    <TableCell className="text-right text-[#1e3a8a] font-extrabold">{formatMoney(familyTotal)}</TableCell>
                    <TableCell colSpan={4} className="text-xs text-slate-500 font-medium italic">
                      {group.length} student{group.length === 1 ? '' : 's'} in this family account
                    </TableCell>
                  </TableRow>

                  {familyOpen &&
                    visibleGroup.map((student) => {
                      const bill = bills.get(String(student.id)) || {}
                      const draft = drafts[student.id] || {
                        received: bill.received ? String(bill.received) : '',
                        date: toDisplayDate(bill.paymentDate || ''),
                        receivedError: '',
                        dateError: '',
                      }
                      const paidNum = draft.received !== '' ? Number(draft.received) : Number(bill.received || 0)
                      const payableNum = Number(bill.totalPayable || 0)
                      const remaining = Math.max(0, payableNum - paidNum)

                      return (
                        <TableRow key={student.id} className="hover:bg-blue-50/40">
                          <TableCell className="pl-8">
                            <div className="flex flex-col">
                              <button
                                type="button"
                                onClick={() => onProfile && onProfile(student)}
                                className="font-bold text-slate-900 hover:text-blue-700 text-left"
                                title="Click to view student profile"
                              >
                                {student.name}
                              </button>
                              <span className="text-xs text-slate-400">
                                Class {student.className} · Reg. {student.regNo} · Roll #{student.rollNo || '—'}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            {formatMoney(Math.max(0, Number(bill.tuition || 0) - Number(bill.siblingDiscount || 0)))}
                          </TableCell>
                          <TableCell className="text-right text-slate-600">{formatMoney(bill.arrears)}</TableCell>
                          <TableCell className="text-right font-extrabold text-slate-900">
                            {formatMoney(bill.totalPayable)}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <NumberField
                                aria-label={`Received for ${student.name}`}
                                disabled={bill.noFee}
                                placeholder="0"
                                value={draft.received}
                                onChange={(e) =>
                                  handleReceivedChange(student.id, e.target.value, bill.totalPayable)
                                }
                              />
                              {draft.receivedError && (
                                <p className="text-xs text-red-600 font-semibold">{draft.receivedError}</p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <Input
                                aria-label={`Payment date for ${student.name}`}
                                disabled={bill.noFee}
                                placeholder="dd/mm/yyyy"
                                value={draft.date}
                                onChange={(e) => handleDateChange(student.id, e.target.value)}
                              />
                              {draft.dateError && (
                                <p className="text-xs text-red-600 font-semibold">{draft.dateError}</p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-black text-slate-900">
                            {formatMoney(remaining)}
                          </TableCell>
                          <TableCell className="text-center">
                            {bill.noFee ? (
                              <StatusChip status="No Fee" label="No Fee" />
                            ) : remaining === 0 ? (
                              <StatusChip status="Paid" label="Paid" />
                            ) : paidNum > 0 ? (
                              <StatusChip status="Partial" label="Partial" />
                            ) : (
                              <StatusChip status="Unpaid" label="Unpaid" />
                            )}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                </Fragment>
              )
            })}
          </TableBody>
        </DataTable>
      </Card>

      {/* Compact Monthly Summary Card */}
      <Card className="p-5 md:p-6 bg-gradient-to-r from-slate-50 to-blue-50/30 border border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <h4 className="text-base font-extrabold text-slate-900">
                Collection Summary · {classFilter} ({month})
              </h4>
              <Badge variant="blue">{summary.rate}% Collected</Badge>
            </div>
            <p className="text-xs text-slate-500">Live summary of expected fees, recorded drafts, and outstanding accounts for this view.</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Expected</span>
              <span className="text-base font-black text-slate-900">{formatMoney(summary.expected)}</span>
            </div>
            <div className="p-3 bg-white rounded-xl border border-emerald-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">Received</span>
              <span className="text-base font-black text-emerald-700">{formatMoney(summary.received)}</span>
            </div>
            <div className="p-3 bg-white rounded-xl border border-rose-200/80 shadow-xs">
              <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider block">Remaining</span>
              <span className="text-base font-black text-rose-700">{formatMoney(summary.remaining)}</span>
            </div>
            <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-xs flex flex-col justify-center">
              <div className="flex flex-wrap gap-1 text-[11px] font-bold">
                <span className="text-emerald-700">{summary.paidCount} Paid</span> ·{' '}
                <span className="text-amber-600">{summary.partialCount} Part</span> ·{' '}
                <span className="text-rose-600">{summary.unpaidCount} Unpaid</span>
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5">{summary.noFeeCount} No Fee</span>
            </div>
          </div>

          <Button
            variant="secondary"
            icon={Users}
            onClick={() => setShowDefaulters(true)}
          >
            Pending List ({summary.defaulters.length})
          </Button>
        </div>
      </Card>

      {/* Pending Defaulters Modal */}
      {showDefaulters && (
        <Modal
          isOpen={showDefaulters}
          onClose={() => setShowDefaulters(false)}
          title={`Pending Dues Defaulters List · ${classFilter} (${month})`}
        >
          <div className="space-y-4">
            <p className="text-xs text-slate-500">
              Students in {classFilter} with outstanding balances for {month}. Total pending: <strong>{formatMoney(summary.remaining)}</strong> across <strong>{summary.defaulters.length}</strong> accounts.
            </p>

            <div className="max-h-[60vh] overflow-y-auto">
              {summary.defaulters.length ? (
                <DataTable>
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>Student</TableHeaderCell>
                      <TableHeaderCell>Class</TableHeaderCell>
                      <TableHeaderCell>Father Name</TableHeaderCell>
                      <TableHeaderCell className="text-right">Payable</TableHeaderCell>
                      <TableHeaderCell className="text-right">Received</TableHeaderCell>
                      <TableHeaderCell className="text-right">Pending</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {summary.defaulters.map(({ student, payable, received, remaining }, i) => (
                      <TableRow key={student.id} isZebra={i % 2 === 1}>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDefaulters(false)
                              if (onProfile) onProfile(student)
                            }}
                            className="font-bold text-slate-800 hover:text-blue-700 text-left cursor-pointer"
                            title="Click to view student profile"
                          >
                            {student.name}
                          </button>
                          <div className="text-xs text-slate-400">Reg. #{student.regNo}</div>
                        </TableCell>
                        <TableCell className="font-medium text-slate-700">{student.className}</TableCell>
                        <TableCell className="text-slate-600">{student.fatherName || '—'}</TableCell>
                        <TableCell className="text-right text-slate-700">{formatMoney(payable)}</TableCell>
                        <TableCell className="text-right text-emerald-700 font-bold">{formatMoney(received)}</TableCell>
                        <TableCell className="text-right text-rose-700 font-black">{formatMoney(remaining)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </DataTable>
              ) : (
                <div className="p-8 text-center text-slate-500 font-medium">
                  🎉 All students in this selection have cleared their dues for {month}!
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-100">
              <Button variant="secondary" onClick={() => setShowDefaulters(false)}>
                Close
              </Button>
              <Button variant="print" icon={Printer} onClick={() => window.print()}>
                Print Defaulters List
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function GridToolbar({ month, setMonth, classes, classFilter, setClassFilter, count }) {
  return (
    <div className="grid-toolbar">
      <div className="filter-group">
        <label>Month</label>
        <select value={month} onChange={(event) => setMonth(event.target.value)}>
          {[...new Set([thisMonth, ...MONTH_OPTIONS])].map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      <div className="filter-group">
        <label>Class</label>
        <select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
          {classes.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      <span className="result-count">{count}</span>
    </div>
  )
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

function ResultsPage({ students, state, onSaveMarks, onPreview, classFilter, classes, setClassFilter, flash, onDirtyChange, onProfile }) {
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
  const [saving, setSaving] = useState(false)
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
  }, [selectionKey, state.marks])
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => {
    if (!dirty) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [dirty])
  const changeSelection = (change) => {
    if (dirty && !window.confirm('You have unsaved marks for this student. Leave without saving?')) return false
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
    try {
      setSaving(true)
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
      if (success) {
        onDirtyChange(false)
        flash(`Marks saved for ${activeStudent.name}.`)
      }
      return success
    } finally {
      setSaving(false)
    }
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Examination Results"
        subtitle="Record examination marks student by student, review live standings, and print official result cards."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Results' }]}
      />

      {/* Top Filter & Print Station Bar */}
      <Card className="p-4 md:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-36">
              <Select label="Class" value={className} onChange={(e) => changeClass(e.target.value)} options={availableClasses} />
            </div>
            <div className="w-32">
              <Select label="Term" value={term} onChange={(e) => changeTerm(e.target.value)} options={terms} />
            </div>
            <div className="w-36">
              <Select label="Session" value={selectedSession} onChange={(e) => changeSession(e.target.value)} options={sessions} />
            </div>
            <div className="pt-6">
              <Badge variant="blue" className="px-3 py-1.5 text-xs font-bold">
                {classStudents.length} students enrolled
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2 lg:pt-0">
            <Button
              variant="secondary"
              icon={Printer}
              onClick={() => onPreview({
                type: 'gazette',
                students: classStudents,
                results: classResults,
                term,
                session: selectedSession,
                title: `${className} ${term} Result Gazette`,
                summary: `${classStudents.length} students`,
              })}
            >
              Result Gazette
            </Button>
            <Button
              variant="print"
              icon={Printer}
              onClick={() => onPreview({
                type: 'results',
                students: classStudents,
                results: classResults,
                term,
                session: selectedSession,
                title: `${term} examination result cards`,
                summary: `${classStudents.length} result cards`,
              })}
            >
              Print Result Cards
            </Button>
          </div>
        </div>
      </Card>

      {/* Student Picker Card */}
      <Card className="p-4 md:p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="w-full sm:w-64">
              <Input
                placeholder="Search name or Reg. No."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
            </div>
            <div className="w-full sm:w-72">
              <Select
                value={activeStudent?.id || ''}
                onChange={(e) => selectStudent(e.target.value)}
              >
                {visibleStudentOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · Reg. {s.regNo}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <Button
              variant="secondary"
              size="sm"
              icon={ChevronDown}
              className="rotate-90"
              disabled={studentIndex <= 0}
              onClick={() => selectStudent(classStudents[studentIndex - 1]?.id)}
            >
              Previous
            </Button>
            <span className="text-xs font-extrabold text-slate-600 px-2 py-1 bg-slate-100 rounded-lg min-w-[70px] text-center">
              {classStudents.length ? `${studentIndex + 1} of ${classStudents.length}` : '0 of 0'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              icon={ChevronRight}
              disabled={studentIndex < 0 || studentIndex >= classStudents.length - 1}
              onClick={() => selectStudent(classStudents[studentIndex + 1]?.id)}
            >
              Next
            </Button>
          </div>
        </div>
      </Card>

      {/* Active Student Marks Form */}
      {activeStudent ? (
        <Card>
          <CardHeader className="border-b border-slate-100 pb-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-700 to-indigo-500 text-white font-extrabold flex items-center justify-center text-lg shadow-sm">
                  {activeStudent.name.charAt(0)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    {onProfile ? (
                      <button
                        type="button"
                        onClick={() => onProfile(activeStudent)}
                        className="text-left font-black tracking-tight text-xl text-slate-900 hover:text-blue-700 hover:underline cursor-pointer"
                        title="Click to view student profile"
                      >
                        {activeStudent.name}
                      </button>
                    ) : (
                      <CardTitle>{activeStudent.name}</CardTitle>
                    )}
                    <Badge variant="neutral">Roll #{activeStudent.rollNo || '—'}</Badge>
                    <Badge variant="blue">Reg. {activeStudent.regNo}</Badge>
                  </div>
                  <CardDescription>Father: {activeStudent.fatherName || '—'} · Class: {className}</CardDescription>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {dirty && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                    <AlertCircle size={14} className="text-amber-700" /> Unsaved changes
                  </span>
                )}
                <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                  <Switch
                    label="Absent in whole term"
                    checked={wholeTermAbsent}
                    onChange={(checked) => toggleWholeTermAbsent(checked)}
                  />
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6 pt-2">
            <DataTable>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>Subject</TableHeaderCell>
                  <TableHeaderCell className="w-48">Written Marks</TableHeaderCell>
                  <TableHeaderCell className="w-48">Oral Marks</TableHeaderCell>
                  <TableHeaderCell className="w-36 text-center">Subject Total</TableHeaderCell>
                  <TableHeaderCell className="w-24 text-center">Absent</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {draftMarks.map((mark, index) => {
                  const total = mark.absent ? 0 : Number(mark.written || 0) + Number(mark.oral || 0)
                  const maximum = mark.maxWritten + mark.maxOral
                  return (
                    <TableRow key={mark.subject} isZebra={index % 2 === 1}>
                      <TableCell className="font-bold text-slate-800">{mark.subject}</TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <NumberField
                              allowDecimal
                              aria-label={`${mark.subject} Written marks`}
                              value={mark.written}
                              disabled={mark.absent}
                              onChange={(e) => updateScore(index, 'written', e.target.value)}
                            />
                            <span className="text-xs font-bold text-slate-400 whitespace-nowrap">/ {mark.maxWritten}</span>
                          </div>
                          {errors[`${mark.subject}:written`] && (
                            <p className="text-xs text-red-600 font-semibold">{errors[`${mark.subject}:written`]}</p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <NumberField
                              allowDecimal
                              aria-label={`${mark.subject} Oral marks`}
                              value={mark.oral}
                              disabled={mark.absent}
                              onChange={(e) => updateScore(index, 'oral', e.target.value)}
                            />
                            <span className="text-xs font-bold text-slate-400 whitespace-nowrap">/ {mark.maxOral}</span>
                          </div>
                          {errors[`${mark.subject}:oral`] && (
                            <p className="text-xs text-red-600 font-semibold">{errors[`${mark.subject}:oral`]}</p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        {mark.absent ? (
                          <Badge variant="danger" className="font-extrabold px-2.5 py-1">ABS</Badge>
                        ) : (
                          <span className="font-extrabold text-slate-800 text-sm">
                            {total} <span className="text-xs font-normal text-slate-400">/ {maximum}</span>
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex justify-center">
                          <Checkbox
                            aria-label={`${mark.subject} absent`}
                            checked={mark.absent}
                            onChange={(checked) => toggleAbsent(index, checked)}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </DataTable>

            {/* Live Performance KPI Summary Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2">
              <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Grand Total</span>
                <span className="text-lg font-black text-slate-900">{selectedResult?.total || 0}</span>
                <span className="text-xs text-slate-400 ml-1">/ {selectedResult?.maximum || 0}</span>
              </div>
              <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Percentage</span>
                <span className="text-lg font-black text-blue-700">
                  {selectedResult ? `${selectedResult.percentage.toFixed(2)}%` : '0.00%'}
                </span>
              </div>
              <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Grade</span>
                <span className="text-lg font-black text-slate-900">{selectedResult?.grade || '—'}</span>
              </div>
              <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Class Position</span>
                <span className="text-lg font-black text-amber-600">
                  {selectedResult?.position ? `#${selectedResult.position}` : '—'}
                </span>
              </div>
              <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl col-span-2 sm:col-span-1">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Class Average</span>
                <span className="text-lg font-black text-slate-700">
                  {selectedResult ? `${selectedResult.classAverage.toFixed(2)}%` : '0.00%'}
                </span>
              </div>
            </div>
          </CardContent>

          <CardFooter className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Changes are saved only when you click Save.
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                icon={Save}
                loading={saving}
                disabled={!dirty || fieldErrors}
                onClick={saveCurrent}
              >
                Save Marks
              </Button>
              <Button
                variant="primary"
                icon={Check}
                loading={saving}
                disabled={!dirty || fieldErrors}
                onClick={async () => {
                  if (await saveCurrent() && studentIndex < classStudents.length - 1) {
                    setSelectedStudentId(classStudents[studentIndex + 1].id)
                  }
                }}
              >
                Save & Next Student
              </Button>
            </div>
          </CardFooter>
        </Card>
      ) : (
        <EmptyState
          title="No students in this class"
          message="Choose an academic class with active students to record examination marks."
        />
      )}
    </div>
  )
}

function PromotionPage({ students, state, onSave, refresh, flash, role = 'Admin' }) {
  const [fromClass, setFromClass] = useState('')
  const [held, setHeld] = useState([])
  const [isPromoting, setIsPromoting] = useState(false)
  const configuredClasses = state.settings.classOrder || DEFAULT_SETTINGS.classOrder
  const classList = mergeClassOrder(configuredClasses, students.map((student) => student.className))
  const fromIndex = fromClass ? classList.indexOf(fromClass) : -1
  const targetClass = fromIndex >= 0
    ? (fromIndex < classList.length - 1 ? classList[fromIndex + 1] : 'Passed Out')
    : ''
  const isGraduating = targetClass === 'Passed Out'
  const choices = students.filter((student) => !fromClass || student.className === fromClass)
  const targetTuition = targetClass && !isGraduating
    ? (state.settings.feeRates?.[targetClass] ?? DEFAULT_FEE_RATES[targetClass] ?? '—')
    : 'None'

  const promote = async () => {
    if (!fromClass) return
    const promoteCount = choices.length - held.length
    if (promoteCount <= 0) {
      flash('All students are marked as held back. Uncheck at least one student to promote.', 'error')
      return
    }
    const message = isGraduating
      ? `Promote ${promoteCount} students from ${fromClass} to Passed Out? An automatic backup is created before saving, and you can undo if needed.`
      : `Promote ${promoteCount} students from ${fromClass} to ${targetClass}? New roll numbers and tuition rates (${formatMoney(targetTuition)}) will be assigned. An automatic backup is created before saving, and you can undo if needed.`
    if (!window.confirm(message)) return

    try {
      setIsPromoting(true)
      const backup = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(backup)
      link.download = `AMS-before-promotion-${fromClass}-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(link.href)

      await dataAdapter.promoteClass({
        fromClass,
        targetClass,
        heldIds: held,
        user: role,
      })
      await refresh()
      flash(
        isGraduating
          ? `${promoteCount} students graduated as Passed Out.`
          : `${promoteCount} students successfully promoted to ${targetClass}.`
      )
      setHeld([])
    } catch (error) {
      flash(`Promotion failed: ${error.message}`, 'error')
    } finally {
      setIsPromoting(false)
    }
  }

  const handleUndo = async () => {
    if (!window.confirm('Revert the last promotion? This will restore all students to their classes and roll numbers prior to the promotion.')) return
    try {
      setIsPromoting(true)
      await dataAdapter.undoLastPromotion(role)
      await refresh()
      flash('Last promotion was successfully reverted.')
    } catch (error) {
      flash(`Could not undo promotion: ${error.message}`, 'error')
    } finally {
      setIsPromoting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Annual Promotion"
        subtitle="Advance students to their next academic class, calculate new fee schedules, and maintain full academic history."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Promotion' }]}
      />

      <Card className="p-4 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-56">
              <Select
                label="Promote from class"
                value={fromClass}
                onChange={(e) => {
                  setFromClass(e.target.value)
                  setHeld([])
                }}
              >
                <option value="">Choose class...</option>
                {classList.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>

            {fromClass && (
              <div className="pt-6 flex items-center gap-2">
                <span className="text-sm font-bold text-slate-700">Next class:</span>
                <Badge variant={isGraduating ? 'warning' : 'blue'} className="text-sm font-extrabold px-3 py-1">
                  {targetClass}
                </Badge>
                {!isGraduating && (
                  <span className="text-xs text-slate-500 font-semibold">
                    (New tuition: {formatMoney(targetTuition)})
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 pt-2 lg:pt-0">
            {dataAdapter.canUndoPromotion() && (
              <Button
                variant="secondary"
                icon={RotateCcw}
                disabled={isPromoting}
                onClick={handleUndo}
              >
                Undo Last Promotion
              </Button>
            )}
            <Button
              variant="danger"
              icon={ArrowDownToLine}
              loading={isPromoting}
              disabled={!fromClass || !choices.length || choices.length === held.length}
              onClick={promote}
            >
              Confirm Promotion
            </Button>
          </div>
        </div>

        {fromClass && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5 pt-4 border-t border-slate-100">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
              <span className="text-xs font-bold text-slate-500 block mb-0.5">Total in {fromClass}</span>
              <span className="text-lg font-black text-slate-900">{choices.length} students</span>
            </div>
            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200/80">
              <span className="text-xs font-bold text-emerald-700 block mb-0.5">To Be Promoted</span>
              <span className="text-lg font-black text-emerald-900">{choices.length - held.length} students</span>
            </div>
            <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80">
              <span className="text-xs font-bold text-amber-700 block mb-0.5">Held Back</span>
              <span className="text-lg font-black text-amber-900">{held.length} students</span>
            </div>
          </div>
        )}
      </Card>

      {fromClass ? (
        <Card>
          <CardHeader className="border-b border-slate-100 pb-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Promotion Preview · Class {fromClass}</CardTitle>
                <CardDescription>
                  Review students below. Check &ldquo;Hold Back&rdquo; for students repeating the class. Each promotion creates an automatic backup.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-2">
            {choices.length ? (
              <DataTable>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell className="w-28 text-center">Hold Back</TableHeaderCell>
                    <TableHeaderCell>Student Name</TableHeaderCell>
                    <TableHeaderCell className="w-32">Reg. No.</TableHeaderCell>
                    <TableHeaderCell className="w-28">Current Roll</TableHeaderCell>
                    <TableHeaderCell className="w-32">Current Class</TableHeaderCell>
                    <TableHeaderCell className="w-36">Destination</TableHeaderCell>
                    <TableHeaderCell className="w-36 text-right">Future Tuition</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {choices.map((student, index) => {
                    const isHeld = held.includes(student.id)
                    return (
                      <TableRow key={student.id} isZebra={index % 2 === 1}>
                        <TableCell className="text-center">
                          <div className="flex justify-center">
                            <Checkbox
                              aria-label={`Hold back ${student.name}`}
                              checked={isHeld}
                              onChange={(checked) =>
                                setHeld(checked ? [...held, student.id] : held.filter((id) => id !== student.id))
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="font-bold text-slate-800">{student.name}</div>
                          <div className="text-xs text-slate-400">Father: {student.fatherName || '—'}</div>
                        </TableCell>
                        <TableCell className="font-mono text-xs font-bold text-slate-600">{student.regNo}</TableCell>
                        <TableCell className="font-bold text-slate-700">#{student.rollNo || '—'}</TableCell>
                        <TableCell className="font-medium text-slate-700">{student.className}</TableCell>
                        <TableCell>
                          {isHeld ? (
                            <Badge variant="warning">Hold in {student.className}</Badge>
                          ) : (
                            <Badge variant={isGraduating ? 'neutral' : 'blue'}>
                              {targetClass}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-bold text-slate-800">
                          {isHeld
                            ? formatMoney(state.settings.feeRates?.[student.className] ?? DEFAULT_FEE_RATES[student.className] ?? 0)
                            : isGraduating
                            ? '—'
                            : formatMoney(targetTuition)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </DataTable>
            ) : (
              <EmptyState
                title={`No active students in ${fromClass}`}
                message="Select another class from the dropdown to preview students for promotion."
              />
            )}
          </CardContent>
        </Card>
      ) : (
        <EmptyState
          title="Choose a class to promote"
          message="Select a class from the dropdown above to preview students, hold back any repeating students, and advance the class."
        />
      )}
    </div>
  )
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
  const [className, setClassName] = useState(classNames[0] || 'Nursery')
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

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle>Subjects by Class</CardTitle>
            <CardDescription>Configure subject limits, oral & written components, and report card order.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <Select
                aria-label="Class subject settings"
                value={className}
                onChange={(e) => { setClassName(e.target.value); if (copyFrom === e.target.value) setCopyFrom('') }}
                options={classNames}
              />
            </div>
            <div className="w-44">
              <Select
                aria-label="Copy subjects from another class"
                value={copyFrom}
                onChange={(e) => setCopyFrom(e.target.value)}
              >
                <option value="">Copy from class...</option>
                {classNames.filter((c) => c !== className).map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>
            <Button variant="secondary" size="sm" icon={Copy} onClick={copy}>Copy</Button>
            <Button variant="primary" size="sm" icon={Plus} onClick={add}>Add Subject</Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {subjects.length ? (
          <DataTable>
            <TableHead>
              <TableRow>
                <TableHeaderCell className="w-16 text-center">#</TableHeaderCell>
                <TableHeaderCell>Subject Name</TableHeaderCell>
                <TableHeaderCell className="w-36">Max Written</TableHeaderCell>
                <TableHeaderCell className="w-36">Max Oral</TableHeaderCell>
                <TableHeaderCell className="w-44 text-right">Actions</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {subjects.map((subject, index) => (
                <TableRow key={`${className}-${index}`} isZebra={index % 2 === 1}>
                  <TableCell className="text-center font-bold text-slate-500">{index + 1}</TableCell>
                  <TableCell>
                    <Input
                      aria-label={`Subject ${index + 1} name`}
                      value={subject.subject}
                      onChange={(e) => update(index, { subject: e.target.value })}
                      placeholder="e.g. Mathematics"
                    />
                  </TableCell>
                  <TableCell>
                    <NumberField
                      aria-label={`${subject.subject || 'Subject'} maximum written marks`}
                      value={subject.maxWritten}
                      onChange={(e) => update(index, { maxWritten: Number(e.target.value || 0) })}
                    />
                  </TableCell>
                  <TableCell>
                    <NumberField
                      aria-label={`${subject.subject || 'Subject'} maximum oral marks`}
                      value={subject.maxOral}
                      onChange={(e) => update(index, { maxOral: Number(e.target.value || 0) })}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button variant="ghost" size="sm" icon={ArrowUp} disabled={index === 0} onClick={() => move(index, -1)} title="Move up" />
                      <Button variant="ghost" size="sm" icon={ArrowDown} disabled={index === subjects.length - 1} onClick={() => move(index, 1)} title="Move down" />
                      <Button variant="danger" size="sm" icon={Trash2} onClick={() => remove(index)} title="Delete subject" />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </DataTable>
        ) : (
          <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <p className="text-sm font-medium text-slate-600 mb-3">No subjects configured for {className}.</p>
            <Button variant="secondary" size="sm" icon={Plus} onClick={add}>Add First Subject</Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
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
  const [saving, setSaving] = useState(false)
  const isOwner = role === 'Owner'
  const classOrder = draft.classOrder || DEFAULT_SETTINGS.classOrder

  const SECTIONS = [
    { id: 'School info', label: 'School info', icon: Building, admin: false },
    { id: 'Classes', label: 'Classes', icon: GraduationCap, admin: false },
    { id: 'Fees', label: 'Fees (per class)', icon: CircleDollarSign, admin: true },
    { id: 'Paper fund months', label: 'Paper fund & exam months', icon: Calendar, admin: true },
    { id: 'Discounts and No Fee', label: 'Discounts & No Fee', icon: Percent, admin: true },
    { id: 'Results', label: 'Results & subjects', icon: BookOpen, admin: true },
    { id: 'Numbering', label: 'Numbering rules', icon: Hash, admin: false },
    { id: 'Printing', label: 'Printing options', icon: Printer, admin: true },
    { id: 'Users and security', label: 'Users & security', icon: Shield, admin: true },
    { id: 'Backup', label: 'Backup & restore', icon: FileSpreadsheet, admin: false },
  ]

  const availableSections = SECTIONS.filter((s) => isOwner || s.admin).map((s) => s.id)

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
  const sectionChanged = (sec) => {
    const keys = keysBySection[sec] || []
    const dataChanged = keys.some((key) => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]))
    return dataChanged || (sec === 'Fees' && effectiveFromMonth !== baselineEffectiveMonth)
  }

  const currentChanged = sectionChanged(section)
  useEffect(() => onDirtyChange(currentChanged), [currentChanged, onDirtyChange])

  useEffect(() => {
    if (!currentChanged) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [currentChanged])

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
      setSaving(true)
      const subjectsByClass = draft.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass
      if (section === 'Results') {
        for (const [className, subjects] of Object.entries(subjectsByClass)) {
          const names = subjects.map((subject) => subject.subject.trim().toLowerCase())
          if (names.some((name) => !name) || new Set(names).size !== names.length) {
            throw new Error(`${className} needs a name for every subject, with no duplicate names.`)
          }
          if (subjects.some((subject) => !Number.isFinite(Number(subject.maxWritten)) || Number(subject.maxWritten) < 0 || !Number.isFinite(Number(subject.maxOral)) || Number(subject.maxOral) < 0)) {
            throw new Error(`${className} subject maximums must be zero or greater.`)
          }
        }
      }

      if (section === 'Backup') {
        if (restoreFile) {
          if (!window.confirm('Restoring replaces current students, bills, marks, payments, settings and history. Continue?')) {
            setSaving(false)
            return
          }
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
        setSaving(false)
        return
      }

      if (section === 'Fees') {
        const feeChanged = ['feeRates', 'paperFundRates', 'examFeeRates'].some(
          (k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k])
        )
        if (feeChanged) {
          if (!window.confirm(`Rate changes will apply to bills generated from ${effectiveFromMonth} onward. Existing bills will never be changed. Continue?`)) {
            setSaving(false)
            return
          }
        }
      }

      const keys = keysBySection[section].filter((key) => key !== 'effectiveFromMonth' && key !== 'feeRateHistory')
      const payload = Object.fromEntries(keys.map((key) => [key, draft[key]]))
      if (section === 'Fees') payload.effectiveFromMonth = effectiveFromMonth
      await dataAdapter.updateSettings(payload, role)
      await refresh()
      const next = { ...saved, ...payload, ...(section === 'Fees' ? { feeRateHistory: (await dataAdapter.getState()).settings.feeRateHistory } : {}) }
      setSaved(next)
      setDraft(next)
      flash('Settings saved successfully.')
    } catch (error) {
      flash(`Could not save settings: ${error.message}`, 'error')
    } finally {
      setSaving(false)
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
    if (currentChanged && !window.confirm('You have unsaved changes in this section. Leave without saving?')) return
    if (currentChanged) setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, saved[key]])) }))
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
    if (!value.newPassword || value.newPassword.length < 6) {
      flash('New password must be at least 6 characters long.', 'error')
      return
    }
    if (value.newPassword !== value.confirmPassword) {
      flash('The new passwords do not match.', 'error')
      return
    }
    try {
      await dataAdapter.changePassword({ targetRole, currentPassword: value.currentPassword, newPassword: value.newPassword })
      setPasswordDraft((current) => ({ ...current, [targetRole]: {} }))
      flash(`${targetRole} password changed successfully.`)
    } catch (error) {
      flash(`Could not change password: ${error.message}`, 'error')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Configure school profile, fee structures, exam subjects, and administrative preferences."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Settings' }]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        {/* Left Section Navigation */}
        <div className="lg:col-span-1">
          <Card className="p-2 space-y-1">
            {SECTIONS.filter((s) => isOwner || s.admin).map((item) => {
              const Icon = item.icon
              const isSelected = section === item.id
              const isDirty = sectionChanged(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => changeSection(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-bold transition-all duration-150 select-none text-left min-h-[44px] ${
                    isSelected
                      ? 'bg-[#1e3a8a] text-white shadow-sm'
                      : 'text-slate-700 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon size={18} className={isSelected ? 'text-amber-400' : 'text-slate-500'} />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {isDirty && (
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        isSelected ? 'bg-amber-400' : 'bg-amber-500 ring-2 ring-amber-200'
                      }`}
                      title="Unsaved changes"
                    />
                  )}
                </button>
              )
            })}
          </Card>
        </div>

        {/* Right Section Content */}
        <div className="lg:col-span-3">
          <Card>
            <CardHeader className="border-b border-slate-100 pb-4 mb-5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <CardTitle>{section}</CardTitle>
                  <CardDescription>
                    {section === 'School info' && 'Official school identity, contact details, and brand mark.'}
                    {section === 'Classes' && 'Ordered list of academic classes. Promotion follows this exact order.'}
                    {section === 'Fees' && 'Monthly tuition, paper fund, and examination charges by class.'}
                    {section === 'Paper fund months' && 'Select months in which the Paper Fund and Exam Fees are charged.'}
                    {section === 'Discounts and No Fee' && 'Automated sibling discount policies and special waiver categories.'}
                    {section === 'Results' && 'Grading bands, examination terms, and absent scoring policies.'}
                    {section === 'Numbering' && 'Registration and roll numbering formats.'}
                    {section === 'Printing' && 'Layout configurations for print stations and official slips.'}
                    {section === 'Users and security' && 'Security timeouts and role-based passwords.'}
                    {section === 'Backup' && 'Export and restore complete school archives.'}
                  </CardDescription>
                </div>
                {currentChanged && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                    <AlertCircle size={14} className="text-amber-700" /> Unsaved changes
                  </span>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-6">
              {section === 'School info' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input label="School name" value={draft.schoolName || ''} onChange={(e) => update('schoolName', e.target.value)} />
                  <Input label="Header text (on vouchers/cards)" value={draft.schoolHeaderText || ''} onChange={(e) => update('schoolHeaderText', e.target.value)} />
                  <Input label="Address" value={draft.schoolAddress || ''} onChange={(e) => update('schoolAddress', e.target.value)} />
                  <Input label="Phone" value={draft.schoolPhone || ''} onChange={(e) => update('schoolPhone', e.target.value)} />
                  <Input label="Session label" placeholder="e.g. 2026-27" value={draft.sessionLabel || ''} onChange={(e) => update('sessionLabel', e.target.value)} />
                  <Select label="Session start month" value={draft.sessionStartMonth || 'April'} onChange={(e) => update('sessionStartMonth', e.target.value)} options={MONTH_NAMES} />
                  <div className="md:col-span-2 space-y-2">
                    <label className="text-xs md:text-sm font-bold text-slate-700">School logo</label>
                    <div className="flex items-center gap-4">
                      {draft.logo ? (
                        <img src={draft.logo} alt="School logo preview" className="w-16 h-16 object-contain rounded-xl border border-slate-200 bg-white p-1" />
                      ) : (
                        <div className="w-16 h-16 rounded-xl border border-dashed border-slate-300 flex items-center justify-center text-slate-400 text-xs text-center">
                          No Logo
                        </div>
                      )}
                      <div className="flex-1">
                        <input
                          type="file"
                          accept="image/*"
                          className="text-sm file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                          onChange={(e) => loadLogo(e.target.files?.[0])}
                        />
                        <p className="text-xs text-slate-500 mt-1">PNG or JPEG up to 512px. Appears on headers, fee slips, and result cards.</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {section === 'Classes' && (
                <div className="space-y-4">
                  <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl text-xs md:text-sm text-blue-900 font-medium flex items-center gap-2">
                    <AlertCircle size={16} className="text-blue-700 shrink-0" />
                    <span>Promotion follows this order. The last class promotes to &ldquo;Passed Out&rdquo;.</span>
                  </div>

                  <div className="space-y-2">
                    {classOrder.map((name, index) => (
                      <div key={`${name}-${index}`} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200/90 hover:bg-slate-100/60 transition-colors">
                        <span className="font-bold text-slate-800 text-sm">
                          {index + 1}. {name}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={ArrowUp}
                            disabled={!index}
                            onClick={() => moveClass(index, -1)}
                            title="Move up"
                          >
                            Up
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={ArrowDown}
                            disabled={index === classOrder.length - 1}
                            onClick={() => moveClass(index, 1)}
                            title="Move down"
                          >
                            Down
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <Button
                    variant="secondary"
                    icon={Plus}
                    onClick={() => {
                      const newName = window.prompt('Enter new class name:')
                      if (newName?.trim()) update('classOrder', [...classOrder, newName.trim()])
                    }}
                  >
                    Add Class
                  </Button>
                </div>
              )}

              {section === 'Fees' && (
                <div className="space-y-6">
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs md:text-sm text-amber-900">
                    <strong>Note:</strong> Rate changes apply to bills generated from the effective month onward. Existing bills already generated are never altered.
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs md:text-sm font-bold text-slate-700">Effective from month</label>
                      <input
                        type="month"
                        value={effectiveFromMonth}
                        onChange={(e) => setEffectiveFromMonth(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs md:text-sm font-bold text-slate-700">Set same value for all classes</label>
                      <div className="flex items-center gap-2">
                        <div className="w-36 shrink-0">
                          <Select
                            value={sameFeeType}
                            onChange={(e) => setSameFeeType(e.target.value)}
                            options={[
                              { value: 'feeRates', label: 'Monthly tuition' },
                              { value: 'paperFundRates', label: 'Paper fund' },
                              { value: 'examFeeRates', label: 'Exam fee' },
                            ]}
                          />
                        </div>
                        <div className="flex-1">
                          <NumberField
                            placeholder="Amount (Rs.)"
                            value={sameTuition}
                            onChange={(e) => setSameTuition(e.target.value)}
                          />
                        </div>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (/^\d+$/.test(sameTuition)) {
                              update(sameFeeType, Object.fromEntries(classOrder.map((name) => [name, Number(sameTuition)])))
                              setSameTuition('')
                            }
                          }}
                        >
                          Apply
                        </Button>
                      </div>
                    </div>
                  </div>

                  <DataTable>
                    <TableHead>
                      <TableRow>
                        <TableHeaderCell>Class</TableHeaderCell>
                        <TableHeaderCell>Monthly Tuition</TableHeaderCell>
                        <TableHeaderCell>Paper Fund</TableHeaderCell>
                        <TableHeaderCell>Exam Fee</TableHeaderCell>
                        <TableHeaderCell>Copy From</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {classOrder.map((name, i) => (
                        <TableRow key={name} isZebra={i % 2 === 1}>
                          <TableCell className="font-bold text-slate-800">{name}</TableCell>
                          {[
                            ['feeRates', 1200],
                            ['paperFundRates', 500],
                            ['examFeeRates', 0],
                          ].map(([key, fallback]) => (
                            <TableCell key={key} className="w-36">
                              <NumberField
                                aria-label={`${name} ${key}`}
                                value={draft[key]?.[name] ?? fallback}
                                onChange={(e) => update(key, { ...draft[key], [name]: Number(e.target.value || 0) })}
                              />
                            </TableCell>
                          ))}
                          <TableCell className="w-48">
                            <div className="flex items-center gap-1.5">
                              <Select
                                value={copyClass}
                                onChange={(e) => setCopyClass(e.target.value)}
                              >
                                <option value="">Select...</option>
                                {classOrder.filter((c) => c !== name).map((c) => (
                                  <option key={c} value={c}>{c}</option>
                                ))}
                              </Select>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  if (copyClass) {
                                    for (const k of ['feeRates', 'paperFundRates', 'examFeeRates']) {
                                      update(k, { ...draft[k], [name]: draft[k]?.[copyClass] ?? 0 })
                                    }
                                  }
                                }}
                              >
                                Copy
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </DataTable>
                </div>
              )}

              {section === 'Paper fund months' && (
                <div className="space-y-6">
                  {[
                    ['paperFundMonths', 'Paper Fund Months', 'Paper fund charges apply to bills generated in ticked months (usually 3 per session).'],
                    ['examFeeMonths', 'Exam Fee Months', 'Exam fee charges apply to bills generated in ticked months.'],
                  ].map(([key, title, subtitle]) => (
                    <div key={key} className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                      <div>
                        <h4 className="text-sm font-extrabold text-slate-900">{title}</h4>
                        <p className="text-xs text-slate-500">{subtitle}</p>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {MONTH_NAMES.map((name) => (
                          <Checkbox
                            key={name}
                            label={name}
                            checked={(draft[key] || []).includes(name)}
                            onChange={() => toggleMonth(key, name)}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {section === 'Discounts and No Fee' && (
                <div className="space-y-5">
                  <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-4">
                    <Switch
                      label="Sibling discount enabled"
                      checked={draft.siblingDiscountEnabled}
                      onChange={(checked) => update('siblingDiscountEnabled', checked)}
                    />
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                      <NumberField
                        label="Child receiving discount"
                        helperText="By admission order (default: 3 for 3rd child)"
                        value={draft.siblingDiscountChild}
                        onChange={(e) => update('siblingDiscountChild', Number(e.target.value || 1))}
                      />
                      <NumberField
                        label="Discount percentage (%)"
                        helperText="Applies strictly to tuition fee"
                        value={draft.siblingDiscountPercent}
                        onChange={(e) => update('siblingDiscountPercent', Number(e.target.value || 0))}
                      />
                      <NumberField
                        label="Maximum allowed discount (%)"
                        helperText="Cap across all concessions"
                        value={draft.maxDiscountPercent}
                        onChange={(e) => update('maxDiscountPercent', Number(e.target.value || 0))}
                      />
                    </div>
                  </div>

                  <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">No Fee Statuses</h4>
                      <p className="text-xs text-slate-500">Students with these categories receive 100% fee waiver (no tuition, paper fund, or exam fee).</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      {['Orphan', 'Staff Child'].map((name) => (
                        <Checkbox
                          key={name}
                          label={name}
                          checked={draft.noFeeStatuses.includes(name)}
                          onChange={(checked) =>
                            update(
                              'noFeeStatuses',
                              checked
                                ? [...draft.noFeeStatuses, name]
                                : draft.noFeeStatuses.filter((s) => s !== name)
                            )
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 italic">Notice: No late fee or punitive fine is charged anywhere in the system.</p>
                </div>
              )}

              {section === 'Results' && (
                <div className="space-y-6">
                  <SubjectsConfigEditor
                    classNames={classOrder}
                    subjectsByClass={draft.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass}
                    onChange={(val) => update('subjectsByClass', val)}
                    flash={flash}
                  />

                  <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-4">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">Grade Bands & Evaluation Rules</h4>
                      <p className="text-xs text-slate-500">Configure minimum percentages for each academic grade.</p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                      {draft.grades.map((grade, index) => (
                        <div key={index} className="p-3 bg-white border border-slate-200 rounded-xl space-y-2">
                          <Input
                            label="Grade"
                            value={grade.grade}
                            onChange={(e) =>
                              update(
                                'grades',
                                draft.grades.map((item, row) => (row === index ? { ...item, grade: e.target.value } : item))
                              )
                            }
                          />
                          <NumberField
                            label="From %"
                            allowDecimal
                            value={grade.minimum}
                            onChange={(e) =>
                              update(
                                'grades',
                                draft.grades.map((item, row) =>
                                  row === index ? { ...item, minimum: Number(e.target.value || 0) } : item
                                )
                              )
                            }
                          />
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                      <NumberField
                        label="Pass percentage (%)"
                        allowDecimal
                        value={draft.passPercentage}
                        onChange={(e) => update('passPercentage', Number(e.target.value || 0))}
                      />
                      <Input
                        label="Term names (comma-separated)"
                        value={draft.termNames.join(', ')}
                        onChange={(e) => update('termNames', e.target.value.split(',').map((name) => name.trim()).filter(Boolean))}
                      />
                      <Select
                        label="Absent subject counts as"
                        value={draft.absentRule}
                        onChange={(e) => update('absentRule', e.target.value)}
                        options={[
                          { value: 'zero', label: '0 marks (included in total)' },
                          { value: 'excluded', label: 'Excluded from total' },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              )}

              {section === 'Numbering' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Select
                    label="Reg. No. format"
                    value={draft.regNoFormat}
                    onChange={(e) => update('regNoFormat', e.target.value)}
                    options={[
                      { value: 'year2-serial3', label: 'Year prefix + 3-digit serial (e.g. 26001)' },
                    ]}
                  />
                  <Select
                    label="Roll No. rule"
                    value={draft.rollNoRule}
                    onChange={(e) => update('rollNoRule', e.target.value)}
                    options={[
                      { value: 'next-in-class', label: 'Next sequential number within class' },
                    ]}
                  />
                  <Input
                    label="Family ID format"
                    value={draft.familyIdFormat}
                    onChange={(e) => update('familyIdFormat', e.target.value)}
                    helperText="Default: F#### (e.g. F0001)"
                  />
                  <NumberField
                    label="Receipt No. starting counter"
                    value={draft.receiptCounter}
                    onChange={(e) => update('receiptCounter', Number(e.target.value || 1))}
                    helperText="Auto-increments with each generated bill"
                  />
                </div>
              )}

              {section === 'Printing' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <Select
                      label="Fee slips per A4 page"
                      value={draft.slipsPerPage}
                      onChange={(e) => update('slipsPerPage', Number(e.target.value))}
                      options={[
                        { value: 2, label: '2 slips per page' },
                        { value: 4, label: '4 slips per page (default)' },
                        { value: 6, label: '6 slips per page' },
                      ]}
                    />
                    <Select
                      label="Result cards per A4 page"
                      value={draft.resultCardsPerPage}
                      onChange={(e) => update('resultCardsPerPage', Number(e.target.value))}
                      options={[
                        { value: 1, label: '1 card per page (full page)' },
                        { value: 2, label: '2 cards per page' },
                      ]}
                    />
                    <NumberField
                      label="Default due date (day of month)"
                      value={draft.dueDateDay}
                      onChange={(e) => update('dueDateDay', Number(e.target.value || 10))}
                      helperText="e.g. 10th of every month"
                    />
                  </div>

                  <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                    <Switch
                      label="Show Urdu note on fee slips"
                      checked={draft.showUrduSlipNote}
                      onChange={(checked) => update('showUrduSlipNote', checked)}
                    />
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs md:text-sm font-bold text-slate-700">Urdu slip note text</label>
                      <textarea
                        dir="rtl"
                        value={draft.urduSlipNote}
                        onChange={(e) => update('urduSlipNote', e.target.value)}
                        rows="3"
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-base font-urdu focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                </div>
              )}

              {section === 'Users and security' && (
                <div className="space-y-6">
                  {isOwner && (
                    <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl max-w-sm">
                      <NumberField
                        label="Session timeout (minutes)"
                        value={draft.sessionTimeoutMinutes}
                        onChange={(e) => update('sessionTimeoutMinutes', Number(e.target.value || 1))}
                        helperText="Automatically sign out after inactivity"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {(isOwner ? ['Owner', 'Admin'] : ['Admin']).map((targetRole) => (
                      <div key={targetRole} className="p-5 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-4">
                        <div className="flex items-center gap-2">
                          <Key size={18} className="text-slate-600" />
                          <h4 className="text-sm font-extrabold text-slate-900">Change {targetRole} Password</h4>
                        </div>
                        <div className="space-y-3">
                          {targetRole === role && (
                            <Input
                              type="password"
                              label="Current password"
                              autoComplete="current-password"
                              value={passwordDraft[targetRole]?.currentPassword || ''}
                              onChange={(e) =>
                                setPasswordDraft((curr) => ({
                                  ...curr,
                                  [targetRole]: { ...curr[targetRole], currentPassword: e.target.value },
                                }))
                              }
                            />
                          )}
                          <Input
                            type="password"
                            label="New password"
                            autoComplete="new-password"
                            value={passwordDraft[targetRole]?.newPassword || ''}
                            onChange={(e) =>
                              setPasswordDraft((curr) => ({
                                ...curr,
                                [targetRole]: { ...curr[targetRole], newPassword: e.target.value },
                              }))
                            }
                          />
                          <Input
                            type="password"
                            label="Confirm new password"
                            autoComplete="new-password"
                            value={passwordDraft[targetRole]?.confirmPassword || ''}
                            onChange={(e) =>
                              setPasswordDraft((curr) => ({
                                ...curr,
                                [targetRole]: { ...curr[targetRole], confirmPassword: e.target.value },
                              }))
                            }
                          />
                          <Button
                            variant="secondary"
                            onClick={() => savePassword(targetRole)}
                          >
                            Update {targetRole} Password
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {section === 'Backup' && (
                <div className="space-y-5">
                  <div className="p-5 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                    <h4 className="text-sm font-extrabold text-slate-900">Download Complete Archive</h4>
                    <p className="text-xs text-slate-500">
                      Creates an Excel workbook containing all student records, fee registers, historical bills, marks entries, system settings, and audit logs.
                    </p>
                    <Button
                      variant="primary"
                      icon={Download}
                      onClick={save}
                    >
                      Excel Backup Now
                    </Button>
                  </div>

                  {isOwner && (
                    <div className="p-5 bg-rose-50/50 border border-rose-200 rounded-2xl space-y-3">
                      <h4 className="text-sm font-extrabold text-rose-900">Restore System Backup (Owner Only)</h4>
                      <p className="text-xs text-rose-700">
                        Restoring replaces all current students, bills, marks, payments, and settings with the archive data.
                      </p>
                      <input
                        type="file"
                        accept=".xlsx,.json,application/json"
                        className="text-sm file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-rose-100 file:text-rose-800 hover:file:bg-rose-200"
                        onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
                      />
                      {restoreFile && (
                        <div className="pt-2">
                          <Button
                            variant="danger"
                            icon={RefreshCw}
                            onClick={save}
                          >
                            Restore Archive ({restoreFile.name})
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>

            <CardFooter className="flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                icon={RotateCcw}
                onClick={reset}
              >
                Reset to Defaults
              </Button>
              <div className="flex items-center gap-2">
                {currentChanged && (
                  <span className="text-xs text-amber-700 font-semibold hidden sm:inline">
                    You have unsaved changes
                  </span>
                )}
                {section !== 'Backup' && (
                  <Button
                    variant="primary"
                    icon={Save}
                    loading={saving}
                    disabled={!currentChanged}
                    onClick={save}
                  >
                    Save Settings
                  </Button>
                )}
              </div>
            </CardFooter>
          </Card>
        </div>
      </div>
    </div>
  )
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

export default App
