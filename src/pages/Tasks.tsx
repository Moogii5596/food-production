import { useMemo, useState } from 'react'
import { saveDayPlan, saveTask, stopTask } from '../commands'
import { addDays, dayNames, weekday } from '../domain/dates'
import { RuleError } from '../domain/errors'
import { fullName } from '../domain/names'
import { applies, dayPlan, findTask, isLate, mealTime, ordersOf, ownerName, ownersOf, taskGroups, taskIdeas, taskJobs, taskList, whenText, type Task, type TaskInput } from '../domain/tasks'
import { meals, shiftKinds, type AppState, type Meal } from '../domain/types'
import { dataUrl, type Packed } from '../files'
import { useRun, useStore } from '../store'
import { Chips, Confirm, Empty, Err, Field, Meter, Modal, num, Num, OpenFile, PickFile, Tabs, Tag } from '../ui'
import { teamCounts, useNow } from './Now'

const tabs: [string, string][] = [['tasks', 'Өнөөдөр'], ['tasks-plan', 'Хуваарь'], ['tasks-person', 'Хүний өдөр'], ['tasks-times', 'Хоолны цаг, утас']]
export function TaskPages({ sub }: { sub: string }) {
  const { s } = useStore()
  const known = sub === 'new' || taskList(s).some((t) => t.id === sub)
  const page = known || sub === 'plan' ? <Plan open={known ? sub : null} /> : sub === 'person' ? <Person /> : sub === 'times' ? <Times /> : <Today />
  return <><h1>Ажлын хуваарь</h1><Tabs items={tabs} current={known ? 'tasks-plan' : ['plan', 'person', 'times'].includes(sub) ? `tasks-${sub}` : 'tasks'} />{page}</>
}
const lawTag = (t: Task) => (t.base?.source ? <Tag tone="good">Хууль</Tag> : null)

function Today() {
  const { s } = useStore()
  const now = useNow()
  const [show, setShow] = useState<'late' | 'all'>('late')
  const x = useMemo(() => teamCounts(s, now), [s, now.today, now.time])
  const groups = taskGroups.map((g) => [g, taskList(s).filter((t) => t.group === g).flatMap((t) => taskJobs(s, t, now.today).map((j) => ({ t, j })))] as const).filter(([, l]) => l.length)
  const skipped = groups.flatMap(([, l]) => l).filter(({ j }) => j.state === 'skipped')
  return (
    <>
      <p><b>{x.done} / {x.all} ажил болсон</b></p><Meter percent={x.all ? (x.done / x.all) * 100 : 0} />
      {x.gaps.length > 0 && <section><h2>Хүн дутуу ажил</h2><ul className="list">{x.gaps.map((g) => <li key={g.task.id}><a href={`#tasks-${g.task.id}`}><span><b>{g.task.name}</b><small>{g.text}</small></span><Tag tone={g.level === 'high' ? 'bad' : 'warn'}>! Хуваарилах</Tag></a></li>)}</ul></section>}
      {skipped.length > 0 && <section><h2>Хийж чадаагүй</h2><ul className="list">{skipped.map(({ t, j }) => <li key={j.key}><div><span><b>{j.name}, {j.time}</b><small>{ownerName(s, t)} · {j.note ?? 'шалтгааныг менежер харна'}</small></span>{t.base?.source && <Tag tone="bad">! заавал</Tag>}</div></li>)}</ul></section>}
      <Chips label="Аль ажил" value={show} onChange={setShow} items={[['late', 'Хоцорсон'], ['all', 'Бүгд', x.all]]} />
      {groups.map(([g, list]) => { const rows = list.filter(({ j }) => show === 'all' || isLate(j, now)); return rows.length > 0 && <section key={g}><h2>{g}</h2><ul className="list jobs">{rows.map(({ t, j }) => (
        <li key={j.key}><div><time>{j.time}</time><span><b>{j.name}</b><small>{ownerName(s, t)}{j.note && ` · ${j.note}`}</small></span>{j.state === 'done' ? <Tag tone="good">✓ болсон</Tag> : j.state === 'skipped' ? <Tag tone="warn">чадаагүй</Tag> : isLate(j, now) ? <Tag tone="bad">! хоцорсон</Tag> : <Tag>хүлээж буй</Tag>}</div></li>
      ))}</ul></section> })}
      {show === 'late' && !groups.some(([, l]) => l.some(({ j }) => isLate(j, now))) && <Empty>Хоцорсон ажил алга.</Empty>}
    </>
  )
}

