import { useState, type ReactNode } from 'react'
import { acceptHandover, closeDay, handOver, openDay } from '../commands'
import { timeUb } from '../domain/dates'
import { kitchenLine, kitchenNeed, openHandover } from '../domain/kitchen'
import { activeDay, checkText, closeBlockers, dayChecks, handoverItems, notMade, type DayStep } from '../domain/kitchenDay'
import { moveCost } from '../domain/stock'
import { recipeOf } from '../domain/production'
import { dayResult } from '../domain/reports'
import type { CheckAnswer, Ingredient, KitchenDay } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { bigUnit, Confirm, Empty, Err, Field, fromBig, ingredientName, Num, personName, Stat, Table, Tag, toBig } from '../ui'
import { Incoming } from './Kitchen'

const go = (hash: string) => { location.hash = hash }
type Answers = Record<string, boolean>
const toChecks = (a: Answers): CheckAnswer[] => Object.entries(a).map(([id, ok]) => ({ id, ok }))

function Checklist({ step, value, onChange }: { step: DayStep; value: Answers; onChange: (v: Answers) => void }) {
  return (
    <ul className="list checks">{dayChecks[step].map(({ id, text }) => (
      <li key={id}><div role="group" aria-label={text}><span>{text}</span><span className="yesno">
        <button type="button" aria-pressed={value[id] === true} onClick={() => onChange({ ...value, [id]: true })}>Тийм</button>
        <button type="button" className="no" aria-pressed={value[id] === false} onClick={() => onChange({ ...value, [id]: false })}>Үгүй</button></span></div></li>
    ))}</ul>
  )
}

/** Дансны тоо таарвал нэг товшино, үгүй бол бодит хэмжээг бичнэ */
function useCount(items: Ingredient[]) {
  const { s } = useStore()
  const [text, setText] = useState<Record<string, string>>({})
  const rows = items.map((i) => { const book = kitchenLine(s, i.id).qty; return { i, book, same: toBig(Math.max(0, book), i.unit) } })
  const filled = rows.filter((r) => text[r.i.id]?.trim())
  const lines = filled.map((r) => ({ ingredientId: r.i.id, qty: r.book >= 0 && text[r.i.id] === r.same ? r.book : fromBig(text[r.i.id]!, r.i.unit) }))
  const table = (
    <Table head={['Бараа', 'Байх ёстой', 'Тоолсон', 'Зөрүү']} rows={rows.map((r) => {
      const v = text[r.i.id] ?? '', diff = fromBig(v, r.i.unit) - r.book
      return { key: r.i.id, cells: [r.i.name, r.book < 0 ? <Tag tone="bad">! данс зөрсөн</Tag> : quantity(r.book, r.i.unit),
        <span className="qty"><Num label={`${r.i.name}: тоолсон`} value={v} onChange={(x) => setText({ ...text, [r.i.id]: x })} /> {bigUnit(r.i.unit)} {r.book >= 0 && <button type="button" aria-label={`${r.i.name}: таарна`} aria-pressed={v === r.same} onClick={() => setText({ ...text, [r.i.id]: r.same })}>Таарна</button>}</span>,
        Number.isFinite(diff) ? (Math.abs(diff) > 0.5 && v !== r.same ? <b>{diff > 0 ? '+' : '−'}{quantity(Math.abs(diff), r.i.unit)}</b> : '✓') : '–'] }
    })} />
  )
  return { table, lines, left: rows.length - filled.length, total: rows.length }
}

function Flow({ x, handed }: { x: KitchenDay | null; handed: 'no' | 'wait' | 'yes' }) {
  const steps: [string, boolean][] = [['Нээлт', !!x], ['Ээлж хүлээлцэх', handed === 'yes'], ['Хаалт', !!x?.closedAt]]
  return <ol className="steps big">{steps.map(([name, ok]) => <li key={name} className={ok ? 'done' : ''}><span aria-hidden="true">{ok ? '✓' : ''}</span>{name}<span className="sr">{ok ? ': болсон' : ': болоогүй'}</span></li>)}</ol>
}

