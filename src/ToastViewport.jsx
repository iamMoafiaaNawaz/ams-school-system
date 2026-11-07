import { useEffect } from 'react'
import { CheckCircle2, X, XCircle } from 'lucide-react'

function Toast({ toast, onClose }) {
  useEffect(() => {
    if (toast.type === 'error') return undefined
    const timeout = window.setTimeout(() => onClose(toast.id), 3000)
    return () => window.clearTimeout(timeout)
  }, [toast, onClose])

  const Icon = toast.type === 'error' ? XCircle : CheckCircle2
  return (
    <div className={`toast-item toast-${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'}>
      <Icon size={18} aria-hidden="true" />
      <span>{toast.message}</span>
      <button type="button" onClick={() => onClose(toast.id)} aria-label="Dismiss notification">
        <X size={16} />
      </button>
    </div>
  )
}

export default function ToastViewport({ toasts, onClose }) {
  // Requirement E: Global top-right error toasts removed entirely. Errors appear inline where the user is working.
  const filteredToasts = toasts.filter((toast) => toast.type !== 'error')
  return (
    <div className="toast-viewport" aria-live="polite" aria-relevant="additions">
      {filteredToasts.map((toast) => <Toast key={toast.id} toast={toast} onClose={onClose} />)}
    </div>
  )
}
