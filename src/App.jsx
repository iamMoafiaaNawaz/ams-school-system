import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  Activity, AlertCircle, ArrowDownToLine, BarChart3, BookOpen, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  CircleDollarSign, ClipboardList, Database, Download, Eye, EyeOff, GraduationCap, Home, Key, Layers, Lock, LogOut, Menu, Plus, Printer,
  Save, School, Search, Settings, Shield, Upload, Users, WalletCards, X,
} from 'lucide-react'
import { assignMissingFamilyIds, dataAdapter, parseWorkbook } from './data/adapter.js'
import { calculateClassResults, calculateFamilyBills, calculateStudentBill, DEFAULT_FEE_RATES, DEFAULT_SETTINGS, SCHOOL_CLASSES } from './lib/fees.js'
import ToastViewport from './ToastViewport.jsx'

function NumberField({ value, onChange, min, max, step = 'any', decimal = false, className = '', onKeyDown, onWheel, ...props }) {
  const handleChange = (event) => {
    const next = event.target.value
    if (next === '') {
      onChange?.(event)
      return
    }
    if (!decimal && /[^\d]/.test(next)) return
    if (decimal && !/^\d*\.?\d*$/.test(next)) return
    onChange?.(event)
  }

  return (
    <input
      {...props}
      type="text"
      inputMode={decimal ? 'decimal' : 'numeric'}
      className={className}
      value={value}
      onChange={handleChange}
      onWheel={(event) => {
        event.currentTarget.blur()
        event.preventDefault()
        onWheel?.(event)
      }}
      onKeyDown={(event) => {
        if (['ArrowUp', 'ArrowDown', 'e', 'E', '+', '-'].includes(event.key)) {
          event.preventDefault()
          return
        }
        onKeyDown?.(event)
      }}
      min={min}
      max={max}
      step={step}
    />
  )
}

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
  const [role, setRole] = useState('')
  const [username, setUsername] = useState('School Administrator')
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

  const refresh = async () => {
    const next = await dataAdapter.getState()
    setState(next)
    return next
  }
  const allStudents = state?.students || []
  const activeStudents = allStudents.filter((student) => (student.status || 'Active') === 'Active')
  const configuredClasses = state?.settings?.classes || SCHOOL_CLASSES
  const classes = useMemo(() => ['All Classes', ...new Set([...configuredClasses, ...allStudents.map((student) => student.className)].filter(Boolean))], [configuredClasses, allStudents])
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
      month: month.split(' ')[0],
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
  const billFor = (student) => currentBills.get(String(student.id)) || currentBills.get(String(student.regNo)) || calculateStudentBill(student, { month: month.split(' ')[0], feeRates: state?.settings?.feeRates })
  const expected = visibleStudents.reduce((sum, student) => sum + billFor(student).totalPayable, 0)
  const receivedTotal = visibleStudents.reduce((sum, student) => sum + Number(billFor(student).received || 0), 0)
  const waived = visibleStudents.filter((student) => billFor(student).noFee).length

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

  if (!state) return <div className="loading-screen"><img src="/ams_logo.png" alt="AMS Model School" />{loadError ? <div className="loading-error" role="alert"><p>Could not open the school register: {loadError}</p><button className="primary-button" onClick={() => { setLoadError(''); setLoadAttempt((attempt) => attempt + 1) }}>Try again</button></div> : <p>Opening your school register…</p>}</div>
  if (!role) return <Login
    onLogin={async (selectedRole, name, password) => {
      try {
        const account = await dataAdapter.login(name, password, selectedRole)
        setRole(account.role)
        setUsername(account.name)
        await refresh()
      } catch (error) {
        throw new Error(error.message)
      }
    }}
    onSetupLocalAuth={async (ownerPassword, adminPassword) => {
      if (import.meta.env.VITE_DATA_MODE === 'sheets') return
      await dataAdapter.setLocalAuth({ Owner: ownerPassword, Admin: adminPassword })
      const account = await dataAdapter.login('School Owner', ownerPassword, 'Owner')
      setRole(account.role)
      setUsername(account.name)
      await refresh()
    }}
  />

  const visibleNavigation = NAVIGATION.filter(([label]) => !(label === 'History' && role !== 'Owner'))
  const openProfile = (student) => { setSelectedStudent(student); setPage('Student Profile') }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block"><img src="/ams_logo.png" alt="AMS logo" /><span>AMS Model School<small>Student management</small></span></div>
        <nav>{visibleNavigation.map(([label, Icon]) => <button className={page === label ? 'nav-link active' : 'nav-link'} key={label} onClick={() => { setPage(label); setImportRows(null) }}><Icon size={19} />{label}</button>)}</nav>
        <div className="sidebar-bottom"><span className="role-pill"><Shield size={15} />{role} access</span><button className="nav-link" onClick={() => setRole('')}><LogOut size={18} />Sign out</button></div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}><Menu /></button>
          <img className="mobile-logo" src="/ams_logo.png" alt="" />
          <div className="top-brand"><img src="/ams_logo.png" alt="" /><strong>AMS Model School</strong></div>
          <div className="top-search"><Search size={19} /><input placeholder="Search name, Reg. No. or family…" value={query} onChange={(event) => { setQuery(event.target.value); if (event.target.value) setPage('Students') }} /><kbd>⌘ K</kbd></div>
          <div className="top-actions"><button className="backup-button" onClick={downloadBackup}><ArrowDownToLine size={18} /><span>Excel Backup</span></button><span className="top-divider" /><span className="user-avatar">{username[0]}</span><span className="user-label">{username}<small>{role}</small></span></div>
        </header>
        {mobileMenuOpen && <div className="mobile-menu-panel">{visibleNavigation.map(([label, Icon]) => <button key={label} onClick={() => { setPage(label); setMobileMenuOpen(false) }}><Icon size={17} />{label}</button>)}</div>}
        {(offline || queuedWrites > 0) && <div className="offline-banner">{offline ? 'You’re offline — your school data is safely stored on this device.' : `Internet restored — syncing ${queuedWrites} saved change${queuedWrites === 1 ? '' : 's'}…`}</div>}
        <ToastViewport toasts={toasts} onClose={dismissToast} />
        <main className={`page-content${toasts.length ? ' has-toasts' : ''}`} style={toasts.length ? { '--toast-count': Math.min(toasts.length, 5) } : undefined}>
          <div className="page-heading"><div><div className="eyebrow">AMS MODEL SCHOOL <span>/</span> SCHOOL OFFICE</div><h1>{page === 'Student Profile' && selectedStudent ? selectedStudent.name : page}</h1><p>{PAGE_DESCRIPTIONS[page] || PAGE_DESCRIPTIONS.Dashboard}</p></div>
            {page === 'Students' && <button className="primary-button" onClick={() => setShowAdmission(true)}><Plus size={18} />Add student</button>}
            {page === 'Students' && <button className="secondary-button" onClick={() => setPage('Excel Import')}><Upload size={18} />Import Excel</button>}
            {page === 'Results' && <button className="secondary-button" onClick={() => setPage('Settings')}>Manage class subjects</button>}
            {page === 'Student Profile' && selectedStudent && <button className="secondary-button" onClick={() => setEditingStudent(selectedStudent)}>Edit student</button>}
            {page === 'Student Profile' && selectedStudent && <button className="secondary-button" onClick={() => changeStudentStatus(selectedStudent, selectedStudent.status === 'Passed Out' ? 'Active' : 'Passed Out')}>{selectedStudent.status === 'Passed Out' ? 'Return to active' : 'Mark Passed Out'}</button>}
            {page === 'Student Profile' && selectedStudent && <button className="secondary-button" onClick={() => changeStudentStatus(selectedStudent, 'Left School')}>Mark Left School</button>}
            {page === 'Student Profile' && selectedStudent && role === 'Owner' && <button className="danger-button" onClick={() => deleteStudent(selectedStudent)}>Delete student</button>}
          </div>
          {page === 'Dashboard' && <Dashboard students={activeStudents} bills={currentBills} expected={expected} received={receivedTotal} waived={waived} onNavigate={setPage} onAdd={() => setShowAdmission(true)} onSearch={() => document.querySelector('.top-search input')?.focus()} />}
          {page === 'Students' && <StudentsPage students={visibleStudentRecords} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} onProfile={openProfile} onNavigate={setPage} onAdd={() => setShowAdmission(true)} />}
          {page === 'Student Profile' && selectedStudent && <ProfilePage student={selectedStudent} state={state} month={month} onPreview={setPreview} onBack={() => setPage('Students')} />}
          {page === 'Fee Register' && <FeeRegister students={visibleStudents} allStudents={activeStudents} state={state} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onSave={save} onSetReceived={setReceived} expanded={expandedFamilies} setExpanded={setExpandedFamilies} />}
          {page === 'Bills & Print' && <BillsPage students={visibleStudents} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onMakeBills={makeBills} onPreview={setPreview} />}
          {page === 'Results' && <ResultsPage students={visibleStudents} state={state} onSave={save} onPreview={setPreview} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} flash={flash} />}
          {page === 'Promotion' && <PromotionPage students={activeStudents} state={state} onSave={save} refresh={refresh} flash={flash} />}
          {page === 'Reports' && <ReportsPage students={activeStudents} bills={currentBills} payments={state.payments || []} month={month} setMonth={setMonth} onPreview={setPreview} />}
          {page === 'History' && role === 'Owner' && <HistoryPage history={state.history || []} />}
          {page === 'Settings' && <SettingsPage state={state} refresh={refresh} flash={flash} role={role} onNavigate={setPage} onBackup={downloadBackup} />}
          {page === 'Excel Import' && <ImportPage imported={importRows} errors={importErrors} onFile={handleExcelFile} onImport={importWorkbook} onFixFamilies={fixMissingFamilies} />}
          <button className="help-button no-print" title={`Help for ${page}`} onClick={() => flash(`${PAGE_DESCRIPTIONS[page] || 'Choose a school task from the menu.'} If you need help, contact the school Owner.`)}> ? <span>Help</span></button>
        </main>
      </div>
      {showAdmission && <AdmissionModal students={activeStudents} onClose={() => setShowAdmission(false)} onSubmit={addStudent} />}
      {editingStudent && <AdmissionModal key={editingStudent.id} students={activeStudents} initialStudent={editingStudent} title="Edit student" submitLabel="Save changes" onClose={() => setEditingStudent(null)} onSubmit={editStudent} />}
      {preview && <PrintPreview preview={preview} students={activeStudents} state={state} month={month} onClose={() => setPreview(null)} />}
      <nav className="mobile-tabs">{[['Dashboard', Home], ['Students', Users], ['Fee Register', CircleDollarSign], ['Bills & Print', Printer]].map(([label, Icon]) => <button key={label} className={tab === label ? 'selected' : ''} onClick={() => { setTab(label); setPage(label) }}><Icon size={19} /><span>{label === 'Fee Register' ? 'Fees' : label.split(' ')[0]}</span></button>)}</nav>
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
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

