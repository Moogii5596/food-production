import { useState } from 'react'
import { acceptHandover, acceptSlip, countKitchen, kitchenWriteOff } from '../commands'
import { timeUb } from '../domain/dates'
import { kitchenLine, kitchenNeed, kitchenOf, openHandover } from '../domain/kitchen'
import { kitchenCountKinds, kitchenMoveTypes, type KitchenCount, type KitchenSlip } from '../domain/types'
import { quantity } from '../format'
import { useRun, useStore } from '../store'
import { bigUnit, Chips, Confirm, Empty, Err, Field, fromBig, ingredientName, Modal, Num, personName, Table, Tabs, Tag, toBig } from '../ui'

export function KitchenPages({ sub }: { sub: string }) {
  const { allow } = useStore()
  const edit = allow('production', 'edit')
  const tabs: [string, string][] = [['kitchen', 'Үлдэгдэл'], ...(edit ? [['kitchen-count', 'Тоолох'] as [string, string]] : []), ['kitchen-moves', 'Хөдөлгөөн']]
  return <><h1>Гал тогоо</h1><Tabs items={tabs} current={sub ? `kitchen-${sub}` : 'kitchen'} />{sub === 'count' && edit ? <Count /> : sub === 'moves' ? <Moves /> : <Balance />}</>
}

function Balance() {
  const { s, today, userId, allow } = useStore()
  const { error, act } = useRun()
  const [writing, setWriting] = useState(false)
  const edit = allow('production', 'edit')
  const handover = openHandover(s)
  const need = new Map(kitchenNeed(s, today, today).map((x) => [x.ingredient.id, x.required]))
  const stock = kitchenOf(s.kitchenMoves)
  const rows = s.ingredients.map((i) => ({ i, qty: stock.get(i.id)?.qty ?? 0, need: need.get(i.id) ?? 0 })).filter((r) => r.qty || r.need)
    .sort((a, b) => Number(b.need > b.qty) - Number(a.need > a.qty))
  return (
    <>
      {s.kitchenSlips.filter((x) => x.status === 'sent').map((x) => <Incoming key={x.id} x={x} />)}
      {handover && <section className="note row"><span><b>{personName(s, handover.by)} ээлжээ хүлээлгэж өгсөн</b><small>{timeUb(handover.at)} · {handover.lines.length} бараа тоолсон</small></span>
        {edit && handover.by !== userId && <button className="primary" onClick={() => act(acceptHandover(handover.id))}>Ээлж хүлээж авлаа</button>}</section>}
      <Err>{error}</Err>
      <div className="head"><h2>Гал тогоонд байгаа</h2>{edit && <div className="actions"><a className="button" href="#kitchen-count">Тоолох</a><button onClick={() => setWriting(true)}>Актлах</button></div>}</div>
      <Table empty="Гал тогоонд бараа бүртгэгдээгүй. Нярав олгоход энд гарна." head={['Бараа', 'Үлдэгдэл', 'Өнөөдөр хэрэгтэй']} rows={rows.map((r) => ({
        key: r.i.id, cells: [<>{r.i.name} {r.qty < 0 ? <Tag tone="bad">! тоолж засна</Tag> : r.need > r.qty + 10 && <Tag tone="warn">дутуу</Tag>}</>, <b>{quantity(r.qty, r.i.unit)}</b>, r.need ? quantity(r.need, r.i.unit) : '–'],
      }))} />
      <p className="muted">Хоол эхлэхэд орц нормоор хасагдана. Тоолоход бодит хэмжээ болно.</p>
      {writing && <Modal title="Гал тогооны барааг актлах" onClose={() => setWriting(false)}><WriteOff onClose={() => setWriting(false)} /></Modal>}
    </>
  )
}

/** Няраваас ирсэн бараа: зөв бол нэг товшилт */
function Incoming({ x }: { x: KitchenSlip }) {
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

function Count() {
  const { s } = useStore()
  const { error, act } = useRun()
  const [kind, setKind] = useState<KitchenCount['kind']>('day')
  const [counted, setCounted] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const rows = s.ingredients.map((i) => ({ i, qty: kitchenLine(s, i.id).qty })).filter((r) => r.qty)
  const lines = rows.filter((r) => counted[r.i.id]?.trim()).map((r) => {
    const text = counted[r.i.id]!
    return { ingredientId: r.i.id, qty: text === toBig(r.qty, r.i.unit) ? r.qty : fromBig(text, r.i.unit) }
  })
  const last = s.kitchenCounts.at(-1)
  const waiting = s.kitchenSlips.some((x) => x.status === 'sent')
  return (
    <>
      <Chips label="Тооллогын төрөл" value={kind} onChange={setKind} items={Object.entries(kitchenCountKinds) as [KitchenCount['kind'], string][]} />
      {waiting && <p className="note">Хүлээж аваагүй бараа байна. <a href="#kitchen">Эхлээд хүлээж авна уу</a>, эс бөгөөс зөрүү гарна.</p>}
      <p className="muted">Биеэр тоолсон хэмжээгээ бичнэ. Хоосон мөр өөрчлөгдөхгүй.{last && ` Сүүлд: ${timeUb(last.at)}, ${personName(s, last.by)}.`}</p>
      {done && <p role="status" className="ok">✓ Тооллого хадгалагдлаа.{kind === 'shift' && ' Дараагийн ээлж «Ээлж хүлээж авлаа» дээр дарна.'}</p>}
      {rows.length === 0 ? <Empty>Тоолох бараа алга.</Empty> : <>
        <Table head={['Бараа', 'Тоолсон', 'Байх ёстой', 'Зөрүү']} rows={rows.map((r) => {
          const text = counted[r.i.id] ?? ''
          const diff = fromBig(text, r.i.unit) - r.qty
          return { key: r.i.id, cells: [r.i.name, <span className="qty"><Num label={`${r.i.name}: тоолсон`} value={text} onChange={(v) => { setDone(false); setCounted({ ...counted, [r.i.id]: v }) }} /> {bigUnit(r.i.unit)}</span>,
            quantity(r.qty, r.i.unit), Number.isFinite(diff) && Math.abs(diff) > 0.5 ? `${diff > 0 ? '+' : '−'}${quantity(Math.abs(diff), r.i.unit)}` : '–'] }
        })} />
        <Err>{error}</Err>
        <div className="actions sticky"><Confirm className="primary" label={`${kind === 'shift' ? 'Тоолоод хүлээлгэх' : 'Тооллого хадгалах'} (${lines.length} / ${rows.length})`} ask={lines.length < rows.length ? `${rows.length - lines.length} бараа тоолоогүй үлдэнэ.` : 'Үлдэгдэл тоолсонд таарна.'} onYes={() => act(countKitchen(kind, lines), () => { setCounted({}); setDone(true) })} /></div>
      </>}
    </>
  )
}

function Moves() {
  const { s } = useStore()
  return <Table limit={50} head={['Бараа', 'Хэмжээ', 'Төрөл', 'Хэзээ', 'Хэн']} rows={[...s.kitchenMoves].reverse().map((m) => ({
    key: m.id, cells: [<>{ingredientName(s, m.ingredientId)}{m.reason && m.type === 'waste' && <small>{m.reason}</small>}</>, <b>{m.qty > 0 ? '+' : '−'}{quantity(Math.abs(m.qty), s.ingredients.find((i) => i.id === m.ingredientId)!.unit)}</b>, kitchenMoveTypes[m.type], timeUb(m.at), personName(s, m.by)],
  }))} />
}
