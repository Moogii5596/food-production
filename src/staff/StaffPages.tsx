import { useEffect, useState, type FormEvent } from 'react'
import staffJson from '../data/staff.json'
import { fullName } from './names'
import { accessLabels, modules, permissionTemplates } from './permissions'
import {
  createEmployee, employeeStatuses, rehireEmployee, savePosition, StaffError, terminateEmployee, updateEmployee,
  type Employee, type EmployeeInput, type StaffState,
} from './staff'
import { lifecycleActions, terminationReasons, type TerminationForm, type TerminationReason } from './termination'

const demoStaff = staffJson as StaffState
const storageKey = 'food-production.staff'
const todayUb = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ulaanbaatar' })

function load(): StaffState {
  try {
    const s = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as StaffState | null
    if (s && Array.isArray(s.positions) && Array.isArray(s.employees)
      && s.employees.every((e) => typeof e?.id === 'string' && e.status in employeeStatuses && Array.isArray(e.extraPhones))) return s
  } catch { /* эвдэрсэн хадгалалт: demo-оор эхэлнэ */ }
  return demoStaff
}

/** Дүрмийн алдааг текст болгоно; бусад алдааг нуухгүй */
type Run = (change: (s: StaffState) => StaffState) => string | null

export function StaffPages({ path }: { path: string }) {
  const [state, setState] = useState(load)
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(state)) } catch { /* хадгалах боломжгүй хөтөч */ }
  }, [state])

  const run: Run = (change) => {
    try { setState(change(state)); return null } catch (e) {
      if (e instanceof StaffError) return e.message
      throw e
    }
  }
  const employee = state.employees.find((e) => e.id === path)
  if (employee) return <Profile key={employee.id} employee={employee} state={state} run={run} />
  if (path && path !== 'positions') return <p>Ажилтан олдсонгүй. <a href="#/staff">Жагсаалт руу буцах</a></p>
  return (
    <>
      <div className="head">
        <h1>Ажилтан</h1>
        <button onClick={() => { if (confirm('Таны өөрчлөлт устаж, demo ажилтнууд буцаж ирнэ. Үргэлжлүүлэх үү?')) setState(demoStaff) }}>Demo руу буцаах</button>
      </div>
      <div className="tabs">
        <a href="#/staff" aria-current={path ? undefined : 'page'}>Жагсаалт</a>
        <a href="#/staff/positions" aria-current={path ? 'page' : undefined}>Албан тушаал, эрх</a>
      </div>
      {path ? <Positions state={state} run={run} /> : <EmployeeList state={state} run={run} />}
    </>
  )
}

const positionName = (state: StaffState, id: string) => state.positions.find((p) => p.id === id)?.name ?? '–'

