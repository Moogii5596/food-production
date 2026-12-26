// Командуудын нэгдсэн жагсаалт. Дэлгэц эндээс дуудна; сервер нэр, аргументаар нь дахин ажиллуулна.
// Серверт ирсэн аргументыг итгэхгүй: хэлбэрийг нь шалгаж, илүү талбарыг хаяна.
import { accessLabels, modules, setAccess as changeAccess, type Access, type Module } from './domain/access'
import { isDay } from './domain/dates'
import { fail } from './domain/errors'
import * as expiry from './domain/expiry'
import * as facility from './domain/facility'
import * as hygiene from './domain/hygiene'
import * as inspection from './domain/inspection'
import * as kitchen from './domain/kitchen'
import * as kitchenDay from './domain/kitchenDay'
import * as menu from './domain/menu'
import * as people from './domain/people'
import * as production from './domain/production'
import * as purchasing from './domain/purchasing'
import * as recipes from './domain/recipes'
import * as reserve from './domain/reserve'
import * as selfcheck from './domain/selfcheck'
import * as staffing from './domain/staffing'
import * as stock from './domain/stock'
import * as tasks from './domain/tasks'
import { terminationReasons, type TerminationReason } from './domain/termination'
import { docKinds, meals, serveKinds, shiftKinds, supplyGroups, type Answer, type CheckAnswer, type Command, type DocKind, type Meal, type ServeKind, type ShiftKind, type SupplyGroup, type Unit } from './domain/types'

type Check<T> = (v: unknown) => T
const bad = (): never => fail('Илгээсэн мэдээллийн хэлбэр буруу байна')
const text = (max = 200): Check<string> => (v) => (typeof v === 'string' && v.length <= max ? v : bad())
const id = text(80)
const num: Check<number> = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : bad())
const bool: Check<boolean> = (v) => (typeof v === 'boolean' ? v : bad())
const day: Check<string> = (v) => (typeof v === 'string' && isDay(v) ? v : bad())
const maybe = <T,>(c: Check<T>): Check<T | null> => (v) => (v === null ? null : c(v))
const one = <T extends string>(...options: readonly T[]): Check<T> => (v) => (options.includes(v as T) ? (v as T) : bad())
const keysOf = <T extends string>(o: Record<T, unknown>) => one(...(Object.keys(o) as T[]))
const list = <T,>(c: Check<T>, max = 300): Check<T[]> => (v) => (Array.isArray(v) && v.length <= max ? v.map(c) : bad())
const obj = <T extends object>(shape: { [K in keyof T]: Check<T[K]> }): Check<T> => (v) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return bad()
  const from = v as Record<string, unknown>
  return Object.fromEntries(Object.entries<Check<unknown>>(shape).map(([k, c]) => [k, c(Object.hasOwn(from, k) ? from[k] : undefined)])) as T
}

export interface Call { name: string; args: unknown[] }
export type NamedCommand = Command & { call: Call }
interface Entry<A extends unknown[]> { make: (...a: A) => Command; shape: { [K in keyof A]: Check<A[K]> } }
const cmd = <A extends unknown[]>(make: (...a: A) => Command, ...shape: { [K in keyof A]: Check<A[K]> }): Entry<A> => ({ make, shape })

const employee = obj<Parameters<typeof staffing.addEmployee>[0]>({
  employeeCode: text(50), lastName: text(100), firstName: text(100), positionId: id, phone: text(30), extraPhones: text(), email: text(), status: one('ACTIVE', 'INACTIVE'),
})
const lines = list(obj<stock.QtyLine>({ ingredientId: id, qty: num }))
const checks = list(obj<CheckAnswer>({ id, ok: bool }), 30)
const answers: Check<Record<number, Answer>> = (v) => {
  if (typeof v !== 'object' || v === null) return bad()
  return Object.fromEntries(selfcheck.checkQuestions.map((q) => [q.no, one<Answer>('yes', 'no', 'na')((v as Record<number, unknown>)[q.no])]))
}

