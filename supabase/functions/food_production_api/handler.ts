// Серверийн цорын ганц хаалга: хэн болохыг шалгаж, эрх, дүрмийг дахин ажиллуулж, нэг дор хадгална.
import { startState } from '../../../src/data/base'
import { timeUb, todayUb } from '../../../src/domain/dates'
import { canUpload, checkFile, seesFile, type StoredFile } from '../../../src/domain/files'
import { RuleError } from '../../../src/domain/errors'
import { dueCut, openingOf } from '../../../src/domain/history'
import type { AppState, Ctx } from '../../../src/domain/types'
import { offlineCommands, parseCall } from '../../../src/commands'
import { diff, redactChanges, redactor, redactState, tables, type Changes, type Row } from '../../../src/sync'
import { notify, type NotifyDeps } from './notify'
import { validDevice } from './push'

export interface Person { siteId: string; employeeId: string }
type Rows = Record<string, Row[]>
export interface Deps extends NotifyDeps {
  /** Токеныг шалгаж, Google-ийн баталгаажуулсан имэйлийг буцаана */
  verify: (token: string) => Promise<{ email: string | null } | null>
  /** Энэ имэйлтэй идэвхтэй ажилтнууд */
  find: (email: string) => Promise<Person[]>
  version: (siteId: string) => Promise<number>
  /** `all`: хуучин түүхтэй нь. Үгүй бол `since`-ээс хойш, өмнөх үлдэгдэлтэй */
  load: (siteId: string, all: boolean) => Promise<{ version: number; settings: AppState['settings'] | null; tables: Rows; since: string | null }>
  saveOpening: (siteId: string, day: string, rows: Rows) => Promise<unknown>
  addDevice: (siteId: string, employeeId: string, endpoint: string, p256dh: string, auth: string) => Promise<unknown>
  pushSites: () => Promise<string[]>
  /** Мэдэгдлийн нээлттэй түлхүүр. Тохируулаагүй бол null */
  pushKey: string | null
  /** Цагийн хуваариар дууддаг түлхүүр. Тохируулаагүй бол null */
  cronKey: string | null
  /** Хариу илгээсний дараа үргэлжлүүлэх ажил */
  later: (job: Promise<unknown>) => void
  save: (siteId: string, version: number, settings: AppState['settings'] | null, changes: Changes['tables']) => Promise<number | null>
  saveFile: (siteId: string, id: string, by: string, f: StoredFile) => Promise<unknown>
  readFile: (siteId: string, id: string) => Promise<StoredFile | null>
}
class Refuse extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message) } }

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const rename = (r: Row, f: (k: string) => string): Row => Object.fromEntries(Object.entries(r).map(([k, v]) => [f(k), v]))
// timestamptz баганууд. `approvedAt`, `terminatedAt` нь зөвхөн өдөр.
const times = ['at', 'receivedAt', 'acceptedAt', 'openedAt', 'closedAt']
const fromDb = (r: Row): Row => { const x = rename(r, camel); for (const k of times) if (typeof x[k] === 'string') x[k] = new Date(x[k]).toISOString(); return x }
const toDb = (c: Changes['tables']): Changes['tables'] => Object.fromEntries(Object.entries(c).map(([t, x]) =>
  [t, { ...(x.put && { put: x.put.map((r) => rename(r, snake)) }), ...(x.remove && { remove: x.remove.map((r) => rename(r, snake)) }) }]))

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST' }
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    return reply(200, await answer(req, d))
  } catch (e) {
    if (e instanceof RuleError) return reply(422, { error: e.message, code: 'rule' })
    if (e instanceof Refuse) return reply(e.status, { error: e.message, code: e.code })
    console.error(e)
    return reply(500, { error: 'Сервер дээр алдаа гарлаа. Өөрчлөлт хадгалагдаагүй.', code: 'server' })
  }
}

