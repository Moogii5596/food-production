// Ажлын хуваарь. Хууль юуг, ямар давтамжаас цөөнгүй хийхийг; менежер хэзээ, хэн, яаж хийхийг тогтооно.
// Ажилтан бүртгэлээ хийхэд ажил өөрөө «болсон» болно: хоёр удаа тэмдэглэхгүй.
import { can, log, moduleKeys, rank, require, type Access, type Module } from './access'
import { addDays, daysBetween, timeUb, weekday, weekStart, type Day } from './dates'
import { fail, need } from './errors'
import { expiryRows } from './expiry'
import { equipmentStatus } from './facility'
import { duties, pointsOn, type Duty } from './hygiene'
import { canVerify, healthOf, violationState } from './inspection'
import { countEveryDays, fullCounts, kitchenNeed, openHandover } from './kitchen'
import { cleanName } from './names'
import { compactPhone, invalidPhones } from './phones'
import { canTaste, dishTempsOf, qualityOf, recipeOf } from './production'
import { meals, shiftKinds, type AppState, type Command, type Meal, type ProductionOrder, type TaskPlan } from './types'

export const defaultMealTimes: Record<Meal, string> = { Өглөө: '07:00', Өдөр: '12:00', Орой: '18:00' }
export const mealTime = (s: AppState, meal: Meal) => s.settings.mealTimes?.[meal] ?? defaultMealTimes[meal]
export const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const clock = (n: number) => { const m = Math.min(1439, Math.max(0, n)); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
export const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
export interface Now { today: Day; time: string }
export const nowOf = (iso: string): Now => ({ today: timeUb(iso).slice(0, 10), time: timeUb(iso).slice(11, 16) })

export const taskGroups = ['Гал тогоо', 'Эрүүл ахуй', 'Агуулах', 'Аж ахуй', 'Удирдлага', 'Дотоод ажил'] as const
export type TaskGroup = (typeof taskGroups)[number]
/** `count`: бүртгэлээс тоолно. `duty`: «Хийлээ» дарна. `event`: зөвхөн хийх зүйл гарсан үед харагдана. */
export interface BaseTask {
  id: string; name: string; group: TaskGroup; kind: 'count' | 'duty' | 'event'
  /** Хуулийн заалт. null = апп-ын ажлын урсгал */
  source: string | null
  /** Унтрааж болохгүй */
  required: boolean
  perDay: number
  /** Хамгийн ихдээ хэдэн хоног завсарлаж болох. null = менежер шийднэ */
  maxGap: number | null
  everyDays: number
  times: string[]; positionId: string; guide: string
  module?: Module; level?: Access; href?: string; evidence?: boolean
  applies?: (s: AppState, day: Day) => boolean
  done?: (s: AppState, day: Day) => number
  pending?: (s: AppState, today: Day) => string | null
  time?: (s: AppState, today: Day) => string
  /** Яг хийх зүйл рүү нь шууд */
  link?: (s: AppState, today: Day) => string
}
const some = (list: readonly unknown[], text: string) => (list.length ? `${list.length} ${text}` : null)
const cooking = (s: AppState, day: Day) => s.kitchenDays.some((x) => x.day === day) || s.orders.some((o) => o.day === day && o.status !== 'cancelled')
const unsampled = (s: AppState, today: Day) => { const got = new Set(s.samples.map((x) => x.orderId)); return s.orders.filter((o) => o.status === 'done' && o.day >= addDays(today, -1) && !got.has(o.id)) }
const untasted = (s: AppState) => s.orders.filter((o) => o.status === 'started' && !qualityOf(s, o.id)?.ok)
const sinceCount = (last: Day | undefined, first: Day | undefined, today: Day) => (last ?? first ? daysBetween((last ?? first)!, today) : 0)

type Draft = Omit<BaseTask, 'perDay' | 'maxGap' | 'everyDays'> & Partial<Pick<BaseTask, 'perDay' | 'maxGap' | 'everyDays'>>
const task = (t: Draft): BaseTask => ({ perDay: 1, maxGap: 1, everyDays: 1, ...t })
const event = (t: Omit<Draft, 'kind'>) => task({ ...t, kind: 'event' })

/** Үүргийн заавар, анхны цаг. Заавар нь ноорог: эрүүл ахуйн мэргэжлийн хүнээр хянуулна. */
const dutySetup: Record<string, [times: string[], positionId: string, guide: string]> = {
  'clean-daily': [['14:00', '20:00'], 'shift-lead', 'Ил байгаа хоол, хүнсийг хааж, холдуулна\nГадаргуу дээрх үлдэгдлийг арчиж хаяна\nУгаалгын бодистой усаар угаана\nЦэвэр усаар зайлна\nХалдваргүйтгэх бодисыг шошгон дээрх найрлага, хугацаагаар түрхэнэ\nШалыг дотроос гарц руу угаана, хогийг гаргана'],
  'clean-weekly': [['15:00'], 'shift-lead', 'Хөргөгчийг суллаж, тавиур бүрийг угаана\nЗуух, агааржуулалтын тор, шүүлтүүрийг тосноос цэвэрлэнэ\nХана, хаалга, гэрлийн унтраалгыг арчина\nТоног төхөөрөмжийн ар, доод талыг цэвэрлэнэ\nУгааж, зайлж, халдваргүйтгэнэ'],
  'clean-deep': [['10:00'], 'production-manager', 'Хоол хийхгүй өдрийг сонгоно\nХүнсийг бүгдийг гаргаж, битүү хадгална\nТааз, хана, агааржуулалт, тоног төхөөрөмжийн ард хүртэл цэвэрлэнэ\nАктын дугаараа бичнэ'],
  pest: [['10:00'], 'production-manager', 'Гэрээт байгууллагаа дуудна\nХүнс, сав суулгыг хааж, холдуулна\nДууссаны дараа гадаргууг угаана\nАктын дугаарыг бичнэ'],
  'water-central': [['10:00'], 'hygiene-officer', 'Лабораторид дээж өгөх цаг авна\nЛабораторийн өгсөн саванд, зааврынх нь дагуу дээж авна\nДүгнэлтийн дугаарыг бичнэ'],
  'water-local': [['10:00'], 'hygiene-officer', 'Лабораторид дээж өгөх цаг авна\nЛабораторийн өгсөн саванд, зааврынх нь дагуу дээж авна\nДүгнэлтийн дугаарыг бичнэ'],
  'water-tank': [['15:00'], 'shift-lead', 'Савны усыг бүрэн юүлнэ\nДотор талыг сойздож угаана\nХалдваргүйтгэх бодисыг шошгоных нь дагуу хэрэглэнэ\nЦэвэр усаар сайтар зайлж, дахин дүүргэнэ'],
  latrine: [['16:00'], 'shift-lead', 'Тусдаа бээлий, хувцас, багаж хэрэглэнэ\nЦэвэрлэж, халдваргүйтгэнэ\nГараа савантай угааж, хувцсаа сольсны дараа гал тогоонд орно'],
  review: [['16:00'], 'hygiene-officer', '«Эрүүл ахуй → Бүртгэл» хэсгийг нээнэ\nХоосон үлдсэн, нормоос гадуур бичилтийг шалгана\nХэвлээд гарын үсэг зурна'],
  'safety-training': [['10:00'], 'production-manager', 'Бүх ажилтныг хамруулна\nИрсэн хүнээр гарын үсэг зуруулна\nПротоколын дугаарыг бичнэ'],
  'fire-training': [['10:00'], 'production-manager', 'Гарц, гал унтраагуурын байрлалыг үзүүлнэ\nДадлага хийнэ\nИрсэн хүнээр гарын үсэг зуруулж, протоколын дугаарыг бичнэ'],
  'vent-yearly': [['10:00'], 'production-manager', 'Мэргэжлийн байгууллагаар үйлчилгээ хийлгэнэ\nАктын дугаарыг бичнэ'],
  'gas-duct': [['10:00'], 'production-manager', 'Хийг хаасныг шалгана\nСуваг, шүүлтүүрийг тосноос цэвэрлүүлнэ\nАктын дугаарыг бичнэ'],
  'gas-vent': [['10:00'], 'production-manager', 'Мэргэжлийн байгууллагаар шалгуулна\nАктын дугаарыг бичнэ'],
}
const dutyTask = (d: Duty): BaseTask => {
  const [times, positionId, guide] = dutySetup[d.id]!
  // «7 хоногт 2» бол гараг сонгоход хамгийн хол зай нь 4 хоног. Бүртгэл хянах давтамжийг хууль тоогоор заагаагүй.
  return task({
    id: d.id, name: d.name, group: d.id.startsWith('clean') || d.id === 'latrine' || d.id.startsWith('water') || d.id === 'review' || d.id === 'pest' ? 'Эрүүл ахуй' : 'Аж ахуй', kind: 'duty', source: d.source, required: true,
    perDay: d.perDay, everyDays: d.everyDays, maxGap: d.id === 'latrine' ? 4 : d.id === 'review' ? null : d.everyDays, times, positionId, guide, evidence: d.evidence,
    applies: (s) => !d.when || d.when(s.settings),
  })
}

export const baseTasks: BaseTask[] = [
  event({ id: 'assign', name: 'Өнөөдрийн хоолонд тогооч оноох', group: 'Гал тогоо', source: null, required: true, times: ['06:00'], positionId: 'shift-lead', module: 'production', href: '#production',
    guide: 'Хоол бүрийн «Хариуцагч»-аас өнөөдөр ажиллах тогоочийг сонгоно', pending: (s, d) => some(s.orders.filter((o) => o.day === d && o.status === 'planned' && !o.assigneeId), 'хоол хариуцагчгүй') }),
  event({ id: 'accept', name: 'Агуулахаас ирсэн барааг хүлээж авах', group: 'Гал тогоо', source: null, required: true, times: ['06:15'], positionId: 'shift-lead', module: 'production', href: '#kitchen',
    guide: 'Бараа бүрийг жинлэж, жагсаалттай тулгана\nТаарвал «Хүлээж авах» дарна\nЗөрвөл ирсэн хэмжээг нь бичнэ', pending: (s) => some(s.kitchenSlips.filter((x) => x.status === 'sent').flatMap((x) => x.lines), 'бараа ирсэн') }),
  task({ id: 'open', name: 'Гал тогооны өдрийг нээх', group: 'Гал тогоо', kind: 'count', source: null, required: true, times: ['06:30'], positionId: 'shift-lead', module: 'production', href: '#kitchen',
    guide: 'Ажилчид, хөргөгч, гадаргуу, термометр, зуухыг өөрийн нүдээр шалгана\nАсуулт бүрд үнэнээр хариулна\n«Үгүй» байвал юу хийснээ бичнэ', applies: cooking, done: (s, d) => Number(s.kitchenDays.some((x) => x.day === d)) }),
  event({ id: 'taste', name: 'Хоолыг амсаж, олгохыг зөвшөөрөх', group: 'Гал тогоо', source: 'А/406, 9.2', required: true, times: ['11:30'], positionId: 'shift-lead', module: 'production', href: '#production',
    guide: 'Цэвэр халбагаар амсана, халбагаа тогоонд буцааж дүрэхгүй\nАмт, үнэр, өнгө, үзэмжийг шалгана\nБолохгүй бол «Зөвшөөрөхгүй» дарж шалтгаанаа бичнэ', pending: (s) => some(untasted(s), 'хоол хүлээж байна'),
    time: (s) => clock(Math.min(...untasted(s).map((o) => minutesOf(mealTime(s, o.meal)))) - 30), link: (s) => `#production-${untasted(s)[0]!.id}` }),
  event({ id: 'handover', name: 'Өмнөх ээлжээс хүлээж авах', group: 'Гал тогоо', source: null, required: true, times: ['13:00'], positionId: 'shift-lead', module: 'production', href: '#kitchen',
    guide: 'Хийж байгаа хоол, дутуу зүйл, эвдрэлийг асууж, үлдээсэн тэмдэглэлийг уншина', pending: (s) => (openHandover(s) ? 'Ээлж хүлээлгэсэн байна' : null) }),
  event({ id: 'expiry-kitchen', name: 'Гал тогооны хугацаа дууссан барааг актлах', group: 'Гал тогоо', source: null, required: true, times: ['06:20'], positionId: 'shift-lead', module: 'production', href: '#kitchen-stock',
    guide: 'Дууссан барааг тусад нь гаргана. Хоолонд хэрэглэхгүй\n«Актлах» дарна\nБусад бараатай холихгүйгээр хаяна', pending: (s, d) => some(expiryRows(s, d).filter((x) => x.place === 'kitchen' && x.left !== null && x.left < 0), 'бараа') }),
  task({ id: 'close', name: 'Гал тогооны өдрийг хаах', group: 'Гал тогоо', kind: 'count', source: null, required: true, times: ['20:30'], positionId: 'shift-lead', module: 'production', href: '#kitchen',
    guide: 'Бүх хоол дууссан эсэхийг шалгана\nҮлдсэн халуун хоолыг хонуулахгүй\nЗуух, хий, усыг хаасныг өөрөө үзнэ', applies: cooking, done: (s, d) => Number(s.kitchenDays.some((x) => x.day === d) && s.kitchenDays.every((x) => x.day !== d || !!x.closedAt)) }),
  event({ id: 'kitchen-count', name: 'Гал тогооны үлдэгдлийг тоолох', group: 'Гал тогоо', source: null, required: false, times: ['15:00'], positionId: 'shift-lead', module: 'production', href: '#kitchen-count',
    guide: 'Бараа бүрийг жинлэж, тоог нь бичнэ\nЗөрсөн бол дахин нэг жинлэнэ', pending: (s, d) => { const n = sinceCount(fullCounts(s).at(-1)?.day, s.kitchenMoves[0]?.day, d); return n >= countEveryDays ? `${n} хоног тоолоогүй` : null } }),

  task({ id: 'health', name: 'Ажилчдын өдрийн үзлэг', group: 'Эрүүл ахуй', kind: 'count', source: 'А/406, 10.1', required: true, times: ['06:15'], positionId: 'hygiene-officer', module: 'hygiene', href: '#hygiene',
    guide: 'Халуурсан, гүйлгэсэн, бөөлжсөн эсэхийг асууна\nГар, хумс, хувцас, малгайг харна. Цаг, бөгж тайлуулна\nШинж тэмдэгтэй бол «Ажиллахгүй» дарж, гал тогоонд оруулахгүй', applies: cooking, done: (s, d) => Number(healthOf(s, d).size > 0) }),
  task({ id: 'temps', name: 'Хөргөгч, агуулахын хэм бүртгэх', group: 'Эрүүл ахуй', kind: 'count', source: 'А/406, 4-р бүлгийн 9', required: true, perDay: 2, times: ['08:00', '17:00'], positionId: 'hygiene-officer', module: 'hygiene', href: '#hygiene',
    guide: 'Цэг бүрийн термометрийг уншиж, тоог бичнэ\nУлаан болбол дэлгэц дээр гарсан алхмыг дагана\nНэг удаад бүх цэгийг бичнэ', applies: (s, d) => pointsOn(s, d).length > 0,
    done: (s, d) => { const n = new Map<string, number>(); for (const l of s.tempLogs) if (l.day === d) n.set(l.pointId, (n.get(l.pointId) ?? 0) + 1); return Math.min(...pointsOn(s, d).map((p) => n.get(p.id) ?? 0)) } }),
  event({ id: 'samples', name: 'Хоолны дээж авах', group: 'Эрүүл ахуй', source: 'А/406, 9.3', required: true, times: ['12:30'], positionId: 'shift-lead', module: 'hygiene', href: '#hygiene-samples',
    guide: 'Цэвэр, таглаатай саванд 150 г-аас доошгүй хийнэ\nХоолны нэр, өдөр, цагийг шошголно\nДээжийн хөргөгчинд 0–4°C-т тавина', pending: (s, d) => some(unsampled(s, d), 'хоолноос') }),
  event({ id: 'old-samples', name: 'Хугацаа болсон дээжийг устгах', group: 'Эрүүл ахуй', source: null, required: true, times: ['09:00'], positionId: 'hygiene-officer', module: 'hygiene', href: '#hygiene-samples',
    guide: 'Жагсаалтад гарсан дээжийг л устгана\nСавыг угааж, халдваргүйтгэнэ', pending: (s, d) => some(s.samples.filter((x) => !x.discardedDay && x.keepUntil < d), 'дээж') }),
  event({ id: 'verify', name: 'Зассан зөрчлийг шалгаж хаах', group: 'Эрүүл ахуй', source: null, required: true, times: ['11:00'], positionId: 'hygiene-officer', module: 'hygiene', level: 'approve', href: '#hygiene-violations',
    guide: 'Газар дээр нь очиж үзнэ\nҮнэхээр зассан бол хаана, дутуу бол буцаана', pending: (s) => some(s.violations.filter((x) => violationState(x) === 'fixed'), 'зөрчил') }),
  ...duties.map(dutyTask),

  event({ id: 'expiry-stock', name: 'Агуулахын хугацаа дууссан барааг актлах', group: 'Агуулах', source: null, required: true, times: ['08:30'], positionId: 'storekeeper', module: 'stock', href: '#stock-expiry',
    guide: 'Дууссан барааг тавиураас гаргаж, тусад нь тавина\nАпп-д «Актлах» дарна\nГал тогоонд олгохгүй', pending: (s, d) => some(expiryRows(s, d).filter((x) => x.place === 'stock' && x.left !== null && x.left < 0), 'бараа') }),
  event({ id: 'give', name: 'Гал тогоонд бараа олгох', group: 'Агуулах', source: null, required: true, times: ['06:00'], positionId: 'storekeeper', module: 'stock', href: '#stock-give',
    guide: 'Жагсаалтад гарсан хэмжээгээр жинлэнэ\nДуусах хугацаа нь ойрыг түрүүлж авна\n«Олгох» дарж, гал тогоонд хүргэнэ', pending: (s, d) => some(kitchenNeed(s, d, d).filter((x) => x.give), 'бараа') }),
  event({ id: 'receive', name: 'Ирсэн барааг шалгаж хүлээж авах', group: 'Агуулах', source: 'А/406, 7.4', required: true, times: ['09:00'], positionId: 'storekeeper', module: 'stock', href: '#stock-purchases',
    guide: 'Машины цэвэр байдал, хөргөлтийг харна\nСав баглаа, шошго, дуусах хугацаа, өнгө, үнэрийг шалгана\nЖинлэж, ирсэн хэмжээг нь бичнэ\nЧанаргүйг агуулахад оруулахгүй, буцаана\nМах, сүү, хөлдүүг түрүүлж хөргөгчид хийнэ', pending: (s, d) => some(s.purchases.filter((p) => p.status === 'approved' && p.dueDay <= d), 'захиалга ирэх ёстой') }),
  event({ id: 'stock-count', name: 'Агуулахыг тоолох', group: 'Агуулах', source: null, required: false, times: ['15:00'], positionId: 'storekeeper', module: 'stock', href: '#stock-count',
    guide: 'Тавиур тавиураар нь жинлэж, тоог нь бичнэ\nЗөрсөн бол дахин нэг жинлэнэ', pending: (s, d) => { const n = sinceCount(s.counts.at(-1)?.day, s.moves[0]?.day, d); return n >= countEveryDays ? `${n} хоног тоолоогүй` : null } }),

  event({ id: 'service', name: 'Тоног төхөөрөмжийн үйлчилгээ', group: 'Аж ахуй', source: null, required: false, times: ['14:00'], positionId: 'storekeeper', module: 'facility', href: '#facility',
    guide: 'Үйлчилгээ хийлгэж, хийсэн ажлыг бичнэ', pending: (s, d) => some(equipmentStatus(s, d).filter((x) => x.daysLeft !== null && x.daysLeft <= 0), 'төхөөрөмж') }),

  event({ id: 'approve-purchases', name: 'Захиалга батлах', group: 'Удирдлага', source: null, required: true, times: ['10:00'], positionId: 'production-manager', module: 'stock', level: 'approve', href: '#stock-purchases',
    guide: 'Хэмжээ, үнийг шалгаад батална', pending: (s) => some(s.purchases.filter((p) => p.status === 'draft'), 'захиалга') }),
  event({ id: 'approve-menu', name: 'Цэс батлах', group: 'Удирдлага', source: null, required: true, times: ['11:00'], positionId: 'production-manager', module: 'menu', level: 'approve', href: '#menu',
    guide: 'Өртөг, порцын тоог шалгаад батална', pending: (s, d) => some(s.menus.filter((m) => m.status === 'draft' && m.items.length && addDays(m.weekStart, 6) >= d), 'долоо хоног') }),
  event({ id: 'next-menu', name: 'Ирэх 7 хоногийн цэс бэлтгэх', group: 'Удирдлага', source: null, required: false, times: ['14:00'], positionId: 'head-chef', module: 'menu', href: '#menu', link: (_, d) => `#menu-${addDays(weekStart(d), 7)}`,
    guide: 'Ирэх долоо хоногийг нээж, «Ухаалаг санал»-аар бөглөнө\nПорцын тоог шалгана\nМенежерт батлуулна', pending: (s, d) => { const next = addDays(weekStart(d), 7); return weekday(d) >= 2 && !s.menus.some((m) => m.weekStart === next && m.items.length) ? 'Цэс хоосон байна' : null } }),
  event({ id: 'approve-recipes', name: 'Шинэ карт батлах', group: 'Удирдлага', source: null, required: true, times: ['15:00'], positionId: 'head-chef', module: 'recipes', level: 'approve', href: '#recipes-drafts',
    guide: 'Орц, гарц, хийх аргыг шалгана\nЖигнэж туршсан бол батална', pending: (s) => some(s.recipes.filter((r) => r.status === 'draft'), 'карт') }),
  event({ id: 'pay', name: 'Нийлүүлэгчийн төлбөр', group: 'Удирдлага', source: null, required: false, times: ['14:00'], positionId: 'accountant', module: 'payment', level: 'approve', href: '#stock-purchases',
    guide: 'Хүлээж авсан хэмжээгээр төлж, «Төлсөн» гэж тэмдэглэнэ', pending: (s) => some(s.purchases.filter((p) => p.status === 'received'), 'захиалга') }),
]
const baseOf = new Map(baseTasks.map((t) => [t.id, t]))

/** Суурь ажил + менежерийн тохиргоо. `base` null бол компанийн дотоод ажил. */
export interface Task extends TaskPlan { base: BaseTask | null; group: TaskGroup; on: boolean }
export function taskList(s: AppState): Task[] {
  const plans = new Map(s.taskPlans.map((p) => [p.id, p]))
  const fromBase = baseTasks.map((base): Task => {
    const plan = plans.get(base.id)
    return {
      id: base.id, name: base.name, guide: plan?.guide || base.guide, positionId: plan ? plan.positionId : base.positionId, employeeId: plan?.employeeId ?? null,
      times: plan?.times ?? base.times, days: plan?.days ?? [], everyDays: plan?.everyDays ?? base.everyDays, photoIds: plan?.photoIds ?? [], since: plan?.since ?? '', until: plan?.until ?? null,
      base, group: base.group, on: base.required || !plan?.until,
    }
  })
  return [...fromBase, ...s.taskPlans.filter((p) => !baseOf.has(p.id) && !p.until).map((p): Task => ({ ...p, base: null, group: 'Дотоод ажил', on: true }))]
}
export const findTask = (s: AppState, id: string) => need(taskList(s).find((t) => t.id === id), 'Ажил олдсонгүй')
export const applies = (s: AppState, t: Task, day: Day) => t.on && (!t.base?.applies || t.base.applies(s, day))

/** Хүний эрх: бүртгэл нь хаана хийгддэгээс хамаарна */
export const able = (s: AppState, userId: string, t: Task) => (t.base?.id === 'verify' ? canVerify(s, userId) : !t.base?.module || can(s, userId, t.base.module, t.base.level ?? 'edit')) && (t.id !== 'taste' || canTaste(s, userId))
export function ownersOf(s: AppState, t: Task) {
  return s.employees.filter((e) => e.status === 'ACTIVE' && (t.employeeId ? e.id === t.employeeId : e.positionId === t.positionId) && able(s, e.id, t))
}
export const isOwner = (s: AppState, userId: string, t: Task) => ownersOf(s, t).some((e) => e.id === userId)
export const ownerName = (s: AppState, t: Pick<Task, 'employeeId' | 'positionId'>) => {
  const e = t.employeeId ? s.employees.find((x) => x.id === t.employeeId) : null
  return e ? e.firstName : s.positions.find((p) => p.id === t.positionId)?.name ?? '–'
}
const dayShort = ['Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя', 'Ня']
export const whenText = (t: Pick<Task, 'days' | 'everyDays' | 'times'> & { base?: BaseTask | null }) => {
  if (t.base?.kind === 'event') return `шаардлага гарсан үед, ${t.times.join(', ')}`
  return `${t.days.length ? t.days.map((d) => dayShort[d]).join(', ') : t.everyDays === 1 ? 'өдөр бүр' : `${t.everyDays} хоног тутам`}, ${t.times.join(', ')}`
}

/** `from`-оос хойшхи (өөрийг нь оруулаад) эхний товлосон өдөр */
const nextPlanned = (days: readonly number[], from: Day): Day => { let d = from; while (!days.includes(weekday(d))) d = addDays(d, 1); return d }
function owedDay(t: Task, last: Day | null, today: Day): Day {
  if (t.days.length) return nextPlanned(t.days, last ? addDays(last, 1) : t.since || today)
  if (t.everyDays === 1) return today
  return last ? addDays(last, t.everyDays) : t.since || today
}
const doneDays = (s: AppState, t: Task): Day[] => (t.base?.kind === 'duty' ? s.dutyLogs.filter((l) => l.dutyId === t.id).map((l) => l.day) : s.taskLogs.filter((l) => l.taskId === t.id && l.done).map((l) => l.day))
const latest = (list: readonly Day[]) => list.reduce<Day | null>((m, d) => (m === null || d > m ? d : m), null)

export type SlotState = 'todo' | 'done' | 'skipped'
export interface Slot { time: string; state: SlotState; note: string | null }
/** Тухайн өдрийн товлосон ажил. `owed`: хэзээ хийх ёстой байсан (хоцорсон бол өнгөрсөн өдөр). null = өнөөдөр товгүй. */
export function slotsOn(s: AppState, t: Task, today: Day): { owed: Day; slots: Slot[] } | null {
  if (t.base?.kind === 'event' || !applies(s, t, today)) return null
  let count: number, owed = today
  if (t.base?.kind === 'count') count = t.base.done!(s, today)
  else {
    const days = doneDays(s, t).filter((d) => d <= today)
    count = days.filter((d) => d === today).length
    // Дотоод ажлыг «чадсангүй» гэвэл тэр удаа нь хаагдана; хуулийн ажил хийгдтэл үлдэнэ
    const closed = t.base ? days : [...days, ...s.taskLogs.filter((l) => l.taskId === t.id && !l.done).map((l) => l.day)]
    owed = owedDay(t, latest(closed.filter((d) => d < today)), today)
    if (owed > today) return null
  }
  const skips = new Map(s.taskLogs.filter((l) => l.taskId === t.id && l.day === today && !l.done).map((l) => [l.time, l]))
  // Хийснийг эхлээд алгасаагүй цагуудад, илүү гарвал алгассанд нь тооцно
  const order = [...t.times.filter((x) => !skips.has(x)), ...t.times.filter((x) => skips.has(x))], done = new Set(order.slice(0, count))
  return { owed, slots: t.times.map((time) => ({ time, state: done.has(time) ? 'done' : skips.has(time) ? 'skipped' : 'todo', note: skips.get(time)?.note ?? null })) }
}

/** Үүргийн хуанли: сүүлд, дараа нь хэзээ */
export function dutyStatus(s: AppState, today: Day) {
  return taskList(s).filter((t) => t.base?.kind === 'duty' && applies(s, t, today)).map((t) => {
    const duty = duties.find((d) => d.id === t.id)!, days = doneDays(s, t), last = latest(days), doneToday = days.filter((d) => d === today).length
    const due = slotsOn(s, t, today)
    const next = due && doneToday < t.times.length ? due.owed : t.everyDays === 1 && !t.days.length ? addDays(today, 1) : owedDay(t, last && last > today ? last : due ? today : last, today)
    return { duty: { ...duty, everyDays: t.everyDays, perDay: t.times.length, owner: ownerName(s, t) }, last, next, doneToday, daysLeft: daysBetween(today, next) }
  }).sort((a, b) => a.daysLeft - b.daysLeft)
}

export interface Job {
  key: string
  /** null = хоол, зөрчил: хуваариас биш */
  task: Task | null
  name: string; note: string | null; time: string; state: SlotState
  /** Өмнөх өдрөөс үлдсэн хоног */
  daysLate: number
  href: string | null; steps: string[]
  recipeId?: string
}
const stepsOf = (guide: string) => guide.split('\n').map((x) => x.trim()).filter(Boolean)
/** Нэг ажлын өнөөдрийн бүх мөр. Дэлгэцийн хяналт, хүний жагсаалт хоёул эндээс. */
export function taskJobs(s: AppState, t: Task, today: Day): Job[] {
  if (!applies(s, t, today)) return []
  const common = { task: t, name: t.name, href: t.base?.href ?? null, steps: stepsOf(t.guide) }
  if (t.base?.kind === 'event') {
    const note = t.base.pending!(s, today)
    return note === null ? [] : [{ ...common, href: t.base.link?.(s, today) ?? common.href, key: t.id, note, time: t.base.time?.(s, today) ?? t.times[0]!, state: 'todo', daysLate: 0 }]
  }
  const due = slotsOn(s, t, today)
  return due ? due.slots.map((x) => ({ ...common, key: `${t.id}@${x.time}`, note: x.note, time: x.time, state: x.state, daysLate: x.state === 'done' ? 0 : daysBetween(due.owed, today) })) : []
}

function orderJob(s: AppState, o: ProductionOrder, today: Day): Job {
  if (o.status === 'done') return { key: `order-${o.id}`, task: null, name: recipeOf(s, o).name, note: null, time: mealTime(s, o.meal), state: 'done', daysLate: 0, href: null, steps: [] }
  const r = recipeOf(s, o), serve = minutesOf(mealTime(s, o.meal)), measured = !!dishTempsOf(s, o.id).at(-1)?.ok
  const [name, time, steps]: [string, number, string[]] = o.status === 'planned'
    ? [`${r.name}: хийж эхлэх`, serve - (r.minutes ?? 120) - 15, ['Хоолоо нээж, орцын хэмжээг харна', 'Орцоо жинлэж бэлдэнэ', '«Эхлүүлэх» дарна']]
    : !measured ? [`${r.name}: гүний хэм хэмжих`, serve - 15, ['Термометрээ халдваргүйтгэнэ', 'Хамгийн зузаан, голд нь хэмжинэ', 'Термометрийн зургийг дарж, тоог бичнэ']]
      : !qualityOf(s, o.id)?.ok ? [`${r.name}: ахлахад амсуулах`, serve - 10, ['Ахлахад хоол бэлэн болсныг хэлнэ', 'Ахлах өөрийн утаснаас «Амсаж, зөвшөөрсөн» дарна', 'Зөвшөөрөхөөс өмнө олгохгүй']]
      : [`${r.name}: порц бүртгэж дуусгах`, serve + 60, ['Хийсэн, гарсан порцоо бичнэ', 'Үлдсэн халуун хоолыг хонуулахгүй']]
  return { key: `order-${o.id}`, task: null, name, note: `${o.meal}, ${o.portions} порц`, time: clock(time), state: 'todo', daysLate: Math.max(0, daysBetween(o.day, today)), href: `#production-${o.id}`, steps, recipeId: r.id }
}

/** Ээлж дуусах цаг: дотор нь 1 цагийн завсарлагатай */
const span = (s: AppState, userId: string, day: Day) => { const x = s.shifts.find((y) => y.employeeId === userId && y.day === day); return x ? [shiftKinds[x.kind].start * 60, (shiftKinds[x.kind].start + shiftKinds[x.kind].hours + 1) * 60] as const : null }
export const inShift = (s: AppState, userId: string, day: Day, time: string) => { const x = span(s, userId, day), m = minutesOf(time); return !x || (m >= x[0] && m <= x[1]) }

/** Энэ хүний өнөөдрийн ажил, цагийн дарааллаар. Өөр ээлжийн ажил цаг нь өнгөрч хийгдээгүй бол энд гарна. */
export function jobsOf(s: AppState, userId: string, now: Now): Job[] {
  const mine = taskList(s).filter((t) => isOwner(s, userId, t)).flatMap((t) => taskJobs(s, t, now.today))
    .filter((j) => inShift(s, userId, now.today, j.time) || j.task!.base?.kind === 'event' || (j.state === 'todo' && (j.time < now.time || j.daysLate > 0)))
  const orders = can(s, userId, 'production', 'edit') ? s.orders.filter((o) => o.assigneeId === userId && (o.status === 'started' ? o.day <= now.today : o.day === now.today && o.status !== 'cancelled')).map((o) => orderJob(s, o, now.today)) : []
  const fixes = can(s, userId, 'hygiene', 'edit') ? s.violations.filter((x) => x.ownerId === userId && violationState(x) === 'open').map((x): Job => ({
    key: `fix-${x.id}`, task: null, name: 'Зөрчил засах', note: x.text, time: '10:00', state: 'todo', daysLate: Math.max(0, daysBetween(x.dueDay, now.today)), href: '#hygiene-violations', steps: ['Засна', 'Яаж зассанаа бичнэ', 'Өөр хүн шалгаж хаана'],
  })) : []
  return [...mine, ...orders, ...fixes].sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name))
}
/** Эхлэх цагаасаа ийм минут өмнө «одоо хийх» болно */
export const soon = 60
export const lateAfter = 30
export const lateMinutes = (j: Job, now: Now) => (j.state !== 'todo' ? 0 : j.daysLate * 1440 + minutesOf(now.time) - minutesOf(j.time))
export const isLate = (j: Job, now: Now) => lateMinutes(j, now) > lateAfter
export const isDue = (j: Job, now: Now) => j.state === 'todo' && (j.daysLate > 0 || minutesOf(j.time) <= minutesOf(now.time) + soon)