const table = {
  addEmployee: cmd(staffing.addEmployee, employee),
  editEmployee: cmd(staffing.editEmployee, id, employee),
  dismissEmployee: cmd(staffing.dismissEmployee, id, obj({ date: day, reason: keysOf<TerminationReason>(terminationReasons), note: text(500) })),
  rehire: cmd(staffing.rehire, id, id, text(50)),
  putPosition: cmd(staffing.putPosition, maybe(id), text(100), bool),
  saveCerts: cmd(staffing.saveCerts, id, obj({ medical: maybe(day), tb: maybe(day), training: maybe(day) })),
  setShift: cmd(staffing.setShift, id, day, maybe(keysOf<ShiftKind>(shiftKinds))),
  recordHours: cmd(staffing.recordHours, id, num),
  setAccess: cmd(changeAccess, id, keysOf<Module>(modules), keysOf<Access>(accessLabels)),
  saveRecipeDraft: cmd(recipes.saveRecipeDraft, maybe(id), obj({
    name: text(), category: text(), serve: keysOf<ServeKind>(serveKinds), items: list(obj({ ingredientId: id, netQty: num })), method: text(5000), minutes: maybe(num), kcal: maybe(num),
  })),
  approveRecipe: cmd(recipes.approveRecipe, id),
  saveIngredient: cmd(recipes.saveIngredient, maybe(id), obj({
    name: text(), group: text(), unit: one<Unit>('г', 'мл', 'ш'), yieldRate: num, pricePerBase: num, allergens: list(text(50), 30), supplierId: maybe(id),
  })),
  saveMenuItem: cmd(menu.saveMenuItem, day, obj({ id, day, meal: one<Meal>(...meals), recipeId: id, portions: num })),
  removeMenuItem: cmd(menu.removeMenuItem, day, id),
  copyMenu: cmd(menu.copyMenu, day, num),
  approveMenu: cmd(purchasing.thenOrder(menu.approveMenu), day),
  reopenMenu: cmd(menu.reopenMenu, day),
  fillMenu: cmd(menu.fillMenu, day, list(obj({ id, day, meal: one<Meal>(...meals), recipeId: id, portions: num }), 21)),
  changePortions: cmd(purchasing.thenOrder(menu.changePortions), id, num),
  saveMealCounts: cmd(people.saveMealCounts, list(obj<people.CountInput>({ day, meal: one<Meal>(...meals), expected: maybe(num), actual: maybe(num) }), 60)),
  assignOrder: cmd(production.assignOrder, id, maybe(id)),
  startOrder: cmd(production.startOrder, id, obj({ present: list(id), missing: list(id), note: text(300) })),
  finishOrder: cmd(production.finishOrder, id, obj({ made: num, served: num, wasteReason: text() })),
  logDishTemp: cmd(production.logDishTemp, id, num, text(500), id),
  // Үлдэгдэл бууж, хэрэгцээ өсөж болох команд бүр (цэс батлах ч мөн) автомат захиалгыг шалгана
  setStockLevels: cmd(purchasing.thenOrder(stock.setStockLevels), id, obj({ min: num, max: num, supplierId: maybe(id) })),
  setReserveDays: cmd(purchasing.thenOrder(reserve.setReserveDays), list(obj<reserve.ReserveInput>({ ingredientId: id, minDays: num, maxDays: num, supplierId: maybe(id) }))),
  sendToKitchen: cmd(purchasing.thenOrder(kitchen.sendToKitchen), lines),
  writeOff: cmd(purchasing.thenOrder(stock.writeOff), id, num, text()),
  recordCount: cmd(purchasing.thenOrder(stock.recordCount), lines),
  cancelSlip: cmd(kitchen.cancelSlip, id),
  returnToStock: cmd(kitchen.returnToStock, lines),
  acceptSlip: cmd(kitchen.acceptSlip, id, maybe(lines), text(300)),
  kitchenWriteOff: cmd(kitchen.kitchenWriteOff, id, num, text()),
  countKitchen: cmd(kitchen.countKitchen, lines),
  kitchenGone: cmd(kitchen.kitchenGone, id),
  openDay: cmd(kitchenDay.openDay, checks, text(500)),
  handOver: cmd(kitchenDay.handOver, checks, text(500)),
  closeDay: cmd(kitchenDay.closeDay, checks, text(500)),
  acceptHandover: cmd(kitchen.acceptHandover, id),
  saveSupplier: cmd(purchasing.saveSupplier, maybe(id), obj({ name: text(), phone: text(50) })),
  createPurchase: cmd(purchasing.createPurchase, obj({ supplierId: id, dueDay: day, lines: list(obj({ ingredientId: id, qty: num, price: num })) })),
  approvePurchase: cmd(purchasing.approvePurchase, id, num),
  cancelPurchase: cmd(purchasing.cancelPurchase, id),
  receivePurchase: cmd(purchasing.thenOrder(purchasing.receivePurchase), id, obj({ lines: list(obj({ ingredientId: id, received: num, expiry: maybe(day), madeDay: maybe(day) })), checks, note: text(500) })),
  addSupplierDoc: cmd(purchasing.addSupplierDoc, obj<purchasing.DocInput>({ supplierId: id, purchaseId: maybe(id), kind: keysOf<DocKind>(docKinds), note: text(300), fileIds: list(id, 10), until: maybe(day) })),
  removeSupplierDoc: cmd(purchasing.removeSupplierDoc, id),
  discardExpired: cmd(purchasing.thenOrder(expiry.discardExpired), keysOf<expiry.Place>(expiry.places), id),
  payPurchase: cmd(purchasing.payPurchase, id),
  logTemps: cmd(hygiene.logTemps, list(obj<hygiene.TempInput>({ pointId: id, temp: num, humidity: maybe(num), action: text(500) }), 50)),
  savePoint: cmd(hygiene.savePoint, maybe(id), obj<hygiene.PointInput>({ name: text(100), min: maybe(num), max: num, minHumidity: maybe(num), maxHumidity: maybe(num) })),
  retirePoint: cmd(hygiene.retirePoint, id),
  checkQuality: cmd(production.checkQuality, id, bool, text(500)),
  reportViolation: cmd(inspection.reportViolation, obj<inspection.ViolationInput>({ text: text(500), ownerId: maybe(id), dueDay: day, sourceId: maybe(id) })),
  fixViolation: cmd(inspection.fixViolation, id, text(500)),
  verifyViolation: cmd(inspection.verifyViolation, id, bool, text(500)),
  checkHealth: cmd(inspection.checkHealth, list(obj<inspection.HealthInput>({ employeeId: id, ok: bool }))),
  takeSample: cmd(hygiene.takeSample, id, num),
  discardSample: cmd(hygiene.discardSample, id),
  completeDuty: cmd(tasks.completeDuty, id, text()),
  saveTask: cmd(tasks.saveTask, maybe(id), obj<tasks.TaskInput>({ name: text(100), guide: text(2000), positionId: maybe(id), employeeId: maybe(id), times: list(text(5), 8), days: list(num, 7), everyDays: num, photoIds: list(id, 6) })),
  stopTask: cmd(tasks.stopTask, id),
  doTask: cmd(tasks.doTask, id, text(5)),
  skipTask: cmd(tasks.skipTask, id, text(5), text(300)),
  saveDayPlan: cmd(tasks.saveDayPlan, obj<Record<Meal, string>>({ Өглөө: text(5), Өдөр: text(5), Орой: text(5) }), text(30)),
  saveRecipeGuide: cmd(recipes.saveRecipeGuide, id, text(300)),
  saveDoc: cmd(hygiene.saveDoc, maybe(id), obj({ name: text(), party: text(), from: day, to: day })),
  saveSettings: cmd(hygiene.saveSettings, obj({ headcount: num, budgetPerPortion: num, seasoning: num, productionLoss: num, gasStove: bool, centralWater: bool })),
  saveSelfCheck: cmd(selfcheck.saveSelfCheck, answers),
  saveEquipment: cmd(facility.saveEquipment, maybe(id), obj({ name: text(100), place: text(100), serial: text(100), serviceDays: maybe(num) })),
  retireEquipment: cmd(facility.retireEquipment, id, text()),
  reportProblem: cmd(facility.reportProblem, id, text(500), bool),
  closeRepair: cmd(facility.closeRepair, id, text(500), num),
  recordService: cmd(facility.recordService, id, text(500), num),
  saveSupply: cmd(facility.saveSupply, maybe(id), obj({ name: text(100), group: keysOf<SupplyGroup>(supplyGroups), unit: text(20), minStock: num })),
  receiveSupply: cmd(facility.receiveSupply, id, num, num),
  issueSupply: cmd(facility.issueSupply, id, num, maybe(id), text()),
  writeOffSupply: cmd(facility.writeOffSupply, id, num, text()),
  countSupply: cmd(facility.countSupply, id, num),
}
type Table = typeof table
type Commands = { [K in keyof Table]: (...args: Parameters<Table[K]['make']>) => NamedCommand }

