import { createClient } from '@supabase/supabase-js'
import postgres from 'postgres'
import { handle, type Deps } from './handler'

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

const deps: Deps = {
  verify: async (token) => {
    const { user } = (await db.auth.getUser(token)).data
    if (!user) return null
    // Зөвхөн Google баталгаажуулсан хаягт итгэнэ: имэйл, нууц үгээр өөрөө бүртгүүлсэн хүн бусдын нэрээр орохгүй
    const google = user.identities?.find((i) => i.provider === 'google')?.identity_data
    return { email: google?.email_verified === true && typeof google.email === 'string' ? google.email : null }
  },
  find: (email) => one('public.food_production_find_employee($1)', email),
  load: (site) => one('public.food_production_load_site($1::uuid)', site),
  save: async (site, version, settings, changes) => {
    // text-ээр дамжуулна: jsonb параметрийг драйвер хоёр удаа кодлохоос сэргийлнэ. bigint бичвэр болж ирдэг.
    const r = await one<string | null>('public.food_production_save_site($1::uuid, $2::bigint, $3::text::jsonb, $4::text::jsonb)', site, version, json(settings), json(changes))
    return r === null ? null : Number(r)
  },
  saveFile: (site, id, by, f) => one('public.food_production_save_file($1::uuid, $2, $3, $4, $5)', site, id, by, f.mime, f.data),
  readFile: (site, id) => one('public.food_production_read_file($1::uuid, $2)', site, id),
}
Deno.serve(async (req) => {
  // Ажиллаж байгаа эсэхийг шалгах: бааз хариулж байна уу. Өгөгдөл буцаахгүй.
  if (req.method === 'GET') return one('1').then(() => new Response('ok'), (e) => { console.error(e); return new Response('database', { status: 503 }) })
  return handle(req, deps)
})
