import { useState } from 'react'
import { assignOrder, finishOrder, startOrder, takeSample } from '../commands'
import { can } from '../domain/access'
import { addDays, dayNames, isDay, weekday } from '../domain/dates'
import { sampleRule } from '../domain/hygiene'
import { fullName } from '../domain/names'
import { kitchenLine } from '../domain/kitchen'
import { recipeOf, serveLimits, wasteReasons } from '../domain/production'
import { sortOrders } from '../domain/reports'
import { meals, type AppState, type ProductionOrder } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { Empty, Err, Field, Meter, Num, num, personName, Table, Tag } from '../ui'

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

/** Энэ хоолны орц гал тогоонд бий */
const enough = (s: AppState, o: ProductionOrder) => o.norm.every((n) => kitchenLine(s, n.ingredientId).qty + 10 >= n.gross * o.portions)

/** Нэг хоолны явц: дутуу алхам нь дараагийн ажил */
function Steps({ s, o }: { s: AppState; o: ProductionOrder }) {
  const steps: [string, boolean][] = [
    ['Хариуцагч', !!o.assigneeId], ['Орц', o.status !== 'planned' || enough(s, o)], ['Эхэлсэн', o.status === 'started' || o.status === 'done'],
    ['Дууссан', o.status === 'done'], ['Дээж', s.samples.some((x) => x.orderId === o.id)],
  ]
  return <ol className="steps">{steps.map(([name, ok]) => <li key={name} className={ok ? 'done' : ''}><span aria-hidden="true">{ok ? '✓' : ''}</span>{name}<span className="sr">{ok ? ': болсон' : ': болоогүй'}</span></li>)}</ol>
}

function DayPage({ day }: { day: string }) {
  const { s, today } = useStore()
  const orders = sortOrders(s.orders.filter((o) => o.day === day && o.status !== 'cancelled'))
  return (
    <>
      <div className="head">
        <h1>Үйлдвэрлэл <small className="inline">{day === today ? 'өнөөдөр' : `${dayNames[weekday(day)]} ${day.slice(5).replace('-', '.')}`}</small></h1>
        <div className="actions pager"><a className="button" href={`#production-${addDays(day, -1)}`}>← Өмнөх</a>{day !== today && <a className="button" href="#production">Өнөөдөр</a>}<a className="button" href={`#production-${addDays(day, 1)}`}>Дараах →</a></div>
      </div>
      {orders.length === 0 && <Empty>Энэ өдөрт даалгавар алга. <a href={`#menu-${day}`}>Цэсийг батлахад</a> автоматаар үүснэ.</Empty>}
      {orders.length > 0 && <><p className="muted">{orders.filter((o) => o.status === 'done').length} / {orders.length} дууссан · {orders.reduce((n, o) => n + o.portions, 0)} порц</p><Meter percent={(orders.filter((o) => o.status === 'done').length / orders.length) * 100} /></>}
      {meals.map((meal) => { const mine = orders.filter((o) => o.meal === meal); return mine.length > 0 && <section key={meal}><h2>{meal}</h2><div className="grid wide">{mine.map((o) => (
          <article className="panel order" key={o.id}>
            <div className="head"><h2><a href={`#production-${o.id}`}>{recipeOf(s, o).name}</a></h2>{orderTag(o)}</div>
            <p className="muted">{o.portions} порц{o.status === 'done' && ` · гарсан ${o.served}, хаясан ${o.made! - o.served!}`}</p>
            <Steps s={s} o={o} />
            <Assign o={o} />
            <div className="actions"><a className={o.status === 'done' ? 'button' : 'button primary'} href={`#production-${o.id}`}>{o.status === 'done' ? 'Дэлгэрэнгүй' : o.status === 'started' ? 'Дуусгах' : 'Нээх'}</a></div>
          </article>
      ))}</div></section> })}
    </>
  )
}

function OrderPage({ o }: { o: ProductionOrder }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const r = recipeOf(s, o)
  const sample = s.samples.find((x) => x.orderId === o.id)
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
        {o.status === 'planned' && !enough(s, o) && <p className="note">Гал тогоонд орц дутуу байна. {s.kitchenSlips.some((x) => x.status === 'sent') ? <a href="#kitchen">Агуулахаас ирснийг хүлээж авах</a> : 'Нярав олгоогүй.'}</p>}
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
        <h2>Орц, {o.portions} порцод</h2>
        <Table head={['Орц', 'Нормоор', ...(o.status === 'planned' ? ['Гал тогоонд'] : [])]} rows={o.norm.map((n) => {
          const i = s.ingredients.find((x) => x.id === n.ingredientId)!, want = n.gross * o.portions, have = kitchenLine(s, i.id).qty
          return { key: i.id, cells: [i.name, <b>{quantity(want, i.unit)}</b>, ...(o.status === 'planned' ? [<>{have + 10 < want && <Tag tone="warn">дутуу</Tag>} {quantity(have, i.unit)}</>] : [])] }
        })} />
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
