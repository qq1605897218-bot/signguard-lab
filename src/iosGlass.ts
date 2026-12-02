// iOS Liquid Glass tactile pointer highlight & click ripple effects
export function initLiquidGlassFX() {
  if (typeof window === 'undefined') return
  const targetSelector = 'button:not(:disabled), .sg-card, .sg-risk-card'

  const onMove = (e: PointerEvent) => {
    const el = (e.target as HTMLElement | null)?.closest(targetSelector) as HTMLElement | null
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    el.style.setProperty('--gx', `${(((e.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`)
    el.style.setProperty('--gy', `${(((e.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`)
  }

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    const btn = (e.target as HTMLElement | null)?.closest('button:not(:disabled)') as HTMLElement | null
    if (!btn) return
    const rect = btn.getBoundingClientRect()
    const burst = document.createElement('span')
    burst.className = 'sg-glass-burst'
    burst.style.left = `${e.clientX - rect.left}px`
    burst.style.top = `${e.clientY - rect.top}px`
    btn.appendChild(burst)
    window.setTimeout(() => burst.remove(), 460)
  }

  document.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerdown', onDown, { passive: true })
}
