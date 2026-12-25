// Гал тогооны өөрийн үлдэгдэл: нярав олгоно → гал тогоо хүлээж авна → хоол эхлэхэд нормоор хасагдана. Өдөр бүр тоолдоггүй: данс зөрвөл хэрэг болсон үед нь «байгаа», «байхгүй» гэж засаж, 15 хоногт нэг бүрэн тоолно.
import { log, require } from './access'
import type { Day } from './dates'
import { fail, need, nonNegative, positive } from './errors'
import { cleanLines, lotsQty, move, stockLine, takeLots, tiny, usableQty, wholeQty, type QtyLine } from './stock'
import type { AppState, Command, Ctx, KitchenCount, KitchenMove, KitchenSlip, Lot, ProductionOrder } from './types'

const EPS = 1e-6
export interface KitchenLine { qty: number; avgCost: number; lots: Lot[] }
const cache = new WeakMap<readonly KitchenMove[], Map<string, KitchenLine>>()
/** Үлдэгдэл = хөдөлгөөний нийлбэр. Хасах гарвал хүлээж авалт бүртгээгүй гэсэн үг; дараагийн хоол эхлэхэд засагдана. */
export function kitchenOf(moves: readonly KitchenMove[]): Map<string, KitchenLine> {
  const hit = cache.get(moves)
  if (hit) return hit
  const out = new Map<string, KitchenLine>()
  for (const m of moves) {
    const line = out.get(m.ingredientId) ?? { qty: 0, avgCost: 0, lots: [] }
    // Нэмэгдсэн бүх хэмжээ үнэтэйгээ орно: «байгаа», тооллого, цөөн порцын засвар ч мөн
    if (m.qty > 0) {
      const had = Math.max(0, line.qty)
      line.avgCost = (had * line.avgCost + m.qty * m.unitCost) / (had + m.qty)
      line.lots = [...line.lots, { qty: m.qty, expiry: m.expiry, madeDay: m.madeDay }]
    } else line.lots = takeLots(line.lots, -m.qty, null, m.type === 'return').left
    line.qty = Math.abs(line.qty + m.qty) < EPS ? 0 : line.qty + m.qty
    // Данс хасах байснаас нэмэгдвэл багцын нийлбэр үлдэгдлээс хэтрэхгүй
    const over = lotsQty(line.lots) - Math.max(0, line.qty)
    if (over > EPS) line.lots = takeLots(line.lots, over).left
    out.set(m.ingredientId, line)
  }
  cache.set(moves, out)
  return out
}
export const kitchenLine = (s: AppState, id: string): KitchenLine => kitchenOf(s.kitchenMoves).get(id) ?? { qty: 0, avgCost: 0, lots: [] }
const nameOf = (s: AppState, id: string) => need(s.ingredients.find((i) => i.id === id), 'Бараа олдсонгүй').name

type Draft = Pick<KitchenMove, 'type' | 'ingredientId' | 'qty' | 'unitCost'> & Partial<Pick<KitchenMove, 'orderId' | 'reason' | 'expiry' | 'madeDay'>>
const kitchenMove = (c: Ctx, m: Draft): KitchenMove => ({ orderId: null, reason: null, expiry: null, madeDay: null, ...m, id: c.id(), at: c.now, day: c.today, by: c.userId })
const putSlip = (s: AppState, x: KitchenSlip): AppState => ({ ...s, kitchenSlips: s.kitchenSlips.map((y) => (y.id === x.id ? x : y)) })
const openSlip = (s: AppState, id: string) => {
  const x = need(s.kitchenSlips.find((y) => y.id === id), 'Олголт олдсонгүй')
  if (x.status !== 'sent') fail('Энэ олголтыг аль хэдийн хүлээж авсан эсвэл цуцалсан')
  return x
}

/** Олгосон ч гал тогоо хүлээж аваагүй */
export function onTheWay(s: AppState) {
  const coming = new Map<string, number>()
  for (const x of s.kitchenSlips) if (x.status === 'sent') for (const l of x.lines) coming.set(l.ingredientId, (coming.get(l.ingredientId) ?? 0) + l.qty)
  return coming
}
/** Орц бүрийн хэрэгцээ, гал тогоонд байгаа болон замд яваа хэмжээ. Хоолны нэр, жор хэрэггүй. */
export function kitchenNeed(s: AppState, from: Day, until: Day) {
  const required = new Map<string, number>()
  for (const o of s.orders) if (o.status === 'planned' && o.day >= from && o.day <= until) {
    for (const n of o.norm) required.set(n.ingredientId, (required.get(n.ingredientId) ?? 0) + n.gross * o.portions)
  }
  // Дутуу эхэлсэн хоолны орцыг нярав олготол жагсаалтад үлдээнэ
  for (const o of s.orders) if (o.status === 'started' && o.day >= from && o.day <= until) {
    for (const x of o.shortages) required.set(x.ingredientId, (required.get(x.ingredientId) ?? 0) + x.qty)
  }
  const coming = onTheWay(s)
  return s.ingredients.flatMap((ingredient) => {
    const need = required.get(ingredient.id)
    if (!need) return []
    const have = Math.max(0, kitchenLine(s, ingredient.id).qty), way = coming.get(ingredient.id) ?? 0
    const step = ingredient.unit === 'ш' ? 1 : 10
    return [{ ingredient, required: need, have, coming: way, give: Math.max(0, Math.ceil((need - have - way) / step - EPS) * step) }]
  })
}

