// Серверийн цорын ганц хаалга: хэн болохыг шалгаж, эрх, дүрмийг дахин ажиллуулж, нэг дор хадгална.
import { startState } from '../../../src/data/base'
import { can, log } from '../../../src/domain/access'
import { todayUb } from '../../../src/domain/dates'
import { RuleError } from '../../../src/domain/errors'
import { fullName } from '../../../src/domain/names'
import type { AppState, Ctx } from '../../../src/domain/types'
import { parseCall } from '../../../src/commands'
import { diff, redactChanges, redactor, redactState, tables, type Changes, type Row } from '../../../src/sync'

export interface Login { userId: string; siteId: string; employeeId: string; username: string; mustChange: boolean }
export interface Deps {
  /** Токеныг шалгаж хэрэглэгчийн ID буцаана */
  verify: (token: string) => Promise<string | null>
  login: (userId: string) => Promise<(Login & { slug: string }) | null>
  logins: (siteId: string) => Promise<Login[]>
  load: (siteId: string) => Promise<{ version: number; settings: AppState['settings'] | null; tables: Record<string, Row[]> }>
  save: (siteId: string, version: number, settings: AppState['settings'] | null, changes: Changes['tables']) => Promise<number | null>
  createUser: (email: string, password: string) => Promise<string>
  deleteUser: (userId: string) => Promise<void>
  setPassword: (userId: string, password: string) => Promise<void>
  addLogin: (l: Login) => Promise<void>
  passwordChanged: (userId: string) => Promise<void>
}
class Refuse extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message) } }

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())
const rename = (r: Row, f: (k: string) => string): Row => Object.fromEntries(Object.entries(r).map(([k, v]) => [f(k), v]))
const fromDb = (r: Row): Row => { const x = rename(r, camel); if (typeof x.at === 'string') x.at = new Date(x.at).toISOString(); return x }
const toDb = (c: Changes['tables']): Changes['tables'] => Object.fromEntries(Object.entries(c).map(([t, x]) =>
  [t, { ...(x.put && { put: x.put.map((r) => rename(r, snake)) }), ...(x.remove && { remove: x.remove.map((r) => rename(r, snake)) }) }]))

/** Уншихад андуурахгүй тэмдэгтүүд */
function newPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789'
  const out: string[] = []
  while (out.length < 12) for (const b of crypto.getRandomValues(new Uint8Array(24))) if (b < letters.length * 8 && out.length < 12) out.push(letters[b % letters.length]!)
  return out.join('')
}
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
  const userId = token && (await d.verify(token))
  if (!userId) throw new Refuse(401, 'signed_out', 'Дахин нэвтэрнэ үү')
  const login = await d.login(userId)
  if (!login) throw new Refuse(403, 'no_login', 'Энэ хэрэглэгч ажилтантай холбогдоогүй байна')
  const body = (await req.json().catch(() => null)) as Row | null
  if (!body || typeof body !== 'object') throw new Refuse(400, 'bad_request', 'Хүсэлт буруу байна')

  let { version, state } = await read(d, login)
  if (!state.employees.some((e) => e.id === login.employeeId && e.status === 'ACTIVE')) throw new Refuse(403, 'inactive', 'Таны бүртгэл идэвхгүй байна')

  if (body.action === 'set_password') {
    if (typeof body.password !== 'string' || body.password.length < 10 || body.password.length > 72) throw new RuleError('Нууц үг 10–72 тэмдэгт байна')
    await d.setPassword(userId, body.password)
    await d.passwordChanged(userId)
    return { ok: true }
  }
  // Менежерийн мэддэг түр нууц үгээр ажил хийлгэхгүй: хэн юу хийснийг баталж чадахгүй болно
  if (login.mustChange) throw new Refuse(403, 'must_change', 'Эхлээд нууц үгээ солино уу')

  if (body.action === 'load') {
    if (body.version === version) return { version }
    const logins = can(state, login.employeeId, 'staff', 'view') ? (await d.logins(login.siteId)).map(({ employeeId, username }) => ({ employeeId, username })) : []
    return { version, employeeId: login.employeeId, state: redactState(state, redactor(state, login.employeeId)), logins }
  }

  const now = new Date()
  const ctx: Ctx = { userId: login.employeeId, now: now.toISOString(), today: todayUb(now), id: () => crypto.randomUUID() }

  if (body.action === 'create_login') return createLogin(d, login, ctx, state, version, body.employeeId)

  if (body.action === 'run') {
    const command = parseCall(body.name, body.args)
    // Өөр хүн түрүүлж хадгалсан бол шинэ төлөв дээр дүрмийг дахин шалгана
    for (let attempt = 0; attempt < 10; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, Math.random() * 40 * attempt))
      if (attempt) ({ version, state } = await read(d, login))
      const next = command(state, ctx)
      const changes = diff(state, next)
      const saved = await d.save(login.siteId, version, changes.settings ?? null, toDb(changes.tables))
      if (saved === null) continue
      // Хэрэглэгчийн төлөв яг өмнөх хувилбар, эрх өөрчлөгдөөгүй бол л зөрүү хангалттай
      const enough = body.version === version && !changes.tables.position_access && !changes.tables.employees
      return { version: saved, changes: enough ? redactChanges(changes, redactor(next, login.employeeId)) : null }
    }
    throw new Refuse(409, 'busy', 'Олон хүн зэрэг хадгалж байна. Дахин оролдоно уу')
  }
  throw new Refuse(400, 'bad_request', 'Хүсэлт буруу байна')
}

