import { useState } from 'react'
import { approvePurchase, cancelPurchase, createPurchase, payPurchase, receivePurchase, recordCount, saveSupplier, writeOff } from '../commands'
import { addDays, isDay } from '../domain/dates'
import { recipeOf } from '../domain/production'
import { purchaseSuggestions, purchaseTotal } from '../domain/purchasing'
import { sortOrders, stockReport } from '../domain/reports'
import { issuedFor, moveCost } from '../domain/stock'
import { moveTypes, purchaseStatuses, type PurchaseOrder, type Supplier } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { bigUnit, Chips, Confirm, Empty, Err, Field, fromBig, ingredientName, Modal, Num, num, personName, Table, Tabs, Tag, toBig } from '../ui'

const tabs: [string, string][] = [['stock', 'Үлдэгдэл'], ['stock-purchases', 'Захиалга'], ['stock-count', 'Тооллого'], ['stock-moves', 'Хөдөлгөөн'], ['stock-suppliers', 'Нийлүүлэгч']]
export function StockPages({ sub }: { sub: string }) {
  const { allow } = useStore()
  const page = sub === 'purchases' ? <Purchases /> : sub === 'count' && allow('stock', 'edit') ? <Count /> : sub === 'moves' ? <Moves /> : sub === 'suppliers' ? <Suppliers /> : <Balance />
  return <><h1>Агуулах</h1><Tabs items={tabs.filter(([k]) => k !== 'stock-count' || allow('stock', 'edit'))} current={sub ? `stock-${sub}` : 'stock'} />{page}</>
}

function Balance() {
  const { s, today, allow } = useStore()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<'all' | 'low' | 'expiry'>('all')
  const [writing, setWriting] = useState(false)
  const all = stockReport(s, today)
  const rows = all.filter((r) => (only === 'all' || (only === 'low' ? r.low : r.expired || r.expiring)) && (r.qty > 0 || r.ingredient.minStock > 0 || q) && r.ingredient.name.toLowerCase().includes(q.trim().toLowerCase()))
  const waiting = sortOrders(s.orders.filter((o) => (o.day === today || o.day === addDays(today, 1)) && (o.status === 'planned' || o.status === 'started') && !issuedFor(s, o.id).size))
  return (
    <>
      {waiting.length > 0 && <section><h2>Орц олгох даалгавар</h2><ul className="list">{waiting.map((o) => <li key={o.id}><a href={`#production-${o.id}`}><span><b>{recipeOf(s, o).name}</b><small>{o.day === today ? 'Өнөөдөр' : 'Маргааш'}, {o.meal.toLowerCase()} · {o.portions} порц</small></span><span>Олгох →</span></a></li>)}</ul></section>}
      <div className="head"><h2>Үлдэгдэл {money(all.reduce((n, r) => n + r.value, 0)) !== money(0) && <small className="inline">нийт {money(all.reduce((n, r) => n + r.value, 0))}</small>}</h2>{allow('stock', 'edit') && <button onClick={() => setWriting(true)}>Барааг актлах</button>}</div>
      <div className="filters"><input type="search" aria-label="Хайх" placeholder="Бараа хайх" value={q} onChange={(e) => setQ(e.target.value)} />
        <Chips label="Бараа шүүх" value={only} onChange={setOnly} items={[['all', 'Бүгд'], ['low', 'Дутуу', all.filter((r) => r.low).length], ['expiry', 'Хугацаа', all.filter((r) => r.expired || r.expiring).length]]} /></div>
      <Table limit={25} empty="Ийм бараа алга." head={['Бараа', 'Үлдэгдэл', 'Доод', 'Дуусах', 'Үнэлгээ']} rows={rows.map((r) => ({
        key: r.ingredient.id, cells: [<>{r.ingredient.name} {r.expired && <Tag tone="bad">! хугацаа дууссан</Tag>} {r.expiring && <Tag tone="warn">удахгүй дуусна</Tag>} {r.low && <Tag tone="warn">дутуу</Tag>}</>,
          <b>{quantity(r.qty, r.ingredient.unit)}</b>, r.ingredient.minStock ? quantity(r.ingredient.minStock, r.ingredient.unit) : '–', r.expiry?.slice(5).replace('-', '.') ?? '–', money(r.value)],
      }))} />
      {writing && <Modal title="Гэмтсэн, хугацаа дууссан барааг актлах" onClose={() => setWriting(false)}><WriteOff onClose={() => setWriting(false)} /></Modal>}
    </>
  )
}

