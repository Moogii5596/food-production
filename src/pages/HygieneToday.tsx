import { useState, type ReactNode } from 'react'
import { checkHealth, completeDuty, discardSample, fixViolation, logTemps, reportViolation, takeSample, verifyViolation } from '../commands'
import { addDays, daysBetween } from '../domain/dates'
import { dutyStatus, findTask, isOwner } from '../domain/tasks'
import { pointLimit, pointOk, pointRemedy, pointsOn, sampleRule, tempChecksPerDay } from '../domain/hygiene'
import { canVerify, foodHandlers, foundProblems, healthOf, violationState } from '../domain/inspection'
import { fullName } from '../domain/names'
import { recipeOf } from '../domain/production'
import { sortOrders } from '../domain/reports'
import type { Remedy as RemedyPlan } from '../domain/hygiene'
import type { Violation } from '../domain/types'
import { useRun, useStore } from '../store'
import { seesDishes } from '../sync'
import { Chips, Empty, Err, Field, Meter, Modal, Num, num, personName, Tag } from '../ui'

/** Өнөөдрийн бүх ажил нэг дор. Хийсэн нь доош хураагдана. */
export function HygieneToday() {
  const { s, today, userId, allow } = useStore()
  const edit = allow('hygiene', 'edit')
  const temps = pointsOn(s, today).map((p) => s.tempLogs.filter((l) => l.day === today && l.pointId === p.id).length)
  const tempsDone = temps.every((n) => n >= tempChecksPerDay), health = healthOf(s, today)
  const need = seesDishes(s, userId) ? samplesDue(s, today) : [], old = s.samples.filter((x) => !x.discardedDay && x.keepUntil < today)
  const duties = dutyStatus(s, today).filter((d) => d.daysLeft <= 0)
  const checker = canVerify(s, userId)
  const violations = s.violations.filter((x) => (violationState(x) === 'open' && (x.dueDay <= today || x.ownerId === userId)) || (checker && violationState(x) === 'fixed' && x.fixedBy !== userId))
  const jobs: [string, boolean, string, ReactNode][] = [
    ['Ажилчдын үзлэг', health.size > 0, `${health.size} хүн`, <Health key="health" />],
    ['Хэм, чийглэг', tempsDone, `${temps.reduce((a, b) => a + Math.min(b, tempChecksPerDay), 0)} / ${temps.length * tempChecksPerDay}`, <TempForm key="temps" />],
    ['Хоолны дээж', !need.length && !old.length, need.length ? `${need.length} авна` : old.length ? `${old.length} устгана` : '', <SamplesDue key="samples" />],
    ['Цэвэрлэгээ, үүрэг', !duties.length, duties.length ? `${duties.length} үлдсэн` : '', <DutyList key="duties" list={duties} />],
    ['Зөрчил', !violations.length, violations.length ? `${violations.length} анхаарна` : '', <ViolationList key="violations" list={violations} />],
  ]
  const done = jobs.filter(([, ok]) => ok).length
  return (
    <>
      <p><b>{done === jobs.length ? '✓ Өнөөдрийн бүх ажил болсон' : `${jobs.length - done} ажил үлдсэн`}</b></p>
      <Meter percent={(done / jobs.length) * 100} />
      {jobs.map(([name, ok, note, body]) => <details className="job" key={`${name}${ok}`} open={!ok}><summary><span className={ok ? 'tick done' : 'tick'} aria-hidden="true">{ok ? '✓' : ''}</span><b>{name}</b><span className="sr">{ok ? ': болсон' : ': болоогүй'}</span>{note && <span className="muted">{note}</span>}</summary>{body}</details>)}
      {edit && <NewViolation />}
      <details className="job alarm"><summary><b>Хордлогын сэжиг гарвал</b></summary><ol>
        <li>Удирдлагад мэдэгдэж, үйлдвэрлэл, үйлчилгээг <b>зогсооно</b>.</li>
        <li>Харьяа эрүүл мэндийн төв, хяналтын байгууллагад <b>шуурхай мэдээлнэ</b>.</li>
        <li>Үлдэгдэл хоол, хэрэгслийг <b>угаахгүй</b>. Эмч, байцаагч иртэл хэвээр үлдээнэ.</li>
      </ol><p className="muted">А/406, 9.5</p></details>
    </>
  )
}

