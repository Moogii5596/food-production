import { addDays, weekday, weekStart, dayNames } from '../domain/dates'
import { recipeOf } from '../domain/production'
import { alerts, dailyCost, sortOrders, stockReport, summary } from '../domain/reports'
import { shiftKinds } from '../domain/types'
import { Bars } from '../chart'
import { money } from '../format'
import { useStore } from '../store'
import { personName, Tag } from '../ui'
import { orderTag } from './Production'

export function HomePage() {
  const { s, today, userId, allow } = useStore()
  const from = addDays(today, -13)
  const sum = summary(s, addDays(today, -6), today, today)
  const days = dailyCost(s, from, today)
  const list = alerts(s, today).filter((a) => allow(a.module, 'view'))
  const high = list.filter((a) => a.level === 'high').length
  const orders = sortOrders(s.orders.filter((o) => o.day === today && o.status !== 'cancelled'))
  const portions = orders.reduce((n, o) => n + o.portions, 0)
  const waiting = s.recipes.filter((r) => r.status === 'draft').length + s.purchases.filter((p) => p.status === 'draft').length
    + s.menus.filter((m) => m.status === 'draft' && m.items.length && m.weekStart >= weekStart(today)).length
  const shifts = s.shifts.filter((x) => x.employeeId === userId && x.day >= today && x.day < addDays(today, 7)).sort((a, b) => a.day.localeCompare(b.day))
  const money_ = allow('norms', 'view')
  const kpis: [string, string, string, string?][] = [
    ['Өнөөдөр хийх', `${portions} порц`, `${orders.filter((o) => o.status === 'done').length} / ${orders.length} даалгавар дууссан`, '#production'],
    ...(money_ ? [['Порцын өртөг, 7 хоног', sum.perPortion ? money(sum.perPortion) : '–', `төсөв ${money(s.settings.budgetPerPortion)}`, '#reports'] as [string, string, string, string]] : []),
    ['Хаягдал, 7 хоног', sum.wastePercent === null ? '–' : `${sum.wastePercent.toFixed(1)}%`, money_ ? money(sum.wasteCost) : `${sum.made - sum.served} порц`, '#reports'],
    ['Эрүүл ахуйн биелэлт', sum.hygienePercent === null ? '–' : `${sum.hygienePercent.toFixed(0)}%`, 'сүүлийн 7 хоног', '#hygiene'],
    ['Дутагдах бараа', String(stockReport(s, today).filter((r) => r.low).length), 'доод үлдэгдлээс бага', '#stock-purchases'],
    ['Батлуулах', String(waiting), 'карт, цэс, захиалга', '#home'],
  ]
  return (
    <>
      <h1>{dayNames[weekday(today)]}, {today}</h1>
      <div className="kpis">{kpis.map(([name, value, note]) => <div key={name}><small>{name}</small><strong>{value}</strong><small>{note}</small></div>)}</div>
      <div className="split">
        <section>
          <h2>Анхаарах зүйлс <small className="inline">{high} яаралтай, нийт {list.length}</small></h2>
          {list.length === 0 && <p className="muted">Анхаарах зүйл алга.</p>}
          <ul className="alerts">{list.map((a) => <li key={a.text}><a href={a.href}><Tag tone={a.level === 'high' ? 'bad' : 'warn'}>{a.level === 'high' ? '! Яаралтай' : 'Анхаар'}</Tag><span>{a.text}</span></a></li>)}</ul>
        </section>
        <section>
          <h2>Өнөөдрийн даалгавар</h2>
          {orders.length === 0 && <p className="muted">Өнөөдөр батлагдсан цэс алга.</p>}
          <ul className="list">{orders.map((o) => (
            <li key={o.id}><a href={`#production-${o.id}`}><span><b>{recipeOf(s, o).name}</b><small>{o.meal} · {o.portions} порц · {o.assigneeId ? personName(s, o.assigneeId) : 'хариуцагчгүй'}</small></span>{orderTag(o)}</a></li>
          ))}</ul>
  {money_ && days.length > 0 && (
            <><h2>Порцын бодит өртөг, өдрөөр</h2>
              <div className="panel"><Bars label="Порцын бодит өртөг өдрөөр, төсвийн шугамтай" line={s.settings.budgetPerPortion} lineLabel="Төсөв" data={days.map((d) => ({ key: d.day, short: d.day.slice(5).replace('-', '.'), value: d.perPortion, note: `${d.served} порц` }))} /></div>
            </>
          )}
          {shifts.length > 0 && <><h2>Миний ээлж</h2><p>{shifts.map((x) => `${dayNames[weekday(x.day)]} ${shiftKinds[x.kind].time}`).join(' · ')}</p></>}
        </section>
      </div>
    </>
  )
}
