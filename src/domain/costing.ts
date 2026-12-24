import { fail } from './errors'
import type { Ingredient, RecipeItem, Unit } from './types'

/** ЖИШЭЭ хувь. Бодит хэмжилтээр солино. */
export const defaultRates = { seasoning: 0.03, productionLoss: 0.04 }

export const baseSize = (unit: Unit) => (unit === 'ш' ? 1 : 1000)

/** Бохир = цэвэр ÷ цэвэр гарц */
export function grossQty(netQty: number, yieldRate: number): number {
  if (!(yieldRate > 0 && yieldRate <= 1)) fail(`Цэвэр гарц буруу: ${yieldRate}`)
  return netQty / yieldRate
}

export function costRecipe(
  recipe: { items: readonly RecipeItem[] },
  ingredients: ReadonlyMap<string, Ingredient>,
  rates = defaultRates,
) {
  const lines = recipe.items.map((item) => {
    const ingredient = ingredients.get(item.ingredientId) ?? fail(`${item.ingredientId} орц олдсонгүй`)
    const gross = grossQty(item.netQty, ingredient.yieldRate)
    return { ingredient, net: item.netQty, gross, cost: (gross / baseSize(ingredient.unit)) * ingredient.pricePerBase }
  })
  const ingredientCost = lines.reduce((sum, l) => sum + l.cost, 0)
  const seasoning = ingredientCost * rates.seasoning
  const productionLoss = ingredientCost * rates.productionLoss
  return { lines, ingredientCost, seasoning, productionLoss, total: ingredientCost + seasoning + productionLoss }
}
