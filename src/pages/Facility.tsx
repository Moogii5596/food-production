import { useState } from 'react'
import { closeRepair, countSupply, issueSupply, receiveSupply, recordService, reportProblem, retireEquipment, saveEquipment, saveSupply, writeOffSupply } from '../commands'
import { daysBetween } from '../domain/dates'
import { equipmentStatus, openRepairs, supplyStatus } from '../domain/facility'
import { fullName } from '../domain/names'
import { maintenanceKinds, supplyGroups, supplyMoveTypes, type Equipment, type Maintenance, type Supply, type SupplyGroup } from '../domain/types'
import { money } from '../format'
import { useRun, useStore } from '../store'
import { Chips, Empty, Err, Field, Modal, Num, num, personName, Table, Tabs, Tag } from '../ui'

const amount = (n: number, unit: string) => `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${unit}`

export function FacilityPages({ sub }: { sub: string }) {
  const { s } = useStore()
  const one = s.equipment.find((e) => e.id === sub)
  if (one) return <EquipmentPage key={one.id} e={one} />
  const page = sub === 'repairs' ? <Repairs /> : sub === 'supplies' ? <Supplies /> : sub === 'moves' ? <SupplyMoves /> : <EquipmentList reporting={sub === 'report'} />
  return <><h1>Аж ахуй</h1><Tabs current={sub && sub !== 'report' ? `facility-${sub}` : 'facility'} items={[['facility', 'Төхөөрөмж'], ['facility-repairs', 'Засвар'], ['facility-supplies', 'Бараа'], ['facility-moves', 'Хөдөлгөөн']]} />{page}</>
}

type Row = ReturnType<typeof equipmentStatus>[number]
const stateTag = (r: Row) => r.equipment.retiredDay ? <Tag>Ашиглалтаас гарсан</Tag> : r.stopped ? <Tag tone="bad">! Ажиллахгүй</Tag> : r.open.length ? <Tag tone="warn">Эвдрэлтэй</Tag> : <Tag tone="good">✓ Хэвийн</Tag>
const serviceText = (r: Row) => r.daysLeft === null ? 'үйлчилгээ төлөвлөөгүй' : r.daysLeft < 0 ? `үйлчилгээ ${-r.daysLeft} хоног хоцорсон` : `үйлчилгээ ${r.daysLeft} хоногийн дараа`

function EquipmentList({ reporting }: { reporting: boolean }) {
  const { s, today, allow } = useStore()
  const [show, setShow] = useState<'live' | 'bad' | 'due' | 'old'>('live')
  const [open, setOpen] = useState<'new' | 'report' | null>(reporting ? 'report' : null)
  const all = equipmentStatus(s, today)
  const live = all.filter((r) => !r.equipment.retiredDay)
  const lists = { live, bad: live.filter((r) => r.open.length), due: live.filter((r) => r.daysLeft !== null && r.daysLeft <= 14), old: all.filter((r) => r.equipment.retiredDay) }
  const edit = allow('facility', 'edit')
  // Шууд холбоосоор нээсэн цонхыг хаахад хаяг нь цэвэрлэгдэнэ
  const close = () => { setOpen(null); if (reporting) history.replaceState(null, '', '#facility') }
  return (
    <>
      <div className="actions">{live.length > 0 && <button className="primary" onClick={() => setOpen('report')}>Эвдрэл мэдээлэх</button>}{edit && <button onClick={() => setOpen('new')}>+ Төхөөрөмж</button>}</div>
      <Chips label="Төхөөрөмж шүүх" value={show} onChange={setShow} items={[['live', 'Бүгд', lists.live.length], ['bad', 'Эвдрэлтэй', lists.bad.length], ['due', 'Үйлчилгээ ойртсон', lists.due.length], ['old', 'Гарсан', lists.old.length]]} />
      {lists[show].length === 0 && <Empty>{all.length ? 'Энэ шүүлтээр төхөөрөмж алга.' : 'Төхөөрөмж бүртгээгүй байна.'}</Empty>}
      <ul className="list">{lists[show].map((r) => <li key={r.equipment.id}><a href={`#facility-${r.equipment.id}`}>
        <span><b>{r.equipment.name}</b><small>{r.equipment.place || 'байршилгүй'} · <span className={r.daysLeft !== null && r.daysLeft < 0 ? 'late' : ''}>{serviceText(r)}</span></small>{r.open[0] && <small className="late">{r.open[0].problem}</small>}</span>{stateTag(r)}</a></li>)}</ul>
      {open === 'new' && <Modal title="Шинэ төхөөрөмж" onClose={close}><EquipmentForm e={null} onClose={close} /></Modal>}
      {open === 'report' && <Modal title="Эвдрэл мэдээлэх" onClose={close}><ReportForm list={live.map((r) => r.equipment)} onClose={close} /></Modal>}
    </>
  )
}

