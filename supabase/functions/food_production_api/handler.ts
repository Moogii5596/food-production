// Серверийн цорын ганц хаалга: хэн болохыг шалгаж, эрх, дүрмийг дахин ажиллуулж, нэг дор хадгална.
import { startState } from '../../../src/data/base'
import { todayUb } from '../../../src/domain/dates'
import { canUpload, checkFile, seesFile, type StoredFile } from '../../../src/domain/files'
import { RuleError } from '../../../src/domain/errors'
import type { AppState, Ctx } from '../../../src/domain/types'
import { parseCall } from '../../../src/commands'
import { diff, redactChanges, redactor, redactState, tables, type Changes, type Row } from '../../../src/sync'

export interface Person { siteId: string; employeeId: string }
export interface Deps {
  /** Токеныг шалгаж, Google-ийн баталгаажуулсан имэйлийг буцаана */
  verify: (token: string) => Promise<{ email: string | null } | null>
  /** Энэ имэйлтэй идэвхтэй ажилтнууд */
  find: (email: string) => Promise<Person[]>
  load: (siteId: string) => Promise<{ version: number; settings: AppState['settings'] | null; tables: Record<string, Row[]> }>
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

async function answer(req: Request, d: Deps): Promise<object> {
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

  let { version, state } = await read(d, me, email)
  if (body.action === 'load') {
    if (body.version === version) return { version }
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

  const now = new Date()
  const ctx: Ctx = { userId: me.employeeId, now: now.toISOString(), today: todayUb(now), id: () => crypto.randomUUID() }

  if (body.action === 'run') {
    const command = parseCall(body.name, body.args)
    // Өөр хүн түрүүлж хадгалсан бол шинэ төлөв дээр дүрмийг дахин шалгана
    for (let attempt = 0; attempt < 10; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, Math.random() * 40 * attempt))
      if (attempt) ({ version, state } = await read(d, me, email))
      const next = command(state, ctx)
      const changes = diff(state, next)
      const saved = await d.save(me.siteId, version, changes.settings ?? null, toDb(changes.tables))
      if (saved === null) continue
      // Хэрэглэгчийн төлөв яг өмнөх хувилбар, эрх өөрчлөгдөөгүй бол л зөрүү хангалттай
      const enough = body.version === version && !changes.tables.position_access && !changes.tables.employees
      return { version: saved, changes: enough ? redactChanges(changes, redactor(next, me.employeeId)) : null }
    }
    throw new Refuse(409, 'busy', 'Олон хүн зэрэг хадгалж байна. Дахин оролдоно уу')
  }
  throw new Refuse(400, 'bad_request', 'Хүсэлт буруу байна')
}

async function read(d: Deps, me: Person, email: string): Promise<{ version: number; state: AppState }> {
  const site = await d.load(me.siteId)
  const start = startState(me.employeeId, email)
  if (!site.settings) {
    // Шинэ байршлын анхны нэвтрэлт: лавлах өгөгдлийг нэг удаа үүсгэнэ
    const empty = Object.values(tables).reduce((s, t) => t.set(s, []), start)
    const version = await d.save(me.siteId, site.version, start.settings, toDb(diff(empty, start).tables))
    return version === null ? read(d, me, email) : { version, state: start }
  }
  const state = Object.entries(tables).reduce((s, [name, t]) => t.set(s, (site.tables[name] ?? []).map(fromDb)), { ...start, settings: site.settings })
  return { version: site.version, state }
}
