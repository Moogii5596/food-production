// Серверийн орчныг санах ойд: жинхэнэ Postgres (PGlite) + жинхэнэ migration + handler. Зөвхөн Auth нь дуураймал: токен = Google-ийн имэйл.
import { PGlite } from '@electric-sql/pglite'
import { handle, type Deps } from '../supabase/functions/food_production_api/handler'
import type { Device } from '../supabase/functions/food_production_api/push'
import type { Changes } from '../src/sync'

export async function testServer(...migrations: string[]) {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique); grant usage on schema auth to service_role;`)
  // Дундын бааз: өөр аппын функц, хүснэгт хөндөгдөхгүй байх ёстой
  await pg.exec(`create table public.employees (id int); create function public.other_app() returns int language sql as 'select 1';
    grant select on public.employees to anon; grant usage on schema public to anon, authenticated, service_role`)
  for (const m of migrations) await pg.exec(m)
  await pg.exec('set search_path = food_production, public')
  const one = async <T,>(sql: string, args: unknown[] = []) => (await pg.query<T>(sql, args)).rows[0]
  const site = (await one<{ id: string }>(`insert into sites (slug, name, owner_email) values ('camp', 'Туршилт', 'Owner@example.test') returning id`))!.id
  const call = async <T,>(sql: string, args: unknown[] = []) => (await one<{ r: T }>(`select public.food_production_${sql} r`, args))!.r
  const sent: { device: Device; message: { title: string; body: string; href: string } }[] = [], jobs: Promise<unknown>[] = []
  const deps: Deps = {
    verify: async (t) => (t.includes('@') ? { email: t } : t === 'no-google' ? { email: null } : null),
    find: async (email) => (await one<{ r: Awaited<ReturnType<Deps['find']>> }>('select public.food_production_find_employee($1) r', [email]))!.r,
    version: async (s) => Number(await call('version($1)', [s])),
    load: (s, all) => call('load($1, $2)', [s, all]),
    saveOpening: (s, day, rows) => call('save_opening($1, $2, $3::jsonb)', [s, day, JSON.stringify(rows)]),
    addDevice: (...a) => call('add_device($1, $2, $3, $4, $5)', a), removeDevice: (e) => call('remove_device($1)', [e]),
    devices: (s) => call('devices($1)', [s]), pushSites: () => call('push_sites()'),
    claim: (s, e, keys) => call('claim_notices($1, $2, $3::jsonb)', [s, e, JSON.stringify(keys)]),
    push: async (device, message) => { sent.push({ device, message: JSON.parse(message) }); return device.endpoint.endsWith('gone') ? 'gone' : 'ok' },
    pushKey: 'түлхүүр', cronKey: 'cron', later: (job) => { jobs.push(job) },
    save: async (s, v, settings, changes: Changes['tables']) => {
      const r = (await one<{ r: number | null }>('select public.food_production_save_site($1, $2, $3::jsonb, $4::jsonb) r', [s, v, settings && JSON.stringify(settings), JSON.stringify(changes)]))!.r
      return r === null ? null : Number(r)
    },
    saveFile: (s, id, by, f) => one('select public.food_production_save_file($1, $2, $3, $4, $5)', [s, id, by, f.mime, f.data]),
    readFile: async (s, id) => (await one<{ r: Awaited<ReturnType<Deps['readFile']>> }>('select public.food_production_read_file($1, $2) r', [s, id]))!.r,
  }
  const owner = 'owner@example.test'
  return { pg, one, site, owner, deps, sent, settle: () => Promise.all(jobs.splice(0)), handle: (req: Request) => handle(req, deps) }
}
export const post = (token: string | null, body: unknown) =>
  new Request('http://x/', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) })
