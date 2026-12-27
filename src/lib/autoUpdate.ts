const QUIET_MS = 60_000

/**
 * Show new versions without anyone having to reload. A new version takes over in the background; this reloads
 * the page once nobody is using it, and never while someone is typing or halfway through a form (data-keep).
 */
export function startAutoUpdate() {
  if (!('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  const opened = Date.now()
  let hadVersion = !!sw.controller // the very first visit isn't an update
  let waiting = false
  let lastUse = 0
  for (const ev of ['pointerdown', 'keydown', 'touchstart'] as const) {
    window.addEventListener(ev, () => { lastUse = Date.now() }, { passive: true, capture: true })
  }

  const tryReload = () => {
    if (!waiting || !navigator.onLine) return
    const el = document.activeElement
    const typing = !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
    if (typing || document.querySelector('[data-keep], [role="dialog"]')) return
    const justOpened = lastUse === 0 && Date.now() - opened < 15_000
    if (justOpened || Date.now() - Math.max(lastUse, opened) > QUIET_MS) { waiting = false; window.location.reload() }
  }

  sw.addEventListener('controllerchange', () => {
    if (!hadVersion) { hadVersion = true; return }
    waiting = true
    tryReload()
  })
  setInterval(tryReload, 10_000)

  const check = () => { void sw.getRegistration().then((r) => r?.update()).catch(() => undefined) }
  setInterval(check, 15 * 60_000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
}
