import { can } from './access'
import { fail } from './errors'
import type { AppState } from './types'

export interface StoredFile { mime: string; data: string }
export const maxPhotoBytes = 500_000
export const maxPdfBytes = 5_000_000
/** Хөтчийн хэлснийг итгэхгүй: эхний байтаар нь JPEG, PDF эсэхийг шалгана. `data`: base64 */
export function checkFile(mime: unknown, data: unknown): StoredFile {
  if (typeof data !== 'string' || !data.length || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return fail('Файл эвдэрсэн байна')
  const size = (data.length / 4) * 3
  if (mime === 'image/jpeg' && data.startsWith('/9j/')) { if (size > maxPhotoBytes + 3) fail('Зураг хэт том байна') }
  else if (mime === 'application/pdf' && data.startsWith('JVBERi')) { if (size > maxPdfBytes + 3) fail('PDF хэт том байна') }
  else return fail('Зөвхөн зураг эсвэл PDF оруулна уу')
  return { mime, data }
}
export const canUpload = (s: AppState, userId: string) => can(s, userId, 'production', 'edit') || can(s, userId, 'stock', 'edit') || can(s, userId, 'tasks', 'edit')
/** `s` нь тухайн хүнд харагдах (нуусан) төлөв: холбогдох бүртгэлийг нь хардаг хүн л файлыг нээнэ */
export const seesFile = (s: AppState, id: string) => s.dishTemps.some((x) => x.photoId === id) || s.supplierDocs.some((x) => x.fileIds.includes(id)) || s.taskPlans.some((x) => x.photoIds.includes(id))
