/*
  Specks: the drifting specks of light behind a box (Sprinkles, FeatureFx).
  Adapted from Magic UI's Particles (components/sc/particles.tsx, MIT) with
  the same look (sizes, fades near the edges, slow upward drift) but drawn
  cheaply, because the canvas version redrew every frame on every page
  (measured, 2026-12; a CSS-animated version measured slower still):

  - all specks in one pass with one fill colour (alpha per speck), no
    per-speck transforms or colour strings;
  - 30 frames a second; the drift is scaled by real time, so the speed is
    unchanged (the motion is far too slow for 60 fps to show);
  - it runs only while the box is on screen and the tab is visible, and
    resumes when it comes back;
  - pixel density capped at 2; still for anyone who asks for less motion.
*/
import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

type Speck = { x: number; y: number; r: number; a: number; target: number; dx: number; dy: number }

const FRAME = 1000 / 30

function hexToRgb(hex: string) {
  let h = hex.replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h, 16)
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`
}

export function Specks({ className, quantity = 40, size = 0.5, vy = -0.04, color = '#9eb1ff', ...props }: { className?: string; quantity?: number; size?: number; vy?: number; color?: string } & React.HTMLAttributes<HTMLDivElement>) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const box = wrap.current
    const cv = canvas.current
    const ctx = cv?.getContext('2d')
    if (!box || !cv || !ctx) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = 0
    let h = 0
    let specks: Speck[] = []
    let raf = 0
    let last = 0
    let onScreen = false

    const make = (): Speck => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: Math.floor(Math.random() * 2) + size,
      a: 0,
      target: Math.random() * 0.6 + 0.1,
      dx: (Math.random() - 0.5) * 0.1,
      dy: (Math.random() - 0.5) * 0.1,
    })

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      for (const s of specks) {
        ctx.globalAlpha = s.a
        ctx.beginPath()
        ctx.arc(s.x, s.y, s.r, 0, 6.283185307)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    const step = (k: number) => {
      for (let i = 0; i < specks.length; i++) {
        const s = specks[i]
        s.x += s.dx * k
        s.y += (s.dy + vy) * k
        const edge = Math.min(s.x - s.r, w - s.x - s.r, s.y - s.r, h - s.y - s.r)
        const near = Math.max(0, Math.min(1, edge / 20))
        s.a = near < 1 ? s.target * near : Math.min(s.target, s.a + 0.02 * k)
        if (s.x < -s.r || s.x > w + s.r || s.y < -s.r || s.y > h + s.r) specks[i] = make()
      }
    }

    const fit = () => {
      w = box.offsetWidth
      h = box.offsetHeight
      cv.width = Math.max(1, Math.round(w * dpr))
      cv.height = Math.max(1, Math.round(h * dpr))
      cv.style.width = `${w}px`
      cv.style.height = `${h}px`
      ctx.fillStyle = `rgb(${hexToRgb(color)})`
      specks = Array.from({ length: quantity }, make)
      // Settle the fade-in so a still frame looks like a running one.
      for (const s of specks) s.a = s.target * Math.max(0, Math.min(1, Math.min(s.x, w - s.x, s.y, h - s.y) / 20))
      draw()
    }

    const tick = (t: number) => {
      raf = 0
      if (!onScreen || document.hidden || still.matches) return
      if (t - last >= FRAME - 1) {
        const k = last ? Math.min(4, (t - last) / (1000 / 60)) : 1
        last = t
        step(k)
        draw()
      }
      raf = requestAnimationFrame(tick)
    }
    const start = () => {
      if (!raf && onScreen && !document.hidden && !still.matches) {
        last = 0
        raf = requestAnimationFrame(tick)
      }
    }
    const stop = () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }

    fit()
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting
      if (onScreen) start()
      else stop()
    })
    io.observe(box)
    let resizeTimer = 0
    const ro = new ResizeObserver(() => {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(() => {
        if (box.offsetWidth !== w || box.offsetHeight !== h) fit()
      }, 200)
    })
    ro.observe(box)
    const onVis = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', onVis)
    still.addEventListener('change', onVis)
    return () => {
      stop()
      io.disconnect()
      ro.disconnect()
      window.clearTimeout(resizeTimer)
      document.removeEventListener('visibilitychange', onVis)
      still.removeEventListener('change', onVis)
    }
  }, [quantity, size, vy, color])

  return (
    <div ref={wrap} className={cn('pointer-events-none', className)} aria-hidden="true" {...props}>
      <canvas ref={canvas} className="block size-full" />
    </div>
  )
}