function Plan({ open }: { open: string | null }) {
  const { s, today, allow } = useStore()
  const edit = allow('tasks', 'edit'), close = () => { location.hash = '#tasks-plan' }
  const all = taskList(s).filter((t) => t.on && applies(s, { ...t, base: t.base?.kind === 'count' ? null : t.base }, today))
  const off = taskList(s).filter((t) => !t.on)
  return (
    <>
      <p className="muted">«Хууль» тэмдэгтэй ажлыг хасахгүй, давтамжийг нь цөөлөхгүй. Цаг, гараг, хариуцагч, зааврыг та тогтооно.</p>
      {edit && <p><a className="button primary" href="#tasks-new">+ Дотоод ажил нэмэх</a></p>}
      {taskGroups.map((g) => { const list = all.filter((t) => t.group === g); return list.length > 0 && <section key={g}><h2>{g}</h2><ul className="list">{list.map((t) => {
        const n = ownersOf(s, t).length
        return <li key={t.id}><a href={`#tasks-${t.id}`}><span><b>{t.name}</b><small>{ownerName(s, t)} · {whenText(t)}</small></span>{n ? lawTag(t) : <Tag tone="bad">! хүнгүй</Tag>}</a></li>
      })}</ul></section> })}
      {off.length > 0 && <section><h2>Унтраасан</h2><ul className="list">{off.map((t) => <li key={t.id}><a href={`#tasks-${t.id}`}><span>{t.name}</span><Tag>Унтраасан</Tag></a></li>)}</ul></section>}
      {open && <Modal title={open === 'new' ? 'Дотоод ажил нэмэх' : findTask(s, open).name} onClose={close}><Editor key={open} id={open === 'new' ? null : open} onClose={close} /></Modal>}
    </>
  )
}

interface Form { name: string; guide: string; owner: string; times: string[]; mode: 'days' | 'interval'; days: number[]; every: string; photoIds: string[] }
const formOf = (t: Pick<Task, 'name' | 'guide' | 'positionId' | 'employeeId' | 'times' | 'days' | 'everyDays' | 'photoIds'>): Form =>
  ({ name: t.name, guide: t.guide, owner: t.employeeId ? `e:${t.employeeId}` : `p:${t.positionId}`, times: t.times, mode: t.days.length ? 'days' : 'interval', days: t.days, every: String(t.everyDays), photoIds: t.photoIds })
const inputOf = (f: Form): TaskInput => ({ name: f.name, guide: f.guide, positionId: f.owner.startsWith('p:') ? f.owner.slice(2) : null, employeeId: f.owner.startsWith('e:') ? f.owner.slice(2) : null, times: f.times, days: f.mode === 'days' ? f.days : [], everyDays: f.mode === 'days' ? 1 : num(f.every), photoIds: f.photoIds })

