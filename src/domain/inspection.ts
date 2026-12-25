// Дотоод хяналт: зөрчил илрүүлэх → засах → өөр хүн шалгаж хаах; ажилчдын өдрийн үзлэг.
import { can, log, require } from './access'
import { addDays, isDay, type Day } from './dates'
import { fail, need } from './errors'
import { checkText } from './kitchenDay'
import { checkQuestions } from './selfcheck'
import type { Employee } from './staff'
import type { AppState, CheckAnswer, Command, HealthCheck, Violation } from './types'

export type ViolationState = 'open' | 'fixed' | 'closed'
export const violationState = (x: Violation): ViolationState => (x.verifiedBy ? 'closed' : x.fixedBy ? 'fixed' : 'open')

export interface ViolationInput { text: string; ownerId: string | null; dueDay: Day; sourceId: string | null }
export const reportViolation = (f: ViolationInput): Command => (s, c) => {
  require(s, c, 'hygiene', 'edit')
  const text = f.text.trim() || fail('Юу зөрчигдсөнийг бичнэ үү')
  if (!isDay(f.dueDay) || f.dueDay < c.today) fail('Засах хугацаа өнөөдрөөс хойш байна')
  if (f.ownerId && !s.employees.some((e) => e.id === f.ownerId && e.status === 'ACTIVE')) fail('Хариуцагч олдсонгүй')
  if (f.sourceId && s.violations.some((x) => x.sourceId === f.sourceId && !x.verifiedBy)) fail('Энэ зөрчлийг аль хэдийн бүртгэсэн')
  const x: Violation = { id: c.id(), at: c.now, day: c.today, text, sourceId: f.sourceId, ownerId: f.ownerId, dueDay: f.dueDay, by: c.userId, fix: null, fixedBy: null, fixedDay: null, returned: null, verifiedBy: null, verifiedDay: null }
  return log({ ...s, violations: [...s.violations, x] }, c, `Зөрчил бүртгэв: ${text}`)
}
const find = (s: AppState, id: string) => need(s.violations.find((x) => x.id === id), 'Зөрчил олдсонгүй')
const put = (s: AppState, x: Violation): AppState => ({ ...s, violations: s.violations.map((y) => (y.id === x.id ? x : y)) })

export const fixViolation = (id: string, fix: string): Command => (s, c) => {
  require(s, c, 'hygiene', 'edit')
  const x = find(s, id)
  if (violationState(x) !== 'open') fail('Энэ зөрчлийг зассан гэж бүртгэсэн байна')
  if (!fix.trim()) fail('Яаж зассанаа бичнэ үү')
  return log(put(s, { ...x, fix: fix.trim(), fixedBy: c.userId, fixedDay: c.today }), c, `Зөрчил зассан: ${x.text}. ${fix.trim()}`)
}
/** Эрүүл ахуйч эсвэл менежер. Ганц эрүүл ахуйчтай газар өөрийнхөө зассаныг менежерээр шалгуулна. */
export const canVerify = (s: AppState, userId: string) => can(s, userId, 'hygiene', 'approve') || can(s, userId, 'staff', 'approve')
export const verifyViolation = (id: string, ok: boolean, note: string): Command => (s, c) => {
  if (!canVerify(s, c.userId)) fail('Зөрчлийг эрүүл ахуйч эсвэл менежер шалгаж хаана')
  const x = find(s, id)
  if (violationState(x) !== 'fixed') fail('Засаагүй эсвэл хаагдсан зөрчил байна')
  if (x.fixedBy === c.userId) fail('Зассан хүн өөрөө шалгаж хаахгүй')
  if (ok) return log(put(s, { ...x, verifiedBy: c.userId, verifiedDay: c.today }), c, `Зөрчил хаав: ${x.text}`)
  if (!note.trim()) fail('Юу дутууг бичнэ үү')
  return log(put(s, { ...x, fix: null, fixedBy: null, fixedDay: null, returned: note.trim() }), c, `Зөрчил буцаав: ${x.text}. ${note.trim()}`)
}

/** Чеклист, 50 асуултын «Үгүй» хариу: нэг товшилтоор зөрчил болгоно */
export function foundProblems(s: AppState, today: Day): { sourceId: string; text: string; day: Day }[] {
  const from = addDays(today, -7)
  const last = s.selfChecks.at(-1)
  const bad = (id: string, day: Day, checks: readonly CheckAnswer[], note: string | null) => checks.filter((x) => !x.ok).map((x) => ({ sourceId: `${id}:${x.id}`, day, text: `«${checkText(x.id)}» биелээгүй${note ? `. ${note}` : ''}` }))
  const all = [
    ...(last ? checkQuestions.filter((q) => last.answers[q.no] === 'no').sort((a, b) => b.points - a.points).map((q) => ({ sourceId: `${last.id}:${q.no}`, day: last.day, text: `Хангаагүй: ${q.text}` })) : []),
    ...s.kitchenDays.filter((x) => x.day >= from).flatMap((x) => [...bad(x.id, x.day, x.openChecks, x.openNote), ...bad(x.id, x.day, x.closeChecks, x.closeNote)]),
    ...s.kitchenCounts.filter((x) => x.day >= from).flatMap((x) => bad(x.id, x.day, x.checks, x.note)),
  ]
  const known = new Set(s.violations.map((x) => x.sourceId))
  return all.filter((x) => !known.has(x.sourceId))
}

/** Хоол, хүнстэй харьцдаг хүмүүс */
export const foodHandlers = (s: AppState): Employee[] => s.employees.filter((e) => e.status === 'ACTIVE' && (can(s, e.id, 'production', 'edit') || can(s, e.id, 'stock', 'edit')))
export interface HealthInput { employeeId: string; ok: boolean }
/** Өвчний нэр, шинж тэмдэг бүртгэхгүй: ажиллах боломжтой эсэх л. Эх: А/406, 10.1, 11.1–11.5 */
export const checkHealth = (rows: readonly HealthInput[]): Command => (s, c) => {
  require(s, c, 'hygiene', 'edit')
  if (!rows.length) fail('Хэнийг ч тэмдэглээгүй байна')
  if (new Set(rows.map((r) => r.employeeId)).size !== rows.length) fail('Нэг хүн хоёр удаа орсон байна')
  const allowed = new Set(foodHandlers(s).map((e) => e.id))
  if (rows.some((r) => !allowed.has(r.employeeId))) fail('Ажилтан олдсонгүй')
  const next = rows.map((r): HealthCheck => ({ id: c.id(), at: c.now, day: c.today, employeeId: r.employeeId, ok: r.ok, by: c.userId }))
  const off = rows.filter((r) => !r.ok).length
  return log({ ...s, healthChecks: [...s.healthChecks, ...next] }, c, `Ажилчдын үзлэг: ${rows.length} хүн${off ? `, ${off} ажиллахгүй` : ''}`)
}
/** Тухайн өдрийн сүүлийн хариу */
export const healthOf = (s: AppState, day: Day) => new Map(s.healthChecks.filter((x) => x.day === day).map((x) => [x.employeeId, x]))
