import { useState, type FormEvent } from 'react'
import { addEmployee, dismissEmployee, editEmployee, putPosition, recordHours, rehire, saveCerts, setAccess, setShift } from '../commands'
import { accessLabels, can, moduleKeys, modules, type Access } from '../domain/access'
import { addDays, dayNames, dayRange, daysBetween, weekStart, type Day } from '../domain/dates'
import { fullName } from '../domain/names'
import { employeeStatuses, type Employee, type EmployeeInput, type EmployeeStatus, type StaffState } from '../domain/staff'
import { certNames, noCerts, weekHours } from '../domain/staffing'
import { lifecycleActions, terminationReasons, type TerminationForm, type TerminationReason } from '../domain/termination'
import { shiftKinds, type Certs, type Shift, type ShiftKind } from '../domain/types'
import { useRun, useStore } from '../store'
import { Chips, Empty, Err, Field, History, Modal, Num, num, Table, Tabs, Tag } from '../ui'

export function StaffPages({ sub }: { sub: string }) {
  const { s } = useStore()
  const employee = s.employees.find((e) => e.id === sub)
  if (employee) return <Profile key={employee.id} employee={employee} />
  const page = sub === 'positions' ? <Positions /> : sub === 'shifts' ? <Shifts /> : <EmployeeList />
  return <><h1>Ажилтан</h1><Tabs current={sub ? `staff-${sub}` : 'staff'} items={[['staff', 'Жагсаалт'], ['staff-shifts', 'Ээлж, цаг'], ['staff-positions', 'Албан тушаал, эрх']]} />{page}</>
}
const tone = (x: EmployeeStatus) => (x === 'ACTIVE' ? 'good' : x === 'TERMINATED' ? 'bad' : undefined)

const shortCerts: Record<keyof Certs, string> = { medical: 'Үзлэг', tb: 'Сүрьеэ', training: 'Сургалт' }
const positionName = (state: StaffState, id: string) => state.positions.find((p) => p.id === id)?.name ?? '–'

