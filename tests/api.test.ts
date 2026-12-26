import { beforeAll, describe, expect, it } from 'vitest'
import init from '../supabase/migrations/20261224193924_food_production_init.sql?raw'
import google from '../supabase/migrations/20261224194328_food_production_google_login.sql?raw'
import facility from '../supabase/migrations/20261225090000_food_production_facility.sql?raw'
import kitchenSql from '../supabase/migrations/20261225150000_food_production_kitchen.sql?raw'
import shortSql from '../supabase/migrations/20261225170000_food_production_shortages.sql?raw'
import reserveSql from '../supabase/migrations/20261225190000_food_production_reserve_days.sql?raw'
import daysSql from '../supabase/migrations/20261225210000_food_production_kitchen_days.sql?raw'
import inspectionSql from '../supabase/migrations/20261225230000_food_production_inspection.sql?raw'
import storageSql from '../supabase/migrations/20261226000000_food_production_storage_quality.sql?raw'
import dishSql from '../supabase/migrations/20261226020000_food_production_dish_temps.sql?raw'
import filesSql from '../supabase/migrations/20261226040000_food_production_files_expiry.sql?raw'
import nextSql from '../supabase/migrations/20261226060000_food_production_forecast_history_push.sql?raw'
import tasksSql from '../supabase/migrations/20261226200000_food_production_tasks.sql?raw'
import { dayChecks, type DayStep } from '../src/domain/kitchenDay'
import { purchaseTotal, receiveChecks } from '../src/domain/purchasing'
import { demoState } from '../src/data/demo'
import { addDays, todayUb, weekStart } from '../src/domain/dates'
import { kitchenNeed } from '../src/domain/kitchen'
import type { AppState } from '../src/domain/types'
import * as cmd from '../src/commands'
import type { NamedCommand } from '../src/commands'
import { applyChanges, diff, redactor, redactState, type Changes } from '../src/sync'
import { post, testServer } from './server'

const today = todayUb()
const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes))
let srv: Awaited<ReturnType<typeof testServer>>
const states = new Map<string, { version: number; state: AppState }>()
const send = async (token: string | null, body: unknown) => {
  const r = await srv.handle(post(token, body))
  return { status: r.status, body: (await r.json()) as Record<string, any> }
}
const load = async (token: string) => {
  const r = await send(token, { action: 'load' })
  if (r.status === 200) states.set(token, { version: r.body.version, state: r.body.state })
  return r
}
/** Хөтөч шиг: зөрүүг өөрийн төлөвт нэмээд серверийн төлөвтэй тулгана */
const run = async (token: string, command: NamedCommand) => {
  if (!states.has(token)) await load(token)
  const mine = states.get(token)!
  const r = await send(token, { action: 'run', version: mine.version, ...command.call })
  if (r.status !== 200) return r
  const changes = r.body.changes as Changes | null
  const guess = changes && applyChanges(mine.state, changes)
  await load(token)
  if (guess) expect(guess).toEqual(states.get(token)!.state)
  return r
}
const okRun = async (token: string, c: NamedCommand) => { const r = await run(token, c); expect(r.body.error).toBeUndefined(); return r }
const state = (token: string) => states.get(token)!.state
const person = (firstName: string, positionId: string, email: string) => ({ employeeCode: '', lastName: '', firstName, positionId, phone: '99112233', extraPhones: '', email, status: 'ACTIVE' as const })
const newStaff = async (firstName: string, positionId: string, email: string) => {
  await okRun(srv.owner, cmd.addEmployee(person(firstName, positionId, email)))
  const employeeId = state(srv.owner).employees.find((e) => e.firstName === firstName)!.id
  await load(email)
  return { employeeId, token: email }
}
type Staff = Awaited<ReturnType<typeof newStaff>>
let chef: Staff, keeper: Staff, cook: Staff

beforeAll(async () => { srv = await testServer(init, google, facility, kitchenSql, shortSql, reserveSql, daysSql, inspectionSql, storageSql, dishSql, filesSql, nextSql, tasksSql); await load(srv.owner) })

