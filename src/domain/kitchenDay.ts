// Гал тогооны өдөр: нээлт → ээлж хүлээлцэх → хаалт. Нээгээгүй өдөр хоол эхлэхгүй; хаагаагүй өдрийн дараа шинэ өдөр нээхгүй.
import { log, require } from './access'
import type { Day } from './dates'
import { fail, need } from './errors'
import { countRows, kitchenOf, openHandover } from './kitchen'
import type { QtyLine } from './stock'
import type { AppState, CheckAnswer, Command, KitchenDay, ProductionOrder } from './types'

/** Чеклистийн санал. Дугаар нь бүртгэлд үлддэг тул өөр асуултад дахин хэрэглэхгүй. */
export const dayChecks = {
  open: [
    { id: 'open-people', text: 'Ажилчид эрүүл, ажлын хувцас цэвэр' },
    { id: 'open-cold', text: 'Хөргөгч, хөлдөөгчийн хэм хэвийн' },
    { id: 'open-clean', text: 'Ажлын гадаргуу, багаж цэвэр' },
    { id: 'open-machines', text: 'Зуух, агааржуулалт, ус хэвийн' },
  ],
  shift: [
    { id: 'shift-dishes', text: 'Хийж байгаа хоолны явцыг хэлсэн' },
    { id: 'shift-food', text: 'Бэлэн хоолны хэм, хадгалалт хэвийн' },
    { id: 'shift-clean', text: 'Ажлын байраа цэвэрлэсэн' },
    { id: 'shift-problems', text: 'Эвдрэл, дутуу зүйлийг хэлсэн' },
  ],
  close: [
    { id: 'close-left', text: 'Үлдсэн халуун хоолыг хонуулаагүй' },
    { id: 'close-clean', text: 'Гадаргуу, шал, багажийг угааж халдваргүйтгэсэн' },
    { id: 'close-waste', text: 'Хог гаргасан' },
    { id: 'close-cold', text: 'Хөргөгч, хөлдөөгч ажиллаж, хаалга нь хаалттай' },
    { id: 'close-off', text: 'Зуух, хий, илүү цахилгаан, усыг хаасан' },
  ],
} as const
export type DayStep = keyof typeof dayChecks
export const checkText = (id: string) => Object.values(dayChecks).flat().find((x) => x.id === id)?.text ?? id

function answered(step: DayStep, checks: readonly CheckAnswer[], note: string): CheckAnswer[] {
  const out = dayChecks[step].map(({ id }) => {
    const mine = checks.filter((x) => x.id === id)
    return { id, ok: mine.length === 1 ? mine[0]!.ok : fail('Чеклистийг бүрэн бөглөнө үү') }
  })
  if (out.some((x) => !x.ok) && !note.trim()) fail('«Үгүй» гэсэн зүйлээ тайлбарт бичнэ үү')
  return out
}

/** Нээгээд хаагаагүй өдөр. Нэг зэрэг нэг л байна. */
export const activeDay = (s: AppState): KitchenDay | null => s.kitchenDays.find((x) => !x.closedAt) ?? null
const active = (s: AppState) => need(activeDay(s) ?? undefined, 'Өдрийн нээлт хийгдээгүй байна')
/** Хоол эхлүүлэхийн өмнө */
export function requireOpen(s: AppState, today: Day, orderDay: Day) {
  const x = activeDay(s)
  if (!x) return fail('Эхлээд өдрийн нээлт хийнэ үү')
  if (x.day !== today && x.day !== orderDay) fail(`Эхлээд ${x.day}-ны өдрийн хаалт хийнэ үү`)
}

export const openDay = (checks: readonly CheckAnswer[], note: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const old = activeDay(s)
  if (old) fail(old.day === c.today ? 'Өнөөдөр аль хэдийн нээгдсэн байна' : `Эхлээд ${old.day}-ны өдрийн хаалт хийнэ үү`)
  const again = s.kitchenDays.some((x) => x.day === c.today)
  if (again && !note.trim()) fail('Хаасан өдрийг яагаад дахин нээж байгаагаа бичнэ үү')
  const x: KitchenDay = {
    id: c.id(), day: c.today, openedBy: c.userId, openedAt: c.now, openChecks: answered('open', checks, note), openNote: note.trim() || null,
    closedBy: null, closedAt: null, closeChecks: [], closeNote: null, uncounted: 0,
  }
  return log({ ...s, kitchenDays: [...s.kitchenDays, x] }, c, `Гал тогооны өдөр ${again ? 'дахин ' : ''}нээв: ${c.today}`)
}

