// Нөөцийн хоног → доод, дээд үлдэгдэл. Хэмжээг хадгалахгүй: батлагдсан цэсийн нормоос өдөр бүр шинээр бодно.
import { log, require } from './access'
import { addDays, weekStart, type Day } from './dates'
import { fail, need } from './errors'
import { kitchenLine, kitchenNeed, onTheWay } from './kitchen'
import { stockLine, usableQty } from './stock'
import type { AppState, Command, Ingredient, ProductionOrder } from './types'

export const maxReserveDays = 90
const cache = new WeakMap<readonly ProductionOrder[], Map<Day, Map<string, number>>>()
/** Өдөр бүр хоолонд орох хэмжээ, нормоор */
function needByDay(orders: readonly ProductionOrder[]) {
  const hit = cache.get(orders)
  if (hit) return hit
  const out = new Map<Day, Map<string, number>>()
  for (const o of orders) if (o.status !== 'cancelled') {
    const day = out.get(o.day) ?? new Map<string, number>()
    for (const n of o.norm) day.set(n.ingredientId, (day.get(n.ingredientId) ?? 0) + n.gross * o.portions)
    out.set(o.day, day)
  }
  cache.set(orders, out)
  return out
}

/** Маргаашаас эхлэн `days` хоногийн хэрэгцээ. Цэс батлагдаагүй долоо хоногийг сүүлийн 3 хүртэл долоо хоногийн өдрийн дунджаар бодно. */
export function needAhead(s: AppState, today: Day) {
  const byDay = needByDay(s.orders)
  const oldest = weekStart(addDays(today, -28))
  const planned = [...new Set([...byDay.keys()].map(weekStart))].filter((w) => w >= oldest).sort()
  const known = new Set(planned), recent = new Set(planned.slice(-3))
  const total = new Map<string, number>()
  for (const [day, m] of byDay) if (recent.has(weekStart(day))) for (const [id, q] of m) total.set(id, (total.get(id) ?? 0) + q)
  const ahead = Array.from({ length: maxReserveDays }, (_, i) => { const day = addDays(today, i + 1); return known.has(weekStart(day)) ? byDay.get(day) ?? new Map<string, number>() : null })
  return {
    /** Тооцоо хийх цэс байгаа эсэх */
    ready: planned.length > 0,
    of: (id: string, days: number) => ahead.slice(0, days).reduce((n, m) => n + (m ? m.get(id) ?? 0 : (total.get(id) ?? 0) / (recent.size * 7 || 1)), 0),
  }
}

export interface Level { min: number; max: number; /** Агуулахад ашиглаж болох. Хоногоор бодох бараанд өнөөдөр олгохыг хасаж, маргаашид зориулж гал тогоонд аль хэдийн өгснийг нэмнэ */ free: number; /** Өнөөдөр гал тогоонд олгоогүй байгаа */ today: number }
/** Бараа бүрийн хүчинтэй доод, дээд үлдэгдэл */
export function stockLevels(s: AppState, today: Day): Map<string, Level> {
  const ahead = needAhead(s, today)
  const need = new Map(kitchenNeed(s, today, today).map((x) => [x.ingredient.id, x]))
  const coming = onTheWay(s)
  return new Map(s.ingredients.map((i) => {
    const usable = usableQty(stockLine(s, i.id), today), out = need.get(i.id)?.give ?? 0
    if (!i.maxDays) return [i.id, { min: i.minStock, max: i.maxStock, free: usable, today: out }]
    const step = i.unit === 'ш' ? 1 : 100
    const level = (days: number) => Math.ceil(ahead.of(i.id, days) / step - 1e-6) * step + 0
    // Доод, дээд нь маргаашаас тоологддог тул өнөөдрийнхөөс илүү гарсныг дахин захиалахгүй
    const spare = Math.max(0, Math.max(0, kitchenLine(s, i.id).qty) + (coming.get(i.id) ?? 0) - (need.get(i.id)?.required ?? 0))
    return [i.id, { min: level(i.minDays), max: level(i.maxDays), free: usable - out + spare, today: out }]
  }))
}

export interface ReserveInput { ingredientId: string; minDays: number; maxDays: number; supplierId: string | null }
/** Олон барааны нөөцийн хоногийг нэг дор. 0–0 бол хоногоор бодохгүй. */
export const setReserveDays = (lines: readonly ReserveInput[]): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  if (!lines.length) fail('Өөрчлөлт алга')
  const by = new Map(lines.map((l) => [l.ingredientId, l]))
  if (by.size !== lines.length) fail('Нэг бараа хоёр удаа орсон байна')
  for (const l of lines) {
    const { name } = need(s.ingredients.find((i) => i.id === l.ingredientId), 'Бараа олдсонгүй')
    for (const d of [l.minDays, l.maxDays]) if (!Number.isInteger(d) || d < 0 || d > maxReserveDays) fail(`«${name}»: хоног 0–${maxReserveDays} хооронд бүхэл тоо байна`)
    if (l.maxDays > 0 && l.minDays === 0) fail(`«${name}»: доод хоногийг оруулна уу`)
    if (l.maxDays < l.minDays) fail(`«${name}»: дээд хоног доодоосоо багагүй байна`)
    if (l.supplierId && !s.suppliers.some((x) => x.id === l.supplierId)) fail('Нийлүүлэгч олдсонгүй')
  }
  const ingredients = s.ingredients.map((i) => {
    const l = by.get(i.id)
    return l ? { ...i, minDays: l.minDays, maxDays: l.maxDays, supplierId: l.supplierId, ...(l.maxDays > 0 && { minStock: 0, maxStock: 0 }) } : i
  })
  return log({ ...s, ingredients }, c, `Нөөцийн хоног: ${lines.length} бараа шинэчлэв`)
}

const daily = /^(ногоон сонгино|цоо байцаа|мөөг|өргөст хэмх|талх)$/i
/** Эхний санал. Нярав хараад засна. */
export function suggestedDays(i: Pick<Ingredient, 'name' | 'group'>): [min: number, max: number] {
  if (daily.test(i.name)) return [1, 1]
  if (/^хөлдүү/i.test(i.name) || i.group === 'Мах') return [7, 30]
  if (i.group === 'Ногоо' || i.group === 'Өндөг, сүү') return [3, 7]
  return [7, 30]
}