describe('зөрүү', () => {
  it('demo төлөв: хүснэгт рүү хадгалаад уншихад яг ижил', async () => {
    const s = demoState(today)
    const empty = { ...s, ...Object.fromEntries(Object.entries(s).filter(([, v]) => Array.isArray(v)).map(([k]) => [k, []])), access: {}, certs: {} } as AppState
    expect(applyChanges(empty, diff(empty, s))).toEqual(s)
    const other = await testServer(init, google, facility, kitchenSql, shortSql, reserveSql, daysSql, inspectionSql, storageSql, dishSql, filesSql, nextSql, tasksSql)
    const site = (await other.one<{ id: string }>(`insert into sites (slug, name) values ('demo', 'Demo') returning id`))!.id
    const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
    const tables = Object.fromEntries(Object.entries(diff(empty, s).tables).map(([t, c]) => [t, { put: c.put!.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v]))) }]))
    expect(await other.deps.save(site, 0, s.settings, tables)).toBe(1)
    await other.pg.exec(`update employees set email = 'demo@example.test' where id = 'demo-2'`)
    const back = ((await (await other.handle(post('demo@example.test', { action: 'load' }))).json()) as { state: AppState }).state
    back.employees.find((e) => e.id === 'demo-2')!.email = null
    expect({ ...back, audit: [] }).toEqual({ ...s, audit: [] })
    expect(back.audit).toEqual(s.audit.slice(-500))
  })
})

describe('нэвтрэлт', () => {
  it('токенгүй, хуурамч, Google биш, бүртгэлгүй хаягийг оруулахгүй', async () => {
    expect((await send(null, { action: 'load' })).status).toBe(401)
    expect((await send('forged', { action: 'load' })).status).toBe(401)
    expect((await send('no-google', { action: 'load' })).body.code).toBe('no_login')
    const r = await send('stranger@example.test', { action: 'load' })
    expect(r.body.code).toBe('no_login')
    expect(r.body.error).toContain('stranger@example.test')
  })
  it('анхны нэвтрэлтэд лавлах үүснэ: карт бүгд ноорог', () => {
    const s = state(srv.owner)
    expect(s.employees.map((e) => e.email)).toEqual([srv.owner])
    expect(s.recipes).toHaveLength(50)
    expect(s.recipes.every((r) => r.status === 'draft')).toBe(true)
  })
  it('менежер имэйл бүртгэмэгц ажилтан орно, том жижиг үсэг хамаагүй', async () => {
    chef = await newStaff('Ахлах', 'head-chef', 'Chef@example.test'); keeper = await newStaff('Нярав', 'storekeeper', 'keeper@example.test'); cook = await newStaff('Тогооч', 'cook', 'cook@example.test')
    expect((await send('CHEF@example.test', { action: 'load' })).body.employeeId).toBe(chef.employeeId)
  })
  it('нэг имэйлээр хоёр хүн, өөрийн имэйл солих, эрхгүй хүн имэйл бүртгэхийг хориглоно', async () => {
    expect((await run(srv.owner, cmd.addEmployee(person('Давхар', 'cook', 'CHEF@example.test')))).body.error).toMatch('өөр ажилтанд')
    const me = state(srv.owner).employees.find((e) => e.email === srv.owner)!
    expect((await run(srv.owner, cmd.editEmployee(me.id, { ...person('Менежер', me.positionId, 'typo@example.test'), employeeCode: me.employeeCode }))).body.error).toMatch('Өөрийн имэйлийг')
    expect((await run(cook.token, cmd.addEmployee(person('Хулгай', 'director', 'evil@example.test')))).body.error).toMatch('эрх алга')
  })
  it('анхны менежерийн хаяг лавлах үүссэнээс хойш тусдаа эрх өгөхгүй', async () => {
    await srv.pg.exec(`update sites set owner_email = 'later@example.test'`)
    expect((await send('later@example.test', { action: 'load' })).body.code).toBe('no_login')
  })
})

