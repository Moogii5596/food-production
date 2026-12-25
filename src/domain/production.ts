import { can, log, require } from './access'
import { timeUb } from './dates'
import { fail, need, nonNegative } from './errors'
import { healthOf } from './inspection'
import { requireOpen } from './kitchenDay'
import { kitchenLine, takeForOrder, useNorm, type StartInput } from './kitchen'
import { expiredQty, tiny } from './stock'
import { shiftKinds, type AppState, type Command, type Ctx, type DishTemp, type ProductionOrder, type QualityCheck, type ServeKind } from './types'

/** Олгох хэм. Эх: MNS 4946:2019, 11.4; А/406, 8.3, 8.4. Зөрсөн газар хатууг нь авав. */
export const serveLimits: Record<ServeKind, { min?: number; max?: number; text: string }> = {
  soup: { min: 75, text: '75°C-аас доошгүй' },
  hot: { min: 65, text: '65°C-аас доошгүй' },
  cold: { max: 4, text: '4°C-аас ихгүй' },
}
export const tempOk = (kind: ServeKind, t: number) => {
  const { min, max } = serveLimits[kind]
  return (min === undefined || t >= min) && (max === undefined || t <= max)
}
export const dishTempsOf = (s: AppState, orderId: string) => s.dishTemps.filter((x) => x.orderId === orderId)
/** Бичихдээ алдсаныг барина: ийм олон порц бодитоор гарахгүй */
export const maxMadeTimes = 2
export const wasteReasons = ['Илүү хийсэн', 'Хүн цөөн ирсэн', 'Чанар шаардлага хангаагүй', 'Түлэгдсэн, гэмтсэн', 'Бусад']

export const recipeOf = (s: AppState, o: Pick<ProductionOrder, 'recipeId' | 'version'>) =>
  need(s.recipes.find((r) => r.id === o.recipeId && r.version === o.version), 'Картын хувилбар олдсонгүй')
export const findOrder = (s: AppState, id: string) => need(s.orders.find((o) => o.id === id), 'Даалгавар олдсонгүй')
export const putOrder = (s: AppState, o: ProductionOrder): AppState => ({ ...s, orders: s.orders.map((x) => (x.id === o.id ? o : x)) })
const label = (s: AppState, o: ProductionOrder) => `${o.day} ${o.meal}, ${recipeOf(s, o).name}`

/** Тогооч зөвхөн өөрийн даалгаврыг эхлүүлж, дуусгана */
const isCook = (s: AppState, c: Pick<Ctx, 'userId'>) => s.employees.find((e) => e.id === c.userId)?.positionId === 'cook'
export const isOwn = (s: AppState, c: Pick<Ctx, 'userId'>, o: ProductionOrder) => !isCook(s, c) || o.assigneeId === c.userId
function requireOwn(s: AppState, c: Ctx, o: ProductionOrder) {
  require(s, c, 'production', 'edit')
  if (!isOwn(s, c, o)) fail('Тогооч зөвхөн өөрт оноосон даалгаврыг гүйцэтгэнэ')
}

