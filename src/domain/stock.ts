import { log, require } from './access'
import { baseSize } from './costing'
import type { Day } from './dates'
import { isDay } from './dates'
import { fail, need, nonNegative, positive } from './errors'
import type { AppState, Command, Ctx, Lot, StockMove, Unit } from './types'

export interface StockLine { qty: number; lots: Lot[]; avgCost: number }
const EPS = 1e-6
/** Жигнэлтийн алдаа: үүнээс бага үлдэгдлийг тооцохгүй */
export const tiny = (u: Unit) => (u === 'ш' ? 0.5 : 10)
const cache = new WeakMap<readonly StockMove[], Map<string, StockLine>>()

/** FEFO: дуусах хугацаа ойрыг нь түрүүлж авна; хугацаагүй, ижил бол түрүүлж ирснийг. `usableOn` өгвөл тэр өдөр хугацаа дууссаныг алгасна.
 * `last`: гал тогооноос буцаахад хамгийн шинийг нь. */
export function takeLots(lots: readonly Lot[], qty: number, usableOn: Day | null = null, last = false): { taken: Lot[]; left: Lot[] } {
  const key = (l: Lot) => l.expiry ?? (last ? '' : '9999')
  const sorted = [...lots].sort((a, b) => (last ? key(b).localeCompare(key(a)) : key(a).localeCompare(key(b))))
  const taken: Lot[] = [], left: Lot[] = []
  let need = qty
  for (const l of sorted) {
    const take = need <= EPS || (usableOn && l.expiry && l.expiry < usableOn) ? 0 : Math.min(l.qty, need)
    need -= take
    if (take > 0) taken.push({ ...l, qty: take })
    if (l.qty - take > EPS) left.push({ ...l, qty: l.qty - take })
  }
  return { taken, left }
}
export const lotsQty = (lots: readonly Lot[]) => lots.reduce((n, l) => n + l.qty, 0)
export const expiredQty = (line: { lots: readonly Lot[] }, today: Day) => lotsQty(line.lots.filter((l) => l.expiry && l.expiry < today))

/** Үлдэгдэл = хөдөлгөөний нийлбэр. Өртөг = жигнэсэн дундаж. */
export function stockOf(moves: readonly StockMove[]): Map<string, StockLine> {
  const hit = cache.get(moves)
  if (hit) return hit
  const out = new Map<string, StockLine>()
  for (const m of moves) {
    const line = out.get(m.ingredientId) ?? { qty: 0, lots: [], avgCost: 0 }
    if (m.qty > 0) {
      line.avgCost = (Math.max(0, line.qty) * line.avgCost + m.qty * m.unitCost) / (Math.max(0, line.qty) + m.qty)
      line.lots = [...line.lots, { qty: m.qty, expiry: m.expiry, madeDay: m.madeDay }]
    } else line.lots = takeLots(line.lots, -m.qty, m.type === 'issue' ? m.day : null).left
    line.qty = Math.abs(line.qty + m.qty) < EPS ? 0 : line.qty + m.qty
    out.set(m.ingredientId, line)
  }
  cache.set(moves, out)
  return out
}
export const stockLine = (s: AppState, id: string): StockLine => stockOf(s.moves).get(id) ?? { qty: 0, lots: [], avgCost: 0 }
export const usableQty = (line: StockLine, day: Day) => line.lots.reduce((n, l) => n + (l.expiry && l.expiry < day ? 0 : l.qty), 0)
export const moveCost = (s: AppState, m: Pick<StockMove, 'ingredientId' | 'qty' | 'unitCost'>) =>
  (m.qty / baseSize(need(s.ingredients.find((i) => i.id === m.ingredientId), 'Орц олдсонгүй').unit)) * m.unitCost

type Draft = Pick<StockMove, 'type' | 'ingredientId' | 'qty' | 'unitCost'> & Partial<Pick<StockMove, 'expiry' | 'madeDay' | 'slipId' | 'purchaseId' | 'reason'>>
export const move = (c: Ctx, m: Draft): StockMove =>
  ({ expiry: null, madeDay: null, orderId: null, slipId: null, purchaseId: null, reason: null, ...m, id: c.id(), at: c.now, day: c.today, by: c.userId })
const nameOf = (s: AppState, id: string) => need(s.ingredients.find((i) => i.id === id), 'Орц олдсонгүй').name

/** Дэлгэц граммаар бөөрөнхийлдөг: харагдсан үлдэгдлийг бүтнээр бичсэн бол бутархай нь үлдэхгүй */
export const wholeQty = (s: AppState, id: string, qty: number, have: number) =>
  have > 0 && Math.abs(qty - have) <= (s.ingredients.find((i) => i.id === id)?.unit === 'ш' ? 0.05 : 0.5) + EPS ? have : qty