function Editor({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { s, today, userId, allow } = useStore()
  const { error, act, send, busy } = useRun()
  const t = id ? findTask(s, id) : null, base = t?.base ?? null, edit = allow('tasks', 'edit')
  const [f, setF] = useState<Form>(() => formOf(t ?? { name: '', guide: '', positionId: 'cook', employeeId: null, times: ['09:00'], days: [], everyDays: 1, photoIds: [] }))
  const [photo, setPhoto] = useState<Packed | null>(null)
  const set = (x: Partial<Form>) => setF({ ...f, ...x })
  const people = s.employees.filter((e) => e.status === 'ACTIVE')
  // Хадгалахаас өмнө яг хадгалах дүрмээр нь туршина: алдааг эрт, өдрийг нь бодитоор харуулна
  const trial = useMemo((): { s: AppState; id: string } | string => {
    try { return { s: saveTask(id, inputOf(f))(s, { userId, today, now: '', id: () => 'шинэ' }), id: id ?? 'шинэ' } } catch (e) { if (e instanceof RuleError) return e.message; throw e }
  }, [s, f, id, userId, today])
  const save = (ids: string[]) => saveTask(id, { ...inputOf(f), photoIds: [...f.photoIds, ...ids] })
  const daily = base?.kind === 'count'
  if (!edit && t) return <><p>{ownerName(s, t)} · {whenText(t)}</p>{base?.source && <p className="muted">{base.source}</p>}<p className="pre">{t.guide}</p>{t.photoIds.map((x, i) => <OpenFile key={x} id={x} label={`Зураг ${i + 1}`} />)}</>
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (photo) void send([photo], save, onClose); else void act(save([]), onClose) }}>
      {base?.source && <p className="ok">Хуулиар заавал: {base.source}. {base.kind === 'event' ? 'Шаардлага гарсан үед өөрөө гарна.' : `${base.everyDays === 1 ? `Өдөрт ${base.perDay}-оос цөөнгүй удаа.` : base.maxGap ? `${base.id === 'latrine' ? '7 хоногт 2-оос' : `${base.everyDays} хоногт 1-ээс`} цөөнгүй.` : 'Давтамжийг хууль тоогоор заагаагүй, та тогтооно.'}`}</p>}
      {base && !base.source && base.kind === 'event' && <p className="muted">Шаардлага гарсан үед өөрөө гарна.</p>}
      {!id && <Field label="Бэлэн загвар"><select value="" onChange={(e) => { const x = taskIdeas[Number(e.target.value)]; if (x) setF(formOf({ ...x, employeeId: null, times: [x.time], days: x.days ?? [], everyDays: x.everyDays ?? 1, photoIds: [] })) }}><option value="">Сонгож эхлэх (заавал биш)</option>{taskIdeas.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}</select></Field>}
      <div className="fields one">
        {!base && <Field label="Ажлын нэр"><input value={f.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></Field>}
        <Field label="Хэн хийх"><select value={f.owner} onChange={(e) => set({ owner: e.target.value })}>
          <optgroup label="Албан тушаал: тухайн ээлжийнх нь хүн">{s.positions.filter((p) => p.isActive).map((p) => <option key={p.id} value={`p:${p.id}`}>{p.name}</option>)}</optgroup>
          <optgroup label="Нэг хүн">{people.map((e) => <option key={e.id} value={`e:${e.id}`}>{fullName(e)}</option>)}</optgroup>
        </select></Field>
      </div>
      <fieldset><small>Хэдэн цагт</small><div className="filters">
        {f.times.map((x, i) => <span className="qty" key={i}><input type="time" aria-label={`Цаг ${i + 1}`} value={x} onChange={(e) => set({ times: f.times.map((y, k) => (k === i ? e.target.value : y)) })} />{f.times.length > (base?.perDay ?? 1) && <button type="button" aria-label={`${x} цагийг хасах`} onClick={() => set({ times: f.times.filter((_, k) => k !== i) })}>×</button>}</span>)}
        {base?.kind !== 'event' && f.times.length < 8 && <button type="button" className="add" onClick={() => set({ times: [...f.times, '15:00'] })}>+ Цаг</button>}
      </div></fieldset>
      {!daily && base?.kind !== 'event' && <fieldset><small>Аль өдөр</small>
        <Chips label="Давтамж" value={f.mode} onChange={(mode) => set({ mode, ...(mode === 'days' && !f.days.length && { days: [0] }) })} items={[['interval', base && base.everyDays > 7 ? 'Хугацаагаар' : 'Өдөр бүр, хугацаагаар'], ['days', 'Гарагаар']]} />
        {f.mode === 'days' ? <div className="chips" role="group" aria-label="Гараг">{dayNames.map((d, i) => <button key={d} type="button" aria-pressed={f.days.includes(i)} onClick={() => set({ days: f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i] })}>{d}</button>)}</div>
          : <p className="qty"><Num label="Хэдэн хоног тутам" value={f.every} onChange={(every) => set({ every })} /> хоног тутам{f.every.trim() === '1' && ' (өдөр бүр)'}</p>}
      </fieldset>}
      <Field label="Яаж хийх: мөр бүр нэг алхам"><textarea rows={5} maxLength={2000} value={f.guide} onChange={(e) => set({ guide: e.target.value })} /></Field>
      <div className="actions">
        {f.photoIds.map((x, i) => <span className="qty" key={x}><OpenFile id={x} label={`Зураг ${i + 1}`} /><button type="button" aria-label={`Зураг ${i + 1}-ийг хасах`} onClick={() => set({ photoIds: f.photoIds.filter((y) => y !== x) })}>×</button></span>)}
        {f.photoIds.length < 6 && <PickFile camera label={photo ? 'Өөр зураг' : 'Зураг нэмэх'} onPick={([x]) => setPhoto(x!)} />}
      </div>
      {photo && <img className="photo small" src={dataUrl(photo)} alt="Нэмэх зураг" />}
      {typeof trial === 'string' ? <p className="note">{trial}</p> : <Preview s={trial.s} id={trial.id} />}
      <Err>{error}</Err>
      <div className="actions"><button className="primary" disabled={busy || typeof trial === 'string'}>{t && !t.on ? 'Асаах' : 'Хадгалах'}</button><button type="button" onClick={onClose}>Болих</button>
        {t?.on && !base?.required && <Confirm className="danger" label={base ? 'Унтраах' : 'Хасах'} ask="Хуваариас гарна. Хийсэн бүртгэл үлдэнэ." yes="Тийм" onYes={() => act(stopTask(t.id), onClose)} />}
        {base && base.guide !== f.guide && <button type="button" onClick={() => set({ guide: base.guide })}>Анхны заавар</button>}</div>
    </form>
  )
}

