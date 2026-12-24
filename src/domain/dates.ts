/** YYYY-MM-DD. Огнооны тооцоог UTC-ээр хийж, цагийн бүсээс хамаарахгүй болгов. */
export type Day = string

const ms = (d: Day) => Date.parse(`${d}T00:00:00Z`)
const toDay = (n: number): Day => new Date(n).toISOString().slice(0, 10)

export const addDays = (d: Day, n: number): Day => toDay(ms(d) + n * 86400000)
export const daysBetween = (a: Day, b: Day) => Math.round((ms(b) - ms(a)) / 86400000)
/** 0 = Даваа … 6 = Ням */
export const weekday = (d: Day) => (new Date(ms(d)).getUTCDay() + 6) % 7
export const weekStart = (d: Day): Day => addDays(d, -weekday(d))
export const dayRange = (from: Day, to: Day): Day[] =>
  Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDays(from, i))
export const inRange = (d: Day, from: Day, to: Day) => d >= from && d <= to
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(ms(s)) && toDay(ms(s)) === s

/** Улаанбаатарын өнөөдөр */
export const todayUb = (at = new Date()): Day => at.toLocaleDateString('sv-SE', { timeZone: 'Asia/Ulaanbaatar' })
export const timeUb = (iso: string) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ulaanbaatar' }).slice(0, 16)
export const dayNames = ['Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба', 'Ням']