function Health() {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const known = healthOf(s, today), people = foodHandlers(s)
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const rows = Object.entries(marks).map(([employeeId, ok]) => ({ employeeId, ok }))
  const value = (id: string) => marks[id] ?? known.get(id)?.ok
  if (!allow('hygiene', 'edit')) return <p className="muted">{known.size ? `${known.size} хүн үзүүлсэн.` : 'Үзлэг хийгээгүй байна.'}</p>
  return (
    <>
      <p className="muted">Халуурсан, гүйлгэсэн, бөөлжсөн, ил шархтай хүнийг ажиллуулахгүй. Хувцас, малгай, гар, хумсыг харна; цаг, бөгж, гар утасгүй байна. Өнөөдөр ажиллахгүй хүнийг хоосон орхино. Өвчний нэр бичихгүй.</p>
      <ul className="list checks">{people.map((e) => <li key={e.id}><div role="group" aria-label={fullName(e)}><span>{fullName(e)}</span><span className="yesno">
        <button type="button" aria-pressed={value(e.id) === true} onClick={() => setMarks({ ...marks, [e.id]: true })}>Зүгээр</button>
        <button type="button" className="no" aria-pressed={value(e.id) === false} onClick={() => setMarks({ ...marks, [e.id]: false })}>Ажиллахгүй</button></span></div></li>)}</ul>
      <Err>{error}</Err>
      <div className="actions"><button className="primary" disabled={!rows.length} onClick={() => act(checkHealth(rows), () => setMarks({}))}>Хадгалах{rows.length > 0 && ` (${rows.length})`}</button></div>
    </>
  )
}

/** Нэг тойрогт бүх цэгийг бичээд нэг удаа хадгална */
export function TempForm() {
  const { s, today, userId, allow } = useStore()
  const { error, act } = useRun()
  const [temp, setTemp] = useState<Record<string, string>>({})
  const [humidity, setHumidity] = useState<Record<string, string>>({})
  const [action, setAction] = useState<Record<string, string>>({})
  const edit = allow('hygiene', 'edit')
  const points = pointsOn(s, today), wet = (id: string) => (humidity[id]?.trim() ? num(humidity[id]!) : null)
  const rows = points.filter((p) => temp[p.id]?.trim() || humidity[p.id]?.trim()).map((p) => ({ pointId: p.id, temp: num(temp[p.id] ?? ''), humidity: wet(p.id), action: action[p.id] ?? '' }))
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(logTemps(rows), () => { setTemp({}); setHumidity({}); setAction({}) }) }}>
      <ul className="list">{points.map((p) => {
        const logs = s.tempLogs.filter((l) => l.day === today && l.pointId === p.id), t = num(temp[p.id] ?? ''), bad = Number.isFinite(t) && !pointOk(p, t, wet(p.id))
        return <li key={p.id}><div className={p.maxHumidity === null ? '' : 'two'}><span><b>{p.name}</b><small>{pointLimit(p)} · {logs.length ? `өнөөдөр ${logs.map((l) => `${l.temp}°C${l.humidity === null ? '' : ` ${l.humidity}%`}${l.ok ? '' : ' !'}`).join(', ')}` : 'хэмжээгүй'}</small></span>
          {edit && <span className="temp"><Num label={`${p.name}: хэм`} value={temp[p.id] ?? ''} onChange={(v) => setTemp({ ...temp, [p.id]: v })} className={bad ? 'bad' : ''} /> °C{p.maxHumidity !== null && <><Num label={`${p.name}: чийглэг`} value={humidity[p.id] ?? ''} onChange={(v) => setHumidity({ ...humidity, [p.id]: v })} className={bad ? 'bad' : ''} /> %</>}</span>}</div>{bad && <Remedy r={pointRemedy(p, t)} value={action[p.id] ?? ''} onChange={(v) => setAction({ ...action, [p.id]: v })} />}</li>
      })}</ul>
      <Err>{error}</Err>
      {edit && <div className="actions"><button className="primary" disabled={!rows.length}>Хэм бүртгэх{rows.length > 0 && ` (${rows.length})`}</button>{canVerify(s, userId) && <a className="button" href="#hygiene-points">Хэмжих цэг засах</a>}</div>}
    </form>
  )
}

/** Нормоос гадуур: эхлээд юу хийхийг хэлж, дараа нь хийснийг нь товшуулна */
export function Remedy({ r, value, onChange }: { r: RemedyPlan; value: string; onChange: (v: string) => void }) {
  const parts = value.split('. ').filter(Boolean)
  return (
    <section className="remedy"><b>Нормоос гадуур. Ингэж засна:</b><ol className="guide">{r.steps.map((x) => <li key={x}>{x}</li>)}</ol>
      <div className="chips" role="group" aria-label="Юу хийсэн">{r.done.map((x) => <button key={x} type="button" aria-pressed={parts.includes(x)} onClick={() => onChange((parts.includes(x) ? parts.filter((y) => y !== x) : [...parts, x]).join('. '))}>{x}</button>)}</div>
      <Field label="Юу хийв?"><input value={value} maxLength={300} onChange={(e) => onChange(e.target.value)} /></Field></section>
  )
}

