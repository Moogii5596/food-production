import { beforeAll, describe, expect, it } from 'vitest'
import * as cmd from '../src/commands'
import { demoState } from '../src/data/demo'
import { defaultGuides, guideNames } from '../src/data/guides'
import { addDays, todayUb, weekday } from '../src/domain/dates'
import { checkFile, seesFile } from '../src/domain/files'
import { duties, pointsOn } from '../src/domain/hygiene'
import { foodHandlers } from '../src/domain/inspection'
import { guideOf } from '../src/domain/recipes'
import { alerts } from '../src/domain/reports'
import * as tasks from '../src/domain/tasks'
import type { AppState, Command } from '../src/domain/types'
import { slim } from '../src/offline'
import { practiceState } from '../src/practice'
import { redactor, redactState } from '../src/sync'
import { urgentFor } from '../supabase/functions/food_production_api/notify'
import { post, testServer } from './server'

const sql = Object.entries(import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true })).sort(([a], [b]) => a.localeCompare(b)).map(([, x]) => x)
const T = '2026-12-23', manager = 'demo-2', chef = 'demo-3', lead = 'demo-4', cook = 'demo-6', keeper = 'demo-11', hygienist = 'demo-12'
const demo = demoState(T)
let n = 0
const run = (s: AppState, userId: string, c: Command, day = T, time = '12:00') => c(s, { userId, today: day, now: new Date(`${day}T${time}:00+08:00`).toISOString(), id: () => `x${++n}` })
const inputOf = (s: AppState, id: string, f: Partial<tasks.TaskInput> = {}): tasks.TaskInput => { const { name, guide, positionId, employeeId, times, days, everyDays, photoIds } = tasks.findTask(s, id); return { name, guide, positionId, employeeId, times, days, everyDays, photoIds, ...f } }
const edit = (id: string, f: Partial<tasks.TaskInput>, s = demo, who = manager) => run(s, who, cmd.saveTask(id, inputOf(s, id, f)))
const own = (f: Partial<tasks.TaskInput> = {}, s = demo, day = T) => run(s, manager, cmd.saveTask(null, { name: 'Хог гаргах', guide: 'Уутыг уяна', positionId: 'cook', employeeId: null, times: ['10:00'], days: [], everyDays: 1, photoIds: [], ...f }), day)
const slot = (s: AppState, id: string, day = T) => tasks.slotsOn(s, tasks.findTask(s, id), day)

