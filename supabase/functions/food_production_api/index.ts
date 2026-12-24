import { createClient } from '@supabase/supabase-js'
import { handle, type Deps, type Login } from './handler'

declare const Deno: { env: { get: (k: string) => string | undefined }; serve: (f: (r: Request) => Promise<Response>) => void }

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
/** Хүснэгт `food_production` схемд, API-д нээлттэй биш. Зөвхөн эдгээр функцээр хүрнэ. */
const rpc = async <T,>(name: string, args: object): Promise<T> => {
  const { data, error } = await db.rpc(`food_production_${name}`, args)
  if (error) throw error
  return data as T
}
interface LoginRow { user_id: string; site_id: string; employee_id: string; username: string; must_change: boolean }
const toLogin = (r: LoginRow): Login => ({ userId: r.user_id, siteId: r.site_id, employeeId: r.employee_id, username: r.username, mustChange: r.must_change })

const deps: Deps = {
  verify: async (token) => (await db.auth.getUser(token)).data.user?.id ?? null,
  login: async (id) => {
    const r = await rpc<(LoginRow & { slug: string }) | null>('login', { p_user: id })
    return r && { ...toLogin(r), slug: r.slug }
  },
  logins: async (site) => (await rpc<LoginRow[]>('logins', { p_site: site })).map(toLogin),
  load: (site) => rpc('load_site', { p_site: site }),
  save: (site, version, settings, changes) => rpc('save_site', { p_site: site, p_version: version, p_settings: settings, p_changes: changes }),
  createUser: async (email, password) => {
    const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    return data.user.id
  },
  // Auth нь бусад апптай дундын: зөвхөн энэ программын үүсгэсэн хаягийг устгана, бусдынх бол холбоосыг нь л салгана
  deleteUser: async (id) => {
    const { data, error } = await db.auth.admin.getUserById(id)
    if (error) throw error
    if (!data.user.email?.endsWith('.food-production.invalid')) return void (await rpc('remove_login', { p_user: id }))
    const removed = await db.auth.admin.deleteUser(id)
    if (removed.error) throw removed.error
  },
  setPassword: async (id, password) => { const { error } = await db.auth.admin.updateUserById(id, { password }); if (error) throw error },
  addLogin: async (l) => { await rpc('add_login', { p_user: l.userId, p_site: l.siteId, p_employee: l.employeeId, p_username: l.username }) },
  passwordChanged: async (id) => { await rpc('password_changed', { p_user: id }) },
}
Deno.serve((req) => handle(req, deps))
