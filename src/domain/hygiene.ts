import { log, require } from './access'
import { addDays, isDay, type Day } from './dates'
import { fail, need } from './errors'
import { findOrder } from './production'
import { canVerify } from './inspection'
import { cleanName } from './names'
import type { AppState, Command, ContractDoc, Settings, TempPoint } from './types'

export const pointLimit = (p: TempPoint) => `${p.min === null ? `${p.max}°C ба түүнээс доош` : `${p.min}…${p.max}°C`}${p.maxHumidity === null ? '' : `, чийглэг ${p.minHumidity}…${p.maxHumidity}%`}`
export const pointOk = (p: TempPoint, t: number, humidity: number | null = null) =>
  (p.min === null || t >= p.min) && t <= p.max && (p.maxHumidity === null || humidity === null || (humidity >= p.minHumidity! && humidity <= p.maxHumidity))
export const pointsOn = (s: AppState, day: Day) => s.tempPoints.filter((p) => p.since <= day && (!p.until || p.until > day))
/** Норм зөрвөл эхлээд юу хийхийг алхмаар, дараа нь хийснээ товшиж бүртгэнэ. Ноорог: эрүүл ахуйн мэргэжлийн хүн хянана. */
export interface Remedy { steps: string[]; done: string[] }
export function pointRemedy(p: TempPoint, t: number): Remedy {
  if (p.maxHumidity !== null) return { steps: ['Хаалга, агааржуулалтыг шалгана', 'Шалнаас чийг, усны гоожилтыг хайна', 'Чийг авсан, хөгцөрсөн барааг тусад нь гаргана', 'Засаад дахин хэмжинэ'], done: ['Агааржуулсан', 'Халаалтыг тохируулсан', 'Барааг шилжүүлсэн', 'Засварчин дуудсан'] }
  if (t > p.max) return { steps: ['Хаалга битүү, цахилгаан залгаатай эсэхийг шалгана', 'Барааг нормтой өөр хөргөгчид зөөнө', 'Хэр удаан дулаан байсныг мэдэхгүй мах, сүү, бэлэн хоолыг хэрэглэхгүй, эрүүл ахуйчид хэлнэ', 'Засаад дахин хэмжинэ'], done: ['Хаалгыг хаасан', 'Тохируулгыг зассан', 'Барааг өөр хөргөгчид зөөсөн', 'Барааг актласан', 'Засварчин дуудсан'] }
  return { steps: ['Хэт хүйтэн байна. Тохируулгыг шалгана', 'Хөлдсөн ногоо, өндгийг тусад нь гаргана', 'Засаад дахин хэмжинэ'], done: ['Тохируулгыг зассан', 'Гэмтсэн барааг гаргасан', 'Засварчин дуудсан'] }
}
export const dishRemedy = (cold: boolean): Remedy => (cold
  ? { steps: ['Олгохгүй, хөргөгчид буцааж хийнэ', '4°C хүртэл хөргөөд дахин хэмжинэ', 'Удаан дулаан байсан бол олгохгүй, устгана'], done: ['Дахин хөргөсөн', 'Олгохоо зогсоосон', 'Устгасан'] }
  : { steps: ['Олгохгүй, галд буцааж тавина', 'Хутгаж, бүх хэсгийг нь жигд халаана', 'Голд нь дахин хэмжинэ'], done: ['Дахин халаасан', 'Халуун хадгалагчийн хэмийг нэмсэн', 'Олгохоо зогсоосон'] })

/** Агуулахад өдөрт 2-оос доошгүй (А/406, 4-р бүлгийн 9). Хөргөгчид «тогтмол» гэсэн тул мөн 2 (санал). */
export const tempChecksPerDay = 2

export const logTemp = (pointId: string, temp: number, action: string, humidity: number | null = null): Command => (s, c) => {
  require(s, c, 'hygiene', 'edit')
  const p = need(pointsOn(s, c.today).find((x) => x.id === pointId), 'Хэмжих цэг олдсонгүй')
  if (!Number.isFinite(temp) || temp < -60 || temp > 60) fail('Хэм буруу байна')
  if (p.maxHumidity !== null && humidity === null) fail(`${p.name}: чийглэгийг бичнэ үү`)
  if (humidity !== null && (p.maxHumidity === null || !(humidity >= 0 && humidity <= 100))) fail('Чийглэг буруу байна')
  const ok = pointOk(p, temp, humidity)
  if (!ok && !action.trim()) fail(`Норм ${pointLimit(p)}. Авсан арга хэмжээг бичнэ үү`)
  const entry = { id: c.id(), at: c.now, day: c.today, pointId, temp, humidity, ok, action: action.trim() || null, by: c.userId }
  return log({ ...s, tempLogs: [...s.tempLogs, entry] }, c, `Хэм: ${p.name}, ${temp}°C${humidity === null ? '' : `, ${humidity}%`}${ok ? '' : ', НОРМООС ГАДУУР'}`)
}