function Login({ onLogin, onSetupLocalAuth }) {
  const requiresSetup = import.meta.env.VITE_DATA_MODE !== 'sheets' && !dataAdapter.isLocalAuthConfigured()
  const [name, setName] = useState('School Administrator')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('Admin')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    if (requiresSetup) {
      if (!ownerPassword.trim() || !adminPassword.trim()) {
        setError('Set both the Owner and Admin passwords before continuing.')
        return
      }
      try {
        await onSetupLocalAuth(ownerPassword, adminPassword)
      } catch (loginError) {
        setError(loginError.message)
      }
      return
    }
    if (!password.trim()) {
      setError('Enter your password to open the school office.')
      return
    }
    try {
      await onLogin(role, name.trim() || role, password)
    } catch (loginError) {
      setError(loginError.message)
    }
  }

  return (
    <div className="login-page">
      <div className="login-decoration decoration-one" />
      <div className="login-decoration decoration-two" />
      <div className="login-card">
        <img src="/ams_logo.png" alt="AMS Model School logo" />
        <div className="eyebrow">SCHOOL OFFICE</div>
        <h1>{requiresSetup ? 'Set up school passwords' : 'Welcome back'}</h1>
        <p>
          {requiresSetup
            ? 'First-time setup: configure initial Owner and Admin credentials for this school office.'
            : 'Sign in to access student management, fees, and results.'}
        </p>

        <form onSubmit={submit}>
          {requiresSetup ? (
            <>
              <label>
                Owner password
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={ownerPassword}
                    placeholder="Set owner password"
                    className="w-full pr-10"
                    onChange={(event) => {
                      setOwnerPassword(event.target.value)
                      setError('')
                    }}
                  />
                  <button
                    type="button"
                    className="absolute right-3 text-slate-400 hover:text-slate-600"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <small className="field-hint">Full access: settings, deletions, and owner history.</small>
              </label>

              <label>
                Admin password
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={adminPassword}
                    placeholder="Set admin password"
                    className="w-full pr-10"
                    onChange={(event) => {
                      setAdminPassword(event.target.value)
                      setError('')
                    }}
                  />
                </div>
                <small className="field-hint">Day-to-day office access: admissions, register, vouchers, marks.</small>
              </label>
            </>
          ) : (
            <>
              <label>
                Your name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Enter your name"
                />
              </label>

              <label>
                Your role
                <select value={role} onChange={(event) => setRole(event.target.value)}>
                  <option value="Admin">Admin (School Office)</option>
                  <option value="Owner">Owner (Full Administration)</option>
                </select>
                <small className="field-hint">
                  {role === 'Owner'
                    ? 'Owner mode grants access to school settings, permanent deletions, and audit logs.'
                    : 'Admin mode grants access to admissions, daily registers, print vouchers, and results.'}
                </small>
              </label>

              <label>
                Password
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    placeholder="Enter your password"
                    className="w-full pr-10"
                    onChange={(event) => {
                      setPassword(event.target.value)
                      setError('')
                    }}
                  />
                  <button
                    type="button"
                    className="absolute right-3 text-slate-400 hover:text-slate-600"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>
            </>
          )}

          {error && (
            <div className={`form-error ${error.includes('locked') ? 'border-amber-400 bg-amber-50 text-amber-900' : ''}`} role="alert">
              <strong>{error.includes('locked') ? '⚠️ Account Locked: ' : ''}</strong>
              {error}
            </div>
          )}

          <button className="primary-button login-submit">
            {requiresSetup ? 'Save passwords & open office' : 'Open school office'}{' '}
            <ChevronRight size={18} />
          </button>
        </form>

        <div className="login-secure">
          <Shield size={15} />
          Your student records stay private, local, and secure.
        </div>
      </div>
      <span className="login-footer">AMS MODEL SCHOOL · SCHOOL MANAGEMENT</span>
    </div>
  )
}

