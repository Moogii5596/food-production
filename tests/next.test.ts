import { beforeAll, describe, expect, it } from 'vitest'
import * as cmd from '../src/commands'
import { baseState } from '../src/data/base'
import { demoState } from '../src/data/demo'
import { can } from '../src/domain/access'
import { costChange } from '../src/domain/costChange'
import { addDays, dayRange, todayUb, weekStart } from '../src/domain/dates'
import { cutDay, dueCut, openingOf } from '../src/domain/history'
import { kitchenOf } from '../src/domain/kitchen'
import { changePortions, fillMenu, menuOf, saveMenuItem } from '../src/domain/menu'
import { forecaster, portionGaps, saveMealCounts } from '../src/domain/people'
import { planMenu, sideCategory } from '../src/domain/planner'
import { dailyCost, summary } from '../src/domain/reports'
import { stockOf } from '../src/domain/stock'
import { supplyQty } from '../src/domain/facility'
import { meals, type AppState, type Command, type ProductionOrder } from '../src/domain/types'
import { slim } from '../src/offline'
import { reportNames, reportSheet } from '../src/reportSheets'
import { diff, redactor, redactState } from '../src/sync'
import { xlsx } from '../src/xlsx'
import { authorization, encrypt, fromB64, toB64, validDevice } from '../supabase/functions/food_production_api/push'
import { urgentFor } from '../supabase/functions/food_production_api/notify'
import { post, testServer } from './server'

const sql = Object.entries(import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true })).sort(([a], [b]) => a.localeCompare(b)).map(([, x]) => x)
const today = todayUb(), T = '2026-12-23'
let n = 0
const run = (s: AppState, userId: string, c: Command, day = T) => c(s, { userId, today: day, now: `${day}T04:00:00.000Z`, id: () => `n${++n}` })
const manager = 'demo-2', chef = 'demo-3', keeper = 'demo-11'
const served = (day: string, people: number, meal: 'Өдөр' | 'Орой' = 'Өдөр'): ProductionOrder =>
  ({ ...demoState(T).orders.find((o) => o.status === 'done')!, id: `o-${day}-${meal}-${people}`, menuItemId: `i-${day}-${meal}-${people}`, day, meal, portions: people, made: people, served: people })

