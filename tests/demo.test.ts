import { describe, expect, it } from 'vitest'
import { demoState } from '../src/data/demo'
import { addDays, weekStart } from '../src/domain/dates'
import { stockReport, summary } from '../src/domain/reports'

describe('demo кемп', () => {
  // Гарагаас үл хамааран үүснэ
  it.each(Array.from({ length: 7 }, (_, i) => addDays('2026-12-21', i)))('%s-нд үүсгэхэд дүрэм зөрчигдөхгүй', (today) => {
    const s = demoState(today)
    const past = s.orders.filter((o) => o.day < today)
    expect(past.length).toBeGreaterThanOrEqual(28)
    expect(past.every((o) => o.status === 'done')).toBe(true)
    expect(stockReport(s, today).every((r) => r.qty >= 0)).toBe(true)
    expect(s.purchases.filter((p) => p.receivedBy && p.receivedBy === p.approvedBy)).toHaveLength(0)
    const r = summary(s, addDays(weekStart(today), -14), today, today)
    expect(r.perPortion).toBeGreaterThan(3000)
    expect(r.perPortion).toBeLessThan(6000)
  })
})