function EmployeeList({ state, run }: { state: StaffState; run: Run }) {
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  const [adding, setAdding] = useState(false)
  const q = query.trim().toLowerCase()
  const shown = state.employees.filter((e) =>
    (!position || e.positionId === position) && (!status || e.status === status)
    && `${e.employeeCode} ${fullName(e)} ${e.phone ?? ''}`.toLowerCase().includes(q))
  return (
    <>
      {adding
        ? <EmployeeForm title="Шинэ ажилтан" state={state} onCancel={() => setAdding(false)}
            onSave={(input) => {
              const error = run((s) => createEmployee(s, crypto.randomUUID(), input))
              if (!error) setAdding(false)
              return error
            }} />
        : <p><button className="primary" onClick={() => setAdding(true)}>+ Ажилтан нэмэх</button></p>}
      <div className="filters">
        <input type="search" aria-label="Хайх" placeholder="Нэр, код, утсаар хайх" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Албан тушаал" value={position} onChange={(e) => setPosition(e.target.value)}>
          <option value="">Бүх албан тушаал</option>
          {state.positions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select aria-label="Төлөв" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Бүх төлөв</option>
          {Object.entries(employeeStatuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <p className="muted">{shown.length} ажилтан</p>
      <ul className="cards">
        {shown.map((e) => (
          <li key={e.id}><a href={`#/staff/${e.id}`}>
            <span><b>{fullName(e)}</b><small>{e.employeeCode} · {positionName(state, e.positionId)}</small></span>
            <span className={`tag ${e.status}`}>{employeeStatuses[e.status]}</span>
          </a></li>
        ))}
      </ul>
      {shown.length === 0 && <p>Тохирох ажилтан алга.</p>}
    </>
  )
}

function EmployeeForm({ title, state, employee, onSave, onCancel }: {
  title: string; state: StaffState; employee?: Employee; onSave: (i: EmployeeInput) => string | null; onCancel: () => void
}) {
  const [f, setF] = useState<EmployeeInput>({
    employeeCode: employee?.employeeCode ?? '', lastName: employee?.lastName ?? '', firstName: employee?.firstName ?? '',
    positionId: employee?.positionId ?? '', phone: employee?.phone ?? '', extraPhones: employee?.extraPhones.join(', ') ?? '',
    email: employee?.email ?? '', status: employee?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  })
  const [error, setError] = useState<string | null>(null)
  const submit = (e: FormEvent) => { e.preventDefault(); setError(onSave(f)) }
  const text = (key: 'employeeCode' | 'lastName' | 'firstName' | 'phone' | 'extraPhones' | 'email', label: string, max = 100) => (
    <label><small>{label}</small><input value={f[key]} maxLength={max} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></label>
  )
  return (
    <form className="panel" onSubmit={submit}>
      <h2>{title}</h2>
      <div className="fields">
        {text('lastName', 'Овог')}
        {text('firstName', 'Нэр (заавал)')}
        <label><small>Албан тушаал (заавал)</small>
          <select value={f.positionId} onChange={(e) => setF({ ...f, positionId: e.target.value })}>
            <option value="">Сонгох</option>
            {state.positions.filter((p) => p.isActive || p.id === employee?.positionId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {text('employeeCode', employee ? 'Код' : 'Код (хоосон бол автоматаар)', 50)}
        {text('phone', 'Утас', 20)}
        {text('extraPhones', 'Нэмэлт утас (таслалаар)', 200)}
        {text('email', 'Имэйл')}
        {employee && (
          <label><small>Төлөв</small>
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as EmployeeInput['status'] })}>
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

function Profile({ employee: e, state, run }: { employee: Employee; state: StaffState; run: Run }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'terminate' | 'rehire'>('view')
  const actions = lifecycleActions(e, state.employees)
  const from = state.employees.find((x) => x.id === e.rehiredFromId)
  const to = state.employees.find((x) => x.rehiredFromId === e.id)
  const close = () => setMode('view')
  return (
    <>
      <a href="#/staff">← Ажилтны жагсаалт</a>
      <div className="head"><h1>{fullName(e)}</h1><span className={`tag ${e.status}`}>{employeeStatuses[e.status]}</span></div>
      {mode === 'view' && (
        <>
          <div className="panel">
            <dl className="info">
              <dt>Код</dt><dd>{e.employeeCode}</dd>
              <dt>Албан тушаал</dt><dd>{positionName(state, e.positionId)}</dd>
              <dt>Утас</dt><dd>{[e.phone, ...e.extraPhones].filter(Boolean).join(', ') || '–'}</dd>
              <dt>Имэйл</dt><dd>{e.email ?? '–'}</dd>
              {e.terminatedAt && <><dt>Ажлаас гарсан</dt><dd>{e.terminatedAt} · {e.terminationReason && terminationReasons[e.terminationReason]}{e.terminationNote && `: ${e.terminationNote}`}</dd></>}
              {from && <><dt>Өмнөх бүртгэл</dt><dd><a href={`#/staff/${from.id}`}>{from.employeeCode}, гарсан {from.terminatedAt}</a></dd></>}
              {to && <><dt>Дахин ажилд орсон</dt><dd><a href={`#/staff/${to.id}`}>{to.employeeCode}</a></dd></>}
            </dl>
          </div>
          <div className="actions">
            {actions.terminate && <button className="primary" onClick={() => setMode('edit')}>Засах</button>}
            {actions.terminate && <button className="danger" onClick={() => setMode('terminate')}>Ажлаас гаргах</button>}
            {actions.rehire && <button className="primary" onClick={() => setMode('rehire')}>Дахин ажилд авах</button>}
          </div>
        </>
      )}
      {mode === 'edit' && <EmployeeForm title="Мэдээлэл засах" state={state} employee={e} onCancel={close}
        onSave={(input) => { const error = run((s) => updateEmployee(s, e.id, input)); if (!error) close(); return error }} />}
      {mode === 'terminate' && <TerminateForm onCancel={close}
        onSave={(form) => { const error = run((s) => terminateEmployee(s, e.id, form, todayUb())); if (!error) close(); return error }} />}
      {mode === 'rehire' && <RehireForm code={e.employeeCode} onCancel={close}
        onSave={(code) => {
          const id = crypto.randomUUID()
          const error = run((s) => rehireEmployee(s, e.id, id, code))
          if (!error) location.hash = `#/staff/${id}`
          return error
        }} />}
    </>
  )
}

function TerminateForm({ onSave, onCancel }: { onSave: (f: TerminationForm) => string | null; onCancel: () => void }) {
  const [f, setF] = useState<TerminationForm>({ date: todayUb(), reason: '', note: '' })
  const [error, setError] = useState<string | null>(null)
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); setError(onSave(f)) }}>
      <h2>Ажлаас гаргах</h2>
      <div className="fields">
        <label><small>Ажлаас гарсан огноо</small><input type="date" max={todayUb()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label><small>Шалтгаан</small>
          <select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value as TerminationReason | '' })}>
            <option value="">Сонгох</option>
            {Object.entries(terminationReasons).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label><small>Тайлбар {f.reason === 'OTHER' ? '(заавал)' : '(заавал биш)'}</small><input value={f.note} maxLength={500} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      </div>
      <p className="muted">Бүртгэлийг засах боломжгүй болно. Дахин орвол шинэ бүртгэл үүснэ.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="danger">Ажлаас гаргах</button><button type="button" onClick={onCancel}>Болих</button></div>
    </form>
  )
}

function RehireForm({ code: initial, onSave, onCancel }: { code: string; onSave: (code: string) => string | null; onCancel: () => void }) {
  const [code, setCode] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); setError(onSave(code)) }}>
      <h2>Дахин ажилд авах</h2>
      <p className="muted">Шинэ бүртгэл үүснэ, хуучин нь түүх хэвээр үлдэнэ. Албан тушаал, утас өмнөхөөсөө орно.</p>
      <div className="fields"><label><small>Код (хуучнаа ашиглаж болно)</small><input value={code} maxLength={50} onChange={(e) => setCode(e.target.value)} /></label></div>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="primary">Дахин ажилд авах</button><button type="button" onClick={onCancel}>Болих</button></div>
    </form>
  )
}