function EmployeeList() {
  const { s: state, run, allow, today } = useStore()
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState('')
  const [status, setStatus] = useState<'' | EmployeeStatus>('ACTIVE')
  const [adding, setAdding] = useState(false)
  const q = query.trim().toLowerCase()
  const shown = state.employees.filter((e) =>
    (!position || e.positionId === position) && (!status || e.status === status)
    && `${e.employeeCode} ${fullName(e)} ${e.phone ?? ''}`.toLowerCase().includes(q))
  return (
    <>
      {adding && <Modal title="Шинэ ажилтан" onClose={() => setAdding(false)}><EmployeeForm state={state} onCancel={() => setAdding(false)}
        onSave={async (input) => { const error = await run(addEmployee(input)); if (!error) setAdding(false); return error }} /></Modal>}
      <div className="filters">
        <input type="search" aria-label="Хайх" placeholder="Нэр, код, утсаар хайх" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Албан тушаал" value={position} onChange={(e) => setPosition(e.target.value)}>
          <option value="">Бүх албан тушаал</option>
          {state.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {allow('staff', 'edit') && <button className="primary" onClick={() => setAdding(true)}>+ Ажилтан</button>}
      </div>
      <Chips label="Төлөв" value={status} onChange={setStatus} items={[...(Object.keys(employeeStatuses) as EmployeeStatus[]).map((k): [EmployeeStatus, string, number] => [k, employeeStatuses[k], state.employees.filter((e) => e.status === k).length]), ['', 'Бүгд', state.employees.length]]} />
      {shown.length === 0 && <Empty>Тохирох ажилтан алга.</Empty>}
      {state.positions.map((p) => { const mine = shown.filter((e) => e.positionId === p.id); return mine.length > 0 && <section key={p.id}><h2>{p.name} <small className="inline">{mine.length}</small></h2>
        <ul className="list">{mine.map((e) => {
          const shift = state.shifts.find((x) => x.employeeId === e.id && x.day === today)
          const due = (Object.keys(shortCerts) as (keyof Certs)[]).flatMap((k) => { const d = state.certs[e.id]?.[k]; return d ? [{ name: shortCerts[k], left: daysBetween(today, d) }] : [] }).sort((a, b) => a.left - b.left)[0]
          return <li key={e.id}><a href={`#staff-${e.id}`}>
            <span className="person"><span className="avatar" aria-hidden="true">{e.firstName.slice(0, 1)}</span><span><b>{fullName(e)}</b><small>{e.employeeCode}{e.phone && ` · ${e.phone}`}{shift && ` · өнөөдөр ${shiftKinds[shift.kind].time}`}</small></span></span>
            {e.status !== 'ACTIVE' ? <Tag tone={tone(e.status)}>{employeeStatuses[e.status]}</Tag> : due && due.left <= 30 ? <Tag tone={due.left < 0 ? 'bad' : 'warn'}>{due.left < 0 ? `! ${due.name} дууссан` : `${due.name} ${due.left} хоног`}</Tag> : null}
          </a></li> })}</ul></section> })}
    </>
  )
}

function EmployeeForm({ state, employee, onSave, onCancel }: {
  state: StaffState; employee?: Employee; onSave: (i: EmployeeInput) => Promise<string | null>; onCancel: () => void
}) {
  const [f, setF] = useState<EmployeeInput>({
    employeeCode: employee?.employeeCode ?? '', lastName: employee?.lastName ?? '', firstName: employee?.firstName ?? '',
    positionId: employee?.positionId ?? '', phone: employee?.phone ?? '', extraPhones: employee?.extraPhones.join(', ') ?? '',
    email: employee?.email ?? '', status: employee?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  })
  const [error, setError] = useState<string | null>(null)
  const admin = useStore().allow('staff', 'approve')
  const locked = !admin && !!employee?.email
  const submit = async (e: FormEvent) => { e.preventDefault(); setError(await onSave(f)) }
  const text = (key: 'employeeCode' | 'lastName' | 'firstName' | 'phone' | 'extraPhones' | 'email', label: string, max = 100) => (
    <label><small>{label}</small><input value={f[key]} disabled={key === 'email' && !admin} maxLength={max} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></label>
  )
  return (
    <form onSubmit={submit}>
      {!admin && <p className="muted">Нэвтрэх Gmail, нэвтэрдэг хүний албан тушаалыг «Ажилтан: батална» эрхтэй хүн өөрчилнө.</p>}
      <div className="fields">
        {text('lastName', 'Овог')}
        {text('firstName', 'Нэр (заавал)')}
        <label><small>Албан тушаал (заавал)</small>
          <select value={f.positionId} disabled={locked} onChange={(e) => setF({ ...f, positionId: e.target.value })}>
            <option value="">Сонгох</option>
            {state.positions.filter((p) => p.isActive || p.id === employee?.positionId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {text('employeeCode', employee ? 'Код' : 'Код (хоосон бол автоматаар)', 50)}
        {text('phone', 'Утас', 20)}
        {text('extraPhones', 'Нэмэлт утас (таслалаар)', 200)}
        {text('email', 'Gmail (энэ хаягаар нэвтэрнэ)')}
        {employee && (
          <label><small>Төлөв</small>
            <select value={f.status} disabled={locked} onChange={(e) => setF({ ...f, status: e.target.value as EmployeeInput['status'] })}>
              <option value="ACTIVE">{employeeStatuses.ACTIVE}</option>
              <option value="INACTIVE">{employeeStatuses.INACTIVE}</option>
            </select>
          </label>
        )}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onCancel}>Болих</button></div>
    </form>
  )
}

function Profile({ employee: e }: { employee: Employee }) {
  const { s: state, run, allow, userId } = useStore()
  const edit = allow('staff', 'edit') && (allow('staff', 'approve') || e.id === userId || !can(state, e.id, 'staff', 'approve'))
  const [mode, setMode] = useState<'view' | 'edit' | 'terminate' | 'rehire'>('view')
  const actions = lifecycleActions(e, state.employees)
  const from = state.employees.find((x) => x.id === e.rehiredFromId)
  const to = state.employees.find((x) => x.rehiredFromId === e.id)
  const close = () => setMode('view')
  return (
    <>
      <a href="#staff">← Ажилтны жагсаалт</a>
      <div className="head"><h1>{fullName(e)}</h1><Tag tone={tone(e.status)}>{employeeStatuses[e.status]}</Tag></div>
      <>
          <div className="panel">
            <dl className="info">
              <dt>Код</dt><dd>{e.employeeCode}</dd>
              <dt>Албан тушаал</dt><dd>{positionName(state, e.positionId)}</dd>
              <dt>Утас</dt><dd>{[e.phone, ...e.extraPhones].filter(Boolean).join(', ') || '–'}</dd>
              <dt>Нэвтрэх Gmail</dt><dd>{e.email ?? 'бүртгээгүй: нэвтэрч чадахгүй'}</dd>
              {e.terminatedAt && <><dt>Ажлаас гарсан</dt><dd>{e.terminatedAt} · {e.terminationReason && terminationReasons[e.terminationReason]}{e.terminationNote && `: ${e.terminationNote}`}</dd></>}
              {from && <><dt>Өмнөх бүртгэл</dt><dd><a href={`#staff-${from.id}`}>{from.employeeCode}, гарсан {from.terminatedAt}</a></dd></>}
              {to && <><dt>Дахин ажилд орсон</dt><dd><a href={`#staff-${to.id}`}>{to.employeeCode}</a></dd></>}
            </dl>
          </div>
          <CertsPanel employee={e} />
          <div className="actions">
            {edit && actions.terminate && <button className="primary" onClick={() => setMode('edit')}>Засах</button>}
            {edit && actions.terminate && <button className="danger" onClick={() => setMode('terminate')}>Ажлаас гаргах</button>}
            {edit && actions.rehire && <button className="primary" onClick={() => setMode('rehire')}>Дахин ажилд авах</button>}
          </div>
      </>
      {mode === 'edit' && <Modal title="Мэдээлэл засах" onClose={close}><EmployeeForm state={state} employee={e} onCancel={close}
        onSave={async (input) => { const error = await run(editEmployee(e.id, input)); if (!error) close(); return error }} /></Modal>}
      {mode === 'terminate' && <Modal title="Ажлаас гаргах" onClose={close}><TerminateForm onCancel={close}
        onSave={async (form) => { const error = await run(dismissEmployee(e.id, form as Parameters<typeof dismissEmployee>[1])); if (!error) close(); return error }} /></Modal>}
      {mode === 'rehire' && <Modal title="Дахин ажилд авах" onClose={close}><RehireForm code={e.employeeCode} onCancel={close}
        onSave={async (code) => {
          const id = crypto.randomUUID()
          const error = await run(rehire(e.id, id, code))
          if (!error) location.hash = `#staff-${id}`
          return error
        }} /></Modal>}
    </>
  )
}

function TerminateForm({ onSave, onCancel }: { onSave: (f: TerminationForm) => Promise<string | null>; onCancel: () => void }) {
  const { today } = useStore()
  const [f, setF] = useState<TerminationForm>({ date: today, reason: '', note: '' })
  const [error, setError] = useState<string | null>(null)
  return (
    <form onSubmit={(e) => { e.preventDefault(); void onSave(f).then(setError) }}>
      <div className="fields">
        <label><small>Ажлаас гарсан огноо</small><input type="date" max={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label><small>Шалтгаан</small>
          <select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value as TerminationReason | '' })}>
            <option value="">Сонгох</option>
            {Object.entries(terminationReasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label><small>Тайлбар {f.reason === 'OTHER' ? '(заавал)' : '(заавал биш)'}</small><input value={f.note} maxLength={500} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <p className="muted">Бүртгэлийг засах боломжгүй болно. Эхлээгүй даалгавар, ирээдүйн ээлжээс хасагдана.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="danger">Ажлаас гаргах</button><button type="button" onClick={onCancel}>Болих</button></div>
    </form>
  )
}

function RehireForm({ code: initial, onSave, onCancel }: { code: string; onSave: (code: string) => Promise<string | null>; onCancel: () => void }) {
  const [code, setCode] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  return (
    <form onSubmit={(e) => { e.preventDefault(); void onSave(code).then(setError) }}>
      <p className="muted">Шинэ бүртгэл үүснэ, хуучин нь түүх хэвээр үлдэнэ. Албан тушаал, утас өмнөхөөсөө орно.</p>
      <div className="fields"><label><small>Код (хуучнаа ашиглаж болно)</small><input value={code} maxLength={50} onChange={(e) => setCode(e.target.value)} /></label></div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="primary">Дахин ажилд авах</button><button type="button" onClick={onCancel}>Болих</button></div>
    </form>
  )
}

function CertsPanel({ employee: e }: { employee: Employee }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const saved = s.certs[e.id] ?? noCerts
  const [f, setF] = useState<Certs | null>(null)
  const keys = Object.keys(certNames) as (keyof Certs)[]
  return (
    <div className="panel">
      <div className="head"><h2>Үзлэг, сургалтын дуусах огноо</h2>{!f && allow('staff', 'edit') && <button onClick={() => setF(saved)}>Шинэчлэх</button>}</div>
      {f ? <form onSubmit={(ev) => { ev.preventDefault(); act(saveCerts(e.id, f), () => setF(null)) }}>
          <div className="fields">{keys.map((k) => <Field key={k} label={certNames[k]}><input type="date" value={f[k] ?? ''} onChange={(ev) => setF({ ...f, [k]: ev.target.value || null })} /></Field>)}</div>
          <Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={() => setF(null)}>Болих</button></div></form>
        : <dl className="info">{keys.map((k) => {
            const d = saved[k]
            const left = d ? daysBetween(today, d) : null
            return [<dt key={k}>{certNames[k]}</dt>, <dd key={`${k}d`}>{d ?? 'бүртгээгүй'} {left !== null && left <= 30 && <Tag tone={left < 0 ? 'bad' : 'warn'}>{left < 0 ? '! дууссан' : `${left} хоног`}</Tag>}</dd>]
          })}</dl>}
      <p className="muted">Зөвхөн огноо. Онош, шинжилгээний хариу бичихгүй.</p>
    </div>
  )
}

function Shifts() {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const [week, setWeek] = useState(weekStart(today))
  const days = dayRange(week, addDays(week, 6))
  const [day, setDay] = useState(today)
  const edit = allow('staff', 'edit')
  const people = s.employees.filter((e) => e.status === 'ACTIVE' || s.shifts.some((x) => x.employeeId === e.id && x.day >= week && x.day <= days[6]!))
  const at = (id: string, d: Day) => s.shifts.find((x) => x.employeeId === id && x.day === d)
  const go = (n: number) => { setWeek(addDays(week, n)); setDay(addDays(day, n)) }
  const dayShifts = s.shifts.filter((x) => x.day === day)
  return (
    <>
      <div className="head"><h2>{week.slice(5).replace('-', '.')}–{days[6]!.slice(5).replace('-', '.')}</h2><div className="actions"><button onClick={() => go(-7)}>← Өмнөх</button><button onClick={() => go(7)}>Дараах →</button></div></div>
      <p className="muted">{Object.values(shiftKinds).map((k) => `${k.name} ${k.time}`).join(' · ')}. 7 хоногт {weekHours.normal} цагаас дээш бол илүү цаг, {weekHours.max}-аас дээш болон ээлж хооронд 12 цаг амраахгүй хуваарийг хориглоно (ХТХ 84.1, 84.4, 95.1).</p>
      <Err>{error}</Err>
      <History from={day < week ? day : week} />
      <Table className="matrix" head={['Ажилтан', 'Цаг', ...days.map((d, i) => <>{dayNames[i]}<small>{d.slice(8)}</small></>)]} rows={people.map((e) => {
        const hours = days.reduce<number>((n, d) => { const x = at(e.id, d); return n + (x ? x.workedHours ?? shiftKinds[x.kind].hours : 0) }, 0)
        return { key: e.id, cells: [fullName(e), <b>{hours}{hours > weekHours.normal && ' ▲'}</b>, ...days.map((d) => {
          const x = at(e.id, d)
          if (!edit || x?.workedHours != null || e.status !== 'ACTIVE') return x ? <>{shiftKinds[x.kind].name}{x.workedHours !== null && <small>{x.workedHours} ц</small>}</> : '–'
          return <select aria-label={`${fullName(e)}, ${d}`} value={x?.kind ?? ''} onChange={(ev) => act(setShift(e.id, d, (ev.target.value || null) as ShiftKind | null))}><option value="">–</option>{Object.entries(shiftKinds).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select>
        })] }
      })} />
      <section><h2>Ажилласан цаг бүртгэх</h2>
        <Field label="Өдөр"><input type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        {day > today ? <p className="muted">Ирээдүйн өдөр байна.</p> : dayShifts.length === 0 ? <p className="muted">Энэ өдөр ээлж алга.</p>
          : <ul className="list">{dayShifts.map((x) => <Hours key={x.id} x={x} edit={edit} />)}</ul>}</section>
    </>
  )
}
function Hours({ x, edit }: { x: Shift; edit: boolean }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [t, setT] = useState(String(x.workedHours ?? shiftKinds[x.kind].hours))
  return <li><div><span><b>{fullName(s.employees.find((e) => e.id === x.employeeId)!)}</b><small>{shiftKinds[x.kind].name} · {x.workedHours === null ? 'бүртгээгүй' : `${x.workedHours} цаг`}</small><Err>{error}</Err></span>
    {edit && <span className="qty"><Num label="Ажилласан цаг" value={t} onChange={setT} /> ц <button onClick={() => act(recordHours(x.id, num(t)))}>Хадгалах</button></span>}</div></li>
}

function Positions() {
  const { s, allow, userId, online } = useStore()
  const { error, act } = useRun()
  const [name, setName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const edit = allow('staff', 'approve')
  const mine = s.employees.find((e) => e.id === userId)?.positionId
  const levels = (id: string) => moduleKeys.map((m, i): [string, Access] => [modules[m], s.access[id]?.[i] ?? 'none'])
  const names = (id: string, level: Access) => levels(id).filter(([, a]) => a === level).map(([m]) => m).join(', ')
  const p = s.positions.find((x) => x.id === open)
  return (
    <>
      <p className="muted">{edit ? 'Албан тушаал дээр дарж эрхийг нь өөрчилнө. Өөрийнхөө эрхийг өөрчлөхгүй.' : 'Эрхийг «Ажилтан: батална» түвшинтэй хүн өөрчилнө.'}{!online && ' Demo-д нэвтрэлт байхгүй тул жинхэнэ хамгаалалт биш.'}</p>
      <ul className="list">{s.positions.map((x) => {
        const body = <><span><b>{x.name}</b>{(['approve', 'edit', 'view'] as const).map((a) => names(x.id, a) && <small key={a}>{accessLabels[a]}: {names(x.id, a)}</small>)}</span>
          {!x.isActive ? <Tag>Идэвхгүй</Tag> : <span className="muted">{s.employees.filter((e) => e.positionId === x.id && e.status === 'ACTIVE').length} хүн</span>}</>
        return <li key={x.id}>{edit ? <button className="row-button" onClick={() => setOpen(x.id)}>{body}</button> : <div>{body}</div>}</li>
      })}</ul>
      {edit && <form className="filters" onSubmit={(e) => { e.preventDefault(); act(putPosition(null, name, true), () => setName('')) }}>
        <input aria-label="Шинэ албан тушаал" placeholder="Шинэ албан тушаал" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /><button>Нэмэх</button></form>}
      {!p && <Err>{error}</Err>}
      {p && <Modal title={p.name} onClose={() => setOpen(null)}>
        {p.id === mine && <p className="note">Энэ бол таны албан тушаал. Эрхийг нь өөр хүн өөрчилнө.</p>}
        <div className="levels">{levels(p.id).map(([label, a], i) => <label key={label}><span>{label}</span>
          <select disabled={p.id === mine} value={a} onChange={(e) => act(setAccess(p.id, moduleKeys[i]!, e.target.value as Access))}>{Object.entries(accessLabels).map(([k, v]) => <option key={k} value={k}>{k === 'none' ? 'Харахгүй' : v}</option>)}</select></label>)}</div>
        <Err>{error}</Err>
        {p.id !== mine && <div className="actions"><button onClick={() => act(putPosition(p.id, p.name, !p.isActive))}>{p.isActive ? 'Албан тушаалыг идэвхгүй болгох' : 'Идэвхжүүлэх'}</button></div>}
      </Modal>}
    </>
  )
}
