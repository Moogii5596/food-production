import { useState, type ReactNode } from 'react'
import { baseSize } from './domain/costing'
import { fullName } from './domain/names'
import type { AppState, Unit } from './domain/types'

export const Err = ({ children }: { children: string | null }) => (children ? <p role="alert" className="error">{children}</p> : null)
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label><small>{label}</small>{children}</label>
export const Tag = ({ tone, children }: { tone?: 'good' | 'warn' | 'bad'; children: ReactNode }) => <span className={`tag ${tone ?? ''}`}>{children}</span>

export function Tabs({ items, current }: { items: [href: string, label: string][]; current: string }) {
  return <nav className="tabs" aria-label="Хэсэг">{items.map(([href, label]) => <a key={href} href={`#${href}`} aria-current={href === current ? 'page' : undefined}>{label}</a>)}</nav>
}

export function Table({ head, rows, empty = 'Бүртгэл алга.', className }: { head: ReactNode[]; rows: { key: string; cells: ReactNode[]; className?: string }[]; empty?: string; className?: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>
  return (
    <div className="scroll">
      <table className={className}>
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.className}>{r.cells.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

/** Буцаах боломжгүй үйлдлийг хоёр алхмаар */
export function Confirm({ label, ask, yes = 'Тийм', onYes, className }: { label: string; ask: string; yes?: string; onYes: () => void; className?: string }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
  return (
    <span className="confirm" role="group" aria-label={ask}>
      <span>{ask}</span>
      <button type="button" autoFocus className="primary" onClick={() => { setOpen(false); onYes() }}>{yes}</button>
      <button type="button" onClick={() => setOpen(false)}>Болих</button>
    </span>
  )
}

export const personName = (s: AppState, id: string | null) => { const e = s.employees.find((x) => x.id === id); return e ? fullName(e) : '–' }
export const ingredientName = (s: AppState, id: string) => s.ingredients.find((i) => i.id === id)?.name ?? id

/** Дэлгэцэнд кг, л, ш; бүртгэлд г, мл, ш */
export const bigUnit = (u: Unit) => (u === 'г' ? 'кг' : u === 'мл' ? 'л' : 'ш')
export const toBig = (n: number, u: Unit) => String(Math.round((n / baseSize(u)) * 1000) / 1000)
export const fromBig = (text: string, u: Unit) => Math.round(num(text) * baseSize(u) * 1000) / 1000
/** Хоосон, буруу бичвэр NaN болж дүрмийн шалгалтад баригдана. Таслалыг бутархай гэж уншина. */
export const num = (text: string) => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')))

export function Num({ value, onChange, label, ...rest }: { value: string; onChange: (v: string) => void; label?: string; className?: string; placeholder?: string; disabled?: boolean }) {
  return <input inputMode="decimal" autoComplete="off" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
}