describe('хоолны тоо', () => {
  const base = (): AppState => ({ ...baseState(T), orders: [] })
  it('түүхгүй бол тохиргооны тоо, нэмэлтгүй', () => {
    const s = base()
    expect(forecaster(s, T)(T, 'Өдөр')).toMatchObject({ portions: s.settings.headcount, basis: 'setting' })
  })
  it('ижил гарагийн дундач + 3% нөөц, 5-аар бөөрөнхий; нэг ховор өдөр нөлөөлөхгүй', () => {
    const s = { ...base(), orders: [[7, 100], [14, 104], [21, 98], [28, 500]].map(([d, p]) => served(addDays(T, -d!), p!)) }
    expect(forecaster(s, T)(T, 'Өдөр')).toEqual({ people: 102, portions: 110, basis: 'weekday', from: 4 })
    expect(forecaster(s, T)(T, 'Орой').basis).toBe('setting')
  })
  it('нэг хоолны цагт хоёр хоолтой бол порцыг хүн гэж тоолохгүй; бүртгэсэн тоо давуу', () => {
    const day = addDays(T, -7), s = { ...base(), orders: [served(day, 60), served(day, 90)] }
    expect(forecaster({ ...s, orders: [...s.orders, served(addDays(T, -14), 50), served(addDays(T, -21), 50)] }, T)(T, 'Өдөр').basis).toBe('setting')
    const counted = run(s, chef, saveMealCounts([{ day, meal: 'Өдөр', expected: 120, actual: 100 }]))
    expect(counted.mealCounts).toHaveLength(1)
  })
  it('бүртгүүлсэн тоог өмнөх ирцийн хувиар засна', () => {
    const past = dayRange(addDays(T, -6), addDays(T, -1)).map((day) => ({ day, meal: 'Өдөр' as const, expected: 100, actual: 80 }))
    const s = run(base(), chef, saveMealCounts([...past, { day: T, meal: 'Өдөр', expected: 200, actual: null }]))
    expect(forecaster(s, T)(T, 'Өдөр')).toMatchObject({ people: 160, portions: 165, basis: 'expected' })
  })
  it('эрхгүй, буруу, ирээдүйн, давхар тоог авахгүй', () => {
    const s = base(), row = { day: T, meal: 'Өдөр' as const, expected: 10, actual: null }
    expect(() => run(s, keeper, saveMealCounts([row]))).toThrow('эрх')
    expect(() => run(s, chef, saveMealCounts([{ ...row, expected: 1.5 }]))).toThrow('бүхэл')
    expect(() => run(s, chef, saveMealCounts([{ ...row, day: addDays(T, 1), actual: 5 }]))).toThrow('Ирээдүйн')
    expect(() => run(s, chef, saveMealCounts([row, row]))).toThrow('хоёр удаа')
    expect(run(run(s, chef, saveMealCounts([row])), chef, saveMealCounts([{ ...row, actual: 9 }])).mealCounts).toHaveLength(1)
  })
  it('зөрүүг анхааруулж, порцыг менежер л өөрчилнө; цэс, хэрэгцээ дагана', () => {
    const demo = demoState(T), o = demo.orders.find((x) => x.day === T && x.status === 'planned')!
    const s = run({ ...demo, orders: demo.orders.filter((x) => x === o || x.day !== T || x.meal !== o.meal) }, chef, saveMealCounts([{ day: T, meal: o.meal, expected: o.portions * 2, actual: null }]))
    expect(portionGaps(s, T).some((x) => x.order.id === o.id)).toBe(true)
    expect(() => run(s, keeper, changePortions(o.id, 50))).toThrow()
    const next = run(s, manager, changePortions(o.id, 50))
    expect(next.orders.find((x) => x.id === o.id)!.portions).toBe(50)
    expect(next.menus.flatMap((m) => m.items).find((i) => i.id === o.menuItemId)!.portions).toBe(50)
    expect(() => run(next, manager, changePortions(next.orders.find((x) => x.status === 'done')!.id, 50))).toThrow('Эхэлсэн')
  })
})