function Dashboard({ students, bills, expected, received, waived, onNavigate, onAdd, onSearch }) {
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
  return <div className="dashboard-content"><section className="welcome-banner"><div><span className="welcome-label">YOUR SCHOOL, AT A GLANCE</span><h2>A great day to make a difference.</h2><p>Welcome back. Your school office is ready to go.</p><button onClick={() => onNavigate('Students')}>View student register <ChevronRight size={17} /></button></div><div className="welcome-art"><img src="/ams_logo.png" alt="" /><span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✳</span><span className="art-spark spark-three">✦</span></div><div className="welcome-index">01 <span>/ 04</span></div></section>
    <div className="section-title"><div><h2>Your school today</h2><p>A clear picture of how things are going.</p></div><span className="update-tag"><span /> LIVE SNAPSHOT</span></div>
    <section className="stat-grid">{cardData.map(({ title, value, foot, icon: Icon, accent }) => <article className="stat-card" key={title}><div className={`stat-icon ${accent}`}><Icon size={19} /></div><span className="stat-label">{title}</span><strong>{value}</strong><small>{foot}</small></article>)}</section>
    <section className="quick-section"><div className="section-title"><div><h2>What would you like to do?</h2><p>Your everyday school tasks, all in one place.</p></div></div><div className="quick-grid">{quickActions.map(({ title, text, icon: Icon, onClick, className }) => <button className={`quick-card ${className}`} key={title} onClick={onClick}><div className="quick-icon"><Icon size={20} /></div><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={18} className="quick-chevron" /></button>)}</div></section>
    <div className="dashboard-bottom"><section className="panel latest-panel"><div className="panel-heading"><div><h3>Recently enrolled</h3><p>The latest students added to your register.</p></div><button onClick={() => onNavigate('Students')}>View all <ChevronRight size={15} /></button></div><div className="recent-list">{students.slice(-5).reverse().map((student) => <div className="recent-row" key={student.id}><img src={student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{student.name}</strong><small>{student.fatherName || 'Family'} · Reg. {student.regNo}</small></span><span className="class-tag">{student.className || '—'}</span></div>)}</div></section><section className="panel welcome-side"><div className="side-top"><div className="side-icon"><GraduationCap size={21} /></div><span>THE AMS PROMISE</span></div><h3>Good records.<br />Brighter futures.</h3><p>Keep admissions, fees and results together in one easy-to-use school register.</p><button onClick={() => onNavigate('Students')}>Explore your students <ChevronRight size={16} /></button><span className="side-number">AMS</span></section></div>
    <div className="waived-note"><span className="waived-dot" />{waived} students currently have No Fee status</div>
  </div>
}

function StudentsPage({ students, classes, classFilter, setClassFilter, onProfile, onNavigate, onAdd }) {
  const [sort, setSort] = useState('name')
  const [sortDir, setSortDir] = useState('asc')
  const [statusFilter, setStatusFilter] = useState('Active')
  const [viewMode, setViewMode] = useState('overview')

  const filteredStudents = students.filter((student) =>
    statusFilter === 'All statuses' || (student.status || 'Active') === statusFilter,
  )

  const handleSort = (key) => {
    if (sort === key) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'))
    } else {
      setSort(key)
      setSortDir('asc')
    }
  }

  const sorted = [...filteredStudents].sort((a, b) => {
    let cmp = 0
    const valA = a[sort]
    const valB = b[sort]
    if (typeof valA === 'number' || typeof valB === 'number') {
      cmp = (Number(valA) || 0) - (Number(valB) || 0)
    } else {
      cmp = String(valA || '').localeCompare(String(valB || ''), undefined, { numeric: true })
    }
    return sortDir === 'asc' ? cmp : -cmp
  })

  const overviewHeaders = [
    ['name', 'Student name'],
    ['regNo', 'Reg. No.'],
    ['fatherName', 'Father / family'],
    ['className', 'Class'],
    ['familyId', 'Family ID'],
  ]

  const feeEntryHeaders = [
    ['name', 'Student name'],
    ['regNo', 'Reg. No.'],
    ['className', 'Class'],
    ['classFee', 'Class Fee'],
    ['discountPercent', '% Discount'],
    ['discountedFee', 'Discounted Fee'],
    ['paperFund', 'Paper Fund'],
    ['other', 'Other'],
    ['finalFee', 'Final Fee'],
  ]

  return (
    <section className="panel grid-panel">
      <div className="grid-toolbar">
        <div className="filter-group">
          <label>View</label>
          <select value={viewMode} onChange={(event) => setViewMode(event.target.value)}>
            <option value="overview">Overview</option>
            <option value="feeEntry">Fee Entry (Excel)</option>
          </select>
        </div>
        <div className="filter-group">
          <label>Class</label>
          <select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
            {classes.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label>Status</label>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option>Active</option>
            <option>Passed Out</option>
            <option>Left School</option>
            <option>All statuses</option>
          </select>
        </div>
        <span className="result-count">{filteredStudents.length} students</span>
        <button className="secondary-button compact-button" onClick={() => onNavigate('Excel Import')}>
          <Upload size={16} />Import Excel
        </button>
      </div>

      {viewMode === 'feeEntry' && (
        <div className="waived-note mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="waived-dot" />
            <span><strong>Excel Fee Entry:</strong> Class Fee − Discount + Paper Fund + Other = Final Fee (matching original workbook)</span>
          </div>
          <span className="text-xs text-slate-500">Double-click row to open profile</span>
        </div>
      )}

      {filteredStudents.length ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {(viewMode === 'overview' ? overviewHeaders : feeEntryHeaders).map(([key, title]) => (
                  <th key={key} onClick={() => handleSort(key)} className="cursor-pointer select-none">
                    <span className="inline-flex items-center gap-1">
                      {title}
                      <ChevronDown size={13} className={sort === key && sortDir === 'desc' ? 'rotate-180 transition-transform' : 'transition-transform'} />
                    </span>
                  </th>
                ))}
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((student) => {
                const discFee = student.discountedFee ?? Math.max(0, Number(student.classFee || 0) - Math.round(Number(student.classFee || 0) * Number(student.discountPercent || 0) / 100))
                const finalAmt = student.finalFee ?? (discFee + Number(student.paperFund || 0) + Number(student.other || 0))
                const avatar = student.photoLink || (student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg')
                return (
                  <tr key={student.id} onDoubleClick={() => onProfile(student)}>
                    <td>
                      <button className="student-name-link" onClick={() => onProfile(student)}>
                        <img src={avatar} alt="" />
                        <span>
                          {student.name}
                          <small>Reg. No. {student.regNo}{viewMode === 'feeEntry' && student.familyId ? ` · ${student.familyId}` : ''}</small>
                        </span>
                      </button>
                    </td>
                    <td className="mono-cell">{student.regNo}</td>
                    {viewMode === 'overview' ? (
                      <>
                        <td>{student.fatherName || '—'}</td>
                        <td><span className="class-tag">{student.className || '—'}</span></td>
                        <td className="mono-cell">{student.familyId || '—'}</td>
                      </>
                    ) : (
                      <>
                        <td><span className="class-tag">{student.className || '—'}</span></td>
                        <td className="font-medium">{formatMoney(student.classFee || 0)}</td>
                        <td>
                          {student.discountPercent ? (
                            <span className="text-amber-700 font-semibold">{student.discountPercent}%</span>
                          ) : (
                            '0%'
                          )}
                        </td>
                        <td className="font-medium">{formatMoney(discFee)}</td>
                        <td>{formatMoney(student.paperFund || 0)}</td>
                        <td>{formatMoney(student.other || 0)}</td>
                        <td className="strong-cell font-bold text-blue-900">{formatMoney(finalAmt)}</td>
                      </>
                    )}
                    <td>
                      <span className={`status-chip ${(student.status || 'Active') === 'Active' ? (student.exemptionStatus ? 'status-no-fee' : 'status-paid') : 'status-no-fee'}`}>
                        {student.exemptionStatus || student.status || 'Active'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No students found" message="Try a different search or status, or add a new student." action="Add student" onClick={onAdd} />
      )}
    </section>
  )
}


function AdmissionModal({ students, onClose, onSubmit, initialStudent = null, title = 'New admission', submitLabel = 'Add student' }) {
  const [form, setForm] = useState(() => initialStudent
    ? { ...initialStudent, discountPercent: Number(initialStudent.discountPercent || 0) }
    : { name: '', regNo: '', sex: 'Male', fatherName: '', className: 'Nursery', rollNo: '', exemptionStatus: '', discountPercent: 0 })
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
  return <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="modal-card admission-card"><div className="modal-heading"><div><span className="eyebrow">STUDENT REGISTER</span><h2>{title}</h2><p>{initialStudent ? 'Update student details. The registration number cannot be changed.' : 'Enter the student details to add them to your register.'}</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button></div><form onSubmit={submit}><div className="form-grid"><label>Student name *<input required name="name" value={form.name} onChange={update} placeholder="Full name" /></label><label>Reg. No. *<input required name="regNo" value={form.regNo} disabled={Boolean(initialStudent)} onChange={update} placeholder="e.g. 26001" /></label><label>Father’s name *<input required name="fatherName" value={form.fatherName} onChange={update} placeholder="Father or guardian" />{form.fatherName && <small className={family ? 'family-hint' : 'field-hint'}>{family ? `Existing family ${family.familyId} found — this student will be added to the family.` : 'A new family ID will be created.'}</small>}</label><label>Class<select name="className" value={form.className} onChange={update}>{Object.keys(DEFAULT_FEE_RATES).map((item) => <option key={item}>{item}</option>)}</select></label><label>Sex<select name="sex" value={form.sex} onChange={update}><option>Male</option><option>Female</option></select></label><label>Roll No.<input name="rollNo" value={form.rollNo} onChange={update} placeholder="Optional" /></label><label>Fee status<select name="exemptionStatus" value={form.exemptionStatus || ''} onChange={update}><option value="">Regular fee</option><option>No Fee (Orphan)</option><option>No Fee (Staff Child)</option></select></label><label>Discount %<NumberField min="0" max="100" name="discountPercent" value={form.discountPercent} onChange={update} /></label></div>{error && <p className="form-error" role="alert">{error}</p>}<div className="modal-footer"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}><Plus size={17} />{saving ? 'Saving…' : submitLabel}</button></div></form></section></div>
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
  const sortedFamily = [student, ...family].sort((a, b) => {
    const dateA = String(a.admissionDate || '')
    const dateB = String(b.admissionDate || '')
    if (dateA && dateB && dateA !== dateB) return dateA.localeCompare(dateB, undefined, { numeric: true })
    return String(a.regNo || a.id || '').localeCompare(String(b.regNo || b.id || ''), undefined, { numeric: true })
  })
  const isThirdSibling = sortedFamily.indexOf(student) === 2

  return <div className="profile-layout"><section className="panel profile-hero"><button className="back-link" onClick={onBack}><ChevronRight className="back-arrow" size={16} /> Back to Students</button><div className="profile-main"><img src={student.photoLink || avatar} alt="" /><div><div className="flex items-center gap-2 flex-wrap mb-1"><span className={`status-chip ${(student.status || 'Active') === 'Active' ? 'status-paid' : 'status-no-fee'}`}>{student.status || 'Active'}</span>{student.exemptionStatus && <span className="status-chip status-no-fee">{student.exemptionStatus}</span>}{isThirdSibling && <span className="status-chip status-sibling">Sibling Discount Applied (50%)</span>}</div><h2>{student.name}</h2><p>{student.fatherName || 'Family details not recorded'} · Reg. No. {student.regNo}</p><div className="profile-tags"><span><GraduationCap size={14} />Class {student.className}</span><span><Users size={14} />Family {student.familyId || 'Not assigned'}</span><span><WalletCards size={14} />Class Fee {formatMoney(student.classFee || 0)}</span>{student.finalFee !== undefined && <span><CircleDollarSign size={14} />Final Fee {formatMoney(student.finalFee)}</span>}</div></div></div></section><div className="profile-quick-actions">
    <button className="secondary-button" onClick={() => openVoucher(month, 'Student fee voucher')}><Printer size={16} />Print voucher</button>
    <button className="secondary-button" disabled={!latestResult} onClick={() => onPreview({ type: 'results', students: [student], results: [latestResult], term: latestResult.term, session: latestResult.session, title: 'Student result card', summary: `${student.name} · ${latestResult.term} · ${latestResult.session}` })}><BookOpen size={16} />Print result card</button>
    <button className="secondary-button" disabled={!latestBill} onClick={() => latestBill && openVoucher(latestBill.month, 'Student fee receipt')}><WalletCards size={16} />Print fee receipt</button>
  </div><div className="profile-panels"><section className="panel profile-panel"><div className="panel-heading"><div><h3>Fee history</h3><p>Monthly bills and recorded payments.</p></div></div>{bills.length ? <div className="mini-list">{bills.map((bill) => <div className="mini-row" key={bill.id}><span>{bill.month}</span><strong>{formatMoney(bill.totalPayable)}</strong><span className={`status-chip ${bill.paymentStatus === 'Paid' ? 'status-paid' : 'status-unpaid'}`}>{bill.paymentStatus}</span><button className="secondary-button compact-button" onClick={() => openVoucher(bill.month, `Fee receipt · ${bill.month}`)}>Reprint</button></div>)}</div> : <p className="muted">No bills have been generated yet.</p>}</section><section className="panel profile-panel"><div className="panel-heading"><div><h3>Family members</h3><p>Students registered with this family.</p></div></div>{family.length ? family.map((sibling) => {
    const sibOrder = sortedFamily.indexOf(sibling) + 1
    const sibThird = sortedFamily.indexOf(sibling) === 2
    return <div className="recent-row" key={sibling.id}><img src={sibling.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{sibling.name} {sibThird ? <span className="status-chip status-sibling ml-1">50% disc.</span> : ''}</strong><small>#{sibOrder} child · Class {sibling.className} · Reg. {sibling.regNo}</small></span></div>
  }) : <p className="muted">No other students in this family.</p>}</section><section className="panel profile-panel"><div className="panel-heading"><div><h3>Results</h3><p>Examination history and class position.</p></div></div>{results.length ? results.map((result) => <div className="mini-row" key={result.id}><span>{result.term || 'Examination'}</span><strong>{result.percentage.toFixed(1)}% · {result.grade}</strong><span>#{result.position}</span></div>) : <p className="muted">No examination results recorded yet.</p>}</section></div></div>
}

function FeeRegister({ students, allStudents = students, month, setMonth, classFilter, classes, setClassFilter, bills, onSetReceived, expanded, setExpanded }) {
  const familyGroups = new Map()
  const visibleIds = new Set(students.map((student) => String(student.id)))
  for (const student of allStudents) {
    const id = student.familyId || student.fatherName || student.id
    if (!familyGroups.has(id)) familyGroups.set(id, [])
    familyGroups.get(id).push(student)
  }

  for (const group of familyGroups.values()) {
    group.sort((a, b) => {
      const dateA = String(a.admissionDate || '')
      const dateB = String(b.admissionDate || '')
      if (dateA && dateB && dateA !== dateB) {
        return dateA.localeCompare(dateB, undefined, { numeric: true })
      }
      return String(a.regNo || a.id || '').localeCompare(String(b.regNo || b.id || ''), undefined, { numeric: true })
    })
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
                    <td colSpan="4">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>{group.length} student{group.length === 1 ? '' : 's'} in family</span>
                        {group.length >= 3 && (
                          <span className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md font-semibold">
                            3+ children (50% 3rd sibling discount)
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                  {familyOpen && visibleGroup.map((student) => {
                    const bill = bills.get(String(student.id)) || {}
                    const paid = Number(bill.received || 0)
                    const remaining = Math.max(0, bill.totalPayable - paid)
                    const siblingIndex = group.indexOf(student)
                    const isThirdSibling = siblingIndex === 2
                    const hasSiblingDiscount = (bill.siblingDiscountApplied || isThirdSibling) && !bill.noFee && Number(bill.siblingDiscount || 0) > 0
                    return (
                      <tr key={student.id}>
                        <td className="indented-name">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900">{student.name}</span>
                            {hasSiblingDiscount && (
                              <span className="status-chip status-sibling" title="50% tuition discount applied to 3rd sibling in family">
                                Sibling Discount Applied
                              </span>
                            )}
                          </div>
                          <small>{student.className} · Reg. {student.regNo}</small>
                        </td>
                        <td>
                          <div className="font-semibold text-slate-800">
                            {formatMoney(Math.max(0, Number(bill.tuition || 0) - Number(bill.siblingDiscount || 0)))}
                          </div>
                          {hasSiblingDiscount ? (
                            <small className="block text-[11px] text-amber-700 font-medium">50% disc: -{formatMoney(bill.siblingDiscount)}</small>
                          ) : Number(bill.siblingDiscount || 0) > 0 && !bill.noFee ? (
                            <small className="block text-[11px] text-slate-500">disc: -{formatMoney(bill.siblingDiscount)}</small>
                          ) : null}
                        </td>
                        <td>{formatMoney(bill.arrears)}</td>
                        <td>{formatMoney(bill.totalPayable)}</td>
                        <td><NumberField className="grid-input" aria-label={`Received for ${student.name}`} min="0" max={bill.totalPayable} disabled={bill.noFee} value={paid || ''} onChange={(event) => {
                          const nextValue = event.target.value
                          const amount = Number(nextValue || 0)
                          if (Number.isNaN(amount)) return
                          bill.received = amount
                          recordReceived(event, bill)
                        }} onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            recordReceived(event, bill)
                            const inputs = [...event.currentTarget.closest('table').querySelectorAll('input[type="text"]')]
                            inputs[inputs.indexOf(event.currentTarget) + 1]?.focus()
                          }
                        }} /></td>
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

function ResultsPage({ students, state, onSave, onPreview, classFilter, classes, setClassFilter, flash }) {
  const [term, setTerm] = useState('Final')
  const session = String(state.settings.session || state.settings.Session || new Date().getFullYear())
  const [entryMode, setEntryMode] = useState('student') // 'student' | 'gazette'

  const activeClassNames = useMemo(() => classes.filter((c) => c !== 'All Classes'), [classes])
  const selectedClass = classFilter === 'All Classes' ? (activeClassNames[0] || 'Nursery') : classFilter

  const classStudents = useMemo(() => {
    return students.filter((s) => s.className === selectedClass)
  }, [students, selectedClass])

  const [selectedStudentId, setSelectedStudentId] = useState('')

  useEffect(() => {
    if (!classStudents.length) {
      setSelectedStudentId('')
      return
    }
    if (!selectedStudentId || !classStudents.some((s) => String(s.id) === String(selectedStudentId))) {
      setSelectedStudentId(String(classStudents[0].id))
    }
  }, [classStudents, selectedStudentId])

  const currentStudent = classStudents.find((s) => String(s.id) === String(selectedStudentId)) || classStudents[0] || null
  const currentIndex = currentStudent ? classStudents.findIndex((s) => String(s.id) === String(currentStudent.id)) : -1

  const subjectsForClass = useCallback((className) => {
    return state.settings.subjectsByClass?.[className]
      || DEFAULT_SETTINGS.subjectsByClass[className]
      || []
  }, [state.settings.subjectsByClass])

  const currentSubjects = useMemo(() => {
    return currentStudent ? subjectsForClass(currentStudent.className) : []
  }, [currentStudent, subjectsForClass])

  const classMarks = useMemo(() => {
    return state.marks.filter((mark) =>
      mark.term === term
      && String(mark.session || session) === session
      && mark.className === selectedClass,
    )
  }, [state.marks, term, session, selectedClass])

  const [marksForm, setMarksForm] = useState({})
  const [isDirty, setIsDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  // Load saved marks into local state whenever the student, term, or subjects change
  useEffect(() => {
    if (!currentStudent) {
      setMarksForm({})
      setIsDirty(false)
      return
    }
    const initial = {}
    currentSubjects.forEach((subject) => {
      const saved = classMarks.find((m) =>
        String(m.studentId) === String(currentStudent.id) && m.subject === subject.subject,
      )
      initial[subject.subject] = {
        written: saved?.absentWritten ? '' : (saved?.written ?? ''),
        oral: saved?.absentOral ? '' : (saved?.oral ?? ''),
        absentWritten: Boolean(saved?.absentWritten),
        absentOral: Boolean(saved?.absentOral),
      }
    })
    setMarksForm(initial)
    setIsDirty(false)
  }, [currentStudent?.id, term, session, currentSubjects, classMarks])

  const updateMarkField = (subjectName, field, value) => {
    setIsDirty(true)
    setMarksForm((prev) => ({
      ...prev,
      [subjectName]: {
        ...(prev[subjectName] || {}),
        [field]: value,
      },
    }))
  }

  const toggleAbsentField = (subjectName, field) => {
    setIsDirty(true)
    setMarksForm((prev) => {
      const current = prev[subjectName] || {}
      const isAbsent = !current[field]
      return {
        ...prev,
        [subjectName]: {
          ...current,
          [field]: isAbsent,
          ...(field === 'absentWritten' && isAbsent ? { written: '' } : {}),
          ...(field === 'absentOral' && isAbsent ? { oral: '' } : {}),
        },
      }
    })
  }

  // Calculate live results, grand total, percentage, grade, and class position
  const studentMetrics = useMemo(() => {
    let obtainedTotal = 0
    let maximumTotal = 0

    const subjectsBreakdown = currentSubjects.map((subject) => {
      const entry = marksForm[subject.subject] || {}
      const wScore = entry.absentWritten ? 0 : Number(entry.written || 0)
      const oScore = entry.absentOral ? 0 : Number(entry.oral || 0)
      const maxW = Number(subject.maxWritten)
      const maxO = Number(subject.maxOral)
      const subTotal = wScore + oScore
      const subMax = maxW + maxO
      obtainedTotal += subTotal
      maximumTotal += subMax
      return {
        subject: subject.subject,
        writtenScore: wScore,
        oralScore: oScore,
        maxWritten: maxW,
        maxOral: maxO,
        subTotal,
        subMax,
        absentWritten: Boolean(entry.absentWritten),
        absentOral: Boolean(entry.absentOral),
      }
    })

    const percentage = maximumTotal > 0 ? (obtainedTotal / maximumTotal) * 100 : 0
    const grade = calculateGrade(percentage, state.settings.grades || DEFAULT_SETTINGS.grades)

    // Compute full class rankings including current in-progress student
    const allStudentsForRank = classStudents.map((s) => {
      const isCurrent = String(s.id) === String(currentStudent?.id)
      return {
        id: s.id,
        student: s,
        marks: currentSubjects.map((sub) => {
          if (isCurrent) {
            const entry = marksForm[sub.subject] || {}
            return {
              subject: sub.subject,
              written: entry.absentWritten ? 0 : Number(entry.written || 0),
              oral: entry.absentOral ? 0 : Number(entry.oral || 0),
              absentWritten: entry.absentWritten,
              absentOral: entry.absentOral,
              maxWritten: Number(sub.maxWritten),
              maxOral: Number(sub.maxOral),
            }
          }
          const saved = classMarks.find((m) => String(m.studentId) === String(s.id) && m.subject === sub.subject)
          return {
            subject: sub.subject,
            written: saved?.absentWritten ? 0 : Number(saved?.written || 0),
            oral: saved?.absentOral ? 0 : Number(saved?.oral || 0),
            absentWritten: saved?.absentWritten,
            absentOral: saved?.absentOral,
            maxWritten: Number(sub.maxWritten),
            maxOral: Number(sub.maxOral),
          }
        }),
      }
    })

    const rankedClass = calculateClassResults(allStudentsForRank, state.settings.grades || DEFAULT_SETTINGS.grades)
    const currentRanked = rankedClass.find((r) => String(r.id) === String(currentStudent?.id))

    return {
      obtainedTotal,
      maximumTotal,
      percentage,
      grade,
      position: currentRanked?.position || 1,
      classAverage: currentRanked?.classAverage || 0,
      subjectsBreakdown,
      rankedClass,
    }
  }, [currentStudent, currentSubjects, marksForm, classStudents, classMarks, state.settings.grades])

  // Explicit Save marks button (NO auto-save)
  const saveMarks = async (goToNext = false) => {
    if (!currentStudent) return
    setSaving(true)
    try {
      for (const subject of currentSubjects) {
        const entry = marksForm[subject.subject] || {}
        const maxW = Number(subject.maxWritten)
        const maxO = Number(subject.maxOral)
        const wVal = entry.written === '' ? 0 : Number(entry.written)
        const oVal = entry.oral === '' ? 0 : Number(entry.oral)

        if (!entry.absentWritten && (wVal < 0 || wVal > maxW)) {
          throw new Error(`${subject.subject} Written marks must be between 0 and ${maxW}.`)
        }
        if (!entry.absentOral && (oVal < 0 || oVal > maxO)) {
          throw new Error(`${subject.subject} Oral marks must be between 0 and ${maxO}.`)
        }

        await onSave('marks', {
          id: `${currentStudent.id}-${session}-${term}-${subject.subject}`,
          studentId: currentStudent.id,
          className: currentStudent.className,
          session,
          term,
          subject: subject.subject,
          maxWritten: maxW,
          maxOral: maxO,
          written: entry.absentWritten ? 0 : wVal,
          oral: entry.absentOral ? 0 : oVal,
          absentWritten: Boolean(entry.absentWritten),
          absentOral: Boolean(entry.absentOral),
        })
      }
      setIsDirty(false)
      flash(`Marks saved successfully for ${currentStudent.name} (${term} Term).`)

      if (goToNext && currentIndex < classStudents.length - 1) {
        setSelectedStudentId(String(classStudents[currentIndex + 1].id))
      }
    } catch (err) {
      flash(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handlePrev = () => {
    if (currentIndex > 0) {
      if (isDirty && !window.confirm('You have unsaved changes. Switch student without saving?')) return
      setSelectedStudentId(String(classStudents[currentIndex - 1].id))
    }
  }

  const handleNext = () => {
    if (currentIndex < classStudents.length - 1) {
      if (isDirty && !window.confirm('You have unsaved changes. Switch student without saving?')) return
      setSelectedStudentId(String(classStudents[currentIndex + 1].id))
    }
  }

  const handleDiscard = () => {
    if (!window.confirm('Discard all unsaved edits for this student?')) return
    const initial = {}
    currentSubjects.forEach((subject) => {
      const saved = classMarks.find((m) =>
        String(m.studentId) === String(currentStudent.id) && m.subject === subject.subject,
      )
      initial[subject.subject] = {
        written: saved?.absentWritten ? '' : (saved?.written ?? ''),
        oral: saved?.absentOral ? '' : (saved?.oral ?? ''),
        absentWritten: Boolean(saved?.absentWritten),
        absentOral: Boolean(saved?.absentOral),
      }
    })
    setMarksForm(initial)
    setIsDirty(false)
  }

  const currentAvatar = currentStudent
    ? (currentStudent.photoLink || (currentStudent.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'))
    : '/avatar_male.svg'

  return (
    <section className="panel grid-panel">
      {/* Top Filter & Mode Toolbar */}
      <div className="grid-toolbar">
        <div className="filter-group">
          <label>Mode</label>
          <select value={entryMode} onChange={(event) => setEntryMode(event.target.value)}>
            <option value="student">One student at a time (Marks Entry)</option>
            <option value="gazette">Class Gazette (Overview)</option>
          </select>
        </div>
        <div className="filter-group">
          <label>Class</label>
          <select value={selectedClass} onChange={(event) => {
            if (isDirty && !window.confirm('You have unsaved changes. Switch class without saving?')) return
            setClassFilter(event.target.value)
          }}>
            {activeClassNames.map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label>Term</label>
          <select value={term} onChange={(event) => {
            if (isDirty && !window.confirm('You have unsaved changes. Switch term without saving?')) return
            setTerm(event.target.value)
          }}>
            {['1st', '2nd', 'Final'].map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
        <div className="filter-group">
          <label>Session</label>
          <input className="field-input w-24 h-9 text-xs" value={session} readOnly title="School examination session" />
        </div>
        <span className="result-count">{classStudents.length} students in {selectedClass}</span>
        <button
          className="print-button compact-button"
          onClick={() => onPreview({
            type: 'results',
            students: classStudents,
            results: studentMetrics.rankedClass,
            term,
            session,
            title: `${selectedClass} - ${term} examination result cards`,
            summary: `${classStudents.length} result cards for Class ${selectedClass}`,
          })}
        >
          <Printer size={16} />Print result cards
        </button>
      </div>

      {entryMode === 'student' ? (
        <div className="p-4 sm:p-6 space-y-5">
          {/* Student Picker with Previous/Next Navigation */}
          {classStudents.length ? (
            <>
              <div className="student-picker-card">
                <div className="student-info-main">
                  <img src={currentAvatar} alt="" />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl font-extrabold text-slate-900 m-0">{currentStudent?.name}</h2>
                      <span className="class-tag">Class {currentStudent?.className}</span>
                      <span className="text-xs text-slate-500 font-semibold">Reg. {currentStudent?.regNo}</span>
                      {currentStudent?.rollNo && <span className="text-xs text-slate-500">Roll: {currentStudent.rollNo}</span>}
                      {isDirty && (
                        <span className="unsaved-chip">
                          <AlertCircle size={13} /> Unsaved changes
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 m-0 mt-1">
                      Father: <strong>{currentStudent?.fatherName || '—'}</strong> · Family ID: <strong>{currentStudent?.familyId || '—'}</strong>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-bold text-slate-600">Select student:</label>
                    <select
                      className="field-input h-9 text-xs min-w-[200px]"
                      value={selectedStudentId}
                      onChange={(event) => {
                        if (isDirty && !window.confirm('You have unsaved changes. Switch student without saving?')) return
                        setSelectedStudentId(event.target.value)
                      }}
                    >
                      {classStudents.map((s, idx) => (
                        <option key={s.id} value={s.id}>
                          {idx + 1}. {s.name} (Reg. {s.regNo})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="student-nav-arrows">
                    <button
                      type="button"
                      className="secondary-button compact-button"
                      disabled={currentIndex <= 0}
                      onClick={handlePrev}
                      title="Previous student in this class"
                    >
                      <ChevronLeft size={16} /> Previous
                    </button>
                    <span className="text-xs font-bold text-slate-500 px-1">
                      {currentIndex + 1} / {classStudents.length}
                    </span>
                    <button
                      type="button"
                      className="secondary-button compact-button"
                      disabled={currentIndex >= classStudents.length - 1}
                      onClick={handleNext}
                      title="Next student in this class"
                    >
                      Next <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>

              {/* Summary Scorecards: Grand Total, Percentage, Grade, Position */}
              <div className="marks-scorecards">
                <div className="scorecard">
                  <span>Grand Total</span>
                  <strong>{studentMetrics.obtainedTotal} <small className="text-xs text-slate-500 font-normal">/ {studentMetrics.maximumTotal}</small></strong>
                </div>
                <div className="scorecard">
                  <span>Percentage</span>
                  <strong className={studentMetrics.percentage >= 50 ? 'text-emerald-700' : 'text-red-600'}>
                    {studentMetrics.percentage.toFixed(1)}%
                  </strong>
                </div>
                <div className="scorecard">
                  <span>Grade</span>
                  <strong className={studentMetrics.grade === 'F' ? 'text-red-600' : 'text-blue-900'}>
                    {studentMetrics.grade}
                  </strong>
                </div>
                <div className="scorecard">
                  <span>Class Position</span>
                  <strong className="text-amber-800">
                    #{studentMetrics.position} <small className="text-xs text-slate-500 font-normal">/ {classStudents.length}</small>
                  </strong>
                </div>
              </div>

              {/* That Student's Subjects Only Table */}
              <div className="table-wrap border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm">
                <table className="data-table marks-entry-table w-full">
                  <thead>
                    <tr>
                      <th className="w-1/4">Subject ({currentStudent?.className})</th>
                      <th className="w-1/4">Written Marks</th>
                      <th className="w-1/4">Oral Marks</th>
                      <th className="w-1/4 text-right pr-6">Subject Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentSubjects.length ? (
                      currentSubjects.map((subject) => {
                        const formEntry = marksForm[subject.subject] || {}
                        const isAbsentW = Boolean(formEntry.absentWritten)
                        const isAbsentO = Boolean(formEntry.absentOral)
                        const wVal = isAbsentW ? 0 : Number(formEntry.written || 0)
                        const oVal = isAbsentO ? 0 : Number(formEntry.oral || 0)
                        const subTotal = wScoreFrom(isAbsentW, formEntry.written) + oScoreFrom(isAbsentO, formEntry.oral)
                        const maxSub = Number(subject.maxWritten) + Number(subject.maxOral)

                        return (
                          <tr key={subject.subject} className="hover:bg-slate-50 transition-colors">
                            <td>
                              <strong className="text-slate-900 text-sm">{subject.subject}</strong>
                              <small className="block text-slate-500 text-xs mt-0.5">
                                Max: {subject.maxWritten} Written + {subject.maxOral} Oral = {maxSub} Total
                              </small>
                            </td>

                            {/* Written Marks Input & Absent Checkbox */}
                            <td>
                              <div className="flex items-center gap-2">
                                <NumberField
                                  className={`grid-input w-24 ${isAbsentW ? 'bg-red-50 text-red-700 opacity-60' : ''}`}
                                  aria-label={`${subject.subject} written marks`}
                                  placeholder={isAbsentW ? 'Absent' : `0-${subject.maxWritten}`}
                                  disabled={isAbsentW}
                                  value={isAbsentW ? 'Absent' : (formEntry.written ?? '')}
                                  min="0"
                                  max={subject.maxWritten}
                                  onChange={(event) => updateMarkField(subject.subject, 'written', event.target.value)}
                                />
                                <label className="absent-check">
                                  <input
                                    type="checkbox"
                                    checked={isAbsentW}
                                    onChange={() => toggleAbsentField(subject.subject, 'absentWritten')}
                                  />
                                  Absent
                                </label>
                              </div>
                            </td>

                            {/* Oral Marks Input & Absent Checkbox */}
                            <td>
                              <div className="flex items-center gap-2">
                                <NumberField
                                  className={`grid-input w-24 ${isAbsentO ? 'bg-red-50 text-red-700 opacity-60' : ''}`}
                                  aria-label={`${subject.subject} oral marks`}
                                  placeholder={isAbsentO ? 'Absent' : `0-${subject.maxOral}`}
                                  disabled={isAbsentO}
                                  value={isAbsentO ? 'Absent' : (formEntry.oral ?? '')}
                                  min="0"
                                  max={subject.maxOral}
                                  onChange={(event) => updateMarkField(subject.subject, 'oral', event.target.value)}
                                />
                                <label className="absent-check">
                                  <input
                                    type="checkbox"
                                    checked={isAbsentO}
                                    onChange={() => toggleAbsentField(subject.subject, 'absentOral')}
                                  />
                                  Absent
                                </label>
                              </div>
                            </td>

                            {/* Subject Total */}
                            <td className="text-right pr-6">
                              <span className="marks-total-cell">
                                {subTotal} <span className="text-xs text-slate-400 font-normal">/ {maxSub}</span>
                              </span>
                              {(isAbsentW || isAbsentO) && (
                                <small className="block text-red-600 font-semibold text-[10px]">
                                  {isAbsentW && isAbsentO ? 'Absent (Both)' : isAbsentW ? 'Absent (Written)' : 'Absent (Oral)'}
                                </small>
                              )}
                            </td>
                          </tr>
                        )
                      })
                    ) : (
                      <tr>
                        <td colSpan="4" className="text-center py-6 text-slate-500">
                          No subjects configured for {currentStudent?.className}. Configure subjects in Settings.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Explicit Save Action Bar (NO auto-save) */}
              <div className="flex items-center justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl flex-wrap">
                <div className="flex items-center gap-2">
                  {isDirty ? (
                    <span className="unsaved-chip">
                      <AlertCircle size={14} /> You have unsaved mark changes for {currentStudent?.name}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 font-semibold">
                      <CheckCircle2 size={15} /> All marks saved for this student
                    </span>
                  )}
                  {isDirty && (
                    <button type="button" className="secondary-button compact-button text-xs ml-2" onClick={handleDiscard}>
                      Discard changes
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    className="primary-button"
                    disabled={saving}
                    onClick={() => saveMarks(false)}
                  >
                    <Check size={18} /> {saving ? 'Saving…' : 'Save marks'}
                  </button>

                  <button
                    type="button"
                    className="secondary-button"
                    disabled={saving || currentIndex >= classStudents.length - 1}
                    onClick={() => saveMarks(true)}
                  >
                    <Save size={16} /> Save & Next Student <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <EmptyState
              title={`No active students in Class ${selectedClass}`}
              message="Choose another class from the dropdown above or admit students into this class."
            />
          )}
        </div>
      ) : (
        /* Class Gazette Overview */
        <div className="table-wrap">
          <table className="data-table marks-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Subject</th>
                <th>Written</th>
                <th>Oral</th>
                <th>Total</th>
                <th>Percent</th>
                <th>Grade</th>
                <th>Position</th>
              </tr>
            </thead>
            <tbody>
              {classStudents.flatMap((student) => subjectsForClass(student.className).map((subject) => {
                const mark = classMarks.find((item) =>
                  String(item.studentId) === String(student.id)
                  && item.className === student.className
                  && item.subject === subject.subject,
                ) || {}
                const result = studentMetrics.rankedClass.find((item) => String(item.id) === String(student.id))
                return (
                  <tr
                    key={`${student.id}-${subject.subject}`}
                    className="cursor-pointer hover:bg-blue-50/50"
                    onClick={() => {
                      setSelectedStudentId(String(student.id))
                      setEntryMode('student')
                    }}
                    title="Click to open this student's individual marks entry"
                  >
                    <td>
                      <span className="font-semibold text-blue-900">{student.name}</span>
                      <small>Reg. {student.regNo}</small>
                    </td>
                    <td>{subject.subject}</td>
                    <td>{mark.absentWritten ? <span className="text-red-600 font-bold">Absent</span> : (mark.written ?? '—')}</td>
                    <td>{mark.absentOral ? <span className="text-red-600 font-bold">Absent</span> : (mark.oral ?? '—')}</td>
                    <td className="font-bold">{result?.total || 0}</td>
                    <td>{result ? `${result.percentage.toFixed(1)}%` : '—'}</td>
                    <td><span className={`status-chip ${result?.grade === 'F' ? 'status-unpaid' : 'status-paid'}`}>{result?.grade || '—'}</span></td>
                    <td className="font-bold text-amber-900">{result ? `#${result.position}` : '—'}</td>
                  </tr>
                )
              }))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function wScoreFrom(isAbsent, val) {
  if (isAbsent) return 0
  return Number(val || 0)
}
function oScoreFrom(isAbsent, val) {
  if (isAbsent) return 0
  return Number(val || 0)
}


function PromotionPage({ students, state, onSave, refresh, flash }) {
  const [fromClass, setFromClass] = useState('')
  const [held, setHeld] = useState([])
  const classList = [...new Set(students.map((student) => student.className).filter(Boolean))]
  const choices = students.filter((student) => !fromClass || student.className === fromClass)
  const promote = async () => {
    if (!fromClass || !window.confirm(`Promote ${choices.length - held.length} students from ${fromClass}? A backup should be saved before changes.`)) return
    const classOrder = Object.keys(DEFAULT_FEE_RATES)
    const targetClass = classOrder[classOrder.indexOf(fromClass) + 1]
    if (!targetClass) { flash('There is no next class in the configured class list.'); return }
    const backup = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(backup)
    link.download = `AMS-before-promotion-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    if (fromClass === 'Ten') {
      for (const student of choices.filter((item) => !held.includes(item.id))) await onSave('students', { ...student, status: 'Passed Out', statusDate: new Date().toISOString().slice(0, 10) })
      await refresh()
      flash(`${choices.length - held.length} students marked as Passed Out.`)
      return
    }
    for (const student of choices.filter((item) => !held.includes(item.id))) await onSave('students', { ...student, className: targetClass, classFee: state.settings.feeRates?.[targetClass] || DEFAULT_FEE_RATES[targetClass] || 0 })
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

function SubjectsConfigEditor({ subjectsByClass, onChange, flash, activeClasses }) {
  const classNames = (activeClasses && activeClasses.length > 0) ? activeClasses : Object.keys(DEFAULT_FEE_RATES)
  const [className, setClassName] = useState(classNames[0] || 'Nursery')
  const [copyFrom, setCopyFrom] = useState('')

  // Ensure selected className exists in classNames
  useEffect(() => {
    if (!classNames.includes(className)) {
      setClassName(classNames[0] || 'Nursery')
    }
  }, [classNames, className])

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
    <div>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <h4 className="font-bold text-slate-900 text-sm m-0">Class Subject Configuration</h4>
        <span className="text-xs text-slate-500">Configure subject names, order, and maximum marks (Written + Oral)</span>
      </div>
      <div className="subject-config-toolbar">
        <label>
          Class
          <select aria-label="Class subject settings" value={className} onChange={(event) => { setClassName(event.target.value); if (copyFrom === event.target.value) setCopyFrom('') }}>
            {classNames.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>
          Copy subjects from
          <select aria-label="Copy subjects from another class" value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
            <option value="">Choose a class</option>
            {classNames.filter((item) => item !== className).map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <button type="button" className="secondary-button" onClick={copy}>Copy subjects</button>
        <button type="button" className="secondary-button" onClick={add}><Plus size={16} />Add subject</button>
      </div>
      {subjects.length ? (
        <div className="table-wrap">
          <table className="data-table subjects-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Subject name</th>
                <th>Max Written</th>
                <th>Max Oral</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((subject, index) => (
                <tr key={`${className}-${index}`}>
                  <td>{index + 1}</td>
                  <td>
                    <input
                      aria-label={`Subject ${index + 1} name`}
                      value={subject.subject}
                      onChange={(event) => update(index, { subject: event.target.value })}
                      placeholder="e.g. Mathematics"
                    />
                  </td>
                  <td>
                    <NumberField
                      aria-label={`${subject.subject || 'Subject'} maximum written marks`}
                      min="0"
                      value={subject.maxWritten}
                      onChange={(event) => update(index, { maxWritten: Number(event.target.value) })}
                    />
                  </td>
                  <td>
                    <NumberField
                      aria-label={`${subject.subject || 'Subject'} maximum oral marks`}
                      min="0"
                      value={subject.maxOral}
                      onChange={(event) => update(index, { maxOral: Number(event.target.value) })}
                    />
                  </td>
                  <td>
                    <div className="subject-row-actions">
                      <button type="button" className="secondary-button compact-button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
                      <button type="button" className="secondary-button compact-button" disabled={index === subjects.length - 1} onClick={() => move(index, 1)}>Move down</button>
                      <button type="button" className="danger-button compact-button" onClick={() => remove(index)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted p-4 bg-slate-50 rounded-lg text-center">No subjects configured for {className}. Click &quot;Add subject&quot; or copy from another class.</p>
      )}
    </div>
  )
}

function SettingsPage({ state, refresh, flash, role, onNavigate, onBackup }) {
  const isOwner = role === 'Owner'
  const [saving, setSaving] = useState(false)

  // 1a. School info
  const [schoolName, setSchoolName] = useState(state.settings.schoolName || DEFAULT_SETTINGS.schoolName || 'AMS Model School')
  const [tagline, setTagline] = useState(state.settings.tagline || DEFAULT_SETTINGS.tagline || 'Student Management System')
  const [address, setAddress] = useState(state.settings.address || DEFAULT_SETTINGS.address || 'Main Campus, Lahore, Pakistan')
  const [phone, setPhone] = useState(state.settings.phone || DEFAULT_SETTINGS.phone || '+92 300 1234567')
  const [email, setEmail] = useState(state.settings.email || DEFAULT_SETTINGS.email || 'info@amsmodelschool.edu.pk')

  // 1b. Classes
  const [classList, setClassList] = useState(state.settings.classes || [...SCHOOL_CLASSES])
  const [newClassName, setNewClassName] = useState('')

  // 1c. Fees per class
  const [rates, setRates] = useState(state.settings.feeRates || DEFAULT_FEE_RATES)

  // 1d. Paper fund and exam fee month grids
  const [paperFundRate, setPaperFundRate] = useState(state.settings.paperFundRate ?? 500)
  const [paperMonths, setPaperMonths] = useState(state.settings.paperFundMonths || DEFAULT_SETTINGS.paperFundMonths || ['October', 'January', 'April'])
  const [examFeeRate, setExamFeeRate] = useState(state.settings.examFeeRate ?? 0)
  const [examMonths, setExamMonths] = useState(state.settings.examFeeMonths || [])

  // 1e. Discounts and No Fee
  const [siblingDiscountPercent, setSiblingDiscountPercent] = useState(state.settings.siblingDiscountPercent ?? 50)

  // 1f. Results and grade bands
  const [grades, setGrades] = useState(state.settings.grades || DEFAULT_SETTINGS.grades)
  const [subjectsByClass, setSubjectsByClass] = useState(state.settings.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass || createDefaultSubjectsByClass())

  // 1g. Numbering
  const [receiptCounter, setReceiptCounter] = useState(state.settings.receiptCounter ?? 1)
  const [regNoPrefix, setRegNoPrefix] = useState(state.settings.regNoPrefix || '26')
  const [familyIdPrefix, setFamilyIdPrefix] = useState(state.settings.familyIdPrefix || 'F')

  // 1h. Printing
  const [slips, setSlips] = useState(state.settings.slipsPerPage || 4)
  const [dueDay, setDueDay] = useState(state.settings.dueDay || '07')
  const [note, setNote] = useState(state.settings.urduSlipNote || DEFAULT_SETTINGS.urduSlipNote || '')

  // 1i. Users and security
  const [ownerPassword, setOwnerPassword] = useState('')
  const [ownerPasswordConfirm, setOwnerPasswordConfirm] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('')
  const [passwordUpdating, setPasswordUpdating] = useState(false)

  // Class actions
  const handleAddClass = () => {
    const trimmed = newClassName.trim()
    if (!trimmed) {
      flash('Please enter a class name to add.', 'error')
      return
    }
    if (classList.includes(trimmed)) {
      flash(`Class "${trimmed}" is already in the list.`, 'error')
      return
    }
    setClassList([...classList, trimmed])
    if (rates[trimmed] === undefined) {
      setRates((prev) => ({ ...prev, [trimmed]: 1500 }))
    }
    if (!subjectsByClass[trimmed]) {
      setSubjectsByClass((prev) => ({
        ...prev,
        [trimmed]: DEFAULT_SUBJECTS.map((s, i) => ({ ...s, order: i + 1 })),
      }))
    }
    setNewClassName('')
    flash(`Class "${trimmed}" added to active classes.`)
  }

  const moveClass = (index, direction) => {
    const target = index + direction
    if (target < 0 || target >= classList.length) return
    const reordered = [...classList]
    ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
    setClassList(reordered)
  }

  const handleRemoveClass = (cls) => {
    const activeStudentCount = (state.students || []).filter((s) => s.className === cls && (s.status || 'Active') === 'Active').length
    const totalStudentCount = (state.students || []).filter((s) => s.className === cls).length
    if (activeStudentCount > 0) {
      flash(`Cannot remove "${cls}" because ${activeStudentCount} active student(s) are assigned to it. Reassign or pass them out first.`, 'error')
      return
    }
    const message = totalStudentCount > 0
      ? `Class "${cls}" has ${totalStudentCount} past/inactive student record(s). Remove this class from the active class list?`
      : `Remove empty class "${cls}" from active classes?`
    if (!window.confirm(message)) return
    setClassList(classList.filter((item) => item !== cls))
    flash(`Class "${cls}" removed from active classes.`)
  }

  // Bulk fee adjustment
  const adjustAllFees = (delta) => {
    const next = {}
    for (const cls of classList) {
      const current = rates[cls] ?? 1200
      next[cls] = Math.max(0, current + delta)
    }
    setRates((prev) => ({ ...prev, ...next }))
    flash(`All active class fees adjusted by Rs. ${delta > 0 ? '+' : ''}${delta}.`)
  }

  const percentageAdjustAllFees = (pct) => {
    const next = {}
    for (const cls of classList) {
      const current = rates[cls] ?? 1200
      next[cls] = Math.round((current * (1 + pct / 100)) / 50) * 50
    }
    setRates((prev) => ({ ...prev, ...next }))
    flash(`All active class fees adjusted by +${pct}%.`)
  }

  // Month grid helpers
  const togglePaperMonth = (month) => {
    setPaperMonths(paperMonths.some((m) => m.toLowerCase() === month.toLowerCase())
      ? paperMonths.filter((m) => m.toLowerCase() !== month.toLowerCase())
      : [...paperMonths, month])
  }

  const toggleExamMonth = (month) => {
    setExamMonths(examMonths.some((m) => m.toLowerCase() === month.toLowerCase())
      ? examMonths.filter((m) => m.toLowerCase() !== month.toLowerCase())
      : [...examMonths, month])
  }

  // Password updates
  const handleUpdateOwnerPassword = async (event) => {
    event.preventDefault()
    if (!ownerPassword.trim()) {
      flash('Enter a new Owner password.', 'error')
      return
    }
    if (ownerPassword !== ownerPasswordConfirm) {
      flash('Owner password confirmation does not match.', 'error')
      return
    }
    if (ownerPassword.length < 4) {
      flash('Password must be at least 4 characters long.', 'error')
      return
    }
    try {
      setPasswordUpdating(true)
      await dataAdapter.setLocalAuth({ Owner: ownerPassword })
      setOwnerPassword('')
      setOwnerPasswordConfirm('')
      flash('Owner password has been updated securely.')
    } catch (err) {
      flash(`Failed to update Owner password: ${err.message}`, 'error')
    } finally {
      setPasswordUpdating(false)
    }
  }

  const handleUpdateAdminPassword = async (event) => {
    event.preventDefault()
    if (!adminPassword.trim()) {
      flash('Enter a new Admin password.', 'error')
      return
    }
    if (adminPassword !== adminPasswordConfirm) {
      flash('Admin password confirmation does not match.', 'error')
      return
    }
    if (adminPassword.length < 4) {
      flash('Password must be at least 4 characters long.', 'error')
      return
    }
    try {
      setPasswordUpdating(true)
      await dataAdapter.setLocalAuth({ Admin: adminPassword })
      setAdminPassword('')
      setAdminPasswordConfirm('')
      flash('Admin password has been updated securely.')
    } catch (err) {
      flash(`Failed to update Admin password: ${err.message}`, 'error')
    } finally {
      setPasswordUpdating(false)
    }
  }

  // Overall settings save
  const saveAll = async () => {
    try {
      setSaving(true)
      for (const [cls, subjects] of Object.entries(subjectsByClass)) {
        const names = subjects.map((subject) => subject.subject.trim().toLowerCase())
        if (names.some((name) => !name) || new Set(names).size !== names.length) {
          throw new Error(`${cls} needs a name for every subject, with no duplicate names.`)
        }
        if (subjects.some((subject) => !Number.isFinite(Number(subject.maxWritten)) || Number(subject.maxWritten) < 0 || !Number.isFinite(Number(subject.maxOral)) || Number(subject.maxOral) < 0)) {
          throw new Error(`${cls} subject maximums must be zero or greater.`)
        }
      }
      const dueNumber = Number(dueDay)
      if (!Number.isFinite(dueNumber) || dueNumber < 1 || dueNumber > 31) {
        throw new Error('Fee slip due day must be between 1 and 31.')
      }

      const settingsPayload = isOwner ? {
        schoolName: schoolName.trim() || 'AMS Model School',
        tagline: tagline.trim(),
        address: address.trim(),
        phone: phone.trim(),
        email: email.trim(),
        classes: classList,
        feeRates: rates,
        paperFundRate: Number(paperFundRate) || 0,
        paperFundMonths: paperMonths,
        examFeeRate: Number(examFeeRate) || 0,
        examFeeMonths: examMonths,
        siblingDiscountPercent: Number(siblingDiscountPercent) || 50,
        grades,
        receiptCounter: Number(receiptCounter) || 1,
        regNoPrefix: regNoPrefix.trim() || '26',
        familyIdPrefix: familyIdPrefix.trim() || 'F',
        slipsPerPage: Number(slips) || 4,
        dueDay: String(dueNumber).padStart(2, '0'),
        urduSlipNote: note,
        subjectsByClass,
      } : {
        subjectsByClass,
      }

      await dataAdapter.updateSettings(settingsPayload, role)
      await refresh()
      flash('School settings saved successfully.')
    } catch (error) {
      flash(`Could not save settings: ${error.message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleBackupClick = () => {
    if (onBackup) {
      onBackup()
    } else {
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
  }

  return (
    <div className="settings-layout">
      {/* Settings Sub-Navigation */}
      <div className="settings-nav sticky top-16 z-10 bg-slate-100/95 backdrop-blur-sm py-2">
        <a href="#section-1a" className="settings-nav-btn">1a. School Info</a>
        <a href="#section-1b" className="settings-nav-btn">1b. Classes</a>
        <a href="#section-1c" className="settings-nav-btn">1c. Fees</a>
        <a href="#section-1d" className="settings-nav-btn">1d. Paper & Exam</a>
        <a href="#section-1e" className="settings-nav-btn">1e. Discounts & No Fee</a>
        <a href="#section-1f" className="settings-nav-btn">1f. Results & Grades</a>
        <a href="#section-1g" className="settings-nav-btn">1g. Numbering</a>
        <a href="#section-1h" className="settings-nav-btn">1h. Printing</a>
        <a href="#section-1i" className="settings-nav-btn">1i. Security</a>
        <a href="#section-1j" className="settings-nav-btn">1j. Backup</a>
      </div>

      {/* Top Action Bar */}
      <div className="flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h2 className="text-xl font-extrabold text-blue-950 m-0">AMS Model School Settings</h2>
          <p className="text-xs text-slate-500 m-0 mt-0.5">Role: <strong className="text-blue-900">{role}</strong> · Manage school identity, billing, subjects, and security</p>
        </div>
        <button type="button" className="primary-button" disabled={saving} onClick={saveAll}>
          <Save size={16} /> {saving ? 'Saving…' : 'Save all settings'}
        </button>
      </div>

      {/* 1a. School Info */}
      <section id="section-1a" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1a</span>
              <h3 className="m-0 text-lg font-bold">School info</h3>
            </div>
            <p className="text-slate-600 text-sm">Official institution details used across fee vouchers, result cards, and reports.</p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 p-4">
          <div className="md:col-span-1 flex flex-col items-center justify-center p-4 bg-slate-50 rounded-xl border border-slate-200">
            <img src="/ams_logo.png" alt="AMS Model School Logo" className="w-24 h-24 object-contain bg-white rounded-2xl p-2 border border-slate-200 shadow-sm" />
            <span className="text-xs font-bold text-slate-700 mt-3">School Emblem</span>
            <small className="text-[11px] text-slate-500 text-center mt-1">Stored at /public/ams_logo.png</small>
          </div>
          <div className="md:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="settings-field">
              School Name
              <input disabled={!isOwner} value={schoolName} onChange={(e) => setSchoolName(e.target.value)} placeholder="AMS Model School" />
            </label>
            <label className="settings-field">
              Tagline / Subtitle
              <input disabled={!isOwner} value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="Student Management System" />
            </label>
            <label className="settings-field sm:col-span-2">
              Campus Address
              <input disabled={!isOwner} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Main Campus, Lahore, Pakistan" />
            </label>
            <label className="settings-field">
              Contact Phone
              <input disabled={!isOwner} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+92 300 1234567" />
            </label>
            <label className="settings-field">
              Official Email
              <input disabled={!isOwner} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="info@amsmodelschool.edu.pk" />
            </label>
          </div>
        </div>
      </section>

      {/* 1b. Classes */}
      <section id="section-1b" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1b</span>
              <h3 className="m-0 text-lg font-bold">Classes</h3>
            </div>
            <p className="text-slate-600 text-sm">Configure active academic classes from Nursery through Class 10, add custom classes, reorder hierarchy, or remove unused classes.</p>
          </div>
        </div>
        <div className="p-4 space-y-4">
          {isOwner && (
            <div className="flex gap-2 max-w-md">
              <input
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddClass(); } }}
                placeholder="New class name (e.g. Playgroup)"
                className="field-input flex-1"
              />
              <button type="button" className="secondary-button" onClick={handleAddClass}>
                <Plus size={16} /> Add Class
              </button>
            </div>
          )}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Class Name</th>
                  <th>Monthly Tuition</th>
                  <th>Enrolled Students</th>
                  {isOwner && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {classList.map((cls, index) => {
                  const count = (state.students || []).filter((s) => s.className === cls && (s.status || 'Active') === 'Active').length
                  return (
                    <tr key={cls}>
                      <td className="font-semibold text-slate-500 w-16">{index + 1}</td>
                      <td><strong className="text-blue-900">{cls}</strong></td>
                      <td>{formatMoney(rates[cls] ?? DEFAULT_FEE_RATES[cls] ?? 1200)}</td>
                      <td>
                        <span className={`status-chip ${count > 0 ? 'status-paid' : 'status-unpaid'}`}>
                          {count} active student{count === 1 ? '' : 's'}
                        </span>
                      </td>
                      {isOwner && (
                        <td>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              className="secondary-button compact-button"
                              disabled={index === 0}
                              onClick={() => moveClass(index, -1)}
                              title="Move Up"
                            >
                              ↑ Up
                            </button>
                            <button
                              type="button"
                              className="secondary-button compact-button"
                              disabled={index === classList.length - 1}
                              onClick={() => moveClass(index, 1)}
                              title="Move Down"
                            >
                              ↓ Down
                            </button>
                            <button
                              type="button"
                              className="danger-button compact-button"
                              onClick={() => handleRemoveClass(cls)}
                              title="Remove Class"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 1c. Fees per Class */}
      <section id="section-1c" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1c</span>
              <h3 className="m-0 text-lg font-bold">Fees per class</h3>
            </div>
            <p className="text-slate-600 text-sm">Monthly base tuition amounts in Pakistani Rupees (PKR) for each active class.</p>
          </div>
          {isOwner && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-500 font-semibold">Bulk Adjust:</span>
              <button type="button" className="secondary-button compact-button" onClick={() => adjustAllFees(100)}>+Rs. 100</button>
              <button type="button" className="secondary-button compact-button" onClick={() => adjustAllFees(-100)}>-Rs. 100</button>
              <button type="button" className="secondary-button compact-button" onClick={() => percentageAdjustAllFees(10)}>+10%</button>
            </div>
          )}
        </div>
        <div className="settings-rates p-4">
          {classList.map((name) => (
            <label key={name}>
              {name}
              <NumberField
                aria-label={`${name} monthly fee`}
                disabled={!isOwner}
                min="0"
                value={rates[name] ?? DEFAULT_FEE_RATES[name] ?? 1200}
                onChange={(event) => setRates({ ...rates, [name]: Number(event.target.value) })}
              />
            </label>
          ))}
        </div>
      </section>

      {/* 1d. Paper Fund & Exam Fee Month Grids */}
      <section id="section-1d" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1d</span>
              <h3 className="m-0 text-lg font-bold">Paper fund and exam fee month grids</h3>
            </div>
            <p className="text-slate-600 text-sm">Set fee amounts and select the specific billing months (January to December) when paper fund and examination fee are charged.</p>
          </div>
        </div>
        <div className="p-4 space-y-6">
          {/* Paper Fund */}
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50">
            <div className="flex items-center justify-between flex-wrap gap-4 mb-3">
              <div>
                <h4 className="font-bold text-slate-900 text-base m-0">Paper Fund</h4>
                <p className="text-xs text-slate-500 m-0">Charged to eligible students during term preparation months.</p>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                  Rate (PKR):
                  <NumberField
                    disabled={!isOwner}
                    min="0"
                    className="w-28 field-input !min-h-[38px] text-center"
                    value={paperFundRate}
                    onChange={(e) => setPaperFundRate(e.target.value)}
                  />
                </label>
                {isOwner && (
                  <>
                    <button type="button" className="secondary-button compact-button" onClick={() => setPaperMonths([...MONTH_NAMES])}>Select All</button>
                    <button type="button" className="secondary-button compact-button" onClick={() => setPaperMonths([])}>Clear</button>
                  </>
                )}
              </div>
            </div>
            <div className="month-pill-grid">
              {MONTH_NAMES.map((label) => {
                const active = paperMonths.some((m) => m.toLowerCase() === label.toLowerCase())
                return (
                  <label key={label} className={`month-pill ${active ? 'active' : ''}`}>
                    <input
                      type="checkbox"
                      disabled={!isOwner}
                      checked={active}
                      onChange={() => togglePaperMonth(label)}
                    />
                    {label}
                  </label>
                )
              })}
            </div>
          </div>

          {/* Examination Fee */}
          <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50">
            <div className="flex items-center justify-between flex-wrap gap-4 mb-3">
              <div>
                <h4 className="font-bold text-slate-900 text-base m-0">Examination Fee</h4>
                <p className="text-xs text-slate-500 m-0">Special examination fee assessed in designated term assessment months.</p>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                  Rate (PKR):
                  <NumberField
                    disabled={!isOwner}
                    min="0"
                    className="w-28 field-input !min-h-[38px] text-center"
                    value={examFeeRate}
                    onChange={(e) => setExamFeeRate(e.target.value)}
                  />
                </label>
                {isOwner && (
                  <>
                    <button type="button" className="secondary-button compact-button" onClick={() => setExamMonths([...MONTH_NAMES])}>Select All</button>
                    <button type="button" className="secondary-button compact-button" onClick={() => setExamMonths([])}>Clear</button>
                  </>
                )}
              </div>
            </div>
            <div className="month-pill-grid">
              {MONTH_NAMES.map((label) => {
                const active = examMonths.some((m) => m.toLowerCase() === label.toLowerCase())
                return (
                  <label key={label} className={`month-pill ${active ? 'active' : ''}`}>
                    <input
                      type="checkbox"
                      disabled={!isOwner}
                      checked={active}
                      onChange={() => toggleExamMonth(label)}
                    />
                    {label}
                  </label>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 1e. Discounts & No Fee */}
      <section id="section-1e" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1e</span>
              <h3 className="m-0 text-lg font-bold">Discounts and No Fee</h3>
            </div>
            <p className="text-slate-600 text-sm">Policy for family sibling concessions, individual student discount presets, and special fee exemption categories.</p>
          </div>
        </div>
        <div className="p-4 space-y-5">
          {/* 3rd Sibling Discount */}
          <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-xl">
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div>
                <span className="status-chip status-sibling">Family Policy</span>
                <h4 className="font-bold text-amber-950 text-base mt-2 mb-1">3rd Sibling Discount</h4>
                <p className="text-xs text-amber-800 m-0 max-w-xl">
                  Automatically applies to the 3rd registered child within the same Family ID (sorted by Registration Number). The 1st and 2nd siblings pay standard tuition.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm font-bold text-amber-900">Discount %:</label>
                <NumberField
                  disabled={!isOwner}
                  min="0"
                  max="100"
                  className="w-24 field-input !min-h-[40px] text-center font-bold text-lg text-amber-900"
                  value={siblingDiscountPercent}
                  onChange={(e) => setSiblingDiscountPercent(e.target.value)}
                />
                <span className="font-bold text-amber-900">%</span>
              </div>
            </div>
          </div>

          {/* Ordinary Discount Presets */}
          <div className="p-4 border border-slate-200 rounded-xl bg-white">
            <h4 className="font-bold text-slate-900 text-sm mb-1">Individual Student Discount Presets</h4>
            <p className="text-xs text-slate-500 mb-3">Quick concession rates applied per-student during admission or profile edits.</p>
            <div className="flex items-center gap-3 flex-wrap">
              {[0, 10, 25, 50].map((pct) => (
                <div key={pct} className="px-4 py-2 rounded-lg bg-slate-100 border border-slate-200 text-sm font-bold text-slate-800 flex items-center gap-2">
                  <span>{pct}%</span>
                  <small className="text-slate-500 font-normal">{pct === 0 ? 'Full fee' : pct === 50 ? 'Half fee' : 'Concession'}</small>
                </div>
              ))}
            </div>
          </div>

          {/* Exemption Categories */}
          <div className="p-4 border border-slate-200 rounded-xl bg-slate-50/60">
            <h4 className="font-bold text-slate-900 text-sm mb-2">No Fee Exemption Categories</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-3 bg-white rounded-lg border border-slate-200">
                <div className="flex items-center gap-2 mb-1">
                  <span className="status-chip status-no-fee font-bold">Orphan</span>
                  <strong className="text-xs text-slate-800">100% Complete Waiver</strong>
                </div>
                <p className="text-xs text-slate-600 m-0">Exempt from monthly tuition, examination fees, and paper fund. Status displayed on vouchers and register.</p>
              </div>
              <div className="p-3 bg-white rounded-lg border border-slate-200">
                <div className="flex items-center gap-2 mb-1">
                  <span className="status-chip status-no-fee font-bold">Staff Child</span>
                  <strong className="text-xs text-slate-800">100% Tuition Waiver</strong>
                </div>
                <p className="text-xs text-slate-600 m-0">Children of school teaching and administrative staff with 100% tuition concession. Paper fund remains payable.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 1f. Results and Grade Bands */}
      <section id="section-1f" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1f</span>
              <h3 className="m-0 text-lg font-bold">Results and grade bands</h3>
            </div>
            <p className="text-slate-600 text-sm">Configure minimum percentage boundaries for letter grades and subject quotas per class.</p>
          </div>
        </div>
        <div className="p-4 space-y-6">
          <div>
            <h4 className="font-bold text-slate-900 text-sm mb-2">Grade Boundaries</h4>
            <div className="settings-rates">
              {grades.map((item, index) => (
                <label key={item.grade}>
                  Grade {item.grade} (min %)
                  <NumberField
                    aria-label={`${item.grade} minimum percentage`}
                    disabled={!isOwner}
                    min="0"
                    max="100"
                    value={item.minimum}
                    onChange={(event) => setGrades(grades.map((grade, row) => row === index ? { ...grade, minimum: Number(event.target.value) } : grade))}
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="pt-2 border-t border-slate-200">
            <SubjectsConfigEditor
              subjectsByClass={subjectsByClass}
              onChange={setSubjectsByClass}
              flash={flash}
              activeClasses={classList}
            />
          </div>
        </div>
      </section>

      {/* 1g. Numbering */}
      <section id="section-1g" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1g</span>
              <h3 className="m-0 text-lg font-bold">Numbering</h3>
            </div>
            <p className="text-slate-600 text-sm">Sequence counters and prefix conventions for admission numbers and family groups.</p>
          </div>
        </div>
        <div className="settings-grid-3 p-4">
          <label className="settings-field">
            Receipt Counter Starting #
            <NumberField
              disabled={!isOwner}
              min="1"
              value={receiptCounter}
              onChange={(e) => setReceiptCounter(Number(e.target.value))}
            />
            <small className="text-slate-500 text-xs mt-1">Starting sequence for generated fee slip vouchers.</small>
          </label>
          <label className="settings-field">
            Reg. No. Prefix
            <input
              disabled={!isOwner}
              value={regNoPrefix}
              onChange={(e) => setRegNoPrefix(e.target.value)}
              placeholder="26"
            />
            <small className="text-slate-500 text-xs mt-1">Year/session code prefixed to new admissions (e.g. 26 for 2026).</small>
          </label>
          <label className="settings-field">
            Family ID Prefix
            <input
              disabled={!isOwner}
              value={familyIdPrefix}
              onChange={(e) => setFamilyIdPrefix(e.target.value)}
              placeholder="F"
            />
            <small className="text-slate-500 text-xs mt-1">Prefix for grouping siblings under one household.</small>
          </label>
        </div>
      </section>

      {/* 1h. Printing */}
      <section id="section-1h" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1h</span>
              <h3 className="m-0 text-lg font-bold">Printing</h3>
            </div>
            <p className="text-slate-600 text-sm">A4 voucher sheet formatting, payment due dates, and official Urdu notification note.</p>
          </div>
        </div>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="settings-field">
              Slips per A4 Page
              <select disabled={!isOwner} value={slips} onChange={(event) => setSlips(Number(event.target.value))}>
                <option value="2">2 slips (Large format)</option>
                <option value="4">4 slips (Standard 2x2 grid)</option>
                <option value="6">6 slips (Compact 2x3 grid)</option>
              </select>
              <small className="text-slate-500 text-xs mt-1">Optimizes print layout when sending monthly fee slips to printer.</small>
            </label>
            <label className="settings-field">
              Monthly Due Date (Day of Month)
              <NumberField
                disabled={!isOwner}
                min="1"
                max="31"
                value={dueDay}
                onChange={(event) => setDueDay(event.target.value)}
                placeholder="07"
              />
              <small className="text-slate-500 text-xs mt-1">Prints on fee slip header (e.g. &quot;Due: 07 October 2026&quot;).</small>
            </label>
          </div>
          <label className="settings-field note-field">
            Urdu Fee Slip Note
            <textarea
              disabled={!isOwner}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows="3"
              dir="rtl"
              placeholder="فیس ہر ماہ کی مقررہ تاریخ تک جمع کروانا لازمی ہے۔ تاخیر کی صورت میں جرمانہ عائد ہوگا۔"
            />
            <small className="text-slate-500 text-xs mt-1">Displays in Urdu Nastaliq font at the bottom of every student fee voucher.</small>
          </label>
        </div>
      </section>

      {/* 1i. Users & Security */}
      <section id="section-1i" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1i</span>
              <h3 className="m-0 text-lg font-bold">Users and security</h3>
            </div>
            <p className="text-slate-600 text-sm">Role-based access privileges, administrative password change forms, and brute-force protection policy.</p>
          </div>
        </div>
        <div className="p-4 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div className="flex items-center gap-2 mb-2">
                <Shield size={18} className="text-blue-900" />
                <h4 className="font-bold text-slate-900 text-sm m-0">Owner Role Permissions</h4>
              </div>
              <ul className="text-xs text-slate-600 space-y-1 list-disc list-inside">
                <li>Full access to all modules and configurations</li>
                <li>Set tuition rates, discounts, and fee month schedules</li>
                <li>Add, reorder, and remove classes</li>
                <li>Permanent student record deletion</li>
                <li>System activity history and audit logs</li>
                <li>Reset Owner and Admin credentials</li>
              </ul>
            </div>
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <div className="flex items-center gap-2 mb-2">
                <Users size={18} className="text-emerald-700" />
                <h4 className="font-bold text-slate-900 text-sm m-0">Admin Role Permissions</h4>
              </div>
              <ul className="text-xs text-slate-600 space-y-1 list-disc list-inside">
                <li>Daily register management and admissions</li>
                <li>Record student fee payments and print receipts</li>
                <li>Enter examination marks and generate result cards</li>
                <li>View reports, rosters, and collection summaries</li>
                <li>Promote classes to the next academic year</li>
                <li>Reset own Admin password</li>
              </ul>
            </div>
          </div>

          {/* Password Change Forms */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            {/* Change Owner Password (Owner only) */}
            {isOwner && (
              <form onSubmit={handleUpdateOwnerPassword} className="p-4 bg-white rounded-xl border border-blue-200 space-y-3">
                <div className="flex items-center gap-2">
                  <Key size={16} className="text-blue-900" />
                  <h4 className="font-bold text-blue-950 text-sm m-0">Change Owner Password</h4>
                </div>
                <label className="settings-field text-xs">
                  New Owner Password
                  <input
                    type="password"
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    placeholder="Minimum 4 characters"
                  />
                </label>
                <label className="settings-field text-xs">
                  Confirm Owner Password
                  <input
                    type="password"
                    value={ownerPasswordConfirm}
                    onChange={(e) => setOwnerPasswordConfirm(e.target.value)}
                    placeholder="Re-enter password"
                  />
                </label>
                <button type="submit" disabled={passwordUpdating || !ownerPassword} className="primary-button !min-h-[38px] text-xs">
                  Update Owner Password
                </button>
              </form>
            )}

            {/* Change Admin Password */}
            <form onSubmit={handleUpdateAdminPassword} className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center gap-2">
                <Key size={16} className="text-emerald-800" />
                <h4 className="font-bold text-slate-900 text-sm m-0">Change Admin Password</h4>
              </div>
              <label className="settings-field text-xs">
                New Admin Password
                <input
                  type="password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Minimum 4 characters"
                />
              </label>
              <label className="settings-field text-xs">
                Confirm Admin Password
                <input
                  type="password"
                  value={adminPasswordConfirm}
                  onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                  placeholder="Re-enter password"
                />
              </label>
              <button type="submit" disabled={passwordUpdating || !adminPassword} className="secondary-button !min-h-[38px] text-xs">
                Update Admin Password
              </button>
            </form>
          </div>

          {/* Security Lockout Policy */}
          <div className="p-4 bg-rose-50/70 border border-rose-200 rounded-xl flex items-start gap-3">
            <Lock size={18} className="text-rose-700 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-rose-950 text-sm m-0">Account Lockout & Cryptographic Storage Policy</h4>
              <p className="text-xs text-rose-800 mt-1 mb-0 leading-relaxed">
                To prevent unauthorized access, accounts are automatically locked for 60 seconds after 5 consecutive failed login attempts. Passwords are never stored in plaintext — each account is salted with a random cryptographic token and hashed via PBKDF2 with SHA-256 (10,000 iterations).
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 1j. Backup */}
      <section id="section-1j" className="panel settings-panel">
        <div className="panel-heading">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="section-badge">1j</span>
              <h3 className="m-0 text-lg font-bold">Backup</h3>
            </div>
            <p className="text-slate-600 text-sm">Download whole-school Excel backup workbook, jump to Excel import, and review local database status.</p>
          </div>
        </div>
        <div className="p-4 space-y-5">
          {/* Action buttons */}
          <div className="flex items-center gap-4 flex-wrap">
            <button
              type="button"
              className="print-button"
              onClick={handleBackupClick}
            >
              <Download size={18} /> Download Whole-School Excel Backup (.xlsx)
            </button>

            <button
              type="button"
              className="secondary-button"
              onClick={() => onNavigate?.('Excel Import')}
            >
              <Upload size={18} /> Open Excel Register Import Station
            </button>
          </div>

          {/* Overview Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="stat-card !p-3">
              <span className="stat-label">Total Students</span>
              <strong className="text-xl">{state.students?.length || 0}</strong>
              <small className="text-slate-500">In school register</small>
            </div>
            <div className="stat-card !p-3">
              <span className="stat-label">Active Enrolled</span>
              <strong className="text-xl text-blue-900">{(state.students || []).filter((s) => (s.status || 'Active') === 'Active').length}</strong>
              <small className="text-slate-500">Current active pupils</small>
            </div>
            <div className="stat-card !p-3">
              <span className="stat-label">Fee Bills</span>
              <strong className="text-xl text-emerald-700">{state.bills?.length || 0}</strong>
              <small className="text-slate-500">Monthly billing vouchers</small>
            </div>
            <div className="stat-card !p-3">
              <span className="stat-label">Marks Entries</span>
              <strong className="text-xl text-amber-700">{state.marks?.length || 0}</strong>
              <small className="text-slate-500">Recorded exam scores</small>
            </div>
          </div>

          {/* Storage Information */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex items-center justify-between flex-wrap gap-2">
            <span>Database Storage: <strong>ams-school-data-v3</strong> (Local Browser Sandbox)</span>
            <span>Status: <strong className="text-emerald-700">Offline Ready & Fully Synchronized</strong></span>
          </div>
        </div>
      </section>

      {/* Bottom Save Bar */}
      <div className="flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-200 shadow-sm mt-2">
        <div>
          <h4 className="font-bold text-slate-900 text-sm m-0">Ready to apply changes?</h4>
          <p className="text-xs text-slate-500 m-0">Saves your updated school details, fee rates, month schedules, and class settings.</p>
        </div>
        <button type="button" className="primary-button" disabled={saving} onClick={saveAll}>
          <Save size={16} /> {saving ? 'Saving…' : 'Save all settings'}
        </button>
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
      || calculateStudentBill(student, { month: printMonth.split(' ')[0], feeRates: state.settings.feeRates }),
  })).filter(({ bill }) => Number(bill.totalPayable) > 0)
  const recordCount = preview.type === 'vouchers' ? slips.length : students.length
  return <div className="modal-overlay print-modal" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="print-preview-modal"><div className="print-modal-heading"><div><span className="eyebrow">PRINT STATION</span><h2>{preview.title}</h2><p>{preview.summary}</p></div><div><button className="print-button" onClick={() => window.print()}><Printer size={17} />Print now</button><button className="icon-button" onClick={onClose}><X size={20} /></button></div></div><div className={`print-preview-content ${preview.type === 'vouchers' ? 'voucher-sheet' : ''}`} data-slips={preview.type === 'vouchers' ? state.settings.slipsPerPage || 4 : undefined}>{preview.type === 'vouchers' ? slips.map(({ student, bill }) => <FeeSlip key={student.id} student={student} bill={bill} settings={state.settings} month={printMonth} />) : preview.type === 'results' ? students.map((student) => <ResultCard key={student.id} student={student} result={preview.results?.find((item) => item.id === student.id)} term={preview.term || preview.title} session={preview.session} />) : <div className="print-report"><img src="/ams_logo.png" alt="" /><h1>AMS Model School</h1><h2>{preview.title}</h2><p>{preview.summary}</p><table className="data-table"><thead><tr><th>Student</th><th>Class</th><th>Reg. No.</th><th>Amount due</th></tr></thead><tbody>{students.map((student) => <tr key={student.id}><td>{student.name}</td><td>{student.className}</td><td>{student.regNo}</td><td>{formatMoney(state.bills.find((item) => String(item.studentId) === String(student.id))?.remaining || 0)}</td></tr>)}</tbody></table></div>}</div><div className="print-footer"><span>Page preview · {recordCount} record{recordCount === 1 ? '' : 's'}</span><button className="secondary-button" onClick={onClose}>Done</button></div></section></div>
}

function FeeSlip({ student, bill, settings, month }) {
  const printDate = new Date().toLocaleDateString('en-GB')
  return <article className="fee-slip"><div className="slip-header"><img src="/ams_logo.png" alt="" /><div><strong>AMS MODEL SCHOOL</strong><b>Fee Slip</b></div></div><div className="slip-meta"><span>Receipt No. {bill.receiptNo || 'Pending'}</span><span>Due: 07 {month}</span><span>Print Date: {printDate}</span></div><h2>{student.name}</h2><div className="slip-details"><span>Father: <strong>{student.fatherName}</strong></span><span>Class: <strong>{student.className}</strong></span><span>Reg. No: <strong>{student.regNo}</strong></span></div><table><tbody><tr><td>1. Arrears</td><td>{formatMoney(bill.arrears)}</td></tr><tr><td>2. Monthly Fee {bill.siblingDiscountApplied ? '(50% Sibling Disc.)' : ''}</td><td>{formatMoney(bill.tuition - bill.siblingDiscount)}</td></tr><tr><td>3. Exam Fee</td><td>{formatMoney(bill.examFee)}</td></tr><tr><td>4. Paper Fund</td><td>{formatMoney(bill.paperFund)}</td></tr><tr className="slip-total"><td>Total amount</td><td>{formatMoney(bill.totalPayable)}</td></tr><tr><td>Received amount</td><td>{formatMoney(bill.received || 0)}</td></tr><tr><td>Remaining amount</td><td>{formatMoney(bill.remaining ?? bill.totalPayable)}</td></tr></tbody></table><div className="slip-signatures"><span>Signature: ______________</span><span>Received on: ___________</span></div><p className="urdu-note">{settings.urduSlipNote || DEFAULT_SETTINGS.urduSlipNote}</p></article>
}

function ResultCard({ student, result, term, session }) {
  const avatar = student.sex.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'
  const status = result ? (result.grade === 'F' ? 'Fail' : 'Pass') : 'Pending'
  return <article className="result-card-print"><div className="print-school-header"><img src="/ams_logo.png" alt="" /><div><h1>AMS MODEL SCHOOL</h1><p>Student Result Card · {term} · Session {session || '—'}</p></div></div><div className="result-student"><img src={student.photoLink || avatar} alt="" /><div><h2>{student.name}</h2><p>Father: {student.fatherName} · Class: {student.className} · Reg. No: {student.regNo} · Roll No: {student.rollNo || '—'}</p></div></div><table><thead><tr><th>Subject</th><th>Total marks</th><th>Written</th><th>Oral</th><th>Obtained</th></tr></thead><tbody>{(result?.marks || []).map((mark) => <tr key={mark.subject}><td>{mark.subject || 'Subject'}</td><td>{Number(mark.maxWritten || 0) + Number(mark.maxOral || 0)}</td><td>{mark.written || 0}</td><td>{mark.oral || 0}</td><td>{Number(mark.written || 0) + Number(mark.oral || 0)}</td></tr>)}</tbody><tfoot><tr><th>Result</th><th>{result?.maximum || 0}</th><th colSpan="2">{result?.percentage?.toFixed(2) || '0.00'}% · {result?.grade || '—'}</th><th>{result?.total || 0}</th></tr></tfoot></table><div className="result-summary"><span>Result status: <strong>{status}</strong></span><span>Class position: <strong>{result?.position ? `#${result.position}` : '—'}</strong></span><span>Class average: <strong>{result ? `${result.classAverage.toFixed(1)}%` : '—'}</strong></span></div><p>Teacher remarks: ____________________________________</p><p className="signature-row">Class Teacher: _______________ Principal: _______________</p></article>
}

function EmptyState({ title, message, action, onClick }) {
  return <div className="empty-state"><div><ClipboardList size={27} /></div><h3>{title}</h3><p>{message}</p>{action && <button className="primary-button" onClick={onClick}><Plus size={16} />{action}</button>}</div>
}

export default App
