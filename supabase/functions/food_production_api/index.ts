import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { handle, type Deps } from './handler'
import { sendPush, type Vapid } from './push'

declare const EdgeRuntime: { waitUntil: (p: Promise<unknown>) => void } | undefined
declare const Deno: { env: { get: (k: string) => string | undefined }; serve: (f: (r: Request) => Promise<Response>) => void }

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
// Дундын төсөлд `public`, `food_production` схем API-д хаалттай тул бааз руу шууд холбогдоно.
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 3, idle_timeout: 20, connect_timeout: 10, prepare: false })
/** Query бүр postgres биш, service_role эрхээр ажиллана */
const one = <T,>(query: string, ...args: (string | number | null)[]): Promise<T> => sql.begin(async (tx) => {
  await tx.unsafe('set local role service_role')
  return (await tx.unsafe(`select ${query} as r`, args))[0]!.r as T
}) as Promise<T>
const json = (v: unknown) => (v === null ? null : JSON.stringify(v))

const env = (k: string) => Deno.env.get(`FOOD_PRODUCTION_${k}`) || null
const [publicKey, privateKey, subject] = [env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'), env('VAPID_SUBJECT')]
const vapid: Vapid | null = publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null

const deps: Deps = {
  verify: async (token) => {
    const { user } = (await db.auth.getUser(token)).data
    if (!user) return null
    // Зөвхөн Google баталгаажуулсан хаягт итгэнэ: имэйл, нууц үгээр өөрөө бүртгүүлсэн хүн бусдын нэрээр орохгүй
    const google = user.identities?.find((i) => i.provider === 'google')?.identity_data
    return { email: google?.email_verified === true && typeof google.email === 'string' ? google.email : null }
  },
  find: (email) => one('public.food_production_find_employee($1)', email),
  version: (site) => one<string>('public.food_production_version($1::uuid)', site).then(Number),
  load: (site, all) => one('public.food_production_load($1::uuid, $2::text::boolean)', site, String(all)),
  saveOpening: (site, day, rows) => one('public.food_production_save_opening($1::uuid, $2::date, $3::text::jsonb)', site, day, json(rows)),
  save: async (site, version, settings, changes) => {
    // text-ээр дамжуулна: jsonb параметрийг драйвер хоёр удаа кодлохоос сэргийлнэ. bigint бичвэр болж ирдэг.
    const r = await one<string | null>('public.food_production_save_site($1::uuid, $2::bigint, $3::text::jsonb, $4::text::jsonb)', site, version, json(settings), json(changes))
    return r === null ? null : Number(r)
  },
  saveFile: (site, id, by, f) => one('public.food_production_save_file($1::uuid, $2, $3, $4, $5)', site, id, by, f.mime, f.data),
  readFile: (site, id) => one('public.food_production_read_file($1::uuid, $2)', site, id),
  addDevice: (site, employee, endpoint, p256dh, auth) => one('public.food_production_add_device($1::uuid, $2, $3, $4, $5)', site, employee, endpoint, p256dh, auth),
  removeDevice: (endpoint) => one('public.food_production_remove_device($1)', endpoint),
  // Мэдэгдэл тохируулаагүй бол төлвийг дэмий тооцохгүй
  devices: (site) => (vapid ? one('public.food_production_devices($1::uuid)', site) : Promise.resolve([])),
  pushSites: () => (vapid ? one('public.food_production_push_sites()') : Promise.resolve([])),
  claim: (site, employee, keys) => one('public.food_production_claim_notices($1::uuid, $2, $3::text::jsonb)', site, employee, json(keys)),
  push: (device, message) => sendPush(vapid!, device, message),
  pushKey: vapid?.publicKey ?? null,
  cronKey: env('CRON_KEY'),
  later: (job) => { const safe = job.catch((e) => console.error(e)); if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(safe) },
}
Deno.serve(async (req) => {
  // Ажиллаж байгаа эсэхийг шалгах: бааз хариулж байна уу. Өгөгдөл буцаахгүй.
  if (req.method === 'GET') return one('1').then(() => new Response('ok'), (e) => { console.error(e); return new Response('database', { status: 503 }) })
  return handle(req, deps)
})
