// 7 хоногийн цэсийн ноорог. Дүрэм нь ил: төсөв, давталт, дуусах дөхсөн бараа, агуулахын нөөц. Тогооч засаж, менежер батална.
import { costRecipe } from './costing'
import { addDays, dayRange, daysBetween, type Day } from './dates'
import { fail } from './errors'
import { menuOf } from './menu'
import { forecaster } from './people'
import { approvedRecipes, ingredientMap, rates } from './recipes'
import { stockOf, takeLots } from './stock'
import type { AppState, Lot, Meal, Recipe } from './types'

/** Дангаараа хоол болохгүй */
export const sideCategory = 'Салат, дагалдах'
/** Нэг хоолыг ийм хоногт давтахаас зайлсхийнэ (санал) */
export const repeatDays = 14
const soonDays = 3
export interface PlanRow { day: Day; meal: Meal; recipeId: string; portions: number; cost: number; reasons: string[] }

/** Хоосон нүд бүрт нэг хоол. Дарааллаар нь сонгож, дундаж өртөг төсвөөс давбал үнийн жинг нэмээд дахин бодно. */
export function planMenu(s: AppState, week: Day, wanted: readonly Meal[], today: Day): { rows: PlanRow[]; perPortion: number; overBudget: boolean } {
  const map = ingredientMap(s), days = dayRange(week, addDays(week, 6)).filter((d) => d >= today)
  const recipes = approvedRecipes(s).filter((r) => r.category !== sideCategory).map((r) => {
    const cost = costRecipe(r, map, rates(s.settings))
    const meat = cost.lines.filter((l) => l.ingredient.group === 'Мах').sort((a, b) => b.gross - a.gross)[0]
    return { r, cost, main: meat?.ingredient.id ?? null }
  })
  if (!recipes.length) fail('Батлагдсан карт алга')
  const fixed = menuOf(s, week).items, byId = new Map(recipes.map((x) => [x.r.id, x]))
  const slots = days.flatMap((day) => wanted.filter((meal) => !fixed.some((i) => i.day === day && i.meal === meal)).map((meal) => ({ day, meal })))
  const history = s.orders.filter((o) => o.status !== 'cancelled' && o.day >= addDays(week, -60) && o.day < week)
  /** Тэр хоолонд урьд гаргаж байсан төрлүүд. Түүх цөөн бол бүгд. */
  const fits = (meal: Meal, r: Recipe) => {
    const mine = history.filter((o) => o.meal === meal)
    return mine.length < 5 || mine.some((o) => s.recipes.find((x) => x.id === o.recipeId && x.version === o.version)?.category === r.category)
  }
  const pools = new Map(wanted.map((meal) => { const pool = recipes.filter((x) => fits(meal, x.r)); return [meal, pool.length ? pool : recipes] }))
  const varied = new Map([...pools].map(([meal, pool]) => [meal, new Set(pool.map((x) => x.r.category)).size > 1]))
  const forecast = forecaster(s, today), portions = slots.map((x) => forecast(x.day, x.meal).portions)
  const budget = s.settings.budgetPerPortion

  // Энэ долоо хоногоос өмнөх батлагдсан хоолонд орохыг хасна
  const start = new Map([...stockOf(s.moves)].map(([id, l]) => [id, l.lots]))
  for (const o of s.orders) if (o.status === 'planned' && o.day >= today && !fixed.some((i) => i.id === o.menuItemId))
    for (const n of o.norm) start.set(n.ingredientId, takeLots(start.get(n.ingredientId) ?? [], n.gross * o.portions, o.day).left)

  const attempt = (weight: number) => {
    const stock = new Map(start), used: { day: Day; meal: Meal; id: string }[] = [...history.map((o) => ({ day: o.day, meal: o.meal, id: o.recipeId })), ...fixed.map((i) => ({ day: i.day, meal: i.meal, id: i.recipeId }))]
    const rows = slots.map(({ day, meal }, n): PlanRow => {
      const near = used.filter((u) => (u.day === day && u.meal !== meal) || (u.day === addDays(day, -1) && u.meal === meal)).flatMap((u) => byId.get(u.id) ?? [])
      const rated = pools.get(meal)!.map((x) => {
        const gap = used.reduce((m, u) => (u.id === x.r.id ? Math.min(m, Math.abs(daysBetween(u.day, day))) : m), Infinity)
        const taken = x.cost.lines.map((l) => ({ l, lots: takeLots(stock.get(l.ingredient.id) ?? [], l.gross * portions[n]!, day).taken }))
        const share = (f: (lot: Lot) => boolean) => taken.reduce((sum, { l, lots }) => sum + l.cost * (lots.filter(f).reduce((k, lot) => k + lot.qty, 0) / (l.gross * portions[n]! || 1)), 0) / (x.cost.ingredientCost || 1)
        const soon = (lot: Lot) => lot.expiry !== null && lot.expiry <= addDays(week, 6 + soonDays)
        const penalty = (gap < repeatDays ? 12 * (1 - gap / repeatDays) + (gap < 7 ? 10 : 0) : 0)
          + (near.some((y) => y.r.category === x.r.category) && varied.get(meal) ? 1.5 : 0) + (x.main && near.some((y) => y.main === x.main) ? 2 : 0)
          + (budget ? weight * 4 * Math.max(0, x.cost.total / budget - 0.8) : 0) - 6 * Math.min(1, 2 * share(soon)) - share(() => true)
        return { x, gap, penalty, saves: taken.filter(({ lots }) => lots.some(soon)).map(({ l }) => l.ingredient.name) }
      })
      const best = rated.reduce((a, b) => (b.penalty < a.penalty - 1e-9 ? b : a))
      for (const l of best.x.cost.lines) stock.set(l.ingredient.id, takeLots(stock.get(l.ingredient.id) ?? [], l.gross * portions[n]!, day).left)
      used.push({ day, meal, id: best.x.r.id })
      const reasons = [
        best.saves.length ? `дуусах дөхсөн ${best.saves.slice(0, 3).join(', ')} ашиглана` : '',
        best.gap === Infinity ? 'сүүлийн 2 сард гараагүй' : best.gap >= repeatDays ? `${best.gap} хоног гараагүй` : `${best.gap} хоногийн зайтай давтагдана`,
      ].filter(Boolean)
      return { day, meal, recipeId: best.x.r.id, portions: portions[n]!, cost: best.x.cost.total, reasons }
    })
    const total = rows.reduce((k, r) => k + r.portions, 0)
    return { rows, perPortion: total ? rows.reduce((k, r) => k + r.cost * r.portions, 0) / total : 0 }
  }
  let best = attempt(1)
  for (const weight of [2, 4, 8, 16]) {
    if (best.perPortion <= budget) break
    const next = attempt(weight)
    if (next.perPortion < best.perPortion) best = next
  }
  return { ...best, overBudget: best.perPortion > budget }
}