describe('ухаалаг цэс', () => {
  const s = demoState(T), week = addDays(weekStart(T), 21)
  it('бүх хоосон нүдийг батлагдсан хоолоор дүүргэнэ; ойр давтахгүй, нэг өгөгдөлд нэг хариу', () => {
    const plan = planMenu(s, week, meals, T)
    expect(plan.rows).toHaveLength(21)
    expect(planMenu(s, week, meals, T)).toEqual(plan)
    for (const r of plan.rows) {
      const card = s.recipes.find((x) => x.id === r.recipeId && x.status === 'approved')!
      expect(card.category).not.toBe(sideCategory)
      expect(r.reasons.length).toBeGreaterThan(0)
    }
    for (const day of dayRange(week, addDays(week, 6))) expect(new Set(plan.rows.filter((r) => r.day === day).map((r) => r.recipeId)).size).toBe(3)
  })
  it('төсөв бага бол хямд цэс гаргаж, багтахгүйг хэлнэ', () => {
    const rich = planMenu({ ...s, settings: { ...s.settings, budgetPerPortion: 1e6 } }, week, meals, T), poor = planMenu({ ...s, settings: { ...s.settings, budgetPerPortion: 100 } }, week, meals, T)
    expect(poor.perPortion).toBeLessThan(rich.perPortion)
    expect([rich.overBudget, poor.overBudget]).toEqual([false, true])
  })
  it('дуусах дөхсөн барааг ашиглах хоолыг түрүүлнэ', () => {
    const plan = planMenu(s, week, ['Өдөр'], T), other = s.recipes.filter((r) => r.status === 'approved' && r.category !== sideCategory && !plan.rows.some((p) => p.recipeId === r.id) && !s.orders.some((o) => o.recipeId === r.id && o.day >= addDays(week, -20)))
    const meatless = s.ingredients.map((i) => i.id), target = other.find((r) => s.orders.some((o) => o.meal === 'Өдөр' && s.recipes.find((x) => x.id === o.recipeId)?.category === r.category)) ?? other[0]!
    const only = target.items.map((i) => i.ingredientId).filter((id) => meatless.includes(id))
    const moves = only.map((ingredientId, i) => ({ id: `soon-${i}`, at: `${T}T04:00:00.000Z`, day: T, type: 'receipt' as const, ingredientId, qty: 1e7, unitCost: 1, expiry: addDays(week, 2), madeDay: null, slipId: null, purchaseId: null, orderId: null, reason: null, by: keeper }))
    const rows = planMenu({ ...s, moves: [...s.moves, ...moves] as AppState['moves'] }, week, ['Өдөр'], T).rows
    expect(rows.some((r) => r.reasons.some((x) => x.startsWith('дуусах дөхсөн')))).toBe(true)
  })
  it('бөглөсөн нүдийг дарахгүй; ноорогт орж, батлах нь тусдаа', () => {
    const item = { id: 'mine', day: week, meal: 'Өдөр' as const, recipeId: s.recipes.find((r) => r.status === 'approved')!.id, portions: 10 }
    const mine = run(s, chef, saveMenuItem(week, item)), rows = planMenu(mine, week, ['Өдөр'], T).rows
    expect(rows).toHaveLength(6)
    const items = rows.map(({ day, meal, recipeId, portions }, i) => ({ id: `p${i}`, day, meal, recipeId, portions }))
    const next = run(mine, chef, fillMenu(week, items))
    expect(menuOf(next, week)).toMatchObject({ status: 'draft', items: { length: 7 } })
    expect(() => run(next, chef, fillMenu(week, items))).toThrow('өөрчлөгдсөн')
    expect(() => run(mine, keeper, fillMenu(week, items))).toThrow()
  })
  it('өнгөрсөн өдөрт санал гаргахгүй', () => expect(planMenu({ ...s, menus: [] }, weekStart(T), ['Өдөр'], T).rows.every((r) => r.day >= T)).toBe(true))
})

describe('өртгийн шалтгаан', () => {
  const s = demoState(T), from = addDays(T, -6)
  it('дөрвөн шалтгааны нийлбэр = нийт зөрүү', () => {
    const r = costChange(s, from, T)!
    expect(Object.values(r.effect).reduce((a, b) => a + b, 0)).toBeCloseTo(r.diff, 6)
    const sum = dailyCost(s, from, T)
    expect(r.now).toBeCloseTo(sum.reduce((k, d) => k + d.cost, 0) / sum.reduce((k, d) => k + d.served, 0), 6)
  })
  it('зөвхөн үнэ 20% өссөнийг үнэ гэж таньж, хаягдлыг хаягдал гэж таньна', () => {
    const week = (day: string, k: number, out: number, price: number) => {
      const o = { ...served(day, 100), id: `w-${day}`, served: out, norm: [{ ingredientId: 'a', gross: 100, price }] as ProductionOrder['norm'], normCost: 1 }
      return { o, m: { ...s.kitchenMoves.find((x) => x.type === 'use')!, id: `m-${day}`, day, orderId: o.id, ingredientId: 'a', qty: -10000 * k, unitCost: price } }
    }
    const make = (price: number, out: number) => { const a = week(addDays(T, -7), 1, 100, 1000), b = week(T, 1, out, price); return { ...s, ingredients: [{ ...s.ingredients[0]!, id: 'a', unit: 'г' as const }], orders: [a.o, b.o], kitchenMoves: [a.m, b.m] } as AppState }
    const price = costChange(make(1200, 100), T, T) ?? costChange(make(1200, 100), addDays(T, -6), T)!
    expect(price.effect.price).toBeCloseTo(price.diff, 6); expect(price.goods[0]!.percent).toBeCloseTo(20)
    const waste = costChange(make(1000, 80), addDays(T, -6), T)!
    expect(waste.effect.waste).toBeCloseTo(waste.diff, 6); expect(waste.diff).toBeGreaterThan(0)
  })
  it('өмнөх хугацаа хоосон бол null', () => expect(costChange(s, addDays(T, -200), addDays(T, -190))).toBeNull())
})

