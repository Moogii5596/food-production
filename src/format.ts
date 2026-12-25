import type { Unit } from './domain/types'

const group = (n: number, digits: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: digits })

export const money = (n: number) => `${group(n, 0)} ₮`

export function quantity(n: number, unit: Unit): string {
  if (unit === 'ш') return `${group(n, 1)} ш`
  if (n >= 1000) return `${group(n / 1000, 3)} ${unit === 'г' ? 'кг' : 'л'}`
  return `${group(n, 1)} ${unit}`
}
