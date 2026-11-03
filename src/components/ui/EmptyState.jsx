import React from 'react'
import Button from './Button.jsx'

export default function EmptyState({
  title = 'No records found',
  description,
  message,
  action,
  onClick,
  icon,
  className = '',
}) {
  const text = description || message || 'There is currently no data to display here.'
  return (
    <div className={`flex flex-col items-center justify-center p-8 md:p-12 text-center bg-white rounded-2xl border border-dashed border-slate-300 ${className}`}>
      <div className="w-14 h-14 rounded-2xl bg-blue-50 text-[#1e3a8a] flex items-center justify-center mb-4 shadow-sm">
        {icon ? (
          icon
        ) : (
          <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        )}
      </div>
      <h3 className="text-base md:text-lg font-bold text-slate-800 mb-1">{title}</h3>
      <p className="text-xs md:text-sm text-slate-500 max-w-sm mb-5">{text}</p>
      {action && (
        <div>
          {typeof action === 'string' ? (
            <Button variant="primary" onClick={onClick}>
              {action}
            </Button>
          ) : (
            action
          )}
        </div>
      )}
    </div>
  )
}
