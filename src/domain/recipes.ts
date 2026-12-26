import { defaultGuides } from '../data/guides'
import { can, log, require } from './access'
import { costRecipe } from './costing'
import { isDay } from './dates'
import { fail, need, positive } from './errors'
import { cleanName, normalizeName } from './names'
import type { AppState, Command, Ingredient, Recipe, RecipeFields, Settings } from './types'

export const ingredientMap = (s: Pick<AppState, 'ingredients'>) => new Map(s.ingredients.map((i) => [i.id, i]))
export const rates = (x: Settings) => ({ seasoning: x.seasoning, productionLoss: x.productionLoss })
export const versionsOf = (s: AppState, id: string) => s.recipes.filter((r) => r.id === id).sort((a, b) => b.version - a.version)
export const approvedRecipe = (s: AppState, id: string) => s.recipes.find((r) => r.id === id && r.status === 'approved')
export const draftRecipe = (s: AppState, id: string) => s.recipes.find((r) => r.id === id && r.status === 'draft')
export const approvedRecipes = (s: AppState) => s.recipes.filter((r) => r.status === 'approved')
/** Жагсаалтад: батлагдсан нь, байхгүй бол ноорог */
export const recipeHeads = (s: AppState) =>
  [...new Set(s.recipes.map((r) => r.id))].map((id) => approvedRecipe(s, id) ?? versionsOf(s, id)[0]!)

