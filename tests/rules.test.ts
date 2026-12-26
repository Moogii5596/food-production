import { describe, expect, it } from 'vitest'
import { baseState } from '../src/data/base'
import { can, setAccess } from '../src/domain/access'
import { addDays, daysBetween, weekday, weekStart } from '../src/domain/dates'
import * as facility from '../src/domain/facility'
import * as hygiene from '../src/domain/hygiene'
import * as inspection from '../src/domain/inspection'
import * as kitchen from '../src/domain/kitchen'
import * as day from '../src/domain/kitchenDay'
import { approveMenu, reopenMenu, saveMenuItem } from '../src/domain/menu'
import { discardExpired, expiryRows } from '../src/domain/expiry'
import { assignOrder, checkQuality, finishOrder as finishOnly, logDishTemp, qualityOf, type FinishInput, startOrder as start } from '../src/domain/production'
import { approvePurchase, autoOrder, cancelPurchase, createPurchase, payPurchase, thenOrder, purchaseSuggestions, receiveChecks, receivePurchase } from '../src/domain/purchasing'
import { approvedRecipe, approveRecipe, saveIngredient, saveRecipeDraft } from '../src/domain/recipes'
import { alerts, dayResult, hygieneReport, normVsActual, dailyCost, planVsMade, summary, wasteReport } from '../src/domain/reports'
import { checkQuestions, checkScore, checkSections } from '../src/domain/selfcheck'
import { addEmployee, dismissEmployee, editEmployee, putPosition, recordHours, rehire, setShift } from '../src/domain/staffing'
import { receiptMove, recordCount, setStockLevels, stockLine, writeOff } from '../src/domain/stock'
import { setReserveDays, stockLevels } from '../src/domain/reserve'
import { quantity } from '../src/format'
import { redactor, redactState } from '../src/sync'
import * as tasks from '../src/domain/tasks'
import type { Ctx, Answer, AppState, Command, Recipe } from '../src/domain/types'

// 2026-12-21 = Даваа
const DAY = '2026-12-21'
const who = { manager: 'demo-2', chef: 'demo-3', lead: 'demo-4', cook: 'demo-6', cook2: 'demo-7', keeper: 'demo-11', hygiene: 'demo-12', accountant: 'demo-13' }
let n = 0
const ctx = (userId: string, today = DAY) => ({ userId, today, now: `${today}T04:00:00.000Z`, id: () => `t${++n}` })
const run = (s: AppState, user: string, ...cs: Command[]) => cs.reduce((x, c) => c(x, ctx(user)), s)

/** Нэг орц, нэг хоол: 100 г бохир мах, 10,000 ₮/кг */
function small(): AppState {
  const b = baseState(DAY)
  const recipe: Recipe = { ...b.recipes[0]!, id: 'TK-001', name: 'Туршилт', serve: 'hot', items: [{ ingredientId: 'a', netQty: 80 }] }
  const a = { ...b.ingredients[0]!, id: 'a', name: 'Мах', unit: 'г' as const, yieldRate: 0.8, pricePerBase: 10000, supplierId: 'sup-meat', prices: [{ day: DAY, price: 10000 }] }
  return { ...b, recipes: [recipe], ingredients: [a] }
}
const withStock = (s: AppState, qty: number, expiry: string | null = null, cost = 10000): AppState =>
  ({ ...s, moves: [...s.moves, receiptMove(ctx(who.keeper), 'a', qty, cost, expiry, null)] })
const planned = (s = small(), portions = 100) =>
  run(run(s, who.chef, saveMenuItem(DAY, { id: 'm1', day: DAY, meal: 'Өдөр', recipeId: 'TK-001', portions })), who.manager, approveMenu(DAY))
/** Дутууг «бодитоор байгаа» гэж хариулж эхлүүлнэ */
const yes = (step: day.DayStep) => day.dayChecks[step].map(({ id }) => ({ id, ok: true }))
/** Өдөр нээгдээгүй бол нээнэ */
const opened = (s: AppState, c: Ctx) => (day.activeDay(s) ? s : day.openDay(yes('open'), '')(s, c))
const startOrder = (id: string): Command => (s0, c) => { const s = opened(s0, c); return start(id, { present: kitchen.shortagesOf(s, s.orders.find((o) => o.id === id)!).map((x) => x.ingredientId), missing: [], note: '' })(s, c) }
/** Өглөөний ээлж: 06:00–15:00. Тестийн цаг 12:00 */
const onShift = (s: AppState, id: string, kind: 'morning' | 'evening' = 'morning', today = DAY): AppState => ({ ...s, shifts: [...s.shifts, { id: `sh-${id}`, employeeId: id, day: today, kind, workedHours: null }] })
const finish = { made: 100, served: 90, wasteReason: 'Хүн цөөн ирсэн' }
/** Чанарыг шалгаагүй бол эхлээд ахлах тогооч амсана */
const end = (id: string, f: FinishInput): Command => (s, c) => finishOnly(id, f)(qualityOf(s, id) ? s : checkQuality(id, true, '')(s, { ...c, userId: who.chef }), c)
/** Олгох хэмийг хэмжээд дуусгана */
const finishOrder = (id: string, f: FinishInput): Command => (s, c) => end(id, f)(logDishTemp(id, 70, '', 'photo')(s, c), c)

it('Даваа гараг 0', () => expect(weekday(DAY)).toBe(0))

describe('карт, цэс', () => {
  it('батлагдсан карт хэвээр, шинэ хувилбар үүснэ; хуучин даалгаврын норм өөрчлөгдөхгүй', () => {
    let s = planned()
    const order = s.orders[0]!
    expect(order.norm).toEqual([{ ingredientId: 'a', gross: 100, price: 10000 }])
    s = run(s, who.chef, saveRecipeDraft('TK-001', { ...s.recipes[0]!, items: [{ ingredientId: 'a', netQty: 160 }] }))
    expect(approvedRecipe(s, 'TK-001')!.version).toBe(1)
    s = run(s, who.chef, approveRecipe('TK-001'), saveIngredient('a', { ...s.ingredients[0]!, pricePerBase: 20000 }))
    expect(s.recipes.map((r) => [r.version, r.status])).toEqual([[1, 'archived'], [2, 'approved']])
    expect(s.recipes[0]!.items[0]!.netQty).toBe(80)
    expect(s.orders[0]).toEqual(order)
  })
  it('батлагдаагүй картыг цэсэнд оруулахгүй; батлагдсан цэсийг засахгүй', () => {
    const s = small()
    const draft = { ...s, recipes: [{ ...s.recipes[0]!, status: 'draft' as const }] }
    const add = saveMenuItem(DAY, { id: 'm', day: DAY, meal: 'Өдөр', recipeId: 'TK-001', portions: 10 })
    expect(() => run(draft, who.chef, add)).toThrow('батлагдсан карт')
    expect(() => run(planned(), who.chef, add)).toThrow('Батлагдсан цэс')
  })
  it('эрхгүй хүн батлахгүй', () => {
    const s = run(small(), who.chef, saveMenuItem(DAY, { id: 'm', day: DAY, meal: 'Өдөр', recipeId: 'TK-001', portions: 10 }))
    expect(() => run(s, who.chef, approveMenu(DAY))).toThrow('эрх алга')
  })
  it('цэсийг буцааж нээгээд дахин батлахад даалгавар давхардахгүй; эхэлсэн бол нээхгүй', () => {
    const s = run(planned(), who.manager, reopenMenu(DAY), approveMenu(DAY))
    expect(s.orders.map((o) => o.status)).toEqual(['cancelled', 'planned'])
    const started = run(s, who.lead, assignOrder(s.orders[1]!.id, who.cook), startOrder(s.orders[1]!.id))
    expect(() => run(started, who.manager, reopenMenu(DAY))).toThrow('эхэлсэн')
  })
})

