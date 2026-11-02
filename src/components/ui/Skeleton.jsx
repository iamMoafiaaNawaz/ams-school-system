import React from 'react'

export default function Skeleton({ className = '', ...props }) {
  return (
    <div
      className={`animate-pulse rounded-lg bg-slate-200/80 ${className}`}
      {...props}
    />
  )
}

export function SkeletonCard({ className = '' }) {
  return (
    <div className={`p-5 rounded-2xl border border-slate-200/80 bg-white space-y-3 ${className}`}>
      <div className="w-10 h-10 rounded-xl bg-slate-200 animate-pulse" />
      <div className="h-4 w-24 bg-slate-200 rounded animate-pulse" />
      <div className="h-8 w-36 bg-slate-200 rounded animate-pulse" />
    </div>
  )
}

export function SkeletonTable({ rows = 5, cols = 4, className = '' }) {
  return (
    <div className={`w-full overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`}>
      <div className="h-11 bg-slate-100 flex items-center px-4 gap-4">
        {Array.from({ length: cols }).map((_, i) => (
          <div key={i} className="h-4 bg-slate-200 rounded flex-1 animate-pulse" />
        ))}
      </div>
      <div className="divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="h-12 flex items-center px-4 gap-4">
            {Array.from({ length: cols }).map((_, c) => (
              <div key={c} className="h-4 bg-slate-200/70 rounded flex-1 animate-pulse" />
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
