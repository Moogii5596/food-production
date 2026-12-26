import { useState } from 'react'
import { assignOrder, checkQuality, finishOrder, logDishTemp, startOrder, takeSample } from '../commands'
import { can } from '../domain/access'
import { addDays, dayNames, isDay, timeUb, weekday } from '../domain/dates'
import { dishRemedy, sampleRule } from '../domain/hygiene'
import { fullName } from '../domain/names'
import { kitchenLine, shortagesOf } from '../domain/kitchen'
import { activeDay } from '../domain/kitchenDay'
import { canTaste, cooked, dishTempsOf, isOwn, qualityOf, recipeOf, serveLimits, tempOk, wasteReasons } from '../domain/production'
import { sortOrders } from '../domain/reports'
import { meals, type AppState, type ProductionOrder } from '../domain/types'
import { Remedy } from './HygieneToday'
import { GuideLink } from './Now'
import { dataUrl, type Packed } from '../files'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { Chips, ingredientName, Modal, Empty, Err, Field, History, Meter, Num, num, OpenFile, personName, PickFile, Table, Tag } from '../ui'

export const orderTag = (o: ProductionOrder) =>
  o.status === 'done' ? <Tag tone="good">✓ Дууссан</Tag> : o.status === 'started' ? <Tag tone="warn">Хийж байна</Tag> : o.status === 'cancelled' ? <Tag>Цуцалсан</Tag> : <Tag>Хүлээж буй</Tag>

export function ProductionPages({ sub }: { sub: string }) {
  const { s, today } = useStore()
  const order = s.orders.find((o) => o.id === sub)
  if (order) return <OrderPage key={order.id} o={order} />
  return <History from={isDay(sub) ? sub : today}><DayPage day={isDay(sub) ? sub : today} /></History>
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
    ['Хариуцагч', !!o.assigneeId], ['Орц', o.status !== 'planned' || !shortagesOf(s, o).length], ['Эхэлсэн', o.status === 'started' || o.status === 'done'],
    ['Чанар', !!qualityOf(s, o.id)?.ok], ['Хэм', !!dishTempsOf(s, o.id).at(-1)?.ok], ['Дууссан', o.status === 'done'], ['Дээж', s.samples.some((x) => x.orderId === o.id)],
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
      {day === today && orders.some((o) => o.status === 'planned') && activeDay(s)?.day !== today && <p className="note">Өдрийн нээлт хийгдээгүй байна. <a href="#kitchen">Эхлээд нээнэ үү</a>.</p>}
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

/** Олгохын өмнө өөр хүн амсаж зөвшөөрнө (А/406, 9.2) */
function Quality({ o }: { o: ProductionOrder }) {
  const { s, userId } = useStore()
  const { error, act } = useRun()
  const [note, setNote] = useState<string | null>(null)
  const last = qualityOf(s, o.id)
  if (last?.ok) return <p className="ok">✓ Чанар зөвшөөрсөн: {personName(s, last.by)}{cooked(s, o, last.by) && ' (өөрийн хийсэн хоол)'}, {timeUb(last.at)}</p>
  return (
    <div className="panel"><h2>Олгохын өмнөх чанар</h2>
      {last && <p className="note">Зөвшөөрөөгүй: {last.note} ({personName(s, last.by)}). Засаад дахин шалгуулна.</p>}
      <p className="muted">Амт, үнэр, өнгө, үзэмжийг ахлах шалгана. Хийсэн, эхлүүлсэн ахлах зөвхөн ээлжинд өөр ахлах байхгүй үед өөрөө зөвшөөрнө. Зөвшөөрөөгүй хоолыг олгохгүй. А/406, 9.2</p>
      <Err>{error}</Err>
      {canTaste(s, userId) && (note === null
        ? <div className="actions"><button className="primary" onClick={() => act(checkQuality(o.id, true, ''))}>Амсаж, зөвшөөрсөн</button><button onClick={() => setNote('')}>Зөвшөөрөхгүй</button></div>
        : <form className="filters" onSubmit={(e) => { e.preventDefault(); act(checkQuality(o.id, false, note), () => setNote(null)) }}><input aria-label="Юу болохгүй байна" placeholder="Юу болохгүй байна?" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /><button className="primary">Бүртгэх</button><button type="button" onClick={() => setNote(null)}>Болих</button></form>)}
    </div>
  )
}

/** Олгох үеийн хэм, термометрийн зурагтай. Нэг удаа хангалттай (А/406, 8.3, 8.4) */
function DishTemps({ o }: { o: ProductionOrder }) {
  const { s, allow } = useStore()
  const { error, send, busy } = useRun()
  const kind = recipeOf(s, o).serve, logs = dishTempsOf(s, o.id), last = logs.at(-1)
  const [again, setAgain] = useState(false)
  const [temp, setTemp] = useState('')
  const [action, setAction] = useState('')
  const [photo, setPhoto] = useState<Packed | null>(null)
  const open = o.status === 'started' && allow('production', 'edit'), t = num(temp), bad = Number.isFinite(t) && !tempOk(kind, t)
  if (!open && !logs.length) return null
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); if (photo) void send([photo], ([id]) => logDishTemp(o.id, t, bad ? action : '', id!), () => { setTemp(''); setAction(''); setPhoto(null); setAgain(false) }) }}>
      <h2>Олгох хэм</h2>
      {logs.length > 0 && <ul className="list">{logs.map((x) => <li key={x.id}><div><span><b>{x.temp}°C</b> {x.ok ? <Tag tone="good">✓ нормт</Tag> : <Tag tone="bad">! гадуур</Tag>}<small>{timeUb(x.at)}, {personName(s, x.by)}{x.action && ` · ${x.action}`}</small></span>{x.photoId && <OpenFile id={x.photoId} label="Зураг" />}</div></li>)}</ul>}
      {open && last?.ok && !again ? <p><button type="button" onClick={() => setAgain(true)}>Дахин хэмжих</button></p> : open && <>
        {last && !last.ok && <p className="note">Нормоос гадуур байна. Засаад дахин хэмжинэ.</p>}
        <div className="fields">
          <Field label={`Гүний хэм, °C (${serveLimits[kind].text})`}><Num value={temp} onChange={setTemp} className={bad ? 'bad' : ''} /></Field>
        </div>
        {bad && <Remedy r={dishRemedy(kind === 'cold')} value={action} onChange={setAction} />}
        {photo && <img className="photo small" src={dataUrl(photo)} alt="Термометрийн зураг" />}
        <PickFile camera label={photo ? 'Дахин дарах' : 'Термометрийн зураг дарах'} onPick={([f]) => setPhoto(f!)} />
        <Err>{error}</Err>
        <div className="actions"><button className="primary" disabled={!temp.trim() || !photo || busy}>{busy ? 'Хадгалж байна…' : 'Хэм бүртгэх'}</button></div>
      </>}
    </form>
  )
}

