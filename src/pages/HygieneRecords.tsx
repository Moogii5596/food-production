import { useState, type ReactNode } from 'react'
import { addDays, dayRange, inRange, isDay, timeUb } from '../domain/dates'
import { duties } from '../domain/hygiene'
import { violationState } from '../domain/inspection'
import { recipeOf, serveLimits } from '../domain/production'
import { receiveChecks } from '../domain/purchasing'
import { hygieneReport, sortOrders } from '../domain/reports'
import { certNames } from '../domain/staffing'
import { docKinds } from '../domain/types'
import { quantity } from '../format'
import { useStore } from '../store'
import { seesDishes } from '../sync'
import { Chips, Field, History, ingredientName, OpenFile, personName, Table } from '../ui'

/** А/406, 10.1-д нэрлэсэн бүртгэлүүд нэг дор, хэвлэхэд бэлэн */
export function HygieneRecords() {
  const { s, today, userId, allow } = useStore()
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
  const lab = ['water-central', 'water-local'], learn = ['safety-training', 'fire-training']
  const groups: [string, string, (id: string) => boolean][] = [
    ['clean', 'Цэвэрлэгээ, ариутгал, халдваргүйтгэл, бусад үүрэг', (id) => id !== 'pest' && !lab.includes(id) && !learn.includes(id)], ['pest', 'Хортон шавж, мэрэгч устгал', (id) => id === 'pest'],
    ['lab', 'Лабораторийн шинжилгээ', (id) => lab.includes(id)], ['learn', 'Сургалт', (id) => learn.includes(id)],
  ]
  const books: [string, string, ReactNode][] = [
    ['health', 'Ажилчдын өдрийн үзлэг', <Table head={['Өдөр', 'Ажилласан', 'Хассан', 'Үзсэн']} rows={health.map((x) => ({ key: x.day, cells: [x.day, <>{x.ok.length} хүн<small>{x.ok.map((y) => who(y.employeeId)).join(', ')}</small></>, x.off || '–', x.by.map(who).join(', ')] }))} />],
    ['temps', 'Хөргөгч, хөлдөөгч, агуулахын хэм, чийглэг', <Table head={['Хэзээ', 'Цэг', 'Хэм', 'Чийглэг', 'Арга хэмжээ', 'Хэмжсэн']} rows={at(s.tempLogs).map((l) => ({ key: l.id, cells: [timeUb(l.at), s.tempPoints.find((p) => p.id === l.pointId)?.name, `${l.temp}°C${l.ok ? '' : ' !'}`, l.humidity === null ? '–' : `${l.humidity}%`, l.action ?? '–', who(l.by)] }))} />],
    ...(dishes ? [
      ['quality', 'Олгохын өмнөх чанарын шалгалт', <Table head={['Хэзээ', 'Хоол', 'Дүн', 'Тайлбар', 'Шалгасан']} rows={at(s.qualityChecks).map((x) => ({ key: x.id, cells: [timeUb(x.at), dish(x.orderId), x.ok ? 'зөвшөөрсөн' : 'зөвшөөрөөгүй', x.note ?? '–', who(x.by)] }))} />],
      ['dishTemps', 'Хоол олгох үеийн хэмжилт', <Table head={['Хэзээ', 'Хоол', 'Хэм', 'Норм', 'Арга хэмжээ', 'Хэмжсэн', 'Зураг']} rows={at(s.dishTemps).map((x) => ({ key: x.id, cells: [timeUb(x.at), dish(x.orderId), `${x.temp}°C${x.ok ? '' : ' !'}`, serveLimits[recipeOf(s, s.orders.find((o) => o.id === x.orderId)!).serve].text, x.action ?? '–', who(x.by), x.photoId ? <OpenFile id={x.photoId} label="Зураг" /> : '–'] }))} />],
      ['serve', 'Хоол: олгосон хэм, үлдэгдэл устгал', <Table head={['Хоол', 'Хэм', 'Норм', 'Хийсэн', 'Гарсан', 'Устгасан', 'Хариуцсан']} rows={orders.map((o) => ({ key: o.id, cells: [<>{recipeOf(s, o).name}<small>{o.day}, {o.meal.toLowerCase()}{o.tempAction && ` · ${o.tempAction}`}</small></>, o.serveTemp === null ? 'олгоогүй' : `${o.serveTemp}°C`, serveLimits[recipeOf(s, o).serve].text, o.made, o.served, `${o.made! - o.served!} порц`, who(o.doneBy)] }))} />],
      ['samples', 'Хоолны дээж', <Table head={['Хоол', 'Авсан', 'Хэмжээ', 'Хүртэл', 'Устгасан', 'Хэн']} rows={(valid ? s.samples.filter((x) => inRange(x.takenDay, from, to)) : []).map((x) => ({ key: x.id, cells: [dish(x.orderId), x.takenDay, `${x.grams} г`, x.keepUntil, x.discardedDay ?? 'хадгалж байна', who(x.by)] }))} />],
    ] as [string, string, ReactNode][] : []),
    ...groups.map(([k, name, has]): [string, string, ReactNode] => [k, name, <Table head={['Өдөр', 'Ажил', 'Баримт', 'Хийсэн']} rows={at(s.dutyLogs).filter((l) => has(l.dutyId)).map((l) => ({ key: l.id, cells: [l.day, duties.find((d) => d.id === l.dutyId)?.name ?? l.dutyId, l.evidence || '–', who(l.by)] }))} />]),
    ['receive', 'Бараа хүлээн авах шалгалт, буцаалт', <Table head={['Өдөр', 'Захиалга', 'Шалгалт', 'Тайлбар', 'Хүлээн авсан', 'Бичиг']} rows={valid ? s.purchases.filter((p) => p.receivedDay && inRange(p.receivedDay, from, to)).map((p) => ({ key: p.id, cells: [p.receivedDay, <>{p.no}<small>{s.suppliers.find((x) => x.id === p.supplierId)?.name}</small></>, p.receiveChecks.length ? p.receiveChecks.filter((x) => !x.ok).map((x) => `Үгүй: ${receiveChecks.find((y) => y.id === x.id)?.text}`).join(', ') || `${p.receiveChecks.length} зүйл хангасан` : p.qualityOk ? 'хангасан' : 'хангаагүй', p.note ?? '–', who(p.receivedBy), s.supplierDocs.some((d) => d.purchaseId === p.id && !d.removedDay) ? <>{s.supplierDocs.filter((d) => d.purchaseId === p.id && !d.removedDay).flatMap((d) => d.fileIds.map((f, i) => <OpenFile key={f} id={f} label={`${docKinds[d.kind]}${d.fileIds.length > 1 ? ` ${i + 1}` : ''}`} />))}</> : '–'] })) : []} />],
    ['in', 'Ул мөр: хаанаас ирсэн', <Table head={['Өдөр', 'Бараа', 'Хэмжээ', 'Нийлүүлэгч', 'Үйлдвэрлэсэн', 'Дуусах', 'Хүлээн авсан']} rows={at(s.moves).filter((m) => m.type === 'receipt').map((m) => { const p = s.purchases.find((x) => x.id === m.purchaseId); return { key: m.id, cells: [m.day, ingredientName(s, m.ingredientId), quantity(m.qty, unit(m.ingredientId)), p ? <>{s.suppliers.find((x) => x.id === p.supplierId)?.name}<small>{p.no}{p.qualityOk === false && ' · чанар хангаагүй'}{p.note && ` · ${p.note}`}</small></> : 'анхны үлдэгдэл', m.madeDay ?? '–', m.expiry ?? '–', who(m.by)] } })} />],
    ['out', 'Ул мөр: хаашаа гарсан (гал тогоо)', <Table head={['Өдөр', 'Бараа, хэмжээ', 'Олгосон', 'Хүлээн авсан']} rows={at(s.kitchenSlips).filter((x) => x.status === 'received').map((x) => ({ key: x.id, cells: [x.day, x.lines.map((l) => `${ingredientName(s, l.ingredientId)} ${quantity(l.received ?? l.qty, unit(l.ingredientId))}`).join(', '), who(x.sentBy), who(x.receivedBy)] }))} />],
    ['waste', 'Шаардлага хангаагүй бүтээгдэхүүний устгал', <Table head={['Өдөр', 'Бараа', 'Хэмжээ', 'Шалтгаан', 'Хэн']} rows={waste.map((m) => ({ key: m.id, cells: [m.day, ingredientName(s, m.ingredientId), quantity(-m.qty, unit(m.ingredientId)), m.reason, who(m.by)] }))} />],
    ...(allow('staff', 'view') ? [['certs', 'Эрүүл мэндийн үзлэг, сургалтын хүчинтэй хугацаа (өнөөдрийн байдлаар)', <Table head={['Ажилтан', ...Object.values(certNames)]} rows={s.employees.filter((e) => e.status === 'ACTIVE').map((e) => ({ key: e.id, cells: [who(e.id), ...(Object.keys(certNames) as (keyof typeof certNames)[]).map((k) => { const d = s.certs[e.id]?.[k]; return d ? `${d}${d < today ? ' ! дууссан' : ''}` : 'бүртгэлгүй' })] }))} />]] as [string, string, ReactNode][] : []),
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
      {!valid ? <p className="error">Огноог шалгана уу. 92 хоногоос урт байж болохгүй.</p> : <History from={from}>
        <p><b>{from} – {to}</b></p>
        {which === 'all' && <Table head={['Биелэлт', 'Хийсэн', 'Хийх ёстой', 'Хувь']} rows={score.map((r) => ({ key: r.name, cells: [r.name, r.done, r.due, `${Math.round((r.done / r.due) * 100)}%`] }))} />}
        {books.filter(([k]) => which === 'all' || k === which).map(([k, name, body]) => <section key={k} className="book"><h2>{name}</h2>{body}</section>)}
        <p className="sign">Хянасан: ______________________ &nbsp; Гарын үсэг: ______________ &nbsp; Огноо: ______________</p></History>}
    </>
  )
}
