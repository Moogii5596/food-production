import type { Day } from './dates'
import type { Employee, Position } from './staff'
import type { Access } from './access'

export type Unit = 'г' | 'мл' | 'ш'
export const meals = ['Өглөө', 'Өдөр', 'Орой'] as const
export type Meal = (typeof meals)[number]
/** Олгох хэмийн ангилал */
export const serveKinds = { soup: 'Шөлтэй', hot: 'Халуун', cold: 'Хүйтэн' } as const
export type ServeKind = keyof typeof serveKinds

export interface Ingredient {
  id: string
  name: string
  group: string
  unit: Unit
  /** Цэвэр гарц: 0.8 = цэвэрлэсний дараа 80% үлдэнэ */
  yieldRate: number
  /** 1 кг, 1 л эсвэл 1 ширхгийн үнэ, ₮ */
  pricePerBase: number
  /** Доод үлдэгдэл, орцын нэгжээр */
  minStock: number
  /** Дээд үлдэгдэл. 0-ээс их бол доод хэмжээнээс буухад энэ хүртэл автоматаар захиална. */
  maxStock: number
  /** Нөөцийн хоног. `maxDays` > 0 бол доод, дээд үлдэгдлийг цэсийн хэрэгцээнээс бодож, дээрх хоёр хэмжээг ашиглахгүй. */
  minDays: number
  maxDays: number
  allergens: string[]
  supplierId: string | null
  prices: { day: Day; price: number }[]
}

/** Нэг порцын цэвэр хэмжээ, орцын нэгжээр */
export interface RecipeItem { ingredientId: string; netQty: number }

export interface RecipeFields {
  name: string
  category: string
  serve: ServeKind
  items: RecipeItem[]
  method: string
  minutes: number | null
  kcal: number | null
}
/** Нэг картын нэг хувилбар. Батлагдсаныг засахгүй. */
export interface Recipe extends RecipeFields {
  id: string
  version: number
  status: 'draft' | 'approved' | 'archived'
  approvedBy: string | null
  approvedAt: Day | null
}

export interface MenuItem { id: string; day: Day; meal: Meal; recipeId: string; portions: number }
export interface MenuPlan { weekStart: Day; status: 'draft' | 'approved'; items: MenuItem[]; approvedBy: string | null }

/** Хоолны тоо: ирэх хүн, идсэн хүн. Нэг өдрийн нэг хоолонд нэг мөр. */
export interface MealCount { day: Day; meal: Meal; expected: number | null; actual: number | null; at: string; by: string }

export interface NormLine { ingredientId: string; gross: number; price: number }
export interface ProductionOrder {
  id: string
  menuItemId: string
  day: Day
  meal: Meal
  recipeId: string
  /** Картын аль хувилбараар */
  version: number
  portions: number
  /** Үүсэх үеийн норм, үнийн хуулбар: дараа өөрчлөгдөхгүй */
  norm: NormLine[]
  normCost: number
  assigneeId: string | null
  status: 'planned' | 'started' | 'done' | 'cancelled'
  made: number | null
  served: number | null
  wasteReason: string | null
  /** Олгох үеийн хэмжилтүүдийн хамгийн муу нь. Нэг ч порц гараагүй бол хоосон. */
  serveTemp: number | null
  tempAction: string | null
  doneBy: string | null
  /** Эхлэхэд гал тогоонд үнэхээр байгаагүй орц, орцын нэгжээр */
  shortages: { ingredientId: string; qty: number }[]
  /** Дутууг яаж шийдсэн. Цуцлагдсан бол: өдрийн хаалтад хийгээгүй үлдсэн шалтгаан */
  shortNote: string | null
}

