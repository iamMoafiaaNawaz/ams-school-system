import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import UnsavedDialog from '../components/ui/UnsavedDialog.jsx'

const DirtyContext = createContext(null)

export function DirtyProvider({ children }) {
  const registrationsRef = useRef(new Map())
  const [revision, setRevision] = useState(0)
  const bump = useCallback(() => setRevision((r) => r + 1), [])

  const [dialogState, setDialogState] = useState({
    isOpen: false,
    title: 'You have unsaved changes',
    summary: 'You have unsaved work that will be lost if you leave.',
    saveError: '',
    isSaving: false,
  })
  const pendingActionRef = useRef(null)

  const [showSavedBadge, setShowSavedBadge] = useState(false)
  const savedTimerRef = useRef(null)

  // Register an editable screen or form
  const registerDirty = useCallback((id, config) => {
    const prev = registrationsRef.current.get(id)
    registrationsRef.current.set(id, config)
    if (!prev || prev.label !== config.label || prev.page !== config.page) {
      bump()
    }
  }, [bump])

  const unregisterDirty = useCallback((id) => {
    if (registrationsRef.current.has(id)) {
      registrationsRef.current.delete(id)
      bump()
    }
  }, [bump])

  // Get all currently dirty registrations
  const getDirtyRegistrations = useCallback((pageFilter) => {
    const dirty = []
    for (const [id, reg] of registrationsRef.current.entries()) {
      if (pageFilter && reg.page && reg.page !== pageFilter) continue
      try {
        if (typeof reg.isDirty === 'function' && reg.isDirty()) {
          dirty.push({ id, ...reg })
        }
      } catch {
        // ignore errors reading draft
      }
    }
    return dirty
  }, [])

  const isDirty = useCallback((pageFilter) => {
    return getDirtyRegistrations(pageFilter).length > 0
  }, [getDirtyRegistrations])

  const isPageDirty = useCallback((pageName) => {
    return getDirtyRegistrations(pageName).length > 0
  }, [getDirtyRegistrations])

  // Get total count of unsaved changes for badge/sticky bar
  const getDirtyCount = useCallback(() => {
    const dirty = getDirtyRegistrations()
    let count = 0
    for (const item of dirty) {
      if (typeof item.count === 'function') {
        count += Number(item.count() || 0)
      } else {
        count += 1
      }
    }
    return Math.max(count, dirty.length)
  }, [getDirtyRegistrations])

  const triggerSavedFeedback = useCallback(() => {
    setShowSavedBadge(true)
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => {
      setShowSavedBadge(false)
    }, 3000)
  }, [])

  const saveAll = useCallback(async (options = {}) => {
    const dirty = getDirtyRegistrations()
    if (!dirty.length) return true
    try {
      for (const item of dirty) {
        if (typeof item.save === 'function') {
          const res = await item.save(options)
          if (res === false) return false
        }
      }
      triggerSavedFeedback()
      bump()
      return true
    } catch (err) {
      throw err
    }
  }, [getDirtyRegistrations, triggerSavedFeedback, bump])

  const discardAll = useCallback(() => {
    const dirty = getDirtyRegistrations()
    for (const item of dirty) {
      if (typeof item.discard === 'function') {
        try {
          item.discard()
        } catch {
          // ignore
        }
      }
    }
    bump()
  }, [getDirtyRegistrations, bump])

  // Core navigation / exit guard
  const confirmNavigation = useCallback((actionFn, targetLabel = '') => {
    const dirty = getDirtyRegistrations()
    if (!dirty.length) {
      if (typeof actionFn === 'function') actionFn()
      return true
    }

    // Build human readable summary
    const labels = dirty.map((d) => d.label).filter(Boolean)
    const summary = labels.length
      ? `${labels.join(', ')} not saved yet.`
      : 'You have unsaved work on this page that will be lost.'

    pendingActionRef.current = actionFn
    setDialogState({
      isOpen: true,
      title: 'You have unsaved changes',
      summary,
      saveError: '',
      isSaving: false,
    })
    return false
  }, [getDirtyRegistrations])

  const handleDialogStay = useCallback(() => {
    const dirty = getDirtyRegistrations()
    setDialogState((prev) => ({ ...prev, isOpen: false, saveError: '', isSaving: false }))
    pendingActionRef.current = null
    // Focus first dirty field if available
    if (dirty[0]?.focus) {
      try {
        dirty[0].focus()
      } catch {
        // ignore
      }
    }
  }, [getDirtyRegistrations])

  const handleDialogDiscard = useCallback(() => {
    discardAll()
    const action = pendingActionRef.current
    pendingActionRef.current = null
    setDialogState((prev) => ({ ...prev, isOpen: false, saveError: '', isSaving: false }))
    if (typeof action === 'function') {
      action()
    }
  }, [discardAll])

  const handleDialogSaveAndContinue = useCallback(async () => {
    setDialogState((prev) => ({ ...prev, isSaving: true, saveError: '' }))
    try {
      const success = await saveAll({ throwOnError: true, silentError: true })
      if (success === false) {
        setDialogState((prev) => ({
          ...prev,
          isSaving: false,
          saveError: 'One or more items could not be saved. Please review.',
        }))
        return
      }
      const action = pendingActionRef.current
      pendingActionRef.current = null
      setDialogState((prev) => ({ ...prev, isOpen: false, isSaving: false, saveError: '' }))
      if (typeof action === 'function') {
        action()
      }
    } catch (err) {
      setDialogState((prev) => ({
        ...prev,
        isSaving: false,
        saveError: err.message || 'Could not save changes.',
      }))
    }
  }, [saveAll])

  // Native beforeunload protection
  useEffect(() => {
    const onBeforeUnload = (event) => {
      if (getDirtyRegistrations().length > 0) {
        event.preventDefault()
        event.returnValue = ''
        return ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [getDirtyRegistrations])

  // Browser tab title bullet indicator
  useEffect(() => {
    const dirty = getDirtyRegistrations().length > 0
    const title = document.title || 'AMS Model School'
    if (dirty) {
      if (!title.startsWith('• ')) {
        document.title = `• ${title}`
      }
    } else {
      if (title.startsWith('• ')) {
        document.title = title.slice(2)
      }
    }
  }, [getDirtyRegistrations])

  // Browser back/forward guard via history pushState / popstate
  useEffect(() => {
    const onPopState = (event) => {
      if (getDirtyRegistrations().length > 0) {
        // Push state back so URL does not change silently
        window.history.pushState(null, '', window.location.href)
        confirmNavigation(() => {
          // If discarded, allow going back
          window.history.back()
        })
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [getDirtyRegistrations, confirmNavigation])

  const value = useMemo(() => ({
    revision,
    registerDirty,
    unregisterDirty,
    isDirty,
    isPageDirty,
    getDirtyCount,
    getDirtyRegistrations,
    confirmNavigation,
    saveAll,
    discardAll,
    showSavedBadge,
    triggerSavedFeedback,
  }), [
    revision,
    registerDirty,
    unregisterDirty,
    isDirty,
    isPageDirty,
    getDirtyCount,
    getDirtyRegistrations,
    confirmNavigation,
    saveAll,
    discardAll,
    showSavedBadge,
    triggerSavedFeedback,
  ])

  return (
    <DirtyContext.Provider value={value}>
      {children}
      <UnsavedDialog
        isOpen={dialogState.isOpen}
        title={dialogState.title}
        summary={dialogState.summary}
        saveError={dialogState.saveError}
        isSaving={dialogState.isSaving}
        onStay={handleDialogStay}
        onDiscard={handleDialogDiscard}
        onSaveAndContinue={handleDialogSaveAndContinue}
      />
    </DirtyContext.Provider>
  )
}

export function useUnsavedChanges() {
  const context = useContext(DirtyContext)
  if (!context) {
    return {
      registerDirty: () => {},
      unregisterDirty: () => {},
      isDirty: () => false,
      isPageDirty: () => false,
      getDirtyCount: () => 0,
      getDirtyRegistrations: () => [],
      confirmNavigation: (fn) => { if (typeof fn === 'function') fn(); return true },
      saveAll: async () => true,
      discardAll: () => {},
      showSavedBadge: false,
      triggerSavedFeedback: () => {},
    }
  }
  return context
}
