/*
  Sprinkles: a few slow, faint specks of light drifting inside a box (owner's
  choice, 2026-12, after Antigravity's chat box). Built on Magic UI Particles
  (drawn by effects/Specks.tsx, adapted from Magic UI Particles, MIT). Specks are Radix indigo: step 11 on dark
  (#9eb1ff), step 9 on light (#3e63dd). They sit behind the content, ignore the
  pointer for clicks, and stay still for anyone who asks for less motion.
*/
import { useSyncExternalStore } from 'react'
import { Specks } from './Specks'
import { cn } from '@/lib/utils'

function readMode(): 'light' | 'dark' {
  return document.documentElement.getAttribute('data-mode') === 'dark' ? 'dark' : 'light'
}
function subscribeMode(cb: () => void) {
  const mo = new MutationObserver(cb)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
  return () => mo.disconnect()
}

export function Sprinkles({ className, quantity = 40, density = 'calm' }: { className?: string; quantity?: number; density?: 'calm' | 'lively' }) {
  const mode = useSyncExternalStore(subscribeMode, readMode, () => 'light' as const)
  return (
    <Specks
      data-sprinkles=""
      className={cn('pointer-events-none absolute inset-0 -z-0 overflow-hidden rounded-[inherit]', className)}
      quantity={density === 'lively' ? Math.round(quantity * 1.2) : quantity}
      size={0.5}
      color={mode === 'dark' ? '#9eb1ff' : '#3e63dd'}
    />
  )
}
