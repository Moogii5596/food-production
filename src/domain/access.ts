import { fail } from './errors'
import type { AppState, Ctx } from './types'

export const modules = {
  staff: 'Ажилтан', recipes: 'Тех карт', norms: 'Орцын норм', menu: 'Цэс', production: 'Үйлдвэрлэл',
  stock: 'Агуулах', hygiene: 'Эрүүл ахуй', reports: 'Тайлан', payment: 'Төлбөр',
  // Шинийг зөвхөн ард нь нэмнэ: хадгалсан эрх байрлалаараа уншигдана
  facility: 'Аж ахуй', tasks: 'Ажлын хуваарь',
} as const
export type Module = keyof typeof modules
export const moduleKeys = Object.keys(modules) as Module[]
export const accessLabels = { none: '–', view: 'Үзнэ', edit: 'Засна', approve: 'Батална' } as const
export type Access = keyof typeof accessLabels
export const rank: Record<Access, number> = { none: 0, view: 1, edit: 2, approve: 3 }

const decode = { '-': 'none', v: 'view', e: 'edit', a: 'approve' } as const
const row = (s: string): Access[] => [...s].map((c) => decode[c as keyof typeof decode])
/** Анхны загвар. Багана нь `modules`-ийн дараалал. Программ дотроос өөрчилнө. */
export const defaultAccess: Record<string, Access[]> = {
  director: row('vvvvvvvvvva'),
  'production-manager': row('avvavavvvaa'),
  'head-chef': row('-aeee-vv-vv'),
  'shift-lead': row('-v-ve-e--vv'),
  cook: row('-v-ve-e--v-'),
  // Нярав жор, цэс, хоолны нэр харахгүй: гал тогоонд өгөх барааны нийт хэмжээ л хэрэгтэй
  storekeeper: row('-----ee--e-'),
  'hygiene-officer': row('vv-v--av-vv'),
  accountant: row('--vv-v-vav-'),
}

export function accessOf(s: AppState, userId: string, module: Module): Access {
  const user = s.employees.find((e) => e.id === userId)
  if (!user || user.status !== 'ACTIVE') return 'none'
  return s.access[user.positionId]?.[moduleKeys.indexOf(module)] ?? 'none'
}
export const can = (s: AppState, userId: string, module: Module, level: Access) => rank[accessOf(s, userId, module)] >= rank[level]

export function require(s: AppState, c: Ctx, module: Module, level: Access) {
  if (!can(s, c.userId, module, level)) fail(`Таны албан тушаалд «${modules[module]}: ${accessLabels[level].toLowerCase()}» эрх алга`)
}
export const log = (s: AppState, c: Ctx, text: string): AppState => ({ ...s, audit: [...s.audit, { at: c.now, by: c.userId, text }] })

export function setAccess(positionId: string, module: Module, level: Access) {
  return (s: AppState, c: Ctx): AppState => {
    require(s, c, 'staff', 'approve')
    const me = s.employees.find((e) => e.id === c.userId)
    if (me?.positionId === positionId) fail('Өөрийн албан тушаалын эрхийг өөрчлөхгүй')
    const cur = s.access[positionId] ?? moduleKeys.map((): Access => 'none')
    const next = moduleKeys.map((m, i): Access => (m === module ? level : cur[i] ?? 'none'))
    const name = s.positions.find((p) => p.id === positionId)?.name ?? fail('Албан тушаал олдсонгүй')
    return log({ ...s, access: { ...s.access, [positionId]: next } }, c, `Эрх: ${name}, ${modules[module]} → ${accessLabels[level]}`)
  }
}
