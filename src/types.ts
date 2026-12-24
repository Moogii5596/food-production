export type Unit = 'г' | 'мл' | 'ш'

export interface Ingredient {
  id: string
  name: string
  group: string
  unit: Unit
  /** Цэвэр гарц: 0.8 = цэвэрлэсний дараа 80% үлдэнэ */
  yieldRate: number
  /** 1 кг, 1 л эсвэл 1 ширхгийн үнэ, ₮ */
  pricePerBase: number
}

export interface RecipeItem {
  ingredientId: string
  /** Нэг порцын цэвэр хэмжээ, орцын нэгжээр */
  netQty: number
}

export interface Recipe {
  id: string
  name: string
  category: string
  version: number
  status: 'draft' | 'approved'
  items: RecipeItem[]
}

export const meals = ['Өглөө', 'Өдөр', 'Орой'] as const
export type Meal = (typeof meals)[number]

export interface MenuPlanItem {
  id: string
  /** 0 = Даваа, 6 = Ням */
  day: number
  meal: Meal
  recipeId: string
  portions: number
}
