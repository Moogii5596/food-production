import { useState } from 'react'
import { addDays, weekday, weekStart, dayNames } from '../domain/dates'
import { activeDay } from '../domain/kitchenDay'
import { recipeOf } from '../domain/production'
import { causes, costChange, type Cause } from '../domain/costChange'
import { alerts, dailyCost, pageOf, sortOrders, stockReport, summary } from '../domain/reports'
import { meals, shiftKinds } from '../domain/types'
import { Bars } from '../chart'
import { money } from '../format'
import { Icon, type IconName } from '../icons'
import { useStore } from '../store'
import { seesDishes } from '../sync'
import { Empty, Meter, personName, Stat } from '../ui'
import { orderTag } from './Production'

const firstAlerts = 6
/** Тайлан хардаг хүнд «Одоо»-ийн доор, бусдад тусдаа «Самбар» */
export function Dashboard({ alone }: { alone?: boolean }) {
  const { s, today, userId, allow } = useStore()
  const [all, setAll] = useState(false)
  const from = addDays(today, -13)
  const sum = summary(s, addDays(today, -6), today, today)
  const days = dailyCost(s, from, today).filter((d) => d.perPortion !== null)
  const list = alerts(s, today).filter((a) => allow(a.module, 'view'))
  const high = list.filter((a) => a.level === 'high').length
  const orders = sortOrders(s.orders.filter((o) => o.day === today && o.status !== 'cancelled'))
  const finished = orders.filter((o) => o.status === 'done').length
  const draftMenu = s.menus.find((m) => m.status === 'draft' && m.items.length && m.weekStart >= weekStart(today))
  const waiting: [number, string][] = [
    [allow('menu', 'approve') && draftMenu ? 1 : 0, `#menu-${draftMenu?.weekStart}`],
    [allow('stock', 'approve') ? s.purchases.filter((p) => p.status === 'draft').length : 0, '#stock-purchases'],
    [allow('recipes', 'approve') ? s.recipes.filter((r) => r.status === 'draft').length : 0, '#recipes-drafts'],
  ]
  const waits = waiting.reduce((n, [k]) => n + k, 0)
  const shifts = s.shifts.filter((x) => x.employeeId === userId && x.day >= today && x.day < addDays(today, 7)).sort((a, b) => a.day.localeCompare(b.day))
  const prices = allow('norms', 'view'), dishes = seesDishes(s, userId)
  const why = prices ? costChange(s, addDays(today, -6), today) : null
  const main = why && Math.abs(why.diff) >= why.before * 0.02 ? (Object.keys(causes) as Cause[]).filter((c) => why.effect[c] * why.diff > 0).sort((a, b) => Math.abs(why.effect[b]) - Math.abs(why.effect[a]))[0] : null
  const low = stockReport(s, today).filter((r) => r.low).length
  const opened = activeDay(s)
  const actions: [boolean, IconName, string, string][] = [
    [allow('production', 'edit'), 'production', 'Үйлдвэрлэл', '#production'],
    [allow('stock', 'edit') && !allow('production', 'edit'), 'stock', 'Гал тогоонд олгох', '#stock-give'],
    [allow('production', 'edit'), 'kitchen', opened ? 'Ээлж, хаалт' : 'Өдрийн нээлт', '#kitchen'],
    [allow('hygiene', 'edit'), 'hygiene', 'Эрүүл ахуй, өнөөдөр', '#hygiene'],
    [allow('menu', 'edit'), 'menu', 'Ирэх 7 хоногийн цэс', `#menu-${addDays(weekStart(today), 7)}`],
    [allow('facility', 'view'), 'facility', 'Эвдрэл мэдээлэх', '#facility-report'],
  ]
  return (
    <>
      {alone ? <h1>Самбар <small className="inline">{today.replaceAll('-', '.')}</small></h1> : <h2>Самбар</h2>}
      <nav className="quick" aria-label="Түргэн үйлдэл">{actions.filter(([ok]) => ok).map(([, icon, name, href]) => <a key={href} href={href}><Icon name={icon} />{name}</a>)}</nav>
      <div className="kpis">
        {waits > 0 && <Stat name="Таныг хүлээж байна" value={waits} note="батлах зүйл" href={waiting.find(([k]) => k)![1]} tone="warn" />}
        {prices && <Stat name="Порцын өртөг, 7 хоног" value={sum.perPortion ? money(sum.perPortion) : '–'} note={`төсөв ${money(s.settings.budgetPerPortion)}`} href={allow('reports', 'view') ? '#reports' : undefined} tone={sum.perPortion && sum.perPortion > s.settings.budgetPerPortion ? 'bad' : undefined} />}
        {dishes && <Stat name="Хаягдал, 7 хоног" value={sum.wastePercent === null ? '–' : `${sum.wastePercent.toFixed(1)}%`} note={prices ? money(sum.wasteCost) : `${sum.made - sum.served} порц`} />}
        <Stat name="Эрүүл ахуй, 7 хоног" value={sum.hygienePercent === null ? '–' : `${sum.hygienePercent.toFixed(0)}%`} note="бүртгэлийн биелэлт" href={allow('hygiene', 'view') ? '#hygiene' : undefined} />
        {allow('stock', 'view') && <Stat name="Дутагдах бараа" value={low} note="доод үлдэгдлээс бага" href="#stock-purchases" tone={low ? 'warn' : undefined} />}
      </div>
      <div className="split">
        {dishes && <section>
          <div className="head"><h2>Өнөөдрийн үйлдвэрлэл</h2>{orders.length > 0 && <span className="muted">{finished} / {orders.length} дууссан</span>}</div>
          {orders.length > 0 && <Meter percent={(finished / orders.length) * 100} />}
          {orders.length === 0 && <Empty>Өнөөдөр батлагдсан цэс алга. {allow('menu', 'view') && <a href="#menu">Цэс нээх</a>}</Empty>}
          {meals.map((meal) => { const mine = orders.filter((o) => o.meal === meal); return mine.length > 0 && <div key={meal}><h3>{meal}</h3><ul className="list">{mine.map((o) => (
            <li key={o.id}><a href={`#production-${o.id}`}><span><b>{recipeOf(s, o).name}</b><small>{o.portions} порц · {o.assigneeId ? personName(s, o.assigneeId) : 'хариуцагчгүй'}</small></span>{orderTag(o)}</a></li>
          ))}</ul></div> })}
          {prices && days.length > 0 && (
            <><h2>Порцын өртөг, өдрөөр</h2>
              <div className="panel"><Bars label="Порцын бодит өртөг өдрөөр, төсвийн шугамтай" line={s.settings.budgetPerPortion} lineLabel="Төсөв" data={days.flatMap((d) => (d.perPortion === null ? [] : [{ key: d.day, short: d.day.slice(5).replace('-', '.'), value: d.perPortion, note: `${d.served} порц` }]))} /></div>
              {why && main && <p>Өмнөх 7 хоногоос порцод <b>{why.diff > 0 ? '+' : '−'}{money(Math.abs(why.diff))}</b>. Гол шалтгаан: {causes[main].toLowerCase()}{main === 'price' && why.goods[0] && ` (${why.goods[0].ingredient.name})`}. {allow('reports', 'view') && <a href="#reports">Тайлан</a>}</p>}
            </>
          )}
        </section>}
        <section>
          <div className="head"><h2>Анхаарах зүйлс</h2>{high > 0 && <span className="muted">{high} яаралтай</span>}</div>
          {list.length === 0 && <Empty>Анхаарах зүйл алга.</Empty>}
          <ul className="list alerts">{(all ? list : list.slice(0, firstAlerts)).map((a) => <li key={a.text} className={a.level}><a href={a.href}><Icon name={pageOf(a.href) as IconName} /><span>{a.level === 'high' && <span className="sr">Яаралтай: </span>}{a.text}</span></a></li>)}</ul>
          {list.length > firstAlerts && <p><button onClick={() => setAll(!all)}>{all ? 'Хураах' : `Бүгдийг үзэх (${list.length})`}</button></p>}
          {shifts.length > 0 && <><h2>Миний ээлж</h2><ul className="list">{shifts.map((x) => <li key={x.id}><div><b>{x.day === today ? 'Өнөөдөр' : dayNames[weekday(x.day)]}</b><span>{shiftKinds[x.kind].time}</span></div></li>)}</ul></>}
        </section>
      </div>
    </>
  )
}
