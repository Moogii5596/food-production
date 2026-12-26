// Web Push: RFC 8291 (агуулгыг шифрлэх), RFC 8292 (VAPID гарын үсэг). Дамжуулагч (Google, Apple) агуулгыг уншихгүй.
export interface Device { employeeId: string; endpoint: string; p256dh: string; auth: string }
export interface Vapid { publicKey: string; privateKey: string; /** mailto: эсвэл https: */ subject: string }

type Bytes = Uint8Array<ArrayBuffer>
const text = (s: string): Bytes => new TextEncoder().encode(s) as Bytes
export const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
export const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const join = (...parts: Uint8Array[]): Bytes => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out }
const curve = { name: 'ECDH', namedCurve: 'P-256' }

/** Зөвхөн хөтчүүдийн албан ёсны дамжуулагч руу: сервер дурын хаяг руу хүсэлт илгээхгүй */
const hosts = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^.+\.notify\.windows\.com$/]
export function validDevice(x: { endpoint?: unknown; p256dh?: unknown; auth?: unknown }): x is Omit<Device, 'employeeId'> {
  try {
    if (typeof x.endpoint !== 'string' || typeof x.p256dh !== 'string' || typeof x.auth !== 'string' || x.endpoint.length > 1000) return false
    const u = new URL(x.endpoint)
    return u.protocol === 'https:' && !u.port && !u.username && hosts.some((h) => h.test(u.hostname)) && fromB64(x.p256dh).length === 65 && fromB64(x.auth).length === 16
  } catch { return false }
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, size: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, size * 8))
}
export async function encrypt(d: Pick<Device, 'p256dh' | 'auth'>, message: string): Promise<Bytes> {
  const theirs = fromB64(d.p256dh), pair = await crypto.subtle.generateKey(curve, true, ['deriveBits']) as CryptoKeyPair
  const mine: Bytes = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const shared: Bytes = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, curve, false, []) }, pair.privateKey, 256))
  const secret = await hkdf(fromB64(d.auth), shared, join(text('WebPush: info\0'), theirs, mine), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt'])
  const iv = await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12)
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text(message), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, body)
}
export async function authorization(v: Vapid, endpoint: string, now = Date.now()): Promise<string> {
  const pub = fromB64(v.publicKey)
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: v.privateKey, x: toB64(pub.slice(1, 33)), y: toB64(pub.slice(33)) }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const part = (o: object) => toB64(text(JSON.stringify(o)))
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject })}`
  return `vapid t=${head}.${toB64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(head))))}, k=${v.publicKey}`
}
/** `gone`: хэрэглэгч мэдэгдлээ унтраасан, төхөөрөмжийг мартана */
export async function sendPush(v: Vapid, d: Device, message: string): Promise<'ok' | 'gone' | 'failed'> {
  const r = await fetch(d.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), body: await encrypt(d, message),
    headers: { authorization: await authorization(v, d.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '14400', urgency: 'high' },
  })
  await r.body?.cancel()
  return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'gone' : 'failed'
}