export const moveTypes = { receipt: 'Орлого', issue: 'Олголт', return: 'Буцаалт', count: 'Тооллого', waste: 'Акт, хаягдал' } as const
export interface StockMove {
  id: string
  at: string
  day: Day
  type: keyof typeof moveTypes
  ingredientId: string
  /** Орцын нэгжээр: + орлого, − зарлага */
  qty: number
  /** 1 кг, л, ш-ийн өртөг, ₮ */
  unitCost: number
  expiry: Day | null
  madeDay: Day | null
  /** Хуучин багана. Орцыг одоо даалгавраар биш, гал тогоонд олгоно. */
  orderId: null
  /** Гал тогооны аль олголт */
  slipId: string | null
  purchaseId: string | null
  reason: string | null
  by: string
}
/** Нэг хугацаатай хэсэг бараа */
export interface Lot { qty: number; expiry: Day | null; madeDay: Day | null }
export interface StockCount { id: string; day: Day; by: string; lines: { ingredientId: string; book: number; counted: number }[] }

export interface KitchenSlip {
  id: string
  at: string
  day: Day
  lines: { ingredientId: string; qty: number; unitCost: number; expiry: Day | null; lots?: Lot[]; received: number | null }[]
  status: 'sent' | 'received' | 'cancelled'
  sentBy: string
  receivedBy: string | null
  receivedAt: string | null
  note: string | null
}
export const kitchenMoveTypes = { receipt: 'Агуулахаас', use: 'Нормоор', return: 'Буцаасан', count: 'Залруулга', waste: 'Акт' } as const
export interface KitchenMove {
  id: string
  at: string
  day: Day
  type: keyof typeof kitchenMoveTypes
  ingredientId: string
  /** + орлого, − зарлага */
  qty: number
  unitCost: number
  expiry: Day | null
  madeDay: Day | null
  orderId: string | null
  reason: string | null
  by: string
}
export const kitchenCountKinds = { day: 'Өдрийн эцэс', shift: 'Ээлж хүлээлцэх' } as const
export interface KitchenCount {
  id: string
  at: string
  day: Day
  by: string
  kind: keyof typeof kitchenCountKinds
  lines: { ingredientId: string; book: number; counted: number }[]
  acceptedBy: string | null
  acceptedAt: string | null
  /** Ээлж хүлээлцэх чеклист */
  checks: CheckAnswer[]
  note: string | null
}
export interface CheckAnswer { id: string; ok: boolean }
/** Гал тогооны нэг өдөр: нээлтээс хаалт хүртэл */
export interface KitchenDay {
  id: string
  day: Day
  openedBy: string
  openedAt: string
  openChecks: CheckAnswer[]
  openNote: string | null
  closedBy: string | null
  closedAt: string | null
  closeChecks: CheckAnswer[]
  closeNote: string | null
  /** Хуучин: хаалтад тоолдог байсан үеийн талбар. Одоо үргэлж 0 */
  uncounted: number
}

export interface Supplier { id: string; name: string; phone: string }
export const docKinds = { contract: 'Гэрээ', analysis: 'Шинжилгээний бичиг', certificate: 'Гэрчилгээ, гарал үүсэл', other: 'Бусад' } as const
export type DocKind = keyof typeof docKinds
/** Нийлүүлэгчийн бичиг баримт. Засахгүй: буруу, хуучин бол хүчингүй болгоод шинийг нэмнэ. */
export interface SupplierDoc {
  id: string
  at: string
  day: Day
  supplierId: string
  /** Тодорхой нэг ирэлтийн бичиг бол */
  purchaseId: string | null
  kind: DocKind
  note: string | null
  fileIds: string[]
  until: Day | null
  by: string
  removedDay: Day | null
  removedBy: string | null
}
export const purchaseStatuses = { draft: 'Батлуулах', approved: 'Хүлээж буй', received: 'Хүлээн авсан', paid: 'Төлсөн', cancelled: 'Цуцалсан' } as const
export interface PurchaseOrder {
  id: string
  no: string
  supplierId: string
  dueDay: Day
  lines: { ingredientId: string; qty: number; price: number; received: number | null }[]
  status: keyof typeof purchaseStatuses
  createdBy: string
  approvedBy: string | null
  receivedBy: string | null
  receivedDay: Day | null
  qualityOk: boolean | null
  /** Хүлээн авах үеийн шалгалт (А/406, 7.4). Хуучин захиалгад хоосон. */
  receiveChecks: CheckAnswer[]
  note: string | null
  paidBy: string | null
  /** Доод үлдэгдлээс буухад программ өөрөө үүсгэсэн */
  auto: boolean
}