describe('хуулийн ажил', () => {
  it('бүх үүрэг жагсаалтад, анхны хуваарь нь өөрийн дүрмээ давдаг, хариуцах хүнтэй', () => {
    for (const d of duties) expect(tasks.baseTasks.some((t) => t.id === d.id && t.source === d.source && t.required)).toBe(true)
    for (const t of tasks.baseTasks) {
      expect(() => edit(t.id, {})).not.toThrow()
      expect(tasks.ownersOf(demo, tasks.findTask(demo, t.id)).length, t.id).toBeGreaterThan(0)
      expect(t.guide.length).toBeGreaterThan(10)
    }
  })
  it('унтраах, цөөлөх боломжгүй; цаг, гараг, хариуцагч, олон болгох боломжтой', () => {
    for (const t of tasks.baseTasks.filter((x) => x.source)) expect(() => run(demo, manager, cmd.stopTask(t.id))).toThrow('Заавал')
    expect(() => edit('temps', { times: ['08:00'] })).toThrow('А/406, 4')
    expect(() => edit('clean-daily', { times: ['08:00'] })).toThrow('А/406, 12.5')
    expect(() => edit('clean-daily', { everyDays: 2 })).toThrow('Өдөр бүр')
    expect(() => edit('clean-daily', { days: [0, 1, 2, 3, 4] })).toThrow('Өдөр бүр')
    expect(() => edit('clean-weekly', { everyDays: 8 })).toThrow('7 хоногоос')
    expect(() => edit('pest', { everyDays: 120 })).toThrow('91')
    expect(() => edit('temps', { days: [0] })).toThrow('өдөр бүр')
    expect(() => edit('latrine', { days: [2] })).toThrow('А/406, 3.2.6')
    expect(() => edit('latrine', { days: [0, 1] })).toThrow('А/406')
    const s = edit('latrine', { days: [0, 3] }, edit('pest', { everyDays: 60 }, edit('clean-weekly', { days: [2], times: ['16:30'], positionId: 'cook' }, edit('temps', { times: ['07:00', '12:00', '19:00'] }))))
    expect(tasks.findTask(s, 'temps').times).toHaveLength(3)
    // Хууль тоо заагаагүй давтамжийг менежер өөрөө шийднэ
    expect(tasks.findTask(edit('review', { everyDays: 14 }), 'review').everyDays).toBe(14)
  })
  it('нэрийг нь солихгүй, буруу утга, эрхгүй хүн', () => {
    expect(tasks.findTask(edit('pest', { name: 'Өөр' }), 'pest').name).toBe('Шавж, мэрэгч устгал, гэрээт байгууллага')
    for (const f of [{ times: [] }, { times: ['25:00', '08:00'] }, { days: [7] }, { everyDays: 0 }, { everyDays: 1.5 }, { positionId: 'байхгүй' }, { positionId: null }, { employeeId: manager }]) expect(() => edit('clean-daily', f)).toThrow()
    for (const id of [chef, lead, cook, keeper, hygienist]) expect(() => edit('temps', { times: ['07:00', '19:00'] }, demo, id)).toThrow('эрх')
    // Бүртгэх эрхгүй албан тушаалд өгвөл хэзээ ч биелэхгүй
    expect(() => edit('temps', { positionId: 'accountant' })).toThrow('эрх алга')
    expect(() => edit('taste', { positionId: 'cook' })).toThrow('эрх алга')
    expect(() => edit('receive', { days: [0] })).toThrow('шаардлага')
  })
  it('өөрийн бүртгэлээр болсон болно, давхар тэмдэглэхгүй', () => {
    let s: AppState = { ...demo, tempLogs: [], dutyLogs: [], healthChecks: [] }
    expect(slot(s, 'temps')!.slots.map((x) => x.state)).toEqual(['todo', 'todo'])
    s = run(s, hygienist, cmd.logTemps(pointsOn(s, T).map((p) => ({ pointId: p.id, temp: p.min === null ? p.max - 1 : (p.min + p.max) / 2, humidity: p.maxHumidity === null ? null : 40, action: '' }))))
    expect(slot(s, 'temps')!.slots.map((x) => x.state)).toEqual(['done', 'todo'])
    expect(() => run(s, hygienist, cmd.doTask('temps', '17:00'))).toThrow('бүртгэлээр')
    s = run(s, hygienist, cmd.checkHealth([{ employeeId: foodHandlers(s)[0]!.id, ok: true }]))
    expect(slot(s, 'health')!.slots[0]!.state).toBe('done')
    s = run(s, lead, cmd.completeDuty('clean-daily', ''))
    expect(slot(s, 'clean-daily')!.slots.map((x) => x.state)).toEqual(['done', 'todo'])
  })
  it('чадаагүй бол менежерт харагдаж, хийгдтэл биелээгүй үлдэнэ', () => {
    const old = { ...demo, dutyLogs: demo.dutyLogs.filter((x) => x.dutyId !== 'clean-weekly') }
    const s = run(old, lead, cmd.skipTask('clean-weekly', '15:00', 'Ус байхгүй'))
    expect(slot(s, 'clean-weekly')!.slots[0]).toMatchObject({ state: 'skipped', note: 'Ус байхгүй' })
    expect(tasks.teamLate(s, { today: T, time: '15:05' }).some((j) => j.task!.id === 'clean-weekly')).toBe(true)
    expect(tasks.dutyStatus(s, T).find((d) => d.duty.id === 'clean-weekly')!.daysLeft).toBe(0)
    expect(slot(s, 'clean-weekly', addDays(T, 1))!.slots[0]!.state).toBe('todo')
    const fixed = run(s, lead, cmd.completeDuty('clean-weekly', ''))
    expect(slot(fixed, 'clean-weekly')!.slots[0]!.state).toBe('done')
    expect(slot(fixed, 'clean-weekly', addDays(T, 6))).toBeNull()
    expect(slot(fixed, 'clean-weekly', addDays(T, 9))!.owed).toBe(addDays(T, 7))
    expect(() => run(old, lead, cmd.skipTask('clean-weekly', '15:00', ' '))).toThrow('Шалтгаан')
    expect(() => run(old, manager, cmd.skipTask('accept', '06:15', 'Завгүй'))).toThrow('үлдэнэ')
  })
  it('хуваарилсан хүн эрүүл ахуйн эрхгүй ч үүргээ бүртгэнэ, бусад нь үгүй', () => {
    expect(() => run(demo, cook, cmd.completeDuty('clean-daily', ''))).not.toThrow()
    expect(() => run(demo, 'demo-13', cmd.completeDuty('clean-daily', ''))).toThrow('эрх')
    const s = edit('clean-daily', { positionId: null, employeeId: 'demo-13' })
    expect(() => run(s, 'demo-13', cmd.completeDuty('clean-daily', ''))).not.toThrow()
    expect(() => run(demo, manager, cmd.completeDuty('pest', ''))).toThrow('баримт')
  })
})

