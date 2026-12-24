import { describe, expect, it } from 'vitest'
import { costRecipe, grossQty } from '../src/costing'
import { ingredients, recipes } from '../src/data'
import type { Ingredient, Recipe } from '../src/types'

describe('grossQty', () => {
  it('цэвэр жинг гарцад хувааж бохир жин гаргана', () => {
    expect(grossQty(90, 0.95)).toBeCloseTo(94.74, 2)
  })
  it.each([0, -1, 1.2, NaN])('буруу гарцыг (%s) хүлээж авахгүй', (y) => {
    expect(() => grossQty(90, y)).toThrow()
  })
})

describe('costRecipe', () => {
  const items = new Map<string, Ingredient>([
    ['a', { id: 'a', name: 'Мах', group: '', unit: 'г', yieldRate: 0.8, pricePerBase: 10000 }],
    ['b', { id: 'b', name: 'Өндөг', group: '', unit: 'ш', yieldRate: 1, pricePerBase: 500 }],
  ])
  const recipe: Recipe = {
    id: 'x', name: '', category: '', version: 1, status: 'draft',
    items: [{ ingredientId: 'a', netQty: 80 }, { ingredientId: 'b', netQty: 2 }],
  }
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
    expect(new Set(recipes.map((r) => r.id)).size).toBe(recipes.length)
    for (const r of recipes) expect(costRecipe(r, ingredients).total).toBeGreaterThan(0)
  })
})