/** Нярав олгоно. Агуулахаас тэр дор хасагдаж, гал тогоо хүлээж автал «замд» байна. */
export const sendToKitchen = (lines: readonly QtyLine[]): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const id = c.id()
  const rows = cleanLines(s, lines).map((l) => {
    const line = stockLine(s, l.ingredientId), usable = usableQty(line, c.today)
    if (l.qty > usable + EPS) fail(`«${nameOf(s, l.ingredientId)}» хүрэлцэхгүй байна`)
    // Багц бүр хугацаатайгаа явна: гал тогоонд, буцаж ирэхэд ч алдагдахгүй
    const lots = takeLots(line.lots, l.qty, c.today).taken
    return { ingredientId: l.ingredientId, qty: l.qty, unitCost: line.avgCost, expiry: lots[0]?.expiry ?? null, lots, received: null }
  })
  const slip: KitchenSlip = { id, at: c.now, day: c.today, lines: rows, status: 'sent', sentBy: c.userId, receivedBy: null, receivedAt: null, note: null }
  const moves = rows.map((l) => move(c, { type: 'issue', ingredientId: l.ingredientId, qty: -l.qty, unitCost: l.unitCost, slipId: id }))
  return log({ ...s, moves: [...s.moves, ...moves], kitchenSlips: [...s.kitchenSlips, slip] }, c, `Гал тогоонд олгов: ${rows.length} бараа`)
}
const lotsOf = (l: KitchenSlip['lines'][number]): Lot[] => (l.lots?.length ? l.lots : [{ qty: l.qty, expiry: l.expiry, madeDay: null }])
/** Хүлээж аваагүй хэсгийг багцаар нь буцаана */
const back = (c: Ctx, x: KitchenSlip, got: (l: KitchenSlip['lines'][number]) => number, reason: string) =>
  x.lines.flatMap((l) => takeLots(lotsOf(l), got(l)).left.map((lot) => move(c, { type: 'return', ingredientId: l.ingredientId, ...lot, unitCost: l.unitCost, slipId: x.id, reason })))

export const cancelSlip = (id: string): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const x = openSlip(s, id)
  return log(putSlip({ ...s, moves: [...s.moves, ...back(c, x, () => 0, 'Олголт цуцалсан')] }, { ...x, status: 'cancelled' }), c, `Гал тогооны олголт цуцлав: ${x.lines.length} бараа`)
}
/** `lines` null бол бүгдийг олгосон хэмжээгээр. Дутуу ирсэн зөрүү агуулахын дансанд буцна. */
export const acceptSlip = (id: string, lines: readonly QtyLine[] | null, note: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const x = openSlip(s, id)
  if (x.sentBy === c.userId) fail('Олгосон хүн өөрөө хүлээж авахгүй')
  const rows = x.lines.map((l) => {
    const received = lines ? need(lines.find((y) => y.ingredientId === l.ingredientId), 'Мөр дутуу байна').qty : l.qty
    nonNegative(received, nameOf(s, l.ingredientId))
    if (received > l.qty + EPS) fail(`«${nameOf(s, l.ingredientId)}»: олгосноос их байна. Няраваар нэмж олгуулна уу`)
    return { ...l, received }
  })
  const short = rows.filter((l) => l.qty - l.received > EPS).length
  if (short && !note.trim()) fail('Зөрүүтэй бол тайлбар бичнэ үү')
  const got = rows.flatMap((l) => takeLots(lotsOf(l), l.received).taken.map((lot) => kitchenMove(c, { type: 'receipt', ingredientId: l.ingredientId, ...lot, unitCost: l.unitCost })))
  const next: KitchenSlip = { ...x, lines: rows, status: 'received', receivedBy: c.userId, receivedAt: c.now, note: note.trim() || null }
  const missing = back(c, next, (l) => l.received!, 'Гал тогоонд дутуу очсон')
  return log(putSlip({ ...s, moves: missing.length ? [...s.moves, ...missing] : s.moves, kitchenMoves: got.length ? [...s.kitchenMoves, ...got] : s.kitchenMoves }, next), c,
    `Гал тогоо хүлээн авав: ${rows.length} бараа${short ? `, ${short} дутуу` : ''}`)
}

