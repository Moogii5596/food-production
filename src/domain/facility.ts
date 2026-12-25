// Аж ахуй: тоног төхөөрөмж, засвар, хүнсний бус бараа. Хүнсний агуулахаас тусдаа, порцын өртөгт орохгүй.
import { log, require } from './access'
import { addDays, daysBetween, inRange, type Day } from './dates'
import { fail, need } from './errors'
import { cleanName, fullName, normalizeName, orNull } from './names'
import { supplyGroups, type AppState, type Command, type Ctx, type Equipment, type Maintenance, type Supply, type SupplyGroup, type SupplyMove } from './types'

const equipmentOf = (s: AppState, id: string) => {
  const e = need(s.equipment.find((x) => x.id === id), 'Төхөөрөмж олдсонгүй')
  if (e.retiredDay) fail('Ашиглалтаас гарсан төхөөрөмж')
  return e
}
const checkCost = (n: number) => { if (!Number.isFinite(n) || n < 0) fail('Зардлыг 0 буюу түүнээс их тоогоор бичнэ үү') }

export interface EquipmentInput { name: string; place: string; serial: string; serviceDays: number | null }
export const saveEquipment = (id: string | null, f: EquipmentInput): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const name = cleanName(f.name) || fail('Нэр оруулна уу')
  if (f.serviceDays !== null && !(Number.isInteger(f.serviceDays) && f.serviceDays >= 1 && f.serviceDays <= 3650)) fail('Үйлчилгээний давтамж 1–3650 хоног байна')
  const old = id ? equipmentOf(s, id) : null
  const next: Equipment = { id: id ?? c.id(), name, place: cleanName(f.place), serial: orNull(f.serial), serviceDays: f.serviceDays, addedDay: old?.addedDay ?? c.today, retiredDay: null }
  return log({ ...s, equipment: old ? s.equipment.map((e) => (e === old ? next : e)) : [...s.equipment, next] }, c, `Төхөөрөмж ${old ? 'зассан' : 'нэмэв'}: ${name}`)
}
/** Бүртгэл, засварын түүх үлдэнэ */
export const retireEquipment = (id: string, reason: string): Command => (s, c) => {
  require(s, c, 'facility', 'approve')
  const e = equipmentOf(s, id)
  if (!reason.trim()) fail('Шалтгаанаа бичнэ үү')
  if (openRepairs(s, id).length) fail('Нээлттэй эвдрэл байна. Эхлээд хаана уу')
  return log({ ...s, equipment: s.equipment.map((x) => (x === e ? { ...e, retiredDay: c.today } : x)) }, c, `Ашиглалтаас гаргав: ${e.name}, ${reason.trim()}`)
}

export const openRepairs = (s: AppState, equipmentId?: string) => s.maintenance.filter((m) => m.doneDay === null && (!equipmentId || m.equipmentId === equipmentId))

/** Харах эрхтэй хэн ч мэдээлнэ: эвдрэлийг хамгийн түрүүнд тогооч хардаг */
export const reportProblem = (equipmentId: string, problem: string, stopped: boolean): Command => (s, c) => {
  require(s, c, 'facility', 'view')
  const e = equipmentOf(s, equipmentId)
  if (!problem.trim()) fail('Юу болсныг бичнэ үү')
  const m: Maintenance = { id: c.id(), equipmentId, kind: 'repair', day: c.today, problem: problem.trim(), stopped, reportedBy: c.userId, doneDay: null, work: null, cost: null, doneBy: null }
  return log({ ...s, maintenance: [...s.maintenance, m] }, c, `Эвдрэл мэдээлэв: ${e.name}${stopped ? ', АЖИЛЛАХГҮЙ' : ''}`)
}
export const closeRepair = (id: string, work: string, cost: number): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const m = need(s.maintenance.find((x) => x.id === id), 'Засвар олдсонгүй')
  if (m.doneDay) fail('Аль хэдийн хаагдсан')
  if (!work.trim()) fail('Юу хийснээ бичнэ үү')
  checkCost(cost)
  const name = s.equipment.find((e) => e.id === m.equipmentId)?.name
  return log({ ...s, maintenance: s.maintenance.map((x) => (x === m ? { ...m, doneDay: c.today, work: work.trim(), cost, doneBy: c.userId } : x)) }, c, `Засвар дууссан: ${name}`)
}
export const recordService = (equipmentId: string, work: string, cost: number): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const e = equipmentOf(s, equipmentId)
  if (!work.trim()) fail('Юу хийснээ бичнэ үү')
  checkCost(cost)
  const m: Maintenance = { id: c.id(), equipmentId, kind: 'service', day: c.today, problem: '', stopped: false, reportedBy: c.userId, doneDay: c.today, work: work.trim(), cost, doneBy: c.userId }
  return log({ ...s, maintenance: [...s.maintenance, m] }, c, `Үйлчилгээ хийсэн: ${e.name}`)
}