export const assignOrder = (id: string, employeeId: string | null): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  if (isCook(s, c)) fail('Хариуцагчийг ээлжийн ахлах эсвэл ахлах тогооч онооно')
  const o = findOrder(s, id)
  if (o.status === 'done' || o.status === 'cancelled') fail('Дууссан даалгаврыг өөрчлөхгүй')
  if (o.status === 'started' && o.assigneeId === c.userId && employeeId !== c.userId) fail('Хийж байгаа хоолоо өөрөө шилжүүлэхгүй. Өөр ахлах шилжүүлнэ')
  if (employeeId && !can(s, employeeId, 'production', 'edit')) fail('Энэ ажилтан үйлдвэрлэлд ажиллах эрхгүй')
  return log(putOrder(s, { ...o, assigneeId: employeeId }), c, `Даалгавар ${label(s, o)}: хариуцагч ${employeeId ? 'оноов' : 'хасав'}`)
}
export const startOrder = (id: string, f: StartInput): Command => (s, c) => {
  const o = findOrder(s, id)
  requireOwn(s, c, o)
  if (o.status !== 'planned') fail('Даалгавар аль хэдийн эхэлсэн эсвэл дууссан')
  if (!o.assigneeId) fail('Эхлээд хариуцагч онооно уу')
  if (o.day > c.today) fail('Ирээдүйн даалгаврыг эхлүүлэхгүй')
  const health = healthOf(s, c.today)
  if (health.get(c.userId)?.ok === false) fail('Өнөөдрийн үзлэгээр ажиллахгүй гэсэн тул хоол эхлүүлэхгүй')
  if (health.get(o.assigneeId!)?.ok === false) fail('Хариуцагч өнөөдөр ажиллахгүй. Өөр хүнд онооно уу')
  requireOpen(s, c.today, o.day)
  const old = o.norm.find((n) => expiredQty(kitchenLine(s, n.ingredientId), c.today) > tiny(s.ingredients.find((i) => i.id === n.ingredientId)!.unit))
  if (old) fail(`«${s.ingredients.find((i) => i.id === old.ingredientId)!.name}»: гал тогоонд хугацаа дууссан бараа байна. Эхлээд актална уу`)
  const { moves, shortages, shortNote } = takeForOrder(s, c, o, f)
  return log(putOrder({ ...s, kitchenMoves: [...s.kitchenMoves, ...moves] }, { ...o, status: 'started', shortages, shortNote }), c,
    `Даалгавар ${label(s, o)}: эхлэв${shortages.length ? `, ${shortages.length} орц дутуу: ${shortNote}` : ''}`)
}
export const qualityOf = (s: AppState, orderId: string) => s.qualityChecks.filter((x) => x.orderId === orderId).at(-1) ?? null
/** 9.2-т «ерөнхий (ахлах) тогооч» гэсэн. Ээлжийн ахлахыг оруулсан нь манай сонголт. */
export const canTaste = (s: AppState, userId: string) => can(s, userId, 'production', 'edit') && s.employees.find((e) => e.id === userId)?.positionId !== 'cook'
/** Одоогийн хариуцагч, эсвэл эхлүүлж орцыг нь авсан хүн. Хариуцагчийг дараа нь сольсон ч хэвээр. */
export const cooked = (s: AppState, o: ProductionOrder, userId: string) =>
  o.assigneeId === userId || s.kitchenMoves.some((m) => m.orderId === o.id && m.type === 'use' && m.by === userId)
