import { useEffect, useMemo, useRef, useState } from 'react'
import { loadPhoto, type PhotoRef, type ReadyPhoto } from '../../lib/photoStore'
import { useTable } from '../../lib/useTable'

interface Photo { id: string; storage_path: string; created_at: string }

export const PHOTO_SECONDS = 30

// Free-to-use landscape photos (Unsplash licence) that roll when the family hasn't added many of their own
const SCENIC = [
  '1464822759023-fed622ff2c3b', // snow-capped mountains, valley and forest
  '1501785888041-af3ef285b470', // wooden boats on a blue lake
  '1506744038136-46273834b3fb', // river through Yosemite valley
  '1470770841072-f978cf4d019e', // house by the water
  '1532274402911-5a369e4c4bb5', // path through purple flowers to a pier
  '1469474968028-56623f02e42e', // sun rays over mountains
  '1506260408121-e353d10b87c7', // green hills under clouds
  '1472214103451-9374bd1c798e', // grass field at sunset
  '1519681393784-d120267933ba', // snowy mountain under stars
  '1498429089284-41f8cf3ffd39', // Yosemite waterfall
  '1511884642898-4c92249e20b6', // forest from above
  '1727331000865-b5085a18463b', // sunset over green hills
]
const SCENIC_PHOTOS: PhotoRef[] = SCENIC.map((id) => ({ key: `scenic-${id}`, url: `https://images.unsplash.com/photo-${id}?auto=format&fit=max&w=1920&q=75` }))
const shuffled = <T,>(xs: T[]) => xs.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x)

/** Family photos, topped up with scenic ones when there are only a few. Shuffled once per load. */
export function usePhotos(): PhotoRef[] {
  const { rows } = useTable<Photo>('photos', 'created_at', false)
  const scenic = useMemo(() => shuffled(SCENIC_PHOTOS), [])
  const paths = rows.map((r) => r.storage_path).join('|')
  return useMemo(() => {
    const family = shuffled(paths ? paths.split('|').map((path) => ({ key: path, path })) : [])
    return family.length >= 6 ? family : [...family, ...scenic]
  }, [paths, scenic])
}

/**
 * One photo at a time, shown whole and never cropped; a soft, stretched copy fills the space around it.
 * Only the next photo is fetched ahead, so the first one appears quickly. Tap for the next one.
 */
export function PhotoBackdrop({ photos }: { photos: PhotoRef[] }) {
  const [shown, setShown] = useState<(ReadyPhoto & { n: number; tapped: boolean })[]>([])
  const next = useRef<() => void>(() => undefined)
  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let n = 0
    let at = 0 // the photo showing, or on its way after a tap
    let run = 0 // a tap overtakes whatever was loading
    const step = async (i: number, misses: number, tapped = false) => {
      const mine = ++run
      clearTimeout(timer)
      at = i
      const ref = photos[i % photos.length]
      if (!ref) return
      let ready: ReadyPhoto | null = null
      try { ready = await loadPhoto(ref) } catch { /* skip a photo that won't load */ }
      if (stop || mine !== run) return
      if (!ready) { timer = setTimeout(() => void step(i + 1, misses + 1, tapped), misses < photos.length ? 200 : 60_000); return }
      const now = ready
      n++
      const id = n
      setShown((s) => [...s.slice(-1), { ...now, n: id, tapped }]) // keep the last one underneath while the new one fades in
      if (photos.length < 2) return
      void loadPhoto(photos[(i + 1) % photos.length]).catch(() => undefined)
      timer = setTimeout(() => void step(i + 1, 0), PHOTO_SECONDS * 1000)
    }
    next.current = () => { if (photos.length > 1) void step(at + 1, 0, true) }
    void step(0, 0)
    return () => { stop = true; clearTimeout(timer) }
  }, [photos])

  return (
    <button type="button" aria-label="Next photo" onClick={() => next.current()} className="absolute inset-0 block h-full w-full cursor-pointer overflow-hidden bg-ink">
      <style>{`@keyframes fsc-fade { from { opacity: 0 } to { opacity: 1 } } @media (prefers-reduced-motion: reduce) { .fsc-fade { animation: none !important } }`}</style>
      {shown.map((p) => (
        <span key={p.n} className="fsc-fade absolute inset-0 bg-ink" style={{ animation: `fsc-fade ${p.tapped ? 0.35 : 1.2}s ease-out` }}>
          {p.blur && <img src={p.blur} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70" />}
          <img src={p.url} alt="" data-photo className="absolute inset-0 h-full w-full object-contain" />
        </span>
      ))}
      <span className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/65 to-transparent" />
      <span className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/35 to-transparent" />
    </button>
  )
}
