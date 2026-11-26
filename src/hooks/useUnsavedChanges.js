/**
 * useUnsavedChanges — central dirty-state registry + guard navigation hook.
 *
 * Usage:
 *   // Wrap the app:
 *   <DirtyProvider>…</DirtyProvider>
 *
 *   // Inside any component that has unsaved state:
 *   const { registerDirty, unregisterDirty, navigate } = useUnsavedChanges()
 *   useEffect(() => {
 *     registerDirty('fee-register', {
 *       label: 'Fee payments: 3 students with unsaved amounts',
 *       isDirty: () => Object.keys(drafts).some(k => Number(drafts[k]?.receiveNow || 0) > 0),
 *       save: savePayments,
 *       discard: () => setDrafts({}),
 *     })
 *     return () => unregisterDirty('fee-register')
 *   }, [])
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { UnsavedDialog } from '../components/ui/UnsavedDialog.jsx'

/** @type {React.Context} */
const DirtyContext = createContext(null)

/**
 * DirtyProvider — wrap the whole app (or at least the authenticated shell) in this.
 */
export function DirtyProvider({ children }) {
  // Map of id -> { label, isDirty, save, discard }
  const registrationsRef = useRef(new Map())

  // Dialog state
  const [dialog, setDialog] = useState(null) // { summary, onSave, onDiscard, onStay }
  const [saveError, setSaveError] = useState('')

  // Computed dirty labels (re-evaluated on demand; we keep a tick counter to
  // force re-renders when the sticky bar needs updating).
  const [tick, setTick] = useState(0)

  const bumpTick = useCallback(() => setTick((t) => t + 1), [])

  // ── Registration API ──────────────────────────────────────────────────────

  const registerDirty = useCallback((id, descriptor) => {
    registrationsRef.current.set(id, descriptor)
    bumpTick()
  }, [bumpTick])

  const unregisterDirty = useCallback((id) => {
    registrationsRef.current.delete(id)
    bumpTick()
  }, [bumpTick])

  // ── Computed helpers ──────────────────────────────────────────────────────

  /** Returns array of { id, label, save, discard } for every currently-dirty entry. */
  const getDirtyEntries = useCallback(() => {
    const result = []
    for (const [id, reg] of registrationsRef.current) {
      if (reg.isDirty()) result.push({ id, ...reg })
    }
    return result
  }, [])

  /** True if any registration is dirty right now. */
  const isDirty = useCallback(() => getDirtyEntries().length > 0, [getDirtyEntries])

  // ── beforeunload ──────────────────────────────────────────────────────────

  useEffect(() => {
    const handler = (event) => {
      if (isDirty()) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  // ── document.title prefix ─────────────────────────────────────────────────

  useEffect(() => {
    const dirty = isDirty()
    if (dirty && !document.title.startsWith('• ')) {
      document.title = `• ${document.title}`
    } else if (!dirty && document.title.startsWith('• ')) {
      document.title = document.title.slice(2)
    }
  })

  // ── Core navigate() ───────────────────────────────────────────────────────

  /**
   * navigate(callback, options)
   *   callback — a zero-arg function that performs the actual navigation
   *              (e.g. () => setPage('Students'))
   *   options  — { force: boolean } — skip dirty check if true
   *
   * Returns a Promise<boolean>: true if navigation proceeded, false if user stayed.
   */
  const navigate = useCallback((callback, options = {}) => {
    if (options.force) {
      callback()
      return Promise.resolve(true)
    }

    const dirtyEntries = getDirtyEntries()
    if (dirtyEntries.length === 0) {
      callback()
      return Promise.resolve(true)
    }

    return new Promise((resolve) => {
      const labels = dirtyEntries.map((e) => e.label).filter(Boolean)
      const summary = labels.length === 1
        ? labels[0]
        : `${labels.length} sections have unsaved changes`

      setSaveError('')
      setDialog({
        summary,
        onStay: () => {
          setDialog(null)
          resolve(false)
        },
        onDiscard: () => {
          dirtyEntries.forEach((e) => { try { e.discard() } catch (_) {} })
          setDialog(null)
          callback()
          resolve(true)
        },
        onSave: async () => {
          setSaveError('')
          try {
            for (const entry of dirtyEntries) {
              // eslint-disable-next-line no-await-in-loop
              await entry.save()
            }
            setDialog(null)
            callback()
            resolve(true)
          } catch (err) {
            setSaveError(err?.message || 'Save failed. Please try again.')
            // stay on page — do NOT resolve(false) yet, let user retry or cancel
          }
        },
      })
    })
  }, [getDirtyEntries])

  // ── Sticky bar save-all / discard-all ─────────────────────────────────────

  const saveAll = useCallback(async () => {
    const entries = getDirtyEntries()
    for (const entry of entries) {
      // eslint-disable-next-line no-await-in-loop
      await entry.save()
    }
    bumpTick()
  }, [getDirtyEntries, bumpTick])

  const discardAll = useCallback(() => {
    getDirtyEntries().forEach((e) => { try { e.discard() } catch (_) {} })
    bumpTick()
  }, [getDirtyEntries, bumpTick])

  // ── Context value ─────────────────────────────────────────────────────────

  const value = {
    registerDirty,
    unregisterDirty,
    isDirty,
    getDirtyEntries,
    navigate,
    saveAll,
    discardAll,
    tick, // expose so consumers can re-render when registrations change
  }

  return (
    <DirtyContext.Provider value={value}>
      {children}
      {/* Global sticky unsaved-changes bar */}
      <UnsavedBar getDirtyEntries={getDirtyEntries} saveAll={saveAll} discardAll={discardAll} tick={tick} />
      {/* Global unsaved-changes dialog */}
      {dialog && (
        <UnsavedDialog
          summary={dialog.summary}
          saveError={saveError}
          onSave={dialog.onSave}
          onDiscard={dialog.onDiscard}
          onStay={dialog.onStay}
        />
      )}
    </DirtyContext.Provider>
  )
}

// ── Sticky bar ─────────────────────────────────────────────────────────────

function UnsavedBar({ getDirtyEntries, saveAll, discardAll, tick: _tick }) {
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)

  const entries = getDirtyEntries()
  if (entries.length === 0) return null

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveAll()
      setSavedFlash(true)
      setTimeout(() => setSavedFlash(false), 3000)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      style={{ zIndex: 8888 }}
      className="fixed bottom-14 md:bottom-0 left-0 right-0 bg-amber-400 text-amber-900 flex items-center gap-3 px-4 py-2 shadow-lg no-print"
    >
      <span className="font-semibold flex-1 text-sm">
        {entries.length === 1
          ? entries[0].label || 'Unsaved changes'
          : `${entries.length} unsaved changes`}
      </span>
      {savedFlash && <span className="text-emerald-700 font-semibold text-sm">Saved ✓</span>}
      <button
        className="bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold px-3 py-1 rounded"
        onClick={handleSave}
        disabled={saving}
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
      <button
        className="border border-amber-700 text-amber-900 text-sm font-semibold px-3 py-1 rounded hover:bg-amber-500"
        onClick={discardAll}
      >
        Discard
      </button>
    </div>
  )
}

// ── Hook ──────────────────────────────────────────────────────────────────

/**
 * useUnsavedChanges() — call inside any component that is a descendant of DirtyProvider.
 */
export function useUnsavedChanges() {
  const ctx = useContext(DirtyContext)
  if (!ctx) throw new Error('useUnsavedChanges must be used inside <DirtyProvider>')
  return ctx
}
