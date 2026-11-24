import React from 'react'
import { CheckCircle2, CircleDot, MinusCircle } from 'lucide-react'

const formatMoney = (val) => `Rs. ${Number(val || 0).toLocaleString('en-PK')}`

function formatShortDate(dateStr) {
  if (!dateStr) return ''
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) {
      const match = String(dateStr).match(/^(\d{1,2})[/-](\d{1,2})/)
      if (match) return `${match[1].padStart(2, '0')}/${match[2].padStart(2, '0')}`
      return ''
    }
    const day = String(d.getDate()).padStart(2, '0')
    const month = String(d.getMonth() + 1).padStart(2, '0')
    return `${day}/${month}`
  } catch {
    return ''
  }
}

/**
 * Reusable FeeStatusChip:
 * Always colour + icon + text (accessible for colour-blind and black & white printouts)
 */
export function FeeStatusChip({ status = 'Unpaid', remaining = 0, date = '', isJustSaved = false, className = '' }) {
  const norm = String(status || '').toLowerCase()
  const isPaid = norm.includes('paid') && !norm.includes('unpaid')
  const isPartial = norm.includes('partial')
  const isNoFee = norm.includes('no fee') || norm.includes('waived') || norm.includes('orphan') || norm.includes('staff')
  const shortDate = formatShortDate(date)

  if (isPaid) {
    return (
      <span
        data-fee-status="Paid"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs select-none ${className}`}
      >
        <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
        <span>Paid</span>
        {isJustSaved ? (
          <span className="ml-1 text-[10px] bg-emerald-600 text-white font-extrabold px-1.5 py-0.5 rounded-full animate-pulse">
            Received today
          </span>
        ) : shortDate ? (
          <span className="ml-0.5 text-[10px] bg-emerald-100 text-emerald-900 border border-emerald-300/80 font-semibold px-1.5 py-0.2 rounded-md">
            Received {shortDate}
          </span>
        ) : null}
      </span>
    )
  }

  if (isPartial) {
    return (
      <span
        data-fee-status="Partial"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 shadow-2xs select-none ${className}`}
      >
        <CircleDot size={13} className="text-amber-600 shrink-0" />
        <span>{remaining > 0 ? `Partial (${formatMoney(remaining)})` : 'Partial'}</span>
        {isJustSaved ? (
          <span className="ml-1 text-[10px] bg-emerald-600 text-white font-extrabold px-1.5 py-0.5 rounded-full animate-pulse">
            Received today
          </span>
        ) : shortDate ? (
          <span className="ml-0.5 text-[10px] bg-amber-100 text-amber-900 border border-amber-300/80 font-semibold px-1.5 py-0.2 rounded-md">
            Received {shortDate}
          </span>
        ) : null}
      </span>
    )
  }

  if (isNoFee) {
    return (
      <span
        data-fee-status="No Fee"
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300 select-none ${className}`}
      >
        <MinusCircle size={13} className="text-slate-500 shrink-0" />
        <span>No Fee</span>
      </span>
    )
  }

  // Default: Unpaid
  return (
    <span
      data-fee-status="Unpaid"
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-800 border border-rose-300 shadow-2xs select-none ${className}`}
    >
      <span className="w-2 h-2 rounded-full bg-rose-600 shrink-0 inline-block" />
      <span>Unpaid</span>
    </span>
  )
}

/**
 * Reusable FeeRowTint:
 * Provides background and left border accents per fee state
 */
export function FeeRowTint(status = 'Unpaid', isJustSaved = false) {
  if (isJustSaved) {
    return 'bg-emerald-100/90 ring-2 ring-emerald-500 transition-all duration-300'
  }
  const norm = String(status || '').toLowerCase()
  if (norm.includes('paid') && !norm.includes('unpaid')) {
    return 'bg-emerald-50/50 hover:bg-emerald-100/60 border-l-4 border-l-emerald-600 transition-colors'
  }
  if (norm.includes('partial')) {
    return 'bg-amber-50/40 hover:bg-amber-100/50 border-l-4 border-l-amber-500 transition-colors'
  }
  if (norm.includes('no fee') || norm.includes('waived') || norm.includes('orphan') || norm.includes('staff')) {
    return 'bg-slate-100/60 hover:bg-slate-100 text-slate-600 border-l-4 border-l-slate-300 transition-colors'
  }
  // Unpaid
  return 'bg-rose-50/30 hover:bg-rose-100/40 border-l-4 border-l-rose-400 transition-colors'
}

export default FeeStatusChip