const same = (a: string, b: string) => { let x = a.length ^ b.length; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return x === 0 }
/** Хугацаа өнгөрснөөс болж гарсан анхааруулга: хэн ч юу ч дараагүй үед */
async function tick(d: Deps): Promise<object> {
  const sites = await d.pushSites()
  for (const siteId of sites) await notify(d, siteId, (await read(d, { siteId, employeeId: '' }, '', false)).state, todayUb(), null, timeUb(new Date().toISOString()).slice(11, 16)).catch((e) => console.error(e))
  return { sites: sites.length }
}

async function answer(req: Request, d: Deps): Promise<object> {
  const cron = req.headers.get('x-cron-key')
  if (cron !== null) {
    if (!d.cronKey || !same(cron, d.cronKey)) throw new Refuse(401, 'signed_out', 'Түлхүүр буруу байна')
    return tick(d)
  }
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
  const user = token && (await d.verify(token))
  if (!user) throw new Refuse(401, 'signed_out', 'Дахин нэвтэрнэ үү')
  if (!user.email) throw new Refuse(403, 'no_login', 'Google хаягаараа нэвтэрнэ үү')
  const email = user.email
  const found = await d.find(user.email)
  if (found.length > 1) throw new Refuse(403, 'no_login', `${user.email} хоёр байршилд бүртгэлтэй байна. Нэгийг нь идэвхгүй болгуулна уу`)
  const me = found[0]
  if (!me) throw new Refuse(403, 'no_login', `${user.email} бүртгэлгүй байна. Менежертээ яг энэ хаягийг өгч, ажилтны бүртгэлдээ бичүүлнэ үү`)
  const body = (await req.json().catch(() => null)) as Row | null
  if (!body || typeof body !== 'object') throw new Refuse(400, 'bad_request', 'Хүсэлт буруу байна')

  // Өөрчлөлт ороогүй бол төлвийг огт уншихгүй: хөтөч 20 секунд тутам асуудаг
  if (body.action === 'load' && typeof body.version === 'number' && body.version === Number(await d.version(me.siteId))) return { version: body.version }
  if (body.action === 'pushKey') return { key: d.pushKey }
  if (body.action === 'subscribe') {
    if (!validDevice(body)) throw new Refuse(400, 'bad_request', 'Энэ хөтчийн мэдэгдлийг дэмжихгүй')
    await d.addDevice(me.siteId, me.employeeId, body.endpoint, body.p256dh, body.auth)
    return {}
  }
  if (body.action === 'unsubscribe') { if (typeof body.endpoint === 'string') await d.removeDevice(body.endpoint); return {} }

  let { version, state } = await read(d, me, email, body.all === true)
  if (body.action === 'load') {
    d.later(archive(d, me, email, state))
    return { version, employeeId: me.employeeId, state: redactState(state, redactor(state, me.employeeId)) }
  }

  if (body.action === 'upload') {
    if (!canUpload(state, me.employeeId)) throw new Refuse(403, 'forbidden', 'Файл оруулах эрх алга')
    const id = crypto.randomUUID()
    await d.saveFile(me.siteId, id, me.employeeId, checkFile(body.mime, body.data))
    return { id }
  }
  if (body.action === 'file') {
    const id = String(body.id), seen = seesFile(redactState(state, redactor(state, me.employeeId)), id)
    const file = seen && (await d.readFile(me.siteId, id))
    if (!file) throw new Refuse(404, 'not_found', 'Файл олдсонгүй')
    return file
  }

  if (body.action === 'run') {
    const command = parseCall(body.name, body.args)
    // Утсанд түр хадгалсан бүртгэл: хийсэн цаг, давхардуулахгүй түлхүүртэйгээ ирнэ
    const kept = (offlineCommands as readonly unknown[]).includes(body.name) && typeof body.key === 'string' && /^[0-9a-f-]{36}$/.test(body.key) ? body.key : null
    const sent = new Date(), now = kept && body.at !== undefined ? recordedAt(body.at, sent) : sent
    // Өөр хүн түрүүлж хадгалсан бол шинэ төлөв дээр дүрмийг дахин шалгана
    for (let attempt = 0; attempt < 10; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, Math.random() * 40 * attempt))
      if (attempt) ({ version, state } = await read(d, me, email, body.all === true))
      if (kept && [...state.tempLogs, ...state.samples, ...state.dutyLogs, ...state.taskLogs].some((x) => x.id.startsWith(kept))) return { version, changes: null }
      let n = 0
      const ctx: Ctx = { userId: me.employeeId, now: now.toISOString(), today: todayUb(now), id: () => (kept ? `${kept}-${n++}` : crypto.randomUUID()) }
      let next = command(state, ctx)
      if (now !== sent) next = { ...next, audit: next.audit.map((a, i) => (i < state.audit.length ? a : { ...a, text: `${a.text} (сүлжээгүй үед бичсэн, ${timeUb(sent.toISOString())}-д ирсэн)` })) }
      const changes = diff(state, next)
      const saved = await d.save(me.siteId, version, changes.settings ?? null, toDb(changes.tables))
      if (saved === null) continue
      d.later(notify(d, me.siteId, next, todayUb(sent), me.employeeId, timeUb(sent.toISOString()).slice(11, 16)))
      // Хэрэглэгчийн төлөв яг өмнөх хувилбар, эрх өөрчлөгдөөгүй бол л зөрүү хангалттай
      const enough = body.version === version && !changes.tables.position_access && !changes.tables.employees
      return { version: saved, changes: enough ? redactChanges(changes, redactor(next, me.employeeId)) : null }
    }
    throw new Refuse(409, 'busy', 'Олон хүн зэрэг хадгалж байна. Дахин оролдоно уу')
  }
  throw new Refuse(400, 'bad_request', 'Хүсэлт буруу байна')
}

