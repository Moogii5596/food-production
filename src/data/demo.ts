// Зохиомол 200 хүний кемпийн сүүлийн 3 долоо хоног. Программын жинхэнэ командуудаар үүсгэдэг тул дүрэм зөрчсөн өгөгдөл гарахгүй.
import { addDays, dayRange, weekday, weekStart, type Day } from '../domain/dates'
import * as facility from '../domain/facility'
import * as hygiene from '../domain/hygiene'
import * as inspection from '../domain/inspection'
import * as kitchen from '../domain/kitchen'
import { activeDay, closeDay, dayChecks, handOver, openDay, type DayStep } from '../domain/kitchenDay'
import * as menu from '../domain/menu'
import * as production from '../domain/production'
import * as purchasing from '../domain/purchasing'
import { saveRecipeDraft } from '../domain/recipes'
import { setReserveDays, suggestedDays } from '../domain/reserve'
import { checkQuestions } from '../domain/selfcheck'
import { completeDuty } from '../domain/tasks'
import * as staffing from '../domain/staffing'
import * as stock from '../domain/stock'
import type { Answer, AppState, Command, Meal, ShiftKind, SupplyGroup } from '../domain/types'
import { baseState } from './base'

const user = { manager: 'demo-2', chef: 'demo-3', lead: 'demo-4', keeper: 'demo-11', hygiene: 'demo-12', accountant: 'demo-13' }
const cooks = ['demo-6', 'demo-7', 'demo-8', 'demo-9', 'demo-10']
const lunch = ['Гуляш, нухаш, будаатай', 'Цуйван, үхрийн', 'Шарсан гуя, будаатай', 'Котлет, нухаштай', 'Плов, хонины', 'Будаатай хуурга', 'Терияки тахиа, будаатай']
const dinner = ['Гурилтай шөл', 'Борш', 'Ногоотой шөл', 'Гурилтай шөл', 'Борш', 'Ногоотой шөл', 'Гурилтай шөл']
const shelfDays: Record<string, number> = { Мах: 90, Ногоо: 12, 'Өндөг, сүү': 21 }

