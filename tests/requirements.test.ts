import { describe, expect, it } from 'vitest'
import { menuRequirements } from '../src/domain/requirements'
import type { Ingredient } from '../src/domain/types'

const meat: Ingredient = { id: 'a', name: 'Мах', group: '', unit: 'г', yieldRate: 0.8, pricePerBase: 10000, minStock: 0, maxStock: 0, minDays: 0, maxDays: 0, allergens: [], supplierId: null, prices: [] }
const recipe = (netQty: number) => ({ items: [{ ingredientId: 'a', netQty }] })
const rs = new Map([['x', recipe(80)], ['y', recipe(40)]])
const item = (recipeId: string, portions: number) => ({ recipeId, portions })

describe('menuRequirements', () => {
  it('хоёр хоолны ижил орцыг нэгтгэнэ', () => {
    // 100 г × 200 + 50 г × 100 = 25 кг = 250,000 ₮, дээр нь 7%
    const n = menuRequirements([item('x', 200), item('y', 100)], rs, new Map([['a', meat]]))
    expect(n.lines).toHaveLength(1)
    expect(n.lines[0]!.gross).toBeCloseTo(25000)
    expect(n.totalCost).toBeCloseTo(267500)
    expect(n.portions).toBe(300)
  })
  it.each([0, -5, 1.5, NaN])('буруу порцыг (%s) тооцохгүй', (p) => {
    expect(() => menuRequirements([item('x', p)], rs, new Map([['a', meat]]))).toThrow('Порцын тоо')
  })
})
