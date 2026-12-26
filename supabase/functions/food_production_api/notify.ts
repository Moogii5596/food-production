// Яаралтай зүйлийг хариуцсан хүнд нь: тухайн хэсэгт «засна» эрхтэй, мэдэгдэл асаасан хүн бүрийн өөрт нь харагдах төлвөөс бодно.
import { can } from '../../../src/domain/access'
import type { Day } from '../../../src/domain/dates'
import { alerts } from '../../../src/domain/reports'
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
export const urgentFor = (s: AppState, today: Day, employeeId: string) =>
  alerts(redactState(s, redactor(s, employeeId)), today).filter((a) => a.level === 'high' && can(s, employeeId, a.module, 'edit'))

/** `actor`: өөрийнх нь үйлдлээс гарсныг өөрт нь илгээхгүй */
export async function notify(d: NotifyDeps, siteId: string, s: AppState, today: Day, actor: string | null) {
  const mine = new Map<string, Device[]>()
  for (const x of await d.devices(siteId)) mine.set(x.employeeId, [...(mine.get(x.employeeId) ?? []), x])
  for (const [employeeId, devices] of mine) {
    const list = urgentFor(s, today, employeeId)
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