describe('дотоод ажил', () => {
  it('нэмнэ, хийнэ, дахиж тэмдэглэхгүй, хасахад бүртгэл үлдэнэ', () => {
    let s = own({ times: ['10:00', '16:00'] })
    const id = s.taskPlans[0]!.id
    expect(() => run(s, keeper, cmd.doTask(id, '10:00'))).toThrow('хуваарилагдаагүй')
    expect(() => run(s, cook, cmd.doTask(id, '11:00'))).toThrow('товлогдоогүй')
    s = run(s, cook, cmd.doTask(id, '10:00'))
    expect(() => run(s, cook, cmd.doTask(id, '10:00'))).toThrow('аль хэдийн')
    expect(slot(s, id)!.slots.map((x) => x.state)).toEqual(['done', 'todo'])
    expect(slot(s, id, addDays(T, 1))!.slots.every((x) => x.state === 'todo')).toBe(true)
    s = run(s, manager, cmd.stopTask(id))
    expect(tasks.taskList(s).some((t) => t.id === id)).toBe(false)
    expect(s.taskLogs).toHaveLength(1)
    expect(() => own({ name: ' ' })).toThrow('нэр')
  })
  it('гарагаар: өөр өдөр гарахгүй, хийгээгүй бол дараагийн өдөр хоцорсон үлдэнэ', () => {
    const wd = weekday(T), s = own({ days: [(wd + 1) % 7] }), id = s.taskPlans[0]!.id
    expect(slot(s, id)).toBeNull()
    expect(slot(s, id, addDays(T, 1))!.owed).toBe(addDays(T, 1))
    expect(slot(s, id, addDays(T, 3))!.owed).toBe(addDays(T, 1))
    const done = run(s, cook, cmd.doTask(id, '10:00'), addDays(T, 3))
    expect(slot(done, id, addDays(T, 4))).toBeNull()
    expect(slot(done, id, addDays(T, 8))!.owed).toBe(addDays(T, 8))
    const skipped = run(s, cook, cmd.skipTask(id, '10:00', 'Завгүй'), addDays(T, 1))
    expect(slot(skipped, id, addDays(T, 2))).toBeNull()
  })
  it('апп-ын заавал биш ажлыг унтрааж, буцааж асаана', () => {
    const off = run(demo, manager, cmd.stopTask('stock-count'))
    expect(tasks.findTask(off, 'stock-count').on).toBe(false)
    expect(tasks.taskJobs(off, tasks.findTask(off, 'stock-count'), addDays(T, 40))).toHaveLength(0)
    expect(tasks.findTask(edit('stock-count', {}, off), 'stock-count').on).toBe(true)
  })
  it('бэлэн загвар бүр шууд хадгалагдана', () => {
    for (const x of tasks.taskIdeas) expect(() => own({ name: x.name, guide: x.guide, positionId: x.positionId, times: [x.time], days: x.days ?? [], everyDays: x.everyDays ?? 1 })).not.toThrow()
  })
})