/** Жорын төслийн хоолны дугаар. Байхгүй бол null */
export const guideOf = (s: AppState, recipeId: string) => (s.recipeGuides.find((x) => x.recipeId === recipeId)?.guide ?? defaultGuides[recipeId]) || null
/** `text`: дугаар, эсвэл `…/mealrecipe#дугаар` холбоос бүтнээрээ. Хоосон бол холбоог салгана. */
export const saveRecipeGuide = (recipeId: string, text: string): Command => (s, c) => {
  if (!can(s, c.userId, 'tasks', 'edit')) require(s, c, 'recipes', 'edit')
  const r = need(versionsOf(s, recipeId)[0], 'Карт олдсонгүй'), guide = text.trim().replace(/^.*#/, '')
  if (!/^[a-z0-9-]{0,60}$/.test(guide)) fail('Холбоос нь «…/mealrecipe#хоолны-нэр» хэлбэртэй байна')
  return log({ ...s, recipeGuides: [...s.recipeGuides.filter((x) => x.recipeId !== recipeId), { recipeId, guide }] }, c, `Жорын заавар: ${r.name}, ${guide || 'холбоогүй'}`)
}

export function allergensOf(s: AppState, r: RecipeFields) {
  const map = ingredientMap(s)
  return [...new Set(r.items.flatMap((i) => map.get(i.ingredientId)?.allergens ?? []))].sort()
}
/** Албан шаардлагад байх ёстой, картад дутуу зүйл */
export const missingFields = (r: RecipeFields) =>
  [!r.method.trim() && 'хийх арга', r.minutes === null && 'хугацаа', r.kcal === null && 'илчлэг'].filter((x): x is string => !!x)

function checkFields(s: AppState, f: RecipeFields, exceptId?: string): RecipeFields {
  const name = cleanName(f.name) || fail('Хоолны нэр оруулна уу')
  if (!f.category.trim()) fail('Төрөл сонгоно уу')
  if (s.recipes.some((r) => r.id !== exceptId && normalizeName(r.name) === normalizeName(name))) fail(`«${name}» карт бүртгэлтэй байна`)
  if (f.items.length === 0) fail('Дор хаяж нэг орц нэмнэ үү')
  if (new Set(f.items.map((i) => i.ingredientId)).size !== f.items.length) fail('Нэг орц хоёр удаа орсон байна')
  for (const i of f.items) positive(i.netQty, 'Орцын хэмжээ')
  if (f.minutes !== null) positive(f.minutes, 'Хугацаа')
  if (f.kcal !== null) positive(f.kcal, 'Илчлэг')
  costRecipe(f, ingredientMap(s))
  return { ...f, name, method: f.method.trim() }
}

/** Шинэ карт (`id` null) эсвэл шинэ хувилбарын ноорог. Батлагдсан хувилбар хөндөгдөхгүй. */
export const saveRecipeDraft = (id: string | null, fields: RecipeFields): Command => (s, c) => {
  require(s, c, 'recipes', 'edit')
  const f = checkFields(s, fields, id ?? undefined)
  if (id && !s.recipes.some((r) => r.id === id)) fail('Карт олдсонгүй')
  const nextNo = Math.max(0, ...s.recipes.map((r) => Number(r.id.slice(3)) || 0)) + 1
  const key = id ?? `TK-${String(nextNo).padStart(3, '0')}`
  const draft = draftRecipe(s, key)
  const version = draft?.version ?? (versionsOf(s, key)[0]?.version ?? 0) + 1
  const next: Recipe = { ...f, id: key, version, status: 'draft', approvedBy: null, approvedAt: null }
  const recipes = draft ? s.recipes.map((r) => (r === draft ? next : r)) : [...s.recipes, next]
  return log({ ...s, recipes }, c, `Карт ${key} «${f.name}»: ${version}-р хувилбарын ноорог`)
}

export const approveRecipe = (id: string): Command => (s, c) => {
  require(s, c, 'recipes', 'approve')
  const draft = need(draftRecipe(s, id), 'Батлах ноорог алга')
  const recipes = s.recipes.map((r): Recipe =>
    r === draft ? { ...r, status: 'approved', approvedBy: c.userId, approvedAt: c.today }
      : r.id === id && r.status === 'approved' ? { ...r, status: 'archived' } : r)
  return log({ ...s, recipes }, c, `Карт ${id} «${draft.name}»: ${draft.version}-р хувилбарыг батлав`)
}

export type IngredientInput = Pick<Ingredient, 'name' | 'group' | 'unit' | 'yieldRate' | 'pricePerBase' | 'allergens' | 'supplierId'>
export const withPrice = (i: Ingredient, day: string, price: number): Ingredient => {
  if (!isDay(day)) fail('Огноо буруу байна')
  return i.pricePerBase === price ? i : { ...i, pricePerBase: price, prices: [...i.prices.filter((p) => p.day !== day), { day, price }] }
}
export const saveIngredient = (id: string | null, f: IngredientInput): Command => (s, c) => {
  require(s, c, 'norms', 'edit')
  const name = cleanName(f.name) || fail('Орцын нэр оруулна уу')
  if (s.ingredients.some((i) => i.id !== id && normalizeName(i.name) === normalizeName(name))) fail(`«${name}» орц бүртгэлтэй байна`)
  if (!f.group.trim()) fail('Бүлэг оруулна уу')
  if (!(f.yieldRate > 0 && f.yieldRate <= 1)) fail('Цэвэр гарц 1–100% байна')
  positive(f.pricePerBase, 'Үнэ')
  const old = id ? need(s.ingredients.find((i) => i.id === id), 'Орц олдсонгүй') : null
  if (old && old.unit !== f.unit) fail('Нэгжийг солихгүй: хуучин бүртгэл буруу болно')
  const next = old
    ? withPrice({ ...old, ...f, name, pricePerBase: old.pricePerBase }, c.today, f.pricePerBase)
    : { ...f, name, id: c.id(), minStock: 0, maxStock: 0, minDays: 0, maxDays: 0, prices: [{ day: c.today, price: f.pricePerBase }] }
  const ingredients = old ? s.ingredients.map((i) => (i === old ? next : i)) : [...s.ingredients, next]
  return log({ ...s, ingredients }, c, `Орц «${name}»: гарц ${Math.round(f.yieldRate * 100)}%, үнэ ${f.pricePerBase} ₮`)
}
