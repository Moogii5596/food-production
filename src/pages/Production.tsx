import { useState } from 'react'
import { assignOrder, finishOrder, issueToOrder, returnFromOrder, startOrder, takeSample } from '../commands'
import { can } from '../domain/access'
import { addDays, dayNames, isDay, weekday } from '../domain/dates'
import { sampleRule } from '../domain/hygiene'
import { fullName } from '../domain/names'
import { recipeOf, serveLimits, wasteReasons } from '../domain/production'
import { sortOrders } from '../domain/reports'
import { issuedFor, stockLine, usableQty } from '../domain/stock'
import { meals, type AppState, type ProductionOrder } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { bigUnit, Confirm, Empty, Err, Field, fromBig, Meter, Num, num, personName, Table, Tag, toBig } from '../ui'

export const orderTag = (o: ProductionOrder) =>
  o.status === 'done' ? <Tag tone="good">✓ Дууссан</Tag> : o.status === 'started' ? <Tag tone="warn">Хийж байна</Tag> : o.status === 'cancelled' ? <Tag>Цуцалсан</Tag> : <Tag>Хүлээж буй</Tag>

export function ProductionPages({ sub }: { sub: string }) {
  const { s, today } = useStore()
  const order = s.orders.find((o) => o.id === sub)
  if (order) return <OrderPage key={order.id} o={order} />
  return <DayPage day={isDay(sub) ? sub : today} />
}

function Assign({ o }: { o: ProductionOrder }) {
  const { s, userId, allow } = useStore()
  const { error, act } = useRun()
  const cook = s.employees.find((e) => e.id === userId)?.positionId === 'cook'
  if (!allow('production', 'edit') || cook || o.status === 'done' || o.status === 'cancelled') return <p>Хариуцагч: <b>{personName(s, o.assigneeId)}</b></p>
  const people = s.employees.filter((e) => can(s, e.id, 'production', 'edit'))
  return <><Field label="Хариуцагч"><select value={o.assigneeId ?? ''} onChange={(e) => act(assignOrder(o.id, e.target.value || null))}><option value="">Сонгох</option>{people.map((e) => <option key={e.id} value={e.id}>{fullName(e)}</option>)}</select></Field><Err>{error}</Err></>
}

/** Нэг хоолны явц: дутуу алхам нь дараагийн ажил */
function Steps({ s, o }: { s: AppState; o: ProductionOrder }) {
  const steps: [string, boolean][] = [
    ['Хариуцагч', !!o.assigneeId], ['Орц', issuedFor(s, o.id).size > 0], ['Эхэлсэн', o.status === 'started' || o.status === 'done'],
    ['Дууссан', o.status === 'done'], ['Дээж', s.samples.some((x) => x.orderId === o.id)],
  ]
  return <ol className="steps">{steps.map(([name, ok]) => <li key={name} className={ok ? 'done' : ''}><span aria-hidden="true">{ok ? '✓' : ''}</span>{name}<span className="sr">{ok ? ': болсон' : ': болоогүй'}</span></li>)}</ol>
}

function DayPage({ day }: { day: string }) {
  const { s, today, allow } = useStore()
  const orders = sortOrders(s.orders.filter((o) => o.day === day && o.status !== 'cancelled'))
  return (
    <>
      <div className="head">
        <h1>Үйлдвэрлэл <small className="inline">{day === today ? 'өнөөдөр' : `${dayNames[weekday(day)]} ${day.slice(5).replace('-', '.')}`}</small></h1>
        <div className="actions pager"><a className="button" href={`#production-${addDays(day, -1)}`}>← Өмнөх</a>{day !== today && <a className="button" href="#production">Өнөөдөр</a>}<a className="button" href={`#production-${addDays(day, 1)}`}>Дараах →</a></div>
      </div>
      {orders.length === 0 && <Empty>Энэ өдөрт даалгавар алга. <a href={`#menu-${day}`}>Цэсийг батлахад</a> автоматаар үүснэ.</Empty>}
      {orders.length > 0 && <><p className="muted">{orders.filter((o) => o.status === 'done').length} / {orders.length} дууссан · {orders.reduce((n, o) => n + o.portions, 0)} порц</p><Meter percent={(orders.filter((o) => o.status === 'done').length / orders.length) * 100} /></>}
      {meals.map((meal) => { const mine = orders.filter((o) => o.meal === meal); return mine.length > 0 && <section key={meal}><h2>{meal}</h2><div className="grid wide">{mine.map((o) => {
        const issued = issuedFor(s, o.id).size > 0
        return (
          <article className="panel order" key={o.id}>
            <div className="head"><h2><a href={`#production-${o.id}`}>{recipeOf(s, o).name}</a></h2>{orderTag(o)}</div>
            <p className="muted">{o.portions} порц{o.status === 'done' && ` · гарсан ${o.served}, хаясан ${o.made! - o.served!}`}</p>
            <Steps s={s} o={o} />
            <Assign o={o} />
            <div className="actions"><a className={o.status === 'done' ? 'button' : 'button primary'} href={`#production-${o.id}`}>{o.status === 'done' ? 'Дэлгэрэнгүй' : !issued && allow('stock', 'edit') ? 'Орц олгох' : o.status === 'started' ? 'Дуусгах' : 'Нээх'}</a></div>
          </article>
        )
      })}</div></section> })}
    </>
  )
}