function EquipmentForm({ e, onClose }: { e: Equipment | null; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [f, setF] = useState({ name: e?.name ?? '', place: e?.place ?? '', serial: e?.serial ?? '', days: String(e?.serviceDays ?? '') })
  return (
    <form onSubmit={(ev) => { ev.preventDefault(); act(saveEquipment(e?.id ?? null, { name: f.name, place: f.place, serial: f.serial, serviceDays: f.days.trim() ? num(f.days) : null }), onClose) }}>
      <div className="fields">
        <Field label="Нэр"><input value={f.name} maxLength={100} placeholder="Жишээ: Конвекцийн зуух" onChange={(ev) => setF({ ...f, name: ev.target.value })} /></Field>
        <Field label="Байршил"><input list="places" value={f.place} maxLength={100} onChange={(ev) => setF({ ...f, place: ev.target.value })} /></Field>
        <datalist id="places">{[...new Set(s.equipment.map((x) => x.place))].filter(Boolean).map((p) => <option key={p} value={p} />)}</datalist>
        <Field label="Сери, дугаар"><input value={f.serial} maxLength={100} onChange={(ev) => setF({ ...f, serial: ev.target.value })} /></Field>
        <Field label="Хэдэн хоног тутам үйлчилгээ (хоосон байж болно)"><Num value={f.days} onChange={(v) => setF({ ...f, days: v })} /></Field>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}
function ReportForm({ list, onClose }: { list: Equipment[]; onClose: () => void }) {
  const { error, act } = useRun()
  const [id, setId] = useState(list.length === 1 ? list[0]!.id : '')
  const [problem, setProblem] = useState('')
  const [stopped, setStopped] = useState(false)
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(reportProblem(id, problem, stopped), onClose) }}>
      <div className="fields one">
        {list.length > 1 && <Field label="Төхөөрөмж"><select required value={id} onChange={(e) => setId(e.target.value)}><option value="">Сонгох</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}{x.place && `, ${x.place}`}</option>)}</select></Field>}
        <Field label="Юу болсон бэ?"><textarea rows={3} value={problem} maxLength={500} onChange={(e) => setProblem(e.target.value)} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={stopped} onChange={(e) => setStopped(e.target.checked)} /> Огт ажиллахгүй байна</label>
      <Err>{error}</Err><div className="actions"><button className="primary">Мэдээлэх</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}