describe('хүний өдөр', () => {
  const at = (id: string, time: string, s = demo) => tasks.jobsOf(redactState(s, redactor(s, id)), id, { today: T, time })
  it('албан тушаал бүр өөрийнхөө ажлыг цагийн дарааллаар харна', () => {
    for (const id of [manager, chef, lead, cook, keeper, hygienist]) { const l = at(id, '23:00'); expect([...l].sort((a, b) => a.time.localeCompare(b.time)).map((j) => j.time)).toEqual(l.map((j) => j.time)) }
    expect(at(hygienist, '08:00').map((j) => j.task?.id)).toEqual(expect.arrayContaining(['health', 'temps']))
    expect(at(keeper, '08:00').some((j) => j.task?.id === 'temps')).toBe(false)
  })
  it('тогооч: хоол бүрийн дараагийн алхам, эхлэх цаг нь картын хугацаанаас', () => {
    const o = demo.orders.find((x) => x.day === T && x.meal === 'Өдөр')!, r = demo.recipes.find((x) => x.id === o.recipeId && x.version === o.version)!
    const job = at(o.assigneeId!, '08:00').find((j) => j.key === `order-${o.id}`)!
    expect(job.name).toContain('хийж эхлэх')
    expect(tasks.minutesOf(job.time)).toBe(720 - (r.minutes ?? 120) - 15)
    const s = run(demo, manager, cmd.saveDayPlan({ Өглөө: '07:00', Өдөр: '13:00', Орой: '18:30' }, '9911 2233'))
    expect(tasks.minutesOf(at(o.assigneeId!, '08:00', s).find((j) => j.key === job.key)!.time) - tasks.minutesOf(job.time)).toBe(60)
    expect(s.settings).toMatchObject({ helpPhone: '99112233', headcount: demo.settings.headcount })
    const later = run(s, manager, cmd.saveSettings({ headcount: 50, budgetPerPortion: 5000, seasoning: 0.03, productionLoss: 0.04, gasStove: true, centralWater: true }))
    expect(later.settings.mealTimes!.Өдөр).toBe('13:00')
    expect(() => run(demo, manager, cmd.saveDayPlan({ Өглөө: '13:00', Өдөр: '12:00', Орой: '18:00' }, ''))).toThrow('дараалл')
    expect(() => run(demo, cook, cmd.saveDayPlan({ Өглөө: '07:00', Өдөр: '12:00', Орой: '18:00' }, ''))).toThrow('эрх')
  })
  it('хариуцах хүнгүй заавал хийх ажлыг менежерт улаанаар нэг мөрөөр', () => {
    const s = { ...demo, employees: demo.employees.filter((e) => e.positionId !== 'hygiene-officer') }
    expect(tasks.taskGaps(s, T).filter((g) => g.level === 'high').map((g) => g.task.id)).toEqual(expect.arrayContaining(['health', 'temps', 'review']))
    expect(alerts(s, T).filter((a) => a.module === 'tasks')).toHaveLength(1)
    expect(alerts(demo, T).filter((a) => a.module === 'tasks')).toHaveLength(0)
  })
  it('урьдчилан харах нь жинхэнэ жагсаалттай тохирно; ээлжээс гадуурх цаг гарахгүй', () => {
    const s = own({ times: ['10:00', '23:30'] }), id = s.taskPlans[0]!.id
    const who = demo.shifts.find((x) => x.day === T && x.kind === 'morning' && demo.employees.find((e) => e.id === x.employeeId)?.positionId === 'cook')!.employeeId
    expect(tasks.dayPlan(s, who, T).filter((x) => x.task.id === id).map((x) => x.time)).toEqual(['10:00'])
    expect(at(who, '09:00', s).filter((j) => j.task?.id === id).map((j) => j.time)).toEqual(['10:00'])
    // Хэн ч хийгээгүй өнгөрвөл ажиллаж байгаа хүнд гарна
    const early = own({ times: ['03:00'] }), e = early.taskPlans[0]!.id
    expect(at(who, '02:00', early).some((j) => j.task?.id === e)).toBe(false)
    expect(at(who, '09:00', early).some((j) => j.task?.id === e)).toBe(true)
  })
})

describe('жорын заавар', () => {
  it('анхны холбоос бүр байгаа карт, жор руу; солих, салгах', () => {
    for (const [id, g] of Object.entries(defaultGuides)) { expect(demo.recipes.some((r) => r.id === id), id).toBe(true); expect(guideNames[g]).toBeTruthy() }
    let s = run(demo, chef, cmd.saveRecipeGuide('TK-002', 'https://lessons.gobiverse.com/mealrecipe#tsuivan'))
    expect(guideOf(s, 'TK-002')).toBe('tsuivan')
    s = run(s, chef, cmd.saveRecipeGuide('TK-002', ''))
    expect(guideOf(s, 'TK-002')).toBeNull()
    s = run(s, chef, cmd.saveRecipeGuide('TK-001', ''))
    expect(guideOf(s, 'TK-001')).toBeNull()
    for (const bad of ['javascript:alert(1)', 'https://evil.example/x', 'a b', '#"><b>']) expect(() => run(demo, chef, cmd.saveRecipeGuide('TK-001', bad))).toThrow('Холбоос')
    expect(() => run(demo, cook, cmd.saveRecipeGuide('TK-001', 'buuz'))).toThrow('эрх')
    expect(redactState(s, redactor(s, keeper)).recipeGuides).toHaveLength(0)
  })
})

