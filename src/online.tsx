// Датабаазтай горим. Хөтөч хүснэгт рүү шууд хандахгүй: `food_production_api` функцээс төлвөө авч, командын нэрийг илгээнэ.
import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { parseCall } from './commands'
import { can } from './domain/access'
import { todayUb } from './domain/dates'
import type { AppState } from './domain/types'
import type { StoredFile } from './domain/files'
import { turnOff } from './push'
import { Context, type Store } from './store'
import { RuleError } from './domain/errors'
import { canWait, clearCopy, drop, keep, queued, saveCopy, type Queued } from './offline'
import { applyChanges, type Changes } from './sync'

const env = import.meta.env as Record<string, string | undefined>
const url = env.VITE_SUPABASE_URL ?? '', key = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
// Код хаягийн `#` хэсэгт биш, `?code=`-оор ирнэ: `#` нь цэсний хаяг
export const auth = createClient(url || 'http://localhost', key || 'x', { auth: { flowType: 'pkce' } }).auth

export const signIn = () => auth.signInWithOAuth({
  provider: 'google', options: { redirectTo: location.origin + location.pathname, scopes: 'email', queryParams: { prompt: 'select_account' } },
})

// Функцийг баазтай нэг бүсэд ажиллуулна: өөр тивд ажиллавал хүсэлт бүр ~1 секунд удааширна
const endpoint = `${url}/functions/v1/food_production_api${env.VITE_SUPABASE_REGION ? `?forceFunctionRegion=${env.VITE_SUPABASE_REGION}` : ''}`