export function equipmentStatus(s: AppState, today: Day) {
  return s.equipment.map((equipment) => {
    const open = openRepairs(s, equipment.id)
    const last = s.maintenance.reduce<Day | null>((d, m) => (m.equipmentId === equipment.id && m.kind === 'service' && m.doneDay && (!d || m.doneDay > d) ? m.doneDay : d), null)
    const next = equipment.serviceDays && !equipment.retiredDay ? addDays(last ?? equipment.addedDay, equipment.serviceDays) : null
    return { equipment, open, stopped: open.some((m) => m.stopped), last, next, daysLeft: next ? daysBetween(today, next) : null }
  }).sort((a, b) => Number(!!a.equipment.retiredDay) - Number(!!b.equipment.retiredDay) || Number(b.stopped) - Number(a.stopped) || b.open.length - a.open.length || (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999))
}

export interface SupplyInput { name: string; group: SupplyGroup; unit: string; minStock: number }
export const saveSupply = (id: string | null, f: SupplyInput): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const name = cleanName(f.name) || fail('Нэр оруулна уу')
  const unit = f.unit.trim() || fail('Нэгж оруулна уу')
  if (!(f.minStock >= 0)) fail('Доод үлдэгдэл 0 буюу түүнээс их байна')
  if (s.supplies.some((x) => x.id !== id && normalizeName(x.name) === normalizeName(name))) fail(`«${name}» бүртгэлтэй байна`)
  const old = id ? need(s.supplies.find((x) => x.id === id), 'Бараа олдсонгүй') : null
  if (old && old.unit !== unit && s.supplyMoves.some((m) => m.supplyId === id)) fail('Хөдөлгөөнтэй барааны нэгжийг солихгүй')
  const next: Supply = { id: id ?? c.id(), name, group: f.group, unit, minStock: f.minStock, price: old?.price ?? 0 }
  return log({ ...s, supplies: old ? s.supplies.map((x) => (x === old ? next : x)) : [...s.supplies, next] }, c, `Аж ахуйн бараа: ${name}`)
}

const round = (n: number) => Math.round(n * 1000) / 1000
export const supplyQty = (s: AppState, id: string) => round(s.supplyMoves.reduce((n, m) => (m.supplyId === id ? n + m.qty : n), 0))
const supplyOf = (s: AppState, id: string) => need(s.supplies.find((x) => x.id === id), 'Бараа олдсонгүй')
const checkQty = (n: number) => { if (!(Number.isFinite(n) && n > 0)) fail('Тоо хэмжээ 0-ээс их байна') }
const move = (s: AppState, c: Ctx, x: Supply, f: Pick<SupplyMove, 'type' | 'qty'> & Partial<SupplyMove>): AppState =>
  ({ ...s, supplyMoves: [...s.supplyMoves, { id: c.id(), at: c.now, day: c.today, supplyId: x.id, unitCost: x.price, employeeId: null, note: null, by: c.userId, ...f }] })