function OrderPage({ o }: { o: ProductionOrder }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const r = recipeOf(s, o)
  const issued = issuedFor(s, o.id)
  const sample = s.samples.find((x) => x.orderId === o.id)
  const open = o.status === 'planned' || o.status === 'started'
  const rows = [...new Set([...o.norm.map((n) => n.ingredientId), ...issued.keys()])].map((id) => ({
    i: s.ingredients.find((x) => x.id === id)!, norm: (o.norm.find((n) => n.ingredientId === id)?.gross ?? 0) * o.portions, issued: issued.get(id) ?? 0,
  }))
  const [mode, setMode] = useState<'issue' | 'return' | null>(null)
  return (
    <>
      <a href={`#production-${o.day}`}>← {o.day}</a>
      <div className="head"><h1>{r.name}</h1>{orderTag(o)}</div>
      <p className="muted">{o.meal} · {o.portions} порц · {r.id}, {o.version}-р хувилбар{allow('norms', 'view') && ` · нормоор ${money(o.normCost)}/порц`}</p>
      <Steps s={s} o={o} />
      <div className="panel"><Assign o={o} />
        <Err>{error}</Err>
        <div className="actions">
          {o.status === 'planned' && allow('production', 'edit') && <button className="primary" onClick={() => act(startOrder(o.id))}>Эхлүүлэх</button>}
          {!sample && (o.status === 'started' || o.status === 'done') && o.day >= addDays(today, -1) && allow('hygiene', 'edit') && <button onClick={() => act(takeSample(o.id, sampleRule.grams))}>Дээж авсан ({sampleRule.grams} г)</button>}
          {sample && <Tag tone="good">✓ Дээж авсан, {sample.keepUntil} хүртэл</Tag>}
          <button onClick={() => window.print()}>Хэвлэх</button>
        </div>
        {o.status === 'planned' && issued.size === 0 && <p className="muted">Агуулахаас орц хараахан олгоогүй.</p>}
      </div>
      {o.status === 'started' && allow('production', 'edit') && <Finish o={o} />}
      {o.status === 'done' && (
        <div className="panel"><dl className="info">
          <dt>Хийсэн / гарсан</dt><dd>{o.made} / {o.served} порц</dd>
          <dt>Хаясан</dt><dd>{o.made! - o.served!} порц{o.wasteReason && `, ${o.wasteReason.toLowerCase()}`}</dd>
          <dt>Олгох хэм</dt><dd>{o.serveTemp}°C (норм {serveLimits[r.serve].text})</dd>
          {o.tempAction && <><dt>Арга хэмжээ</dt><dd>{o.tempAction}</dd></>}
          <dt>Дуусгасан</dt><dd>{personName(s, o.doneBy)}</dd>
        </dl></div>
      )}
      <section>
        <div className="head"><h2>Орц, {o.portions} порцод</h2>
          {allow('stock', 'edit') && !mode && <div className="actions">
            {open && <button className={issued.size ? '' : 'primary'} onClick={() => setMode('issue')}>{issued.size ? 'Нэмж олгох' : 'Орц олгох'}</button>}
            {[...issued.values()].some((q) => q > 0) && <button onClick={() => setMode('return')}>Буцаалт авах</button>}
          </div>}
        </div>
        {mode ? <Transfer key={mode} mode={mode} o={o} rows={rows} onClose={() => setMode(null)} />
          : <Table head={['Орц', 'Нормоор', 'Олгосон', 'Агуулахад']} rows={rows.map(({ i, norm, issued: q }) => ({
              key: i.id, cells: [i.name, <b>{quantity(norm, i.unit)}</b>, q ? quantity(q, i.unit) : '–', quantity(usableQty(stockLine(s, i.id), today), i.unit)],
            }))} />}
      </section>
      <section><h2>Хийх дараалал</h2><div className="panel">
        {r.minutes && <p><b>{r.minutes} минут</b> · олгох хэм {serveLimits[r.serve].text}</p>}
        <p className="pre">{r.method || 'Картад хийх арга бичээгүй байна.'}</p>
      </div></section>
    </>
  )
}