describe('үйлдвэрлэл, агуулах', () => {
  const give = (qty: number) => kitchen.sendToKitchen([{ ingredientId: 'a', qty }])
  const take = (s: AppState, user = who.lead) => run(s, user, kitchen.acceptSlip(s.kitchenSlips.at(-1)!.id, null, ''))
  it('нярав хоол, жор харахгүй: зөвхөн барааны нийт хэмжээ', () => {
    const s = planned()
    for (const m of ['recipes', 'norms', 'menu', 'production', 'reports'] as const) expect(can(s, who.keeper, m, 'view')).toBe(false)
    expect(() => run(s, who.lead, assignOrder(s.orders[0]!.id, who.keeper))).toThrow('эрхгүй')
    const seen = redactState(s, redactor(s, who.keeper))
    expect([seen.recipes, seen.menus]).toEqual([[], []])
    expect(seen.orders[0]).toMatchObject({ recipeId: '', portions: 1, norm: [{ ingredientId: 'a', gross: 10000 }] })
    expect(kitchen.kitchenNeed(seen, DAY, DAY)).toEqual(kitchen.kitchenNeed(s, DAY, DAY))
    expect(kitchen.kitchenNeed(s, DAY, DAY)[0]).toMatchObject({ required: 10000, give: 10000 })
  })
  it('олгох → хүлээж авах → хийх → «байхгүй»: тайлан гар тооцоотой таарна', () => {
    let s = run(withStock(planned(), 20000), who.keeper, give(11000))
    const id = s.orders[0]!.id
    expect([stockLine(s, 'a').qty, kitchen.kitchenLine(s, 'a').qty]).toEqual([9000, 0])
    expect(kitchen.kitchenNeed(s, DAY, DAY)[0]!.give).toBe(0) // замд яваа
    s = take(s)
    expect(kitchen.kitchenLine(s, 'a').qty).toBe(11000)
    s = run(s, who.lead, assignOrder(id, who.cook))
    s = run(s, who.cook, startOrder(id))
    expect(kitchen.kitchenLine(s, 'a').qty).toBe(1000)
    s = run(s, who.cook, finishOrder(id, finish))
    expect(normVsActual(s, DAY, DAY).lines[0]).toMatchObject({ issued: 11000, norm: 10000, actual: 10000 })
    // Дансаар 1 кг үлдсэнээс 500 г-ыг буцааж, үлдсэн 500 г нь байхгүй
    s = run(s, who.keeper, kitchen.returnToStock([{ ingredientId: 'a', qty: 500 }]))
    expect([stockLine(s, 'a').qty, kitchen.kitchenLine(s, 'a').qty]).toEqual([9500, 500])
    expect(() => run(s, who.keeper, kitchen.kitchenGone('a'))).toThrow('эрх')
    s = run(s, who.cook, kitchen.kitchenGone('a'))
    expect(kitchen.kitchenLine(s, 'a').qty).toBe(0)
    expect(() => run(s, who.cook, kitchen.kitchenGone('a'))).toThrow('дансаар ч')
    // Норм 100 × 100 = 10 кг, бодит 10.5 кг: +5%, +5,000 ₮
    const r = normVsActual(s, DAY, DAY)
    expect(r.lines[0]).toMatchObject({ issued: 10500, norm: 10000, actual: 10500, diffCost: 5000 })
    expect(r.lines[0]!.percent).toBeCloseTo(5)
    // 105,000 ₮ × 1.03 ÷ 90
    expect(dailyCost(s, DAY, DAY)[0]!.perPortion).toBeCloseTo(108150 / 90)
    // 10 порц × 1,070 ₮
    expect(wasteReport(s, DAY, DAY)[0]).toMatchObject({ portions: 10 })
    expect(wasteReport(s, DAY, DAY)[0]!.cost).toBeCloseTo(10700)
    expect(() => run(s, who.keeper, kitchen.returnToStock([{ ingredientId: 'a', qty: 1 }]))).toThrow('байгаагаас их')
  })
  it('төлөвлөснөөс өөр тоотой хийвэл норм нь хийсэн порцоор', () => {
    let s = take(run(withStock(planned(), 20000), who.keeper, give(10000)))
    const id = s.orders[0]!.id
    s = run(s, who.lead, assignOrder(id, who.cook))
    s = run(s, who.cook, startOrder(id), finishOrder(id, { ...finish, made: 90, served: 90, wasteReason: '' }))
    expect(kitchen.kitchenLine(s, 'a').qty).toBeCloseTo(1000)
    expect(normVsActual(s, DAY, DAY).lines[0]!.diff).toBeCloseTo(0)
  })
  it('дутуу ирвэл тайлбар заавал, зөрүү агуулахад хугацаатайгаа буцна; олгосон хүн өөрөө авахгүй', () => {
    const exp = addDays(DAY, 3)
    const s = run(withStock(planned(), 10000, exp), who.keeper, give(6000))
    const id = s.kitchenSlips[0]!.id, short = [{ ingredientId: 'a', qty: 5000 }]
    expect(() => run(s, who.keeper, kitchen.acceptSlip(id, null, ''))).toThrow('эрх алга')
    const both = { ...s, access: { ...s.access, storekeeper: s.access['shift-lead']! } }
    expect(() => run(both, who.keeper, kitchen.acceptSlip(id, null, ''))).toThrow('өөрөө')
    expect(() => run(s, who.cook, kitchen.acceptSlip(id, short, ''))).toThrow('тайлбар')
    expect(() => run(s, who.cook, kitchen.acceptSlip(id, [{ ingredientId: 'a', qty: 7000 }], 'x'))).toThrow('олгосноос их')
    const ok = run(s, who.cook, kitchen.acceptSlip(id, short, '1 кг дутуу'))
    expect([stockLine(ok, 'a').qty, kitchen.kitchenLine(ok, 'a').qty]).toEqual([5000, 5000])
    expect(stockLine(ok, 'a').lots.every((l) => l.expiry === exp)).toBe(true)
    expect(() => take(ok)).toThrow('аль хэдийн')
    const cancelled = run(s, who.keeper, kitchen.cancelSlip(id))
    expect(stockLine(cancelled, 'a').qty).toBe(10000)
    expect(() => take(cancelled)).toThrow('цуцалсан')
  })
  it('дансаар дутуу: тогооч өөрөө шийднэ; байгаа бол үлдэгдэл засагдаж, байхгүй бол няравын жагсаалтад үлдэнэ', () => {
    let s = run(withStock(planned(), 20000), who.keeper, give(6000))
    const id = s.orders[0]!.id
    s = run(s, who.lead, assignOrder(id, who.cook))
    expect(() => run(s, who.cook, start(id, { present: ['a'], missing: [], note: '' }))).toThrow('нээлт')
    s = run(s, who.cook, opened)
    expect(() => run(s, who.cook, start(id, { present: ['a'], missing: [], note: '' }))).toThrow('хүлээж авна уу')
    s = take(s)
    s = run(s, who.cook, opened)
    expect(kitchen.shortagesOf(s, s.orders[0]!)).toEqual([{ ingredientId: 'a', qty: 4000 }])
    expect(() => run(s, who.cook, start(id, { present: [], missing: [], note: '' }))).toThrow('тэмдэглэнэ')
    expect(() => run(s, who.cook, start(id, { present: [], missing: ['a'], note: ' ' }))).toThrow('шийдсэнээ')

    const there = run(s, who.cook, start(id, { present: ['a'], missing: [], note: '' }), finishOrder(id, finish))
    expect(kitchen.kitchenLine(there, 'a').qty).toBe(0)
    expect(there.kitchenMoves.slice(-2).map((m) => [m.type, m.qty])).toEqual([['count', 4000], ['use', -10000]])
    expect(normVsActual(there, DAY, DAY).lines[0]).toMatchObject({ norm: 10000, actual: 6000 })

    let gone = run(s, who.cook, start(id, { present: [], missing: ['a'], note: 'Тахиагаар орлуулсан' }))
    expect(gone.orders[0]).toMatchObject({ shortages: [{ ingredientId: 'a', qty: 4000 }], shortNote: 'Тахиагаар орлуулсан' })
    expect(kitchen.kitchenLine(gone, 'a').qty).toBe(0)
    expect(kitchen.kitchenNeed(gone, DAY, DAY)[0]!.give).toBe(4000)
    const seen = redactState(gone, redactor(gone, who.keeper))
    expect(seen.orders[0]!.shortNote).toBeNull()
    expect(alerts(seen, DAY).some((x) => x.module === 'stock' && x.text === 'Гал тогоонд дутсан: Мах')).toBe(true)
    gone = take(run(gone, who.keeper, give(4000)))
    expect(kitchen.kitchenNeed(gone, DAY, DAY)[0]!.give).toBe(0)
  })
  it('өдөр: нээлт → ээлж → хаалт; дүн нь тухайн өдрийн үйлдвэрлэл, зарцуулалт', () => {
    let s = take(run(withStock(planned(), 20000), who.keeper, give(11000)))
    const id = s.orders[0]!.id
    expect(() => run(s, who.cook, day.closeDay(yes('close'), ''))).toThrow('нээлт')
    expect(() => run(s, who.cook, day.openDay(yes('open').slice(1), ''))).toThrow('бүрэн')
    expect(() => run(s, who.cook, day.openDay(yes('open').map((x, i) => ({ ...x, ok: i > 0 })), ''))).toThrow('тайлбар')
    expect(() => run(s, who.keeper, day.openDay(yes('open'), ''))).toThrow('эрх')
    s = run(s, who.cook, day.openDay(yes('open'), ''))
    expect(() => run(s, who.cook2, day.openDay(yes('open'), ''))).toThrow('аль хэдийн')
    expect(() => run(s, who.cook, day.handOver([], ''))).toThrow('бүрэн')
    s = run(s, who.lead, assignOrder(id, who.cook))
    s = run(s, who.cook, startOrder(id), day.handOver(yes('shift'), 'Плита 2 удаан халж байна'))
    expect(day.closeBlockers(s)).toHaveLength(2)
    expect(() => run(s, who.cook2, day.closeDay(yes('close'), ''))).toThrow('Дуусгаагүй')
    s = run(s, who.cook, finishOrder(id, finish))
    expect(() => run(s, who.cook2, day.closeDay(yes('close'), ''))).toThrow('хүлээж аваагүй')
    s = run(s, who.cook2, kitchen.acceptHandover(s.kitchenCounts[0]!.id))
    // Шөнө дундаас хойш хаасан ч өмнөх өдөрт бүртгэгдэнэ
    const next = addDays(DAY, 1)
    expect(() => day.openDay(yes('open'), '')(s, ctx(who.lead, next))).toThrow(`${DAY}-ны өдрийн хаалт`)
    expect(alerts(s, next).some((x) => x.text === `${DAY}-ны өдрийн хаалт хийгдээгүй`)).toBe(true)
    s = day.closeDay(yes('close'), '')(s, ctx(who.cook2, next))
    const r = dayResult(s, DAY)
    expect(r).toMatchObject({ planned: 100, made: 100, served: 90, wasted: 10, finished: 1 })
    // Тооллогогүй: зарцуулалт нормоор, авсан нь хажууд нь
    expect(r.usage[0]).toMatchObject({ issued: 11000, norm: 10000, actual: 10000 })
    expect(r.cost).toBeCloseTo(103000)
    expect(dayResult(s, next).cost).toBe(0)
    expect(day.openDay(yes('open'), '')(s, ctx(who.lead, next)).kitchenDays).toHaveLength(2)
  })
  it('хаалт: хийгээгүй хоол шалтгаантай цуцлагдаж, төлөвлөгөөнд үлдэнэ; дахин нээхэд тайлбар заавал', () => {
    let s = take(run(withStock(planned(), 20000), who.keeper, give(10000)))
    s = run(s, who.cook, day.openDay(yes('open'), ''))
    expect(() => run(s, who.cook, day.closeDay(yes('close'), ''))).toThrow('шалтгаан')
    s = run(s, who.cook, day.closeDay(yes('close'), 'Цахилгаан тасарсан'))
    expect(s.orders[0]).toMatchObject({ status: 'cancelled', shortNote: 'Цахилгаан тасарсан' })
    expect(dayResult(s, DAY)).toMatchObject({ planned: 100, made: 0, cost: 0 })
    expect(() => run(s, who.cook, day.openDay(yes('open'), ''))).toThrow('дахин нээж')
    expect(run(s, who.cook, day.openDay(yes('open'), 'Цахилгаан ирсэн')).kitchenDays).toHaveLength(2)
  })
  it('дансаар үлдсэн нь байхгүй бол няравт шинээр хэрэгцээ гарна', () => {
    let s = take(run(withStock(planned(), 20000), who.keeper, give(10000)))
    expect(kitchen.kitchenNeed(s, DAY, DAY)[0]!.give).toBe(0)
    s = run(s, who.cook, kitchen.kitchenGone('a'))
    expect(kitchen.kitchenNeed(s, DAY, DAY)[0]!.give).toBe(10000)
  })
  it('15 хоногийн тооллого: сануулга, зөрүү, шалгах хоол; ээлжийн хүлээлцэлтийг дарахгүй', () => {
    let s = take(run(withStock(planned(), 20000), who.keeper, give(11000)))
    const id = s.orders[0]!.id, later = addDays(DAY, 15)
    s = run(s, who.lead, assignOrder(id, who.cook))
    s = run(s, who.cook, startOrder(id), finishOrder(id, finish), day.handOver(yes('shift'), ''))
    const due = (x: AppState, on: string) => alerts(x, on).filter((y) => y.href === '#kitchen-count').length
    expect([due(s, addDays(DAY, 14)), due(s, later)]).toEqual([0, 1])
    expect(() => run(s, who.cook, kitchen.countKitchen([]))).toThrow('алга')
    expect(() => run(s, who.keeper, kitchen.countKitchen([{ ingredientId: 'a', qty: 200 }]))).toThrow('эрх')
    s = run(s, who.cook, kitchen.countKitchen([{ ingredientId: 'a', qty: 200 }]))
    expect(kitchen.openHandover(s)).not.toBeNull()
    expect(kitchen.kitchenLine(s, 'a').qty).toBe(200)
    expect(due(s, addDays(DAY, 14))).toBe(0)
    const r = normVsActual(s, DAY, DAY)
    expect(r.lines[0]).toMatchObject({ issued: 11000, norm: 10000, actual: 10800 })
    expect(r.dishes('a')).toHaveLength(1)
  })
  it('нээгдмэгц няравт олгох бараа яаралтай болно', () => {
    const s = run(planned(), who.cook, day.openDay(yes('open'), ''))
    expect(alerts(s, DAY).find((x) => x.text.startsWith('Гал тогоо нээгдсэн'))).toMatchObject({ level: 'high', module: 'stock' })
  })
  it('ээлж: хүлээлгэсэн хүн биш, дараагийн хүн хүлээж авна', () => {
    let s = take(run(withStock(small(), 5000), who.keeper, give(1000)))
    s = run(s, who.cook, opened, day.handOver(yes('shift'), ''))
    const id = kitchen.openHandover(s)!.id
    expect(() => run(s, who.cook, kitchen.acceptHandover(id))).toThrow('өөрөө')
    s = run(s, who.cook2, kitchen.acceptHandover(id))
    expect(kitchen.openHandover(s)).toBeNull()
    expect(s.kitchenCounts[0]!.acceptedBy).toBe(who.cook2)
    expect(() => run(s, who.cook, kitchen.kitchenWriteOff('a', 1001, 'Асгарсан'))).toThrow('үлдэгдлээс их')
  })
  it('үлдэгдлээс их, хугацаа дууссан барааг олгохгүй', () => {
    const s = planned()
    expect(() => run(withStock(s, 5000), who.keeper, give(6000))).toThrow('хүрэлцэхгүй')
    expect(() => run(withStock(s, 9000, addDays(DAY, -1)), who.keeper, give(6000))).toThrow('хүрэлцэхгүй')
    expect(stockLine(run(withStock(s, 9000, DAY), who.keeper, give(6000)), 'a').qty).toBe(3000)
    const counted = run(withStock(s, 9500), who.keeper, recordCount([{ ingredientId: 'a', qty: 9000 }]))
    expect(stockLine(counted, 'a').qty).toBe(9000)
  })
  it('хугацаа ойрыг түрүүлж; өртөг жигнэсэн дундаж', () => {
    const s = withStock(withStock(small(), 1000, addDays(DAY, 9), 10000), 3000, addDays(DAY, 2), 20000)
    expect(stockLine(s, 'a').avgCost).toBe(17500)
    const after = run(s, who.keeper, writeOff('a', 3000, 'Гэмтсэн'))
    expect(stockLine(after, 'a').lots).toEqual([{ qty: 1000, expiry: addDays(DAY, 9), madeDay: null }])
    expect(() => run(s, who.keeper, writeOff('a', 4001, 'Гэмтсэн'))).toThrow('Үлдэгдлээс')
  })
  it('FEFO: багц бүр хугацаатайгаа гал тогоонд очиж, буцаж ирнэ', () => {
    const near = addDays(DAY, 2), far = addDays(DAY, 9)
    let s = withStock(withStock(withStock(planned(), 2000, null), 4000, far), 3000, near)
    s = run(s, who.keeper, give(8000))
    expect(s.kitchenSlips[0]!.lines[0]!.lots!.map((l) => [l.qty, l.expiry])).toEqual([[3000, near], [4000, far], [1000, null]])
    // 2 кг дутуу очсон: хамгийн сүүлд гарах ёстой нь буцна
    s = run(s, who.cook, kitchen.acceptSlip(s.kitchenSlips[0]!.id, [{ ingredientId: 'a', qty: 6000 }], 'Дутуу'))
    const kitchenLots = (x: AppState) => kitchen.kitchenLine(x, 'a').lots.map((l) => [l.qty, l.expiry])
    expect(kitchenLots(s)).toEqual([[3000, near], [3000, far]])
    expect([stockLine(s, 'a').qty, stockLine(s, 'a').lots.filter((l) => l.expiry === far).reduce((n, l) => n + l.qty, 0)]).toEqual([3000, 1000])
    const back = run(s, who.keeper, kitchen.returnToStock([{ ingredientId: 'a', qty: 1000 }]))
    expect(kitchenLots(back)).toEqual([[2000, far], [3000, near]])
    // Дууссаныг нэг товшилтоор, зөвхөн дууссаныг
    const later = addDays(DAY, 3), c = { ...ctx(who.cook), today: later }
    const clean = discardExpired('kitchen', 'a')(s, c)
    expect(kitchenLots(clean)).toEqual([[3000, far]])
    expect(expiryRows(s, later).find((r) => r.place === 'kitchen')).toMatchObject({ left: -1, qty: 3000 })
    expect(() => discardExpired('kitchen', 'a')(clean, c)).toThrow('алга')
    expect(alerts(s, later).some((a) => a.href === '#kitchen-stock' && a.level === 'high')).toBe(true)
  })
  it('гал тогоонд хугацаа дууссан орцтой хоолыг эхлүүлэхгүй', () => {
    let s = planned()
    const o = s.orders[0]!
    s = { ...s, kitchenMoves: [{ id: 'k', at: '', day: DAY, type: 'receipt', ingredientId: 'a', qty: 20000, unitCost: 1, expiry: addDays(DAY, -1), madeDay: null, orderId: null, reason: null, by: who.cook }] }
    s = run(s, who.lead, assignOrder(o.id, who.cook))
    expect(() => run(s, who.cook, startOrder(o.id))).toThrow('хугацаа дууссан')
  })
  it('үйлдвэрлэсэн, дуусах огноо заавал биш ч буруу байж болохгүй', () => {
    const got = (made: string | null, exp: string | null) => receiptMove(ctx(who.keeper), 'a', 1, 1, exp, null, made)
    expect(got(null, null)).toMatchObject({ expiry: null, madeDay: null })
    expect(() => got(addDays(DAY, 1), null)).toThrow('ирээдүйд')
    expect(() => got(DAY, addDays(DAY, -1))).toThrow('хойш')
  })
  it('тогооч зөвхөн өөрийнхөө даалгаврыг; хэм, хаягдлын шалтгаан заавал', () => {
    let s = planned()
    const id = s.orders[0]!.id
    s = run(s, who.lead, assignOrder(id, who.cook))
    expect(() => run(s, who.cook2, startOrder(id))).toThrow('өөрт оноосон')
    s = run(s, who.cook, startOrder(id))
    expect(() => run(s, who.cook, finishOrder(id, { ...finish, wasteReason: '' }))).toThrow('шалтгаан')
    expect(() => run(s, who.cook, finishOrder(id, { ...finish, served: 101 }))).toThrow('их байж болохгүй')
    expect(() => run(s, who.cook, end(id, finish))).toThrow('хэмжиж')
    expect(run(s, who.cook, finishOnly(id, { made: 100, served: 0, wasteReason: 'Бусад' })).orders[0]!.serveTemp).toBeNull()
  })
  it('хоолны хэм: хэдэн ч удаа; нормоос гадуур бол арга хэмжээ заавал; хамгийн муу нь үлдэнэ', () => {
    let s = planned()
    const id = s.orders[0]!.id, off = (x: AppState) => alerts(x, DAY).some((a) => a.text.includes('хэм нормоос гадуур'))
    s = run(s, who.lead, assignOrder(id, who.cook))
    expect(() => run(s, who.cook, logDishTemp(id, 70, '', 'photo'))).toThrow('Хийж байгаа')
    s = run(s, who.cook, startOrder(id))
    expect(() => run(s, who.keeper, logDishTemp(id, 70, '', 'photo'))).toThrow('эрх алга')
    expect(() => run(s, who.accountant, logDishTemp(id, 70, '', 'photo'))).toThrow('эрх алга')
    expect(() => run(s, who.cook, logDishTemp(id, 64.9, '', 'photo'))).toThrow('65')
    expect(() => run(s, who.cook, logDishTemp(id, NaN, '', 'photo'))).toThrow('буруу')
    expect(() => run(s, who.cook, logDishTemp(id, 70, '', ''))).toThrow('зургийг')
    s = run(s, who.cook, logDishTemp(id, 60, 'Дахин халаасан', 'photo'))
    expect(off(s)).toBe(true)
    s = run(s, who.lead, logDishTemp(id, 80, '', 'photo'))
    expect(off(s)).toBe(false)
    // Няравт хоолтой холбоотой бүртгэл очихгүй
    expect(redactState(s, redactor(s, who.keeper)).dishTemps).toEqual([])
    s = run(s, who.cook, end(id, finish))
    expect(s.orders[0]).toMatchObject({ serveTemp: 60, tempAction: 'Дахин халаасан' })
    expect(hygieneReport(s, DAY, DAY, DAY).find((r) => r.name === 'Олгох хэм нормт')).toMatchObject({ due: 1, done: 0 })
    expect(() => run(s, who.cook, logDishTemp(id, 70, '', 'photo'))).toThrow('Хийж байгаа')
    const cold = { ...planned(), recipes: [{ ...small().recipes[0]!, serve: 'cold' as const }] }, cid = cold.orders[0]!.id
    const c = run(run(cold, who.lead, assignOrder(cid, who.cook)), who.cook, startOrder(cid))
    expect(() => run(c, who.cook, logDishTemp(cid, 4.1, '', 'photo'))).toThrow('4°C')
    expect(run(c, who.cook, logDishTemp(cid, 2, '', 'photo'), logDishTemp(cid, 4, '', 'photo'), end(cid, finish)).orders[0]!.serveTemp).toBe(4)
  })
})