/** Гал тогооны нүүр: одоо аль алхам дээр байна, дараагийн товч юу вэ */
export function Today() {
  const { s, today, userId, allow } = useStore()
  const { error, act } = useRun()
  const [again, setAgain] = useState(false)
  const edit = allow('production', 'edit')
  const now = activeDay(s), last = s.kitchenDays.filter((x) => x.day === today).at(-1) ?? null
  const x = now ?? last
  const shift = x && s.kitchenCounts.filter((y) => y.kind === 'shift' && y.at >= x.openedAt).at(-1)
  const waiting = openHandover(s)
  const slips = s.kitchenSlips.filter((y) => y.status === 'sent')
  const need = kitchenNeed(s, today, today).filter((y) => y.give)
  const goods = <>
    {slips.map((y) => <Incoming key={y.id} x={y} />)}
    {need.length > 0 ? <div className="panel"><h2>Агуулахаас авах <small className="inline">{need.length} бараа</small></h2><ul className="goods">{need.map((y) => <li key={y.ingredient.id}><span>{y.ingredient.name}</span><b>{quantity(y.give, y.ingredient.unit)}</b></li>)}</ul><p className="muted">Энэ жагсаалт няравт харагдаж байгаа. Олгомогц энд хүлээж авна.</p></div>
      : slips.length === 0 && <p className="ok">✓ Өнөөдрийн орц гал тогоонд бэлэн.</p>}
  </>
  if (!now && (!last || again)) return <><Flow x={null} handed="no" /><h2>1. Материалаа авах</h2>{goods}{edit ? <Open again={!!last} /> : <Empty>Өдрийн нээлт хийгдээгүй байна.</Empty>}</>
  if (!now) return (
    <><Flow x={last} handed={shift?.acceptedBy ? 'yes' : 'no'} />
      <DayReport day={today} />
      {edit && <p><button onClick={() => setAgain(true)}>Өдрийг дахин нээх</button></p>}</>
  )
  const orders = s.orders.filter((o) => o.day === now.day && o.status !== 'cancelled')
  return (
    <>
      <Flow x={now} handed={waiting ? 'wait' : shift?.acceptedBy ? 'yes' : 'no'} />
      {now.day < today && <p className="note">{now.day}-ны өдрийн хаалт хийгдээгүй байна. Хаасны дараа өнөөдрийг нээнэ.</p>}
      <p className="muted">Нээсэн: {personName(s, now.openedBy)}, {timeUb(now.openedAt)}</p>
      {waiting && <section className="panel incoming"><div className="head"><h2>Ээлж хүлээж авах</h2><span className="muted">{personName(s, waiting.by)}, {timeUb(waiting.at)}</span></div>
        <ul className="goods">{waiting.lines.map((l) => <li key={l.ingredientId}><span>{ingredientName(s, l.ingredientId)}</span><b>{quantity(l.counted, s.ingredients.find((i) => i.id === l.ingredientId)!.unit)}</b></li>)}</ul>
        <Failed checks={waiting.checks} />{waiting.note && <p>{waiting.note}</p>}
        {edit && waiting.by !== userId ? <button className="primary" onClick={() => act(acceptHandover(waiting.id))}>Ээлж хүлээж авлаа</button> : <p className="muted">Дараагийн ээлжийн хүн өөрийн эрхээр орж хүлээж авна.</p>}</section>}
      <Err>{error}</Err>
      {goods}
      <div className="panel"><div className="head"><h2>Үйлдвэрлэл</h2><span className="muted">{orders.filter((o) => o.status === 'done').length} / {orders.length} дууссан</span></div>
        <div className="actions"><a className={`button ${!waiting && orders.some((o) => o.status !== 'done') ? 'primary' : ''}`} href="#production">Хоолнууд</a>
          {edit && !waiting && <a className="button" href="#kitchen-handover">Ээлж хүлээлцэх</a>}{edit && <a className={`button ${orders.every((o) => o.status === 'done') ? 'primary' : ''}`} href="#kitchen-close">Өдрийн хаалт</a>}</div></div>
    </>
  )
}
const Failed = ({ checks }: { checks: CheckAnswer[] }) => <>{checks.filter((x) => !x.ok).map((x) => <p key={x.id}><Tag tone="warn">Үгүй</Tag> {checkText(x.id)}</p>)}</>

function Open({ again }: { again: boolean }) {
  const { error, act } = useRun()
  const [answers, setAnswers] = useState<Answers>({})
  const [note, setNote] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(openDay(toChecks(answers), note)) }}>
      <h2>2. Шалгаад нээх</h2>
      <Checklist step="open" value={answers} onChange={setAnswers} />
      {(again || Object.values(answers).includes(false)) && <Field label={again ? 'Яагаад дахин нээж байна вэ?' : 'Юу болоогүй, яаж шийдсэн бэ?'}><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>}
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Өдрийг нээх</button></div>
    </form>
  )
}