/** Засвар хаах ба төлөвлөгөөт үйлчилгээ бүртгэх нэг маягт */
function WorkForm({ repair, equipment, onClose }: { repair: Maintenance | null; equipment: Equipment; onClose: () => void }) {
  const { error, act } = useRun()
  const [work, setWork] = useState('')
  const [cost, setCost] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(repair ? closeRepair(repair.id, work, num(cost)) : recordService(equipment.id, work, num(cost)), onClose) }}>
      <p>{equipment.name}{repair && <small>{repair.day}: {repair.problem}</small>}</p>
      <div className="fields one">
        <Field label="Юу хийсэн"><textarea rows={3} value={work} maxLength={500} onChange={(e) => setWork(e.target.value)} /></Field>
        <Field label="Зардал, ₮ (үнэгүй бол 0)"><Num value={cost} onChange={setCost} /></Field>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">{repair ? 'Засвар хаах' : 'Бүртгэх'}</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function EquipmentPage({ e }: { e: Equipment }) {
  const { s, today, allow } = useStore()
  const [open, setOpen] = useState<'edit' | 'report' | 'service' | 'retire' | Maintenance | null>(null)
  const r = equipmentStatus(s, today).find((x) => x.equipment === e)!
  const history = s.maintenance.filter((m) => m.equipmentId === e.id).reverse()
  const edit = allow('facility', 'edit') && !e.retiredDay
  const prices = allow('norms', 'view') || allow('reports', 'view')
  const close = () => setOpen(null)
  return (
    <>
      <a href="#facility">← Төхөөрөмж</a>
      <div className="head"><h1>{e.name}</h1>{stateTag(r)}</div>
      {r.open.map((m) => <div className="note row" key={m.id}><span><b>{m.problem}</b><small>{m.day} · {personName(s, m.reportedBy)}</small></span>{edit && <button className="primary" onClick={() => setOpen(m)}>Засварласан</button>}</div>)}
      <div className="kpis">
        <TextStat name="Байршил" value={e.place || '–'} note={e.serial ? `сери ${e.serial}` : 'серигүй'} />
        <TextStat name="Дараагийн үйлчилгээ" value={r.next ?? '–'} note={serviceText(r)} />
        {prices && <TextStat name="Нийт зардал" value={money(history.reduce((n, m) => n + (m.cost ?? 0), 0))} note={`${history.filter((m) => m.kind === 'repair').length} эвдрэл`} />}
      </div>
      {!e.retiredDay && <div className="actions">
        <button onClick={() => setOpen('report')}>Эвдрэл мэдээлэх</button>
        {edit && <><button onClick={() => setOpen('service')}>Үйлчилгээ хийсэн</button><button onClick={() => setOpen('edit')}>Засах</button></>}
        {allow('facility', 'approve') && <button className="danger" onClick={() => setOpen('retire')}>Ашиглалтаас гаргах</button>}
      </div>}
      <h2>Түүх</h2>
      <History list={history} prices={prices} />
      {open === 'edit' && <Modal title="Төхөөрөмж засах" onClose={close}><EquipmentForm e={e} onClose={close} /></Modal>}
      {open === 'report' && <Modal title="Эвдрэл мэдээлэх" onClose={close}><ReportForm list={[e]} onClose={close} /></Modal>}
      {open === 'service' && <Modal title="Төлөвлөгөөт үйлчилгээ" onClose={close}><WorkForm repair={null} equipment={e} onClose={close} /></Modal>}
      {open === 'retire' && <Modal title="Ашиглалтаас гаргах" onClose={close}><RetireForm e={e} onClose={close} /></Modal>}
      {open && typeof open === 'object' && <Modal title="Засвар хаах" onClose={close}><WorkForm repair={open} equipment={e} onClose={close} /></Modal>}
    </>
  )
}
const TextStat = ({ name, value, note }: { name: string; value: string; note: string }) => <div className="text"><small>{name}</small><strong>{value}</strong><small>{note}</small></div>
function RetireForm({ e, onClose }: { e: Equipment; onClose: () => void }) {
  const { error, act } = useRun()
  const [reason, setReason] = useState('')
  return <form onSubmit={(ev) => { ev.preventDefault(); act(retireEquipment(e.id, reason), onClose) }}>
    <p>{e.name}. Буцаахгүй. Засварын түүх үлдэнэ.</p>
    <Field label="Шалтгаан"><input value={reason} maxLength={300} onChange={(ev) => setReason(ev.target.value)} /></Field>
    <Err>{error}</Err><div className="actions"><button className="danger">Ашиглалтаас гаргах</button><button type="button" onClick={onClose}>Болих</button></div></form>
}
function History({ list, prices, names }: { list: Maintenance[]; prices: boolean; names?: boolean }) {
  const { s } = useStore()
  return <Table limit={40} empty="Засвар, үйлчилгээ бүртгэгдээгүй." className="wrap" head={[names ? 'Төхөөрөмж' : 'Ажил', 'Төрөл', 'Дууссан', ...(prices ? ['Зардал'] : []), 'Хэн']} rows={list.map((m) => ({ key: m.id, cells: [
    <>{names ? s.equipment.find((e) => e.id === m.equipmentId)?.name : m.work ?? m.problem}<small>{names ? m.work ?? m.problem : m.work && m.problem}</small></>,
    maintenanceKinds[m.kind], m.doneDay ?? <Tag tone="warn">нээлттэй</Tag>, ...(prices ? [m.cost === null ? '–' : money(m.cost)] : []), personName(s, m.doneBy ?? m.reportedBy)] }))} />
}