const DayList = ({ s, userId, day, mark }: { s: AppState; userId: string; day: string; mark?: string }) => {
  const list = dayPlan(s, userId, day)
  if (!list.length) return <Empty>Ажил алга.</Empty>
  return <ul className="list jobs">{list.map((x, i) => <li key={i} className={x.task.id === mark ? 'marked' : ''}><div><time>{x.time}</time><span>{x.task.name}{x.maybe && <small>шаардлага гарвал</small>}</span></div></li>)}</ul>
}
/** Хуваарь хүнд ямар харагдахыг хадгалахаас өмнө */
function Preview({ s, id }: { s: AppState; id: string }) {
  const { today } = useStore()
  const t = findTask(s, id), owners = ownersOf(s, t)
  if (!owners.length) return <p className="note">Энэ албан тушаалд идэвхтэй ажилтан алга.</p>
  // Энэ ажил гарах хамгийн ойрын өдөр, тэр өдөр ээлжтэй хүн
  for (let i = 0; i < 14; i++) for (const e of owners) { const day = addDays(today, i); if (dayPlan(s, e.id, day).some((x) => x.task.id === id)) return <details><summary>Ингэж харагдана: {fullName(e)}, {dayNames[weekday(day)]!.toLowerCase()} {day.slice(5).replace('-', '.')}</summary><DayList s={s} userId={e.id} day={day} mark={id} /></details> }
  return <p className="muted">Ойрын 14 хоногт гарахгүй, эсвэл тэр цагт ээлжтэй хүн алга.</p>
}

function Person() {
  const { s, today, userId } = useStore()
  const people = s.employees.filter((e) => e.status === 'ACTIVE')
  const [who, setWho] = useState(people.find((e) => e.positionId === 'cook')?.id ?? userId)
  const [day, setDay] = useState(today)
  const shift = s.shifts.find((x) => x.employeeId === who && x.day === day), orders = ordersOf(s, who, day)
  return (
    <>
      <div className="fields">
        <Field label="Ажилтан"><select value={who} onChange={(e) => setWho(e.target.value)}>{people.map((e) => <option key={e.id} value={e.id}>{fullName(e)}, {(s.positions.find((p) => p.id === e.positionId)?.name ?? '').toLowerCase()}</option>)}</select></Field>
        <Field label="Өдөр"><input type="date" min={today} max={addDays(today, 60)} value={day} onChange={(e) => { if (e.target.value) setDay(e.target.value) }} /></Field>
      </div>
      <p className="muted">{shift ? `Ээлж ${shiftKinds[shift.kind].time}` : 'Энэ өдөр ээлж бичигдээгүй'}. Хоол хийх даалгавар цэс батлагдаж, хариуцагч оноосны дараа нэмэгдэнэ.</p>
      {orders.length > 0 && <><h2>Хийх хоол</h2><ul className="list jobs">{orders.map((o) => <li key={o.id}><a href={`#production-${o.id}`}><time>{o.time}</time><span>{o.name}</span></a></li>)}</ul><h2>Бусад ажил</h2></>}
      <DayList s={s} userId={who} day={day} />
    </>
  )
}

function Times() {
  const { s, allow } = useStore()
  const { error, act } = useRun()
  const [times, setTimes] = useState(() => Object.fromEntries(meals.map((m) => [m, mealTime(s, m)])) as Record<Meal, string>)
  const [phone, setPhone] = useState(s.settings.helpPhone ?? '')
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); act(saveDayPlan(times, phone)) }}><fieldset disabled={!allow('tasks', 'edit')}>
      <h2>Хоол олгох цаг</h2>
      <div className="fields">{meals.map((m) => <Field key={m} label={m}><input type="time" value={times[m]} onChange={(e) => setTimes({ ...times, [m]: e.target.value })} /></Field>)}</div>
      <p className="muted">Хоол хийж эхлэх, амсах, хэм хэмжих цагийг эндээс картын хугацаагаар бодно.</p>
      <Field label="Ажилтан гацвал залгах утас"><input inputMode="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} /></Field>
      <Err>{error}</Err>
      {allow('tasks', 'edit') && <div className="actions"><button className="primary">Хадгалах</button></div>}
    </fieldset></form>
  )
}
