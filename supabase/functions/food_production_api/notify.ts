// Яаралтай зүйлийг хариуцсан хүнд нь: тухайн хэсэгт «засна» эрхтэй, мэдэгдэл асаасан хүн бүрийн өөрт нь харагдах төлвөөс бодно.
import { can } from '../../../src/domain/access'
import { addDays, type Day } from '../../../src/domain/dates'
import { alerts } from '../../../src/domain/reports'
import { inShift, isLate, jobsOf, minutesOf, teamLate } from '../../../src/domain/tasks'
import type { AppState } from '../../../src/domain/types'
import { redactor, redactState } from '../../../src/sync'
import type { Device } from './push'

export interface NotifyDeps {
  devices: (siteId: string) => Promise<Device[]>
  /** Энэ хүнд урьд нь мэдэгдээгүй анхааруулгуудыг буцааж, мэдэгдсэн гэж тэмдэглэнэ */
  claim: (siteId: string, employeeId: string, keys: string[]) => Promise<string[]>
  push: (d: Device, message: string) => Promise<'ok' | 'gone' | 'failed'>
  removeDevice: (endpoint: string) => Promise<unknown>
}
/** Тоо, огноо өөрчлөгдөхөд нэг анхааруулгыг дахин илгээхгүй */
const keyOf = (a: { href: string; text: string }) => `${a.href}|${a.text.replace(/\d+/g, '#')}`.slice(0, 300)
export function urgentFor(s: AppState, today: Day, employeeId: string, time?: string): { href: string; text: string }[] {
  const mine = redactState(s, redactor(s, employeeId)), list = alerts(mine, today).filter((a) => a.level === 'high' && can(s, employeeId, a.module, 'edit'))
  if (!time) return list
  const now = { today, time }
  return [
    ...list,
    ...(working(s, employeeId, today, time) ? jobsOf(mine, employeeId, now).filter((j) => isLate(j, now)).map((j) => ({ href: '#home', text: `Хоцорсон: ${j.name}, ${j.time}` })) : []),
    ...(can(s, employeeId, 'tasks', 'edit') ? teamLate(mine, now).map((j) => ({ href: '#tasks', text: `Хийгдээгүй: ${j.name}, ${j.time}${j.state === 'skipped' ? `. ${j.note}` : ''}` })) : []),
  ]
}
/** Амарч байгаа хүнийг сэрээхгүй: ээлжийн хуваарьтай бол зөвхөн ээлжинд нь, үгүй бол өдрийн цагаар */
function working(s: AppState, employeeId: string, today: Day, time: string) {
  const near = s.shifts.filter((x) => x.employeeId === employeeId && x.day >= addDays(today, -7) && x.day <= addDays(today, 7))
  return near.length ? near.some((x) => x.day === today) && inShift(s, employeeId, today, time) : minutesOf(time) >= 420 && minutesOf(time) <= 1260
}

/** `actor`: өөрийнх нь үйлдлээс гарсныг өөрт нь илгээхгүй */
export async function notify(d: NotifyDeps, siteId: string, s: AppState, today: Day, actor: string | null, time?: string) {
  const mine = new Map<string, Device[]>()
  for (const x of await d.devices(siteId)) mine.set(x.employeeId, [...(mine.get(x.employeeId) ?? []), x])
  for (const [employeeId, devices] of mine) {
    const list = urgentFor(s, today, employeeId, time)
    const fresh = new Set(await d.claim(siteId, employeeId, [...new Set(list.map(keyOf))]))
    const news = list.filter((a) => fresh.has(keyOf(a)))
    if (!news.length || employeeId === actor) continue
    const message = JSON.stringify({
      title: news.length === 1 ? 'Яаралтай' : `${news.length} яаралтай зүйл`, body: news.slice(0, 3).map((a) => a.text.slice(0, 160)).join('\n'), href: news.length === 1 ? news[0]!.href : '#home',
    })
    await Promise.all(devices.map(async (x) => {
      const r = await d.push(x, message).catch((e) => { console.error(e); return 'failed' as const })
      if (r === 'gone') await d.removeDevice(x.endpoint)
    }))
  }
}