function WriteOff({ onClose }: { onClose: () => void }) {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [id, setId] = useState('')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')
  const i = s.ingredients.find((x) => x.id === id)
  const inStock = stockReport(s, today).filter((r) => r.qty > 0)
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (i) act(writeOff(id, fromBig(qty, i.unit), reason), onClose) }}>
      <div className="fields">
        <Field label="Бараа"><select required value={id} onChange={(e) => setId(e.target.value)}><option value="">Сонгох</option>{inStock.map((r) => <option key={r.ingredient.id} value={r.ingredient.id}>{r.ingredient.name} ({quantity(r.qty, r.ingredient.unit)})</option>)}</select></Field>
        <Field label={`Хэмжээ${i ? `, ${bigUnit(i.unit)}` : ''}`}><Num value={qty} onChange={setQty} /></Field>
        <Field label="Шалтгаан"><input list="waste" value={reason} maxLength={100} onChange={(e) => setReason(e.target.value)} /></Field>
        <datalist id="waste">{['Ялзарсан', 'Хугацаа дууссан', 'Гэмтсэн', 'Асгарсан'].map((x) => <option key={x} value={x} />)}</datalist>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">Актлах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

interface DraftLine { ingredientId: string; qty: string; price: string }
function Purchases() {
  const { s, today, allow } = useStore()
  const [draft, setDraft] = useState<{ supplierId: string; lines: DraftLine[] } | null>(null)
  const need = purchaseSuggestions(s, today, addDays(today, 7))
  const edit = allow('stock', 'edit')
  const list = [...s.purchases].reverse()
  const openList = list.filter((p) => p.status !== 'paid' && p.status !== 'cancelled'), closed = list.filter((p) => !openList.includes(p))
  const [old, setOld] = useState(false)
  return (
    <>
      <p className="muted">Баталдаг, хүлээж авдаг, төлдөг хүн тус тусдаа байна.</p>
      {edit && !draft && <section><h2>Захиалах санал <small className="inline">дараагийн 7 хоногийн батлагдсан цэс + доод үлдэгдэл</small></h2>
        {need.length === 0 && <Empty>Одоогоор дутагдах бараа алга.</Empty>}
        {s.suppliers.map((sup) => {
          const lines = need.filter((x) => x.ingredient.supplierId === sup.id)
          return lines.length > 0 && <div className="panel" key={sup.id}><div className="head"><h2>{sup.name}</h2>
            <button className="primary" onClick={() => setDraft({ supplierId: sup.id, lines: lines.map((x) => ({ ingredientId: x.ingredient.id, qty: toBig(x.qty, x.ingredient.unit), price: String(x.ingredient.pricePerBase) })) })}>Захиалга бэлтгэх</button></div>
            <p>{lines.map((x) => `${x.ingredient.name} ${quantity(x.qty, x.ingredient.unit)}`).join(', ')}</p></div>
        })}
        <p><button onClick={() => setDraft({ supplierId: '', lines: [{ ingredientId: '', qty: '', price: '' }] })}>+ Хоосон захиалга</button></p></section>}
      {draft && <PurchaseForm initial={draft} onClose={() => setDraft(null)} />}
      <h2>Нээлттэй захиалга <small className="inline">{openList.length}</small></h2>
      {openList.length === 0 && <Empty>Нээлттэй захиалга алга.</Empty>}
      {openList.map((p) => <Purchase key={p.id} p={p} />)}
      {closed.length > 0 && <p><button onClick={() => setOld(!old)}>{old ? 'Дууссаныг нуух' : `Төлсөн, цуцалсан захиалга (${closed.length})`}</button></p>}
      {old && closed.map((p) => <Purchase key={p.id} p={p} />)}
    </>
  )
}

