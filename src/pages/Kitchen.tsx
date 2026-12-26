import { useState } from 'react'
import { acceptSlip, countKitchen, kitchenGone, kitchenWriteOff } from '../commands'
import { addDays, isDay, timeUb } from '../domain/dates'
import { countEveryDays, fullCounts, kitchenLine, kitchenNeed, kitchenOf } from '../domain/kitchen'
import { kitchenMoveTypes, type KitchenSlip } from '../domain/types'
import { quantity } from '../format'
import { useRun, useStore } from '../store'
import { bigUnit, Confirm, Err, History, Field, fromBig, ingredientName, Modal, Num, personName, Table, Tabs, Tag, toBig } from '../ui'
import { ExpiredList } from './Expiry'
import { Close, DayReport, Days, HandOver, Today } from './KitchenDay'

const tabs: [string, string][] = [['kitchen', 'Өнөөдөр'], ['kitchen-stock', 'Үлдэгдэл'], ['kitchen-days', 'Хаалтын дүн'], ['kitchen-count', 'Тооллого'], ['kitchen-moves', 'Хөдөлгөөн']]
export function KitchenPages({ sub }: { sub: string }) {
  const { allow } = useStore()
  const edit = allow('production', 'edit')
  const page = sub === 'stock' ? <Balance /> : sub === 'moves' ? <Moves /> : sub === 'count' ? <Count /> : sub === 'days' ? <Days /> : isDay(sub) ? <History from={sub}><DayReport day={sub} /></History>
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
      <ExpiredList place="kitchen" />
      <Table empty="Гал тогоонд бараа бүртгэгдээгүй. Нярав олгоход энд гарна." head={['Бараа', 'Үлдэгдэл', 'Өнөөдөр хэрэгтэй', ...(edit ? [''] : [])]} rows={rows.map((r) => ({
        key: r.i.id, cells: [<>{r.i.name} {r.qty < 0 ? <Tag tone="bad">! данс зөрсөн</Tag> : r.need > r.qty + 10 && <Tag tone="warn">дутуу</Tag>}</>, <b>{quantity(r.qty, r.i.unit)}</b>, r.need ? quantity(r.need, r.i.unit) : '–', ...(edit ? [r.qty > 0 && <Gone id={r.i.id} />] : [])],
      }))} />
      <p className="muted">Хоол эхлэхэд орц нормоор хасагдана. Дансаар байгаа ч үнэндээ байхгүй бол «Байхгүй» гэж дарна.</p>
      {writing && <Modal title="Гал тогооны барааг актлах" onClose={() => setWriting(false)}><WriteOff onClose={() => setWriting(false)} /></Modal>}
    </>
  )
}

/** Дансаар байгаа ч үнэндээ байхгүй бараа */
export function Gone({ id }: { id: string }) {
  const { s } = useStore()
  const { error, act } = useRun()
  return <><Confirm label="Байхгүй" ask={`${ingredientName(s, id)} гал тогоонд огт байхгүй юу?`} onYes={() => act(kitchenGone(id))} /><Err>{error}</Err></>
}

/** Няраваас ирсэн бараа: зөв бол нэг товшилт */
export function Incoming({ x }: { x: KitchenSlip }) {
  const { s, userId, allow } = useStore()
  const { error, act } = useRun()
  const [differs, setDiffers] = useState(false)
  return (
    <section className="panel incoming">
      <div className="head"><h2>Агуулахаас ирсэн <small className="inline">{x.lines.length} бараа</small></h2><span className="muted">{personName(s, x.sentBy)}, {timeUb(x.at)}</span></div>
      <ul className="goods">{x.lines.map((l) => <li key={l.ingredientId}><span>{ingredientName(s, l.ingredientId)}{l.expiry && <small> {l.expiry} хүртэл</small>}</span><b>{quantity(l.qty, s.ingredients.find((i) => i.id === l.ingredientId)!.unit)}</b></li>)}</ul>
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

/** 15 хоногт нэг: гал тогоонд байгаа бүх барааг тоолно */
function Count() {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const [counted, setCounted] = useState<Record<string, string>>({})
  const [done, setDone] = useState(false)
  const stock = kitchenOf(s.kitchenMoves), last = fullCounts(s).at(-1)
  const rows = s.ingredients.filter((i) => stock.get(i.id)?.qty)
  const lines = rows.filter((i) => counted[i.id]?.trim()).map((i) => ({ ingredientId: i.id, qty: fromBig(counted[i.id]!, i.unit) }))
  const left = rows.length - lines.length
  return (
    <>
      <p className="muted">{countEveryDays} хоногт нэг удаа, агуулахын тооллоготой нэг өдөр хийвэл хамгийн үнэн.{last ? ` Сүүлд: ${last.day}, ${personName(s, last.by)}. Дараагийнх: ${addDays(last.day, countEveryDays) < today ? 'хугацаа болсон' : addDays(last.day, countEveryDays)}.` : ' Одоогоор тоолоогүй.'}</p>
      {done && <p role="status" className="ok">✓ Тооллого хадгалагдлаа. Зөрүүг «Тайлан» → «Норм ба бодит» дээр үзнэ.</p>}
      {s.kitchenSlips.some((x) => x.status === 'sent') && <p className="note">Агуулахаас ирсэн барааг <a href="#kitchen">хүлээж аваагүй</a> байна. Эхлээд хүлээж авна.</p>}
      <Table empty="Гал тогоонд бараа алга." head={['Бараа', 'Тоолсон', 'Дансаар', 'Зөрүү']} rows={rows.map((i) => {
        const book = stock.get(i.id)!.qty, diff = fromBig(counted[i.id] ?? '', i.unit) - book
        return { key: i.id, cells: [i.name, <span className="qty"><Num label={`${i.name}: тоолсон`} value={counted[i.id] ?? ''} onChange={(v) => { setDone(false); setCounted({ ...counted, [i.id]: v }) }} /> {bigUnit(i.unit)}</span>, quantity(book, i.unit),
          Number.isFinite(diff) && Math.abs(diff) > 0.5 ? `${diff > 0 ? '+' : '−'}${quantity(Math.abs(diff), i.unit)}` : '–'] }
      })} />
      <Err>{error}</Err>
      {allow('production', 'edit') && rows.length > 0 && <div className="actions sticky"><Confirm className="primary" label={`Тооллого хадгалах (${lines.length} / ${rows.length})`} ask={left ? `${left} бараа тоолоогүй: дансаараа үлдэнэ.` : 'Дансны үлдэгдэл тоолсонд таарна.'} onYes={() => act(countKitchen(lines), () => { setCounted({}); setDone(true) })} /></div>}
    </>
  )
}

function Moves() {
  const { s } = useStore()
  return <><Table limit={50} head={['Бараа', 'Хэмжээ', 'Төрөл', 'Хэзээ', 'Хэн']} rows={[...s.kitchenMoves].reverse().map((m) => ({
    key: m.id, cells: [<>{ingredientName(s, m.ingredientId)}{m.reason && m.type !== 'use' && <small>{m.reason}</small>}</>, <b>{m.qty > 0 ? '+' : '−'}{quantity(Math.abs(m.qty), s.ingredients.find((i) => i.id === m.ingredientId)!.unit)}</b>, kitchenMoveTypes[m.type], timeUb(m.at), personName(s, m.by)],
  }))} /><History from="" /></>
}
