import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Activity, AlertCircle, AlertTriangle, ArrowDown, ArrowDownToLine, ArrowUp, Award, BarChart3, BookOpen,
  Building, Calendar, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleDollarSign, CircleDot,
  ClipboardList, Clock, Copy, Database, Download, Eye, EyeOff, FileSpreadsheet, GraduationCap, Hash, History as HistoryIcon, Home,
  Info, Key, Lock, LogOut, Mail, Medal, Menu, Mic, MinusCircle, MoreHorizontal, Percent, Phone, Plus, Printer, RefreshCw, RotateCcw, Save, Search,
  Settings, Shield, Trash2, Upload, UserCheck, Users, WalletCards, X,
} from 'lucide-react'
import { dataAdapter } from './data/adapter.js'
import founderHeroImg from './assets/images/founder_centered_makeup_1797699534404.jpg'
import { clearPendingWrites, formatFriendlyError, setSessionExpiredHandler, testPingGet, testPingPost, validateAppsScriptUrl } from './lib/apiClient.js'
import {
  calculateClassResults,
  calculateClassStats,
  calculateFamilyBills,
  calculateStudentBill,
  calculateStudentMonthlyBill,
  deriveStudentAccount,
  getStudentTuition,
  previousMonthName,
  resolveStudentMonthAccount,
  getStudentArrearsBreakdown,
  distributeFamilyPayment,
  auditBills,
  naturalCompare,
  isNoFeeStudent,
  canPrintVoucher,
  DEFAULT_CLASS_ORDER,
  DEFAULT_FEE_RATES,
  DEFAULT_SETTINGS,
  mergeClassOrder,
  nextRegistrationNumber,
  calculateDueDate,
  validateGradeBands,
  lookupSubjectsForClass,
  lookupOralFlagForClass,
  matchesStudentId,
  sessionsMatch,
  isClassOralEnabled,
  resolveClassSubjectsForMarks,
} from './lib/fees.js'
import NumberField from './NumberField.jsx'
import { guardSelectWheel } from './lib/inputBehavior.js'
import {
  getActiveSession,
  setActiveSession,
  getLocalAuth,
  initializeFirstRunPasswords,
  getLockoutState,
  clearLockoutState,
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
  Modal, Drawer, EmptyState, Skeleton, InlineMessage, AlertBox, MonthPicker, ErrorBoundary,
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
  'Bills & Print': 'Make monthly bills, preview fee slips and print your vouchers.',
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
  const [syncStatus, setSyncStatus] = useState('idle')
  const [lastSyncedAt, setLastSyncedAt] = useState(() => (typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : null))
  const [syncError, setSyncError] = useState('')
  const [hasRemoteUpdates, setHasRemoteUpdates] = useState(false)
  const [backendOutdated, setBackendOutdated] = useState(false)
  const [sessionBanner, setSessionBanner] = useState('')
  const [retryingQueue, setRetryingQueue] = useState(false)
  const [loadingFullHistory, setLoadingFullHistory] = useState(false)
  const syncStatusRef = useRef(syncStatus)
  syncStatusRef.current = syncStatus
  const backendOutdatedRef = useRef(false)
  const fetchingAllYearsRef = useRef(false)
  const isDirtyRef = useRef(isDirty)
  isDirtyRef.current = isDirty
  const userMenuRef = useRef(null)
  const mobileMenuRef = useRef(null)

  const flash = useCallback((message, type = 'success') => {
    const text = String(message || '').trim()
    if (!text) return
    const id = crypto.randomUUID()
    setToasts((current) => {
      const normalized = text.toLowerCase()
      const baseList = type === 'success'
        ? current.filter((t) => t.type !== 'error')
        : current
      const filtered = baseList.filter((t) => !(t.type === type && String(t.message || '').trim().toLowerCase() === normalized))
      return [...filtered, { id, message: text, type }].slice(-3)
    })
  }, [])
  const dismissToast = useCallback((id) => setToasts((current) => current.filter((toast) => toast.id !== id)), [])

  useEffect(() => {
    setSessionExpiredHandler((err) => {
      setActiveSession(null)
      try {
        localStorage.removeItem('ams-sheets-token')
        localStorage.removeItem('ams-sheets-user')
      } catch {}
      setRole('')
      setUsername('')
      setSessionBanner(err?.message || 'Your session expired. Please sign in again.')
    })
    return () => setSessionExpiredHandler(null)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-text-size', textSize)
    localStorage.setItem('ams-text-size', textSize)
  }, [textSize])

  useEffect(() => {
    if (!userMenuOpen && !mobileMenuOpen) return undefined
    const handleOutside = (event) => {
      if (event.type === 'keydown') {
        if (event.key === 'Escape') {
          setUserMenuOpen(false)
          setMobileMenuOpen(false)
        }
        return
      }
      const target = event.target
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false)
      }
      if (
        mobileMenuOpen &&
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(target) &&
        !(target && typeof target.closest === 'function' && target.closest('.mobile-menu'))
      ) {
        setMobileMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutside, true)
    document.addEventListener('touchstart', handleOutside, { capture: true, passive: true })
    document.addEventListener('keydown', handleOutside)
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true)
      document.removeEventListener('touchstart', handleOutside, true)
      document.removeEventListener('keydown', handleOutside)
    }
  }, [userMenuOpen, mobileMenuOpen])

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
      if (hasSheetsSession) setSyncStatus('syncing')
      const initPromise = hasSheetsSession ? dataAdapter.getState() : dataAdapter.initialize()

      const timeoutMs = hasSheetsSession ? 65000 : 10000
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error('App load timed out. Storage or connection may be stale.')), timeoutMs)
      })

      try {
        const next = await Promise.race([initPromise, timeoutPromise])
        window.clearTimeout(timeoutId)
        if (!cancelled) {
          setState(next)
          setLoadError('')
          if (hasSheetsSession) {
            setSyncStatus('synced')
            setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
            setSyncError('')
          }
        }
      } catch (error) {
        window.clearTimeout(timeoutId)
        if (hasSheetsSession && (error?.code === 'SESSION_EXPIRED' || /session expired|sign in/i.test(error?.message || ''))) {
          setActiveSession(null)
          try {
            localStorage.removeItem('ams-sheets-token')
            localStorage.removeItem('ams-sheets-user')
          } catch {}
          if (!cancelled) {
            setRole('')
            setUsername('')
            setSessionBanner(error?.message || 'Your session expired. Please sign in again.')
          }
          if (!state) {
            dataAdapter.initialize().then((fallback) => {
              if (!cancelled) setState(fallback)
            }).catch(() => {})
          }
          return
        }
        if (!cancelled) {
          if (hasSheetsSession) {
            setSyncStatus('error')
            setSyncError(error?.message || 'Could not open the school register.')
          }
          setLoadError(error.message || 'Could not open the school register.')
        }
      }
    }

    runInit()
    const queueChanged = (event) => setQueuedWrites(event.detail.count)
    const syncErrorHandler = (event) => {
      setSyncStatus('error')
      setSyncError(String(event.detail || 'Sync needs attention'))
      flash(`Sync needs attention: ${event.detail}`, 'error')
    }
    window.addEventListener('ams-queue-change', queueChanged)
    window.addEventListener('ams-sync-error', syncErrorHandler)
    const online = () => setOffline(false)
    const offlineHandler = () => setOffline(true)
    window.addEventListener('online', online)
    window.addEventListener('offline', offlineHandler)
    return () => {
      cancelled = true
      if (timeoutId !== null) window.clearTimeout(timeoutId)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offlineHandler)
      window.removeEventListener('ams-queue-change', queueChanged)
      window.removeEventListener('ams-sync-error', syncErrorHandler)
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

  const refresh = useCallback(async ({ afterWrite = false } = {}) => {
    const isSheets = import.meta.env.VITE_DATA_MODE === 'sheets'
    if (afterWrite && isSheets && typeof dataAdapter.consumeInMemorySyncedState === 'function') {
      const syncedState = dataAdapter.consumeInMemorySyncedState()
      const needsBgRefresh = typeof dataAdapter.consumeNeedsBackgroundRefresh === 'function'
        ? dataAdapter.consumeNeedsBackgroundRefresh()
        : false
      if (syncedState) {
        setState(syncedState)
        setHasRemoteUpdates(false)
        setSyncStatus('synced')
        setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
        setSyncError('')
        if (needsBgRefresh) {
          void dataAdapter.getState().then((fresh) => {
            if (!isDirtyRef.current()) {
              setState(fresh)
              setHasRemoteUpdates(false)
              setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
            } else {
              setHasRemoteUpdates(true)
            }
          }).catch(() => {})
        }
        return syncedState
      }
    }
    backendOutdatedRef.current = false
    setBackendOutdated(false)
    if (isSheets) setSyncStatus('syncing')
    try {
      const next = await dataAdapter.getState()
      setState(next)
      setHasRemoteUpdates(false)
      if (isSheets) {
        setSyncStatus('synced')
        setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
        setSyncError('')
      }
      return next
    } catch (err) {
      if (isSheets) {
        setSyncStatus('error')
        setSyncError(formatFriendlyError(err))
      }
      throw err
    }
  }, [])

  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  useEffect(() => {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets') return undefined
    if (!role || offline || typeof dataAdapter.getVersion !== 'function') return undefined

    let checking = false
    const checkVersion = async () => {
      if (checking) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      if (syncStatusRef.current === 'syncing' || backendOutdatedRef.current) return
      checking = true
      try {
        const res = await dataAdapter.getVersion()
        backendOutdatedRef.current = false
        setBackendOutdated(false)
        const remoteVersion = Number(res?.dataVersion ?? 0)
        const localVersion = Number(typeof dataAdapter.getDataVersion === 'function' ? dataAdapter.getDataVersion() : 0)
        if (Number.isFinite(remoteVersion) && remoteVersion > 0 && remoteVersion !== localVersion) {
          if (!isDirtyRef.current() && syncStatusRef.current !== 'syncing') {
            await refreshRef.current()
            const afterRefreshVer = Number(typeof dataAdapter.getDataVersion === 'function' ? dataAdapter.getDataVersion() : 0)
            if (afterRefreshVer < remoteVersion && typeof dataAdapter.setDataVersion === 'function') {
              dataAdapter.setDataVersion(remoteVersion)
            } else {
              flash('School records synced with latest changes from Google Sheet.')
            }
          } else {
            if (localVersion <= 1 && remoteVersion > localVersion && typeof dataAdapter.setDataVersion === 'function') {
              dataAdapter.setDataVersion(remoteVersion)
            } else {
              setHasRemoteUpdates(true)
            }
          }
        } else {
          setHasRemoteUpdates(false)
          setSyncStatus((prev) => (prev === 'error' ? 'synced' : prev))
          setSyncError('')
        }
      } catch (err) {
        if (/unknown read action/i.test(err?.message || '')) {
          backendOutdatedRef.current = true
          setBackendOutdated(true)
          setSyncStatus((prev) => (prev === 'error' ? 'synced' : prev))
          setSyncError((prev) => (/unknown read action/i.test(prev) ? '' : prev))
          return
        }
        setSyncStatus('error')
        setSyncError(formatFriendlyError(err))
      } finally {
        checking = false
      }
    }

    void checkVersion()
    const timer = window.setInterval(checkVersion, 25000)
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void checkVersion()
      }
    }
    const onFocusOrPageShow = () => {
      void checkVersion()
    }
    const onBackOnline = () => {
      if (typeof dataAdapter.syncQueue === 'function') {
        void dataAdapter.syncQueue().then(() => checkVersion()).catch(() => {})
      } else {
        void checkVersion()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', onFocusOrPageShow)
    window.addEventListener('pageshow', onFocusOrPageShow)
    window.addEventListener('online', onBackOnline)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onFocusOrPageShow)
      window.removeEventListener('pageshow', onFocusOrPageShow)
      window.removeEventListener('online', onBackOnline)
    }
  }, [role, offline, flash])

  const handleLoadFullHistory = useCallback(async () => {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets') return
    setLoadingFullHistory(true)
    try {
      const next = await dataAdapter.getState({ allYears: true, fullHistory: true })
      setState(next)
      setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
    } catch (err) {
      flash(formatFriendlyError(err), 'error')
    } finally {
      setLoadingFullHistory(false)
    }
  }, [flash])

  const hasUnsavedDrafts = isDirty()
  useEffect(() => {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets') return
    if (!role || offline || !state?.activeYear || dataAdapter.loadedAllYears || fetchingAllYearsRef.current) return
    const selectedDate = parseMonthYear(month)
    const selYear = selectedDate.getFullYear()
    const selMonthIdx = selectedDate.getMonth()
    const activeYr = Number(state.activeYear)
    const inActiveWindow = selYear === activeYr || selYear === activeYr + 1 || (selYear === activeYr - 1 && selMonthIdx === 11)
    if (inActiveWindow) return
    fetchingAllYearsRef.current = true
    void dataAdapter.getState({ allYears: true, fullHistory: true })
      .then((next) => {
        setState(next)
        setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
      })
      .catch(() => {})
      .finally(() => { fetchingAllYearsRef.current = false })
  }, [month, role, offline, state?.activeYear])

  useEffect(() => {
    if (import.meta.env.VITE_DATA_MODE !== 'sheets') return
    if (!hasRemoteUpdates || offline || !role || hasUnsavedDrafts || syncStatusRef.current === 'syncing') return
    refreshRef.current()
      .then(() => flash('School records updated with latest changes from Google Sheet.'))
      .catch(() => {})
  }, [hasRemoteUpdates, hasUnsavedDrafts, offline, role, flash])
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
          : { remaining: Number(student.previousYearArrears ?? student.previousRemaining ?? 0) }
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
  const pushAppHistory = useCallback((targetPage, studentId = null, mode = 'push') => {
    if (typeof window === 'undefined' || !window.history) return
    const nextHistoryState = {
      __amsNav: true,
      page: targetPage || 'Dashboard',
      studentId: studentId || null,
    }
    try {
      if (mode === 'replace') window.history.replaceState(nextHistoryState, '')
      else window.history.pushState(nextHistoryState, '')
    } catch {
      // Ignore history API restrictions
    }
  }, [])

  const applyPageState = useCallback((nextPage, studentObj = null) => {
    const safePage = nextPage || 'Dashboard'
    setPage(safePage)
    setTab(safePage)
    if (safePage === 'Student Profile' && studentObj) {
      setSelectedStudent(studentObj)
    } else if (safePage !== 'Student Profile') {
      setSelectedStudent(null)
    }
  }, [])

  const navigate = (nextPage) => {
    if (nextPage === page) return true
    return confirmNavigation(() => {
      setSettingsDirty(false)
      setResultsDirty(false)
      applyPageState(nextPage)
      pushAppHistory(nextPage)
    })
  }

  const save = async (collection, record) => {
    try {
      await dataAdapter.save(collection, record, username)
      await refresh({ afterWrite: true })
      flash('Saved successfully.')
    } catch (error) {
      flash(`Could not save: ${formatFriendlyError(error)}`, 'error')
    }
  }

  const saveMarks = async (marks, options = {}) => {
    try {
      await dataAdapter.saveMarks(marks, username)
      await refresh({ afterWrite: true })
      if (!options?.silentSuccess) {
        flash('Marks saved successfully.')
      }
      return true
    } catch (error) {
      if (!options?.silentError) {
        flash(`Could not save marks: ${formatFriendlyError(error)}`, 'error')
      }
      if (options?.throwOnError) throw error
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
      await refresh({ afterWrite: true })
      flash('Payment saved and remaining balance updated.')
    } catch (error) {
      flash(`Could not save payment: ${formatFriendlyError(error)}`, 'error')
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
      await refresh({ afterWrite: true })
      applyPageState('Students')
      if (page !== 'Students') pushAppHistory('Students')
      setQuery('')
      setClassFilter('All Classes')
      setShowAdmission(false)
      flash('Student added successfully.')
      return true
    } catch (error) {
      flash(`Could not add student: ${formatFriendlyError(error)}`, 'error')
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
      const next = await refresh({ afterWrite: true })
      setSelectedStudent(next.students.find((student) => String(student.id) === String(editingStudent.id)) || null)
      setEditingStudent(null)
      flash('Student details updated successfully.')
      return true
    } catch (error) {
      flash(`Could not update student: ${formatFriendlyError(error)}`, 'error')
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
      await refresh({ afterWrite: true })
      applyPageState('Students')
      if (page !== 'Students') pushAppHistory('Students')
      flash(`${student.name} marked as ${status}.`)
    } catch (error) {
      flash(`Could not update student status: ${formatFriendlyError(error)}`, 'error')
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
      const next = await refresh({ afterWrite: true })
      const refreshedStudent = next.students.find((s) => String(s.id) === String(readmittingStudent.id))
      setSelectedStudent(refreshedStudent || updated)
      flash(`${refreshedStudent?.name || 'Student'} successfully re-admitted to ${options.className}.`)
      setReadmittingStudent(null)
      return true
    } catch (error) {
      flash(`Could not re-admit student: ${formatFriendlyError(error)}`, 'error')
      throw error
    }
  }

  const deleteStudent = async (student) => {
    if (!window.confirm(`Permanently delete ${student.name} (Reg. No. ${student.regNo})? The student record will be removed; existing fee, payment and marks history will be retained.`)) return
    try {
      await dataAdapter.removeStudent(student.id, username, role)
      await refresh({ afterWrite: true })
      applyPageState('Students')
      if (page !== 'Students') pushAppHistory('Students')
      flash(`${student.name} was deleted.`)
    } catch (error) {
      flash(`Could not delete student: ${formatFriendlyError(error)}`, 'error')
    }
  }

  const makeBills = async (targetMonth = month) => {
    const scopeClass = classFilter === 'All Classes' ? '' : classFilter
    const scopedStudents = activeStudents.filter((s) => !scopeClass || s.className === scopeClass)
    const monthBills = (state?.bills || []).filter((b) => b.month === targetMonth)
    if (scopedStudents.length > 0 && monthBills.length > 0) {
      const billedIds = new Set(monthBills.map((b) => String(b.studentId)))
      const unbilled = scopedStudents.filter((s) => !billedIds.has(String(s.id)) && !billedIds.has(String(s.regNo)))
      if (unbilled.length === 0) {
        flash(`Fee for ${targetMonth} is already generated. You can print fee vouchers anytime!`, 'info')
        return
      }
    }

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
      const result = await dataAdapter.generateBills({ month: targetMonth, className: scopeClass }, username)
      await refresh()
      if (!result || result.generated === 0 || result.alreadyGenerated) {
        flash(`Fee for ${targetMonth} is already generated. You can print fee vouchers anytime!`, 'info')
      } else {
        flash(`${result.generated} new student bills are ready for ${targetMonth}.`)
      }
    } catch (error) {
      flash(`Could not make bills: ${formatFriendlyError(error)}`, 'error')
    }
  }

  const clearResultsForTerm = async (term) => {
    try {
      await dataAdapter.clearResultsTerm({ term })
      await refresh()
      flash(`All exam marks for ${term} have been cleared.`)
    } catch (error) {
      flash(`Could not clear marks: ${formatFriendlyError(error)}`, 'error')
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
          flash(`Could not delete exam marks: ${formatFriendlyError(error)}`, 'error')
        }
      },
    })
  }

  const navSnapshotRef = useRef({})
  navSnapshotRef.current = {
    signedIn: Boolean(role && state),
    page,
    selectedStudent,
    students: state?.students || [],
    hasOverlay: Boolean(appConfirm || preview || readmittingStudent || editingStudent || showAdmission || userMenuOpen || mobileMenuOpen),
  }

  useEffect(() => {
    if (!role || !state) return undefined
    const curState = typeof window !== 'undefined' ? window.history?.state : null
    if (!curState || !curState.__amsNav) {
      pushAppHistory(page || 'Dashboard', selectedStudent?.id || null, 'replace')
    }
    const handlePopState = (event) => {
      const snap = navSnapshotRef.current
      if (!snap.signedIn) return
      if (snap.hasOverlay) {
        if (appConfirm && !appConfirmBusy) setAppConfirm(null)
        else if (preview) setPreview(null)
        else if (readmittingStudent) setReadmittingStudent(null)
        else if (editingStudent) setEditingStudent(null)
        else if (showAdmission) setShowAdmission(false)
        else if (userMenuOpen) setUserMenuOpen(false)
        else if (mobileMenuOpen) setMobileMenuOpen(false)
        pushAppHistory(snap.page, snap.selectedStudent?.id || null)
        return
      }
      const histState = event.state
      const rawTargetPage = histState?.__amsNav ? (histState.page || 'Dashboard') : 'Dashboard'
      const targetStudent = rawTargetPage === 'Student Profile' && histState?.studentId
        ? snap.students.find((s) => String(s.id) === String(histState.studentId)) || null
        : null
      const resolvedPage = (rawTargetPage === 'Student Profile' && !targetStudent) ? 'Students' : rawTargetPage

      if (!histState?.__amsNav) {
        if (snap.page !== 'Dashboard') {
          confirmNavigation(() => {
            setSettingsDirty(false)
            setResultsDirty(false)
            applyPageState('Dashboard')
            pushAppHistory('Dashboard')
          }) || pushAppHistory(snap.page, snap.selectedStudent?.id || null)
        } else {
          pushAppHistory('Dashboard')
        }
        return
      }

      if (resolvedPage === snap.page && (!targetStudent || targetStudent.id === snap.selectedStudent?.id)) {
        return
      }

      const proceeded = confirmNavigation(() => {
        setSettingsDirty(false)
        setResultsDirty(false)
        applyPageState(resolvedPage, targetStudent)
      })
      if (!proceeded) {
        pushAppHistory(snap.page, snap.selectedStudent?.id || null)
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [
    role,
    Boolean(state),
    appConfirm,
    appConfirmBusy,
    preview,
    readmittingStudent,
    editingStudent,
    showAdmission,
    userMenuOpen,
    mobileMenuOpen,
    confirmNavigation,
    applyPageState,
    pushAppHistory,
  ])

  const handleSignOut = () => {
    setActiveSession(null)
    try {
      localStorage.removeItem('ams-sheets-token')
      localStorage.removeItem('ams-sheets-user')
    } catch {}
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      try { window.history.replaceState(null, '') } catch {}
    }
    setRole('')
    setUsername('')
    setSelectedStudent(null)
    setPage('Dashboard')
    setTab('Dashboard')
    setUserMenuOpen(false)
  }

  if (!state) return (
    <div className="loading-screen">
      <img src="/ams_logo.png" alt="AMS Model School" />
      {loadError ? (
        <div className="loading-error" role="alert" style={{ textAlign: 'center' }}>
          <p>Could not open the school register: {formatFriendlyError(loadError)}</p>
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
        sessionBanner={sessionBanner}
        onLogin={async (selectedRole, name, password) => {
          try {
            const account = await dataAdapter.login(name, password, selectedRole)
            const effectiveRole = account.role || selectedRole
            const effectiveName = account.name || name
            if (import.meta.env.VITE_DATA_MODE === 'sheets') {
              const preloaded = typeof dataAdapter.consumePreloadedLoginState === 'function'
                ? dataAdapter.consumePreloadedLoginState()
                : null
              if (preloaded) {
                setState(preloaded)
                setHasRemoteUpdates(false)
                setSyncStatus('synced')
                setLastSyncedAt(typeof dataAdapter.getLastSyncedAt === 'function' ? dataAdapter.getLastSyncedAt() : new Date().toISOString())
                setSyncError('')
              } else {
                try {
                  await refresh()
                } catch (loadErr) {
                  try {
                    localStorage.removeItem('ams-sheets-token')
                    localStorage.removeItem('ams-sheets-user')
                  } catch {}
                  throw new Error(
                    `Signed in, but could not load school data from Google Sheet: ${formatFriendlyError(loadErr)}`
                  )
                }
              }
            }
            setRole(effectiveRole)
            setUsername(effectiveName)
            setSessionBanner('')
            setActiveSession({ role: effectiveRole, username: effectiveName })
          } catch (error) {
            throw new Error(formatFriendlyError(error))
          }
        }}
      />
    )
  }

  const visibleNavigation = NAVIGATION.filter(([label]) => !(label === 'History' && role !== 'Owner'))
  const openProfile = (student) => {
    confirmNavigation(() => {
      applyPageState('Student Profile', student)
      pushAppHistory('Student Profile', student?.id || null)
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
        <div className="brand-block">
          <img src={state.settings.logo || '/ams_logo.png'} alt="AMS logo" />
          <div className="brand-title">
            <span>{state.settings.schoolName || 'AMS Model School'}</span>
            <small>Student Register</small>
          </div>
        </div>
        <nav>
          {NAVIGATION_MAIN.map(([label, Icon]) => (
            <button
              className={page === label ? 'nav-link active' : 'nav-link'}
              key={label}
              onClick={() => {
                if (label === 'Settings') setSettingsInitialSection('')
                navigate(label)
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
              onClick={() => navigate(label)}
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
            {import.meta.env.VITE_DATA_MODE === 'sheets' && (
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border whitespace-nowrap ${
                    syncStatus === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : syncStatus === 'syncing'
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                  title={syncError || (lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleTimeString()}` : 'Google Sheet sync')}
                >
                  <span>{syncStatus === 'error' ? 'Sync error' : syncStatus === 'syncing' ? 'Syncing…' : 'Connected'}</span>
                  {lastSyncedAt && syncStatus !== 'error' && (
                    <span className="text-[11px] opacity-80 tabular-nums">
                      · {new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className={`backup-button whitespace-nowrap shrink-0 ${hasRemoteUpdates ? 'ring-2 ring-blue-500 border-blue-400 text-blue-800 bg-blue-50' : ''}`}
                  onClick={() => confirmNavigation(() => refresh().catch(() => {}))}
                  disabled={syncStatus === 'syncing'}
                  title="Refresh data from Google Sheet"
                >
                  <RefreshCw size={16} className={syncStatus === 'syncing' ? 'animate-spin' : ''} />
                  <span>Refresh</span>
                </button>
              </div>
            )}
            <span className="top-divider" />
            <div className="user-menu-wrap" ref={userMenuRef}>
              <button type="button" className="user-menu-btn" onClick={() => setUserMenuOpen((open) => !open)} aria-label="User menu" aria-expanded={userMenuOpen}>
                <span className="user-avatar">{(username || 'U')[0]}</span>
                <span className="user-label">{username || 'User'}<small>{role}</small></span>
                <ChevronDown size={14} className="text-slate-400" />
              </button>
              {userMenuOpen && (
                <div className="user-dropdown" role="menu" aria-label="Account and display preferences">
                  <div className="user-dropdown-header">
                    <strong className="text-sm text-slate-800">{username}</strong>
                    <span className="text-xs text-slate-500 font-medium">{role} Access</span>
                  </div>
                  <div className="text-size-section">
                    <span className="text-size-title">Text Size</span>
                    <div className="text-size-options">
                      <button type="button" className={`text-size-opt ${textSize === 'normal' ? 'active' : ''}`} onClick={() => { setTextSize('normal'); setUserMenuOpen(false) }}>Normal</button>
                      <button type="button" className={`text-size-opt ${textSize === 'large' ? 'active' : ''}`} onClick={() => { setTextSize('large'); setUserMenuOpen(false) }}>Large</button>
                      <button type="button" className={`text-size-opt ${textSize === 'xlarge' ? 'active' : ''}`} onClick={() => { setTextSize('xlarge'); setUserMenuOpen(false) }}>Extra Large</button>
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

        {mobileMenuOpen && <div className="mobile-menu-panel" ref={mobileMenuRef}>{visibleNavigation.map(([label, Icon]) => <button key={label} onClick={() => { if (label === 'Settings') setSettingsInitialSection(''); if (navigate(label)) setMobileMenuOpen(false) }}><Icon size={17} />{label}</button>)}</div>}
        {((role === 'Owner' && !nameBannerDismissed && migrationCount > 0) || offline || (!offline && queuedWrites > 0) || (!offline && backendOutdated) || (!offline && hasRemoteUpdates) || (!offline && syncStatus === 'error' && syncError)) && (
          <div className="global-alerts-stack">
            {role === 'Owner' && !nameBannerDismissed && migrationCount > 0 && (
              <AlertBox
                type="warning"
                title="Account setup required"
                className="name-migration-banner"
                message="Please set the real names in Settings > Users."
                actions={(
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setNameBannerDismissed(true)
                      try { sessionStorage.setItem('ams-name-banner-dismissed', 'true') } catch {}
                      setSettingsInitialSection('Users and security')
                      navigate('Settings')
                    }}
                  >
                    Open Users
                  </Button>
                )}
                onDismiss={() => {
                  setNameBannerDismissed(true)
                  try { sessionStorage.setItem('ams-name-banner-dismissed', 'true') } catch {}
                }}
              />
            )}
            {offline && (
              <AlertBox
                type="warning"
                title="Working offline"
                className="offline-banner"
                message="You’re offline — your school data is safely stored on this device."
              />
            )}
            {!offline && queuedWrites > 0 && (
              <AlertBox
                type="warning"
                role="status"
                title="Unsaved changes waiting to sync"
                message={`${queuedWrites} ${queuedWrites === 1 ? 'change' : 'changes'} not saved yet.`}
                actions={(
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={retryingQueue}
                      onClick={async () => {
                        if (typeof dataAdapter.syncQueue !== 'function') return
                        setRetryingQueue(true)
                        try {
                          const res = await dataAdapter.syncQueue()
                          setQueuedWrites(typeof dataAdapter.getPendingCount === 'function' ? dataAdapter.getPendingCount() : getQueuedWriteCount())
                          if (res?.remaining === 0) {
                            await refresh()
                            flash('All pending changes saved to Google Sheet.')
                          } else if (res?.error) {
                            flash(`Sync retry failed: ${formatFriendlyError(res.error)}`, 'error')
                          } else if (res?.remaining > 0) {
                            flash('Pending changes could not be saved yet. Sign in again or click Clear.', 'warning')
                          }
                        } finally {
                          setRetryingQueue(false)
                        }
                      }}
                    >
                      {retryingQueue ? 'Retrying…' : 'Retry now'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={retryingQueue}
                      onClick={() => {
                        if (typeof dataAdapter.clearQueue === 'function') dataAdapter.clearQueue()
                        else clearPendingWrites()
                        setQueuedWrites(0)
                        flash('Cleared pending unsaved changes from this browser.')
                        refresh().catch(() => {})
                      }}
                    >
                      Clear
                    </Button>
                  </>
                )}
              />
            )}
            {!offline && backendOutdated && (
              <AlertBox
                type="warning"
                role="status"
                title="Google Sheet script update needed"
                message={role === 'Owner'
                  ? 'Google Apps Script is running an older deployment version. In Google Sheet → Extensions → Apps Script, paste backend/Code.gs (v2.5.0), click Deploy → Manage deployments → Edit → Version: New version → Deploy.'
                  : 'Google Sheet script needs a New version update by the School Owner.'}
                actions={(
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={syncStatus === 'syncing'}
                    onClick={() => refresh().catch(() => {})}
                  >
                    {syncStatus === 'syncing' ? 'Checking…' : 'Refresh'}
                  </Button>
                )}
              />
            )}
            {!offline && hasRemoteUpdates && (
              <AlertBox
                type="info"
                role="status"
                icon={RefreshCw}
                title="Updated school records available"
                message="New changes saved from another session. Click Refresh."
                actions={(
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={syncStatus === 'syncing'}
                    onClick={() => confirmNavigation(() => refresh().catch(() => {}))}
                  >
                    {syncStatus === 'syncing' ? 'Refreshing…' : 'Refresh'}
                  </Button>
                )}
              />
            )}
            {!offline && syncStatus === 'error' && syncError && (
              <AlertBox
                type="error"
                role="alert"
                title="Sync attention needed"
                message={formatFriendlyError(syncError)}
                actions={(
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => refresh().catch(() => {})}
                  >
                    Retry
                  </Button>
                )}
              />
            )}
          </div>
        )}
        <ToastViewport toasts={toasts} onClose={dismissToast} />
        <main className={`page-content${toasts.length ? ' has-toasts' : ''}`} style={toasts.length ? { '--toast-count': Math.min(toasts.length, 5) } : undefined}>
          <ErrorBoundary key={page} pageName={page} onReset={() => { applyPageState('Dashboard'); pushAppHistory('Dashboard') }}>
            {page === 'Dashboard' && <Dashboard students={activeStudents} bills={currentBills} payments={state.payments || []} month={month} advanceCredits={state.advanceCredits || []} expected={expected} received={receivedTotal} waived={waived} settings={state.settings} onNavigate={navigate} onAdd={() => setShowAdmission(true)} onSearch={() => document.querySelector('.top-search input')?.focus()} onProfile={openProfile} />}
            {page === 'Students' && <StudentsPage students={visibleStudentRecords} totalStudentsCount={allStudents.length} classes={classes} classFilter={classFilter} setClassFilter={setClassFilter} onProfile={openProfile} onNavigate={navigate} onAdd={() => setShowAdmission(true)} bills={currentBills} payments={state.payments || []} month={month} settings={state.settings} advanceCredits={state.advanceCredits || []} />}
            {page === 'Student Profile' && selectedStudent && <ProfilePage student={selectedStudent} state={state} month={month} billsMap={currentBills} onPreview={setPreview} onBack={() => navigate('Students')} onSelectStudent={setSelectedStudent} onEditStudent={() => setEditingStudent(selectedStudent)} onReadmit={(student) => setReadmittingStudent(student)} role={role} username={username} onChangeStatus={changeStudentStatus} onDeleteStudent={deleteStudent} refresh={refresh} flash={flash} />}
            {page === 'Fee Register' && <FeeRegister students={visibleStudents} allStudents={activeStudents} state={state} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onSave={save} onSetReceived={setReceived} refresh={refresh} flash={flash} onProfile={openProfile} expanded={expandedFamilies} setExpanded={setExpandedFamilies} onPreview={setPreview} onMakeBills={makeBills} role={role} username={username} />}
            {page === 'Bills & Print' && <BillsPage students={visibleStudents} month={month} setMonth={setMonth} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} bills={currentBills} onMakeBills={makeBills} onPreview={setPreview} role={role} state={state} onOpenFeeRegister={() => navigate('Fee Register')} />}
            {page === 'Results' && <ResultsPage students={activeStudents} state={state} onSaveMarks={saveMarks} onPreview={setPreview} classFilter={classFilter} classes={classes} setClassFilter={setClassFilter} flash={flash} onDirtyChange={setResultsDirty} onProfile={openProfile} onNavigate={navigate} setSettingsInitialSection={setSettingsInitialSection} refresh={refresh} username={username} role={role} onDeleteAllMarks={deleteAllWrongMarks} />}
            {page === 'Promotion' && <PromotionPage students={activeStudents} state={state} onSave={save} refresh={refresh} flash={flash} role={role} />}
            {page === 'Reports' && <ReportsPage students={activeStudents} bills={currentBills} payments={state.payments || []} settings={state.settings} advanceCredits={state.advanceCredits || []} month={month} setMonth={setMonth} onPreview={setPreview} role={role} username={username} refresh={refresh} flash={flash} />}
            {page === 'History' && role === 'Owner' && (
              <HistoryPage
                history={state.history || []}
                historyTrimmed={Boolean(state.historyTrimmed)}
                totalHistoryCount={state.totalHistoryCount || (state.history || []).length}
                loadingFullHistory={loadingFullHistory}
                onLoadFullHistory={handleLoadFullHistory}
              />
            )}
            {page === 'Settings' && <SettingsPage state={state} refresh={refresh} flash={flash} role={role} username={username} onDirtyChange={setSettingsDirty} initialSection={settingsInitialSection} />}
          </ErrorBoundary>
          <button className="help-button no-print" title={`Help for ${page}`} onClick={() => flash(`${PAGE_DESCRIPTIONS[page] || 'Choose a school task from the menu.'} If you need help, contact the school Owner.`)}> ? <span>Help</span></button>
        </main>
      </div>

      {/* Sticky Bar for Unsaved Changes */}
      {isDirty() && (
        <div className="unsaved-sticky-bar fixed bottom-[60px] min-[821px]:bottom-0 left-0 min-[821px]:left-[220px] min-[1151px]:left-[248px] right-0 z-40 bg-amber-50/95 backdrop-blur-sm border-t-2 border-amber-400 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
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
                  const ok = await saveAll({ throwOnError: true, silentSuccess: true, silentError: true })
                  if (ok !== false) {
                    flash('All changes saved successfully.')
                  } else {
                    flash('Please review invalid fields before saving.', 'error')
                  }
                } catch (err) {
                  flash(`Could not save: ${formatFriendlyError(err)}`, 'error')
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

function downloadClassResultCsv({ state, className = 'All Classes', term = 'First Term', session = '', results: precomputedResults = null, students: precomputedStudents = null } = {}) {
  const students = (precomputedStudents || (state?.students || []).filter((s) =>
    (s.status || 'Active') !== 'Left School' && (className === 'All Classes' || s.className === className),
  ))
  const settings = { ...DEFAULT_SETTINGS, ...(state?.settings || {}) }
  const termLower = String(term || '').trim().toLowerCase()
  const results = precomputedResults || calculateClassResults(students.map((st) => {
    const classMarksForStu = (state?.marks || []).filter((entry) =>
      String(entry.term || '').trim().toLowerCase() === termLower
      && sessionsMatch(entry.session, session)
      && (String(entry.className || '').trim().toLowerCase() === String(st.className || '').trim().toLowerCase()
        || matchesStudentId(entry, st.id, st.regNo)),
    )
    const stuOralEnabled = isClassOralEnabled(st.className, settings, classMarksForStu)
    const stuSubs = resolveClassSubjectsForMarks(st.className, settings, classMarksForStu)
    return {
      id: st.id,
      student: st,
      marks: stuSubs.map((sub) => {
        const m = classMarksForStu.find((entry) =>
          matchesStudentId(entry, st.id, st.regNo)
          && String(entry.subject || '').trim().toLowerCase() === String(sub.subject || '').trim().toLowerCase(),
        )
        return {
          subject: sub.subject,
          written: Number(m?.written || 0),
          oral: stuOralEnabled ? Number(m?.oral || 0) : 0,
          maxWritten: Number(sub.maxWritten),
          maxOral: stuOralEnabled ? Number(sub.maxOral || 0) : 0,
          passMarks: sub.passMarks !== undefined ? Number(sub.passMarks) : undefined,
          absent: Boolean(m?.absent || m?.wholeTermAbsent),
        }
      }),
    }
  }), settings.grades || DEFAULT_SETTINGS.grades, settings.absentRule, {
    overallPassPercentage: settings.passPercentage,
    failedStudentsGetPosition: settings.failedStudentsGetPosition,
    defaultSubjectPassPercent: settings.subjectPassPercentage ?? 33,
  })
  const resultMap = new Map(results.map((r) => [String(r.id), r]))
  const escapeCsv = (val) => {
    const str = String(val ?? '')
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str
  }
  const rows = [
    ['Reg. No.', 'Student Name', "Father's Name", 'Class', 'Term', 'Obtained', 'Total Marks', 'Percentage', 'Grade', 'Position'],
    ...students.map((s) => {
      const r = resultMap.get(String(s.id))
      return [
        s.regNo || '',
        s.name || '',
        s.fatherName || '',
        s.className || '',
        term,
        r?.total ?? r?.obtained ?? 0,
        r?.maximum ?? r?.max ?? 0,
        r?.percentage !== undefined ? `${Number(r.percentage).toFixed(1)}%` : '0%',
        r?.grade || '',
        r?.position || '-',
      ]
    }),
  ]
  const csv = rows.map((row) => row.map(escapeCsv).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `AMS-Results-${String(className).replace(/\s+/g, '-')}-${String(term).replace(/\s+/g, '-')}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

function AuthPortalLayout({ settings, children }) {
  const schoolTitle = settings?.schoolName || 'AMS Model School'
  const logoSrc = settings?.logo || '/ams_logo.png'
  return (
    <div className="login-portal-shell">
      <div className="login-hero-backdrop" aria-hidden="true">
        <img
          src={founderHeroImg}
          alt=""
          referrerPolicy="no-referrer"
          className="login-hero-img"
        />
        <div className="login-hero-scrim" />
      </div>

      <div className="login-portal-grid">
        <div className="login-editorial-panel">
          <div className="login-portal-brand">
            <div className="login-brand-logo">
              <img src={logoSrc} alt={`${schoolTitle} emblem`} />
            </div>
            <div className="min-w-0">
              <span className="login-portal-kicker">Official School Portal</span>
              <h1 className="login-portal-school">{schoolTitle}</h1>
            </div>
          </div>

          <div className="login-editorial-copy">
            <h2>
              Quality Education.
              <span className="login-headline-accent">Disciplined Future.</span>
            </h2>
            <p>
              Unified school office register for student admissions, monthly fee billing, and official exam records.
            </p>
          </div>

          <ul className="login-editorial-list">
            <li>
              <span className="login-feature-index">01</span>
              <span>Student Register &amp; Family Profiles</span>
            </li>
            <li>
              <span className="login-feature-index">02</span>
              <span>Monthly Fee Vouchers &amp; Ledger</span>
            </li>
            <li>
              <span className="login-feature-index">03</span>
              <span>Examinations &amp; Official Result Cards</span>
            </li>
          </ul>
        </div>

        <div className="login-form-card">
          <div className="login-mobile-hero">
            <img
              src={founderHeroImg}
              alt={`${schoolTitle} Founder`}
              referrerPolicy="no-referrer"
              className="login-mobile-portrait"
            />
            <div className="login-mobile-meta">
              <div className="login-mobile-brand-row">
                <img src={logoSrc} alt={`${schoolTitle} emblem`} className="login-mobile-crest" />
                <div className="min-w-0">
                  <span className="block text-[11px] font-semibold text-blue-200 tracking-wide">Official Portal</span>
                  <strong className="block text-sm font-extrabold text-white truncate">{schoolTitle}</strong>
                </div>
              </div>
              <p className="text-base font-extrabold text-white m-0 leading-tight tracking-tight">
                Quality Education. Disciplined Future.
              </p>
            </div>
          </div>
          <div className="login-card-content">
            {children}
          </div>
        </div>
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
    <AuthPortalLayout settings={{ ...settings, schoolName }}>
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
    </AuthPortalLayout>
  )
}

export function Login({ onLogin, settings = DEFAULT_SETTINGS, sessionBanner = '' }) {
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
    offline: false,
    accessError: false,
    outdatedBackend: false,
    version: '',
    sheetsReady: null,
    message: '',
  }))
  const mountedRef = useRef(true)
  const retryTimerRef = useRef(null)
  const initialAutoRetriedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current)
    }
  }, [])
  const verifySheetsConnection = useCallback(async (isManual = false) => {
    if (!isSheetsMode || !import.meta.env.VITE_APPS_SCRIPT_URL || typeof dataAdapter.checkConnection !== 'function') return
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
    if (isManual) initialAutoRetriedRef.current = true
    setSheetsStatus((prev) => ({ ...prev, checking: true }))
    const res = await dataAdapter.checkConnection()
    if (!mountedRef.current) return
    const shouldAutoRetry = !isManual
      && !initialAutoRetriedRef.current
      && !res?.connected
      && !res?.offline
      && !res?.outdatedBackend
      && res?.urlValid !== false
      && (typeof navigator === 'undefined' || navigator.onLine !== false)
    if (shouldAutoRetry) {
      initialAutoRetriedRef.current = true
      retryTimerRef.current = setTimeout(() => {
        if (mountedRef.current) verifySheetsConnection(true)
      }, 1200)
      return
    }
    setSheetsStatus({
      checking: false,
      connected: Boolean(res?.connected),
      offline: Boolean(res?.offline),
      accessError: Boolean(res?.accessError),
      outdatedBackend: Boolean(res?.outdatedBackend),
      version: res?.version || '',
      sheetsReady: res?.sheetsReady ?? null,
      message: res?.message || '',
    })
  }, [isSheetsMode])
  useEffect(() => {
    verifySheetsConnection(false)
  }, [verifySheetsConnection])
  useEffect(() => {
    if (!isSheetsMode || !import.meta.env.VITE_APPS_SCRIPT_URL) return undefined
    const recheckIfNeeded = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (!sheetsStatus.checking && sheetsStatus.connected === false && !submitting) {
        verifySheetsConnection(true)
      }
    }
    window.addEventListener('focus', recheckIfNeeded)
    window.addEventListener('online', recheckIfNeeded)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', recheckIfNeeded)
    return () => {
      window.removeEventListener('focus', recheckIfNeeded)
      window.removeEventListener('online', recheckIfNeeded)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', recheckIfNeeded)
    }
  }, [isSheetsMode, sheetsStatus.checking, sheetsStatus.connected, submitting, verifySheetsConnection])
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
    const targetName = isSheetsMode ? sheetsAccountName.replace(/[\u00a0\s]+/g, ' ').trim() : (effectiveSelectedUser?.name || role)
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
      const friendly = formatFriendlyError(loginError)
      const isConnErr = /no internet connection|unable to reach the school server|could not connect to the school server|connection took too long/i.test(friendly)
      if (isSheetsMode && sheetsStatus.connected === false) {
        verifySheetsConnection(true)
        if (isConnErr) {
          setError('')
        } else {
          setError(friendly)
        }
      } else {
        setError(friendly)
      }
      setLockout(getLockoutState())
    } finally {
      setSubmitting(false)
    }
  }

  const loginDisabled = lockout.isLocked || (!isSheetsMode && roleUsers.length === 0)

  return (
    <AuthPortalLayout settings={settings}>
            <div className="login-form-header">
              <span className="eyebrow">SCHOOL OFFICE</span>
              <h2>Welcome back</h2>
              <p>Choose your account and enter your password.</p>
              {sessionBanner && (
                <AlertBox
                  type="warning"
                  role="alert"
                  className="mt-3"
                  title="Session Notice"
                  message={sessionBanner}
                />
              )}
              {isSheetsMode && (
                !import.meta.env.VITE_APPS_SCRIPT_URL ? (
                  <AlertBox
                    type="warning"
                    className="mt-3"
                    title="Server link not configured"
                    message="School server link is not connected yet. Contact your admin."
                  />
                ) : (sheetsStatus.checking || (submitting && sheetsStatus.connected === false)) ? (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700">
                    Checking School Google Sheet connection...
                  </div>
                ) : sheetsStatus.connected ? (
                  <div className="mt-2 space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 shadow-[0_4px_12px_-4px_rgba(16,185,129,.22)]">
                      <CheckCircle2 size={14} className="text-emerald-600" /> Connected to School Google Sheet
                      {sheetsStatus.version ? ` · v${sheetsStatus.version}` : ''}
                    </div>
                    {sheetsStatus.sheetsReady === false && (
                      <AlertBox
                        type="warning"
                        title="Google Sheet setup incomplete"
                      >
                        School Google Sheet tabs are not initialized yet. Run <strong>setupSchoolSheets</strong> in Apps Script first.
                      </AlertBox>
                    )}
                  </div>
                ) : (
                  <AlertBox
                    type={sheetsStatus.outdatedBackend ? 'warning' : 'error'}
                    role="alert"
                    className="mt-3"
                    title={sheetsStatus.offline || (typeof navigator !== 'undefined' && navigator.onLine === false)
                      ? 'No Internet Connection'
                      : sheetsStatus.outdatedBackend
                        ? `Google Sheet Script Update Needed${sheetsStatus.version ? ` (v${sheetsStatus.version})` : ''}`
                        : 'Unable to Connect'}
                    message={sheetsStatus.outdatedBackend
                      ? sheetsStatus.message
                      : formatFriendlyError(sheetsStatus.message, Boolean(sheetsStatus.offline))}
                    actions={(
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={RefreshCw}
                        onClick={() => verifySheetsConnection(true)}
                      >
                        Test Connection Again
                      </Button>
                    )}
                  />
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
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => switchRole('Owner')}
                    disabled={lockout.isLocked}
                    className={`role-card-owner p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between min-h-[68px] ${
                      role === 'Owner'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20 shadow-sm'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                        role === 'Owner' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        <Shield size={14} />
                      </div>
                      {role === 'Owner' && (
                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center">
                          <Check size={10} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div>
                      <strong className="block text-xs font-extrabold text-slate-900">Owner</strong>
                      <span className="text-[11px] text-slate-500 font-medium">Full system access</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => switchRole('Admin')}
                    disabled={lockout.isLocked}
                    className={`role-card-admin p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between min-h-[68px] ${
                      role === 'Admin'
                        ? 'border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20 shadow-sm'
                        : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                        role === 'Admin' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        <UserCheck size={14} />
                      </div>
                      {role === 'Admin' && (
                        <span className="w-4 h-4 rounded-full bg-blue-600 text-white flex items-center justify-center">
                          <Check size={10} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div>
                      <strong className="block text-xs font-extrabold text-slate-900">Admin</strong>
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
                    className="w-full h-11 px-3.5 bg-white border-2 border-slate-400 rounded-xl text-sm font-semibold text-slate-800 hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
                    autoComplete="username"
                    autoFocus
                  />
                ) : roleUsers.length > 1 ? (
                  <select
                    className="w-full h-11 px-3 bg-white border-2 border-slate-400 rounded-xl text-sm font-semibold text-slate-800 hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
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

              {error && <AlertBox type="error" role="alert" title="Sign-in Problem" message={error} />}

              <button
                type="submit"
                className="primary-button login-submit"
                disabled={submitting || loginDisabled}
              >
                <span>{submitting ? (isSheetsMode ? 'Signing in...' : 'Verifying...') : 'Open school office'}</span>
                <ChevronRight size={18} />
              </button>
            </form>
    </AuthPortalLayout>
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
    { title: month ? `Expected (${month})` : 'Expected billing', value: formatMoney(derivedExpected), foot: 'Total school billing', icon: WalletCards, accent: 'gold' },
    { title: 'Fees received', value: formatMoney(derivedReceived), foot: month ? `Recorded for ${month}` : 'Recorded fees', icon: CircleDollarSign, accent: 'green' },
    { title: 'Pending balance', value: formatMoney(pending), foot: `${outstandingCount} students outstanding`, icon: Activity, accent: 'red' },
  ]
  const quickActions = [
    { title: 'Add a student', text: 'Start a new admission', icon: Plus, onClick: onAdd, className: 'qa-blue' },
    { title: 'Receive fee', text: 'Record student fee collections', icon: CircleDollarSign, onClick: () => onNavigate('Fee Register'), className: 'qa-green' },
    { title: 'Print vouchers', text: 'Preview and print fee slips', icon: Printer, onClick: () => onNavigate('Bills & Print'), className: 'qa-gold' },
    { title: 'Enter marks', text: 'Record class exam marks', icon: BookOpen, onClick: () => onNavigate('Results'), className: 'qa-slate' },
    { title: 'Find a student', text: 'Search your register', icon: Search, onClick: onSearch, className: 'qa-slate' },
  ]
  return <div className="dashboard-content"><section className="welcome-banner"><div><span className="welcome-label">SCHOOL OFFICE OVERVIEW</span><h2>A great day to make a difference.</h2><p>Welcome back. Your school register is ready for admissions, fee billing, and results.</p><button onClick={() => onNavigate('Students')}>View student register <ChevronRight size={17} /></button></div><div className="welcome-showcase" aria-hidden="true"><div className="welcome-aura" /><div className="welcome-orbit welcome-orbit-outer" /><div className="welcome-orbit welcome-orbit-inner" /><svg className="welcome-stars" viewBox="0 0 260 200" fill="none"><path className="welcome-star star-gold star-a" d="M44 38 L47 47 L56 50 L47 53 L44 62 L41 53 L32 50 L41 47 Z" /><path className="welcome-star star-light star-b" d="M214 28 L216.2 34.8 L223 37 L216.2 39.2 L214 46 L211.8 39.2 L205 37 L211.8 34.8 Z" /><path className="welcome-star star-gold star-c" d="M226 144 L228.5 151.5 L236 154 L228.5 156.5 L226 164 L223.5 156.5 L216 154 L223.5 151.5 Z" /><path className="welcome-star star-light star-d" d="M56 152 L57.8 157.2 L63 159 L57.8 160.8 L56 166 L54.2 160.8 L49 159 L54.2 157.2 Z" /><path className="welcome-star star-gold star-e" d="M180 18 L181.6 22.4 L186 24 L181.6 25.6 L180 30 L178.4 25.6 L174 24 L178.4 22.4 Z" /><circle className="welcome-sparkle sp-1" cx="76" cy="28" r="2.2" /><circle className="welcome-sparkle sp-2" cx="238" cy="92" r="2" /><circle className="welcome-sparkle sp-3" cx="26" cy="108" r="1.8" /><circle className="welcome-sparkle sp-4" cx="192" cy="176" r="2.3" /><circle className="welcome-sparkle sp-5" cx="96" cy="174" r="1.6" /></svg><div className="welcome-art"><img src={settings.logo || '/ams_logo.png'} alt="" referrerPolicy="no-referrer" /></div></div></section>
    <div className="section-title"><div><h2>Your school today</h2><p>A clear summary of student enrollment and monthly fee status.</p></div></div>
    <section className="stat-grid">{cardData.map(({ title, value, foot, icon: Icon, accent }) => <article className="stat-card" key={title}><div className={`stat-icon ${accent}`}><Icon size={19} /></div><span className="stat-label">{title}</span><strong>{value}</strong><small>{foot}</small></article>)}</section>
    <section className="quick-section"><div className="section-title"><div><h2>What would you like to do?</h2><p>Your everyday school tasks, all in one place.</p></div></div><div className="quick-grid">{quickActions.map(({ title, text, icon: Icon, onClick, className }) => <button className={`quick-card ${className}`} key={title} onClick={onClick}><div className="quick-icon"><Icon size={20} /></div><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={18} className="quick-chevron" /></button>)}</div></section>
    <div className="dashboard-bottom"><section className="panel latest-panel"><div className="panel-heading"><div><h3>Recently enrolled</h3><p>The latest students added to your register.</p></div><button onClick={() => onNavigate('Students')}>View all <ChevronRight size={15} /></button></div><div className="recent-list">{students.slice(-5).reverse().map((student) => <div className="recent-row cursor-pointer" key={student.id} onClick={() => onProfile && onProfile(student)} title="Click to view student profile"><img src={student.sex?.toLowerCase().startsWith('f') ? '/avatar_female.svg' : '/avatar_male.svg'} alt="" /><span><strong>{student.name}</strong><small>{student.fatherName || 'Family'} · Reg. {student.regNo}</small></span><span className="class-tag">{student.className || '—'}</span></div>)}</div></section><section className="panel welcome-side"><div className="side-top"><div className="side-icon"><GraduationCap size={21} /></div><span>THE AMS PROMISE</span></div><h3>Good records.<br />Brighter futures.</h3><p>Keep admissions, fees and results together in one easy-to-use school register.</p><button onClick={() => onNavigate('Students')}>Explore your students <ChevronRight size={16} /></button></section></div>
    <div className="waived-note"><span className="waived-dot" />{waived} students currently have No Fee status</div>
  </div>
}

export function StudentsPage({
  students,
  totalStudentsCount = students.length,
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
  const isSheetEmpty = totalStudentsCount === 0 && import.meta.env.VITE_DATA_MODE === 'sheets'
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
        ) : isSheetEmpty ? (
          <EmptyState
            title="The Sheet has no students yet"
            message="The Sheet has no students yet. Load the register with Import.gs"
            action="Add student"
            onClick={onAdd}
          />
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
            <AlertBox
              type="error"
              role="alert"
              className="mt-4"
              title="Cannot Save Student"
              message={summaryError}
            />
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
                className="w-full mt-1 h-10 px-3 border-2 border-slate-400 rounded-lg text-sm bg-white hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
              />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              Class *
              <select
                className="w-full mt-1 h-10 px-3 border-2 border-slate-400 rounded-lg text-sm bg-white hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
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
  const studentMarks = state.marks.filter((mark) => matchesStudentId(mark, student.id, student.regNo))

  const periods = [...new Map(studentMarks.map((mark) => {
    const session = String(mark.session || state.settings?.sessionLabel || state.settings?.session || state.settings?.Session || new Date().getFullYear())
    const clsName = String(mark.className || student.className || '').trim()
    return [`${session}|${mark.term}|${clsName}`, { session, term: mark.term, className: clsName }]
  })).values()]

  const results = periods.flatMap((period) => {
    const clsLower = String(period.className || '').trim().toLowerCase()
    const termLowerPeriod = String(period.term || '').trim().toLowerCase()
    const classStudents = state.students.filter((item) => String(item.className || '').trim().toLowerCase() === clsLower)
    const classMarks = state.marks.filter((mark) =>
      String(mark.className || period.className || '').trim().toLowerCase() === clsLower
      && String(mark.term || '').trim().toLowerCase() === termLowerPeriod
      && sessionsMatch(mark.session, period.session),
    )
    const settingsMerged = { ...DEFAULT_SETTINGS, ...(state.settings || {}) }
    const periodOralEnabled = isClassOralEnabled(period.className, settingsMerged, classMarks)
    const subjects = resolveClassSubjectsForMarks(period.className, settingsMerged, classMarks)
    return calculateClassResults(classStudents.map((item) => ({
      id: item.id,
      student: item,
      marks: subjects.map((subject) => {
        const subLower = String(subject.subject || '').trim().toLowerCase()
        const mark = classMarks.find((row) =>
          matchesStudentId(row, item.id, item.regNo)
          && String(row.subject || '').trim().toLowerCase() === subLower,
        )
        return {
          subject: subject.subject,
          written: Number(mark?.written || 0),
          oral: periodOralEnabled ? Number(mark?.oral || 0) : 0,
          maxWritten: Number(subject.maxWritten),
          maxOral: periodOralEnabled ? Number(subject.maxOral || 0) : 0,
          passMarks: subject.passMarks !== undefined ? Number(subject.passMarks) : undefined,
          absent: Boolean(mark?.absent || mark?.wholeTermAbsent),
        }
      }),
    })), settingsMerged.grades || DEFAULT_SETTINGS.grades, settingsMerged.absentRule, {
      overallPassPercentage: settingsMerged.passPercentage,
      failedStudentsGetPosition: settingsMerged.failedStudentsGetPosition,
      defaultSubjectPassPercent: settingsMerged.subjectPassPercentage ?? 33,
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
  const classTuition = isNoFeeStudent(student, state?.settings)
    ? 0
    : (getStudentTuition(student, state?.settings, month) || student.classFee || 0)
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
      <Card className="p-6 md:p-8 bg-gradient-to-br from-[#0b1f5c] via-[#1d4ed8] to-[#0284c7] text-white rounded-2xl border border-white/20 shadow-[0_18px_40px_-12px_rgba(29,78,216,0.45)]">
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
          title={`${month} Payable`}
          value={formatMoney(currentMonthBill?.totalPayable || 0)}
          foot={`${month} · Received: ${formatMoney(currentAccount.alreadyReceived)} · Remaining: ${formatMoney(currentAccount.remaining)}`}
          icon={CircleDollarSign}
          accent="blue"
        />
        <StatCard
          title={`${month} Fee Status`}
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

      {!isNoFeeStudent(student, state?.settings) && !student.tuitionWaived && currentAccount.status !== 'Paid' && Number(currentMonthBill?.tuition || 0) === 0 && Number(currentMonthBill?.charges || 0) === 0 && classTuition > 0 && (
        <AlertBox type="warning" role="alert" title={`${month} Tuition Check`}>
          <strong>{month}</strong> bill currently has <strong>Rs. 0 tuition</strong> saved (showing {formatMoney(currentMonthBill?.arrears || 0)} arrears only instead of +{formatMoney(classTuition)} tuition). Open <strong>Fee Register</strong> for {month} and click <strong>Recalculate bills</strong> to fix it.
        </AlertBox>
      )}

      {currentAccount.isOverpaid && (
        <AlertBox
          type="error"
          role="alert"
          title="Overpaid Account"
          message={`This student is overpaid for ${month} (Received ${formatMoney(currentAccount.alreadyReceived)} vs Payable ${formatMoney(currentAccount.totalPayable)}).`}
          actions={(
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-xs font-bold">
              Overpaid by {formatMoney(currentAccount.excessAmount)}
            </span>
          )}
        />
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
                    <TableCell colSpan={3} className="text-blue-900 font-extrabold">{month} Total Payable</TableCell>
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
                  Print {month} Voucher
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

  const [applyError, setApplyError] = useState('')

  const handleApply = async () => {
    if (applying || !numAmount || isOverpaying || isFullyPaid) return
    setApplyError('')
    try {
      setApplying(true)
      const idempotencyKey = `fam-${familyId}-${month || ''}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      await onApply(numAmount, toIsoDate(date), idempotencyKey)
      onClose()
    } catch (err) {
      setApplyError(err?.message || 'Could not save family payment.')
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
              <span>Fully paid · All billable students in this family have cleared dues for {month || 'the selected month'}.</span>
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
                className={`w-full mt-1 h-10 px-3 border-2 rounded-lg text-sm bg-white font-mono font-bold focus:outline-none focus:ring-2 ${
                  isOverpaying ? 'border-rose-500 text-rose-700 ring-1 ring-rose-500' : 'border-slate-400 hover:border-blue-500 focus:border-blue-600 focus:ring-blue-500/25'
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
                className="w-full mt-1 h-10 px-3 border-2 border-slate-400 rounded-lg text-sm bg-white hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
                value={date}
                disabled={isFullyPaid}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>

          {amountErrorMessage && (
            <AlertBox
              type="error"
              role="alert"
              data-error="exceeds-family-dues"
              title="Invalid Payment Amount"
              message={amountErrorMessage}
            />
          )}
          {applyError && (
            <AlertBox
              type="error"
              role="alert"
              title="Payment Could Not Be Applied"
              message={applyError}
            />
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
            <AlertBox
              type="error"
              role="alert"
              title="Overpaid Account"
              message="Received exceeds Total Payable. Owner can resolve in Reports → Fee audit."
              actions={(
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-xs font-bold">
                  Overpaid by {formatMoney(excessAmount)}
                </span>
              )}
            />
          )}

          {actionError && (
            <AlertBox
              type="error"
              role="alert"
              title="Action Failed"
              message={actionError}
            />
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
  const [sortBy, setSortBy] = useState('alphabetical')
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

  const monthSavedBills = useMemo(() => (state?.bills || []).filter((b) => b.month === month), [state?.bills, month])
  const hasBillsThisMonth = monthSavedBills.length > 0
  const { billedCountInScope, unbilledCountInScope } = useMemo(() => {
    const billedIds = new Set(monthSavedBills.map((b) => String(b.studentId)))
    let billed = 0
    let unbilled = 0
    for (const s of students) {
      if (billedIds.has(String(s.id)) || billedIds.has(String(s.regNo))) billed += 1
      else unbilled += 1
    }
    return { billedCountInScope: billed, unbilledCountInScope: unbilled }
  }, [monthSavedBills, students])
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
    const entries = [...familyGroups.entries()].map(([familyId, group]) => {
      const sortedChildren = [...group].sort((a, b) => {
        const nameCmp = naturalCompare(String(a?.name || '').trim(), String(b?.name || '').trim())
        if (nameCmp !== 0) return nameCmp
        return naturalCompare(String(a?.regNo || ''), String(b?.regNo || ''))
      })
      return [familyId, sortedChildren]
    })
    const compareFamiliesAlpha = (a, b) => {
      const labelA = String(a[1][0]?.fatherName || a[1][0]?.name || a[0] || '').trim()
      const labelB = String(b[1][0]?.fatherName || b[1][0]?.name || b[0] || '').trim()
      const cmp = naturalCompare(labelA, labelB)
      if (cmp !== 0) return cmp
      return naturalCompare(String(a[0] || ''), String(b[0] || ''))
    }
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
      return entries.sort((a, b) => {
        const diff = getScore(a[1]) - getScore(b[1])
        return diff !== 0 ? diff : compareFamiliesAlpha(a, b)
      })
    }
    return entries.sort(compareFamiliesAlpha)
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

  const savePayments = async (throwOnError = false) => {
    if (hasErrors || saving) return false
    const savedIds = new Set()
    let count = 0
    try {
      setSaving(true)
      const todayIso = new Date().toISOString().slice(0, 10)
      const items = []
      for (const student of allStudents) {
        const draft = drafts[student.id]
        const amount = Number(draft?.receiveNow || 0)
        if (amount > 0) {
          items.push({
            studentId: student.id,
            month,
            amount,
            date: todayIso,
            familyId: student.familyId || '',
            idempotencyKey: `single-${student.id}-${month}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          })
        }
      }
      if (!items.length) return false
      if (items.length > 1 && typeof dataAdapter.recordPaymentsBatch === 'function') {
        await dataAdapter.recordPaymentsBatch({ items }, username || 'Admin')
        items.forEach((item) => savedIds.add(item.studentId))
        count = items.length
      } else {
        for (const item of items) {
          await dataAdapter.recordStudentPayment(item, username || 'Admin')
          savedIds.add(item.studentId)
          count++
        }
      }
      setDrafts({})
      await refresh({ afterWrite: true })
      setJustSavedIds(savedIds)
      setTimeout(() => setJustSavedIds(new Set()), 2000)
      setSaveSuccess(true)
      setTimeout(() => setSaveSuccess(false), 3000)
      if (flash) flash(`${count} payment record${count === 1 ? '' : 's'} saved successfully.`)
      return true
    } catch (error) {
      if (savedIds.size > 0) {
        setDrafts((curr) => {
          const remaining = { ...curr }
          savedIds.forEach((id) => { delete remaining[id] })
          return remaining
        })
        await refresh({ afterWrite: true }).catch(() => {})
      }
      if (flash) flash(`Could not save payments: ${formatFriendlyError(error)}`, 'error')
      if (throwOnError) throw error
      return false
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
          return await savePaymentsRef.current(true)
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
      if (flash) flash(`Could not preview bill recalculation: ${formatFriendlyError(err)}`, 'error')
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
      if (flash) flash(`Recalculation failed: ${formatFriendlyError(err)}`, 'error')
      setRecalculateModal((prev) => ({ ...prev, loading: false }))
    }
  }

  const missingTuitionStudents = useMemo(() => {
    if (!hasBillsThisMonth) return []
    const billByStudent = new Map(monthSavedBills.map((b) => [String(b.studentId), b]))
    return allStudents.filter((s) => {
      if (isNoFeeStudent(s, state?.settings) || s.tuitionWaived) return false
      const saved = billByStudent.get(String(s.id)) || billByStudent.get(String(s.regNo))
      if (!saved) return false
      const acc = studentAccountData.get(s.id)
      if (!acc || acc.isNoFee || acc.status === 'Paid') return false
      const expectedTuition = getStudentTuition(s, state?.settings, month)
      return expectedTuition > 0 && Number(saved.tuition || 0) === 0 && Number(saved.charges || 0) === 0
    })
  }, [hasBillsThisMonth, monthSavedBills, allStudents, state?.settings, studentAccountData, month])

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
                  title={`Recalculate bills for ${month} to reflect updated settings`}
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
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Printer}
                  disabled={!onPreview}
                  onClick={() => {
                    const defaulterStudents = visibleStudents
                      .filter((s) => {
                        const acc = studentAccountData.get(s.id)
                        return acc && !acc.isNoFee && acc.remainingDues > 0
                      })
                      .sort((a, b) => {
                        const nameCmp = naturalCompare(String(a?.name || '').trim(), String(b?.name || '').trim())
                        if (nameCmp !== 0) return nameCmp
                        return naturalCompare(String(a?.fatherName || ''), String(b?.fatherName || '')) || naturalCompare(String(a?.regNo || ''), String(b?.regNo || ''))
                      })
                    onPreview?.({
                      type: 'defaulters',
                      students: defaulterStudents,
                      month,
                      title: 'Fee defaulters report',
                      summary: `${classFilter} · ${defaulterStudents.length} students with outstanding balances`,
                    })
                  }}
                >
                  Print Defaulters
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
                Make bills for {month}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <>
          {missingTuitionStudents.length > 0 && (
            <AlertBox
              type="warning"
              role="alert"
              title={`${month} Tuition Verification Required`}
              message={`${missingTuitionStudents.length} student${missingTuitionStudents.length === 1 ? '' : 's'} (${missingTuitionStudents.slice(0, 3).map((s) => s.name).join(', ')}${missingTuitionStudents.length > 3 ? ` +${missingTuitionStudents.length - 3} more` : ''}) ${missingTuitionStudents.length === 1 ? 'has' : 'have'} Rs. 0 tuition saved on their ${month} bill. Click Recalculate bills to apply current class fees.`}
              actions={(
                <Button variant="secondary" size="sm" icon={RotateCcw} onClick={handleRecalculateClick}>
                  Recalculate {month} bills
                </Button>
              )}
            />
          )}

          {unbilledCountInScope === 0 && students.length > 0 ? (
            <AlertBox
              type="success"
              role="status"
              title={`${month} Fee Ready`}
              message={`Fee for ${month} is already generated (once per month). Your fee vouchers are ready — you can print them anytime from Bills & Print.`}
            />
          ) : unbilledCountInScope > 0 && (
            <AlertBox
              type="info"
              role="status"
              title={`${month} Bills Partially Ready`}
              message={`${billedCountInScope} student${billedCountInScope === 1 ? '' : 's'} already billed for ${month}. ${unbilledCountInScope} newly added student${unbilledCountInScope === 1 ? '' : 's'} still need ${month} bills.`}
              actions={(
                <Button variant="primary" size="sm" icon={CircleDollarSign} onClick={() => onMakeBills ? onMakeBills(month) : null}>
                  Generate missing ({unbilledCountInScope})
                </Button>
              )}
            />
          )}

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
                <option value="alphabetical">Alphabetical (Families A–Z)</option>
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
                      {month} charges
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
                          data-family-header={familyId}
                          className="bg-white hover:bg-white font-bold border-t-2 border-t-amber-300/80 border-b border-b-slate-200 transition-colors"
                        >
                          <TableCell className="bg-amber-100/95 border-l-4 border-l-amber-500 border-r border-r-amber-200/90 text-slate-950">
                            <div className="flex flex-col">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-amber-700 font-black text-base leading-none select-none" aria-hidden="true">*</span>
                                <span className="font-extrabold text-slate-950 text-[14.5px]">
                                  {group[0].fatherName || 'Family'}
                                </span>
                                <span className="text-[11px] font-mono font-bold text-amber-950 bg-white/85 border border-amber-300/80 px-1.5 py-0.5 rounded">
                                  Family {group[0].familyId || familyId}
                                </span>
                                <span className="text-xs font-semibold text-amber-900/85">
                                  · {group.length} children
                                </span>
                              </div>
                              <div className="mt-1.5 pl-4 w-full max-w-xs space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                                  <span data-family-paid-count={paidCount}>{paidCount} of {totalBillable} students paid</span>
                                  <span className={allPaid ? 'text-emerald-700 font-bold' : somePaid ? 'text-amber-800 font-bold' : 'text-rose-700 font-bold'}>
                                    {formatMoney(familyRemaining)} remaining
                                  </span>
                                </div>
                                <div className="w-full h-1.5 bg-white/90 border border-amber-200/80 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full ${progressBarColor} transition-all duration-300`}
                                    style={{ width: `${progressPercent}%` }}
                                  />
                                </div>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="bg-white text-right text-slate-800 font-bold">{formatMoney(familyCharges)}</TableCell>
                          <TableCell className="bg-white text-right text-slate-700 font-bold">{formatMoney(familyArrears)}</TableCell>
                          <TableCell className="bg-white text-right text-[#1e3a8a] font-extrabold">{formatMoney(familyTotalPayable)}</TableCell>
                          <TableCell className={`bg-white text-right font-bold ${allPaid ? 'text-emerald-700 font-extrabold' : somePaid ? 'text-amber-700 font-bold' : 'text-rose-700 font-bold'}`}>
                            {formatMoney(familyAlreadyReceived)}
                          </TableCell>
                          <TableCell colSpan={2} className={`bg-white text-right font-black ${familyRemaining === 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                            {formatMoney(familyRemaining)}
                          </TableCell>
                          <TableCell className="bg-white text-center font-bold text-slate-500 text-xs">
                            <FeeStatusChip status={allPaid ? 'Paid' : somePaid ? 'Partial' : 'Unpaid'} remaining={familyRemaining} />
                          </TableCell>
                          <TableCell className="bg-white text-center">
                            {familyRemaining === 0 ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={CheckCircle2}
                                disabled
                                className="opacity-70 cursor-not-allowed"
                              >
                                Fully paid
                              </Button>
                            ) : (
                              <Button
                                variant="secondary"
                                size="sm"
                                icon={CircleDollarSign}
                                onClick={() => {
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

                        {visibleGroup.map((student, childIdx) => {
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
                            const isLastChild = childIdx === visibleGroup.length - 1

                            return (
                              <TableRow
                                key={student.id}
                                data-student-id={student.id}
                                data-student-status={status}
                                data-family-child={group[0].familyId || familyId}
                                className={`bg-white hover:bg-white ${isLastChild ? 'border-b-2 border-b-indigo-200' : 'border-b border-b-slate-200/80'} transition-colors`}
                              >
                                <TableCell className={`pl-7 relative border-r border-r-slate-200/90 border-l-4 ${justSavedIds.has(student.id) ? 'bg-emerald-50/75 border-l-emerald-500' : 'bg-sky-50/70 border-l-sky-300'}`}>
                                  <div className="flex items-start gap-2.5">
                                    <span className="mt-1 text-sky-600 font-bold text-xs select-none shrink-0" aria-hidden="true">↳</span>
                                    <div className="flex flex-col min-w-0">
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        <button
                                          type="button"
                                          onClick={() => onProfile && onProfile(student)}
                                          className="font-bold text-slate-900 hover:text-blue-700 text-left text-sm"
                                          title="Click to view student profile"
                                        >
                                          {student.name}
                                        </button>
                                        <span className="text-[11px] font-semibold text-slate-600">
                                          · Child of {group[0].fatherName || 'Family'} ({group[0].familyId || familyId})
                                        </span>
                                      </div>
                                      <span className="text-xs text-slate-500">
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
                                  </div>
                                </TableCell>

                                <TableCell className="bg-white text-right font-medium text-slate-800">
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

                                <TableCell className="bg-white text-right text-slate-600 font-medium">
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
                                <TableCell className="bg-white text-right font-extrabold text-slate-900">{formatMoney(totalPayable)}</TableCell>
                                <TableCell className="bg-white text-right">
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

                                <TableCell className="bg-white">
                                  <div className="space-y-1 min-w-[116px]">
                                    <NumberField
                                      data-student-id={student.id}
                                      aria-label={`Received for ${student.name}`}
                                      disabled={isNoFee}
                                      placeholder="0"
                                      className={`text-right font-mono ${Number(draft.receiveNow || 0) > 0 && !draft.error ? 'border-amber-500 ring-1 ring-amber-200' : ''}`}
                                      value={draft.receiveNow}
                                      onChange={(e) => handleReceiveNowChange(student.id, e.target.value, remainingDues)}
                                    />
                                    {draft.error && (
                                      <p className="text-[11px] text-red-600 font-semibold">{draft.error}</p>
                                    )}
                                  </div>
                                </TableCell>

                                <TableCell className={`bg-white text-right font-black ${liveRemaining === 0 && !isNoFee ? 'text-emerald-700' : 'text-slate-900'}`}>
                                  {formatMoney(liveRemaining)}
                                </TableCell>

                                <TableCell className="bg-white text-center">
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

                                <TableCell className="bg-white text-center">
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
                      className="bg-white hover:bg-white border-b border-b-slate-200/80 transition-colors"
                    >
                      <TableCell className={`border-r border-r-slate-200/90 border-l-4 ${justSavedIds.has(student.id) ? 'bg-emerald-50/75 border-l-emerald-500' : 'bg-slate-50/75 border-l-slate-300'}`}>
                        <div className="flex flex-col">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onProfile && onProfile(student)}
                              className="font-bold text-slate-900 hover:text-blue-700 text-left text-sm"
                              title="Click to view student profile"
                            >
                              {student.name}
                            </button>
                            <span className="text-[11px] font-mono font-semibold text-slate-600 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                              Family {student.familyId || familyId}
                            </span>
                          </div>
                          <span className="text-xs text-slate-500">
                            Father: {student.fatherName || '—'} · Class {student.className} · Reg. {student.regNo} · Roll #{student.rollNo || '—'}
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

                      <TableCell className="bg-white text-right font-medium text-slate-800">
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

                      <TableCell className="bg-white text-right text-slate-600 font-medium">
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
                      <TableCell className="bg-white text-right font-extrabold text-slate-900">{formatMoney(totalPayable)}</TableCell>
                      <TableCell className="bg-white text-right">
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

                      <TableCell className="bg-white">
                        <div className="space-y-1 min-w-[116px]">
                          <NumberField
                            data-student-id={student.id}
                            aria-label={`Received for ${student.name}`}
                            disabled={isNoFee}
                            placeholder="0"
                            className={`text-right font-mono ${Number(draft.receiveNow || 0) > 0 && !draft.error ? 'border-amber-500 ring-1 ring-amber-200' : ''}`}
                            value={draft.receiveNow}
                            onChange={(e) => handleReceiveNowChange(student.id, e.target.value, remainingDues)}
                          />
                          {draft.error && (
                            <p className="text-[11px] text-red-600 font-semibold">{draft.error}</p>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className={`bg-white text-right font-black ${liveRemaining === 0 && !isNoFee ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {formatMoney(liveRemaining)}
                      </TableCell>

                      <TableCell className="bg-white text-center">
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

                      <TableCell className="bg-white text-center">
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
          {(isDirty || saving || saveSuccess) && (
            <div className="sticky bottom-0 bg-white/95 backdrop-blur-md border-t-2 border-blue-600 shadow-2xl p-4 flex items-center justify-between z-30 rounded-t-2xl">
              <div className="flex items-center gap-2">
                {saving ? (
                  <strong className="text-sm text-blue-900">Saving payments to register…</strong>
                ) : isDirty ? (
                  <strong className="text-sm text-slate-900">
                    {dirtyCount} unsaved payment change{dirtyCount === 1 ? '' : 's'}
                  </strong>
                ) : (
                  <strong className="text-sm text-emerald-800">All payments saved</strong>
                )}
              </div>

              <div className="flex items-center gap-3">
                {saving && (
                  <span className="text-xs font-bold text-blue-800 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5" role="status">
                    <RefreshCw size={14} className="animate-spin" /> Saving...
                  </span>
                )}
                {!saving && saveSuccess && (
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl flex items-center gap-1.5" role="status">
                    <Check size={16} className="text-emerald-600" /> Saved
                    <button type="button" onClick={() => setSaveSuccess(false)} className="text-slate-400 hover:text-slate-600 ml-1" aria-label="Dismiss saved notice">
                      <X size={12} />
                    </button>
                  </span>
                )}
                {isDirty && (
                  <>
                    <Button
                      variant="secondary"
                      icon={RotateCcw}
                      disabled={saving}
                      onClick={discardChanges}
                    >
                      Discard
                    </Button>
                    <Button
                      variant="primary"
                      icon={Save}
                      loading={saving}
                      disabled={hasErrors || saving}
                      onClick={savePayments}
                    >
                      {saving ? 'Saving...' : 'Save payments'}
                    </Button>
                  </>
                )}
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
              await refresh({ afterWrite: true })
              const justSaved = new Set(familyModal.familyStudents.map((s) => s.id))
              setJustSavedIds(justSaved)
              setTimeout(() => setJustSavedIds(new Set()), 2000)
              if (flash) flash(`Family payment of Rs. ${formatMoney(amount)} successfully distributed and saved.`)
            } catch (err) {
              if (flash) flash(`Could not apply family payment: ${err.message}`, 'error')
              throw err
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

export function BillsPage({ students, month, setMonth, classFilter, classes, setClassFilter, bills, onMakeBills, onPreview, role, state, onOpenFeeRegister }) {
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

  const savedMonthBills = useMemo(() => {
    if (Array.isArray(state?.bills)) {
      return state.bills.filter((b) => b.month === month)
    }
    return Array.from(bills?.values?.() || []).filter((b) => b && b.month === month)
  }, [state?.bills, bills, month])

  const { billedCountInScope, unbilledCountInScope } = useMemo(() => {
    const billedIds = new Set(savedMonthBills.map((b) => String(b.studentId)))
    let billed = 0
    let unbilled = 0
    for (const s of students) {
      if (billedIds.has(String(s.id)) || billedIds.has(String(s.regNo))) billed += 1
      else unbilled += 1
    }
    return { billedCountInScope: billed, unbilledCountInScope: unbilled }
  }, [savedMonthBills, students])

  const missingTuitionStudents = useMemo(() => {
    const billByStudent = new Map(savedMonthBills.map((b) => [String(b.studentId), b]))
    return students.filter((s) => {
      if (isNoFeeStudent(s, state?.settings) || s.tuitionWaived) return false
      const saved = billByStudent.get(String(s.id)) || billByStudent.get(String(s.regNo))
      if (!saved) return false
      const acc = resolveStudentMonthAccount({
        student: s,
        bill: saved,
        payments: state?.payments || [],
        settings: state?.settings,
        month,
        advanceCredits: state?.advanceCredits || [],
      })
      if (acc.noFee || acc.status === 'Paid') return false
      const expectedTuition = getStudentTuition(s, state?.settings, month)
      return expectedTuition > 0 && Number(saved.tuition || 0) === 0 && Number(saved.charges || 0) === 0
    })
  }, [savedMonthBills, students, state?.settings, state?.payments, state?.advanceCredits, month])

  const allBillsGenerated = students.length > 0 && billedCountInScope > 0 && unbilledCountInScope === 0
  const partialBillsGenerated = billedCountInScope > 0 && unbilledCountInScope > 0
  const prevMonthLabel = previousMonthName(month) || 'the previous month'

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
            <div className="billing-symbol">
              {allBillsGenerated ? <CheckCircle2 size={20} className="text-emerald-600" /> : <CircleDollarSign size={20} />}
            </div>
            <div>
              {allBillsGenerated ? (
                <>
                  <strong>Vouchers &amp; bills for {month} are already calculated and ready.</strong>
                  <p>Fee for {month} can only be generated once per month. Your fee vouchers are ready — you can print them anytime below.</p>
                </>
              ) : partialBillsGenerated ? (
                <>
                  <strong>{billedCountInScope} bills ready for {month} ({unbilledCountInScope} remaining)</strong>
                  <p>Existing bills stay locked. Generate bills only for the {unbilledCountInScope} unbilled student{unbilledCountInScope === 1 ? '' : 's'}, carrying forward balances from {prevMonthLabel}.</p>
                </>
              ) : (
                <>
                  <strong>Ready to prepare bills for {month}?</strong>
                  <p>Use the class fee rates and carry forward any remaining balance from {prevMonthLabel}.</p>
                </>
              )}
              {isBeyondNextMonth && role !== 'Owner' && !allBillsGenerated && (
                <p className="text-xs text-amber-700 font-semibold mt-1">
                  Bills can only be generated up to next month ({nextMonthString}). To generate further in advance, ask School Owner to authorize.
                </p>
              )}
            </div>
            {allBillsGenerated ? (
              <button
                type="button"
                className="secondary-button opacity-80 cursor-not-allowed"
                disabled
                title={`Fee for ${month} is already generated. Print fee vouchers below.`}
              >
                <CheckCircle2 size={17} />Generated for {month}
              </button>
            ) : isBeyondNextMonth && role !== 'Owner' ? (
              <button className="primary-button opacity-50 cursor-not-allowed" disabled title={`Restricted to next month (${nextMonthString})`}>
                <CircleDollarSign size={17} />{partialBillsGenerated ? `Generate missing (${unbilledCountInScope})` : `Make bills for ${month}`}
              </button>
            ) : (
              <button className="primary-button" onClick={() => onMakeBills ? onMakeBills(month) : null}>
                <CircleDollarSign size={17} />{partialBillsGenerated ? `Generate missing (${unbilledCountInScope})` : `Make bills for ${month}`}
              </button>
            )}
          </div>
        </section>

        {missingTuitionStudents.length > 0 && (
          <AlertBox
            type="warning"
            role="alert"
            title={`${month} Tuition Check Needed`}
            message={`${missingTuitionStudents.length} student${missingTuitionStudents.length === 1 ? '' : 's'} (${missingTuitionStudents.slice(0, 3).map((s) => s.name).join(', ')}${missingTuitionStudents.length > 3 ? ` +${missingTuitionStudents.length - 3} more` : ''}) ${missingTuitionStudents.length === 1 ? 'has' : 'have'} Rs. 0 tuition saved on their ${month} bill. Open Fee Register and click Recalculate ${month} bills before printing vouchers.`}
            actions={onOpenFeeRegister ? (
              <Button variant="secondary" size="sm" icon={RotateCcw} onClick={onOpenFeeRegister}>
                Open Fee Register
              </Button>
            ) : null}
          />
        )}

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
              <span>Everybody has paid for {month}. No vouchers needed.</span>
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
  const [subjectsOverrides, setSubjectsOverrides] = useState(null)
  const [togglingOral, setTogglingOral] = useState(false)
  useEffect(() => {
    setOralOverrides({})
    setSubjectsOverrides(null)
  }, [state.settings?.oralMarksEnabledByClass, state.settings?.subjectsByClass])

  const effectiveOralMap = useMemo(() => ({
    ...(settings.oralMarksEnabledByClass || {}),
    ...oralOverrides,
  }), [settings.oralMarksEnabledByClass, oralOverrides])

  const effectiveSubjectsMap = useMemo(() => ({
    ...(settings.subjectsByClass || {}),
    ...(subjectsOverrides || {}),
  }), [settings.subjectsByClass, subjectsOverrides])

  const effectiveSettings = useMemo(() => ({
    ...settings,
    oralMarksEnabledByClass: effectiveOralMap,
    subjectsByClass: effectiveSubjectsMap,
  }), [settings, effectiveOralMap, effectiveSubjectsMap])

  const termLower = String(term || '').trim().toLowerCase()
  const sessionNorm = String(selectedSession || '').trim()
  const classNormLower = String(className || '').trim().toLowerCase()

  const marksForClass = (clsTarget) => {
    const clsLower = String(clsTarget || '').trim().toLowerCase()
    const clsStudentIdSet = new Set(
      students
        .filter((s) => String(s.className || '').trim().toLowerCase() === clsLower)
        .flatMap((s) => [String(s.id || '').trim(), String(s.regNo || '').trim()].filter(Boolean)),
    )
    return state.marks.filter((mark) =>
      String(mark.term || '').trim().toLowerCase() === termLower
      && sessionsMatch(mark.session, sessionNorm)
      && (String(mark.className || '').trim().toLowerCase() === clsLower
        || clsStudentIdSet.has(String(mark.studentId || '').trim())),
    )
  }

  const classListForAll = useMemo(() => availableClasses.filter((c) => c !== 'All Classes'), [availableClasses])
  const oralMarksEnabled = className !== 'All Classes'
    ? isClassOralEnabled(className, effectiveSettings, marksForClass(className))
    : classListForAll.some((c) => isClassOralEnabled(c, effectiveSettings, marksForClass(c)))

  const activeStudent = classStudents.find((student) => String(student.id) === String(selectedStudentId)) || classStudents[0]
  const activeSubjectClass = className !== 'All Classes' ? className : (activeStudent?.className || '')
  const activeClassMarks = activeSubjectClass ? marksForClass(activeSubjectClass) : []
  const activeStudentOralEnabled = activeSubjectClass ? isClassOralEnabled(activeSubjectClass, effectiveSettings, activeClassMarks) : false
  const subjects = activeSubjectClass
    ? resolveClassSubjectsForMarks(activeSubjectClass, effectiveSettings, activeClassMarks)
    : []
  const activeSidStr = String(activeStudent?.id || '').trim()
  const activeRegStr = String(activeStudent?.regNo || '').trim()
  const classMarks = state.marks.filter((mark) =>
    (className === 'All Classes'
      || String(mark.className || '').trim().toLowerCase() === classNormLower
      || classStudents.some((st) => matchesStudentId(mark, st.id, st.regNo)))
    && String(mark.term || '').trim().toLowerCase() === termLower
    && sessionsMatch(mark.session, sessionNorm),
  )
  const baseSelectionKey = `${className}|${term}|${selectedSession}|${activeStudent?.id || ''}`
  const readRows = () => subjects.map((subject) => {
    const subLower = String(subject.subject || '').trim().toLowerCase()
    const existing = classMarks.find((mark) =>
      matchesStudentId(mark, activeSidStr, activeRegStr)
      && String(mark.subject || '').trim().toLowerCase() === subLower,
    )
    const effectiveMaxOral = activeStudentOralEnabled ? Number(subject.maxOral || 0) : 0
    return {
      subject: subject.subject,
      written: existing?.written === undefined ? '' : String(existing.written),
      oral: activeStudentOralEnabled ? (existing?.oral === undefined ? '' : String(existing.oral)) : '0',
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
  const [savedBanner, setSavedBanner] = useState(false)
  const prevBaseSelectionRef = useRef('')
  const prevStateMarksRef = useRef(state.marks)
  const dirtyRef = useRef(false)
  const justSavedRef = useRef(false)
  const dirty = JSON.stringify(draftMarks) !== JSON.stringify(originalMarks)
  dirtyRef.current = dirty
  const hasSavedMarksForActive = Boolean(activeStudent && originalMarks.some((m) => m.written !== '' || m.absent))

  useEffect(() => {
    const rows = readRows()
    const selectionChanged = prevBaseSelectionRef.current !== baseSelectionKey
    const marksRefChanged = prevStateMarksRef.current !== state.marks
    prevBaseSelectionRef.current = baseSelectionKey
    prevStateMarksRef.current = state.marks

    if (selectionChanged) {
      justSavedRef.current = false
      setSavedBanner(false)
      setDraftMarks(rows)
      setOriginalMarks(rows)
      setWholeTermAbsent(Boolean(rows.length && rows.every((mark) => mark.wholeTermAbsent)))
      setErrors({})
      onDirtyChange(false)
    } else if (marksRefChanged) {
      if (justSavedRef.current || !dirtyRef.current) {
        justSavedRef.current = false
        setDraftMarks(rows)
        setOriginalMarks(rows)
        setWholeTermAbsent(Boolean(rows.length && rows.every((mark) => mark.wholeTermAbsent)))
        setErrors({})
        onDirtyChange(false)
      } else {
        setOriginalMarks(rows)
      }
    } else {
      // Only activeStudentOralEnabled or subject maxOral toggled: update maxOral & oral columns while keeping unsaved written edits
      setDraftMarks((current) => rows.map((row, idx) => {
        const prev = current[idx]
        if (!prev || prev.subject !== row.subject) return row
        return {
          ...prev,
          maxOral: row.maxOral,
          oral: activeStudentOralEnabled ? (prev.oral === '0' && row.oral !== '' ? row.oral : prev.oral) : '0',
        }
      }))
      setOriginalMarks(rows)
    }
  }, [baseSelectionKey, activeStudentOralEnabled, state.marks, subjects.map((s) => `${s.subject}:${s.maxWritten}:${s.maxOral}`).join('|')])

  const handleToggleOralMarks = async () => {
    if (togglingOral) return
    const prevOralOverrides = oralOverrides
    const prevSubjectsOverrides = subjectsOverrides
    const nextEnabled = !oralMarksEnabled
    const targetClasses = className === 'All Classes' ? classListForAll : [className]
    const nextMap = { ...effectiveOralMap }
    const nextSubjectsByClass = { ...effectiveSubjectsMap }
    const passRatio = Math.max(0, Math.min(100, Number(settings.subjectPassPercentage ?? 33))) / 100

    targetClasses.forEach((cls) => {
      nextMap[cls] = nextEnabled
      const existingSubs = lookupSubjectsForClass(effectiveSettings, cls)
      const baseSubs = existingSubs.length ? existingSubs : DEFAULT_SUBJECTS
      nextSubjectsByClass[cls] = baseSubs.map((sub, idx) => {
        const maxWritten = Number(sub.maxWritten ?? 100)
        const prevTotal = maxWritten + Number(sub.maxOral || 0)
        const nextOral = nextEnabled ? (Number(sub.maxOral || 0) > 0 ? Number(sub.maxOral) : 50) : 0
        const nextTotal = maxWritten + nextOral
        const hadManualPass = sub.passMarks !== undefined && sub.passMarks !== null && Number(sub.passMarks) !== Math.floor(prevTotal * passRatio)
        const adjustedPass = hadManualPass ? Math.min(Number(sub.passMarks), nextTotal) : undefined
        return {
          ...sub,
          maxWritten,
          maxOral: nextOral,
          order: sub.order || idx + 1,
          ...(adjustedPass !== undefined ? { passMarks: adjustedPass } : { passMarks: undefined }),
        }
      })
    })

    setOralOverrides(nextMap)
    setSubjectsOverrides(nextSubjectsByClass)
    setTogglingOral(true)
    try {
      await dataAdapter.save(
        'settings',
        { oralMarksEnabledByClass: nextMap, subjectsByClass: nextSubjectsByClass },
        username || getActiveSession()?.username || role || 'Owner',
      )
      flash(nextEnabled
        ? `Oral marks enabled for ${className === 'All Classes' ? 'all classes' : className}.`
        : `Oral marks disabled for ${className === 'All Classes' ? 'all classes' : className} (Written only).`)
      if (refresh) await refresh({ afterWrite: true })
    } catch (err) {
      setOralOverrides(prevOralOverrides)
      setSubjectsOverrides(prevSubjectsOverrides)
      flash(`Could not update oral setting: ${formatFriendlyError(err)}`, 'error')
    } finally {
      setTogglingOral(false)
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
    setSavedBanner(false)
    setErrors((current) => ({ ...current, [errorKey]: error }))
    setDraftMarks((current) => current.map((mark, row) => row === index ? { ...mark, [field]: value } : mark))
  }
  const toggleAbsent = (index, absent) => {
    setSavedBanner(false)
    setDraftMarks((current) => current.map((mark, row) => row === index
      ? { ...mark, absent, wholeTermAbsent: false }
      : mark))
    setWholeTermAbsent(false)
    setErrors({})
  }
  const toggleWholeTermAbsent = (absent) => {
    setSavedBanner(false)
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
    const stuMarksList = marksForClass(student.className)
    const studentOralEnabled = isClassOralEnabled(student.className, effectiveSettings, stuMarksList)
    const studentSubjects = resolveClassSubjectsForMarks(student.className, effectiveSettings, stuMarksList, subjects)
    return {
      id: student.id,
      student,
      marks: studentSubjects.map((subject) => {
        const isSelected = String(student.id) === String(activeStudent?.id)
        const subLower = String(subject.subject || '').trim().toLowerCase()
        const mark = isSelected
          ? draftMarks.find((entry) => String(entry.subject || '').trim().toLowerCase() === subLower)
          : state.marks.find((entry) =>
              matchesStudentId(entry, String(student.id || '').trim(), String(student.regNo || '').trim())
              && String(entry.subject || '').trim().toLowerCase() === subLower
              && String(entry.term || '').trim().toLowerCase() === termLower
              && sessionsMatch(entry.session, sessionNorm),
            )
        const hasEntered = isSelected
          ? Boolean(mark && (mark.absent || mark.written !== '' || Number(mark.oral || 0) > 0))
          : Boolean(mark)
        return {
          subject: subject.subject,
          written: Number(mark?.written || 0),
          oral: studentOralEnabled ? Number(mark?.oral || 0) : 0,
          maxWritten: Number(subject.maxWritten),
          maxOral: studentOralEnabled ? Number(subject.maxOral || 0) : 0,
          passMarks: subject.passMarks !== undefined ? Number(subject.passMarks) : undefined,
          absent: Boolean(mark?.absent || mark?.wholeTermAbsent),
          hasEntered,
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
      const studentSubjects = lookupSubjectsForClass(effectiveSettings, student.className)
      const activeSubs = studentSubjects.length ? studentSubjects : subjects
      const enteredSubjects = (res?.marks || []).filter((m) => m.hasEntered || m.isAbsent || m.written > 0 || m.oral > 0)
      if (enteredSubjects.length > 0) anyEntered = true
      if (enteredSubjects.length > 0 && enteredSubjects.length < activeSubs.length && !partialStudent) {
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
      const studentSubjects = lookupSubjectsForClass(effectiveSettings, partialStudent.className)
      const activeSubs = studentSubjects.length ? studentSubjects : subjects
      setMissingMarksModal({
        type: 'partial',
        studentName: partialStudent.name,
        enteredCount: partialCount,
        totalCount: activeSubs.length,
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

  const saveCurrent = async (options = {}) => {
    const { silentSuccess = false, silentError = false, throwOnError = false } = options || {}
    if (!activeStudent || fieldErrors) return false
    try {
      setSaving(true)
      const recordClassName = className === 'All Classes' ? activeStudent.className : className
      const wasPreviouslySaved = hasSavedMarksForActive
      const records = draftMarks.map((mark) => {
        const subLower = String(mark.subject || '').trim().toLowerCase()
        const existing = state.marks.find((item) =>
          matchesStudentId(item, activeSidStr, activeRegStr)
          && String(item.term || '').trim().toLowerCase() === termLower
          && sessionsMatch(item.session, sessionNorm)
          && String(item.subject || '').trim().toLowerCase() === subLower,
        )
        const writtenVal = mark.absent ? 0 : Number(mark.written || 0)
        const oralVal = (mark.absent || Number(mark.maxOral || 0) <= 0) ? 0 : Number(mark.oral || 0)
        return {
          ...existing,
          id: existing?.id || `${activeStudent.id}-${selectedSession}-${term}-${mark.subject}`,
          studentId: activeStudent.id,
          className: recordClassName,
          session: selectedSession,
          term,
          subject: mark.subject,
          written: writtenVal,
          oral: oralVal,
          total: writtenVal + oralVal,
          maxWritten: mark.maxWritten,
          maxOral: mark.maxOral,
          absent: mark.absent,
          wholeTermAbsent: wholeTermAbsent,
        }
      })
      // Arm justSavedRef BEFORE awaiting onSaveMarks because onSaveMarks triggers refresh() synchronously updating state.marks
      justSavedRef.current = true
      const success = await onSaveMarks(records, { silentSuccess: true, silentError, throwOnError })
      if (success) {
        const normalizedSavedRows = draftMarks.map((mark) => ({
          ...mark,
          written: mark.absent ? '0' : String(Number(mark.written || 0)),
          oral: (mark.absent || Number(mark.maxOral || 0) <= 0) ? '0' : String(Number(mark.oral || 0)),
          wholeTermAbsent,
        }))
        justSavedRef.current = true
        dirtyRef.current = false
        setDraftMarks(normalizedSavedRows)
        setOriginalMarks(normalizedSavedRows)
        setErrors({})
        onDirtyChange(false)
        setSavedBanner(true)
        if (!silentSuccess) {
          flash(wasPreviouslySaved ? `Marks updated for ${activeStudent.name}.` : `Marks saved for ${activeStudent.name}.`)
        }
      } else {
        justSavedRef.current = false
      }
      return success
    } catch (err) {
      justSavedRef.current = false
      throw err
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
        save: async (opts = {}) => {
          const res = await saveCurrentRef.current(opts)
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
                loading={togglingOral}
                disabled={togglingOral}
                onClick={handleToggleOralMarks}
                aria-pressed={oralMarksEnabled}
                className={`whitespace-nowrap shrink-0 ${oralMarksEnabled ? 'ring-2 ring-blue-500/25' : 'border-slate-300'}`}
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
              onClick={() => downloadClassResultCsv({
                state: {
                  ...state,
                  settings: { ...settings, oralMarksEnabledByClass: effectiveOralMap },
                },
                className,
                term,
                session: selectedSession,
                results: classResults,
                students: classStudents,
              })}
            >
              Export Result CSV (.csv)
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
                        <TableRow key={mark.subject} isZebra={index % 2 === 1} className={isRowDirty ? 'bg-amber-50/80' : ''}>
                          <TableCell className="font-bold text-slate-800">{mark.subject}</TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <NumberField
                                  id={`score-${index}-written`}
                                  allowDecimal
                                  aria-label={`${mark.subject} Written marks`}
                                  placeholder="0"
                                  className="w-24 text-center font-mono"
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
                                      placeholder="0"
                                      className="w-24 text-center font-mono"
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

                <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
                  {!dirty && hasSavedMarksForActive && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <Check size={14} /> {savedBanner ? 'Marks updated' : 'Saved'}
                    </span>
                  )}
                  <Button
                    id="save-marks-btn"
                    variant="primary"
                    icon={Save}
                    loading={saving}
                    disabled={!dirty || fieldErrors}
                    onClick={() => saveCurrent()}
                  >
                    {hasSavedMarksForActive ? 'Update Marks' : 'Save Marks'}
                  </Button>
                  {!hasSavedMarksForActive && studentIndex >= 0 && studentIndex < classStudents.length - 1 && (
                    <Button
                      variant="secondary"
                      icon={ChevronRight}
                      loading={saving}
                      disabled={!dirty || fieldErrors}
                      onClick={async () => {
                        if (await saveCurrent() && studentIndex < classStudents.length - 1) {
                          setSelectedStudentId(classStudents[studentIndex + 1].id)
                        }
                      }}
                    >
                      Save & Next
                    </Button>
                  )}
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
              {(() => {
                const topHolders = (classStats.topPositions && classStats.topPositions.length > 0)
                  ? classStats.topPositions
                  : (classStats.top3 || [])
                if (!topHolders.length) {
                  return (
                    <div className="col-span-3 text-center p-6 text-slate-500 text-sm">
                      No passing students recorded yet for this class and term.
                    </div>
                  )
                }
                const positionLabels = {
                  1: '🥇 1st Position',
                  2: '🥈 2nd Position',
                  3: '🥉 3rd Position',
                }
                const positionBorders = {
                  1: 'border-amber-300 bg-amber-50/50',
                  2: 'border-slate-300 bg-slate-50/50',
                  3: 'border-orange-300 bg-orange-50/50',
                }
                return topHolders.map((studentResult, idx) => {
                  const posNum = Number(studentResult.position)
                  const rankNum = Number.isFinite(posNum) && posNum > 0 ? posNum : (idx + 1)
                  const label = positionLabels[rankNum] || `#${rankNum} Position`
                  const borderCls = positionBorders[rankNum] || 'border-slate-200'
                  return (
                    <div key={studentResult.id} className={`p-4 border rounded-xl space-y-2 ${borderCls}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-wider text-slate-700">{label}</span>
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
              })()}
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
                    const clsStudents = students.filter((s) => String(s.className || '').trim().toLowerCase() === String(clsName || '').trim().toLowerCase())
                    const clsMarksList = marksForClass(clsName)
                    const clsOralEnabled = isClassOralEnabled(clsName, effectiveSettings, clsMarksList)
                    const clsSubs = resolveClassSubjectsForMarks(clsName, effectiveSettings, clsMarksList)
                    const clsResults = calculateClassResults(clsStudents.map((st) => {
                      const marks = clsSubs.map((sub) => {
                        const subLower = String(sub.subject || '').trim().toLowerCase()
                        const m = clsMarksList.find((entry) =>
                          matchesStudentId(entry, st.id, st.regNo)
                          && String(entry.subject || '').trim().toLowerCase() === subLower,
                        )
                        return {
                          subject: sub.subject,
                          written: Number(m?.written || 0),
                          oral: clsOralEnabled ? Number(m?.oral || 0) : 0,
                          maxWritten: Number(sub.maxWritten),
                          maxOral: clsOralEnabled ? Number(sub.maxOral || 0) : 0,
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
                    const firstPlaceHolders = (stats.topPositions || []).filter((r) => Number(r.position) === 1)
                    const topStudentText = firstPlaceHolders.length > 1
                      ? `${firstPlaceHolders.map((r) => r.student.name).join(' & ')} (${firstPlaceHolders[0].percentage.toFixed(1)}%)`
                      : topStudent
                        ? `${topStudent.student.name} (${topStudent.percentage.toFixed(1)}%)`
                        : '—'

                    return (
                      <tr key={clsName}>
                        <td><strong>{clsName}</strong></td>
                        <td>{clsStudents.length}</td>
                        <td>{stats.appearedCount}</td>
                        <td className="text-emerald-700 font-bold">{stats.passedCount}</td>
                        <td className="text-rose-700 font-bold">{stats.failedCount}</td>
                        <td><strong>{stats.passPercentage.toFixed(1)}%</strong></td>
                        <td><strong>{stats.classAverage.toFixed(2)}%</strong></td>
                        <td>{topStudentText}</td>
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
  const promotionClassList = [...classList].reverse()
  const seniorMostClass = promotionClassList[0] || ''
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

      <AlertBox
        type="info"
        role="status"
        title="Start Promotion from the Senior-Most Class First"
        message={
          promotionClassList.length > 1
            ? `Always start annual promotion from your senior-most class (${seniorMostClass}) and work downward step by step (${promotionClassList.slice(0, 4).join(' → ')}${promotionClassList.length > 4 ? ' → …' : ''}). Promoting higher classes first clears each destination class so students from different classes never mix.`
            : 'Always start annual promotion from your senior-most class first and move downward step by step.'
        }
      />

      {/* Class Academic Year & Promotion Status Card */}
      <Card>
        <CardHeader className="border-b border-slate-100 pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Class Academic Status & History</CardTitle>
              <CardDescription>
                Listed from senior-most class downward. Select classes to promote from {seniorMostClass || 'highest class'} down.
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
                    checked={selectedClasses.length === promotionClassList.length && promotionClassList.length > 0}
                    onChange={(checked) => setSelectedClasses(checked ? [...promotionClassList] : [])}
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
              {promotionClassList.map((clsName, index) => {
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
                <option value="">Choose class (start with {seniorMostClass || 'senior-most'})...</option>
                {promotionClassList.map((c) => (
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
          <AlertBox
            type="warning"
            role="alert"
            className="mt-4"
            title={`Promote Class ${targetClass} first (${destinationStudents.length} students currently in ${targetClass})`}
          >
            <p className="mb-1.5">
              To prevent merging new students into an unpromoted class, always promote from the senior-most class downward ({targetClass} before {fromClass}).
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
              <p className="text-xs font-bold text-amber-800">
                Administrator cannot bypass this safeguard. Only the School Owner can override.
              </p>
            )}
          </AlertBox>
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
  const defaulters = students
    .filter((student) => getAccount(student).remaining > 0)
    .sort((a, b) => {
      const nameCmp = naturalCompare(String(a?.name || '').trim(), String(b?.name || '').trim())
      if (nameCmp !== 0) return nameCmp
      const fatherCmp = naturalCompare(String(a?.fatherName || '').trim(), String(b?.fatherName || '').trim())
      if (fatherCmp !== 0) return fatherCmp
      return naturalCompare(String(a?.regNo || ''), String(b?.regNo || ''))
    })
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
          <div className="panel-heading">
            <div>
              <h3>Fee defaulters</h3>
              <p>Alphabetical list (A–Z) of students whose {month} bill has a balance — ready to print for offline collection during power/internet outages.</p>
            </div>
            <button
              className="print-button"
              onClick={() => onPreview({
                type: 'defaulters',
                students: defaulters,
                month,
                title: 'Fee defaulters report',
                summary: `${defaulters.length} students with outstanding balances (Alphabetical A–Z)`,
              })}
            >
              <Printer size={16} />Print report
            </button>
          </div>
          {defaulters.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Sr.</th>
                    <th>Student</th>
                    <th>Father</th>
                    <th>Class</th>
                    <th>Reg. No.</th>
                    <th style={{ textAlign: 'right' }}>Total Fee</th>
                    <th style={{ textAlign: 'right' }}>Amount Received</th>
                    <th>Date Received</th>
                    <th style={{ textAlign: 'right' }}>Remaining Fee</th>
                    <th>Fee Status</th>
                  </tr>
                </thead>
                <tbody>
                  {defaulters.map((student, idx) => {
                    const acc = getAccount(student)
                    return (
                      <tr key={student.id} className={FeeRowTint(acc.status)}>
                        <td>{idx + 1}</td>
                        <td><strong>{student.name}</strong></td>
                        <td>{student.fatherName || '—'}</td>
                        <td>{student.className}</td>
                        <td>{student.regNo}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(acc.totalPayable)}</td>
                        <td style={{ textAlign: 'right' }}>{formatMoney(acc.alreadyReceived)}</td>
                        <td>{acc.paymentDate ? toDisplayDate(acc.paymentDate) : '—'}</td>
                        <td className="amount-red font-bold" style={{ textAlign: 'right' }}>{formatMoney(acc.remaining)}</td>
                        <td><FeeStatusChip status={acc.status} remaining={acc.remaining} date={acc.paymentDate} /></td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan="5" style={{ textAlign: 'right' }}>Totals ({defaulters.length} students):</th>
                    <th style={{ textAlign: 'right' }}>{formatMoney(defaulters.reduce((sum, s) => sum + getAccount(s).totalPayable, 0))}</th>
                    <th style={{ textAlign: 'right' }}>{formatMoney(defaulters.reduce((sum, s) => sum + getAccount(s).alreadyReceived, 0))}</th>
                    <th></th>
                    <th style={{ textAlign: 'right' }}>{formatMoney(defaulters.reduce((sum, s) => sum + getAccount(s).remaining, 0))}</th>
                    <th></th>
                  </tr>
                </tfoot>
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
                  className="w-full mt-1 h-10 px-3 bg-white border-2 border-slate-400 rounded-lg text-sm hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
                  value={correctModal.newDate}
                  onChange={(e) => setCorrectModal((curr) => ({ ...curr, newDate: e.target.value }))}
                />
              </label>
              <label className="block text-xs font-bold text-slate-700">
                Reason (logged in History)
                <input
                  type="text"
                  className="w-full mt-1 h-10 px-3 bg-white border-2 border-slate-400 rounded-lg text-sm hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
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

export function HistoryPage({ history, historyTrimmed = false, totalHistoryCount = history.length, loadingFullHistory = false, onLoadFullHistory = null }) {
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
        <div className="panel-heading">
          <div>
            <h3>Office activity log</h3>
            <p>{historyTrimmed ? `Showing latest ${history.length} of ${totalHistoryCount} activity records for fast loading.` : 'Chronological record of school events and office modifications.'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {historyTrimmed && onLoadFullHistory && (
              <button
                type="button"
                disabled={loadingFullHistory}
                onClick={onLoadFullHistory}
                className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-300 hover:bg-blue-100 text-blue-800 text-xs font-bold transition-colors"
              >
                {loadingFullHistory ? 'Loading full log…' : `Load all ${totalHistoryCount} records`}
              </button>
            )}
            <span className="status-chip status-no-fee"><Shield size={13} />Owner only</span>
          </div>
        </div>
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

function SubjectsConfigEditor({ subjectsByClass, oralMarksEnabledByClass = {}, onChange, onOralChange, flash, classNames = Object.keys(DEFAULT_FEE_RATES), defaultSubjectPassPercent = 33 }) {
  const [className, setClassName] = useState(classNames[0] || 'Nursery')
  const subjects = subjectsByClass[className] || []
  const passRatio = Math.max(0, Math.min(100, Number(defaultSubjectPassPercent ?? 33))) / 100
  const explicitOral = lookupOralFlagForClass(oralMarksEnabledByClass, className)
  const classHasOral = explicitOral.hasExplicit
    ? explicitOral.value
    : subjects.some((s) => Number(s.maxOral || 0) > 0)

  const update = (index, changes) => {
    const nextSubjects = subjects.map((subject, row) => {
      if (row !== index) return subject
      const updated = { ...subject, ...changes }
      if (changes.maxWritten !== undefined || changes.maxOral !== undefined) {
        const prevMax = Number(subject.maxWritten || 0) + Number(subject.maxOral || 0)
        const nextMax = Number(updated.maxWritten || 0) + Number(updated.maxOral || 0)
        if (subject.passMarks === undefined || Number(subject.passMarks) === Math.floor(prevMax * passRatio)) {
          updated.passMarks = undefined
        } else if (nextMax !== prevMax) {
          updated.passMarks = Math.min(Number(updated.passMarks), nextMax)
        }
      }
      return updated
    })
    onChange({ ...subjectsByClass, [className]: nextSubjects })
    if (changes.maxOral !== undefined && onOralChange) {
      onOralChange(className, nextSubjects.some((s) => Number(s.maxOral || 0) > 0))
    }
  }

  const add = () => onChange({
    ...subjectsByClass,
    [className]: [...subjects, { subject: '', maxWritten: 100, maxOral: classHasOral ? 50 : 0, order: subjects.length + 1 }],
  })

  const remove = (index) => {
    const subject = subjects[index]
    if (!window.confirm(`Delete “${subject.subject || 'this subject'}” from ${className}? Marks already entered will remain saved, but will no longer be included in this class’s results.`)) return
    const nextSubjects = subjects.filter((_, row) => row !== index)
    onChange({ ...subjectsByClass, [className]: nextSubjects })
    if (onOralChange && !nextSubjects.some((s) => Number(s.maxOral || 0) > 0)) {
      onOralChange(className, false)
    }
  }

  const move = (index, direction) => {
    const target = index + direction
    if (target < 0 || target >= subjects.length) return
    const reordered = [...subjects]
    ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
    onChange({ ...subjectsByClass, [className]: reordered.map((subject, row) => ({ ...subject, order: row + 1 })) })
  }

  const toggleClassOral = (enabled) => {
    onChange({
      ...subjectsByClass,
      [className]: subjects.map((s) => {
        const prevTotal = Number(s.maxWritten || 0) + Number(s.maxOral || 0)
        const nextOral = enabled ? (Number(s.maxOral || 0) > 0 ? Number(s.maxOral) : 50) : 0
        const nextTotal = Number(s.maxWritten || 0) + nextOral
        const hadManualPass = s.passMarks !== undefined && s.passMarks !== null && Number(s.passMarks) !== Math.floor(prevTotal * passRatio)
        const adjustedPass = hadManualPass ? Math.min(Number(s.passMarks), nextTotal) : undefined
        return { ...s, maxOral: nextOral, passMarks: adjustedPass }
      }),
    })
    if (onOralChange) onOralChange(className, enabled)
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
                      value={classHasOral ? subject.maxOral : 0}
                      onChange={(e) => update(index, { maxOral: Number(e.target.value || 0) })}
                    />
                  </TableCell>
                  <TableCell>
                    <NumberField
                      aria-label={`${subject.subject || 'Subject'} pass marks`}
                      value={subject.passMarks !== undefined ? subject.passMarks : Math.floor((Number(subject.maxWritten || 0) + (classHasOral ? Number(subject.maxOral || 0) : 0)) * passRatio)}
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
  const prevSavedRef = useRef(saved)
  useEffect(() => {
    const nextSaved = { ...structuredClone(DEFAULT_SETTINGS), ...state.settings }
    const prevSaved = prevSavedRef.current
    prevSavedRef.current = nextSaved
    setSaved(nextSaved)
    setDraft((prevDraft) => {
      const synced = { ...nextSaved }
      for (const key of Object.keys(prevDraft)) {
        if (JSON.stringify(prevDraft[key]) !== JSON.stringify(prevSaved[key])) {
          synced[key] = prevDraft[key]
        }
      }
      return synced
    })
  }, [state.settings])
  const isOwner = role === 'Owner'
  const [section, setSection] = useState(() => {
    if (role !== 'Owner' && (!initialSection || initialSection === 'Users and security' || initialSection === 'School info' || initialSection === 'Classes' || initialSection === 'Numbering' || initialSection === 'Connection')) {
      return 'Fees'
    }
    return initialSection || (role === 'Owner' ? 'School info' : 'Fees')
  })
  const [effectiveFromMonth, setEffectiveFromMonth] = useState(new Date().toISOString().slice(0, 7))
  const [sameTuition, setSameTuition] = useState('')
  const [sameFeeType, setSameFeeType] = useState('feeRates')
  const [passwordDraft, setPasswordDraft] = useState({})
  const [passwordBusy, setPasswordBusy] = useState({})
  const [passwordFeedback, setPasswordFeedback] = useState({})
  const [showPasswordField, setShowPasswordField] = useState({})
  const [selectedOwnerUserId, setSelectedOwnerUserId] = useState('')
  const [selectedAdminUserId, setSelectedAdminUserId] = useState('')
  const [saving, setSaving] = useState(false)
  const [settingsSavedFlag, setSettingsSavedFlag] = useState(false)
  const [backupFeedback, setBackupFeedback] = useState(null)
  const [driveBackupBusy, setDriveBackupBusy] = useState(false)
  const [xlsxBackupBusy, setXlsxBackupBusy] = useState(false)
  const [enableAutoBackupBusy, setEnableAutoBackupBusy] = useState(false)
  const [connectionCheck, setConnectionCheck] = useState({ testing: false, result: null })
  const [confirmDialog, setConfirmDialog] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [showAddClassModal, setShowAddClassModal] = useState(false)
  const [newClassName, setNewClassName] = useState('')
  const [addClassError, setAddClassError] = useState('')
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
    { id: 'Users and security', label: 'Users & security', icon: Shield, admin: false },
    { id: 'Backup', label: 'Backup', icon: FileSpreadsheet, admin: true },
    { id: 'Connection', label: 'Connection', icon: Database, admin: false },
  ]

  const availableSections = SECTIONS.filter((s) => isOwner || s.admin).map((s) => s.id)

  const keysBySection = {
    'School info': ['schoolName', 'schoolAddress', 'schoolPhone', 'schoolEmail', 'principalName', 'adminName', 'schoolTagline', 'sessionLabel', 'sessionStartMonth', 'logo', 'schoolHeaderText'],
    Classes: ['classOrder'],
    Fees: ['feeRates', 'paperFundRates', 'examFeeRates'],
    'Paper fund months': ['paperFundMonths', 'examFeeMonths'],
    'Discounts and No Fee': ['siblingDiscountEnabled', 'siblingDiscountChild', 'siblingDiscountPercent', 'maxDiscountPercent', 'noFeeStatuses'],
    Results: ['subjectsByClass', 'oralMarksEnabledByClass', 'grades', 'passPercentage', 'subjectPassPercentage', 'failedStudentsGetPosition', 'termNames', 'absentRule'],
    Numbering: ['regNoFormat', 'numberingPrefix', 'rollNoRule', 'familyIdFormat', 'receiptCounter'],
    Printing: ['slipsPerPage', 'resultCardsPerPage', 'printLayoutVersion', 'dueDateDay', 'urduSlipNote', 'showUrduSlipNote'],
    'Users and security': ['sessionTimeoutMinutes', 'rememberMe'],
    Backup: [],
    Connection: [],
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
      const owners = safeList.filter((u) => u.role === 'Owner')
      if (owners.length && !owners.some((o) => String(o.id) === String(selectedOwnerUserId))) {
        const normActor = String(username || '').replace(/[\u00a0\s]+/g, ' ').trim().toLowerCase()
        const matchedOwner = owners.find((o) => String(o.name || '').replace(/[\u00a0\s]+/g, ' ').trim().toLowerCase() === normActor)
          || owners.find((o) => o.active !== false)
          || owners[0]
        setSelectedOwnerUserId(String(matchedOwner?.id || ''))
      }
      const admins = safeList.filter((u) => u.role === 'Admin')
      if (admins.length && !admins.some((a) => String(a.id) === String(selectedAdminUserId))) {
        const firstActive = admins.find((a) => a.active !== false) || admins[0]
        setSelectedAdminUserId(String(firstActive?.id || ''))
      }
    } catch (e) {
      setUsersError(formatFriendlyError(e) || 'Could not load user accounts from server.')
    } finally {
      setUsersLoading(false)
    }
  }

  useEffect(() => {
    if (!isOwner && !availableSections.includes(section)) {
      setSection(availableSections[0] || 'Fees')
    }
  }, [isOwner, section])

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
    if (!isOwner || !resetPasswordUser) return
    setUserModalError('')
    if (!newResetPassword || newResetPassword.length < 6) {
      setUserModalError('Password must be at least 6 characters long.')
      return
    }
    setUserModalBusy(true)
    try {
      await dataAdapter.saveUser({
        id: resetPasswordUser.id,
        targetName: resetPasswordUser.name,
        targetRole: resetPasswordUser.role,
        password: newResetPassword,
      }, role)
      clearLockoutState()
      flash(`Password for "${resetPasswordUser.name}" (${resetPasswordUser.role}) updated.`)
      setResetPasswordUser(null)
      setNewResetPassword('')
      setResetShowPassword(false)
      await refreshUsers()
    } catch (err) {
      setUserModalError(formatFriendlyError(err) || 'Failed to reset password.')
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

  const executeSave = async (skipFeesPrompt = false, throwOnError = false, options = {}) => {
    const { silentSuccess = false, silentError = false } = options || {}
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
            onConfirm: () => executeSave(true, false),
          })
          return false
        }
      }

      const keys = keysBySection[section].filter((key) => key !== 'effectiveFromMonth' && key !== 'feeRateHistory')
      const changedSectionKeys = keys.filter((key) => JSON.stringify(draft[key]) !== JSON.stringify(saved[key]))
      const effectiveKeys = changedSectionKeys.length > 0 ? changedSectionKeys : keys.filter((key) => key !== 'logo')
      const payload = Object.fromEntries(effectiveKeys.map((key) => [key, draft[key]]))
      if (section === 'Fees') {
        payload.effectiveFromMonth = effectiveFromMonth
        if (changedSectionKeys.includes('feeRates') || !changedSectionKeys.length) {
          payload.feeRates = Object.fromEntries(classOrder.map((cls) => [cls, Number(draft.feeRates?.[cls] ?? DEFAULT_FEE_RATES[cls] ?? 1200)]))
        }
        if (changedSectionKeys.includes('paperFundRates') || !changedSectionKeys.length) {
          payload.paperFundRates = Object.fromEntries(classOrder.map((cls) => [cls, Number(draft.paperFundRates?.[cls] ?? draft.paperFundRate ?? 500)]))
        }
        if (changedSectionKeys.includes('examFeeRates') || !changedSectionKeys.length) {
          payload.examFeeRates = Object.fromEntries(classOrder.map((cls) => [cls, Number(draft.examFeeRates?.[cls] ?? draft.examFeeRate ?? 0)]))
        }
      }
      if (section === 'Users and security') {
        setRememberMeEnabled(Boolean(draft.rememberMe))
      }
      const updatedSettings = await dataAdapter.updateSettings(payload, role)
      const refreshedState = await refresh({ afterWrite: true })
      const freshSettings = refreshedState?.settings
        ? { ...structuredClone(DEFAULT_SETTINGS), ...refreshedState.settings }
        : { ...saved, ...(updatedSettings || payload) }
      prevSavedRef.current = freshSettings
      setSaved(freshSettings)
      setDraft(freshSettings)
      setSettingsSavedFlag(true)
      setTimeout(() => setSettingsSavedFlag(false), 3000)
      if (!silentSuccess) flash('Settings saved successfully.')
      return true
    } catch (error) {
      if (!silentError) flash(`Could not save settings: ${formatFriendlyError(error)}`, 'error')
      if (throwOnError) throw error
      return false
    } finally {
      setSaving(false)
    }
  }

  const save = (throwOnError = false) => executeSave(false, throwOnError === true)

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
        const defaults = structuredClone(DEFAULT_SETTINGS)
        setDraft((current) => ({ ...current, ...Object.fromEntries((keysBySection[section] || []).map((key) => [key, defaults[key]])) }))
        if (section === 'Fees') setEffectiveFromMonth(new Date().toISOString().slice(0, 7))
        flash(`${section} reset to defaults. Click Save Settings to apply.`)
      },
    })
  }

  const saveRef = useRef(save)
  saveRef.current = save
  const executeSaveRef = useRef(executeSave)
  executeSaveRef.current = executeSave
  const savedRef = useRef(saved)
  savedRef.current = saved

  useEffect(() => {
    if (currentChanged) {
      registerDirty('settings-page', {
        label: `Settings: ${section}`,
        page: 'Settings',
        isDirty: () => sectionChanged(section),
        count: () => 1,
        save: async (opts = {}) => {
          return await executeSaveRef.current(true, Boolean(opts?.throwOnError), opts)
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
    if (!isOwner) {
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'error', text: 'Only the School Owner can update or reset passwords.' } }))
      return
    }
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
    const roleAccounts = usersList.filter((u) => u.role === targetRole)
    const selectedId = targetRole === 'Owner' ? selectedOwnerUserId : selectedAdminUserId
    const chosenUser = roleAccounts.find((u) => String(u.id) === String(selectedId))
      || (targetRole === 'Owner' ? (roleAccounts.find((u) => u.name === username) || roleAccounts[0]) : roleAccounts[0])
    setPasswordBusy((curr) => ({ ...curr, [targetRole]: true }))
    try {
      await dataAdapter.changePassword({
        actorRole: role,
        targetRole,
        targetUserId: chosenUser?.id || selectedId || undefined,
        targetName: chosenUser?.name || (targetRole === 'Owner' ? username : undefined),
        currentPassword: value.currentPassword || '',
        newPassword: value.newPassword,
      })
      clearLockoutState()
      setPasswordDraft((current) => ({ ...current, [targetRole]: {} }))
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'success', text: `${chosenUser?.name || targetRole} password updated successfully.` } }))
      flash(`${chosenUser?.name || targetRole} password changed successfully.`)
      await refreshUsers()
    } catch (error) {
      setPasswordFeedback((curr) => ({ ...curr, [targetRole]: { type: 'error', text: formatFriendlyError(error) || 'Could not change password.' } }))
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
                    {section === 'Backup' && 'Save a Google Drive backup copy or download the whole school sheet as Excel (.xlsx).'}
                    {section === 'Connection' && 'Verify Apps Script deployment URL, JSONP GET read path, POST write path, and live latency.'}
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
                  <Input label="Principal name" value={draft.principalName || ''} onChange={(e) => update('principalName', e.target.value)} />
                  <Input label="Admin name" value={draft.adminName || ''} onChange={(e) => update('adminName', e.target.value)} />
                  <Input label="Address" value={draft.schoolAddress || ''} onChange={(e) => update('schoolAddress', e.target.value)} />
                  <Input label="Phone" value={draft.schoolPhone || ''} onChange={(e) => update('schoolPhone', e.target.value)} />
                  <Input label="Email" value={draft.schoolEmail || ''} onChange={(e) => update('schoolEmail', e.target.value)} />
                  <Input label="School motto / tagline" value={draft.schoolTagline || ''} onChange={(e) => update('schoolTagline', e.target.value)} />
                  <Input label="Session label" placeholder="e.g. 2026-27" value={draft.sessionLabel || ''} onChange={(e) => update('sessionLabel', e.target.value)} />
                  <Select label="Session start month" value={draft.sessionStartMonth || 'April'} onChange={(e) => update('sessionStartMonth', e.target.value)} options={MONTH_NAMES} />
                  <div className="sm:col-span-2 space-y-2">
                    <label htmlFor="school-logo-input" className="text-xs md:text-sm font-bold text-slate-700">School logo</label>
                    <div className="flex items-center gap-4">
                      <img src={draft.logo || '/ams_logo.png'} alt="School logo preview" className="w-16 h-16 object-contain shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            id="school-logo-input"
                            type="file"
                            aria-label="School logo"
                            accept="image/*"
                            className="text-sm file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                            onChange={(e) => loadLogo(e.target.files?.[0])}
                          />
                          {draft.logo && (
                            <Button variant="secondary" size="sm" onClick={() => update('logo', '')}>
                              Reset to default logo
                            </Button>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">PNG or JPEG up to 512px. Appears on headers, fee slips, and result cards.</p>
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
                        className="w-full min-h-[44px] px-3.5 py-2 bg-white border-2 border-slate-400 rounded-xl text-sm hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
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
                    oralMarksEnabledByClass={draft.oralMarksEnabledByClass || {}}
                    defaultSubjectPassPercent={Number(draft.subjectPassPercentage ?? 33)}
                    onChange={(val) => update('subjectsByClass', val)}
                    onOralChange={(cls, enabled) => update('oralMarksEnabledByClass', { ...(draft.oralMarksEnabledByClass || {}), [cls]: enabled })}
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
                            <AlertBox type="error" role="alert" title="Invalid Grade Scale" message={gradeValidation.error} />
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
                      label="Fee vouchers per A4 page"
                      value={3}
                      onChange={() => {
                        update('slipsPerPage', 3)
                        update('printLayoutVersion', 2)
                      }}
                      options={[
                        { value: 3, label: '3 vouchers per page (Landscape A4)' },
                      ]}
                      helperText="Monthly fee slips and receipts always print 3 side-by-side on Landscape A4."
                    />
                    <Select
                      label="Result cards per A4 page"
                      value="auto"
                      onChange={() => {
                        update('resultCardsPerPage', 'auto')
                        update('printLayoutVersion', 2)
                      }}
                      options={[
                        { value: 'auto', label: '1st & 2nd Term: 2 Landscape · Final: 1 Portrait' },
                      ]}
                      helperText="Automatically formats 1st & 2nd Term (2-up Landscape) and Final Term (1-up Portrait)."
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
                        className="w-full px-3.5 py-2.5 bg-white border-2 border-slate-400 rounded-xl text-base font-urdu hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
                      />
                    </div>
                  </div>
                </div>
              )}

              {section === 'Users and security' && isOwner && (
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
                              className="w-full h-11 px-3.5 bg-white border-2 border-slate-400 rounded-xl text-sm font-semibold text-slate-800 hover:border-blue-500 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/25"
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
                    {['Owner', 'Admin'].map((targetRole) => {
                      const roleAccounts = usersList.filter((u) => u.role === targetRole)
                      const adminMissing = targetRole === 'Admin' && !usersLoading && !usersError && roleAccounts.length === 0
                      const cardFb = passwordFeedback[targetRole]
                      const selectedRoleUserId = targetRole === 'Owner' ? selectedOwnerUserId : selectedAdminUserId
                      const setSelectedRoleUserId = targetRole === 'Owner' ? setSelectedOwnerUserId : setSelectedAdminUserId
                      const roleKey = targetRole.toLowerCase()
                      const showCurrent = Boolean(showPasswordField[`${roleKey}-current`])
                      const showNew = Boolean(showPasswordField[`${roleKey}-new`])
                      const showConfirm = Boolean(showPasswordField[`${roleKey}-confirm`])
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
                              {roleAccounts.length > 1 && (
                                <Select
                                  id={`select-${roleKey}-password-account`}
                                  label={`Select ${targetRole} account`}
                                  value={selectedRoleUserId}
                                  onChange={(e) => setSelectedRoleUserId(e.target.value)}
                                  options={roleAccounts.map((a) => ({ value: String(a.id), label: `${a.name}${a.active ? '' : ' (Deactivated)'}` }))}
                                />
                              )}
                              {roleAccounts.length === 1 && (
                                <p className="text-xs text-slate-600">
                                  Account: <strong className="text-slate-900">{roleAccounts[0].name}</strong>
                                </p>
                              )}
                              {targetRole === role && (
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between">
                                    <label htmlFor={`password-${roleKey}-current`} className="text-xs md:text-sm font-bold text-slate-700">
                                      Current password <span className="text-[11px] font-normal text-slate-500">(optional)</span>
                                    </label>
                                    <button
                                      type="button"
                                      className="text-[11px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1"
                                      onClick={() => setShowPasswordField((curr) => ({ ...curr, [`${roleKey}-current`]: !showCurrent }))}
                                    >
                                      {showCurrent ? <EyeOff size={12} /> : <Eye size={12} />}
                                      {showCurrent ? 'Hide' : 'Show'}
                                    </button>
                                  </div>
                                  <Input
                                    id={`password-${roleKey}-current`}
                                    type={showCurrent ? 'text' : 'password'}
                                    aria-label={`${targetRole} current password`}
                                    placeholder="Leave blank to set new password directly"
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
                                </div>
                              )}
                              <div className="space-y-1">
                                <div className="flex items-center justify-between">
                                  <label htmlFor={`password-${roleKey}-new`} className="text-xs md:text-sm font-bold text-slate-700">New password</label>
                                  <button
                                    type="button"
                                    className="text-[11px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1"
                                    onClick={() => setShowPasswordField((curr) => ({ ...curr, [`${roleKey}-new`]: !showNew }))}
                                  >
                                    {showNew ? <EyeOff size={12} /> : <Eye size={12} />}
                                    {showNew ? 'Hide' : 'Show'}
                                  </button>
                                </div>
                                <Input
                                  id={`password-${roleKey}-new`}
                                  type={showNew ? 'text' : 'password'}
                                  aria-label={`${targetRole} new password`}
                                  placeholder="Min 6 characters"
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
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center justify-between">
                                  <label htmlFor={`password-${roleKey}-confirm`} className="text-xs md:text-sm font-bold text-slate-700">Confirm new password</label>
                                  <button
                                    type="button"
                                    className="text-[11px] font-bold text-blue-700 hover:underline inline-flex items-center gap-1"
                                    onClick={() => setShowPasswordField((curr) => ({ ...curr, [`${roleKey}-confirm`]: !showConfirm }))}
                                  >
                                    {showConfirm ? <EyeOff size={12} /> : <Eye size={12} />}
                                    {showConfirm ? 'Hide' : 'Show'}
                                  </button>
                                </div>
                                <Input
                                  id={`password-${roleKey}-confirm`}
                                  type={showConfirm ? 'text' : 'password'}
                                  aria-label={`${targetRole} confirm new password`}
                                  placeholder="Repeat new password"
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
                              </div>
                              {cardFb && (
                                <div
                                  className={`p-2.5 rounded-xl border text-xs font-semibold ${cardFb.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}
                                  role={cardFb.type === 'error' ? 'alert' : 'status'}
                                >
                                  {cardFb.text}
                                </div>
                              )}
                              <Button
                                variant="primary"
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
                          ? 'One-Way Sync: App → Google Sheet'
                          : 'Active Database: Browser Local Storage'}
                      </strong>
                      <p className="opacity-85">
                        {import.meta.env.VITE_DATA_MODE === 'sheets'
                          ? 'Every save, payment, student update, mark, and history log is saved straight to your School Google Sheet. The Sheet is kept read-only so manual edits cannot break fee calculations.'
                          : 'Changes are currently stored on this device. Connect VITE_DATA_MODE=sheets and VITE_APPS_SCRIPT_URL to save live across all devices in your School Google Sheet.'}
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

                  <div className="p-5 bg-emerald-50/60 border border-emerald-200 rounded-2xl space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <h4 className="text-sm font-extrabold text-emerald-950">Google Drive Backup</h4>
                        <p className="text-xs text-emerald-800">
                          Saves a complete copy of the School Google Sheet inside your <strong>AMS School Backups</strong> folder in Google Drive.
                        </p>
                      </div>
                      {import.meta.env.VITE_DATA_MODE === 'sheets' && (
                        state.settings?.dailyAutoBackupEnabled ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
                            <CheckCircle2 size={14} /> Daily Auto-Backup Active (11 PM)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            <AlertTriangle size={14} /> Auto-Backup Not Enabled
                          </span>
                        )
                      )}
                    </div>

                    <div className="p-3 bg-white/90 rounded-xl border border-emerald-200/80 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-500">Last automatic backup: </span>
                        <strong className="text-slate-900 tabular-nums">
                          {state.settings?.lastAutoBackupAt
                            ? new Date(state.settings.lastAutoBackupAt).toLocaleString()
                            : 'Not yet run'}
                        </strong>
                      </div>
                      {state.settings?.backupFolderUrl && (
                        <a
                          href={state.settings.backupFolderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-bold text-blue-700 hover:text-blue-800 underline"
                        >
                          Open Google Drive backup folder
                        </a>
                      )}
                    </div>

                    {import.meta.env.VITE_DATA_MODE === 'sheets' && !state.settings?.dailyAutoBackupEnabled && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                        <span>Automatic nightly backups at 11 PM are currently turned off.</span>
                        {isOwner && (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={enableAutoBackupBusy}
                            onClick={async () => {
                              setBackupFeedback(null)
                              setEnableAutoBackupBusy(true)
                              try {
                                await dataAdapter.enableDailyAutoBackup()
                                await refresh()
                                const msg = 'Daily 11 PM Google Drive Auto-Backup is now enabled.'
                                setBackupFeedback({ type: 'success', text: msg })
                                flash(msg)
                              } catch (err) {
                                setBackupFeedback({ type: 'error', text: err.message || 'Could not enable automatic backup.' })
                              } finally {
                                setEnableAutoBackupBusy(false)
                              }
                            }}
                          >
                            Enable Daily Auto-Backup
                          </Button>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        variant="primary"
                        icon={Database}
                        loading={driveBackupBusy}
                        onClick={async () => {
                          setBackupFeedback(null)
                          setDriveBackupBusy(true)
                          try {
                            const res = await dataAdapter.backupNow()
                            await refresh()
                            const msg = `Google Drive backup saved in ${res?.folderName || 'AMS School Backups'}.`
                            setBackupFeedback({ type: 'success', text: msg })
                            flash(msg)
                          } catch (err) {
                            setBackupFeedback({ type: 'error', text: err.message || 'Google Drive backup failed.' })
                          } finally {
                            setDriveBackupBusy(false)
                          }
                        }}
                      >
                        Back up now
                      </Button>
                    </div>
                  </div>

                  <div className="p-5 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-3">
                    <h4 className="text-sm font-extrabold text-slate-900">Download Excel (.xlsx) Backup</h4>
                    <p className="text-xs text-slate-600">
                      Downloads a full Microsoft Excel (<code>.xlsx</code>) copy of your School Google Sheet containing Students, Families, Monthly Billing, Payments, Marks, Settings, and Activity History.
                    </p>
                    <Button
                      variant="primary"
                      icon={FileSpreadsheet}
                      loading={xlsxBackupBusy}
                      onClick={async () => {
                        setBackupFeedback(null)
                        setXlsxBackupBusy(true)
                        try {
                          const res = await dataAdapter.exportXlsx()
                          const binary = atob(res.base64)
                          const bytes = new Uint8Array(binary.length)
                          for (let i = 0; i < binary.length; i += 1) {
                            bytes[i] = binary.charCodeAt(i)
                          }
                          const blob = new Blob([bytes], {
                            type: res.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                          })
                          const url = URL.createObjectURL(blob)
                          const link = document.createElement('a')
                          link.href = url
                          link.download = res.filename || `AMS-School-Backup-${new Date().toISOString().slice(0, 10)}.xlsx`
                          link.click()
                          URL.revokeObjectURL(url)
                          const msg = `Excel backup downloaded (${link.download}).`
                          setBackupFeedback({ type: 'success', text: msg })
                          flash(msg)
                        } catch (err) {
                          setBackupFeedback({ type: 'error', text: err.message || 'Could not download Excel backup.' })
                        } finally {
                          setXlsxBackupBusy(false)
                        }
                      }}
                    >
                      Download Excel (.xlsx) backup
                    </Button>
                  </div>

                  {isOwner && (
                    <div className="p-5 bg-blue-50/50 border border-blue-200 rounded-2xl space-y-2.5">
                      <h4 className="text-sm font-extrabold text-blue-950">How to restore (Owner Only)</h4>
                      <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside">
                        <li>
                          <strong>Quick undo in Google Sheets:</strong> Open your School Google Sheet, click <strong>File → Version history → See version history</strong>, select an earlier timestamp, and click <strong>Restore this version</strong>.
                        </li>
                        <li>
                          <strong>Previous day snapshot:</strong> Open the <strong>AMS School Backups</strong> folder in Google Drive, open the dated <code>AMS-Backup-...</code> file, and copy tabs cleanly as Owner if needed.
                        </li>
                        <li>
                          <strong>Verify after restore:</strong> In Google Sheets, open <strong>AMS School Office → Check Sheet</strong> and click <strong>Refresh</strong> in the web app header.
                        </li>
                      </ol>
                    </div>
                  )}
                </div>
              )}

              {section === 'Connection' && isOwner && (
                <div className="space-y-5">
                  {(() => {
                    const urlValue = String(import.meta.env.VITE_APPS_SCRIPT_URL || '').trim()
                    const urlCheck = validateAppsScriptUrl(urlValue)
                    const runConnectionTest = async () => {
                      setConnectionCheck({ testing: true, result: null })
                      try {
                        if (typeof dataAdapter.checkConnection === 'function') {
                          const res = await dataAdapter.checkConnection()
                          setConnectionCheck({ testing: false, result: res })
                        } else {
                          const [getPing, postPing] = await Promise.all([
                            testPingGet(urlValue),
                            testPingPost(urlValue),
                          ])
                          setConnectionCheck({
                            testing: false,
                            result: {
                              connected: Boolean(getPing.ok && postPing.ok),
                              urlValid: urlCheck.valid,
                              host: urlCheck.host,
                              version: getPing.version || postPing.version || '',
                              sheetsReady: getPing.sheetsReady ?? postPing.sheetsReady ?? null,
                              get: getPing,
                              post: postPing,
                              message: (getPing.ok && postPing.ok) ? '' : (getPing.error || postPing.error || urlCheck.error),
                            },
                          })
                        }
                      } catch (err) {
                        setConnectionCheck({
                          testing: false,
                          result: {
                            connected: false,
                            urlValid: urlCheck.valid,
                            host: urlCheck.host,
                            message: err?.message || 'Connection test failed.',
                          },
                        })
                      }
                    }

                    const diag = connectionCheck.result
                    return (
                      <>
                        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <h4 className="text-sm font-extrabold text-slate-900">Google Apps Script Configuration</h4>
                              <p className="text-xs text-slate-600">
                                Data mode: <strong>{import.meta.env.VITE_DATA_MODE || 'local'}</strong>
                                {urlCheck.host ? ` · Host: ${urlCheck.host}` : ''}
                              </p>
                            </div>
                            <Button
                              variant="primary"
                              icon={RefreshCw}
                              loading={connectionCheck.testing}
                              onClick={runConnectionTest}
                            >
                              {connectionCheck.testing ? 'Testing…' : 'Test connection'}
                            </Button>
                          </div>
                          <div className="text-xs font-mono bg-white border border-slate-200 rounded-xl p-2.5 break-all text-slate-700">
                            {urlValue || '(VITE_APPS_SCRIPT_URL not set)'}
                          </div>
                          {!urlCheck.valid && (
                            <p className="text-xs font-semibold text-rose-700" role="alert">
                              {urlCheck.error}
                            </p>
                          )}
                        </div>

                        {diag && (
                          <div className="space-y-4">
                            <AlertBox
                              type={diag.connected ? 'success' : diag.outdatedBackend ? 'warning' : 'error'}
                              role={diag.connected ? 'status' : 'alert'}
                              title={diag.connected
                                ? 'Google Sheet Connected'
                                : diag.outdatedBackend
                                  ? 'Apps Script Version Update Needed'
                                  : 'Connection Check Failed'}
                              message={diag.connected
                                ? `Connected cleanly · Script v${diag.version || 'unknown'} · Sheets ${diag.sheetsReady ? 'Ready' : 'Not initialized'}`
                                : (diag.message || 'Connection test failed.')}
                            />

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {[
                                ['GET (JSONP Read Path)', diag.get],
                                ['POST (Write Path)', diag.post],
                              ].map(([label, probe]) => (
                                <div key={label} className="p-4 bg-white border border-slate-200 rounded-2xl space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <h5 className="text-sm font-extrabold text-slate-900">{label}</h5>
                                    <span className={`text-xs font-bold ${probe?.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                                      {probe?.ok ? 'Connected' : 'Failed'}
                                    </span>
                                  </div>
                                  <dl className="grid grid-cols-2 gap-y-1 text-xs text-slate-600">
                                    <dt className="font-semibold">Version</dt>
                                    <dd className="text-right font-mono">{probe?.version || '—'}</dd>
                                    <dt className="font-semibold">Sheets ready</dt>
                                    <dd className="text-right">{probe?.sheetsReady === null || probe?.sheetsReady === undefined ? '—' : (probe.sheetsReady ? 'Yes' : 'No')}</dd>
                                    <dt className="font-semibold">Host</dt>
                                    <dd className="text-right font-mono">{probe?.host || diag.host || '—'}</dd>
                                    <dt className="font-semibold">Latency</dt>
                                    <dd className="text-right font-mono tabular-nums">{probe?.latencyMs ? `${probe.latencyMs} ms` : '—'}</dd>
                                  </dl>
                                  {probe?.error && (
                                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-medium text-rose-800 break-words">
                                      {probe.error}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    )
                  })()}
                </div>
              )}
            </CardContent>

            {!(section === 'Users and security' && !isOwner) && section !== 'Connection' && (
              <CardFooter className="sticky bottom-0 z-10 bg-white/95 backdrop-blur-sm border-t border-slate-200/90 py-3.5 px-6 -mx-6 -mb-6 rounded-b-2xl shadow-[0_-4px_16px_rgba(0,0,0,0.06)] flex items-center justify-between gap-3">
                {section !== 'Backup' ? (
                  <Button
                    variant="secondary"
                    icon={RotateCcw}
                    onClick={reset}
                  >
                    Reset to Defaults
                  </Button>
                ) : <span />}
                <div className="flex items-center gap-2">
                  {saving && (
                    <span className="text-xs text-blue-800 font-semibold" role="status">
                      Saving...
                    </span>
                  )}
                  {!saving && settingsSavedFlag && (
                    <span className="text-xs text-emerald-700 font-semibold inline-flex items-center gap-1" role="status">
                      <Check size={14} /> Saved
                    </span>
                  )}
                  {currentChanged && !saving && (
                    <span className="text-xs text-amber-700 font-semibold hidden sm:inline">
                      You have unsaved changes
                    </span>
                  )}
                  {section !== 'Backup' && (
                    <Button
                      variant="primary"
                      icon={Save}
                      loading={saving}
                      disabled={!currentChanged || saving}
                      onClick={() => save(false)}
                    >
                      {saving ? 'Saving...' : 'Save Settings'}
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
                <AlertBox type="error" role="alert" title="Cannot Add Class" message={addClassError} />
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

function ResultCardsPrintSection({ className, classStudents = [], classResults = [], onPrintSelected }) {
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [hasCustomized, setHasCustomized] = useState(false)
  const selectAllRef = useRef(null)

  const rows = useMemo(() => classStudents.map((student) => {
    const result = classResults.find((r) => String(r.id) === String(student.id))
    const enteredCount = (result?.marks || []).filter((m) =>
      m.hasEntered || m.isAbsent || m.written > 0 || m.oral > 0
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

  let totalCharges = 0
  let totalArrears = 0
  let totalBilled = 0
  let totalReceived = 0
  let totalRemaining = 0

  const familyGroups = new Map()
  for (const student of students) {
    const acc = resolveStudentMonthAccount({
      student,
      bills,
      payments: state.payments || [],
      settings,
      month,
      advanceCredits: state.advanceCredits || [],
    })
    totalCharges += acc.charges
    totalArrears += acc.arrears
    totalBilled += acc.totalPayable
    totalReceived += acc.alreadyReceived
    totalRemaining += acc.remaining

    const famKey = student.familyId || student.fatherName || student.id
    if (!familyGroups.has(famKey)) familyGroups.set(famKey, [])
    familyGroups.get(famKey).push({
      student,
      charges: acc.charges,
      arrears: acc.arrears,
      total: acc.totalPayable,
      received: acc.alreadyReceived,
      remaining: acc.remaining,
      status: acc.status,
    })
  }

  return (
    <article className="fee-register-print w-full">
      <div className="print-school-header">
        <img src={settings.logo || '/ams_logo.png'} alt="" />
        <div>
          <h1>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</h1>
          <p>Fee Register · Month: {month} · {preview.summary || `${students.length} students`} · Print Date: {printDate}</p>
        </div>
      </div>
      <table className="frp-table w-full">
        <thead>
          <tr>
            <th>Name</th>
            <th style={{ textAlign: 'right' }}>Charges</th>
            <th style={{ textAlign: 'right' }}>Arrears</th>
            <th style={{ textAlign: 'right' }}>Total</th>
            <th style={{ textAlign: 'right' }}>Received</th>
            <th style={{ textAlign: 'right' }}>Remaining</th>
            <th style={{ textAlign: 'center' }}>Status</th>
          </tr>
        </thead>
        <tbody>
          {[...familyGroups.entries()]
            .sort((a, b) => {
              const labelA = String(a[1][0]?.student?.fatherName || a[1][0]?.student?.name || a[0] || '').trim()
              const labelB = String(b[1][0]?.student?.fatherName || b[1][0]?.student?.name || b[0] || '').trim()
              return naturalCompare(labelA, labelB) || naturalCompare(String(a[0] || ''), String(b[0] || ''))
            })
            .map(([famKey, items]) => {
            const sortedItems = [...items].sort((a, b) =>
              naturalCompare(String(a.student?.name || '').trim(), String(b.student?.name || '').trim()) ||
              naturalCompare(String(a.student?.regNo || ''), String(b.student?.regNo || ''))
            )
            const first = sortedItems[0].student
            const famCharges = sortedItems.reduce((s, r) => s + r.charges, 0)
            const famArrears = sortedItems.reduce((s, r) => s + r.arrears, 0)
            const famTotal = sortedItems.reduce((s, r) => s + r.total, 0)
            const famReceived = sortedItems.reduce((s, r) => s + r.received, 0)
            const famRemaining = sortedItems.reduce((s, r) => s + r.remaining, 0)
            const famStatus = famRemaining === 0 && famTotal > 0 ? 'Paid' : famReceived > 0 ? 'Partial' : sortedItems.every((r) => r.status === 'No Fee') ? 'No Fee' : 'Unpaid'
            const displayFamId = first.familyId || famKey

            return (
              <Fragment key={famKey}>
                <tr className="frp-family-row">
                  <td className="frp-father-cell">
                    <strong>* {first.fatherName || 'Family'} [{displayFamId}]</strong>
                  </td>
                  <td className="frp-num-cell">{formatMoney(famCharges)}</td>
                  <td className="frp-num-cell">{formatMoney(famArrears)}</td>
                  <td className="frp-num-cell"><strong>{formatMoney(famTotal)}</strong></td>
                  <td className="frp-num-cell">{formatMoney(famReceived)}</td>
                  <td className="frp-num-cell"><strong>{formatMoney(famRemaining)}</strong></td>
                  <td className="frp-status-cell">{famStatus}</td>
                </tr>
                {sortedItems.map(({ student, charges, arrears, total, received, remaining, status }) => (
                  <tr key={student.id} className="frp-child-row">
                    <td className="frp-child-cell">
                      <span className="frp-child-arrow" aria-hidden="true">↳</span>
                      <span>{student.name} [{student.className}] [{student.regNo}]</span>
                    </td>
                    <td className="frp-num-cell">{formatMoney(charges)}</td>
                    <td className="frp-num-cell">{formatMoney(arrears)}</td>
                    <td className="frp-num-cell">{formatMoney(total)}</td>
                    <td className="frp-num-cell">{formatMoney(received)}</td>
                    <td className="frp-num-cell">{formatMoney(remaining)}</td>
                    <td className="frp-status-cell">{status}</td>
                  </tr>
                ))}
              </Fragment>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <th>Grand Totals ({students.length} students)</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(totalCharges)}</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(totalArrears)}</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(totalBilled)}</th>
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

function FeeDefaultersPrint({ preview, state, printMonth, effectiveSettings }) {
  const sortedStudents = [...(preview.students || [])].sort((a, b) => {
    const nameCmp = naturalCompare(String(a?.name || '').trim(), String(b?.name || '').trim())
    if (nameCmp !== 0) return nameCmp
    const fatherCmp = naturalCompare(String(a?.fatherName || '').trim(), String(b?.fatherName || '').trim())
    if (fatherCmp !== 0) return fatherCmp
    return naturalCompare(String(a?.regNo || ''), String(b?.regNo || ''))
  })

  const printDate = new Date().toLocaleDateString('en-GB')
  let grandTotalFee = 0
  let grandAlreadyReceived = 0
  let grandRemaining = 0

  const rows = sortedStudents.map((student) => {
    const rawBill = (state.bills || []).find((item) =>
      (String(item.studentId) === String(student.id) || String(item.studentId) === String(student.regNo)) && item.month === printMonth
    )
    const acc = resolveStudentMonthAccount({
      student,
      bill: rawBill,
      bills: state.bills || [],
      payments: state.payments || [],
      settings: effectiveSettings,
      month: printMonth,
      advanceCredits: state.advanceCredits || [],
    })
    grandTotalFee += acc.totalPayable
    grandAlreadyReceived += acc.alreadyReceived
    grandRemaining += acc.remaining
    return { student, acc }
  })

  return (
    <article className="defaulters-print-report w-full">
      <div className="print-school-header">
        <img src={effectiveSettings.logo || '/ams_logo.png'} alt="" />
        <div>
          <h1>{effectiveSettings.schoolHeaderText || effectiveSettings.schoolName || 'AMS MODEL SCHOOL'}</h1>
          <p>
            Fee Defaulters Offline Collection Sheet · Month: {printMonth} · Alphabetical A–Z ({rows.length} students) · Print Date: {printDate}
          </p>
          <p className="defaulters-offline-note">
            Hardcopy Offline Register: Write payments received during internet/electricity outage in the blank columns, then enter them into AMS Fee Register once back online.
          </p>
        </div>
      </div>

      <table className="defaulters-print-table w-full">
        <thead>
          <tr>
            <th style={{ width: '32px', textAlign: 'center' }}>Sr.</th>
            <th>Student Name</th>
            <th>Father Name</th>
            <th>Class / Reg. #</th>
            <th style={{ textAlign: 'right' }}>Total Fee</th>
            <th style={{ textAlign: 'right' }}>Already Received</th>
            <th style={{ textAlign: 'right' }}>Current Remaining</th>
            <th className="defaulters-manual-col">Amount Received (Offline)</th>
            <th className="defaulters-manual-col">Date Received</th>
            <th className="defaulters-manual-col">Remaining Fee</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ student, acc }, idx) => (
            <tr key={student.id}>
              <td style={{ textAlign: 'center', fontWeight: 700 }}>{idx + 1}</td>
              <td><strong>{student.name}</strong></td>
              <td>{student.fatherName || '—'}</td>
              <td>{student.className} · {student.regNo}</td>
              <td style={{ textAlign: 'right' }}>{formatMoney(acc.totalPayable)}</td>
              <td style={{ textAlign: 'right' }}>{formatMoney(acc.alreadyReceived)}</td>
              <td style={{ textAlign: 'right', fontWeight: 800 }}>{formatMoney(acc.remaining)}</td>
              <td className="defaulters-write-cell"><span className="defaulters-write-prefix">Rs.</span></td>
              <td className="defaulters-write-cell"><span className="defaulters-write-date">/&nbsp;&nbsp;&nbsp;&nbsp;/20</span></td>
              <td className="defaulters-write-cell"><span className="defaulters-write-prefix">Rs.</span></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan="4" style={{ textAlign: 'right' }}>Grand Totals ({rows.length} Defaulters):</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(grandTotalFee)}</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(grandAlreadyReceived)}</th>
            <th style={{ textAlign: 'right' }}>{formatMoney(grandRemaining)}</th>
            <th className="defaulters-manual-foot">Total Offline: Rs.</th>
            <th className="defaulters-manual-foot">Batch Date:</th>
            <th className="defaulters-manual-foot">Entered App: Yes / No</th>
          </tr>
        </tfoot>
      </table>

      <div className="signature-row" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '18px', paddingTop: '10px', borderTop: '1px solid #94a3b8', fontSize: '11px' }}>
        <span>Collector / Clerk: _______________________</span>
        <span>Data Entered By: _______________________</span>
        <span>Principal: _______________________</span>
      </div>
    </article>
  )
}

function chunkPrintItems(items, perPage) {
  const size = Math.max(1, Number(perPage) || 1)
  const chunks = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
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

  const hasModernPrint = Number(state?.settings?.printLayoutVersion || 0) >= 2
  const slipsPerPage = preview.type === 'vouchers'
    ? 3
    : (hasModernPrint ? (Number(state?.settings?.slipsPerPage) || 3) : 3)
  const isFinalTerm = /final|annual/i.test(String(preview.term || preview.title || ''))
  const rawCardsSetting = hasModernPrint ? state?.settings?.resultCardsPerPage : 'auto'
  const resultCardsPerPage = rawCardsSetting === undefined || rawCardsSetting === null || rawCardsSetting === '' || rawCardsSetting === 'auto'
    ? (isFinalTerm ? 1 : 2)
    : Number(rawCardsSetting) || (isFinalTerm ? 1 : 2)
  const isLandscapePrint =
    (preview.type === 'vouchers' && slipsPerPage === 3)
    || (preview.type === 'results' && resultCardsPerPage === 2)
    || preview.type === 'defaulters'
  const slipPages = preview.type === 'vouchers' ? chunkPrintItems(slips, slipsPerPage) : []
  const cardPages = preview.type === 'results' ? chunkPrintItems(students, resultCardsPerPage) : []
  const pageCount = preview.type === 'vouchers'
    ? slipPages.length
    : preview.type === 'results'
    ? cardPages.length
    : 1
  const layoutSummary = preview.type === 'vouchers'
    ? `${preview.summary ? `${preview.summary} · ` : ''}${slipsPerPage === 3 ? 'Landscape A4 (3 slips/page)' : `Portrait A4 (${slipsPerPage} slips/page)`}`
    : preview.type === 'results'
    ? `${preview.summary ? `${preview.summary} · ` : ''}${resultCardsPerPage === 2 ? 'Landscape A4 (2 cards/page)' : 'Portrait A4 (1 card/page)'}`
    : preview.type === 'defaulters'
    ? `${preview.summary ? `${preview.summary} · ` : ''}Landscape A4 · Alphabetical Offline Register`
    : preview.summary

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

  const renderPrintableSheets = (isPrintPortal = false) => (
    <div
      className={`print-preview-content ${preview.type === 'vouchers' ? 'voucher-sheet' : ''} ${preview.type === 'results' ? 'result-card-sheet' : ''}`}
      data-slips={preview.type === 'vouchers' ? slipsPerPage : undefined}
      data-cards={preview.type === 'results' ? resultCardsPerPage : undefined}
    >
      {preview.type === 'vouchers' ? (
        slips.length > 0 ? (
          slipPages.map((pageSlips, pageIndex) => (
            <div
              key={`voucher-page-${pageIndex}`}
              className={`print-page-sheet ${isLandscapePrint ? 'print-page-sheet--landscape' : 'print-page-sheet--portrait'} print-page-sheet--vouchers`}
              data-page-number={pageIndex + 1}
            >
              <div className="print-page-grid print-page-grid--vouchers" data-cols={slipsPerPage === 3 ? 3 : 2}>
                {pageSlips.map(({ student, bill }) => {
                  const arrearsDetail = Number(bill.arrears || 0) > 0
                    ? getStudentArrearsBreakdown(student, printMonth, {
                        bills: state.bills || [],
                        payments: state.payments || [],
                        settings: effectiveSettings,
                        advanceCredits: state.advanceCredits || [],
                      }).summaryText
                    : ''
                  return (
                    <FeeSlip
                      key={student.id}
                      student={student}
                      bill={bill}
                      settings={state.settings}
                      month={printMonth}
                      isReceipt={isReceiptMode}
                      arrearsDetail={arrearsDetail}
                    />
                  )
                })}
              </div>
            </div>
          ))
        ) : !isPrintPortal ? (
          <div className="p-8 text-center text-sm text-slate-600">
            No eligible vouchers to print for {printMonth}. Everybody selected has already paid or has No Fee status.
          </div>
        ) : null
      ) : preview.type === 'results' ? (
        cardPages.map((pageStudents, pageIndex) => (
          <div
            key={`result-page-${pageIndex}`}
            className={`print-page-sheet ${isLandscapePrint ? 'print-page-sheet--landscape' : 'print-page-sheet--portrait'} print-page-sheet--results`}
            data-page-number={pageIndex + 1}
          >
            <div className="print-page-grid print-page-grid--results" data-cols={resultCardsPerPage}>
              {pageStudents.map((student) => (
                <ResultCard
                  key={student.id}
                  student={student}
                  result={preview.results?.find((item) => item.id === student.id)}
                  term={preview.term || preview.title}
                  session={preview.session}
                  settings={state.settings}
                />
              ))}
            </div>
          </div>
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
      ) : preview.type === 'defaulters' ? (
        <FeeDefaultersPrint
          preview={preview}
          state={state}
          printMonth={printMonth}
          effectiveSettings={effectiveSettings}
        />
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
  )

  const content = (
    <div className="modal-overlay print-modal" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="print-preview-modal">
        <div className="print-modal-heading">
          <div>
            <span className="eyebrow">PRINT STATION</span>
            <h2>{isReceiptMode ? `Fee Receipt · ${printMonth}` : preview.title}</h2>
            <p>{layoutSummary}</p>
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
        {renderPrintableSheets(false)}
        <div className="print-footer">
          <span>Page preview · {recordCount} record{recordCount === 1 ? '' : 's'} · {pageCount} page{pageCount === 1 ? '' : 's'}</span>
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
        <>
          <style media="print">
            {isLandscapePrint
              ? '@page { size: A4 landscape; margin: 5mm; }'
              : '@page { size: A4 portrait; margin: 6mm; }'}
          </style>
          {renderPrintableSheets(true)}
        </>,
        printRoot
      )}
    </>
  )
}

const LEGACY_URDU_SLIP_NOTE = 'براہِ کرم مقررہ تاریخ تک فیس جمع کروائیں۔'

function formatSlipDate(dateInput) {
  if (dateInput instanceof Date && !Number.isNaN(dateInput.getTime())) {
    const day = String(dateInput.getDate()).padStart(2, '0')
    const shortMonth = new Intl.DateTimeFormat('en', { month: 'short' }).format(dateInput)
    return `${day} ${shortMonth}, ${dateInput.getFullYear()}`
  }
  const text = String(dateInput || '').trim()
  const match = text.match(/^(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})$/)
  if (match) {
    return `${match[1].padStart(2, '0')} ${match[2]}, ${match[3]}`
  }
  return text
}

export function FeeSlip({ student, bill, settings, month, isReceipt = false, arrearsDetail = '' }) {
  const printDate = formatSlipDate(new Date())
  const dueDate = formatSlipDate(calculateDueDate(settings.dueDateDay || 18, month))
  const paperFund = Number(bill.paperFund || 0)
  const examFee = Number(bill.examFee || 0)
  const otherCharges = Number(bill.other || 0)
  const hasBreakdown = bill.tuition !== undefined || bill.paperFund !== undefined || bill.examFee !== undefined || bill.other !== undefined
  const monthlyFee = hasBreakdown
    ? Math.max(0, Number(bill.tuition || 0) - Number(bill.siblingDiscount || 0))
    : Number(bill.charges || 0)
  const charges = bill.charges !== undefined
    ? Number(bill.charges)
    : monthlyFee + paperFund + examFee + otherCharges
  const arrears = Number(bill.arrears || 0)
  const advanceCredit = Number(bill.advanceCreditApplied || 0)
  const totalPayable = Number(bill.totalPayable ?? Math.max(0, charges + arrears - advanceCredit))
  const received = Number(bill.received ?? bill.alreadyReceived ?? 0)
  const remaining = Number(bill.remaining ?? Math.max(0, totalPayable - received))
  const showPaidValues = received > 0 || isReceipt
  const rawUrduNote = String(settings.urduSlipNote || '').trim()
  const urduNoteText = !rawUrduNote || rawUrduNote === LEGACY_URDU_SLIP_NOTE
    ? DEFAULT_SETTINGS.urduSlipNote
    : rawUrduNote

  return (
    <article className="fee-slip">
      <div className="slip-top-zone">
        <div className="slip-header">
          <img src={settings.logo || '/ams_logo.png'} alt="" />
          <div>
            <strong>{settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL'}</strong>
            <b>{isReceipt ? 'Fee Receipt' : 'Fee Slip'}</b>
          </div>
        </div>
        <div className="slip-meta">
          <span>Receipt No. {bill.receiptNo || 'Pending'}</span>
          <span>
            <span>Due Date: {dueDate}</span>
            <span>Print Date: {printDate}</span>
          </span>
        </div>
        <h2>{student.name}</h2>
        <div className="slip-details">
          <span>Father Name:<strong>{student.fatherName}</strong></span>
          <span>Class:<strong>{student.className}</strong></span>
        </div>
        <table>
          <tbody>
            <tr>
              <td>
                <span>1. Arrears</span>
                {arrears > 0 && (arrearsDetail || bill.arrearsDetail) && (
                  <div style={{ fontSize: '8.5px', color: '#991b1b', fontWeight: 600, marginTop: '1px' }}>
                    {arrearsDetail || bill.arrearsDetail}
                  </div>
                )}
              </td>
              <td>{formatMoney(arrears)}</td>
            </tr>
            <tr><td>2. Monthly Fee</td><td>{formatMoney(monthlyFee)}</td></tr>
            <tr><td>3. Exam Fee</td><td>{formatMoney(examFee)}</td></tr>
            <tr><td>4. Paper Fund</td><td>{formatMoney(paperFund)}</td></tr>
            {otherCharges > 0 && (
              <tr><td>5. Other Charges</td><td>{formatMoney(otherCharges)}</td></tr>
            )}
            {advanceCredit > 0 && (
              <tr><td>Advance Credit</td><td>-{formatMoney(advanceCredit)}</td></tr>
            )}
            <tr className="slip-total"><td>Total Amount</td><td>{formatMoney(totalPayable)}</td></tr>
            <tr className="slip-received">
              <td>Received Amount</td>
              <td>{showPaidValues ? formatMoney(received) : 'Rs.'}</td>
            </tr>
            <tr className={`slip-total ${showPaidValues && remaining === 0 ? 'slip-paid-full' : 'slip-remaining'}`}>
              <td>{isReceipt && remaining === 0 ? 'Remaining Amount (Paid in full)' : 'Remaining Amount'}</td>
              <td>{showPaidValues ? formatMoney(remaining) : 'Rs.'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="slip-bottom-zone">
        <div className="slip-signatures">
          <div className="slip-sign-row">
            <span>Signature:</span>
            <span className="slip-sign-line" aria-hidden="true" />
          </div>
          <div className="slip-sign-row">
            <span>Received on:</span>
            <span className="slip-sign-line" aria-hidden="true" />
          </div>
        </div>
        {settings.showUrduSlipNote !== false && (
          <div className="urdu-note-block">
            <strong className="urdu-note-heading">نوٹ</strong>
            <p className="urdu-note">{urduNoteText}</p>
          </div>
        )}
      </div>
    </article>
  )
}

function getOrdinalPosition(pos) {
  const num = Number(pos)
  if (!Number.isFinite(num) || num <= 0) return '—'
  const mod100 = num % 100
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`
  switch (num % 10) {
    case 1: return `${num}st`
    case 2: return `${num}nd`
    case 3: return `${num}rd`
    default: return `${num}th`
  }
}

function getResultRemarks(result) {
  if (!result) return '—'
  if (result.isAllAbsent) return 'ABSENT'
  if (!result.isPassed) return 'NEEDS IMPROVEMENT'
  const pct = Number(result.percentage || 0)
  if (pct >= 90) return 'OUTSTANDING'
  if (pct >= 80) return 'EXCELLENT'
  if (pct >= 70) return 'VERY GOOD'
  if (pct >= 60) return 'GOOD'
  if (pct >= 50) return 'SATISFACTORY'
  return 'PASS'
}

function formatResultPct(value) {
  const num = Number(value || 0)
  if (!Number.isFinite(num)) return '0 %'
  const rounded = Math.round(num * 100) / 100
  return `${Number.isInteger(rounded) ? rounded : Number(rounded.toFixed(1))} %`
}

function ResultCard({ student, result, term, session, settings = DEFAULT_SETTINGS }) {
  const showOral = (result?.marks || []).some((m) => Number(m.maxOral || 0) > 0)
  const rawHeader = String(settings.schoolHeaderText || settings.schoolName || 'AMS MODEL SCHOOL').trim()
  const isAmsBrand = /^ams\b/i.test(rawHeader)
  const termText = String(term || 'Final').trim()
  const upperTerm = termText.toUpperCase()
  const termLabel = upperTerm.includes('TERM') ? upperTerm : `${upperTerm} TERM`
  const sessionText = session || settings.sessionLabel || ''
  const isFinalTerm = /final|annual/i.test(termText)
  const relationPrefix = student.sex?.toLowerCase().startsWith('f') ? 'D/O' : 'S/O'
  const classOrder = settings.classOrder || DEFAULT_CLASS_ORDER
  const classIndex = classOrder.findIndex((c) => String(c).toLowerCase() === String(student.className || '').toLowerCase())
  const nextClass = classIndex >= 0
    ? (classOrder[classIndex + 1] || 'PASSED OUT')
    : '—'
  const promotedTo = isFinalTerm && result?.isPassed
    ? (student.promotedClass || nextClass)
    : '—'
  const tagline = settings.schoolTagline || "TODAY'S READERS, TOMORROW'S LEADERS"
  const principalName = settings.principalName || 'Mrs. Mazhar Qayyum Sial'
  const adminName = settings.adminName || 'M. Rizwan Khalid Sial'
  const schoolPhone = settings.schoolPhone || '0342 1644127 - 0311 6699127'
  const schoolEmail = settings.schoolEmail || 'mazharqayyumsial@gmail.com'
  const schoolAddress = settings.schoolAddress || 'ADDA LONA MOR, CHINIOT'
  const gradeBands = [...(settings.grades || DEFAULT_SETTINGS.grades)]
    .filter((g) => g && g.grade)
    .sort((a, b) => Number(b.minimum || 0) - Number(a.minimum || 0))
  const secondLowestMin = gradeBands.length >= 2 ? Number(gradeBands[gradeBands.length - 2]?.minimum || 40) : 40

  return (
    <article className="result-card-print">
      <div className="rc-inner-frame">
        <div className="rc-top-zone">
          <div className="rc-banner-top">{tagline}</div>

          <div className="rc-header-grid">
            <div className="rc-brand-box">
              <div className="rc-brand-top">
                {isAmsBrand && (
                  <div className="rc-monogram" aria-hidden="true">
                    <span className="rc-m-a">A</span>
                    <span className="rc-m-m">M</span>
                    <span className="rc-m-s">S</span>
                  </div>
                )}
                <img className="rc-brand-logo" src={settings.logo || '/ams_logo.png'} alt="" />
              </div>
              <div className="rc-brand-sub">
                {isAmsBrand ? (
                  <>MODEL SCHOOL<sup>®</sup></>
                ) : (
                  rawHeader
                )}
              </div>
            </div>

            <div className="rc-student-box">
              <div className="rc-student-meta">
                <div className="rc-student-name">{student.name}</div>
                <div className="rc-student-rel">{relationPrefix}</div>
                <div className="rc-student-father">{student.fatherName}</div>
              </div>
              <div className="rc-class-bar">CLASS : {student.className}</div>
            </div>
          </div>
        </div>

        <div className="rc-main-body">
          <div className="rc-term-block">
            <div className="rc-term-pill">{[termLabel, sessionText].filter(Boolean).join(' ')}</div>
            <h1 className="rc-report-title">STUDENT RESULT REPORT</h1>
          </div>

          <div className="rc-summary-card">
            <div className="rc-summary-row">
              <div className="rc-summary-emblem">
                <svg viewBox="0 0 36 74" className="rc-crest-stars" aria-hidden="true">
                  <path d="M18 6 L18 66" fill="none" stroke="#b91c1c" strokeWidth="2" />
                  <polygon points="18,6 21,13 28,13 22,17 24,24 18,20 12,24 14,17 8,13 15,13" fill="#ffffff" stroke="#d97706" strokeWidth="1.2" />
                  <polygon points="18,27 22,36 32,36 24,42 27,51 18,45 9,51 12,42 4,36 14,36" fill="#0f766e" stroke="#0f2964" strokeWidth="1" />
                  <polygon points="18,53 21,60 28,60 22,64 24,71 18,67 12,71 14,64 8,60 15,60" fill="#ffffff" stroke="#0f2964" strokeWidth="1.2" />
                </svg>
                <div className="rc-summary-heading">
                  <span>RESULT</span>
                  <span>SUMMARY</span>
                  <div className="rc-heading-stars" aria-hidden="true">
                    <span className="rc-hs-teal">★</span>
                    <span className="rc-hs-gold">★</span>
                    <span className="rc-hs-red">★</span>
                  </div>
                </div>
              </div>

              <table className="rc-summary-table">
                <tbody>
                  <tr>
                    <td><span className="rc-chev">➢</span>MARKS:</td>
                    <td><span className="rc-star">★</span>{result?.total || 0} / {result?.maximum || 0}</td>
                  </tr>
                  <tr>
                    <td><span className="rc-chev">➢</span>PERCENTAGE:</td>
                    <td><span className="rc-star">★</span>{formatResultPct(result?.percentage)}</td>
                  </tr>
                  <tr>
                    <td><span className="rc-chev">➢</span>POSITION</td>
                    <td><span className="rc-star">★</span>{getOrdinalPosition(result?.position)}</td>
                  </tr>
                  <tr>
                    <td><span className="rc-chev">➢</span>REMARKS:</td>
                    <td><span className="rc-star">★</span>{getResultRemarks(result)}</td>
                  </tr>
                  <tr>
                    <td><span className="rc-chev">➢</span>PROMOTED TO:</td>
                    <td><span className="rc-star">★</span>{promotedTo}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="rc-marks-section">
            <h2 className="rc-marks-heading">Detailed Marks</h2>
            <table className="rc-marks-table">
              <thead>
                <tr>
                  <th rowSpan={showOral ? 2 : 1}>SUBJECT</th>
                  <th colSpan={showOral ? 3 : 2}>MARKS</th>
                  <th rowSpan={showOral ? 2 : 1}>PERCENTAGE</th>
                </tr>
                {showOral && (
                  <tr className="rc-subth">
                    <th>Written</th>
                    <th>Oral</th>
                    <th>Total</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {(result?.marks || []).map((mark, idx) => {
                  const absent = Boolean(mark.absent || mark.isAbsent || mark.wholeTermAbsent)
                  const notEntered = Boolean(mark.notEntered)
                  const maxWritten = Number(mark.maxWritten || 0)
                  const maxOral = Number(mark.maxOral || 0)
                  const maxTotal = maxWritten + maxOral
                  const obtained = Number(mark.written || 0) + Number(mark.oral || 0)
                  const pct = maxTotal > 0 ? (obtained / maxTotal) * 100 : 0

                  if (notEntered) {
                    return (
                      <tr key={mark.subject}>
                        <td>{idx + 1}- {String(mark.subject || 'Subject').toUpperCase()}</td>
                        {showOral ? (
                          <>
                            <td>—</td>
                            <td>—</td>
                            <td>—</td>
                          </>
                        ) : (
                          <>
                            <td>—</td>
                            <td>{maxTotal || '—'}</td>
                          </>
                        )}
                        <td>—</td>
                      </tr>
                    )
                  }
                  return (
                    <tr key={mark.subject}>
                      <td>{idx + 1}- {String(mark.subject || 'Subject').toUpperCase()}</td>
                      {showOral ? (
                        <>
                          <td>{absent ? 'ABS' : `${mark.written || 0}/${maxWritten}`}</td>
                          <td>{maxOral === 0 ? '—' : absent ? 'ABS' : `${mark.oral || 0}/${maxOral}`}</td>
                          <td>{absent ? 'ABS' : `${obtained}/${maxTotal}`}</td>
                        </>
                      ) : (
                        <>
                          <td>{absent ? 'ABS' : obtained}</td>
                          <td>{maxTotal}</td>
                        </>
                      )}
                      <td>{absent ? 'ABS' : formatResultPct(pct)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th>TOTAL</th>
                  {showOral ? (
                    <>
                      <th colSpan="2">{result?.total || 0}</th>
                      <th>{result?.maximum || 0}</th>
                    </>
                  ) : (
                    <>
                      <th>{result?.total || 0}</th>
                      <th>{result?.maximum || 0}</th>
                    </>
                  )}
                  <th>{formatResultPct(result?.percentage)}</th>
                </tr>
              </tfoot>
            </table>
          </div>

          {gradeBands.length > 0 && (
            <div className="rc-grade-strip">
              <span className="rc-grade-strip-label">GRADING SCALE</span>
              <span className="rc-grade-strip-items">
                {gradeBands.map((band) => (
                  <span key={band.grade} className="rc-grade-chip">
                    <strong>{band.grade}</strong>{' '}
                    {Number(band.minimum || 0) > 0 ? `${band.minimum}%+` : `<${secondLowestMin}%`}
                  </span>
                ))}
              </span>
            </div>
          )}
        </div>

        <div className="rc-bottom-zone">
          <div className="rc-footer-box">
            <div className="rc-contact-col">
              <div className="rc-contact-line">
                <strong>PRINCIPAL:</strong>
                <span>{principalName}</span>
              </div>
              <div className="rc-contact-line">
                <strong>ADMIN:</strong>
                <span>{adminName}</span>
              </div>
              <div className="rc-contact-line">
                <Phone size={12} style={{ color: '#0f766e', flexShrink: 0 }} />
                <span>{schoolPhone}</span>
              </div>
              <div className="rc-contact-line">
                <Mail size={12} style={{ color: '#1d4ed8', flexShrink: 0 }} />
                <span>{schoolEmail}</span>
              </div>
            </div>
            <div className="rc-sign-col">
              <strong>Teacher Signature</strong>
              <div className="rc-sign-line" />
            </div>
          </div>

          <div className="rc-banner-bottom">{schoolAddress}</div>
        </div>
      </div>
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
