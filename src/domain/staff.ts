// Ажилтны бүртгэлийн дүрэм. Төлөвийг өөрчлөхгүй, шинэ төлөв буцаана. Дүрэм зөрчвөл RuleError.
import { nextAutoCode } from './code'
import { fail } from './errors'
import { cleanName, normalizeName, orNull } from './names'
import { compactPhone, EXTRA_PHONES_MAX, invalidPhones, normalizeExtraPhones, splitPhones } from './phones'
import { lifecycleActions, terminationFormError, type TerminationForm, type TerminationReason } from './termination'

export const employeeStatuses = { ACTIVE: 'Идэвхтэй', INACTIVE: 'Идэвхгүй', TERMINATED: 'Ажлаас гарсан' } as const
export type EmployeeStatus = keyof typeof employeeStatuses

export interface Position {
  id: string
  name: string
  isActive: boolean
}

export interface Employee {
  id: string
  employeeCode: string
  lastName: string | null
  firstName: string
  positionId: string
  phone: string | null
  extraPhones: string[]
  email: string | null
  status: EmployeeStatus
  terminatedAt: string | null
  terminationReason: TerminationReason | null
  terminationNote: string | null
  /** Дахин ажилд авсан бол хуучин бүртгэл */
  rehiredFromId: string | null
}

export interface StaffState {
  positions: Position[]
  employees: Employee[]
}

export interface EmployeeInput {
  /** Хоосон бол автомат код */
  employeeCode: string
  lastName: string
  firstName: string
  positionId: string
  phone: string
  extraPhones: string
  email: string
  status: Exclude<EmployeeStatus, 'TERMINATED'>
}


const AUTO_CODE_PREFIX = 'Z'

function resolveCode(state: StaffState, code: string, exceptId?: string): string {
  const c = code.trim() || nextAutoCode(AUTO_CODE_PREFIX, state.employees.map((e) => e.employeeCode))
  // Ажлаас гарсан хүний кодыг дахин ашиглаж болно
  if (state.employees.some((e) => e.employeeCode === c && e.status !== 'TERMINATED' && e.id !== exceptId)) fail(`«${c}» код бүртгэлтэй байна`)
  return c
}

function resolveInput(state: StaffState, input: EmployeeInput, current?: Employee) {
  const firstName = cleanName(input.firstName) || fail('Нэр оруулна уу')
  const position = state.positions.find((p) => p.id === input.positionId) ?? fail('Албан тушаал сонгоно уу')
  if (!position.isActive && position.id !== current?.positionId) fail(`«${position.name}» албан тушаал идэвхгүй байна`)
  const phone = compactPhone(input.phone) || null
  const extraPhones = normalizeExtraPhones(splitPhones(input.extraPhones), phone)
  const bad = invalidPhones([...(phone ? [phone] : []), ...extraPhones])
  if (bad.length) fail(`Утасны дугаар буруу: ${bad.join(', ')}`)
  if (extraPhones.length > EXTRA_PHONES_MAX) fail(`Нэмэлт утас ${EXTRA_PHONES_MAX}-аас ихгүй`)
  const email = input.email.trim() || null
  if (email && !/^\S+@\S+\.\S+$/.test(email)) fail('Имэйл буруу байна')
  return {
    employeeCode: resolveCode(state, input.employeeCode, current?.id),
    lastName: orNull(input.lastName), firstName, positionId: position.id, phone, extraPhones, email, status: input.status,
  }
}

const notTerminated = { terminatedAt: null, terminationReason: null, terminationNote: null }
const find = (state: StaffState, id: string) => state.employees.find((e) => e.id === id) ?? fail('Ажилтан олдсонгүй')
const replace = <S extends StaffState>(state: S, next: Employee): S =>
  ({ ...state, employees: state.employees.map((e) => (e.id === next.id ? next : e)) })

export function createEmployee<S extends StaffState>(state: S, id: string, input: EmployeeInput): S {
  const e: Employee = { id, ...resolveInput(state, input), ...notTerminated, rehiredFromId: null }
  return { ...state, employees: [...state.employees, e] }
}

export function updateEmployee<S extends StaffState>(state: S, id: string, input: EmployeeInput): S {
  const e = find(state, id)
  if (e.status === 'TERMINATED') fail('Ажлаас гарсан хүний бүртгэлийг засахгүй')
  if (!input.employeeCode.trim()) fail('Код оруулна уу')
  return replace(state, { ...e, ...resolveInput(state, input, e) })
}

export function terminateEmployee<S extends StaffState>(state: S, id: string, form: TerminationForm, today: string): S {
  const e = find(state, id)
  if (e.status === 'TERMINATED') fail('Аль хэдийн ажлаас гарсан')
  const error = terminationFormError(form, today)
  if (error) fail(error)
  return replace(state, {
    ...e, status: 'TERMINATED', terminatedAt: form.date,
    terminationReason: form.reason as TerminationReason, terminationNote: form.note.trim() || null,
  })
}

/** Хуучин бүртгэл түүх хэвээр үлдэж, шинэ бүртгэл үүснэ. Код өгөөгүй бол хуучин код. */
export function rehireEmployee<S extends StaffState>(state: S, oldId: string, newId: string, code = ''): S {
  const old = find(state, oldId)
  if (old.status !== 'TERMINATED') fail('Ажлаас гараагүй байна')
  if (!lifecycleActions(old, state.employees).rehire) fail('Энэ хүнийг аль хэдийн дахин ажилд авсан')
  if (state.employees.some((x) => x.id === newId)) fail('Шинэ бүртгэлийн дугаар давхцаж байна')
  const position = state.positions.find((p) => p.id === old.positionId)
  if (!position?.isActive) fail(`«${position?.name ?? ''}» албан тушаал идэвхгүй. Эхлээд идэвхжүүлнэ үү`)
  const e: Employee = {
    ...old, ...notTerminated, id: newId, status: 'ACTIVE', rehiredFromId: old.id,
    employeeCode: resolveCode(state, code.trim() || old.employeeCode),
  }
  return { ...state, employees: [...state.employees, e] }
}

export function savePosition<S extends StaffState>(state: S, position: Position): S {
  const name = cleanName(position.name) || fail('Нэр оруулна уу')
  const dup = state.positions.find((p) => p.id !== position.id && normalizeName(p.name) === normalizeName(name))
  if (dup) fail(`«${dup.name}» албан тушаал бүртгэлтэй байна`)
  const next = { ...position, name }
  const exists = state.positions.some((p) => p.id === position.id)
  return { ...state, positions: exists ? state.positions.map((p) => (p.id === next.id ? next : p)) : [...state.positions, next] }
}
