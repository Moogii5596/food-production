// Датабаазтай горим. Хөтөч хүснэгт рүү шууд хандахгүй: `food_production_api` функцээс төлвөө авч, командын нэрийг илгээнэ.
import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { can } from './domain/access'
import { todayUb } from './domain/dates'
import type { AppState } from './domain/types'
import { Context, type Online, type Store } from './store'
import { applyChanges, type Changes } from './sync'

const env = import.meta.env as Record<string, string | undefined>
const url = env.VITE_SUPABASE_URL ?? '', key = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
export const auth = createClient(url || 'http://localhost', key || 'x').auth

/** Ажилтан кодоор, эзэмшигч имэйлээр нэвтэрнэ */
export const emailOf = (name: string) => {
  const n = name.trim().toLowerCase()
  return n.includes('@') ? n : `${n}@${env.VITE_SITE ?? 'camp'}.food-production.invalid`
}

export class ApiError extends Error { constructor(readonly code: string, message: string) { super(message) } }
export async function api<T>(body: object): Promise<T> {
  const { data } = await auth.getSession()
  if (!data.session) throw new ApiError('signed_out', 'Дахин нэвтэрнэ үү')
  let r: Response
  try {
    r = await fetch(`${url}/functions/v1/food_production_api`, {
      method: 'POST', headers: { authorization: `Bearer ${data.session.access_token}`, apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
    })
  } catch { throw new ApiError('offline', 'Сервертэй холбогдсонгүй. Хадгалагдсан эсэхийг шалгаад дахин оролдоно уу.') }
  const answer = await r.json().catch(() => null) as (T & { error?: string; code?: string }) | null
  if (!r.ok || !answer) throw new ApiError(answer?.code ?? 'server', answer?.error ?? 'Сервер хариу өгсөнгүй. Дахин оролдоно уу.')
  return answer
}

export interface Loaded { version: number; employeeId: string; state: AppState; logins: Online['logins'] }
const pollMs = 20000

/** `onBlocked`: эрх нь хаагдсан, дахин нэвтрэх, нууц үг солих шаардлагатай */
export function OnlineProvider({ first, onBlocked, children }: { first: Loaded; onBlocked: (e: ApiError) => void; children: ReactNode }) {
  const [data, setData] = useState(first)
  const [today, setToday] = useState(() => todayUb())
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(0)
  const latest = useRef(first)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const inFlight = useRef(new Map<string, Promise<string | null>>())
  const put = useCallback((next: Loaded) => { latest.current = next; setData(next) }, [])

  /** Хүсэлтүүд дарааллаар явна: хуучин хариу шинэ төлвийг дарж бичихгүй */
  const inOrder = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(job)
    queue.current = next.catch(() => undefined)
    return next
  }, [])
  const problem = useCallback((e: unknown): string => {
    if (!(e instanceof ApiError)) throw e
    if (['signed_out', 'no_login', 'inactive', 'must_change'].includes(e.code)) onBlocked(e)
    return e.message
  }, [onBlocked])
  const refresh = useCallback(async () => {
    try {
      const r = await api<Partial<Loaded> & { version: number }>({ action: 'load', version: latest.current.version })
      if (r.state) put(r as Loaded)
      setNotice(null)
    } catch (e) { problem(e); setNotice('Сервертэй холбогдсонгүй. Дэлгэц дээрх мэдээлэл хуучин байж магадгүй.') }
  }, [put, problem])

  useEffect(() => {
    const look = () => { setToday(todayUb()); if (!document.hidden) void inOrder(refresh) }
    const timer = setInterval(look, pollMs)
    addEventListener('focus', look)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); removeEventListener('focus', look); document.removeEventListener('visibilitychange', look) }
  }, [inOrder, refresh])

  const value = useMemo<Store>(() => ({
    s: data.state, today, userId: data.employeeId, saved: true,
    setUser: () => undefined, reset: () => undefined,
    allow: (m, level) => can(data.state, data.employeeId, m, level),
    run: ({ call }) => {
      // Хоёр удаа дарсан ч нэг л удаа илгээнэ
      const id = JSON.stringify(call)
      const same = inFlight.current.get(id)
      if (same) return same
      setPending((n) => n + 1)
      const job = inOrder(async () => {
        try {
          const r = await api<{ version: number; changes: Changes | null }>({ action: 'run', version: latest.current.version, ...call })
          if (r.changes) put({ ...latest.current, version: r.version, state: applyChanges(latest.current.state, r.changes) })
          else await refresh()
          return null
        } catch (e) {
          const message = problem(e)
          await refresh()
          return message
        }
      }).finally(() => { inFlight.current.delete(id); setPending((n) => n - 1) })
      inFlight.current.set(id, job)
      return job
    },
    online: {
      logins: data.logins, notice,
      createLogin: (employeeId) => inOrder(async () => {
        try { return await api<{ username: string; password: string }>({ action: 'create_login', employeeId }) } finally { await refresh() }
      }),
      setPassword: changePassword,
      signOut: () => { void auth.signOut({ scope: 'local' }) },
    },
  }), [data, today, notice, inOrder, put, refresh, problem])
  return <Context.Provider value={value}>{pending > 0 && <div className="saving" role="status">Хадгалж байна…</div>}{children}</Context.Provider>
}

/** Нууц үг солиход бусад төхөөрөмж гарна. Энд шинэ нууц үгээр үргэлжлүүлнэ. */
export async function changePassword(password: string) {
  const email = (await auth.getSession()).data.session?.user.email
  await api({ action: 'set_password', password })
  const { error } = await auth.signInWithPassword({ email: email!, password })
  if (error) throw new ApiError('signed_out', 'Нууц үг солигдлоо. Шинэ нууц үгээр нэвтэрнэ үү.')
}