describe('нууцлал, сүлжээгүй, мэдэгдэл, дасгал', () => {
  it('чадаагүй шалтгааныг бичсэн хүн, хуваарь хариуцагч л харна', () => {
    const base = own(), id = base.taskPlans[0]!.id, s = run(base, cook, cmd.skipTask(id, '10:00', 'Хувийн шалтгаан'))
    const note = (who: string) => redactState(s, redactor(s, who)).taskLogs[0]!.note
    expect([note(cook), note(manager), note('demo-7'), note(lead)]).toEqual(['Хувийн шалтгаан', 'Хувийн шалтгаан', null, null])
  })
  it('утасны хуулбарт хуваарь үлдэнэ', () => {
    const s = own({}, demoState(todayUb()), todayUb())
    expect(slim(s).taskPlans).toHaveLength(1)
    expect(tasks.dutyStatus(slim(s), todayUb()).length).toBeGreaterThan(5)
  })
  it('хоцорсон ажил: ээлжтэй хүнд нь, менежерт; амарч байгаад нь үгүй', () => {
    const e = own({ positionId: null, employeeId: cook, times: ['10:00'] }), kind = 'morning' as const
    const withShift = (day: string): AppState => ({ ...e, shifts: [{ id: 'z', employeeId: cook, day, kind, workedHours: null }] })
    const late = (s: AppState, time?: string) => urgentFor(s, T, cook, time).some((x) => x.text.includes('Хог гаргах'))
    expect(late(withShift(T), '10:10')).toBe(false)
    expect(late(withShift(T), '11:00')).toBe(true)
    expect(late(withShift(T), '22:00')).toBe(false)
    expect(late(withShift(addDays(T, 1)), '11:00')).toBe(false)
    const s: AppState = { ...demo, tempLogs: [] }
    expect(urgentFor(s, T, manager, '09:00').some((x) => x.text.startsWith('Хийгдээгүй: Хөргөгч'))).toBe(false)
    expect(urgentFor(s, T, manager, '11:00').some((x) => x.text.startsWith('Хийгдээгүй: Хөргөгч'))).toBe(true)
    const text = JSON.stringify(urgentFor(demo, T, keeper, '14:00'))
    for (const r of demo.recipes) expect(text).not.toContain(r.name)
  })
  it('дасгалд албан тушаал бүр хийх ажилтай, тогооч шууд эхэлж чадна', () => {
    const day = todayUb()
    for (const p of ['cook', 'storekeeper', 'hygiene-officer', 'shift-lead', 'head-chef', 'production-manager']) {
      const { state, userId } = practiceState(day, p)
      expect(state.employees.find((e) => e.id === userId)!.positionId).toBe(p)
      expect(tasks.jobsOf(state, userId, { today: day, time: '12:00' }).filter((j) => j.state === 'todo').length, p).toBeGreaterThan(0)
    }
    const { state, userId } = practiceState(day, 'cook'), o = state.orders.find((x) => x.day === day && x.assigneeId === userId)!
    expect(run(state, userId, cmd.startOrder(o.id, { present: [], missing: [], note: '' }), day).orders.find((x) => x.id === o.id)!.status).toBe('started')
    expect(practiceState(day, 'байхгүй').userId).toBeTruthy()
  })
})