export interface TempPoint {
  id: string
  name: string
  min: number | null
  max: number
  source: string
  /** Чийглэг хэмждэг цэгт хоёулаа байна (агуулах) */
  minHumidity: number | null
  maxHumidity: number | null
  since: Day
  /** Хэрэглэхээ больсон өдөр. Бүртгэл нь үлдэнэ. */
  until: Day | null
}
/** Олгохын өмнө амт, үнэр, өнгийг шалгаж зөвшөөрсөн эсэх. Сүүлийнх нь хүчинтэй. */
export interface QualityCheck { id: string; at: string; day: Day; orderId: string; ok: boolean; note: string | null; by: string }
/** Олгох үеийн гүний хэм. Нэг удаа хангалттай; нормоос гадуур бол засаад дахин хэмжинэ. */
export interface DishTemp { id: string; at: string; day: Day; orderId: string; temp: number; ok: boolean; action: string | null; photoId: string | null; by: string }
export interface TempLog { id: string; at: string; day: Day; pointId: string; temp: number; humidity: number | null; ok: boolean; action: string | null; by: string }
export interface FoodSample { id: string; orderId: string; takenDay: Day; grams: number; keepUntil: Day; discardedDay: Day | null; by: string }
export interface DutyLog { id: string; dutyId: string; day: Day; evidence: string; by: string }
export interface ContractDoc { id: string; name: string; party: string; from: Day; to: Day }
export type Answer = 'yes' | 'no' | 'na'
export interface SelfCheck { id: string; day: Day; by: string; answers: Record<number, Answer> }
/** Зөрчил: илрүүлсэн → зассан → өөр хүн шалгаж хаасан */
export interface Violation {
  id: string
  at: string
  day: Day
  text: string
  /** Аль чеклист, асуултаас гарсан */
  sourceId: string | null
  ownerId: string | null
  dueDay: Day
  by: string
  fix: string | null
  fixedBy: string | null
  fixedDay: Day | null
  /** Шалгаад буцаасан тайлбар */
  returned: string | null
  verifiedBy: string | null
  verifiedDay: Day | null
}
/** Өдрийн үзлэг: зөвхөн ажиллах боломжтой эсэх. Өвчний мэдээлэл хадгалахгүй. */
export interface HealthCheck { id: string; at: string; day: Day; employeeId: string; ok: boolean; by: string }
export interface Certs { medical: Day | null; tb: Day | null; training: Day | null }

export const shiftKinds = { morning: { name: 'Өглөө', time: '06:00–15:00', start: 6, hours: 8 }, evening: { name: 'Орой', time: '12:00–21:00', start: 12, hours: 8 }, long: { name: 'Урт', time: '07:00–20:00', start: 7, hours: 12 } } as const
export type ShiftKind = keyof typeof shiftKinds
export interface Shift { id: string; employeeId: string; day: Day; kind: ShiftKind; workedHours: number | null }

export interface Equipment {
  id: string
  name: string
  place: string
  serial: string | null
  /** Хэдэн хоног тутам үйлчилгээ хийх. null = төлөвлөгөөгүй */
  serviceDays: number | null
  addedDay: Day
  retiredDay: Day | null
}
export const maintenanceKinds = { repair: 'Засвар', service: 'Үйлчилгээ' } as const
/** Эвдрэл мэдээлэхэд нээгдэж, засахад хаагдана. Төлөвлөгөөт үйлчилгээ шууд хаалттай бүртгэгдэнэ. */
export interface Maintenance {
  id: string
  equipmentId: string
  kind: keyof typeof maintenanceKinds
  day: Day
  problem: string
  /** Төхөөрөмж ажиллахгүй болсон */
  stopped: boolean
  reportedBy: string
  doneDay: Day | null
  work: string | null
  cost: number | null
  doneBy: string | null
}
export const supplyGroups = { cleaning: 'Цэвэрлэгээ, ариутгал', utensil: 'Сав суулга, хэрэгсэл', clothing: 'Ажлын хувцас', other: 'Бусад' } as const
export type SupplyGroup = keyof typeof supplyGroups
export interface Supply { id: string; name: string; group: SupplyGroup; unit: string; minStock: number; price: number }
export const supplyMoveTypes = { receipt: 'Орлого', issue: 'Олголт', count: 'Тооллого', waste: 'Акт' } as const
export interface SupplyMove {
  id: string
  at: string
  day: Day
  type: keyof typeof supplyMoveTypes
  supplyId: string
  /** + орлого, − зарлага */
  qty: number
  unitCost: number
  /** Хүнд олгосон бол */
  employeeId: string | null
  note: string | null
  by: string
}