it('аж ахуйн migration: хуучин 9 баганатай эрхийг нөхөж, менежерт эрх олгох эрх өгнө', async () => {
  const old = await testServer(init, google)
  await old.pg.exec(`insert into positions (site_id, id, name, is_active) select '${old.site}', x, x, true from unnest(array['production-manager', 'cook', 'custom']) x`)
  const nine = `array['edit','view','view','approve','view','approve','view','view','view']`
  await old.pg.exec(`insert into position_access (site_id, position_id, levels) select '${old.site}', x, ${nine} from unnest(array['production-manager', 'cook', 'custom']) x`)
  await old.pg.exec(facility)
  await old.pg.exec('set search_path = food_production, public')
  const rows = (await old.pg.query<{ position_id: string; levels: string[] }>('select position_id, levels from position_access order by position_id')).rows
  expect(rows.map((r) => [r.position_id, r.levels.length, r.levels[0], r.levels[9]])).toEqual([['cook', 10, 'edit', 'view'], ['custom', 10, 'edit', 'none'], ['production-manager', 10, 'approve', 'approve']])
})

it('гал тогооны migration: няравын анхны эрхийг л хумина, гараар өөрчилснийг хөндөхгүй', async () => {
  for (const [recipes, after] of [['none', 'none'], ['approve', 'view']]) {
    const old = await testServer(init, google, facility)
    await old.pg.exec(`insert into positions (site_id, id, name, is_active) values ('${old.site}', 'storekeeper', 'x', true);
      insert into position_access (site_id, position_id, levels) values ('${old.site}', 'storekeeper', array['none','${recipes}','view','view','view','edit','edit','view','none','edit'])`)
    await old.pg.exec(kitchenSql)
    await old.pg.exec('set search_path = food_production, public')
    expect((await old.one<{ levels: string[] }>('select levels from position_access'))!.levels[4]).toBe(after)
  }
})

