// Төлөв ↔ хүснэгтийн мөр. Командын өмнөх, дараах төлвийн зөрүүг л хадгалж, дамжуулна.
import { can } from './domain/access'
import type { AppState } from './domain/types'

export type Row = Record<string, unknown>
export interface Change { put?: Row[]; remove?: Row[] }
export interface Changes { settings?: AppState['settings']; tables: Record<string, Change> }

interface Spec { key: string[]; get: (s: AppState) => readonly object[]; set: (s: AppState, rows: Row[]) => AppState }
const field = <K extends keyof AppState>(k: K, ...key: string[]): Spec => ({
  key: key.length ? key : ['id'], get: (s) => s[k] as readonly object[], set: (s, rows) => ({ ...s, [k]: rows }),
})
export const tables: Record<string, Spec> = {
  positions: field('positions'),
  position_access: {
    key: ['positionId'], get: (s) => Object.entries(s.access).map(([positionId, levels]) => ({ positionId, levels })),
    set: (s, rows) => ({ ...s, access: Object.fromEntries(rows.map((r) => [r.positionId, r.levels])) }),
  },
  employees: field('employees'),
  employee_certs: {
    key: ['employeeId'], get: (s) => Object.entries(s.certs).map(([employeeId, c]) => ({ employeeId, ...c })),
    set: (s, rows) => ({ ...s, certs: Object.fromEntries(rows.map(({ employeeId, ...c }) => [employeeId, c])) as unknown as AppState['certs'] }),
  },
  shifts: field('shifts'), suppliers: field('suppliers'), ingredients: field('ingredients'), recipes: field('recipes', 'id', 'version'),
  menu_plans: field('menus', 'weekStart'), meal_counts: field('mealCounts', 'day', 'meal'), production_orders: field('orders'), quality_checks: field('qualityChecks'), dish_temps: field('dishTemps'), purchase_orders: field('purchases'), supplier_docs: field('supplierDocs'), stock_moves: field('moves'),
  stock_counts: field('counts'), kitchen_slips: field('kitchenSlips'), kitchen_moves: field('kitchenMoves'), kitchen_counts: field('kitchenCounts'), kitchen_days: field('kitchenDays'), temperature_points: field('tempPoints'), temperature_logs: field('tempLogs'), food_samples: field('samples'),
  duty_logs: field('dutyLogs'), contracts: field('docs'), self_checks: field('selfChecks'), violations: field('violations'), health_checks: field('healthChecks'),
  equipment: field('equipment'), maintenance: field('maintenance'), supplies: field('supplies'), supply_moves: field('supplyMoves'),
  task_plans: field('taskPlans'), task_logs: field('taskLogs'), recipe_guides: field('recipeGuides', 'recipeId'),
  // Түлхүүргүй: зөвхөн ард нь нэмнэ
  audit_log: { key: [], get: (s) => s.audit, set: (s, rows) => ({ ...s, audit: rows as unknown as AppState['audit'] }) },
}
const keyOf = (spec: Spec, row: object) => JSON.stringify(spec.key.map((k) => (row as Row)[k]))

export function diff(before: AppState, after: AppState): Changes {
  const out: Changes = { tables: {} }
  if (before.settings !== after.settings) out.settings = after.settings
  for (const [name, spec] of Object.entries(tables)) {
    const a = spec.get(before) as Row[], b = spec.get(after) as Row[]
    if (a === b) continue
    if (!spec.key.length) { if (b.length > a.length) out.tables[name] = { put: b.slice(a.length) }; continue }
    const old = new Map(a.map((r) => [keyOf(spec, r), r]))
    const put = b.filter((r) => { const o = old.get(keyOf(spec, r)); return o !== r && JSON.stringify(o) !== JSON.stringify(r) })
    const now = new Set(b.map((r) => keyOf(spec, r)))
    const remove = a.filter((r) => !now.has(keyOf(spec, r))).map((r) => Object.fromEntries(spec.key.map((k) => [k, r[k]])))
    if (put.length || remove.length) out.tables[name] = { ...(put.length && { put }), ...(remove.length && { remove }) }
  }
  return out
}

export function applyChanges(s: AppState, c: Changes): AppState {
  let next = c.settings ? { ...s, settings: c.settings } : s
  for (const [name, change] of Object.entries(c.tables)) {
    // Сервер түрүүлж шинэчлэгдсэн бол нээлттэй хуучин дэлгэц танихгүй хүснэгтийг алгасна
    const spec = tables[name]
    if (!spec) continue
    const rows = spec.get(next) as Row[]
    if (!spec.key.length) { next = spec.set(next, [...rows, ...(change.put ?? [])]); continue }
    const gone = new Set((change.remove ?? []).map((r) => keyOf(spec, r)))
    const put = new Map((change.put ?? []).map((r) => [keyOf(spec, r), r]))
    const kept = rows.filter((r) => !gone.has(keyOf(spec, r))).map((r) => { const k = keyOf(spec, r), n = put.get(k); put.delete(k); return n ?? r })
    next = spec.set(next, [...kept, ...put.values()])
  }
  return next
}

