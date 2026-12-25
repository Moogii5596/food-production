import { log, require } from './access'
import { addDays, isDay, type Day } from './dates'
import { fail, need, nonNegative, positive } from './errors'
import { cleanName } from './names'
import { withPrice } from './recipes'
import { kitchenNeed } from './kitchen'
import { stockLevels } from './reserve'
import { receiptMove } from './stock'
import { docKinds, type AppState, type CheckAnswer, type Command, type Ctx, type Ingredient, type PurchaseOrder, type Supplier, type DocKind, type SupplierDoc } from './types'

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

export interface DocInput { supplierId: string; purchaseId: string | null; kind: DocKind; note: string; fileIds: string[]; until: Day | null }
export const addSupplierDoc = (f: DocInput): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const supplier = need(s.suppliers.find((x) => x.id === f.supplierId), 'Нийлүүлэгч олдсонгүй')
  if (f.purchaseId && s.purchases.find((p) => p.id === f.purchaseId)?.supplierId !== f.supplierId) fail('Захиалга энэ нийлүүлэгчийнх биш')
  if (!f.fileIds.length) fail('Зураг эсвэл PDF оруулна уу')
  if (f.fileIds.length > 10) fail('Нэг бичигт 10 хүртэл хуудас оруулна')
  if (f.until && f.until < c.today) fail('Хүчинтэй хугацаа нь дууссан байна')
  const x: SupplierDoc = { ...f, id: c.id(), at: c.now, day: c.today, note: f.note.trim() || null, by: c.userId, removedDay: null, removedBy: null }
  return log({ ...s, supplierDocs: [...s.supplierDocs, x] }, c, `${supplier.name}: ${docKinds[f.kind].toLowerCase()} нэмэв`)
}
export const removeSupplierDoc = (id: string): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const x = need(s.supplierDocs.find((y) => y.id === id && !y.removedDay), 'Бичиг баримт олдсонгүй')
  return log({ ...s, supplierDocs: s.supplierDocs.map((y) => (y === x ? { ...x, removedDay: c.today, removedBy: c.userId } : y)) }, c, `Нийлүүлэгчийн бичгийг хүчингүй болгов: ${docKinds[x.kind].toLowerCase()}`)
}

