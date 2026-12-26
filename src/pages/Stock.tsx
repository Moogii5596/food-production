import { useState } from 'react'
import { addSupplierDoc, approvePurchase, cancelPurchase, cancelSlip, createPurchase, payPurchase, receivePurchase, recordCount, removeSupplierDoc, returnToStock, saveSupplier, sendToKitchen, setReserveDays, setStockLevels, writeOff } from '../commands'
import { addDays, daysBetween, isDay, timeUb } from '../domain/dates'
import { kitchenLine, kitchenNeed } from '../domain/kitchen'
import { purchaseSuggestions, purchaseTotal, receiveChecks } from '../domain/purchasing'
import { maxReserveDays, needAhead, suggestedDays } from '../domain/reserve'
import { stockReport } from '../domain/reports'
import { moveCost, stockLine, takeLots, usableQty } from '../domain/stock'
import { docKinds, moveTypes, purchaseStatuses, type DocKind, type Ingredient, type PurchaseOrder, type Supplier } from '../domain/types'
import type { Packed } from '../files'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { ExpiryPage, leftTag } from './Expiry'
import { bigUnit, Chips, Confirm, Empty, Err, Field, History, fromBig, ingredientName, Modal, Num, num, OpenFile, personName, PickFile, Table, Tabs, Tag, toBig, toChecks, YesNoList, type Answers } from '../ui'

const tabs: [string, string][] = [['stock', 'Үлдэгдэл'], ['stock-give', 'Гал тогоонд'], ['stock-expiry', 'Хугацаа'], ['stock-purchases', 'Захиалга'], ['stock-reserve', 'Нөөц'], ['stock-count', 'Тооллого'], ['stock-moves', 'Хөдөлгөөн'], ['stock-suppliers', 'Нийлүүлэгч']]
export function StockPages({ sub }: { sub: string }) {
  const { allow } = useStore()
  const edit = allow('stock', 'edit')
  const page = sub === 'give' && edit ? <Give /> : sub === 'purchases' ? <Purchases /> : sub === 'reserve' && edit ? <Reserve /> : sub === 'count' && edit ? <Count /> : sub === 'expiry' ? <ExpiryPage /> : sub === 'moves' ? <Moves /> : sub === 'suppliers' ? <Suppliers /> : <Balance />
  return <><h1>Агуулах</h1><Tabs items={tabs.filter(([k]) => edit || !['stock-count', 'stock-give', 'stock-reserve'].includes(k))} current={sub ? `stock-${sub}` : 'stock'} />{page}</>
}

function Balance() {
  const { s, today, allow } = useStore()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<'all' | 'low' | 'expiry'>('all')
  const [writing, setWriting] = useState(false)
  const [levels, setLevels] = useState<Ingredient | null>(null)
  const edit = allow('stock', 'edit')
  const all = stockReport(s, today)
  const rows = all.filter((r) => (only === 'all' || (only === 'low' ? r.low : r.expired || r.expiring)) && (r.qty > 0 || r.level.min > 0 || q || (edit && all.every((x) => !x.qty))) && r.ingredient.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <div className="head"><h2>Үлдэгдэл {money(all.reduce((n, r) => n + r.value, 0)) !== money(0) && <small className="inline">нийт {money(all.reduce((n, r) => n + r.value, 0))}</small>}</h2>{edit && <button onClick={() => setWriting(true)}>Барааг актлах</button>}</div>
      {edit && s.ingredients.every((i) => !i.maxDays) && <p className="note">Доод, дээд үлдэгдлийг цэснээс өөрөө бодуулж болно. <a href="#stock-reserve">Нөөцийн хоног оруулах</a></p>}
      <div className="filters"><input type="search" aria-label="Хайх" placeholder="Бараа хайх" value={q} onChange={(e) => setQ(e.target.value)} />
        <Chips label="Бараа шүүх" value={only} onChange={setOnly} items={[['all', 'Бүгд'], ['low', 'Дутуу', all.filter((r) => r.low).length], ['expiry', 'Хугацаа', all.filter((r) => r.expired || r.expiring).length]]} /></div>
      <Table limit={25} empty="Ийм бараа алга." head={['Бараа', 'Үлдэгдэл', 'Доод – дээд', 'Дуусах', 'Үнэлгээ', '']} rows={rows.map((r) => ({
        key: r.ingredient.id, cells: [<>{r.ingredient.name} {r.expired && <Tag tone="bad">! хугацаа дууссан</Tag>} {r.expiring && <Tag tone="warn">удахгүй дуусна</Tag>} {r.low && <Tag tone="warn">дутуу</Tag>}</>,
          <><b>{quantity(r.qty, r.ingredient.unit)}</b>{r.ingredient.maxDays > 0 && r.level.today > 0 && <small>өнөөдөр {quantity(r.level.today, r.ingredient.unit)} олгоно</small>}</>, r.level.min ? <>{quantity(r.level.min, r.ingredient.unit)}{r.level.max > r.level.min && ` – ${quantity(r.level.max, r.ingredient.unit)}`}{r.ingredient.maxDays > 0 && <small>{daysText(r.ingredient.minDays, r.ingredient.maxDays)}</small>}</> : r.ingredient.maxDays > 0 ? <small>{daysText(r.ingredient.minDays, r.ingredient.maxDays)}</small> : '–', r.expiry?.slice(5).replace('-', '.') ?? '–', money(r.value),
          edit ? <button onClick={() => setLevels(r.ingredient)} aria-label={`${r.ingredient.name}: доод, дээд үлдэгдэл`}>Доод, дээд</button> : null],
      }))} />
      {writing && <Modal title="Гэмтсэн, хугацаа дууссан барааг актлах" onClose={() => setWriting(false)}><WriteOff onClose={() => setWriting(false)} /></Modal>}
      {levels && <Modal title={levels.name} onClose={() => setLevels(null)}><Levels i={levels} onClose={() => setLevels(null)} /></Modal>}
    </>
  )
}

