import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './icons'
import { baseSize } from './domain/costing'
import { fullName } from './domain/names'
import type { AppState, Unit } from './domain/types'
import { dataUrl, download, pack, type Packed } from './files'
import { useStore } from './store'

export const Err = ({ children }: { children: string | null }) => (children ? <p role="alert" className="error">{children}</p> : null)
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <label><small>{label}</small>{children}</label>
export const Tag = ({ tone, children }: { tone?: 'good' | 'warn' | 'bad'; children: ReactNode }) => <span className={`tag ${tone ?? ''}`}>{children}</span>

export function Tabs({ items, current }: { items: [href: string, label: string][]; current: string }) {
  return <nav className="tabs" aria-label="Хэсэг">{items.map(([href, label]) => <a key={href} href={`#${href}`} aria-current={href === current ? 'page' : undefined}>{label}</a>)}</nav>
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>

/** Шүүлтүүр: тоотой товчнууд */
export function Chips<T extends string>({ label, items, value, onChange }: { label: string; items: [value: T, name: string, count?: number][]; value: T; onChange: (v: T) => void }) {
  return <div className="chips" role="group" aria-label={label}>{items.map(([v, name, count]) =>
    <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{name}{count !== undefined && <span>{count}</span>}</button>)}</div>
}

/** Нэг үзүүлэлт. `href` байвал дарж дэлгэрэнгүй рүү орно. */
export function Stat({ name, value, note, href, tone }: { name: string; value: ReactNode; note?: ReactNode; href?: string; tone?: 'warn' | 'bad' }) {
  const body = <><small>{name}</small><strong>{value}</strong>{note !== undefined && <small>{note}</small>}</>
  return href ? <a className={tone} href={href}>{body}</a> : <div className={tone}>{body}</div>
}

/** 0–100% зурвас. Тоо нь хажууд нь бичигдэнэ. */
export const Meter = ({ percent, tone }: { percent: number; tone?: 'bad' }) => <span className={`meter ${tone ?? ''}`} aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} /></span>

/** Маягтын цонх: компьютерт голд, утсан дээр доороос. Гадуур дарахад хаагдахгүй, бичсэн зүйл алдагдахгүй. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector('h2')!.focus(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); onClose() } }}>
      <div className="modal-head"><h2 tabIndex={-1}>{title}</h2><button type="button" className="icon-button" aria-label="Хаах" onClick={onClose}><Icon name="close" /></button></div>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}

/** Утсан дээр мөр бүр карт болж, баганын нэр утгын өмнө гарна. `limit`: урт жагсаалтын эхнийхийг л харуулна. */
export function Table({ head, rows: all, empty = 'Бүртгэл алга.', className, limit }: { head: ReactNode[]; rows: { key: string; cells: ReactNode[]; className?: string }[]; empty?: string; className?: string; limit?: number }) {
  const [shown, setShown] = useState(limit ?? Infinity)
  const rows = all.slice(0, shown)
  if (!rows.length) return <Empty>{empty}</Empty>
  return (
    <>
    <div className="scroll">
      <table className={className}>
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.className}>{r.cells.map((c, i) => <td key={i} data-label={typeof head[i] === 'string' ? head[i] : undefined} className={c === null ? 'none' : undefined}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {all.length > shown && <p><button onClick={() => setShown(shown + 100)}>Цааш үзэх ({all.length - shown})</button></p>}
    </>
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

/** Хуучин түүх ачаалагдаагүй байвал дутуу дүн харуулахын оронд эхлээд ачаална. `from`: хэрэгтэй эхний өдөр */
export function History({ from, children = null }: { from: string; children?: ReactNode }) {
  const { s, online } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!s.since || from >= s.since || !online) return children
  return <div className="note row"><span>{s.since}-ноос өмнөх түүхийг хурдны үүднээс тусад нь хадгалдаг.<Err>{error}</Err></span>
    <button disabled={busy} onClick={async () => { setBusy(true); setError(await online.loadAll()); setBusy(false) }}>{busy ? 'Ачаалж байна…' : 'Бүтэн түүх ачаалах'}</button></div>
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

/** «Тийм / Үгүй» чеклист */
export type Answers = Record<string, boolean>
export const toChecks = (a: Answers) => Object.entries(a).map(([id, ok]) => ({ id, ok }))
export function YesNoList({ items, value, onChange }: { items: readonly { id: string; text: string }[]; value: Answers; onChange: (v: Answers) => void }) {
  return (
    <ul className="list checks">{items.map(({ id, text }) => (
      <li key={id}><div role="group" aria-label={text}><span>{text}</span><span className="yesno">
        <button type="button" aria-pressed={value[id] === true} onClick={() => onChange({ ...value, [id]: true })}>Тийм</button>
        <button type="button" className="no" aria-pressed={value[id] === false} onClick={() => onChange({ ...value, [id]: false })}>Үгүй</button></span></div></li>
    ))}</ul>
  )
}

/** Зураг дарах, файл сонгох товч. `camera`: утсан дээр шууд камер нээнэ. */
export function PickFile({ label, camera, onPick }: { label: string; camera?: boolean; onPick: (f: Packed[]) => void }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return <><label className="button pick">{busy ? 'Бэлтгэж байна…' : label}<input type="file" className="sr" accept={camera ? 'image/*' : 'image/*,application/pdf'} capture={camera ? 'environment' : undefined} multiple={!camera} disabled={busy} onChange={async (e) => {
    const list = [...(e.target.files ?? [])]
    e.target.value = ''
    setBusy(true); setError(null)
    try { const out: Packed[] = []; for (const f of list) out.push(await pack(f, camera ? 'photo' : 'paper')); if (out.length) onPick(out) } catch (x) { setError(x instanceof Error ? x.message : 'Файлыг уншиж чадсангүй') } finally { setBusy(false) }
  }} /></label><Err>{error}</Err></>
}
/** Хадгалсан файл: зургийг цонхонд, PDF-ийг татаж нээнэ */
export function OpenFile({ id, label, name = label }: { id: string; label: string; name?: string }) {
  const { file } = useStore()
  const [error, setError] = useState<string | null>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return <><button type="button" disabled={busy} onClick={async () => {
    setBusy(true); setError(null)
    try { const f = await file(id); if (f.mime === 'image/jpeg') setSrc(dataUrl(f)); else download(f, `${name}.pdf`) } catch (x) { setError(x instanceof Error ? x.message : 'Файл нээгдсэнгүй') } finally { setBusy(false) }
  }}>{label}</button><Err>{error}</Err>{src && <Modal title={name} onClose={() => setSrc(null)}><img className="photo" src={src} alt={name} /></Modal>}</>
}
