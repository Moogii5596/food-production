// Сүлжээгүй үед: илгээгээгүй бүртгэлийн дараалал, апп нээхэд хэрэгтэй хамгийн бага хуулбар. Зөвхөн энэ төхөөрөмжид.
import { offlineCommands, type Call } from './commands'
import { addDays, todayUb } from './domain/dates'
import type { AppState } from './domain/types'

/** `error`: сервер хүлээж аваагүй шалтгаан. Хүн шийдтэл хадгална. */
export interface Queued { key: string; employeeId: string; at: string; call: Call; error?: string }
export interface Copy { employeeId: string; at: string; state: AppState }
export const canWait = (c: Call) => (offlineCommands as readonly string[]).includes(c.name)

const store = <T,>(name: 'queue' | 'copy', mode: IDBTransactionMode, f: (t: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
  const open = indexedDB.open('food-production-offline', 1), bad = () => no(new Error('Энэ хөтөч сүлжээгүй үед хадгалахыг зөвшөөрсөнгүй'))
  open.onupgradeneeded = () => { open.result.createObjectStore('queue', { keyPath: 'key' }); open.result.createObjectStore('copy') }
  open.onerror = bad
  open.onsuccess = () => {
    const t = open.result.transaction(name, mode), r = f(t.objectStore(name))
    // Дискэнд бичигдэж дууссаны дараа л «хадгалсан» гэж хэлнэ
    t.oncomplete = () => { ok(r.result); open.result.close() }
    t.onerror = t.onabort = () => { open.result.close(); bad() }
  }
})
export const queued = async (employeeId: string) => (await store<Queued[]>('queue', 'readonly', (t) => t.getAll())).filter((x) => x.employeeId === employeeId).sort((a, b) => a.at.localeCompare(b.at))
export const keep = (x: Queued) => store('queue', 'readwrite', (t) => t.put(x))
export const drop = (key: string) => store('queue', 'readwrite', (t) => t.delete(key))

const copyDays = 3
/** Эрүүл ахуйн өдрийн бүртгэлд хэрэгтэйг л: утас, имэйл, үнэ, жор, түүх хуулбарт орохгүй */
export function slim(s: AppState): AppState {
  const today = todayUb(), from = addDays(today, -2), empty = Object.fromEntries(Object.entries(s).filter(([, v]) => Array.isArray(v)).map(([k]) => [k, []]))
  return {
    ...s, ...empty, certs: {}, positions: s.positions, tempPoints: s.tempPoints,
    employees: s.employees.map((e) => ({ ...e, phone: null, extraPhones: [], email: null, terminationReason: null, terminationNote: null })),
    recipes: s.recipes.map((r) => ({ ...r, items: [], method: '' })),
    orders: s.orders.filter((o) => o.day >= from && o.day <= today).map((o) => ({ ...o, norm: [], normCost: 0 })),
    samples: s.samples.filter((x) => x.takenDay >= from || !x.discardedDay), tempLogs: s.tempLogs.filter((x) => x.day >= from),
    dutyLogs: [...new Map(s.dutyLogs.filter((x) => x.day < from).map((x) => [x.dutyId, x])).values(), ...s.dutyLogs.filter((x) => x.day >= from)],
    taskPlans: s.taskPlans, taskLogs: s.taskLogs.filter((x) => x.day >= from), shifts: s.shifts.filter((x) => x.day >= from && x.day <= today),
    violations: s.violations.filter((x) => !x.verifiedBy),
  } as AppState
}
export const saveCopy = async (employeeId: string, state: AppState) => {
  await store('copy', 'readwrite', (t) => t.put({ employeeId, at: new Date().toISOString(), state: slim(state) } satisfies Copy, 'last'))
}
export const clearCopy = () => store('copy', 'readwrite', (t) => t.clear()).catch(() => undefined)
export async function readCopy(): Promise<Copy | null> {
  const x = await store<Copy | undefined>('copy', 'readonly', (t) => t.get('last')).catch(() => undefined)
  return x && x.state.schema === 12 && Date.now() - Date.parse(x.at) < copyDays * 86400000 ? x : null
}
