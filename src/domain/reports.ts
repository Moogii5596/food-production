import { baseSize } from './costing'
import { addDays, dayRange, daysBetween, inRange, type Day } from './dates'
import { duties, pointsOn, tempChecksPerDay } from './hygiene'
import { equipmentStatus, supplyStatus } from './facility'
import { stockLevels } from './reserve'
import { foodHandlers, healthOf, violationState } from './inspection'
import { activeDay } from './kitchenDay'
import { countEveryDays, fullCounts, isFound, kitchenNeed, openHandover } from './kitchen'
import { fullName } from './names'
import { portionGaps } from './people'
import { expiryRows } from './expiry'
import { dishTempsOf, qualityOf, recipeOf } from './production'
import { dutyStatus, taskGaps } from './tasks'
import { moveCost, stockOf } from './stock'
import { certNames } from './staffing'
import { docKinds, shiftKinds, type AppState, type Certs, type Meal } from './types'
import type { Module } from './access'

const done = (s: AppState, from: Day, to: Day) => s.orders.filter((o) => o.status === 'done' && inRange(o.day, from, to))
/** Өдрийн хаалтад хийгээгүй үлдсэн хоол төлөвлөгөөнд хэвээр тооцогдоно. Цэсийг дахин баталсан бол нэг хоол нэг л удаа. */
function live(s: AppState, from: Day, to: Day) {
  const list = s.orders.filter((o) => (o.status !== 'cancelled' || o.shortNote !== null) && inRange(o.day, from, to))
  const active = new Set(list.filter((o) => o.status !== 'cancelled').map((o) => o.menuItemId))
  const last = new Map(list.map((o) => [o.menuItemId, o]))
  return list.filter((o) => o.status !== 'cancelled' || (!active.has(o.menuItemId) && last.get(o.menuItemId) === o))
}
/** Бодит зарцуулалт = нормоор хасагдсан ± тооллогын зөрүү, «байхгүй» гэж тэмдэглэсэн, илүү гарсан нь */
const usage = (s: AppState, orderIds: Set<string>, from: Day, to: Day) =>
  s.kitchenMoves.filter((m) => (m.type === 'use' ? orderIds.has(m.orderId!) : m.type === 'count' && inRange(m.day, from, to)))

/** 1. Цэсийн төлөвлөгөө ба гүйцэтгэл */
export function planVsMade(s: AppState, from: Day, to: Day) {
  return sortOrders(live(s, from, to)).map((o) => ({ order: o, name: recipeOf(s, o).name, planned: o.portions, made: o.made, served: o.served }))
}

/** 2. Норм ба бодит зарцуулалт. Зөвхөн дууссан даалгавар; норм нь хийсэн порцоор. `issued`: агуулахаас авсан, буцаасныг хассан. */
export function normVsActual(s: AppState, from: Day, to: Day) {
  const orders = done(s, from, to)
  const ids = new Set(orders.map((o) => o.id))
  const rows = new Map<string, { issued: number; norm: number; actual: number; actualCost: number; normCost: number }>()
  const row = (id: string) => rows.get(id) ?? rows.set(id, { issued: 0, norm: 0, actual: 0, actualCost: 0, normCost: 0 }).get(id)!
  const unit = new Map(s.ingredients.map((i) => [i.id, i]))
  for (const o of orders) for (const n of o.norm) {
    const r = row(n.ingredientId)
    r.norm += n.gross * o.made!
    r.normCost += ((n.gross * o.made!) / baseSize(unit.get(n.ingredientId)!.unit)) * n.price
  }
  for (const m of usage(s, ids, from, to)) {
    const r = row(m.ingredientId)
    r.actual -= m.qty
    r.actualCost -= moveCost(s, m)
  }
  for (const m of s.kitchenMoves) if ((m.type === 'receipt' || m.type === 'return') && inRange(m.day, from, to)) row(m.ingredientId).issued += m.qty
  const lines = [...rows].map(([id, r]) => ({ ingredient: unit.get(id)!, ...r, diff: r.actual - r.norm, percent: r.norm ? ((r.actual - r.norm) / r.norm) * 100 : null, diffCost: r.actualCost - r.normCost }))
    .sort((a, b) => b.diffCost - a.diffCost)
  /** Энэ орцтой хоолнууд: зөрүү гарвал аль картыг шалгахыг заана */
  const dishes = (id: string) => [...new Set(orders.filter((o) => o.norm.some((n) => n.ingredientId === id)).map((o) => recipeOf(s, o).name))]
  return { lines, orders: orders.length, dishes }
}