export interface TempInput { pointId: string; temp: number; humidity: number | null; action: string }
/** Нэг тойрогт бүх цэгийг */
export const logTemps = (rows: readonly TempInput[]): Command => (s, c) => {
  if (!rows.length) fail('Хэм бичээгүй байна')
  return rows.reduce((n, r) => logTemp(r.pointId, r.temp, r.action, r.humidity)(n, c), s)
}

export type PointInput = Pick<TempPoint, 'name' | 'min' | 'max' | 'minHumidity' | 'maxHumidity'>
export const savePoint = (id: string | null, f: PointInput): Command => (s, c) => {
  if (!canVerify(s, c.userId)) fail('Хэмжих цэгийг эрүүл ахуйч эсвэл менежер тохируулна')
  const name = cleanName(f.name) || fail('Нэр оруулна уу')
  const inside = (x: number | null, a: number, b: number) => x === null || (Number.isFinite(x) && x >= a && x <= b)
  if (!Number.isFinite(f.max) || !inside(f.max, -60, 60) || !inside(f.min, -60, 60) || (f.min !== null && f.min >= f.max)) fail('Хэмийн хязгаарыг шалгана уу')
  if ((f.minHumidity === null) !== (f.maxHumidity === null)) fail('Чийглэгийн хоёр хязгаарыг бүгдийг нь бичнэ эсвэл хоосон орхино')
  if (!inside(f.minHumidity, 0, 100) || !inside(f.maxHumidity, 0, 100) || (f.minHumidity !== null && f.minHumidity >= f.maxHumidity!)) fail('Чийглэгийн хязгаарыг шалгана уу')
  if (pointsOn(s, c.today).some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) fail('Ийм нэртэй цэг байна')
  const old = id ? need(s.tempPoints.find((p) => p.id === id), 'Хэмжих цэг олдсонгүй') : null
  const next: TempPoint = { source: 'Өөрсдөө тогтоосон', since: c.today, until: null, ...old, ...f, name, id: id ?? c.id() }
  if (old && (old.min !== f.min || old.max !== f.max || old.minHumidity !== f.minHumidity || old.maxHumidity !== f.maxHumidity)) next.source = 'Өөрсдөө тогтоосон'
  return log({ ...s, tempPoints: old ? s.tempPoints.map((p) => (p === old ? next : p)) : [...s.tempPoints, next] }, c, `Хэмжих цэг: ${name}, ${pointLimit(next)}`)
}
/** Бүртгэл нь үлдэж, өнөөдрөөс хэмжихээ болино */
export const retirePoint = (id: string): Command => (s, c) => {
  if (!canVerify(s, c.userId)) fail('Хэмжих цэгийг эрүүл ахуйч эсвэл менежер тохируулна')
  const p = need(pointsOn(s, c.today).find((x) => x.id === id), 'Хэмжих цэг олдсонгүй')
  return log({ ...s, tempPoints: s.tempPoints.map((x) => (x === p ? { ...p, until: c.today } : x)) }, c, `Хэмжих цэг хасав: ${p.name}`)
}

/** 150 г, хоол дууссанаас хойш 3 хоног: зөрсөн заалтуудаас хатууг нь авав (А/166; А/406, 9.3; RCP 39, 7.11.3) */
export const sampleRule = { grams: 150, days: 3 }
export const takeSample = (orderId: string, grams: number): Command => (s, c) => {
  require(s, c, 'hygiene', 'edit')
  const o = findOrder(s, orderId)
  if (o.status !== 'started' && o.status !== 'done') fail('Хийж эхлээгүй хоолноос дээж авахгүй')
  if (s.samples.some((x) => x.orderId === orderId)) fail('Энэ хоолны дээж бүртгэлтэй байна')
  if (!(grams >= sampleRule.grams)) fail(`Дээж ${sampleRule.grams} г-аас доошгүй байна`)
  const x = { id: c.id(), orderId, takenDay: c.today, grams, keepUntil: addDays(c.today, sampleRule.days), discardedDay: null, by: c.userId }
  return log({ ...s, samples: [...s.samples, x] }, c, `Дээж авав: ${o.day} ${o.meal}, ${grams} г`)
}
export const discardSample = (id: string): Command => (s, c) => {
  require(s, c, 'hygiene', 'edit')
  const x = need(s.samples.find((y) => y.id === id), 'Дээж олдсонгүй')
  if (x.discardedDay) fail('Дээжийг аль хэдийн устгасан')
  if (c.today <= x.keepUntil) fail(`Дээжийг ${x.keepUntil} дуустал хадгална`)
  return log({ ...s, samples: s.samples.map((y) => (y === x ? { ...x, discardedDay: c.today } : y)) }, c, 'Дээж устгав')
}

