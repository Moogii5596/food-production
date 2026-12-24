import { beforeAll, describe, expect, it } from 'vitest'
import migration from '../supabase/migrations/20261225000000_init.sql?raw'
import { demoState } from '../src/data/demo'
import { addDays, todayUb, weekStart } from '../src/domain/dates'
import type { AppState } from '../src/domain/types'
import * as cmd from '../src/commands'
import type { NamedCommand } from '../src/commands'
import { applyChanges, diff, redactor, redactState, type Changes } from '../src/sync'
import { post, testServer } from './server'

const today = todayUb()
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
const newStaff = async (firstName: string, positionId: string) => {
  await okRun(srv.owner, cmd.addEmployee({ employeeCode: '', lastName: '', firstName, positionId, phone: '99112233', extraPhones: '', email: '', status: 'ACTIVE' }))
  const employeeId = state(srv.owner).employees.find((e) => e.firstName === firstName)!.id
  const r = await send(srv.owner, { action: 'create_login', employeeId })
  expect(r.status).toBe(200)
  await load(srv.owner)
  const token = (await srv.one<{ id: string }>('select user_id id from logins where employee_id = $1', [employeeId]))!.id
  return { employeeId, token, ...(r.body as { username: string; password: string }) }
}
type Staff = Awaited<ReturnType<typeof newStaff>>
let chef: Staff, keeper: Staff, cook: Staff
const ready = async (x: Staff) => { expect((await send(x.token, { action: 'set_password', password: 'long-enough-1' })).status).toBe(200); await load(x.token) }

beforeAll(async () => { srv = await testServer(migration); await load(srv.owner) })

describe('зөрүү', () => {
  it('demo төлөв: хүснэгт рүү хадгалаад уншихад яг ижил', async () => {
    const s = demoState(today)
    const empty = { ...s, ...Object.fromEntries(Object.entries(s).filter(([, v]) => Array.isArray(v)).map(([k]) => [k, []])), access: {}, certs: {} } as AppState
    expect(applyChanges(empty, diff(empty, s))).toEqual(s)
    const other = await testServer(migration)
    await send(other.owner, { action: 'load' })
    const site = (await other.one<{ id: string }>(`insert into sites (slug, name) values ('demo', 'Demo') returning id`))!.id
    await other.pg.query(`update logins set site_id = $1, employee_id = 'demo-2'`, [site])
    const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
    const tables = Object.fromEntries(Object.entries(diff(empty, s).tables).map(([t, c]) => [t, { put: c.put!.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [snake(k), v]))) }]))
    expect(await other.deps.save(site, 0, s.settings, tables)).toBe(1)
    const back = ((await (await other.handle(post(other.owner, { action: 'load' }))).json()) as { state: AppState }).state
    expect({ ...back, audit: [] }).toEqual({ ...s, audit: [] })
    expect(back.audit).toEqual(s.audit.slice(-500))
  })
})

describe('нэвтрэлт', () => {
  it('токенгүй, хуурамч, холбоогүй хэрэглэгчийг оруулахгүй', async () => {
    expect((await send(null, { action: 'load' })).status).toBe(401)
    expect((await send('худал'.replace(/./g, 'x'), { action: 'load' })).status).toBe(401)
    const stranger = await srv.deps.createUser('x@example.test', 'p')
    expect((await send(stranger, { action: 'load' })).body.code).toBe('no_login')
  })
  it('анхны нэвтрэлтэд лавлах үүснэ: карт бүгд ноорог', () => {
    const s = state(srv.owner)
    expect(s.employees.map((e) => e.id)).toEqual(['owner'])
    expect(s.recipes).toHaveLength(50)
    expect(s.recipes.every((r) => r.status === 'draft')).toBe(true)
  })
  it('шинэ хүн түр нууц үгээ солих хүртэл юу ч хийхгүй', async () => {
    chef = await newStaff('Ахлах', 'head-chef'); keeper = await newStaff('Нярав', 'storekeeper'); cook = await newStaff('Тогооч', 'cook')
    expect(chef.password).toHaveLength(12)
    expect((await send(chef.token, { action: 'load' })).body.code).toBe('must_change')
    expect((await send(chef.token, { action: 'run', ...cmd.approveRecipe('TK-001').call })).body.code).toBe('must_change')
    expect((await send(chef.token, { action: 'set_password', password: 'short' })).status).toBe(422)
    for (const x of [chef, keeper, cook]) await ready(x)
  })
  it('нэвтрэх эрхийг зөвхөн ажилтан засах эрхтэй хүн олгоно', async () => {
    expect((await send(cook.token, { action: 'create_login', employeeId: chef.employeeId })).status).toBe(422)
  })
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
    expect(state(srv.owner).employees.filter((e) => e.id === 'owner')).toHaveLength(1)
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
    expect(order.normCost).toBeGreaterThan(0)
    await okRun(keeper.token, cmd.saveSupplier(null, { name: 'Туршилт', phone: '' }))
    await okRun(keeper.token, cmd.createPurchase({ supplierId: state(keeper.token).suppliers[0]!.id, dueDay: today, lines: order.norm.map((n) => ({ ingredientId: n.ingredientId, qty: Math.ceil(n.gross * 10), price: n.price })) }))
    const po = state(keeper.token).purchases[0]!
    await okRun(srv.owner, cmd.approvePurchase(po.id))
    await okRun(keeper.token, cmd.receivePurchase(po.id, { qualityOk: true, note: '', lines: po.lines.map((l) => ({ ingredientId: l.ingredientId, received: l.qty, expiry: addDays(today, 5) })) }))
    await okRun(keeper.token, cmd.issueToOrder(order.id, order.norm.map((n) => ({ ingredientId: n.ingredientId, qty: n.gross * 10 }))))
    await okRun(chef.token, cmd.assignOrder(order.id, cook.employeeId))
    await load(cook.token)
    await okRun(cook.token, cmd.startOrder(order.id))
    await okRun(cook.token, cmd.finishOrder(order.id, { made: 10, served: 9, wasteReason: 'Бусад', serveTemp: 70, tempAction: '' }))
    await load(srv.owner)
    expect(state(srv.owner).orders[0]).toMatchObject({ status: 'done', served: 9, doneBy: cook.employeeId })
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
  it('ажлаас гарсан хүн тэр даруй хаагдана; код дахин ашиглахад хуучин холболт амилахгүй', async () => {
    await okRun(srv.owner, cmd.dismissEmployee(cook.employeeId, { date: today, reason: 'RESIGNED', note: '' }))
    expect((await send(cook.token, { action: 'load' })).body.code).toBe('inactive')
    await okRun(srv.owner, cmd.addEmployee({ employeeCode: cook.username.toUpperCase(), lastName: '', firstName: 'Залгамжлагч', positionId: 'cook', phone: '', extraPhones: '', email: '', status: 'ACTIVE' }))
    const e = state(srv.owner).employees.find((x) => x.firstName === 'Залгамжлагч')!
    expect((await send(srv.owner, { action: 'create_login', employeeId: e.id })).body.username).toBe(cook.username)
    expect((await send(cook.token, { action: 'load' })).status).toBe(401)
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
    const { version } = await srv.deps.load(srv.site)
    await expect(srv.deps.save(srv.site, version, null, { suppliers: { put: [{ id: 's9', name: 'x', phone: '' }] }, shifts: { put: [{ id: 'q', employee_id: 'байхгүй', day: today, kind: 'long' }] } })).rejects.toThrow()
    const after = await srv.deps.load(srv.site)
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

