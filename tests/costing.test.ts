import { describe, expect, it } from 'vitest'
import { costRecipe, grossQty } from '../src/domain/costing'
import { baseState } from '../src/data/base'
import { ingredientMap } from '../src/domain/recipes'
import type { Ingredient } from '../src/domain/types'

describe('grossQty', () => {
  it('цэвэр жинг гарцад хувааж бохир жин гаргана', () => {
    expect(grossQty(90, 0.95)).toBeCloseTo(94.74, 2)
  })
  it.each([0, -1, 1.2, NaN])('буруу гарцыг (%s) хүлээж авахгүй', (y) => {
    expect(() => grossQty(90, y)).toThrow()
  })
})

const stock = { minStock: 0, maxStock: 0, minDays: 0, maxDays: 0, allergens: [], supplierId: null, prices: [] }
describe('costRecipe', () => {
  const items = new Map<string, Ingredient>([
    ['a', { id: 'a', name: 'Мах', group: '', unit: 'г', yieldRate: 0.8, pricePerBase: 10000, ...stock }],
    ['b', { id: 'b', name: 'Өндөг', group: '', unit: 'ш', yieldRate: 1, pricePerBase: 500, ...stock }],
  ])
  const recipe = { items: [{ ingredientId: 'a', netQty: 80 }, { ingredientId: 'b', netQty: 2 }] }
  it('гар тооцоотой таарна', () => {
    // 80 ÷ 0.8 = 100 г = 1000 ₮; 2 ш = 1000 ₮; нийт 2000 ₮, дээр нь 3% + 4%
    const c = costRecipe(recipe, items)
    expect(c.ingredientCost).toBeCloseTo(2000)
    expect(c.total).toBeCloseTo(2140)
  })
  it('байхгүй орцыг чимээгүй алгасахгүй', () => {
    expect(() => costRecipe(recipe, new Map())).toThrow('олдсонгүй')
  })
})

describe('demo өгөгдөл', () => {
  it('код давхардаагүй, бүх карт тооцогдоно', () => {
    const s = baseState('2026-12-01')
    expect(new Set(s.recipes.map((r) => r.id)).size).toBe(50)
    for (const r of s.recipes) expect(costRecipe(r, ingredientMap(s)).total).toBeGreaterThan(0)
  })
})