describe('илэрсэн алдаа дахихгүй', () => {
  const begin = (s = withStock(planned(), 20000)) => run(run(s, who.lead, assignOrder(s.orders[0]!.id, who.cook)), who.cook, startOrder(s.orders[0]!.id))
  const give = (s: AppState, qty: number) => { const x = run(s, who.keeper, kitchen.sendToKitchen([{ ingredientId: 'a', qty }])); return run(x, who.lead, kitchen.acceptSlip(x.kitchenSlips.at(-1)!.id, null, '')) }
  it('#1 «байгаа» орцын үнэ хоолны өртөгт орно', () => {
    let s = begin()
    s = run(s, who.cook, finishOrder(s.orders[0]!.id, finish))
    // 10 кг × 10,000 ₮ × 1.03
    expect(dailyCost(s, DAY, DAY)[0]!.cost).toBeCloseTo(103000)
    expect(summary(s, DAY, DAY, DAY).cost).toBeCloseTo(103000)
  })
  it('#2 «байгаа», тооллогоор нэмэгдсэн орц гал тогоо, агуулахын дундаж үнийг буулгахгүй', () => {
    let s = begin()
    s = run(s, who.cook, finishOrder(s.orders[0]!.id, { ...finish, made: 50, served: 50, wasteReason: '' }))
    expect(kitchen.kitchenLine(s, 'a')).toMatchObject({ qty: 5000, avgCost: 10000 })
    expect(kitchen.kitchenLine(give(s, 5000), 'a').avgCost).toBeCloseTo(10000)
    expect(stockLine(run(s, who.keeper, kitchen.returnToStock([{ ingredientId: 'a', qty: 5000 }])), 'a').avgCost).toBeCloseTo(10000)
    expect(kitchen.kitchenLine(run(small(), who.cook, kitchen.countKitchen([{ ingredientId: 'a', qty: 100 }])), 'a').avgCost).toBe(10000)
  })
  it('#3 порц гараагүй өдрийн алдагдал нийт өртөгт орно', () => {
    const s = run(give(withStock(small(), 20000), 5000), who.cook, kitchen.kitchenGone('a'))
    expect(dailyCost(s, DAY, DAY)).toMatchObject([{ served: 0, perPortion: null }])
    expect(summary(s, DAY, DAY, DAY).cost).toBeCloseTo(51500)
    expect(dayResult(s, DAY).cost).toBeCloseTo(51500)
    expect(dailyCost(small(), DAY, DAY)).toEqual([])
  })
  it('#4 харагдсан хэмжээг бичихэд бүтнээр актлагдана', () => {
    for (const q of [1234, 1236, 1236.4, 999.96]) {
      const shown = quantity(q, 'г'), typed = parseFloat(shown.replace(',', '')) * (shown.endsWith('кг') ? 1000 : 1)
      expect(stockLine(run(withStock(small(), q), who.keeper, writeOff('a', typed, 'Гэмтсэн')), 'a')).toMatchObject({ qty: 0, lots: [] })
      expect(kitchen.kitchenLine(run(give(withStock(small(), q), q), who.cook, kitchen.kitchenWriteOff('a', typed, 'Гэмтсэн')), 'a').qty).toBe(0)
    }
    expect(() => run(withStock(small(), 1236), who.keeper, writeOff('a', 1240, 'Гэмтсэн'))).toThrow('их байна')
  })
  it('#6 үйлдвэрлэлийн эрхгүй болсон хүний эхлээгүй хоол чөлөөлөгдөнө', () => {
    const s0 = planned(), s = run(s0, who.lead, assignOrder(s0.orders[0]!.id, who.cook))
    const e = s.employees.find((x) => x.id === who.cook)!
    const edit = (f: object) => run(s, who.manager, editEmployee(who.cook, { employeeCode: e.employeeCode, lastName: '', firstName: 'А', positionId: e.positionId, phone: '', extraPhones: '', email: e.email ?? '', status: 'ACTIVE', ...f }))
    expect(edit({}).orders[0]!.assigneeId).toBe(who.cook)
    expect(edit({ positionId: 'storekeeper' }).orders[0]!.assigneeId).toBeNull()
    const off = edit({ status: 'INACTIVE' })
    expect(off.orders[0]!.assigneeId).toBeNull()
    expect(alerts(off, DAY).some((x) => x.text.includes('хариуцагчгүй'))).toBe(true)
  })
  it('#7 эрүүл ахуйн хувь няравт ижил', () => {
    let s = begin()
    const id = s.orders[0]!.id
    s = run(run(s, who.lead, checkQuality(id, true, 'Сайн')), who.cook, finishOrder(id, finish))
    expect(hygieneReport(redactState(s, redactor(s, who.keeper)), DAY, DAY, DAY)).toEqual(hygieneReport(s, DAY, DAY, DAY))
  })
  it('#8 дахин авахад байгаа бүртгэлийн дугаар давхцахгүй', () => {
    const s = run(small(), who.manager, dismissEmployee(who.cook, { date: DAY, reason: 'RESIGNED', note: '' }))
    expect(() => run(s, who.manager, rehire(who.cook, who.manager, ''))).toThrow('давхцаж')
  })
  it('#9 хариуцагч эхэлсэн хоолоо өөрөө шилжүүлэхгүй; өөр ахлах болно', () => {
    let s = withStock(planned(), 20000)
    const id = s.orders[0]!.id
    s = run(s, who.lead, assignOrder(id, who.lead), startOrder(id))
    expect(() => run(s, who.lead, assignOrder(id, who.cook))).toThrow('шилжүүлэхгүй')
    expect(() => run(s, who.lead, assignOrder(id, null))).toThrow('шилжүүлэхгүй')
    expect(run(s, who.chef, assignOrder(id, who.cook)).orders[0]!.assigneeId).toBe(who.cook)
  })
  it('#10 хаасан өдрийн цэсийг дахин батлахад порц давхар тоологдохгүй', () => {
    const close = (s: AppState) => run(s, who.lead, day.openDay(yes('open'), 'дахин'), day.closeDay(yes('close'), 'Хий тасарсан'))
    const again = run(close(planned()), who.manager, reopenMenu(DAY), approveMenu(DAY))
    expect([dayResult(again, DAY).planned, summary(again, DAY, DAY, DAY).planned]).toEqual([100, 100])
    expect(dayResult(close(again), DAY).planned).toBe(100)
  })
  it('#11 тайлан Өглөө, Өдөр, Орой дарааллаар', () => {
    const item = (id: string, meal: 'Өглөө' | 'Өдөр' | 'Орой') => saveMenuItem(DAY, { id, day: DAY, meal, recipeId: 'TK-001', portions: 10 })
    const s = run(run(small(), who.chef, item('x', 'Орой'), item('y', 'Өглөө'), item('z', 'Өдөр')), who.manager, approveMenu(DAY))
    expect(planVsMade(s, DAY, DAY).map((x) => x.order.meal)).toEqual(['Өглөө', 'Өдөр', 'Орой'])
  })
})