/** Ээлж хүлээлцэхэд заавал тоолох цөөн бараа: мах, мөн үлдсэн хоолонд орох хамгийн их хэмжээтэй нь */
export const lightCountSize = 8
export function handoverItems(s: AppState): string[] {
  const day = activeDay(s)?.day
  const need = new Map<string, number>()
  for (const o of s.orders) if (o.status === 'planned' && o.day === day) for (const n of o.norm) need.set(n.ingredientId, (need.get(n.ingredientId) ?? 0) + n.gross * o.portions)
  const stock = kitchenOf(s.kitchenMoves)
  return s.ingredients.filter((i) => (stock.get(i.id)?.qty ?? 0) && (i.group === 'Мах' || need.has(i.id)))
    .sort((a, b) => Number(b.group === 'Мах') - Number(a.group === 'Мах') || (need.get(b.id) ?? 0) - (need.get(a.id) ?? 0)).slice(0, lightCountSize).map((i) => i.id)
}
export const handOver = (lines: readonly QtyLine[], checks: readonly CheckAnswer[], note: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const x = active(s)
  const left = handoverItems(s).filter((id) => !lines.some((l) => l.ingredientId === id)).length
  if (left) fail(`${left} бараа тоолоогүй байна`)
  const { state, off } = countRows(s, c, 'shift', lines, x.day, answered('shift', checks, note), note)
  return log(state, c, `Гал тогооны ээлж хүлээлгэв: ${lines.length} бараа, ${off} зөрүүтэй`)
}

/** Хаахад саад болох зүйл. Хоосон бол хааж болно. */
export function closeBlockers(s: AppState): { text: string; href: string }[] {
  const x = activeDay(s)
  if (!x) return []
  const started = s.orders.filter((o) => o.status === 'started')
  return [
    ...started.map((o) => ({ text: 'Дуусгаагүй хоол байна', href: `#production-${o.id}` })),
    ...(openHandover(s) ? [{ text: 'Ээлжийг дараагийн ээлж хүлээж аваагүй байна', href: '#kitchen' }] : []),
  ]
}
/** Энэ өдрийн эхлээгүй үлдсэн хоол */
export const notMade = (s: AppState, day: Day): ProductionOrder[] => s.orders.filter((o) => o.status === 'planned' && o.day <= day)

/** Хаалт: бүрэн тооллого + чеклист. Эхлээгүй хоолыг шалтгаантай нь цуцална. Дүнг бүртгэлээс бодно (`dayResult`). */
export const closeDay = (lines: readonly QtyLine[], checks: readonly CheckAnswer[], note: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const x = active(s)
  const [blocked] = closeBlockers(s)
  if (blocked) fail(blocked.text)
  const skipped = new Set(notMade(s, x.day).map((o) => o.id))
  if (skipped.size && !note.trim()) fail(`${skipped.size} хоол хийгээгүй шалтгаанаа бичнэ үү`)
  const closeChecks = answered('close', checks, note)
  const counted = new Set(lines.map((l) => l.ingredientId))
  const uncounted = [...kitchenOf(s.kitchenMoves)].filter(([id, l]) => l.qty && !counted.has(id)).length
  const { state, off } = countRows(s, c, 'day', lines, x.day, [], note)
  const next: KitchenDay = { ...x, closedBy: c.userId, closedAt: c.now, closeChecks, closeNote: note.trim() || null, uncounted }
  return log({
    ...state, kitchenDays: s.kitchenDays.map((y) => (y === x ? next : y)),
    orders: skipped.size ? s.orders.map((o) => (skipped.has(o.id) ? { ...o, status: 'cancelled', shortNote: note.trim() } : o)) : s.orders,
  }, c, `Гал тогооны өдөр хаав: ${x.day}, ${lines.length} бараа тоолсон, ${off} зөрүүтэй${uncounted ? `, ${uncounted} тоолоогүй` : ''}${skipped.size ? `, ${skipped.size} хоол хийгээгүй` : ''}`)
}