/** Хуваарийн цоорхой: хариуцах хүнгүй, эсвэл тэр цагт ээлжтэй хүнгүй ажил */
export function taskGaps(s: AppState, today: Day): { task: Task; text: string; level: 'high' | 'mid' }[] {
  const week = new Set(s.shifts.filter((x) => Math.abs(daysBetween(today, x.day)) <= 7).map((x) => x.employeeId))
  return taskList(s).filter((t) => applies(s, t, today)).flatMap((t) => {
    const owners = ownersOf(s, t)
    if (!owners.length) return [{ task: t, text: 'хариуцах хүн алга', level: t.base?.required ? 'high' as const : 'mid' as const }]
    // Ээлжийн хуваарьт огт ордоггүй хүнийг дандаа байгаад тооцно
    if (t.base?.kind === 'event' || owners.some((e) => !week.has(e.id))) return []
    const open = slotsOn(s, t, today)?.slots.filter((x) => x.state === 'todo' && !owners.some((e) => span(s, e.id, today) && inShift(s, e.id, today, x.time))) ?? []
    return open.length ? [{ task: t, text: `өнөөдөр ${open.map((x) => x.time).join(', ')}-д ээлжтэй хүн алга`, level: 'mid' as const }] : []
  })
}
export const teamLateAfter = 120
/** Менежерт: удаан хоцорсон, эсвэл хийж чадаагүй заавал хийх ажил */
export const teamLate = (s: AppState, now: Now) => taskList(s).filter((t) => t.base?.required && ownersOf(s, t).length > 0).flatMap((t) => taskJobs(s, t, now.today)).filter((j) => j.state === 'skipped' || lateMinutes(j, now) > teamLateAfter)