function PurchaseForm({ initial, onClose }: { initial: { supplierId: string; lines: DraftLine[] }; onClose: () => void }) {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [supplierId, setSupplier] = useState(initial.supplierId)
  const [dueDay, setDue] = useState(addDays(today, 2))
  const [lines, setLines] = useState(initial.lines)
  const unit = (id: string) => s.ingredients.find((i) => i.id === id)?.unit ?? 'г'
  const parsed = lines.filter((l) => l.ingredientId || l.qty).map((l) => ({ ingredientId: l.ingredientId, qty: fromBig(l.qty, unit(l.ingredientId)), price: num(l.price) }))
  const total = lines.reduce((n, l) => n + (num(l.qty) * num(l.price) || 0), 0)
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); act(createPurchase({ supplierId, dueDay, lines: parsed }), onClose) }}>
      <h2>Шинэ захиалга</h2>
      <div className="fields">
        <Field label="Нийлүүлэгч"><select value={supplierId} onChange={(e) => setSupplier(e.target.value)}><option value="">Сонгох</option>{s.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Ирэх өдөр"><input type="date" min={today} value={dueDay} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
      {lines.map((l, k) => {
        const upd = (p: Partial<DraftLine>) => setLines(lines.map((x, j) => (j === k ? { ...x, ...p } : x)))
        return <div className="dish four" key={k}>
          <select aria-label="Бараа" value={l.ingredientId} onChange={(e) => upd({ ingredientId: e.target.value, price: String(s.ingredients.find((i) => i.id === e.target.value)?.pricePerBase ?? '') })}><option value="">Бараа сонгох</option>{s.ingredients.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
          <span className="qty"><Num label="Хэмжээ" value={l.qty} onChange={(v) => upd({ qty: v })} /> {bigUnit(unit(l.ingredientId))}</span>
          <span className="qty"><Num label="Үнэ" value={l.price} onChange={(v) => upd({ price: v })} /> ₮</span>
          <button type="button" aria-label="Мөр хасах" onClick={() => setLines(lines.filter((_, j) => j !== k))}>×</button></div>
      })}
      <button type="button" className="add" onClick={() => setLines([...lines, { ingredientId: '', qty: '', price: '' }])}>+ Бараа</button>
      <p>Нийт: <b>{money(total)}</b></p>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Батлуулахаар илгээх</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function Purchase({ p }: { p: PurchaseOrder }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const [receiving, setReceiving] = useState(false)
  const supplier = s.suppliers.find((x) => x.id === p.supplierId)
  const got = p.status === 'received' || p.status === 'paid'
  const late = p.status === 'approved' && p.dueDay < today
  return (
    <details className="panel" open={p.status === 'draft' || p.status === 'approved'}>
      <summary><b>{p.no} · {supplier?.name}</b> <Tag tone={late ? 'bad' : p.status === 'paid' ? 'good' : p.status === 'cancelled' ? undefined : 'warn'}>{late ? '! Хоцорсон' : purchaseStatuses[p.status]}</Tag>
        <small>{money(purchaseTotal(s, p, got))} · {got ? `ирсэн ${p.receivedDay}` : `ирэх ${p.dueDay}`}</small></summary>
      <p className="muted">Үүсгэсэн {personName(s, p.createdBy)}{p.approvedBy && ` · баталсан ${personName(s, p.approvedBy)}`}{p.receivedBy && ` · хүлээн авсан ${personName(s, p.receivedBy)}`}{p.paidBy && ` · төлсөн ${personName(s, p.paidBy)}`}</p>
      {p.note && <p className="note">{p.note}</p>}
      {receiving ? <Receive p={p} onClose={() => setReceiving(false)} />
        : <Table head={['Бараа', 'Захиалсан', ...(got ? ['Ирсэн'] : []), 'Үнэ']} rows={p.lines.map((l) => {
            const u = s.ingredients.find((i) => i.id === l.ingredientId)?.unit ?? 'г'
            return { key: l.ingredientId, cells: [ingredientName(s, l.ingredientId), quantity(l.qty, u), ...(got ? [<>{quantity(l.received ?? 0, u)}{(l.received ?? 0) < l.qty && ' ▼'}</>] : []), `${money(l.price)}/${bigUnit(u)}`] }
          })} />}
      <Err>{error}</Err>
      {!receiving && <div className="actions">
        {p.status === 'draft' && allow('stock', 'approve') && <Confirm className="primary" label="Батлах" ask={`${money(purchaseTotal(s, p))}-ийн захиалга.`} yes="Батлах" onYes={() => act(approvePurchase(p.id))} />}
        {p.status === 'approved' && allow('stock', 'edit') && <button className="primary" onClick={() => setReceiving(true)}>Хүлээж авах</button>}
        {p.status === 'received' && allow('payment', 'approve') && <Confirm className="primary" label="Төлсөн гэж тэмдэглэх" ask="Мөнгө шилжүүлэхгүй, зөвхөн тэмдэглэнэ." onYes={() => act(payPurchase(p.id))} />}
        {(p.status === 'draft' || p.status === 'approved') && allow('stock', 'edit') && <Confirm label="Цуцлах" ask="Захиалгыг цуцлах уу?" onYes={() => act(cancelPurchase(p.id))} />}
      </div>}
    </details>
  )
}

function Receive({ p, onClose }: { p: PurchaseOrder; onClose: () => void }) {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const unit = (id: string) => s.ingredients.find((i) => i.id === id)!.unit
  const [rows, setRows] = useState(() => p.lines.map((l) => ({ id: l.ingredientId, qty: toBig(l.qty, unit(l.ingredientId)), expiry: '' })))
  const [qualityOk, setQuality] = useState(true)
  const [note, setNote] = useState('')
  const upd = (id: string, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(receivePurchase(p.id, { qualityOk, note, lines: rows.map((r) => ({ ingredientId: r.id, received: fromBig(r.qty, unit(r.id)), expiry: isDay(r.expiry) ? r.expiry : null })) }), onClose) }}>
      <Table head={['Бараа', 'Ирсэн хэмжээ', 'Дуусах огноо']} rows={rows.map((r) => ({ key: r.id, cells: [ingredientName(s, r.id),
        <span className="qty"><Num label={`${ingredientName(s, r.id)}: ирсэн`} value={r.qty} onChange={(v) => upd(r.id, { qty: v })} /> {bigUnit(unit(r.id))}</span>,
        <input type="date" min={today} aria-label={`${ingredientName(s, r.id)}: дуусах огноо`} value={r.expiry} onChange={(e) => upd(r.id, { expiry: e.target.value })} />] }))} />
      <label className="check"><input type="checkbox" checked={qualityOk} onChange={(e) => setQuality(e.target.checked)} /> Чанар, шошго, гэрчилгээ шаардлага хангасан</label>
      <Field label="Тайлбар (дутуу, чанаргүй бол заавал)"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Агуулахад орлого авах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function Count() {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [counted, setCounted] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const rows = stockReport(s, today).filter((r) => r.qty > 0 || r.ingredient.minStock > 0)
  const lines = rows.filter((r) => counted[r.ingredient.id]?.trim()).map((r) => ({ ingredientId: r.ingredient.id, qty: fromBig(counted[r.ingredient.id]!, r.ingredient.unit) }))
  const last = s.counts.at(-1)
  return (
    <>
      <p className="muted">Биеэр тоолсон хэмжээгээ бичнэ. Хоосон мөр өөрчлөгдөхгүй.{last && ` Сүүлийн тооллого: ${last.day}, ${personName(s, last.by)}.`}</p>
      {done && <p role="status" className="ok">✓ Тооллого хадгалагдлаа. Зөрүү «Хөдөлгөөн» хэсэгт бий.</p>}
      <Table head={['Бараа', 'Тоолсон', 'Дансаар', 'Зөрүү']} rows={rows.map((r) => {
        const text = counted[r.ingredient.id] ?? ''
        const diff = fromBig(text, r.ingredient.unit) - r.qty
        return { key: r.ingredient.id, cells: [r.ingredient.name, <span className="qty"><Num label={`${r.ingredient.name}: тоолсон`} value={text} onChange={(v) => { setDone(false); setCounted({ ...counted, [r.ingredient.id]: v }) }} /> {bigUnit(r.ingredient.unit)}</span>,
          quantity(r.qty, r.ingredient.unit), Number.isFinite(diff) && Math.abs(diff) > 0.5 ? `${diff > 0 ? '+' : '−'}${quantity(Math.abs(diff), r.ingredient.unit)}` : '–'] }
      })} />
      <Err>{error}</Err>
      <div className="actions sticky"><Confirm className="primary" label={`Тооллого хадгалах (${lines.length})`} ask="Дансны үлдэгдэл тоолсонд таарна." onYes={() => act(recordCount(lines), () => { setCounted({}); setDone(true) })} /></div>
    </>
  )
}

function Moves() {
  const { s } = useStore()
  const list = [...s.moves].reverse()
  return (
      <Table limit={50} head={['Бараа', 'Хэмжээ', 'Төрөл', 'Дүн', 'Огноо', 'Хэн']} rows={list.map((m) => ({
        key: m.id, cells: [<>{ingredientName(s, m.ingredientId)}{m.reason && <small>{m.reason}</small>}</>, <b>{m.qty > 0 ? '+' : '−'}{quantity(Math.abs(m.qty), s.ingredients.find((i) => i.id === m.ingredientId)!.unit)}</b>,
          moveTypes[m.type], money(Math.abs(moveCost(s, m))), m.day, personName(s, m.by)],
      }))} />
  )
}

function Suppliers() {
  const { s, allow } = useStore()
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null)
  return (
    <>
      {allow('stock', 'edit') && <p><button className="primary" onClick={() => setEdit('new')}>+ Нийлүүлэгч</button></p>}
      {edit && <Modal title={edit === 'new' ? 'Шинэ нийлүүлэгч' : edit.name} onClose={() => setEdit(null)}><SupplierForm x={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /></Modal>}
      <Table head={['Нэр', 'Утас', 'Бараа', 'Захиалга', '']} rows={s.suppliers.map((x) => ({ key: x.id, cells: [x.name, x.phone || '–', s.ingredients.filter((i) => i.supplierId === x.id).length, s.purchases.filter((p) => p.supplierId === x.id).length,
        allow('stock', 'edit') ? <button onClick={() => setEdit(x)} aria-label={`${x.name} засах`}>Засах</button> : null] }))} />
      <p className="muted">Хугацаа, тоо, чанарын үнэлгээ «Тайлан» хэсэгт бий.</p>
    </>
  )
}
function SupplierForm({ x, onClose }: { x: Supplier | null; onClose: () => void }) {
  const { error, act } = useRun()
  const [name, setName] = useState(x?.name ?? '')
  const [phone, setPhone] = useState(x?.phone ?? '')
  return <form onSubmit={(e) => { e.preventDefault(); act(saveSupplier(x?.id ?? null, { name, phone }), onClose) }}>
    <div className="fields"><Field label="Нэр"><input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></Field><Field label="Утас"><input value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} /></Field></div>
    <Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div></form>
}