export interface PurchaseInput { supplierId: string; dueDay: Day; lines: { ingredientId: string; qty: number; price: number }[] }
const blank = (s: AppState, c: Ctx, f: PurchaseInput, auto: boolean): PurchaseOrder => ({
  id: c.id(), no: `PO-${String(s.purchases.length + 1).padStart(4, '0')}`, supplierId: f.supplierId, dueDay: f.dueDay,
  lines: f.lines.map((l) => ({ ...l, received: null })), status: 'draft', createdBy: c.userId, approvedBy: null, receivedBy: null,
  receivedDay: null, qualityOk: null, receiveChecks: [], note: null, paidBy: null, auto,
})
export const createPurchase = (f: PurchaseInput): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  need(s.suppliers.find((x) => x.id === f.supplierId), 'Нийлүүлэгч сонгоно уу')
  if (!isDay(f.dueDay) || f.dueDay < c.today) fail('Ирэх огноо өнөөдрөөс өмнө байж болохгүй')
  if (!f.lines.length) fail('Дор хаяж нэг бараа нэмнэ үү')
  if (new Set(f.lines.map((l) => l.ingredientId)).size !== f.lines.length) fail('Нэг бараа хоёр удаа орсон байна')
  for (const l of f.lines) { need(s.ingredients.find((i) => i.id === l.ingredientId), 'Бараа сонгоно уу'); positive(l.qty, 'Хэмжээ'); positive(l.price, 'Үнэ') }
  const p = blank(s, c, f, false)
  return log({ ...s, purchases: [...s.purchases, p] }, c, `Захиалга ${p.no}: үүсгэв`)
}
/** `total`: батлагчийн харсан дүн. Автомат захиалга хооронд нь нэмэгдсэн бол батлахгүй. */
export const approvePurchase = (id: string, total: number): Command => (s, c) => {
  require(s, c, 'stock', 'approve')
  const p = find(s, id)
  if (p.status !== 'draft') fail('Энэ захиалга батлагдсан эсвэл хаагдсан')
  if (Math.abs(purchaseTotal(s, p) - total) > 1) fail('Захиалга дөнгөж сая өөрчлөгдсөн. Дүнг дахин шалгаад батална уу')
  return log(put(s, { ...p, status: 'approved', approvedBy: c.userId }), c, `Захиалга ${p.no}: батлав`)
}
export const cancelPurchase = (id: string): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const p = find(s, id)
  if (p.status !== 'draft' && p.status !== 'approved') fail('Хүлээн авсан захиалгыг цуцлахгүй')
  return log(put(s, { ...p, status: 'cancelled' }), c, `Захиалга ${p.no}: цуцлав`)
}
/** Бараа бүрд шалгах зүйл. Эх: А/406, 7.4. Дугаар нь бүртгэлд үлдэнэ. */
export const receiveChecks = [
  { id: 'rc-pack', text: 'Сав, баглаа бүтэн' },
  { id: 'rc-sense', text: 'Өнгө, үнэр, гадаад байдал хэвийн' },
  { id: 'rc-label', text: 'Шошго бүрэн, үйлдвэрлэсэн огноотой' },
  { id: 'rc-date', text: 'Хэрэглэх хугацаа дуусаагүй' },
  { id: 'rc-docs', text: 'Дагалдах бичиг, гэрчилгээтэй' },
]
/** `received`: орлогод авсан хэмжээ, буцаасныг оруулахгүй. Огноо заавал биш. */
export interface ReceiveInput { lines: { ingredientId: string; received: number; expiry: Day | null; madeDay: Day | null }[]; checks: CheckAnswer[]; note: string }
/** Жинд бага зэрэг илүү ирэхийг зөвшөөрнө. Түүнээс их нь батлагдаагүй бараа. */
export const maxOverReceive = 0.1
/** Баталсан хүн өөрөө хүлээж авахгүй. Ирсэн үнэ нь орцын шинэ үнэ болно. */
export const receivePurchase = (id: string, f: ReceiveInput): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const p = find(s, id)
  if (p.status !== 'approved') fail('Зөвхөн батлагдсан захиалгыг хүлээж авна')
  if (p.approvedBy === c.userId) fail('Захиалгыг баталсан хүн барааг хүлээж авахгүй')
  const lines = p.lines.map((l) => {
    const got = need(f.lines.find((x) => x.ingredientId === l.ingredientId), 'Мөр дутуу байна')
    const name = `«${need(s.ingredients.find((i) => i.id === l.ingredientId), 'Бараа олдсонгүй').name}»`
    nonNegative(got.received, name)
    if (got.received > l.qty * (1 + maxOverReceive) + 1e-6) fail(`${name}: захиалснаас ${maxOverReceive * 100}%-иас илүү байна. Хэмжээг шалгана уу, илүүг шинэ захиалгаар авна`)
    if (got.received > 0 && got.expiry && got.expiry < c.today) fail(`${name}: хугацаа дууссан барааг хүлээж авахгүй`)
    return { ...l, received: got.received }
  })
  const checks = receiveChecks.map(({ id }) => {
    const mine = f.checks.filter((x) => x.id === id)
    return { id, ok: mine.length === 1 ? mine[0]!.ok : fail('Хүлээн авах шалгалтыг бүрэн бөглөнө үү') }
  }), qualityOk = checks.every((x) => x.ok)
  const none = lines.every((l) => l.received === 0)
  if (none && qualityOk) fail('Юу ч ирээгүй бол захиалгыг цуцална уу')
  const complete = lines.every((l) => l.received >= l.qty)
  if ((!qualityOk || !complete) && !f.note.trim()) fail('Дутуу эсвэл чанарын асуудалтай бол тайлбар бичнэ үү')
  if (!qualityOk && complete) fail('Чанаргүй барааг орлогод авахгүй. Буцаасан хэмжээг хасна уу')
  const moves = lines.filter((l) => l.received > 0).map((l) => {
    const x = f.lines.find((y) => y.ingredientId === l.ingredientId)!
    return receiptMove(c, l.ingredientId, l.received, l.price, x.expiry, p.id, x.madeDay)
  })
  const price = new Map(lines.filter((l) => l.received > 0).map((l) => [l.ingredientId, l.price]))
  const ingredients = s.ingredients.map((i) => (price.has(i.id) ? withPrice(i, c.today, price.get(i.id)!) : i))
  const next = put({ ...s, ingredients, moves: [...s.moves, ...moves] },
    { ...p, lines, status: none ? 'cancelled' : 'received', receivedBy: c.userId, receivedDay: c.today, qualityOk, receiveChecks: checks, note: f.note.trim() || null })
  return log(next, c, `Захиалга ${p.no}: ${none ? 'чанаргүй тул бүгдийг буцаав' : `хүлээн авав${complete ? '' : ', дутуу'}`}`)
}
/** Төлдөг хүн нь баталсан, хүлээн авсан хүнээс өөр байна. */
export const payPurchase = (id: string): Command => (s, c) => {
  require(s, c, 'payment', 'approve')
  const p = find(s, id)
  if (p.status !== 'received') fail('Зөвхөн хүлээн авсан захиалгыг төлнө')
  if (p.approvedBy === c.userId || p.receivedBy === c.userId) fail('Баталсан эсвэл хүлээн авсан хүн төлбөрийг тэмдэглэхгүй')
  return log(put(s, { ...p, status: 'paid', paidBy: c.userId }), c, `Захиалга ${p.no}: төлсөн гэж тэмдэглэв`)
}

