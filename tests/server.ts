// Серверийн орчныг санах ойд: жинхэнэ Postgres (PGlite) + жинхэнэ migration + handler. Зөвхөн Auth нь дуураймал.
import { PGlite } from '@electric-sql/pglite'
import { handle, type Deps, type Login } from '../supabase/functions/food_production_api/handler'
import type { Changes } from '../src/sync'

export async function testServer(migration: string) {
  const pg = new PGlite()
  await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, password text); grant usage on schema auth to service_role;`)
  // Дундын бааз: өөр аппын функц, хүснэгт хөндөгдөхгүй байх ёстой
  await pg.exec(`create table public.employees (id int); create function public.other_app() returns int language sql as 'select 1';
    grant select on public.employees to anon; grant usage on schema public to anon, authenticated, service_role`)
  await pg.exec(migration)
  await pg.exec('set search_path = food_production, public')
  const one = async <T,>(sql: string, args: unknown[] = []) => (await pg.query<T>(sql, args)).rows[0]
  const site = (await one<{ id: string }>(`insert into sites (slug, name) values ('camp', 'Туршилт') returning id`))!.id
  /** Токен = хэрэглэгчийн ID */
  const addUser = async (email: string, password: string) => (await one<{ id: string }>('insert into auth.users (email, password) values ($1, $2) returning id', [email, password]))!.id
  const logins = (where: string, args: unknown[]) => pg.query<Login & { slug: string }>(`select user_id "userId", site_id "siteId", employee_id "employeeId", username, must_change "mustChange", slug
    from logins join sites on sites.id = site_id where ${where}`, args).then((r) => r.rows)
  const deps: Deps = {
    verify: async (t) => (/^[0-9a-f-]{36}$/.test(t) ? (await one<{ id: string }>('select id from auth.users where id = $1', [t]))?.id ?? null : null),
    login: async (id) => (await logins('user_id = $1', [id]))[0] ?? null,
    logins: (s) => logins('site_id = $1', [s]),
    load: async (s) => (await one<{ r: Awaited<ReturnType<Deps['load']>> }>('select public.food_production_load_site($1) r', [s]))!.r,
    save: async (s, v, settings, changes: Changes['tables']) => {
      const r = (await one<{ r: number | null }>('select public.food_production_save_site($1, $2, $3::jsonb, $4::jsonb) r', [s, v, settings && JSON.stringify(settings), JSON.stringify(changes)]))!.r
      return r === null ? null : Number(r)
    },
    createUser: addUser,
    deleteUser: async (id) => { await pg.query('delete from auth.users where id = $1', [id]) },
    setPassword: async (id, p) => { await pg.query('update auth.users set password = $2 where id = $1', [id, p]) },
    addLogin: async (l) => { await pg.query('insert into logins (user_id, site_id, employee_id, username, must_change) values ($1, $2, $3, $4, $5)', [l.userId, l.siteId, l.employeeId, l.username, l.mustChange]) },
    passwordChanged: async (id) => { await pg.query('update logins set must_change = false where user_id = $1', [id]) },
  }
  const owner = await addUser('owner@example.test', 'owner-password')
  await deps.addLogin({ userId: owner, siteId: site, employeeId: 'owner', username: 'owner@example.test', mustChange: false })
  return { pg, one, site, owner, deps, handle: (req: Request) => handle(req, deps) }
}
export const post = (token: string | null, body: unknown) =>
  new Request('http://x/', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) })
