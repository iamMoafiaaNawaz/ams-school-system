import React from 'react'

export default function StatusChip({ status = 'neutral', label, className = '' }) {
  const norm = String(status || '').toLowerCase()

  let variantClasses = 'bg-slate-100 text-slate-700 border-slate-200'
  let dotColor = 'bg-slate-400'
  let displayLabel = label || status

  if (norm.includes('paid') && !norm.includes('unpaid')) {
    variantClasses = 'bg-emerald-50 text-emerald-800 border-emerald-200'
    dotColor = 'bg-emerald-500'
    displayLabel = label || 'Paid'
  } else if (norm.includes('unpaid')) {
    variantClasses = 'bg-red-50 text-red-800 border-red-200'
    dotColor = 'bg-red-500'
    displayLabel = label || 'Unpaid'
  } else if (norm.includes('partial')) {
    variantClasses = 'bg-amber-50 text-amber-800 border-amber-200'
    dotColor = 'bg-amber-500'
    displayLabel = label || 'Partial'
  } else if (norm.includes('no fee') || norm.includes('waived') || norm.includes('orphan') || norm.includes('staff')) {
    variantClasses = 'bg-blue-50 text-blue-800 border-blue-200'
    dotColor = 'bg-blue-500'
    displayLabel = label || status || 'No Fee'
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[13px] font-medium border ${variantClasses} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0`} />
      {displayLabel}
    </span>
  )
}

export function Badge({ children, variant = 'neutral', className = '' }) {
  const variants = {
    neutral: 'bg-slate-100 text-slate-700 border-slate-200',
    primary: 'bg-blue-50 text-blue-800 border-blue-200',
    success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    danger: 'bg-red-50 text-red-800 border-red-200',
    warning: 'bg-amber-50 text-amber-800 border-amber-200',
  }

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[13px] font-medium border ${
        variants[variant] || variants.neutral
      } ${className}`}
    >
      {children}
    </span>
  )
}

export { FeeStatusChip, FeeRowTint } from './FeeStatus.jsx'