function Repairs() {
  const { s, today, allow } = useStore()
  const [fix, setFix] = useState<Maintenance | null>(null)
  const open = openRepairs(s).sort((a, b) => Number(b.stopped) - Number(a.stopped) || a.day.localeCompare(b.day))
  const equipment = (id: string) => s.equipment.find((e) => e.id === id)!
  return (
    <>
      <h2>Нээлттэй эвдрэл <small className="inline">{open.length}</small></h2>
      {open.length === 0 && <Empty>Нээлттэй эвдрэл алга.</Empty>}
      <ul className="list">{open.map((m) => <li key={m.id}><div><span><b>{equipment(m.equipmentId).name}</b> {m.stopped && <Tag tone="bad">! Ажиллахгүй</Tag>}<small>{m.problem}</small><small>{personName(s, m.reportedBy)}, {daysBetween(m.day, today) || 'өнөөдөр'}{daysBetween(m.day, today) > 0 && ' хоногийн өмнө'}</small></span>
        {allow('facility', 'edit') && <button className="primary" onClick={() => setFix(m)}>Засварласан</button>}</div></li>)}</ul>
      <h2>Хийсэн ажил</h2>
      <History names list={s.maintenance.filter((m) => m.doneDay).sort((a, b) => b.doneDay!.localeCompare(a.doneDay!))} prices={allow('norms', 'view') || allow('reports', 'view')} />
      {fix && <Modal title="Засвар хаах" onClose={() => setFix(null)}><WorkForm repair={fix} equipment={equipment(fix.equipmentId)} onClose={() => setFix(null)} /></Modal>}
    </>
  )
}

type SupplyAction = 'issue' | 'receive' | 'count' | 'waste' | 'edit'
const actionNames: Record<SupplyAction, string> = { issue: 'Олгох', receive: 'Орлого авах', count: 'Тоолсон үлдэгдэл', waste: 'Актлах', edit: 'Засах' }
function Supplies() {
  const { s, allow } = useStore()
  const [group, setGroup] = useState<'' | 'low' | SupplyGroup>('')
  const [open, setOpen] = useState<Supply | 'new' | null>(null)
  const edit = allow('facility', 'edit'), prices = allow('norms', 'view') || allow('reports', 'view')
  const all = supplyStatus(s)
  const rows = all.filter((x) => !group || (group === 'low' ? x.low : x.supply.group === group))
  const close = () => setOpen(null)
  return (
    <>
      <div className="head"><p className="muted">Хүнсний бус бараа. Порцын өртөгт орохгүй.{prices && ` Нийт ${money(all.reduce((n, x) => n + x.value, 0))}.`}</p>{edit && <button className="primary" onClick={() => setOpen('new')}>+ Бараа</button>}</div>
      <Chips label="Бараа шүүх" value={group} onChange={setGroup} items={[['', 'Бүгд', all.length], ['low', 'Дутуу', all.filter((x) => x.low).length], ...(Object.keys(supplyGroups) as SupplyGroup[]).filter((g) => all.some((x) => x.supply.group === g)).map((g): [SupplyGroup, string] => [g, supplyGroups[g]])]} />
      <Table empty="Бараа алга." head={['Бараа', 'Үлдэгдэл', 'Доод', ...(prices ? ['Нэгж үнэ'] : []), '']} rows={rows.map(({ supply: x, qty, low }) => ({ key: x.id, cells: [
        <>{x.name} {low && <Tag tone="warn">дутуу</Tag>}<small>{supplyGroups[x.group]}</small></>, <b>{amount(qty, x.unit)}</b>, amount(x.minStock, x.unit), ...(prices ? [money(x.price)] : []),
        edit ? <button onClick={() => setOpen(x)} aria-label={`${x.name}: олголт, орлого`}>Олгох, авах</button> : null] }))} />
      {open === 'new' && <Modal title="Шинэ бараа" onClose={close}><SupplyForm x={null} onClose={close} /></Modal>}
      {open && open !== 'new' && <Modal title={open.name} onClose={close}><SupplyActions x={open} onClose={close} /></Modal>}
    </>
  )
}
function SupplyForm({ x, onClose }: { x: Supply | null; onClose: () => void }) {
  const { error, act } = useRun()
  const [f, setF] = useState({ name: x?.name ?? '', group: x?.group ?? 'cleaning' as SupplyGroup, unit: x?.unit ?? 'ш', min: String(x?.minStock ?? 0) })
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(saveSupply(x?.id ?? null, { name: f.name, group: f.group, unit: f.unit, minStock: num(f.min) }), onClose) }}>
      <div className="fields">
        <Field label="Нэр"><input value={f.name} maxLength={100} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Бүлэг"><select value={f.group} onChange={(e) => setF({ ...f, group: e.target.value as SupplyGroup })}>{Object.entries(supplyGroups).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Нэгж"><input list="units" value={f.unit} maxLength={20} onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field>
        <datalist id="units">{['ш', 'хос', 'хайрцаг', 'л', 'кг'].map((u) => <option key={u} value={u} />)}</datalist>
        <Field label="Доод үлдэгдэл"><Num value={f.min} onChange={(v) => setF({ ...f, min: v })} /></Field>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}
