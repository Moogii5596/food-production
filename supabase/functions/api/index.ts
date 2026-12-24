import { createClient } from '@supabase/supabase-js'
import { handle, type Deps, type Login } from './handler'

declare const Deno: { env: { get: (k: string) => string | undefined }; serve: (f: (r: Request) => Promise<Response>) => void }

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const ok = <T,>({ data, error }: { data: T; error: unknown }): T => { if (error) throw error; return data }
interface LoginRow { user_id: string; site_id: string; employee_id: string; username: string; must_change: boolean }
const toLogin = (r: LoginRow): Login => ({ userId: r.user_id, siteId: r.site_id, employeeId: r.employee_id, username: r.username, mustChange: r.must_change })

const deps: Deps = {
  verify: async (token) => (await db.auth.getUser(token)).data.user?.id ?? null,
  login: async (id) => {
    const r = ok(await db.from('logins').select('*, sites(slug)').eq('user_id', id).maybeSingle()) as (LoginRow & { sites: { slug: string } }) | null
    return r && { ...toLogin(r), slug: r.sites.slug }
  },
  logins: async (site) => (ok(await db.from('logins').select('*').eq('site_id', site)) as LoginRow[]).map(toLogin),
  load: async (site) => ok(await db.rpc('load_site', { p_site: site })),
  save: async (site, version, settings, changes) => ok(await db.rpc('save_site', { p_site: site, p_version: version, p_settings: settings, p_changes: changes })),
  createUser: async (email, password) => {
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    return data.user.id
  },
  deleteUser: async (id) => { const { error } = await db.auth.admin.deleteUser(id); if (error) throw error },
  setPassword: async (id, password) => { const { error } = await db.auth.admin.updateUserById(id, { password }); if (error) throw error },
  addLogin: async (l) => { ok(await db.from('logins').insert({ user_id: l.userId, site_id: l.siteId, employee_id: l.employeeId, username: l.username, must_change: l.mustChange })) },
  passwordChanged: async (id) => { ok(await db.from('logins').update({ must_change: false }).eq('user_id', id)) },
}
Deno.serve((req) => handle(req, deps))