function OrderPage({ o }: { o: ProductionOrder }) {
  const { s, userId, today, allow } = useStore()
  const { error, act } = useRun()
  const mine = allow('production', 'edit') && isOwn(s, { userId }, o)
  const [starting, setStarting] = useState(false)
  const now = activeDay(s), opened = now !== null && (now.day === today || now.day === o.day)
  const short = o.status === 'planned' ? shortagesOf(s, o) : []
  const waiting = s.kitchenSlips.some((x) => x.status === 'sent' && x.lines.some((l) => short.some((y) => y.ingredientId === l.ingredientId)))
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
          {o.status === 'planned' && mine && (!opened ? <a className="button primary" href="#kitchen">{now ? `${now.day}-ны өдрийг хаах` : 'Өдрийн нээлт хийх'}</a> : waiting ? <a className="button primary" href="#kitchen">Ирсэн барааг хүлээж авах</a>
            : <button className="primary" onClick={() => (short.length ? setStarting(true) : act(startOrder(o.id, { present: [], missing: [], note: '' })))}>Эхлүүлэх</button>)}
          {!sample && (o.status === 'started' || o.status === 'done') && o.day >= addDays(today, -1) && allow('hygiene', 'edit') && <button onClick={() => act(takeSample(o.id, sampleRule.grams))}>Дээж авсан ({sampleRule.grams} г)</button>}
          {sample && <Tag tone="good">✓ Дээж авсан, {sample.keepUntil} хүртэл</Tag>}
          <GuideLink recipeId={o.recipeId} />
          <button onClick={() => window.print()}>Хэвлэх</button>
        </div>
        {short.length > 0 && <p className="note">{waiting ? 'Дутуу орц агуулахаас ирсэн, хүлээж аваагүй байна.' : `Дансаар ${short.length} орц дутуу. Өмнөхөөс үлдсэн нь бодитоор байвал эхлүүлж болно.`}</p>}
        {o.shortages.length > 0 && <p className="note">Дутуу байсан: {o.shortages.map((x) => `${ingredientName(s, x.ingredientId)} ${quantity(x.qty, s.ingredients.find((i) => i.id === x.ingredientId)!.unit)}`).join(', ')}. {o.shortNote}</p>}
        {starting && <Modal title="Дутуу орц гал тогоонд байгаа юу?" onClose={() => setStarting(false)}><StartShort o={o} onClose={() => setStarting(false)} /></Modal>}
      </div>
      {(o.status === 'started' || o.status === 'done') && <Quality o={o} />}
      <DishTemps o={o} />
      {o.status === 'started' && mine && <Finish o={o} />}
      {o.status === 'done' && (
        <div className="panel"><dl className="info">
          <dt>Хийсэн / гарсан</dt><dd>{o.made} / {o.served} порц</dd>
          <dt>Хаясан</dt><dd>{o.made! - o.served!} порц{o.wasteReason && `, ${o.wasteReason.toLowerCase()}`}</dd>
          {o.serveTemp !== null && <><dt>Олгох хэм</dt><dd>{o.serveTemp}°C (норм {serveLimits[r.serve].text})</dd></>}
          {o.tempAction && <><dt>Арга хэмжээ</dt><dd>{o.tempAction}</dd></>}
          <dt>Дуусгасан</dt><dd>{personName(s, o.doneBy)}</dd>
        </dl></div>
      )}
      <section>
        <h2>Орц, {o.portions} порцод</h2>
        <Table head={['Орц', 'Нормоор', ...(o.status === 'planned' ? ['Гал тогоонд'] : [])]} rows={o.norm.map((n) => {
          const i = s.ingredients.find((x) => x.id === n.ingredientId)!, want = n.gross * o.portions, have = kitchenLine(s, i.id).qty
          return { key: i.id, cells: [i.name, <b>{quantity(want, i.unit)}</b>, ...(o.status === 'planned' ? [<>{short.some((x) => x.ingredientId === i.id) && <Tag tone="warn">дутуу</Tag>} {quantity(have, i.unit)}</>] : [])] }
        })} />
      </section>
      <section><h2>Хийх дараалал</h2><div className="panel">
        {r.minutes && <p><b>{r.minutes} минут</b> · олгох хэм {serveLimits[r.serve].text}</p>}
        <p className="pre">{r.method || 'Картад хийх арга бичээгүй байна.'}</p>
      </div></section>
    </>
  )
}