describe('худалдан авалт', () => {
  const input = { supplierId: 'sup-meat', dueDay: DAY, lines: [{ ingredientId: 'a', qty: 5000, price: 12000 }] }
  const receive = { lines: [{ ingredientId: 'a', received: 5000, expiry: null, madeDay: null }], checks: receiveChecks.map(({ id }) => ({ id, ok: true })), note: '' }
  it('баталсан, хүлээн авсан, төлсөн хүн тусдаа', () => {
    // Бүх эрхтэй албан тушаал ч гурван алхмыг ганцаараа хийхгүй
    let s = small()
    s = { ...s, access: { ...s.access, 'production-manager': s.access['production-manager']!.map(() => 'approve' as const) } }
    s = run(s, who.manager, createPurchase(input))
    const id = s.purchases[0]!.id
    s = run(s, who.manager, approvePurchase(id, 60000))
    expect(() => run(s, who.manager, receivePurchase(id, receive))).toThrow('баталсан хүн')
    expect(() => run(s, who.keeper, receivePurchase(id, { ...receive, checks: receive.checks.slice(1) }))).toThrow('бүрэн бөглөнө')
    const torn = receive.checks.map((x, i) => ({ ...x, ok: i > 0 }))
    expect(() => run(s, who.keeper, receivePurchase(id, { ...receive, checks: torn }))).toThrow('тайлбар')
    expect(run(s, who.keeper, receivePurchase(id, { ...receive, lines: [{ ...receive.lines[0]!, received: 4000 }], checks: torn, note: 'Уут урагдсан' })).purchases.find((p) => p.id === id)!.qualityOk).toBe(false)
    s = run(s, who.keeper, receivePurchase(id, receive))
    expect(stockLine(s, 'a')).toMatchObject({ qty: 5000, avgCost: 12000 })
    expect(s.ingredients[0]!.pricePerBase).toBe(12000)
    expect(() => run(s, who.manager, payPurchase(id))).toThrow('Баталсан')
    expect(run(s, who.accountant, payPurchase(id)).purchases[0]!.status).toBe('paid')
  })
  it('дутуу ирвэл тайлбар заавал', () => {
    let s = run(small(), who.keeper, createPurchase(input))
    const id = s.purchases[0]!.id
    s = run(s, who.manager, approvePurchase(id, 60000))
    expect(() => run(s, who.keeper, receivePurchase(id, { ...receive, lines: [{ ingredientId: 'a', received: 4000, expiry: null, madeDay: null }] }))).toThrow('тайлбар')
  })
  it('санал = хэрэгцээ + доод − үлдэгдэл − замд', () => {
    let s = withStock(planned(), 3000)
    s = { ...s, ingredients: [{ ...s.ingredients[0]!, minStock: 2000 }] }
    // 10,000 + 2,000 − 3,000 = 9,000
    expect(purchaseSuggestions(s, DAY, DAY)[0]!.qty).toBe(9000)
    s = run(s, who.keeper, createPurchase(input))
    expect(purchaseSuggestions(s, DAY, DAY)[0]!.qty).toBe(4000)
  })
  it('автомат захиалга: доодоос буухад дээд хүртэл, давхардахгүй, нэг ноорогт нэмэгдэнэ', () => {
    const levels = (min: number, max: number, supplierId: string | null = 'sup-meat') => setStockLevels('a', { min, max, supplierId })
    let s = run(withStock(small(), 6000), who.keeper, levels(5000, 20000))
    expect(() => run(s, who.keeper, levels(5000, 5000))).toThrow('доодоосоо их')
    expect(() => run(s, who.keeper, levels(5000, 9000, null))).toThrow('нийлүүлэгч')
    const off = thenOrder(writeOff)
    s = run(s, who.keeper, off('a', 1000, 'Гэмтсэн'))
    expect(s.purchases).toHaveLength(0) // яг доод хэмжээ дээр
    s = run(s, who.keeper, off('a', 1000, 'Гэмтсэн'))
    expect(s.purchases[0]).toMatchObject({ auto: true, status: 'draft', supplierId: 'sup-meat', lines: [{ ingredientId: 'a', qty: 16000 }] })
    const total = 160000
    s = run(s, who.keeper, off('a', 1000, 'Гэмтсэн'))
    expect(s.purchases).toHaveLength(1) // ирэх захиалга тооцогдсон
    // Хугацаа дууссан бол ашиглах үлдэгдэлд тооцохгүй; нэмэгдсэн захиалгыг хуучин дүнгээр батлахгүй
    s = run(s, who.keeper, levels(18000, 40000), thenOrder(levels)(19500, 40000))
    expect(s.purchases).toHaveLength(1)
    expect(s.purchases[0]!.lines[0]!.qty).toBe(37000)
    expect(() => run(s, who.manager, approvePurchase(s.purchases[0]!.id, total))).toThrow('өөрчлөгдсөн')
    s = run(s, who.manager, approvePurchase(s.purchases[0]!.id, 370000))
    s = run(s, who.keeper, cancelPurchase(s.purchases[0]!.id), levels(1000, 0))
    expect(run(s, who.keeper, off('a', 2500, 'Гэмтсэн')).purchases).toHaveLength(1) // дээд хоосон: унтарсан
  })
})

