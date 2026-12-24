import type { Employee } from './staff'

export const terminationReasons = {
  RESIGNED: 'Өөрийн хүсэлтээр',
  DISMISSED: 'Халагдсан',
  CONTRACT_END: 'Гэрээ дууссан',
  OTHER: 'Бусад',
} as const
export type TerminationReason = keyof typeof terminationReasons

export interface TerminationForm {
  date: string
  reason: TerminationReason | ''
  note: string
}

const isRealDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Алдааны тайлбар эсвэл null: огноо өнөөдрөөс хойш биш, шалтгаан заавал, «Бусад» бол тайлбар заавал */
export function terminationFormError(f: TerminationForm, today: string): string | null {
  if (!isRealDate(f.date)) return 'Огноо буруу байна'
  if (f.date > today) return `Огноо өнөөдрөөс (${today}) хойш байж болохгүй`
  if (!f.reason) return 'Шалтгаан сонгоно уу'
  if (f.reason === 'OTHER' && !f.note.trim()) return '«Бусад» шалтгаанд тайлбар бичнэ үү'
  return null
}

/** Ажлаас гаргах: гараагүй бол. Дахин авах: гарсан, өмнө нь дахин аваагүй бол. */
export function lifecycleActions(e: Pick<Employee, 'id' | 'status'>, all: readonly Pick<Employee, 'rehiredFromId'>[]) {
  const terminated = e.status === 'TERMINATED'
  return { terminate: !terminated, rehire: terminated && !all.some((x) => x.rehiredFromId === e.id) }
}
