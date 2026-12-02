import type { SVGProps } from 'react'

const TOOTH = 'M10 9c-2.5 0-4 2-4 4.5 0 3 1.2 5 2 8.5.5 2 1 3 2 3s1.4-1.5 1.8-3.5c.4-2 1-3 2.2-3s1.8 1 2.2 3c.4 2 .8 3.5 1.8 3.5s1.5-1 2-3c.8-3.5 2-5.5 2-8.5C26 11 24.5 9 22 9c-2 0-3 1-6 1s-4-1-6-1z'

/** Логотип в меню: знак на графитовой плашке. Нарисован в коде, а не загружается картинкой — показывается при любой настройке сервера. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <rect width="32" height="32" rx="8" fill="#3a3a3a" />
      <path d={TOOTH} fill="#d8c19f" />
    </svg>
  )
}

/** Знак клиники — зуб из логотипа. Цвет берётся из текста (currentColor), рамка обрезана по контуру. */
export function ToothMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="6 9 20 16" fill="currentColor" aria-hidden="true" {...props}>
      <path d={TOOTH} />
    </svg>
  )
}