/** Утасны цагт сохроор итгэхгүй: ирээдүйн, хэт хуучин бүртгэлийг авахгүй */
export const maxOfflineHours = 48
function recordedAt(at: unknown, sent: Date): Date {
  const x = new Date(typeof at === 'string' ? at : NaN), age = sent.getTime() - x.getTime()
  if (Number.isNaN(age) || age < -120000) throw new RuleError('Утасны цаг буруу байна. Цагаа тааруулаад дахин бичнэ үү')
  if (age > maxOfflineHours * 3600000) throw new RuleError(`${maxOfflineHours} цагаас өмнө бичсэн бүртгэлийг хүлээж авахгүй`)
  return age < 0 ? sent : x
}

/** Түүх уртассан бол өмнөх үлдэгдлийг шинэчилнэ. Бүтэлгүйтсэн ч ажилд нөлөөлөхгүй: бүтэн түүхээр ачаална. */
async function archive(d: Deps, me: Person, email: string, state: AppState) {
  try {
    const cut = dueCut(state, todayUb())
    if (!cut) return
    const opening = openingOf(state.since ? (await read(d, me, email, true)).state : state, cut)
    if (!opening) return console.error('Өмнөх үлдэгдэл таарсангүй, түүхийг таслаагүй')
    const rows = (list: readonly object[]) => list.map((r) => rename(r as Row, snake))
    await d.saveOpening(me.siteId, cut, { stock_moves: rows(opening.moves), kitchen_moves: rows(opening.kitchenMoves), supply_moves: rows(opening.supplyMoves) })
  } catch (e) { console.error(e) }
}

async function read(d: Deps, me: Person, email: string, all: boolean): Promise<{ version: number; state: AppState }> {
  const site = await d.load(me.siteId, all)
  const start = startState(me.employeeId, email)
  if (!site.settings) {
    // Шинэ байршлын анхны нэвтрэлт: лавлах өгөгдлийг нэг удаа үүсгэнэ
    const empty = Object.values(tables).reduce((s, t) => t.set(s, []), start)
    const version = await d.save(me.siteId, site.version, start.settings, toDb(diff(empty, start).tables))
    return version === null ? read(d, me, email, all) : { version, state: start }
  }
  const state = Object.entries(tables).reduce((s, [name, t]) => t.set(s, (site.tables[name] ?? []).map(fromDb)), { ...start, settings: site.settings, since: site.since })
  return { version: site.version, state }
}
