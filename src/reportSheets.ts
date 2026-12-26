// Тайлан бүрийн Excel хуудас. Тоо нь дэлгэц дээрхтэй нэг функцээс гарна.
import { baseSize } from './domain/costing'
import { causes, costChange, type Cause } from './domain/costChange'
import type { Day } from './domain/dates'
import { facilityCost } from './domain/facility'
import { fullName } from './domain/names'
import { dailyCost, hoursReport, hygieneReport, normVsActual, planVsMade, stockReport, summary, supplierReport, wasteReport } from './domain/reports'
import type { AppState } from './domain/types'
import { bigUnit } from './ui'
import type { Cell, Format, Sheet } from './xlsx'

export const reportNames = ['Нэгдсэн тайлан', 'Цэс ба гүйцэтгэл', 'Норм ба бодит', 'Порцын өртөг', 'Хаягдал', 'Үлдэгдэл, хугацаа', 'Нийлүүлэгч', 'Ажилтны цаг', 'Эрүүл ахуй', 'Аж ахуйн зардал', 'Өртгийн шалтгаан'] as const
/** Дэлгэцэд харагдах дараалал: шалтгаан нь өртгийнхөө хажууд */
export const reportOrder = [0, 1, 2, 3, 10, 4, 5, 6, 7, 8, 9] as const

export function reportSheet(s: AppState, n: number, from: Day, to: Day, today: Day): Sheet {
  const make = (head: [string, Format][], rows: Cell[][]): Sheet => ({ name: reportNames[n]!, head, rows })
  if (n === 1) return make([['Өдөр', 'text'], ['Хоолны цаг', 'text'], ['Хоол', 'text'], ['Картын хувилбар', 'count'], ['Төлөвлөсөн', 'count'], ['Хийсэн', 'count'], ['Гарсан', 'count']], planVsMade(s, from, to).map((r) => [r.order.day, r.order.meal, r.name, r.order.version, r.planned, r.made, r.served]))
  if (n === 2) return make([['Орц', 'text'], ['Нэгж', 'text'], ['Авсан', 'qty'], ['Нормоор', 'qty'], ['Бодит', 'qty'], ['Зөрүү', 'qty'], ['Зөрүү, %', 'percent'], ['Зөрүү, ₮', 'money']],
    normVsActual(s, from, to).lines.map((l) => { const k = baseSize(l.ingredient.unit); return [l.ingredient.name, bigUnit(l.ingredient.unit), l.issued / k, l.norm / k, l.actual / k, l.diff / k, l.percent, l.diffCost] }))
  if (n === 3) return make([['Өдөр', 'text'], ['Гарсан порц', 'count'], ['Нийт өртөг, ₮', 'money'], ['Порцын өртөг, ₮', 'money'], ['Төсөв, ₮', 'money'], ['Төсвөөс, ₮', 'money']],
    dailyCost(s, from, to).map((d) => [d.day, d.served, d.cost, d.perPortion, s.settings.budgetPerPortion, d.perPortion === null ? null : d.perPortion - s.settings.budgetPerPortion]))
  if (n === 4) return make([['Шалтгаан', 'text'], ['Порц', 'count'], ['Өртөг, ₮', 'money']], wasteReport(s, from, to).map((r) => [r.reason, r.portions || null, r.cost]))
  if (n === 5) return make([['Бараа', 'text'], ['Нэгж', 'text'], ['Үлдэгдэл', 'qty'], ['Доод хэмжээ', 'qty'], ['Дуусах', 'text'], ['Үнэлгээ, ₮', 'money'], ['Төлөв', 'text']],
    stockReport(s, today).filter((r) => r.qty > 0 || r.low).map((r) => { const k = baseSize(r.ingredient.unit); return [r.ingredient.name, bigUnit(r.ingredient.unit), r.qty / k, r.level.min / k, r.expiry, r.value, [r.expired && 'хугацаа дууссан', r.expiring && 'дуусах дөхсөн', r.low && 'дутуу'].filter(Boolean).join(', ')] }))
  if (n === 6) return make([['Нийлүүлэгч', 'text'], ['Захиалга', 'count'], ['Хугацаандаа, %', 'percent'], ['Бүрэн, %', 'percent'], ['Чанартай, %', 'percent']], supplierReport(s, from, to).map((r) => [r.supplier.name, r.orders, r.onTime, r.complete, r.quality]))
  if (n === 7) return make([['Ажилтан', 'text'], ['Төлөвлөсөн цаг', 'qty'], ['Ажилласан цаг', 'qty'], ['Бүртгээгүй ээлж', 'count']], hoursReport(s, from, to).rows.map((x) => [fullName(x.employee), x.planned, x.worked, x.missing]))
  if (n === 8) return make([['Бүртгэл', 'text'], ['Хийх ёстой', 'count'], ['Хийсэн', 'count'], ['Биелэлт, %', 'percent']], hygieneReport(s, from, to, today).map((r) => [r.name, r.due, r.done, r.due ? (r.done / r.due) * 100 : null]))
  if (n === 9) return make([['Зардал', 'text'], ['Бүртгэл', 'count'], ['Дүн, ₮', 'money']], facilityCost(s, from, to).rows.map((x) => [x.name, x.count, x.cost]))
  if (n === 10) {
    const r = costChange(s, from, to)
    return make([['Үзүүлэлт', 'text'], ['₮ / порц', 'qty'], ['Тайлбар', 'text']], !r ? [['Харьцуулах өгөгдөл дутуу', null, null]] : [
      ['Өмнөх хугацаа', r.before, `${r.beforeFrom} – ${r.beforeTo}`], ...(Object.keys(causes) as Cause[]).map((c): Cell[] => [causes[c], r.effect[c], null]), ['Энэ хугацаа', r.now, `${from} – ${to}`],
      ...r.goods.map((g): Cell[] => [`Үнэ: ${g.ingredient.name}`, g.perPortion, `${Math.round(g.old).toLocaleString('en-US')} → ${Math.round(g.price).toLocaleString('en-US')} ₮, ${bigUnit(g.ingredient.unit)}`]),
    ])
  }
  const r = summary(s, from, to, today)
  return make([['Үзүүлэлт', 'text'], ['Дүн', 'qty'], ['Нэгж', 'text']], [
    ['Хугацаа', null, `${from} – ${to}`], ['Төлөвлөсөн', r.planned, 'порц'], ['Хийсэн', r.made, 'порц'], ['Гарсан', r.served, 'порц'], ['Хүнсний нийт өртөг', r.cost, '₮'], ['Порцын өртөг', r.perPortion, '₮'],
    ['Порцын төсөв', s.settings.budgetPerPortion, '₮'], ['Төсвөөс', r.served ? r.cost - r.budget : null, '₮'], ['Нормоос зөрсөн', r.normDiffCost, '₮'], ['Хаягдал', r.wastePercent, '%'], ['Хаягдлын өртөг', r.wasteCost, '₮'],
    ['Нэг хүн-цагт', r.perHour, 'порц'], ['Эрүүл ахуйн биелэлт', r.hygienePercent, '%'],
  ])
}