describe('Excel', () => {
  it('бүх тайлан хуудастай, томьёо болохгүй, тусгай тэмдэгт эвдэхгүй', () => {
    const s = demoState(T)
    const sheets = reportNames.map((_, i) => reportSheet(s, i, addDays(T, -13), T, T))
    expect(sheets.every((x) => x.rows.length > 0 && x.rows.every((r) => r.length === x.head.length))).toBe(true)
    const text = new TextDecoder().decode(xlsx([...sheets, { name: 'a/b', head: [['x', 'text']], rows: [['=1+1 <&> \u0001'], [null]] }]))
    expect(text).toContain('=1+1 &lt;&amp;&gt; </t>'); expect(text).not.toContain('<f>'); expect(text).not.toContain('NaN')
    expect(text.startsWith('PK')).toBe(true)
  })
})

describe('утсан дахь хуулбар', () => {
  it('утас, имэйл, үнэ, жор, түүх орохгүй', () => {
    const s = demoState(T), text = JSON.stringify(slim(s))
    for (const e of s.employees) for (const x of [e.phone, e.email]) if (x) expect(text).not.toContain(x)
    const c = slim(s)
    expect([c.ingredients, c.moves, c.audit, c.suppliers, c.healthChecks].flat()).toHaveLength(0)
    expect(c.recipes.every((r) => !r.items.length && !r.method)).toBe(true)
    expect(c.tempPoints).toEqual(s.tempPoints)
  })
})

/** 200 хоногийн өмнөх demo кемп дээр өнөөдрийнхийг нэмнэ: түүхтэй сайт */
function longState(): AppState {
  const old = demoState(addDays(today, -200)), now = demoState(today), first = now.kitchenMoves[0]!.day
  const tag = <T extends object>(list: T[]) => list.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, ['id', 'orderId', 'slipId', 'purchaseId', 'menuItemId'].includes(k) && typeof v === 'string' ? `x-${v}` : v])) as T)
  return { ...now, orders: [...tag(old.orders.filter((o) => o.status === 'done')), ...now.orders], moves: [...tag(old.moves).map((m) => ({ ...m, slipId: null, purchaseId: null })), ...now.moves], kitchenMoves: [...tag(old.kitchenMoves), ...now.kitchenMoves].map((m) => (m.day < first ? { ...m, slipId: null } : m)) as AppState['kitchenMoves'] }
}
describe('хуучин түүх', () => {
  it('таслахын өмнөх үлдэгдэл, багц, дундаж үнэ бүтэн түүхтэй тэнцүү', () => {
    const s = longState(), cut = dueCut(s, today)!
    expect(cut).toBe(cutDay(today))
    const o = openingOf(s, cut)!, short = { ...s, since: cut, moves: [...o.moves, ...s.moves.filter((m) => m.day >= cut)], kitchenMoves: [...o.kitchenMoves, ...s.kitchenMoves.filter((m) => m.day >= cut)], supplyMoves: [...o.supplyMoves, ...s.supplyMoves.filter((m) => m.day >= cut)] }
    for (const [a, b] of [[stockOf(s.moves), stockOf(short.moves)], [kitchenOf(s.kitchenMoves), kitchenOf(short.kitchenMoves)]] as const) for (const [id, l] of a) {
      expect(b.get(id)!.qty).toBeCloseTo(l.qty, 4); expect(b.get(id)!.avgCost).toBeCloseTo(l.avgCost, 4); expect(b.get(id)!.lots.map((x) => x.expiry)).toEqual(l.lots.map((x) => x.expiry))
    }
    for (const x of s.supplies) expect(supplyQty(short, x.id)).toBeCloseTo(supplyQty(s, x.id))
    expect(summary(short, addDays(today, -13), today, today).cost).toBeCloseTo(summary(s, addDays(today, -13), today, today).cost, 2)
    expect(dueCut(short, today)).toBeNull()
    expect(() => run(short, chef, saveMenuItem(addDays(cut, -7), { id: 'q', day: addDays(cut, -7), meal: 'Өдөр', recipeId: s.recipes[0]!.id, portions: 5 }), today)).toThrow('өмнөх бүртгэлийг')
  })
})

