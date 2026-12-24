import { log, require } from './access'
import { baseSize } from './costing'
import type { Day } from './dates'
import { isDay } from './dates'
import { fail, need, nonNegative, positive } from './errors'
import { findOrder } from './production'
import type { AppState, Command, Ctx, StockMove } from './types'

export interface Lot { qty: number; expiry: Day | null }
export interface StockLine { qty: number; lots: Lot[]; avgCost: number }
const EPS = 1e-6
const cache = new WeakMap<readonly StockMove[], Map<string, StockLine>>()

/** Дуусах хугацаа ойрыг нь түрүүлж хэрэглэнэ. `usableOn` өгвөл тэр өдөр хугацаа дууссаныг алгасна. */
function consume(lots: Lot[], qty: number, usableOn: Day | null) {
  lots.sort((a, b) => (a.expiry ?? '9999').localeCompare(b.expiry ?? '9999'))
  let left = qty
  for (const l of lots) {
    if (left <= EPS) break
    if (usableOn && l.expiry && l.expiry < usableOn) continue
    const take = Math.min(l.qty, left)
    l.qty -= take
    left -= take
  }
  return lots.filter((l) => l.qty > EPS)
}

/** Үлдэгдэл = хөдөлгөөний нийлбэр. Өртөг = жигнэсэн дундаж. */
export function stockOf(moves: readonly StockMove[]): Map<string, StockLine> {
  const hit = cache.get(moves)
  if (hit) return hit
  const out = new Map<string, StockLine>()
  for (const m of moves) {
    const line = out.get(m.ingredientId) ?? { qty: 0, lots: [], avgCost: 0 }
    if (m.qty > 0) {
      line.avgCost = (Math.max(0, line.qty) * line.avgCost + m.qty * m.unitCost) / (Math.max(0, line.qty) + m.qty)
      line.lots.push({ qty: m.qty, expiry: m.expiry })
    } else line.lots = consume(line.lots, -m.qty, m.type === 'issue' ? m.day : null)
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

type Draft = Pick<StockMove, 'type' | 'ingredientId' | 'qty' | 'unitCost'> & Partial<Pick<StockMove, 'expiry' | 'orderId' | 'purchaseId' | 'reason'>>
export const move = (c: Ctx, m: Draft): StockMove =>
  ({ expiry: null, orderId: null, purchaseId: null, reason: null, ...m, id: c.id(), at: c.now, day: c.today, by: c.userId })
const nameOf = (s: AppState, id: string) => need(s.ingredients.find((i) => i.id === id), 'Орц олдсонгүй').name

export interface QtyLine { ingredientId: string; qty: number }
const cleanLines = (lines: readonly QtyLine[]) => {
  for (const l of lines) nonNegative(l.qty, 'Хэмжээ')
  if (new Set(lines.map((l) => l.ingredientId)).size !== lines.length) fail('Нэг орц хоёр удаа орсон байна')
  const used = lines.filter((l) => l.qty > 0)
  if (!used.length) fail('Дор хаяж нэг мөрийн хэмжээ оруулна уу')
  return used
}

/** Даалгаварт орц олгоно. Үлдэгдлээс их, хугацаа дууссаныг олгохгүй. */
export const issueToOrder = (orderId: string, lines: readonly QtyLine[]): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const o = findOrder(s, orderId)
  if (o.status === 'done' || o.status === 'cancelled') fail('Дууссан, цуцалсан даалгаварт орц олгохгүй')
  const moves = cleanLines(lines).map((l) => {
    const line = stockLine(s, l.ingredientId)
    if (l.qty > usableQty(line, c.today) + EPS) fail(`«${nameOf(s, l.ingredientId)}» хүрэлцэхгүй байна`)
    return move(c, { type: 'issue', ingredientId: l.ingredientId, qty: -l.qty, unitCost: line.avgCost, orderId })
  })
  return log({ ...s, moves: [...s.moves, ...moves] }, c, `Олголт: ${o.day} ${o.meal}, ${moves.length} орц`)
}
export const issuedFor = (s: AppState, orderId: string) => {
  const out = new Map<string, number>()
  for (const m of s.moves) if (m.orderId === orderId) out.set(m.ingredientId, (out.get(m.ingredientId) ?? 0) - m.qty)
  return out
}
/** Хэрэглээгүй орцыг буцаана. Олгосноос их байж болохгүй. */
export const returnFromOrder = (orderId: string, lines: readonly QtyLine[]): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const issued = issuedFor(s, orderId)
  const moves = cleanLines(lines).map((l) => {
    if (l.qty > (issued.get(l.ingredientId) ?? 0) + EPS) fail(`«${nameOf(s, l.ingredientId)}»: олгосноос их буцаахгүй`)
    const from = [...s.moves].reverse().find((m) => m.orderId === orderId && m.ingredientId === l.ingredientId && m.type === 'issue')!
    return move(c, { type: 'return', ingredientId: l.ingredientId, qty: l.qty, unitCost: from.unitCost, orderId })
  })
  return log({ ...s, moves: [...s.moves, ...moves] }, c, `Буцаалт: ${findOrder(s, orderId).day}, ${moves.length} орц`)
}
export const writeOff = (ingredientId: string, qty: number, reason: string): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  positive(qty, 'Хэмжээ')
  if (!reason.trim()) fail('Шалтгаан бичнэ үү')
  const line = stockLine(s, ingredientId)
  if (qty > line.qty + EPS) fail('Үлдэгдлээс их байна')
  const m = move(c, { type: 'waste', ingredientId, qty: -qty, unitCost: line.avgCost, reason: reason.trim() })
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
export const receiptMove = (c: Ctx, ingredientId: string, qty: number, unitCost: number, expiry: Day | null, purchaseId: string | null) => {
  if (expiry && !isDay(expiry)) fail('Дуусах огноо буруу байна')
  return move(c, { type: 'receipt', ingredientId, qty, unitCost, expiry, purchaseId })
}
