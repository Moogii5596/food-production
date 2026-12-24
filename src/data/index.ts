// Demo өгөгдөл. Дараа нь датабаазаар солих тул дэлгэцүүд зөвхөн эндээс авна.
import type { Ingredient, Recipe } from '../types'
import ingredientsJson from './ingredients.json'
import recipesJson from './recipes.json'

export const ingredients = new Map((ingredientsJson as Ingredient[]).map((i) => [i.id, i]))
export const recipes = recipesJson as Recipe[]