export const samplesDue = (s: ReturnType<typeof useStore>['s'], today: string) => {
  const sampled = new Set(s.samples.map((x) => x.orderId))
  return sortOrders(s.orders.filter((o) => (o.status === 'done' || o.status === 'started') && o.day >= addDays(today, -1) && !sampled.has(o.id)))
}
export function SamplesDue() {
  const { s, today, userId, allow, online } = useStore()
  const { error, act } = useRun()
  const need = seesDishes(s, userId) ? samplesDue(s, today) : [], old = s.samples.filter((x) => !x.discardedDay && x.keepUntil < today), edit = allow('hygiene', 'edit')
  const name = (id: string) => { const o = s.orders.find((x) => x.id === id); return o && seesDishes(s, userId) ? <><b>{recipeOf(s, o).name}</b><small>{o.day}, {o.meal.toLowerCase()}</small></> : <b>Дээж</b> }
  if (!need.length && !old.length) return <p className="muted">Авах, устгах дээж алга.</p>
  return <><Err>{error}</Err><ul className="list">
    {need.map((o) => <li key={o.id}><div><span>{name(o.id)}</span>{edit && <button className="primary" onClick={() => act(takeSample(o.id, sampleRule.grams))}>{sampleRule.grams} г авсан</button>}</div></li>)}
    {old.map((x) => <li key={x.id}><div><span>{name(x.orderId)}<small>{x.keepUntil} хүртэл хадгалсан</small></span>{edit && !online?.limited && <button onClick={() => act(discardSample(x.id))}>Устгасан</button>}</div></li>)}
  </ul></>
}

export function DutyList({ list }: { list: ReturnType<typeof dutyStatus> }) {
  const { s, userId, allow } = useStore()
  const { error, act } = useRun()
  const [evidence, setEvidence] = useState<Record<string, string>>({})
  if (!list.length) return <Empty>Хийх ажил алга.</Empty>
  return <><Err>{error}</Err><ul className="list">{list.map(({ duty: d, last, next, daysLeft, doneToday }) => (
    <li key={d.id}><div>
      <span><b>{d.name}</b><small>{d.owner} · {d.source} · сүүлд {last ?? 'бүртгэлгүй'}{daysLeft > 0 && ` · дараагийн ${next}`}{d.perDay > 1 && ` · өнөөдөр ${doneToday}/${d.perDay}`}</small>
        {(allow('hygiene', 'edit') || isOwner(s, userId, findTask(s, d.id))) && daysLeft <= 14 && <span className="filters">
          {d.evidence && <input aria-label={`${d.name}: баримт`} placeholder="Акт, баримтын дугаар" value={evidence[d.id] ?? ''} onChange={(e) => setEvidence({ ...evidence, [d.id]: e.target.value })} />}
          <button onClick={() => act(completeDuty(d.id, evidence[d.id] ?? ''), () => setEvidence({ ...evidence, [d.id]: '' }))}>Хийсэн</button></span>}
      </span>
      {daysLeft < 0 ? <Tag tone="bad">! {-daysLeft} хоног хоцорсон</Tag> : daysLeft === 0 ? <Tag tone="warn">Өнөөдөр</Tag> : <Tag tone={daysLeft <= 14 && d.everyDays > 7 ? 'warn' : 'good'}>{daysLeft} хоног</Tag>}
    </div></li>
  ))}</ul></>
}