describe('сервер', () => {
  let srv: Awaited<ReturnType<typeof testServer>>, site: string
  const tokens = { manager: 'm@example.test', chef: 'c@example.test', keeper: 'k@example.test', hygiene: 'h@example.test' }
  const send = async (token: string, body: unknown) => { const r = await srv.handle(post(token, body)); return { status: r.status, body: (await r.json()) as Record<string, any> } }
  beforeAll(async () => {
    srv = await testServer(...sql)
    const s = longState(), empty = { ...s, ...Object.fromEntries(Object.entries(s).filter(([, v]) => Array.isArray(v)).map(([k]) => [k, []])), access: {}, certs: {} } as AppState
    site = (await srv.one<{ id: string }>(`insert into sites (slug, name) values ('long', 'Long') returning id`))!.id
    const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
    await srv.deps.save(site, 0, s.settings, Object.fromEntries(Object.entries(diff(empty, s).tables).map(([t, c]) => [t, { put: c.put!.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v]))) }])))
    for (const [id, email] of [[manager, tokens.manager], [chef, tokens.chef], [keeper, tokens.keeper], ['demo-12', tokens.hygiene]]) await srv.pg.query('update employees set email = $1 where id = $2 and site_id = $3', [email, id, site])
  }, 60000)

  it('эхний ачаалалтын дараа түүх тасарна; хүсвэл бүтнээр ирнэ; үлдэгдэл хэвээр', async () => {
    const full = (await send(tokens.manager, { action: 'load' })).body.state as AppState
    expect(full.since).toBeNull()
    await srv.settle()
    const hot = (await send(tokens.manager, { action: 'load' })).body.state as AppState
    expect(hot.since).toBe(cutDay(today))
    expect(hot.moves.length).toBeLessThan(full.moves.length)
    for (const [id, l] of stockOf(full.moves)) expect(stockOf(hot.moves).get(id)!.qty).toBeCloseTo(l.qty, 4)
    const all = (await send(tokens.manager, { action: 'load', all: true })).body.state as AppState
    expect(all).toEqual(full)
  })
  it('таслагдсан төлөв дээр ажиллахад өмнөх үлдэгдлийн мөр баазад орохгүй', async () => {
    const { version } = (await send(tokens.chef, { action: 'load' })).body
    const r = await send(tokens.chef, { action: 'run', version, ...cmd.saveMealCounts([{ day: today, meal: 'Өдөр', expected: 77, actual: null }]).call })
    expect(r.body.changes.tables.meal_counts.put).toHaveLength(1)
    expect((await srv.one<{ n: number }>(`select count(*)::int n from stock_moves where id like 'open-%'`))!.n).toBe(0)
    const seen = (await send(tokens.keeper, { action: 'load' })).body.state as AppState
    expect(seen.mealCounts).toHaveLength(can(seen, keeper, 'menu', 'view') ? 1 : 0)
  })
  it('өөрчлөлтгүй үед төлөв уншихгүй', async () => {
    const { version } = (await send(tokens.chef, { action: 'load' })).body
    const old = srv.deps.load
    srv.deps.load = () => { throw new Error('уншив') }
    expect((await send(tokens.chef, { action: 'load', version })).body).toEqual({ version })
    srv.deps.load = old
  })

  const temp = () => { const s = demoState(today); return cmd.logTemps([{ pointId: s.tempPoints[0]!.id, temp: 3, humidity: s.tempPoints[0]!.maxHumidity === null ? null : 50, action: '' }]).call }
  it('сүлжээгүй бүртгэл хоёр удаа ирсэн ч нэг л орно; хийсэн цагаараа, тэмдэглэгээтэй', async () => {
    const key = crypto.randomUUID(), at = new Date(Date.now() - 3 * 3600000).toISOString(), body = { action: 'run', version: -1, ...temp(), key, at }
    expect((await send(tokens.hygiene, body)).body.error).toBeUndefined()
    expect((await send(tokens.hygiene, body)).body.error).toBeUndefined()
    const s = (await send(tokens.manager, { action: 'load' })).body.state as AppState, mine = s.tempLogs.filter((x) => x.id.startsWith(key))
    expect(mine).toHaveLength(1)
    expect(new Date(mine[0]!.at).toISOString()).toBe(at); expect(mine[0]!.day).toBe(todayUb(new Date(at)))
    expect(s.audit.at(-1)!.text).toContain('сүлжээгүй үед')
  })
  it('хэт хуучин, ирээдүйн цаг, бусад үйлдлийн цагийг авахгүй', async () => {
    const at = (h: number) => new Date(Date.now() + h * 3600000).toISOString(), key = crypto.randomUUID()
    for (const h of [-49, 1]) expect((await send(tokens.hygiene, { action: 'run', version: -1, ...temp(), key, at: at(h) })).body.code).toBe('rule')
    await send(tokens.chef, { action: 'run', version: -1, ...cmd.saveMealCounts([{ day: today, meal: 'Орой', expected: 5, actual: null }]).call, key, at: at(-5) })
    const s = (await send(tokens.manager, { action: 'load' })).body.state as AppState
    expect(Date.now() - Date.parse(s.mealCounts.find((x) => x.meal === 'Орой')!.at)).toBeLessThan(60000)
  })

  const device = (name: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: toB64(new Uint8Array(65).fill(4)), auth: toB64(new Uint8Array(16)) })
  it('мэдэгдэл: хариуцсан хүнд, нэг удаа, өөрт нь биш', async () => {
    expect((await send(tokens.hygiene, { action: 'subscribe', ...device('x'), endpoint: 'https://evil.example/x' })).status).toBe(400)
    for (const [t, d] of [[tokens.hygiene, 'h'], [tokens.keeper, 'k'], [tokens.manager, 'gone']] as const) expect((await send(t, { action: 'subscribe', ...device(d) })).status).toBe(200)
    const tick = (key: string) => srv.handle(new Request('http://x/', { method: 'POST', headers: { 'x-cron-key': key } }))
    expect((await tick('буруу'.length ? 'wrong' : '')).status).toBe(401)
    srv.sent.length = 0
    expect(await (await tick('cron')).json()).toEqual({ sites: 1 })
    const s = (await send(tokens.manager, { action: 'load' })).body.state as AppState
    const got = new Set(srv.sent.map((x) => x.device.employeeId))
    for (const id of ['demo-12', keeper, manager]) expect(got.has(id)).toBe(urgentFor(s, today, id).length > 0)
    expect((await srv.one<{ n: number }>(`select count(*)::int n from push_devices where endpoint like '%gone'`))!.n).toBe(got.has(manager) ? 0 : 1)
    srv.sent.length = 0
    await tick('cron')
    expect(srv.sent).toHaveLength(0)
    // Шинэ яаралтай зүйл: бусдад очно, өөрт нь очихгүй
    const p = s.tempPoints[0]!, bad = cmd.logTemps([{ pointId: p.id, temp: 40, humidity: p.maxHumidity === null ? null : 50, action: 'Засварчин дуудсан' }]).call
    await srv.pg.query(`insert into employees (site_id, id, employee_code, last_name, first_name, position_id, extra_phones, status) select site_id, 'extra', 'EXTRA', last_name, 'Нэмэлт', position_id, extra_phones, status from employees where id = 'demo-12' and site_id = $1`, [site])
    await srv.deps.addDevice(site, 'extra', device('e').endpoint, device('e').p256dh, device('e').auth)
    await tick('cron'); srv.sent.length = 0
    expect((await send(tokens.hygiene, { action: 'run', version: -1, ...bad })).body.error).toBeUndefined()
    await srv.settle()
    expect(srv.sent.map((x) => x.device.employeeId)).toContain('extra')
    expect(srv.sent.map((x) => x.device.employeeId)).not.toContain('demo-12')
    expect(srv.sent[0]!.message).toMatchObject({ title: 'Яаралтай', href: '#hygiene' })
    await send(tokens.hygiene, { action: 'unsubscribe', endpoint: device('h').endpoint })
    expect((await srv.deps.devices(site)).some((d) => d.employeeId === 'demo-12')).toBe(false)
  })
  it('няравт хоолны нэр мэдэгдлээр ч очихгүй', () => {
    const s = demoState(today), text = JSON.stringify(urgentFor(s, today, keeper)), hidden = redactState(s, redactor(s, keeper))
    if (!hidden.recipes.some((r) => r.name)) for (const r of s.recipes) expect(text).not.toContain(r.name)
  })
  it('хөтчийн эрхээр шинэ хүснэгт, функц нээлтгүй', async () => {
    for (const role of ['anon', 'authenticated']) for (const q of ['select * from food_production.push_devices', 'select * from food_production.openings', `select public.food_production_load('${site}', true)`, `select public.food_production_devices('${site}')`]) {
      await srv.pg.exec(`set role ${role}`)
      await expect(srv.pg.query(q)).rejects.toThrow('permission denied')
      await srv.pg.exec('reset role')
    }
  })
})

