import { useState } from 'react'
import { acceptSlip, kitchenWriteOff } from '../commands'
import { isDay, timeUb } from '../domain/dates'
import { kitchenLine, kitchenNeed, kitchenOf } from '../domain/kitchen'
import { kitchenMoveTypes, type KitchenSlip } from '../domain/types'
import { quantity } from '../format'
import { useRun, useStore } from '../store'
import { bigUnit, Err, Field, fromBig, ingredientName, Modal, Num, personName, Table, Tabs, Tag, toBig } from '../ui'
import { Close, DayReport, Days, HandOver, Today } from './KitchenDay'

const tabs: [string, string][] = [['kitchen', 'Өнөөдөр'], ['kitchen-stock', 'Үлдэгдэл'], ['kitchen-days', 'Хаалтын дүн'], ['kitchen-moves', 'Хөдөлгөөн']]
export function KitchenPages({ sub }: { sub: string }) {
  const { allow } = useStore()
  const edit = allow('production', 'edit')
  const page = sub === 'stock' ? <Balance /> : sub === 'moves' ? <Moves /> : sub === 'days' ? <Days /> : isDay(sub) ? <DayReport day={sub} />
    : sub === 'handover' && edit ? <HandOver /> : sub === 'close' && edit ? <Close /> : <Today />
  return <><h1>Гал тогоо</h1><Tabs items={tabs} current={isDay(sub) ? 'kitchen-days' : sub === 'handover' || sub === 'close' || !sub ? 'kitchen' : `kitchen-${sub}`} />{page}</>
}

function Balance() {
  const { s, today, allow } = useStore()
  const [writing, setWriting] = useState(false)
  const edit = allow('production', 'edit')
  const need = new Map(kitchenNeed(s, today, today).map((x) => [x.ingredient.id, x.required]))
  const stock = kitchenOf(s.kitchenMoves)
  const rows = s.ingredients.map((i) => ({ i, qty: stock.get(i.id)?.qty ?? 0, need: need.get(i.id) ?? 0 })).filter((r) => r.qty || r.need)
    .sort((a, b) => Number(b.need > b.qty) - Number(a.need > a.qty))
  return (
    <>
      <div className="head"><h2>Гал тогоонд байгаа</h2>{edit && <button onClick={() => setWriting(true)}>Актлах</button>}</div>
      <Table empty="Гал тогоонд бараа бүртгэгдээгүй. Нярав олгоход энд гарна." head={['Бараа', 'Үлдэгдэл', 'Өнөөдөр хэрэгтэй']} rows={rows.map((r) => ({
        key: r.i.id, cells: [<>{r.i.name} {r.qty < 0 ? <Tag tone="bad">! тоолж засна</Tag> : r.need > r.qty + 10 && <Tag tone="warn">дутуу</Tag>}</>, <b>{quantity(r.qty, r.i.unit)}</b>, r.need ? quantity(r.need, r.i.unit) : '–'],
      }))} />
      <p className="muted">Хоол эхлэхэд орц нормоор хасагдана. Ээлж хүлээлцэх, өдрийн хаалтын тооллогоор бодит хэмжээ болно.</p>
      {writing && <Modal title="Гал тогооны барааг актлах" onClose={() => setWriting(false)}><WriteOff onClose={() => setWriting(false)} /></Modal>}
    </>
  )
}