const enough = (s: AppState, x: Supply, qty: number) => {
  checkQty(qty)
  const have = supplyQty(s, x.id)
  if (qty > have) fail(`${x.name}: үлдэгдэл ${have} ${x.unit}`)
}

export const receiveSupply = (id: string, qty: number, price: number): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const x = supplyOf(s, id)
  checkQty(qty)
  if (!Number.isFinite(price) || price < 0) fail('Нэгжийн үнэ буруу байна')
  const next = { ...x, price }
  return log(move({ ...s, supplies: s.supplies.map((y) => (y === x ? next : y)) }, c, next, { type: 'receipt', qty }), c, `Аж ахуйн орлого: ${x.name}, ${qty} ${x.unit}`)
}
export const issueSupply = (id: string, qty: number, employeeId: string | null, note: string): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const x = supplyOf(s, id)
  enough(s, x, qty)
  const who = employeeId ? need(s.employees.find((e) => e.id === employeeId && e.status === 'ACTIVE'), 'Ажилтан олдсонгүй') : null
  if (!who && !note.trim()) fail('Хэнд, эсвэл хаана олгосноо бичнэ үү')
  return log(move(s, c, x, { type: 'issue', qty: -qty, employeeId, note: note.trim() || null }), c, `Аж ахуйн олголт: ${x.name}, ${qty} ${x.unit} → ${who ? fullName(who) : note.trim()}`)
}
export const writeOffSupply = (id: string, qty: number, reason: string): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const x = supplyOf(s, id)
  enough(s, x, qty)
  if (!reason.trim()) fail('Шалтгаанаа бичнэ үү')
  return log(move(s, c, x, { type: 'waste', qty: -qty, note: reason.trim() }), c, `Аж ахуйн акт: ${x.name}, ${qty} ${x.unit}, ${reason.trim()}`)
}
export const countSupply = (id: string, counted: number): Command => (s, c) => {
  require(s, c, 'facility', 'edit')
  const x = supplyOf(s, id)
  if (!Number.isFinite(counted) || counted < 0) fail('Тоолсон хэмжээ буруу байна')
  const diff = round(counted - supplyQty(s, id))
  if (!diff) fail('Үлдэгдэл таарч байна. Засах зүйл алга')
  return log(move(s, c, x, { type: 'count', qty: diff }), c, `Аж ахуйн тооллого: ${x.name}, зөрүү ${diff > 0 ? '+' : ''}${diff} ${x.unit}`)
}

export const supplyStatus = (s: AppState) => s.supplies.map((supply) => { const qty = supplyQty(s, supply.id); return { supply, qty, value: qty * supply.price, low: qty < supply.minStock } })
  .sort((a, b) => Number(b.low) - Number(a.low) || a.supply.name.localeCompare(b.supply.name, 'mn'))

/** Аж ахуйн зардал: засвар, үйлчилгээ, олгосон ба актласан бараа */
export function facilityCost(s: AppState, from: Day, to: Day) {
  const done = s.maintenance.filter((m) => m.doneDay && inRange(m.doneDay, from, to))
  const sum = (kind: Maintenance['kind']) => { const list = done.filter((m) => m.kind === kind); return { count: list.length, cost: list.reduce((n, m) => n + (m.cost ?? 0), 0) } }
  const group = new Map(s.supplies.map((x) => [x.id, x.group]))
  const used = s.supplyMoves.filter((m) => (m.type === 'issue' || m.type === 'waste') && inRange(m.day, from, to))
  const rows = [
    { name: 'Засвар', ...sum('repair') }, { name: 'Төлөвлөгөөт үйлчилгээ', ...sum('service') },
    ...(Object.keys(supplyGroups) as SupplyGroup[]).map((g) => { const list = used.filter((m) => group.get(m.supplyId) === g); return { name: supplyGroups[g], count: list.length, cost: list.reduce((n, m) => n - m.qty * m.unitCost, 0) } }),
  ]
  return { rows, total: rows.reduce((n, r) => n + r.cost, 0) }
}