/** Хоолны нэр харах эрх. Няравт байхгүй: зөвхөн барааны хэмжээ. */
export const seesDishes = (s: AppState, userId: string) => (['production', 'menu', 'recipes'] as const).some((m) => can(s, userId, m, 'view'))
/** Эрхгүй мэдээллийг серверээс огт гаргахгүй: хувийн мэдээлэл, үнэ, жор */
export function redactor(s: AppState, userId: string) {
  const staff = can(s, userId, 'staff', 'view'), prices = can(s, userId, 'norms', 'view') || can(s, userId, 'reports', 'view') || can(s, userId, 'stock', 'edit')
  const dishes = seesDishes(s, userId), method = can(s, userId, 'recipes', 'view'), items = method || can(s, userId, 'norms', 'view')
  const plans = can(s, userId, 'tasks', 'edit')
  const health = staff || can(s, userId, 'hygiene', 'approve')
  return (name: string, full: Row): Row | null => {
    let row = full
    // «Ажиллахгүй» гэснийг тэмдэглэсэн хүн, өөрөө, эрүүл ахуйч, менежер л харна
    if (name === 'health_checks' && !health && !row.ok && row.by !== userId && row.employeeId !== userId) return null
    // Шалтгаанд хувийн зүйл бичсэн байж болно: өөрөө, хуваарь хариуцагч л харна
    if (name === 'task_logs' && !plans && row.by !== userId) row = { ...row, note: null }
    if (!dishes) {
      if (name === 'menu_plans' || name === 'meal_counts' || name === 'recipes' || name === 'dish_temps' || name === 'recipe_guides') return null
      // Эрүүл ахуйн хувь бүх хүнд ижил гарахын тулд зөвхөн дүн нь үлдэнэ
      if (name === 'quality_checks') row = { ...row, note: null, by: '' }
      // Аль хоол, хэдэн порц гэдгийг нууж, орцын нийт хэмжээг л үлдээнэ
      if (name === 'production_orders') row = { ...row, menuItemId: '', recipeId: '', version: 0, portions: 1, normCost: 0, made: null, served: null, wasteReason: null, shortNote: null, norm: (row.norm as Row[]).map((n) => ({ ...n, gross: (n.gross as number) * (row.portions as number) })) }
      if (name === 'kitchen_moves') row = { ...row, orderId: null }
    } else if (name === 'recipes' && !method) row = { ...row, method: '', items: items ? row.items : [] }
    if (!staff) {
      if (name === 'audit_log' || (name === 'employee_certs' && row.employeeId !== userId)) return null
      if (name === 'employees' && row.id !== userId) return { ...row, phone: null, extraPhones: [], email: null, terminationReason: null, terminationNote: null }
      if (name === 'shifts' && row.employeeId !== userId) return null
    }
    if (!prices) {
      // Гэрээнд үнэ байдаг
      if (name === 'supplier_docs') return null
      if (name === 'ingredients') return { ...row, pricePerBase: 0, prices: [] }
      if (name === 'production_orders') return { ...row, normCost: 0, norm: (row.norm as Row[]).map((n) => ({ ...n, price: 0 })) }
      if (name === 'maintenance') return { ...row, cost: null }
      if (name === 'supplies') return { ...row, price: 0 }
      if (name === 'supply_moves') return { ...row, unitCost: 0 }
      if (name === 'kitchen_moves') return { ...row, unitCost: 0 }
      if (name === 'kitchen_slips') return { ...row, lines: (row.lines as Row[]).map((l) => ({ ...l, unitCost: 0 })) }
      if (name === 'stock_moves') return { ...row, unitCost: 0 }
      if (name === 'purchase_orders') return { ...row, lines: (row.lines as Row[]).map((l) => ({ ...l, price: 0 })) }
    }
    return row
  }
}
type Redact = ReturnType<typeof redactor>
const visible = (r: Redact, name: string, rows: readonly object[]) => rows.map((x) => r(name, x as Row)).filter((x): x is Row => x !== null)
export const redactState = (s: AppState, r: Redact): AppState =>
  Object.entries(tables).reduce((n, [name, spec]) => spec.set(n, visible(r, name, spec.get(s))), s)
export const redactChanges = (c: Changes, r: Redact): Changes =>
  ({ ...c, tables: Object.fromEntries(Object.entries(c.tables).map(([name, x]) => [name, { ...x, ...(x.put && { put: visible(r, name, x.put) }) }])) })