/** 3. Порцын өртөг ба төсөв, өдрөөр. Бодит өртөгт амтлагчийн хувийг нэмнэ (агуулахаар явдаггүй).
 * «Байгаа» гэсэн орц тэр өдрийн өртөгт орно. Порц гараагүй ч алдагдалтай өдөр орно: `perPortion` нь null. */
export function dailyCost(s: AppState, from: Day, to: Day) {
  return dayRange(from, to).flatMap((day) => {
    const orders = done(s, day, day)
    const served = orders.reduce((n, o) => n + o.served!, 0)
    const cost = -usage(s, new Set(orders.map((o) => o.id)), day, day).filter((m) => !isFound(m)).reduce((n, m) => n + moveCost(s, m), 0) * (1 + s.settings.seasoning)
    if (!served && Math.abs(cost) < 1e-6) return []
    return [{ day, served, cost, perPortion: served ? cost / served : null }]
  })
}

/** Өдрийн хаалтын дүн: нийт үйлдвэрлэл, зарцуулалт */
export function dayResult(s: AppState, day: Day) {
  const dishes = sortOrders(live(s, day, day)), finished = done(s, day, day)
  const sum = (f: (o: (typeof dishes)[number]) => number) => dishes.reduce((n, o) => n + f(o), 0)
  const made = sum((o) => o.made ?? 0), served = sum((o) => o.served ?? 0)
  const [cost] = dailyCost(s, day, day)
  return {
    dishes, finished: finished.length, planned: sum((o) => o.portions), made, served, wasted: made - served,
    usage: normVsActual(s, day, day).lines, cost: cost?.cost ?? 0, perPortion: cost?.perPortion ?? null,
    writeOffs: s.kitchenMoves.filter((m) => m.type === 'waste' && m.day === day),
  }
}

/** 4. Хаягдал: хоол (порц, норм өртгөөр) ба орц (акт) */
export function wasteReport(s: AppState, from: Day, to: Day) {
  const rows = new Map<string, { reason: string; portions: number; cost: number }>()
  const add = (reason: string, portions: number, cost: number) => {
    const r = rows.get(reason) ?? { reason, portions: 0, cost: 0 }
    rows.set(reason, { reason, portions: r.portions + portions, cost: r.cost + cost })
  }
  for (const o of done(s, from, to)) if (o.made! > o.served!) add(`Хоол: ${o.wasteReason}`, o.made! - o.served!, (o.made! - o.served!) * o.normCost)
  for (const m of [...s.moves, ...s.kitchenMoves]) if (m.type === 'waste' && inRange(m.day, from, to)) add(`Орц: ${m.reason}`, 0, -moveCost(s, m))
  return [...rows.values()].sort((a, b) => b.cost - a.cost)
}

/** 5. Агуулахын үлдэгдэл, хугацаа */
export function stockReport(s: AppState, today: Day) {
  const stock = stockOf(s.moves), levels = stockLevels(s, today)
  return s.ingredients.map((ingredient) => {
    const level = levels.get(ingredient.id)!
    const line = stock.get(ingredient.id) ?? { qty: 0, lots: [], avgCost: 0 }
    const expiry = line.lots.reduce<Day | null>((m, l) => (l.expiry && (!m || l.expiry < m) ? l.expiry : m), null)
    return {
      ingredient, qty: line.qty, value: (line.qty / baseSize(ingredient.unit)) * line.avgCost, expiry,
      level, low: level.free < level.min, expired: expiry !== null && expiry < today, expiring: expiry !== null && expiry >= today && daysBetween(today, expiry) <= 3,
    }
  })
}

/** 6. Нийлүүлэгчийн үнэлгээ: хугацаа, тоо, чанар */
export function supplierReport(s: AppState, from: Day, to: Day) {
  return s.suppliers.flatMap((supplier) => {
    const got = s.purchases.filter((p) => p.supplierId === supplier.id && p.receivedDay && inRange(p.receivedDay, from, to))
    if (!got.length) return []
    const share = (f: (p: (typeof got)[number]) => boolean) => (got.filter(f).length / got.length) * 100
    return [{ supplier, orders: got.length, onTime: share((p) => p.receivedDay! <= p.dueDay), complete: share((p) => p.lines.every((l) => l.received! >= l.qty)), quality: share((p) => p.qualityOk === true) }]
  })
}

