import { useState } from 'react'
import { changePortions, saveMealCounts } from '../commands'
import { addDays, dayNames, dayRange, isDay, weekStart } from '../domain/dates'
import { basisText, canCount, countOf, eatenOn, forecaster } from '../domain/people'
import { meals, type Meal } from '../domain/types'
import { useRun, useStore } from '../store'
import { Err, num, Num, Tabs, Tag } from '../ui'

export const MenuTabs = ({ people }: { people?: boolean }) => <Tabs current={people ? 'menu-people' : 'menu'} items={[['menu', 'Цэс'], ['menu-people', 'Хоолны тоо']]} />
const read = (t: string) => (t.trim() ? num(t) : null)

/** Ирэх, идсэн хүний тоо; порцын санал. Порцыг систем өөрөө өөрчлөхгүй. */
export function PeoplePage({ from }: { from: string }) {
  const { s, today, userId, allow } = useStore()
  const { error, act } = useRun()
  const week = weekStart(isDay(from) ? from : today), forecast = forecaster(s, today), edit = canCount(s, userId)
  const [draft, setDraft] = useState<Record<string, { expected?: string; actual?: string }>>({})
  const rows = Object.entries(draft).flatMap(([key, d]) => {
    const [day, meal] = key.split('|') as [string, Meal], old = countOf(s, day, meal)
    const expected = d.expected === undefined ? old?.expected ?? null : read(d.expected), actual = d.actual === undefined ? old?.actual ?? null : read(d.actual)
    return expected === (old?.expected ?? null) && actual === (old?.actual ?? null) ? [] : [{ day, meal, expected, actual }]
  })
  const short = (d: string) => d.slice(5).replace('-', '.')
  return (
    <>
      <div className="head">
        <h1>Хоолны тоо {short(week)}–{short(addDays(week, 6))}</h1>
        <div className="actions pager"><a className="button" href={`#menu-people-${addDays(week, -7)}`}>← Өмнөх</a>{week !== weekStart(today) && <a className="button" href="#menu-people">Энэ 7 хоног</a>}<a className="button" href={`#menu-people-${addDays(week, 7)}`}>Дараах →</a></div>
      </div>
      <MenuTabs people />
      <p className="muted">Ирэх хүнийг урьдчилж, идсэн хүнийг хоолны дараа бичнэ. Нэг хоолтой үед идсэн тоог бичихгүй бол гарсан порцоор тооцно.</p>
      <Err>{error}</Err>
      <form onSubmit={(e) => { e.preventDefault(); act(saveMealCounts(rows), () => setDraft({})) }}>
        <div className="people">{dayRange(week, addDays(week, 6)).map((day, i) => (
          <section className={day === today ? 'panel now' : 'panel'} key={day}>
            <h2>{dayNames[i]} <small className="inline">{short(day)}{day === today && ' · өнөөдөр'}</small></h2>
            {meals.map((meal) => {
              const key = `${day}|${meal}`, old = countOf(s, day, meal), d = draft[key] ?? {}, set = (x: typeof d) => setDraft({ ...draft, [key]: { ...d, ...x } })
              const orders = s.orders.filter((o) => o.day === day && o.meal === meal && o.status !== 'cancelled'), one = orders.length === 1 ? orders[0]! : null
              const f = day >= today ? forecast(day, meal) : null, eaten = day <= today ? eatenOn(s, day, meal) : null
              const gap = f && one?.status === 'planned' && one.portions !== f.portions
              return <div className="people-row" key={meal}>
                <b>{meal}</b>
                <label><small>Ирэх</small><Num value={d.expected ?? String(old?.expected ?? '')} onChange={(v) => set({ expected: v })} disabled={!edit || day < addDays(today, -31)} /></label>
                <label><small>Идсэн</small><Num value={d.actual ?? String(old?.actual ?? '')} onChange={(v) => set({ actual: v })} placeholder={eaten && !old?.actual ? String(eaten) : ''} disabled={!edit || day > today || day < addDays(today, -31)} /></label>
                <div>{orders.length > 0 && <small>Төлөвлөсөн {orders.map((o) => o.portions).join(' + ')} порц</small>}
                  {f && <small>Санал <b>{f.portions}</b>: {basisText(f)}</small>}
                  {gap && (allow('menu', 'approve') ? <button type="button" onClick={() => act(changePortions(one.id, f.portions))}>{one.portions} → {f.portions} порц болгох</button> : <Tag tone="warn">зөрүү {f.portions - one.portions > 0 ? '+' : '−'}{Math.abs(f.portions - one.portions)}</Tag>)}</div>
              </div>
            })}
          </section>
        ))}</div>
        {edit && <div className="actions sticky"><button className="primary" disabled={!rows.length}>Хадгалах{rows.length > 0 && ` (${rows.length})`}</button></div>}
      </form>
    </>
  )
}