describe('сервер', () => {
  let srv: Awaited<ReturnType<typeof testServer>>
  const today = todayUb()
  const send = async (body: object) => { const r = await srv.handle(post(srv.owner, body)); return (await r.json()) as { state: AppState; error?: string; changes: object | null; id?: string; version: number } }
  const load = async () => (await send({ action: 'load' })).state
  beforeAll(async () => { srv = await testServer(...sql); await load() })
  it('хуваарь, гүйцэтгэл, заавар хадгалагдаж буцаж ирнэ', async () => {
    const plan: tasks.TaskInput = { name: 'Хог гаргах', guide: 'Уяна\nХаяна', positionId: null, employeeId: 'x', times: ['09:00', '18:00'], days: [], everyDays: 1, photoIds: [] }
    const me = (await send({ action: 'load' }) as unknown as { employeeId: string }).employeeId
    const call = (c: cmd.NamedCommand, extra = {}) => send({ action: 'run', version: -1, ...c.call, ...extra })
    expect((await call(cmd.saveTask(null, { ...plan, employeeId: me }))).error).toBeUndefined()
    let s = await load()
    expect(s.taskPlans[0]).toMatchObject({ name: 'Хог гаргах', times: ['09:00', '18:00'], days: [], everyDays: 1, positionId: null, employeeId: me, since: today, until: null })
    const id = s.taskPlans[0]!.id, key = crypto.randomUUID(), at = new Date(Date.now() - 60000).toISOString()
    // Сүлжээгүй хийснийг хоёр удаа илгээсэн ч нэг л удаа
    for (let i = 0; i < 2; i++) expect((await call(cmd.doTask(id, '09:00'), { key, at })).error).toBeUndefined()
    expect((await call(cmd.skipTask(id, '18:00', 'Завгүй'))).error).toBeUndefined()
    expect((await call(cmd.saveRecipeGuide('TK-002', 'tsuivan'))).error).toBeUndefined()
    expect((await call(cmd.saveDayPlan({ Өглөө: '06:30', Өдөр: '12:30', Орой: '18:30' }, ''))).error).toBeUndefined()
    s = await load()
    expect(s.taskLogs.map((x) => [x.time, x.done, x.note])).toEqual([['09:00', true, null], ['18:00', false, 'Завгүй']])
    expect(s.recipeGuides).toEqual([{ recipeId: 'TK-002', guide: 'tsuivan' }])
    expect(s.settings.mealTimes!.Өдөр).toBe('12:30')
    expect((await call(cmd.stopTask('temps'))).error).toContain('Заавал')
    await expect(srv.pg.query('delete from food_production.task_logs')).rejects.toThrow('өөрчлөхгүй')
  })
  it('зааврын зураг бүх ажилтанд нээгдэж, цэвэрлэгээнд устахгүй', async () => {
    const data = btoa(String.fromCharCode(0xff, 0xd8, 0xff, ...new Array(30).fill(1))); checkFile('image/jpeg', data)
    const a = (await send({ action: 'upload', mime: 'image/jpeg', data })).id!, lost = (await send({ action: 'upload', mime: 'image/jpeg', data })).id!
    const s0 = await load(), id = s0.taskPlans[0]!.id
    expect((await send({ action: 'run', version: -1, ...cmd.saveTask(id, inputOf(s0, id, { photoIds: [a] })).call })).error).toBeUndefined()
    const s = await load()
    expect(seesFile(redactState(s, redactor(s, 'хэн ч биш')), a)).toBe(true)
    expect(seesFile(s, lost)).toBe(false)
    await srv.pg.exec(`alter table food_production.files disable trigger all; update food_production.files set at = now() - interval '3 days'; alter table food_production.files enable trigger all`)
    await send({ action: 'upload', mime: 'image/jpeg', data })
    const left = (await srv.pg.query<{ id: string }>('select id from food_production.files')).rows.map((x) => x.id)
    expect(left).toContain(a); expect(left).not.toContain(lost)
  })
  it('хөтчийн эрхээр шинэ хүснэгт нээлтгүй; байгаа эрхэд шинэ багана нэмэгдсэн', async () => {
    for (const role of ['anon', 'authenticated']) for (const t of ['task_plans', 'task_logs', 'recipe_guides']) {
      await srv.pg.exec(`set role ${role}`)
      await expect(srv.pg.query(`select * from food_production.${t}`)).rejects.toThrow('permission denied')
      await srv.pg.exec('reset role')
    }
    const old = await testServer(...sql.slice(0, -1))
    await old.pg.query(`insert into food_production.positions (site_id, id, name, is_active) values ($1, 'cook', 'Тогооч', true), ($1, 'director', 'Захирал', true)`, [old.site])
    await old.pg.query(`insert into food_production.position_access (site_id, position_id, levels) values ($1, 'cook', $2), ($1, 'director', $2)`, [old.site, Array(10).fill('view')])
    await old.pg.exec(sql.at(-1)!)
    expect((await old.pg.query<{ position_id: string; l: string; n: number }>('select position_id, levels[11] l, cardinality(levels) n from food_production.position_access order by 1')).rows).toEqual([{ position_id: 'cook', l: 'none', n: 11 }, { position_id: 'director', l: 'approve', n: 11 }])
  })
})
