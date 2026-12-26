import { can, log, require } from './access'
import { addDays, daysBetween, isDay, weekStart, type Day } from './dates'
import { requireLoaded } from './history'
import { fail, need } from './errors'
import { fullName } from './names'
import * as staff from './staff'
import type { TerminationForm } from './termination'
import { shiftKinds, type AppState, type Certs, type Command, type Ctx, type ShiftKind } from './types'

/** Имэйл бол нэвтрэх эрх: хоёр хүн нэг хаягтай байхгүй */
const uniqueEmail = <T extends staff.StaffState>(s: T, id: string): T => {
  const e = s.employees.find((x) => x.id === id)
  const email = e?.email?.toLowerCase()
  if (email && s.employees.some((x) => x !== e && x.status !== 'TERMINATED' && x.email?.toLowerCase() === email)) fail('Энэ имэйл өөр ажилтанд бүртгэлтэй байна')
  return s
}

/**
 * Нэвтрэх эрх олгох нь «Ажилтан: батална». «Засна» эрхтэй хүн нэр, утас, ээлж бүртгэнэ, харин
 * Gmail, албан тушаалаар дамжуулж өөртөө эсвэл бусдад илүү эрх өгч чадахгүй.
 */
const admin = (s: AppState, c: Ctx) => can(s, c.userId, 'staff', 'approve')
const adminOnly = (s: AppState, c: Ctx, what: string) => { if (!admin(s, c)) fail(`${what} «Ажилтан: батална» эрхтэй хүн хийнэ`) }
/** Удирдлагын эрхтэй хүний бүртгэлийг доод эрхтэй хүн хөндөхгүй */
const guard = (s: AppState, c: Ctx, id: string) => { if (id !== c.userId && can(s, id, 'staff', 'approve')) adminOnly(s, c, 'Эрх олгодог хүний бүртгэлийг') }

export const addEmployee = (input: staff.EmployeeInput): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  if (input.email.trim()) adminOnly(s, c, 'Нэвтрэх Gmail бүртгэхийг')
  const id = c.id()
  return log(uniqueEmail(staff.createEmployee(s, id, input), id), c, `Ажилтан нэмэв: ${input.firstName.trim()}`)
}
export const editEmployee = (id: string, input: staff.EmployeeInput): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  if (id === c.userId && (input.status !== 'ACTIVE' || input.positionId !== s.employees.find((e) => e.id === id)?.positionId)) fail('Өөрийн албан тушаал, төлөвийг өөрчлөхгүй')
  guard(s, c, id)
  const old = s.employees.find((e) => e.id === id)
  const email = old?.email ?? ''
  const changed = input.email.trim() !== email
  if (changed) adminOnly(s, c, 'Нэвтрэх Gmail солихыг')
  if (email && old && (input.positionId !== old.positionId || input.status !== old.status)) adminOnly(s, c, 'Нэвтэрдэг хүний албан тушаал, төлөв солихыг')
  if (id === c.userId && changed && email) fail('Өөрийн имэйлийг өөрчлөхгүй: буруу бичвэл дахин нэвтэрч чадахгүй')
  const next = uniqueEmail(staff.updateEmployee(s, id, input), id)
  // Үйлдвэрлэлд ажиллахаа больсон бол эхлээгүй хоол нь хариуцагчгүй болж, анхааруулгад гарна
  const orders = can(next, id, 'production', 'edit') ? next.orders : next.orders.map((o) => (o.assigneeId === id && o.status === 'planned' ? { ...o, assigneeId: null } : o))
  return log({ ...next, orders }, c, `Ажилтан зассан: ${input.firstName.trim()}${changed ? `, нэвтрэх имэйл: ${input.email.trim() || 'хассан'}` : ''}`)
}
export const dismissEmployee = (id: string, form: TerminationForm): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  if (id === c.userId) fail('Өөрийгөө ажлаас гаргахгүй')
  guard(s, c, id)
  const next = staff.terminateEmployee(s, id, form, c.today)
  const orders = next.orders.map((o) => (o.assigneeId === id && o.status === 'planned' ? { ...o, assigneeId: null } : o))
  const shifts = next.shifts.filter((x) => !(x.employeeId === id && x.day > form.date && x.workedHours === null))
  return log({ ...next, orders, shifts }, c, `Ажлаас гаргав: ${fullName(s.employees.find((e) => e.id === id)!)}`)
}
export const rehire = (id: string, newId: string, code: string): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  if (s.employees.find((e) => e.id === id)?.email) adminOnly(s, c, 'Нэвтэрдэг байсан хүнийг дахин авахыг')
  return log(uniqueEmail(staff.rehireEmployee(s, id, newId, code), newId), c, `Дахин ажилд авав: ${fullName(need(s.employees.find((e) => e.id === id), 'Ажилтан олдсонгүй'))}`)
}
export const putPosition = (id: string | null, name: string, isActive: boolean): Command => (s, c) => {
  require(s, c, 'staff', 'approve')
  return log(staff.savePosition(s, { id: id ?? c.id(), name, isActive }), c, `Албан тушаал: ${name.trim()}${isActive ? '' : ' (идэвхгүй)'}`)
}

