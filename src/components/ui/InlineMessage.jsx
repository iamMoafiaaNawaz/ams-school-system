import React, { useEffect } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

const TONE_MAP = {
  success: {
    box: 'bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/75 text-emerald-950 border-emerald-200/90 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.22),0_1px_2px_rgba(15,23,42,0.04)]',
    badge: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-[0_4px_12px_rgba(16,185,129,0.38)]',
    titleColor: 'text-emerald-950',
    bodyColor: 'text-emerald-900/90',
    inline: 'bg-gradient-to-r from-emerald-50 to-teal-50/80 text-emerald-900 border-emerald-200 shadow-[0_4px_14px_-4px_rgba(16,185,129,0.2)]',
    inlineIcon: 'text-emerald-600',
    Icon: CheckCircle2,
    defaultTitle: 'Completed',
  },
  error: {
    box: 'bg-gradient-to-br from-rose-50/95 via-white to-red-50/75 text-rose-950 border-rose-200/90 shadow-[0_8px_24px_-6px_rgba(225,29,72,0.22),0_1px_2px_rgba(15,23,42,0.04)]',
    badge: 'bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-[0_4px_12px_rgba(225,29,72,0.36)]',
    titleColor: 'text-rose-950',
    bodyColor: 'text-rose-900/95',
    inline: 'bg-gradient-to-r from-rose-50 to-red-50/80 text-rose-900 border-rose-200 shadow-[0_4px_14px_-4px_rgba(225,29,72,0.18)]',
    inlineIcon: 'text-rose-600',
    Icon: AlertCircle,
    defaultTitle: 'Attention needed',
  },
  warning: {
    box: 'bg-gradient-to-br from-amber-50/95 via-white to-orange-50/65 text-amber-950 border-amber-300/90 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.24),0_1px_2px_rgba(15,23,42,0.04)]',
    badge: 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-[0_4px_12px_rgba(245,158,11,0.38)]',
    titleColor: 'text-amber-950',
    bodyColor: 'text-amber-900/95',
    inline: 'bg-gradient-to-r from-amber-50 to-orange-50/70 text-amber-950 border-amber-300 shadow-[0_4px_14px_-4px_rgba(245,158,11,0.2)]',
    inlineIcon: 'text-amber-600',
    Icon: AlertTriangle,
    defaultTitle: 'Important notice',
  },
  info: {
    box: 'bg-gradient-to-br from-blue-50/95 via-white to-sky-50/75 text-blue-950 border-blue-200/90 shadow-[0_8px_24px_-6px_rgba(37,99,235,0.20),0_1px_2px_rgba(15,23,42,0.04)]',
    badge: 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-[0_4px_12px_rgba(37,99,235,0.35)]',
    titleColor: 'text-slate-900',
    bodyColor: 'text-slate-700',
    inline: 'bg-gradient-to-r from-blue-50 to-sky-50/80 text-blue-950 border-blue-200 shadow-[0_4px_14px_-4px_rgba(37,99,235,0.18)]',
    inlineIcon: 'text-blue-600',
    Icon: Info,
    defaultTitle: 'Notice',
  },
}

export function AlertBox({
  type = 'info',
  title,
  message,
  children,
  actions,
  onDismiss,
  icon: CustomIcon,
  role,
  className = '',
  ...props
}) {
  const tone = TONE_MAP[type] || TONE_MAP.info
  const Icon = CustomIcon || tone.Icon
  const resolvedRole = role ?? (type === 'error' || type === 'warning' ? 'alert' : 'status')
  const body = children ?? message
  if (!body && !title) return null

  return (
    <div
      role={resolvedRole}
      className={`relative rounded-2xl border p-3.5 sm:p-4 flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3 transition-all duration-200 ${tone.box} ${className}`}
      {...props}
    >
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 ${tone.badge}`}>
          <Icon size={18} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-0.5">
          {title && (
            <strong className={`block text-xs sm:text-[13px] font-extrabold tracking-tight ${tone.titleColor}`}>
              {title}
            </strong>
          )}
          {body && (
            <div className={`text-xs sm:text-[13px] font-semibold leading-relaxed ${tone.bodyColor}`}>
              {body}
            </div>
          )}
        </div>
      </div>

      {(actions || onDismiss) && (
        <div className="flex items-center gap-2 shrink-0 ml-auto sm:ml-0">
          {actions}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss message"
              className="w-8 h-8 rounded-lg grid place-items-center text-current opacity-60 hover:opacity-100 hover:bg-slate-900/5 transition-all"
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function InlineMessage({
  type = 'info', // 'success' | 'error' | 'warning' | 'info'
  message,
  onDismiss,
  autoDismiss = type === 'success',
  duration = 3000,
  className = '',
}) {
  useEffect(() => {
    if (!autoDismiss || !message) return
    const timer = setTimeout(() => {
      onDismiss?.()
    }, duration)
    return () => clearTimeout(timer)
  }, [autoDismiss, duration, message, onDismiss])

  if (!message) return null

  const tone = TONE_MAP[type] || TONE_MAP.info
  const Icon = tone.Icon

  return (
    <div
      role={type === 'error' ? 'alert' : 'status'}
      className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${tone.inline} ${className}`}
    >
      <Icon size={16} className={`${tone.inlineIcon} shrink-0`} aria-hidden="true" />
      <span className="flex-1 leading-snug">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="text-current opacity-60 hover:opacity-100 transition-opacity ml-1"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}