function SupplyActions({ x, onClose }: { x: Supply; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const have = supplyStatus(s).find((r) => r.supply.id === x.id)?.qty ?? 0
  const [mode, setMode] = useState<SupplyAction>(have > 0 ? 'issue' : 'receive')
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState(String(x.price || ''))
  const [who, setWho] = useState('')
  const [note, setNote] = useState('')
  const submit = () => {
    const n = num(qty)
    void act(mode === 'issue' ? issueSupply(x.id, n, who || null, note) : mode === 'receive' ? receiveSupply(x.id, n, num(price)) : mode === 'count' ? countSupply(x.id, n) : writeOffSupply(x.id, n, note), onClose)
  }
  return (
    <>
      <p>Үлдэгдэл <b>{amount(have, x.unit)}</b></p>
      <Chips label="Үйлдэл" value={mode} onChange={setMode} items={(Object.keys(actionNames) as SupplyAction[]).map((k) => [k, actionNames[k]])} />
      {mode === 'edit' ? <SupplyForm x={x} onClose={onClose} /> : <form onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="fields">
          <Field label={`${mode === 'count' ? 'Биеэр тоолсон' : 'Хэмжээ'}, ${x.unit}`}><Num value={qty} onChange={setQty} /></Field>
          {mode === 'receive' && <Field label={`Үнэ, ₮ / ${x.unit}`}><Num value={price} onChange={setPrice} /></Field>}
          {mode === 'issue' && <Field label="Хэнд"><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Хүнд биш, хэсэгт</option>{s.employees.filter((e) => e.status === 'ACTIVE').map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}</select></Field>}
          {(mode === 'waste' || mode === 'issue') && <Field label={mode === 'waste' ? 'Шалтгаан' : who ? 'Тайлбар (заавал биш)' : 'Аль хэсэгт'}><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>}
        </div>
        <Err>{error}</Err><div className="actions"><button className="primary">{mode === 'count' ? 'Үлдэгдэл засах' : actionNames[mode]}</button><button type="button" onClick={onClose}>Болих</button></div>
      </form>}
    </>
  )
}

function SupplyMoves() {
  const { s } = useStore()
  const [who, setWho] = useState('')
  const people = s.employees.filter((e) => s.supplyMoves.some((m) => m.employeeId === e.id))
  const list = s.supplyMoves.filter((m) => !who || m.employeeId === who).reverse()
  return (
    <>
      {people.length > 0 && <div className="filters"><Field label="Хүнд олгосон"><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Бүх хөдөлгөөн</option>{people.map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}</select></Field></div>}
      <Table limit={40} head={['Бараа', 'Хэмжээ', 'Төрөл', 'Огноо', 'Бүртгэсэн']} rows={list.map((m) => {
        const x = s.supplies.find((y) => y.id === m.supplyId)!
        const to = [m.employeeId && personName(s, m.employeeId), m.note].filter(Boolean).join(', ')
        return { key: m.id, cells: [<>{x.name}{to && <small>{m.type === 'issue' ? '→ ' : ''}{to}</small>}</>, <b>{m.qty > 0 ? '+' : '−'}{amount(Math.abs(m.qty), x.unit)}</b>, supplyMoveTypes[m.type], m.day, personName(s, m.by)] }
      })} />
    </>
  )
}
