// Зураг, PDF. Зургийг илгээхээс өмнө утсан дээр нь жижигрүүлж JPEG болгоно.
import { maxPdfBytes, maxPhotoBytes, type StoredFile } from './domain/files'

export interface Packed extends StoredFile { name: string; size: number }
const base64 = (blob: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] ?? '')
  r.onerror = () => no(new Error('Файлыг уншиж чадсангүй'))
  r.readAsDataURL(blob)
})
const draw = (img: ImageBitmap, side: number, quality: number) => new Promise<Blob>((ok, no) => {
  const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const g = c.getContext('2d')!
  // Тунгалаг PNG хар болохгүй
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
  c.toBlob((b) => (b ? ok(b) : no(new Error('Зургийг боловсруулж чадсангүй'))), 'image/jpeg', quality)
})
/** Хэмийн зураг 1024, бичиг баримт уншигдахаар 1800 цэг */
export async function pack(file: File, use: 'photo' | 'paper'): Promise<Packed> {
  if (file.type === 'application/pdf') {
    if (file.size > maxPdfBytes) throw new Error(`PDF ${maxPdfBytes / 1e6} МБ-аас их байна. Хуудсаар нь зураг дарж оруулна уу`)
    return { name: file.name, mime: 'application/pdf', size: file.size, data: await base64(file) }
  }
  const img = await createImageBitmap(file).catch(() => { throw new Error('Зөвхөн зураг эсвэл PDF оруулна уу') })
  try {
    let side = use === 'photo' ? 1024 : 1800
    let blob = await draw(img, side, 0.6)
    for (const limit = use === 'photo' ? 150_000 : maxPhotoBytes; blob.size > limit && side > 500;) blob = await draw(img, side = Math.round(side * 0.8), 0.5)
    return { name: file.name, mime: 'image/jpeg', size: blob.size, data: await base64(blob) }
  } finally { img.close() }
}
export const dataUrl = (f: StoredFile) => `data:${f.mime};base64,${f.data}`
export const download = (f: StoredFile, name: string) => saveBytes(Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)), f.mime, name)
export function saveBytes(bytes: Uint8Array<ArrayBuffer>, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// Demo горим: файл зөвхөн энэ хөтчид
const demo = <T,>(mode: IDBTransactionMode, f: (t: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
  const open = indexedDB.open('food-production', 1), bad = () => no(new Error('Энэ хөтөч файл хадгалахыг зөвшөөрсөнгүй'))
  open.onupgradeneeded = () => open.result.createObjectStore('files')
  open.onerror = bad
  open.onsuccess = () => { const r = f(open.result.transaction('files', mode).objectStore('files')); r.onsuccess = () => { ok(r.result); open.result.close() }; r.onerror = bad }
})
export const demoFiles = {
  upload: async (f: Packed) => { const id = crypto.randomUUID(); await demo('readwrite', (t) => t.put({ mime: f.mime, data: f.data }, id)); return id },
  file: async (id: string) => { const f = await demo<StoredFile | undefined>('readonly', (t) => t.get(id)); if (!f) throw new Error('Файл олдсонгүй'); return f },
}