/** 7. Ажилтны цаг, порц/хүн-цаг */
export function hoursReport(s: AppState, from: Day, to: Day) {
  const shifts = s.shifts.filter((x) => inRange(x.day, from, to))
  const rows = s.employees.flatMap((employee) => {
    const mine = shifts.filter((x) => x.employeeId === employee.id)
    if (!mine.length) return []
    return [{ employee, planned: mine.reduce((n, x) => n + shiftKinds[x.kind].hours, 0), worked: mine.reduce((n, x) => n + (x.workedHours ?? 0), 0), missing: mine.filter((x) => x.workedHours === null).length }]
  })
  const worked = rows.reduce((n, r) => n + r.worked, 0)
  const served = done(s, from, to).reduce((n, o) => n + o.served!, 0)
  return { rows, worked, served, perHour: worked ? served / worked : null }
}

/** 8. Эрүүл ахуйн биелэлт: хийх ёстой ба хийсэн бүртгэл */
export function hygieneReport(s: AppState, from: Day, to: Day, today: Day) {
  const days = dayRange(from, to < today ? to : today)
  const temps = days.reduce((n, d) => n + pointsOn(s, d).reduce((k, p) => k + Math.min(tempChecksPerDay, s.tempLogs.filter((l) => l.day === d && l.pointId === p.id).length), 0), 0)
  const orders = done(s, from, to)
  const sampled = new Set(s.samples.map((x) => x.orderId))
  const cookDays = [...new Set(orders.map((o) => o.day))]
  const dueFix = s.violations.filter((x) => inRange(x.dueDay, from, to) && (x.fixedDay || x.dueDay < today))
  const daily = duties.filter((d) => d.everyDays === 1)
  const cleaned = days.reduce((n, d) => n + daily.reduce((k, x) => k + Math.min(x.perDay, s.dutyLogs.filter((l) => l.dutyId === x.id && l.day === d).length), 0), 0)
  return [
    { name: 'Хэм, чийглэг', due: days.reduce((n, d) => n + pointsOn(s, d).length, 0) * tempChecksPerDay, done: temps },
    { name: 'Олгохын өмнөх чанарын шалгалт', due: orders.length, done: orders.filter((o) => qualityOf(s, o.id)?.ok).length },
    { name: 'Хоолны дээж', due: orders.length, done: orders.filter((o) => sampled.has(o.id)).length },
    { name: 'Урсгал цэвэрлэгээ', due: days.length * daily.reduce((n, d) => n + d.perDay, 0), done: cleaned },
    { name: 'Ажилчдын өдрийн үзлэг', due: cookDays.length, done: cookDays.filter((d) => s.healthChecks.some((x) => x.day === d)).length },
    { name: 'Зөрчил хугацаандаа засагдсан', due: dueFix.length, done: dueFix.filter((x) => x.fixedDay && x.fixedDay <= x.dueDay).length },
    { name: 'Олгох хэм нормт', due: orders.filter((o) => o.serveTemp !== null).length, done: orders.filter((o) => o.serveTemp !== null && !o.tempAction).length },
  ]
}

/** 9. Сарын нэгдсэн тайлан */
export function summary(s: AppState, from: Day, to: Day, today: Day) {
  const orders = live(s, from, to).filter((o) => o.day <= today)
  const finished = done(s, from, to)
  const planned = orders.reduce((n, o) => n + o.portions, 0)
  const made = finished.reduce((n, o) => n + o.made!, 0)
  const served = finished.reduce((n, o) => n + o.served!, 0)
  const cost = dailyCost(s, from, to).reduce((n, d) => n + d.cost, 0)
  const norm = normVsActual(s, from, to)
  const waste = wasteReport(s, from, to)
  const hygiene = hygieneReport(s, from, to, today)
  const due = hygiene.reduce((n, r) => n + r.due, 0)
  return {
    planned, made, served, cost, perPortion: served ? cost / served : null, budget: s.settings.budgetPerPortion * served,
    normDiffCost: norm.lines.reduce((n, l) => n + l.diffCost, 0), topOver: norm.lines.filter((l) => l.diffCost > 0).slice(0, 3),
    wasteCost: waste.reduce((n, w) => n + w.cost, 0), wastePercent: made ? ((made - served) / made) * 100 : null,
    hygienePercent: due ? (hygiene.reduce((n, r) => n + r.done, 0) / due) * 100 : null, perHour: hoursReport(s, from, to).perHour,
  }
}