const commands = Object.fromEntries(Object.entries(table).map(([name, entry]) =>
  [name, (...args: unknown[]) => Object.assign((entry.make as (...a: unknown[]) => Command)(...args), { call: { name, args } })])) as unknown as Commands

/** Сүлжээгүй үед утсанд түр хадгалж болох бүртгэл. Хоорондоо, бусадтай зөрчилдөхгүй, зөвхөн нэмдэг. */
export const offlineCommands = ['logTemps', 'takeSample', 'completeDuty', 'doTask', 'skipTask'] as const

/** Серверт: танихгүй нэр, буруу аргументыг хүлээж авахгүй */
export function parseCall(name: unknown, args: unknown): Command {
  if (typeof name !== 'string' || !Object.hasOwn(table, name) || !Array.isArray(args)) return bad()
  const entry = table[name as keyof Table] as unknown as Entry<unknown[]>
  if (args.length !== entry.shape.length) bad()
  return entry.make(...entry.shape.map((check, i) => check(args[i])))
}

export const {
  addEmployee, editEmployee, dismissEmployee, rehire, putPosition, saveCerts, setShift, recordHours, setAccess, saveRecipeDraft, approveRecipe, saveIngredient,
  saveMenuItem, removeMenuItem, copyMenu, approveMenu, reopenMenu, fillMenu, changePortions, saveMealCounts, assignOrder, startOrder, finishOrder, logDishTemp, setStockLevels, setReserveDays, sendToKitchen, cancelSlip, returnToStock, acceptSlip,
  kitchenWriteOff, countKitchen, kitchenGone, openDay, handOver, closeDay, acceptHandover, writeOff, recordCount,
  saveSupplier, createPurchase, approvePurchase, cancelPurchase, receivePurchase, payPurchase, addSupplierDoc, removeSupplierDoc, discardExpired, logTemps, savePoint, retirePoint, checkQuality, reportViolation, fixViolation, verifyViolation, checkHealth, takeSample, discardSample, completeDuty, saveDoc, saveTask, stopTask, doTask, skipTask, saveDayPlan, saveRecipeGuide,
  saveSettings, saveSelfCheck, saveEquipment, retireEquipment, reportProblem, closeRepair, recordService, saveSupply, receiveSupply, issueSupply, writeOffSupply, countSupply,
} = commands
