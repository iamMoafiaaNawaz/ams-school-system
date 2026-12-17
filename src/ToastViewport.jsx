import { useEffect } from 'react'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'

const TOAST_META = {
  success: { Icon: CheckCircle2, title: 'Saved' },
  warning: { Icon: AlertTriangle, title: 'Important Notice' },
  info: { Icon: Info, title: 'Update' },
  error: { Icon: XCircle, title: 'Attention Needed' },
}

function Toast({ toast, onClose }) {
  useEffect(() => {
    if (toast.type === 'error') return undefined
    const timeout = window.setTimeout(() => onClose(toast.id), 5500)
    return () => window.clearTimeout(timeout)
  }, [toast, onClose])

  const meta = TOAST_META[toast.type] || TOAST_META.success
  const Icon = meta.Icon
  return (
    <div className={`toast-item toast-${toast.type || 'success'}`} role={toast.type === 'error' ? 'alert' : 'status'}>
      <span className="toast-icon-badge" aria-hidden="true">
        <Icon size={18} strokeWidth={2.25} />
      </span>
      <div className="toast-body">
        <strong className="toast-title">{meta.title}</strong>
        <span className="toast-text">{toast.message}</span>
      </div>
      <button type="button" onClick={() => onClose(toast.id)} aria-label="Dismiss notification">
        <X size={16} />
      </button>
    </div>
  )
}

export default function ToastViewport({ toasts, onClose }) {
  if (!toasts || toasts.length === 0) return null
  return (
    <div className="toast-viewport" aria-live="polite" aria-relevant="additions">
      {toasts.map((toast) => <Toast key={toast.id} toast={toast} onClose={onClose} />)}
    </div>
  )
}
