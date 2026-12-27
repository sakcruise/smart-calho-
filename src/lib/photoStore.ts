import { supabase } from './supabase'

/**
 * Photos shrunk to screen size and kept on this device, so each one is downloaded once.
 * (Phone photos are 2 to 5 MB; at screen size they are about a tenth of that.)
 */
const STORE = 'fsc-photos-v1'
export const MAX_SIDE = 1920

export interface PhotoRef { key: string; path?: string; url?: string }
export interface ReadyPhoto { url: string; blur: string }

const open = async () => { try { return await caches.open(STORE) } catch { return null } }
const request = (key: string) => new Request(`${window.location.origin}/__photo/${encodeURIComponent(key)}`)

/** Sign-out: the next person on this screen must not find the family's photos. */
export function clearPhotos() {
  for (const p of loaded.values()) void p.then((r) => URL.revokeObjectURL(r.url)).catch(() => undefined)
  loaded.clear()
  try { void caches.delete(STORE).catch(() => undefined) } catch { /* not available */ }
}

function draw(img: ImageBitmap, side: number, type: string, quality: number): Promise<Blob | null> {
  const k = Math.min(1, side / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const g = c.getContext('2d')
  if (!g) return Promise.resolve(null)
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((r) => c.toBlob(r, type, quality))
}

/** A screen-sized JPEG, or the original if this browser can't read it or it wouldn't get smaller. */
export async function shrink(blob: Blob, side = MAX_SIDE): Promise<Blob> {
  try {
    const img = await createImageBitmap(blob)
    const small = await draw(img, side, 'image/jpeg', 0.82)
    img.close()
    return small && small.size < blob.size ? small : blob
  } catch { return blob }
}

/** A tiny copy; stretched to fill the space around the photo it looks softly blurred, at no cost to a small computer. */
async function tiny(blob: Blob): Promise<string> {
  try {
    const img = await createImageBitmap(blob, { resizeWidth: 24, resizeQuality: 'medium' })
    const c = document.createElement('canvas')
    c.width = img.width; c.height = img.height
    c.getContext('2d')?.drawImage(img, 0, 0)
    img.close()
    return c.toDataURL('image/jpeg', 0.7)
  } catch { return '' }
}

async function download(ref: PhotoRef): Promise<Blob> {
  if (ref.path) {
    const { data, error } = await supabase!.storage.from('photos').download(ref.path)
    if (error || !data) throw error ?? new Error('photo')
    return data
  }
  const r = await fetch(ref.url!)
  if (!r.ok) throw new Error(`photo ${r.status}`)
  return r.blob()
}

const loaded = new Map<string, Promise<ReadyPhoto>>()
const KEEP = 60

/** Ready to show: from this device if it has been seen before, otherwise downloaded, shrunk and kept. */
export function loadPhoto(ref: PhotoRef): Promise<ReadyPhoto> {
  const hit = loaded.get(ref.key)
  if (hit) { loaded.delete(ref.key); loaded.set(ref.key, hit); return hit }
  const job = (async () => {
    const store = await open()
    let blob = await store?.match(request(ref.key)).then((r) => r?.blob()).catch(() => undefined)
    if (!blob) {
      blob = await shrink(await download(ref))
      await store?.put(request(ref.key), new Response(blob, { headers: { 'Content-Type': blob.type } })).catch(() => undefined)
    }
    return { url: URL.createObjectURL(blob), blur: await tiny(blob) }
  })()
  loaded.set(ref.key, job)
  job.catch(() => loaded.delete(ref.key))
  if (loaded.size > KEEP) {
    const [oldest, p] = loaded.entries().next().value as [string, Promise<ReadyPhoto>]
    loaded.delete(oldest)
    void p.then((r) => URL.revokeObjectURL(r.url)).catch(() => undefined)
  }
  return job
}

/** A photo was deleted: drop this device's copy too. */
export async function forgetPhoto(key: string) {
  loaded.delete(key)
  await (await open())?.delete(request(key)).catch(() => undefined)
}
