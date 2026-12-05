import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The one page header: the title in the display face, one plain line under it, and the
 * page's single primary action on the right (secondary actions before it).
 * A hairline closes it. Stacks on phones so the title never squeezes.
 * `titleClassName` / `subClassName` are kept for older callers; sizes come
 * from the header itself so every page reads the same.
 */
export function PageHeader({
  title,
  sub,
  meta,
  actions,
  eyebrow,
  className,
}: {
  title: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  actions?: ReactNode
  /** The small label above the title; defaults to the part of Hive. */
  eyebrow?: ReactNode
  className?: string
  titleClassName?: string
  subClassName?: string
}) {
  return (
    <header className={cn('flex flex-col items-start gap-4 border-b border-[var(--hv-border)] pb-5 sm:flex-row sm:items-end', className)}>
      <div className="min-w-0 flex-1">
        {/* The sidebar already names the area; a label shows only when a page asks. */}
        {eyebrow && <div className="hv-eyebrow">{eyebrow}</div>}
        <h1 className={cn('hv-title mb-0', eyebrow && 'mt-2.5')}>{title}</h1>
        {sub && <p className="hv-lead mt-2 mb-0 max-w-2xl">{sub}</p>}
        {meta}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