const Back = ({ children }: { children: ReactNode }) => <><p><a href="#kitchen">← Өнөөдөр</a></p>{children}</>

export function HandOver() {
  const { s } = useStore()
  const { error, act } = useRun()
  const items = handoverItems(s)
  const count = useCount(items.map((id) => s.ingredients.find((i) => i.id === id)!))
  const [answers, setAnswers] = useState<Answers>({})
  const [note, setNote] = useState('')
  if (!activeDay(s)) return <Back><Empty>Өдрийн нээлт хийгдээгүй байна.</Empty></Back>
  return (
    <Back>
      <h2>Ээлж хүлээлцэх</h2>
      {s.kitchenSlips.some((x) => x.status === 'sent') && <p className="note">Агуулахаас ирсэн барааг <a href="#kitchen">хүлээж аваагүй</a> байна.</p>}
      <h3>1. Хөнгөн тооллого: {count.total} гол бараа</h3>
      {count.total ? count.table : <p className="muted">Тоолох гол бараа алга.</p>}
      <h3>2. Чеклист</h3>
      <Checklist step="shift" value={answers} onChange={setAnswers} />
      <Field label="Дараагийн ээлжид хэлэх зүйл"><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
      <Err>{error}</Err>
      <div className="actions sticky"><button className="primary" onClick={() => act(handOver(count.lines, toChecks(answers), note), () => go('kitchen'))}>Ээлжээ хүлээлгэх{count.left > 0 && ` (${count.left} тоолоогүй)`}</button></div>
    </Back>
  )
}

export function Close() {
  const { s } = useStore()
  const { error, act } = useRun()
  const count = useCount(s.ingredients.filter((i) => kitchenLine(s, i.id).qty))
  const [answers, setAnswers] = useState<Answers>({})
  const [note, setNote] = useState('')
  const x = activeDay(s)
  if (!x) return <Back><Empty>Нээлттэй өдөр алга.</Empty></Back>
  const blockers = closeBlockers(s), left = notMade(s, x.day)
  return (
    <Back>
      <h2>Өдрийн хаалт <small className="inline">{x.day}</small></h2>
      {blockers.length > 0 && <div className="note">{blockers.map((b) => <p key={b.href}><a href={b.href}>{b.text}</a></p>)}Эхлээд эдгээрийг дуусгана.</div>}
      {left.length > 0 && <p className="note">Хийгээгүй хоол: {left.map((o) => recipeOf(s, o).name).join(', ')}. Хаахад цуцлагдана, шалтгааныг тайлбарт бичнэ.</p>}
      {s.kitchenSlips.some((y) => y.status === 'sent') && <p className="note">Агуулахаас ирсэн барааг <a href="#kitchen">хүлээж аваагүй</a> байна. Гал тогоонд ирсэн бол эхлээд хүлээж авна.</p>}
      <h3>1. Тооллого: {count.total} бараа</h3>
      {count.total ? count.table : <p className="muted">Гал тогоонд бараа алга.</p>}
      <h3>2. Чеклист</h3>
      <Checklist step="close" value={answers} onChange={setAnswers} />
      <Field label={left.length ? 'Хийгээгүй шалтгаан, тайлбар' : 'Тайлбар'}><input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
      <Err>{error}</Err>
      {blockers.length === 0 && <div className="actions sticky"><Confirm className="primary" label={`Өдрийг хаах${count.left ? ` (${count.left} тоолоогүй)` : ''}`} ask={count.left ? `${count.left} бараа тоолоогүй: зарцуулалт нь нормоор үлдэнэ.` : 'Дараа нь засахгүй.'} onYes={() => act(closeDay(count.lines, toChecks(answers), note), () => go(`kitchen-${x.day}`))} /></div>}
    </Back>
  )
}

