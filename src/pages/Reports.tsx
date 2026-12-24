import { useState, type ReactNode } from 'react'
import { addDays, dayRange, isDay } from '../domain/dates'
import { fullName } from '../domain/names'
import { dailyCost, hoursReport, hygieneReport, normVsActual, planVsMade, stockReport, summary, supplierReport, wasteReport } from '../domain/reports'
import { Bars } from '../chart'
import { money, quantity } from '../format'
import { useStore } from '../store'
import { Field, Table, Tag } from '../ui'

const names = ['Нэгдсэн тайлан', 'Цэс ба гүйцэтгэл', 'Норм ба бодит', 'Порцын өртөг', 'Хаягдал', 'Үлдэгдэл, хугацаа', 'Нийлүүлэгч', 'Ажилтны цаг', 'Эрүүл ахуй']
const pct = (n: number | null, digits = 1) => (n === null ? '–' : `${n.toFixed(digits)}%`)
const signed = (n: number, text: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${text}`

export function ReportsPage() {
  const { s, today } = useStore()
  const [from, setFrom] = useState(addDays(today, -13))
  const [to, setTo] = useState(today)
  const [which, setWhich] = useState(0)
  const valid = isDay(from) && isDay(to) && from <= to && dayRange(from, to).length <= 366
  const month = today.slice(0, 7)
  return (
    <>
      <h1>Тайлан</h1>
      <div className="filters report">
        <Field label="Тайлан"><select id="report" value={which} onChange={(e) => setWhich(Number(e.target.value))}>{names.map((n, i) => <option key={n} value={i}>{i + 1}. {n}</option>)}</select></Field>
        <Field label="Эхлэх"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Дуусах"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <button onClick={() => { setFrom(addDays(today, -6)); setTo(today) }}>7 хоног</button>
        <button onClick={() => { setFrom(`${month}-01`); setTo(today) }}>Энэ сар</button>
      </div>
      {!valid ? <p className="error">Огноог шалгана уу. Нэг жилээс урт байж болохгүй.</p> : report(which, from, to)}
    </>
  )

  function report(n: number, a: string, b: string): ReactNode {
    if (n === 1) {
      return <Table head={['Хоол', 'Төлөвлөсөн', 'Хийсэн', 'Гарсан', 'Өдөр']} rows={planVsMade(s, a, b).map((r) => ({ key: r.order.id, cells: [<>{r.name}<small>{r.order.meal}, {r.order.version}-р хувилбар</small></>, r.planned, r.made ?? '–', r.served ?? '–', r.order.day.slice(5).replace('-', '.')] }))} />
    }
    if (n === 2) {
      const r = normVsActual(s, a, b)
      return <>
        {r.provisional && <p className="note">Урьдчилсан: {r.missingIssue > 0 ? `${r.missingIssue} даалгаврын орц олголт бүртгэгдээгүй.` : 'хугацааны төгсгөлд тооллого хийгээгүй.'}</p>}
        <Table head={['Орц', 'Зөрүү', 'Зөрүү ₮', 'Нормоор', 'Бодит']} rows={r.lines.map((l) => ({ key: l.ingredient.id, className: (l.percent ?? 0) > 5 ? 'hot' : '', cells: [l.ingredient.name, <b>{l.percent === null ? '–' : signed(l.percent, pct(Math.abs(l.percent)))}</b>, signed(l.diffCost, money(Math.abs(l.diffCost))), quantity(l.norm, l.ingredient.unit), quantity(l.actual, l.ingredient.unit)] }))} />
        <p className="muted">Бодит = олгосон − буцаасан. ₮ зөрүүд үнийн өөрчлөлт бас орно.</p></>
    }
    if (n === 3) {
      const r = dailyCost(s, a, b)
      return r.length ? <>
        <div className="panel"><Bars label="Порцын бодит өртөг өдрөөр" line={s.settings.budgetPerPortion} lineLabel="Төсөв" data={r.map((d) => ({ key: d.day, short: d.day.slice(5).replace('-', '.'), value: d.perPortion, note: `${d.served} порц` }))} /></div>
        <Table head={['Өдөр', 'Порцод', 'Төсвөөс', 'Порц', 'Нийт']} rows={r.map((d) => { const diff = d.perPortion - s.settings.budgetPerPortion; return { key: d.day, cells: [d.day, <b>{money(d.perPortion)}</b>, <>{signed(diff, money(Math.abs(diff)))} {diff > 0 && <Tag tone="bad">! хэтэрсэн</Tag>}</>, d.served, money(d.cost)] } })} /></> : <p className="muted">Дууссан даалгавар алга.</p>
    }
    if (n === 4) return <Table head={['Шалтгаан', 'Порц', 'Өртөг']} empty="Хаягдал бүртгэгдээгүй." rows={wasteReport(s, a, b).map((r) => ({ key: r.reason, cells: [r.reason, r.portions || '–', money(r.cost)] }))} />
    if (n === 5) return <><p className="muted">Өнөөдрийн байдлаар. Огнооны сонголт хамаарахгүй.</p><Table head={['Бараа', 'Үлдэгдэл', 'Дуусах', 'Үнэлгээ']} rows={stockReport(s, today).filter((r) => r.qty > 0 || r.low).map((r) => ({ key: r.ingredient.id, cells: [<>{r.ingredient.name} {r.expired && <Tag tone="bad">! дууссан</Tag>} {r.low && <Tag tone="warn">дутуу</Tag>}</>, quantity(r.qty, r.ingredient.unit), r.expiry ?? '–', money(r.value)] }))} /></>
    if (n === 6) return <Table head={['Нийлүүлэгч', 'Хугацаандаа', 'Бүрэн', 'Чанартай', 'Захиалга']} rows={supplierReport(s, a, b).map((r) => ({ key: r.supplier.id, cells: [r.supplier.name, pct(r.onTime, 0), pct(r.complete, 0), pct(r.quality, 0), r.orders] }))} />
    if (n === 7) {
      const r = hoursReport(s, a, b)
      return <><p>Нэг хүн-цагт <b>{r.perHour === null ? '–' : r.perHour.toFixed(1)} порц</b> ({r.served} порц ÷ {r.worked} цаг)</p>
        <Table head={['Ажилтан', 'Ажилласан', 'Төлөвлөсөн', 'Бүртгээгүй ээлж']} rows={r.rows.map((x) => ({ key: x.employee.id, cells: [fullName(x.employee), `${x.worked} ц`, `${x.planned} ц`, x.missing || '–'] }))} /></>
    }
    if (n === 8) return <Table head={['Бүртгэл', 'Биелэлт', 'Хийсэн', 'Хийх ёстой']} rows={hygieneReport(s, a, b, today).map((r) => ({ key: r.name, cells: [r.name, <b>{r.due ? pct((r.done / r.due) * 100, 0) : '–'}</b>, r.done, r.due] }))} />
    return <Summary from={a} to={b} />
  }
}

function Summary({ from, to }: { from: string; to: string }) {
  const { s, today } = useStore()
  const [copied, setCopied] = useState('')
  const r = summary(s, from, to, today)
  const rows: [string, string][] = [
    ['Төлөвлөсөн / хийсэн / гарсан', `${r.planned.toLocaleString('en-US')} / ${r.made.toLocaleString('en-US')} / ${r.served.toLocaleString('en-US')} порц`],
    ['Хүнсний нийт өртөг', money(r.cost)],
    ['Порцын өртөг', r.perPortion === null ? '–' : `${money(r.perPortion)} (төсөв ${money(s.settings.budgetPerPortion)})`],
    ['Төсвөөс', r.served ? `${money(Math.abs(r.cost - r.budget))} ${r.cost > r.budget ? 'хэтэрсэн' : 'хэмнэсэн'}` : '–'],
    ['Нормоос зөрсөн', `${signed(r.normDiffCost, money(Math.abs(r.normDiffCost)))}${r.provisional ? ' (урьдчилсан)' : ''}`],
    ['Хамгийн их хэтэрсэн', r.topOver.map((l) => `${l.ingredient.name} +${money(l.diffCost)}`).join(', ') || '–'],
    ['Хаягдал', `${pct(r.wastePercent)}, ${money(r.wasteCost)}`],
    ['Нэг хүн-цагт', r.perHour === null ? '–' : `${r.perHour.toFixed(1)} порц`],
    ['Эрүүл ахуйн биелэлт', pct(r.hygienePercent, 0)],
  ]
  const text = [`Гал тогооны тайлан, ${from} – ${to} (demo)`, ...rows.map(([k, v]) => `${k}: ${v}`)].join('\n')
  return (
    <>
      <Table className="wrap" head={['Үзүүлэлт', 'Дүн']} rows={rows.map(([k, v]) => ({ key: k, cells: [k, <b>{v}</b>] }))} />
      <div className="actions"><button className="primary" onClick={() => {
        const done = (ok: boolean) => setCopied(ok ? '✓ Хуулагдлаа' : 'Хуулж чадсангүй. Хүснэгтээс сонгож хуулна уу.')
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false)); else done(false)
      }}>Чат, имэйлд хуулах</button><span role="status">{copied}</span></div>
    </>
  )
}
