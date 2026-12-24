import { costRecipe, defaultRates } from './costing'
import type { Ingredient, MenuPlanItem, Recipe } from './types'

export const isValidPortions = (n: number) => Number.isInteger(n) && n >= 1 && n <= 10000

/** Цэсийн бүх хоолны орцыг нэгтгэнэ: ижил орц нэг мөр болно. */
export function menuRequirements(
  items: readonly MenuPlanItem[],
  recipes: ReadonlyMap<string, Recipe>,
  ingredients: ReadonlyMap<string, Ingredient>,
  rates = defaultRates,
) {
  const totals = new Map<string, { ingredient: Ingredient; gross: number; cost: number }>()
  let totalCost = 0
  let portions = 0
  for (const item of items) {
    if (!isValidPortions(item.portions)) throw new Error(`Порцын тоо буруу: ${item.portions}`)
    const recipe = recipes.get(item.recipeId)
    if (!recipe) throw new Error(`${item.recipeId} карт олдсонгүй`)
    const cost = costRecipe(recipe, ingredients, rates)
    totalCost += cost.total * item.portions
    portions += item.portions
    for (const line of cost.lines) {
      const row = totals.get(line.ingredient.id) ?? { ingredient: line.ingredient, gross: 0, cost: 0 }
      row.gross += line.gross * item.portions
      row.cost += line.cost * item.portions
      totals.set(line.ingredient.id, row)
    }
  }
  const order = [...ingredients.keys()]
  const lines = [...totals.values()].sort((a, b) => order.indexOf(a.ingredient.id) - order.indexOf(b.ingredient.id))
  return { lines, ingredientCost: lines.reduce((s, l) => s + l.cost, 0), totalCost, portions }
}