// --- Командууд ---
export interface TaskInput { name: string; guide: string; positionId: string | null; employeeId: string | null; times: string[]; days: number[]; everyDays: number; photoIds: string[] }
const levelOf = (s: AppState, positionId: string, module: Module) => s.access[positionId]?.[moduleKeys.indexOf(module)] ?? 'none'
/** Дараалсан хоёр товлосон гарагийн хамгийн хол зай */
export const widestGap = (days: readonly number[]) => { const d = [...days].sort((a, b) => a - b); return Math.max(...d.map((x, i) => (i ? x - d[i - 1]! : x + 7 - d.at(-1)!))) }

export const saveTask = (id: string | null, f: TaskInput): Command => (s, c) => {
  require(s, c, 'tasks', 'edit')
  const base = id ? baseOf.get(id) ?? null : null, old = id ? s.taskPlans.find((p) => p.id === id) ?? null : null
  if (id && !base && !old) fail('Ажил олдсонгүй')
  const name = base ? base.name : cleanName(f.name) || fail('Ажлын нэрийг бичнэ үү')
  const times = [...new Set(f.times)].sort(), days = [...new Set(f.days)].sort((a, b) => a - b)
  if (!times.length || times.length > 8 || !times.every(isTime)) fail('Цагийг 08:00 хэлбэрээр оруулна уу')
  if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail('Гараг буруу байна')
  if (!Number.isInteger(f.everyDays) || f.everyDays < 1 || f.everyDays > 366) fail('Давтамж 1–366 хоног байна')
  if (base?.kind === 'event') { if (days.length || f.everyDays !== 1 || times.length !== 1) fail('Энэ ажил шаардлага гарсан үед өөрөө гарна. Нэг цаг л сонгоно') }
  else if (base) {
    if (base.kind === 'count' && (days.length || f.everyDays !== 1)) fail(`«${name}» өдөр бүр хийгдэнэ`)
    if (times.length < base.perDay) fail(`Өдөрт ${base.perDay}-оос цөөнгүй удаа хийнэ (${base.source ?? 'апп-ын дүрэм'})`)
    if (base.maxGap !== null && (days.length ? widestGap(days) : f.everyDays) > (days.length ? base.maxGap : base.everyDays)) fail(`${base.everyDays === 1 ? 'Өдөр бүр хийгдэнэ' : `${base.everyDays} хоногоос цөөлж болохгүй`} (${base.source ?? 'апп-ын дүрэм'})`)
  }
  if (!!f.employeeId === !!f.positionId) fail('Албан тушаал эсвэл нэг хүнийг сонгоно уу')
  if (f.employeeId && !s.employees.some((e) => e.id === f.employeeId && e.status === 'ACTIVE')) fail('Ажилтан олдсонгүй')
  if (f.positionId && !s.positions.some((p) => p.id === f.positionId)) fail('Албан тушаал олдсонгүй')
  const next: TaskPlan = { id: id ?? c.id(), name, guide: f.guide.trim(), positionId: f.positionId, employeeId: f.employeeId, times, days, everyDays: days.length ? 1 : f.everyDays, photoIds: f.photoIds, since: old?.since ?? c.today, until: null }
  if (base) {
    const t: Task = { ...next, base, group: base.group, on: true }, level = base.level ?? 'edit'
    if (f.employeeId ? !able(s, f.employeeId, t) : base.id === 'taste' && f.positionId === 'cook' || (base.module && rank[levelOf(s, f.positionId!, base.module)] < rank[level] && !(base.id === 'verify' && rank[levelOf(s, f.positionId!, 'staff')] >= rank.approve)))
      fail('Сонгосон хүн, албан тушаалд энэ ажлыг бүртгэх эрх алга. «Ажилтан → Эрх» хэсэгт эрх нээнэ, эсвэл өөрийг сонгоно')
    if (next.guide === base.guide) next.guide = ''
  }
  return log({ ...s, taskPlans: old ? s.taskPlans.map((p) => (p === old ? next : p)) : [...s.taskPlans, next] }, c, `Ажлын хуваарь: ${name}, ${whenText({ ...next, base })}, ${ownerName(s, next)}`)
}
/** Хуулийн ажлыг унтраахгүй. Дотоод ажлын бүртгэл нь үлдэнэ. */
export const stopTask = (id: string): Command => (s, c) => {
  require(s, c, 'tasks', 'edit')
  const t = findTask(s, id)
  if (t.base?.required) fail(`Заавал хийх ажил тул хасахгүй${t.base.source ? ` (${t.base.source})` : ''}`)
  const { base: _base, group: _group, on: _on, ...plan } = t
  const next: TaskPlan = { ...plan, since: plan.since || c.today, until: c.today }
  return log({ ...s, taskPlans: s.taskPlans.some((p) => p.id === id) ? s.taskPlans.map((p) => (p.id === id ? next : p)) : [...s.taskPlans, next] }, c, `Ажлын хуваариас хасав: ${t.name}`)
}

