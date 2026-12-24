import { describe, expect, it } from 'vitest'
import { demoMenu, ingredients, recipeById } from '../src/data'
import { menuRequirements } from '../src/requirements'
import type { Ingredient, MenuPlanItem, Recipe } from '../src/types'

const meat: Ingredient = { id: 'a', name: 'Мах', group: '', unit: 'г', yieldRate: 0.8, pricePerBase: 10000 }
const recipe = (id: string, netQty: number): Recipe =>
  ({ id, name: '', category: '', version: 1, status: 'draft', items: [{ ingredientId: 'a', netQty }] })
const rs = new Map([['x', recipe('x', 80)], ['y', recipe('y', 40)]])
const item = (recipeId: string, portions: number): MenuPlanItem => ({ id: recipeId, day: 0, meal: 'Өдөр', recipeId, portions })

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
  it('demo: 10 хоол, 7 хоног, 200 порцоор', () => {
    expect(new Set(demoMenu.map((i) => i.recipeId)).size).toBe(10)
    expect(menuRequirements(demoMenu, recipeById, ingredients).portions).toBe(2800)
  })
})