/** Няраваас ирсэн бараа: зөв бол нэг товшилт */
export function Incoming({ x }: { x: KitchenSlip }) {
  const { s, userId, allow } = useStore()
  const { error, act } = useRun()
  const [differs, setDiffers] = useState(false)
  return (
    <section className="panel incoming">
      <div className="head"><h2>Агуулахаас ирсэн <small className="inline">{x.lines.length} бараа</small></h2><span className="muted">{personName(s, x.sentBy)}, {timeUb(x.at)}</span></div>
      <ul className="goods">{x.lines.map((l) => <li key={l.ingredientId}><span>{ingredientName(s, l.ingredientId)}</span><b>{quantity(l.qty, s.ingredients.find((i) => i.id === l.ingredientId)!.unit)}</b></li>)}</ul>
      <Err>{error}</Err>
      {allow('production', 'edit') && x.sentBy !== userId ? <div className="actions"><button className="primary" onClick={() => act(acceptSlip(x.id, null, ''))}>Бүгдийг хүлээж авлаа</button><button onClick={() => setDiffers(true)}>Зөрүүтэй</button></div>
        : <p className="muted">Гал тогоо хүлээж аваагүй байна.</p>}
      {differs && <Modal title="Зөрүүтэй хүлээж авах" onClose={() => setDiffers(false)}><Differs x={x} onClose={() => setDiffers(false)} /></Modal>}
    </section>
  )
}
function Differs({ x, onClose }: { x: KitchenSlip; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const unit = (id: string) => s.ingredients.find((i) => i.id === id)!.unit
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(x.lines.map((l) => [l.ingredientId, toBig(l.qty, unit(l.ingredientId))])))
  const [note, setNote] = useState('')
  // Хөндөөгүй мөрийг бөөрөнхийлөлтгүй, яг олгосноор нь
  const lines = x.lines.map((l) => ({ ingredientId: l.ingredientId, qty: qty[l.ingredientId] === toBig(l.qty, unit(l.ingredientId)) ? l.qty : fromBig(qty[l.ingredientId]!, unit(l.ingredientId)) }))
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(acceptSlip(x.id, lines, note), onClose) }}>
      <p className="muted">Бодитоор ирсэн хэмжээг засна. Дутуу нь агуулахын дансанд буцна.</p>
      <Table head={['Бараа', 'Ирсэн', 'Олгосон']} rows={x.lines.map((l) => ({ key: l.ingredientId, cells: [ingredientName(s, l.ingredientId),
        <span className="qty"><Num label={`${ingredientName(s, l.ingredientId)}: ирсэн`} value={qty[l.ingredientId]!} onChange={(v) => setQty({ ...qty, [l.ingredientId]: v })} /> {bigUnit(unit(l.ingredientId))}</span>, quantity(l.qty, unit(l.ingredientId))] }))} />
      <Field label="Тайлбар"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Хүлээж авах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function WriteOff({ onClose }: { onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [id, setId] = useState('')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')
  const i = s.ingredients.find((x) => x.id === id)
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (i) act(kitchenWriteOff(id, fromBig(qty, i.unit), reason), onClose) }}>
      <div className="fields">
        <Field label="Бараа"><select required value={id} onChange={(e) => setId(e.target.value)}><option value="">Сонгох</option>{s.ingredients.filter((x) => kitchenLine(s, x.id).qty > 0).map((x) => <option key={x.id} value={x.id}>{x.name} ({quantity(kitchenLine(s, x.id).qty, x.unit)})</option>)}</select></Field>
        <Field label={`Хэмжээ${i ? `, ${bigUnit(i.unit)}` : ''}`}><Num value={qty} onChange={setQty} /></Field>
        <Field label="Шалтгаан"><input list="kitchen-waste" value={reason} maxLength={100} onChange={(e) => setReason(e.target.value)} /></Field>
        <datalist id="kitchen-waste">{['Ялзарсан', 'Хугацаа дууссан', 'Асгарсан', 'Түлэгдсэн'].map((x) => <option key={x} value={x} />)}</datalist>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">Актлах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function Moves() {
  const { s } = useStore()
  return <Table limit={50} head={['Бараа', 'Хэмжээ', 'Төрөл', 'Хэзээ', 'Хэн']} rows={[...s.kitchenMoves].reverse().map((m) => ({
    key: m.id, cells: [<>{ingredientName(s, m.ingredientId)}{m.reason && m.type === 'waste' && <small>{m.reason}</small>}</>, <b>{m.qty > 0 ? '+' : '−'}{quantity(Math.abs(m.qty), s.ingredients.find((i) => i.id === m.ingredientId)!.unit)}</b>, kitchenMoveTypes[m.type], timeUb(m.at), personName(s, m.by)],
  }))} />
}
