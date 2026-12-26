import { log, require } from './access'
import { costRecipe } from './costing'
import { addDays, inRange, weekStart, type Day } from './dates'
import { fail, need } from './errors'
import { requireLoaded } from './history'
import { approvedRecipe, ingredientMap, rates } from './recipes'
import { isValidPortions } from './requirements'
import type { AppState, Command, MenuItem, MenuPlan, ProductionOrder } from './types'

export const menuOf = (s: AppState, week: Day): MenuPlan =>
  s.menus.find((m) => m.weekStart === week) ?? { weekStart: week, status: 'draft', items: [], approvedBy: null }
const put = (s: AppState, m: MenuPlan): AppState =>
  ({ ...s, menus: [...s.menus.filter((x) => x.weekStart !== m.weekStart), m] })
const editable = (s: AppState, week: Day) => {
  if (weekStart(week) !== week) fail('7 хоног Даваа гарагаас эхэлнэ')
  requireLoaded(s, week)
  const m = menuOf(s, week)
  if (m.status === 'approved') fail('Батлагдсан цэсийг засахгүй. Эхлээд буцааж нээнэ үү')
  return m
}

export const saveMenuItem = (week: Day, item: MenuItem): Command => (s, c) => {
  require(s, c, 'menu', 'edit')
  const m = editable(s, week)
  if (!inRange(item.day, week, addDays(week, 6))) fail('Өдөр энэ 7 хоногт хамаарахгүй')
  need(approvedRecipe(s, item.recipeId), 'Цэсэнд зөвхөн батлагдсан карттай хоол орно')
  const exists = m.items.some((i) => i.id === item.id)
  return put(s, { ...m, items: exists ? m.items.map((i) => (i.id === item.id ? item : i)) : [...m.items, item] })
}
export const removeMenuItem = (week: Day, id: string): Command => (s, c) => {
  require(s, c, 'menu', 'edit')
  const m = editable(s, week)
  return put(s, { ...m, items: m.items.filter((i) => i.id !== id) })
}
/** Өмнөх 7 хоногоос хуулна (21 хоногийн эргэлт бол `weeksBack` = 3) */
export const copyMenu = (week: Day, weeksBack: number): Command => (s, c) => {
  require(s, c, 'menu', 'edit')
  const m = editable(s, week)
  if (m.items.length) fail('Цэс хоосон биш байна')
  const from = menuOf(s, addDays(week, -7 * weeksBack))
  const items = from.items.filter((i) => approvedRecipe(s, i.recipeId))
    .map((i) => ({ ...i, id: c.id(), day: addDays(i.day, 7 * weeksBack) }))
  if (!items.length) fail(`${from.weekStart}-нд эхэлсэн 7 хоногт хуулах цэс алга`)
  return log(put(s, { ...m, items }), c, `Цэс ${week}: ${from.weekStart}-ны цэсээс хуулав`)
}

/** Санал болгосон хоолнуудыг хоосон нүдэнд нэг дор. Хоол бүр ердийн дүрмээр шалгагдана. */
export const fillMenu = (week: Day, items: readonly MenuItem[]): Command => (s, c) => {
  if (!items.length) fail('Нэмэх хоол алга')
  const taken = new Set(menuOf(s, week).items.map((i) => `${i.day}|${i.meal}`))
  if (items.some((i) => taken.has(`${i.day}|${i.meal}`))) fail('Цэс хооронд нь өөрчлөгдсөн байна. Саналыг дахин гаргана уу')
  if (items.some((i) => !isValidPortions(i.portions))) fail('Порцын тоо 1–10,000 хооронд бүхэл тоо байна')
  return log(items.reduce((n, i) => saveMenuItem(week, i)(n, c), s), c, `Цэс ${week}: саналаар ${items.length} хоол нэмэв`)
}
/** Батлагдсан ч эхлээгүй хоолны порц. Норм порцоор үрждэг тул орцын хэрэгцээ дагаж өөрчлөгдөнө. */
export const changePortions = (orderId: string, portions: number): Command => (s, c) => {
  require(s, c, 'menu', 'approve')
  const o = need(s.orders.find((x) => x.id === orderId), 'Даалгавар олдсонгүй')
  if (o.status !== 'planned') fail('Эхэлсэн, дууссан хоолны порцыг өөрчлөхгүй')
  if (!isValidPortions(portions)) fail('Порцын тоо 1–10,000 хооронд бүхэл тоо байна')
  if (portions === o.portions) return s
  const menus = s.menus.map((m) => (m.items.some((i) => i.id === o.menuItemId) ? { ...m, items: m.items.map((i) => (i.id === o.menuItemId ? { ...i, portions } : i)) } : m))
  return log({ ...s, menus, orders: s.orders.map((x) => (x === o ? { ...o, portions } : x)) }, c, `Порц: ${o.day} ${o.meal}, ${o.portions} → ${portions}`)
}

/** Батлахад хоол бүрээр даалгавар үүснэ: картын хувилбар, норм, үнэ тухайн үеийнхээрээ хадгалагдана. */
export const approveMenu = (week: Day): Command => (s, c) => {
  require(s, c, 'menu', 'approve')
  const m = editable(s, week)
  if (!m.items.length) fail('Хоосон цэсийг батлахгүй')
  const map = ingredientMap(s)
  const live = new Set(s.orders.filter((o) => o.status !== 'cancelled').map((o) => o.menuItemId))
  const orders = m.items.filter((i) => !live.has(i.id)).map((i): ProductionOrder => {
    if (!isValidPortions(i.portions)) fail('Порцын тоо 1–10,000 хооронд бүхэл тоо байна')
    const r = need(approvedRecipe(s, i.recipeId), 'Цэсэнд батлагдаагүй карт байна')
    const cost = costRecipe(r, map, rates(s.settings))
    return {
      id: c.id(), menuItemId: i.id, day: i.day, meal: i.meal, recipeId: r.id, version: r.version, portions: i.portions,
      norm: cost.lines.map((l) => ({ ingredientId: l.ingredient.id, gross: l.gross, price: l.ingredient.pricePerBase })),
      normCost: cost.total, assigneeId: null, status: 'planned', made: null, served: null, wasteReason: null,
      serveTemp: null, tempAction: null, doneBy: null, shortages: [], shortNote: null,
    }
  })
  const next = put({ ...s, orders: [...s.orders, ...orders] }, { ...m, status: 'approved', approvedBy: c.userId })
  return log(next, c, `Цэс ${week}: батлав, ${orders.length} даалгавар үүсэв`)
}
/** Аль нэг даалгавар эхэлсэн бол нээхгүй. Бусад тохиолдолд даалгаврууд цуцлагдана. */
export const reopenMenu = (week: Day): Command => (s, c) => {
  require(s, c, 'menu', 'approve')
  requireLoaded(s, week)
  const m = menuOf(s, week)
  if (m.status !== 'approved') fail('Цэс батлагдаагүй байна')
  const ids = new Set(m.items.map((i) => i.id))
  const locked = s.orders.filter((o) => ids.has(o.menuItemId) && (o.status === 'started' || o.status === 'done'))
  if (locked.length) fail(`${locked.length} даалгавар эхэлсэн тул цэсийг буцааж нээхгүй`)
  const orders = s.orders.map((o) => (ids.has(o.menuItemId) && o.status === 'planned' ? { ...o, status: 'cancelled' as const } : o))
  return log(put({ ...s, orders }, { ...m, status: 'draft', approvedBy: null }), c, `Цэс ${week}: буцааж нээв`)
}