describe('нөөцийн хоног', () => {
  const days = (minDays: number, maxDays: number, supplierId: string | null = 'sup-meat') => setReserveDays([{ ingredientId: 'a', minDays, maxDays, supplierId }])
  // DAY-ийн хоолыг хуулж, өгсөн өдрүүдэд тавина: өдөрт 10 кг
  const cooking = (...on: number[]) => { const s = planned(); return { ...s, orders: on.map((d) => ({ ...s.orders[0]!, id: `o${d}`, day: addDays(DAY, d) })) } }
  const week = weekStart(DAY), offset = daysBetween(DAY, week)
  const level = (s: AppState, day = DAY) => stockLevels(s, day).get('a')!

  it('доод, дээд нь маргаашаас эхэлсэн цэсийн хэрэгцээ; өдөр өнгөрөхөд өөрөө шинэчлэгдэнэ', () => {
    const next = offset + 7 // ирэх Даваа
    const s = run(cooking(next, next + 1, next + 2, next + 4), who.keeper, days(3, 7))
    const sunday = addDays(week, 6)
    expect(level(s, sunday)).toMatchObject({ min: 30000, max: 40000 })
    expect(level(s, addDays(sunday, 1)).min).toBe(20000) // Мя, Лх, Пү(хоолгүй)
    expect(level({ ...s, orders: s.orders.map((o) => ({ ...o, status: 'cancelled' as const })) }, sunday)).toMatchObject({ min: 0, max: 0 })
  })
  it('цэсгүй долоо хоногийг дунджаар: сарын нөөц', () => {
    const next = offset + 7
    const s = run(cooking(...[0, 1, 2, 3, 4, 5, 6].map((d) => next + d)), who.keeper, days(7, 30))
    expect(level(s, addDays(week, 6))).toMatchObject({ min: 70000, max: 300000 })
  })
  it('өнөөдөр олгохыг хасаж тооцно; өдөр бүрийн бараа 1–1 хоногоор захиалагдана', () => {
    const next = offset + 7, monday = addDays(week, 7)
    let s = run(cooking(next, next + 1), who.keeper, days(1, 1))
    s = withStock(s, 15000)
    expect(level(s, monday)).toMatchObject({ min: 10000, max: 10000, free: 5000, today: 10000 })
    const ordered = autoOrder(s, { userId: who.keeper, now: `${monday}T00:00:00.000Z`, today: monday, id: () => 'x1' })
    expect(ordered.purchases[0]).toMatchObject({ auto: true, lines: [{ ingredientId: 'a', qty: 5000 }] })
    expect(purchaseSuggestions(s, monday, monday)[0]!.qty).toBe(5000)
    expect(purchaseSuggestions(ordered, monday, monday)).toHaveLength(0)
    expect(autoOrder(ordered, { userId: who.keeper, now: '', today: monday, id: () => 'x2' })).toBe(ordered)
    // Няравт жор очихгүй ч ижил тоо гарна
    expect(level(redactState(s, redactor(s, who.keeper)), monday)).toEqual(level(s, monday))
  })
  it('нийлүүлэгчгүй бол бодогдоно, захиалга үүсэхгүй; кг оруулбал хоног унтарна', () => {
    const s = run(cooking(offset + 7), who.keeper, days(7, 30, null))
    expect(level(s).max).toBeGreaterThan(0)
    expect(autoOrder(s, { userId: who.keeper, now: '', today: DAY, id: () => 'x' }).purchases).toHaveLength(0)
    const manual = run(s, who.keeper, setStockLevels('a', { min: 1000, max: 2000, supplierId: 'sup-meat' }))
    expect(manual.ingredients[0]).toMatchObject({ minDays: 0, maxDays: 0 })
    expect(level(manual)).toMatchObject({ min: 1000, max: 2000 })
  })
  it('буруу хоног, эрхгүй хүнийг зөвшөөрөхгүй', () => {
    const s = small()
    for (const [a, b] of [[0, 7], [7, 3], [1.5, 3], [1, 91], [-1, 1]] as const) expect(() => run(s, who.keeper, days(a, b))).toThrow()
    expect(() => run(s, who.cook, days(1, 1))).toThrow('эрх')
  })
})