const mustOwn = (s: AppState, userId: string, t: Task) => { if (!isOwner(s, userId, t) && !can(s, userId, 'tasks', 'edit') && !(t.base?.kind === 'duty' && can(s, userId, 'hygiene', 'edit'))) fail('Энэ ажил танд хуваарилагдаагүй') }
const openSlot = (s: AppState, t: Task, today: Day, time: string, what: readonly SlotState[]) => {
  const x = need(slotsOn(s, t, today)?.slots.find((y) => y.time === time), 'Энэ ажил өнөөдөр товлогдоогүй байна')
  if (!what.includes(x.state)) fail('Энэ ажлыг аль хэдийн тэмдэглэсэн')
}
/** Дотоод ажлыг хийсэн */
export const doTask = (id: string, time: string): Command => (s, c) => {
  const t = findTask(s, id)
  if (t.base) fail('Энэ ажлыг өөрийнх нь бүртгэлээр хийнэ')
  mustOwn(s, c.userId, t)
  openSlot(s, t, c.today, time, ['todo', 'skipped'])
  return log({ ...s, taskLogs: [...s.taskLogs, { id: c.id(), at: c.now, day: c.today, taskId: id, time, done: true, note: null, by: c.userId }] }, c, `Ажил хийсэн: ${t.name}, ${time}`)
}
export const skipReasons = ['Бараа, багаж алга', 'Төхөөрөмж эвдэрсэн', 'Хүн хүрэлцээгүй', 'Цаг хүрээгүй'] as const
/** «Хийж чадсангүй»: менежерт очно. Хуулийн ажил биелээгүй хэвээр тооцогдоно. */
export const skipTask = (id: string, time: string, reason: string): Command => (s, c) => {
  const t = findTask(s, id)
  if (t.base?.kind === 'event') fail('Энэ ажил хийгдтэл жагсаалтад үлдэнэ')
  mustOwn(s, c.userId, t)
  if (!reason.trim()) fail('Шалтгаанаа бичнэ үү')
  openSlot(s, t, c.today, time, ['todo'])
  return log({ ...s, taskLogs: [...s.taskLogs, { id: c.id(), at: c.now, day: c.today, taskId: id, time, done: false, note: reason.trim(), by: c.userId }] }, c, `Хийж чадаагүй: ${t.name}, ${time}. ${reason.trim()}`)
}
/** Үүрэг хийсэн. Хуваарилагдсан хүн, эсвэл эрүүл ахуйн бүртгэл хөтөлдөг хүн. */
export const completeDuty = (dutyId: string, evidence: string): Command => (s, c) => {
  const d = need(duties.find((x) => x.id === dutyId), 'Үүрэг олдсонгүй')
  if (!isOwner(s, c.userId, findTask(s, dutyId))) require(s, c, 'hygiene', 'edit')
  if (d.evidence && !evidence.trim()) fail('Акт, шинжилгээ, баримтын дугаарыг бичнэ үү')
  return log({ ...s, dutyLogs: [...s.dutyLogs, { id: c.id(), dutyId, day: c.today, evidence: evidence.trim(), by: c.userId }] }, c, `Үүрэг хийсэн: ${d.name}`)
}
export const saveDayPlan = (times: Record<Meal, string>, helpPhone: string): Command => (s, c) => {
  require(s, c, 'tasks', 'edit')
  if (!meals.every((m) => isTime(times[m])) || times.Өглөө >= times.Өдөр || times.Өдөр >= times.Орой) fail('Хоол олгох цагийг дарааллаар нь оруулна уу')
  const phone = compactPhone(helpPhone)
  if (phone && invalidPhones([phone]).length) fail('Утасны дугаар 8 оронтой байна')
  return log({ ...s, settings: { ...s.settings, mealTimes: times, helpPhone: phone || null } }, c, `Хоол олгох цаг: ${meals.map((m) => times[m]).join(', ')}`)
}

