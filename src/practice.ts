// Дасгал: зохиомол өдөр дээр ажлаа турших. Юу ч хадгалагдахгүй, бодит бүртгэлд нөлөөлөхгүй.
import { demoState } from './data/demo'
import { can } from './domain/access'
import type { Day } from './domain/dates'
import { acceptSlip } from './domain/kitchen'
import { dayChecks, openDay } from './domain/kitchenDay'
import { canTaste, checkQuality, qualityOf } from './domain/production'
import type { AppState, Command } from './domain/types'

/** Дасгалд нэг хүн дангаараа: тогоочийн хоолыг ахлах нь шууд амсаж зөвшөөрнө */
export function helper(s: AppState, today: Day, userId: string): AppState {
  const lead = s.employees.find((e) => e.positionId === 'shift-lead' && e.id !== userId)?.id
  if (!lead || canTaste(s, userId)) return s
  let n = 0
  return s.orders.filter((o) => o.status === 'started' && !qualityOf(s, o.id)?.ok).reduce((x, o) => checkQuality(o.id, true, '')(x, { userId: lead, today, now: new Date().toISOString(), id: () => `h${o.id}-${++n}` }), s)
}

/** Хаягийн `?demo&practice=албан-тушаал` */
export const practicePosition = new URLSearchParams(globalThis.location?.search ?? '').get('practice')
export const practiceLink = (positionId: string) => `${location.pathname}?demo&practice=${encodeURIComponent(positionId)}`

export function practiceState(today: Day, positionId: string): { state: AppState; userId: string } {
  let s = demoState(today), n = 0
  const run = (userId: string, c: Command) => { s = c(s, { userId, today, now: new Date().toISOString(), id: () => `p${++n}` }) }
  const people = s.employees.filter((e) => e.positionId === positionId && e.status === 'ACTIVE')
  const busy = people.find((e) => s.orders.some((o) => o.day === today && o.assigneeId === e.id)) ?? people[0] ?? s.employees.find((e) => e.positionId === 'cook')!
  // Тогоочийн ажил эхлэхэд ахлах нь өдрөө нээчихсэн байна
  if (!can(s, busy.id, 'tasks', 'view') && can(s, busy.id, 'production', 'edit')) {
    const lead = s.employees.find((e) => e.positionId === 'shift-lead')!.id
    for (const x of s.kitchenSlips.filter((y) => y.status === 'sent')) run(lead, acceptSlip(x.id, null, ''))
    run(lead, openDay(dayChecks.open.map(({ id }) => ({ id, ok: true })), ''))
  }
  // Дасгалд ээлжийн цаг саад болохгүй
  return { state: { ...s, shifts: s.shifts.filter((x) => x.employeeId !== busy.id || x.day !== today) }, userId: busy.id }
}
