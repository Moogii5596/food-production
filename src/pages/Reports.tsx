import { useState, type ReactNode } from 'react'
import { addDays, dayRange, isDay } from '../domain/dates'
import { facilityCost } from '../domain/facility'
import { fullCounts } from '../domain/kitchen'
import { fullName } from '../domain/names'
import { dailyCost, hoursReport, hygieneReport, normVsActual, planVsMade, stockReport, summary, supplierReport, wasteReport } from '../domain/reports'
import { Bars } from '../chart'
import { money, quantity } from '../format'
import { saveBytes } from '../files'
import { reportNames, reportOrder, reportSheet } from '../reportSheets'
import { useStore } from '../store'
import { xlsx } from '../xlsx'
import { causes, costChange, type Cause } from '../domain/costChange'
import { bigUnit, Chips, Field, History, Meter, Stat, Table, Tag } from '../ui'

const names = reportNames, excel = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const pct = (n: number | null, digits = 1) => (n === null ? '–' : `${n.toFixed(digits)}%`)
const signed = (n: number, text: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${text}`

export function ReportsPage() {
  const { s, today } = useStore()
  const [from, setFrom] = useState(addDays(today, -13))
  const [to, setTo] = useState(today)
  const [which, setWhich] = useState(0)
  const valid = isDay(from) && isDay(to) && from <= to && dayRange(from, to).length <= 366
  const month = today.slice(0, 7)
  /** Өртгийн шалтгаан өмнөх ижил хугацааг бас уншина */
  const first = valid && which === 10 ? addDays(from, -dayRange(from, to).length) : from
  const save = (list: readonly number[]) => saveBytes(xlsx(list.map((n) => reportSheet(s, n, from, to, today))), excel, `${list.length > 1 ? 'Тайлан' : names[which]} ${from} – ${to}.xlsx`)
  const loaded = !s.since || (valid && addDays(from, -dayRange(from, to).length) >= s.since)
  return (
    <>
      <div className="head"><h1>Тайлан</h1><div className="actions"><button disabled={!valid || (!!s.since && first < s.since)} onClick={() => save([which])}>Excel татах</button><button disabled={!valid || !loaded} onClick={() => save(reportOrder)}>Бүх тайлан, Excel</button><button onClick={() => window.print()}>Хэвлэх</button></div></div>
      <div className="only-phone"><Field label="Тайлан"><select className="wide" value={which} onChange={(e) => setWhich(Number(e.target.value))}>{reportOrder.map((i) => <option key={i} value={i}>{names[i]}</option>)}</select></Field></div>
      <Chips label="Тайлан" value={String(which)} onChange={(v) => setWhich(Number(v))} items={reportOrder.map((i): [string, string] => [String(i), names[i]])} />
      <div className="filters report">
        <Field label="Эхлэх"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Дуусах"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <button onClick={() => { setFrom(addDays(today, -6)); setTo(today) }}>7 хоног</button>
        <button onClick={() => { setFrom(`${month}-01`); setTo(today) }}>Энэ сар</button>
      </div>
      <h2>{names[which]}</h2>
      {!valid ? <p className="error">Огноог шалгана уу. Нэг жилээс урт байж болохгүй.</p> : <History from={first}>{report(which, from, to)}</History>}
    </>
  )

  function report(n: number, a: string, b: string): ReactNode {
    if (n === 1) {
      return <Table head={['Хоол', 'Төлөвлөсөн', 'Хийсэн', 'Гарсан', 'Өдөр']} rows={planVsMade(s, a, b).map((r) => ({ key: r.order.id, cells: [<>{r.name}<small>{r.order.meal}, {r.order.version}-р хувилбар</small></>, r.planned, r.made ?? '–', r.served ?? '–', r.order.day.slice(5).replace('-', '.')] }))} />
    }
    if (n === 2) {
      const r = normVsActual(s, a, b)
      const counts = fullCounts(s), last = counts.at(-1), before = counts.filter((x) => x.day < (last?.day ?? '')).at(-1)
      return <>
        {!last || last.day < a ? <p className="note">Энэ хугацаанд гал тогоог тоолоогүй: зарцуулалт үндсэндээ нормоор.</p>
          : <p>Гал тогоог сүүлд тоолсон: <b>{last.day}</b>. {before && <button onClick={() => { setFrom(addDays(before.day, 1)); setTo(last.day) }}>Хоёр тооллогын хооронд</button>}</p>}
        <Table head={['Орц', 'Зөрүү', 'Зөрүү ₮', 'Авсан', 'Нормоор', 'Бодит']} rows={r.lines.map((l) => ({ key: l.ingredient.id, className: (l.percent ?? 0) > 5 ? 'hot' : '', cells: [<>{l.ingredient.name}{(l.percent ?? 0) > 5 && <small>Карт, порцыг шалгах: {r.dishes(l.ingredient.id).join(', ')}</small>}</>, <b>{l.percent === null ? '–' : signed(l.percent, pct(Math.abs(l.percent)))}</b>, signed(l.diffCost, money(Math.abs(l.diffCost))), quantity(l.issued, l.ingredient.unit), quantity(l.norm, l.ingredient.unit), quantity(l.actual, l.ingredient.unit)] }))} />
        <p className="muted">Авсан = агуулахаас. Бодит = норм ± тооллогын зөрүү, «Байхгүй» гэж тэмдэглэсэн, илүү гарсан нь. ₮ зөрүүд үнийн өөрчлөлт бас орно.</p></>
    }
    if (n === 3) {
      const r = dailyCost(s, a, b)
      return r.length ? <>
        <div className="panel"><Bars label="Порцын бодит өртөг өдрөөр" line={s.settings.budgetPerPortion} lineLabel="Төсөв" data={r.flatMap((d) => (d.perPortion === null ? [] : [{ key: d.day, short: d.day.slice(5).replace('-', '.'), value: d.perPortion, note: `${d.served} порц` }]))} /></div>
        <Table head={['Өдөр', 'Порцод', 'Төсвөөс', 'Порц', 'Нийт']} rows={r.map((d) => { const diff = d.perPortion === null ? 0 : d.perPortion - s.settings.budgetPerPortion; return { key: d.day, cells: [d.day, <b>{d.perPortion === null ? '–' : money(d.perPortion)}</b>, <>{d.perPortion === null ? '–' : signed(diff, money(Math.abs(diff)))} {diff > 0 && <Tag tone="bad">! хэтэрсэн</Tag>}</>, d.served || '–', money(d.cost)] } })} /></> : <p className="muted">Дууссан даалгавар алга.</p>
    }
    if (n === 4) return <Table head={['Шалтгаан', 'Порц', 'Өртөг']} empty="Хаягдал бүртгэгдээгүй." rows={wasteReport(s, a, b).map((r, _, all) => ({ key: r.reason, cells: [<>{r.reason}<Meter percent={all[0]!.cost ? (r.cost / all[0]!.cost) * 100 : 0} tone="bad" /></>, r.portions || '–', money(r.cost)] }))} />
    if (n === 5) return <><p className="muted">Өнөөдрийн байдлаар. Огнооны сонголт хамаарахгүй.</p><Table head={['Бараа', 'Үлдэгдэл', 'Дуусах', 'Үнэлгээ']} rows={stockReport(s, today).filter((r) => r.qty > 0 || r.low).map((r) => ({ key: r.ingredient.id, cells: [<>{r.ingredient.name} {r.expired && <Tag tone="bad">! дууссан</Tag>} {r.low && <Tag tone="warn">дутуу</Tag>}</>, quantity(r.qty, r.ingredient.unit), r.expiry ?? '–', money(r.value)] }))} /></>
    if (n === 6) return <Table head={['Нийлүүлэгч', 'Хугацаандаа', 'Бүрэн', 'Чанартай', 'Захиалга']} rows={supplierReport(s, a, b).map((r) => ({ key: r.supplier.id, cells: [r.supplier.name, pct(r.onTime, 0), pct(r.complete, 0), pct(r.quality, 0), r.orders] }))} />
    if (n === 7) {
      const r = hoursReport(s, a, b)
      return <><p>Нэг хүн-цагт <b>{r.perHour === null ? '–' : r.perHour.toFixed(1)} порц</b> ({r.served} порц ÷ {r.worked} цаг)</p>
        <Table head={['Ажилтан', 'Ажилласан', 'Төлөвлөсөн', 'Бүртгээгүй ээлж']} rows={r.rows.map((x) => ({ key: x.employee.id, cells: [fullName(x.employee), `${x.worked} ц`, `${x.planned} ц`, x.missing || '–'] }))} /></>
    }
    if (n === 8) return <Table head={['Бүртгэл', 'Биелэлт', 'Хийсэн', 'Хийх ёстой']} rows={hygieneReport(s, a, b, today).map((r) => ({ key: r.name, cells: [<>{r.name}<Meter percent={r.due ? (r.done / r.due) * 100 : 0} /></>, <b>{r.due ? pct((r.done / r.due) * 100, 0) : '–'}</b>, r.done, r.due] }))} />
    if (n === 9) {
      const r = facilityCost(s, a, b)
      return <><p>Нийт <b>{money(r.total)}</b>. Хүнсний өртөгт ороогүй.</p><Table head={['Зардал', 'Дүн', 'Бүртгэл']} rows={r.rows.map((x) => ({ key: x.name, cells: [<>{x.name}<Meter percent={r.total ? (x.cost / r.total) * 100 : 0} /></>, <b>{money(x.cost)}</b>, x.count] }))} />
        <p className="muted">Засвар дууссан өдрөөр, бараа олгосон, актласан өдрөөр.</p></>
    }
    if (n === 10) return <CostCauses from={a} to={b} />
    return <Summary from={a} to={b} />
  }
}

const change = (n: number) => signed(Math.round(n), money(Math.abs(n)))
const hints: Record<Cause, string> = { price: 'ижил барааг илүү, хямд авсан', mix: 'үнэтэй, хямд хоол олон орсон', usage: 'тооллогын зөрүү, хуучин үнэтэй бараа', waste: 'хийсэн ч гараагүй порц' }
/** Порцын өртөг яагаад өссөн, буурсан */
function CostCauses({ from, to }: { from: string; to: string }) {
  const { s } = useStore()
  const r = costChange(s, from, to)
  if (!r) return <p className="muted">Энэ, эсвэл өмнөх ижил хугацаанд дууссан хоол дутуу тул харьцуулахгүй.</p>
  const list = (Object.keys(causes) as Cause[]).sort((x, y) => Math.abs(r.effect[y]) - Math.abs(r.effect[x])), top = Math.max(...list.map((c) => Math.abs(r.effect[c]))) || 1
  return <>
    <p>Порцын өртөг <b>{money(r.before)} → {money(r.now)}</b> ({change(r.diff)}). Харьцуулсан: {r.beforeFrom} – {r.beforeTo}.</p>
    <Table head={['Шалтгаан', 'Порцод']} rows={list.map((c) => ({ key: c, cells: [<>{causes[c]}<small>{hints[c]}</small><Meter percent={(Math.abs(r.effect[c]) / top) * 100} tone={r.effect[c] > 0 ? 'bad' : undefined} /></>, <b>{change(r.effect[c])}</b>] }))} />
    <h3>Үнэ нь өөрчлөгдсөн бараа</h3>
    <Table limit={10} empty="Үнэ өөрчлөгдөөгүй." head={['Бараа', 'Порцод', 'Өмнө', 'Одоо', 'Өөрчлөлт']} rows={r.goods.map((g) => ({ key: g.ingredient.id, cells: [<>{g.ingredient.name}<small>₮ / {bigUnit(g.ingredient.unit)}</small></>, <b>{g.perPortion > 0 ? '+' : '−'}{Math.abs(g.perPortion).toFixed(1)} ₮</b>, money(g.old), money(g.price), signed(g.percent, pct(Math.abs(g.percent)))] }))} />
    <p className="muted">Дөрвөн шалтгааны нийлбэр нь нийт зөрүүтэй тэнцүү. Норм, үнэ нь хоол эхлэх үеийнх.</p></>
}

function Summary({ from, to }: { from: string; to: string }) {
  const { s, today, online } = useStore()
  const [copied, setCopied] = useState('')
  const r = summary(s, from, to, today)
  const rows: [string, string][] = [
    ['Төлөвлөсөн / хийсэн / гарсан', `${r.planned.toLocaleString('en-US')} / ${r.made.toLocaleString('en-US')} / ${r.served.toLocaleString('en-US')} порц`],
    ['Хүнсний нийт өртөг', money(r.cost)],
    ['Порцын өртөг', r.perPortion === null ? '–' : `${money(r.perPortion)} (төсөв ${money(s.settings.budgetPerPortion)})`],
    ['Төсвөөс', r.served ? `${money(Math.abs(r.cost - r.budget))} ${r.cost > r.budget ? 'хэтэрсэн' : 'хэмнэсэн'}` : '–'],
    ['Нормоос зөрсөн', `${signed(r.normDiffCost, money(Math.abs(r.normDiffCost)))}`],
    ['Хамгийн их хэтэрсэн', r.topOver.map((l) => `${l.ingredient.name} +${money(l.diffCost)}`).join(', ') || '–'],
    ['Хаягдал', `${pct(r.wastePercent)}, ${money(r.wasteCost)}`],
    ['Нэг хүн-цагт', r.perHour === null ? '–' : `${r.perHour.toFixed(1)} порц`],
    ['Эрүүл ахуйн биелэлт', pct(r.hygienePercent, 0)],
  ]
  const text = [`Гал тогооны тайлан, ${from} – ${to}${online ? '' : ' (demo)'}`, ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n')
  return (
    <>
      <div className="kpis">
        <Stat name="Гарсан" value={`${r.served.toLocaleString('en-US')} порц`} note={`төлөвлөсөн ${r.planned.toLocaleString('en-US')}`} />
        <Stat name="Порцын өртөг" value={r.perPortion === null ? '–' : money(r.perPortion)} note={`төсөв ${money(s.settings.budgetPerPortion)}`} tone={r.perPortion !== null && r.perPortion > s.settings.budgetPerPortion ? 'bad' : undefined} />
        <Stat name="Хаягдал" value={pct(r.wastePercent)} note={money(r.wasteCost)} />
        <Stat name="Эрүүл ахуй" value={pct(r.hygienePercent, 0)} note="бүртгэлийн биелэлт" />
      </div>
      <Table className="wrap" head={['Үзүүлэлт', 'Дүн']} rows={rows.map(([k, v]) => ({ key: k, cells: [k, <b>{v}</b>] }))} />
      <div className="actions"><button className="primary" onClick={() => {
        const done = (ok: boolean) => setCopied(ok ? '✓ Хуулагдлаа' : 'Хуулж чадсангүй. Хүснэгтээс сонгож хуулна уу.')
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); else done(false)
      }}>Чат, имэйлд хуулах</button><span role="status">{copied}</span></div>
    </>
  )
}