describe('Web Push шифрлэлт', () => {
  it('зөвхөн тухайн төхөөрөмж тайлж уншина', async () => {
    const curve = { name: 'ECDH', namedCurve: 'P-256' }, me = await crypto.subtle.generateKey(curve, true, ['deriveBits']) as CryptoKeyPair
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16))
    const out = await encrypt({ p256dh: toB64(pub), auth: toB64(auth) }, 'Хөргөгч 12°C')
    const salt = out.slice(0, 16), server = out.slice(21, 86), body = out.slice(86), enc = new TextEncoder()
    expect([out[20], new DataView(out.buffer).getUint32(16)]).toEqual([65, 4096])
    const bits = async (s: Uint8Array<ArrayBuffer>, k: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, size: number) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await crypto.subtle.importKey('raw', k, 'HKDF', false, ['deriveBits']), size * 8))
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', server, curve, false, []) }, me.privateKey, 256))
    const ikm = await bits(auth, shared, new Uint8Array([...enc.encode('WebPush: info\0'), ...pub, ...server]), 32)
    const key = await crypto.subtle.importKey('raw', await bits(salt, ikm, new Uint8Array(enc.encode('Content-Encoding: aes128gcm\0')), 16), 'AES-GCM', false, ['decrypt'])
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await bits(salt, ikm, new Uint8Array(enc.encode('Content-Encoding: nonce\0')), 12) }, key, body))
    expect(plain.at(-1)).toBe(2); expect(new TextDecoder().decode(plain.slice(0, -1))).toBe('Хөргөгч 12°C')
  })
  it('VAPID гарын үсэг шалгагдана', async () => {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
    const publicKey = toB64(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), privateKey = (await crypto.subtle.exportKey('jwk', k.privateKey)).d!
    const [, jwt] = (await authorization({ publicKey, privateKey, subject: 'https://example.test' }, 'https://fcm.googleapis.com/fcm/send/x')).match(/^vapid t=([^,]+), k=/)!
    const [h, p, sig] = jwt!.split('.')
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k.publicKey, fromB64(sig!), new TextEncoder().encode(`${h}.${p}`))).toBe(true)
    expect(JSON.parse(new TextDecoder().decode(fromB64(p!))).aud).toBe('https://fcm.googleapis.com')
  })
  it('зөвхөн хөтчийн дамжуулагч', () => {
    const d = { p256dh: toB64(new Uint8Array(65)), auth: toB64(new Uint8Array(16)) }
    for (const x of ['https://web.push.apple.com/a', 'https://wns2-by3p.notify.windows.com/w']) expect(validDevice({ ...d, endpoint: x })).toBe(true)
    for (const x of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com.evil.test/a', 'https://127.0.0.1/', 'https://u@fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a']) expect(validDevice({ ...d, endpoint: x })).toBe(false)
  })
})
