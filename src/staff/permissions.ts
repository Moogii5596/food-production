// Албан тушаалын эрхийн загвар. Нэвтрэлт орох хүртэл зөвхөн харуулна, хориглохгүй.
export const modules = ['Ажилтан', 'Тех карт', 'Орцын норм', 'Цэс', 'Үйлдвэрлэл', 'Агуулах', 'Эрүүл ахуй', 'Тайлан'] as const
export const accessLabels = { none: '–', view: 'Үзнэ', edit: 'Засна', approve: 'Батална' } as const
export type Access = keyof typeof accessLabels

const decode = { '-': 'none', v: 'view', e: 'edit', a: 'approve' } as const
const row = (s: string): Access[] => [...s].map((c) => decode[c as keyof typeof decode])

/** Багана нь `modules`-ийн дараалал */
export const permissionTemplates: Record<string, Access[]> = {
  director: row('-v-v---v'),
  'production-manager': row('evvavavv'),
  'head-chef': row('-aeee-vv'),
  'shift-lead': row('-v-ve-e-'),
  cook: row('-v-ve-e-'),
  storekeeper: row('--vv-eev'),
  'hygiene-officer': row('vv-v--av'),
  accountant: row('--vv-v-v'),
}
