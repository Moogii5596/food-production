import { useMemo, useState } from 'react'
import { fillMenu } from '../commands'
import { dayNames, weekday } from '../domain/dates'
import { RuleError } from '../domain/errors'
import { planMenu } from '../domain/planner'
import { meals, type Meal } from '../domain/types'
import { money } from '../format'
import { useRun, useStore } from '../store'
import { Empty, Err } from '../ui'

/** Хоосон нүднүүдийн санал. Сонгосон нь ноорогт орно; батлах нь тусдаа алхам. */
export function SmartMenu({ week, onClose }: { week: string; onClose: () => void }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const [wanted, setWanted] = useState<Meal[]>(() => { const used = meals.filter((m) => s.orders.some((o) => o.meal === m && o.status !== 'cancelled')); return used.length ? used : [...meals] })
  const [off, setOff] = useState<string[]>([])
  const plan = useMemo(() => { try { return planMenu(s, week, wanted, today) } catch (e) { if (e instanceof RuleError) return e.message; throw e } }, [s, week, wanted, today])
  const prices = allow('norms', 'view'), name = (id: string) => s.recipes.find((r) => r.id === id && r.status === 'approved')?.name
  if (typeof plan === 'string') return <Err>{plan}</Err>
  const key = (r: { day: string; meal: string }) => `${r.day}|${r.meal}`, chosen = plan.rows.filter((r) => !off.includes(key(r)))
  const portions = chosen.reduce((n, r) => n + r.portions, 0), per = portions ? chosen.reduce((n, r) => n + r.cost * r.portions, 0) / portions : 0
  return (
    <>
      <p className="muted">Хоосон нүдэнд хоол санал болгоно: дуусах дөхсөн, нөөцөд байгаа бараа, давталт{prices ? ', төсөв' : ''}. Таарахгүйг нь чагтнаас хасна, дараа нь цэс дээр сольж болно.</p>
      <div className="filters" role="group" aria-label="Хоолны цаг">{meals.map((m) => <label className="check" key={m}><input type="checkbox" checked={wanted.includes(m)} onChange={() => setWanted(meals.filter((x) => (x === m ? !wanted.includes(m) : wanted.includes(x))))} />{m}</label>)}</div>
      {prices && portions > 0 && <p className={per > s.settings.budgetPerPortion ? 'note' : 'ok'}>Дундаж <b>{money(per)}</b>, төсөв {money(s.settings.budgetPerPortion)}{per > s.settings.budgetPerPortion && '. Батлагдсан картуудаар төсөвт багтсангүй'}</p>}
      {!plan.rows.length && <Empty>Хоосон нүд алга.</Empty>}
      <ul className="list">{plan.rows.map((r) => <li key={key(r)}><label className="check"><input type="checkbox" checked={!off.includes(key(r))} onChange={() => setOff(off.includes(key(r)) ? off.filter((x) => x !== key(r)) : [...off, key(r)])} />
        <span><b>{name(r.recipeId)}</b><small>{dayNames[weekday(r.day)]}, {r.meal.toLowerCase()} · {r.portions} порц{prices && ` · ${money(r.cost)}`}</small><small>{r.reasons.join(' · ')}</small></span></label></li>)}</ul>
      <Err>{error}</Err>
      <div className="actions sticky"><button className="primary" disabled={!chosen.length} onClick={() => act(fillMenu(week, chosen.map(({ day, meal, recipeId, portions: n }) => ({ id: crypto.randomUUID(), day, meal, recipeId, portions: n }))), onClose)}>Цэсэнд оруулах ({chosen.length})</button></div>
    </>
  )
}
