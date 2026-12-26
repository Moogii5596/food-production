// Утасны мэдэгдлийн түлхүүр нэг удаа үүсгэнэ: node scripts/push-keys.mjs
// Гарсан утгыг Supabase → Edge Functions → Secrets-д хадгална. Repo, чатад бичихгүй. Сольвол хүн бүр мэдэгдлээ дахин асаана.
import { randomBytes } from 'node:crypto'
const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
console.log(`FOOD_PRODUCTION_VAPID_PUBLIC_KEY=${Buffer.from(await crypto.subtle.exportKey('raw', k.publicKey)).toString('base64url')}
FOOD_PRODUCTION_VAPID_PRIVATE_KEY=${(await crypto.subtle.exportKey('jwk', k.privateKey)).d}
FOOD_PRODUCTION_VAPID_SUBJECT=https://<аппын хаяг>
FOOD_PRODUCTION_CRON_KEY=${randomBytes(32).toString('base64url')}`)