/** Зөвхөн дуусах огноо. Онош, хариу хадгалахгүй. */
export const noCerts: Certs = { medical: null, tb: null, training: null }
export const certNames: Record<keyof Certs, string> = { medical: 'Эрүүл мэндийн үзлэг', tb: 'Сүрьеэ, флюрографи', training: 'ХАБЭА сургалт' }
export const saveCerts = (employeeId: string, certs: Certs): Command => (s, c) => {
  if (!s.employees.some((e) => e.id === employeeId)) fail('Ажилтан олдсонгүй')
  require(s, c, 'staff', 'edit')
  for (const d of Object.values(certs)) if (d !== null && !isDay(d)) fail('Огноо буруу байна')
  return log({ ...s, certs: { ...s.certs, [employeeId]: certs } }, c, 'Үзлэг, сургалтын дуусах огноог шинэчлэв')
}

/** Хуулийн хязгаар (ХТХ): 7 хоногт 40 цаг ердийн, 56 дээд; ээлж хооронд 12 цаг амарна. */
export const weekHours = { normal: 40, max: 56 }
export const minRest = 12
export const setShift = (employeeId: string, day: Day, kind: ShiftKind | null): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  const e = need(s.employees.find((x) => x.id === employeeId), 'Ажилтан олдсонгүй')
  if (e.status !== 'ACTIVE') fail('Идэвхгүй ажилтанд ээлж оноохгүй')
  requireLoaded(s, day)
  const old = s.shifts.find((x) => x.employeeId === employeeId && x.day === day)
  if (old?.workedHours != null) fail('Ажилласан цаг бүртгэсэн ээлжийг өөрчлөхгүй')
  const rest = s.shifts.filter((x) => x !== old)
  if (kind) {
    const mine = rest.filter((x) => x.employeeId === employeeId)
    const total = mine.filter((x) => weekStart(x.day) === weekStart(day)).reduce<number>((n, x) => n + shiftKinds[x.kind].hours, shiftKinds[kind].hours)
    if (total > weekHours.max) fail(`7 хоногт ${total} цаг болж, дээд хязгаар ${weekHours.max}-аас хэтэрлээ`)
    // Ээлж дотор 1 цагийн завсарлагатай тул дуусах = эхлэх + цаг + 1
    const start = (d: Day, k: ShiftKind) => daysBetween(day, d) * 24 + shiftKinds[k].start
    const end = (d: Day, k: ShiftKind) => start(d, k) + shiftKinds[k].hours + 1
    for (const x of mine) {
      if (x.day === addDays(day, -1) && start(day, kind) - end(x.day, x.kind) < minRest) fail(`Өмнөх ээлжээс хойш ${minRest} цаг амрахгүй байна`)
      if (x.day === addDays(day, 1) && start(x.day, x.kind) - end(day, kind) < minRest) fail(`Дараагийн ээлж хүртэл ${minRest} цаг амрахгүй байна`)
    }
    rest.push({ id: old?.id ?? c.id(), employeeId, day, kind, workedHours: null })
  }
  return { ...s, shifts: rest }
}
export const recordHours = (shiftId: string, hours: number): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  const x = need(s.shifts.find((y) => y.id === shiftId), 'Ээлж олдсонгүй')
  if (x.day > c.today) fail('Ирээдүйн цагийг бүртгэхгүй')
  if (!Number.isFinite(hours) || hours < 0 || hours > 16) fail('Цаг 0–16 хооронд байна')
  return log({ ...s, shifts: s.shifts.map((y) => (y === x ? { ...x, workedHours: hours } : y)) }, c, `Цаг бүртгэв: ${x.day}, ${hours} цаг`)
}