function Positions({ state, run }: { state: StaffState; run: Run }) {
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const count = (id: string) => state.employees.filter((e) => e.positionId === id && e.status === 'ACTIVE').length
  return (
    <>
      <form className="filters" onSubmit={(e) => {
        e.preventDefault()
        const err = run((s) => savePosition(s, { id: crypto.randomUUID(), name, isActive: true }))
        setError(err)
        if (!err) setName('')
      }}>
        <input aria-label="Шинэ албан тушаал" placeholder="Шинэ албан тушаал" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        <button className="primary">Нэмэх</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      <p className="muted">Эрхийн загвар. Нэвтрэлт хараахан байхгүй тул энэ хүснэгт одоогоор юуг ч хориглохгүй.</p>
      <div className="scroll">
        <table className="matrix">
          <thead><tr><th>Албан тушаал</th><th>Идэвхтэй ажилтан</th>{modules.map((m) => <th key={m}>{m}</th>)}<th></th></tr></thead>
          <tbody>
            {state.positions.map((p) => (
              <tr key={p.id}>
                <td>{p.name}{!p.isActive && ' (идэвхгүй)'}</td>
                <td>{count(p.id)}</td>
                {modules.map((m, i) => { const a = permissionTemplates[p.id]?.[i] ?? 'none'; return <td key={m} className={a}>{accessLabels[a]}</td> })}
                <td><button onClick={() => setError(run((s) => savePosition(s, { ...p, isActive: !p.isActive })))} aria-label={`${p.name}: ${p.isActive ? 'идэвхгүй болгох' : 'идэвхжүүлэх'}`}>{p.isActive ? 'Идэвхгүй болгох' : 'Идэвхжүүлэх'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