/** Яг одоо ээлжинд байгаа, энэ хоолыг хийгээгүй өөр ахлах байгаа эсэх. Ээлж бүртгээгүй бол байхгүйд тооцно. */
function otherTaster(s: AppState, c: Pick<Ctx, 'userId' | 'today' | 'now'>, o: ProductionOrder) {
  const hour = Number(timeUb(c.now).slice(11, 13)), health = healthOf(s, c.today)
  return s.shifts.some((x) => {
    const { start, hours } = shiftKinds[x.kind]
    // Ээлж дотор 1 цагийн завсарлагатай
    return x.day === c.today && hour >= start && hour < start + hours + 1 && x.employeeId !== c.userId
      && canTaste(s, x.employeeId) && !cooked(s, o, x.employeeId) && health.get(x.employeeId)?.ok !== false
  })
}
/** Олгохын өмнө амт, үнэр, өнгө, үзэмжийг шалгаж зөвшөөрнө. Эх: А/406, 9.2 */
export const checkQuality = (id: string, ok: boolean, note: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const o = findOrder(s, id)
  if (o.status !== 'started' && o.status !== 'done') fail('Хийж эхлээгүй хоолыг шалгахгүй')
  if (!canTaste(s, c.userId)) fail('Чанарыг ахлах шалгана')
  if (cooked(s, o, c.userId) && otherTaster(s, c, o)) fail('Ээлжинд өөр ахлах байгаа тул өөрөө зөвшөөрөхгүй. Тэр хүн амсана')
  if (!ok && !note.trim()) fail('Юу болохгүй байгааг бичнэ үү')
  const x: QualityCheck = { id: c.id(), at: c.now, day: c.today, orderId: id, ok, note: note.trim() || null, by: c.userId }
  return log({ ...s, qualityChecks: [...s.qualityChecks, x] }, c, `Чанарын шалгалт ${label(s, o)}: ${ok ? 'зөвшөөрөв' : `зөвшөөрөөгүй, ${note.trim()}`}`)
}
/** Олгох үеийн гүний хэм, термометрийн зурагтай. Эх: А/406, 8.3, 8.4, 10.1 */
export const logDishTemp = (id: string, temp: number, action: string, photoId: string): Command => (s, c) => {
  require(s, c, 'production', 'edit')
  const o = findOrder(s, id), kind = recipeOf(s, o).serve
  if (o.status !== 'started') fail('Хийж байгаа хоолны хэмийг л бүртгэнэ')
  if (qualityOf(s, id)?.ok === false) fail('Чанарын шалгалтаар зөвшөөрөөгүй хоолыг олгохгүй. Дахин шалгуулна уу')
  if (!Number.isFinite(temp) || temp < -10 || temp > 120) fail('Хэм буруу байна')
  const ok = tempOk(kind, temp)
  if (!ok && !action.trim()) fail(`Норм ${serveLimits[kind].text}. Авсан арга хэмжээг бичнэ үү`)
  if (!photoId) fail('Термометрийн зургийг дарж оруулна уу')
  const x: DishTemp = { id: c.id(), at: c.now, day: c.today, orderId: id, temp, ok, action: action.trim() || null, photoId, by: c.userId }
  return log({ ...s, dishTemps: [...s.dishTemps, x] }, c, `Хоолны хэм ${label(s, o)}: ${temp}°C${ok ? '' : ', НОРМООС ГАДУУР'}`)
}
export interface FinishInput { made: number; served: number; wasteReason: string }
/** Хийсэн − гарсан = хаясан. Халуун хоолны үлдэгдлийг хонуулахгүй (А/406, 8.8). Олгосон бол хэм хэмжсэн байна. */
export const finishOrder = (id: string, f: FinishInput): Command => (s, c) => {
  const o = findOrder(s, id)
  requireOwn(s, c, o)
  if (o.status !== 'started') fail('Эхлээгүй даалгаврыг дуусгахгүй')
  nonNegative(f.made, 'Хийсэн порц'); nonNegative(f.served, 'Гарсан порц')
  if (!Number.isInteger(f.made) || !Number.isInteger(f.served)) fail('Порц бүхэл тоо байна')
  if (f.served > f.made) fail('Гарсан порц хийснээс их байж болохгүй')
  if (f.made > o.portions * maxMadeTimes) fail(`Хийсэн порцыг шалгана уу: төлөвлөсөн ${o.portions} порцоос ${maxMadeTimes} дахин их байна`)
  const waste = f.made - f.served, quality = qualityOf(s, id)
  if (f.served > 0 && !quality) fail('Чанарыг шалгаагүй хоолыг олгохгүй. Эхлээд ахлахаар амсуулна уу')
  if (f.served > 0 && !quality?.ok) fail('Чанарын шалгалтаар зөвшөөрөөгүй хоолыг олгохгүй. Дахин шалгуулна уу')
  if (waste > 0 && !f.wasteReason) fail(`${waste} порц хаягдсан шалтгааныг сонгоно уу`)
  const measured = dishTempsOf(s, id), temps = measured.map((x) => x.temp)
  if (f.served > 0 && !temps.length) fail('Олгох үеийн хэмийг хэмжиж бүртгэнэ үү')
  const worst = recipeOf(s, o).serve === 'cold' ? Math.max(...temps) : Math.min(...temps)
  const next: ProductionOrder = {
    ...o, status: 'done', made: f.made, served: f.served, wasteReason: waste ? f.wasteReason : null,
    serveTemp: temps.length ? worst : null, tempAction: measured.filter((x) => !x.ok).map((x) => x.action).join('. ') || null, doneBy: c.userId,
  }
  const fix = useNorm(s, c, o, f.made - o.portions)
  return log(putOrder(fix.length ? { ...s, kitchenMoves: [...s.kitchenMoves, ...fix] } : s, next), c, `Даалгавар ${label(s, o)}: дуусав, хийсэн ${f.made}, гарсан ${f.served}`)
}
