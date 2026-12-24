import { describe, expect, it } from 'vitest'
import staffJson from '../src/data/staff.json'
import { nextAutoCode } from '../src/staff/code'
import { modules, permissionTemplates } from '../src/staff/permissions'
import { invalidPhones, normalizeExtraPhones, splitPhones } from '../src/staff/phones'
import {
  createEmployee, rehireEmployee, savePosition, terminateEmployee, updateEmployee, type EmployeeInput, type StaffState,
} from '../src/staff/staff'
import { terminationFormError } from '../src/staff/termination'

const TODAY = '2026-10-17'

describe('автомат код', () => {
  it('хамгийн их + 1; 9999-ийн дараа 5 орон', () => {
    expect(nextAutoCode('Z', [])).toBe('Z0001')
    expect(nextAutoCode('Z', ['Z0003', 'Z0001', 'Z0009'])).toBe('Z0010')
    expect(nextAutoCode('Z', ['Z9999'])).toBe('Z10000')
  })
  it('өөр хэлбэрийн кодыг үл тооно', () => {
    expect(nextAutoCode('Z', ['Z12', 'ZX0001', '10001', 'W0050', 'Z0004A'])).toBe('Z0001')
  })
})

describe('утас', () => {
  it('таслал, мөр, зайгаар салгана', () => {
    expect(splitPhones('88123354, 99435600\n80788684')).toEqual(['88123354', '99435600', '80788684'])
    expect(splitPhones('88977999 88454433')).toEqual(['88977999', '88454433'])
    expect(splitPhones('+976 9911 2233')).toEqual(['+97699112233'])
    expect(splitPhones(null)).toEqual([])
  })
  it('буруу дугаар, давхардал', () => {
    expect(invalidPhones(['99112233', '123', '+8613800138000'])).toEqual(['123'])
    expect(normalizeExtraPhones(['9911 2233', '88123354', '88123354'], '99112233')).toEqual(['88123354'])
  })
})

describe('ажлаас гаргах маягт', () => {
  const ok = { date: TODAY, reason: 'RESIGNED' as const, note: '' }
  it('зөв маягт', () => expect(terminationFormError(ok, TODAY)).toBeNull())
  it.each(['', '2026-10-18', '2026-02-30'])('буруу огноо: «%s»', (date) => expect(terminationFormError({ ...ok, date }, TODAY)).toMatch('Огноо'))
  it('шалтгаан заавал, «Бусад» бол тайлбар заавал', () => {
    expect(terminationFormError({ ...ok, reason: '' }, TODAY)).toMatch('Шалтгаан')
    expect(terminationFormError({ ...ok, reason: 'OTHER', note: '  ' }, TODAY)).toMatch('тайлбар')
    expect(terminationFormError({ ...ok, reason: 'OTHER', note: 'гэрээ' }, TODAY)).toBeNull()
  })
})

describe('ажилтны бүртгэл', () => {
  const empty: StaffState = { positions: [{ id: 'cook', name: 'Тогооч', isActive: true }, { id: 'old', name: 'Хуучин', isActive: false }], employees: [] }
  const input: EmployeeInput = { employeeCode: '', lastName: ' Бат ', firstName: 'Дорж', positionId: 'cook', phone: '9911 2233', extraPhones: '', email: '', status: 'ACTIVE' }
  const one = createEmployee(empty, 'a', input)
  const gone = terminateEmployee(one, 'a', { date: TODAY, reason: 'RESIGNED', note: '' }, TODAY)

  it('код автоматаар, утас цэвэрлэгдэнэ', () => {
    expect(one.employees[0]).toMatchObject({ employeeCode: 'Z0001', lastName: 'Бат', phone: '99112233', status: 'ACTIVE' })
    expect(createEmployee(one, 'b', input).employees[1]!.employeeCode).toBe('Z0002')
  })
  it('давхардсан код, нэргүй, буруу утас, идэвхгүй албан тушаалыг хүлээж авахгүй', () => {
    expect(() => createEmployee(one, 'b', { ...input, employeeCode: 'Z0001' })).toThrow('бүртгэлтэй')
    expect(() => createEmployee(one, 'b', { ...input, firstName: ' ' })).toThrow('Нэр')
    expect(() => createEmployee(one, 'b', { ...input, phone: '123' })).toThrow('Утас')
    expect(() => createEmployee(one, 'b', { ...input, positionId: 'old' })).toThrow('идэвхгүй')
  })
  it('өөрийн кодоо хэвээр үлдээж засна', () => {
    expect(updateEmployee(one, 'a', { ...input, employeeCode: 'Z0001', firstName: 'Сүх' }).employees[0]!.firstName).toBe('Сүх')
  })
  it('гарсан бүртгэлийг засахгүй, дахин гаргахгүй', () => {
    expect(() => updateEmployee(gone, 'a', { ...input, employeeCode: 'Z0001' })).toThrow('засахгүй')
    expect(() => terminateEmployee(gone, 'a', { date: TODAY, reason: 'RESIGNED', note: '' }, TODAY)).toThrow('хэдийн')
  })
  it('дахин авахад шинэ бүртгэл үүсэж, хуучин нь үлдэнэ; нэг л удаа', () => {
    const back = rehireEmployee(gone, 'a', 'b')
    expect(back.employees[0]).toEqual(gone.employees[0])
    expect(back.employees[1]).toMatchObject({ id: 'b', employeeCode: 'Z0001', status: 'ACTIVE', rehiredFromId: 'a', terminatedAt: null, terminationReason: null })
    expect(() => rehireEmployee(back, 'a', 'c')).toThrow('дахин')
    expect(() => rehireEmployee(one, 'a', 'c')).toThrow('гараагүй')
  })
  it('хуучин кодыг өөр хүн авсан бол дахин авахад алдаа', () => {
    const taken = createEmployee(gone, 'b', { ...input, employeeCode: 'Z0001' })
    expect(() => rehireEmployee(taken, 'a', 'c')).toThrow('бүртгэлтэй')
    expect(rehireEmployee(taken, 'a', 'c', 'Z0050').employees[2]!.employeeCode).toBe('Z0050')
  })
  it('албан тушаалын нэр давхардахгүй', () => {
    expect(() => savePosition(empty, { id: 'x', name: ' тогооч ', isActive: true })).toThrow('бүртгэлтэй')
  })
})

describe('demo', () => {
  it('албан тушаал бүр бүтэн эрхийн загвартай', () => {
    for (const p of staffJson.positions) expect(permissionTemplates[p.id]).toHaveLength(modules.length)
  })
})