/** Данс дутуу ч бодитоор байж болно: тогооч өөрөө хараад шийднэ */
function StartShort({ o, onClose }: { o: ProductionOrder; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [answer, setAnswer] = useState<Record<string, 'present' | 'missing'>>({})
  const [note, setNote] = useState('')
  const short = shortagesOf(s, o)
  const pick = (a: 'present' | 'missing') => short.filter((x) => answer[x.ingredientId] === a).map((x) => x.ingredientId)
  const missing = pick('missing')
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(startOrder(o.id, { present: pick('present'), missing, note }), onClose) }}>
      {short.length > 1 && <p><button type="button" onClick={() => setAnswer(Object.fromEntries(short.map((x) => [x.ingredientId, 'present'])))}>Бүгд байгаа</button></p>}
      <ul className="list">{short.map((x) => { const i = s.ingredients.find((y) => y.id === x.ingredientId)!; return <li key={i.id}><div><span><b>{i.name}</b><small>дансаар {quantity(x.qty, i.unit)} дутуу</small></span>
        <Chips label={`${i.name}: байгаа эсэх`} value={answer[i.id] ?? ''} onChange={(v) => { if (v) setAnswer({ ...answer, [i.id]: v }) }} items={[['present', 'Байгаа'], ['missing', 'Байхгүй']] as ['' | 'present' | 'missing', string][]} /></div></li> })}</ul>
      {missing.length > 0 && <Field label="Байхгүйг яаж шийдсэн бэ?"><input value={note} maxLength={300} placeholder="Жишээ: байцааг луувангаар орлуулсан" onChange={(e) => setNote(e.target.value)} /></Field>}
      <p className="muted">«Байгаа» бол үлдэгдэл засагдана. «Байхгүй» бол няравт мэдэгдэнэ.</p>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Эхлүүлэх</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function Finish({ o }: { o: ProductionOrder }) {
  const { error, act } = useRun()
  const [f, setF] = useState({ made: String(o.portions), served: '', wasteReason: '' })
  const set = (key: keyof typeof f) => (v: string) => setF({ ...f, [key]: v })
  const waste = num(f.made) - num(f.served)
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); act(finishOrder(o.id, { ...f, made: num(f.made), served: num(f.served) })) }}>
      <h2>Дуусгах</h2>
      <div className="fields">
        <Field label="Хийсэн порц"><Num value={f.made} onChange={set('made')} /></Field>
        <Field label="Гарсан порц"><Num value={f.served} onChange={set('served')} /></Field>
        {waste > 0 && <Field label={`${waste} порц хаясан шалтгаан`}><select value={f.wasteReason} onChange={(e) => set('wasteReason')(e.target.value)}><option value="">Сонгох</option>{wasteReasons.map((x) => <option key={x}>{x}</option>)}</select></Field>}
      </div>
      <Err>{error}</Err>
      <button className="primary">Дуусгах</button>
    </form>
  )
}