describe('сервер дүрмийг өөрөө шалгана', () => {
  it('эрхгүй команд, танихгүй команд, буруу аргумент', async () => {
    expect((await run(cook.token, cmd.approveRecipe('TK-001'))).body.error).toMatch('эрх алга')
    for (const [name, args] of [['toString', []], ['__proto__', []], ['approveRecipe', []], ['approveRecipe', [{}]], ['recordHours', ['a', '8']], ['setShift', ['a', '2026-13-01', null]], ['logTemp', ['fridge', null, '']]]) {
      expect((await send(srv.owner, { action: 'run', name, args })).status).toBe(422)
    }
  })
  it('илүү талбарыг хаяна', async () => {
    const c = cmd.addEmployee({ employeeCode: 'X1', lastName: '', firstName: 'Илүү', positionId: 'cook', phone: '', extraPhones: '', email: '', status: 'ACTIVE', id: 'owner' } as never)
    await okRun(srv.owner, c)
    expect(state(srv.owner).employees.some((e) => e.id === 'owner')).toBe(false)
  })
  it('утас, цалин биш ч хувийн мэдээлэл, үнэ эрхгүй хүнд очихгүй', () => {
    const raw = JSON.stringify(state(cook.token))
    expect(raw.split('99112233')).toHaveLength(2) // зөвхөн өөрийнх
    const others = state(cook.token).employees.filter((e) => e.id !== cook.employeeId)
    expect(others.every((e) => e.phone === null)).toBe(true)
    expect(state(cook.token).ingredients.every((i) => i.pricePerBase === 0)).toBe(true)
    expect(state(cook.token).audit).toEqual([])
    expect(state(srv.owner).ingredients.every((i) => i.pricePerBase > 0)).toBe(true)
  })
  it('бүтэн урсгал: карт → цэс → захиалга → хүлээн авалт → олголт → дуусгах', async () => {
    const week = weekStart(today)
    await okRun(chef.token, cmd.approveRecipe('TK-001'))
    await okRun(chef.token, cmd.saveMenuItem(week, { id: 'm1', day: today, meal: 'Өдөр', recipeId: 'TK-001', portions: 10 }))
    await okRun(srv.owner, cmd.approveMenu(week))
    const order = state(srv.owner).orders[0]!
    await load(keeper.token)
    const blind = JSON.stringify(state(keeper.token))
    for (const secret of ['TK-001', state(srv.owner).recipes.find((r) => r.id === 'TK-001')!.name]) expect(blind).not.toContain(secret)
    expect(order.normCost).toBeGreaterThan(0)
    await okRun(keeper.token, cmd.saveSupplier(null, { name: 'Туршилт', phone: '' }))
    await okRun(keeper.token, cmd.createPurchase({ supplierId: state(keeper.token).suppliers[0]!.id, dueDay: today, lines: order.norm.map((n) => ({ ingredientId: n.ingredientId, qty: Math.ceil(n.gross * 10), price: n.price })) }))
    const po = state(keeper.token).purchases[0]!
    await load(srv.owner)
    await okRun(srv.owner, cmd.approvePurchase(po.id, purchaseTotal(state(srv.owner), state(srv.owner).purchases[0]!)))
    await okRun(keeper.token, cmd.receivePurchase(po.id, { checks: receiveChecks.map(({ id }) => ({ id, ok: true })), note: '', lines: po.lines.map((l) => ({ ingredientId: l.ingredientId, received: l.qty, expiry: addDays(today, 5), madeDay: addDays(today, -1) })) }))
    await load(keeper.token)
    await okRun(keeper.token, cmd.sendToKitchen(kitchenNeed(state(keeper.token), today, today).map((x) => ({ ingredientId: x.ingredient.id, qty: Math.min(x.give, po.lines.find((l) => l.ingredientId === x.ingredient.id)!.qty) }))))
    await load(cook.token)
    const slip = state(cook.token).kitchenSlips[0]!
    expect(slip.lines.every((l) => l.unitCost === 0)).toBe(true)
    await okRun(cook.token, cmd.acceptSlip(slip.id, null, ''))
    await okRun(chef.token, cmd.assignOrder(order.id, cook.employeeId))
    await load(cook.token)
    const yes = (step: DayStep) => dayChecks[step].map(({ id }) => ({ id, ok: true }))
    expect((await run(cook.token, cmd.startOrder(order.id, { present: [], missing: [], note: '' }))).body.error).toMatch('нээлт')
    await okRun(cook.token, cmd.openDay(yes('open'), ''))
    await okRun(cook.token, cmd.startOrder(order.id, { present: [], missing: [], note: '' }))
    await load(chef.token)
    await okRun(chef.token, cmd.checkQuality(order.id, true, ''))
    await okRun(cook.token, cmd.logTemps([{ pointId: 'store', temp: 18, humidity: 45, action: '' }]))
    await load(srv.owner)
    await okRun(srv.owner, cmd.savePoint(null, { name: 'Ногооны хөргөгч', min: 1, max: 6, minHumidity: null, maxHumidity: null }))
    await okRun(srv.owner, cmd.retirePoint('sample'))
    expect((await run(cook.token, cmd.finishOrder(order.id, { made: 10, served: 9, wasteReason: 'Бусад' }))).body.error).toMatch('хэмжиж')
    const jpeg = b64([0xff, 0xd8, 0xff, 0xe0, ...Array<number>(200).fill(7)])
    const upload = (token: string, mime: string, data: string) => send(token, { action: 'upload', mime, data })
    expect((await upload(cook.token, 'image/jpeg', btoa('<svg/>'))).status).toBe(422)
    expect((await upload(cook.token, 'text/html', jpeg)).status).toBe(422)
    const photo = (await upload(cook.token, 'image/jpeg', jpeg)).body.id as string
    // Бүртгэлд холбогдоогүй, байхгүй файл
    expect((await send(cook.token, { action: 'file', id: photo })).status).toBe(404)
    expect((await run(cook.token, cmd.logDishTemp(order.id, 70, '', 'байхгүй'))).status).toBe(500)
    await okRun(cook.token, cmd.logDishTemp(order.id, 70, '', photo))
    await load(keeper.token)
    expect((await send(cook.token, { action: 'file', id: photo })).body).toEqual({ mime: 'image/jpeg', data: jpeg })
    expect((await send(keeper.token, { action: 'file', id: photo })).status).toBe(404)
    // Нийлүүлэгчийн PDF: агуулахын эрхтэй нь нээнэ, тогооч нээхгүй
    const pdf = btoa('%PDF-1.4 test'), supplierId = state(keeper.token).suppliers[0]!.id
    const paper = (await upload(keeper.token, 'application/pdf', pdf)).body.id as string
    const doc = { supplierId, purchaseId: null, kind: 'contract' as const, note: '', fileIds: [paper], until: addDays(today, 5) }
    expect((await run(cook.token, cmd.addSupplierDoc(doc))).status).toBe(422)
    expect((await run(keeper.token, cmd.addSupplierDoc({ ...doc, fileIds: ['байхгүй'] }))).status).toBe(500)
    await okRun(keeper.token, cmd.addSupplierDoc(doc))
    expect((await send(srv.owner, { action: 'file', id: paper })).body).toEqual({ mime: 'application/pdf', data: pdf })
    expect((await send(cook.token, { action: 'file', id: paper })).status).toBe(404)
    await load(cook.token)
    await okRun(keeper.token, cmd.removeSupplierDoc(state(keeper.token).supplierDocs[0]!.id))
    await load(cook.token)
    await okRun(cook.token, cmd.finishOrder(order.id, { made: 10, served: 9, wasteReason: 'Бусад' }))
    await load(srv.owner)
    expect(state(srv.owner).orders[0]).toMatchObject({ status: 'done', served: 9, doneBy: cook.employeeId })
    await okRun(cook.token, cmd.handOver(yes('shift'), ''))
    await load(chef.token)
    expect((await run(cook.token, cmd.acceptHandover(state(cook.token).kitchenCounts[0]!.id))).body.error).toMatch('өөрөө')
    await okRun(chef.token, cmd.acceptHandover(state(chef.token).kitchenCounts[0]!.id))
    await okRun(chef.token, cmd.countKitchen([{ ingredientId: order.norm[0]!.ingredientId, qty: 0 }]))
    await okRun(chef.token, cmd.closeDay(yes('close'), ''))
    await load(chef.token)
    expect(state(chef.token).kitchenDays[0]).toMatchObject({ day: today, openedBy: cook.employeeId, closedBy: chef.employeeId })
    await okRun(cook.token, cmd.reportViolation({ text: 'Мод хавтгай', ownerId: cook.employeeId, dueDay: today, sourceId: null }))
    await okRun(cook.token, cmd.checkHealth([{ employeeId: cook.employeeId, ok: true }]))
    await load(cook.token)
    const broken = state(cook.token).violations[0]!
    await okRun(cook.token, cmd.fixViolation(broken.id, 'Сольсон'))
    await okRun(srv.owner, cmd.verifyViolation(broken.id, true, ''))
    for (const sql of ['update violations set text = 1', 'update violations set returned = 1', 'delete from violations', 'update health_checks set ok = false', 'update quality_checks set ok = false', 'delete from quality_checks', 'update dish_temps set temp = 1', 'delete from dish_temps', 'update kitchen_days set close_note = 1', 'delete from kitchen_days', 'update kitchen_slips set note = 1', 'delete from kitchen_counts', `update kitchen_counts set lines = '[]'`, 'delete from kitchen_moves']) await expect(srv.pg.exec(sql)).rejects.toThrow('өөрчлөхгүй')
  })
  it('хоёр хүн зэрэг: хоцорсон нь шинэ төлөв дээр дахин шалгагдана', async () => {
    const day = addDays(weekStart(today), 7)
    const [a, b] = await Promise.all([
      send(srv.owner, { action: 'run', version: 1, ...cmd.setShift(cook.employeeId, day, 'evening').call }),
      send(srv.owner, { action: 'run', version: 1, ...cmd.setShift(cook.employeeId, addDays(day, 1), 'morning').call }),
    ])
    expect([a.status, b.status].sort()).toEqual([200, 422])
    await load(srv.owner)
    expect(state(srv.owner).shifts).toHaveLength(1)
  })
  it('аж ахуй: тогооч мэдээлж, нярав засна; үнэ, зардал тогоочид очихгүй; хаагдсан засвар өөрчлөгдөхгүй', async () => {
    await okRun(srv.owner, cmd.saveEquipment(null, { name: 'Зуух', place: '', serial: '', serviceDays: 90 }))
    const e = state(srv.owner).equipment[0]!.id
    await load(keeper.token); await load(chef.token)
    await okRun(chef.token, cmd.reportProblem(e, 'Асахгүй', true))
    await load(keeper.token)
    const m = state(keeper.token).maintenance[0]!.id
    expect((await run(chef.token, cmd.closeRepair(m, 'Зассан', 1000))).body.error).toMatch('эрх алга')
    await okRun(keeper.token, cmd.closeRepair(m, 'Сэнс сольсон', 1000))
    await okRun(keeper.token, cmd.saveSupply(null, { name: 'Бээлий', group: 'cleaning', unit: 'ш', minStock: 1 }))
    const x = state(keeper.token).supplies[0]!.id
    await okRun(keeper.token, cmd.receiveSupply(x, 10, 500))
    await okRun(keeper.token, cmd.issueSupply(x, 2, chef.employeeId, ''))
    await okRun(srv.owner, cmd.addEmployee(person('Тогооч2', 'cook', 'cook2@example.test')))
    await load('cook2@example.test')
    const seen = state('cook2@example.test')
    expect([seen.maintenance[0]!.cost, seen.supplies[0]!.price, seen.supplyMoves[0]!.unitCost]).toEqual([null, 0, 0])
    await expect(srv.pg.exec(`update maintenance set cost = 1`)).rejects.toThrow('өөрчлөхгүй')
    await expect(srv.pg.exec(`delete from supply_moves`)).rejects.toThrow('өөрчлөхгүй')
  })
  it('имэйл солиход хуучин нь, ажлаас гарахад тэр даруй хаагдана', async () => {
    const e = state(srv.owner).employees.find((x) => x.id === keeper.employeeId)!
    await okRun(srv.owner, cmd.editEmployee(e.id, { ...person('Нярав', 'storekeeper', 'keeper2@example.test'), employeeCode: e.employeeCode }))
    expect((await send(keeper.token, { action: 'load' })).body.code).toBe('no_login')
    expect((await send('keeper2@example.test', { action: 'load' })).status).toBe(200)
    expect(state(srv.owner).audit.at(-1)!.text).toContain('keeper2@example.test')
    await okRun(srv.owner, cmd.dismissEmployee(cook.employeeId, { date: today, reason: 'RESIGNED', note: '' }))
    expect((await send(cook.token, { action: 'load' })).body.code).toBe('no_login')
  })
})

