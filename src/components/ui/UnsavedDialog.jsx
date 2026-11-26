import { useEffect, useRef } from 'react'
import { AlertTriangle } from 'lucide-react'

export function UnsavedDialog({
  isOpen,
  title = 'You have unsaved changes',
  summary = 'You have unsaved work that will be lost if you leave.',
  onSaveAndContinue,
  onDiscard,
  onStay,
  saveError = '',
  isSaving = false,
}) {
  const stayButtonRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onStay?.()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    stayButtonRef.current?.focus()
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onStay])

  if (!isOpen) return null

  return (
    <div
      className="unsaved-dialog-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onStay?.()
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-dialog-title"
    >
      <div className="unsaved-dialog bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div className="flex-1">
            <h3 id="unsaved-dialog-title" className="text-lg font-bold text-slate-900">
              {title}
            </h3>
            <p className="unsaved-dialog-summary text-sm text-slate-600 mt-1">
              {summary}
            </p>
          </div>
        </div>

        {saveError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700 flex items-center gap-2" role="alert">
            <span>Failed to save: {saveError}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            ref={stayButtonRef}
            onClick={onStay}
            disabled={isSaving}
            className="btn-stay px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors focus:ring-2 focus:ring-blue-500"
          >
            Stay on this page
          </button>
          <button
            type="button"
            onClick={onDiscard}
            disabled={isSaving}
            className="btn-discard px-4 py-2.5 rounded-xl text-sm font-bold text-rose-600 hover:bg-rose-50 transition-colors"
          >
            Discard changes
          </button>
          <button
            type="button"
            onClick={onSaveAndContinue}
            disabled={isSaving}
            className="btn-save-continue px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 transition-colors shadow-sm focus:ring-2 focus:ring-blue-500"
          >
            {isSaving ? 'Saving...' : 'Save and continue'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default UnsavedDialog