describe('эрүүл ахуй', () => {
  it('зөрчил: илрүүлэх → засах → өөр хүн шалгаж хаах; дутуу бол буцаана', () => {
    let s = small()
    const f = { text: 'Хавтгай мод тэмдэггүй', ownerId: who.cook, dueDay: addDays(DAY, 2), sourceId: null }
    expect(() => run(s, who.cook, inspection.reportViolation({ ...f, text: ' ' }))).toThrow('Юу зөрчигдсөн')
    expect(() => run(s, who.cook, inspection.reportViolation({ ...f, dueDay: addDays(DAY, -1) }))).toThrow('хугацаа')
    s = run(s, who.hygiene, inspection.reportViolation(f))
    const id = s.violations[0]!.id, close = inspection.verifyViolation(id, true, '')
    const late = (x: AppState, on: string) => alerts(x, on).some((a) => a.href === '#hygiene-violations' && a.level === 'high')
    expect([late(s, addDays(DAY, 2)), late(s, addDays(DAY, 3))]).toEqual([false, true])
    expect(() => run(s, who.hygiene, close)).toThrow('Засаагүй')
    expect(() => run(s, who.cook, inspection.fixViolation(id, ''))).toThrow('Яаж')
    s = run(s, who.cook, inspection.fixViolation(id, 'Тэмдэглэсэн'))
    expect(() => run(s, who.cook2, close)).toThrow('эрүүл ахуйч эсвэл менежер')
    expect(() => run(s, who.hygiene, inspection.verifyViolation(id, false, ''))).toThrow('дутууг')
    s = run(s, who.hygiene, inspection.verifyViolation(id, false, 'Нэг нь үлдсэн'))
    expect(inspection.violationState(s.violations[0]!)).toBe('open')
    // Эрүүл ахуйч өөрөө зассан бол менежер хаана
    s = run(s, who.hygiene, inspection.fixViolation(id, 'Бүгдийг тэмдэглэсэн'))
    expect(() => run(s, who.hygiene, close)).toThrow('өөрөө')
    s = run(s, who.manager, close)
    expect(inspection.violationState(s.violations[0]!)).toBe('closed')
    expect(() => run(s, who.manager, close)).toThrow('хаагдсан')
  })
  it('чеклистийн «Үгүй» нэг л удаа зөрчил болно', () => {
    let s = run(small(), who.cook, day.openDay(yes('open').map((x, i) => ({ ...x, ok: i > 0 })), 'Нэг хүн цэвэр хувцасгүй'))
    const [p] = inspection.foundProblems(s, DAY)
    expect(p!.text).toContain('Нэг хүн цэвэр хувцасгүй')
    const report = inspection.reportViolation({ text: p!.text, ownerId: null, dueDay: DAY, sourceId: p!.sourceId })
    s = run(s, who.hygiene, report)
    expect(inspection.foundProblems(s, DAY)).toHaveLength(0)
    expect(() => run(s, who.hygiene, report)).toThrow('аль хэдийн')
  })
  it('өдрийн үзлэг: сүүлийн хариу хүчинтэй; «ажиллахгүй»-г бусад ажилтан харахгүй', () => {
    let s = run(small(), who.lead, inspection.checkHealth([{ employeeId: who.cook, ok: true }, { employeeId: who.cook2, ok: false }]))
    expect(() => run(s, who.lead, inspection.checkHealth([]))).toThrow('тэмдэглээгүй')
    expect(() => run(s, who.lead, inspection.checkHealth([{ employeeId: who.accountant, ok: true }]))).toThrow('олдсонгүй')
    const seen = (id: string) => redactState(s, redactor(s, id)).healthChecks.length
    expect([who.hygiene, who.manager, who.lead, who.cook2, who.cook, who.keeper].map(seen)).toEqual([2, 2, 2, 2, 1, 1])
    s = run(s, who.hygiene, inspection.checkHealth([{ employeeId: who.cook2, ok: true }]))
    expect(inspection.healthOf(s, DAY).get(who.cook2)!.ok).toBe(true)
  })
  it('агуулахын чийглэг заавал; нормоос гадуур бол арга хэмжээ', () => {
    const s = small()
    expect(() => run(s, who.keeper, hygiene.logTemp('store', 18, ''))).toThrow('чийглэгийг')
    expect(() => run(s, who.keeper, hygiene.logTemp('store', 18, '', 101))).toThrow('Чийглэг буруу')
    expect(() => run(s, who.keeper, hygiene.logTemp('store', 18, '', 75))).toThrow('арга хэмжээ')
    expect(() => run(s, who.keeper, hygiene.logTemp('fridge', 3, '', 50))).toThrow('Чийглэг буруу')
    expect(run(s, who.keeper, hygiene.logTemp('store', 18, '', 60)).tempLogs[0]).toMatchObject({ humidity: 60, ok: true })
    expect(run(s, who.keeper, hygiene.logTemp('store', 18, 'Агааржуулсан', 75)).tempLogs[0]!.ok).toBe(false)
  })
  it('хэмжих цэг нэмэх, хасах: бүртгэл үлдэж, тайлангийн хувь буруудахгүй', () => {
    const f = { name: 'Ногооны хөргөгч', min: 1, max: 6, minHumidity: null, maxHumidity: null }
    let s = run(small(), who.lead, hygiene.logTemp('fridge', 3, ''))
    expect(() => run(s, who.cook, hygiene.savePoint(null, f))).toThrow('эрүүл ахуйч эсвэл менежер')
    expect(() => run(s, who.hygiene, hygiene.savePoint(null, { ...f, min: 7 }))).toThrow('Хэмийн хязгаар')
    expect(() => run(s, who.hygiene, hygiene.savePoint(null, { ...f, minHumidity: 30 }))).toThrow('хоёр хязгаар')
    const before = hygiene.pointsOn(s, DAY).length
    s = run(s, who.hygiene, hygiene.savePoint(null, f), hygiene.retirePoint('fridge'))
    expect(() => run(s, who.hygiene, hygiene.savePoint(null, f))).toThrow('Ийм нэртэй')
    expect(() => run(s, who.lead, hygiene.logTemp('fridge', 3, ''))).toThrow('олдсонгүй')
    expect([hygiene.pointsOn(s, addDays(DAY, -1)).length, hygiene.pointsOn(s, DAY).length, s.tempLogs.length]).toEqual([0, before, 1])
  })
  it('олгохын өмнөх чанар: ахлах шалгана, хийсэн хүн өөрөө биш; татгалзсаныг олгохгүй', () => {
    let s = withStock(planned(), 20000)
    const id = s.orders[0]!.id
    s = run(s, who.chef, assignOrder(id, who.cook))
    expect(() => run(s, who.lead, checkQuality(id, true, ''))).toThrow('эхлээгүй')
    s = run(s, who.cook, startOrder(id))
    expect(() => run(s, who.cook, checkQuality(id, true, ''))).toThrow('ахлах')
    expect(() => run(s, who.cook2, checkQuality(id, true, ''))).toThrow('ахлах')
    expect(() => run(run(onShift(s, who.chef), who.chef, assignOrder(id, who.lead)), who.lead, checkQuality(id, true, ''))).toThrow('өөрөө')
    expect(() => run(s, who.lead, checkQuality(id, false, ''))).toThrow('Юу болохгүй')
    s = run(s, who.lead, checkQuality(id, false, 'Давслаг'))
    expect(() => run(s, who.cook, finishOrder(id, finish))).toThrow('олгохгүй')
    s = run(s, who.lead, checkQuality(id, true, ''))
    expect(qualityOf(s, id)!.ok).toBe(true)
    expect(run(s, who.cook, finishOrder(id, finish)).orders[0]!.status).toBe('done')
    // Нярав дүнг л авна: тайлбар, шалгасан хүн очихгүй
    expect(redactState(s, redactor(s, who.keeper)).qualityChecks.map((x) => [x.ok, x.note, x.by])).toEqual([[false, null, ''], [true, null, '']])
  })
  it('хэмийг нэг тойрогт: нэг мөр буруу бол аль нь ч хадгалагдахгүй', () => {
    const s = small(), good = { pointId: 'freezer', temp: -20, humidity: null, action: '' }
    expect(() => run(s, who.lead, hygiene.logTemps([good, { pointId: 'fridge', temp: 8, humidity: null, action: '' }]))).toThrow('арга хэмжээ')
    expect(run(s, who.lead, hygiene.logTemps([good, { pointId: 'fridge', temp: 8, humidity: null, action: 'Зөөсөн' }])).tempLogs).toHaveLength(2)
  })
  it('нормоос гадуур хэмд арга хэмжээ заавал', () => {
    const s = small()
    expect(() => run(s, who.lead, hygiene.logTemp('fridge', 8, ''))).toThrow('арга хэмжээ')
    expect(run(s, who.lead, hygiene.logTemp('fridge', 8, 'Зөөсөн')).tempLogs[0]!.ok).toBe(false)
    expect(run(s, who.lead, hygiene.logTemp('freezer', -20, '')).tempLogs[0]!.ok).toBe(true)
  })
  it('дээжийг хугацаанаас өмнө устгахгүй', () => {
    let s = planned()
    const id = s.orders[0]!.id
    s = run(s, who.lead, assignOrder(id, who.cook), startOrder(id))
    expect(() => run(s, who.lead, hygiene.takeSample(id, 100))).toThrow('150')
    s = run(s, who.lead, hygiene.takeSample(id, 150))
    const drop = hygiene.discardSample(s.samples[0]!.id)
    expect(() => drop(s, ctx(who.lead, addDays(DAY, 3)))).toThrow('хадгална')
    expect(drop(s, ctx(who.lead, addDays(DAY, 4))).samples[0]!.discardedDay).toBe(addDays(DAY, 4))
  })
  it('үүрэг: баримтгүй бол болохгүй, дараагийн огноо давтамжаар', () => {
    const s = small()
    expect(() => run(s, who.lead, tasks.completeDuty('pest', ''))).toThrow('баримт')
    const after = tasks.dutyStatus(run(s, who.lead, tasks.completeDuty('pest', 'Акт 1')), DAY).find((d) => d.duty.id === 'pest')!
    expect(after.next).toBe(addDays(DAY, 91))
  })
  it('50 асуулт: оноо 186 + 96 + 78 = 360, эрсдэлийн зааг', () => {
    expect(checkSections.map((x) => checkQuestions.filter((q) => q.no >= x.from && q.no <= x.to).reduce((k, q) => k + q.points, 0))).toEqual([186, 96, 78])
    const all = (a: Answer) => Object.fromEntries(checkQuestions.map((q) => [q.no, a])) as Record<number, Answer>
    expect(checkScore(all('yes'))).toMatchObject({ percent: 0, level: 'Бага эрсдэлтэй', complete: true })
    expect(checkScore(all('no')).level).toBe('Их эрсдэлтэй')
    expect(checkScore({ ...all('na'), 1: 'no', 2: 'yes', 3: 'yes' }).level).toBe('Дунд эрсдэлтэй')
    expect(checkScore({}).complete).toBe(false)
  })
})

