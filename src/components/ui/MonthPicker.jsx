import React, { useState, useRef, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

export default function MonthPicker({
  value,
  onChange,
  bills = [],
  payments = [],
  allowNextMonth = true,
  label,
  className = '',
  disabled = false,
  id,
}) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef(null)
  const popoverRef = useRef(null)
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 })

  const today = useMemo(() => new Date(), [])
  const currentYear = today.getFullYear()
  const currentMonthIndex = today.getMonth()
  const currentMonthString = `${MONTH_NAMES[currentMonthIndex]} ${currentYear}`

  // Parse current value or fallback to today
  const selectedDate = useMemo(() => {
    if (!value) return today
    const parts = String(value).trim().split(/\s+/)
    if (parts.length >= 2) {
      const mIdx = MONTH_NAMES.findIndex((m) => m.toLowerCase().startsWith(parts[0].toLowerCase()))
      const y = parseInt(parts[1], 10)
      if (mIdx !== -1 && !Number.isNaN(y)) {
        return new Date(y, mIdx, 1)
      }
    }
    return today
  }, [value, today])

  const [viewYear, setViewYear] = useState(() => selectedDate.getFullYear())

  // Keep viewYear in sync when value changes from outside
  useEffect(() => {
    setViewYear(selectedDate.getFullYear())
  }, [selectedDate])

  // Track position for fixed portal placement above all sticky bars
  useEffect(() => {
    if (!isOpen || !containerRef.current) return undefined
    const updatePosition = () => {
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const popoverWidth = 288
      const popoverHeight = 240
      let top = rect.bottom + 6
      let left = rect.left

      if (typeof window !== 'undefined') {
        if (left + popoverWidth > window.innerWidth - 12) {
          left = Math.max(12, window.innerWidth - popoverWidth - 12)
        }
        if (top + popoverHeight > window.innerHeight - 12 && rect.top > popoverHeight + 12) {
          top = rect.top - popoverHeight - 6
        }
      }
      setPopoverPos({ top, left })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen])

  // Click outside listener
  useEffect(() => {
    if (!isOpen) return undefined
    const handleOutsideClick = (event) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target) &&
        popoverRef.current &&
        !popoverRef.current.contains(event.target)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [isOpen])

  // Set of months that contain activity (bills or payments)
  const activeMonthsSet = useMemo(() => {
    const set = new Set()
    if (Array.isArray(bills)) {
      bills.forEach((b) => {
        if (b?.month) set.add(String(b.month).trim().toLowerCase())
      })
    } else if (bills instanceof Map) {
      bills.forEach((b) => {
        if (b?.month) set.add(String(b.month).trim().toLowerCase())
      })
    }
    if (Array.isArray(payments)) {
      payments.forEach((p) => {
        if (p?.month) set.add(String(p.month).trim().toLowerCase())
      })
    }
    return set
  }, [bills, payments])

  // In AMS Model School, every month of every year is selectable for viewing.
  // Restrictions on generating bills are handled during bill generation.
  const handleSelect = (monthName) => {
    const nextVal = `${monthName} ${viewYear}`
    if (onChange) {
      onChange(nextVal)
    }
    setIsOpen(false)
  }

  const selectedMonthName = MONTH_NAMES[selectedDate.getMonth()]
  const selectedYearVal = selectedDate.getFullYear()
  const displayLabel = value || currentMonthString

  return (
    <div className={`relative block w-full text-left ${className}`} ref={containerRef}>
      {label && (
        <label htmlFor={id} className="block text-xs font-bold text-slate-600 mb-1">
          {label}
        </label>
      )}

      <button
        id={id}
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[42px] bg-white border border-slate-200/90 rounded-xl text-sm font-semibold text-slate-800 shadow-soft hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-colors overflow-hidden whitespace-nowrap"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          <Calendar size={16} className="text-blue-600 flex-shrink-0" />
          <span>{displayLabel}</span>
          {displayLabel === currentMonthString && (
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
              Current
            </span>
          )}
        </span>
      </button>

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Choose fee month"
          style={{
            position: 'fixed',
            top: `${popoverPos.top}px`,
            left: `${popoverPos.left}px`,
            zIndex: 99999,
          }}
          className="month-popover-portal w-72 p-3 bg-white border border-slate-200 rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-100"
        >
          {/* Popover Header: Prev Year | Editable Year | Next Year (Infinite Navigation) */}
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
            <button
              type="button"
              onClick={() => setViewYear((y) => y - 1)}
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label="Previous year"
            >
              <ChevronLeft size={18} />
            </button>
            <input
              type="number"
              value={viewYear}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10)
                if (!Number.isNaN(val)) setViewYear(val)
              }}
              className="w-20 text-center font-extrabold text-slate-900 bg-slate-50 hover:bg-slate-100 focus:bg-white border border-slate-200 rounded-lg py-0.5 text-sm outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              aria-label="Year"
            />
            <button
              type="button"
              onClick={() => setViewYear((y) => y + 1)}
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              aria-label="Next year"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {/* 12 Months Grid: All months selectable for viewing */}
          <div className="grid grid-cols-3 gap-1.5">
            {MONTH_NAMES.map((name, idx) => {
              const isSelected = viewYear === selectedYearVal && name === selectedMonthName
              const isCurrent = viewYear === currentYear && idx === currentMonthIndex
              const monthKey = `${name} ${viewYear}`.toLowerCase()
              const hasActivity = activeMonthsSet.has(monthKey)

              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => handleSelect(name)}
                  className={`relative flex flex-col items-center justify-center py-2 px-1 rounded-xl text-xs font-bold transition-colors ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-sm'
                      : isCurrent
                      ? 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span>{SHORT_MONTH_NAMES[idx]}</span>

                  <div className="flex items-center gap-1 mt-0.5 min-h-[6px]">
                    {isCurrent && !isSelected && (
                      <span className="text-[9px] leading-none font-semibold text-blue-600 scale-90">
                        Now
                      </span>
                    )}
                    {hasActivity && (
                      <span
                        title="Has bills or payments recorded"
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-white' : 'bg-emerald-500'
                        }`}
                      />
                    )}
                  </div>
                </button>
              )
            })}
          </div>

          {/* Popover Footer: Jump to Current Month */}
          <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setViewYear(currentYear)
                handleSelect(MONTH_NAMES[currentMonthIndex])
              }}
              className="text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline"
            >
              Jump to Current ({SHORT_MONTH_NAMES[currentMonthIndex]} {currentYear})
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
