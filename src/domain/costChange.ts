// Порцын өртөг яагаад өөрчлөгдсөн: үнэ, цэсийн найрлага, норм хэтрэлт, хаягдал. Дөрвийн нийлбэр нь яг нийт зөрүү.
import { baseSize } from './costing'
import { addDays, dayRange, inRange, type Day } from './dates'
import { dailyCost } from './reports'
import type { AppState } from './types'

export const causes = { price: 'Барааны үнэ', mix: 'Цэсийн найрлага', usage: 'Нормоос зөрсөн', waste: 'Гараагүй порц' } as const
export type Cause = keyof typeof causes

function period(s: AppState, from: Day, to: Day) {
  const unit = new Map(s.ingredients.map((i) => [i.id, i])), goods = new Map<string, { qty: number; cost: number }>()
  let made = 0, served = 0
  for (const o of s.orders) if (o.status === 'done' && inRange(o.day, from, to)) {
    made += o.made!; served += o.served!
    for (const n of o.norm) {
      const g = goods.get(n.ingredientId) ?? { qty: 0, cost: 0 }, qty = (n.gross * o.made!) / baseSize(unit.get(n.ingredientId)!.unit)
      goods.set(n.ingredientId, { qty: g.qty + qty, cost: g.cost + qty * n.price })
    }
  }
  const actual = dailyCost(s, from, to).reduce((n, d) => n + d.cost, 0), norm = [...goods.values()].reduce((n, g) => n + g.cost, 0)
  return { from, to, made, served, actual, norm, goods, perPortion: served ? actual / served : null }
}

/** Сонгосон хугацааг яг өмнөх ижил урттай хугацаатай харьцуулна. Аль нэгэнд нь өгөгдөл байхгүй бол null. */
export function costChange(s: AppState, from: Day, to: Day) {
  const days = dayRange(from, to).length
  const now = period(s, from, to), before = period(s, addDays(from, -days), addDays(from, -1))
  if (!now.served || !before.served || now.actual <= 0 || before.actual <= 0 || now.norm <= 0 || before.norm <= 0) return null
  const oldPrice = (id: string) => { const g = before.goods.get(id); return g?.qty ? g.cost / g.qty : null }
  // Өмнө хэрэглээгүй бараанд үнийн өөрчлөлт гэж байхгүй: найрлагад орно
  const atOld = [...now.goods].reduce((n, [id, g]) => n + (oldPrice(id) ?? g.cost / (g.qty || 1)) * g.qty, 0)
  const a = now.perPortion!, b = before.perPortion!
  // Логарифм дунджийн задаргаа: үржвэрийн хүчин зүйл бүрийг ₮-өөр, үлдэгдэлгүй хуваана
  const scale = Math.abs(a - b) < 1e-9 ? a : (a - b) / Math.log(a / b)
  const effect: Record<Cause, number> = {
    price: scale * Math.log(now.norm / atOld), mix: scale * Math.log((atOld / now.made) / (before.norm / before.made)),
    usage: scale * Math.log((now.actual / now.norm) / (before.actual / before.norm)), waste: scale * Math.log((now.made / now.served) / (before.made / before.served)),
  }
  const goods = [...now.goods].flatMap(([id, g]) => {
    const old = oldPrice(id), price = g.cost / (g.qty || 1)
    return old && Math.abs(price - old) > 0.5 ? [{ ingredient: s.ingredients.find((i) => i.id === id)!, old, price, percent: (price / old - 1) * 100, perPortion: ((price - old) * g.qty) / now.served }] : []
  }).sort((x, y) => Math.abs(y.perPortion) - Math.abs(x.perPortion))
  return { now: a, before: b, diff: a - b, beforeFrom: before.from, beforeTo: before.to, effect, goods }
}
