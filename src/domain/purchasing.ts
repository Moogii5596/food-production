import { log, require } from './access'
import { isDay, type Day } from './dates'
import { fail, need, nonNegative, positive } from './errors'
import { cleanName } from './names'
import { withPrice } from './recipes'
import { issuedFor, receiptMove, stockLine, usableQty } from './stock'
import type { AppState, Command, PurchaseOrder, Supplier } from './types'

export const purchaseTotal = (s: AppState, p: PurchaseOrder, received = false) => p.lines.reduce((n, l) => {
  const unit = s.ingredients.find((i) => i.id === l.ingredientId)?.unit
  return n + ((received ? l.received ?? 0 : l.qty) / (unit === 'ш' ? 1 : 1000)) * l.price
}, 0)
const find = (s: AppState, id: string) => need(s.purchases.find((p) => p.id === id), 'Захиалга олдсонгүй')
const put = (s: AppState, p: PurchaseOrder): AppState => ({ ...s, purchases: s.purchases.map((x) => (x.id === p.id ? p : x)) })

export const saveSupplier = (id: string | null, f: Omit<Supplier, 'id'>): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const next: Supplier = { id: id ?? c.id(), name: cleanName(f.name) || fail('Нийлүүлэгчийн нэр оруулна уу'), phone: f.phone.trim() }
  const suppliers = id ? s.suppliers.map((x) => (x.id === id ? next : x)) : [...s.suppliers, next]
  return log({ ...s, suppliers }, c, `Нийлүүлэгч «${next.name}»`)
}