async function read(d: Deps, login: Login): Promise<{ version: number; state: AppState }> {
  const site = await d.load(login.siteId)
  const start = startState(login.employeeId)
  if (!site.settings) {
    // Шинэ байршлын анхны нэвтрэлт: лавлах өгөгдлийг нэг удаа үүсгэнэ
    const empty = Object.values(tables).reduce((s, t) => t.set(s, []), start)
    const version = await d.save(login.siteId, site.version, start.settings, toDb(diff(empty, start).tables))
    return version === null ? read(d, login) : { version, state: start }
  }
  const state = Object.entries(tables).reduce((s, [name, t]) => t.set(s, (site.tables[name] ?? []).map(fromDb)), { ...start, settings: site.settings })
  return { version: site.version, state }
}

async function createLogin(d: Deps, me: Login & { slug: string }, ctx: Ctx, state: AppState, version: number, target: unknown) {
  if (!can(state, me.employeeId, 'staff', 'edit')) throw new RuleError('Нэвтрэх эрх олгох эрх алга')
  const e = state.employees.find((x) => x.id === target && x.status === 'ACTIVE')
  if (!e) throw new RuleError('Идэвхтэй ажилтан олдсонгүй')
  if (e.id === me.employeeId) throw new RuleError('Өөрийн нууц үгийг «Тохиргоо» хэсгээс солино')
  const username = e.employeeCode.toLowerCase()
  if (!/^[a-z0-9-]{2,50}$/.test(username)) throw new RuleError('Код зөвхөн латин үсэг, тоо байх ёстой. Эхлээд кодыг нь засна уу')
  const old = await d.logins(me.siteId)
  const holder = old.find((l) => l.username === username && l.employeeId !== e.id)
  if (holder && state.employees.some((x) => x.id === holder.employeeId && x.status !== 'TERMINATED')) throw new RuleError('Энэ нэвтрэх нэрийг өөр ажилтан ашиглаж байна')
  // Эхлээд түүхэнд бичнэ. Бичиж чадаагүй бол нууц үг солигдохгүй.
  const next = log(state, ctx, `Нэвтрэх эрх: ${fullName(e)} (${username})`)
  if ((await d.save(me.siteId, version, null, toDb(diff(state, next).tables))) === null) throw new Refuse(409, 'busy', 'Дахин оролдоно уу')
  // Хуучин хэрэглэгчийг устгаснаар түүний нээлттэй холболтууд бас хүчингүй болно
  for (const l of old) if (l.employeeId === e.id || l === holder) await d.deleteUser(l.userId)
  const password = newPassword()
  const userId = await d.createUser(`${username}@${me.slug}.food-production.invalid`, password)
  await d.addLogin({ userId, siteId: me.siteId, employeeId: e.id, username, mustChange: true })
  return { username, password }
}
