import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as XLSX from 'xlsx'
import {
  Activity, AlertCircle, AlertTriangle, ArrowDown, ArrowDownToLine, ArrowUp, Award, BarChart3, BookOpen,
  Building, Calendar, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleDollarSign, CircleDot,
  ClipboardList, Clock, Copy, Database, Download, Eye, EyeOff, FileSpreadsheet, GraduationCap, Hash, History as HistoryIcon, Home,
  Info, Key, Lock, LogOut, Medal, Menu, Mic, MinusCircle, MoreHorizontal, Percent, Plus, Printer, RefreshCw, RotateCcw, Save, Search,
  Settings, Shield, Trash2, Upload, UserCheck, Users, WalletCards, X,
} from 'lucide-react'
import {
  assignMissingFamilyIds,
  dataAdapter,
  detectFamilyConflicts,
  IMPORT_SCOPE,
  inspectWorkbook,
  parseFullWorkbook,
  parseResultWorkbook,
  parseWorkbook,
  removeExistingDuplicatesFromImport,
  removeWorkbookDuplicates,
  resolveFamilyIdConflicts,
} from './data/adapter.js'
import {
  calculateClassResults,
  calculateClassStats,
  calculateFamilyBills,
  calculateStudentBill,
  calculateStudentMonthlyBill,
  deriveStudentAccount,
  resolveStudentMonthAccount,
  getStudentArrearsBreakdown,
  distributeFamilyPayment,
  auditBills,
  naturalCompare,
  isNoFeeStudent,
  canPrintVoucher,
  DEFAULT_FEE_RATES,
  DEFAULT_SETTINGS,
  mergeClassOrder,
  nextRegistrationNumber,
  calculateDueDate,
  validateGradeBands,
} from './lib/fees.js'
import { downloadClassResultExcel } from './lib/resultExcel.js'
import NumberField from './NumberField.jsx'
import { guardSelectWheel } from './lib/inputBehavior.js'
import {
  getActiveSession,
  setActiveSession,
  getLocalAuth,
  initializeFirstRunPasswords,
  getLockoutState,
  setRememberMeEnabled,
  listLocalUsers,
  saveLocalUser,
  deactivateLocalUser,
  migrateFakeNames,
} from './lib/auth.js'
import ToastViewport from './ToastViewport.jsx'
import {
  Button, Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter,
  PageHeader, SectionTitle, Input, Select, Switch, Checkbox, StatusChip, Badge, StatCard, Tabs,
  DataTable, TableHead, TableBody, TableRow, TableHeaderCell, TableCell,
  Modal, Drawer, EmptyState, Skeleton, InlineMessage, MonthPicker, ErrorBoundary,
  FeeStatusChip, FeeRowTint,
} from './components/ui/index.js'
import { DirtyProvider, useUnsavedChanges } from './hooks/useUnsavedChanges.jsx'

const NAVIGATION_MAIN = [
  ['Dashboard', Home], ['Students', Users], ['Fee Register', CircleDollarSign],
  ['Bills & Print', Printer], ['Results', GraduationCap], ['Promotion', ArrowDownToLine],
  ['Settings', Settings],
]

const NAVIGATION_MORE = [
  ['Reports', BarChart3], ['History', Activity],
]

const NAVIGATION = [...NAVIGATION_MAIN, ...NAVIGATION_MORE]

const PAGE_DESCRIPTIONS = {
  Dashboard: 'Your school at a glance. Everything you need to start today.',
  Students: 'Find students and families, review records, and add a new admission.',
  'Fee Register': 'Review family accounts, record monthly collections, and track pending dues.',
  'Bills & Print': 'Make this month’s bills, preview fee slips and print your vouchers.',
  Results: 'Enter subject marks student by student, review live standings, and print official result cards.',
  Promotion: 'Advance students to their next academic class, calculate new fee schedules, and maintain full academic history.',
  Reports: 'Check outstanding balances and review your fee collections.',
  History: 'Owner-only record of who changed school records and when.',
  Settings: 'Set your school’s class fees, paper fund months, numbering, and preferences.',
  'Student Profile': 'Comprehensive academic, family, and financial records for AMS Model School students.',
  'Add Student': 'Add a new student to your register.',
}

const formatMoney = (value) => `Rs. ${Number(value || 0).toLocaleString('en-PK')}`
const monthForDate = (date) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(date)
const thisMonth = monthForDate(new Date())
const parseMonthYear = (str) => {
  if (!str) return new Date()
  const parts = String(str).trim().split(/\s+/)
  if (parts.length >= 2) {
    const monthNames = [
      'january', 'february', 'march', 'april', 'may', 'june',
      'july', 'august', 'september', 'october', 'november', 'december'
    ]
    const mIdx = monthNames.findIndex((m) => m.startsWith(parts[0].toLowerCase()))
    const y = parseInt(parts[1], 10)
    if (mIdx !== -1 && !Number.isNaN(y)) {
      return new Date(y, mIdx, 1)
    }
  }
  const d = new Date(str)
  return Number.isNaN(d.getTime()) ? new Date() : d
}
const MONTH_NAMES = Array.from({ length: 12 }, (_, i) => new Date(2020, i, 1).toLocaleString('en', { month: 'long' }))
const getQueuedWriteCount = () => {
  try { return JSON.parse(localStorage.getItem('ams-pending-writes') || '[]').length }
  catch { return 0 }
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

function AppContent() {
  const {
    registerDirty,
    unregisterDirty,
    isDirty,
    isPageDirty,
    getDirtyCount,
    confirmNavigation,
    saveAll,
    discardAll,
    showSavedBadge,
  } = useUnsavedChanges()

  const [idleWarning, setIdleWarning] = useState(false)
  const [state, setState] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [page, setPage] = useState('Dashboard')
  const [authInitialized, setAuthInitialized] = useState(() => import.meta.env.VITE_DATA_MODE === 'sheets' || getLocalAuth().initialized)
  const [role, setRole] = useState(() => getActiveSession()?.role || '')
  const [username, setUsername] = useState(() => getActiveSession()?.username || '')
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
  const [importBuffer, setImportBuffer] = useState(null)
  const [importInspection, setImportInspection] = useState(null)
  const [importSheet, setImportSheet] = useState('')
  const [importMapping, setImportMapping] = useState({})
  const [importRows, setImportRows] = useState(null)
  const [importErrors, setImportErrors] = useState([])
  const [importType, setImportType] = useState('fee')
  const [importTerm, setImportTerm] = useState('First Term')
  const [importResultBuffer, setImportResultBuffer] = useState(null)
  const [importResultInspection, setImportResultInspection] = useState(null)
  const [importResultSheet, setImportResultSheet] = useState('')
  const [importResultRows, setImportResultRows] = useState(null)
  const [importingData, setImportingData] = useState(false)
  const [importFeedback, setImportFeedback] = useState('')
  const [importDuplicateMode, setImportDuplicateMode] = useState('overwrite')
  const [importScopeMode, setImportScopeMode] = useState('auto')
  const [importProgress, setImportProgress] = useState({ percent: 0, stageText: 'Idle', current: 0, total: 0, status: 'idle' })
  const [importSheetConfig, setImportSheetConfig] = useState({})
  const [tab, setTab] = useState('Students')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [queuedWrites, setQueuedWrites] = useState(getQueuedWriteCount)
  const [editingStudent, setEditingStudent] = useState(null)
  const [readmittingStudent, setReadmittingStudent] = useState(null)
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [resultsDirty, setResultsDirty] = useState(false)
  const [settingsInitialSection, setSettingsInitialSection] = useState('')
  const [nameBannerDismissed, setNameBannerDismissed] = useState(() => {
    try { return sessionStorage.getItem('ams-name-banner-dismissed') === 'true' } catch { return false }
  })
  const [migrationCount, setMigrationCount] = useState(0)
  const [appConfirm, setAppConfirm] = useState(null)
  const [appConfirmBusy, setAppConfirmBusy] = useState(false)
  const [autoSeedStatus, setAutoSeedStatus] = useState(null)
  const autoSeedingRef = useRef(false)

  const flash = useCallback((message, type = 'success') => {
    const id = crypto.randomUUID()
    setToasts((current) => [...current, { id, message, type }])
  }, [])
  const dismissToast = useCallback((id) => setToasts((current) => current.filter((toast) => toast.id !== id)), [])

  const maybeAutoUploadOfficialSeed = useCallback(async (loadedState, activeRole, activeName) => {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets') return loadedState
    if (activeRole !== 'Owner') return loadedState
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return loadedState
    if (typeof dataAdapter.loadOfficialNovDec2026Data !== 'function') return loadedState
    if (!loadedState || autoSeedingRef.current) return loadedState
    const isSheetEmpty =
      (loadedState.students || []).length === 0
      && (loadedState.bills || []).length === 0
      && (loadedState.families || []).length === 0
      && !loadedState._officialSeedVersion
      && !loadedState.settings?.officialSeedVersion
    if (!isSheetEmpty) return loadedState

    autoSeedingRef.current = true
    setAutoSeedStatus({
      status: 'uploading',
      message: 'Uploading 268 students & Nov–Dec 2026 fee records to your School Google Sheet (one-time setup)…',
    })
    try {
      const seeded = await dataAdapter.loadOfficialNovDec2026Data(activeName || 'Owner', 'Owner')
      setState(seeded)
      setAutoSeedStatus(null)
      flash('268 students and Nov–Dec 2026 fee records saved to Google Sheet.')
      return seeded
    } catch (err) {
      setAutoSeedStatus({
        status: 'error',
        message: err?.message || 'Could not upload initial 268 students to Google Sheet automatically.',
      })
      return loadedState
    } finally {
      autoSeedingRef.current = false
    }
  }, [flash])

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
    let timeoutId = null

    const runInit = async () => {
      const activeSess = getActiveSession()
      const hasSheetsSession = import.meta.env.VITE_DATA_MODE === 'sheets' && Boolean(activeSess?.role) && Boolean(localStorage.getItem('ams-sheets-token'))
      const initPromise = hasSheetsSession ? dataAdapter.getState() : dataAdapter.initialize()

      const timeoutMs = hasSheetsSession ? 25000 : 10000
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error('App load timed out. Storage or connection may be stale.')), timeoutMs)
      })

      try {
        const next = await Promise.race([initPromise, timeoutPromise])
        window.clearTimeout(timeoutId)
        if (!cancelled) {
          setState(next)
          setLoadError('')
          if (hasSheetsSession && activeSess?.role === 'Owner') {
            maybeAutoUploadOfficialSeed(next, activeSess.role, activeSess.username)
          }
        }
      } catch (error) {
        window.clearTimeout(timeoutId)
        if (hasSheetsSession && /session expired|sign in/i.test(error?.message || '')) {
          setActiveSession(null)
          try {
            localStorage.removeItem('ams-sheets-token')
            localStorage.removeItem('ams-sheets-user')
          } catch {}
          if (!cancelled) {
            setRole('')
            setUsername('')
          }
          dataAdapter.initialize().then((fallback) => {
            if (!cancelled) setState(fallback)
          }).catch(() => {})
          return
        }
        if (!cancelled) setLoadError(error.message || 'Could not open the school register.')
      }
    }

    runInit()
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
    let warningTimeout
    const resetTimeout = () => {
      window.clearTimeout(timeout)
      window.clearTimeout(warningTimeout)
      setIdleWarning(false)
      const minutes = Number(state?.settings?.sessionTimeoutMinutes) || 60
      const totalMs = minutes * 60 * 1000
      const warningMs = Math.max(0, totalMs - 60 * 1000)

      warningTimeout = window.setTimeout(() => {
        if (isDirty()) {
          setIdleWarning(true)
        }
      }, warningMs)

      timeout = window.setTimeout(() => {
        if (isDirty()) {
          setIdleWarning(true)
        } else {
          setActiveSession(null)
          setRole('')
          flash('Your session has expired due to inactivity. Please sign in again.', 'warning')
        }
      }, totalMs)
    }
    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll']
    activityEvents.forEach((name) => window.addEventListener(name, resetTimeout, { passive: true }))
    resetTimeout()
    return () => {
      window.clearTimeout(timeout)
      window.clearTimeout(warningTimeout)
      activityEvents.forEach((name) => window.removeEventListener(name, resetTimeout))
    }
  }, [role, state?.settings?.sessionTimeoutMinutes, isDirty, flash])

  // Run fake-name migration when Owner is logged in and state has loaded
  useEffect(() => {
    if (role !== 'Owner' || !state || import.meta.env.VITE_DATA_MODE === 'sheets') return
    try {
      const result = migrateFakeNames()
      if (result.migrated > 0) setMigrationCount(result.migrated)
    } catch { /* silent */ }
  }, [role, state])

  const refresh = async () => {
    const next = await dataAdapter.getState()
    setState(next)
    return next
  }
  const allStudents = useMemo(() => state?.students || [], [state?.students])
  const activeStudents = useMemo(() => allStudents.filter((student) => (student.status || 'Active') === 'Active'), [allStudents])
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
    const effectiveSettings = { ...DEFAULT_SETTINGS, ...state.settings }
    const advanceCredits = state.advanceCredits || []

    // Calculate arrears strictly using resolveStudentMonthAccount (single source of truth)
    const targetMonthTime = parseMonthYear(month).getTime()
    const previousRemainingByStudent = Object.fromEntries(
      activeStudents.map((student) => {
        const sid = String(student.id)
        const sreg = String(student.regNo || '')
        const matchesStudent = (b) => String(b.studentId) === sid || String(b.studentId) === sreg || String(b.regNo || '') === sreg
        const lastMonthBill = (state.bills || []).find((b) => matchesStudent(b) && b.month === lastMonthKey)
        const priorBill = lastMonthBill || (state.bills || [])
          .filter((b) => matchesStudent(b) && b.month && parseMonthYear(b.month).getTime() < targetMonthTime)
          .sort((a, b) => parseMonthYear(a.month).getTime() - parseMonthYear(b.month).getTime())
          .at(-1)
        const prevAccount = priorBill
          ? resolveStudentMonthAccount({
              student,
              bill: priorBill,
              payments: state.payments || [],
              settings: effectiveSettings,
              month: priorBill.month,
              advanceCredits,
            })
          : { remaining: Math.max(0, Number(student.previousYearArrears ?? student.previousRemaining ?? 0)) }
        return [sid, prevAccount.remaining]
      })
    )

    const advanceCreditByStudent = Object.fromEntries(
      activeStudents.map((student) => {
        const sid = String(student.id)
        const sreg = String(student.regNo || '')
        const credit = advanceCredits
          .filter((c) => (String(c.studentId || '') === sid || String(c.regNo || '') === sreg) && c.toMonth === month)
          .reduce((s, c) => s + Number(c.amount || 0), 0)
        return [sid, credit]
      })
    )

    const calculated = calculateFamilyBills(activeStudents, {
      month,
      feeRates: state.settings?.feeRates || DEFAULT_FEE_RATES,
      settings: effectiveSettings,
      previousRemainingByStudent,
      advanceCreditByStudent,
    })

    const existingBills = new Map(
      (state.bills || [])
        .filter((bill) => bill.month === month)
        .map((bill) => [String(bill.studentId), bill])
    )

    const result = new Map()
    activeStudents.forEach((student) => {
      const key = String(student.id)
      const regKey = String(student.regNo || student.id)
      const calcBill = calculated.get(key) || calculated.get(regKey) || {}
      const existing = existingBills.get(key) || existingBills.get(regKey) || {}

      const mergedBill = calcBill.noFee
        ? {
            ...calcBill,
            ...existing,
            tuition: 0,
            paperFund: 0,
            examFee: 0,
            other: 0,
            charges: 0,
            arrears: 0,
            totalPayable: 0,
            remaining: 0,
            noFee: true,
            paymentStatus: 'No Fee',
            status: 'No Fee',
          }
        : {
            ...calcBill,
            ...existing,
            totalPayable: existing.totalPayable ?? calcBill.totalPayable ?? 0,
            noFee: Boolean(existing.noFee || calcBill.noFee),
          }
      const resolved = resolveStudentMonthAccount({
        student,
        bill: mergedBill,
        payments: state.payments || [],
        settings: effectiveSettings,
        month,
        advanceCredits,
      })

      const combinedBill = {
        ...mergedBill,
        studentId: student.id,
        regNo: student.regNo,
        month,
        charges: resolved.charges,
        arrears: resolved.arrears,
        advanceCreditApplied: resolved.advanceCreditApplied,
        carriedForwardCredit: resolved.carriedForwardCredit,
        totalPayable: resolved.totalPayable,
        received: resolved.alreadyReceived,
        alreadyReceived: resolved.alreadyReceived,
        remaining: resolved.remaining,
        excessAmount: resolved.excessAmount,
        isOverpaid: resolved.isOverpaid,
        paymentStatus: resolved.status,
        status: resolved.status,
        paymentDate: resolved.paymentDate,
        noFee: resolved.noFee,
      }

      result.set(key, combinedBill)
      result.set(regKey, combinedBill)
    })
    return result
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
    if (nextPage === page) return true
    return confirmNavigation(() => {
      setSettingsDirty(false)
      setResultsDirty(false)
      setPage(nextPage)
      setImportBuffer(null)
      setImportInspection(null)
      setImportSheet('')
      setImportMapping({})
      setImportRows(null)
      setImportErrors([])
      setImportFeedback('')
      setImportDuplicateMode('overwrite')
    })
  }

  const save = async (collection, record) => {
    try {
      await dataAdapter.save(collection, record, username)
      await refresh()
      flash('Saved successfully.')
    } catch (error) {
      flash(`Could not save: ${error.message}`, 'error')
    }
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
  const setReceived = async (target, amount, date) => {
    try {
      const payload = {
        ...(typeof target === 'object' ? target : { studentId: target }),
        month: target?.month || month,
      }
      await dataAdapter.setReceived(payload, amount, date, username)
      await refresh()
      flash('Payment saved and remaining balance updated.')
    } catch (error) {
      flash(`Could not save payment: ${error.message}`, 'error')
      throw error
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
      await dataAdapter.saveStudent({
        ...editingStudent,
        ...form,
        discountPercent: Number(form.discountPercent || 0),
        id: editingStudent.id,
      }, username, 'update')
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

  const handleReadmitStudent = async (options) => {
    if (!readmittingStudent) return false
    try {
      const updated = await dataAdapter.readmitStudent(readmittingStudent.id, {
        ...options,
        user: username,
        role,
      })
      const next = await refresh()
      const refreshedStudent = next.students.find((s) => String(s.id) === String(readmittingStudent.id))
      setSelectedStudent(refreshedStudent || updated)
      flash(`${refreshedStudent?.name || 'Student'} successfully re-admitted to ${options.className}.`)
      setReadmittingStudent(null)
      return true
    } catch (error) {
      flash(`Could not re-admit student: ${error.message}`, 'error')
      throw error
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

  const makeBills = async (targetMonth = month) => {
    const targetDate = parseMonthYear(targetMonth)
    const today = new Date()
    const nextMonthDate = new Date(today.getFullYear(), today.getMonth() + 1, 1)
    const isBeyondNextMonth = targetDate.getFullYear() > nextMonthDate.getFullYear() ||
      (targetDate.getFullYear() === nextMonthDate.getFullYear() && targetDate.getMonth() > nextMonthDate.getMonth())

    if (isBeyondNextMonth) {
      const nextMonthName = monthForDate(nextMonthDate)
      if (role !== 'Owner') {
        flash(`Bills can only be generated up to next month (${nextMonthName}). To generate further in advance, ask School Owner to authorize.`, 'error')
        return
      }
      const confirmed = window.confirm(`Generating bills for ${targetMonth} is more than one month in advance. Do you want to proceed as School Owner?`)
      if (!confirmed) return
    }

    try {
      const result = await dataAdapter.generateBills({ month: targetMonth, className: classFilter === 'All Classes' ? '' : classFilter }, username)
      await refresh()
      flash(`${result.generated} new student bills are ready for ${targetMonth}.`)
    } catch (error) {
      flash(`Could not make bills: ${error.message}`, 'error')
    }
  }

  const handleExcelFile = async (file) => {
    if (!file) return
    setImportFeedback('')
    try {
      const buffer = await file.arrayBuffer()
      const explicitScope = importScopeMode === 'auto' ? undefined : importScopeMode
      const inspection = inspectWorkbook(buffer, explicitScope ? { importScope: explicitScope } : {})
      if (importType === 'result') {
        const targetSheet = inspection.suggestedResultSheet || inspection.sheetNames[0]
        const parsed = parseResultWorkbook(buffer, { sheetName: targetSheet, term: importTerm })
        setImportResultBuffer(buffer)
        setImportResultInspection(inspection)
        setImportResultSheet(parsed.meta?.sheetName || targetSheet || '')
        setImportResultRows(parsed)
      } else if (inspection.hasMultiSheetData) {
        const parsed = parseFullWorkbook(buffer, {
          ...(explicitScope ? { importScope: explicitScope } : {}),
          existingStudents: state?.students || [],
          existingFamilies: state?.families || [],
          defaultTerm: importTerm,
          sessionLabel: state?.settings?.sessionLabel,
        })
        setImportBuffer(buffer)
        setImportInspection(inspection)
        setImportSheetConfig(parsed.meta?.sheetConfig || {})
        const chosenSheet = parsed.meta?.studentSheets?.[0] || inspection.suggestedStudentSheet || inspection.sheetNames[0] || ''
        setImportSheet(chosenSheet)
        setImportMapping(inspection.suggestedMappingBySheet?.[chosenSheet] || {})
        setImportRows(parsed)
        setImportErrors(parsed.errors || [])
        setImportDuplicateMode('overwrite')
      } else {
        const parsed = parseWorkbook(buffer)
        const { conflicts } = detectFamilyConflicts(parsed.students, state?.students || [], state?.families || [])
        setImportBuffer(buffer)
        setImportInspection(inspection)
        setImportSheetConfig({})
        const chosenSheet = parsed.meta?.sheetName || inspection.suggestedStudentSheet || inspection.sheetNames[0] || ''
        setImportSheet(chosenSheet)
        setImportMapping(parsed.meta?.mapping || inspection.suggestedMappingBySheet?.[chosenSheet] || {})
        setImportRows({ ...parsed, familyConflicts: conflicts })
        setImportErrors(parsed.errors || [])
        setImportDuplicateMode('overwrite')
      }
    } catch (error) {
      setImportFeedback(`Could not read this workbook: ${error.message}`)
      flash(`Could not read this workbook: ${error.message}`, 'error')
    }
  }

  const reparseFullImport = (nextConfig, extra = {}) => {
    if (!importBuffer) return
    setImportFeedback('')
    try {
      const nextScope = extra.importScope || (importScopeMode === 'auto' ? undefined : importScopeMode)
      if (extra.importScope) setImportScopeMode(extra.importScope)
      const freshInspection = extra.importScope
        ? inspectWorkbook(importBuffer, { importScope: extra.importScope })
        : importInspection
      const targetConfig = extra.resetSheetRoles ? undefined : (nextConfig || importSheetConfig)
      const nextMapping = extra.mapping || importMapping
      const targetSheet = extra.mappingSheet || importSheet
      const mappingBySheet = extra.mapping && targetSheet ? { [targetSheet]: extra.mapping } : undefined
      const parsed = parseFullWorkbook(importBuffer, {
        ...(nextScope ? { importScope: nextScope } : {}),
        ...(targetConfig ? { sheetConfig: targetConfig } : {}),
        ...(mappingBySheet ? { mappingBySheet } : {}),
        existingStudents: state?.students || [],
        existingFamilies: state?.families || [],
        defaultTerm: importTerm,
        sessionLabel: state?.settings?.sessionLabel,
      })
      if (freshInspection) setImportInspection(freshInspection)
      setImportSheetConfig(parsed.meta?.sheetConfig || targetConfig || {})
      if (extra.mapping) setImportMapping(nextMapping)
      else if (parsed.meta?.mapping) setImportMapping(parsed.meta.mapping)
      if (parsed.meta?.sheetName) setImportSheet(parsed.meta.sheetName)
      setImportRows(parsed)
      setImportErrors(parsed.errors || [])
    } catch (error) {
      setImportFeedback(`Could not re-parse multi-sheet workbook: ${error.message}`)
      flash(`Could not re-parse multi-sheet workbook: ${error.message}`, 'error')
    }
  }

  const reparseResultImport = ({ sheetName, term } = {}) => {
    if (!importResultBuffer) return
    setImportFeedback('')
    try {
      const targetSheet = sheetName || importResultSheet || importResultInspection?.sheetNames?.[0] || ''
      const targetTerm = term || importTerm
      const parsed = parseResultWorkbook(importResultBuffer, { sheetName: targetSheet, term: targetTerm })
      setImportResultSheet(targetSheet)
      setImportTerm(targetTerm)
      setImportResultRows(parsed)
    } catch (error) {
      setImportFeedback(`Could not re-parse result sheet: ${error.message}`)
      flash(`Could not re-parse result sheet: ${error.message}`, 'error')
    }
  }

  const importResultsWorkbook = async () => {
    if (!importResultRows || !importResultRows.marks.length || importingData) return
    setImportingData(true)
    setImportFeedback('')
    const totalMarks = importResultRows.marks.length
    try {
      setImportProgress({ percent: 25, stageText: `Preparing ${totalMarks} exam marks for ${importTerm}...`, current: 0, total: totalMarks, status: 'processing' })
      await new Promise((r) => setTimeout(r, 120))
      setImportProgress({ percent: 65, stageText: `Saving and validating exam marks for ${importTerm}...`, current: Math.floor(totalMarks * 0.6), total: totalMarks, status: 'processing' })
      await new Promise((r) => setTimeout(r, 150))
      await dataAdapter.importResults({ marks: importResultRows.marks, term: importTerm })
      setImportProgress({ percent: 100, stageText: 'Exam results imported successfully!', current: totalMarks, total: totalMarks, status: 'completed' })
      await refresh()
      setImportResultBuffer(null)
      setImportResultInspection(null)
      setImportResultSheet('')
      setImportResultRows(null)
      setPage('Results')
      flash(`${totalMarks} exam marks imported successfully for ${importTerm}.`)
    } catch (error) {
      const msg = error?.message || 'Could not import exam marks.'
      setImportFeedback(`Result import failed: ${msg}`)
      flash(`Result import failed: ${msg}`, 'error')
      setImportProgress({ percent: 0, stageText: 'Import failed', current: 0, total: totalMarks, status: 'error' })
    } finally {
      setImportingData(false)
    }
  }

  const clearResultsForTerm = async (term) => {
    try {
      await dataAdapter.clearResultsTerm({ term })
      await refresh()
      flash(`All exam marks for ${term} have been cleared.`)
    } catch (error) {
      flash(`Could not clear marks: ${error.message}`, 'error')
    }
  }

  const deleteAllWrongMarks = () => {
    setAppConfirm({
      title: 'Delete All Uploaded Exam Marks',
      message: 'Delete ALL uploaded exam marks across every class and term? All student and fee records will remain intact.',
      confirmLabel: 'Delete All Exam Marks',
      variant: 'danger',
      onConfirm: async () => {
        try {
          const next = await dataAdapter.clearAllMarks(username || role || 'Owner', role)
          setState(next)
          flash('All uploaded exam marks have been deleted.')
        } catch (error) {
          flash(`Could not delete exam marks: ${error.message}`, 'error')
        }
      },
    })
  }

  const reparseImport = ({ sheetName, mapping } = {}) => {
    if (!importBuffer) return
    setImportFeedback('')
    try {
      const targetSheet = sheetName || importSheet || importInspection?.suggestedStudentSheet || ''
      const nextMapping = mapping || (targetSheet === '__ALL__' ? undefined : (importInspection?.suggestedMappingBySheet?.[targetSheet] || {}))
      const parsed = parseWorkbook(importBuffer, { sheetName: targetSheet, ...(nextMapping ? { mapping: nextMapping } : {}) })
      const { conflicts } = detectFamilyConflicts(parsed.students, state?.students || [], state?.families || [])
      setImportSheet(targetSheet)
      setImportSheetConfig({})
      setImportMapping(parsed.meta?.mapping || nextMapping || {})
      setImportRows({ ...parsed, familyConflicts: conflicts })
      setImportErrors(parsed.errors || [])
    } catch (error) {
      setImportFeedback(`Could not re-parse sheet: ${error.message}`)
      flash(`Could not re-parse sheet: ${error.message}`, 'error')
    }
  }

  const fixMissingFamilies = () => {
    if (!importRows) return
    setImportFeedback('')
    const corrected = assignMissingFamilyIds(importRows, state?.students || [], state?.families || [])
    setImportRows(corrected)
    setImportErrors(corrected.errors || [])
    flash('Missing family IDs were assigned automatically (avoiding collisions with existing families).')
  }

  const fixFamilyConflicts = () => {
    if (!importRows) return
    setImportFeedback('')
    const resolved = resolveFamilyIdConflicts(importRows, state?.students || [], state?.families || [])
    setImportRows(resolved)
    setImportErrors(resolved.errors || [])
    const fixed = resolved.meta?.resolvedFamilyConflicts || 0
    flash(
      fixed > 0
        ? `Resolved ${fixed} Family ID conflict${fixed === 1 ? '' : 's'} automatically so existing fathers' names stay protected.`
        : 'All Family IDs match their father names cleanly.'
    )
  }

  const removeDuplicateRowsInImport = () => {
    if (!importRows) return
    setImportFeedback('')
    const cleaned = removeWorkbookDuplicates(importRows)
    const { conflicts } = detectFamilyConflicts(cleaned.students, state?.students || [], state?.families || [])
    setImportRows({ ...cleaned, familyConflicts: conflicts })
    setImportErrors(cleaned.errors || [])
    const removed = cleaned.meta?.removedWorkbookDuplicates || 0
    flash(
      removed > 0
        ? `Removed ${removed} duplicate row${removed === 1 ? '' : 's'} from the Excel preview.`
        : 'No duplicate rows remained in the preview.'
    )
  }

  const removeExistingDuplicatesInImport = () => {
    if (!importRows) return
    setImportFeedback('')
    const cleaned = removeExistingDuplicatesFromImport(importRows, state?.students || [])
    const { conflicts } = detectFamilyConflicts(cleaned.students, state?.students || [], state?.families || [])
    setImportRows({ ...cleaned, familyConflicts: conflicts })
    setImportErrors(cleaned.errors || [])
    const removed = cleaned.meta?.removedExistingDuplicates || 0
    flash(
      removed > 0
        ? `Removed ${removed} already-imported student${removed === 1 ? '' : 's'} from the preview. ${cleaned.students.length} new record${cleaned.students.length === 1 ? '' : 's'} ready to import.`
        : 'No existing duplicate records were found in the preview.'
    )
  }

  const importWorkbook = async () => {
    const hasStudents = (importRows?.students?.length || 0) > 0
    const hasExtras = (importRows?.bills?.length || 0) > 0 || (importRows?.marks?.length || 0) > 0
    if (!importRows || importErrors.length || importingData || (!hasStudents && !hasExtras)) return
    setImportingData(true)
    setImportFeedback('')
    const totalStudents = importRows.students?.length || 0
    const totalBills = importRows.bills?.length || 0
    const totalMarks = importRows.marks?.length || 0
    const totalCount = totalStudents + totalBills + totalMarks
    try {
      setImportProgress({ percent: 15, stageText: 'Inspecting and sanitizing workbook records...', current: 0, total: totalCount, status: 'processing' })
      await new Promise((r) => setTimeout(r, 120))
      setImportProgress({ percent: 45, stageText: 'Filtering active 2026 students & aligning fee ledgers...', current: Math.floor(totalStudents * 0.5), total: totalCount, status: 'processing' })
      await new Promise((r) => setTimeout(r, 150))
      setImportProgress({ percent: 80, stageText: 'Saving records to database and calculating bills...', current: Math.floor(totalCount * 0.8), total: totalCount, status: 'processing' })
      await new Promise((r) => setTimeout(r, 150))

      const sanitizedImport = {
        ...importRows,
        duplicateMode: importDuplicateMode,
        students: (importRows.students || []).map((s) => ({
          ...s,
          fatherName: String(s.fatherName || '').trim() || '—',
          className: String(s.className || '').trim() || 'General',
          sex: String(s.sex || '').trim() || 'Male',
        })),
      }
      const res = await dataAdapter.importData(sanitizedImport)
      setImportProgress({ percent: 100, stageText: 'Import completed successfully!', current: totalCount, total: totalCount, status: 'completed' })
      await refresh()
      setImportBuffer(null)
      setImportInspection(null)
      setImportSheet('')
      setImportSheetConfig({})
      setImportMapping({})
      setImportRows(null)
      setImportErrors([])
      setImportDuplicateMode('overwrite')
      setPage(hasStudents ? 'Students' : (totalMarks > 0 && totalBills === 0 ? 'Results' : 'Fee Register'))
      const extrasSuffix = (totalBills > 0 || totalMarks > 0)
        ? ` (${totalBills} fee bills, ${totalMarks} exam marks)`
        : ''
      if (res && typeof res.imported === 'number' && (res.updated || res.skipped)) {
        flash(`Import complete: ${res.imported} added, ${res.updated || 0} updated, ${res.skipped || 0} skipped${extrasSuffix}.`)
      } else {
        flash(`${totalStudents} student records imported successfully${extrasSuffix}.`)
      }
    } catch (error) {
      const msg = error?.message || 'Could not import records to server.'
      setImportFeedback(`Import failed: ${msg}`)
      flash(`Import failed: ${msg}`, 'error')
      setImportProgress({ percent: 0, stageText: 'Import failed', current: 0, total: totalCount, status: 'error' })
    } finally {
      setImportingData(false)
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
    try {
      localStorage.removeItem('ams-sheets-token')
      localStorage.removeItem('ams-sheets-user')
    } catch {}
    setRole('')
    setUsername('')
    setUserMenuOpen(false)
  }

  if (!state) return (
    <div className="loading-screen">
      <img src="/ams_logo.png" alt="AMS Model School" />
      {loadError ? (
        <div className="loading-error" role="alert" style={{ textAlign: 'center' }}>
          <p>Could not open the school register: {loadError}</p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '12px' }}>
            <button className="primary-button" onClick={() => { setLoadError(''); setLoadAttempt((attempt) => attempt + 1) }}>Try again</button>
            <button className="secondary-button" onClick={() => {
              try {
                localStorage.removeItem('ams-school-data-v3')
                localStorage.removeItem('ams-school-data-v2')
                localStorage.removeItem('ams-school-data')
                sessionStorage.clear()
              } catch {}
              window.location.reload()
            }}>Reset Cache & Reload</button>
          </div>
        </div>
      ) : <p>Opening your school register…</p>}
    </div>
  )
  if (!role) {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets' && !authInitialized) {
      return (
        <FirstRunSetup
          settings={state.settings}
          onComplete={async ({ role: newRole, name: newName, schoolName: newSchoolName }) => {
            setAuthInitialized(true)
            setRole(newRole)
            setUsername(newName)
            setActiveSession({ role: newRole, username: newName })
            if (newSchoolName && newSchoolName !== state.settings?.schoolName) {
              try {
                await dataAdapter.save('settings', { ...state.settings, schoolName: newSchoolName }, newName)
                await refresh()
              } catch { /* silent */ }
            }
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
            const effectiveName = account.name || name
            setRole(effectiveRole)
            setUsername(effectiveName)
            setActiveSession({ role: effectiveRole, username: effectiveName })
            if (import.meta.env.VITE_DATA_MODE === 'sheets') {
              const next = await refresh()
              await maybeAutoUploadOfficialSeed(next, effectiveRole, effectiveName)
            }
          } catch (error) {
            throw new Error(error.message)
          }
        }}
      />
    )
  }

  const visibleNavigation = NAVIGATION.filter(([label]) => !(label === 'History' && role !== 'Owner'))
  const openProfile = (student) => {
    confirmNavigation(() => {
      setSelectedStudent(student)
      setPage('Student Profile')
    })
  }

  const handleSignOutClick = () => {
    confirmNavigation(() => {
      handleSignOut()
    })
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block"><img src={state.settings.logo || '/ams_logo.png'} alt="AMS logo" /><span>{state.settings.schoolName || 'AMS Model School'}<small>Student management</small></span></div>
        <nav>
          {NAVIGATION_MAIN.map(([label, Icon]) => (
            <button
              className={page === label ? 'nav-link active' : 'nav-link'}
              key={label}
              onClick={() => {
                if (label === 'Settings') setSettingsInitialSection('')
                navigate(label)
                setImportRows(null)
              }}
            >
              <Icon size={19} />
              <span>{label}</span>
              {isPageDirty(label) && (
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 ml-auto" title="Unsaved changes on this page" />
              )}
            </button>
          ))}
          <div className="pt-3 pb-1 px-3 mt-2 border-t border-white/10">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200/80">More Tools</span>
          </div>
          {visibleNavigation.filter(([label]) => NAVIGATION_MORE.some(([moreLabel]) => moreLabel === label)).map(([label, Icon]) => (
            <button
              className={page === label ? 'nav-link active' : 'nav-link'}
              key={label}
              onClick={() => {
                navigate(label)
                setImportRows(null)
              }}
            >
              <Icon size={19} />
              <span>{label}</span>
              {isPageDirty(label) && (
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0 ml-auto" title="Unsaved changes on this page" />
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span
            className="role-pill"
            title={role === 'Owner' ? 'Signed in as Owner (Full Access)' : 'Signed in as Admin (Daily Operations — Sign in as Owner for full Settings & Backup access)'}
          >
            <Shield size={15} />{role} access
          </span>
          <button className="nav-link" onClick={handleSignOutClick}>
            <LogOut size={18} />Sign out
          </button>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}><Menu /></button>
          <img className="mobile-logo" src={state.settings.logo || '/ams_logo.png'} alt="" />
          <div className="top-brand"><img src={state.settings.logo || '/ams_logo.png'} alt="" /><strong>{state.settings.schoolName || 'AMS Model School'}</strong></div>
          <div className="top-search"><Search size={19} /><input aria-label="Search name, Reg. No. or family" placeholder="Search name, Reg. No. or family…" value={query} onChange={(event) => { setQuery(event.target.value); if (event.target.value) navigate('Students') }} /><kbd>⌘ K</kbd></div>
          <div className="top-actions">
            <button className="backup-button" onClick={downloadBackup}><ArrowDownToLine size={18} /><span>Excel Backup</span></button>
            <span className="top-divider" />
            <div className="user-menu-wrap">
              <button className="user-menu-btn" onClick={() => setUserMenuOpen(!userMenuOpen)} aria-label="User menu" aria-expanded={userMenuOpen}>
                <span className="user-avatar">{(username || 'U')[0]}</span>
                <span className="user-label">{username || 'User'}<small>{role}</small></span>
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
                    setUserMenuOpen(false)
                    handleSignOutClick()
                  }}><LogOut size={16} /> Sign out</button>
                </div>
              )}
            </div>
          </div>
        </header>

        {role === 'Owner' && !nameBannerDismissed && migrationCount > 0 && (
          <div className="name-migration-banner bg-amber-500 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-semibold shadow-sm z-30">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-amber-100 shrink-0" />
              <span>Please set the real names in Settings &gt; Users.</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setNameBannerDismissed(true)
                  try { sessionStorage.setItem('ams-name-banner-dismissed', 'true') } catch {}
                  setSettingsInitialSection('Users and security')
                  navigate('Settings')
                }}
                className="px-3 py-1 bg-amber-600 hover:bg-amber-700 rounded-lg text-white font-bold transition-colors"
              >
                Open Users
              </button>
              <button
                type="button"
                onClick={() => {
                  setNameBannerDismissed(true)
                  try { sessionStorage.setItem('ams-name-banner-dismissed', 'true') } catch {}
                }}
                className="p-1 hover:bg-amber-600 rounded-lg text-amber-100 hover:text-white"
                aria-label="Dismiss banner"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}

        {mobileMenuOpen && <div className="mobile-menu-panel">{visibleNavigation.map(([label, Icon]) => <button key={label} onClick={() => { if (label === 'Settings') setSettingsInitialSection(''); if (navigate(label)) setMobileMenuOpen(false) }}><Icon size={17} />{label}</button>)}</div>}
        {(offline || queuedWrites > 0) && <div className="offline-banner">{offline ? 'You’re offline — your school data is safely stored on this device.' : `Internet restored — syncing ${queuedWrites} saved change${queuedWrites === 1 ? '' : 's'}…`}</div>}
        {autoSeedStatus && (
          <div
            role={autoSeedStatus.status === 'error' ? 'alert' : 'status'}
            className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-semibold z-30 border-b ${
              autoSeedStatus.status === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-blue-50 border-blue-200 text-blue-950'
            }`}
          >
            <div className="flex items-center gap-2">
              {autoSeedStatus.status === 'error'
                ? <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                : <RefreshCw size={16} className="text-blue-700 animate-spin shrink-0" />}
              <span>{autoSeedStatus.message}</span>
            </div>
            {autoSeedStatus.status === 'error' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => maybeAutoUploadOfficialSeed(state, role, username)}
                  className="px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
                >
                  Retry Upload
                </button>
                <button
                  type="button"
                  onClick={() => setAutoSeedStatus(null)}
                  className="p-1 rounded-lg hover:bg-rose-100 text-rose-700"
                  aria-label="Dismiss"
                >
                  <X size={15} />
                </button>
              </div>
            )}
          </div>
        )}
        <ToastViewport toasts={toasts} onClose={dismissToast} />
        <main className={`page-content${toasts.length ? ' has-toasts' : ''}`} style={toasts.length ? { '--toast-count': Math.min(toasts.length, 5) } : undefined}>
          <ErrorBoundary key={page} pageName={page} onReset={() => setPage('Dashboard')}>
            {page === 'Dashboard' && <Dashboard students={activeStudents} bills={currentBills} payments={state.payments || []} month={month} advanceCredits={state.advanceCredits || []} expected={expected} received={receivedTotal} waived={waived} settings={state.settings} onNavigate={navigate} onAdd={() => setShowAdmission(true)} onSearch={() => document.querySelector('.top-search input')?.focus()} onProfile={openProfile} />}
            {page === 'Students' && <StudentsPage students={visibleStudentRecords} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} onProfile={openProfile} onNavigate={navigate} onAdd={() => setShowAdmission(true)} bills={currentBills} payments={state.payments || []} month={month} settings={state.settings} advanceCredits={state.advanceCredits || []} />}
            {page === 'Student Profile' && selectedStudent && <ProfilePage student={selectedStudent} state={state} month={month} billsMap={currentBills} onPreview={setPreview} onBack={() => navigate('Students')} onSelectStudent={setSelectedStudent} onEditStudent={() => setEditingStudent(selectedStudent)} onReadmit={(student) => setReadmittingStudent(student)} role={role} username={username} onChangeStatus={changeStudentStatus} onDeleteStudent={deleteStudent} refresh={refresh} flash={flash} />}
            {page === 'Fee Register' && <FeeRegister students={visibleStudents} allStudents={activeStudents} state={state} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onSave={save} onSetReceived={setReceived} refresh={refresh} flash={flash} onProfile={openProfile} expanded={expandedFamilies} setExpanded={setExpandedFamilies} onPreview={setPreview} onMakeBills={makeBills} role={role} username={username} />}
            {page === 'Bills & Print' && <BillsPage students={visibleStudents} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onMakeBills={makeBills} onPreview={setPreview} role={role} state={state} />}
            {page === 'Results' && <ResultsPage students={activeStudents} state={state} onSaveMarks={saveMarks} onPreview={setPreview} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} flash={flash} onDirtyChange={setResultsDirty} onProfile={openProfile} onNavigate={navigate} setSettingsInitialSection={setSettingsInitialSection} refresh={refresh} username={username} role={role} onDeleteAllMarks={deleteAllWrongMarks} />}
            {page === 'Promotion' && <PromotionPage students={activeStudents} state={state} onSave={save} refresh={refresh} flash={flash} role={role} />}
            {page === 'Reports' && <ReportsPage students={activeStudents} bills={currentBills} payments={state.payments || []} settings={state.settings} advanceCredits={state.advanceCredits || []} month={month} setMonth={setMonth} onPreview={setPreview} role={role} username={username} refresh={refresh} flash={flash} />}
            {page === 'History' && role === 'Owner' && <HistoryPage history={state.history || []} />}
            {page === 'Settings' && <SettingsPage state={state} refresh={refresh} flash={flash} role={role} username={username} onDirtyChange={setSettingsDirty} initialSection={settingsInitialSection} />}
          </ErrorBoundary>
          <button className="help-button no-print" title={`Help for ${page}`} onClick={() => flash(`${PAGE_DESCRIPTIONS[page] || 'Choose a school task from the menu.'} If you need help, contact the school Owner.`)}> ? <span>Help</span></button>
        </main>
      </div>

      {/* Sticky Bar for Unsaved Changes */}
      {isDirty() && (
        <div className="unsaved-sticky-bar fixed bottom-[62px] md:bottom-0 left-0 md:left-[220px] min-[1151px]:left-[248px] right-0 z-40 bg-amber-50/95 backdrop-blur-sm border-t-2 border-amber-400 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} className="text-amber-600 shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-amber-900">
              {getDirtyCount()} unsaved change{getDirtyCount() === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {showSavedBadge && (
              <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2.5 py-1 rounded-lg">
                ✓ Saved
              </span>
            )}
            <button
              type="button"
              onClick={discardAll}
              className="btn-sticky-discard px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors shadow-sm"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await saveAll()
                  flash('All changes saved successfully.')
                } catch (err) {
                  flash(`Could not save: ${err.message}`, 'error')
                }
              }}
              className="btn-sticky-save px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Idle Session Warning Modal */}
      {idleWarning && (
        <div className="idle-warning-modal fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-amber-300 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">Session Expiring Soon</h3>
                <p className="text-sm text-slate-600 mt-1">
                  You have unsaved changes. Your session will expire in 60 seconds due to inactivity.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIdleWarning(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Stay signed in
              </button>
              <button
                type="button"
                onClick={async () => {
                  await saveAll()
                  setIdleWarning(false)
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700"
              >
                Save changes now
              </button>
            </div>
          </div>
        </div>
      )}

      {showAdmission && <AdmissionModal students={activeStudents} classOrder={state.settings.classOrder} settings={state.settings} onClose={() => setShowAdmission(false)} onSubmit={addStudent} role={role} />}
      {editingStudent && <AdmissionModal key={editingStudent.id} students={activeStudents} classOrder={state.settings.classOrder} settings={state.settings} initialStudent={editingStudent} title="Edit student" submitLabel="Save changes" onClose={() => setEditingStudent(null)} onSubmit={editStudent} role={role} />}
      {readmittingStudent && <ReadmissionModal student={readmittingStudent} students={activeStudents} classOrder={state.settings.classOrder} role={role} username={username} onClose={() => setReadmittingStudent(null)} onSubmit={handleReadmitStudent} />}
      {preview && <PrintPreview preview={preview} students={activeStudents} state={state} month={month} onClose={() => setPreview(null)} />}
      {appConfirm && (
        <div className="modal-overlay" style={{ zIndex: 75 }} onMouseDown={(e) => !appConfirmBusy && e.target === e.currentTarget && setAppConfirm(null)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${appConfirm.variant === 'danger' ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`}>
                <AlertTriangle size={20} />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900">{appConfirm.title}</h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{appConfirm.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" disabled={appConfirmBusy} onClick={() => setAppConfirm(null)}>Cancel</Button>
              <Button
                variant={appConfirm.variant === 'danger' ? 'danger' : 'primary'}
                loading={appConfirmBusy}
                onClick={async () => {
                  setAppConfirmBusy(true)
                  try {
                    await appConfirm.onConfirm?.()
                  } finally {
                    setAppConfirmBusy(false)
                    setAppConfirm(null)
                  }
                }}
              >
                {appConfirm.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </div>
      )}
      <nav className="mobile-tabs">{[['Dashboard', Home], ['Students', Users], ['Fee Register', CircleDollarSign], ['Bills & Print', Printer]].map(([label, Icon]) => <button key={label} className={tab === label ? 'selected' : ''} onClick={() => { if (navigate(label)) setTab(label) }}><Icon size={19} /><span>{label === 'Fee Register' ? 'Fees' : label.split(' ')[0]}</span></button>)}</nav>
    </div>
  )
}

function App() {
  return (
    <DirtyProvider>
      <AppContent />
    </DirtyProvider>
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

function AuthBrandPanel({ settings }) {
  return (
    <div className="login-brand-panel">
      <div className="brand-glow-circle circle-1" />
      <div className="brand-glow-circle circle-2" />
      <div className="login-brand-content">
        <div className="login-logo-wrap">
          <img src={settings.logo || '/ams_logo.png'} alt={`${settings.schoolName || 'AMS Model School'} logo`} />
        </div>
        <h1>{settings.schoolName || 'AMS Model School'}</h1>
        <p className="login-brand-tagline">Student management made simple, private, and calm.</p>
        <div className="login-brand-points">
          <div className="point-item">
            <CheckCircle2 size={18} className="text-emerald-300 shrink-0" />
            <span>Your records stay private</span>
          </div>
          <div className="point-item">
            <CheckCircle2 size={18} className="text-emerald-300 shrink-0" />
            <span>Works even without internet</span>
          </div>
          <div className="point-item">
            <CheckCircle2 size={18} className="text-emerald-300 shrink-0" />
            <span>Easy for everyone</span>
          </div>
        </div>
      </div>
      <div className="text-[11px] text-white/70">
        AMS Model School · Offline-ready school register
      </div>
    </div>
  )
}

function FirstRunSetup({ settings = DEFAULT_SETTINGS, onComplete }) {
  const [step, setStep] = useState(1) // Step 1: School Name, Step 2: Owner, Step 3: Admin
  const [schoolName, setSchoolName] = useState(() => settings.schoolName || 'AMS Model School')
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [confirmOwnerPassword, setConfirmOwnerPassword] = useState('')
  const [showOwnerPassword, setShowOwnerPassword] = useState(false)
  const [showConfirmOwnerPassword, setShowConfirmOwnerPassword] = useState(false)

  const [adminName, setAdminName] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('')
  const [showAdminPassword, setShowAdminPassword] = useState(false)
  const [showConfirmAdminPassword, setShowConfirmAdminPassword] = useState(false)

  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleStep1Next = (e) => {
    e.preventDefault()
    setError('')
    if (!schoolName.trim()) {
      setError('Please enter your school name.')
      return
    }
    setStep(2)
  }

  const handleStep2Next = (e) => {
    e.preventDefault()
    setError('')
    if (!ownerName.trim()) {
      setError('Please enter the School Owner’s full name.')
      return
    }
    if (ownerPassword.length < 6) {
      setError('Owner password must be at least 6 characters long.')
      return
    }
    if (ownerPassword !== confirmOwnerPassword) {
      setError('Owner passwords do not match. Please verify.')
      return
    }
    setStep(3)
  }

  const handleFinishWithAdmin = async (e) => {
    e.preventDefault()
    setError('')
    if (!adminName.trim()) {
      setError('Please enter the Administrator’s full name.')
      return
    }
    if (adminPassword.length < 6) {
      setError('Admin password must be at least 6 characters long.')
      return
    }
    if (adminPassword !== confirmAdminPassword) {
      setError('Admin passwords do not match. Please verify.')
      return
    }
    setSaving(true)
    try {
      await initializeFirstRunPasswords({
        ownerPassword,
        adminPassword,
        ownerName: ownerName.trim(),
        adminName: adminName.trim(),
        ownerPhone: ownerPhone.trim(),
        ownerEmail: ownerEmail.trim(),
        skipAdmin: false,
      })
      onComplete?.({ role: 'Owner', name: ownerName.trim(), schoolName: schoolName.trim() })
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  const handleSkipAdmin = async () => {
    setError('')
    setSaving(true)
    try {
      await initializeFirstRunPasswords({
        ownerPassword,
        ownerName: ownerName.trim(),
        ownerPhone: ownerPhone.trim(),
        ownerEmail: ownerEmail.trim(),
        skipAdmin: true,
      })
      onComplete?.({ role: 'Owner', name: ownerName.trim(), schoolName: schoolName.trim() })
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-split-container">
        <AuthBrandPanel settings={{ ...settings, schoolName }} />

        <div className="login-form-panel">
          <div className="login-card-content">
            {/* 3-Step Indicator */}
            <div className="flex items-center gap-2 mb-2">
              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                step === 1 ? 'bg-blue-100 text-blue-800' : step === 2 ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'
              }`}>
                Step {step} of 3: {step === 1 ? 'School Name' : step === 2 ? 'School Owner' : 'Administrator'}
              </span>
              <div className="flex-1 flex gap-1.5 h-1.5 ml-2">
                <div className={`h-full flex-1 rounded-full transition-colors ${step >= 1 ? 'bg-blue-600' : 'bg-slate-200'}`} />
                <div className={`h-full flex-1 rounded-full transition-colors ${step >= 2 ? 'bg-blue-600' : 'bg-slate-200'}`} />
                <div className={`h-full flex-1 rounded-full transition-colors ${step >= 3 ? 'bg-blue-600' : 'bg-slate-200'}`} />
              </div>
            </div>

            <div className="login-form-header">
              <h2>
                {step === 1 && 'Welcome to Your School System'}
                {step === 2 && 'Set Up School Owner'}
                {step === 3 && 'Set Up School Administrator'}
              </h2>
              <p>
                {step === 1 && 'Enter your school name to personalize fee slips, result cards, and reports.'}
                {step === 2 && 'The Owner account holds master authority over school fees, settings, and staff.'}
                {step === 3 && 'The Administrator manages everyday tasks like student records, fees, and results.'}
              </p>
            </div>

            {step === 1 && (
              <form onSubmit={handleStep1Next} className="login-fields-form">
                <label>
                  <span>School name</span>
                  <input
                    type="text"
                    value={schoolName}
                    onChange={(e) => { setSchoolName(e.target.value); setError('') }}
                    placeholder="e.g. AMS Model School"
                    required
                    autoFocus
                  />
                  <span className="text-[11px] text-slate-500 font-normal mt-0.5">
                    This appears at the top of all printed vouchers, results, and invoices.
                  </span>
                </label>

                {error && <div className="form-error" role="alert">{error}</div>}

                <div className="pt-2">
                  <button type="submit" className="primary-button login-submit">
                    <span>Next: Set School Owner</span>
                    <ChevronRight size={18} />
                  </button>
                </div>
              </form>
            )}

            {step === 2 && (
              <form onSubmit={handleStep2Next} className="login-fields-form">
                <label>
                  <span>Owner full name</span>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => { setOwnerName(e.target.value); setError('') }}
                    placeholder="Enter full name"
                    required
                    autoFocus
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label>
                    <span>Phone number (optional)</span>
                    <input
                      type="tel"
                      value={ownerPhone}
                      onChange={(e) => setOwnerPhone(e.target.value)}
                      placeholder="e.g. 0300-1234567"
                    />
                  </label>
                  <label>
                    <span>Email address (optional)</span>
                    <input
                      type="email"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      placeholder="e.g. owner@school.pk"
                    />
                  </label>
                </div>

                <label>
                  <span>Owner password</span>
                  <div className="password-input-wrapper">
                    <input
                      type={showOwnerPassword ? 'text' : 'password'}
                      value={ownerPassword}
                      onChange={(e) => { setOwnerPassword(e.target.value); setError('') }}
                      placeholder="At least 6 characters"
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowOwnerPassword(!showOwnerPassword)}
                      tabIndex={-1}
                      aria-label={showOwnerPassword ? 'Hide password' : 'Show password'}
                    >
                      {showOwnerPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500 font-normal mt-0.5">
                    Minimum 6 characters. Use letters and numbers.
                  </span>
                </label>

                <label>
                  <span>Confirm Owner password</span>
                  <div className="password-input-wrapper">
                    <input
                      type={showConfirmOwnerPassword ? 'text' : 'password'}
                      value={confirmOwnerPassword}
                      onChange={(e) => { setConfirmOwnerPassword(e.target.value); setError('') }}
                      placeholder="Repeat Owner password"
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowConfirmOwnerPassword(!showConfirmOwnerPassword)}
                      tabIndex={-1}
                      aria-label={showConfirmOwnerPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmOwnerPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>

                {error && <div className="form-error" role="alert">{error}</div>}

                <div className="pt-2 flex items-center gap-3">
                  <button
                    type="button"
                    className="secondary-button min-h-[44px] px-4"
                    onClick={() => { setStep(1); setError('') }}
                  >
                    Back
                  </button>
                  <button type="submit" className="primary-button login-submit flex-1">
                    <span>Next: Set Administrator</span>
                    <ChevronRight size={18} />
                  </button>
                </div>
              </form>
            )}

            {step === 3 && (
              <form onSubmit={handleFinishWithAdmin} className="login-fields-form">
                <label>
                  <span>Administrator full name</span>
                  <input
                    type="text"
                    value={adminName}
                    onChange={(e) => { setAdminName(e.target.value); setError('') }}
                    placeholder="Enter administrator full name"
                    required
                    autoFocus
                  />
                </label>

                <label>
                  <span>Administrator password</span>
                  <div className="password-input-wrapper">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      value={adminPassword}
                      onChange={(e) => { setAdminPassword(e.target.value); setError('') }}
                      placeholder="At least 6 characters"
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                      tabIndex={-1}
                      aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    >
                      {showAdminPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500 font-normal mt-0.5">
                    Minimum 6 characters. Used for daily office operations.
                  </span>
                </label>

                <label>
                  <span>Confirm Administrator password</span>
                  <div className="password-input-wrapper">
                    <input
                      type={showConfirmAdminPassword ? 'text' : 'password'}
                      value={confirmAdminPassword}
                      onChange={(e) => { setConfirmAdminPassword(e.target.value); setError('') }}
                      placeholder="Repeat Administrator password"
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowConfirmAdminPassword(!showConfirmAdminPassword)}
                      tabIndex={-1}
                      aria-label={showConfirmAdminPassword ? 'Hide password' : 'Show password'}
                    >
                      {showConfirmAdminPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>

                {error && <div className="form-error" role="alert">{error}</div>}

                <div className="pt-2 space-y-2">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      className="secondary-button min-h-[44px] px-4"
                      onClick={() => { setStep(2); setError('') }}
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      className="primary-button login-submit flex-1"
                      disabled={saving}
                    >
                      <CheckCircle2 size={18} />
                      <span>{saving ? 'Saving...' : 'Finish & Open School'}</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleSkipAdmin}
                    disabled={saving}
                    className="w-full text-center py-2 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors"
                  >
                    Skip, I will add an Admin later
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function Login({ onLogin, settings = DEFAULT_SETTINGS }) {
  const isSheetsMode = import.meta.env.VITE_DATA_MODE === 'sheets'
  const [role, setRole] = useState('Owner')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [lockout, setLockout] = useState(getLockoutState)
  const [users, setUsers] = useState(() => (isSheetsMode ? [] : listLocalUsers()))
  const [sheetsStatus, setSheetsStatus] = useState(() => ({
    checking: isSheetsMode && Boolean(import.meta.env.VITE_APPS_SCRIPT_URL),
    connected: null,
    accessError: false,
    isLegacyScript: false,
    message: '',
    hasOwner: null,
    hasAdmin: null,
  }))
  const verifySheetsConnection = useCallback(async () => {
    if (!isSheetsMode || !import.meta.env.VITE_APPS_SCRIPT_URL || typeof dataAdapter.checkConnection !== 'function') return
    setSheetsStatus((prev) => ({ ...prev, checking: true }))
    const res = await dataAdapter.checkConnection()
    setSheetsStatus({
      checking: false,
      connected: Boolean(res?.connected),
      accessError: Boolean(res?.accessError),
      isLegacyScript: Boolean(res?.isLegacyScript),
      message: res?.message || '',
      hasOwner: res?.hasOwner ?? null,
      hasAdmin: res?.hasAdmin ?? null,
    })
  }, [isSheetsMode])
  useEffect(() => {
    verifySheetsConnection()
  }, [verifySheetsConnection])
  useEffect(() => {
    if (!isSheetsMode) {
      setUsers(listLocalUsers())
    }
  }, [isSheetsMode, role])
  const [selectedUserKey, setSelectedUserKey] = useState('')
  const [sheetsAccountName, setSheetsAccountName] = useState(() => {
    try { return localStorage.getItem('ams-sheets-last-user-Owner') || '' } catch { return '' }
  })

  const switchRole = (nextRole) => {
    setRole(nextRole)
    setError('')
    if (isSheetsMode) {
      try {
        setSheetsAccountName(localStorage.getItem(`ams-sheets-last-user-${nextRole}`) || '')
      } catch {
        setSheetsAccountName('')
      }
    }
  }

  const roleUsers = useMemo(() => {
    return users.filter((u) => u.role === role && u.active !== false)
  }, [users, role])

  const effectiveSelectedUser = useMemo(() => {
    return roleUsers.find((u) => u.key === selectedUserKey || u.id === selectedUserKey || u.name === selectedUserKey) || roleUsers[0]
  }, [roleUsers, selectedUserKey])

  useEffect(() => {
    if (roleUsers.length && (!selectedUserKey || !roleUsers.some((u) => u.key === selectedUserKey || u.name === selectedUserKey))) {
      setSelectedUserKey(roleUsers[0]?.name || roleUsers[0]?.key || '')
    }
  }, [role, roleUsers])

  useEffect(() => {
    if (!lockout.isLocked) return undefined
    const timer = setInterval(() => {
      const state = getLockoutState()
      setLockout(state)
      if (!state.isLocked) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [lockout.isLocked])

  const submit = async (event) => {
    event.preventDefault()
    if (lockout.isLocked) {
      setError(`Login is locked. Please wait ${lockout.remainingSeconds} seconds.`)
      return
    }
    const targetName = isSheetsMode ? sheetsAccountName.trim() : (effectiveSelectedUser?.name || role)
    if (isSheetsMode && !targetName) {
      setError(`Enter your ${role} account name to sign in.`)
      return
    }
    if (!password.trim()) {
      setError('Enter your password to open the school office.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await onLogin(role, targetName, password)
      if (isSheetsMode) {
        try { localStorage.setItem(`ams-sheets-last-user-${role}`, targetName) } catch { /* silent */ }
      }
    } catch (loginError) {
      setError(loginError.message)
      setLockout(getLockoutState())
    } finally {
      setSubmitting(false)
    }
  }

  const loginDisabled = lockout.isLocked || (!isSheetsMode && roleUsers.length === 0)

  return (
    <div className="login-page">
      <div className="login-split-container">
        <AuthBrandPanel settings={settings} />

        <div className="login-form-panel">
          <div className="login-card-content">
            <div className="login-form-header">
              <span className="eyebrow">SCHOOL OFFICE</span>
              <h2>Welcome back</h2>
              <p>Choose your account and enter your password.</p>
              {isSheetsMode && (
                !import.meta.env.VITE_APPS_SCRIPT_URL ? (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-800">
                    <AlertTriangle size={12} /> Set VITE_APPS_SCRIPT_URL to connect School Google Sheet
                  </div>
                ) : sheetsStatus.checking ? (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700">
                    Checking School Google Sheet connection...
                  </div>
                ) : sheetsStatus.connected ? (
                  <div className="mt-2 space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                      <CheckCircle2 size={12} /> Connected to School Google Sheet
                      {sheetsStatus.hasOwner && sheetsStatus.hasAdmin ? ' · Owner & Admin ready' : ''}
                    </div>
                    {sheetsStatus.hasOwner === false && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                        Owner account not found in Google Sheet yet. Reload your Google Sheet and run <strong>AMS School Office → 2. Create Owner Account</strong>.
                      </div>
                    )}
                    {sheetsStatus.hasOwner === true && sheetsStatus.hasAdmin === false && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                        Owner is ready, but <strong>no Admin account exists yet</strong>. Sign in as Owner → <strong>Settings → Users &amp; security → Create Admin Account</strong>, or use Google Sheet menu <strong>AMS School Office → 3. Create Admin Account</strong>.
                      </div>
                    )}
                    {sheetsStatus.isLegacyScript && (
                      <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-900">
                        Update recommended: Open your Google Sheet → <strong>Extensions → Apps Script</strong>, paste the latest <code>backend/Code.gs</code>, and click <strong>Deploy → New version</strong> for full Admin &amp; live sync features.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mt-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle size={14} className="shrink-0" /> Google Sheet Connection Blocked
                    </div>
                    <p className="leading-relaxed">{sheetsStatus.message}</p>
                    <button
                      type="button"
                      onClick={verifySheetsConnection}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
                    >
                      <RefreshCw size={12} /> Test Connection Again
                    </button>
                  </div>
                )
              )}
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
              {/* Selectable Role Cards */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700">Select your account role</span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => switchRole('Owner')}
                    disabled={lockout.isLocked}
                    className={`role-card-owner p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between min-h-[96px] ${
                      role === 'Owner'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20 shadow-sm'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        role === 'Owner' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        <Shield size={16} />
                      </div>
                      {role === 'Owner' && (
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div>
                      <strong className="block text-sm font-extrabold text-slate-900">Owner</strong>
                      <span className="text-[11px] text-slate-500 font-medium">Full system access</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => switchRole('Admin')}
                    disabled={lockout.isLocked}
                    className={`role-card-admin p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between min-h-[96px] ${
                      role === 'Admin'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20 shadow-sm'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                        role === 'Admin' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        <UserCheck size={16} />
                      </div>
                      {role === 'Admin' && (
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div>
                      <strong className="block text-sm font-extrabold text-slate-900">Admin</strong>
                      <span className="text-[11px] text-slate-500 font-medium">Daily school tasks</span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Select User Name if multiple or enter name in Sheets cloud mode */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700">Account holder</span>
                {isSheetsMode ? (
                  <input
                    type="text"
                    value={sheetsAccountName}
                    onChange={(e) => { setSheetsAccountName(e.target.value); setError('') }}
                    placeholder={role === 'Owner' ? 'Enter Owner name (e.g. Moafia)' : 'Enter Admin name'}
                    disabled={lockout.isLocked}
                    className="w-full h-11 px-3.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    autoComplete="username"
                    autoFocus
                  />
                ) : roleUsers.length > 1 ? (
                  <select
                    className="w-full h-11 px-3 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-800"
                    value={effectiveSelectedUser?.name || ''}
                    onChange={(e) => { setSelectedUserKey(e.target.value); setError('') }}
                  >
                    {roleUsers.map((u) => (
                      <option key={u.id || u.key} value={u.name}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                ) : roleUsers.length === 1 ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs font-bold text-slate-800">
                    <span className="account-holder-name">{effectiveSelectedUser?.name}</span>
                    <span className="text-slate-400 font-normal">{role}</span>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-800">
                    No active {role} account exists yet.
                  </div>
                )}
              </div>

              <label>
                <span>Password</span>
                <div className="password-input-wrapper">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    placeholder="Enter password"
                    disabled={loginDisabled}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      setError('')
                    }}
                    autoFocus={!isSheetsMode}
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
                disabled={submitting || loginDisabled}
              >
                <span>{submitting ? 'Verifying...' : 'Open school office'}</span>
                <ChevronRight size={18} />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Dashboard({ students, bills, payments = [], month = '', advanceCredits = [], expected, received, waived, settings, onNavigate, onAdd, onSearch, onProfile }) {
  const accounts = students.map((student) => resolveStudentMonthAccount({
    student,
    bills,
    payments,
    settings,
    month,
    advanceCredits,
  }))
  const derivedExpected = expected !== undefined ? expected : accounts.reduce((sum, a) => sum + a.totalPayable, 0)
  const derivedReceived = received !== undefined ? received : accounts.reduce((sum, a) => sum + a.alreadyReceived, 0)
  const pending = Math.max(0, derivedExpected - derivedReceived)
  const outstandingCount = accounts.filter((a) => a.remaining > 0).length
  const cardData = [
    { title: 'Active students', value: students.length.toLocaleString(), foot: 'Currently enrolled', icon: Users, accent: 'blue' },
    { title: 'Expected this month', value: formatMoney(derivedExpected), foot: 'Total school billing', icon: WalletCards, accent: 'gold' },
    { title: 'Fees received', value: formatMoney(derivedReceived), foot: 'Recorded this month', icon: CircleDollarSign, accent: 'green' },
    { title: 'Pending balance', value: formatMoney(pending), foot: `${outstandingCount} students outstanding`, icon: Activity, accent: 'red' },
  ]
  const quickActions = [
    { title: 'Add a student', text: 'Start a new admission', icon: Plus, onClick: onAdd, className: 'qa-blue' },
    { title: 'Receive fee', text: 'Record student fee collections', icon: CircleDollarSign, onClick: () => onNavigate('Fee Register'), className: 'qa-green' },
    { title: 'Print vouchers', text: 'Preview and print fee slips', icon: Printer, onClick: () => onNavigate('Bills & Print'), className: 'qa-gold' },
    { title: 'Enter marks', text: 'Record class exam marks', icon: BookOpen, onClick: () => onNavigate('Results'), className: 'qa-slate' },
    { title: 'Find a student', text: 'Search your register', icon: Search, onClick: onSearch, className: 'qa-slate' },
  ]
  return <div className="dashboard-content"><section className="welcome-banner"><div><span className="welcome-label">YOUR SCHOOL, AT A GLANCE</span><h2>A great day to make a difference.</h2><p>Welcome back. Your school office is ready to go.</p><button onClick={() => onNavigate('Students')}>View student register <ChevronRight size={17} /></button></div><div className="welcome-art"><img src={settings.logo || '/ams_logo.png'} alt="" /><span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✳</span><span className="art-spark spark-three">✦</span></div><div className="welcome-index">01 <span>/ 04</span></div></section>
    <div className="section-title"><div><h2>Your school today</h2><p>A clear picture of how things are going.</p></div><span className="update-tag"><span /> LIVE SNAPSHOT</span></div>
    <section className="stat-grid">{cardData.map(({ title, value, foot, icon: Icon, accent }) => <article className="stat-card" key={title}><div className={`stat-icon ${accent}`}><Icon size={19} /></div><span className="stat-label">{title}</span><strong>{value}</strong><small>{foot}</small></article>)}</section>
    <section className="quick-section"><div className="section-title"><div><h2>What would you like to do?</h2><p>Your everyday school tasks, all in one place.</p></div></div><div className="quick-grid">{quickActions.map(({ title, text, icon: Icon, onClick, className }) => <button className={`quick-card ${className}`} key={title} onClick={onClick}><div className="quick-icon"><Icon size={20} /></div><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={18} className="quick-chevron" /></button>)}</div></section>
    <div className="dashboard-bottom"><section className="panel latest-panel"><div className="panel-heading"><div><h3>Recently enrolled</h3><p>The latest students added to your register.</p></div><button onClick={() => onNavigate('Students')}>View all <ChevronRight size={15} /></button></div><div className="recent-list">{students.slice(-5).reverse().map((student) => <div className="recent-row cursor-pointer" key={student.id} onClick={() => onProfile && onProfile(student)} title="Click to view student profile"><img src={student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{student.name}</strong><small>{student.fatherName || 'Family'} · Reg. {student.regNo}</small></span><span className="class-tag">{student.className || '—'}</span></div>)}</div></section><section className="panel welcome-side"><div className="side-top"><div className="side-icon"><GraduationCap size={21} /></div><span>THE AMS PROMISE</span></div><h3>Good records.<br />Brighter futures.</h3><p>Keep admissions, fees and results together in one easy-to-use school register.</p><button onClick={() => onNavigate('Students')}>Explore your students <ChevronRight size={16} /></button><span className="side-number">AMS</span></section></div>
    <div className="waived-note"><span className="waived-dot" />{waived} students currently have No Fee status</div>
  </div>
}

export function StudentsPage({
  students,
  classes,
  classFilter,
  setClassFilter,
  onProfile,
  onNavigate,
  onAdd,
  bills = null,
  payments = [],
  month = '',
  settings = DEFAULT_SETTINGS,
  advanceCredits = [],
}) {
  const [sort, setSort] = useState('name')
  const [statusFilter, setStatusFilter] = useState('Active')
  const filteredStudents = students.filter((student) => {
    if (statusFilter === 'All statuses') return true
    if (statusFilter === 'Left students' || statusFilter === 'Left School') return (student.status || 'Active') === 'Left School'
    return (student.status || 'Active') === statusFilter
  })
  const sorted = [...filteredStudents].sort((a, b) => String(a[sort] || '').localeCompare(String(b[sort] || ''), undefined, { numeric: true }))
  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        subtitle="Find students and families, review records, and add a new admission."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={Plus} onClick={onAdd}>Add student</Button>
          </div>
        }
      />
      <section className="panel grid-panel">
        <div className="grid-toolbar">
          <div className="filter-group">
            <label htmlFor="student-class-filter">Class</label>
            <select id="student-class-filter" aria-label="Class" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
              {classes.map((name) => <option key={name}>{name}</option>)}
            </select>
          </div>
          <div className="filter-group">
            <label htmlFor="student-status-filter">Status</label>
            <select id="student-status-filter" aria-label="Status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="Active">Active</option>
              <option value="Left students">Left students</option>
              <option value="Passed Out">Passed Out</option>
              <option value="All statuses">All statuses</option>
            </select>
          </div>
          <span className="result-count">{filteredStudents.length} students</span>
        </div>
        {filteredStudents.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {[['name', 'Student name'], ['regNo', 'Reg. No.'], ['fatherName', 'Father / family'], ['className', 'Class'], ['familyId', 'Family ID']].map(([key, title]) => (
                    <th key={key} onClick={() => setSort(key)}>{title} <ChevronDown size={13} /></th>
                  ))}
                  <th>Enrolment</th>
                  <th>Fee Status</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((student) => {
                  const acc = resolveStudentMonthAccount({
                    student,
                    bills,
                    payments,
                    settings,
                    month,
                    advanceCredits,
                  })

                  return (
                    <tr key={student.id} className={FeeRowTint(acc.status)} onDoubleClick={() => onProfile(student)}>
                      <td>
                        <button className="student-name-link" onClick={() => onProfile(student)}>
                          <img src={student.photoLink || (student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg')} alt="" />
                          <span>{student.name}<small>Reg. No. {student.regNo}</small></span>
                        </button>
                      </td>
                      <td className="mono-cell">{student.regNo}</td>
                      <td>{student.fatherName || '—'}</td>
                      <td><span className="class-tag">{student.className || '—'}</span></td>
                      <td className="mono-cell">{student.familyId || '—'}</td>
                      <td><span className={`status-chip ${(student.status || 'Active') === 'Active' ? 'status-paid' : 'status-no-fee'}`}>{student.status || 'Active'}</span></td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <FeeStatusChip status={acc.status} remaining={acc.remaining} date={acc.paymentDate} />
                          <span className="text-[11px] text-slate-500 font-medium">
                            Rec: {formatMoney(acc.alreadyReceived)} · Rem: {formatMoney(acc.remaining)}
                          </span>
                          {acc.isOverpaid && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              Overpaid by {formatMoney(acc.excessAmount)}
                            </span>
                          )}
                        </div>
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
    </div>
  )
}

function AdmissionModal({
  students,
  classOrder = Object.keys(DEFAULT_FEE_RATES),
  settings = DEFAULT_SETTINGS,
  onClose,
  onSubmit,
  initialStudent = null,
  title = 'New admission',
  submitLabel = 'Add student',
  role = 'Admin',
}) {
  const { registerDirty, unregisterDirty, confirmNavigation } = useUnsavedChanges()
  const isEditing = Boolean(initialStudent)
  const isOwner = role === 'Owner'

  const computeNextRoll = useCallback((cls) => {
    const classStudents = students.filter(
      (s) => s.className === cls && String(s.id) !== String(initialStudent?.id) && s.status !== 'Left School'
    )
    const rolls = classStudents.map((s) => parseInt(s.rollNo, 10)).filter((n) => !isNaN(n) && n > 0)
    return String(rolls.length ? Math.max(...rolls) + 1 : 1)
  }, [students, initialStudent])

  const initialForm = useMemo(() => {
    if (initialStudent) {
      return {
        ...initialStudent,
        discountPercent: Number(initialStudent.discountPercent || 0),
      }
    }
    const defaultClass = classOrder[0] || 'Nursery'
    return {
      name: '',
      regNo: nextRegistrationNumber(students, new Date().getFullYear(), settings),
      sex: 'Male',
      fatherName: '',
      className: defaultClass,
      rollNo: computeNextRoll(defaultClass),
      exemptionStatus: '',
      discountPercent: 0,
      familyId: '',
    }
  }, [initialStudent, classOrder, settings, computeNextRoll, students])

  const [form, setForm] = useState(initialForm)
  const isFormDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])

  const handleClose = useCallback(() => {
    if (isFormDirty) {
      confirmNavigation(onClose, isEditing ? 'Edit Student' : 'Add Student')
    } else {
      onClose()
    }
  }, [isFormDirty, confirmNavigation, onClose, isEditing])

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleClose])

  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})
  const [summaryError, setSummaryError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [familyDecision, setFamilyDecision] = useState('match')

  // Match existing family by father name
  const matchedFamily = useMemo(() => {
    if (isEditing) return null
    const clean = String(form.fatherName || '').trim().toLowerCase()
    if (!clean || clean.length < 2) return null
    for (const s of students) {
      const sFather = String(s.fatherName || '').trim().toLowerCase()
      if (sFather && (sFather === clean || sFather.includes(clean) || clean.includes(sFather))) {
        const familyMembers = students.filter((other) => other.familyId === s.familyId)
        return {
          familyId: s.familyId,
          fatherName: s.fatherName,
          count: familyMembers.length,
          children: familyMembers.map((m) => m.name).join(', '),
        }
      }
    }
    return null
  }, [form.fatherName, students, isEditing])

  const update = (e) => {
    const { name, value } = e.target
    setFieldErrors((curr) => ({ ...curr, [name]: '' }))
    setSummaryError('')

    if (name === 'className' && !isEditing) {
      setForm((curr) => ({
        ...curr,
        className: value,
        rollNo: computeNextRoll(value),
      }))
    } else if (name === 'exemptionStatus') {
      setForm((curr) => ({
        ...curr,
        exemptionStatus: value,
        discountPercent: value === 'No Fee (100% Concession)' ? 100 : curr.discountPercent,
      }))
    } else {
      setForm((curr) => ({ ...curr, [name]: value }))
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    setSummaryError('')
    const errors = {}

    if (!form.name?.trim()) errors.name = 'Student name is required'
    if (!form.fatherName?.trim()) errors.fatherName = "Father's name is required"

    if (isEditing && isOwner && form.regNo !== initialStudent.regNo) {
      const duplicate = students.find(
        (s) => String(s.regNo) === String(form.regNo) && String(s.id) !== String(initialStudent.id)
      )
      if (duplicate) errors.regNo = `Reg. No. ${form.regNo} is already in use by ${duplicate.name}`
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setSummaryError('Please fix the errors highlighted below before saving.')
      return
    }

    let finalFamilyId = form.familyId
    if (!isEditing) {
      if (matchedFamily && familyDecision === 'match') {
        finalFamilyId = matchedFamily.familyId
      } else {
        const nums = students
          .map((s) => parseInt(String(s.familyId).replace(/[^\d]/g, ''), 10))
          .filter((n) => !isNaN(n))
        const nextNum = nums.length ? Math.max(...nums) + 1 : 1
        const famPattern = String(settings?.familyIdFormat || 'F####')
        const famHashes = famPattern.match(/#+/)
        finalFamilyId = famHashes
          ? famPattern.replace(famHashes[0], String(nextNum).padStart(famHashes[0].length, '0'))
          : `F${String(nextNum).padStart(4, '0')}`
      }
    }

    let finalRegNo = form.regNo
    if (!isEditing) {
      finalRegNo = nextRegistrationNumber(students, new Date().getFullYear(), settings)
    }

    setSaving(true)
    try {
      const payload = {
        ...form,
        regNo: finalRegNo,
        familyId: finalFamilyId,
      }
      const saved = await onSubmit(payload)
      if (saved === false) {
        setSummaryError('The record was not saved. Please check the form and try again.')
      } else {
        setSaveSuccess(true)
      }
    } catch (submitError) {
      setSummaryError(submitError.message || 'The student could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const submitRef = useRef(submit)
  submitRef.current = submit
  const initialFormRef = useRef(initialForm)
  initialFormRef.current = initialForm

  useEffect(() => {
    if (isFormDirty) {
      registerDirty('admission-modal', {
        label: isEditing ? `Edit ${initialStudent?.name || 'student'}` : 'New Student Admission',
        page: 'Students',
        isDirty: () => isFormDirty,
        count: () => 1,
        save: async () => {
          const fakeEvent = { preventDefault: () => {} }
          const res = await submitRef.current(fakeEvent)
          return res !== false
        },
        discard: () => {
          setForm(initialFormRef.current)
        },
        focus: () => {
          document.querySelector('form input[name="name"]')?.focus()
        },
      })
    } else {
      unregisterDirty('admission-modal')
    }
    return () => unregisterDirty('admission-modal')
  }, [isFormDirty, isEditing, initialStudent?.name, registerDirty, unregisterDirty])

  return (
    <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && handleClose()}>
      <section className="modal-card admission-card">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">STUDENT REGISTER</span>
            <h2>{title}</h2>
            <p>{isEditing ? 'Update student details.' : 'Enter student details to add them to your school register.'}</p>
          </div>
          <button className="icon-button" onClick={handleClose} aria-label="Close"><X size={20} /></button>
        </div>

        <form onSubmit={submit}>
          <div className="form-grid">
            <label>
              Student name *
              <input
                required
                name="name"
                value={form.name}
                onChange={update}
                placeholder="Full name"
                className={fieldErrors.name ? 'border-red-500' : ''}
              />
              {fieldErrors.name && <span className="text-xs text-red-600 font-semibold mt-1">{fieldErrors.name}</span>}
            </label>

            <label>
              Reg. No. {isEditing && !isOwner && <span className="text-xs font-normal text-slate-500">(Owner only)</span>}
              {isEditing ? (
                isOwner ? (
                  <input
                    name="regNo"
                    value={form.regNo}
                    onChange={update}
                    placeholder="e.g. 26001"
                    className={fieldErrors.regNo ? 'border-red-500' : ''}
                  />
                ) : (
                  <div className="h-10 px-3 bg-slate-100 border border-slate-300 rounded-lg flex items-center font-mono font-bold text-slate-700 text-sm">
                    {form.regNo}
                  </div>
                )
              ) : (
                <div className="h-10 px-3 bg-slate-100 border border-slate-300 rounded-lg flex items-center justify-between font-mono font-bold text-slate-800 text-sm">
                  <span>{form.regNo}</span>
                  <span className="text-xs font-sans font-normal text-slate-500">Auto-assigned</span>
                </div>
              )}
              {fieldErrors.regNo && <span className="text-xs text-red-600 font-semibold mt-1">{fieldErrors.regNo}</span>}
            </label>

            <label>
              Father’s name *
              <input
                required
                name="fatherName"
                value={form.fatherName}
                onChange={update}
                placeholder="Father or guardian"
                className={fieldErrors.fatherName ? 'border-red-500' : ''}
              />
              {fieldErrors.fatherName && <span className="text-xs text-red-600 font-semibold mt-1">{fieldErrors.fatherName}</span>}
            </label>

            <label>
              Class
              <select name="className" value={form.className} onChange={update}>
                {classOrder.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>

            <label>
              Sex
              <select name="sex" value={form.sex} onChange={update}>
                <option>Male</option>
                <option>Female</option>
              </select>
            </label>

            <label>
              Roll No.
              <input
                name="rollNo"
                value={form.rollNo}
                onChange={update}
                placeholder="Automatic"
              />
              <span className="text-[11px] text-slate-400 mt-1">Automatic next number in class</span>
            </label>

            <label>
              Fee status
              <select name="exemptionStatus" value={form.exemptionStatus || ''} onChange={update}>
                <option value="">Regular fee</option>
                <option>No Fee (Orphan)</option>
                <option>No Fee (Staff Child)</option>
                <option>No Fee (100% Concession)</option>
              </select>
            </label>

            <label>
              Discount / Concession %
              <NumberField name="discountPercent" value={form.discountPercent} onChange={update} />
            </label>
          </div>

          {(isNoFeeStudent(form, settings) || Number(form.discountPercent || 0) >= 100) ? (
            <div className="mt-3 p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs font-semibold text-amber-900 flex items-center gap-2">
              <AlertTriangle size={16} className="text-amber-600 shrink-0" />
              <span>
                100% Concession / No Fee: This student has no monthly fee to pay and fee voucher printing will be blocked.
              </span>
            </div>
          ) : Number(form.discountPercent || 0) > 0 && (
            <div className="mt-3 p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-semibold text-indigo-900 flex items-center gap-2">
              <Percent size={16} className="text-indigo-600 shrink-0" />
              <span>
                Already given concession: {Number(form.discountPercent)}% discount will apply to monthly tuition.
              </span>
            </div>
          )}

          {!isEditing && matchedFamily && (
            <div className="mt-4 p-4 bg-emerald-50 border border-emerald-300 rounded-xl space-y-3">
              <div className="flex items-start gap-2.5">
                <Users size={18} className="text-emerald-700 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-950">
                  <p className="font-bold text-sm">Existing family account found!</p>
                  <p className="mt-0.5">
                    <strong>{matchedFamily.fatherName}</strong> is registered with Family ID <strong>{matchedFamily.familyId}</strong> ({matchedFamily.count} child{matchedFamily.count === 1 ? '' : 'ren'}: {matchedFamily.children}).
                  </p>
                  <p className="mt-1 font-semibold">Is this student part of the same family?</p>
                </div>
              </div>

              <div className="flex items-center gap-4 pl-7">
                <label className="flex items-center gap-2 text-xs font-bold text-emerald-900 cursor-pointer">
                  <input
                    type="radio"
                    name="familyDecision"
                    checked={familyDecision === 'match'}
                    onChange={() => setFamilyDecision('match')}
                  />
                  <span>Yes, join Family {matchedFamily.familyId}</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="familyDecision"
                    checked={familyDecision === 'new'}
                    onChange={() => setFamilyDecision('new')}
                  />
                  <span>No, create a new family account</span>
                </label>
              </div>
            </div>
          )}

          {summaryError && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-2" role="alert">
              <AlertCircle size={16} className="shrink-0" />
              <span>{summaryError}</span>
            </div>
          )}

          <div className="modal-footer flex items-center justify-between">
            <div>
              {saveSuccess && (
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                  <Check size={14} className="text-emerald-600" /> Saved
                  <button type="button" onClick={() => setSaveSuccess(false)} className="ml-1 text-slate-400 hover:text-slate-600"><X size={12} /></button>
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" className="secondary-button" onClick={handleClose}>Cancel</button>
              <button className="primary-button" disabled={saving}>
                <Plus size={17} />{saving ? 'Saving…' : submitLabel}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ReadmissionModal({ student, students, classOrder = Object.keys(DEFAULT_FEE_RATES), role, username, onClose, onSubmit }) {
  const { registerDirty, unregisterDirty, confirmNavigation } = useUnsavedChanges()
  const [admissionDate, setAdmissionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [className, setClassName] = useState(() => student.className || classOrder[0] || 'Nursery')
  const [arrearsAction, setArrearsAction] = useState('keep')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const isOwner = role === 'Owner'
  const isDirty = (className !== (student.className || classOrder[0] || 'Nursery')) || (arrearsAction !== 'keep')

  const handleClose = useCallback(() => {
    if (isDirty) {
      confirmNavigation(onClose, 'Re-admission')
    } else {
      onClose()
    }
  }, [isDirty, confirmNavigation, onClose])

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleClose])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!admissionDate) {
      setError('Please choose a re-admission date.')
      return
    }
    if (!className) {
      setError('Please choose an academic class.')
      return
    }
    setSaving(true)
    try {
      await onSubmit({
        admissionDate,
        className,
        clearArrears: arrearsAction === 'clear' && isOwner,
      })
    } catch (err) {
      setError(err.message || 'Could not re-admit student. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && handleClose()}>
      <section className="modal-card admission-card max-w-lg">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">STUDENT RE-ADMISSION</span>
            <h2 className="text-[22px] font-bold text-slate-900">Re-admit {student.name}</h2>
            <p className="text-xs text-slate-500">Restore this student to active enrollment with previous records intact.</p>
          </div>
          <button className="icon-button" onClick={handleClose} aria-label="Close"><X size={20} /></button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
            <p><strong>Reg. No:</strong> {student.regNo} (preserved) · <strong>Family ID:</strong> {student.familyId || '—'} (preserved)</p>
            <p>A new Roll No. will be assigned automatically in the class. Billing begins from the re-admission month.</p>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-700">
              Re-admission Date *
              <input
                type="date"
                required
                className="w-full mt-1 h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              Class *
              <select
                className="w-full mt-1 h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
              >
                {classOrder.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <span className="block text-xs font-bold text-slate-700">Previous Fee Arrears</span>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    type="radio"
                    name="arrearsAction"
                    value="keep"
                    checked={arrearsAction === 'keep'}
                    onChange={() => setArrearsAction('keep')}
                  />
                  <span>Keep old arrears (carried forward onto next bill)</span>
                </label>
                <label className={`flex items-center gap-2 text-xs font-medium cursor-pointer ${isOwner ? 'text-slate-800' : 'text-slate-400'}`}>
                  <input
                    type="radio"
                    name="arrearsAction"
                    value="clear"
                    disabled={!isOwner}
                    checked={arrearsAction === 'clear'}
                    onChange={() => isOwner && setArrearsAction('clear')}
                  />
                  <span>Clear old arrears to zero {!isOwner && <strong className="text-red-600">(Owner only)</strong>}</span>
                </label>
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="modal-footer pt-3">
            <button type="button" className="secondary-button" onClick={handleClose} disabled={saving}>Cancel</button>
            <button type="submit" className="primary-button" disabled={saving}>
              <Check size={17} />{saving ? 'Processing…' : 'Confirm Re-admission'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export function ProfilePage({
  student,
  state,
  month,
  billsMap = null,
  onPreview,
  onBack,
  onSelectStudent,
  onEditStudent,
  onReadmit,
  role,
  username,
  onChangeStatus,
  onDeleteStudent,
  refresh,
  flash,
}) {
  const [activeTab, setActiveTab] = useState('Overview')
  const [moreActionsOpen, setMoreActionsOpen] = useState(false)
  const avatar = student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'
  const family = state.students.filter((item) => item.familyId === student.familyId && item.id !== student.id)
  const studentPayments = (state.payments || []).filter((p) =>
    String(p.studentId) === String(student.id) || String(p.regNo) === String(student.regNo) || String(p.studentId) === String(student.regNo)
  )
  const payments = studentPayments
  const advanceCredits = state.advanceCredits || []
  const bills = (state.bills || [])
    .filter((bill) => String(bill.studentId) === String(student.id) || String(bill.studentId) === String(student.regNo))
    .map((bill) => {
      const resolved = resolveStudentMonthAccount({
        student,
        bill,
        payments: state.payments || [],
        settings: state.settings,
        month: bill.month,
        advanceCredits,
      })
      return {
        ...bill,
        totalPayable: resolved.totalPayable,
        received: resolved.alreadyReceived,
        remaining: resolved.remaining,
        excessAmount: resolved.excessAmount,
        isOverpaid: resolved.isOverpaid,
        paymentStatus: resolved.status,
        paymentDate: resolved.paymentDate || bill.paymentDate,
      }
    })
  const studentMarks = state.marks.filter((mark) => String(mark.studentId) === String(student.id))

  const periods = [...new Map(studentMarks.map((mark) => {
    const session = String(mark.session || state.settings.session || state.settings.Session || new Date().getFullYear())
    return [`${session}|${mark.term}|${mark.className}`, { session, term: mark.term, className: mark.className }]
  })).values()]

  const results = periods.flatMap((period) => {
    const classStudents = state.students.filter((item) => item.className === period.className)
    const subjects = state.settings.subjectsByClass?.[period.className] || DEFAULT_SETTINGS.subjectsByClass?.[period.className] || []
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
    })), state.settings.grades || DEFAULT_SETTINGS.grades, state.settings.absentRule, {
      overallPassPercentage: state.settings.passPercentage,
      failedStudentsGetPosition: state.settings.failedStudentsGetPosition,
      defaultSubjectPassPercent: state.settings.subjectPassPercentage ?? 33,
    })
      .filter((result) => String(result.id) === String(student.id))
      .map((result) => ({ ...result, session: period.session, term: period.term }))
  })

  const latestBill = [...bills].sort((a, b) => new Date(`${a.month} 1`) - new Date(`${b.month} 1`)).at(-1)
  const latestResult = [...results].sort((a, b) => String(a.session).localeCompare(String(b.session)) || String(a.term).localeCompare(String(b.term))).at(-1)
  const matchedMapBill = billsMap && (billsMap.get(String(student.id)) || billsMap.get(String(student.regNo)))
  const currentAccount = resolveStudentMonthAccount({
    student,
    bill: matchedMapBill || bills.find((b) => b.month === month) || null,
    bills: state.bills || [],
    payments: state.payments || [],
    settings: state.settings,
    month,
    advanceCredits,
  })
  const currentMonthBill = {
    ...(matchedMapBill || bills.find((b) => b.month === month) || latestBill || {}),
    totalPayable: currentAccount.totalPayable,
    arrears: currentAccount.arrears,
    charges: currentAccount.charges,
    received: currentAccount.alreadyReceived,
    remaining: currentAccount.remaining,
    excessAmount: currentAccount.excessAmount,
    isOverpaid: currentAccount.isOverpaid,
    paymentStatus: currentAccount.status,
    paymentDate: currentAccount.paymentDate,
  }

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

  // Combined family dues derived through single fee-engine selector
  const familyBills = allFamilyStudents.map((s) =>
    resolveStudentMonthAccount({
      student: s,
      bill: billsMap && (billsMap.get(String(s.id)) || billsMap.get(String(s.regNo))),
      bills: state.bills || [],
      payments: state.payments || [],
      settings: state.settings,
      month,
      advanceCredits,
    })
  )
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

  const [voucherBlockModal, setVoucherBlockModal] = useState(false)
  const [paidReceiptModal, setPaidReceiptModal] = useState(null)

  const openVoucher = (billMonth, title, options = {}) => {
    if (isNoFeeStudent(student, state?.settings)) {
      setVoucherBlockModal(true)
      return
    }
    const targetAcc = resolveStudentMonthAccount({
      student,
      bill: billMonth === month ? (billsMap && (billsMap.get(String(student.id)) || billsMap.get(String(student.regNo)))) : null,
      bills: state.bills || [],
      payments: state.payments || [],
      settings: state.settings,
      month: billMonth,
      advanceCredits,
    })
    if (!options.forceReceipt && targetAcc.status === 'Paid') {
      setPaidReceiptModal({ month: billMonth, title })
      return
    }
    onPreview({
      type: 'vouchers',
      students: [student],
      month: billMonth,
      isReceipt: Boolean(options.forceReceipt || targetAcc.status === 'Paid'),
      title: options.forceReceipt || targetAcc.status === 'Paid' ? `Fee Receipt · ${billMonth}` : title,
      summary: `${student.name} · ${billMonth}`,
    })
  }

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
                Admission Date:{' '}
                {student.admissionDate ? (
                  <strong className="text-white">{toDisplayDate(student.admissionDate)}</strong>
                ) : (
                  <span className="inline-flex items-center text-slate-300 italic">
                    Not set
                    {onEditStudent && (
                      <button
                        type="button"
                        onClick={onEditStudent}
                        className="text-blue-300 underline text-xs ml-1 hover:text-white"
                      >
                        Edit
                      </button>
                    )}
                  </span>
                )}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-lg text-xs font-bold text-white">
                  <GraduationCap size={15} className="text-amber-300" /> Class {student.className}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-lg text-xs font-bold text-white">
                  Roll #{student.rollNo ? (
                    student.rollNo
                  ) : (
                    <span className="text-slate-300 italic font-normal">
                      Not set
                      {onEditStudent && (
                        <button
                          type="button"
                          onClick={onEditStudent}
                          className="text-blue-300 underline text-xs ml-1 hover:text-white"
                        >
                          Edit
                        </button>
                      )}
                    </span>
                  )}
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

          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-center relative">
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
            {latestBill && (
              <Button
                variant="secondary"
                icon={WalletCards}
                onClick={() => openVoucher(latestBill.month, 'Student fee receipt', { forceReceipt: true })}
              >
                Print Receipt
              </Button>
            )}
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
            {(student.status === 'Left School' || student.status === 'Passed Out') && onReadmit && (
              <Button
                variant="primary"
                icon={RotateCcw}
                onClick={() => onReadmit(student)}
              >
                Re-admit Student
              </Button>
            )}

            {/* More Actions Dropdown */}
            {onChangeStatus && (
              <div className="relative">
                <Button
                  variant="secondary"
                  icon={MoreHorizontal}
                  onClick={() => setMoreActionsOpen(!moreActionsOpen)}
                >
                  More Actions
                </Button>
                {moreActionsOpen && (
                  <div className="absolute right-0 mt-2 w-48 bg-white text-slate-800 rounded-xl shadow-xl border border-slate-200 py-1 z-30">
                    <button
                      type="button"
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 flex items-center gap-2"
                      onClick={() => {
                        setMoreActionsOpen(false)
                        onChangeStatus(student, student.status === 'Passed Out' ? 'Active' : 'Passed Out')
                      }}
                    >
                      <CheckCircle2 size={14} className="text-blue-600" />
                      {student.status === 'Passed Out' ? 'Return to Active' : 'Mark Passed Out'}
                    </button>
                    <button
                      type="button"
                      className="w-full text-left px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 flex items-center gap-2"
                      onClick={() => {
                        setMoreActionsOpen(false)
                        onChangeStatus(student, 'Left School')
                      }}
                    >
                      <LogOut size={14} className="text-amber-600" />
                      Mark Left School
                    </button>
                    {role === 'Owner' && onDeleteStudent && (
                      <button
                        type="button"
                        className="w-full text-left px-4 py-2.5 text-xs font-bold text-red-600 hover:bg-red-50 flex items-center gap-2 border-t border-slate-100"
                        onClick={() => {
                          setMoreActionsOpen(false)
                          onDeleteStudent(student)
                        }}
                      >
                        <Trash2 size={14} className="text-red-600" />
                        Delete Student
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* 4 Big Summary Cards (Point J) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="This Month Payable"
          value={formatMoney(currentMonthBill?.totalPayable || 0)}
          foot={`${month} · Received: ${formatMoney(currentAccount.alreadyReceived)} · Remaining: ${formatMoney(currentAccount.remaining)}`}
          icon={CircleDollarSign}
          accent="blue"
        />
        <StatCard
          title="Month Fee Status"
          value={currentAccount.status}
          foot={`Received ${formatMoney(currentAccount.alreadyReceived)} · Remaining ${formatMoney(currentAccount.remaining)}`}
          icon={Activity}
          accent={currentAccount.status === 'Paid' ? 'green' : currentAccount.status === 'Partial' ? 'gold' : 'red'}
        />
        <StatCard
          title="Last Result"
          value={latestResult ? `${latestResult.percentage.toFixed(1)}%` : '—'}
          foot={latestResult ? `Grade ${latestResult.grade} · ${latestResult.term}` : 'No exams recorded'}
          icon={BookOpen}
          accent="green"
        />
        <StatCard
          title="Siblings"
          value={family.length}
          foot={family.length ? `${family.length} sibling${family.length === 1 ? '' : 's'} enrolled` : 'Single child account'}
          icon={Users}
          accent="blue"
        />
      </div>

      {currentAccount.isOverpaid && (
        <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-rose-900">
          <span>This student is overpaid for {month} (Received {formatMoney(currentAccount.alreadyReceived)} vs Payable {formatMoney(currentAccount.totalPayable)}).</span>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
            Overpaid by {formatMoney(currentAccount.excessAmount)}
          </span>
        </div>
      )}

      {/* Tabs navigation: 5 short tab names (Point J) */}
      <Tabs
        tabs={[
          { id: 'Overview', label: 'Overview' },
          { id: 'Fees', label: 'Fees' },
          { id: 'Results', label: 'Results' },
          { id: 'Family', label: 'Family' },
          { id: 'History', label: 'History' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {/* TAB 1: Overview */}
      {activeTab === 'Overview' && (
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
      )}

      {/* TAB 2: Fees (Structure, Invoices, Receipts) */}
      {activeTab === 'Fees' && (
        <div className="space-y-6">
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
                        <TableRow key={bill.id} className={FeeRowTint(bill.paymentStatus)}>
                          <TableCell className="font-bold text-slate-800">{bill.month}</TableCell>
                          <TableCell className="text-right">{formatMoney(bill.tuition)}</TableCell>
                          <TableCell className="text-right text-slate-500">{formatMoney(bill.arrears)}</TableCell>
                          <TableCell className="text-right font-bold text-slate-900">{formatMoney(bill.totalPayable)}</TableCell>
                          <TableCell className={`text-right font-bold ${bill.paymentStatus === 'Paid' ? 'text-emerald-700 font-extrabold' : bill.paymentStatus === 'Partial' ? 'text-amber-700 font-bold' : 'text-rose-700 font-bold'}`}>
                            {formatMoney(bill.received)}
                          </TableCell>
                          <TableCell className="text-right text-rose-700 font-bold">{formatMoney(bill.remaining)}</TableCell>
                          <TableCell className="text-center">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              <FeeStatusChip status={bill.paymentStatus} remaining={bill.remaining} date={bill.paymentDate} />
                              {bill.isOverpaid && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                  Overpaid by {formatMoney(bill.excessAmount)}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Printer}
                              onClick={() => openVoucher(bill.month, `Fee receipt · ${bill.month}`, { forceReceipt: bill.paymentStatus === 'Paid' })}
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
                      {role === 'Owner' && <TableHeaderCell className="text-right">Action</TableHeaderCell>}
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
                          {role === 'Owner' && (
                            <TableCell className="text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-rose-600 hover:text-rose-800 hover:bg-rose-50"
                                onClick={async () => {
                                  if (window.confirm(`Delete payment of ${formatMoney(payment.amount)} for ${payment.month}? Remaining balance will update immediately.`)) {
                                    await dataAdapter.deletePayment(payment.id, username || 'Owner')
                                    if (refresh) await refresh()
                                    if (flash) flash('Payment deleted and student balance updated.')
                                  }
                                }}
                              >
                                Delete
                              </Button>
                            </TableCell>
                          )}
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

      {/* TAB 3: Results */}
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
                  {(() => {
                    const showOral = (result.marks || []).some((m) => Number(m.maxOral || 0) > 0)
                    return (
                  <DataTable>
                    <TableHead>
                      <TableRow>
                        <TableHeaderCell>Subject</TableHeaderCell>
                        <TableHeaderCell className="text-right">Written Marks</TableHeaderCell>
                        {showOral && <TableHeaderCell className="text-right">Oral Marks</TableHeaderCell>}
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
                            {showOral && (
                              <TableCell className="text-right font-medium">
                                {Number(mark.maxOral || 0) === 0 ? '—' : absent ? 'ABS' : `${mark.oral || 0} / ${mark.maxOral}`}
                              </TableCell>
                            )}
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
                    )
                  })()}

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

      {/* TAB 4: Family */}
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

      {/* TAB 5: History */}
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

      {voucherBlockModal && (
        <div className="modal-overlay" onMouseDown={() => setVoucherBlockModal(false)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-center gap-3 text-amber-600">
              <AlertTriangle size={24} />
              <h3 className="text-lg font-bold text-slate-900">Voucher cannot be printed</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Voucher cannot be printed. {student.name} has {student.exemptionStatus || (Number(student.discountPercent || student.concession || 0) >= 100 ? '100% Concession' : 'Staff Child / Orphan')} and has no fee to pay.
            </p>
            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={() => setVoucherBlockModal(false)}>
                OK
              </Button>
            </div>
          </div>
        </div>
      )}

      {paidReceiptModal && (
        <div className="modal-overlay" onMouseDown={() => setPaidReceiptModal(null)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-center gap-3 text-emerald-700">
              <CheckCircle2 size={24} />
              <h3 className="text-lg font-bold text-slate-900">Already paid</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {student.name} has already paid for {paidReceiptModal.month}. Print the receipt instead?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPaidReceiptModal(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                icon={Printer}
                onClick={() => {
                  const target = paidReceiptModal
                  setPaidReceiptModal(null)
                  openVoucher(target.month, target.title, { forceReceipt: true })
                }}
              >
                Print receipt
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function FamilyPaymentModal({
  familyId,
  fatherName,
  familyStudents,
  bills,
  payments = [],
  month = '',
  onClose,
  onApply,
  settings = DEFAULT_SETTINGS,
}) {
  const [applying, setApplying] = useState(false)

  // Exclude No Fee students from payment collection
  const payingStudents = useMemo(() => {
    return familyStudents.filter((s) => !isNoFeeStudent(s, settings))
  }, [familyStudents, settings])

  const skippedStudents = useMemo(() => {
    return familyStudents.filter((s) => isNoFeeStudent(s, settings))
  }, [familyStudents, settings])

  // Compute student-by-student live bill snapshot
  const studentBillsSnapshot = useMemo(() => {
    return payingStudents.map((s) => {
      const sid = String(s.id)
      const sreg = String(s.regNo || '')
      const bill = bills.get(sid) || bills.get(sreg) || {}
      const sPayments = (payments || []).filter(
        (p) => (String(p.studentId) === sid || String(p.regNo) === sid || String(p.studentId) === sreg || String(p.regNo) === sreg) &&
               (!month || p.month === month)
      )
      const totalPayable = Math.max(0, Number(bill.totalPayable || 0))
      const arrears = Math.max(0, Number(bill.arrears || 0))
      const alreadyReceived = sPayments.length > 0
        ? sPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0)
        : Math.max(0, Number(bill.received || 0))
      const remainingDues = Math.max(0, totalPayable - alreadyReceived)

      return {
        student: s,
        bill,
        totalPayable,
        arrears,
        alreadyReceived,
        remainingDues,
      }
    })
  }, [payingStudents, bills, payments, month])

  const totalFamilyPayable = useMemo(() => {
    return studentBillsSnapshot.reduce((sum, item) => sum + item.totalPayable, 0)
  }, [studentBillsSnapshot])

  const totalFamilyArrears = useMemo(() => {
    return studentBillsSnapshot.reduce((sum, item) => sum + item.arrears, 0)
  }, [studentBillsSnapshot])

  const totalFamilyAlreadyReceived = useMemo(() => {
    return studentBillsSnapshot.reduce((sum, item) => sum + item.alreadyReceived, 0)
  }, [studentBillsSnapshot])

  const remainingFamilyDues = useMemo(() => {
    return Math.max(0, totalFamilyPayable - totalFamilyAlreadyReceived)
  }, [totalFamilyPayable, totalFamilyAlreadyReceived])

  const isFullyPaid = remainingFamilyDues === 0
  const [amount, setAmount] = useState(() => (remainingFamilyDues > 0 ? String(remainingFamilyDues) : '0'))
  const [date, setDate] = useState(() => toDisplayDate(new Date().toISOString().slice(0, 10)))

  const numAmount = Number(amount || 0)
  const isOverpaying = numAmount > remainingFamilyDues

  let amountErrorMessage = ''
  if (isFullyPaid) {
    amountErrorMessage = 'All children in this family are already fully paid.'
  } else if (isOverpaying) {
    amountErrorMessage = `Payment amount (Rs. ${numAmount.toLocaleString('en-PK')}) cannot exceed remaining family dues (Rs. ${remainingFamilyDues.toLocaleString('en-PK')}).`
  }

  const distribution = useMemo(() => {
    let unallocated = Math.min(Math.max(0, numAmount), remainingFamilyDues)
    const result = {}
    for (const item of studentBillsSnapshot) {
      result[item.student.id] = { arrearsPaid: 0, currentPaid: 0, totalPaid: 0 }
    }

    // 1. Arrears first across siblings in admission order
    for (const item of studentBillsSnapshot) {
      const arrearsRemaining = Math.max(0, item.arrears - Math.min(item.arrears, item.alreadyReceived))
      if (arrearsRemaining > 0 && unallocated > 0) {
        const pay = Math.min(unallocated, arrearsRemaining)
        result[item.student.id].arrearsPaid += pay
        result[item.student.id].totalPaid += pay
        unallocated -= pay
      }
    }

    // 2. Current month charges next in admission order
    for (const item of studentBillsSnapshot) {
      const currentRemaining = Math.max(0, item.remainingDues - result[item.student.id].totalPaid)
      if (currentRemaining > 0 && unallocated > 0) {
        const pay = Math.min(unallocated, currentRemaining)
        result[item.student.id].currentPaid += pay
        result[item.student.id].totalPaid += pay
        unallocated -= pay
      }
    }

    const totalAllocated = Object.values(result).reduce((sum, r) => sum + r.totalPaid, 0)
    const remainingAfter = Math.max(0, remainingFamilyDues - totalAllocated)

    return { result, leftover: Math.max(0, numAmount - remainingFamilyDues), remainingAfter }
  }, [numAmount, remainingFamilyDues, studentBillsSnapshot])

  const handleApply = async () => {
    if (applying || !numAmount || isOverpaying || isFullyPaid) return
    try {
      setApplying(true)
      const idempotencyKey = `fam-${familyId}-${month || ''}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await onApply(numAmount, toIsoDate(date), idempotencyKey)
      onClose()
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal-card max-w-xl" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">FAMILY PAYMENT DISTRIBUTION</span>
            <h2 className="text-[22px] font-bold text-slate-900">Receive for Family {familyId}</h2>
            <p className="text-xs text-slate-500">Father: <strong>{fatherName}</strong> · {payingStudents.length} billable children</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
            <div>
              <span className="text-slate-500 block font-medium">Family Arrears:</span>
              <strong className="text-slate-900 text-sm">{formatMoney(totalFamilyArrears)}</strong>
            </div>
            <div>
              <span className="text-slate-500 block font-medium">Total Family Payable:</span>
              <strong className="text-[#1e3a8a] text-sm">{formatMoney(totalFamilyPayable)}</strong>
            </div>
            <div>
              <span className="text-slate-500 block font-medium">Remaining After Payment:</span>
              <strong className={`text-sm font-bold ${distribution.remainingAfter === 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                {formatMoney(distribution.remainingAfter)}
              </strong>
            </div>
          </div>

          {isFullyPaid && (
            <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-900 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              <span>Fully paid · All billable students in this family have cleared dues for {month || 'this month'}.</span>
            </div>
          )}

          {skippedStudents.length > 0 && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold rounded-lg">
              Note: {skippedStudents.map((s) => s.name).join(', ')} excluded from family voucher and payment ({skippedStudents.map((s) => s.exemptionStatus || 'No Fee').join(', ')}).
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-slate-700">
              Total Amount Received (Rs.) *
              <input
                type="text"
                className={`w-full mt-1 h-10 px-3 border rounded-lg text-sm bg-white font-mono font-bold ${
                  isOverpaying ? 'border-rose-500 text-rose-700 ring-1 ring-rose-500' : 'border-slate-300'
                }`}
                placeholder="e.g. 5000"
                value={amount}
                disabled={isFullyPaid}
                onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
                autoFocus={!isFullyPaid}
              />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              Payment Date (dd/mm/yyyy) *
              <input
                type="text"
                className="w-full mt-1 h-10 px-3 border border-slate-300 rounded-lg text-sm bg-white"
                value={date}
                disabled={isFullyPaid}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>

          {amountErrorMessage && (
            <div
              data-error="exceeds-family-dues"
              className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold rounded-lg flex items-center gap-2"
            >
              <AlertTriangle size={15} className="text-rose-600 shrink-0" />
              <span>{amountErrorMessage}</span>
            </div>
          )}

          <div className="text-xs text-slate-500 font-medium bg-blue-50/70 p-2.5 rounded-lg border border-blue-200">
            Payment distributes automatically: <strong>1. Oldest arrears first</strong>, then <strong>2. Current month charges in admission order</strong>.
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-2.5">Student</th>
                  <th className="p-2.5">Class</th>
                  <th className="p-2.5 text-right">Total Due</th>
                  <th className="p-2.5 text-right">Already Paid</th>
                  <th className="p-2.5 text-right text-emerald-700">Allocated (Received)</th>
                  <th className="p-2.5 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {studentBillsSnapshot.map((item) => {
                  const allocated = distribution.result[item.student.id]?.totalPaid || 0
                  const finalRemaining = Math.max(0, item.remainingDues - allocated)
                  return (
                    <tr key={item.student.id} className="hover:bg-slate-50">
                      <td className="p-2.5 font-bold text-slate-800">{item.student.name}</td>
                      <td className="p-2.5 text-slate-500">{item.student.className}</td>
                      <td className="p-2.5 text-right font-medium">{formatMoney(item.totalPayable)}</td>
                      <td className="p-2.5 text-right font-semibold text-slate-600">{formatMoney(item.alreadyReceived)}</td>
                      <td className="p-2.5 text-right font-bold text-emerald-700">{formatMoney(allocated)}</td>
                      <td className={`p-2.5 text-right font-bold ${finalRemaining === 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {formatMoney(finalRemaining)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="modal-footer pt-3">
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className={`primary-button ${isFullyPaid ? 'opacity-50 cursor-not-allowed bg-slate-400' : ''}`}
              disabled={applying || !numAmount || isOverpaying || isFullyPaid}
              onClick={handleApply}
            >
              {applying ? 'Applying...' : isFullyPaid ? 'Fully paid' : 'Apply to Family'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

function PaymentHistoryModal({ student, month, payments = [], totalPayable = 0, onClose, onRefresh, role = 'Admin', username = 'Admin', onPreview }) {
  const isOwner = role === 'Owner'
  const [actionError, setActionError] = useState('')

  const studentPayments = payments.filter((p) =>
    (String(p.studentId) === String(student.id) || String(p.regNo) === String(student.id) ||
     String(p.studentId) === String(student.regNo) || String(p.regNo) === String(student.regNo)) &&
    p.month === month
  )

  const totalReceived = studentPayments.reduce((s, p) => s + Number(p.amount || 0), 0)
  const remaining = Math.max(0, totalPayable - totalReceived)
  const excessAmount = Math.max(0, totalReceived - totalPayable)

  const handleDelete = async (paymentId) => {
    if (!isOwner) return
    setActionError('')
    const reason = window.prompt(`Enter a reason for deleting this payment of Rs. ${formatMoney(studentPayments.find((p) => p.id === paymentId)?.amount || 0)}:`)
    if (reason === null) return
    try {
      await dataAdapter.deletePayment(paymentId, username, role, reason)
      await onRefresh()
    } catch (err) {
      setActionError(`Could not delete payment: ${err.message}`)
    }
  }

  const handleEdit = async (payment) => {
    if (!isOwner) return
    setActionError('')
    const newAmountStr = window.prompt(`Enter new amount for payment ${payment.receiptNo || ''}:`, String(payment.amount))
    if (newAmountStr === null) return
    const newAmount = Number(newAmountStr)
    if (!Number.isFinite(newAmount) || newAmount < 0) {
      setActionError('Please enter a valid amount of zero or more.')
      return
    }
    const newDate = window.prompt(`Enter new payment date (YYYY-MM-DD):`, payment.date || new Date().toISOString().slice(0, 10))
    if (newDate === null) return
    const reason = window.prompt('Enter reason for editing this payment:', 'Owner correction')
    if (reason === null) return
    try {
      await dataAdapter.editPayment(payment.id, newAmount, newDate, username, role, reason)
      await onRefresh()
    } catch (err) {
      setActionError(`Could not edit payment: ${err.message}`)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal-card max-w-2xl" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">PAYMENT HISTORY & RECEIPTS</span>
            <h2 className="text-xl font-bold text-slate-900">{student.name} · {month}</h2>
            <p className="text-xs text-slate-500">
              Class {student.className} · Reg. {student.regNo} · Family {student.familyId || '—'}
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
            <div>
              <span className="text-slate-500 block font-medium">Total Payable:</span>
              <strong className="text-slate-900 text-sm">{formatMoney(totalPayable)}</strong>
            </div>
            <div>
              <span className="text-slate-500 block font-medium">Already Received:</span>
              <strong className="text-emerald-700 text-sm">{formatMoney(totalReceived)}</strong>
            </div>
            <div>
              <span className="text-slate-500 block font-medium">Remaining Dues:</span>
              <strong className="text-slate-900 text-sm">{formatMoney(remaining)}</strong>
            </div>
          </div>

          {excessAmount > 0 && (
            <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold rounded-xl flex items-center justify-between gap-2">
              <span>Received exceeds Total Payable. Owner can resolve in Reports → Fee audit.</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                Overpaid by {formatMoney(excessAmount)}
              </span>
            </div>
          )}

          {actionError && (
            <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold rounded-xl" role="alert">
              {actionError}
            </div>
          )}

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">Receipt No.</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3">Received By</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {studentPayments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-400 italic">
                      No payments recorded for this student for {month}.
                    </td>
                  </tr>
                ) : (
                  studentPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="p-3 font-mono text-slate-600">{toDisplayDate(p.date)}</td>
                      <td className="p-3 font-mono font-bold text-slate-800">{p.receiptNo || '—'}</td>
                      <td className="p-3 text-right font-extrabold text-emerald-700">{formatMoney(p.amount)}</td>
                      <td className="p-3 text-slate-600">{p.user || 'Admin'}</td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onPreview && onPreview({
                              type: 'vouchers',
                              students: [student],
                              month,
                              isReceipt: true,
                              title: `Fee Receipt · ${student.name}`,
                              summary: `Receipt ${p.receiptNo || ''} · ${month}`,
                            })}
                            className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Print payment receipt"
                          >
                            <Printer size={15} />
                          </button>
                          {isOwner && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEdit(p)}
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                                title="Edit payment (Owner only)"
                              >
                                <Settings size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(p.id)}
                                className="p-1.5 text-red-600 hover:text-red-800 hover:bg-red-50 rounded-lg transition-colors"
                                title="Delete payment (Owner only)"
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="modal-footer pt-2">
            <button type="button" className="secondary-button" onClick={onClose}>Close</button>
          </div>
        </div>
      </section>
    </div>
  )
}

function RecalculateBillsModal({ month, changes = [], onClose, onConfirm, loading = false }) {
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="modal-card max-w-xl" role="dialog" aria-modal="true">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">SETTINGS SYNCHRONIZATION</span>
            <h2 className="text-xl font-bold text-slate-900">Recalculate Bills for {month}</h2>
            <p className="text-xs text-slate-500">
              Preview student bill updates before applying changes. Recorded payments will be preserved.
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>

        <div className="space-y-4">
          <div className="text-xs text-slate-600 bg-blue-50/70 p-3 rounded-xl border border-blue-200">
            <strong>{changes.length} student bill{changes.length === 1 ? '' : 's'}</strong> will be updated to match the latest fee schedules and settings.
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="p-2.5">Student</th>
                  <th className="p-2.5">Class</th>
                  <th className="p-2.5 text-right">Old Payable</th>
                  <th className="p-2.5 text-right">New Payable</th>
                  <th className="p-2.5 text-right">Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {changes.map((c) => (
                  <tr key={c.studentId} className="hover:bg-slate-50">
                    <td className="p-2.5 font-bold text-slate-800">{c.name}</td>
                    <td className="p-2.5 text-slate-500">{c.className}</td>
                    <td className="p-2.5 text-right text-slate-600">{formatMoney(c.oldPayable)}</td>
                    <td className="p-2.5 text-right font-extrabold text-[#1e3a8a]">{formatMoney(c.newPayable)}</td>
                    <td className={`p-2.5 text-right font-bold ${c.difference > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {c.difference > 0 ? `+${formatMoney(c.difference)}` : formatMoney(c.difference)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="modal-footer pt-3">
            <button type="button" className="secondary-button" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button
              type="button"
              className="primary-button"
              onClick={onConfirm}
              disabled={loading}
            >
              {loading ? 'Recalculating...' : 'Confirm Recalculation'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

export function FeeRegister({
  students,
  allStudents = students,
  state,
  month,
  setMonth,
  classFilter,
  classes,
  setClassFilter,
  bills,
  onSave,
  onSetReceived,
  refresh,
  flash,
  onProfile,
  expanded,
  setExpanded,
  onPreview,
  onMakeBills,
  role,
  username,
}) {
  const { registerDirty, unregisterDirty, confirmNavigation } = useUnsavedChanges()
  const [drafts, setDrafts] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [sortBy, setSortBy] = useState('default')
  const [justSavedIds, setJustSavedIds] = useState(() => new Set())
  const [familyModal, setFamilyModal] = useState(null)
  const [paymentHistoryModal, setPaymentHistoryModal] = useState(null)
  const [recalculateModal, setRecalculateModal] = useState(null)
  const [voucherBlockModal, setVoucherBlockModal] = useState(null)
  const [paidReceiptModal, setPaidReceiptModal] = useState(null)
  const [feeTab, setFeeTab] = useState('register') // 'register' | 'arrears'
  const [arrearsMonthFilter, setArrearsMonthFilter] = useState('All')
  const [guideDismissed, setGuideDismissed] = useState(() => localStorage.getItem('ams-fee-guide-dismissed') === 'true')

  const openIndividualVoucher = (student, status) => {
    if (isNoFeeStudent(student, state?.settings) || status === 'No Fee') {
      setVoucherBlockModal({ student })
      return
    }
    if (status === 'Paid') {
      setPaidReceiptModal({ student, month })
      return
    }
    onPreview?.({
      type: 'vouchers',
      students: [student],
      month,
      title: 'Student fee voucher',
      summary: `${student.name} · ${month}`,
    })
  }

  const hasBillsThisMonth = (state?.bills || []).some((b) => b.month === month)
  const targetDate = parseMonthYear(month)
  const today = useMemo(() => new Date(), [])
  const nextMonthDate = useMemo(() => new Date(today.getFullYear(), today.getMonth() + 1, 1), [today])
  const isBeyondNextMonth = targetDate.getFullYear() > nextMonthDate.getFullYear() ||
    (targetDate.getFullYear() === nextMonthDate.getFullYear() && targetDate.getMonth() > nextMonthDate.getMonth())
  const nextMonthString = monthForDate(nextMonthDate)

  // Clear drafts when month changes
  useEffect(() => {
    setDrafts({})
  }, [month])

  const familyGroups = useMemo(() => {
    const map = new Map()
    for (const student of allStudents) {
      const id = student.familyId || student.fatherName || student.id
      if (!map.has(id)) map.set(id, [])
      map.get(id).push(student)
    }
    return map
  }, [allStudents])

  // Compute student dynamic account data via single fee-engine selector
  const studentAccountData = useMemo(() => {
    const map = new Map()
    for (const student of allStudents) {
      const bill = bills.get(String(student.id)) || bills.get(String(student.regNo)) || null
      const acc = resolveStudentMonthAccount({
        student,
        bill,
        bills,
        payments: state?.payments || [],
        settings: state?.settings,
        month,
        advanceCredits: state?.advanceCredits || [],
      })

      const draft = drafts[student.id] || { receiveNow: '', error: '' }
      const enteredNow = acc.noFee ? 0 : Number(draft.receiveNow || 0)
      const liveRemaining = acc.noFee ? 0 : Math.max(0, acc.remaining - enteredNow)

      const status = acc.noFee
        ? 'No Fee'
        : liveRemaining === 0 && (acc.totalPayable > 0 || acc.alreadyReceived + enteredNow > 0)
        ? 'Paid'
        : (acc.alreadyReceived + enteredNow > 0)
        ? 'Partial'
        : 'Unpaid'

      map.set(student.id, {
        student,
        bill: bill || {},
        isNoFee: acc.noFee,
        totalPayable: acc.totalPayable,
        arrears: acc.arrears,
        chargesThisMonth: acc.charges,
        alreadyReceived: acc.alreadyReceived,
        remainingDues: acc.remaining,
        excessAmount: acc.excessAmount,
        isOverpaid: acc.isOverpaid,
        enteredNow,
        liveRemaining,
        status,
        draft,
        studentPayments: acc.payments,
      })
    }
    return map
  }, [allStudents, bills, state?.payments, state?.settings, state?.advanceCredits, month, drafts])

  // Month-by-month arrears breakdown per student
  const studentArrearsMap = useMemo(() => {
    const map = new Map()
    for (const student of allStudents) {
      const info = getStudentArrearsBreakdown(student, month, {
        bills: state?.bills || bills,
        payments: state?.payments || [],
        settings: state?.settings,
        advanceCredits: state?.advanceCredits || [],
      })
      map.set(student.id, info)
    }
    return map
  }, [allStudents, state?.bills, bills, state?.payments, state?.settings, state?.advanceCredits, month])

  const arrearsAnalytics = useMemo(() => {
    const monthTotals = new Map()
    const rows = []
    let grandTotalArrears = 0
    let grandCombinedPayable = 0

    for (const student of students) {
      const acc = studentAccountData.get(student.id)
      const arrInfo = studentArrearsMap.get(student.id)
      if (!acc || !arrInfo || arrInfo.totalArrears <= 0 || acc.isNoFee) continue

      const q = searchQuery.trim().toLowerCase()
      if (q) {
        const match =
          student.name?.toLowerCase().includes(q) ||
          student.fatherName?.toLowerCase().includes(q) ||
          String(student.regNo || '').toLowerCase().includes(q) ||
          String(student.familyId || '').toLowerCase().includes(q)
        if (!match) continue
      }

      for (const b of arrInfo.breakdown) {
        const cur = monthTotals.get(b.month) || { month: b.month, total: 0, count: 0 }
        cur.total += b.unpaid
        cur.count += 1
        monthTotals.set(b.month, cur)
      }

      if (arrearsMonthFilter !== 'All' && !arrInfo.breakdown.some((b) => b.month === arrearsMonthFilter)) {
        continue
      }

      grandTotalArrears += arrInfo.totalArrears
      grandCombinedPayable += acc.totalPayable
      rows.push({
        student,
        acc,
        arrInfo,
      })
    }

    const monthlySummaries = Array.from(monthTotals.values()).sort((a, b) => {
      if (a.month.includes('Prior')) return -1
      if (b.month.includes('Prior')) return 1
      return parseMonthYear(a.month) - parseMonthYear(b.month)
    })

    const totalAllStudentsWithArrears = students.filter((s) => {
      const acc = studentAccountData.get(s.id)
      const arr = studentArrearsMap.get(s.id)
      return acc && !acc.isNoFee && arr && arr.totalArrears > 0
    }).length

    return {
      rows: rows.sort((a, b) => b.arrInfo.totalArrears - a.arrInfo.totalArrears),
      monthlySummaries,
      grandTotalArrears,
      grandCombinedPayable,
      totalAllStudentsWithArrears,
    }
  }, [students, studentAccountData, studentArrearsMap, searchQuery, arrearsMonthFilter])

  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return students.filter((student) => {
      const acc = studentAccountData.get(student.id)
      if (!acc) return false

      if (q) {
        const nameMatch = student.name?.toLowerCase().includes(q)
        const fatherMatch = student.fatherName?.toLowerCase().includes(q)
        const regMatch = String(student.regNo || '').toLowerCase().includes(q)
        const famMatch = String(student.familyId || '').toLowerCase().includes(q)
        if (!nameMatch && !fatherMatch && !regMatch && !famMatch) return false
      }

      if (statusFilter === 'Unpaid' || statusFilter === 'Not received') {
        return !acc.isNoFee && acc.alreadyReceived + acc.enteredNow === 0 && acc.liveRemaining > 0
      }
      if (statusFilter === 'Partial') {
        return !acc.isNoFee && acc.alreadyReceived + acc.enteredNow > 0 && acc.liveRemaining > 0
      }
      if (statusFilter === 'Paid' || statusFilter === 'Received') {
        return !acc.isNoFee && acc.liveRemaining === 0
      }
      if (statusFilter === 'No Fee') {
        return acc.isNoFee
      }

      return true
    })
  }, [students, studentAccountData, searchQuery, statusFilter])

  const visibleIds = useMemo(() => new Set(visibleStudents.map((s) => String(s.id))), [visibleStudents])

  const sortedFamilyGroups = useMemo(() => {
    const entries = [...familyGroups.entries()]
    if (sortBy === 'unpaid-first') {
      const getScore = (group) => {
        let score = 3
        for (const s of group) {
          const acc = studentAccountData.get(s.id)
          if (!acc || acc.isNoFee) continue
          if (acc.status === 'Unpaid') return 0
          if (acc.status === 'Partial') score = Math.min(score, 1)
          if (acc.status === 'Paid') score = Math.min(score, 2)
        }
        return score
      }
      return entries.sort((a, b) => getScore(a[1]) - getScore(b[1]))
    }
    return entries
  }, [familyGroups, studentAccountData, sortBy])

  const dirtyCount = useMemo(() => {
    return allStudents.filter((student) => {
      const draft = drafts[student.id]
      return draft && Number(draft.receiveNow || 0) > 0
    }).length
  }, [allStudents, drafts])

  const isDirty = dirtyCount > 0

  const hasErrors = useMemo(() => {
    return Object.values(drafts).some((d) => Boolean(d.error))
  }, [drafts])

  useEffect(() => {
    if (!isDirty) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [isDirty])

  const handleReceiveNowChange = (studentId, rawValue, maxRemaining) => {
    const cleanValue = rawValue.replace(/[^\d]/g, '')
    const num = cleanValue === '' ? 0 : Number(cleanValue)
    let error = ''
    if (num > maxRemaining) {
      error = `Exceeds remaining dues of ${formatMoney(maxRemaining)}`
    }
    setDrafts((curr) => ({
      ...curr,
      [studentId]: {
        receiveNow: cleanValue,
        error,
      },
    }))
  }

  const fillPaidInFull = (studentId, maxRemaining) => {
    setDrafts((curr) => ({
      ...curr,
      [studentId]: {
        receiveNow: String(maxRemaining),
        error: '',
      },
    }))
  }

  const savePayments = async () => {
    if (hasErrors || saving) return
    try {
      setSaving(true)
      let count = 0
      const savedIds = new Set()
      const todayIso = new Date().toISOString().slice(0, 10)
      for (const student of allStudents) {
        const draft = drafts[student.id]
        const amount = Number(draft?.receiveNow || 0)
        if (amount > 0) {
          const idempotencyKey = `single-${student.id}-${month}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          await dataAdapter.recordStudentPayment({
            studentId: student.id,
            month,
            amount,
            date: todayIso,
            idempotencyKey,
          }, username || 'Admin')
          savedIds.add(student.id)
          count++
        }
      }
      setDrafts({})
      await refresh()
      setJustSavedIds(savedIds)
      setTimeout(() => setJustSavedIds(new Set()), 2000)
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
    setDrafts({})
  }

  const savePaymentsRef = useRef(savePayments)
  savePaymentsRef.current = savePayments
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const allStudentsRef = useRef(allStudents)
  allStudentsRef.current = allStudents

  useEffect(() => {
    if (dirtyCount > 0) {
      registerDirty('fee-register', {
        label: `${dirtyCount} fee payment${dirtyCount === 1 ? '' : 's'}`,
        page: 'Fee Register',
        isDirty: () => dirtyCount > 0,
        count: () => dirtyCount,
        save: async () => {
          await savePaymentsRef.current()
          return true
        },
        discard: () => {
          setDrafts({})
        },
        focus: () => {
          const currentDrafts = draftsRef.current
          const dirtyStudent = allStudentsRef.current.find((s) => Number(currentDrafts[s.id]?.receiveNow || 0) > 0)
          if (dirtyStudent) {
            const el = document.querySelector(`input[data-student-id="${dirtyStudent.id}"]`)
            el?.focus()
          }
        },
      })
    } else {
      unregisterDirty('fee-register')
    }
    return () => unregisterDirty('fee-register')
  }, [dirtyCount, registerDirty, unregisterDirty])

  const handleRecalculateClick = async () => {
    try {
      const changes = await dataAdapter.previewRecalculateBills({ month })
      if (!changes.length) {
        if (flash) flash(`Bills for ${month} are already up to date with current settings.`)
        return
      }
      setRecalculateModal({ changes, loading: false })
    } catch (err) {
      if (flash) flash(`Could not preview bill recalculation: ${err.message}`, 'error')
    }
  }

  const confirmRecalculation = async () => {
    if (!recalculateModal) return
    try {
      setRecalculateModal((prev) => ({ ...prev, loading: true }))
      const res = await dataAdapter.recalculateBills({ month }, username || 'Admin')
      await refresh()
      setRecalculateModal(null)
      if (flash) flash(`${res.updatedCount} bills recalculated for ${month}.`)
    } catch (err) {
      if (flash) flash(`Recalculation failed: ${err.message}`, 'error')
      setRecalculateModal((prev) => ({ ...prev, loading: false }))
    }
  }

  const summary = useMemo(() => {
    let totalExpected = 0
    let totalReceived = 0
    let paidCount = 0
    let partialCount = 0
    let unpaidCount = 0
    let noFeeCount = 0

    for (const student of students) {
      const acc = studentAccountData.get(student.id)
      if (!acc) continue

      totalExpected += acc.totalPayable
      totalReceived += acc.alreadyReceived + acc.enteredNow

      if (acc.isNoFee) {
        noFeeCount++
      } else if (acc.liveRemaining === 0) {
        paidCount++
      } else if (acc.alreadyReceived + acc.enteredNow > 0) {
        partialCount++
      } else {
        unpaidCount++
      }
    }

    const totalRemaining = Math.max(0, totalExpected - totalReceived)
    return {
      totalExpected,
      totalReceived,
      totalRemaining,
      paidCount,
      partialCount,
      unpaidCount,
      noFeeCount,
    }
  }, [students, studentAccountData])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fee Register"
        subtitle="Review family fee accounts, record monthly collections, track concession waivers, and inspect month-by-month arrears."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Fee Register' }]}
      />

      {/* Fee Register Sub-Tab Switcher (Monthly Register vs Arrears Register) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-0.5">
        <button
          type="button"
          onClick={() => setFeeTab('register')}
          className={`flex items-center gap-2 px-4 py-2.5 font-bold text-sm border-b-2 transition-colors whitespace-nowrap ${
            feeTab === 'register' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <CircleDollarSign size={16} /> Monthly Fee Register
        </button>
        <button
          type="button"
          onClick={() => setFeeTab('arrears')}
          className={`flex items-center gap-2 px-4 py-2.5 font-bold text-sm border-b-2 transition-colors whitespace-nowrap ${
            feeTab === 'arrears' ? 'border-rose-600 text-rose-700' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Clock size={16} /> Arrears Register (Month-by-Month)
          {arrearsAnalytics.totalAllStudentsWithArrears > 0 && (
            <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
              feeTab === 'arrears' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
            }`}>
              {arrearsAnalytics.totalAllStudentsWithArrears} pending
            </span>
          )}
        </button>
      </div>

      {/* Dismissible Guide */}
      {feeTab === 'register' && !guideDismissed && (
        <div className="p-4 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-blue-600 text-white rounded-xl shadow-xs shrink-0 mt-0.5">
              <ClipboardList size={18} />
            </div>
            <div>
              <h4 className="font-extrabold text-blue-950 text-sm">How to record monthly fees in 3 easy steps:</h4>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 mt-1 text-xs text-blue-900 font-medium">
                <span className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-200 text-blue-900 font-bold flex items-center justify-center text-[11px]">1</span>
                  Choose month and class
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-200 text-blue-900 font-bold flex items-center justify-center text-[11px]">2</span>
                  Type the amount in Receive now (Remaining updates live)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-5 h-5 rounded-full bg-blue-200 text-blue-900 font-bold flex items-center justify-center text-[11px]">3</span>
                  Press Save payments
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              localStorage.setItem('ams-fee-guide-dismissed', 'true')
              setGuideDismissed(true)
            }}
            className="text-xs font-bold text-blue-700 hover:text-blue-900 bg-white/80 hover:bg-white px-3 py-1.5 rounded-lg border border-blue-200 transition-colors whitespace-nowrap self-end md:self-center"
          >
            Hide guide
          </button>
        </div>
      )}

      {/* Top Filter & Toolbar */}
      <Card className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-52">
              <MonthPicker
                label="Billing Month"
                value={month}
                onChange={(nextMonth) => {
                  if (isDirty) {
                    confirmNavigation(() => setMonth(nextMonth), 'Month change')
                    return
                  }
                  setMonth(nextMonth)
                }}
                bills={state?.bills || bills}
                payments={state?.payments || []}
              />
            </div>
            <div className="w-full sm:w-44">
              <Select
                label="Class Filter"
                value={classFilter}
                onChange={(e) => {
                  const nextCls = e.target.value
                  if (isDirty) {
                    confirmNavigation(() => setClassFilter(nextCls), 'Class filter change')
                    return
                  }
                  setClassFilter(nextCls)
                }}
                options={classes}
              />
            </div>
            <div className="w-full sm:w-56 sm:pt-6">
              <Input
                aria-label="Search name, reg, family"
                placeholder="Search name, reg, family…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            {feeTab === 'register' && (
              <div className="pt-1 sm:pt-6 flex flex-wrap items-center gap-1.5">
                {['All', 'Received', 'Partial', 'Not received', 'No Fee'].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setStatusFilter(chip)}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition-all ${
                      statusFilter === chip || (chip === 'Received' && statusFilter === 'Paid') || (chip === 'Not received' && statusFilter === 'Unpaid')
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
            {feeTab === 'arrears' && (
              <div className="w-full sm:w-52">
                <Select
                  label="Overdue Month Filter"
                  value={arrearsMonthFilter}
                  onChange={(e) => setArrearsMonthFilter(e.target.value)}
                  options={[
                    { value: 'All', label: 'All Overdue Months' },
                    ...arrearsAnalytics.monthlySummaries.map((m) => ({
                      value: m.month,
                      label: `${m.month} (${formatMoney(m.total)})`,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-6">
            {feeTab === 'register' ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={RotateCcw}
                  onClick={handleRecalculateClick}
                  title="Recalculate bills for this month to reflect updated settings"
                >
                  Recalculate bills
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Printer}
                  onClick={() => {
                    if (onPreview) {
                      onPreview({
                        type: 'fee-register',
                        students: visibleStudents,
                        bills,
                        month,
                        title: `Fee Register · ${month}`,
                        summary: `${classFilter} · ${visibleStudents.length} students`,
                      })
                    } else {
                      window.print()
                    }
                  }}
                >
                  Print Register
                </Button>
              </>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                icon={Printer}
                disabled={arrearsAnalytics.rows.length === 0}
                onClick={() => {
                  onPreview?.({
                    type: 'arrears-report',
                    students: arrearsAnalytics.rows.map((r) => r.student),
                    arrearsRows: arrearsAnalytics.rows,
                    month,
                    title: `Student Arrears Register · As of ${month}`,
                    summary: `${arrearsAnalytics.rows.length} students · Total Arrears ${formatMoney(arrearsAnalytics.grandTotalArrears)}`,
                  })
                }}
              >
                Print Arrears Report
              </Button>
            )}
          </div>
        </div>
      </Card>

      {feeTab === 'arrears' ? (
        <div className="space-y-6">
          {/* Arrears KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <StatCard
              title="Total Pending Arrears"
              value={formatMoney(arrearsAnalytics.grandTotalArrears)}
              caption={`Carried forward before ${month}`}
              icon={AlertTriangle}
              color={arrearsAnalytics.grandTotalArrears > 0 ? 'red' : 'emerald'}
            />
            <StatCard
              title="Students With Arrears"
              value={String(arrearsAnalytics.rows.length)}
              caption={`${classFilter} · ${arrearsMonthFilter === 'All' ? 'All overdue months' : arrearsMonthFilter}`}
              icon={Users}
              color="amber"
            />
            <StatCard
              title="Overdue Months Tracked"
              value={String(arrearsAnalytics.monthlySummaries.length)}
              caption={arrearsAnalytics.monthlySummaries[0]?.month || 'No overdue months'}
              icon={Calendar}
              color="blue"
            />
            <StatCard
              title="Combined Total Due"
              value={formatMoney(arrearsAnalytics.grandCombinedPayable)}
              caption={`Arrears + ${month} fee`}
              icon={CircleDollarSign}
              color="slate"
            />
          </div>

          {/* Month-by-Month Arrears Breakdown Cards */}
          {arrearsAnalytics.monthlySummaries.length > 0 && (
            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="eyebrow">MONTH-BY-MONTH ARREARS SUMMARY</span>
                  <h3 className="text-sm font-extrabold text-slate-900">Unpaid dues grouped by the exact month they belong to</h3>
                </div>
                {arrearsMonthFilter !== 'All' && (
                  <Button size="sm" variant="secondary" onClick={() => setArrearsMonthFilter('All')}>
                    Show All Months
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {arrearsAnalytics.monthlySummaries.map((m) => {
                  const selected = arrearsMonthFilter === m.month
                  return (
                    <button
                      key={m.month}
                      type="button"
                      onClick={() => setArrearsMonthFilter(selected ? 'All' : m.month)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        selected
                          ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                          : 'bg-rose-50/70 hover:bg-rose-100/80 text-slate-900 border-rose-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-extrabold ${selected ? 'text-rose-100' : 'text-rose-800'}`}>{m.month}</span>
                        <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md ${selected ? 'bg-rose-700 text-white' : 'bg-white text-rose-700 border border-rose-200'}`}>
                          {m.count} {m.count === 1 ? 'student' : 'students'}
                        </span>
                      </div>
                      <div className={`text-base font-black mt-1 ${selected ? 'text-white' : 'text-slate-900'}`}>
                        {formatMoney(m.total)}
                      </div>
                    </button>
                  )
                })}
              </div>
            </Card>
          )}

          {/* Student-by-Student Detailed Arrears Table */}
          <Card className="p-0 overflow-hidden shadow-sm">
            {arrearsAnalytics.rows.length > 0 ? (
              <DataTable wrapClassName="border-0 shadow-none rounded-none">
                <TableHead>
                  <TableRow>
                    <TableHeaderCell className="w-[230px]">Student &amp; Family</TableHeaderCell>
                    <TableHeaderCell className="min-w-[300px]">Month-by-Month Arrears Detail</TableHeaderCell>
                    <TableHeaderCell className="text-right w-[130px]">Total Arrears</TableHeaderCell>
                    <TableHeaderCell className="text-right w-[130px]">{month} Fee</TableHeaderCell>
                    <TableHeaderCell className="text-right w-[140px]">Total Payable</TableHeaderCell>
                    <TableHeaderCell className="text-center w-[150px]">Actions</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {arrearsAnalytics.rows.map(({ student, acc, arrInfo }, idx) => {
                    const concessionPct = Number(acc.bill?.discountPercent || student.discountPercent || 0)
                    return (
                      <TableRow key={student.id} isZebra={idx % 2 === 1}>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <button
                              type="button"
                              onClick={() => onProfile && onProfile(student)}
                              className="font-bold text-slate-900 hover:text-blue-700 text-left text-sm"
                            >
                              {student.name}
                            </button>
                            <span className="text-xs text-slate-500">
                              Father: {student.fatherName || '—'} · Family {student.familyId || '—'}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              Class {student.className} · Reg. {student.regNo}
                            </span>
                            {concessionPct > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 mt-0.5 w-fit">
                                Already given concession: {concessionPct}%
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1.5">
                            {arrInfo.breakdown.map((b) => (
                              <div
                                key={b.month}
                                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50/90 border border-amber-200 text-xs"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                                  <span className="font-extrabold text-slate-900">{b.month}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    b.status === 'Partial' ? 'bg-amber-200 text-amber-900' : 'bg-rose-100 text-rose-800'
                                  }`}>
                                    {b.status}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-600 flex items-center gap-2">
                                  {b.charges > 0 && <span>Fee: {formatMoney(b.charges)}</span>}
                                  {b.paid > 0 && <span className="text-emerald-700 font-semibold">Paid: {formatMoney(b.paid)}</span>}
                                  <strong className="text-rose-700 text-xs">Due: {formatMoney(b.unpaid)}</strong>
                                </div>
                              </div>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-black text-rose-700 text-sm">
                          {formatMoney(arrInfo.totalArrears)}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-slate-700">
                          {formatMoney(acc.chargesThisMonth)}
                        </TableCell>
                        <TableCell className="text-right font-black text-slate-900 text-sm">
                          {formatMoney(acc.totalPayable)}
                          <span className="block text-[11px] font-semibold text-slate-500">
                            Rem: {formatMoney(acc.remainingDues)}
                          </span>
                        </TableCell>
                        <TableCell className="text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => {
                                setSearchQuery(String(student.regNo || student.name))
                                setStatusFilter('All')
                                setFeeTab('register')
                              }}
                            >
                              Collect Fee
                            </Button>
                            <button
                              type="button"
                              onClick={() => setPaymentHistoryModal({
                                student,
                                month,
                                payments: state?.payments || [],
                                totalPayable: acc.totalPayable,
                              })}
                              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Payment history"
                            >
                              <HistoryIcon size={16} />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </DataTable>
            ) : (
              <div className="p-12 text-center">
                <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 size={28} />
                </div>
                <h3 className="text-lg font-extrabold text-slate-900">No pending arrears!</h3>
                <p className="text-sm text-slate-500 mt-1">
                  All selected students have zero prior-month arrears as of {month}.
                </p>
              </div>
            )}
          </Card>
        </div>
      ) : !hasBillsThisMonth ? (
        <Card className="p-12 text-center my-6">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <CircleDollarSign size={32} />
          </div>
          <h3 className="text-xl font-extrabold text-slate-900 mb-2">
            No bills generated yet for {month}
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
            Monthly fee vouchers and billing records haven’t been created for this billing period yet.
          </p>

          {isBeyondNextMonth && role !== 'Owner' ? (
            <div className="max-w-md mx-auto p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-800 text-left flex items-start gap-3">
              <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold mb-0.5">Future billing restricted</p>
                <p>Bills can only be generated up to next month ({nextMonthString}). To generate further in advance, ask School Owner to authorize.</p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              {isBeyondNextMonth && role === 'Owner' && (
                <div className="max-w-md mx-auto p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-medium text-amber-800 mb-1">
                  Note: {month} is more than one month in advance. As School Owner, you may authorize bill generation.
                </div>
              )}
              <Button
                variant="primary"
                icon={CircleDollarSign}
                onClick={() => onMakeBills ? onMakeBills(month) : null}
              >
                Make bills for this month
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <>
          {/* Summary Cards with Click-to-filter */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setStatusFilter('All')}
              className="cursor-pointer transition-transform active:scale-[0.98]"
              title="Click to show all students"
            >
              <StatCard
                title="Expected Billing"
                value={formatMoney(summary.totalExpected)}
                caption={`${students.length} students enrolled`}
                icon={CircleDollarSign}
                color="blue"
              />
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setStatusFilter(statusFilter === 'Received' || statusFilter === 'Paid' ? 'All' : 'Received')}
              className="cursor-pointer transition-transform active:scale-[0.98]"
              title="Click to filter Paid students"
            >
              <StatCard
                title="Received Total"
                value={formatMoney(summary.totalReceived)}
                caption={`${summary.paidCount + summary.partialCount} payments recorded`}
                icon={CheckCircle2}
                color="emerald"
              />
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setStatusFilter(statusFilter === 'Not received' || statusFilter === 'Unpaid' ? 'All' : 'Not received')}
              className="cursor-pointer transition-transform active:scale-[0.98]"
              title="Click to filter Unpaid students"
            >
              <StatCard
                title="Remaining Dues"
                value={formatMoney(summary.totalRemaining)}
                caption={`${summary.unpaidCount + summary.partialCount} students pending`}
                icon={Activity}
                color={summary.totalRemaining > 0 ? "red" : "slate"}
              />
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-xs flex flex-col justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Account Counts</span>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'Paid' || statusFilter === 'Received' ? 'All' : 'Paid')}
                  className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center justify-between transition-all ${
                    statusFilter === 'Paid' || statusFilter === 'Received'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                  title="Filter Paid"
                >
                  Paid <span>{summary.paidCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'Partial' ? 'All' : 'Partial')}
                  className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center justify-between transition-all ${
                    statusFilter === 'Partial'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                  title="Filter Partial"
                >
                  Partial <span>{summary.partialCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'Not received' || statusFilter === 'Unpaid' ? 'All' : 'Not received')}
                  className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center justify-between transition-all ${
                    statusFilter === 'Not received' || statusFilter === 'Unpaid'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-rose-50 text-rose-800 hover:bg-rose-100'
                  }`}
                  title="Filter Not received"
                >
                  Unpaid <span>{summary.unpaidCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'No Fee' ? 'All' : 'No Fee')}
                  className={`px-2 py-1 rounded-lg text-xs font-bold flex items-center justify-between transition-all ${
                    statusFilter === 'No Fee'
                      ? 'bg-slate-700 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                  }`}
                  title="Filter No Fee"
                >
                  No Fee <span>{summary.noFeeCount}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Legend & Filter Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-t-2xl text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-extrabold text-slate-500 uppercase tracking-wider text-[11px]">Legend:</span>
              <span className="inline-flex items-center gap-1 text-emerald-800 font-bold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                <CheckCircle2 size={13} className="text-emerald-600" /> Fully received (Paid)
              </span>
              <span className="inline-flex items-center gap-1 text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                <CircleDot size={13} className="text-amber-600" /> Partially received
              </span>
              <span className="inline-flex items-center gap-1 text-rose-800 font-bold bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                <span className="w-2 h-2 rounded-full bg-rose-600 inline-block" /> Not received (Unpaid)
              </span>
              <span className="inline-flex items-center gap-1 text-slate-700 font-semibold bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                <MinusCircle size={13} className="text-slate-500" /> No Fee
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="fee-register-sort" className="font-bold text-slate-700">Sort by:</label>
              <select
                id="fee-register-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="h-8 px-2.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              >
                <option value="default">Default (Class / Family)</option>
                <option value="unpaid-first">Not received first</option>
              </select>
            </div>
          </div>

          {/* Fee Register Redesigned Row (9 Columns) */}
          <Card className="p-0 overflow-hidden shadow-sm rounded-t-none border-t-0">
            <DataTable wrapClassName="border-0 shadow-none rounded-none">
              <TableHead>
                <TableRow>
                  <TableHeaderCell className="w-[260px]">Student / Family</TableHeaderCell>
                  <TableHeaderCell className="text-right w-[140px]">
                    <span className="inline-flex items-center gap-1">
                      Charges this month
                      <span title="Includes tuition, paper fund, exam fee, and other charges" className="text-blue-500">
                        <Info size={13} />
                      </span>
                    </span>
                  </TableHeaderCell>
                  <TableHeaderCell className="text-right w-[100px]">Arrears</TableHeaderCell>
                  <TableHeaderCell className="text-right w-[120px]">Total payable</TableHeaderCell>
                  <TableHeaderCell className="text-right w-[130px]">Already received</TableHeaderCell>
                  <TableHeaderCell className="w-[140px]">Receive now</TableHeaderCell>
                  <TableHeaderCell className="text-right w-[110px]">Remaining</TableHeaderCell>
                  <TableHeaderCell className="text-center w-[100px]">Status</TableHeaderCell>
                  <TableHeaderCell className="text-center w-[150px]">Actions</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {sortedFamilyGroups.map(([familyId, group]) => {
                  const visibleGroup = group.filter((s) => visibleIds.has(String(s.id)))
                  if (!visibleGroup.length) return null

                  const isSingleStudent = group.length === 1

                  if (!isSingleStudent) {
                    const familyOpen = expanded[familyId] !== false
                    const billableChildren = group.filter((s) => !studentAccountData.get(s.id)?.isNoFee)
                    const totalBillable = billableChildren.length
                    const paidCount = billableChildren.filter((s) => studentAccountData.get(s.id)?.status === 'Paid').length
                    const familyTotalPayable = billableChildren.reduce(
                      (sum, s) => sum + (studentAccountData.get(s.id)?.totalPayable || 0),
                      0
                    )
                    const familyCharges = billableChildren.reduce(
                      (sum, s) => sum + (studentAccountData.get(s.id)?.chargesThisMonth || 0),
                      0
                    )
                    const familyArrears = billableChildren.reduce(
                      (sum, s) => sum + (studentAccountData.get(s.id)?.arrears || 0),
                      0
                    )
                    const familyAlreadyReceived = billableChildren.reduce(
                      (sum, s) => sum + (studentAccountData.get(s.id)?.alreadyReceived || 0) + (studentAccountData.get(s.id)?.enteredNow || 0),
                      0
                    )
                    const familyRemaining = Math.max(0, familyTotalPayable - familyAlreadyReceived)
                    const allPaid = totalBillable > 0 && paidCount === totalBillable && familyRemaining === 0
                    const somePaid = (paidCount > 0 || familyAlreadyReceived > 0) && !allPaid
                    const progressPercent = familyTotalPayable > 0 ? Math.min(100, Math.round((familyAlreadyReceived / familyTotalPayable) * 100)) : 100
                    const progressBarColor = allPaid ? 'bg-emerald-500' : somePaid ? 'bg-amber-500' : 'bg-rose-400'

                    return (
                      <Fragment key={familyId}>
                        <TableRow
                          className={`font-bold border-t border-b border-slate-200 cursor-pointer transition-colors ${
                            allPaid
                              ? 'bg-emerald-50/60 hover:bg-emerald-100/70 border-l-4 border-l-emerald-600'
                              : somePaid
                              ? 'bg-amber-50/50 hover:bg-amber-100/60 border-l-4 border-l-amber-500'
                              : 'bg-slate-50/90 hover:bg-slate-100 border-l-4 border-l-rose-400'
                          }`}
                          onClick={() => setExpanded({ ...expanded, [familyId]: !familyOpen })}
                        >
                          <TableCell>
                            <div className="flex flex-col">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  className="flex items-center gap-1.5 font-bold text-slate-900 hover:text-blue-700 text-left"
                                >
                                  {familyOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                  <span>{group[0].fatherName || 'Family'}</span>
                                </button>
                                <Badge variant="neutral" className="text-[11px] font-mono">
                                  Family {group[0].familyId || familyId}
                                </Badge>
                                <span className="text-[11px] text-slate-500 font-normal">
                                  ({group.length} children)
                                </span>
                              </div>
                              <div className="mt-1.5 w-full max-w-xs space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                                  <span data-family-paid-count={paidCount}>{paidCount} of {totalBillable} students paid</span>
                                  <span className={allPaid ? 'text-emerald-700 font-bold' : somePaid ? 'text-amber-700 font-bold' : 'text-rose-700 font-bold'}>
                                    {formatMoney(familyRemaining)} remaining
                                  </span>
                                </div>
                                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full ${progressBarColor} transition-all duration-300`}
                                    style={{ width: `${progressPercent}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="text-right text-slate-700 font-semibold">{formatMoney(familyCharges)}</TableCell>
                          <TableCell className="text-right text-slate-700 font-semibold">{formatMoney(familyArrears)}</TableCell>
                          <TableCell className="text-right text-[#1e3a8a] font-extrabold">{formatMoney(familyTotalPayable)}</TableCell>
                          <TableCell className={`text-right font-bold ${allPaid ? 'text-emerald-700 font-extrabold' : somePaid ? 'text-amber-700 font-bold' : 'text-rose-700 font-bold'}`}>
                            {formatMoney(familyAlreadyReceived)}
                          </TableCell>
                          <TableCell colSpan={2} className={`text-right font-black ${familyRemaining === 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                            {formatMoney(familyRemaining)}
                          </TableCell>
                          <TableCell className="text-center font-bold text-slate-500 text-xs">
                            <FeeStatusChip status={allPaid ? 'Paid' : somePaid ? 'Partial' : 'Unpaid'} remaining={familyRemaining} />
                          </TableCell>
                          <TableCell className="text-center">
                            {familyRemaining === 0 ? (
                              <div className="flex items-center justify-center gap-1.5">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-lg border border-emerald-300">
                                  <CheckCircle2 size={13} className="text-emerald-600" /> Fully paid
                                </span>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  icon={CircleDollarSign}
                                  disabled
                                  className="opacity-50 cursor-not-allowed"
                                >
                                  Receive
                                </Button>
                              </div>
                            ) : (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={CircleDollarSign}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setFamilyModal({
                                    familyId: group[0].familyId || familyId,
                                    fatherName: group[0].fatherName || 'Family',
                                    familyStudents: group,
                                  })
                                }}
                              >
                                Receive for family
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>

                        {familyOpen &&
                          visibleGroup.map((student) => {
                            const acc = studentAccountData.get(student.id)
                            if (!acc) return null
                            const {
                              bill,
                              isNoFee,
                              chargesThisMonth,
                              arrears,
                              totalPayable,
                              alreadyReceived,
                              remainingDues,
                              enteredNow,
                              liveRemaining,
                              status,
                              draft,
                              studentPayments,
                            } = acc

                            const latestPayment = studentPayments.length ? studentPayments[studentPayments.length - 1] : null
                            const paymentDate = latestPayment?.date || bill.paymentDate

                            return (
                              <TableRow
                                key={student.id}
                                data-student-id={student.id}
                                data-student-status={status}
                                className={`${Number(draft.receiveNow || 0) > 0 ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : FeeRowTint(status, justSavedIds.has(student.id))} transition-colors`}
                              >
                                <TableCell className="pl-8">
                                  <div className="flex flex-col">
                                    <button
                                      type="button"
                                      onClick={() => onProfile && onProfile(student)}
                                      className="font-bold text-slate-900 hover:text-blue-700 text-left text-sm"
                                      title="Click to view student profile"
                                    >
                                      {student.name}
                                    </button>
                                    <span className="text-xs text-slate-400">
                                      Class {student.className} · Reg. {student.regNo} · Roll #{student.rollNo || '—'}
                                    </span>
                                    {isNoFee ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 mt-0.5 w-fit">
                                        100% Concession · {student.exemptionStatus || 'No Fee (Voucher Blocked)'}
                                      </span>
                                    ) : (Number(bill.discountPercent || student.discountPercent || 0) > 0 && (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 mt-0.5 w-fit">
                                        Already given concession: {Number(bill.discountPercent || student.discountPercent)}%
                                      </span>
                                    ))}
                                  </div>
                                </TableCell>

                                <TableCell className="text-right font-medium text-slate-800">
                                  <div className="inline-flex items-center gap-1 justify-end">
                                    <span>{formatMoney(chargesThisMonth)}</span>
                                    {!isNoFee && (
                                      <div className="relative group inline-block">
                                        <button type="button" className="text-slate-400 hover:text-blue-600 focus:outline-hidden" title="View charges breakdown">
                                          <Info size={13} />
                                        </button>
                                        <div className="hidden group-hover:block absolute right-0 bottom-full mb-1 w-52 p-2.5 bg-slate-900 text-white text-[11px] rounded-lg shadow-xl z-30 pointer-events-none text-left">
                                          <div className="font-bold border-b border-slate-700 pb-1 mb-1 text-slate-200">Charges Breakdown</div>
                                          <div className="flex justify-between"><span>Tuition:</span> <span>{formatMoney(bill.tuition || 0)}</span></div>
                                          {(Number(bill.siblingDiscount || 0) > 0 || Number(bill.discountAmount || 0) > 0) && (
                                            <div className="flex justify-between text-emerald-400">
                                              <span>Concession ({bill.discountPercent || student.discountPercent || 0}%):</span>
                                              <span>-{formatMoney(bill.siblingDiscount || bill.discountAmount)}</span>
                                            </div>
                                          )}
                                          {Number(bill.paperFund || 0) > 0 && (
                                            <div className="flex justify-between"><span>Paper Fund:</span> <span>{formatMoney(bill.paperFund)}</span></div>
                                          )}
                                          {Number(bill.examFee || 0) > 0 && (
                                            <div className="flex justify-between"><span>Exam Fee:</span> <span>{formatMoney(bill.examFee)}</span></div>
                                          )}
                                          {Number(bill.other || 0) > 0 && (
                                            <div className="flex justify-between"><span>Other:</span> <span>{formatMoney(bill.other)}</span></div>
                                          )}
                                          <div className="flex justify-between font-bold border-t border-slate-700 pt-1 mt-1 text-amber-300">
                                            <span>Total Charges:</span> <span>{formatMoney(chargesThisMonth)}</span>
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </TableCell>

                                <TableCell className="text-right text-slate-600 font-medium">
                                  {(() => {
                                    const arrInfo = studentArrearsMap.get(student.id)
                                    if (arrears <= 0) return <span>{formatMoney(0)}</span>
                                    return (
                                      <div className="flex flex-col items-end">
                                        <span className="font-bold text-rose-700">{formatMoney(arrears)}</span>
                                        {arrInfo?.summaryText && (
                                          <button
                                            type="button"
                                            onClick={() => setFeeTab('arrears')}
                                            className="text-[10px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded mt-0.5 text-right max-w-[140px] truncate"
                                            title={`Click to open Arrears Tab · ${arrInfo.summaryText}`}
                                          >
                                            {arrInfo.summaryText}
                                          </button>
                                        )}
                                      </div>
                                    )
                                  })()}
                                </TableCell>
                                <TableCell className="text-right font-extrabold text-slate-900">{formatMoney(totalPayable)}</TableCell>
                                <TableCell className="text-right">
                                  <span className={`font-bold ${
                                    isNoFee
                                      ? 'text-slate-400 font-medium'
                                      : status === 'Paid'
                                      ? 'text-emerald-700 font-extrabold'
                                      : status === 'Partial'
                                      ? 'text-amber-700 font-bold'
                                      : 'text-rose-700 font-bold'
                                  }`}>
                                    {formatMoney(alreadyReceived)}
                                  </span>
                                </TableCell>

                                <TableCell>
                                  <div className="space-y-1">
                                    <NumberField
                                      data-student-id={student.id}
                                      aria-label={`Received for ${student.name}`}
                                      disabled={isNoFee}
                                      placeholder="0"
                                      value={draft.receiveNow}
                                      onChange={(e) => handleReceiveNowChange(student.id, e.target.value, remainingDues)}
                                    />
                                    {draft.error && (
                                      <p className="text-[11px] text-red-600 font-semibold">{draft.error}</p>
                                    )}
                                  </div>
                                </TableCell>

                                <TableCell className={`text-right font-black ${liveRemaining === 0 && !isNoFee ? 'text-emerald-700' : 'text-slate-900'}`}>
                                  {formatMoney(liveRemaining)}
                                </TableCell>

                                <TableCell className="text-center">
                                  <div className="flex flex-wrap items-center justify-center gap-1">
                                    <FeeStatusChip
                                      status={status}
                                      remaining={liveRemaining}
                                      date={paymentDate}
                                      isJustSaved={justSavedIds.has(student.id)}
                                    />
                                    {acc.isOverpaid && (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                        Overpaid by {formatMoney(acc.excessAmount)}
                                      </span>
                                    )}
                                  </div>
                                </TableCell>

                                <TableCell className="text-center">
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isNoFee || remainingDues === 0}
                                      onClick={() => fillPaidInFull(student.id, remainingDues)}
                                      className={`px-2 py-1 text-xs font-bold rounded-lg transition-colors ${
                                        isNoFee || remainingDues === 0
                                          ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                          : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                                      }`}
                                      title={remainingDues > 0 ? `Pay remaining Rs. ${formatMoney(remainingDues)} in full` : 'No dues remaining'}
                                    >
                                      Paid in full
                                    </button>
                                    {onPreview && (
                                      <button
                                        type="button"
                                        onClick={() => openIndividualVoucher(student, status)}
                                        className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                                        title={`Print voucher for ${student.name}`}
                                        aria-label={`Voucher for ${student.name}`}
                                      >
                                        <Printer size={16} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setPaymentHistoryModal({
                                        student,
                                        month,
                                        payments: state?.payments || [],
                                        totalPayable,
                                      })}
                                      className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                                      title="Payment history & receipts"
                                    >
                                      <HistoryIcon size={16} />
                                    </button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            )
                          })}
                      </Fragment>
                    )
                  }

                  const student = visibleGroup[0]
                  const acc = studentAccountData.get(student.id)
                  if (!acc) return null
                  const {
                    bill,
                    isNoFee,
                    chargesThisMonth,
                    arrears,
                    totalPayable,
                    alreadyReceived,
                    remainingDues,
                    liveRemaining,
                    status,
                    draft,
                    studentPayments,
                  } = acc

                  const latestPayment = studentPayments.length ? studentPayments[studentPayments.length - 1] : null
                  const paymentDate = latestPayment?.date || bill.paymentDate

                  return (
                    <TableRow
                      key={student.id}
                      data-student-id={student.id}
                      data-student-status={status}
                      className={`${Number(draft.receiveNow || 0) > 0 ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : FeeRowTint(status, justSavedIds.has(student.id))} transition-colors`}
                    >
                      <TableCell>
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onProfile && onProfile(student)}
                              className="font-bold text-slate-900 hover:text-blue-700 text-left text-sm"
                              title="Click to view student profile"
                            >
                              {student.name}
                            </button>
                            <Badge variant="neutral" className="text-[11px] font-mono">
                              Family {student.familyId || familyId}
                            </Badge>
                          </div>
                          <span className="text-xs text-slate-400">
                            Class {student.className} · Reg. {student.regNo} · Roll #{student.rollNo || '—'}
                          </span>
                          {isNoFee ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 mt-0.5 w-fit">
                              100% Concession · {student.exemptionStatus || 'No Fee (Voucher Blocked)'}
                            </span>
                          ) : (Number(bill.discountPercent || student.discountPercent || 0) > 0 && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 mt-0.5 w-fit">
                              Already given concession: {Number(bill.discountPercent || student.discountPercent)}%
                            </span>
                          ))}
                        </div>
                      </TableCell>

                      <TableCell className="text-right font-medium text-slate-800">
                        <div className="inline-flex items-center gap-1 justify-end">
                          <span>{formatMoney(chargesThisMonth)}</span>
                          {!isNoFee && (
                            <div className="relative group inline-block">
                              <button type="button" className="text-slate-400 hover:text-blue-600 focus:outline-hidden" title="View charges breakdown">
                                <Info size={13} />
                              </button>
                              <div className="hidden group-hover:block absolute right-0 bottom-full mb-1 w-52 p-2.5 bg-slate-900 text-white text-[11px] rounded-lg shadow-xl z-30 pointer-events-none text-left">
                                <div className="font-bold border-b border-slate-700 pb-1 mb-1 text-slate-200">Charges Breakdown</div>
                                <div className="flex justify-between"><span>Tuition:</span> <span>{formatMoney(bill.tuition || 0)}</span></div>
                                {(Number(bill.siblingDiscount || 0) > 0 || Number(bill.discountAmount || 0) > 0) && (
                                  <div className="flex justify-between text-emerald-400">
                                    <span>Concession ({bill.discountPercent || student.discountPercent || 0}%):</span>
                                    <span>-{formatMoney(bill.siblingDiscount || bill.discountAmount)}</span>
                                  </div>
                                )}
                                {Number(bill.paperFund || 0) > 0 && (
                                  <div className="flex justify-between"><span>Paper Fund:</span> <span>{formatMoney(bill.paperFund)}</span></div>
                                )}
                                {Number(bill.examFee || 0) > 0 && (
                                  <div className="flex justify-between"><span>Exam Fee:</span> <span>{formatMoney(bill.examFee)}</span></div>
                                )}
                                {Number(bill.other || 0) > 0 && (
                                  <div className="flex justify-between"><span>Other:</span> <span>{formatMoney(bill.other)}</span></div>
                                )}
                                <div className="flex justify-between font-bold border-t border-slate-700 pt-1 mt-1 text-amber-300">
                                  <span>Total Charges:</span> <span>{formatMoney(chargesThisMonth)}</span>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="text-right text-slate-600 font-medium">
                        {(() => {
                          const arrInfo = studentArrearsMap.get(student.id)
                          if (arrears <= 0) return <span>{formatMoney(0)}</span>
                          return (
                            <div className="flex flex-col items-end">
                              <span className="font-bold text-rose-700">{formatMoney(arrears)}</span>
                              {arrInfo?.summaryText && (
                                <button
                                  type="button"
                                  onClick={() => setFeeTab('arrears')}
                                  className="text-[10px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded mt-0.5 text-right max-w-[140px] truncate"
                                  title={`Click to open Arrears Tab · ${arrInfo.summaryText}`}
                                >
                                  {arrInfo.summaryText}
                                </button>
                              )}
                            </div>
                          )
                        })()}
                      </TableCell>
                      <TableCell className="text-right font-extrabold text-slate-900">{formatMoney(totalPayable)}</TableCell>
                      <TableCell className="text-right">
                        <span className={`font-bold ${
                          isNoFee
                            ? 'text-slate-400 font-medium'
                            : status === 'Paid'
                            ? 'text-emerald-700 font-extrabold'
                            : status === 'Partial'
                            ? 'text-amber-700 font-bold'
                            : 'text-rose-700 font-bold'
                        }`}>
                          {formatMoney(alreadyReceived)}
                        </span>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-1">
                          <NumberField
                            data-student-id={student.id}
                            aria-label={`Received for ${student.name}`}
                            disabled={isNoFee}
                            placeholder="0"
                            value={draft.receiveNow}
                            onChange={(e) => handleReceiveNowChange(student.id, e.target.value, remainingDues)}
                          />
                          {draft.error && (
                            <p className="text-[11px] text-red-600 font-semibold">{draft.error}</p>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className={`text-right font-black ${liveRemaining === 0 && !isNoFee ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {formatMoney(liveRemaining)}
                      </TableCell>

                      <TableCell className="text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          <FeeStatusChip
                            status={status}
                            remaining={liveRemaining}
                            date={paymentDate}
                            isJustSaved={justSavedIds.has(student.id)}
                          />
                          {acc.isOverpaid && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              Overpaid by {formatMoney(acc.excessAmount)}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            disabled={isNoFee || remainingDues === 0}
                            onClick={() => fillPaidInFull(student.id, remainingDues)}
                            className={`px-2 py-1 text-xs font-bold rounded-lg transition-colors ${
                              isNoFee || remainingDues === 0
                                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                            }`}
                            title={remainingDues > 0 ? `Pay remaining Rs. ${formatMoney(remainingDues)} in full` : 'No dues remaining'}
                          >
                            Paid in full
                          </button>
                          {onPreview && (
                            <button
                              type="button"
                              onClick={() => openIndividualVoucher(student, status)}
                              className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                              title={`Print voucher for ${student.name}`}
                              aria-label={`Voucher for ${student.name}`}
                            >
                              <Printer size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPaymentHistoryModal({
                              student,
                              month,
                              payments: state?.payments || [],
                              totalPayable,
                            })}
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                            title="Payment history & receipts"
                          >
                            <HistoryIcon size={16} />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </DataTable>
          </Card>

          {/* Sticky Bottom Bar */}
          {isDirty && (
            <div className="sticky bottom-0 bg-white/95 backdrop-blur-md border-t-2 border-blue-600 shadow-2xl p-4 flex items-center justify-between z-30 rounded-t-2xl">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse" />
                <strong className="text-sm text-slate-900">
                  {dirtyCount} unsaved payment change{dirtyCount === 1 ? '' : 's'}
                </strong>
              </div>

              <div className="flex items-center gap-3">
                {saveSuccess && (
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5">
                    <Check size={16} className="text-emerald-600" /> Saved
                    <button type="button" onClick={() => setSaveSuccess(false)} className="text-slate-400 hover:text-slate-600 ml-1">
                      <X size={12} />
                    </button>
                  </span>
                )}
                <Button
                  variant="secondary"
                  icon={RotateCcw}
                  onClick={discardChanges}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  icon={Save}
                  loading={saving}
                  disabled={hasErrors}
                  onClick={savePayments}
                >
                  Save payments
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Family Payment Modal */}
      {familyModal && (
        <FamilyPaymentModal
          familyId={familyModal.familyId}
          fatherName={familyModal.fatherName}
          familyStudents={familyModal.familyStudents}
          bills={bills}
          payments={state?.payments || []}
          month={month}
          settings={state?.settings}
          onClose={() => setFamilyModal(null)}
          onApply={async (amount, paymentDate, idempotencyKey) => {
            try {
              await dataAdapter.receiveFamilyPayment({
                familyId: familyModal.familyId,
                amount,
                date: paymentDate,
                month,
                user: username || 'Admin',
                idempotencyKey,
              })
              await refresh()
              const justSaved = new Set(familyModal.familyStudents.map((s) => s.id))
              setJustSavedIds(justSaved)
              setTimeout(() => setJustSavedIds(new Set()), 2000)
              if (flash) flash(`Family payment of Rs. ${formatMoney(amount)} successfully distributed and saved.`)
            } catch (err) {
              if (flash) flash(`Could not apply family payment: ${err.message}`, 'error')
            }
          }}
        />
      )}

      {/* Payment History Modal */}
      {paymentHistoryModal && (
        <PaymentHistoryModal
          student={paymentHistoryModal.student}
          month={paymentHistoryModal.month}
          payments={state?.payments || []}
          totalPayable={paymentHistoryModal.totalPayable}
          role={role}
          username={username || 'Admin'}
          onClose={() => setPaymentHistoryModal(null)}
          onRefresh={refresh}
          onPreview={onPreview}
        />
      )}

      {/* Recalculate Bills Modal */}
      {recalculateModal && (
        <RecalculateBillsModal
          month={month}
          changes={recalculateModal.changes}
          loading={recalculateModal.loading}
          onClose={() => setRecalculateModal(null)}
          onConfirm={confirmRecalculation}
        />
      )}

      {/* No Fee Block Modal */}
      {voucherBlockModal && (
        <div className="modal-overlay" onMouseDown={() => setVoucherBlockModal(null)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-center gap-3 text-amber-600">
              <AlertTriangle size={24} />
              <h3 className="text-lg font-bold text-slate-900">Voucher cannot be printed</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Voucher cannot be printed. {voucherBlockModal.student.name} has {voucherBlockModal.student.exemptionStatus || (Number(voucherBlockModal.student.discountPercent || voucherBlockModal.student.concession || 0) >= 100 ? '100% Concession' : 'Staff Child / Orphan')} and has no fee to pay.
            </p>
            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={() => setVoucherBlockModal(null)}>OK</Button>
            </div>
          </div>
        </div>
      )}

      {/* Already Paid Receipt Modal */}
      {paidReceiptModal && (
        <div className="modal-overlay" onMouseDown={() => setPaidReceiptModal(null)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-center gap-3 text-emerald-700">
              <CheckCircle2 size={24} />
              <h3 className="text-lg font-bold text-slate-900">Already paid</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              {paidReceiptModal.student.name} has already paid for {paidReceiptModal.month}. Print the receipt instead?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPaidReceiptModal(null)}>Close</Button>
              <Button
                variant="primary"
                icon={Printer}
                onClick={() => {
                  const target = paidReceiptModal
                  setPaidReceiptModal(null)
                  onPreview?.({
                    type: 'vouchers',
                    students: [target.student],
                    month: target.month,
                    isReceipt: true,
                    title: `Fee Receipt · ${target.month}`,
                    summary: `${target.student.name} · ${target.month}`,
                  })
                }}
              >
                Print receipt
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function GridToolbar({ month, setMonth, classes, classFilter, setClassFilter, count, bills = [], payments = [] }) {
  return (
    <div className="grid-toolbar items-end">
      <div className="filter-group">
        <MonthPicker
          label="Billing Month"
          value={month}
          onChange={(nextMonth) => setMonth(nextMonth)}
          bills={bills}
          payments={payments}
        />
      </div>
      <div className="filter-group">
        <label htmlFor="grid-toolbar-class-filter">Class</label>
        <select
          id="grid-toolbar-class-filter"
          aria-label="Class"
          value={classFilter}
          onChange={(event) => setClassFilter(event.target.value)}
        >
          {classes.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      <span className="result-count">{count}</span>
    </div>
  )
}

export function BillsPage({ students, month, setMonth, classFilter, classes, setClassFilter, bills, onMakeBills, onPreview, role, state }) {
  const [eligibilityFilter, setEligibilityFilter] = useState('All eligible')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [hasCustomizedSelection, setHasCustomizedSelection] = useState(false)
  const selectAllRef = useRef(null)

  const studentRows = useMemo(() => students.map((student) => {
    const bill = bills?.get ? (bills.get(String(student.id)) || bills.get(String(student.regNo))) : null
    const account = resolveStudentMonthAccount({
      student,
      bill,
      bills,
      payments: state?.payments || [],
      settings: state?.settings,
      month,
      advanceCredits: state?.advanceCredits || [],
    })
    const eligible = canPrintVoucher(student, month, {
      account,
      settings: state?.settings,
    })
    return { student, account, eligible }
  }), [students, bills, state?.payments, state?.settings, state?.advanceCredits, month])

  const eligibleRows = useMemo(() => studentRows.filter((r) => r.eligible), [studentRows])
  const paidRows = useMemo(() => studentRows.filter((r) => !r.eligible && !r.account.noFee && r.account.status === 'Paid'), [studentRows])
  const noFeeRows = useMemo(() => studentRows.filter((r) => r.account.noFee || r.account.status === 'No Fee'), [studentRows])

  useEffect(() => {
    const validEligibleIds = eligibleRows.map((r) => String(r.student.id))
    const validSet = new Set(validEligibleIds)
    if (!hasCustomizedSelection) {
      setSelectedIds(validEligibleIds)
    } else {
      setSelectedIds((prev) => prev.filter((id) => validSet.has(String(id))))
    }
  }, [eligibleRows, hasCustomizedSelection])

  const normalizedQuery = searchTerm.trim().toLowerCase()
  const matchesQuery = (student) => {
    if (!normalizedQuery) return true
    return `${student.name} ${student.regNo} ${student.className} ${student.fatherName || ''}`.toLowerCase().includes(normalizedQuery)
  }

  const visibleEligibleRows = useMemo(() => eligibleRows.filter(({ student, account }) => {
    if (!matchesQuery(student)) return false
    if (eligibilityFilter === 'Unpaid') return account.status === 'Unpaid'
    if (eligibilityFilter === 'Partial') return account.status === 'Partial'
    return true
  }), [eligibleRows, eligibilityFilter, normalizedQuery])

  const selectedSet = useMemo(() => new Set(selectedIds.map(String)), [selectedIds])
  const filteredEligibleIds = useMemo(() => visibleEligibleRows.map((r) => String(r.student.id)), [visibleEligibleRows])
  const selectedInFilteredCount = filteredEligibleIds.filter((id) => selectedSet.has(id)).length
  const allFilteredSelected = filteredEligibleIds.length > 0 && selectedInFilteredCount === filteredEligibleIds.length
  const someFilteredSelected = selectedInFilteredCount > 0 && !allFilteredSelected

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected
    }
  }, [someFilteredSelected])

  const toggleStudent = (id) => {
    const sid = String(id)
    setHasCustomizedSelection(true)
    setSelectedIds((curr) => curr.includes(sid) ? curr.filter((item) => item !== sid) : [...curr, sid])
  }

  const handleSelectAllFiltered = () => {
    setHasCustomizedSelection(true)
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredEligibleIds)
      setSelectedIds((curr) => curr.filter((id) => !filteredSet.has(String(id))))
    } else {
      setSelectedIds((curr) => Array.from(new Set([...curr.map(String), ...filteredEligibleIds])))
    }
  }

  const selectAllEligible = () => {
    setHasCustomizedSelection(true)
    setSelectedIds(eligibleRows.map((r) => String(r.student.id)))
  }

  const clearSelection = () => {
    setHasCustomizedSelection(true)
    setSelectedIds([])
  }

  const selectedEligibleRows = eligibleRows.filter((r) => selectedSet.has(String(r.student.id)))
  const selectedEligibleStudents = selectedEligibleRows.map((r) => r.student)
  const everyonePaid = students.length > 0 && eligibleRows.length === 0 && paidRows.length > 0
  const selectedRemainingTotal = selectedEligibleRows.reduce((sum, r) => sum + r.account.remaining, 0)

  const previewData = {
    type: 'vouchers',
    students: selectedEligibleStudents,
    month,
    title: 'Fee slip preview',
    summary: `${selectedEligibleStudents.length} vouchers · ${paidRows.length} already paid · ${noFeeRows.length} No Fee`,
  }

  const targetDate = parseMonthYear(month)
  const today = new Date()
  const nextMonthDate = new Date(today.getFullYear(), today.getMonth() + 1, 1)
  const isBeyondNextMonth = targetDate.getFullYear() > nextMonthDate.getFullYear() ||
    (targetDate.getFullYear() === nextMonthDate.getFullYear() && targetDate.getMonth() > nextMonthDate.getMonth())
  const nextMonthString = monthForDate(nextMonthDate)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bills & Print"
        subtitle="Generate monthly student bills, inspect charges, and print official fee vouchers."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Bills & Print' }]}
      />
      <div className="stacked-panels">
        <section className="panel grid-panel">
          <GridToolbar
            month={month}
            setMonth={setMonth}
            classes={classes}
            classFilter={classFilter}
            setClassFilter={setClassFilter}
            count={`${students.length} students`}
            bills={state?.bills || bills}
            payments={state?.payments || []}
          />
          <div className="billing-callout">
            <div className="billing-symbol"><CircleDollarSign size={20} /></div>
            <div>
              <strong>Ready to prepare bills for {month}?</strong>
              <p>Use the class fee rates and carry forward any remaining balance from last month.</p>
              {isBeyondNextMonth && role !== 'Owner' && (
                <p className="text-xs text-amber-700 font-semibold mt-1">
                  Bills can only be generated up to next month ({nextMonthString}). To generate further in advance, ask School Owner to authorize.
                </p>
              )}
            </div>
            {isBeyondNextMonth && role !== 'Owner' ? (
              <button className="primary-button opacity-50 cursor-not-allowed" disabled title={`Restricted to next month (${nextMonthString})`}>
                <CircleDollarSign size={17} />Make bills
              </button>
            ) : (
              <button className="primary-button" onClick={() => onMakeBills ? onMakeBills(month) : null}>
                <CircleDollarSign size={17} />Make bills
              </button>
            )}
          </div>
        </section>

        <section className="panel grid-panel print-station">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">PRINT STATION</span>
              <h3>Fee vouchers</h3>
              <p>Preview your student slips before you send them to the printer. Paid &amp; No Fee students are excluded automatically.</p>
            </div>
            <button
              className="print-button"
              disabled={selectedEligibleStudents.length === 0 || everyonePaid}
              onClick={() => onPreview(previewData)}
              title={selectedEligibleStudents.length === 0 ? 'Select at least one eligible student to print' : 'Preview & print fee slips'}
            >
              <Printer size={18} />Preview &amp; print
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 break-words">
            <span data-testid="bills-counter-line">
              {eligibleRows.length} vouchers ready, {paidRows.length} already paid, {noFeeRows.length} No Fee
            </span>
            <span className="text-blue-800 font-bold" data-testid="bills-selected-counter">
              {selectedEligibleStudents.length} selected · Total to collect: {formatMoney(selectedRemainingTotal)}
            </span>
          </div>

          {everyonePaid && (
            <div className="p-4 my-3 bg-emerald-50 border border-emerald-300 rounded-xl text-sm text-emerald-900 font-bold flex items-center gap-2">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              <span>Everybody has paid for this month. No vouchers needed.</span>
            </div>
          )}

          {/* Filter Chips & Search */}
          <div className="flex flex-wrap items-center justify-between gap-3 my-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {['All eligible', 'Unpaid', 'Partial'].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setEligibilityFilter(chip)}
                  className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-bold transition-all ${
                    eligibilityFilter === chip
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
            <div className="w-full sm:w-64">
              <Input
                aria-label="Search vouchers"
                placeholder="Search student name or Reg. No."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          {/* Selection Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl mb-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
              <input
                ref={selectAllRef}
                type="checkbox"
                aria-label="Select all"
                checked={allFilteredSelected}
                disabled={filteredEligibleIds.length === 0}
                onChange={handleSelectAllFiltered}
              />
              <span>Select all ({filteredEligibleIds.length} shown)</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="secondary-button text-xs py-1 px-2.5"
                disabled={eligibleRows.length === 0}
                onClick={selectAllEligible}
              >
                Select all {eligibleRows.length} eligible students
              </button>
              <button
                type="button"
                className="secondary-button text-xs py-1 px-2.5"
                disabled={selectedIds.length === 0}
                onClick={clearSelection}
              >
                Clear selection
              </button>
            </div>
          </div>

          {/* Selectable Eligible Rows */}
          <div className="voucher-list">
            {visibleEligibleRows.length > 0 ? (
              visibleEligibleRows.map(({ student, account }) => (
                <label key={student.id} data-voucher-student-id={student.id} className="voucher-row">
                  <input
                    type="checkbox"
                    checked={selectedSet.has(String(student.id))}
                    onChange={() => toggleStudent(student.id)}
                  />
                  <span>
                    {student.name}
                    <small>
                      {student.className} · {student.regNo}
                      {account.alreadyReceived > 0 ? ` · Received ${formatMoney(account.alreadyReceived)} · ` : ' · '}
                      Remaining {formatMoney(account.remaining)}
                    </small>
                  </span>
                  <strong>{formatMoney(account.remaining)}</strong>
                  <FeeStatusChip status={account.status} remaining={account.remaining} date={account.paymentDate} />
                </label>
              ))
            ) : (
              !everyonePaid && (
                <p className="text-xs text-slate-500 p-3">No eligible students match the current filter.</p>
              )
            )}
          </div>

          {/* Collapsible Ineligible Notices (Paid & No Fee) */}
          {paidRows.length > 0 && (
            <details className="mt-4 p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs text-emerald-900">
              <summary className="cursor-pointer font-bold select-none flex flex-wrap items-center justify-between gap-2">
                <span>Not printed: {paidRows.length} already paid</span>
              </summary>
              <div className="mt-2 space-y-1.5">
                {paidRows.filter(({ student }) => matchesQuery(student)).map(({ student, account }) => (
                  <label
                    key={student.id}
                    data-voucher-student-id={student.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 bg-white/80 rounded-lg border border-emerald-100 break-words opacity-85"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <input type="checkbox" disabled checked={false} readOnly />
                      <span className="font-bold text-slate-800 break-words">{student.name}</span>
                      <span className="text-slate-500">({student.className})</span>
                      <span className="text-emerald-700 break-words">· Already paid ({formatMoney(account.alreadyReceived)} received)</span>
                    </div>
                    <FeeStatusChip status={account.status} remaining={account.remaining} date={account.paymentDate} />
                  </label>
                ))}
              </div>
            </details>
          )}

          {noFeeRows.length > 0 && (
            <details className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
              <summary className="cursor-pointer font-bold select-none flex flex-wrap items-center justify-between gap-2">
                <span>Not printed: {noFeeRows.length} No Fee students</span>
              </summary>
              <div className="mt-2 space-y-1.5">
                {noFeeRows.filter(({ student }) => matchesQuery(student)).map(({ student, account }) => (
                  <label
                    key={student.id}
                    data-voucher-student-id={student.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 bg-white/80 rounded-lg border border-amber-100 break-words opacity-85"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <input type="checkbox" disabled checked={false} readOnly />
                      <span className="font-bold text-slate-800 break-words">{student.name}</span>
                      <span className="text-slate-500">({student.className})</span>
                      <span className="text-amber-800 break-words">
                        · {student.exemptionStatus || (Number(student.discountPercent || student.concession || 0) >= 100 ? '100% Concession' : 'No Fee')} (exempt — voucher blocked)
                      </span>
                    </div>
                    <FeeStatusChip status={account.status} remaining={account.remaining} />
                  </label>
                ))}
              </div>
            </details>
          )}
        </section>
      </div>
    </div>
  )
}

const stateMoney = (students, bills) => formatMoney(students.reduce((sum, student) => sum + (bills.get(String(student.id))?.totalPayable || 0), 0))

export function ResultsPage({ students, state, onSaveMarks, onPreview, classFilter, classes, setClassFilter, flash, onDirtyChange, onProfile, refresh, username, role = '', onDeleteAllMarks = null }) {
  const { registerDirty, unregisterDirty, confirmNavigation } = useUnsavedChanges()
  const settings = { ...DEFAULT_SETTINGS, ...state.settings }
  const availableClasses = ['All Classes', ...mergeClassOrder(settings.classOrder, classes.filter((name) => name !== 'All Classes'))]
  const [selectedClass, setSelectedClass] = useState(availableClasses[1] || 'Nursery')
  const className = classFilter !== 'All Classes' ? classFilter : selectedClass
  const classStudents = className === 'All Classes'
    ? students.slice().sort((a, b) => naturalCompare(a.regNo, b.regNo))
    : students.filter((student) => student.className === className)
        .sort((a, b) => naturalCompare(a.regNo, b.regNo))
  const terms = settings.termNames?.length ? settings.termNames : DEFAULT_SETTINGS.termNames
  const [term, setTerm] = useState(terms.at(-1) || 'Final')
  const classYear = String(
    (className !== 'All Classes' && settings.classAcademicYears?.[className]) ||
    settings.sessionLabel ||
    settings.session ||
    '2026-27'
  )
  const classMarksSessions = state.marks
    .filter((mark) => (className === 'All Classes' || mark.className === className) && mark.session)
    .map((mark) => String(mark.session))
  const sessions = Array.from(new Set([classYear, ...classMarksSessions]))
    .filter(Boolean)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  const sessionOptions = sessions.map((yr) => ({
    value: yr,
    label: yr === classYear ? `${yr} (Current)` : yr,
  }))
  const [selectedSession, setSelectedSession] = useState(classYear)
  useEffect(() => {
    setSelectedSession(classYear)
  }, [className, classYear])
  const [resultsTab, setResultsTab] = useState('marks') // 'marks' | 'performance'
  const [selectedStudentId, setSelectedStudentId] = useState('')
  const [studentSearch, setStudentSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [missingMarksModal, setMissingMarksModal] = useState(null)

  const [oralOverrides, setOralOverrides] = useState({})
  useEffect(() => {
    setOralOverrides({})
  }, [state.settings?.oralMarksEnabledByClass])

  const effectiveOralMap = useMemo(() => ({
    ...(settings.oralMarksEnabledByClass || {}),
    ...oralOverrides,
  }), [settings.oralMarksEnabledByClass, oralOverrides])

  const classListForAll = useMemo(() => availableClasses.filter((c) => c !== 'All Classes'), [availableClasses])
  const oralMarksEnabled = className !== 'All Classes'
    ? Boolean(effectiveOralMap[className])
    : classListForAll.some((c) => Boolean(effectiveOralMap[c]))

  const rawSubjects = settings.subjectsByClass?.[className] || DEFAULT_SETTINGS.subjectsByClass?.[className] || []
  const subjects = rawSubjects.map((sub) => ({
    ...sub,
    maxOral: oralMarksEnabled ? (Number(sub.maxOral) > 0 ? Number(sub.maxOral) : 50) : 0,
  }))
  const classMarks = state.marks.filter((mark) =>
    (className === 'All Classes' || mark.className === className) && mark.term === term && String(mark.session || selectedSession) === selectedSession,
  )
  const activeStudent = classStudents.find((student) => String(student.id) === String(selectedStudentId)) || classStudents[0]
  const baseSelectionKey = `${className}|${term}|${selectedSession}|${activeStudent?.id || ''}`
  const readRows = () => subjects.map((subject) => {
    const existing = classMarks.find((mark) =>
      String(mark.studentId) === String(activeStudent?.id) && mark.subject === subject.subject,
    )
    const effectiveMaxOral = oralMarksEnabled ? (Number(subject.maxOral) > 0 ? Number(subject.maxOral) : 50) : 0
    return {
      subject: subject.subject,
      written: existing?.written === undefined ? '' : String(existing.written),
      oral: oralMarksEnabled ? (existing?.oral === undefined ? '' : String(existing.oral)) : '0',
      absent: Boolean(existing?.absent || existing?.wholeTermAbsent),
      wholeTermAbsent: Boolean(existing?.wholeTermAbsent),
      maxWritten: Number(subject.maxWritten),
      maxOral: effectiveMaxOral,
      passMarks: subject.passMarks !== undefined ? Number(subject.passMarks) : undefined,
    }
  })
  const [draftMarks, setDraftMarks] = useState([])
  const [originalMarks, setOriginalMarks] = useState([])
  const [wholeTermAbsent, setWholeTermAbsent] = useState(false)
  const [errors, setErrors] = useState({})
  const prevBaseSelectionRef = useRef('')
  const prevStateMarksRef = useRef(state.marks)
  const dirty = JSON.stringify(draftMarks) !== JSON.stringify(originalMarks)
  useEffect(() => {
    const rows = readRows()
    const baseChanged = prevBaseSelectionRef.current !== baseSelectionKey || prevStateMarksRef.current !== state.marks
    prevBaseSelectionRef.current = baseSelectionKey
    prevStateMarksRef.current = state.marks

    if (baseChanged) {
      setDraftMarks(rows)
      setOriginalMarks(rows)
      setWholeTermAbsent(Boolean(rows.length && rows.every((mark) => mark.wholeTermAbsent)))
      setErrors({})
      onDirtyChange(false)
    } else {
      // Only oralMarksEnabled toggled: update maxOral & oral columns while keeping any unsaved written edits
      setDraftMarks((current) => rows.map((row, idx) => {
        const prev = current[idx]
        if (!prev || prev.subject !== row.subject) return row
        return {
          ...prev,
          maxOral: row.maxOral,
          oral: oralMarksEnabled ? (prev.oral === '0' && row.oral !== '' ? row.oral : prev.oral) : '0',
        }
      }))
      setOriginalMarks(rows)
    }
  }, [baseSelectionKey, oralMarksEnabled, state.marks])

  const handleToggleOralMarks = async () => {
    const nextEnabled = !oralMarksEnabled
    const nextMap = { ...effectiveOralMap }
    if (className === 'All Classes') {
      classListForAll.forEach((cls) => {
        nextMap[cls] = nextEnabled
      })
    } else {
      nextMap[className] = nextEnabled
    }
    setOralOverrides(nextMap)
    try {
      await dataAdapter.save('settings', { oralMarksEnabledByClass: nextMap }, username || getActiveSession()?.username || 'Owner')
      flash(nextEnabled
        ? `Oral marks enabled for ${className === 'All Classes' ? 'all classes' : className}.`
        : `Oral marks disabled for ${className === 'All Classes' ? 'all classes' : className} (Written only).`)
      if (refresh) await refresh()
    } catch (err) {
      flash(`Could not save setting: ${err.message}`, 'error')
    }
  }
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => {
    if (!dirty) return undefined
    const preventUnload = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', preventUnload)
    return () => window.removeEventListener('beforeunload', preventUnload)
  }, [dirty])
  const changeSelection = (change) => {
    if (dirty) {
      return confirmNavigation(change, `Marks for ${activeStudent?.name || 'student'}`)
    }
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

  const handleScoreKeyDown = (e, index, field) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (field === 'written') {
        const oralInput = document.getElementById(`score-${index}-oral`)
        if (oralInput) {
          oralInput.focus()
          return
        }
      }
      if (index < draftMarks.length - 1) {
        const nextWritten = document.getElementById(`score-${index + 1}-written`)
        if (nextWritten) nextWritten.focus()
      } else {
        const saveBtn = document.getElementById('save-marks-btn')
        if (saveBtn) saveBtn.focus()
      }
    }
  }

  const classResults = calculateClassResults(classStudents.map((student) => {
    const studentOralEnabled = Boolean(effectiveOralMap[student.className])
    const rawStudentSubjects = settings.subjectsByClass?.[student.className] || DEFAULT_SETTINGS.subjectsByClass?.[student.className] || rawSubjects
    const studentSubjects = rawStudentSubjects.map((sub) => ({
      ...sub,
      maxOral: studentOralEnabled ? (Number(sub.maxOral) > 0 ? Number(sub.maxOral) : 50) : 0,
    }))
    return {
      id: student.id,
      student,
      marks: studentSubjects.map((subject) => {
        const isSelected = String(student.id) === String(activeStudent?.id)
        const mark = isSelected
          ? draftMarks.find((entry) => entry.subject === subject.subject)
          : (className === 'All Classes'
              ? state.marks.find((entry) => String(entry.studentId) === String(student.id) && entry.subject === subject.subject && entry.term === term && String(entry.session || selectedSession) === selectedSession)
              : classMarks.find((entry) => String(entry.studentId) === String(student.id) && entry.subject === subject.subject))
        return {
          subject: subject.subject,
          written: Number(mark?.written || 0),
          oral: studentOralEnabled ? Number(mark?.oral || 0) : 0,
          maxWritten: Number(subject.maxWritten),
          maxOral: studentOralEnabled ? Number(subject.maxOral) : 0,
          passMarks: subject.passMarks !== undefined ? Number(subject.passMarks) : undefined,
          absent: Boolean(mark?.absent || mark?.wholeTermAbsent),
        }
      }),
    }
  }), settings.grades || DEFAULT_SETTINGS.grades, settings.absentRule, {
    overallPassPercentage: settings.passPercentage,
    failedStudentsGetPosition: settings.failedStudentsGetPosition,
    defaultSubjectPassPercent: settings.subjectPassPercentage ?? 33,
  })

  const classStats = calculateClassStats(classResults)
  const selectedResult = classResults.find((result) => String(result.id) === String(activeStudent?.id))
  const fieldErrors = Object.values(errors).some(Boolean)

  const handlePrintResultCards = (targetStudents = classStudents, targetResults = classResults) => {
    let anyEntered = false
    let partialStudent = null
    let partialCount = 0

    for (const student of targetStudents) {
      const res = targetResults.find((r) => String(r.id) === String(student.id))
      const studentSubjects = settings.subjectsByClass?.[student.className] || DEFAULT_SETTINGS.subjectsByClass?.[student.className] || subjects
      const enteredSubjects = (res?.marks || []).filter((m) => m.isAbsent || m.written > 0 || m.oral > 0 || (m.written !== '' && m.written !== undefined && !isNaN(Number(m.written))))
      if (enteredSubjects.length > 0) anyEntered = true
      if (enteredSubjects.length > 0 && enteredSubjects.length < studentSubjects.length && !partialStudent) {
        partialStudent = student
        partialCount = enteredSubjects.length
      }
    }

    if (!anyEntered) {
      setMissingMarksModal({
        type: 'none',
        title: 'No Marks Entered',
        message: 'Please enter marks of any term before printing result cards.',
      })
      return
    }

    if (partialStudent) {
      const studentSubjects = settings.subjectsByClass?.[partialStudent.className] || DEFAULT_SETTINGS.subjectsByClass?.[partialStudent.className] || subjects
      setMissingMarksModal({
        type: 'partial',
        studentName: partialStudent.name,
        enteredCount: partialCount,
        totalCount: studentSubjects.length,
        targetStudents,
        targetResults,
      })
      return
    }

    onPreview({
      type: 'results',
      students: targetStudents,
      results: targetResults,
      term,
      session: selectedSession,
      title: `${term} examination result cards`,
      summary: `${targetStudents.length} result cards`,
    })
  }

  const confirmPrintPartial = (treatment) => {
    if (!missingMarksModal) return
    const { targetStudents, targetResults } = missingMarksModal
    const adjustedResults = targetResults.map((r) => ({
      ...r,
      marks: (r.marks || []).map((m) => {
        const hasData = m.isAbsent || m.written > 0 || m.oral > 0
        if (hasData) return m
        if (treatment === 'absent') {
          return { ...m, absent: true, isAbsent: true, written: 0, oral: 0 }
        }
        return { ...m, notEntered: true, written: '—', oral: '—' }
      }),
    }))
    setMissingMarksModal(null)
    onPreview({
      type: 'results',
      students: targetStudents,
      results: adjustedResults,
      term,
      session: selectedSession,
      title: `${term} examination result cards`,
      summary: `${targetStudents.length} result cards`,
    })
  }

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

  const saveCurrentRef = useRef(saveCurrent)
  saveCurrentRef.current = saveCurrent
  const originalMarksRef = useRef(originalMarks)
  originalMarksRef.current = originalMarks

  useEffect(() => {
    if (dirty) {
      registerDirty('results-page', {
        label: `Marks for ${activeStudent?.name || 'student'}`,
        page: 'Results',
        isDirty: () => dirty,
        count: () => 1,
        save: async () => {
          const res = await saveCurrentRef.current()
          return res !== false
        },
        discard: () => {
          setDraftMarks(originalMarksRef.current)
          setErrors({})
        },
        focus: () => {
          const firstInput = document.querySelector('input[id^="score-"]')
          firstInput?.focus()
        },
      })
    } else {
      unregisterDirty('results-page')
    }
    return () => unregisterDirty('results-page')
  }, [dirty, activeStudent?.id, activeStudent?.name, registerDirty, unregisterDirty])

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

      {/* Sub-tab switcher */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          className={`flex items-center gap-2 px-4 py-2.5 font-bold text-sm border-b-2 transition-colors ${resultsTab === 'marks' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          onClick={() => setResultsTab('marks')}
        >
          <BookOpen size={16} /> Marks Entry
        </button>
        <button
          type="button"
          className={`flex items-center gap-2 px-4 py-2.5 font-bold text-sm border-b-2 transition-colors ${resultsTab === 'performance' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          onClick={() => setResultsTab('performance')}
        >
          <BarChart3 size={16} /> Class Performance
        </button>
      </div>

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
            {sessions.length <= 1 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs md:text-sm font-bold text-slate-700">Academic Year</span>
                <span
                  data-testid="academic-year-chip"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-sm font-semibold select-none cursor-default"
                >
                  <Calendar size={15} className="text-slate-500" />
                  {classYear} <span className="text-xs text-blue-700 font-bold bg-blue-100 px-1.5 py-0.5 rounded-md">(Current)</span>
                </span>
              </div>
            ) : (
              <div className="w-48">
                <Select
                  label="Academic Year"
                  value={selectedSession}
                  onChange={(e) => changeSession(e.target.value)}
                  options={sessionOptions}
                />
              </div>
            )}
            <div className="pt-2 sm:pt-6 flex flex-wrap items-center gap-2.5">
              <Badge variant="blue" className="px-3 py-1.5 text-xs font-bold whitespace-nowrap">
                {classStudents.length} students enrolled
              </Badge>
              <Button
                type="button"
                variant={oralMarksEnabled ? 'primary' : 'secondary'}
                size="sm"
                icon={Mic}
                onClick={handleToggleOralMarks}
                aria-pressed={oralMarksEnabled}
                className={`whitespace-nowrap ${oralMarksEnabled ? 'ring-2 ring-blue-500/30 shadow-sm' : 'border-slate-300'}`}
                title="Click to enable or disable oral marks for this class"
              >
                {oralMarksEnabled ? 'Oral Included: ON' : 'Enable Oral Exam (OFF)'}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 lg:pt-0">
            <Button
              variant="secondary"
              size="sm"
              icon={FileSpreadsheet}
              onClick={() => downloadClassResultExcel({
                state: {
                  ...state,
                  settings: { ...settings, oralMarksEnabledByClass: effectiveOralMap },
                },
                className,
                term,
                session: selectedSession,
                oralMarksEnabled: className !== 'All Classes' ? oralMarksEnabled : undefined,
              })}
            >
              Export Result Excel (.xlsx)
            </Button>
            <Button
              variant="secondary"
              size="sm"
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
              size="sm"
              icon={Printer}
              onClick={() => handlePrintResultCards(classStudents, classResults)}
            >
              Print Result Cards
            </Button>
            {role === 'Owner' && (state?.marks?.length || 0) > 0 && onDeleteAllMarks && (
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                onClick={onDeleteAllMarks}
              >
                Delete All Marks ({state.marks.length})
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Marks Entry Tab */}
      {resultsTab === 'marks' && (
        <div className="space-y-6">
          {/* Student Picker Card with Top Navigation */}
          <Card className="p-4 md:p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
                <div className="w-full sm:w-64">
                  <Input
                    aria-label="Search student by name or Reg. No."
                    placeholder="Search name or Reg. No."
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                  />
                </div>
                <div className="w-full sm:w-72">
                  <Select
                    aria-label="Select student for marks entry"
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

              <div className="flex items-center gap-2 self-end sm:self-auto flex-nowrap">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={ChevronLeft}
                  className="whitespace-nowrap shrink-0"
                  disabled={studentIndex <= 0}
                  onClick={() => selectStudent(classStudents[studentIndex - 1]?.id)}
                >
                  Previous
                </Button>
                <span className="text-xs font-extrabold text-slate-600 px-2 py-1 bg-slate-100 rounded-lg min-w-[70px] text-center whitespace-nowrap">
                  {classStudents.length ? `Student ${studentIndex + 1} of ${classStudents.length}` : '0 of 0'}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={ChevronRight}
                  className="whitespace-nowrap shrink-0"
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
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Printer}
                      onClick={() => handlePrintResultCards([activeStudent], [selectedResult])}
                    >
                      Print Card
                    </Button>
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
                {(() => {
                  const showOralColumn = draftMarks.some((m) => Number(m.maxOral || 0) > 0)
                  return (
                <DataTable>
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>Subject</TableHeaderCell>
                      <TableHeaderCell className="w-48">Written Marks</TableHeaderCell>
                      {showOralColumn && <TableHeaderCell className="w-48">Oral Marks</TableHeaderCell>}
                      <TableHeaderCell className="w-36 text-center">Subject Total</TableHeaderCell>
                      <TableHeaderCell className="w-24 text-center">Absent</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {draftMarks.map((mark, index) => {
                      const total = mark.absent ? 0 : Number(mark.written || 0) + Number(mark.oral || 0)
                      const maximum = mark.maxWritten + mark.maxOral
                      const isRowDirty = mark.written !== (originalMarks[index]?.written ?? '') || mark.oral !== (originalMarks[index]?.oral ?? '') || mark.absent !== Boolean(originalMarks[index]?.absent)
                      return (
                        <TableRow key={mark.subject} isZebra={index % 2 === 1} className={isRowDirty ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : ''}>
                          <TableCell className="font-bold text-slate-800">{mark.subject}</TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <NumberField
                                  id={`score-${index}-written`}
                                  allowDecimal
                                  aria-label={`${mark.subject} Written marks`}
                                  value={mark.written}
                                  disabled={mark.absent}
                                  onChange={(e) => updateScore(index, 'written', e.target.value)}
                                  onKeyDown={(e) => handleScoreKeyDown(e, index, 'written')}
                                />
                                <span className="text-xs font-bold text-slate-400 whitespace-nowrap">/ {mark.maxWritten}</span>
                              </div>
                              {errors[`${mark.subject}:written`] && (
                                <p className="text-xs text-red-600 font-semibold">{errors[`${mark.subject}:written`]}</p>
                              )}
                            </div>
                          </TableCell>
                          {showOralColumn && (
                            <TableCell>
                              {Number(mark.maxOral || 0) > 0 ? (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                    <NumberField
                                      id={`score-${index}-oral`}
                                      allowDecimal
                                      aria-label={`${mark.subject} Oral marks`}
                                      value={mark.oral}
                                      disabled={mark.absent}
                                      onChange={(e) => updateScore(index, 'oral', e.target.value)}
                                      onKeyDown={(e) => handleScoreKeyDown(e, index, 'oral')}
                                    />
                                    <span className="text-xs font-bold text-slate-400 whitespace-nowrap">/ {mark.maxOral}</span>
                                  </div>
                                  {errors[`${mark.subject}:oral`] && (
                                    <p className="text-xs text-red-600 font-semibold">{errors[`${mark.subject}:oral`]}</p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-slate-400 italic">No oral exam</span>
                              )}
                            </TableCell>
                          )}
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
                  )
                })()}

                {/* Live Performance KPI Summary Tiles */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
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
                      {selectedResult?.position && selectedResult.position !== '-' ? `#${selectedResult.position}` : '—'}
                    </span>
                  </div>
                  <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Class Average</span>
                    <span className="text-lg font-black text-slate-700">
                      {selectedResult ? `${selectedResult.classAverage.toFixed(2)}%` : '0.00%'}
                    </span>
                  </div>
                  <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Result Status</span>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      {selectedResult?.isPassed ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                          PASS
                        </span>
                      ) : selectedResult?.isAllAbsent ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-slate-200 text-slate-700">
                          ABSENT
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-black bg-rose-100 text-rose-800 border border-rose-300">
                          FAIL
                        </span>
                      )}
                    </div>
                    {!selectedResult?.isPassed && selectedResult?.failReason && (
                      <span className="text-[11px] text-rose-600 font-semibold block mt-1 truncate" title={selectedResult.failReason}>
                        {selectedResult.failReason}
                      </span>
                    )}
                  </div>
                </div>
              </CardContent>

              {/* Bottom Navigation & Save Footer (repeated at bottom) */}
              <CardFooter className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-2 flex-nowrap">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={ChevronLeft}
                    className="whitespace-nowrap shrink-0"
                    disabled={studentIndex <= 0}
                    onClick={() => selectStudent(classStudents[studentIndex - 1]?.id)}
                  >
                    Previous
                  </Button>
                  <span className="text-xs font-extrabold text-slate-600 px-2 py-1 bg-slate-100 rounded-lg min-w-[70px] text-center whitespace-nowrap">
                    {classStudents.length ? `Student ${studentIndex + 1} of ${classStudents.length}` : '0 of 0'}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={ChevronRight}
                    className="whitespace-nowrap shrink-0"
                    disabled={studentIndex < 0 || studentIndex >= classStudents.length - 1}
                    onClick={() => selectStudent(classStudents[studentIndex + 1]?.id)}
                  >
                    Next
                  </Button>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <Button
                    id="save-marks-btn"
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

          <ResultCardsPrintSection
            className={className}
            classStudents={classStudents}
            classResults={classResults}
            onPrintSelected={(chosenStudents, chosenResults) => handlePrintResultCards(chosenStudents, chosenResults)}
          />
        </div>
      )}

      {/* Class Performance Tab */}
      {resultsTab === 'performance' && (
        <div className="space-y-6">
          {/* Performance Summary KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Enrolled</span>
              <span className="text-2xl font-black text-slate-900">{classStudents.length}</span>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Appeared</span>
              <span className="text-2xl font-black text-blue-700">{classStats.appearedCount}</span>
              <span className="text-xs text-slate-400 block mt-0.5">Absent: {classStats.absentCount}</span>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Passed</span>
              <span className="text-2xl font-black text-emerald-700">{classStats.passedCount}</span>
              <span className="text-xs text-emerald-600 font-bold block mt-0.5">{classStats.passPercentage.toFixed(1)}%</span>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Failed</span>
              <span className="text-2xl font-black text-rose-700">{classStats.failedCount}</span>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Class Avg</span>
              <span className="text-2xl font-black text-slate-800">{classStats.classAverage.toFixed(2)}%</span>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Highest</span>
              <span className="text-2xl font-black text-emerald-700">{classStats.highestScore.toFixed(1)}%</span>
            </div>
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">Lowest</span>
              <span className="text-2xl font-black text-slate-700">{classStats.lowestScore.toFixed(1)}%</span>
            </div>
          </div>

          {/* Top 3 Students Showcase */}
          <div className="p-5 bg-white border border-slate-200 rounded-2xl shadow-sm space-y-4">
            <h4 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Award className="text-amber-500" size={20} /> Top 3 Students · {className} ({term})
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {classStats.top3 && classStats.top3.length > 0 ? (
                classStats.top3.map((studentResult, idx) => {
                  const medals = ['🥇 1st Position', '🥈 2nd Position', '🥉 3rd Position']
                  const borders = ['border-amber-300 bg-amber-50/50', 'border-slate-300 bg-slate-50/50', 'border-orange-300 bg-orange-50/50']
                  return (
                    <div key={studentResult.id} className={`p-4 border rounded-xl space-y-2 ${borders[idx] || 'border-slate-200'}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-wider text-slate-700">{medals[idx]}</span>
                        <Badge variant="blue">Reg. {studentResult.student.regNo}</Badge>
                      </div>
                      <h5 className="text-lg font-black text-slate-900">{studentResult.student.name}</h5>
                      <div className="flex items-center justify-between text-xs font-bold text-slate-600 pt-1 border-t border-slate-200/60">
                        <span>Score: {studentResult.total} / {studentResult.maximum}</span>
                        <span className="text-blue-700 font-black text-sm">{studentResult.percentage.toFixed(2)}%</span>
                      </div>
                    </div>
                  )
                })
              ) : (
                <div className="col-span-3 text-center p-6 text-slate-500 text-sm">
                  No passing students recorded yet for this class and term.
                </div>
              )}
            </div>
          </div>

          {/* Percentage Distribution Bar Chart */}
          <div className="p-5 bg-white border border-slate-200 rounded-2xl shadow-sm space-y-4">
            <h4 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <BarChart3 className="text-blue-600" size={20} /> Class Percentage Distribution
            </h4>
            <div className="space-y-3">
              {[
                { label: '80% and above (A+)', count: classStats.distribution?.from80plus || 0, color: 'bg-emerald-500' },
                { label: '70% – 79% (A)', count: classStats.distribution?.from70to79 || 0, color: 'bg-indigo-500' },
                { label: '60% – 69% (B)', count: classStats.distribution?.from60to69 || 0, color: 'bg-blue-500' },
                { label: '50% – 59% (C)', count: classStats.distribution?.from50to59 || 0, color: 'bg-sky-500' },
                { label: '33% – 49% (D)', count: classStats.distribution?.from33to49 || 0, color: 'bg-amber-500' },
                { label: 'Below 33% (Fail)', count: classStats.distribution?.under33 || 0, color: 'bg-rose-500' },
              ].map((bracket) => {
                const totalAppeared = classStats.appearedCount || 1
                const pct = ((bracket.count / totalAppeared) * 100).toFixed(1)
                return (
                  <div key={bracket.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                      <span>{bracket.label}</span>
                      <span>{bracket.count} students ({pct}%)</span>
                    </div>
                    <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div className={`h-full ${bracket.color} rounded-full transition-all`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* All Classes Summary Overview */}
          <div className="p-5 bg-white border border-slate-200 rounded-2xl shadow-sm space-y-4">
            <h4 className="text-base font-extrabold text-slate-900">All Classes Performance Summary</h4>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Students</th>
                    <th>Appeared</th>
                    <th>Passed</th>
                    <th>Failed</th>
                    <th>Pass %</th>
                    <th>Class Avg %</th>
                    <th>Top Student</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {availableClasses.filter((c) => c !== 'All Classes').map((clsName) => {
                    const clsStudents = students.filter((s) => s.className === clsName)
                    const clsSubs = settings.subjectsByClass?.[clsName] || DEFAULT_SETTINGS.subjectsByClass?.[clsName] || []
                    const clsResults = calculateClassResults(clsStudents.map((st) => {
                      const marks = clsSubs.map((sub) => {
                        const m = state.marks.find((entry) => String(entry.studentId) === String(st.id) && entry.subject === sub.subject && entry.term === term && String(entry.session || selectedSession) === selectedSession)
                        return {
                          subject: sub.subject,
                          written: Number(m?.written || 0),
                          oral: Number(m?.oral || 0),
                          maxWritten: Number(sub.maxWritten),
                          maxOral: Number(sub.maxOral),
                          passMarks: sub.passMarks !== undefined ? Number(sub.passMarks) : undefined,
                          absent: Boolean(m?.absent || m?.wholeTermAbsent),
                        }
                      })
                      return { id: st.id, student: st, marks }
                    }), settings.grades || DEFAULT_SETTINGS.grades, settings.absentRule, {
                      overallPassPercentage: settings.passPercentage,
                      failedStudentsGetPosition: settings.failedStudentsGetPosition,
                      defaultSubjectPassPercent: settings.subjectPassPercentage ?? 33,
                    })
                    const stats = calculateClassStats(clsResults)
                    const topStudent = stats.top3?.[0]

                    return (
                      <tr key={clsName}>
                        <td><strong>{clsName}</strong></td>
                        <td>{clsStudents.length}</td>
                        <td>{stats.appearedCount}</td>
                        <td className="text-emerald-700 font-bold">{stats.passedCount}</td>
                        <td className="text-rose-700 font-bold">{stats.failedCount}</td>
                        <td><strong>{stats.passPercentage.toFixed(1)}%</strong></td>
                        <td><strong>{stats.classAverage.toFixed(2)}%</strong></td>
                        <td>{topStudent ? `${topStudent.student.name} (${topStudent.percentage.toFixed(1)}%)` : '—'}</td>
                        <td className="text-right">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setSelectedClass(clsName)
                              onPreview({
                                type: 'gazette',
                                students: clsStudents,
                                results: clsResults,
                                term,
                                session: selectedSession,
                                title: `${clsName} ${term} Result Gazette`,
                                summary: `${clsStudents.length} students`,
                              })
                            }}
                          >
                            Open Gazette
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Missing/Partial Marks Modal */}
      {missingMarksModal && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setMissingMarksModal(null)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            {missingMarksModal.type === 'none' ? (
              <>
                <div className="flex items-center gap-3 text-amber-600">
                  <AlertTriangle size={24} />
                  <h3 className="text-lg font-bold text-slate-900">{missingMarksModal.title}</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {missingMarksModal.message}
                </p>
                <div className="flex justify-end pt-2">
                  <Button variant="primary" onClick={() => setMissingMarksModal(null)}>
                    OK
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-3 text-amber-600">
                  <AlertCircle size={24} />
                  <h3 className="text-lg font-bold text-slate-900">Incomplete Marks Entry</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Only <strong>{missingMarksModal.enteredCount}</strong> subject(s) marks added for <strong>{missingMarksModal.studentName}</strong>. If you want to add marks, please enter them; otherwise choose how to handle missing subjects:
                </p>
                <div className="flex flex-col gap-2 pt-2">
                  <Button
                    variant="primary"
                    onClick={() => confirmPrintPartial('absent')}
                  >
                    Mark missing subjects as Absent (ABS)
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => confirmPrintPartial('not_entered')}
                  >
                    Mark missing subjects as Not Entered (—)
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setMissingMarksModal(null)}
                  >
                    Cancel (return to Marks Entry)
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function PromotionPage({ students, state, onSave, refresh, flash, role = 'Admin' }) {
  const { registerDirty, unregisterDirty, confirmNavigation } = useUnsavedChanges()
  const [fromClass, setFromClass] = useState('')
  const [held, setHeld] = useState([])
  const [isPromoting, setIsPromoting] = useState(false)
  const [ownerOverride, setOwnerOverride] = useState(false)
  const [selectedClasses, setSelectedClasses] = useState([])
  const [previewClasses, setPreviewClasses] = useState(null)

  useEffect(() => {
    if (held.length > 0) {
      registerDirty('promotion-page', {
        label: `${held.length} held-back student${held.length === 1 ? '' : 's'}`,
        page: 'Promotion',
        isDirty: () => held.length > 0,
        count: () => held.length,
        save: async () => false,
        discard: () => setHeld([]),
      })
    } else {
      unregisterDirty('promotion-page')
    }
    return () => unregisterDirty('promotion-page')
  }, [held.length, registerDirty, unregisterDirty])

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

  const fromYear = state.settings.classAcademicYears?.[fromClass] || state.settings.sessionLabel || '2026-27'
  const destinationStudents = targetClass && !isGraduating
    ? students.filter((s) => s.className === targetClass && (s.status || 'Active') === 'Active')
    : []
  const destPromoted = Boolean(state.settings.classPromotions?.[targetClass])
  const destYear = state.settings.classAcademicYears?.[targetClass] || state.settings.sessionLabel || '2026-27'
  const destHasUnpromoted = !isGraduating && destinationStudents.length > 0 && !destPromoted && destYear === fromYear

  const promoteSingle = async (cls) => {
    const clsIndex = classList.indexOf(cls)
    const clsTarget = clsIndex < classList.length - 1 ? classList[clsIndex + 1] : 'Passed Out'
    return dataAdapter.promoteClass({
      fromClass: cls,
      targetClass: clsTarget,
      heldIds: cls === fromClass ? held : [],
      user: role,
      overrideDestination: ownerOverride,
    })
  }

  const promote = async () => {
    if (!fromClass) return
    const promoteCount = choices.length - held.length
    if (promoteCount <= 0) {
      flash('All students are marked as held back. Uncheck at least one student to promote.', 'error')
      return
    }

    if (destHasUnpromoted && role !== 'Owner') {
      flash(`Class ${targetClass} still has ${destinationStudents.length} students; promote Class ${targetClass} first.`, 'error')
      return
    }
    if (destHasUnpromoted && role === 'Owner' && !ownerOverride) {
      flash(`Class ${targetClass} still has unpromoted students. Check the Owner override box to proceed.`, 'error')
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

      await promoteSingle(fromClass)
      await refresh()
      flash(
        isGraduating
          ? `${promoteCount} students graduated as Passed Out.`
          : `${promoteCount} students successfully promoted to ${targetClass}.`
      )
      setHeld([])
      setOwnerOverride(false)
    } catch (error) {
      flash(`Promotion failed: ${error.message}`, 'error')
    } finally {
      setIsPromoting(false)
    }
  }

  const promoteBatch = async () => {
    if (!selectedClasses.length) return
    // Promote in descending order from highest class downward
    const sorted = [...selectedClasses].sort((a, b) => classList.indexOf(b) - classList.indexOf(a))
    if (!window.confirm(`Promote ${sorted.length} classes (${sorted.join(', ')}) from highest class downward?`)) return

    try {
      setIsPromoting(true)
      let totalPromoted = 0
      for (const cls of sorted) {
        const res = await promoteSingle(cls)
        totalPromoted += res.promotedCount || 0
      }
      await refresh()
      flash(`Successfully promoted ${sorted.length} classes (${totalPromoted} students).`)
      setSelectedClasses([])
      setOwnerOverride(false)
    } catch (error) {
      flash(`Batch promotion interrupted: ${error.message}`, 'error')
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
        actions={
          dataAdapter.canUndoPromotion() && (
            <Button
              variant="secondary"
              icon={RotateCcw}
              disabled={isPromoting}
              onClick={handleUndo}
            >
              Undo Last Promotion
            </Button>
          )
        }
      />

      {/* Class Academic Year & Promotion Status Card */}
      <Card>
        <CardHeader className="border-b border-slate-100 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Class Academic Status & History</CardTitle>
              <CardDescription>
                Academic years are tracked independently per class. Select classes to promote from highest class downward.
              </CardDescription>
            </div>
            {selectedClasses.length > 0 && (
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  icon={Eye}
                  onClick={() => setPreviewClasses([...selectedClasses])}
                >
                  Preview selected
                </Button>
                <Button
                  variant="danger"
                  icon={ArrowDownToLine}
                  loading={isPromoting}
                  onClick={promoteBatch}
                >
                  Promote {selectedClasses.length} Selected Classes
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-3">
          <DataTable>
            <TableHead>
              <TableRow>
                <TableHeaderCell className="w-12 text-center">
                  <Checkbox
                    checked={selectedClasses.length === classList.length && classList.length > 0}
                    onChange={(checked) => setSelectedClasses(checked ? [...classList] : [])}
                    aria-label="Select all classes"
                  />
                </TableHeaderCell>
                <TableHeaderCell>Academic Class</TableHeaderCell>
                <TableHeaderCell className="w-40">Academic Year</TableHeaderCell>
                <TableHeaderCell className="w-64">Promotion Status</TableHeaderCell>
                <TableHeaderCell className="w-32 text-center">Students</TableHeaderCell>
                <TableHeaderCell className="w-32 text-right">Action</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {classList.map((clsName, index) => {
                const classYear = state.settings.classAcademicYears?.[clsName] || state.settings.sessionLabel || '2026-27'
                const promoRecord = state.settings.classPromotions?.[clsName]
                const count = students.filter((s) => s.className === clsName && (s.status || 'Active') === 'Active').length
                const isSelected = selectedClasses.includes(clsName)
                const isCurrentPreview = fromClass === clsName

                return (
                  <TableRow key={clsName} isZebra={index % 2 === 1} isSelected={isCurrentPreview}>
                    <TableCell className="text-center">
                      <Checkbox
                        checked={isSelected}
                        onChange={(checked) =>
                          setSelectedClasses(checked ? [...selectedClasses, clsName] : selectedClasses.filter((c) => c !== clsName))
                        }
                        aria-label={`Select ${clsName}`}
                      />
                    </TableCell>
                    <TableCell className="font-bold text-slate-800">
                      Class {clsName}
                    </TableCell>
                    <TableCell className="font-mono text-xs font-bold text-slate-700">
                      {classYear}
                    </TableCell>
                    <TableCell>
                      {promoRecord?.promotedOn ? (
                        <Badge variant="success">
                          Promoted on {promoRecord.promotedOn}
                        </Badge>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500">
                          Academic year {classYear}, not yet promoted
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-center font-bold text-slate-700">
                      {count}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={Eye}
                        onClick={() => {
                          if (held.length > 0) {
                            confirmNavigation(() => {
                              setFromClass(clsName)
                              setPreviewClasses([clsName])
                              setHeld([])
                              setOwnerOverride(false)
                            }, 'Held students')
                            return
                          }
                          setFromClass(clsName)
                          setPreviewClasses([clsName])
                          setHeld([])
                          setOwnerOverride(false)
                        }}
                      >
                        Preview
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </DataTable>
        </CardContent>
      </Card>

      {/* Promotion Action & Safeguard Card */}
      <Card className="p-4 md:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-56">
              <Select
                label="Promote from class"
                value={fromClass}
                onChange={(e) => {
                  const val = e.target.value
                  if (held.length > 0) {
                    confirmNavigation(() => {
                      setFromClass(val)
                      setHeld([])
                      setOwnerOverride(false)
                    }, 'Held students')
                    return
                  }
                  setFromClass(val)
                  setHeld([])
                  setOwnerOverride(false)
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
            <Button
              variant="danger"
              icon={ArrowDownToLine}
              loading={isPromoting}
              disabled={!fromClass || !choices.length || choices.length === held.length || (destHasUnpromoted && (role !== 'Owner' || !ownerOverride))}
              onClick={promote}
            >
              Confirm Promotion
            </Button>
          </div>
        </div>

        {/* Warning Safeguard: Destination Class Unpromoted */}
        {destHasUnpromoted && (
          <div className="mt-4 p-4 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="text-amber-600 flex-shrink-0 mt-0.5" size={20} />
              <div className="space-y-1.5 flex-1">
                <strong className="block text-amber-950 font-bold">
                  Class {targetClass} still has {destinationStudents.length} students; promote Class {targetClass} first.
                </strong>
                <p className="text-xs text-amber-800">
                  To prevent merging new students into an unpromoted class, promote the higher class ({targetClass}) first.
                </p>
                {role === 'Owner' ? (
                  <label className="flex items-center gap-2 pt-1 font-bold text-xs text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ownerOverride}
                      onChange={(e) => setOwnerOverride(e.target.checked)}
                      className="rounded border-amber-400 text-blue-600 focus:ring-amber-500"
                    />
                    I understand, override and promote anyway as School Owner
                  </label>
                ) : (
                  <p className="text-xs font-bold text-amber-700">
                    Administrator cannot bypass this safeguard. Only the School Owner can override.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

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

      {/* Top-Level Scroll-Free Promotion Preview Modal (Problem 2) */}
      {previewClasses && (
        <Modal
          isOpen={true}
          onClose={() => setPreviewClasses(null)}
          maxWidth="max-w-4xl"
          title={previewClasses.length === 1 ? `Promotion Preview — Class ${previewClasses[0]}` : `Promotion Preview — ${previewClasses.length} Selected Classes`}
          eyebrow="Annual Academic Promotion"
          description="Review students below. Check 'Hold back' for students repeating the class. New roll numbers and fee schedules will be calculated automatically."
        >
          <div className="space-y-6">
            {previewClasses.map((cls) => {
              const clsIndex = classList.indexOf(cls)
              const clsTarget = clsIndex < classList.length - 1 ? classList[clsIndex + 1] : 'Passed Out'
              const clsGraduating = clsTarget === 'Passed Out'
              const clsTuition = clsTarget && !clsGraduating
                ? (state.settings.feeRates?.[clsTarget] ?? DEFAULT_FEE_RATES[clsTarget] ?? '—')
                : 'None'
              const clsStudents = students.filter((s) => s.className === cls && (s.status || 'Active') === 'Active')
              const clsDestStudents = clsTarget && !clsGraduating
                ? students.filter((s) => s.className === clsTarget && (s.status || 'Active') === 'Active')
                : []
              const clsDestPromoted = Boolean(state.settings.classPromotions?.[clsTarget])
              const clsFromYear = state.settings.classAcademicYears?.[cls] || state.settings.sessionLabel || '2026-27'
              const clsDestYear = state.settings.classAcademicYears?.[clsTarget] || state.settings.sessionLabel || '2026-27'
              const clsDestHasUnpromoted = !clsGraduating && clsDestStudents.length > 0 && !clsDestPromoted && clsDestYear === clsFromYear

              return (
                <div key={cls} className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <h3 className="font-extrabold text-slate-900 text-base">Class {cls}</h3>
                      <span className="text-slate-400">➔</span>
                      <Badge variant={clsGraduating ? 'warning' : 'blue'} className="font-bold">
                        {clsTarget}
                      </Badge>
                      {!clsGraduating && (
                        <span className="text-xs text-slate-500 font-medium">
                          (Future Tuition: {formatMoney(clsTuition)})
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-bold text-slate-500">
                      {clsStudents.length} student{clsStudents.length === 1 ? '' : 's'} enrolled
                    </span>
                  </div>

                  {clsDestHasUnpromoted && (
                    <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs space-y-1">
                      <strong>Class {clsTarget} still has {clsDestStudents.length} students; promote Class {clsTarget} first.</strong>
                      <p className="text-amber-800">
                        To prevent merging new students into an unpromoted class, promote higher classes first.
                      </p>
                      {role === 'Owner' && (
                        <label className="flex items-center gap-2 pt-1 font-bold text-amber-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ownerOverride}
                            onChange={(e) => setOwnerOverride(e.target.checked)}
                            className="rounded border-amber-400 text-blue-600 focus:ring-amber-500"
                          />
                          I understand, override and promote anyway as School Owner
                        </label>
                      )}
                    </div>
                  )}

                  {clsStudents.length ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 font-bold text-slate-700">
                            <th className="p-2 w-24 text-center">Hold back</th>
                            <th className="p-2">Student Name & Father</th>
                            <th className="p-2 w-28">Reg. No.</th>
                            <th className="p-2 w-28">Current Class</th>
                            <th className="p-2 w-32">New Class</th>
                            <th className="p-2 w-32 text-right">Future Tuition</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {clsStudents.map((st) => {
                            const isHeld = held.includes(st.id)
                            return (
                              <tr key={st.id} className="hover:bg-blue-50/40">
                                <td className="p-2 text-center">
                                  <div className="flex justify-center">
                                    <Checkbox
                                      aria-label={`Hold back ${st.name}`}
                                      checked={isHeld}
                                      onChange={(checked) =>
                                        setHeld(checked ? [...held, st.id] : held.filter((id) => id !== st.id))
                                      }
                                    />
                                  </div>
                                </td>
                                <td className="p-2">
                                  <div className="font-bold text-slate-900">{st.name}</div>
                                  <div className="text-[11px] text-slate-400">Father: {st.fatherName || '—'}</div>
                                </td>
                                <td className="p-2 font-mono text-xs font-bold text-slate-600">{st.regNo}</td>
                                <td className="p-2 font-medium text-slate-700">{st.className}</td>
                                <td className="p-2">
                                  {isHeld ? (
                                    <Badge variant="warning">Hold in {st.className}</Badge>
                                  ) : (
                                    <Badge variant={clsGraduating ? 'neutral' : 'blue'}>
                                      {clsTarget}
                                    </Badge>
                                  )}
                                </td>
                                <td className="p-2 text-right font-bold text-slate-800">
                                  {isHeld
                                    ? formatMoney(state.settings.feeRates?.[st.className] ?? DEFAULT_FEE_RATES[st.className] ?? 0)
                                    : clsGraduating
                                    ? '—'
                                    : formatMoney(clsTuition)}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic py-2">No active students in this class.</p>
                  )}
                </div>
              )
            })}

            <div className="flex items-center justify-between pt-4 border-t border-slate-200">
              <Button
                variant="secondary"
                onClick={() => setPreviewClasses(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                icon={ArrowDownToLine}
                loading={isPromoting}
                onClick={async () => {
                  try {
                    setIsPromoting(true)
                    const sorted = [...previewClasses].sort((a, b) => classList.indexOf(b) - classList.indexOf(a))
                    let totalPromoted = 0
                    for (const cls of sorted) {
                      const res = await promoteSingle(cls)
                      totalPromoted += res?.promotedCount || 0
                    }
                    await refresh()
                    flash(`Successfully promoted ${previewClasses.length} class${previewClasses.length === 1 ? '' : 'es'} (${totalPromoted} students).`)
                    setPreviewClasses(null)
                    setSelectedClasses([])
                    setHeld([])
                    setOwnerOverride(false)
                  } catch (err) {
                    flash(`Promotion failed: ${err.message}`, 'error')
                  } finally {
                    setIsPromoting(false)
                  }
                }}
              >
                Confirm promotion
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export function ReportsPage({ students, bills, payments, settings = DEFAULT_SETTINGS, advanceCredits = [], month, setMonth, onPreview, role = 'Admin', username = 'Owner', refresh, flash }) {
  const accountsByStudent = new Map(
    students.map((student) => {
      const bill = bills?.get ? (bills.get(String(student.id)) || bills.get(String(student.regNo))) : null
      return [
        String(student.id),
        resolveStudentMonthAccount({
          student,
          bill,
          bills,
          payments,
          settings,
          month,
          advanceCredits,
        }),
      ]
    })
  )
  const getAccount = (student) => accountsByStudent.get(String(student.id)) || {
    totalPayable: 0, alreadyReceived: 0, remaining: 0, excessAmount: 0, isOverpaid: false, status: 'Unpaid',
  }
  const defaulters = students.filter((student) => getAccount(student).remaining > 0)
  const overpaidStudents = students.filter((student) => getAccount(student).isOverpaid)
  const collected = students.reduce((sum, student) => sum + getAccount(student).alreadyReceived, 0)
  const monthPayments = payments.filter((payment) => payment.month === month)
  const dailyCollections = [...monthPayments.reduce((grouped, payment) => {
    const date = String(payment.date || '').slice(0, 10) || 'Date not recorded'
    grouped.set(date, (grouped.get(date) || 0) + Number(payment.amount || 0))
    return grouped
  }, new Map())].sort(([left], [right]) => right.localeCompare(left))
  const classSummaries = [...students.reduce((grouped, student) => {
    const summary = grouped.get(student.className) || { count: 0, expected: 0, received: 0, remaining: 0 }
    const acc = getAccount(student)
    summary.count += 1
    summary.expected += acc.totalPayable
    summary.received += acc.alreadyReceived
    summary.remaining += acc.remaining
    grouped.set(student.className, summary)
    return grouped
  }, new Map())]

  const [runningAudit, setRunningAudit] = useState(false)
  const [auditResult, setAuditResult] = useState(null)
  const [resolvingKey, setResolvingKey] = useState('')
  const [correctModal, setCorrectModal] = useState(null)

  const runFeeAudit = async () => {
    try {
      setRunningAudit(true)
      const res = await dataAdapter.auditFees({ month })
      setAuditResult(res)
      if (res.matches) {
        flash?.(res.message, 'success')
      } else {
        flash?.(res.message, 'error')
      }
      return res
    } catch (err) {
      flash?.(`Fee audit failed: ${err.message}`, 'error')
      return null
    } finally {
      setRunningAudit(false)
    }
  }

  const handleCarryForward = async (overpayment) => {
    try {
      setResolvingKey(overpayment.id)
      const credit = await dataAdapter.carryOverpaymentForward(
        { studentId: overpayment.studentId, month: overpayment.month },
        username || 'Owner',
        role
      )
      if (refresh) await refresh()
      await runFeeAudit()
      flash?.(`Carried ${formatMoney(credit.amount)} forward as advance credit to ${credit.toMonth}.`, 'success')
    } catch (err) {
      flash?.(`Could not carry forward credit: ${err.message}`, 'error')
    } finally {
      setResolvingKey('')
    }
  }

  const submitCorrectPayment = async (e) => {
    e.preventDefault()
    if (!correctModal) return
    const numAmount = Number(correctModal.newAmount)
    if (!Number.isFinite(numAmount) || numAmount < 0) {
      setCorrectModal((curr) => ({ ...curr, error: 'Enter a valid amount of zero or more.' }))
      return
    }
    try {
      setResolvingKey(correctModal.overpayment.id)
      await dataAdapter.correctOverpaymentPayment(
        {
          paymentId: correctModal.paymentId,
          newAmount: numAmount,
          newDate: correctModal.newDate,
          reason: correctModal.reason,
        },
        username || 'Owner',
        role
      )
      setCorrectModal(null)
      if (refresh) await refresh()
      await runFeeAudit()
      flash?.('Payment amount corrected and logged in History.', 'success')
    } catch (err) {
      setCorrectModal((curr) => ({ ...curr, error: err.message }))
    } finally {
      setResolvingKey('')
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        subtitle="Review monthly collections, fee defaulters, and class financial summaries."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Reports' }]}
      />
      <div className="report-layout">
        <div className="report-cards">
          <article className="stat-card"><span className="stat-label">Students with a balance</span><strong>{defaulters.length}</strong><small>{month}</small></article>
          <article className="stat-card"><span className="stat-label">Outstanding total</span><strong>{formatMoney(defaulters.reduce((sum, student) => sum + getAccount(student).remaining, 0))}</strong><small>Remaining to collect</small></article>
          <article className="stat-card"><span className="stat-label">Payments received</span><strong>{formatMoney(collected)}</strong><small>{month}</small></article>
        </div>

        {overpaidStudents.length > 0 && (
          <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-rose-900">
            <span>{overpaidStudents.length} student{overpaidStudents.length === 1 ? ' has' : 's have'} Received &gt; Total payable in {month}.</span>
            <div className="flex flex-wrap gap-1.5">
              {overpaidStudents.map((s) => {
                const acc = getAccount(s)
                return (
                  <span key={s.id} className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                    {s.name}: Overpaid by {formatMoney(acc.excessAmount)}
                  </span>
                )
              })}
            </div>
          </div>
        )}

        {role === 'Owner' && (
          <section className="panel grid-panel">
            <div className="panel-heading">
              <div>
                <div className="flex items-center gap-2">
                  <Shield size={18} className="text-blue-700" />
                  <h3>Fee Engine Verification Audit · {month}</h3>
                </div>
                <p>Owner-only independent audit checking calculations and overpayments against fee engine rules.</p>
              </div>
              <Button
                variant="primary"
                loading={runningAudit}
                icon={RefreshCw}
                onClick={runFeeAudit}
              >
                Run Fee Audit
              </Button>
            </div>

            {auditResult && (
              <div className="p-4 space-y-4">
                {auditResult.matches ? (
                  <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center gap-3 text-emerald-900">
                    <CheckCircle2 size={24} className="text-emerald-600 flex-shrink-0" />
                    <div>
                      <h4 className="font-extrabold text-base">{auditResult.message}</h4>
                      <p className="text-xs text-emerald-700">All tuition, sibling discounts, paper fund, exam fees, overpayments, and arrears carry-forward are 100% compliant with school rules.</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-4 bg-rose-50 border border-rose-300 rounded-xl flex items-center gap-3 text-rose-900">
                      <AlertTriangle size={24} className="text-rose-600 flex-shrink-0" />
                      <div>
                        <h4 className="font-extrabold text-base">{auditResult.message}</h4>
                        <p className="text-xs text-rose-700">Review discrepancies and any overpaid accounts below.</p>
                      </div>
                    </div>

                    {(auditResult.overpayments || []).length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-sm font-extrabold text-rose-900">Overpayments Detected ({auditResult.overpayments.length})</h4>
                        <div className="table-wrap">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Student</th>
                                <th>Month</th>
                                <th className="text-right">Total Payable</th>
                                <th className="text-right">Received</th>
                                <th>Excess</th>
                                <th>Owner Resolution</th>
                              </tr>
                            </thead>
                            <tbody>
                              {auditResult.overpayments.map((op) => {
                                const latestPayment = (op.payments || [])[op.payments.length - 1]
                                const targetPay = latestPayment ? Math.max(0, Number(latestPayment.amount || 0) - op.excessAmount) : 0
                                return (
                                  <tr key={op.id}>
                                    <td>
                                      <strong>{op.name}</strong>
                                      <div className="text-xs text-slate-500">{op.className} · Reg. {op.regNo}</div>
                                    </td>
                                    <td>{op.month}</td>
                                    <td className="text-right font-bold">{formatMoney(op.totalPayable)}</td>
                                    <td className="text-right font-bold text-rose-700">{formatMoney(op.received)}</td>
                                    <td>
                                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                        Overpaid by {formatMoney(op.excessAmount)}
                                      </span>
                                    </td>
                                    <td>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <Button
                                          variant="secondary"
                                          size="sm"
                                          loading={resolvingKey === op.id}
                                          onClick={() => handleCarryForward(op)}
                                        >
                                          Carry the extra amount forward as advance credit
                                        </Button>
                                        {latestPayment && (
                                          <Button
                                            variant="danger"
                                            size="sm"
                                            disabled={resolvingKey === op.id}
                                            onClick={() => setCorrectModal({
                                              overpayment: op,
                                              paymentId: latestPayment.id,
                                              originalAmount: Number(latestPayment.amount || 0),
                                              newAmount: String(targetPay),
                                              newDate: latestPayment.date || new Date().toISOString().slice(0, 10),
                                              reason: `Corrected overpayment of Rs. ${op.excessAmount} in ${op.month}`,
                                              error: '',
                                            })}
                                          >
                                            Correct the payment (edit it down)
                                          </Button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {(auditResult.discrepancies || []).length > 0 && (
                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Student</th>
                              <th>Class</th>
                              <th>Reg. No.</th>
                              <th>Issue</th>
                              <th>Expected Payable</th>
                              <th>Saved Payable</th>
                              <th>Difference</th>
                            </tr>
                          </thead>
                          <tbody>
                            {auditResult.discrepancies.map((d, i) => (
                              <tr key={i}>
                                <td>{d.name}</td>
                                <td>{d.className || '—'}</td>
                                <td>{d.regNo}</td>
                                <td className="text-rose-600 font-semibold">{d.issue}</td>
                                <td>{formatMoney(d.expectedTotal ?? d.expected)}</td>
                                <td>{d.savedTotal !== null && d.savedTotal !== undefined ? formatMoney(d.savedTotal) : '—'}</td>
                                <td className="amount-red">{formatMoney(d.difference)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <section className="panel grid-panel">
          <div className="panel-heading"><div><h3>Daily collection · {month}</h3><p>Recorded payments grouped by payment date.</p></div><MonthPicker label="Report month" value={month} onChange={(nextMonth) => setMonth(nextMonth)} payments={payments} /></div>
          {dailyCollections.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Transactions</th><th>Collected</th></tr></thead><tbody>{dailyCollections.map(([date, amount]) => <tr key={date}><td>{date === 'Date not recorded' ? date : new Date(`${date}T00:00:00`).toLocaleDateString()}</td><td>{monthPayments.filter((payment) => String(payment.date || '').slice(0, 10) === date).length}</td><td>{formatMoney(amount)}</td></tr>)}</tbody></table></div> : <p className="muted">No payments have been recorded for {month}.</p>}
        </section>
        <section className="panel grid-panel">
          <div className="panel-heading"><div><h3>Monthly class summary · {month}</h3><p>Current active-student bills and payments, grouped by class.</p></div></div>
          <div className="table-wrap"><table className="data-table"><thead><tr><th>Class</th><th>Students</th><th>Expected</th><th>Received</th><th>Remaining</th></tr></thead><tbody>{classSummaries.map(([className, summary]) => <tr key={className}><td>{className}</td><td>{summary.count}</td><td>{formatMoney(summary.expected)}</td><td>{formatMoney(summary.received)}</td><td>{formatMoney(summary.remaining)}</td></tr>)}</tbody></table></div>
        </section>
        <section className="panel grid-panel">
          <div className="panel-heading"><div><h3>Fee defaulters</h3><p>Students whose {month} bill still has a balance.</p></div><button className="print-button" onClick={() => onPreview({ type: 'defaulters', students: defaulters, title: 'Fee defaulters report', summary: `${defaulters.length} students with outstanding balances` })}><Printer size={16} />Print report</button></div>
          {defaulters.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Father</th>
                    <th>Class</th>
                    <th>Reg. No.</th>
                    <th>Fee Status</th>
                    <th>Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {defaulters.map((student) => {
                    const acc = getAccount(student)
                    return (
                      <tr key={student.id} className={FeeRowTint(acc.status)}>
                        <td>{student.name}</td>
                        <td>{student.fatherName}</td>
                        <td>{student.className}</td>
                        <td>{student.regNo}</td>
                        <td><FeeStatusChip status={acc.status} remaining={acc.remaining} date={acc.paymentDate} /></td>
                        <td className="amount-red font-bold">{formatMoney(acc.remaining)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No fee defaulters" message={`Every active student is up to date for ${month}.`} />
          )}
        </section>
      </div>

      {correctModal && (
        <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && setCorrectModal(null)}>
          <section className="modal-card max-w-md" role="dialog" aria-modal="true">
            <div className="modal-heading">
              <div>
                <span className="eyebrow">OWNER OVERPAYMENT CORRECTION</span>
                <h2 className="text-lg font-bold text-slate-900">{correctModal.overpayment.name} · {correctModal.overpayment.month}</h2>
              </div>
              <button className="icon-button" onClick={() => setCorrectModal(null)} aria-label="Close"><X size={20} /></button>
            </div>
            <form onSubmit={submitCorrectPayment} className="space-y-4">
              <p className="text-xs text-slate-600">
                Total payable: <strong>{formatMoney(correctModal.overpayment.totalPayable)}</strong> · Original payment: <strong>{formatMoney(correctModal.originalAmount)}</strong>
              </p>
              <NumberField
                label="Corrected Payment Amount (Rs.)"
                min={0}
                max={correctModal.originalAmount}
                value={correctModal.newAmount}
                onChange={(e) => setCorrectModal((curr) => ({ ...curr, newAmount: e.target.value, error: '' }))}
                required
              />
              <label className="block text-xs font-bold text-slate-700">
                Payment Date
                <input
                  type="date"
                  className="w-full mt-1 h-10 px-3 border border-slate-300 rounded-lg text-sm"
                  value={correctModal.newDate}
                  onChange={(e) => setCorrectModal((curr) => ({ ...curr, newDate: e.target.value }))}
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Reason (logged in History)
                <input
                  type="text"
                  className="w-full mt-1 h-10 px-3 border border-slate-300 rounded-lg text-sm"
                  value={correctModal.reason}
                  onChange={(e) => setCorrectModal((curr) => ({ ...curr, reason: e.target.value }))}
                  required
                />
              </label>
              {correctModal.error && (
                <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-800 text-xs font-bold rounded-lg">{correctModal.error}</div>
              )}
              <div className="modal-footer pt-2">
                <Button variant="secondary" type="button" onClick={() => setCorrectModal(null)}>Cancel</Button>
                <Button variant="primary" type="submit" loading={Boolean(resolvingKey)}>Save Corrected Payment</Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

export function HistoryPage({ history }) {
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
  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity History"
        subtitle="Owner-only audit log of administrative actions, data edits, and configuration changes."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'History' }]}
      />
      <section className="panel grid-panel">
        <div className="panel-heading"><div><h3>Office activity log</h3><p>Chronological record of school events and office modifications.</p></div><span className="status-chip status-no-fee"><Shield size={13} />Owner only</span></div>
        <div className="history-filters">
          <label>From<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
          <label>To<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
          <label>User<select value={userFilter} onChange={(event) => setUserFilter(event.target.value)}><option value="">All users</option>{users.map((user) => <option key={user}>{user}</option>)}</select></label>
          <label>Action<select value={actionFilter} onChange={(event) => setActionFilter(event.target.value)}><option value="">All actions</option>{actions.map((action) => <option key={action}>{action}</option>)}</select></label>
          <span className="result-count">{filtered.length} records</span>
        </div>
        {filtered.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Date & time</th><th>Person</th><th>Action</th><th>Record</th><th>Old value</th><th>New value</th></tr></thead><tbody>{filtered.map((entry) => <tr key={entry.id}><td>{new Date(entry.time).toLocaleString()}</td><td>{entry.user || '—'}</td><td>{entry.action || '—'}</td><td>{entry.record || '—'}</td><td><details><summary>View</summary><pre>{formatValue(entry.oldValue)}</pre></details></td><td><details><summary>View</summary><pre>{formatValue(entry.newValue)}</pre></details></td></tr>)}</tbody></table></div> : <EmptyState title="No matching activity" message={history.length ? 'Try widening the dates or clearing the user/action filters.' : 'Changes and payments will appear here as the school register is used.'} />}
      </section>
    </div>
  )
}

function SubjectsConfigEditor({ subjectsByClass, onChange, flash, classNames = Object.keys(DEFAULT_FEE_RATES), defaultSubjectPassPercent = 33 }) {
  const [className, setClassName] = useState(classNames[0] || 'Nursery')
  const subjects = subjectsByClass[className] || []
  const passRatio = Math.max(0, Math.min(100, Number(defaultSubjectPassPercent ?? 33))) / 100

  const update = (index, changes) => onChange({
    ...subjectsByClass,
    [className]: subjects.map((subject, row) => row === index ? { ...subject, ...changes } : subject),
  })

  const add = () => onChange({
    ...subjectsByClass,
    [className]: [...subjects, { subject: '', maxWritten: 100, maxOral: 50, passMarks: Math.floor(150 * passRatio), order: subjects.length + 1 }],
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

  const classHasOral = subjects.some((s) => Number(s.maxOral || 0) > 0)
  const toggleClassOral = (enabled) => {
    onChange({
      ...subjectsByClass,
      [className]: subjects.map((s) => {
        const nextOral = enabled ? (Number(s.maxOral || 0) > 0 ? Number(s.maxOral) : 50) : 0
        const nextTotal = Number(s.maxWritten || 0) + nextOral
        const adjustedPass = s.passMarks !== undefined ? Math.min(Number(s.passMarks), nextTotal) : Math.floor(nextTotal * passRatio)
        return { ...s, maxOral: nextOral, passMarks: adjustedPass }
      }),
    })
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle>Subjects by Class</CardTitle>
            <CardDescription>Configure subject limits, pass marks, oral & written components, and report card order.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-44">
              <Select
                aria-label="Class subject settings"
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                options={classNames}
              />
            </div>
            {subjects.length > 0 && (
              <div className="p-2 bg-slate-50 border border-slate-200 rounded-xl">
                <Switch
                  label="Class has oral exam"
                  checked={classHasOral}
                  onChange={(checked) => toggleClassOral(checked)}
                />
              </div>
            )}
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
                <TableHeaderCell className="w-32">Max Written</TableHeaderCell>
                <TableHeaderCell className="w-32">Max Oral</TableHeaderCell>
                <TableHeaderCell className="w-28">Pass Marks</TableHeaderCell>
                <TableHeaderCell className="w-40 text-right">Actions</TableHeaderCell>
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
                  <TableCell>
                    <NumberField
                      aria-label={`${subject.subject || 'Subject'} pass marks`}
                      value={subject.passMarks !== undefined ? subject.passMarks : Math.floor((Number(subject.maxWritten || 0) + Number(subject.maxOral || 0)) * passRatio)}
                      onChange={(e) => update(index, { passMarks: Number(e.target.value || 0) })}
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

export function SettingsPage({ state, refresh, flash, role, username = '', onDirtyChange, initialSection }) {
  const { registerDirty, unregisterDirty, confirmNavigation } = useUnsavedChanges()
  const fromState = () => ({ ...structuredClone(DEFAULT_SETTINGS), ...state.settings })
  const [saved, setSaved] = useState(fromState)
  const [draft, setDraft] = useState(fromState)
  useEffect(() => {
    const nextSaved = { ...structuredClone(DEFAULT_SETTINGS), ...state.settings }
    setSaved((prevSaved) => {
      setDraft((prevDraft) => {
        const synced = { ...nextSaved }
        for (const key of Object.keys(prevDraft)) {
          if (JSON.stringify(prevDraft[key]) !== JSON.stringify(prevSaved[key])) {
            synced[key] = prevDraft[key]
          }
        }
        return synced
      })
      return nextSaved
    })
  }, [state.settings])
  const [section, setSection] = useState(initialSection || (role === 'Owner' ? 'School info' : 'Fees'))
  const [effectiveFromMonth, setEffectiveFromMonth] = useState(new Date().toISOString().slice(0, 7))
  const [sameTuition, setSameTuition] = useState('')
  const [sameFeeType, setSameFeeType] = useState('feeRates')
  const [restoreFile, setRestoreFile] = useState(null)
  const [passwordDraft, setPasswordDraft] = useState({})
  const [passwordBusy, setPasswordBusy] = useState({})
  const [passwordFeedback, setPasswordFeedback] = useState({})
  const [selectedAdminUserId, setSelectedAdminUserId] = useState('')
  const [saving, setSaving] = useState(false)
  const [resettingDemo, setResettingDemo] = useState(false)
  const [backupFeedback, setBackupFeedback] = useState(null)
  const [confirmDialog, setConfirmDialog] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [showAddClassModal, setShowAddClassModal] = useState(false)
  const [newClassName, setNewClassName] = useState('')
  const [addClassError, setAddClassError] = useState('')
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
    Results: ['subjectsByClass', 'grades', 'passPercentage', 'subjectPassPercentage', 'failedStudentsGetPosition', 'termNames', 'absentRule'],
    Numbering: ['regNoFormat', 'numberingPrefix', 'rollNoRule', 'familyIdFormat', 'receiptCounter'],
    Printing: ['slipsPerPage', 'resultCardsPerPage', 'dueDateDay', 'urduSlipNote', 'showUrduSlipNote'],
    'Users and security': ['sessionTimeoutMinutes', 'rememberMe'],
    Backup: [],
  }

  const [usersList, setUsersList] = useState([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [usersError, setUsersError] = useState('')
  const [showAddUserModal, setShowAddUserModal] = useState(false)
  const [newUserForm, setNewUserForm] = useState({ name: '', role: 'Admin', password: '', confirmPassword: '' })
  const [editingUser, setEditingUser] = useState(null)
  const [editingName, setEditingName] = useState('')
  const [editingRole, setEditingRole] = useState('Admin')
  const [resetPasswordUser, setResetPasswordUser] = useState(null)
  const [newResetPassword, setNewResetPassword] = useState('')
  const [resetShowPassword, setResetShowPassword] = useState(false)
  const [userModalBusy, setUserModalBusy] = useState(false)
  const [userModalError, setUserModalError] = useState('')

  const refreshUsers = async () => {
    setUsersLoading(true)
    setUsersError('')
    try {
      const list = await dataAdapter.listUsers()
      const safeList = Array.isArray(list) ? list : []
      setUsersList(safeList)
      const admins = safeList.filter((u) => u.role === 'Admin')
      if (admins.length && !admins.some((a) => String(a.id) === String(selectedAdminUserId))) {
        const firstActive = admins.find((a) => a.active !== false) || admins[0]
        setSelectedAdminUserId(String(firstActive.id || ''))
      }
    } catch (e) {
      setUsersError(e?.message || 'Could not load user accounts from server.')
    } finally {
      setUsersLoading(false)
    }
  }

  useEffect(() => {
    if (section === 'Users and security' && isOwner) {
      refreshUsers()
    }
  }, [section, isOwner])

  const handleAddUser = async (e) => {
    e.preventDefault()
    setUserModalError('')
    if (!newUserForm.name.trim()) {
      setUserModalError('User name is required.')
      return
    }
    if (!newUserForm.password || newUserForm.password.length < 6) {
      setUserModalError('Password must be at least 6 characters long.')
      return
    }
    if (newUserForm.password !== newUserForm.confirmPassword) {
      setUserModalError('Passwords do not match.')
      return
    }
    setUserModalBusy(true)
    try {
      await dataAdapter.saveUser({
        name: newUserForm.name.trim(),
        role: newUserForm.role || 'Admin',
        password: newUserForm.password,
        active: true,
      }, role)
      flash(`User "${newUserForm.name.trim()}" added successfully.`)
      setShowAddUserModal(false)
      setNewUserForm({ name: '', role: 'Admin', password: '', confirmPassword: '' })
      await refreshUsers()
      await refresh()
    } catch (err) {
      const msg = err?.message || 'Failed to add user.'
      setUserModalError(msg)
      flash(`Failed to add user: ${msg}`, 'error')
    } finally {
      setUserModalBusy(false)
    }
  }

  const handleToggleUserActive = (targetUser) => {
    setUsersError('')
    if (targetUser.role === 'Owner' && targetUser.active) {
      const activeOwners = usersList.filter((u) => u.role === 'Owner' && u.active !== false && String(u.id) !== String(targetUser.id))
      if (activeOwners.length === 0) {
        setUsersError('At least one active Owner account is required.')
        return
      }
    }
    const action = targetUser.active ? 'deactivate' : 'activate'
    const executeToggle = async () => {
      try {
        if (action === 'deactivate') {
          await dataAdapter.deactivateUser(targetUser.id, role)
        } else {
          await dataAdapter.saveUser({ id: targetUser.id, active: true }, role)
        }
        flash(`User "${targetUser.name}" ${action}d.`)
        await refreshUsers()
        await refresh()
      } catch (err) {
        setUsersError(`Failed to ${action} user: ${err.message}`)
      }
    }
    if (action === 'deactivate') {
      setConfirmDialog({
        title: `Deactivate ${targetUser.name}?`,
        message: `Are you sure you want to deactivate "${targetUser.name}"? They will not be able to sign in until reactivated.`,
        confirmLabel: 'Deactivate User',
        variant: 'danger',
        onConfirm: executeToggle,
      })
    } else {
      executeToggle()
    }
  }

  const handleRemoveUser = (targetUser) => {
    setUsersError('')
    if (targetUser.role === 'Owner') {
      const activeOwners = usersList.filter((u) => u.role === 'Owner' && u.active !== false && String(u.id) !== String(targetUser.id))
      if (activeOwners.length === 0) {
        setUsersError('At least one active Owner account is required.')
        return
      }
    }
    setConfirmDialog({
      title: `Remove ${targetUser.name}?`,
      message: `Are you sure you want to permanently remove "${targetUser.name}" (${targetUser.role})?`,
      confirmLabel: 'Remove User',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await dataAdapter.removeUser(targetUser.id, role)
          flash(`User "${targetUser.name}" removed successfully.`)
          await refreshUsers()
          await refresh()
        } catch (err) {
          setUsersError(`Failed to remove user: ${err.message}`)
        }
      },
    })
  }

  const handleSaveUserName = async (e) => {
    e.preventDefault()
    if (!editingUser) return
    setUserModalError('')
    if (!editingName.trim()) {
      setUserModalError('Display name is required.')
      return
    }
    if (editingUser.role === 'Owner' && editingRole !== 'Owner') {
      const activeOwners = usersList.filter((u) => u.role === 'Owner' && u.active !== false && String(u.id) !== String(editingUser.id))
      if (activeOwners.length === 0) {
        setUserModalError('At least one active Owner account is required.')
        return
      }
    }
    setUserModalBusy(true)
    try {
      await dataAdapter.saveUser({ id: editingUser.id, name: editingName.trim(), role: editingRole }, role)
      flash(`User "${editingName.trim()}" updated successfully.`)
      setEditingUser(null)
      await refreshUsers()
      await refresh()
    } catch (err) {
      setUserModalError(err?.message || 'Failed to update user.')
    } finally {
      setUserModalBusy(false)
    }
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    if (!resetPasswordUser) return
    setUserModalError('')
    if (!newResetPassword || newResetPassword.length < 6) {
      setUserModalError('Password must be at least 6 characters long.')
      return
    }
    setUserModalBusy(true)
    try {
      await dataAdapter.saveUser({ id: resetPasswordUser.id, password: newResetPassword }, role)
      flash(`Password for "${resetPasswordUser.name}" has been reset.`)
      setResetPasswordUser(null)
      setNewResetPassword('')
      setResetShowPassword(false)
      await refreshUsers()
    } catch (err) {
      setUserModalError(err?.message || 'Failed to reset password.')
    } finally {
      setUserModalBusy(false)
    }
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

  const executeSave = async (skipFeesPrompt = false) => {
    try {
      setSaving(true)
      const subjectsByClass = draft.subjectsByClass || DEFAULT_SETTINGS.subjectsByClass
      if (section === 'Results') {
        const gradeVal = validateGradeBands(draft.grades || DEFAULT_SETTINGS.grades)
        if (!gradeVal.valid) {
          throw new Error(gradeVal.error)
        }
        const passPct = Number(draft.passPercentage)
        if (Number.isNaN(passPct) || passPct < 0 || passPct > 100) {
          throw new Error('Overall pass percentage must be between 0 and 100.')
        }
        const subjPassPct = Number(draft.subjectPassPercentage ?? 33)
        if (Number.isNaN(subjPassPct) || subjPassPct < 0 || subjPassPct > 100) {
          throw new Error('Default subject pass marks must be between 0 and 100.')
        }
        if (!Array.isArray(draft.termNames) || draft.termNames.length === 0) {
          throw new Error('Enter at least one examination term name.')
        }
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

      if (section === 'Numbering') {
        if (!/#+/.test(String(draft.familyIdFormat || ''))) {
          throw new Error('Family ID format must include at least one # placeholder (for example F####).')
        }
        const rc = Number(draft.receiptCounter)
        if (!Number.isInteger(rc) || rc < 1) {
          throw new Error('Receipt No. starting counter must be a whole number of 1 or more.')
        }
        if (draft.regNoFormat === 'prefix-year2-serial3' && !String(draft.numberingPrefix || '').trim()) {
          throw new Error('Enter a Reg. No. prefix letter (for example A) for Alphanumeric format.')
        }
      }

      if (section === 'Printing') {
        const day = Number(draft.dueDateDay)
        if (draft.dueDateDay === '' || draft.dueDateDay === null || Number.isNaN(day) || !Number.isInteger(day) || day < 1 || day > 31) {
          throw new Error('Fee due date must be an integer between 1 and 31.')
        }
        if (![2, 4, 6].includes(Number(draft.slipsPerPage))) {
          throw new Error('Fee slips per page must be 2, 4, or 6.')
        }
        if (![1, 2].includes(Number(draft.resultCardsPerPage))) {
          throw new Error('Result cards per page must be 1 or 2.')
        }
      }

      if (section === 'Backup') {
        if (restoreFile) {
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
          await dataAdapter.restoreBackup(restored, username || role, role)
          await refresh()
          setRestoreFile(null)
          setBackupFeedback({ type: 'success', text: `Restored ${restored.students.length} students cleanly to database.` })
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

      if (section === 'Fees' && !skipFeesPrompt) {
        const feeChanged = ['feeRates', 'paperFundRates', 'examFeeRates'].some(
          (k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k])
        )
        if (feeChanged) {
          setSaving(false)
          setConfirmDialog({
            title: 'Confirm Fee Rate Update',
            message: `Rate changes will apply to bills generated from ${effectiveFromMonth} onward. Existing bills will not be changed.`,
            confirmLabel: 'Save Fee Rates',
            variant: 'primary',
            onConfirm: () => executeSave(true),
          })
          return
        }
      }

      const keys = keysBySection[section].filter((key) => key !== 'effectiveFromMonth' && key !== 'feeRateHistory')
      const payload = Object.fromEntries(keys.map((key) => [key, draft[key]]))
      if (section === 'Fees') {
        payload.effectiveFromMonth = effectiveFromMonth
        payload.feeRates = Object.fromEntries(classOrder.map((cls) => [cls, Number(draft.feeRates?.[cls] ?? DEFAULT_FEE_RATES[cls] ?? 1200)]))
        payload.paperFundRates = Object.fromEntries(classOrder.map((cls) => [cls, Number(draft.paperFundRates?.[cls] ?? draft.paperFundRate ?? 500)]))
        payload.examFeeRates = Object.fromEntries(classOrder.map((cls) => [cls, Number(draft.examFeeRates?.[cls] ?? draft.examFeeRate ?? 0)]))
      }
      if (section === 'Users and security') {
        setRememberMeEnabled(Boolean(draft.rememberMe))
      }
      await dataAdapter.updateSettings(payload, role)
      await refresh()
      const next = { ...saved, ...payload, ...(section === 'Fees' ? { feeRateHistory: (await dataAdapter.getState()).settings.feeRateHistory } : {}) }
      setSaved(next)
      setDraft(next)
      flash('Settings saved successfully.')
    } catch (error) {
      setBackupFeedback(section === 'Backup' ? { type: 'error', text: error.message } : null)
      flash(`Could not save settings: ${error.message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const save = () => {
    if (section === 'Backup' && restoreFile) {
      setConfirmDialog({
        title: `Restore Backup (${restoreFile.name})?`,
        message: 'Restoring replaces current students, bills, marks, payments, settings and history with the selected archive.',
        confirmLabel: 'Restore Archive',
        variant: 'danger',
        onConfirm: () => executeSave(true),
      })
      return
    }
    return executeSave(false)
  }

  const toggleMonth = (key, month) => update(key, (draft[key] || []).includes(month)
    ? draft[key].filter((item) => item !== month)
    : [...(draft[key] || []), month])

  const reset = () => {
    setConfirmDialog({
      title: `Reset ${section} to defaults?`,
      message: `Reset all "${section}" fields back to factory defaults? Click Save Settings afterward to commit the change.`,
      confirmLabel: 'Reset to Defaults',
      variant: 'danger',
      onConfirm: () => {
        if (section === 'Backup') {
          setRestoreFile(null)
          setBackupFeedback(null)
          flash('Selected restore file cleared.')
          return
        }
        const defaults = structuredClone(DEFAULT_SETTINGS)
        setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, defaults[key]])) }))
        if (section === 'Fees') setEffectiveFromMonth(new Date().toISOString().slice(0, 7))
        flash(`${section} reset to defaults. Click Save Settings to apply.`)
      },
    })
  }

  const saveRef = useRef(save)
  saveRef.current = save
  const savedRef = useRef(saved)
  savedRef.current = saved

  useEffect(() => {
    if (currentChanged) {
      registerDirty('settings-page', {
        label: `Settings: ${section}`,
        page: 'Settings',
        isDirty: () => sectionChanged(section),
        count: () => 1,
        save: async () => {
          await saveRef.current()
          return true
        },
        discard: () => {
          setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, savedRef.current[key]])) }))
          if (section === 'Fees') setEffectiveFromMonth(baselineEffectiveMonth)
        },
        focus: () => {
          const first = document.querySelector('form input, form select, form textarea')
          first?.focus()
        },
      })
    } else {
      unregisterDirty('settings-page')
    }
    return () => unregisterDirty('settings-page')
  }, [currentChanged, section, baselineEffectiveMonth, registerDirty, unregisterDirty])

  const changeSection = (next) => {
    if (currentChanged) {
      return confirmNavigation(() => {
        setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, saved[key]])) }))
        if (section === 'Fees') setEffectiveFromMonth(baselineEffectiveMonth)
        setSection(next)
      }, `Settings: ${section}`)
    }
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
    setPasswordFeedback((curr) => ({ ...curr, [targetRole]: null }))
    if (!value.newPassword || value.newPassword.length < 6) {
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'error', text: 'New password must be at least 6 characters long.' } }))
      return
    }
    if (value.newPassword !== value.confirmPassword) {
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'error', text: 'The new passwords do not match.' } }))
      return
    }
    if (targetRole === role && !value.currentPassword) {
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'error', text: 'Enter your current password first.' } }))
      return
    }
    setPasswordBusy((curr) => ({ ...curr, [targetRole]: true }))
    try {
      await dataAdapter.changePassword({
        actorRole: role,
        targetRole,
        targetUserId: targetRole === 'Admin' && isOwner ? selectedAdminUserId : undefined,
        currentPassword: value.currentPassword,
        newPassword: value.newPassword,
      })
      setPasswordDraft((current) => ({ ...current, [targetRole]: {} }))
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'success', text: `${targetRole} password updated successfully.` } }))
      flash(`${targetRole} password changed successfully.`)
      if (isOwner) await refreshUsers()
    } catch (error) {
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'error', text: error?.message || 'Could not change password.' } }))
    } finally {
      setPasswordBusy((curr) => ({ ...curr, [targetRole]: false }))
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Configure school profile, fee structures, exam subjects, and administrative preferences."
        breadcrumbs={[{ label: 'Dashboard' }, { label: 'Settings' }]}
      />

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left Section Navigation (Point I) */}
        <div className="w-full lg:w-72 shrink-0">
          <Card className="settings-sections p-2 space-y-1">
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
                  <div className="flex items-center gap-2.5">
                    <Icon size={18} className={isSelected ? 'text-amber-400' : 'text-slate-500'} />
                    <span className="text-left leading-snug">{item.label}</span>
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
        <div className="flex-1 min-w-0 w-full">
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
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <Input label="School name" value={draft.schoolName || ''} onChange={(e) => update('schoolName', e.target.value)} />
                  <Input label="Header text (on vouchers/cards)" value={draft.schoolHeaderText || ''} onChange={(e) => update('schoolHeaderText', e.target.value)} />
                  <Input label="Address" value={draft.schoolAddress || ''} onChange={(e) => update('schoolAddress', e.target.value)} />
                  <Input label="Phone" value={draft.schoolPhone || ''} onChange={(e) => update('schoolPhone', e.target.value)} />
                  <Input label="Session label" placeholder="e.g. 2026-27" value={draft.sessionLabel || ''} onChange={(e) => update('sessionLabel', e.target.value)} />
                  <Select label="Session start month" value={draft.sessionStartMonth || 'April'} onChange={(e) => update('sessionStartMonth', e.target.value)} options={MONTH_NAMES} />
                  <div className="sm:col-span-2 space-y-2">
                    <label htmlFor="school-logo-input" className="text-xs md:text-sm font-bold text-slate-700">School logo</label>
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
                          id="school-logo-input"
                          type="file"
                          aria-label="School logo"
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
                      setAddClassError('')
                      setNewClassName('')
                      setShowAddClassModal(true)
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="effective-month-input" className="text-xs md:text-sm font-bold text-slate-700">Effective from month</label>
                      <input
                        id="effective-month-input"
                        aria-label="Effective from month"
                        type="month"
                        value={effectiveFromMonth}
                        onChange={(e) => setEffectiveFromMonth(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="same-tuition-input" className="text-xs md:text-sm font-bold text-slate-700">Set same value for all classes</label>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="w-48 shrink-0">
                          <Select
                            id="same-fee-type-select"
                            aria-label="Select fee type to apply to all classes"
                            value={sameFeeType}
                            onChange={(e) => setSameFeeType(e.target.value)}
                            options={[
                              { value: 'feeRates', label: 'Monthly tuition' },
                              { value: 'paperFundRates', label: 'Paper fund' },
                              { value: 'examFeeRates', label: 'Exam fee' },
                            ]}
                          />
                        </div>
                        <div className="w-36">
                          <NumberField
                            id="same-tuition-input"
                            aria-label="Amount to apply to all classes"
                            placeholder="Amount (Rs.)"
                            min={0}
                            max={1000000}
                            value={sameTuition}
                            onChange={(e) => setSameTuition(e.target.value)}
                          />
                        </div>
                        <Button
                          variant="secondary"
                          className="whitespace-nowrap"
                          onClick={() => {
                            if (/^\d+$/.test(sameTuition)) {
                              update(sameFeeType, Object.fromEntries(classOrder.map((name) => [name, Number(sameTuition)])))
                              setSameTuition('')
                            }
                          }}
                        >
                          Apply to all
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
                            <TableCell key={key} className="w-40">
                              <NumberField
                                aria-label={`${name} ${key}`}
                                value={draft[key]?.[name] ?? fallback}
                                onChange={(e) => update(key, { ...draft[key], [name]: Number(e.target.value || 0) })}
                              />
                            </TableCell>
                          ))}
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
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 pt-2">
                      <NumberField
                        label="Child receiving discount"
                        helperText="By admission order (default: 3 for 3rd child)"
                        min={1}
                        max={20}
                        allowDecimal={false}
                        value={draft.siblingDiscountChild}
                        onChange={(e) => update('siblingDiscountChild', Number(e.target.value || 1))}
                      />
                      <NumberField
                        label="Discount percentage (%)"
                        helperText="Applies strictly to tuition fee"
                        min={0}
                        max={100}
                        suffix="%"
                        value={draft.siblingDiscountPercent}
                        onChange={(e) => update('siblingDiscountPercent', Number(e.target.value || 0))}
                      />
                      <NumberField
                        label="Maximum allowed discount (%)"
                        helperText="Cap across all concessions"
                        min={0}
                        max={100}
                        suffix="%"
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
                    defaultSubjectPassPercent={Number(draft.subjectPassPercentage ?? 33)}
                    onChange={(val) => update('subjectsByClass', val)}
                    flash={flash}
                  />

                  <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-extrabold text-slate-900">Grade Bands & Evaluation Rules</h4>
                        <p className="text-xs text-slate-500">Configure minimum percentages for each academic grade. Rows are sorted high to low with lowest starting at 0%.</p>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={Plus}
                        onClick={() => {
                          const currentGrades = [...(draft.grades || DEFAULT_SETTINGS.grades)]
                          if (currentGrades.length >= 2) {
                            const last = currentGrades[currentGrades.length - 1]
                            const secondLast = currentGrades[currentGrades.length - 2]
                            const newMin = Math.max(1, Math.floor((Number(secondLast.minimum) + Number(last.minimum)) / 2))
                            currentGrades.splice(currentGrades.length - 1, 0, { grade: 'E', minimum: newMin })
                          } else {
                            currentGrades.push({ grade: 'F', minimum: 0 })
                          }
                          update('grades', currentGrades)
                        }}
                      >
                        Add grade
                      </Button>
                    </div>

                    {/* Scale Preview Line */}
                    <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl text-xs text-blue-900">
                      <span className="font-bold">Scale preview: </span>
                      <span className="font-mono">
                        {(draft.grades || DEFAULT_SETTINGS.grades).map((band, idx, arr) => {
                          if (idx === 0) return `${band.grade} = ${band.minimum}% and above`
                          const prev = arr[idx - 1]
                          const upper = prev ? prev.minimum - 1 : 100
                          return upper >= band.minimum ? `${band.grade} = ${band.minimum}% to ${upper}%` : `${band.grade} = ${band.minimum}%`
                        }).join(' · ')}
                      </span>
                    </div>

                    {(() => {
                      const gradeValidation = validateGradeBands(draft.grades || DEFAULT_SETTINGS.grades)
                      const gradesList = draft.grades || DEFAULT_SETTINGS.grades
                      return (
                        <>
                          {!gradeValidation.valid && (
                            <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-xl flex items-center gap-2" role="alert">
                              <AlertCircle size={16} className="shrink-0" />
                              <span>{gradeValidation.error}</span>
                            </div>
                          )}
                          <DataTable>
                            <TableHead>
                              <TableRow>
                                <TableHeaderCell className="w-16 text-center">#</TableHeaderCell>
                                <TableHeaderCell className="w-48">Grade</TableHeaderCell>
                                <TableHeaderCell className="w-56">Minimum percentage</TableHeaderCell>
                                <TableHeaderCell>Scale range</TableHeaderCell>
                                <TableHeaderCell className="w-32 text-right">Action</TableHeaderCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {gradesList.map((grade, index) => {
                                const rangeText = index === 0
                                  ? `${grade.minimum}% and above`
                                  : `${grade.minimum}% to ${gradesList[index - 1]?.minimum - 1}%`
                                return (
                                  <TableRow key={index} isZebra={index % 2 === 1}>
                                    <TableCell className="text-center font-bold text-slate-500">{index + 1}</TableCell>
                                    <TableCell>
                                      <Input
                                        aria-label={`Grade ${index + 1} name`}
                                        value={grade.grade}
                                        onChange={(e) =>
                                          update(
                                            'grades',
                                            gradesList.map((item, row) => (row === index ? { ...item, grade: e.target.value } : item))
                                          )
                                        }
                                      />
                                    </TableCell>
                                    <TableCell>
                                      <NumberField
                                        aria-label={`Grade ${grade.grade || index + 1} minimum percentage`}
                                        allowDecimal={false}
                                        min={0}
                                        max={100}
                                        suffix="%"
                                        value={grade.minimum}
                                        onChange={(e) =>
                                          update(
                                            'grades',
                                            gradesList.map((item, row) =>
                                              row === index ? { ...item, minimum: Number(e.target.value || 0) } : item
                                            )
                                          )
                                        }
                                      />
                                    </TableCell>
                                    <TableCell className="font-mono text-xs font-semibold text-slate-600">
                                      {rangeText}
                                    </TableCell>
                                    <TableCell className="text-right">
                                      <Button
                                        type="button"
                                        variant="danger"
                                        size="sm"
                                        icon={Trash2}
                                        disabled={gradesList.length <= 2}
                                        onClick={() => {
                                          if (gradesList.length <= 2) return
                                          update('grades', gradesList.filter((_, row) => row !== index))
                                        }}
                                      >
                                        Remove
                                      </Button>
                                    </TableCell>
                                  </TableRow>
                                )
                              })}
                            </TableBody>
                          </DataTable>
                        </>
                      )
                    })()}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 pt-2">
                      <NumberField
                        label="Overall pass percentage"
                        suffix="%"
                        min={0}
                        max={100}
                        allowDecimal={false}
                        value={draft.passPercentage ?? 33}
                        onChange={(e) => update('passPercentage', Number(e.target.value || 0))}
                        helperText="Minimum overall percentage required to pass examination (default: 33%)."
                      />
                      <NumberField
                        label="Default subject pass marks"
                        suffix="%"
                        min={0}
                        max={100}
                        allowDecimal={false}
                        value={draft.subjectPassPercentage ?? 33}
                        onChange={(e) => update('subjectPassPercentage', Number(e.target.value || 0))}
                        helperText="% of each subject's total (default 33; individual subjects can be overridden in the subject table)."
                      />
                      <Input
                        label="Term names (comma-separated)"
                        value={draft.termNames.join(', ')}
                        onChange={(e) => update('termNames', e.target.value.split(',').map((name) => name.trim()).filter(Boolean))}
                        helperText="Names of examination terms throughout the academic session."
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                      <Select
                        label="Absent subject counts as"
                        value={draft.absentRule}
                        onChange={(e) => update('absentRule', e.target.value)}
                        options={[
                          { value: 'zero', label: '0 marks (included in total)' },
                          { value: 'excluded', label: 'Excluded from total' },
                        ]}
                      />
                      <div className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between">
                        <div className="space-y-0.5">
                          <span className="text-xs font-bold text-slate-700 block">Failed students get a class position</span>
                          <span className="text-[11px] text-slate-500 block">If OFF, failed students show &apos;-&apos; as their position.</span>
                        </div>
                        <Switch
                          label="Failed students get a class position"
                          checked={Boolean(draft.failedStudentsGetPosition)}
                          onChange={(checked) => update('failedStudentsGetPosition', checked)}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {section === 'Numbering' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <Select
                    label="Reg. No. format"
                    value={draft.regNoFormat}
                    onChange={(e) => {
                      const nextFormat = e.target.value
                      setDraft((current) => ({
                        ...current,
                        regNoFormat: nextFormat,
                        numberingPrefix: nextFormat === 'year2-serial3' ? '' : (current.numberingPrefix || 'A'),
                      }))
                    }}
                    options={[
                      { value: 'prefix-year2-serial3', label: 'Alphanumeric: A + Year prefix + 3-digit serial (e.g. A26001)' },
                      { value: 'year2-serial3', label: 'Numeric: Year prefix + 3-digit serial (e.g. 26001)' },
                    ]}
                  />
                  <Input
                    label="Reg. No. prefix"
                    value={draft.regNoFormat === 'year2-serial3' ? '' : (draft.numberingPrefix ?? 'A')}
                    disabled={draft.regNoFormat === 'year2-serial3'}
                    onChange={(e) => update('numberingPrefix', e.target.value)}
                    helperText={draft.regNoFormat === 'year2-serial3' ? 'Switch Reg. No. format to Alphanumeric to use a prefix' : 'Letter prefix for registration numbers (default: A)'}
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
                    min={1}
                    max={1000000}
                    allowDecimal={false}
                    onChange={(e) => update('receiptCounter', Number(e.target.value || 1))}
                    helperText="Auto-increments with each generated bill"
                  />
                </div>
              )}

              {section === 'Printing' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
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
                      id="input-fee-due-date-day"
                      label="Fee due date (day of every month)"
                      value={draft.dueDateDay ?? 18}
                      min={1}
                      max={31}
                      allowDecimal={false}
                      required
                      onChange={(e) => update('dueDateDay', e.target.value === '' ? '' : Number(e.target.value))}
                      helperText={`Fees are due on ${draft.dueDateDay || 18} of every month, for example ${calculateDueDate(draft.dueDateDay || 18, new Date())}.`}
                    />
                  </div>

                  <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                    <Switch
                      label="Show Urdu note on fee slips"
                      checked={draft.showUrduSlipNote}
                      onChange={(checked) => update('showUrduSlipNote', checked)}
                    />
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="urdu-slip-note-textarea" className="text-xs md:text-sm font-bold text-slate-700">Urdu slip note text</label>
                      <textarea
                        id="urdu-slip-note-textarea"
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
                    <div className="p-5 bg-white border border-slate-200 rounded-2xl shadow-sm space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h4 className="text-base font-extrabold text-slate-900">User Accounts & Access</h4>
                          <p className="text-xs text-slate-500">Manage administrator and owner accounts authorized to access the system.</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={RefreshCw}
                            loading={usersLoading}
                            onClick={refreshUsers}
                          >
                            Refresh
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            icon={Plus}
                            onClick={() => {
                              setUserModalError('')
                              setNewUserForm({ name: '', role: 'Admin', password: '', confirmPassword: '' })
                              setShowAddUserModal(true)
                            }}
                          >
                            Add User
                          </Button>
                        </div>
                      </div>

                      {usersError && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 font-semibold">
                          <span>{usersError}</span>
                          <Button variant="secondary" size="sm" onClick={refreshUsers}>Retry</Button>
                        </div>
                      )}

                      {!usersLoading && !usersError && !usersList.some((u) => u.role === 'Admin' && u.active !== false) && (
                        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="text-xs text-amber-900">
                            <strong>No Admin account exists yet.</strong> Create an Admin account here for daily school tasks (fee collection, admissions, and marks).
                          </div>
                          <Button
                            variant="primary"
                            size="sm"
                            icon={Plus}
                            onClick={() => {
                              setUserModalError('')
                              setNewUserForm({ name: '', role: 'Admin', password: '', confirmPassword: '' })
                              setShowAddUserModal(true)
                            }}
                          >
                            Create Admin Account
                          </Button>
                        </div>
                      )}

                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Person Name</th>
                              <th>Role</th>
                              <th>Account Status</th>
                              <th>Last Sign In</th>
                              <th className="text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {usersList.map((u) => (
                              <tr key={u.id}>
                                <td>
                                  <div className="flex items-center gap-2.5">
                                    <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 font-bold flex items-center justify-center text-xs">
                                      {u.name?.charAt(0) || 'U'}
                                    </div>
                                    <div>
                                      <span className="font-bold text-slate-800 block text-sm">{u.name}</span>
                                      <span className="text-[11px] text-slate-400 block font-mono">ID: {u.id}</span>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <Badge variant={u.role === 'Owner' ? 'blue' : 'neutral'} className="font-bold">
                                    {u.role}
                                  </Badge>
                                </td>
                                <td>
                                  {u.active ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                      <UserCheck size={12} /> Active
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                      Deactivated
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <span className="text-xs text-slate-600">
                                    {u.lastLogin ? new Date(u.lastLogin).toLocaleString() : 'Never'}
                                  </span>
                                </td>
                                <td className="text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setUserModalError('')
                                        setEditingUser(u)
                                        setEditingName(u.name || '')
                                        setEditingRole(u.role || 'Admin')
                                      }}
                                    >
                                      Edit
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => {
                                        setUserModalError('')
                                        setResetPasswordUser(u)
                                        setNewResetPassword('')
                                        setResetShowPassword(false)
                                      }}
                                    >
                                      Reset Password
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() => handleToggleUserActive(u)}
                                    >
                                      {u.active ? 'Deactivate' : 'Activate'}
                                    </Button>
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      onClick={() => handleRemoveUser(u)}
                                    >
                                      Remove
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Add User Modal */}
                  {showAddUserModal && (
                    <div className="modal-overlay" onMouseDown={(e) => !userModalBusy && e.target === e.currentTarget && setShowAddUserModal(false)}>
                      <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
                        <div className="flex items-center justify-between">
                          <h3 className="text-lg font-bold text-slate-900">Add User Account</h3>
                          <button type="button" className="icon-button" disabled={userModalBusy} onClick={() => setShowAddUserModal(false)}><X size={18} /></button>
                        </div>
                        <form onSubmit={handleAddUser} className="space-y-3">
                          <Input
                            label="Person Full Name"
                            value={newUserForm.name}
                            onChange={(e) => { setUserModalError(''); setNewUserForm((curr) => ({ ...curr, name: e.target.value })) }}
                            placeholder="e.g. Farhan Ali"
                            required
                          />
                          <Select
                            label="Role"
                            value={newUserForm.role}
                            onChange={(e) => setNewUserForm((curr) => ({ ...curr, role: e.target.value }))}
                            options={[
                              { value: 'Admin', label: 'Admin (Daily school tasks)' },
                              { value: 'Owner', label: 'Owner (Full system access)' },
                            ]}
                          />
                          <Input
                            type="password"
                            label="Initial Password"
                            value={newUserForm.password}
                            onChange={(e) => { setUserModalError(''); setNewUserForm((curr) => ({ ...curr, password: e.target.value })) }}
                            placeholder="Min 6 characters"
                            required
                          />
                          <Input
                            type="password"
                            label="Confirm Password"
                            value={newUserForm.confirmPassword}
                            onChange={(e) => { setUserModalError(''); setNewUserForm((curr) => ({ ...curr, confirmPassword: e.target.value })) }}
                            required
                          />
                          {userModalError && (
                            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800" role="alert">
                              {userModalError}
                            </div>
                          )}
                          <div className="flex justify-end gap-2 pt-2">
                            <Button variant="secondary" disabled={userModalBusy} onClick={() => setShowAddUserModal(false)}>Cancel</Button>
                            <Button variant="primary" type="submit" loading={userModalBusy}>Create User</Button>
                          </div>
                        </form>
                      </div>
                    </div>
                  )}

                  {/* Edit Name and Role Modal */}
                  {editingUser && (
                    <div className="modal-overlay" onMouseDown={(e) => !userModalBusy && e.target === e.currentTarget && setEditingUser(null)}>
                      <div className="modal-card max-w-sm p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-bold text-slate-900">Edit User</h3>
                          <button type="button" className="icon-button" disabled={userModalBusy} onClick={() => setEditingUser(null)}><X size={18} /></button>
                        </div>
                        <form onSubmit={handleSaveUserName} className="space-y-3">
                          <Input
                            label="Display Name"
                            value={editingName}
                            onChange={(e) => { setUserModalError(''); setEditingName(e.target.value) }}
                            required
                          />
                          <Select
                            label="Role"
                            value={editingRole}
                            onChange={(e) => { setUserModalError(''); setEditingRole(e.target.value) }}
                            options={[
                              { value: 'Admin', label: 'Admin' },
                              { value: 'Owner', label: 'Owner' },
                            ]}
                          />
                          {userModalError && (
                            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800" role="alert">
                              {userModalError}
                            </div>
                          )}
                          <div className="flex justify-end gap-2 pt-2">
                            <Button variant="secondary" disabled={userModalBusy} onClick={() => setEditingUser(null)}>Cancel</Button>
                            <Button variant="primary" type="submit" loading={userModalBusy}>Save Changes</Button>
                          </div>
                        </form>
                      </div>
                    </div>
                  )}

                  {/* Reset Password Modal */}
                  {resetPasswordUser && (
                    <div className="modal-overlay" onMouseDown={(e) => !userModalBusy && e.target === e.currentTarget && setResetPasswordUser(null)}>
                      <div className="modal-card max-w-sm p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
                        <div className="flex items-center justify-between">
                          <h3 className="text-base font-bold text-slate-900">Reset Password for {resetPasswordUser.name}</h3>
                          <button type="button" className="icon-button" disabled={userModalBusy} onClick={() => setResetPasswordUser(null)}><X size={18} /></button>
                        </div>
                        <form onSubmit={handleResetPassword} className="space-y-3">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label htmlFor="reset-user-password-input" className="text-xs font-bold text-slate-700">New Password</label>
                              <button
                                type="button"
                                className="text-[11px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1"
                                onClick={() => setResetShowPassword((v) => !v)}
                              >
                                {resetShowPassword ? <EyeOff size={12} /> : <Eye size={12} />}
                                {resetShowPassword ? 'Hide' : 'Show'}
                              </button>
                            </div>
                            <input
                              id="reset-user-password-input"
                              type={resetShowPassword ? 'text' : 'password'}
                              value={newResetPassword}
                              onChange={(e) => { setUserModalError(''); setNewResetPassword(e.target.value) }}
                              placeholder="Min 6 characters"
                              className="w-full h-11 px-3.5 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                              required
                            />
                          </div>
                          <p className="text-xs text-slate-500">As School Owner, you can directly set a new password without needing the current password.</p>
                          {userModalError && (
                            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800" role="alert">
                              {userModalError}
                            </div>
                          )}
                          <div className="flex justify-end gap-2 pt-2">
                            <Button variant="secondary" disabled={userModalBusy} onClick={() => setResetPasswordUser(null)}>Cancel</Button>
                            <Button variant="primary" type="submit" loading={userModalBusy}>Update Password</Button>
                          </div>
                        </form>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {(isOwner ? ['Owner', 'Admin'] : ['Admin']).map((targetRole) => {
                      const adminAccounts = usersList.filter((u) => u.role === 'Admin')
                      const adminMissing = targetRole === 'Admin' && isOwner && !usersLoading && !usersError && adminAccounts.length === 0
                      const cardFb = passwordFeedback[targetRole]
                      return (
                        <div key={targetRole} className="p-5 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-4">
                          <div className="flex items-center gap-2">
                            <Key size={18} className="text-slate-600" />
                            <h4 className="text-sm font-extrabold text-slate-900">Change {targetRole} Password</h4>
                          </div>
                          {adminMissing ? (
                            <div className="space-y-3">
                              <p className="text-xs text-slate-600">No Admin account has been created yet. Create an Admin account first so they can sign in.</p>
                              <Button
                                variant="primary"
                                icon={Plus}
                                onClick={() => {
                                  setUserModalError('')
                                  setNewUserForm({ name: '', role: 'Admin', password: '', confirmPassword: '' })
                                  setShowAddUserModal(true)
                                }}
                              >
                                Create Admin Account
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {targetRole === 'Admin' && isOwner && adminAccounts.length > 1 && (
                                <Select
                                  label="Select Admin account"
                                  value={selectedAdminUserId}
                                  onChange={(e) => setSelectedAdminUserId(e.target.value)}
                                  options={adminAccounts.map((a) => ({ value: String(a.id), label: `${a.name}${a.active ? '' : ' (Deactivated)'}` }))}
                                />
                              )}
                              {targetRole === role && (
                                <Input
                                  type="password"
                                  label="Current password"
                                  autoComplete="current-password"
                                  value={passwordDraft[targetRole]?.currentPassword || ''}
                                  onChange={(e) => {
                                    setPasswordFeedback((curr) => ({ ...curr, [targetRole]: null }))
                                    setPasswordDraft((curr) => ({
                                      ...curr,
                                      [targetRole]: { ...curr[targetRole], currentPassword: e.target.value },
                                    }))
                                  }}
                                />
                              )}
                              <Input
                                type="password"
                                label="New password"
                                autoComplete="new-password"
                                value={passwordDraft[targetRole]?.newPassword || ''}
                                onChange={(e) => {
                                  setPasswordFeedback((curr) => ({ ...curr, [targetRole]: null }))
                                  setPasswordDraft((curr) => ({
                                    ...curr,
                                    [targetRole]: { ...curr[targetRole], newPassword: e.target.value },
                                  }))
                                }}
                              />
                              <Input
                                type="password"
                                label="Confirm new password"
                                autoComplete="new-password"
                                value={passwordDraft[targetRole]?.confirmPassword || ''}
                                onChange={(e) => {
                                  setPasswordFeedback((curr) => ({ ...curr, [targetRole]: null }))
                                  setPasswordDraft((curr) => ({
                                    ...curr,
                                    [targetRole]: { ...curr[targetRole], confirmPassword: e.target.value },
                                  }))
                                }}
                              />
                              {cardFb && (
                                <div
                                  className={`p-2.5 rounded-xl border text-xs font-semibold ${cardFb.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}
                                  role={cardFb.type === 'error' ? 'alert' : 'status'}
                                >
                                  {cardFb.text}
                                </div>
                              )}
                              <Button
                                variant="secondary"
                                loading={Boolean(passwordBusy[targetRole])}
                                onClick={() => savePassword(targetRole)}
                              >
                                Update {targetRole} Password
                              </Button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {role === 'Owner' && (
                    <div className="p-4 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="space-y-0.5">
                          <span className="text-sm font-bold text-slate-800 block">Remember me on this computer</span>
                          <span className="text-xs text-slate-500 block">
                            Keep sign-in session in browser localStorage. OFF by default (asks for login whenever browser is reopened).
                          </span>
                        </div>
                        <Switch
                          label="Remember me on this computer"
                          checked={Boolean(draft.rememberMe)}
                          onChange={(checked) => {
                            update('rememberMe', checked)
                            setRememberMeEnabled(checked)
                          }}
                        />
                      </div>

                      <div className="pt-3 border-t border-slate-200/60 max-w-xs">
                        <NumberField
                          id="inactivity-timeout-input"
                          label="Inactivity Timeout (minutes)"
                          min={5}
                          max={1440}
                          allowDecimal={false}
                          value={draft.sessionTimeoutMinutes ?? 60}
                          onChange={(e) => update('sessionTimeoutMinutes', Math.max(5, Number(e.target.value || 60)))}
                          helperText="Signs out automatically after this many minutes of user inactivity (default: 60)."
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {section === 'Backup' && (
                <div className="space-y-5">
                  <div className={`p-4 rounded-2xl border flex items-start gap-3 ${import.meta.env.VITE_DATA_MODE === 'sheets' ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950' : 'bg-slate-50 border-slate-200 text-slate-800'}`}>
                    <Database size={18} className="shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1">
                      <strong className="text-sm block">
                        {import.meta.env.VITE_DATA_MODE === 'sheets'
                          ? 'Active Database: Single School Google Sheet (Live Sync)'
                          : 'Active Database: Browser Local Storage'}
                      </strong>
                      <p className="opacity-85">
                        {import.meta.env.VITE_DATA_MODE === 'sheets'
                          ? 'Every student edit, even a Rs. 10 partial fee payment, receipt entry, exam mark, and full Activity History audit log writes directly to your single connected School Google Sheet.'
                          : 'Changes are currently stored on this device. Set VITE_DATA_MODE=sheets and VITE_APPS_SCRIPT_URL to save live across all devices in your School Google Sheet.'}
                      </p>
                    </div>
                  </div>
                  {backupFeedback && (
                    <div
                      className={`p-3 rounded-xl border text-xs font-semibold ${backupFeedback.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}
                      role={backupFeedback.type === 'error' ? 'alert' : 'status'}
                    >
                      {backupFeedback.text}
                    </div>
                  )}
                  {import.meta.env.VITE_DATA_MODE === 'sheets' && isOwner && (
                    <div className="p-5 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-3">
                      <h4 className="text-sm font-extrabold text-emerald-950">School Google Drive Backup</h4>
                      <p className="text-xs text-emerald-800">
                        Save a complete timestamped snapshot copy directly into the <strong>AMS School Backups</strong> folder in your School Google Account Drive.
                      </p>
                      <Button
                        variant="primary"
                        icon={Database}
                        onClick={async () => {
                          setBackupFeedback(null)
                          try {
                            const res = await dataAdapter.backupNow()
                            await refresh()
                            const msg = `Backup saved in School Google Drive (${res?.folderName || 'AMS School Backups'}).`
                            setBackupFeedback({ type: 'success', text: msg })
                            flash(msg)
                          } catch (err) {
                            setBackupFeedback({ type: 'error', text: err.message || 'Google Drive backup failed.' })
                          }
                        }}
                      >
                        Save Backup to School Google Drive
                      </Button>
                    </div>
                  )}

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
                      <label htmlFor="restore-file-input" className="sr-only">Restore backup file</label>
                      <input
                        id="restore-file-input"
                        aria-label="Restore system backup file"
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
                            loading={saving}
                            onClick={save}
                          >
                            Restore Archive ({restoreFile.name})
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {isOwner && (
                    <div className="p-5 bg-amber-50/60 border border-amber-300 rounded-2xl space-y-3">
                      <div className="flex items-center gap-2">
                        <AlertTriangle size={18} className="text-amber-700" />
                        <h4 className="text-sm font-extrabold text-amber-900">Reset to demo data (Owner Only)</h4>
                      </div>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        <strong>Warning:</strong> This will reset all students, fee rates, bills and results back to the original demo dataset. Your current changes will be lost.
                      </p>
                      <Button
                        variant="danger"
                        icon={RotateCcw}
                        loading={resettingDemo}
                        onClick={() => {
                          setBackupFeedback(null)
                          setConfirmDialog({
                            title: 'Reset School Data to Demo Dataset?',
                            message: 'This will reset all students, fee rates, bills and results back to the original demo dataset. Your current changes will be lost.',
                            confirmLabel: 'Reset to Demo Data',
                            variant: 'danger',
                            onConfirm: async () => {
                              setResettingDemo(true)
                              try {
                                await dataAdapter.resetToDemoData(username || role || 'Owner', role)
                                await refresh()
                                const msg = 'All school data has been reset to the original demo dataset.'
                                setBackupFeedback({ type: 'success', text: msg })
                                flash(msg)
                              } catch (err) {
                                setBackupFeedback({ type: 'error', text: err?.message || 'Could not reset database.' })
                              } finally {
                                setResettingDemo(false)
                              }
                            },
                          })
                        }}
                      >
                        Reset to demo data
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>

            {!(section === 'Users and security' && !isOwner) && (
              <CardFooter className="sticky bottom-0 z-10 bg-white/95 backdrop-blur-sm border-t border-slate-200/90 py-3.5 px-6 -mx-6 -mb-6 rounded-b-2xl shadow-[0_-4px_16px_rgba(0,0,0,0.06)] flex items-center justify-between gap-3">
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
            )}
          </Card>
        </div>
      </div>

      {showAddClassModal && (
        <div className="modal-overlay" style={{ zIndex: 75 }} onMouseDown={(e) => e.target === e.currentTarget && setShowAddClassModal(false)}>
          <div className="modal-card max-w-sm p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Add New Class</h3>
              <button type="button" className="icon-button" onClick={() => setShowAddClassModal(false)}><X size={18} /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const trimmed = newClassName.trim()
                if (!trimmed) {
                  setAddClassError('Enter a class name.')
                  return
                }
                if (classOrder.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
                  setAddClassError(`Class "${trimmed}" already exists.`)
                  return
                }
                update('classOrder', [...classOrder, trimmed])
                setShowAddClassModal(false)
                setNewClassName('')
                setAddClassError('')
                flash(`Added "${trimmed}". Click Save Settings to apply.`)
              }}
              className="space-y-3"
            >
              <Input
                label="Class name"
                placeholder="e.g. Prep or Montessori"
                value={newClassName}
                onChange={(e) => { setAddClassError(''); setNewClassName(e.target.value) }}
                autoFocus
                required
              />
              {addClassError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800" role="alert">
                  {addClassError}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="secondary" onClick={() => setShowAddClassModal(false)}>Cancel</Button>
                <Button variant="primary" type="submit">Add Class</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDialog && (
        <div className="modal-overlay" style={{ zIndex: 75 }} onMouseDown={(e) => !confirmBusy && e.target === e.currentTarget && setConfirmDialog(null)}>
          <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${confirmDialog.variant === 'danger' ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}`}>
                <AlertTriangle size={20} />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-slate-900">{confirmDialog.title}</h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{confirmDialog.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" disabled={confirmBusy} onClick={() => setConfirmDialog(null)}>Cancel</Button>
              <Button
                variant={confirmDialog.variant === 'danger' ? 'danger' : 'primary'}
                loading={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true)
                  try {
                    await confirmDialog.onConfirm?.()
                  } finally {
                    setConfirmBusy(false)
                    setConfirmDialog(null)
                  }
                }}
              >
                {confirmDialog.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const IMPORT_MAPPING_FIELDS = [
  ['name', 'Student Name *'],
  ['fatherName', 'Father Name'],
  ['regNo', 'Reg. No.'],
  ['className', 'Class'],
  ['nextClass', 'Next / Promoted Class'],
  ['sex', 'Gender / Sex'],
  ['familyId', 'Family ID'],
  ['rollNo', 'Roll No.'],
  ['monthlyFee', 'Monthly Tuition / Fee'],
  ['discountPercent', 'Discount / %'],
  ['discountAmount', 'Discount Amount'],
  ['finalFee', 'Final Fee'],
  ['previousYearArrears', 'Prv Year Arrs'],
  ['nextYearArrears', 'Next Year Arrs'],
  ['arrears', 'Arrears'],
  ['received', 'Received'],
  ['status', 'Enrolment Status'],
  ['exemptionStatus', 'Fee Exemption / No Fee'],
]

export function ImportPage({
  state = null, classes = [],
  importType, setImportType,
  importTerm, setImportTerm,
  imported, errors, inspection = null, selectedSheet = '', mapping = {}, sheetConfig = {}, importScope = 'auto', importProgress = { percent: 0, stageText: '', current: 0, total: 0, status: 'idle' }, onReparse, onReparseFull,
  resultImported, resultInspection, selectedResultSheet, onReparseResult,
  onFile, onImport, onImportResults, onClearResults, onFixFamilies, onFixConflicts,
  duplicateMode = 'overwrite', setDuplicateMode,
  onRemoveWorkbookDuplicates, onRemoveExistingDuplicates,
  importing = false, importError = ''
}) {
  const isResultMode = importType === 'result'
  const sheetNames = isResultMode ? (resultInspection?.sheetNames || []) : (inspection?.sheetNames || [])
  const activeSheet = isResultMode 
    ? (selectedResultSheet || resultImported?.meta?.sheetName || sheetNames[0] || '')
    : (selectedSheet || imported?.meta?.sheetName || sheetNames[0] || '')

  const availableClasses = (classes || []).filter((c) => c !== 'All Classes')
  const [templateClass, setTemplateClass] = useState(availableClasses[0] || 'Class 1')

  const targetClassStudents = (state?.students || []).filter(
    (s) => s.status !== 'Passed' && (templateClass === 'All Classes' || s.className === templateClass)
  )
  const defaultSubs = [
    { subject: 'English', maxWritten: 100, maxOral: 50 },
    { subject: 'Mathematics', maxWritten: 100, maxOral: 50 },
    { subject: 'Urdu', maxWritten: 100, maxOral: 50 },
    { subject: 'Islamic Studies', maxWritten: 100, maxOral: 50 },
    { subject: 'Science', maxWritten: 100, maxOral: 50 },
    { subject: 'Social Studies', maxWritten: 100, maxOral: 50 },
  ]
  const targetClassSubjects = templateClass === 'All Classes'
    ? defaultSubs
    : (state?.settings?.subjectsByClass?.[templateClass] || defaultSubs)

  const headers = inspection?.sheetsMeta?.[activeSheet]?.headers || imported?.meta?.headers || []
  const currentMapping = Object.keys(mapping || {}).length ? mapping : (imported?.meta?.mapping || {})
  const hasFamilyErrors = (errors || []).some((error) => error.message === 'Family ID is missing.')
  const hasDuplicateErrors = (errors || []).some((error) => /appears more than once\./i.test(error.message))

  const existingIdSet = useMemo(() => new Set(
    (state?.students || []).map((s) => String(s.regNo || s.id || '').trim()).filter(Boolean)
  ), [state?.students])

  const workbookRegCounts = useMemo(() => {
    const counts = new Map()
    for (const s of imported?.students || []) {
      const reg = String(s.regNo || s.id || '').trim()
      if (reg) counts.set(reg, (counts.get(reg) || 0) + 1)
    }
    return counts
  }, [imported?.students])

  const existingMatches = useMemo(() => (
    (imported?.students || []).filter((s) => existingIdSet.has(String(s.regNo || s.id || '').trim()))
  ), [imported?.students, existingIdSet])

  const newRecords = useMemo(() => (
    (imported?.students || []).filter((s) => !existingIdSet.has(String(s.regNo || s.id || '').trim()))
  ), [imported?.students, existingIdSet])

  const effectiveImportCount = existingMatches.length > 0 && duplicateMode === 'skip'
    ? newRecords.length
    : (imported?.students?.length || 0)

  const activeSheetConfig = Object.keys(sheetConfig || {}).length
    ? sheetConfig
    : (imported?.meta?.sheetConfig || {})
  const isMultiSheet = Boolean(imported?.meta?.isMultiSheetImport || Object.keys(activeSheetConfig).length > 1)
  const familyConflicts = imported?.familyConflicts || []
  const conflictFamilyIdSet = useMemo(
    () => new Set(familyConflicts.map((c) => c.familyId)),
    [familyConflicts],
  )
  const multiSheetBillsCount = imported?.bills?.length || 0
  const multiSheetPaymentsCount = imported?.payments?.length || 0
  const multiSheetMarksCount = imported?.marks?.length || 0
  const multiSheetMonths = imported?.meta?.monthsDetected || []
  const multiSheetTerms = imported?.meta?.termsDetected || []
  const hasAnyImportableData = effectiveImportCount > 0 || ((imported?.students?.length || 0) === 0 && (multiSheetBillsCount > 0 || multiSheetMarksCount > 0))

  return (
    <section className="panel import-panel space-y-5">
      <div className="import-illustration"><div><Upload size={28} /></div></div>
      <div>
        <h2>Bring your Excel register along</h2>
        <p>Choose what you want to import: Fee Register & Student records or Examination Results for a specific term.</p>
      </div>

      {/* Import Type Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-100 p-1.5 rounded-2xl">
        <button
          type="button"
          onClick={() => setImportType('fee')}
          className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold transition-all flex items-center justify-center gap-2 ${
            !isResultMode ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users size={16} /> Fee Register & Students
        </button>
        <button
          type="button"
          onClick={() => setImportType('result')}
          className={`py-2.5 px-4 rounded-xl text-xs sm:text-sm font-extrabold transition-all flex items-center justify-center gap-2 ${
            isResultMode ? 'bg-white text-blue-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Award size={16} /> Examination Results
        </button>
      </div>

      {isResultMode && (
        <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-3">
          <label className="flex flex-col gap-1.5 text-xs font-bold text-blue-950">
            Select Examination Term
            <select
              aria-label="Examination Term"
              className="h-10 px-3 rounded-xl border border-blue-300 bg-white text-sm font-bold text-slate-900 shadow-sm"
              value={importTerm}
              onChange={(e) => {
                setImportTerm(e.target.value)
                if (resultImported) {
                  onReparseResult?.({ term: e.target.value })
                }
              }}
            >
              <option value="First Term">First Term</option>
              <option value="Mid Term">Mid Term</option>
              <option value="Final Term">Final Term</option>
            </select>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-blue-900 font-medium">
              Importing exam results will update student marks for <strong>{importTerm}</strong>. Existing results for this term will be replaced.
            </p>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Are you sure you want to clear all exam marks for ${importTerm}?`)) {
                  onClearResults?.(importTerm)
                }
              }}
              className="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-900 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5"
            >
              <Trash2 size={13} /> Clear {importTerm} Marks
            </button>
          </div>
        </div>
      )}

      {/* Class Result Excel Template Generator Card */}
      {isResultMode && (
        <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="text-emerald-600" size={20} />
              <h3 className="text-sm font-bold text-slate-800">Download Class Marks Excel Template (.xlsx)</h3>
            </div>
            <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              Genuine Excel Sheet (.xlsx)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <label className="flex flex-col gap-1 text-xs font-bold text-slate-700">
              Select Class for Template
              <select
                aria-label="Select Class for Template"
                className="h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-800 shadow-sm"
                value={templateClass}
                onChange={(e) => setTemplateClass(e.target.value)}
              >
                <option value="All Classes">All Classes</option>
                {availableClasses.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => downloadClassResultExcel({ state, className: templateClass, term: importTerm })}
              className="h-10 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 shadow-sm"
            >
              <Download size={16} /> Download {templateClass} Result Sheet (.xlsx)
            </button>
          </div>

          {/* Clear message / Class stats box */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 font-extrabold text-slate-800">
              <span>Class: <span className="text-blue-700">{templateClass}</span></span>
              <span>Total Students: <span className="text-blue-700">{targetClassStudents.length} enrolled students</span></span>
              <span>Total Subjects: <span className="text-blue-700">{targetClassSubjects.length} subjects</span></span>
            </div>
            <p className="text-[11px] text-slate-600 font-medium">
              <strong>Configured Subjects ({targetClassSubjects.length}):</strong> {targetClassSubjects.map(s => `${s.subject} (${s.maxWritten}W${s.maxOral ? `+${s.maxOral}O` : ''})`).join(', ')}
            </p>
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-[11px] font-medium leading-relaxed">
              💡 <strong>Zaroori Hidayat:</strong> Is Excel file mein sirf har student ke Written aur Oral marks enter karein. Aap mazeed naye subjects ke columns bhi add kar sakti hain. <strong>Total Marks, Percentage (%), Grade aur Class Position</strong> system upload hone ke baad khud bakhud calculate karega!
            </div>
          </div>
        </div>
      )}

      <label className="upload-zone">
        <Upload size={20} />
        <span>
          <strong>Choose an Excel workbook ({isResultMode ? 'Result Gazette' : 'Fee Register'})</strong>
          <small>.xlsx, .xls, or .csv format · Works with standard or custom school sheets</small>
        </span>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => onFile(event.target.files?.[0])} />
      </label>

      {/* Result Mode Preview */}
      {isResultMode && resultImported && (
        <div className="import-preview space-y-4">
          <div className="preview-toolbar">
            <strong>Preview: {resultImported.marks.length} exam marks found for {importTerm}</strong>
            <span className="success-indicator">Ready to import</span>
          </div>

          {resultInspection && sheetNames.length > 0 && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 min-w-[200px]">
                Worksheet to import
                <select
                  aria-label="Result Worksheet to import"
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                  value={activeSheet}
                  onChange={(e) => onReparseResult?.({ sheetName: e.target.value, term: importTerm })}
                >
                  {sheetNames.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Reg. No.</th>
                  <th>Subject</th>
                  <th>Written</th>
                  <th>Oral</th>
                  <th>Term</th>
                </tr>
              </thead>
              <tbody>
                {resultImported.marks.slice(0, 15).map((m, idx) => (
                  <tr key={idx}>
                    <td>{m.studentId}</td>
                    <td><strong>{m.subject}</strong></td>
                    <td>{m.written} / {m.maxWritten}</td>
                    <td>{m.oral} / {m.maxOral}</td>
                    <td><span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-900">{m.term}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {importing && (
            <div className="p-4 bg-blue-50 border border-blue-300 rounded-2xl space-y-3 shadow-sm">
              <div className="flex items-center justify-between text-xs font-extrabold text-blue-950">
                <span>{importProgress.stageText || 'Importing exam marks...'}</span>
                <span>{importProgress.percent}%</span>
              </div>
              <div className="w-full bg-blue-200 rounded-full h-3 overflow-hidden shadow-inner">
                <div
                  className="bg-blue-600 h-3 rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(5, importProgress.percent)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between text-[11px] font-semibold text-blue-900">
                <span>Processed: <strong>{importProgress.current}</strong> / {importProgress.total} marks</span>
                <span>Please keep this tab open.</span>
              </div>
            </div>
          )}

          {importError && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-bold text-rose-900">
              {importError}
            </div>
          )}

          <button
            type="button"
            className="primary-button import-submit"
            disabled={importing || !resultImported.marks.length}
            onClick={onImportResults}
          >
            {importing ? (
              <>
                <RefreshCw size={17} className="animate-spin" />Importing to server ({importProgress.percent}%)… Please wait
              </>
            ) : (
              <>
                <CheckCircle2 size={17} />Import {resultImported.marks.length} exam marks for {importTerm}
              </>
            )}
          </button>
        </div>
      )}

      {/* Fee / Student Mode Preview */}
      {!isResultMode && imported && (
        <div className="import-preview space-y-4">
          <div className="preview-toolbar">
            <div className="flex flex-wrap items-center gap-2">
              <strong>Preview: {imported.students.length} students found</strong>
              {(() => {
                const inactiveCount = (imported.students || []).filter((s) => (s.status || 'Active') !== 'Active').length
                if (inactiveCount > 0) {
                  const activeCount = imported.students.length - inactiveCount
                  return (
                    <span className="text-xs font-semibold text-slate-600">
                      ({activeCount} active · {inactiveCount} left/passed out)
                    </span>
                  )
                }
                return null
              })()}
              {isMultiSheet && (multiSheetBillsCount > 0 || multiSheetMarksCount > 0) && (
                <span className="text-xs font-bold text-blue-800">
                  ({multiSheetBillsCount} monthly bills · {multiSheetMarksCount} exam marks)
                </span>
              )}
            </div>
            <span className={errors.length ? 'error-indicator' : 'success-indicator'}>
              {errors.length ? `${errors.length} item${errors.length === 1 ? '' : 's'} need attention` : 'Ready to import'}
            </span>
          </div>

          {imported.meta?.autoGeneratedRegNos && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs font-medium text-blue-900">
              No Registration Number column was found in this sheet, so temporary Reg. Nos. were automatically generated. You can also map an existing column below.
            </div>
          )}

          {isMultiSheet && Object.keys(activeSheetConfig).length > 0 && (
            <div className="p-4 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-blue-950">
                    Multi-Sheet Workbook Detected ({Object.keys(activeSheetConfig).length} tabs in one Excel file)
                  </h4>
                  <p className="text-[11px] font-medium text-blue-900 mt-0.5">
                    {(imported.meta?.importScope || importScope) === IMPORT_SCOPE.ACTIVE_2026
                      ? '2026 Active Integration Mode: imports ONLY active "2026" students (MAR–FEB fees), November "Fee Entry", and "Result Guazette" — excluding historical years (2025/2024/2023) & helper tabs.'
                      : 'Review or adjust what each tab inside your workbook contains. Students, monthly fee history, arrears, fee structure, and class results will all be imported together.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onReparseFull && (
                    <select
                      aria-label="Workbook Integration Scope"
                      className="h-8 px-2.5 rounded-xl border border-blue-300 bg-white text-[11px] font-bold text-blue-950"
                      value={imported.meta?.importScope || (importScope === 'auto' ? IMPORT_SCOPE.ACTIVE_2026 : importScope)}
                      onChange={(e) => {
                        onReparseFull(null, { importScope: e.target.value, resetSheetRoles: true })
                      }}
                    >
                      <option value={IMPORT_SCOPE.ACTIVE_2026}>2026 Active Only (Recommended)</option>
                      <option value={IMPORT_SCOPE.ALL_YEARS}>All Years Archive</option>
                    </select>
                  )}
                  <span className="text-[11px] font-bold bg-white border border-blue-200 text-blue-900 px-2.5 py-1 rounded-full">
                    {multiSheetMonths.length ? `${multiSheetMonths.length} month${multiSheetMonths.length === 1 ? '' : 's'} · ` : ''}
                    {multiSheetTerms.length ? `${multiSheetTerms.join(', ')}` : 'All sheets unified'}
                  </span>
                </div>
              </div>

              {(imported.meta?.excludedSheets?.length > 0 || imported.meta?.excludedInactiveCount > 0) && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] font-semibold text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {imported.meta?.excludedSheets?.length > 0 && (
                      <>Excluded tabs ({imported.meta.excludedSheets.length}): <strong>{imported.meta.excludedSheets.join(', ')}</strong></>
                    )}
                    {imported.meta?.excludedSheets?.length > 0 && imported.meta?.excludedInactiveCount > 0 && ' · '}
                    {imported.meta?.excludedInactiveCount > 0 && (
                      <>{imported.meta.excludedInactiveCount} non-active rows skipped from 2026</>
                    )}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div className="p-2.5 bg-white rounded-xl border border-blue-100">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">Active Students</span>
                  <strong className="text-sm text-slate-900">{imported.students.length}</strong>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-blue-100">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">Unique Families</span>
                  <strong className="text-sm text-slate-900">{imported.meta?.uniqueFamiliesCount ?? new Set(imported.students.map((s) => s.familyId).filter(Boolean)).size}</strong>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-blue-100">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">Monthly Fee / Arrears</span>
                  <strong className="text-sm text-slate-900">{multiSheetBillsCount} bills</strong>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-blue-100">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">Recorded Payments</span>
                  <strong className="text-sm text-slate-900">{multiSheetPaymentsCount}</strong>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-blue-100">
                  <span className="block text-[10px] font-bold uppercase text-slate-500">Exam Marks</span>
                  <strong className="text-sm text-slate-900">{multiSheetMarksCount} marks</strong>
                </div>
              </div>

              <div className="table-wrap bg-white rounded-xl border border-blue-100">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sheet Name</th>
                      <th>Rows</th>
                      <th>Sheet Role</th>
                      <th>Month / Exam Term</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(activeSheetConfig).map(([sName, cfg]) => (
                      <tr key={sName}>
                        <td>
                          <strong>{sName}</strong>
                          {cfg.reason && <div className="text-[10px] text-slate-500">{cfg.reason}</div>}
                        </td>
                        <td>{cfg.rowCount || 0}</td>
                        <td>
                          <select
                            aria-label={`Role for ${sName}`}
                            className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                            value={cfg.role || 'ignore'}
                            onChange={(e) => {
                              const nextRole = e.target.value
                              onReparseFull?.({
                                ...activeSheetConfig,
                                [sName]: { ...cfg, role: nextRole },
                              })
                            }}
                          >
                            <option value="students">Student Register / Entry</option>
                            <option value="fee_history">Monthly Fee / Arrears History</option>
                            <option value="results">Exam Results / Gazette</option>
                            <option value="fee_structure">Fee Structure Rates</option>
                            <option value="ignore">Ignore / Skip</option>
                          </select>
                        </td>
                        <td>
                          {cfg.role === 'fee_history' ? (
                            <input
                              type="text"
                              aria-label={`Month for ${sName}`}
                              placeholder="e.g. October 2026"
                              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 w-36"
                              value={cfg.month || ''}
                              onChange={(e) => {
                                onReparseFull?.({
                                  ...activeSheetConfig,
                                  [sName]: { ...cfg, month: e.target.value },
                                })
                              }}
                            />
                          ) : cfg.role === 'results' ? (
                            <select
                              aria-label={`Term for ${sName}`}
                              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                              value={cfg.term || importTerm}
                              onChange={(e) => {
                                onReparseFull?.({
                                  ...activeSheetConfig,
                                  [sName]: { ...cfg, term: e.target.value },
                                })
                              }}
                            >
                              <option value="First Term">First Term</option>
                              <option value="Mid Term">Mid Term</option>
                              <option value="Final Term">Final Term</option>
                            </select>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {familyConflicts.length > 0 && (
            <div role="alert" className="p-4 bg-rose-50 border border-rose-300 rounded-2xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-rose-950">
                    Father Name / Family ID Protection: {familyConflicts.length} Family ID conflict{familyConflicts.length === 1 ? '' : 's'} detected
                  </h4>
                  <p className="text-[11px] font-medium text-rose-900 mt-0.5">
                    These Family IDs are shared with a different Father Name in the register or file. Fix them before importing so another family’s Father Name is never overwritten.
                  </p>
                </div>
                {onFixConflicts && (
                  <button type="button" className="secondary-button" onClick={onFixConflicts}>
                    Fix Family ID conflicts automatically
                  </button>
                )}
              </div>
              <div className="space-y-1 text-[11px] text-rose-950">
                {familyConflicts.slice(0, 6).map((c) => (
                  <div key={c.familyId}>
                    <strong>{c.familyId}:</strong> {c.fathers.join(' vs ')}
                  </div>
                ))}
                {familyConflicts.length > 6 && (
                  <div><strong>+{familyConflicts.length - 6} more Family ID conflicts</strong></div>
                )}
              </div>
            </div>
          )}

          {inspection && sheetNames.length > 0 && (!isMultiSheet || headers.length > 0) && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              {!isMultiSheet && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex flex-col gap-1 text-xs font-bold text-slate-700 min-w-[200px]">
                      Worksheet to import
                      <select
                        aria-label="Worksheet to import"
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm font-semibold"
                        value={activeSheet}
                        onChange={(e) => onReparse?.({ sheetName: e.target.value })}
                      >
                        {inspection.candidateStudentSheets?.length > 1 && (
                          <option value="__ALL__">
                            All Class Sheets Combined ({inspection.candidateStudentSheets.length} sheets, {inspection.combinedRowCount || 0} rows)
                          </option>
                        )}
                        {sheetNames.map((name) => (
                          <option key={name} value={name}>
                            {name} ({inspection.sheetsMeta?.[name]?.rowCount || 0} rows)
                          </option>
                        ))}
                      </select>
                    </label>
                    {imported.meta?.isStandardTemplate && (
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                        Standard AMS Template Detected
                      </span>
                    )}
                  </div>

                  {activeSheet === '__ALL__' && imported.meta?.includedSheets?.length > 1 && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] font-semibold text-emerald-900">
                      Combined {imported.meta.includedSheets.length} sheets: {imported.meta.includedSheets.map((s) => `${s} (${inspection.sheetsMeta?.[s]?.rowCount || 0})`).join(', ')}
                    </div>
                  )}

                  {activeSheet !== '__ALL__' && inspection.candidateStudentSheets?.length > 1 && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] font-semibold text-amber-900 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        This Excel file has {inspection.candidateStudentSheets.length} student sheets ({inspection.combinedRowCount} total rows). You are currently viewing only <strong>{activeSheet}</strong>.
                      </span>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => onReparse?.({ sheetName: '__ALL__' })}
                      >
                        Combine all {inspection.candidateStudentSheets.length} sheets
                      </button>
                    </div>
                  )}
                </>
              )}

              {headers.length > 0 && (
                <details open={!imported.meta?.isStandardTemplate || errors.length > 0}>
                  <summary className="cursor-pointer text-xs font-bold text-blue-800 select-none">
                    Column mapping{isMultiSheet && activeSheet ? ` (${activeSheet})` : ''} ({Object.values(currentMapping).filter(Boolean).length} matched automatically — click to adjust)
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 mt-3">
                    {IMPORT_MAPPING_FIELDS.map(([field, label]) => (
                      <label key={field} className="flex flex-col gap-1 text-[11px] font-bold text-slate-600">
                        {label}
                        <select
                          aria-label={`Map ${label}`}
                          className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
                          value={currentMapping[field] || ''}
                          onChange={(e) => {
                            const updatedMapping = { ...currentMapping, [field]: e.target.value }
                            if (isMultiSheet && onReparseFull) {
                              onReparseFull(activeSheetConfig, { mapping: updatedMapping, mappingSheet: activeSheet })
                            } else {
                              onReparse?.({
                                sheetName: activeSheet,
                                mapping: updatedMapping,
                              })
                            }
                          }}
                        >
                          <option value="">— Not in sheet —</option>
                          {headers.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}

          {errors.length > 0 && (
            <div className="import-errors">
              {errors.slice(0, 15).map((error, index) => (
                <p key={index}><strong>Row {error.row}:</strong> {error.message}</p>
              ))}
              {errors.length > 15 && <p><strong>+{errors.length - 15} more items</strong> — click Fix below if Family IDs are missing.</p>}
            </div>
          )}

          {(hasFamilyErrors || hasDuplicateErrors) && (
            <div className="flex flex-wrap items-center gap-2">
              {hasFamilyErrors && (
                <button type="button" className="secondary-button" onClick={onFixFamilies}>
                  Assign missing family IDs automatically
                </button>
              )}
              {hasDuplicateErrors && onRemoveWorkbookDuplicates && (
                <button type="button" className="secondary-button" onClick={onRemoveWorkbookDuplicates}>
                  <Trash2 size={14} /> Remove duplicate rows from file
                </button>
              )}
            </div>
          )}

          {existingMatches.length > 0 && (
            <div className="p-4 bg-amber-50/90 border border-amber-300 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-amber-950">
                    Duplicate Check: {existingMatches.length} student{existingMatches.length === 1 ? '' : 's'} already in register · {newRecords.length} new
                  </h4>
                  <p className="text-[11px] font-medium text-amber-900 mt-0.5">
                    Some Reg. Nos. from this Excel file already exist in your school register from an earlier import. Choose how to proceed:
                  </p>
                </div>
                {onRemoveExistingDuplicates && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={onRemoveExistingDuplicates}
                  >
                    <Trash2 size={14} /> Remove {existingMatches.length} duplicate{existingMatches.length === 1 ? '' : 's'} from preview
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <label className={`p-3 rounded-xl border cursor-pointer transition-all text-xs flex items-start gap-2 ${duplicateMode === 'overwrite' ? 'bg-white border-blue-600 ring-2 ring-blue-100' : 'bg-white/70 border-amber-200 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="duplicateMode"
                    value="overwrite"
                    checked={duplicateMode === 'overwrite'}
                    onChange={() => setDuplicateMode?.('overwrite')}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-slate-900">Update duplicates & import all ({imported.students.length})</strong>
                    <span className="text-[11px] text-slate-600">Updates {existingMatches.length} existing student{existingMatches.length === 1 ? '' : 's'} and adds {newRecords.length} new.</span>
                  </span>
                </label>

                <label className={`p-3 rounded-xl border cursor-pointer transition-all text-xs flex items-start gap-2 ${duplicateMode === 'skip' ? 'bg-white border-blue-600 ring-2 ring-blue-100' : 'bg-white/70 border-amber-200 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="duplicateMode"
                    value="skip"
                    checked={duplicateMode === 'skip'}
                    onChange={() => setDuplicateMode?.('skip')}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-slate-900">Skip duplicates & import new ({newRecords.length})</strong>
                    <span className="text-[11px] text-slate-600">Keeps existing {existingMatches.length} unchanged and adds only new students.</span>
                  </span>
                </label>

                <label className={`p-3 rounded-xl border cursor-pointer transition-all text-xs flex items-start gap-2 ${duplicateMode === 'replace' ? 'bg-white border-rose-600 ring-2 ring-rose-100' : 'bg-white/70 border-amber-200 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="duplicateMode"
                    value="replace"
                    checked={duplicateMode === 'replace'}
                    onChange={() => setDuplicateMode?.('replace')}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="block text-slate-900">Clear old data & import all ({imported.students.length})</strong>
                    <span className="text-[11px] text-slate-600">Removes previously imported records first and imports all rows fresh.</span>
                  </span>
                </label>
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Father name</th>
                  <th>Family ID</th>
                  <th>Class</th>
                  <th>Reg. No.</th>
                  <th>Status</th>
                  {(existingIdSet.size > 0 || hasDuplicateErrors) && <th>Import check</th>}
                </tr>
              </thead>
              <tbody>
                {imported.students.slice(0, 10).map((student, idx) => {
                  const regKey = String(student.regNo || student.id || '').trim()
                  const isFileDup = (workbookRegCounts.get(regKey) || 0) > 1
                  const isExistingDup = existingIdSet.has(regKey)
                  const hasFamConflict = conflictFamilyIdSet.has(String(student.familyId || '').trim())
                  return (
                    <tr key={`${student.id}-${idx}`}>
                      <td>{student.name}</td>
                      <td>{student.fatherName || '—'}</td>
                      <td>
                        {student.familyId ? (
                          <span className={hasFamConflict ? 'text-rose-700 font-bold' : ''}>
                            {student.familyId}{hasFamConflict ? ' (Conflict)' : ''}
                          </span>
                        ) : <span className="amount-red">Missing</span>}
                      </td>
                      <td>{student.className}</td>
                      <td>{student.regNo}</td>
                      <td>{student.status}</td>
                      {(existingIdSet.size > 0 || hasDuplicateErrors) && (
                        <td>
                          {isFileDup ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-900">Duplicate in file</span>
                          ) : isExistingDup ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900">Already in register</span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-900">New</span>
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {importError && (
            <div role="alert" className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-bold text-rose-900">
              {importError}
            </div>
          )}

          {errors.length > 0 && (
            <div role="status" className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-amber-950">
              <span>
                Import button is locked because {errors.length} row issue{errors.length === 1 ? '' : 's'} above need attention{hasFamilyErrors ? ' (missing Family IDs)' : hasDuplicateErrors ? ' (duplicate Reg. Nos.)' : ''}.
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {hasFamilyErrors && (
                  <button type="button" className="secondary-button" onClick={onFixFamilies}>
                    Auto-fix missing Family IDs & unlock Import
                  </button>
                )}
                {hasDuplicateErrors && onRemoveWorkbookDuplicates && (
                  <button type="button" className="secondary-button" onClick={onRemoveWorkbookDuplicates}>
                    Remove Duplicate Rows & unlock Import
                  </button>
                )}
              </div>
            </div>
          )}

          {existingMatches.length > 0 && duplicateMode === 'skip' && effectiveImportCount === 0 && (
            <div role="status" className="p-3 bg-slate-100 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800">
              All {imported.students.length} students in this file already exist in your school register. Select <strong>Update duplicates & import all</strong> or <strong>Clear old data & import all</strong> above to re-import them.
            </div>
          )}

          {importing && (
            <div className="p-4 bg-blue-50 border border-blue-300 rounded-2xl space-y-3 shadow-sm">
              <div className="flex items-center justify-between text-xs font-extrabold text-blue-950">
                <span>{importProgress.stageText || 'Importing records...'}</span>
                <span>{importProgress.percent}%</span>
              </div>
              <div className="w-full bg-blue-200 rounded-full h-3 overflow-hidden shadow-inner">
                <div
                  className="bg-blue-600 h-3 rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(5, importProgress.percent)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between text-[11px] font-semibold text-blue-900">
                <span>Processed: <strong>{importProgress.current}</strong> / {importProgress.total} records</span>
                <span>Please keep this tab open.</span>
              </div>
            </div>
          )}

          <button
            type="button"
            className="primary-button import-submit"
            disabled={importing || errors.length > 0 || !hasAnyImportableData}
            onClick={onImport}
          >
            {importing ? (
              <>
                <RefreshCw size={17} className="animate-spin" />Importing to server ({importProgress.percent}%)… Please wait
              </>
            ) : (
              <>
                <CheckCircle2 size={17} />
                {imported.students.length > 0
                  ? (existingMatches.length > 0 && duplicateMode === 'skip'
                      ? `Import ${effectiveImportCount} new students`
                      : `Import ${imported.students.length} students`)
                  : `Import ${multiSheetBillsCount} monthly bills & ${multiSheetMarksCount} marks`}
              </>
            )}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
        <a className="sample-link" href="/AMS_Official_NovDec_2026.xlsx" download>
          Download official 2026 fee register (.xlsx) <ChevronRight size={14} />
        </a>
        <button
          type="button"
          onClick={() => downloadClassResultExcel({ state, className: 'All Classes', term: importTerm })}
          className="sample-link text-blue-700 font-bold flex items-center gap-1 cursor-pointer bg-transparent border-0 p-0"
        >
          Download general exam result template (.xlsx) <ChevronRight size={14} />
        </button>
      </div>
    </section>
  )
}

function ResultCardsPrintSection({ className, classStudents = [], classResults = [], onPrintSelected }) {
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [hasCustomized, setHasCustomized] = useState(false)
  const selectAllRef = useRef(null)

  const rows = useMemo(() => classStudents.map((student) => {
    const result = classResults.find((r) => String(r.id) === String(student.id))
    const enteredCount = (result?.marks || []).filter((m) =>
      m.isAbsent || m.written > 0 || m.oral > 0
    ).length
    const eligible = enteredCount > 0
    return { student, result, enteredCount, eligible }
  }), [classStudents, classResults])

  const eligibleRows = useMemo(() => rows.filter((r) => r.eligible), [rows])

  useEffect(() => {
    const validIds = eligibleRows.map((r) => String(r.student.id))
    const validSet = new Set(validIds)
    if (!hasCustomized) {
      setSelectedIds(validIds)
    } else {
      setSelectedIds((prev) => prev.filter((id) => validSet.has(String(id))))
    }
  }, [eligibleRows, hasCustomized])

  const q = search.trim().toLowerCase()
  const filteredRows = rows.filter(({ student }) =>
    !q || `${student.name} ${student.regNo} ${student.className}`.toLowerCase().includes(q)
  )
  const filteredEligibleIds = filteredRows.filter((r) => r.eligible).map((r) => String(r.student.id))
  const selectedSet = new Set(selectedIds.map(String))
  const selectedInFiltered = filteredEligibleIds.filter((id) => selectedSet.has(id)).length
  const allFilteredSelected = filteredEligibleIds.length > 0 && selectedInFiltered === filteredEligibleIds.length
  const someFilteredSelected = selectedInFiltered > 0 && !allFilteredSelected

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected
    }
  }, [someFilteredSelected])

  const toggle = (id) => {
    const sid = String(id)
    setHasCustomized(true)
    setSelectedIds((curr) => curr.includes(sid) ? curr.filter((x) => x !== sid) : [...curr, sid])
  }

  const toggleAllFiltered = () => {
    setHasCustomized(true)
    if (allFilteredSelected) {
      const fSet = new Set(filteredEligibleIds)
      setSelectedIds((curr) => curr.filter((id) => !fSet.has(String(id))))
    } else {
      setSelectedIds((curr) => Array.from(new Set([...curr.map(String), ...filteredEligibleIds])))
    }
  }

  const selectedStudents = eligibleRows.filter((r) => selectedSet.has(String(r.student.id))).map((r) => r.student)
  const selectedResults = eligibleRows.filter((r) => selectedSet.has(String(r.student.id))).map((r) => r.result)

  return (
    <Card className="p-4 md:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="eyebrow">RESULT CARDS PRINT LIST</span>
          <h3 className="text-base font-extrabold text-slate-900">Select students to print result cards · {className}</h3>
          <p className="text-xs text-slate-500">
            {eligibleRows.length} eligible with marks entered · {rows.length - eligibleRows.length} pending marks
          </p>
        </div>
        <Button
          variant="print"
          icon={Printer}
          disabled={selectedStudents.length === 0}
          onClick={() => onPrintSelected(selectedStudents, selectedResults)}
        >
          Print Selected Result Cards
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
            <input
              ref={selectAllRef}
              type="checkbox"
              aria-label="Select all result cards"
              checked={allFilteredSelected}
              disabled={filteredEligibleIds.length === 0}
              onChange={toggleAllFiltered}
            />
            <span>Select all ({filteredEligibleIds.length} shown)</span>
          </label>
          <span className="text-xs font-bold text-blue-700" data-testid="results-selected-counter">
            {selectedStudents.length} selected
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-48">
            <Input
              aria-label="Filter result cards list"
              placeholder="Search student…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={eligibleRows.length === 0}
            onClick={() => {
              setHasCustomized(true)
              setSelectedIds(eligibleRows.map((r) => String(r.student.id)))
            }}
          >
            Select all {eligibleRows.length} eligible students
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setHasCustomized(true)
              setSelectedIds([])
            }}
          >
            Clear selection
          </Button>
        </div>
      </div>

      <div className="voucher-list max-h-72 overflow-y-auto">
        {filteredRows.map(({ student, result, eligible }) => (
          <label key={student.id} className={`voucher-row ${!eligible ? 'opacity-60' : ''}`}>
            <input
              type="checkbox"
              checked={eligible && selectedSet.has(String(student.id))}
              disabled={!eligible}
              onChange={() => toggle(student.id)}
            />
            <span>
              {student.name}
              <small>{student.className} · Reg. {student.regNo} · {!eligible ? 'No marks entered yet' : `${result?.total || 0}/${result?.maximum || 0}`}</small>
            </span>
            <strong>{eligible && result ? `${result.percentage.toFixed(1)}%` : 'Pending'}</strong>
          </label>
        ))}
      </div>
    </Card>
  )
}

function FeeRegisterPrint({ preview, state }) {
  const students = preview.students || []
  const month = preview.month || ''
  const settings = { ...DEFAULT_SETTINGS, ...state.settings }
  const bills = preview.bills || state.bills || new Map()
  const printDate = new Date().toLocaleDateString('en-GB')

  let totalBilled = 0
  let totalReceived = 0
  let totalRemaining = 0

  const rows = students.map((student) => {
    const acc = resolveStudentMonthAccount({
      student,
      bills,
      payments: state.payments || [],
      settings,
      month,
      advanceCredits: state.advanceCredits || [],
    })
    totalBilled += acc.totalPayable
    totalReceived += acc.alreadyReceived
    totalRemaining += acc.remaining

    return {
      student,
      charges: acc.charges,
      arrears: acc.arrears,
      total: acc.totalPayable,
      received: acc.alreadyReceived,
      remaining: acc.remaining,
      status: acc.status,
    }
  })

  return (
    <article className="fee-register-print w-full">
      <div className="print-school-header">
        <img src={settings.logo || '/ams_logo.png'} alt="" />
        <div>
          <h1>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</h1>
          <p>Fee Register · Month: {month} · {preview.summary || `${students.length} students`} · Print Date: {printDate}</p>
        </div>
      </div>
      <table className="data-table w-full">
        <thead>
          <tr>
            <th>Reg. No.</th>
            <th>Roll #</th>
            <th>Student</th>
            <th>Father Name</th>
            <th>Class</th>
            <th style={{ textAlign: 'right' }}>Charges</th>
            <th style={{ textAlign: 'right' }}>Arrears</th>
            <th style={{ textAlign: 'right' }}>Total</th>
            <th style={{ textAlign: 'right' }}>Received</th>
            <th style={{ textAlign: 'right' }}>Remaining</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ student, charges, arrears, total, received, remaining, status }) => (
            <tr key={student.id}>
              <td>{student.regNo}</td>
              <td>{student.rollNo || '—'}</td>
              <td><strong>{student.name}</strong></td>
              <td>{student.fatherName}</td>
              <td>{student.className}</td>
              <td style={{ textAlign: 'right' }}>{formatMoney(charges)}</td>
              <td style={{ textAlign: 'right' }}>{formatMoney(arrears)}</td>
              <td style={{ textAlign: 'right' }}><strong>{formatMoney(total)}</strong></td>
              <td style={{ textAlign: 'right' }}>{formatMoney(received)}</td>
              <td style={{ textAlign: 'right' }}><strong>{formatMoney(remaining)}</strong></td>
              <td>{status}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan="5" style={{ textAlign: 'right' }}>Grand Totals ({students.length} students):</th>
            <th colSpan="3" style={{ textAlign: 'right' }}>{formatMoney(totalBilled)}</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(totalReceived)}</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(totalRemaining)}</th>
            <th></th>
          </tr>
        </tfoot>
      </table>
      <div className="signature-row" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '24px', paddingTop: '12px', borderTop: '1px solid #ccc' }}>
        <span>Accountant: _______________________</span>
        <span>Verified By: _______________________</span>
        <span>Principal: _______________________</span>
      </div>
    </article>
  )
}

export function PrintPreview({ preview, students: allStudents, state, month, onClose }) {
  const [forceReceipt, setForceReceipt] = useState(Boolean(preview?.isReceipt))
  const students = preview.students || []
  const printMonth = preview.month || month
  const effectiveSettings = { ...DEFAULT_SETTINGS, ...state.settings }
  const isReceiptMode = Boolean(forceReceipt || preview?.isReceipt)

  const resolvedRows = students.map((student) => {
    const rawBill = (state.bills || []).find((item) =>
      (String(item.studentId) === String(student.id) || String(item.studentId) === String(student.regNo)) && item.month === printMonth
    ) || calculateStudentBill(student, {
      month: printMonth,
      feeRates: state.settings.feeRates,
      settings: effectiveSettings,
    })
    const account = resolveStudentMonthAccount({
      student,
      bill: rawBill,
      payments: state.payments || [],
      settings: effectiveSettings,
      month: printMonth,
      advanceCredits: state.advanceCredits || [],
    })
    const combinedBill = {
      ...rawBill,
      charges: account.charges,
      arrears: account.arrears,
      advanceCreditApplied: account.advanceCreditApplied,
      totalPayable: account.totalPayable,
      received: account.alreadyReceived,
      alreadyReceived: account.alreadyReceived,
      remaining: account.remaining,
      paymentStatus: account.status,
      noFee: account.noFee,
    }
    const eligible = canPrintVoucher(student, printMonth, { account, settings: effectiveSettings })
    return { student, bill: combinedBill, account, eligible }
  })

  const isSingleVoucher = preview.type === 'vouchers' && students.length === 1
  const singleRow = resolvedRows[0]
  const isNoFeeSingle = isSingleVoucher && Boolean(singleRow?.account?.noFee)
  const isPaidSingleBlock = isSingleVoucher && !isNoFeeSingle && singleRow?.account?.status === 'Paid' && !isReceiptMode

  const slips = isReceiptMode
    ? resolvedRows.filter(({ account }) => !account.noFee)
    : resolvedRows.filter(({ eligible }) => eligible)
  const recordCount = preview.type === 'vouchers' ? slips.length : students.length

  const slipsPerPage = Number(state?.settings?.slipsPerPage) || 4
  const resultCardsPerPage = Number(state?.settings?.resultCardsPerPage) || 1

  if (isNoFeeSingle) {
    return (
      <div className="modal-overlay print-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
          <div className="flex items-center gap-3 text-amber-600">
            <AlertTriangle size={24} />
            <h3 className="text-lg font-bold text-slate-900">Voucher cannot be printed</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            Voucher cannot be printed. {students[0].name} has {students[0].exemptionStatus || (Number(students[0].discountPercent || students[0].concession || 0) >= 100 ? '100% Concession' : 'Staff Child / Orphan')} and has no fee to pay.
          </p>
          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={onClose}>
              OK
            </Button>
          </div>
        </div>
      </div>
    )
  }

  if (isPaidSingleBlock) {
    return (
      <div className="modal-overlay print-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal-card max-w-md p-6 bg-white rounded-2xl shadow-2xl space-y-4" role="dialog" aria-modal="true">
          <div className="flex items-center gap-3 text-emerald-700">
            <CheckCircle2 size={24} />
            <h3 className="text-lg font-bold text-slate-900">Already paid</h3>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            {students[0].name} has already paid for {printMonth}. Print the receipt instead?
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button variant="primary" icon={Printer} onClick={() => setForceReceipt(true)}>Print receipt</Button>
          </div>
        </div>
      </div>
    )
  }

  const content = (
    <div className="modal-overlay print-modal" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="print-preview-modal">
        <div className="print-modal-heading">
          <div>
            <span className="eyebrow">PRINT STATION</span>
            <h2>{isReceiptMode ? `Fee Receipt · ${printMonth}` : preview.title}</h2>
            <p>{preview.summary}</p>
          </div>
          <div>
            <button className="print-button" disabled={preview.type === 'vouchers' && slips.length === 0} onClick={() => window.print()}>
              <Printer size={17} />Print now
            </button>
            <button className="icon-button" onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>
        <div
          className={`print-preview-content ${preview.type === 'vouchers' ? 'voucher-sheet' : ''} ${preview.type === 'results' ? 'result-card-sheet' : ''}`}
          data-slips={preview.type === 'vouchers' ? slipsPerPage : undefined}
          data-cards={preview.type === 'results' ? resultCardsPerPage : undefined}
        >
          {preview.type === 'vouchers' ? (
            slips.length > 0 ? (
              slips.map(({ student, bill }) => {
                const arrearsDetail = Number(bill.arrears || 0) > 0
                  ? getStudentArrearsBreakdown(student, printMonth, {
                      bills: state.bills || [],
                      payments: state.payments || [],
                      settings: effectiveSettings,
                      advanceCredits: state.advanceCredits || [],
                    }).summaryText
                  : ''
                return (
                  <FeeSlip key={student.id} student={student} bill={bill} settings={state.settings} month={printMonth} isReceipt={isReceiptMode} arrearsDetail={arrearsDetail} />
                )
              })
            ) : (
              <div className="p-8 text-center text-sm text-slate-600">
                No eligible vouchers to print for {printMonth}. Everybody selected has already paid or has No Fee status.
              </div>
            )
          ) : preview.type === 'results' ? (
            students.map((student) => (
              <ResultCard
                key={student.id}
                student={student}
                result={preview.results?.find((item) => item.id === student.id)}
                term={preview.term || preview.title}
                session={preview.session}
                settings={state.settings}
              />
            ))
          ) : preview.type === 'gazette' ? (
            <ResultGazette
              results={preview.results || []}
              term={preview.term || preview.title}
              session={preview.session}
              settings={state.settings}
            />
          ) : preview.type === 'fee-register' ? (
            <FeeRegisterPrint preview={preview} state={state} />
          ) : preview.type === 'arrears-report' ? (
            <div className="print-report">
              <img src={state.settings.logo || '/ams_logo.png'} alt="" />
              <h1>{state.settings.schoolHeaderText || state.settings.schoolName || 'AMS Model School'}</h1>
              <h2>{preview.title}</h2>
              <p>{preview.summary}</p>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class / Reg. No.</th>
                    <th>Month-by-Month Arrears Breakdown</th>
                    <th style={{ textAlign: 'right' }}>Total Arrears</th>
                    <th style={{ textAlign: 'right' }}>Current + Arrears</th>
                  </tr>
                </thead>
                <tbody>
                  {(preview.arrearsRows || []).map(({ student, acc, arrInfo }) => (
                    <tr key={student.id}>
                      <td><strong>{student.name}</strong><br /><small>{student.fatherName}</small></td>
                      <td>{student.className} · {student.regNo}</td>
                      <td>
                        {arrInfo.breakdown.map((b) => `${b.month}: ${formatMoney(b.unpaid)}`).join(' | ')}
                      </td>
                      <td style={{ textAlign: 'right' }}><strong>{formatMoney(arrInfo.totalArrears)}</strong></td>
                      <td style={{ textAlign: 'right' }}>{formatMoney(acc.totalPayable)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="print-report">
              <img src={state.settings.logo || '/ams_logo.png'} alt="" />
              <h1>{state.settings.schoolHeaderText || state.settings.schoolName || 'AMS Model School'}</h1>
              <h2>{preview.title}</h2>
              <p>{preview.summary}</p>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class</th>
                    <th>Reg. No.</th>
                    <th>Amount due</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((student) => {
                    const acc = resolveStudentMonthAccount({
                      student,
                      bills: state.bills || [],
                      payments: state.payments || [],
                      settings: effectiveSettings,
                      month: printMonth,
                      advanceCredits: state.advanceCredits || [],
                    })
                    return (
                      <tr key={student.id}>
                        <td>{student.name}</td>
                        <td>{student.className}</td>
                        <td>{student.regNo}</td>
                        <td>{formatMoney(acc.remaining)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="print-footer">
          <span>Page preview · {recordCount} record{recordCount === 1 ? '' : 's'}</span>
          <button className="secondary-button" onClick={onClose}>Done</button>
        </div>
      </section>
    </div>
  )

  const printRoot = typeof document !== 'undefined' ? document.getElementById('print-root') : null
  return (
    <>
      <div className="no-print">
        {content}
      </div>
      {printRoot && createPortal(
        <div
          className={`print-preview-content ${preview.type === 'vouchers' ? 'voucher-sheet' : ''} ${preview.type === 'results' ? 'result-card-sheet' : ''}`}
          data-slips={preview.type === 'vouchers' ? slipsPerPage : undefined}
          data-cards={preview.type === 'results' ? resultCardsPerPage : undefined}
        >
          {preview.type === 'vouchers' ? (
            slips.map(({ student, bill }) => {
              const arrearsDetail = Number(bill.arrears || 0) > 0
                ? getStudentArrearsBreakdown(student, printMonth, {
                    bills: state.bills || [],
                    payments: state.payments || [],
                    settings: effectiveSettings,
                    advanceCredits: state.advanceCredits || [],
                  }).summaryText
                : ''
              return (
                <FeeSlip key={student.id} student={student} bill={bill} settings={state.settings} month={printMonth} isReceipt={isReceiptMode} arrearsDetail={arrearsDetail} />
              )
            })
          ) : preview.type === 'results' ? (
            students.map((student) => (
              <ResultCard
                key={student.id}
                student={student}
                result={preview.results?.find((item) => item.id === student.id)}
                term={preview.term || preview.title}
                session={preview.session}
                settings={state.settings}
              />
            ))
          ) : preview.type === 'gazette' ? (
            <ResultGazette
              results={preview.results || []}
              term={preview.term || preview.title}
              session={preview.session}
              settings={state.settings}
            />
          ) : preview.type === 'fee-register' ? (
            <FeeRegisterPrint preview={preview} state={state} />
          ) : preview.type === 'arrears-report' ? (
            <div className="print-report">
              <img src={state.settings.logo || '/ams_logo.png'} alt="" />
              <h1>{state.settings.schoolHeaderText || state.settings.schoolName || 'AMS Model School'}</h1>
              <h2>{preview.title}</h2>
              <p>{preview.summary}</p>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class / Reg. No.</th>
                    <th>Month-by-Month Arrears Breakdown</th>
                    <th style={{ textAlign: 'right' }}>Total Arrears</th>
                    <th style={{ textAlign: 'right' }}>Current + Arrears</th>
                  </tr>
                </thead>
                <tbody>
                  {(preview.arrearsRows || []).map(({ student, acc, arrInfo }) => (
                    <tr key={student.id}>
                      <td><strong>{student.name}</strong><br /><small>{student.fatherName}</small></td>
                      <td>{student.className} · {student.regNo}</td>
                      <td>
                        {arrInfo.breakdown.map((b) => `${b.month}: ${formatMoney(b.unpaid)}`).join(' | ')}
                      </td>
                      <td style={{ textAlign: 'right' }}><strong>{formatMoney(arrInfo.totalArrears)}</strong></td>
                      <td style={{ textAlign: 'right' }}>{formatMoney(acc.totalPayable)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="print-report">
              <img src={state.settings.logo || '/ams_logo.png'} alt="" />
              <h1>{state.settings.schoolHeaderText || state.settings.schoolName || 'AMS Model School'}</h1>
              <h2>{preview.title}</h2>
              <p>{preview.summary}</p>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Class</th>
                    <th>Reg. No.</th>
                    <th>Amount due</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((student) => {
                    const acc = resolveStudentMonthAccount({
                      student,
                      bills: state.bills || [],
                      payments: state.payments || [],
                      settings: effectiveSettings,
                      month: printMonth,
                      advanceCredits: state.advanceCredits || [],
                    })
                    return (
                      <tr key={student.id}>
                        <td>{student.name}</td>
                        <td>{student.className}</td>
                        <td>{student.regNo}</td>
                        <td>{formatMoney(acc.remaining)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>,
        printRoot
      )}
    </>
  )
}

export function FeeSlip({ student, bill, settings, month, isReceipt = false, arrearsDetail = '' }) {
  const printDate = new Date().toLocaleDateString('en-GB')
  const charges = bill.charges !== undefined
    ? Number(bill.charges)
    : Math.max(0, Number(bill.tuition || 0) - Number(bill.siblingDiscount || 0))
      + Number(bill.paperFund || 0) + Number(bill.examFee || 0) + Number(bill.other || 0)
  const arrears = Number(bill.arrears || 0)
  const advanceCredit = Number(bill.advanceCreditApplied || 0)
  const totalPayable = Number(bill.totalPayable ?? Math.max(0, charges + arrears - advanceCredit))
  const received = Number(bill.received ?? bill.alreadyReceived ?? 0)
  const remaining = Number(bill.remaining ?? Math.max(0, totalPayable - received))

  return (
    <article className="fee-slip">
      <div className="slip-header">
        <img src={settings.logo || '/ams_logo.png'} alt="" />
        <div>
          <strong>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</strong>
          {(settings.schoolAddress || settings.schoolPhone) && (
            <small style={{ display: 'block', fontSize: '9px', color: '#475569' }}>
              {[settings.schoolAddress, settings.schoolPhone].filter(Boolean).join(' · ')}
            </small>
          )}
          <b>{isReceipt ? 'Fee Receipt' : 'Fee Slip'} · {month}</b>
        </div>
      </div>
      <div className="slip-meta">
        <span>Receipt No. {bill.receiptNo || 'Pending'}</span>
        <span>Due: {calculateDueDate(settings.dueDateDay || 18, month)}</span>
        <span>Print Date: {printDate}</span>
      </div>
      <h2>{student.name}</h2>
      <div className="slip-details">
        <span>Father: <strong>{student.fatherName}</strong></span>
        <span>Class: <strong>{student.className}</strong></span>
        <span>Reg. No: <strong>{student.regNo}</strong></span>
      </div>
      <table>
        <tbody>
          <tr><td>Charges</td><td>{formatMoney(charges)}</td></tr>
          <tr>
            <td>
              <span>Arrears</span>
              {arrears > 0 && (arrearsDetail || bill.arrearsDetail) && (
                <div style={{ fontSize: '9px', color: '#991b1b', fontWeight: 600, marginTop: '1px' }}>
                  {arrearsDetail || bill.arrearsDetail}
                </div>
              )}
            </td>
            <td>{formatMoney(arrears)}</td>
          </tr>
          {advanceCredit > 0 && (
            <tr><td>Advance credit</td><td>-{formatMoney(advanceCredit)}</td></tr>
          )}
          <tr className="slip-total"><td>Total payable</td><td>{formatMoney(totalPayable)}</td></tr>
          {(received > 0 || isReceipt) && (
            <tr><td>Already received</td><td>{formatMoney(received)}</td></tr>
          )}
          <tr className="slip-total">
            <td>{isReceipt && remaining === 0 ? 'Balance due (Paid in full)' : 'Remaining to pay'}</td>
            <td>{formatMoney(remaining)}</td>
          </tr>
        </tbody>
      </table>
      <div className="slip-signatures">
        <span>Signature: ______________</span>
        <span>Received on: ___________</span>
      </div>
      {settings.showUrduSlipNote !== false && (
        <p className="urdu-note">{settings.urduSlipNote || DEFAULT_SETTINGS.urduSlipNote}</p>
      )}
    </article>
  )
}

function ResultCard({ student, result, term, session, settings = DEFAULT_SETTINGS }) {
  const avatar = student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'
  const status = result ? (result.isPassed ? 'Pass' : result.isAllAbsent ? 'Absent' : 'Fail') : 'Pending'
  const showOral = (result?.marks || []).some((m) => Number(m.maxOral || 0) > 0)
  return (
    <article className="result-card-print">
      <div className="print-school-header">
        <img src={settings.logo || '/ams_logo.png'} alt="" />
        <div>
          <h1>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</h1>
          {(settings.schoolAddress || settings.schoolPhone) && (
            <p style={{ fontSize: '10px', opacity: 0.8 }}>{[settings.schoolAddress, settings.schoolPhone].filter(Boolean).join(' · ')}</p>
          )}
          <p>Student Result Card · {term} · Session {session || '—'}</p>
        </div>
      </div>
      <div className="result-student">
        <img src={student.photoLink || avatar} alt="" />
        <div>
          <h2>{student.name}</h2>
          <p>Father: {student.fatherName} · Class: {student.className} · Reg. No: {student.regNo} · Roll No: {student.rollNo || '—'}</p>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Subject</th>
            <th>Written</th>
            {showOral && <th>Oral</th>}
            <th>Subject Total</th>
          </tr>
        </thead>
        <tbody>
          {(result?.marks || []).map((mark) => {
            const absent = Boolean(mark.absent || mark.isAbsent || mark.wholeTermAbsent)
            const notEntered = Boolean(mark.notEntered)
            const maxWritten = Number(mark.maxWritten || 0)
            const maxOral = Number(mark.maxOral || 0)
            const obtained = Number(mark.written || 0) + Number(mark.oral || 0)
            if (notEntered) {
              return (
                <tr key={mark.subject}>
                  <td>{mark.subject || 'Subject'}</td>
                  <td>—</td>
                  {showOral && <td>—</td>}
                  <td>—</td>
                </tr>
              )
            }
            return (
              <tr key={mark.subject}>
                <td>{mark.subject || 'Subject'}</td>
                <td>{absent ? 'ABS' : `${mark.written || 0} / ${maxWritten}`}</td>
                {showOral && <td>{maxOral === 0 ? '—' : absent ? 'ABS' : `${mark.oral || 0} / ${maxOral}`}</td>}
                <td>{absent ? 'ABS' : `${obtained} / ${maxWritten + maxOral}`}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <th>Grand Total</th>
            <th>{result?.total || 0} / {result?.maximum || 0}</th>
            {showOral && <th>Percentage</th>}
            <th>{!showOral ? `${result?.percentage?.toFixed(2) || '0.00'}% · ` : ''}{showOral ? `${result?.percentage?.toFixed(2) || '0.00'}% · ` : ''}Grade {result?.grade || '—'}</th>
          </tr>
          <tr>
            <th>Position</th>
            <th colSpan={showOral ? '3' : '2'}>{result?.position && result.position !== '-' ? `#${result.position}` : '—'}</th>
          </tr>
        </tfoot>
      </table>
      <div className="result-summary">
        <span>Result status: <strong>{status}</strong></span>
        <span>Class average: <strong>{result ? `${result.classAverage.toFixed(1)}%` : '—'}</strong></span>
      </div>
      <p>Teacher remarks: ____________________________________</p>
      <p className="signature-row">Class Teacher: _______________ Principal: _______________</p>
    </article>
  )
}

function ResultGazette({ results, term, session, settings }) {
  const [sortField, setSortField] = useState('position')
  const subjects = [...new Set(results.flatMap((result) => (result.marks || []).map((mark) => mark.subject)))]
  const subjectHasOral = Object.fromEntries(
    subjects.map((sub) => [
      sub,
      results.some((r) => {
        const m = r.marks?.find((item) => item.subject === sub)
        return Number(m?.maxOral || 0) > 0
      }),
    ])
  )

  const sortedResults = useMemo(() => {
    const list = [...results]
    if (sortField === 'name') {
      return list.sort((a, b) => a.student.name.localeCompare(b.student.name))
    }
    if (sortField === 'regNo') {
      return list.sort((a, b) => naturalCompare(a.student.regNo, b.student.regNo))
    }
    return list.sort((a, b) => {
      if (a.isPassed && !b.isPassed) return -1
      if (!a.isPassed && b.isPassed) return 1
      if (a.isPassed && b.isPassed) {
        const posA = Number(a.position) || 9999
        const posB = Number(b.position) || 9999
        if (posA !== posB) return posA - posB
        return b.total - a.total
      }
      if (a.isAllAbsent && !b.isAllAbsent) return 1
      if (!a.isAllAbsent && b.isAllAbsent) return -1
      return b.total - a.total
    })
  }, [results, sortField])

  return (
    <article className="result-gazette-print">
      <div className="no-print flex items-center justify-between gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl mb-4">
        <span className="text-xs font-bold text-slate-700">Sort Gazette:</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={`px-3 py-1 text-xs font-bold rounded-lg border transition-colors ${sortField === 'position' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-300'}`}
            onClick={() => setSortField('position')}
          >
            Position (Passing first)
          </button>
          <button
            type="button"
            className={`px-3 py-1 text-xs font-bold rounded-lg border transition-colors ${sortField === 'name' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-300'}`}
            onClick={() => setSortField('name')}
          >
            Student Name
          </button>
          <button
            type="button"
            className={`px-3 py-1 text-xs font-bold rounded-lg border transition-colors ${sortField === 'regNo' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-300'}`}
            onClick={() => setSortField('regNo')}
          >
            Reg. No.
          </button>
        </div>
      </div>

      <header>
        <img src={settings.logo || '/ams_logo.png'} alt="" />
        <div>
          <h1>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</h1>
          {(settings.schoolAddress || settings.schoolPhone) && (
            <p style={{ fontSize: '11px', opacity: 0.85 }}>{[settings.schoolAddress, settings.schoolPhone].filter(Boolean).join(' · ')}</p>
          )}
          <h2>{term} Result Gazette · {session}</h2>
        </div>
      </header>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th rowSpan="2">Reg. No.</th>
              <th rowSpan="2">Student</th>
              {subjects.map((subject) => (
                <th key={subject} colSpan={subjectHasOral[subject] ? '3' : '2'}>{subject}</th>
              ))}
              <th rowSpan="2">Grand Total</th>
              <th rowSpan="2">%</th>
              <th rowSpan="2">Grade</th>
              <th rowSpan="2">Status</th>
              <th rowSpan="2">Position</th>
            </tr>
            <tr>
              {subjects.flatMap((subject) => {
                const cols = [<th key={`${subject}-written`}>Written</th>]
                if (subjectHasOral[subject]) cols.push(<th key={`${subject}-oral`}>Oral</th>)
                cols.push(<th key={`${subject}-total`}>Total</th>)
                return cols
              })}
            </tr>
          </thead>
          <tbody>
            {sortedResults.map((result) => {
              const isFirst = result.position === 1 || result.position === '1'
              const isSecond = result.position === 2 || result.position === '2'
              const isThird = result.position === 3 || result.position === '3'
              const rowClass = !result.isPassed
                ? result.isAllAbsent ? 'bg-slate-50 text-slate-600' : 'bg-rose-50/70'
                : isFirst ? 'bg-amber-50/80 font-semibold'
                : isSecond ? 'bg-slate-100/80 font-semibold'
                : isThird ? 'bg-orange-50/80 font-semibold' : ''

              return (
                <tr key={result.id} className={rowClass}>
                  <td><strong>{result.student.regNo}</strong></td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <span>{result.student.name}</span>
                      {isFirst && <span className="inline-flex items-center text-xs font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">🥇 1st</span>}
                      {isSecond && <span className="inline-flex items-center text-xs font-black px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 border border-slate-300">🥈 2nd</span>}
                      {isThird && <span className="inline-flex items-center text-xs font-black px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 border border-orange-300">🥉 3rd</span>}
                    </div>
                  </td>
                  {subjects.flatMap((name) => {
                    const mark = result.marks.find((item) => item.subject === name)
                    const absent = Boolean(mark?.absent || mark?.isAbsent)
                    const notEntered = Boolean(mark?.notEntered)
                    const totalMaximum = Number(mark?.maxWritten || 0) + Number(mark?.maxOral || 0)
                    const hasOral = subjectHasOral[name]
                    if (notEntered) {
                      const cells = [<td key={`${result.id}-${name}-written`}>—</td>]
                      if (hasOral) cells.push(<td key={`${result.id}-${name}-oral`}>—</td>)
                      cells.push(<td key={`${result.id}-${name}-total`}>—</td>)
                      return cells
                    }
                    const cells = [
                      <td key={`${result.id}-${name}-written`}>{absent ? 'ABS' : `${mark?.written || 0} / ${mark?.maxWritten || 0}`}</td>,
                    ]
                    if (hasOral) {
                      cells.push(<td key={`${result.id}-${name}-oral`}>{Number(mark?.maxOral || 0) === 0 ? '—' : absent ? 'ABS' : `${mark?.oral || 0} / ${mark?.maxOral || 0}`}</td>)
                    }
                    cells.push(<td key={`${result.id}-${name}-total`}>{absent ? 'ABS' : `${Number(mark?.written || 0) + Number(mark?.oral || 0)} / ${totalMaximum}`}</td>)
                    return cells
                  })}
                  <td><strong>{result.total} / {result.maximum}</strong></td>
                  <td><strong>{result.percentage.toFixed(2)}%</strong></td>
                  <td><strong>{result.grade || '—'}</strong></td>
                  <td>
                    {result.isPassed ? (
                      <span className="font-bold text-emerald-700">PASS</span>
                    ) : result.isAllAbsent ? (
                      <span className="inline-block px-1.5 py-0.5 rounded text-xs font-bold bg-slate-200 text-slate-700">ABS</span>
                    ) : (
                      <span className="inline-block px-1.5 py-0.5 rounded text-xs font-black bg-rose-100 text-rose-800 border border-rose-300">FAIL</span>
                    )}
                  </td>
                  <td>
                    {result.position && result.position !== '-' ? (
                      <strong>#{result.position}</strong>
                    ) : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </article>
  )
}

export default App
