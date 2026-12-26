// Бүх өгөгдөл нэг төлөвт. Demo горим: хөтчид хадгална. Датабаазтай горим: online.tsx
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { demoState } from './data/demo'
import { can, type Access, type Module } from './domain/access'
import { todayUb, type Day } from './domain/dates'
import { RuleError } from './domain/errors'
import type { AppState } from './domain/types'
import type { NamedCommand } from './commands'
import type { Queued } from './offline'
import type { StoredFile } from './domain/files'
import { demoFiles, type Packed } from './files'
import { helper, practicePosition, practiceState } from './practice'

const stateKey = 'food-production.state'
const userKey = 'food-production.user'
const defaultUser = 'demo-2'

/** Зөвхөн хэрэглэгч өөрчилсний дараа хадгалдаг. Тиймээс хөндөөгүй demo өдөр бүр шинэ огноотой гарна. */
function load(today: Day): AppState {
  try {
    const s = JSON.parse(localStorage.getItem(stateKey) ?? 'null') as AppState | null
    if (s?.schema === 12 && Array.isArray(s.orders) && Array.isArray(s.employees) && Array.isArray(s.moves)) return s
  } catch { /* эвдэрсэн хадгалалт: demo-оор эхэлнэ */ }
  return demoState(today)
}
const loadUser = () => { try { return localStorage.getItem(userKey) } catch { return null } }

export interface Online {
  signOut: () => void
  /** Холболтын анхааруулга */
  notice: string | null
  /** Утсанд түр хадгалсан, сервер хараахан аваагүй бүртгэл */
  queue: Queued[]
  retry: () => void
  discard: (key: string) => void
  /** Сүлжээгүй нээсэн: зөвхөн эрүүл ахуйн өдрийн бүртгэл */
  limited: boolean
  /** Хуучин түүхийг бүтнээр ачаална */
  loadAll: () => Promise<string | null>
}
export interface Store {
  s: AppState
  today: Day
  userId: string
  setUser: (id: string) => void
  /** Дүрмийн алдааг текст болгоно; бусад алдааг нуухгүй */
  run: (c: NamedCommand) => Promise<string | null>
  /** Файлыг хадгалж дугаарыг нь буцаана. Алдаатай бол Error. */
  upload: (f: Packed) => Promise<string>
  file: (id: string) => Promise<StoredFile>
  allow: (m: Module, level: Access) => boolean
  reset: () => void
  saved: boolean
  /** Demo горимд null */
  online: Online | null
}
export const Context = createContext<Store | null>(null)
export const useStore = () => useContext(Context)!

export function StoreProvider({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(() => todayUb())
  const [practice] = useState(() => (practicePosition ? practiceState(today, practicePosition) : null))
  const [s, setS] = useState(() => practice?.state ?? load(today))
  const [userId, setUserId] = useState(() => practice?.userId ?? loadUser() ?? defaultUser)
  const [saved, setSaved] = useState(true)
  const latest = useRef(s)
  const put = useCallback((next: AppState) => { latest.current = next; setS(next) }, [])

  useEffect(() => {
    const tick = () => setToday(todayUb())
    // Өөр цонхонд өөрчилбөл хуучин төлвөөр дарж бичихгүй
    const other = (e: StorageEvent) => { if (e.key === stateKey && !practicePosition) put(load(todayUb())) }
    const timer = setInterval(tick, 60000)
    addEventListener('focus', tick)
    addEventListener('storage', other)
    return () => { clearInterval(timer); removeEventListener('focus', tick); removeEventListener('storage', other) }
  }, [put])

  const known = s.employees.some((e) => e.id === userId && e.status === 'ACTIVE')
  const current = known ? userId : s.employees.find((e) => e.status === 'ACTIVE')!.id
  const value = useMemo<Store>(() => ({
    s, today, userId: current, saved, online: null,
    setUser: (id) => { setUserId(id); try { localStorage.setItem(userKey, id) } catch { /* зөвхөн энэ удаа */ } },
    run: async (command) => {
      try {
        const next = command(latest.current, { userId: current, now: new Date().toISOString(), today: todayUb(), id: () => crypto.randomUUID() })
        put(practicePosition ? helper(next, todayUb(), current) : next)
        if (practicePosition) return null
        try { localStorage.setItem(stateKey, JSON.stringify(next)); setSaved(true) } catch { setSaved(false) }
        return null
      } catch (e) {
        if (e instanceof RuleError) return e.message
        throw e
      }
    },
    ...demoFiles,
    allow: (m, level) => can(s, current, m, level),
    reset: () => { try { localStorage.removeItem(stateKey) } catch { /* хадгалалт байхгүй */ } put(demoState(todayUb())) },
  }), [s, today, current, saved, put])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** «Хадгаллаа» мэдэгдэл. App нэг удаа сонсоно. */
export const savedEvent = 'food-production:saved'

/** Нэг маягтын алдаа + үйлдэл */
export function useRun() {
  const { run, upload } = useStore()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const act = async (c: NamedCommand, then?: () => void) => { const e = await run(c); setError(e); if (!e) { dispatchEvent(new Event(savedEvent)); then?.() } }
  /** Файл шаардсан үйлдэл: эхлээд файлаа, дараа нь бүртгэлээ */
  const send = async (files: Packed[], make: (ids: string[]) => NamedCommand, then?: () => void) => {
    setBusy(true)
    try {
      const ids: string[] = []
      for (const f of files) ids.push(await upload(f))
      await act(make(ids), then)
    } catch (e) { setError(e instanceof Error ? e.message : 'Файл хадгалагдсангүй') } finally { setBusy(false) }
  }
  return { error, act, send, busy }
}