describe('ээлж, эрх', () => {
  it('12 цаг амраахгүй ээлж, 56-аас их цагийг хориглоно', () => {
    const s = run(small(), who.manager, setShift(who.cook, DAY, 'evening'))
    // 21:00 → 06:00 = 9 цаг
    expect(() => run(s, who.manager, setShift(who.cook, addDays(DAY, 1), 'morning'))).toThrow('12 цаг')
    // 20:00 → 07:00 = 11 цаг
    expect(() => run(small(), who.manager, setShift(who.cook, DAY, 'long'), setShift(who.cook, addDays(DAY, 1), 'long'))).toThrow('12 цаг')
    const week = Array.from({ length: 7 }, (_, i) => setShift(who.cook, addDays(DAY, i), 'morning'))
    expect(run(small(), who.manager, ...week).shifts).toHaveLength(7)
    expect(() => run(small(), who.manager, ...week.slice(0, 6), setShift(who.cook, addDays(DAY, 6), 'long'))).toThrow('60 цаг')
  })
  it('бүртгэсэн цагтай ээлжийг өөрчлөхгүй; гарсан хүний эхлээгүй ажил чөлөөлөгдөнө', () => {
    let s = run(planned(), who.manager, setShift(who.cook, DAY, 'morning'), setShift(who.cook, addDays(DAY, 1), 'morning'))
    s = run(s, who.manager, recordHours(s.shifts[0]!.id, 8))
    expect(() => run(s, who.manager, setShift(who.cook, DAY, null))).toThrow('бүртгэсэн')
    s = run(s, who.lead, assignOrder(s.orders[0]!.id, who.cook))
    s = run(s, who.manager, dismissEmployee(who.cook, { date: DAY, reason: 'RESIGNED', note: '' }))
    expect(s.orders[0]!.assigneeId).toBeNull()
    expect(s.shifts).toHaveLength(1)
  })
  it('өөрийгөө гаргахгүй, өөрийн эрхийг өсгөхгүй', () => {
    expect(() => run(small(), who.manager, dismissEmployee(who.manager, { date: DAY, reason: 'RESIGNED', note: '' }))).toThrow('Өөрийгөө')
    expect(() => run(small(), who.manager, setAccess('production-manager', 'payment', 'approve'))).toThrow('Өөрийн')
  })
})

describe('«Ажилтан: засна» эрхээр өөртөө эрх нэмэхгүй', () => {
  // Туслах: ажилтны бүртгэл засна, өөр эрхгүй
  const clerk = () => run(small(), who.manager, putPosition(null, 'Туслах', true), (s, c) => {
    const p = s.positions.at(-1)!.id
    return [setAccess(p, 'staff', 'edit'), addEmployee(input({ firstName: 'Туслах', positionId: p, email: 'clerk@example.test' }))].reduce((x, f) => f(x, c), s)
  })
  const input = (f: object) => ({ employeeCode: '', lastName: '', firstName: 'Шинэ', positionId: 'cook', phone: '', extraPhones: '', email: '', status: 'ACTIVE' as const, ...f })
  const of = (s: AppState, id: string, f: object) => { const e = s.employees.find((x) => x.id === id)!; return { ...input({}), employeeCode: e.employeeCode, firstName: e.firstName, positionId: e.positionId, email: e.email ?? '', ...f } }
  const s = clerk()
  const me = s.employees.at(-1)!

  it('Gmail бүртгэх, солих, өөрийн албан тушаал, эрх, менежерийн бүртгэл хаалттай', () => {
    expect(can(s, me.id, 'staff', 'edit')).toBe(true)
    expect(() => run(s, me.id, addEmployee(input({ positionId: 'production-manager', email: 'second@example.test' })))).toThrow('батална')
    expect(() => run(s, me.id, editEmployee(who.cook, of(s, who.cook, { email: 'second@example.test' })))).toThrow('батална')
    expect(() => run(s, me.id, editEmployee(me.id, of(s, me.id, { positionId: 'production-manager' })))).toThrow('Өөрийн')
    expect(() => run(s, me.id, editEmployee(who.manager, of(s, who.manager, { firstName: 'Өөр' })))).toThrow('батална')
    expect(() => run(s, me.id, dismissEmployee(who.manager, { date: DAY, reason: 'RESIGNED', note: '' }))).toThrow('батална')
    expect(() => run(s, me.id, setAccess('cook', 'payment', 'approve'))).toThrow('эрх алга')
    expect(() => run(s, me.id, putPosition(null, 'Шинэ', true))).toThrow('эрх алга')
  })
  it('нэвтэрдэг байсан хүнийг дахин авахгүй', () => {
    const gone = run(s, who.manager, editEmployee(who.cook, of(s, who.cook, { email: 'c@example.test' })), dismissEmployee(who.cook, { date: DAY, reason: 'RESIGNED', note: '' }))
    expect(() => run(gone, me.id, rehire(who.cook, 'again', 'Z0900'))).toThrow('батална')
    expect(run(gone, who.manager, rehire(who.cook, 'again', 'Z0900')).employees.at(-1)!.id).toBe('again')
  })
  it('өдөр тутмын бүртгэл хэвээр: нэр, утас, Gmail-гүй шинэ хүн, ээлж', () => {
    const t = run(s, me.id, addEmployee(input({ phone: '99112233' })), editEmployee(who.cook, of(s, who.cook, { phone: '99112234' })), setShift(who.cook, DAY, 'morning'))
    expect(t.employees).toHaveLength(s.employees.length + 1)
    expect(t.shifts).toHaveLength(1)
  })
})

describe('аж ахуй', () => {
  const base = run(small(), who.keeper, facility.saveEquipment(null, { name: 'Зуух', place: 'Халуун цех', serial: '', serviceDays: 30 }))
  const e = base.equipment[0]!.id
  it('эвдрэл: хэн ч мэдээлнэ, засах эрхтэй нь хаана, нээлттэй үед төхөөрөмж гарахгүй', () => {
    const s = run(base, who.cook, facility.reportProblem(e, 'Асахгүй', true))
    expect(facility.equipmentStatus(s, DAY)[0]).toMatchObject({ stopped: true })
    const m = s.maintenance[0]!.id
    expect(() => run(s, who.cook, facility.closeRepair(m, 'Зассан', 0))).toThrow('эрх алга')
    expect(() => run(s, who.manager, facility.retireEquipment(e, 'Хуучин'))).toThrow('Нээлттэй')
    expect(() => run(s, who.keeper, facility.closeRepair(m, 'Зассан', NaN))).toThrow('Зардл')
    const t = run(s, who.keeper, facility.closeRepair(m, 'Сэнс', 5000))
    expect(() => run(t, who.keeper, facility.closeRepair(m, 'Сэнс', 5000))).toThrow('хаагдсан')
    expect(facility.facilityCost(t, DAY, DAY).total).toBe(5000)
    const old = run(t, who.manager, facility.retireEquipment(e, 'Хуучин'))
    expect(() => run(old, who.cook, facility.reportProblem(e, 'x', false))).toThrow('гарсан')
  })
  it('үйлчилгээний хугацаа сүүлийн үйлчилгээнээс, байхгүй бол бүртгэснээс', () => {
    const late = addDays(DAY, 40)
    expect(facility.equipmentStatus(base, late)[0]!.daysLeft).toBe(-10)
    const s = facility.recordService(e, 'Цэвэрлэв', 0)(base, ctx(who.keeper, late))
    expect(facility.equipmentStatus(s, late)[0]!.daysLeft).toBe(30)
  })
  it('бараа: үлдэгдлээс их олгохгүй, хүлээн авагч заавал, зардал олгосон үеийн үнээр', () => {
    let s = run(base, who.keeper, facility.saveSupply(null, { name: 'Бээлий', group: 'cleaning', unit: 'ш', minStock: 5 }))
    const x = s.supplies[0]!.id
    s = run(s, who.keeper, facility.receiveSupply(x, 10, 100))
    expect(() => run(s, who.keeper, facility.issueSupply(x, 11, who.cook, ''))).toThrow('үлдэгдэл 10')
    expect(() => run(s, who.keeper, facility.issueSupply(x, 1, null, ' '))).toThrow('Хэнд')
    expect(() => run(s, who.keeper, facility.saveSupply(null, { name: ' бээлий', group: 'other', unit: 'ш', minStock: 0 }))).toThrow('бүртгэлтэй')
    s = run(s, who.keeper, facility.issueSupply(x, 6, who.cook, ''), facility.receiveSupply(x, 1, 300), facility.countSupply(x, 4))
    expect(facility.supplyStatus(s)[0]).toMatchObject({ qty: 4, low: true })
    expect(s.supplyMoves.at(-1)).toMatchObject({ type: 'count', qty: -1 })
    expect(facility.facilityCost(s, DAY, DAY).total).toBe(600)
  })
})