describe('датабааз өөрөө хамгаална', () => {
  const fails = (sql: string, message: string) => expect(srv.pg.exec(sql)).rejects.toThrow(message)
  it('бүртгэл, батлагдсан карт өөрчлөгдөхгүй', async () => {
    await fails('delete from stock_moves', 'өөрчлөхгүй')
    await fails(`update audit_log set text = 'x'`, 'өөрчлөхгүй')
    await fails(`update recipes set items = '[]' where status = 'approved'`, 'Батлагдсан')
  })
  it('хөтчийн эрхээр хүснэгт, функц рүү шууд хандахгүй', async () => {
    for (const role of ['anon', 'authenticated']) {
      await srv.pg.exec(`set role ${role}`)
      for (const t of ['employees', 'sites', 'logins', 'stock_moves']) await fails(`select * from food_production.${t}`, 'permission denied')
      await fails(`select public.food_production_load_site('${srv.site}')`, 'permission denied')
      await srv.pg.exec('reset role')
    }
  })
  it('өөр аппын эрх хэвээр', async () => {
    await srv.pg.exec('set role anon')
    await srv.pg.exec('select * from public.employees; select public.other_app()')
    await srv.pg.exec('reset role')
  })
  it('алдаа гарвал юу ч хагас хадгалагдахгүй', async () => {
    const { version } = await srv.deps.load(srv.site, true)
    await expect(srv.deps.save(srv.site, version, null, { suppliers: { put: [{ id: 's9', name: 'x', phone: '' }] }, shifts: { put: [{ id: 'q', employee_id: 'байхгүй', day: today, kind: 'long' }] } })).rejects.toThrow()
    const after = await srv.deps.load(srv.site, true)
    expect(after.version).toBe(version)
    expect(after.tables.suppliers!.some((x) => x.id === 's9')).toBe(false)
  })
})

it('нууж дамжуулах функц өөрийнхийг нь үлдээнэ', () => {
  const s = demoState(today)
  const r = redactState(s, redactor(s, 'demo-6'))
  expect(Object.keys(r.certs)).toEqual(['demo-6'])
  expect(r.moves.every((m) => m.unitCost === 0)).toBe(true)
})

