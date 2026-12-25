import { useState, type ReactNode } from 'react'
import { addDays, dayRange, inRange, isDay, timeUb } from '../domain/dates'
import { duties } from '../domain/hygiene'
import { violationState } from '../domain/inspection'
import { recipeOf, serveLimits } from '../domain/production'
import { hygieneReport, sortOrders } from '../domain/reports'
import { quantity } from '../format'
import { useStore } from '../store'
import { seesDishes } from '../sync'
import { Chips, Field, ingredientName, personName, Table } from '../ui'

/** А/406, 10.1-д нэрлэсэн бүртгэлүүд нэг дор, хэвлэхэд бэлэн */
export function HygieneRecords() {
  const { s, today, userId } = useStore()
  const [from, setFrom] = useState(addDays(today, -6))
  const [to, setTo] = useState(today)
  const [which, setWhich] = useState('all')
  const valid = isDay(from) && isDay(to) && from <= to && dayRange(from, to).length <= 92
  const at = <T extends { day: string }>(list: readonly T[]) => (valid ? list.filter((x) => inRange(x.day, from, to)) : [])
  const who = (id: string | null) => personName(s, id), dishes = seesDishes(s, userId)
  const orders = sortOrders(at(s.orders).filter((o) => o.status === 'done')), dish = (id: string) => { const o = s.orders.find((x) => x.id === id); return o && dishes ? `${recipeOf(s, o).name}, ${o.day} ${o.meal.toLowerCase()}` : '–' }
  const health = [...new Set(at(s.healthChecks).map((x) => x.day))].map((day) => { const last = [...new Map(s.healthChecks.filter((x) => x.day === day).map((x) => [x.employeeId, x])).values()]; return { day, ok: last.filter((x) => x.ok), off: last.length - last.filter((x) => x.ok).length, by: [...new Set(last.map((x) => x.by))] } })
  const unit = (id: string) => s.ingredients.find((i) => i.id === id)!.unit
  const waste = at([...s.moves, ...s.kitchenMoves].filter((m) => m.type === 'waste')).sort((a, b) => a.day.localeCompare(b.day))
  const score = valid ? hygieneReport(s, from, to, today).filter((r) => r.due) : []
  const books: [string, string, ReactNode][] = [
    ['health', 'Ажилчдын өдрийн үзлэг', <Table head={['Өдөр', 'Ажилласан', 'Хассан', 'Үзсэн']} rows={health.map((x) => ({ key: x.day, cells: [x.day, <>{x.ok.length} хүн<small>{x.ok.map((y) => who(y.employeeId)).join(', ')}</small></>, x.off || '–', x.by.map(who).join(', ')] }))} />],
    ['temps', 'Хөргөгч, хөлдөөгчийн хэм', <Table head={['Хэзээ', 'Цэг', 'Хэм', 'Арга хэмжээ', 'Хэмжсэн']} rows={at(s.tempLogs).map((l) => ({ key: l.id, cells: [timeUb(l.at), s.tempPoints.find((p) => p.id === l.pointId)?.name, `${l.temp}°C${l.ok ? '' : ' !'}`, l.action ?? '–', who(l.by)] }))} />],
    ...(dishes ? [
      ['serve', 'Хоол: олгосон хэм, үлдэгдэл устгал', <Table head={['Хоол', 'Хэм', 'Норм', 'Хийсэн', 'Гарсан', 'Устгасан', 'Хариуцсан']} rows={orders.map((o) => ({ key: o.id, cells: [<>{recipeOf(s, o).name}<small>{o.day}, {o.meal.toLowerCase()}{o.tempAction && ` · ${o.tempAction}`}</small></>, `${o.serveTemp}°C`, serveLimits[recipeOf(s, o).serve].text, o.made, o.served, `${o.made! - o.served!} порц`, who(o.doneBy)] }))} />],
      ['samples', 'Хоолны дээж', <Table head={['Хоол', 'Авсан', 'Хэмжээ', 'Хүртэл', 'Устгасан', 'Хэн']} rows={(valid ? s.samples.filter((x) => inRange(x.takenDay, from, to)) : []).map((x) => ({ key: x.id, cells: [dish(x.orderId), x.takenDay, `${x.grams} г`, x.keepUntil, x.discardedDay ?? 'хадгалж байна', who(x.by)] }))} />],
    ] as [string, string, ReactNode][] : []),
    ['duties', 'Цэвэрлэгээ, ариутгал, шавж устгал, шинжилгээ, сургалт', <Table head={['Өдөр', 'Ажил', 'Баримт', 'Хийсэн']} rows={at(s.dutyLogs).map((l) => ({ key: l.id, cells: [l.day, duties.find((d) => d.id === l.dutyId)?.name ?? l.dutyId, l.evidence || '–', who(l.by)] }))} />],
    ['waste', 'Шаардлага хангаагүй бүтээгдэхүүний устгал', <Table head={['Өдөр', 'Бараа', 'Хэмжээ', 'Шалтгаан', 'Хэн']} rows={waste.map((m) => ({ key: m.id, cells: [m.day, ingredientName(s, m.ingredientId), quantity(-m.qty, unit(m.ingredientId)), m.reason, who(m.by)] }))} />],
    ['violations', 'Зөрчил, залруулга', <Table head={['Илрүүлсэн', 'Зөрчил', 'Хугацаа', 'Зассан', 'Шалгасан']} rows={at(s.violations).map((x) => ({ key: x.id, cells: [x.day, <>{x.text}{x.fix && <small>{x.fix}</small>}</>, x.dueDay, x.fixedDay ? `${x.fixedDay}, ${who(x.fixedBy)}` : 'засаагүй', violationState(x) === 'closed' ? `${x.verifiedDay}, ${who(x.verifiedBy)}` : '–'] }))} />],
    ['machines', 'Тоног төхөөрөмжийн засвар, үйлчилгээ', <Table head={['Өдөр', 'Төхөөрөмж', 'Юу болсон', 'Хийсэн ажил', 'Дууссан']} rows={at(s.maintenance).map((x) => ({ key: x.id, cells: [x.day, s.equipment.find((e) => e.id === x.equipmentId)?.name, x.problem || 'Үйлчилгээ', x.work ?? '–', x.doneDay ?? 'засагдаагүй'] }))} />],
  ]
  return (
    <>
      <div className="head"><h2>Бүртгэлийн дэвтэр</h2><button className="primary" onClick={() => window.print()}>Хэвлэх</button></div>
      <p className="muted">А/406, 10.1-д нэрлэсэн бүртгэлүүд. Байцаагчид үзүүлэх, архивлахад.</p>
      <div className="filters">
        <Field label="Эхлэх"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Дуусах"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <button onClick={() => { setFrom(`${today.slice(0, 7)}-01`); setTo(today) }}>Энэ сар</button>
      </div>
      <Chips label="Бүртгэл" value={which} onChange={setWhich} items={[['all', 'Бүгд'], ...books.map(([k, name]): [string, string] => [k, name])]} />
      {!valid ? <p className="error">Огноог шалгана уу. 92 хоногоос урт байж болохгүй.</p> : <>
        <p><b>{from} – {to}</b></p>
        {which === 'all' && <Table head={['Биелэлт', 'Хийсэн', 'Хийх ёстой', 'Хувь']} rows={score.map((r) => ({ key: r.name, cells: [r.name, r.done, r.due, `${Math.round((r.done / r.due) * 100)}%`] }))} />}
        {books.filter(([k]) => which === 'all' || k === which).map(([k, name, body]) => <section key={k} className="book"><h2>{name}</h2>{body}</section>)}
        <p className="sign">Хянасан: ______________________ &nbsp; Гарын үсэг: ______________ &nbsp; Огноо: ______________</p></>}
    </>
  )
}