function Finish({ o }: { o: ProductionOrder }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [f, setF] = useState({ made: String(o.portions), served: '', wasteReason: '', serveTemp: '', tempAction: '' })
  const set = (key: keyof typeof f) => (v: string) => setF({ ...f, [key]: v })
  const waste = num(f.made) - num(f.served)
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); act(finishOrder(o.id, { ...f, made: num(f.made), served: num(f.served), serveTemp: num(f.serveTemp) })) }}>
      <h2>Дуусгах</h2>
      <div className="fields">
        <Field label="Хийсэн порц"><Num value={f.made} onChange={set('made')} /></Field>
        <Field label="Гарсан порц"><Num value={f.served} onChange={set('served')} /></Field>
        <Field label={`Олгох хэм, °C (${serveLimits[recipeOf(s, o).serve].text})`}><Num value={f.serveTemp} onChange={set('serveTemp')} /></Field>
        {waste > 0 && <Field label={`${waste} порц хаясан шалтгаан`}><select value={f.wasteReason} onChange={(e) => set('wasteReason')(e.target.value)}><option value="">Сонгох</option>{wasteReasons.map((x) => <option key={x}>{x}</option>)}</select></Field>}
        <Field label="Хэм нормгүй бол авсан арга хэмжээ"><input value={f.tempAction} maxLength={300} onChange={(e) => set('tempAction')(e.target.value)} /></Field>
      </div>
      <Err>{error}</Err>
      <button className="primary">Дуусгах</button>
    </form>
  )
}

interface Row { i: ReturnType<typeof useStore>['s']['ingredients'][number]; norm: number; issued: number }
function Transfer({ mode, o, rows, onClose }: { mode: 'issue' | 'return'; o: ProductionOrder; rows: Row[]; onClose: () => void }) {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const issue = mode === 'issue'
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.i.id, issue ? toBig(Math.max(0, r.norm - r.issued), r.i.unit) : '0'])))
  const lines = rows.map((r) => ({ ingredientId: r.i.id, qty: fromBig(qty[r.i.id] ?? '', r.i.unit) }))
  return (
    <div className="panel">
      <p className="muted">{issue ? 'Нормоор бөглөгдсөн. Бодитоор олгосон хэмжээгээ засна.' : 'Хэрэглээгүй үлдсэнийг агуулахад буцаана.'}</p>
      <Table head={['Орц', issue ? 'Олгох' : 'Буцаах', issue ? 'Агуулахад' : 'Олгосон']} rows={rows.map((r) => ({
        key: r.i.id, cells: [r.i.name, <span className="qty"><Num label={r.i.name} value={qty[r.i.id] ?? ''} onChange={(v) => setQty({ ...qty, [r.i.id]: v })} /> {bigUnit(r.i.unit)}</span>,
          quantity(issue ? usableQty(stockLine(s, r.i.id), today) : r.issued, r.i.unit)],
      }))} />
      <Err>{error}</Err>
      <div className="actions">
        <Confirm className="primary" label={issue ? 'Олгох' : 'Буцаалт авах'} ask="Үлдэгдэл өөрчлөгдөнө." onYes={() => act(issue ? issueToOrder(o.id, lines) : returnFromOrder(o.id, lines), onClose)} />
        <button onClick={onClose}>Хаах</button>
      </div>
    </div>
  )
}
