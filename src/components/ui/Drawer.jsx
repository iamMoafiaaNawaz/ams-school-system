import React, { useEffect } from 'react'

export default function Drawer({
  isOpen = true,
  onClose,
  title,
  eyebrow,
  description,
  children,
  width = 'max-w-xl',
  className = '',
}) {
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex justify-end"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.()
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`bg-white w-full ${width} h-full shadow-2xl flex flex-col p-6 md:p-8 overflow-y-auto animate-slide-left relative border-l border-slate-200 ${className}`}
      >
        <div className="flex items-start justify-between gap-4 mb-6">
          <div className="space-y-1">
            {eyebrow && (
              <span className="text-xs font-extrabold uppercase tracking-widest text-slate-500 block">
                {eyebrow}
              </span>
            )}
            {title && (
              <h2 className="text-xl md:text-2xl font-extrabold text-slate-900 tracking-tight m-0">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-xs md:text-sm text-slate-500 m-0">
                {description}
              </p>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="w-9 h-9 rounded-xl flex items-center justify-center border border-slate-200 text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
        <div className="flex-1">{children}</div>
      </div>
    </div>
  )
}