export interface Settings {
  headcount: number
  budgetPerPortion: number
  seasoning: number
  productionLoss: number
  gasStove: boolean
  centralWater: boolean
  /** Хоол олгох цаг. Байхгүй бол `defaultMealTimes` */
  mealTimes?: Record<Meal, string>
  /** Ажилтан гацвал залгах утас */
  helpPhone?: string | null
}

/** Менежерийн тохиргоо: суурь ажлынх бол дугаар нь `baseTasks`-ынхтай ижил, бусад нь компанийн дотоод ажил. */
export interface TaskPlan {
  id: string
  name: string
  /** Мөр бүр нэг алхам. Хоосон бол суурь заавар */
  guide: string
  /** Хоёрын яг нэг нь */
  positionId: string | null
  employeeId: string | null
  /** «08:00» */
  times: string[]
  /** 0 = Даваа. Хоосон бол `everyDays` хоног тутам */
  days: number[]
  everyDays: number
  photoIds: string[]
  since: Day
  until: Day | null
}
/** Дотоод ажил хийсэн, эсвэл аль нэг ажлыг хийж чадаагүй. Хуулийн ажлын «хийсэн» нь өөрийн бүртгэлд байна. */
export interface TaskLog { id: string; at: string; day: Day; taskId: string; time: string; done: boolean; note: string | null; by: string }
/** Картын жорын заавар. Хоосон = холбоогүй */
export interface RecipeGuide { recipeId: string; guide: string }

export interface AppState {
  schema: number
  /** Үүнээс өмнөх түүх ачаалагдаагүй. null = бүгд байна */
  since: Day | null
  positions: Position[]
  employees: Employee[]
  access: Record<string, Access[]>
  certs: Record<string, Certs>
  shifts: Shift[]
  ingredients: Ingredient[]
  recipes: Recipe[]
  menus: MenuPlan[]
  mealCounts: MealCount[]
  orders: ProductionOrder[]
  moves: StockMove[]
  counts: StockCount[]
  kitchenSlips: KitchenSlip[]
  kitchenMoves: KitchenMove[]
  kitchenCounts: KitchenCount[]
  kitchenDays: KitchenDay[]
  suppliers: Supplier[]
  purchases: PurchaseOrder[]
  supplierDocs: SupplierDoc[]
  tempPoints: TempPoint[]
  qualityChecks: QualityCheck[]
  dishTemps: DishTemp[]
  tempLogs: TempLog[]
  samples: FoodSample[]
  dutyLogs: DutyLog[]
  docs: ContractDoc[]
  selfChecks: SelfCheck[]
  violations: Violation[]
  healthChecks: HealthCheck[]
  equipment: Equipment[]
  maintenance: Maintenance[]
  supplies: Supply[]
  supplyMoves: SupplyMove[]
  taskPlans: TaskPlan[]
  taskLogs: TaskLog[]
  recipeGuides: RecipeGuide[]
  settings: Settings
  audit: { at: string; by: string; text: string }[]
}

/** Хэн, хэзээ хийж байна */
export interface Ctx { userId: string; now: string; today: Day; id: () => string }
export type Command = (s: AppState, c: Ctx) => AppState
