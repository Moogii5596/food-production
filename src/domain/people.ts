// Хоолны тоо: хэдэн хүн ирэх, бодитоор хэдэн хүн идсэн. Порцын саналыг эндээс бодно; шийдвэрийг хүн гаргана.
import { can, log } from './access'
import { addDays, inRange, isDay, weekday, type Day } from './dates'
import { fail } from './errors'
import { requireLoaded } from './history'
import type { AppState, Command, Meal, MealCount } from './types'

/** Санал: таамагласан хүн дээр нэмэх нөөц, порцын бөөрөнхийлөлт */
export const portionReserve = 0.03
const step = 5
export const countOf = (s: AppState, day: Day, meal: Meal) => s.mealCounts.find((x) => x.day === day && x.meal === meal) ?? null
export const canCount = (s: AppState, userId: string) => can(s, userId, 'menu', 'edit') || can(s, userId, 'production', 'edit')

export interface CountInput { day: Day; meal: Meal; expected: number | null; actual: number | null }
export const saveMealCounts = (rows: readonly CountInput[]): Command => (s, c) => {
  if (!canCount(s, c.userId)) fail('Хоолны тоо бүртгэх эрх алга')
  if (!rows.length) fail('Өөрчлөлт алга')
  if (new Set(rows.map((r) => `${r.day}|${r.meal}`)).size !== rows.length) fail('Нэг хоол хоёр удаа орсон байна')
  const next = rows.map((r): MealCount => {
    if (!isDay(r.day) || !inRange(r.day, addDays(c.today, -31), addDays(c.today, 60))) fail('Өмнөх 31, ирэх 60 хоногийн тоог бүртгэнэ')
    requireLoaded(s, r.day)
    for (const n of [r.expected, r.actual]) if (n !== null && (!Number.isInteger(n) || n < 0 || n > 10000)) fail('Хүний тоо 0–10,000 хооронд бүхэл тоо байна')
    if (r.actual !== null && r.day > c.today) fail('Ирээдүйн өдөрт идсэн тоо бичихгүй')
    return { ...r, at: c.now, by: c.userId }
  })
  const kept = s.mealCounts.map((x) => next.find((r) => r.day === x.day && r.meal === x.meal) ?? x)
  const added = next.filter((r) => !countOf(s, r.day, r.meal))
  return log({ ...s, mealCounts: [...kept, ...added] }, c, `Хоолны тоо: ${next.map((r) => `${r.day} ${r.meal} ${r.expected ?? '–'}/${r.actual ?? '–'}`).join(', ').slice(0, 400)}`)
}

/** Идсэн хүн: бүртгэсэн тоо, эсвэл тэр хоолонд ганц хоол гарсан бол гарсан порц. Хэд хэдэн хоолтой үед порц ≠ хүн. */
function eaten(s: AppState, from: Day, to: Day) {
  const out = new Map<string, { day: Day; meal: Meal; people: number }>(), dishes = new Map<string, number>()
  const key = (x: { day: Day; meal: Meal }) => `${x.day}|${x.meal}`
  for (const o of s.orders) if (inRange(o.day, from, to) && o.status !== 'cancelled') {
    dishes.set(key(o), (dishes.get(key(o)) ?? 0) + 1)
    if (o.status === 'done' && o.served) out.set(key(o), { day: o.day, meal: o.meal, people: o.served })
  }
  for (const [k, n] of dishes) if (n > 1) out.delete(k)
  for (const x of s.mealCounts) if (x.actual && inRange(x.day, from, to)) out.set(key(x), { day: x.day, meal: x.meal, people: x.actual })
  return out
}
export const eatenOn = (s: AppState, day: Day, meal: Meal) => eaten(s, day, day).get(`${day}|${meal}`)?.people ?? null
const median = (list: readonly number[]) => { const a = [...list].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2 }

export interface Forecast { portions: number; people: number; basis: 'expected' | 'weekday' | 'recent' | 'setting'; /** Хэдэн удаагийн тооноос */ from: number }
/** Бүртгэсэн тоо → ижил гарагийн дундач → сүүлийн 14 хоногийн дундач → тохиргооны тоо */
export function forecaster(s: AppState, today: Day) {
  const past = eaten(s, addDays(today, -42), addDays(today, -1)), all = [...past.values()]
  const suggest = (people: number, basis: Forecast['basis'], from: number): Forecast =>
    ({ people: Math.round(people), portions: Math.min(10000, Math.max(step, Math.ceil((people * (1 + portionReserve)) / step - 1e-9) * step)), basis, from })
  return (day: Day, meal: Meal): Forecast => {
    const mine = all.filter((x) => x.meal === meal)
    const known = countOf(s, day, meal)?.expected
    if (known) {
      // Бүртгүүлсэн хүний хэдэн хувь нь үнэхээр ирдэг
      const share = s.mealCounts.flatMap((x) => { const y = past.get(`${x.day}|${x.meal}`); return x.meal === meal && x.expected && y ? [y.people / x.expected] : [] })
      return suggest(known * (share.length >= 5 ? Math.min(1.1, Math.max(0.5, median(share))) : 1), 'expected', share.length)
    }
    const same = mine.filter((x) => weekday(x.day) === weekday(day))
    if (same.length >= 3) return suggest(median(same.map((x) => x.people)), 'weekday', same.length)
    const recent = mine.filter((x) => x.day >= addDays(today, -14))
    if (recent.length >= 3) return suggest(median(recent.map((x) => x.people)), 'recent', recent.length)
    return { people: s.settings.headcount, portions: s.settings.headcount, basis: 'setting', from: 0 }
  }
}
export const basisText = (f: Forecast) => ({
  expected: f.from >= 5 ? 'бүртгэсэн тоо, өмнөх ирцээр зассан' : 'бүртгэсэн тоогоор', weekday: `ижил гарагийн ${f.from} удаагийн дундач`,
  recent: `сүүлийн 14 хоногийн ${f.from} удаагийн дундач`, setting: 'тохиргооны тоо, түүх дутуу',
})[f.basis]

/** Батлагдсан порц саналаас ийм хувиар зөрвөл анхааруулна */
const gapShare = 0.15
/** Өнөөдөр, маргаашийн эхлээгүй хоолны порц таамгаас их зөрсөн нь */
export function portionGaps(s: AppState, today: Day) {
  const ahead = s.orders.filter((o) => o.day >= today && o.day <= addDays(today, 1) && o.status !== 'cancelled')
  const single = ahead.filter((o) => o.status === 'planned' && ahead.filter((x) => x.day === o.day && x.meal === o.meal).length === 1)
  if (!single.length) return []
  const forecast = forecaster(s, today)
  return single.flatMap((order) => { const f = forecast(order.day, order.meal); return f.basis !== 'setting' && Math.abs(order.portions - f.portions) / order.portions >= gapShare ? [{ order, forecast: f }] : [] })
}