function Levels({ i, onClose }: { i: Ingredient; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [min, setMin] = useState(toBig(i.minStock, i.unit))
  const [max, setMax] = useState(i.maxStock ? toBig(i.maxStock, i.unit) : '')
  const [supplierId, setSupplier] = useState(i.supplierId ?? '')
  const auto = max.trim() !== ''
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(setStockLevels(i.id, { min: fromBig(min, i.unit), max: auto ? fromBig(max, i.unit) : 0, supplierId: supplierId || null }), onClose) }}>
      <div className="fields">
        <Field label={`Доод үлдэгдэл, ${bigUnit(i.unit)}`}><Num value={min} onChange={setMin} /></Field>
        <Field label={`Дээд үлдэгдэл, ${bigUnit(i.unit)}`}><Num value={max} onChange={setMax} /></Field>
        <Field label="Нийлүүлэгч"><select value={supplierId} onChange={(e) => setSupplier(e.target.value)}><option value="">–</option>{s.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      </div>
      {s.suppliers.length === 0 && <p className="note">Нийлүүлэгч бүртгээгүй байна. <a href="#stock-suppliers" onClick={onClose}>Эхлээд бүртгэнэ үү</a>.</p>}
      {i.maxDays > 0 && <p className="note">Одоо {daysText(i.minDays, i.maxDays)}ийн нөөцөөр бодож байна. Энд хадгалбал кг-аар тогтоож, өөрөө шинэчлэгдэхээ болино.</p>}
      <p className="muted">{auto ? 'Доод хэмжээнээс буумагц дээд хүртэл захиалга өөрөө үүсэж, батлуулахаар хүлээнэ.' : 'Дээд үлдэгдэл хоосон бол автоматаар захиалахгүй.'}</p>
      <Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

const daysText = (min: number, max: number) => (min === max ? `${min} хоног` : `${min}–${max} хоног`)
const presets: [string, string, string][] = [['1', '1', 'Өдөр бүр'], ['3', '7', '3–7 хоног'], ['7', '30', '7–30 хоног']]
interface ReserveRow { min: string; max: string; supplierId: string }
/** Нөөцийн хоног: бүлгээр нь нэг товшоод, онцгойг нь засна. Кг-ийг цэс, тех картын нормоос апп бодно. */
function Reserve() {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [edits, setEdits] = useState<Record<string, ReserveRow>>({})
  const ahead = needAhead(s, today)
  const saved = (i: Ingredient): ReserveRow => ({ min: i.maxDays ? String(i.minDays) : '', max: i.maxDays ? String(i.maxDays) : '', supplierId: i.supplierId ?? '' })
  const row = (i: Ingredient) => edits[i.id] ?? saved(i)
  const put = (list: Ingredient[], f: (i: Ingredient) => Partial<ReserveRow>) => setEdits({ ...edits, ...Object.fromEntries(list.map((i) => [i.id, { ...row(i), ...f(i) }])) })
  const changed = s.ingredients.filter((i) => JSON.stringify(row(i)) !== JSON.stringify(saved(i)))
  const days = (t: string) => (t.trim() ? num(t) : 0)
  const count = (t: string) => { const n = days(t); return Number.isInteger(n) && n > 0 && n <= maxReserveDays ? n : 0 }
  const noSupplier = s.ingredients.filter((i) => count(row(i).max) && !row(i).supplierId).length
  return (
    <>
      <p>Хэдэн хоногийн нөөц байлгахаа оруулна. <b>Кг-ийг цэс, тех картын нормоос апп өөрөө бодож, өдөр бүр шинэчилнэ.</b></p>
      {!ahead.ready && <p className="note">Батлагдсан цэс алга тул кг одоогоор гарахгүй. Хоногоо оруулж болно, цэс батлагдмагц бодогдоно.</p>}
      <p><button onClick={() => put(s.ingredients.filter((i) => !row(i).max.trim()), (i) => { const [min, max] = suggestedDays(i); return { min: String(min), max: String(max) } })}>Хоосныг саналаар бөглөх</button></p>
      {[...new Set(s.ingredients.map((i) => i.group))].map((group) => {
        const list = s.ingredients.filter((i) => i.group === group)
        const same = (f: (r: ReserveRow) => string) => { const all = new Set(list.map((i) => f(row(i)))); return all.size === 1 ? [...all][0]! : '' }
        return (
          <section className="panel" key={group}>
            <div className="head"><h2>{group}</h2><select aria-label={`${group}: нийлүүлэгч`} value={same((r) => r.supplierId)} onChange={(e) => put(list, () => ({ supplierId: e.target.value }))}><option value="">Нийлүүлэгч</option>{s.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            <Chips label={`${group}: бүгдэд`} value={same((r) => `${r.min}-${r.max}`)} onChange={(v) => { const [min, max] = v.split('-'); if (max) put(list, () => ({ min: min!, max })) }} items={presets.map(([min, max, name]) => [`${min}-${max}`, name])} />
            <details><summary>Бараа тус бүрээр ({list.length})</summary>
              <Table head={['Бараа', 'Доод, хоног', 'Дээд, хоног', 'Үлдэгдэл байх']} rows={list.map((i) => { const r = row(i), min = ahead.of(i.id, count(r.min)), max = ahead.of(i.id, count(r.max)); return { key: i.id, cells: [i.name,
                <span className="qty days"><Num label={`${i.name}: доод хоног`} value={r.min} onChange={(v) => put([i], () => ({ min: v }))} /></span>, <span className="qty days"><Num label={`${i.name}: дээд хоног`} value={r.max} onChange={(v) => put([i], () => ({ max: v }))} /></span>,
                max > 0 ? `${quantity(min, i.unit)}${max > min ? ` – ${quantity(max, i.unit)}` : ''}` : count(r.max) && ahead.ready ? 'энэ хугацаанд орохгүй' : '–'] } })} />
            </details>
          </section>
        )
      })}
      {noSupplier > 0 && <p className="note">{noSupplier} бараанд нийлүүлэгч алга: доод, дээд нь бодогдоно, харин автомат захиалга үүсэхгүй. {s.suppliers.length === 0 && <a href="#stock-suppliers">Нийлүүлэгч бүртгэх</a>}</p>}
      <p className="muted">Маргаашаас эхэлж тоолно. Цэс батлагдаагүй өдрийг сүүлийн 3 хүртэл долоо хоногийн дунджаар бодно.</p>
      <Err>{error}</Err>
      <div className="actions sticky"><button className="primary" disabled={!changed.length} onClick={() => act(setReserveDays(changed.map((i) => { const r = row(i); return { ingredientId: i.id, minDays: days(r.min), maxDays: days(r.max), supplierId: r.supplierId || null } })), () => setEdits({}))}>Хадгалах ({changed.length})</button></div>
    </>
  )
}

/** Няравын гол дэлгэц: гал тогоонд ямар бараа хэдийг өгөх вэ. Хоол, жор харагдахгүй. */
function Give() {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [until, setUntil] = useState<'0' | '1'>('0')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [extra, setExtra] = useState<string[]>([])
  const [returning, setReturning] = useState(false)
  const need = kitchenNeed(s, today, addDays(today, Number(until)))
  const free = (i: Ingredient) => usableQty(stockLine(s, i.id), today)
  const rows = [...need.filter((x) => x.give > 0), ...extra.filter((id) => !need.some((x) => x.ingredient.id === id && x.give > 0)).map((id) => ({ ingredient: s.ingredients.find((i) => i.id === id)!, give: 0, have: Math.max(0, kitchenLine(s, id).qty) }))]
    .map((x) => { const have = free(x.ingredient); const start = Math.min(x.give, have); return { ...x, free: have, text: edits[x.ingredient.id] ?? (start ? toBig(start, x.ingredient.unit) : x.give ? '0' : ''), start } })
  const lines = rows.filter((r) => r.text.trim() !== '').map((r) => ({ ingredientId: r.ingredient.id, qty: edits[r.ingredient.id] === undefined ? r.start : fromBig(r.text, r.ingredient.unit) }))
  const count = lines.filter((l) => l.qty > 0).length
  const reset = () => { setEdits({}); setExtra([]) }
  const recent = [...s.kitchenSlips].reverse(), open = recent.filter((x) => x.status === 'sent')
  const text = (x: (typeof recent)[number]) => x.lines.map((l) => { const i = s.ingredients.find((y) => y.id === l.ingredientId)!; return `${i.name} ${quantity(l.qty, i.unit)}` }).join(', ')
  return (
    <>
      {open.length > 0 && <section><h2>Гал тогоо хүлээж аваагүй</h2>{open.map((x) => <div className="panel" key={x.id}><div className="head"><b>{timeUb(x.at)}, {x.lines.length} бараа</b><Confirm label="Цуцлах" ask="Бараа агуулахад буцна." onYes={() => act(cancelSlip(x.id))} /></div><p>{text(x)}</p></div>)}</section>}
      <div className="head"><h2>Гал тогоонд өгөх бараа</h2><Chips label="Хугацаа" value={until} onChange={(v) => { setUntil(v); reset() }} items={[['0', 'Өнөөдөр'], ['1', 'Маргааш хүртэл']]} /></div>
      {rows.length === 0 ? <Empty>{need.length ? 'Энэ хугацаанд хэрэгтэй бүх бараа гал тогоонд байгаа эсвэл олгогдсон.' : 'Энэ хугацаанд батлагдсан цэс алга.'}</Empty>
        : <Table head={['Бараа', 'Өгөх', 'Агуулахад', 'Гал тогоонд']} rows={rows.map((r) => ({ key: r.ingredient.id, cells: [<>{r.ingredient.name} {r.give > r.free && <Tag tone="bad">! {quantity(r.give - r.free, r.ingredient.unit)} дутна</Tag>}</>,
            <span className="qty"><Num label={`${r.ingredient.name}: өгөх`} value={r.text} onChange={(v) => setEdits({ ...edits, [r.ingredient.id]: v })} /> {bigUnit(r.ingredient.unit)}</span>, <>{quantity(r.free, r.ingredient.unit)}{(() => { const qty = lines.find((l) => l.ingredientId === r.ingredient.id)?.qty ?? 0, lots = takeLots(stockLine(s, r.ingredient.id).lots, qty, today).taken; return lots.some((l) => l.expiry) && <small>эхлээд: {lots.map((l) => `${quantity(l.qty, r.ingredient.unit)} (${l.expiry ?? 'огноогүй'})`).join(', ')}</small> })()}</>, quantity(r.have, r.ingredient.unit)] }))} />}
      <Err>{error}</Err>
      <div className="actions">
        {rows.length > 0 && <button className="primary" disabled={!count} onClick={() => act(sendToKitchen(lines), reset)}>Олгох ({count})</button>}
        <select aria-label="Өөр бараа нэмэх" value="" onChange={(e) => setExtra([...extra, e.target.value])}><option value="">+ Өөр бараа нэмэх</option>{s.ingredients.filter((i) => free(i) > 0 && !rows.some((r) => r.ingredient.id === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <button onClick={() => setReturning(true)}>Гал тогооноос буцаалт авах</button>
      </div>
      <h2>Сүүлийн олголт</h2>
      <Table limit={10} head={['Хэзээ', 'Бараа', 'Төлөв', 'Хүлээн авсан']} rows={recent.filter((x) => x.status !== 'sent').map((x) => { const short = x.lines.filter((l) => l.received !== null && l.received < l.qty); return { key: x.id, cells: [timeUb(x.at), x.lines.length,
        x.status === 'cancelled' ? <Tag>Цуцалсан</Tag> : short.length ? <><Tag tone="warn">{short.length} дутуу</Tag><small>{x.note}</small></> : <Tag tone="good">✓ Хүлээн авсан</Tag>, personName(s, x.receivedBy)] } })} />
      {returning && <Modal title="Гал тогооноос буцаалт авах" onClose={() => setReturning(false)}><Return onClose={() => setReturning(false)} /></Modal>}
    </>
  )
}
function Return({ onClose }: { onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [id, setId] = useState('')
  const [qty, setQty] = useState('')
  const i = s.ingredients.find((x) => x.id === id)
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (i) act(returnToStock([{ ingredientId: id, qty: fromBig(qty, i.unit) }]), onClose) }}>
      <div className="fields">
        <Field label="Бараа"><select required value={id} onChange={(e) => setId(e.target.value)}><option value="">Сонгох</option>{s.ingredients.filter((x) => kitchenLine(s, x.id).qty > 0).map((x) => <option key={x.id} value={x.id}>{x.name} ({quantity(kitchenLine(s, x.id).qty, x.unit)})</option>)}</select></Field>
        <Field label={`Хэмжээ${i ? `, ${bigUnit(i.unit)}` : ''}`}><Num value={qty} onChange={setQty} /></Field>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">Буцааж авах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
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
      {edit && !draft && <section><h2>Захиалах санал <small className="inline">цэс, доод ба дээд үлдэгдлээс</small></h2>
        {need.length === 0 && <Empty>Одоогоор дутагдах бараа алга.</Empty>}
        {[...s.suppliers, { id: '', name: 'Нийлүүлэгч сонгоогүй' }].map((sup) => {
          const lines = need.filter((x) => (s.suppliers.some((y) => y.id === x.ingredient.supplierId) ? x.ingredient.supplierId : '') === sup.id)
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
      <summary><b>{p.no} · {supplier?.name}</b> {p.auto && <Tag>автомат</Tag>} <Tag tone={late ? 'bad' : p.status === 'paid' ? 'good' : p.status === 'cancelled' ? undefined : 'warn'}>{late ? '! Хоцорсон' : p.status === 'cancelled' && p.receivedDay ? 'Буцаасан' : purchaseStatuses[p.status]}</Tag>
        <small>{money(purchaseTotal(s, p, got))} · {got ? `ирсэн ${p.receivedDay}` : `ирэх ${p.dueDay}`}</small></summary>
      <p className="muted">{p.auto ? 'Доод үлдэгдлээс буусан тул программ үүсгэсэн' : `Үүсгэсэн ${personName(s, p.createdBy)}`}{p.approvedBy && ` · баталсан ${personName(s, p.approvedBy)}`}{p.receivedBy && ` · хүлээн авсан ${personName(s, p.receivedBy)}`}{p.paidBy && ` · төлсөн ${personName(s, p.paidBy)}`}</p>
      {p.note && <p className="note">{p.note}</p>}
      {receiving ? <Receive p={p} onClose={() => setReceiving(false)} />
        : <Table head={['Бараа', 'Захиалсан', ...(got ? ['Ирсэн'] : []), 'Үнэ']} rows={p.lines.map((l) => {
            const u = s.ingredients.find((i) => i.id === l.ingredientId)?.unit ?? 'г'
            return { key: l.ingredientId, cells: [ingredientName(s, l.ingredientId), quantity(l.qty, u), ...(got ? [<>{quantity(l.received ?? 0, u)}{(l.received ?? 0) < l.qty && ' ▼'}</>] : []), `${money(l.price)}/${bigUnit(u)}`] }
          })} />}
      {p.status !== 'cancelled' && !receiving && <DocList supplierId={p.supplierId} purchaseId={p.id} />}
      <Err>{error}</Err>
      {!receiving && <div className="actions">
        {p.status === 'draft' && allow('stock', 'approve') && <Confirm className="primary" label="Батлах" ask={`${money(purchaseTotal(s, p))}-ийн захиалга.`} yes="Батлах" onYes={() => act(approvePurchase(p.id, purchaseTotal(s, p)))} />}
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
  const [rows, setRows] = useState(() => p.lines.map((l) => ({ id: l.ingredientId, qty: toBig(l.qty, unit(l.ingredientId)), back: '', expiry: '', madeDay: '' })))
  const [answers, setAnswers] = useState<Answers>({})
  const [note, setNote] = useState('')
  const upd = (id: string, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const back = (r: (typeof rows)[number]) => (r.back.trim() ? fromBig(r.back, unit(r.id)) : 0)
  const returned = rows.filter((r) => back(r) !== 0)
  const checks = toChecks(answers), unexplained = returned.length > 0 && checks.length === receiveChecks.length && checks.every((x) => x.ok)
  // Аль бараа буцсан нь захиалгын тайлбарт үлдэнэ
  const fullNote = note.trim() && returned.length ? `${note.trim()}. Буцаасан: ${returned.map((r) => `${ingredientName(s, r.id)} ${quantity(back(r), unit(r.id))}`).join(', ')}`.slice(0, 500) : note
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(receivePurchase(p.id, { checks: toChecks(answers), note: fullNote, lines: rows.map((r) => ({ ingredientId: r.id, received: fromBig(r.qty, unit(r.id)) - back(r), expiry: isDay(r.expiry) ? r.expiry : null, madeDay: isDay(r.madeDay) ? r.madeDay : null })) }), onClose) }}>
      <Table head={['Бараа', 'Ирсэн', 'Үүнээс буцаасан', 'Үйлдвэрлэсэн', 'Дуусах']} rows={rows.map((r) => ({ key: r.id, cells: [ingredientName(s, r.id),
        <span className="qty"><Num label={`${ingredientName(s, r.id)}: ирсэн`} value={r.qty} onChange={(v) => upd(r.id, { qty: v })} /> {bigUnit(unit(r.id))}</span>,
        <span className="qty"><Num label={`${ingredientName(s, r.id)}: буцаасан`} value={r.back} onChange={(v) => upd(r.id, { back: v })} /> {bigUnit(unit(r.id))}</span>,
        <input type="date" max={today} aria-label={`${ingredientName(s, r.id)}: үйлдвэрлэсэн огноо`} value={r.madeDay} onChange={(e) => upd(r.id, { madeDay: e.target.value })} />,
        <input type="date" min={today} aria-label={`${ingredientName(s, r.id)}: дуусах огноо`} value={r.expiry} onChange={(e) => upd(r.id, { expiry: e.target.value })} />] }))} />
      <p className="muted">Огноо заавал биш. Оруулбал дуусахаас нь өмнө сануулна.</p>
      <YesNoList items={receiveChecks} value={answers} onChange={setAnswers} />
      <p className="muted">«Үгүй» гарсан барааг «Буцаасан»-д бичнэ. Тэр хэмжээ агуулахад орохгүй, төлбөрт тооцогдохгүй. А/406, 7.4</p>
      {unexplained && <p className="note">Буцаасан шалтгаандаа дээрээс «Үгүй» гэж сонгоно уу.</p>}
      <Field label="Тайлбар (дутуу, буцаасан бол заавал)"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
      <Err>{error}</Err>
      <div className="actions"><button className="primary" disabled={unexplained}>Агуулахад орлого авах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function Count() {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [counted, setCounted] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const rows = stockReport(s, today).filter((r) => r.qty > 0 || r.level.min > 0)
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
      <><Table limit={50} head={['Бараа', 'Хэмжээ', 'Төрөл', 'Дүн', 'Огноо', 'Хэн']} rows={list.map((m) => ({
        key: m.id, cells: [<>{ingredientName(s, m.ingredientId)}{m.reason && <small>{m.reason}</small>}</>, <b>{m.qty > 0 ? '+' : '−'}{quantity(Math.abs(m.qty), s.ingredients.find((i) => i.id === m.ingredientId)!.unit)}</b>,
          moveTypes[m.type], money(Math.abs(moveCost(s, m))), m.day, personName(s, m.by)],
      }))} /><History from="" /></>
  )
}

function Suppliers() {
  const { s, allow } = useStore()
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null)
  const [docs, setDocs] = useState<Supplier | null>(null)
  return (
    <>
      {allow('stock', 'edit') && <p><button className="primary" onClick={() => setEdit('new')}>+ Нийлүүлэгч</button></p>}
      {edit && <Modal title={edit === 'new' ? 'Шинэ нийлүүлэгч' : edit.name} onClose={() => setEdit(null)}><SupplierForm x={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /></Modal>}
      {docs && <Modal title={`${docs.name}: бичиг баримт`} onClose={() => setDocs(null)}><DocList supplierId={docs.id} purchaseId={null} /></Modal>}
      <Table head={['Нэр', 'Утас', 'Бараа', 'Захиалга', 'Бичиг баримт', '']} rows={s.suppliers.map((x) => ({ key: x.id, cells: [x.name, x.phone || '–', s.ingredients.filter((i) => i.supplierId === x.id).length, s.purchases.filter((p) => p.supplierId === x.id).length,
        <button onClick={() => setDocs(x)} aria-label={`${x.name}: бичиг баримт`}>Бичиг ({s.supplierDocs.filter((d) => d.supplierId === x.id && !d.removedDay).length})</button>,
        allow('stock', 'edit') ? <button onClick={() => setEdit(x)} aria-label={`${x.name} засах`}>Засах</button> : null] }))} />
      <p className="muted">Хугацаа, тоо, чанарын үнэлгээ «Тайлан» хэсэгт бий.</p>
    </>
  )
}
/** Гэрээ, шинжилгээний бичиг: зураг эсвэл PDF. Захиалга дээр бол зөвхөн тэр ирэлтийнх. */
function DocList({ supplierId, purchaseId }: { supplierId: string; purchaseId: string | null }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const [adding, setAdding] = useState(false)
  const list = s.supplierDocs.filter((d) => d.supplierId === supplierId && !d.removedDay && (!purchaseId || d.purchaseId === purchaseId)).reverse(), edit = allow('stock', 'edit')
  return (
    <>
      {list.length > 0 && <ul className="list">{list.map((d) => <li key={d.id}><div><span><b>{docKinds[d.kind]}</b> {d.until && leftTag(daysBetween(today, d.until))}<small>{d.day}, {personName(s, d.by)}{!purchaseId && d.purchaseId && ` · ${s.purchases.find((p) => p.id === d.purchaseId)?.no}`}{d.note && ` · ${d.note}`}</small>
        <span className="actions">{d.fileIds.map((f, i) => <OpenFile key={f} id={f} label={d.fileIds.length > 1 ? `Нээх ${i + 1}` : 'Нээх'} name={`${docKinds[d.kind]} ${d.day}${d.fileIds.length > 1 ? `, ${i + 1}` : ''}`} />)}{edit && <Confirm label="Хүчингүй" ask="Жагсаалтаас хасна." onYes={() => act(removeSupplierDoc(d.id))} />}</span></span></div></li>)}</ul>}
      {!list.length && !purchaseId && !adding && <Empty>Бичиг баримт алга.</Empty>}
      <Err>{error}</Err>
      {edit && (adding ? <DocForm supplierId={supplierId} purchaseId={purchaseId} onClose={() => setAdding(false)} /> : <p><button type="button" onClick={() => setAdding(true)}>+ {purchaseId ? 'Шинжилгээ, гэрчилгээ' : 'Бичиг баримт'}</button></p>)}
    </>
  )
}
function DocForm({ supplierId, purchaseId, onClose }: { supplierId: string; purchaseId: string | null; onClose: () => void }) {
  const { today } = useStore()
  const { error, send, busy } = useRun()
  const [kind, setKind] = useState<DocKind>(purchaseId ? 'analysis' : 'contract')
  const [note, setNote] = useState('')
  const [until, setUntil] = useState('')
  const [files, setFiles] = useState<Packed[]>([])
  return (
    <form onSubmit={(e) => { e.preventDefault(); void send(files, (fileIds) => addSupplierDoc({ supplierId, purchaseId, kind, note, fileIds, until: isDay(until) ? until : null }), onClose) }}>
      <Chips label="Төрөл" value={kind} onChange={setKind} items={Object.entries(docKinds) as [DocKind, string][]} />
      <div className="fields">
        <Field label="Хүчинтэй хугацаа (заавал биш)"><input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
        <Field label="Тайлбар (заавал биш)"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      {files.length > 0 && <ul className="list">{files.map((f, i) => <li key={i}><div><span>{f.name}<small>{Math.max(1, Math.round(f.size / 1000))} КБ</small></span><button type="button" aria-label={`${f.name}: хасах`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button></div></li>)}</ul>}
      <PickFile label={files.length ? '+ Хуудас нэмэх' : 'Зураг эсвэл PDF сонгох'} onPick={(x) => setFiles([...files, ...x].slice(0, 10))} />
      <Err>{error}</Err>
      <div className="actions"><button className="primary" disabled={!files.length || busy}>{busy ? 'Хадгалж байна…' : 'Хадгалах'}</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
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