const noNetwork = 'Сервертэй холбогдсонгүй. Хадгалагдсан эсэхийг шалгаад дахин оролдоно уу.'
export class ApiError extends Error { constructor(readonly code: string, message: string) { super(message) } }
export async function api<T>(body: object, seconds = 20): Promise<T> {
  const { data, error } = await auth.getSession()
  // Сүлжээгүйгээс болж токен шинэчлэгдээгүйг «гарсан» гэж андуурахгүй
  if (!data.session && (!navigator.onLine || error?.name === 'AuthRetryableFetchError')) throw new ApiError('offline', noNetwork)
  if (!data.session) throw new ApiError('signed_out', 'Дахин нэвтэрнэ үү')
  let r: Response
  try {
    r = await fetch(endpoint, {
      method: 'POST', headers: { authorization: `Bearer ${data.session.access_token}`, apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(seconds * 1000),
    })
  } catch { throw new ApiError('offline', noNetwork) }
  const answer = await r.json().catch(() => null) as (T & { error?: string; code?: string }) | null
  if (!r.ok || !answer) throw new ApiError(answer?.code ?? 'server', answer?.error ?? 'Сервер хариу өгсөнгүй. Дахин оролдоно уу.')
  return answer
}

export interface Loaded { version: number; employeeId: string; state: AppState; /** Утасны хуулбараас нээсэн */ limited?: boolean }
const pollMs = 20000
/** Илгээгээгүй бүртгэлийг дэлгэцэд нэмж харуулна. Серверийн төлөв өөрөө хэвээр. */
const withQueue = (s: AppState, list: readonly Queued[]) => list.reduce((n, x) => {
  if (x.error) return n
  let i = 0
  const at = new Date(x.at)
  try { return parseCall(x.call.name, x.call.args)(n, { userId: x.employeeId, now: x.at, today: todayUb(at), id: () => `${x.key}-${i++}` }) } catch (e) { if (e instanceof RuleError) return n; throw e }
}, s)

/** `onBlocked`: эрх нь хаагдсан, эсвэл дахин нэвтрэх шаардлагатай */
export function OnlineProvider({ first, onBlocked, children }: { first: Loaded; onBlocked: (e: ApiError) => void; children: ReactNode }) {
  const [data, setData] = useState(first)
  const [today, setToday] = useState(() => todayUb())
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(0)
  const [queue, setQueue] = useState<Queued[]>([])
  const latest = useRef(first), all = useRef(false)
  const line = useRef<Promise<unknown>>(Promise.resolve())
  const inFlight = useRef(new Map<string, Promise<string | null>>())
  const put = useCallback((next: Loaded) => { latest.current = next; setData(next) }, [])
  const me = first.employeeId
  const readQueue = useCallback(() => queued(me).then(setQueue, () => undefined), [me])
  useEffect(() => { void readQueue() }, [readQueue])
  // Сүлжээгүй нээхэд хэрэгтэй хуулбар: өөрчлөлт бүрд биш, хэдэн секунд тутам
  useEffect(() => {
    if (data.limited) return
    const t = setTimeout(() => void saveCopy(me, data.state).catch(() => undefined), 3000)
    return () => clearTimeout(t)
  }, [me, data])

  /** Хүсэлтүүд дарааллаар явна: хуучин хариу шинэ төлвийг дарж бичихгүй */
  const inOrder = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = line.current.then(job)
    line.current = next.catch(() => undefined)
    return next
  }, [])
  const problem = useCallback((e: unknown): string => {
    if (!(e instanceof ApiError)) throw e
    if (['signed_out', 'no_login'].includes(e.code)) onBlocked(e)
    return e.message
  }, [onBlocked])
  const refresh = useCallback(async () => {
    try {
      const r = await api<Partial<Loaded> & { version: number }>({ action: 'load', version: latest.current.limited ? null : latest.current.version, all: all.current })
      // Дундын утас: хуулбар өмнөх хүнийх байвал шинээр эхэлнэ
      if (r.employeeId && r.employeeId !== me) { await clearCopy(); location.reload(); return false }
      if (r.state) put(r as Loaded)
      setNotice(null)
      return true
    } catch (e) { problem(e); setNotice('Сервертэй холбогдсонгүй. Дэлгэц дээрх мэдээлэл хуучин байж магадгүй.'); return false }
  }, [me, put, problem])
  /** Түр хадгалснаа дарааллаар нь илгээнэ. Түлхүүртэй тул хоёр удаа очсон ч нэг л бүртгэгдэнэ. */
  const flush = useCallback(async () => {
    const list = (await queued(me).catch(() => [])).filter((x) => !x.error)
    for (const x of list) {
      try { await api({ action: 'run', version: latest.current.version, ...x.call, key: x.key, at: x.at }); await drop(x.key) } catch (e) {
        if (!(e instanceof ApiError)) throw e
        if (e.code !== 'rule') { problem(e); break }
        await keep({ ...x, error: e.message })
      }
    }
    if (list.length) await readQueue()
    return list.length > 0
  }, [me, problem, readQueue])
  const sync = useCallback(async () => { if (await refresh() && await flush()) await refresh() }, [refresh, flush])

  useEffect(() => {
    const look = () => { setToday(todayUb()); if (!document.hidden) void inOrder(sync) }
    void inOrder(sync)
    const timer = setInterval(look, pollMs)
    addEventListener('focus', look)
    addEventListener('online', look)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); removeEventListener('focus', look); removeEventListener('online', look); document.removeEventListener('visibilitychange', look) }
  }, [inOrder, sync])

  const shown = useMemo(() => withQueue(data.state, queue), [data.state, queue])
  const value = useMemo<Store>(() => ({
    s: shown, today, userId: data.employeeId, saved: true,
    setUser: () => undefined, reset: () => undefined,
    allow: (m, level) => can(shown, data.employeeId, m, level),
    run: ({ call }) => {
      // Хоёр удаа дарсан ч нэг л удаа илгээнэ
      const id = JSON.stringify(call)
      const same = inFlight.current.get(id)
      if (same) return same
      setPending((n) => n + 1)
      const waits = canWait(call), key = crypto.randomUUID(), at = new Date().toISOString()
      const later = async () => {
        // Дүрэм зөрчсөнийг сүлжээгүй байсан ч тэр дор нь хэлнэ
        try { let i = 0; parseCall(call.name, call.args)(withQueue(latest.current.state, await queued(me)), { userId: me, now: at, today: todayUb(new Date(at)), id: () => `${key}-${i++}` }) } catch (e) { if (e instanceof RuleError) return e.message; throw e }
        try { await keep({ key, employeeId: me, at, call }) } catch (e) { return (e as Error).message }
        await readQueue()
        return null
      }
      const job = inOrder(async () => {
        if (waits && !navigator.onLine) return later()
        try {
          const r = await api<{ version: number; changes: Changes | null }>({ action: 'run', version: latest.current.version, all: all.current, ...call, ...(waits && { key }) }, waits ? 8 : 20)
          if (r.changes) put({ ...latest.current, version: r.version, state: applyChanges(latest.current.state, r.changes) })
          else await refresh()
          return null
        } catch (e) {
          const message = problem(e)
          if (waits && e instanceof ApiError && e.code === 'offline') return later()
          await refresh()
          return message
        }
      }).finally(() => { inFlight.current.delete(id); setPending((n) => n - 1) })
      inFlight.current.set(id, job)
      return job
    },
    upload: async ({ mime, data: content }) => (await api<{ id: string }>({ action: 'upload', mime, data: content }, 90)).id,
    file: (id) => api<StoredFile>({ action: 'file', id }, 90),
    online: {
      notice, queue, limited: !!data.limited,
      retry: () => { void inOrder(async () => { for (const x of queue) if (x.error) await keep({ key: x.key, employeeId: x.employeeId, at: x.at, call: x.call }); await sync() }) },
      discard: (key) => { void drop(key).then(readQueue) },
      loadAll: () => inOrder(async () => {
        all.current = true
        try { put(await api<Loaded>({ action: 'load', all: true }, 60)); return null } catch (e) { all.current = false; return problem(e) }
      }),
      signOut: () => { void turnOff().catch(() => undefined).then(clearCopy).then(() => auth.signOut({ scope: 'local' })) },
    },
  }), [data, shown, queue, me, today, notice, inOrder, put, refresh, sync, readQueue, problem])
  return <Context.Provider value={value}>{pending > 0 && <div className="saving" role="status">Хадгалж байна…</div>}{children}</Context.Provider>
}