/** Захиалсан боловч ирээгүй */
function incoming(s: AppState) {
  const out = new Map<string, number>()
  for (const p of s.purchases) if (p.status === 'draft' || p.status === 'approved') for (const l of p.lines) out.set(l.ingredientId, (out.get(l.ingredientId) ?? 0) + l.qty)
  return out
}
const roundUp = (i: Ingredient, qty: number) => { const step = i.unit === 'ш' ? 10 : 1000; return Math.ceil(qty / step - 1e-9) * step }

/** Нөөцийн хоногтой бараа: доодоос буувал дээд хүртэл. Бусад нь:
 * захиалах санал = батлагдсан цэсэнд гал тогоонд дутах хэмжээ + доод (дээд байвал дээд) үлдэгдэл − ашиглаж болох үлдэгдэл − ирэх захиалга */
export function purchaseSuggestions(s: AppState, today: Day, until: Day) {
  const required = new Map(kitchenNeed(s, today, until).map((x) => [x.ingredient.id, Math.max(0, x.required - x.have - x.coming)]))
  const coming = incoming(s), levels = stockLevels(s, today)
  return s.ingredients.flatMap((ingredient) => {
    const { min, max, free } = levels.get(ingredient.id)!
    const have = free + (coming.get(ingredient.id) ?? 0)
    if (ingredient.maxDays) return have < min ? [{ ingredient, required: max, have, qty: roundUp(ingredient, max - have) }] : []
    const req = required.get(ingredient.id) ?? 0
    if (req + min - have <= 1e-6) return []
    return [{ ingredient, required: req, have, qty: roundUp(ingredient, req + Math.max(min, max) - have) }]
  })
}

/** Автомат захиалга: доод үлдэгдлээс буусан барааг дээд хүртэл. Нэг нийлүүлэгчийнх нэг ноорогт нэмэгдэнэ. Батлахыг хүн шийднэ. */
export function autoOrder(s: AppState, c: Ctx): AppState {
  const coming = incoming(s), levels = stockLevels(s, c.today)
  const lines = new Map<string, PurchaseInput['lines']>()
  for (const i of s.ingredients) {
    const { min, max, free } = levels.get(i.id)!
    if (!max || !i.supplierId) continue
    const have = free + (coming.get(i.id) ?? 0)
    if (have >= min) continue
    lines.set(i.supplierId, [...(lines.get(i.supplierId) ?? []), { ingredientId: i.id, qty: roundUp(i, max - have), price: i.pricePerBase }])
  }
  let next = s
  for (const [supplierId, add] of lines) {
    const old = next.purchases.find((p) => p.auto && p.status === 'draft' && p.supplierId === supplierId)
    if (old) {
      const merged = old.lines.map((l) => ({ ...l, qty: l.qty + (add.find((x) => x.ingredientId === l.ingredientId)?.qty ?? 0) }))
      const fresh = add.filter((x) => !old.lines.some((l) => l.ingredientId === x.ingredientId)).map((l) => ({ ...l, received: null }))
      next = log(put(next, { ...old, lines: [...merged, ...fresh] }), c, `Захиалга ${old.no}: автоматаар ${add.length} бараа нэмэв`)
    } else {
      const p = blank(next, c, { supplierId, dueDay: addDays(c.today, 1), lines: add }, true)
      next = log({ ...next, purchases: [...next.purchases, p] }, c, `Захиалга ${p.no}: автоматаар үүсэв, ${add.length} бараа`)
    }
  }
  return next
}
/** Үлдэгдэл бууж болох командын дараа автомат захиалгыг шалгана */
export const thenOrder = <A extends unknown[]>(make: (...a: A) => Command) => (...a: A): Command => (s, c) => autoOrder(make(...a)(s, c), c)