export interface QtyLine { ingredientId: string; qty: number }
export const cleanLines = (s: AppState, lines: readonly QtyLine[]) => {
  for (const l of lines) nonNegative(l.qty, `«${nameOf(s, l.ingredientId)}»`)
  if (new Set(lines.map((l) => l.ingredientId)).size !== lines.length) fail('Нэг орц хоёр удаа орсон байна')
  const used = lines.filter((l) => l.qty > 0)
  if (!used.length) fail('Дор хаяж нэг мөрийн хэмжээ оруулна уу')
  return used
}

/** Доод, дээд үлдэгдэл. Дээд 0 бол автомат захиалгагүй. */
export const setStockLevels = (ingredientId: string, f: { min: number; max: number; supplierId: string | null }): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const i = need(s.ingredients.find((x) => x.id === ingredientId), 'Бараа олдсонгүй')
  nonNegative(f.min, 'Доод үлдэгдэл'); nonNegative(f.max, 'Дээд үлдэгдэл')
  if (f.max > 0 && f.max <= f.min) fail('Дээд үлдэгдэл доодоосоо их байна')
  if (f.max > 0 && f.min === 0) fail('Автомат захиалгад доод үлдэгдэл хэрэгтэй')
  if (f.supplierId && !s.suppliers.some((x) => x.id === f.supplierId)) fail('Нийлүүлэгч олдсонгүй')
  if (f.max > 0 && !f.supplierId) fail('Автомат захиалгад нийлүүлэгч сонгоно уу')
  const next = { ...i, minStock: f.min, maxStock: f.max, minDays: 0, maxDays: 0, supplierId: f.supplierId }
  return log({ ...s, ingredients: s.ingredients.map((x) => (x === i ? next : x)) }, c, `«${i.name}»: доод ${f.min}, дээд ${f.max || '–'} ${i.unit}`)
}
export const writeOff = (ingredientId: string, qty: number, reason: string): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  positive(qty, 'Хэмжээ')
  if (!reason.trim()) fail('Шалтгаан бичнэ үү')
  const line = stockLine(s, ingredientId), out = wholeQty(s, ingredientId, qty, line.qty)
  if (out > line.qty + EPS) fail('Үлдэгдлээс их байна')
  const m = move(c, { type: 'waste', ingredientId, qty: -out, unitCost: line.avgCost, reason: reason.trim() })
  return log({ ...s, moves: [...s.moves, m] }, c, `Акт: «${nameOf(s, ingredientId)}», ${reason.trim()}`)
}
/** Тооллого: дансны үлдэгдлийг тоолсонд тааруулж, зөрүүг бүртгэнэ. */
export const recordCount = (lines: readonly QtyLine[]): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  if (!lines.length) fail('Тоолсон орц алга')
  const rows = lines.map((l) => {
    nonNegative(l.qty, nameOf(s, l.ingredientId))
    return { ingredientId: l.ingredientId, book: stockLine(s, l.ingredientId).qty, counted: l.qty }
  })
  const moves = rows.filter((r) => Math.abs(r.counted - r.book) > EPS).map((r) => {
    const cost = stockLine(s, r.ingredientId).avgCost || s.ingredients.find((i) => i.id === r.ingredientId)!.pricePerBase
    return move(c, { type: 'count', ingredientId: r.ingredientId, qty: r.counted - r.book, unitCost: cost, reason: 'Тооллогын зөрүү' })
  })
  return log({ ...s, moves: [...s.moves, ...moves], counts: [...s.counts, { id: c.id(), day: c.today, by: c.userId, lines: rows }] }, c,
    `Тооллого: ${rows.length} орц, ${moves.length} зөрүүтэй`)
}
/** Анхны үлдэгдэл, худалдан авалт хоёулаа орлогоор орно */
export const receiptMove = (c: Ctx, ingredientId: string, qty: number, unitCost: number, expiry: Day | null, purchaseId: string | null, madeDay: Day | null = null) => {
  if (expiry && !isDay(expiry)) fail('Дуусах огноо буруу байна')
  if (madeDay && !isDay(madeDay)) fail('Үйлдвэрлэсэн огноо буруу байна')
  if (madeDay && madeDay > c.today) fail('Үйлдвэрлэсэн огноо ирээдүйд байна')
  if (madeDay && expiry && madeDay > expiry) fail('Үйлдвэрлэсэн огноо дуусах огнооноос хойш байна')
  return move(c, { type: 'receipt', ingredientId, qty, unitCost, expiry, madeDay, purchaseId })
}