export interface Alert { level: 'high' | 'mid'; module: Module; text: string; href: string }
/** `#stock-purchases` → `stock` */
export const pageOf = (href: string) => href.slice(1).split('-')[0]!
const mealOrder: Record<Meal, number> = { Өглөө: 0, Өдөр: 1, Орой: 2 }
export const sortOrders = <T extends { day: Day; meal: Meal }>(list: readonly T[]) =>
  [...list].sort((a, b) => a.day.localeCompare(b.day) || mealOrder[a.meal] - mealOrder[b.meal])

/** Анхаарах зүйлс, эрсдэлээр эрэмбэлсэн */
export function alerts(s: AppState, today: Day): Alert[] {
  const out: Alert[] = []
  const add = (level: Alert['level'], module: Module, href: string, text: string) => out.push({ level, module, href, text })
  const n = (list: readonly unknown[]) => list.length

  const late = s.orders.filter((o) => o.day < today && (o.status === 'planned' || o.status === 'started'))
  if (n(late)) add('high', 'production', '#production', `${n(late)} өнгөрсөн даалгавар дуусаагүй`)
  const free = s.orders.filter((o) => o.day === today && o.status === 'planned' && !o.assigneeId)
  if (n(free)) add('high', 'production', '#production', `Өнөөдрийн ${n(free)} даалгавар хариуцагчгүй`)

  const sent = s.kitchenSlips.filter((x) => x.status === 'sent')
  if (n(sent)) add('high', 'production', '#kitchen', `Агуулахаас ${sent.reduce((k, x) => k + n(x.lines), 0)} бараа ирсэн, хүлээж авна`)
  const forgotten = sent.filter((x) => x.day < today)
  if (n(forgotten)) add('high', 'stock', '#stock-give', `${n(forgotten)} олголтыг гал тогоо хүлээж аваагүй`)
  const short = s.orders.filter((o) => o.status === 'started' && o.shortages.length)
  const name = (id: string) => s.ingredients.find((i) => i.id === id)?.name
  if (n(short)) add('mid', 'production', `#production-${short[0]!.id}`, `${n(short)} хоол дутуу орцтой эхэлсэн: ${[...new Set(short.flatMap((o) => o.shortages.map((x) => name(x.ingredientId))))].join(', ')}`)
  const lacking = kitchenNeed(s, today, today).filter((x) => x.give && short.some((o) => o.shortages.some((y) => y.ingredientId === x.ingredient.id)))
  if (n(lacking)) add('high', 'stock', '#stock-give', `Гал тогоонд дутсан: ${lacking.map((x) => x.ingredient.name).join(', ')}`)
  const opened = activeDay(s)
  if (opened && opened.day < today) add('high', 'production', '#kitchen', `${opened.day}-ны өдрийн хаалт хийгдээгүй`)
  if (!opened && s.orders.some((o) => o.day === today && o.status === 'planned')) add('mid', 'production', '#kitchen', 'Өдрийн нээлт хийгдээгүй')
  const toGive = opened?.day === today ? kitchenNeed(s, today, today).filter((x) => x.give && !lacking.includes(x)) : []
  if (n(toGive)) add('high', 'stock', '#stock-give', `Гал тогоо нээгдсэн, ${n(toGive)} бараа олгоно`)
  const uncounted = (last: Day | undefined, first: Day | undefined) => (last ?? first ? daysBetween((last ?? first)!, today) : 0)
  const kitchenDays = uncounted(fullCounts(s).at(-1)?.day, s.kitchenMoves[0]?.day), stockDays = uncounted(s.counts.at(-1)?.day, s.moves[0]?.day)
  if (kitchenDays >= countEveryDays) add('mid', 'production', '#kitchen-count', `Гал тогоог ${kitchenDays} хоног тоолоогүй`)
  if (stockDays >= countEveryDays) add('mid', 'stock', '#stock-count', `Агуулахыг ${stockDays} хоног тоолоогүй`)
  if (openHandover(s)) add('mid', 'production', '#kitchen', 'Ээлжийг дараагийн ээлж хүлээж аваагүй')

  const stock = stockReport(s, today)
  for (const r of stock.filter((x) => x.expired)) add('high', 'stock', '#stock-expiry', `${r.ingredient.name}: хугацаа ${r.expiry}-нд дууссан, акт хийнэ`)
  for (const r of stock.filter((x) => x.expiring)) add('mid', 'stock', '#stock-expiry', `${r.ingredient.name}: хугацаа ${r.expiry}-нд дуусна`)
  for (const r of expiryRows(s, today)) if (r.place === 'kitchen' && r.left !== null && r.left <= 3) add(r.left < 0 ? 'high' : 'mid', 'production', '#kitchen-stock', `Гал тогоонд ${r.ingredient.name}: хугацаа ${r.expiry}-нд ${r.left < 0 ? 'дууссан, актална' : 'дуусна'}`)
  for (const d of s.supplierDocs) if (d.until && !d.removedDay && daysBetween(today, d.until) <= 30) {
    const left = daysBetween(today, d.until)
    add(left <= 7 ? 'high' : 'mid', 'stock', '#stock-suppliers', `${s.suppliers.find((x) => x.id === d.supplierId)?.name}, ${docKinds[d.kind].toLowerCase()}: ${left < 0 ? 'хугацаа дууссан' : `${left} хоногийн дараа дуусна`}`)
  }
  const low = stock.filter((x) => x.low)
  if (n(low)) add('mid', 'stock', '#stock-purchases', `${n(low)} бараа доод үлдэгдлээс бага: ${low.slice(0, 3).map((x) => x.ingredient.name).join(', ')}${n(low) > 3 ? '…' : ''}`)
  const latePo = s.purchases.filter((p) => p.status === 'approved' && p.dueDay < today)
  if (n(latePo)) add('high', 'stock', '#stock-purchases', `Хугацаа хэтэрсэн захиалга: ${latePo.map((p) => p.no).join(', ')}`)
  const waiting = s.purchases.filter((p) => p.status === 'draft')
  if (n(waiting)) add('mid', 'stock', '#stock-purchases', `${n(waiting)} захиалга батлуулахаар хүлээж байна`)
  const unpaid = s.purchases.filter((p) => p.status === 'received')
  if (n(unpaid)) add('mid', 'payment', '#stock-purchases', `${n(unpaid)} захиалгын төлбөр хийгдээгүй`)

  const violations = s.violations.filter((x) => violationState(x) === 'open'), lateFix = violations.filter((x) => x.dueDay < today)
  if (n(lateFix)) add('high', 'hygiene', '#hygiene-violations', `${n(lateFix)} зөрчлийн засах хугацаа хэтэрсэн`)
  if (n(violations) > n(lateFix)) add('mid', 'hygiene', '#hygiene-violations', `${n(violations) - n(lateFix)} зөрчил засагдаагүй`)
  const toVerify = s.violations.filter((x) => violationState(x) === 'fixed')
  if (n(toVerify)) add('mid', 'hygiene', '#hygiene-violations', `${n(toVerify)} зөрчлийг зассан, шалгаж хаана`)
  const health = healthOf(s, today), working = s.orders.filter((o) => o.day === today && (o.status === 'planned' || o.status === 'started'))
  if (n(working) && !health.size && n(foodHandlers(s))) add('mid', 'hygiene', '#hygiene', 'Ажилчдын өдрийн үзлэг хийгдээгүй')
  const unfit = new Set(working.filter((o) => o.assigneeId && health.get(o.assigneeId)?.ok === false).map((o) => o.assigneeId!))
  if (unfit.size) add('high', 'production', '#production', `Өнөөдөр ажиллахгүй ${unfit.size} хүнд хоол оноосон байна`)
  const badTemp = s.tempLogs.filter((l) => l.day === today && !l.ok)
  if (n(badTemp)) add('high', 'hygiene', '#hygiene', `Өнөөдөр ${n(badTemp)} хэмжилт нормоос гадуур`)
  const unmeasured = pointsOn(s, today).filter((p) => !s.tempLogs.some((l) => l.day === today && l.pointId === p.id))
  if (n(unmeasured)) add('mid', 'hygiene', '#hygiene', `Өнөөдөр хэм аваагүй: ${unmeasured.map((p) => p.name).join(', ')}`)
  const offTemp = s.orders.filter((o) => o.status === 'started' && dishTempsOf(s, o.id).at(-1)?.ok === false)
  if (n(offTemp)) add('high', 'production', `#production-${offTemp[0]!.id}`, `${n(offTemp)} хоолны хэм нормоос гадуур, дахин хэмжинэ`)
  const untasted = s.orders.filter((o) => o.status === 'done' && o.served! > 0 && o.day >= addDays(today, -1) && !qualityOf(s, o.id))
  if (n(untasted)) add('mid', 'production', `#production-${untasted[0]!.id}`, `${n(untasted)} хоолны чанарын шалгалт бүртгэгдээгүй`)
  const sampled = new Set(s.samples.map((x) => x.orderId))
  const noSample = s.orders.filter((o) => o.status === 'done' && o.day >= addDays(today, -1) && !sampled.has(o.id))
  if (n(noSample)) add('high', 'hygiene', '#hygiene-samples', `${n(noSample)} хоолны дээж аваагүй`)
  const discard = s.samples.filter((x) => !x.discardedDay && x.keepUntil < today)
  if (n(discard)) add('mid', 'hygiene', '#hygiene-samples', `${n(discard)} дээжийн хугацаа болсон, устгана`)
  const gaps = taskGaps(s, today).filter((g) => g.level === 'high')
  if (gaps.length) add('high', 'tasks', gaps.length === 1 ? `#tasks-${gaps[0]!.task.id}` : '#tasks-plan', gaps.length === 1 ? `${gaps[0]!.task.name}: хариуцах хүн алга` : `Заавал хийх ${gaps.length} ажилд хариуцах хүн алга`)
  for (const d of dutyStatus(s, today)) {
    if (d.daysLeft < 0) add('high', 'hygiene', '#hygiene-duties', `${d.duty.name}: ${-d.daysLeft} хоног хоцорсон`)
    else if (d.duty.everyDays > 7 && d.daysLeft <= 14) add('mid', 'hygiene', '#hygiene-duties', `${d.duty.name}: ${d.daysLeft} хоног үлдсэн`)
  }
  for (const d of s.docs) {
    const left = daysBetween(today, d.to)
    if (left <= 30) add(left <= 7 ? 'high' : 'mid', 'hygiene', '#hygiene-docs', left < 0 ? `${d.name}: хугацаа ${-left} хоногийн өмнө дууссан` : `${d.name}: ${left} хоногийн дараа дуусна`)
  }
  for (const e of s.employees.filter((x) => x.status === 'ACTIVE')) for (const key of Object.keys(certNames) as (keyof Certs)[]) {
    const to = s.certs[e.id]?.[key]
    if (!to) continue
    const left = daysBetween(today, to)
    if (left <= 30) add(left < 0 ? 'high' : 'mid', 'staff', `#staff-${e.id}`, `${fullName(e)}: ${certNames[key]} ${left < 0 ? 'дууссан' : `${left} хоног үлдсэн`}`)
  }
  for (const e of equipmentStatus(s, today)) {
    if (e.open.length) add(e.stopped ? 'high' : 'mid', 'facility', '#facility', `${e.equipment.name}: ${e.stopped ? 'ажиллахгүй байна' : 'эвдрэл засагдаагүй'}, ${daysBetween(e.open[0]!.day, today) ? `${daysBetween(e.open[0]!.day, today)} хоног` : 'өнөөдрөөс'}`)
    if (e.daysLeft !== null && e.daysLeft <= 7) add(e.daysLeft < 0 ? 'high' : 'mid', 'facility', '#facility', `${e.equipment.name}: үйлчилгээ ${e.daysLeft < 0 ? `${-e.daysLeft} хоног хоцорсон` : `${e.daysLeft} хоног үлдсэн`}`)
  }
  const lowSupply = supplyStatus(s).filter((x) => x.low)
  if (n(lowSupply)) add('mid', 'facility', '#facility-supplies', `Аж ахуйн ${n(lowSupply)} бараа дутуу: ${lowSupply.slice(0, 3).map((x) => x.supply.name).join(', ')}${n(lowSupply) > 3 ? '…' : ''}`)
  const drafts = s.recipes.filter((r) => r.status === 'draft')
  if (n(drafts)) add('mid', 'recipes', '#recipes', `${n(drafts)} карт батлуулахаар хүлээж байна`)
  for (const { order: o, forecast: f } of portionGaps(s, today)) add('mid', 'menu', '#menu-people', `${o.day === today ? 'Өнөөдөр' : 'Маргааш'}, ${o.meal.toLowerCase()}: ${o.portions} порц төлөвлөсөн, ${f.people} хүн ирэх төлөвтэй`)
  const nextWeek = s.menus.find((m) => m.status === 'draft' && m.items.length && addDays(m.weekStart, 6) >= today)
  if (nextWeek) add('mid', 'menu', `#menu-${nextWeek.weekStart}`, `${nextWeek.weekStart}-нд эхлэх цэс батлагдаагүй`)
  return out.sort((a, b) => Number(b.level === 'high') - Number(a.level === 'high'))
}