export interface PurchaseInput { supplierId: string; dueDay: Day; lines: { ingredientId: string; qty: number; price: number }[] }
export const createPurchase = (f: PurchaseInput): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  need(s.suppliers.find((x) => x.id === f.supplierId), 'Нийлүүлэгч сонгоно уу')
  if (!isDay(f.dueDay) || f.dueDay < c.today) fail('Ирэх огноо өнөөдрөөс өмнө байж болохгүй')
  if (!f.lines.length) fail('Дор хаяж нэг бараа нэмнэ үү')
  if (new Set(f.lines.map((l) => l.ingredientId)).size !== f.lines.length) fail('Нэг бараа хоёр удаа орсон байна')
  for (const l of f.lines) { need(s.ingredients.find((i) => i.id === l.ingredientId), 'Бараа сонгоно уу'); positive(l.qty, 'Хэмжээ'); positive(l.price, 'Үнэ') }
  const p: PurchaseOrder = {
    id: c.id(), no: `PO-${String(s.purchases.length + 1).padStart(4, '0')}`, supplierId: f.supplierId, dueDay: f.dueDay,
    lines: f.lines.map((l) => ({ ...l, received: null })), status: 'draft', createdBy: c.userId, approvedBy: null, receivedBy: null,
    receivedDay: null, qualityOk: null, note: null, paidBy: null,
  }
  return log({ ...s, purchases: [...s.purchases, p] }, c, `Захиалга ${p.no}: үүсгэв`)
}
export const approvePurchase = (id: string): Command => (s, c) => {
  require(s, c, 'stock', 'approve')
  const p = find(s, id)
  if (p.status !== 'draft') fail('Энэ захиалга батлагдсан эсвэл хаагдсан')
  return log(put(s, { ...p, status: 'approved', approvedBy: c.userId }), c, `Захиалга ${p.no}: батлав`)
}
export const cancelPurchase = (id: string): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const p = find(s, id)
  if (p.status !== 'draft' && p.status !== 'approved') fail('Хүлээн авсан захиалгыг цуцлахгүй')
  return log(put(s, { ...p, status: 'cancelled' }), c, `Захиалга ${p.no}: цуцлав`)
}
export interface ReceiveInput { lines: { ingredientId: string; received: number; expiry: Day | null }[]; qualityOk: boolean; note: string }
/** Баталсан хүн өөрөө хүлээж авахгүй. Ирсэн үнэ нь орцын шинэ үнэ болно. */
export const receivePurchase = (id: string, f: ReceiveInput): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const p = find(s, id)
  if (p.status !== 'approved') fail('Зөвхөн батлагдсан захиалгыг хүлээж авна')
  if (p.approvedBy === c.userId) fail('Захиалгыг баталсан хүн барааг хүлээж авахгүй')
  const lines = p.lines.map((l) => {
    const got = need(f.lines.find((x) => x.ingredientId === l.ingredientId), 'Мөр дутуу байна')
    nonNegative(got.received, 'Хүлээн авсан хэмжээ')
    if (got.received > 0 && got.expiry && got.expiry < c.today) fail('Хугацаа дууссан барааг хүлээж авахгүй')
    return { ...l, received: got.received }
  })
  if (lines.every((l) => l.received === 0)) fail('Юу ч ирээгүй бол захиалгыг цуцална уу')
  const complete = lines.every((l) => l.received >= l.qty)
  if ((!f.qualityOk || !complete) && !f.note.trim()) fail('Дутуу эсвэл чанарын асуудалтай бол тайлбар бичнэ үү')
  const moves = lines.filter((l) => l.received > 0).map((l) =>
    receiptMove(c, l.ingredientId, l.received, l.price, f.lines.find((x) => x.ingredientId === l.ingredientId)!.expiry, p.id))
  const price = new Map(lines.filter((l) => l.received > 0).map((l) => [l.ingredientId, l.price]))
  const ingredients = s.ingredients.map((i) => (price.has(i.id) ? withPrice(i, c.today, price.get(i.id)!) : i))
  const next = put({ ...s, ingredients, moves: [...s.moves, ...moves] },
    { ...p, lines, status: 'received', receivedBy: c.userId, receivedDay: c.today, qualityOk: f.qualityOk, note: f.note.trim() || null })
  return log(next, c, `Захиалга ${p.no}: хүлээн авав${complete ? '' : ', дутуу'}`)
}
/** Төлдөг хүн нь баталсан, хүлээн авсан хүнээс өөр байна. */
export const payPurchase = (id: string): Command => (s, c) => {
  require(s, c, 'payment', 'approve')
  const p = find(s, id)
  if (p.status !== 'received') fail('Зөвхөн хүлээн авсан захиалгыг төлнө')
  if (p.approvedBy === c.userId || p.receivedBy === c.userId) fail('Баталсан эсвэл хүлээн авсан хүн төлбөрийг тэмдэглэхгүй')
  return log(put(s, { ...p, status: 'paid', paidBy: c.userId }), c, `Захиалга ${p.no}: төлсөн гэж тэмдэглэв`)
}

/** Захиалах санал = хараахан олгоогүй даалгаврын хэрэгцээ + доод үлдэгдэл − ашиглаж болох үлдэгдэл − замд байгаа */
export function purchaseSuggestions(s: AppState, today: Day, until: Day) {
  const required = new Map<string, number>()
  for (const o of s.orders) {
    if (o.day < today || o.day > until || o.status === 'done' || o.status === 'cancelled') continue
    const issued = issuedFor(s, o.id)
    for (const n of o.norm) required.set(n.ingredientId, (required.get(n.ingredientId) ?? 0) + Math.max(0, n.gross * o.portions - (issued.get(n.ingredientId) ?? 0)))
  }
  const coming = new Map<string, number>()
  for (const p of s.purchases) if (p.status === 'draft' || p.status === 'approved') for (const l of p.lines) coming.set(l.ingredientId, (coming.get(l.ingredientId) ?? 0) + l.qty)
  return s.ingredients.flatMap((ingredient) => {
    const req = required.get(ingredient.id) ?? 0
    const have = usableQty(stockLine(s, ingredient.id), today) + (coming.get(ingredient.id) ?? 0)
    const short = req + ingredient.minStock - have
    const step = ingredient.unit === 'ш' ? 10 : 1000
    return short > 1e-6 ? [{ ingredient, required: req, have, qty: Math.ceil(short / step) * step }] : []
  })
}
