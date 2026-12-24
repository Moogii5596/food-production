// Demo өгөгдөл. Дараа нь датабаазаар солих тул дэлгэцүүд зөвхөн эндээс авна.
import type { Ingredient, MenuPlanItem, Recipe } from '../types'
import ingredientsJson from './ingredients.json'
import menuJson from './menu.json'
import recipesJson from './recipes.json'

export const ingredients = new Map((ingredientsJson as Ingredient[]).map((i) => [i.id, i]))
export const recipes = recipesJson as Recipe[]
export const recipeById = new Map(recipes.map((r) => [r.id, r]))
/** Зохиомол 200 хүний кемпийн 7 хоног */
export const demoMenu = menuJson as MenuPlanItem[]
