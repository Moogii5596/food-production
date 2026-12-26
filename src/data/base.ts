// Өөрчлөгдөөгүй demo лавлах: 50 жор, 54 орц, албан тушаал, зохиомол ажилтан
import { defaultAccess } from '../domain/access'
import type { Employee, Position } from '../domain/staff'
import type { AppState, Ingredient, Recipe, ServeKind, Unit } from '../domain/types'
import ingredientsJson from './ingredients.json'
import { methods } from './methods'
import recipesJson from './recipes.json'
import staffJson from './staff.json'

/** Ерөнхий мэдлэгээр тавьсан жишээ. Бодит бараанд шошгоос нь шалгана. */
const allergens: Record<string, string[]> = {
  'Гурил, 1-р зэрэг': ['глютен'], 'Удон гоймон': ['глютен'], 'Талхны үйрмэг (панко)': ['глютен'], Талх: ['глютен'],
  Өндөг: ['өндөг'], Майонез: ['өндөг'], Сүү: ['сүү'], 'Цөцгийн тос': ['сүү'], Зөөхий: ['сүү'], 'Чанах крем': ['сүү'],
  'Гүнжидийн амттай тос': ['гүнжид'], 'Соус жан (шингэн)': ['соя', 'глютен'], 'Терияки соус': ['соя', 'глютен'],
  'Булгоги соус': ['соя', 'глютен'], Гүчүжан: ['соя', 'глютен'], 'Хясаан соус': ['нялцгай биет', 'соя'], Үдэн: ['загас', 'глютен'],
}
const supplierOf = (group: string) => (group === 'Мах' ? 'sup-meat' : group === 'Ногоо' ? 'sup-veg' : 'sup-dry')
const cold = ['салат', 'кимбаб']
const serveOf = (name: string, category: string): ServeKind =>
  cold.some((x) => name.toLowerCase().includes(x)) ? 'cold' : category === 'Шөл' || /^Банштай/.test(name) ? 'soup' : 'hot'

export function baseState(startDay: string): AppState {
  return {
    schema: 12, since: null,
    positions: staffJson.positions as Position[],
    employees: staffJson.employees as Employee[],
    access: defaultAccess,
    certs: {}, shifts: [],
    ingredients: ingredientsJson.map((i): Ingredient => ({
      ...i, unit: i.unit as Unit, minStock: 0, maxStock: 0, minDays: 0, maxDays: 0, allergens: allergens[i.name] ?? [], supplierId: supplierOf(i.group),
      prices: [{ day: startDay, price: i.pricePerBase }],
    })),
    recipes: recipesJson.map((r): Recipe => ({
      id: r.id, version: 1, status: 'approved', name: r.name, category: r.category, serve: serveOf(r.name, r.category), items: r.items,
      method: methods[r.name]?.method ?? '', minutes: methods[r.name]?.minutes ?? null, kcal: null, approvedBy: 'demo-3', approvedAt: startDay,
    })),
    menus: [], mealCounts: [], orders: [], moves: [], counts: [], kitchenSlips: [], kitchenMoves: [], kitchenCounts: [], kitchenDays: [],
    suppliers: [
      { id: 'sup-meat', name: 'Жишээ Мах ХХК', phone: '00000101' },
      { id: 'sup-veg', name: 'Жишээ Ногоо ХХК', phone: '00000102' },
      { id: 'sup-dry', name: 'Жишээ Хүнс ХХК', phone: '00000103' },
    ],
    purchases: [], supplierDocs: [],
    qualityChecks: [], dishTemps: [],
    tempPoints: [
      { id: 'fridge', name: 'Бэлэн хоолны хөргөгч', min: 0, max: 5, source: 'А/406, 7.10', minHumidity: null, maxHumidity: null, since: startDay, until: null },
      { id: 'meat', name: 'Махны хөргөгч', min: 1, max: 4, source: 'RCP 39, 7.1.4', minHumidity: null, maxHumidity: null, since: startDay, until: null },
      { id: 'freezer', name: 'Хөлдөөгч', min: null, max: -18, source: 'А/406, 7.10', minHumidity: null, maxHumidity: null, since: startDay, until: null },
      { id: 'sample', name: 'Дээжийн хөргөгч', min: 0, max: 4, source: 'А/166, 42', minHumidity: null, maxHumidity: null, since: startDay, until: null },
      { id: 'store', name: 'Хүнсний агуулах', min: 15, max: 22, source: 'А/406, 4-р бүлгийн 9', minHumidity: 30, maxHumidity: 60, since: startDay, until: null },
    ],
    tempLogs: [], samples: [], dutyLogs: [], docs: [], selfChecks: [], violations: [], healthChecks: [], equipment: [], maintenance: [], supplies: [], supplyMoves: [], taskPlans: [], taskLogs: [], recipeGuides: [],
    settings: { headcount: 200, budgetPerPortion: 4200, seasoning: 0.03, productionLoss: 0.04, gasStove: true, centralWater: false },
    audit: [],
  }
}

/** Жинхэнэ байршлын эхлэл: нэг менежер, лавлах. Карт бүгд ноорог, учир нь энд хэн ч туршиж батлаагүй. */
export function startState(managerId: string, email: string): AppState {
  const s = baseState('2026-01-01')
  return {
    ...s, suppliers: [],
    ingredients: s.ingredients.map((i) => ({ ...i, supplierId: null })),
    recipes: s.recipes.map((r) => ({ ...r, status: 'draft', approvedBy: null, approvedAt: null })),
    employees: [{
      id: managerId, employeeCode: 'Z0001', lastName: null, firstName: 'Менежер', positionId: 'production-manager', phone: null, extraPhones: [], email,
      status: 'ACTIVE', terminatedAt: null, terminationReason: null, terminationNote: null, rehiredFromId: null,
    }],
  }
}