describe('гал тогооны туршилтаар илэрсэн', () => {
  const started = () => { const s = withStock(planned(), 20000), id = s.orders[0]!.id; return { id, s: run(run(s, who.chef, assignOrder(id, who.cook)), who.cook, startOrder(id)) } }
  it('чанар шалгаагүй хоолыг олгохгүй; олгоогүй бол дуусгаж болно', () => {
    const { s, id } = started()
    expect(() => run(s, who.cook, logDishTemp(id, 70, '', 'photo'), finishOnly(id, finish))).toThrow('Чанарыг шалгаагүй')
    expect(run(s, who.cook, finishOnly(id, { ...finish, served: 0 })).orders[0]!.status).toBe('done')
    expect(run(run(s, who.lead, checkQuality(id, true, '')), who.cook, finishOrder(id, finish)).orders[0]!.status).toBe('done')
  })
  it('бодит бус хэм, порцыг хүлээж авахгүй', () => {
    const { s, id } = started()
    for (const t of [999, -200]) expect(() => run(s, who.cook, logDishTemp(id, t, 'Халаасан', 'photo'))).toThrow('буруу')
    expect(() => run(s, who.cook, finishOrder(id, { ...finish, made: 99999 }))).toThrow('Хийсэн порцыг шалгана уу')
    expect(run(s, who.cook, finishOrder(id, { ...finish, made: 200, served: 200 })).orders[0]!.made).toBe(200)
  })
  it('үзлэгээр ажиллахгүй хүн хоол эхлүүлэхгүй', () => {
    let s = withStock(planned(), 20000)
    const id = s.orders[0]!.id
    s = run(run(s, who.chef, assignOrder(id, who.cook)), who.hygiene, inspection.checkHealth([{ employeeId: who.cook, ok: false }]))
    expect(() => run(s, who.cook, startOrder(id))).toThrow('ажиллахгүй')
    expect(() => run(s, who.lead, startOrder(id))).toThrow('Өөр хүнд')
    expect(run(run(s, who.chef, assignOrder(id, who.cook2)), who.cook2, startOrder(id)).orders[0]!.status).toBe('started')
  })
  it('эхлүүлсэн ахлах хариуцагчийг сольсны дараа ч өөрөө зөвшөөрөхгүй', () => {
    let s = withStock(planned(), 20000)
    const id = s.orders[0]!.id
    s = run(run(s, who.lead, assignOrder(id, who.lead), startOrder(id)), who.chef, assignOrder(id, who.cook))
    expect(() => run(onShift(s, who.chef), who.lead, checkQuality(id, true, ''))).toThrow('өөрөө')
    expect(qualityOf(run(s, who.chef, checkQuality(id, true, '')), id)!.ok).toBe(true)
  })
  it('ээлжинд ганц ахлах бол өөрийн хийснийг өөрөө зөвшөөрнө; тогооч хэзээ ч үгүй', () => {
    let s = withStock(planned(), 20000)
    const id = s.orders[0]!.id
    s = onShift(run(s, who.lead, assignOrder(id, who.lead), startOrder(id)), who.lead)
    const self = (x: AppState, now = `${DAY}T04:00:00.000Z`) => checkQuality(id, true, '')(x, { ...ctx(who.lead), now })
    expect(run(self(s), who.lead, finishOrder(id, finish)).orders[0]!.status).toBe('done')
    // Тогооч, өөр өдрийн ээлж, өнөөдөр ажиллахгүй ахлах саад болохгүй
    expect(qualityOf(self(onShift(onShift(s, who.cook2), who.chef, 'morning', addDays(DAY, 1))), id)!.ok).toBe(true)
    expect(qualityOf(self(run(onShift(s, who.chef), who.hygiene, inspection.checkHealth([{ employeeId: who.chef, ok: false }]))), id)!.ok).toBe(true)
    // 14:59-д өглөөний ахлах байна, 15:00-д явсан
    const both = onShift(s, who.chef)
    expect(() => self(both, `${DAY}T06:59:00.000Z`)).toThrow('өөр ахлах')
    expect(qualityOf(self(both, `${DAY}T07:00:00.000Z`), id)!.ok).toBe(true)
    const c = started()
    expect(() => run(c.s, who.cook, checkQuality(c.id, true, ''))).toThrow('ахлах')
  })
  it('маргаашийнхыг өнөөдөр олгосон ч дахин захиалахгүй', () => {
    const next = addDays(DAY, 1)
    const base = run(run(small(), who.chef, ...[DAY, next].map((d, i) => saveMenuItem(DAY, { id: `m${i}`, day: d, meal: 'Өдөр', recipeId: 'TK-001', portions: 100 }))), who.manager, approveMenu(DAY))
    let s = withStock({ ...base, ingredients: base.ingredients.map((i) => ({ ...i, minDays: 1, maxDays: 1 })) }, 20000)
    const orders = (x: AppState) => autoOrder(x, ctx(who.keeper)).purchases.length
    expect(orders(s)).toBe(0)
    s = run(s, who.keeper, kitchen.sendToKitchen([{ ingredientId: 'a', qty: 20000 }]))
    expect([orders(s), purchaseSuggestions(s, DAY, DAY).length]).toEqual([0, 0])
    s = run(s, who.lead, kitchen.acceptSlip(s.kitchenSlips[0]!.id, null, ''))
    expect(orders(s)).toBe(0)
    // Үнэхээр дутвал захиална
    expect(orders(run(s, who.cook, kitchen.kitchenGone('a')))).toBe(1)
  })
  it('олголтын алдаа барааны нэрийг хэлнэ', () => {
    expect(() => run(withStock(small(), 1000), who.keeper, kitchen.sendToKitchen([{ ingredientId: 'a', qty: -1 }]))).toThrow('«Мах»')
  })
  describe('хүлээж авах', () => {
    const line = { ingredientId: 'a', received: 5000, expiry: addDays(DAY, 5) as string | null, madeDay: null }
    const ordered = () => { const s = run(small(), who.keeper, createPurchase({ supplierId: 'sup-meat', dueDay: DAY, lines: [{ ingredientId: 'a', qty: 5000, price: 12000 }] })); return run(s, who.manager, approvePurchase(s.purchases[0]!.id, 60000)) }
    const got = (s: AppState, f: Partial<typeof line>, ok = true, note = '') => run(s, who.keeper, receivePurchase(s.purchases[0]!.id, { lines: [{ ...line, ...f }], checks: receiveChecks.map(({ id }) => ({ id, ok })), note }))
    it('чанаргүй бараа үлдэгдэлд орохгүй', () => {
      const s = ordered()
      expect(() => got(s, {}, false, 'Ялзарсан')).toThrow('орлогод авахгүй')
      const part = got(s, { received: 3000 }, false, 'Ялзарсан')
      expect([stockLine(part, 'a').qty, part.purchases[0]!.status, part.purchases[0]!.qualityOk]).toEqual([3000, 'received', false])
      const none = got(s, { received: 0, expiry: null }, false, 'Ялзарсан')
      expect([stockLine(none, 'a').qty, none.moves.length, none.purchases[0]!.status, none.ingredients[0]!.pricePerBase]).toEqual([0, 0, 'cancelled', 10000])
      expect(() => run(none, who.accountant, payPurchase(none.purchases[0]!.id))).toThrow('хүлээн авсан')
      expect(() => got(s, { received: 0 })).toThrow('цуцална')
    })
    it('захиалснаас 10%-иас илүүг авахгүй', () => {
      const s = ordered()
      expect(() => got(s, { received: 5000000 })).toThrow('илүү байна')
      expect(stockLine(got(s, { received: 5500 }), 'a').qty).toBe(5500)
    })
    it('огноо заавал биш; оруулбал багцад үлдэнэ', () => {
      const s = ordered(), madeDay = addDays(DAY, -1)
      expect(stockLine(got(s, { expiry: null }), 'a').lots).toEqual([{ qty: 5000, expiry: null, madeDay: null }])
      expect(stockLine(got(s, { madeDay } as never), 'a').lots).toEqual([{ qty: 5000, expiry: addDays(DAY, 5), madeDay }])
    })
  })
})