/** Тухайн өдөр энэ хүнд гарах ажил, хадгалахаас өмнө шалгахад. Шаардлага гарсан үеийн ажлыг `maybe` гэж тэмдэглэнэ. */
export const ordersOf = (s: AppState, userId: string, day: Day) => s.orders.filter((o) => o.assigneeId === userId && o.day === day && o.status !== 'cancelled').map((o) => ({ id: o.id, name: `${o.meal}: ${recipeOf(s, o).name}, ${o.portions} порц`, time: clock(minutesOf(mealTime(s, o.meal)) - (recipeOf(s, o).minutes ?? 120) - 15) }))
export interface Planned { task: Task; time: string; maybe: boolean }
export function dayPlan(s: AppState, userId: string, day: Day): Planned[] {
  return taskList(s).filter((t) => isOwner(s, userId, t)).flatMap((task): Planned[] => {
    if (task.base?.kind === 'event') return applies(s, task, day) ? task.times.map((time) => ({ task, time, maybe: true })) : []
    return (slotsOn(s, task, day)?.slots ?? []).map((x) => ({ task, time: x.time, maybe: false }))
  }).filter((x) => inShift(s, userId, day, x.time)).sort((a, b) => a.time.localeCompare(b.time))
}

/** Дотоод ажлын бэлэн загвар. Хуулийн заалт биш: менежер сонгож, өөрчилнө. */
export const taskIdeas: { name: string; guide: string; positionId: string; time: string; days?: number[]; everyDays?: number }[] = [
  { name: 'Хог гаргах', positionId: 'cook', time: '14:30', guide: 'Хогийн уутыг битүү уяна\nГадна цэгт хаяна\nСавыг угааж, шинэ уут хийнэ\nГараа савантай угаана' },
  { name: 'Саван, гар алчуур, ариутгагч нөхөх', positionId: 'shift-lead', time: '07:00', guide: 'Гар угаах цэг бүрийг шалгана\nДутуу бол агуулахаас авч нөхнө' },
  { name: 'Хутга, хавтгай модыг шалгах', positionId: 'cook', time: '07:15', guide: 'Түүхий мах, ногоо, бэлэн хоолных тусдаа байгааг шалгана\nГэмтсэнийг ашиглахгүй, ээлжийн ахлахад өгнө' },
  { name: 'Ажлын хувцас угаалгах', positionId: 'storekeeper', time: '10:00', days: [0, 3], guide: 'Бохир хувцсыг цуглуулж тоолно\nЦэвэр хувцсыг хүн бүрд тараана' },
  { name: 'Агуулахын тавиур цэгцлэх', positionId: 'storekeeper', time: '15:30', days: [2], guide: 'Дуусах хугацаа ойрыг урагш нь тавина\nБараа шал, хананд хүрээгүйг шалгана' },
  { name: 'Ээлжийн богино зөвлөгөөн', positionId: 'production-manager', time: '09:00', days: [0], guide: 'Өнгөрсөн долоо хоногийн зөрчлийг ярилцана\nЭнэ долоо хоногийн ажлыг хуваарилна' },
  { name: 'Хоолны талаар хүмүүсээс асуух', positionId: 'head-chef', time: '12:45', days: [4], guide: '5 хүнээс амт, хэмжээг асууна\nДараагийн цэсэнд тусгана' },
]