/** Хоолны нормд гал тогооны данс хүрэхгүй орц. Жигнэлтийн алдааг (10 г) тооцохгүй. */
export const shortagesOf = (s: AppState, o: ProductionOrder) => o.norm.flatMap((n) => {
  const qty = n.gross * o.portions - Math.max(0, kitchenLine(s, n.ingredientId).qty)
  return qty > tiny(s.ingredients.find((i) => i.id === n.ingredientId)?.unit ?? 'г') ? [{ ingredientId: n.ingredientId, qty }] : []
})
/** «Байгаа» гэж хэлэхэд дансыг гүйцээсэн хөдөлгөөн. Хоолны өртгөөс хасагдахгүй. */
const foundReason = 'Өмнөхөөс үлдсэн, бодитоор байсан'
export const isFound = (m: KitchenMove) => m.type === 'count' && m.reason === foundReason
export interface StartInput { present: string[]; missing: string[]; note: string }
/** Хоол эхлэхэд орцыг хасна. Дансаар дутуу орц бүрийг тогооч «бодитоор байгаа» эсвэл «байхгүй» гэж хэлсэн байна. */
export function takeForOrder(s: AppState, c: Ctx, o: ProductionOrder, f: StartInput) {
  const short = shortagesOf(s, o)
  const waiting = s.kitchenSlips.some((x) => x.status === 'sent' && x.lines.some((l) => short.some((y) => y.ingredientId === l.ingredientId)))
  if (waiting) fail('Дутуу орц агуулахаас ирсэн байна. Эхлээд хүлээж авна уу')
  if (short.some((x) => f.present.includes(x.ingredientId) === f.missing.includes(x.ingredientId))) fail('Дутуу орц бүрийг гал тогоонд байгаа эсэхийг тэмдэглэнэ үү')
  const shortages = short.filter((x) => f.missing.includes(x.ingredientId))
  if (shortages.length && !f.note.trim()) fail('Дутууг яаж шийдсэнээ бичнэ үү')
  const moves = o.norm.flatMap((n) => {
    const line = kitchenLine(s, n.ingredientId), want = n.gross * o.portions
    const base = { ingredientId: n.ingredientId, unitCost: line.avgCost || n.price }
    const gone = shortages.some((x) => x.ingredientId === n.ingredientId)
    // Байхгүй орцыг зарцуулсан гэж бүртгэхгүй: байгаа хэмжээг л хасна
    const used = gone ? Math.max(0, line.qty) : want
    // Өмнөхөөс үлдсэн нь бодитоор байсан: дансыг эхлээд гүйцээнэ
    const found = gone ? 0 : want - line.qty
    return [
      ...(found > EPS ? [kitchenMove(c, { ...base, type: 'count', qty: found, reason: foundReason })] : []),
      ...(used > EPS ? [kitchenMove(c, { ...base, type: 'use', qty: -used, orderId: o.id })] : []),
    ]
  })
  return { moves, shortages, shortNote: shortages.length ? f.note.trim() : null }
}

/** Төлөвлөснөөс олон (эерэг), цөөн (сөрөг) порц хийсний засвар. Байхгүй байсан орцод хамаарахгүй. */
export const useNorm = (s: AppState, c: Ctx, o: ProductionOrder, portions: number): KitchenMove[] =>
  portions === 0 ? [] : o.norm.filter((n) => !o.shortages.some((x) => x.ingredientId === n.ingredientId)).map((n) => kitchenMove(c, { type: 'use', ingredientId: n.ingredientId, qty: -n.gross * portions, unitCost: kitchenLine(s, n.ingredientId).avgCost || n.price, orderId: o.id }))