/** Хаалтын дүн: нийт үйлдвэрлэл, зарцуулалт */
export function DayReport({ day }: { day: string }) {
  const { s, allow } = useStore()
  const prices = allow('norms', 'view') || allow('reports', 'view')
  const r = dayResult(s, day)
  const days = s.kitchenDays.filter((x) => x.day === day), shifts = s.kitchenCounts.filter((x) => x.kind === 'shift' && x.day === day)
  const closed = days.length > 0 && days.every((x) => x.closedAt), uncounted = days.at(-1)?.uncounted ?? 0
  return (
    <section>
      <h2>{day} <small className="inline">{closed ? 'хаасан' : 'хаагаагүй, урьдчилсан дүн'}</small></h2>
      <div className="kpis">
        <Stat name="Хийсэн порц" value={r.made} note={`төлөвлөсөн ${r.planned}`} />
        <Stat name="Гарсан порц" value={r.served} note={`хаясан ${r.wasted}`} />
        {prices && <Stat name="Зарцуулалт" value={money(r.cost)} note="амтлагчийн хувьтай" />}
        {prices && <Stat name="Порцын өртөг" value={r.perPortion ? money(r.perPortion) : '–'} note={`төсөв ${money(s.settings.budgetPerPortion)}`} tone={r.perPortion && r.perPortion > s.settings.budgetPerPortion ? 'bad' : undefined} />}
      </div>
      {uncounted > 0 && <p className="note">{uncounted} бараа тоолоогүй хаасан. Тэдгээрийн зарцуулалт нормоор тооцогдсон.</p>}
      <h3>Үйлдвэрлэл</h3>
      <Table empty="Хоол алга." head={['Хоол', 'Төлөвлөсөн', 'Хийсэн', 'Гарсан', 'Хаясан']} rows={r.dishes.map((o) => ({ key: o.id, cells: [<>{recipeOf(s, o).name}<small>{o.meal}{o.status === 'cancelled' && ` · хийгээгүй: ${o.shortNote}`}</small></>, o.portions, o.made ?? '–', o.served ?? '–', o.made === null ? '–' : o.made - o.served!] }))} />
      <h3>Орцын зарцуулалт</h3>
      <Table limit={30} empty="Дууссан хоол алга." head={['Орц', 'Нормоор', 'Бодит', 'Зөрүү', ...(prices ? ['Зөрүү, ₮'] : [])]} rows={r.usage.map((l) => ({ key: l.ingredient.id, cells: [l.ingredient.name, quantity(l.norm, l.ingredient.unit), <b>{quantity(l.actual, l.ingredient.unit)}</b>,
        Math.abs(l.diff) < 0.5 ? '–' : `${l.diff > 0 ? '+' : '−'}${quantity(Math.abs(l.diff), l.ingredient.unit)}`, ...(prices ? [Math.abs(l.diffCost) < 1 ? '–' : money(l.diffCost)] : [])] }))} />
      {r.writeOffs.length > 0 && <><h3>Актласан</h3><Table head={['Бараа', 'Хэмжээ', 'Шалтгаан', ...(prices ? ['Дүн'] : [])]} rows={r.writeOffs.map((m) => ({ key: m.id, cells: [ingredientName(s, m.ingredientId), quantity(-m.qty, s.ingredients.find((i) => i.id === m.ingredientId)!.unit), m.reason, ...(prices ? [money(-moveCost(s, m))] : [])] }))} /></>}
      {days.length > 0 && <><h3>Ээлж</h3><div className="panel">
        {days.map((x) => <div key={x.id}><p>Нээсэн: <b>{personName(s, x.openedBy)}</b>, {timeUb(x.openedAt)}{x.openNote && `. ${x.openNote}`}</p><Failed checks={x.openChecks} /></div>)}
        {shifts.map((x) => <div key={x.id}><p>Ээлж: <b>{personName(s, x.by)} → {personName(s, x.acceptedBy)}</b>, {timeUb(x.at)}{x.note && `. ${x.note}`}</p><Failed checks={x.checks} /></div>)}
        {shifts.length === 0 && closed && <p>Ээлж хүлээлцээгүй.</p>}
        {days.map((x) => x.closedAt && <div key={x.id}><p>Хаасан: <b>{personName(s, x.closedBy)}</b>, {timeUb(x.closedAt)}{x.closeNote && `. ${x.closeNote}`}</p><Failed checks={x.closeChecks} /></div>)}
      </div></>}
    </section>
  )
}

export function Days() {
  const { s, allow } = useStore()
  const prices = allow('norms', 'view') || allow('reports', 'view')
  const days = [...new Set(s.kitchenDays.filter((x) => x.closedAt).map((x) => x.day))].sort().reverse()
  return <Table limit={14} empty="Хаасан өдөр алга." head={['Өдөр', 'Хийсэн', 'Гарсан', ...(prices ? ['Зарцуулалт', 'Порцын өртөг'] : []), 'Хаасан']} rows={days.map((day) => { const r = dayResult(s, day); return { key: day, cells: [<a href={`#kitchen-${day}`}>{day}</a>, r.made, r.served, ...(prices ? [money(r.cost), r.perPortion ? money(r.perPortion) : '–'] : []), personName(s, s.kitchenDays.filter((x) => x.day === day).at(-1)!.closedBy)] } })} />
}