const allYes = (step: DayStep) => dayChecks[step].map(({ id }) => ({ id, ok: true }))
export function demoState(today: Day): AppState {
  const thisWeek = weekStart(today)
  const firstWeek = addDays(thisWeek, -14)
  const start = addDays(firstWeek, -4)
  let s = baseState(start)
  let n = 0
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const at = (day: Day, hour: number, userId: string, ...commands: Command[]) => {
    // 24 цагийн бүс +8 тул UTC руу шилжүүлнэ
    const now = new Date(Date.parse(`${day}T00:00:00Z`) + (hour - 8) * 3600000).toISOString()
    for (const command of commands) s = command(s, { userId, now, today: day, id: () => `d${++n}` })
  }
  const recipeId = (name: string) => s.recipes.find((r) => r.name === name)!.id
  const unitOf = (id: string) => s.ingredients.find((i) => i.id === id)!

  const planWeek = (week: Day) => dayRange(week, addDays(week, 6)).flatMap((day, i) =>
    ([['Өдөр', lunch[i]!], ['Орой', dinner[i]!]] as [Meal, string][]).map(([meal, name]) =>
      menu.saveMenuItem(week, { id: `m-${week}-${meal === 'Өдөр' ? 1 : 2}-${i}`, day, meal, recipeId: recipeId(name), portions: s.settings.headcount })))

  s = {
    ...s,
    certs: Object.fromEntries(s.employees.map((e, i) => [e.id, {
      medical: addDays(today, i === 7 ? -3 : 18 + i * 11), tb: addDays(today, 60 + i * 17), training: addDays(today, 95),
    }])),
    dutyLogs: ([['clean-deep', 82], ['pest', 86], ['water-local', 120], ['safety-training', 87], ['fire-training', 40], ['vent-yearly', 210], ['gas-duct', 30], ['gas-vent', 30], ['clean-weekly', 25], ['water-tank', 25], ['latrine', 22]] as [string, number][])
      .map(([dutyId, ago]) => ({ id: `d${++n}`, dutyId, day: addDays(today, -ago), evidence: 'Жишээ акт', by: user.hygiene })),
    docs: [
      { id: 'doc-1', name: 'Шавж, мэрэгч устгалын гэрээ', party: 'Жишээ Ариутгал ХХК', from: addDays(today, -341), to: addDays(today, 24) },
      { id: 'doc-2', name: 'Хог хаягдал тээвэрлэх гэрээ', party: 'Жишээ Тээвэр ХХК', from: addDays(today, -160), to: addDays(today, 205) },
      { id: 'doc-3', name: 'Мах нийлүүлэгчийн гэрчилгээ', party: 'Жишээ Мах ХХК', from: addDays(today, -359), to: addDays(today, 6) },
      { id: 'doc-4', name: 'Хүнс тээврийн гэрээ', party: 'Жишээ Тээвэр ХХК', from: addDays(today, -60), to: addDays(today, 305) },
    ],
  }

  // Махыг сараар, ногоог 3–7 хоногоор, нарийн ногоог өдөр бүр
  at(start, 8, user.keeper, setReserveDays(s.ingredients.map((i) => { const [minDays, maxDays] = suggestedDays(i); return { ingredientId: i.id, minDays, maxDays, supplierId: i.supplierId } })))

  const receive = (day: Day) => {
    for (const p of s.purchases.filter((x) => x.status === 'approved' && x.dueDay <= day && (x.auto || x.dueDay < day))) {
      const short = p.supplierId === 'sup-dry' && !s.purchases.some((x) => x.supplierId === 'sup-dry' && x.receivedDay)
      at(day, 5, user.keeper, purchasing.receivePurchase(p.id, {
        lines: p.lines.map((l, i) => {
          const days = shelfDays[unitOf(l.ingredientId).group]
          return { ingredientId: l.ingredientId, received: short && i === 0 ? l.qty * 0.9 : l.qty, expiry: addDays(day, days ?? 180), madeDay: addDays(day, -2) }
        }),
        checks: purchasing.receiveChecks.map(({ id }) => ({ id, ok: true })), note: short ? 'Нэг бараа 10% дутуу ирсэн' : '',
      }))
    }
  }

  for (const day of dayRange(start, today)) {
    const wd = weekday(day)
    const nextWeek = addDays(weekStart(day), 7)
    if (nextWeek <= thisWeek && wd === 3) at(day, 15, user.chef, ...planWeek(nextWeek))
    if (nextWeek <= thisWeek && wd === 4) {
      at(day, 10, user.manager, menu.approveMenu(nextWeek))
      // Сүүлийн долоо хоногт үхрийн мах 4%-иар өссөн, нэг хоног хоцорч ирсэн жишээ
      if (nextWeek === thisWeek) {
        const beef = s.ingredients.find((i) => i.name === 'Үхрийн мах, цул')!
        at(day, 14, user.keeper, purchasing.createPurchase({ supplierId: beef.supplierId!, dueDay: addDays(day, 1), lines: [{ ingredientId: beef.id, qty: 10000, price: Math.round((beef.pricePerBase * 1.04) / 10) * 10 }] }))
      }
    }
    receive(day)
    for (const p of s.tempPoints) for (const hour of day === today ? [7] : [7, 19]) {
      const bad = p.id === 'meat' && hour === 19 && day === addDays(thisWeek, -5)
      const target = p.min === null ? p.max - 1.5 : (p.min + p.max) / 2
      at(day, hour, p.id === 'store' ? user.keeper : hour === 7 ? user.lead : 'demo-5', hygiene.logTemp(p.id, bad ? 7.2 : Math.round((target + (rnd() - 0.5) * 1.6) * 10) / 10, bad ? 'Хаалга онгорхой байсан. Махыг нөөц хөргөгч рүү зөөж, 1 цагийн дараа дахин хэмжсэн.' : '', p.maxHumidity === null ? null : 38 + Math.floor(rnd() * 14)))
    }
    if (day !== today) at(day, 6.2, user.lead, inspection.checkHealth(inspection.foodHandlers(s).filter((e, i) => e.id !== user.chef && (i + wd) % 4).map((e) => ({ employeeId: e.id, ok: true }))))
    at(day, 9, user.lead, completeDuty('clean-daily', ''))
    if (day !== today) at(day, 20, 'demo-5', completeDuty('clean-daily', ''))
    if (wd === 6 && day !== today) at(day, 16, user.lead, completeDuty('clean-weekly', ''), completeDuty('water-tank', ''))
    if (wd === 0 || wd === 3 || wd === 6) at(day, 10, 'demo-5', completeDuty('latrine', ''))
    for (const x of s.samples.filter((y) => !y.discardedDay && y.keepUntil < day)) if (day !== today) at(day, 8, user.hygiene, hygiene.discardSample(x.id))

    // Нээлт: нярав өглөө орцыг олгож, гал тогоо хүлээж аваад өдрөө нээнэ. Өнөөдөр хараахан нээгээгүй, бараа хүлээгдэж байна.
    const cooking = s.orders.some((o) => o.day === day && o.status === 'planned')
    // Үхрийн мах нормоос илүү зарцуулагддаг жишээ: дансаар үлдсэн нь өглөө байхгүй
    for (const x of kitchen.kitchenNeed(s, day, day)) if (x.have && x.ingredient.name.startsWith('Үхрийн')) at(day, 5.8, user.lead, kitchen.kitchenGone(x.ingredient.id))
    const goods = kitchen.kitchenNeed(s, day, day)
    if (goods.some((x) => x.give)) {
      at(day, 6, user.keeper, kitchen.sendToKitchen(goods.map((x) => {
        const step = x.ingredient.unit === 'ш' ? 1 : 100
        const extra = x.give ? Math.round((x.required * (x.ingredient.name.startsWith('Үхрийн') ? 0.06 : 0.02)) / step) * step : 0
        return { ingredientId: x.ingredient.id, qty: Math.min(x.give + extra, stock.usableQty(stock.stockLine(s, x.ingredient.id), day)) }
      })))
      if (day !== today) at(day, 6.5, user.lead, kitchen.acceptSlip(s.kitchenSlips.at(-1)!.id, null, ''))
    }
    if (cooking && day !== today) at(day, 6.6, user.lead, openDay(allYes('open'), ''))
    for (const o of s.orders.filter((x) => x.day === day && x.status === 'planned').sort((a) => (a.meal === 'Өдөр' ? -1 : 1))) {
      const evening = o.meal === 'Орой'
      const cook = cooks[(wd + (evening ? 3 : 0)) % cooks.length]!
      at(day, 6, user.chef, production.assignOrder(o.id, cook))
      if (day === today) continue
      if (evening) {
        at(day, 14, user.lead, handOver(allYes('shift'), ''))
        at(day, 14.2, 'demo-5', kitchen.acceptHandover(s.kitchenCounts.at(-1)!.id))
      }
      at(day, evening ? 15 : 8, cook, production.startOrder(o.id, { present: kitchen.shortagesOf(s, o).map((x) => x.ingredientId), missing: [], note: '' }))
      at(day, evening ? 17.5 : 11.5, evening ? 'demo-5' : user.lead, production.checkQuality(o.id, true, ''))
      const served = o.portions - Math.floor(rnd() * 13)
      const soup = production.recipeOf(s, o).serve === 'soup'
      const hot = Math.round((soup ? 78 : 69) + rnd() * 5)
      const cool = day === addDays(thisWeek, -6) && evening
      if (cool) at(day, 17.8, cook, production.logDishTemp(o.id, 71, 'Дахин буцалгасан', 'demo'))
      at(day, evening ? 18 : 12, cook, production.logDishTemp(o.id, cool ? 82 : hot, '', 'demo'))
      at(day, evening ? 18.8 : 12.8, cook, production.finishOrder(o.id, {
        made: o.portions, served, wasteReason: served < o.portions ? (rnd() < 0.7 ? 'Хүн цөөн ирсэн' : 'Илүү хийсэн') : '',
      }))
      at(day, evening ? 19 : 13, user.lead, hygiene.takeSample(o.id, 150))
    }
    at(day, 9, user.keeper, (x, c) => purchasing.autoOrder(x, c))
    if (day !== today) for (const p of s.purchases.filter((x) => x.status === 'draft')) at(day, 16, user.manager, purchasing.approvePurchase(p.id, purchasing.purchaseTotal(s, p)))
    for (const p of s.purchases.filter((x) => x.status === 'received' && x.receivedDay! <= addDays(day, -5))) at(day, 17, user.accountant, purchasing.payPurchase(p.id))
    if (activeDay(s)) at(day, 21, 'demo-5', closeDay(allYes('close'), ''))
    if (day === addDays(thisWeek, -4)) {
      const cabbage = s.ingredients.find((i) => i.name === 'Байцаа')!
      if (stock.stockLine(s, cabbage.id).qty >= 2000) at(day, 17, user.keeper, stock.writeOff(cabbage.id, 2000, 'Ялзарсан'))
    }
    // Сард 2 удаагийн тооллого: гал тогоо, агуулах нэг өдөр
    if (day === addDays(today, -16) || day === addDays(today, -2)) {
      const kitchenLines = [...kitchen.kitchenOf(s.kitchenMoves)].filter(([, l]) => l.qty > 0).map(([ingredientId, l]) => ({ ingredientId, qty: Math.round(l.qty * (0.5 + rnd() * 0.5)) }))
      if (kitchenLines.length) at(day, 20.5, 'demo-5', kitchen.countKitchen(kitchenLines))
      const lines = [...stock.stockOf(s.moves)].map(([ingredientId, l]) => ({ ingredientId, qty: Math.round(l.qty * (unitOf(ingredientId).name.startsWith('Үхрийн') ? 0.97 : 1)) }))
      at(day, 20, user.keeper, stock.recordCount(lines))
    }
  }

  // Ээлж: 5 өдөр ажиллаж, 2 өдөр дараалан амарна
  const roster: [string, ShiftKind, number][] = [
    [user.chef, 'morning', 5], [user.lead, 'morning', 5], ['demo-5', 'evening', 0], ['demo-6', 'morning', 1], ['demo-7', 'morning', 3],
    ['demo-8', 'morning', 5], ['demo-9', 'evening', 2], ['demo-10', 'evening', 4], [user.keeper, 'morning', 5],
  ]
  for (const day of dayRange(firstWeek, addDays(thisWeek, 13))) for (const [id, kind, off] of roster) {
    if (weekday(day) === off || weekday(day) === (off + 1) % 7) continue
    const by = addDays(day, -7) < today ? addDays(day, -7) : today
    at(by, 11, user.manager, staffing.setShift(id, day, kind))
    if (day < today) at(day, 22, user.manager, staffing.recordHours(s.shifts.at(-1)!.id, rnd() < 0.12 ? 9 : 8))
  }

  const no = new Set([13, 14, 16, 31, 37, 45, 50])
  const na = new Set([5, 7, 9, 24, 48])
  const answers = Object.fromEntries(checkQuestions.map((q): [number, Answer] => [q.no, no.has(q.no) ? 'no' : na.has(q.no) ? 'na' : 'yes']))
  s = { ...s, selfChecks: [{ id: 'check-1', day: addDays(today, -12), by: user.hygiene, answers }] }
  // Зөрчил: нэг хаасан, нэг шалгуулахаар хүлээж байгаа, нэг хугацаа хэтэрсэн
  const violation = (ago: number, no: number | null, text: string, ownerId: string, days: number) => at(addDays(today, -ago), 10, user.hygiene, inspection.reportViolation({ text, ownerId, dueDay: addDays(today, days - ago), sourceId: no ? `check-1:${no}` : null }))
  violation(12, 31, 'Агуулахад чийг, хэм хэмжигч байхгүй', user.keeper, 5)
  at(addDays(today, -9), 15, user.keeper, inspection.fixViolation(s.violations.at(-1)!.id, 'Хэмжигч авч байрлуулсан, бүртгэлийн хуудас өлгөсөн'))
  at(addDays(today, -8), 11, user.hygiene, inspection.verifyViolation(s.violations.at(-1)!.id, true, ''))
  violation(12, 16, 'Аяга таваг ариутгах төхөөрөмж алга', user.manager, 10)
  violation(4, null, 'Түүхий махны хавтгай мод тэмдэггүй', user.lead, 5)
  at(addDays(today, -1), 15, user.lead, inspection.fixViolation(s.violations.at(-1)!.id, 'Улаан тэмдэгтэй хавтгай модоор сольсон'))

  // Хийх ажил үлдээнэ: ирэх 7 хоногийн цэс, нэг картын ноорог, нэг захиалга батлуулахаар хүлээнэ
  at(today, 9, user.chef, ...planWeek(addDays(thisWeek, 7)))
  const tsuivan = s.recipes.find((r) => r.name === 'Цуйван, үхрийн')!
  at(today, 9, user.chef, saveRecipeDraft(tsuivan.id, { ...tsuivan, items: tsuivan.items.map((i, k) => (k === 0 ? { ...i, netQty: 85 } : i)) }))
  const oil = s.ingredients.find((i) => i.name === 'Ургамлын тос')!
  at(today, 9, user.keeper, purchasing.createPurchase({ supplierId: 'sup-dry', dueDay: addDays(today, 2), lines: [{ ingredientId: oil.id, qty: 10000, price: oil.pricePerBase }] }))

  // Аж ахуй
  const machines: [string, string, number | null, number][] = [
    ['Цахилгаан зуух, 6 нүхтэй', 'Халуун цех', 180, 150], ['Конвекцийн зуух', 'Халуун цех', 90, 88], ['Хөргөгч, мах', 'Агуулах', 90, 40],
    ['Хөлдөөгч', 'Агуулах', 90, 95], ['Мах машин', 'Мах, загасны цех', 60, 20], ['Гурил зуурагч', 'Гурилын цех', 180, 60],
    ['Аяга таваг угаагч', 'Угаалгын хэсэг', 60, 35], ['Агаар сэлгэлтийн сэнс', 'Халуун цех', null, 0],
  ]
  machines.forEach(([name, place, serviceDays, ago], i) => {
    at(addDays(today, -200), 9, user.manager, facility.saveEquipment(null, { name, place, serial: `Жишээ-${101 + i}`, serviceDays }))
    if (ago) at(addDays(today, -ago), 14, user.keeper, facility.recordService(s.equipment.at(-1)!.id, 'Төлөвлөгөөт үзлэг, цэвэрлэгээ', 60000 + i * 15000))
  })
  const machine = (name: string) => s.equipment.find((e) => e.name === name)!.id
  at(addDays(today, -9), 11, 'demo-7', facility.reportProblem(machine('Мах машин'), 'Хутга мохсон, удаан татаж байна', false))
  at(addDays(today, -7), 16, user.keeper, facility.closeRepair(s.maintenance.at(-1)!.id, 'Хутга сольсон', 85000))
  at(addDays(today, -2), 13, 'demo-8', facility.reportProblem(machine('Аяга таваг угаагч'), 'Ус халаахгүй байна', true))
  at(addDays(today, -1), 10, user.lead, facility.reportProblem(machine('Агаар сэлгэлтийн сэнс'), 'Чанга дуу гарч байна', false))

  const goods: [string, SupplyGroup, string, number, number, number, number][] = [
    // нэр, бүлэг, нэгж, доод, үнэ, орлого, олголт
    ['Ариутгалын бодис', 'cleaning', 'л', 10, 9500, 40, 33], ['Аяга таваг угаагч шингэн', 'cleaning', 'л', 15, 6200, 60, 38], ['Нэг удаагийн бээлий', 'cleaning', 'хайрцаг', 10, 18000, 30, 21],
    ['Хогийн уут, 120 л', 'cleaning', 'ш', 100, 350, 600, 340], ['Хоолны таваг', 'utensil', 'ш', 210, 8500, 240, 0], ['Халбага', 'utensil', 'ш', 220, 1800, 260, 0],
    ['Тогоочийн хантааз', 'clothing', 'ш', 4, 65000, 24, 18], ['Гулгадаггүй гутал', 'clothing', 'хос', 4, 95000, 14, 11],
  ]
  for (const [name, group, unit, minStock, price, got, used] of goods) {
    at(addDays(today, -30), 10, user.keeper, facility.saveSupply(null, { name, group, unit, minStock }))
    const id = s.supplies.at(-1)!.id
    at(addDays(today, -28), 10, user.keeper, facility.receiveSupply(id, got, price))
    if (group === 'clothing') at(addDays(today, -20), 11, user.keeper, ...cooks.map((c) => facility.issueSupply(id, 2, c, '')), facility.issueSupply(id, used - 10, user.lead, ''))
    else if (used) at(addDays(today, -6), 11, user.keeper, facility.issueSupply(id, used, null, 'Гал тогоо'))
  }
  at(addDays(today, -3), 18, user.keeper, facility.writeOffSupply(s.supplies.find((x) => x.name === 'Хоолны таваг')!.id, 14, 'Хагарсан'))

  // Demo түүхэнд зураг байхгүй
  return { ...s, dishTemps: s.dishTemps.map((x) => ({ ...x, photoId: null })), audit: [...s.audit].sort((a, b) => a.at.localeCompare(b.at)) }
}
