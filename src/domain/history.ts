// Хуучин түүхийг тусгаарлах. Үлдэгдэл бүх хөдөлгөөний нийлбэр тул таслахын өмнөхийг «өмнөх үлдэгдэл» мөрүүдээр орлуулна.
// Бүртгэл өөрөө баазад бүтнээрээ үлдэнэ; тайланд хэрэгтэй бол бүгдийг ачаална.
import { addDays, weekStart, type Day } from './dates'
import { fail } from './errors'
import { kitchenOf, type KitchenLine } from './kitchen'
import { stockOf, type StockLine } from './stock'
import type { AppState, KitchenMove, StockMove, SupplyMove } from './types'

/** Өдөр тутам ачаалах түүх. Сарын тайлан, 21 хоногийн цэс, 28 хоногийн хэрэгцээ бүгд багтана. */
export const keepDays = 100
/** Тасалбарыг өдөр бүр биш, ийм хоног хуримтлагдахад нэг шинэчилнэ */
const slack = 28
/** Даваа гараг: долоо хоногийн цэс хагас таслагдахгүй */
export const cutDay = (today: Day): Day => weekStart(addDays(today, -keepDays))

/** Шинэ тасалбар хэрэгтэй бол өдрийг нь */
export function dueCut(s: AppState, today: Day): Day | null {
  const cut = cutDay(today)
  const first = s.since ?? [s.moves[0], s.kitchenMoves[0], s.supplyMoves[0], s.tempLogs[0], s.orders[0]].reduce<Day | null>((m, x) => (x && (!m || x.day < m) ? x.day : m), null)
  return first && first < addDays(cut, -slack) ? cut : null
}

export interface Opening { moves: StockMove[]; kitchenMoves: KitchenMove[]; supplyMoves: SupplyMove[] }
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))
const sameLine = (a: StockLine | KitchenLine, b: StockLine | KitchenLine | undefined) => !!b && near(a.qty, b.qty) && near(a.avgCost, b.avgCost) && a.lots.length === b.lots.length
  && a.lots.every((l, i) => near(l.qty, b.lots[i]!.qty) && l.expiry === b.lots[i]!.expiry && l.madeDay === b.lots[i]!.madeDay)

/** Таслах өдрийн өмнөх үлдэгдэл, багц, дундаж үнэ. Орлуулга нь яг ижил үлдэгдэл өгөхгүй бол null: тэр үед таслахгүй. `s`: бүтэн түүхтэй төлөв */
export function openingOf(s: AppState, cut: Day): Opening | null {
  const day = addDays(cut, -1), at = `${day}T04:00:00.000Z`
  const lines = (map: Map<string, StockLine | KitchenLine>, table: string) => [...map].flatMap(([ingredientId, line]) => {
    const row = (qty: number, n: number | string, expiry: Day | null = null, madeDay: Day | null = null) =>
      ({ id: `open-${table}-${ingredientId}-${n}`, at, day, ingredientId, qty, unitCost: line.avgCost, expiry, madeDay, orderId: null, reason: 'Өмнөх үлдэгдэл', by: '' })
    // Дууссан барааны дундаж үнэ ч хэрэгтэй: нэгийг нэмээд буцааж хасна
    const lots = line.lots.length ? line.lots.map((l, i) => row(l.qty, i, l.expiry, l.madeDay)) : [row(1, 0)]
    const rest = line.qty - lots.reduce((n, l) => n + l.qty, 0)
    return Math.abs(rest) > 1e-6 ? [...lots, row(rest, 'rest')] : lots
  })
  const stock = stockOf(s.moves.filter((m) => m.day < cut)), kitchen = kitchenOf(s.kitchenMoves.filter((m) => m.day < cut))
  const moves = lines(stock, 'stock').map((x): StockMove => ({ ...x, orderId: null, type: x.qty > 0 ? 'receipt' : 'count', slipId: null, purchaseId: null }))
  const kitchenMoves = lines(kitchen, 'kitchen').map((x): KitchenMove => ({ ...x, type: x.qty > 0 ? 'receipt' : 'count' }))
  const again = { stock: stockOf(moves), kitchen: kitchenOf(kitchenMoves) }
  if (![...stock].every(([id, l]) => sameLine(l, again.stock.get(id))) || ![...kitchen].every(([id, l]) => sameLine(l, again.kitchen.get(id)))) return null
  const supplies = new Map<string, number>()
  for (const m of s.supplyMoves) if (m.day < cut) supplies.set(m.supplyId, (supplies.get(m.supplyId) ?? 0) + m.qty)
  const supplyMoves = [...supplies].map(([supplyId, qty]): SupplyMove => ({ id: `open-supply-${supplyId}`, at, day, type: 'receipt', supplyId, qty, unitCost: 0, employeeId: null, note: 'Өмнөх үлдэгдэл', by: '' }))
  return { moves, kitchenMoves, supplyMoves }
}

/** Түүх нь ачаалагдаагүй өдрийг засвал давхар бүртгэл үүснэ */
export const requireLoaded = (s: AppState, day: Day) => { if (s.since && day < s.since) fail(`${s.since}-ноос өмнөх бүртгэлийг өөрчлөхгүй`) }