export const kitchenWriteOff = (ingredientId: string, qty: number, reason: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  positive(qty, 'Хэмжээ')
  if (!reason.trim()) fail('Шалтгаан бичнэ үү')
  const line = kitchenLine(s, ingredientId), out = wholeQty(s, ingredientId, qty, line.qty)
  if (out > line.qty + EPS) fail('Гал тогооны үлдэгдлээс их байна')
  const m = kitchenMove(c, { type: 'waste', ingredientId, qty: -out, unitCost: line.avgCost, reason: reason.trim() })
  return log({ ...s, kitchenMoves: [...s.kitchenMoves, m] }, c, `Гал тогооны акт: «${nameOf(s, ingredientId)}», ${reason.trim()}`)
}
/** Илүүдсэнийг нярав агуулахад буцааж авна */
export const returnToStock = (lines: readonly QtyLine[]): Command => (s, c) => {
  require(s, c, 'stock', 'edit')
  const rows = cleanLines(s, lines).map((l) => ({ ...l, qty: wholeQty(s, l.ingredientId, l.qty, kitchenLine(s, l.ingredientId).qty) }))
  for (const l of rows) if (l.qty > kitchenLine(s, l.ingredientId).qty + EPS) fail(`«${nameOf(s, l.ingredientId)}»: гал тогоонд байгаагаас их байна`)
  const cost = (id: string) => kitchenLine(s, id).avgCost
  return log({
    ...s, kitchenMoves: [...s.kitchenMoves, ...rows.map((l) => kitchenMove(c, { type: 'return', ingredientId: l.ingredientId, qty: -l.qty, unitCost: cost(l.ingredientId) }))],
    moves: [...s.moves, ...rows.flatMap((l) => takeLots(kitchenLine(s, l.ingredientId).lots, l.qty, null, true).taken.map((lot) => move(c, { type: 'return', ingredientId: l.ingredientId, ...lot, unitCost: cost(l.ingredientId), reason: 'Гал тогооноос' })))],
  }, c, `Гал тогооноос буцаав: ${rows.length} бараа`)
}

/** Дансаар байгаа ч гал тогоонд үнэндээ байхгүй. Нормоос илүү зарцуулсан гэж бүртгэж, хэрэгцээ няравт шинээр гарна. */
export const kitchenGone = (ingredientId: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const line = kitchenLine(s, ingredientId), name = nameOf(s, ingredientId)
  if (line.qty <= EPS) fail(`«${name}» дансаар ч байхгүй байна`)
  const m = kitchenMove(c, { type: 'count', ingredientId, qty: -line.qty, unitCost: line.avgCost, reason: 'Дансаар байсан ч гал тогоонд байхгүй' })
  return log({ ...s, kitchenMoves: [...s.kitchenMoves, m] }, c, `Гал тогоонд байхгүй: «${name}»`)
}
/** Сард 2 удаагийн тооллого. Зөрүү нь нормоос илүү, дутуу хэрэглэсэн хэмжээ. */
export const countEveryDays = 15
export const countKitchen = (lines: readonly QtyLine[]): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  if (!lines.length) fail('Тоолсон бараа алга')
  if (new Set(lines.map((l) => l.ingredientId)).size !== lines.length) fail('Нэг бараа хоёр удаа орсон байна')
  const rows = lines.map((l) => {
    nonNegative(l.qty, nameOf(s, l.ingredientId))
    return { ingredientId: l.ingredientId, book: kitchenLine(s, l.ingredientId).qty, counted: l.qty }
  })
  const moves = rows.filter((r) => Math.abs(r.counted - r.book) > EPS).map((r) => kitchenMove(c, {
    type: 'count', ingredientId: r.ingredientId, qty: r.counted - r.book, reason: 'Тооллогын зөрүү',
    unitCost: kitchenLine(s, r.ingredientId).avgCost || s.ingredients.find((i) => i.id === r.ingredientId)!.pricePerBase,
  }))
  const x: KitchenCount = { id: c.id(), at: c.now, day: c.today, by: c.userId, kind: 'day', lines: rows, acceptedBy: null, acceptedAt: null, checks: [], note: null }
  return log({ ...s, kitchenMoves: moves.length ? [...s.kitchenMoves, ...moves] : s.kitchenMoves, kitchenCounts: [...s.kitchenCounts, x] }, c, `Гал тогооны тооллого: ${rows.length} бараа, ${moves.length} зөрүүтэй`)
}
export const fullCounts = (s: AppState) => s.kitchenCounts.filter((x) => x.kind === 'day')

/** Дараагийн ээлж хүлээж аваагүй хамгийн сүүлийн хүлээлцэлт */
export const openHandover = (s: AppState) => { const x = s.kitchenCounts.filter((y) => y.kind === 'shift').at(-1); return x && !x.acceptedBy ? x : null }
export const acceptHandover = (id: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const x = openHandover(s)
  if (!x || x.id !== id) return fail('Энэ ээлжийг хүлээж авсан эсвэл дахин хүлээлгэсэн байна')
  if (x.by === c.userId) fail('Хүлээлгэсэн хүн өөрөө хүлээж авахгүй')
  return log({ ...s, kitchenCounts: s.kitchenCounts.map((y) => (y === x ? { ...x, acceptedBy: c.userId, acceptedAt: c.now } : y)) }, c, 'Гал тогооны ээлж хүлээн авав')
}