export interface Duty { id: string; name: string; everyDays: number; perDay: number; owner: string; source: string; evidence: boolean; when?: (s: Settings) => boolean }
/** Давтамжийн эх сурвалжийг заалтын дугаараар өгөв. Хариуцагч нь санал. */
export const duties: Duty[] = [
  { id: 'clean-daily', name: 'Урсгал цэвэрлэгээ', everyDays: 1, perDay: 2, owner: 'Ээлж', source: 'А/406, 12.5', evidence: false },
  { id: 'clean-weekly', name: 'Их цэвэрлэгээ', everyDays: 7, perDay: 1, owner: 'Бүгд', source: 'А/406, 12.4', evidence: false },
  { id: 'clean-deep', name: 'Төгс цэвэрлэгээ (2–3 сар)', everyDays: 90, perDay: 1, owner: 'Менежер', source: 'А/406, 12.4', evidence: true },
  { id: 'pest', name: 'Шавж, мэрэгч устгал, гэрээт байгууллага', everyDays: 91, perDay: 1, owner: 'Менежер', source: 'А/406, 12.9', evidence: true },
  { id: 'water-central', name: 'Ундны усны шинжилгээ', everyDays: 365, perDay: 1, owner: 'Эрүүл ахуйч', source: 'А/406, 3.1.2', evidence: true, when: (x) => x.centralWater },
  { id: 'water-local', name: 'Ундны усны шинжилгээ (хэсгийн ус)', everyDays: 182, perDay: 1, owner: 'Эрүүл ахуйч', source: 'А/406, 3.1.2', evidence: true, when: (x) => !x.centralWater },
  { id: 'water-tank', name: 'Усны нөөцийн сав угаах, халдваргүйтгэх', everyDays: 7, perDay: 1, owner: 'Ээлж', source: 'А/406, 3.1.3', evidence: false, when: (x) => !x.centralWater },
  { id: 'latrine', name: 'Нүхэн жорлон, угаадасны нүх цэвэрлэх (7 хоногт 2)', everyDays: 3, perDay: 1, owner: 'Ээлж', source: 'А/406, 3.2.6', evidence: false, when: (x) => !x.centralWater },
  { id: 'review', name: 'Бүртгэл хянаж, гарын үсэг зурах (санал: 7 хоногт 1)', everyDays: 7, perDay: 1, owner: 'Эрүүл ахуйч', source: 'А/406, 10.6', evidence: false },
  { id: 'safety-training', name: 'ХАБЭА сургалт, шалгалт (жилд 2)', everyDays: 182, perDay: 1, owner: 'Менежер', source: 'ХАБЭА-н хууль, 17.4', evidence: true },
  { id: 'fire-training', name: 'Галын сургалт, дадлага (жилд 2)', everyDays: 182, perDay: 1, owner: 'Менежер', source: 'Галын үндсэн дүрэм, 2.3', evidence: true },
  { id: 'vent-yearly', name: 'Агаар сэлгэлтийн үйлчилгээ', everyDays: 365, perDay: 1, owner: 'Менежер', source: 'Галын үндсэн дүрэм, 4.14', evidence: true },
  { id: 'gas-duct', name: 'Агааржуулах суваг цэвэрлэх (хийн зуух)', everyDays: 91, perDay: 1, owner: 'Менежер', source: 'Галын үндсэн дүрэм, 4.26', evidence: true, when: (x) => x.gasStove },
  { id: 'gas-vent', name: 'Агааржуулалтын систем шалгах (хийн зуух)', everyDays: 182, perDay: 1, owner: 'Менежер', source: 'Галын үндсэн дүрэм, 4.26', evidence: true, when: (x) => x.gasStove },
]
export const saveDoc = (id: string | null, f: Omit<ContractDoc, 'id'>): Command => (s, c) => {
  require(s, c, 'hygiene', 'approve')
  const name = cleanName(f.name) || fail('Нэр оруулна уу')
  if (!isDay(f.from) || !isDay(f.to) || f.to < f.from) fail('Эхлэх, дуусах огноог шалгана уу')
  const next = { ...f, name, party: cleanName(f.party), id: id ?? c.id() }
  return log({ ...s, docs: id ? s.docs.map((d) => (d.id === id ? next : d)) : [...s.docs, next] }, c, `Гэрээ, гэрчилгээ: ${name}`)
}
export const saveSettings = (f: Omit<Settings, 'mealTimes' | 'helpPhone'>): Command => (s, c) => {
  require(s, c, 'staff', 'edit')
  if (!Number.isInteger(f.headcount) || f.headcount < 1 || f.headcount > 10000) fail('Хүний тоо 1–10,000 байна')
  if (!(f.budgetPerPortion > 0)) fail('Порцын төсөв 0-ээс их байна')
  for (const x of [f.seasoning, f.productionLoss]) if (!(x >= 0 && x <= 0.5)) fail('Хувь 0–50 хооронд байна')
  return log({ ...s, settings: { ...s.settings, ...f } }, c, 'Тохиргоо өөрчлөв')
}
