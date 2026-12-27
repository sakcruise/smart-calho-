import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

export interface DropSpot { zone: string; tile: string | null; after: boolean }

/**
 * Drag a tile with a mouse (straight away) or a finger (after a short hold, so the page can still be scrolled).
 * Drop places carry data-drop="…" and tiles data-tile="…". Tapping still works as a tap.
 */
export function useDragTask<T>(board: RefObject<HTMLElement | null>, onDrop: (item: T, spot: DropSpot) => void) {
  const [dragging, setDragging] = useState<T | null>(null)
  const [over, setOver] = useState<DropSpot | null>(null)
  const ghost = useRef<HTMLDivElement | null>(null)
  const live = useRef(false)
  const endedAt = useRef(0)
  const stop = useRef<(() => void) | null>(null)
  const drop = useRef(onDrop)
  drop.current = onDrop

  // Once a drag has started, the finger moves the task and not the page. This has to be in place before the touch.
  useEffect(() => {
    const el = board.current
    const hold = (e: TouchEvent) => { if (live.current && e.cancelable) e.preventDefault() }
    el?.addEventListener('touchmove', hold, { passive: false })
    return () => { el?.removeEventListener('touchmove', hold); stop.current?.() }
  }, [board])

  function down(item: T, e: ReactPointerEvent) {
    if (e.button !== 0) return
    stop.current?.()
    const id = e.pointerId, x0 = e.clientX, y0 = e.clientY
    let x = x0, y = y0
    let spot: DropSpot | null = null
    let scroller: ReturnType<typeof setInterval> | undefined
    const scrollable = board.current?.closest('main')

    const look = () => {
      if (ghost.current) ghost.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -60%) rotate(-3deg)`
      const el = document.elementFromPoint(x, y)
      const zone = el?.closest<HTMLElement>('[data-drop]')?.dataset.drop
      const tile = el?.closest<HTMLElement>('[data-tile]')
      const r = tile?.getBoundingClientRect()
      const wide = tile?.dataset.wide !== undefined
      const next = zone ? { zone, tile: tile?.dataset.tile ?? null, after: r ? (wide ? y > r.top + r.height / 2 : x > r.left + r.width / 2) : false } : null
      if (next?.zone !== spot?.zone || next?.tile !== spot?.tile || next?.after !== spot?.after) { spot = next; setOver(next) }
    }
    const begin = () => {
      live.current = true
      setDragging(() => item)
      requestAnimationFrame(look)
      scroller = setInterval(() => {
        const edge = 90, dy = y < edge ? -10 : y > window.innerHeight - edge - 60 ? 10 : 0
        if (dy && scrollable) { scrollable.scrollBy(0, dy); look() }
      }, 16)
    }
    const hold = e.pointerType === 'mouse' ? undefined : setTimeout(begin, 230)
    const onMove = (m: PointerEvent) => {
      if (m.pointerId !== id) return
      x = m.clientX; y = m.clientY
      if (live.current) { look(); return }
      if (Math.hypot(x - x0, y - y0) < 8) return
      if (hold === undefined) begin()
      else end() // moved before the hold: they're scrolling
    }
    const end = () => {
      clearTimeout(hold); clearInterval(scroller)
      window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', onKey)
      if (live.current) endedAt.current = Date.now()
      live.current = false; stop.current = null
      setDragging(null); setOver(null)
    }
    const onUp = (u: PointerEvent) => {
      if (u.pointerId !== id) return
      const landed = live.current ? spot : null
      end()
      if (landed) drop.current(item, landed)
    }
    const onKey = (k: KeyboardEvent) => { if (k.key === 'Escape') end() }
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', end); window.addEventListener('keydown', onKey)
    stop.current = end
  }

  /** True for the click that a browser sends right after letting go of a drag. */
  const justDragged = () => Date.now() - endedAt.current < 250
  return { dragging, over, ghost, down, justDragged }
}
