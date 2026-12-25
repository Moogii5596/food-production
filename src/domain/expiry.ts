// Хугацааны хяналт (FEFO: дуусах хугацаа ойр нь түрүүлж гарна). Агуулах, гал тогооны багц бүр.
import type { Day } from './dates'
import { daysBetween } from './dates'
import { fail } from './errors'
import { kitchenLine, kitchenOf, kitchenWriteOff } from './kitchen'
import { expiredQty, stockLine, stockOf, tiny, writeOff } from './stock'
import type { AppState, Command, Ingredient } from './types'

export const places = { stock: 'Агуулах', kitchen: 'Гал тогоо' } as const
export type Place = keyof typeof places
export interface ExpiryRow { key: string; ingredient: Ingredient; place: Place; qty: number; expiry: Day | null; madeDay: Day | null; left: number | null }

/** Бүх багц, дуусах хугацаагаар. Огноогүй нь сүүлд. */
export function expiryRows(s: AppState, today: Day): ExpiryRow[] {
  const maps = { stock: stockOf(s.moves), kitchen: kitchenOf(s.kitchenMoves) }
  return (Object.keys(places) as Place[]).flatMap((place) => s.ingredients.flatMap((ingredient) => {
    const same = new Map<string, ExpiryRow>()
    for (const l of maps[place].get(ingredient.id)?.lots ?? []) {
      const key = `${place}:${ingredient.id}:${l.expiry}:${l.madeDay}`, old = same.get(key)
      same.set(key, { key, ingredient, place, qty: l.qty + (old?.qty ?? 0), expiry: l.expiry, madeDay: l.madeDay, left: l.expiry ? daysBetween(today, l.expiry) : null })
    }
    return [...same.values()].filter((r) => r.qty > tiny(ingredient.unit))
  })).sort((a, b) => (a.expiry ?? '9999').localeCompare(b.expiry ?? '9999'))
}
/** Хугацаа дууссан бүх багцыг нэг дор актална. Акт хамгийн эрт дуусахаас нь хасдаг тул яг тэр багцууд гарна. */
export const discardExpired = (place: Place, ingredientId: string): Command => (s, c) => {
  const qty = expiredQty(place === 'stock' ? stockLine(s, ingredientId) : kitchenLine(s, ingredientId), c.today)
  if (!qty) fail('Хугацаа дууссан бараа алга')
  return (place === 'stock' ? writeOff : kitchenWriteOff)(ingredientId, qty, 'Хугацаа дууссан')(s, c)
}
