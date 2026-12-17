import React from 'react'

export default function Card({ children, hover = false, className = '', ...props }) {
  return (
    <div
      className={`bg-white rounded-2xl border border-slate-200/85 shadow-[0_4px_20px_-4px_rgba(15,23,42,0.06),0_1px_3px_rgba(15,23,42,0.04)] p-5 md:p-6 transition-all duration-200 ${
        hover ? 'hover:-translate-y-0.5 hover:border-blue-300/80 hover:shadow-[0_14px_30px_-8px_rgba(37,99,235,0.18)] cursor-pointer' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({ children, className = '', ...props }) {
  return (
    <div className={`mb-4 flex flex-col gap-1 ${className}`} {...props}>
      {children}
    </div>
  )
}

export function CardTitle({ children, className = '', ...props }) {
  return (
    <h3 className={`text-lg md:text-xl font-extrabold text-slate-900 tracking-tight m-0 ${className}`} {...props}>
      {children}
    </h3>
  )
}

export function CardDescription({ children, className = '', ...props }) {
  return (
    <p className={`text-xs md:text-sm text-slate-500 m-0 ${className}`} {...props}>
      {children}
    </p>
  )
}

export function CardContent({ children, className = '', ...props }) {
  return (
    <div className={`space-y-4 ${className}`} {...props}>
      {children}
    </div>
  )
}

export function CardFooter({ children, className = '', ...props }) {
  return (
    <div className={`mt-5 pt-4 border-t border-slate-100 flex items-center justify-end gap-3 ${className}`} {...props}>
      {children}
    </div>
  )
}