function ViolationList({ list }: { list: Violation[] }) {
  if (!list.length) return <Empty>Зөрчил алга.</Empty>
  return <div className="stack">{list.map((x) => <ViolationCard key={x.id} x={x} />)}</div>
}
function ViolationCard({ x }: { x: Violation }) {
  const { s, today, userId, allow } = useStore()
  const { error, act } = useRun()
  const [text, setText] = useState('')
  const [back, setBack] = useState(false)
  const state = violationState(x), left = daysBetween(today, x.dueDay)
  return (
    <article className="panel">
      <div className="head"><h3>{x.text}</h3>{state === 'closed' ? <Tag tone="good">✓ хаасан</Tag> : state === 'fixed' ? <Tag tone="warn">шалгуулна</Tag> : <Tag tone={left < 0 ? 'bad' : 'warn'}>{left < 0 ? `! ${-left} хоног хэтэрсэн` : left === 0 ? 'өнөөдөр' : `${left} хоног`}</Tag>}</div>
      <p className="muted">{x.day} · илрүүлсэн {personName(s, x.by)} · хариуцагч {x.ownerId ? personName(s, x.ownerId) : 'оноогоогүй'} · хугацаа {x.dueDay}</p>
      {x.returned && state === 'open' && <p className="note">Буцаасан: {x.returned}</p>}
      {x.fix && <p>Зассан: <b>{x.fix}</b> <span className="muted">{personName(s, x.fixedBy)}, {x.fixedDay}</span></p>}
      {x.verifiedBy && <p className="muted">Шалгасан: {personName(s, x.verifiedBy)}, {x.verifiedDay}</p>}
      <Err>{error}</Err>
      {state === 'open' && allow('hygiene', 'edit') && <form className="filters" onSubmit={(e) => { e.preventDefault(); act(fixViolation(x.id, text), () => setText('')) }}><input aria-label="Яаж зассан" placeholder="Яаж зассан бэ?" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /><button className="primary">Зассан</button></form>}
      {state === 'fixed' && canVerify(s, userId) && (x.fixedBy === userId ? <p className="muted">Өөрөө зассан тул өөр хүн шалгаж хаана.</p>
        : back ? <form className="filters" onSubmit={(e) => { e.preventDefault(); act(verifyViolation(x.id, false, text), () => { setText(''); setBack(false) }) }}><input aria-label="Юу дутуу" placeholder="Юу дутуу байна?" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /><button className="primary">Буцаах</button><button type="button" onClick={() => setBack(false)}>Болих</button></form>
          : <div className="actions"><button className="primary" onClick={() => act(verifyViolation(x.id, true, ''))}>Шалгасан, хаах</button><button onClick={() => setBack(true)}>Дутуу, буцаах</button></div>)}
    </article>
  )
}

function NewViolation({ from }: { from?: { sourceId: string; text: string } }) {
  const [open, setOpen] = useState(false)
  return <>{from ? <button onClick={() => setOpen(true)}>Зөрчил болгох</button> : <p><button onClick={() => setOpen(true)}>+ Зөрчил бүртгэх</button></p>}
    {open && <Modal title="Зөрчил бүртгэх" onClose={() => setOpen(false)}><ViolationForm from={from} onClose={() => setOpen(false)} /></Modal>}</>
}
function ViolationForm({ from, onClose }: { from?: { sourceId: string; text: string }; onClose: () => void }) {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [f, setF] = useState({ text: from?.text ?? '', ownerId: '', dueDay: addDays(today, 1) })
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(reportViolation({ ...f, ownerId: f.ownerId || null, sourceId: from?.sourceId ?? null }), onClose) }}>
      <Field label="Юу зөрчигдсөн, хаана?"><textarea rows={3} maxLength={500} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
      <div className="fields">
        <Field label="Хэн засах"><select value={f.ownerId} onChange={(e) => setF({ ...f, ownerId: e.target.value })}><option value="">Оноогоогүй</option>{s.employees.filter((e) => e.status === 'ACTIVE').map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}</select></Field>
        <Field label="Хэзээ гэхэд"><input type="date" min={today} value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: e.target.value })} /></Field>
      </div>
      <Err>{error}</Err><div className="actions"><button className="primary">Бүртгэх</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

export function Violations() {
  const { s, today, allow } = useStore()
  const [show, setShow] = useState<'open' | 'fixed' | 'closed'>('open')
  const lists = { open: s.violations.filter((x) => violationState(x) === 'open').sort((a, b) => a.dueDay.localeCompare(b.dueDay)), fixed: s.violations.filter((x) => violationState(x) === 'fixed'), closed: s.violations.filter((x) => violationState(x) === 'closed').reverse() }
  const found = foundProblems(s, today), edit = allow('hygiene', 'edit')
  return (
    <>
      <p className="muted">Илрүүлнэ → засна → өөр хүн шалгаж хаана. Хаасан зөрчлийг засахгүй.</p>
      {edit && <NewViolation />}
      <Chips label="Төлөв" value={show} onChange={setShow} items={[['open', 'Засах', lists.open.length], ['fixed', 'Шалгах', lists.fixed.length], ['closed', 'Хаасан', lists.closed.length]]} />
      <ViolationList list={lists[show]} />
      {edit && show === 'open' && found.length > 0 && <><h2>Чеклистэд «Үгүй» гэсэн <small className="inline">{found.length}</small></h2>
        <ul className="list">{found.map((x) => <li key={x.sourceId}><div><span>{x.text}<small>{x.day}</small></span><NewViolation from={x} /></div></li>)}</ul></>}
    </>
  )
}
