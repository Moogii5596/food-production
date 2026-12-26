// Утасны мэдэгдэл асаах, унтраах. Түлхүүрийг сервер өгнө.
import { api } from './online'

export type PushState = 'on' | 'off' | 'denied' | 'unsupported'
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const bytes = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null

export async function pushState(): Promise<PushState> {
  if (!supported() || !(await navigator.serviceWorker.getRegistration())) return 'unsupported'
  return Notification.permission === 'denied' ? 'denied' : (await current()) ? 'on' : 'off'
}
export async function turnOn(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState()
  const { key } = await api<{ key: string | null }>({ action: 'pushKey' })
  if (!key) throw new Error('Мэдэгдлийг сервер дээр хараахан тохируулаагүй байна')
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }))
  const { endpoint, keys } = sub.toJSON()
  try { await api({ action: 'subscribe', endpoint, p256dh: keys!.p256dh, auth: keys!.auth }) } catch (e) { await sub.unsubscribe(); throw e }
  return 'on'
}
/** Гарах үед ч дуудна: дундын утсанд өмнөх хүний мэдэгдэл ирэхгүй */
export async function turnOff(): Promise<PushState> {
  if (!supported()) return 'unsupported'
  const sub = await current()
  if (sub) { await api({ action: 'unsubscribe', endpoint: sub.endpoint }).catch(() => undefined); await sub.unsubscribe() }
  return 'off'
}
