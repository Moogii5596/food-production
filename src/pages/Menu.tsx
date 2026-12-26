import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { approveMenu, copyMenu, removeMenuItem, reopenMenu, saveMenuItem } from '../commands'
import { costRecipe } from '../domain/costing'
import { addDays, dayNames, dayRange, isDay, weekday, weekStart } from '../domain/dates'
import { menuOf } from '../domain/menu'
import { basisText, forecaster } from '../domain/people'
import { approvedRecipes, ingredientMap, rates } from '../domain/recipes'
import { isValidPortions, menuRequirements } from '../domain/requirements'
import { meals, type MenuItem } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { Confirm, Empty, Err, Field, Modal, Num, num, personName, Stat, Table, Tag } from '../ui'
import { MenuTabs, PeoplePage } from './People'
import { SmartMenu } from './SmartMenu'

export function MenuPage({ sub }: { sub: string }) {
  const people = sub.match(/^people(?:-(.+))?$/)
  return people ? <PeoplePage from={people[1] ?? ''} /> : <Week sub={sub} />
}

function Week({ sub }: { sub: string }) {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const week = weekStart(isDay(sub) ? sub : today)
  const m = menuOf(s, week)
  const recipes = approvedRecipes(s)
  const map = new Map(recipes.map((r) => [r.id, r]))
  const ingredients = ingredientMap(s)
  const usable = m.items.filter((i) => map.has(i.recipeId))
  const req = menuRequirements(usable, map, ingredients, rates(s.settings))
  const editing = m.status === 'draft' && allow('menu', 'edit')
  const prices = allow('norms', 'view')
  const per = req.portions ? req.totalCost / req.portions : 0
  const budget = s.settings.budgetPerPortion
  const costOf = (id: string) => { const r = map.get(id); return r ? costRecipe(r, ingredients, rates(s.settings)).total : 0 }
  const [open, setOpen] = useState<MenuItem | null>(null)
  const [smart, setSmart] = useState(false)
  const forecast = forecaster(s, today)
  const today_ = weekStart(today)
  const shown = editing ? meals : meals.filter((meal) => m.items.some((x) => x.meal === meal))
  return (
    <>
      <div className="head">
        <h1>Цэс {short(week)}–{short(addDays(week, 6))} {m.status === 'approved' ? <Tag tone="good">✓ Батлагдсан</Tag> : <Tag tone="warn">Ноорог</Tag>}</h1>
        <div className="actions pager"><a className="button" href={`#menu-${addDays(week, -7)}`}>← Өмнөх</a>{week !== today_ && <a className="button" href="#menu">Энэ 7 хоног</a>}<a className="button" href={`#menu-${addDays(week, 7)}`}>Дараах →</a></div>
      </div>
      <MenuTabs />
      {m.items.length > 0 && <div className="kpis">
        <Stat name="Нийт" value={`${req.portions.toLocaleString('en-US')} порц`} note={`${m.items.length} хоол${m.approvedBy ? ` · баталсан ${personName(s, m.approvedBy)}` : ''}`} />
        {prices && <Stat name="Порцын дундаж өртөг" value={money(per)} note={per > budget ? `төсвөөс ${money(per - budget)} хэтэрсэн` : `төсвөөс ${money(budget - per)} бага`} tone={per > budget ? 'bad' : undefined} />}
        {editing && <Stat name="Хоосон өдөр" value={dayRange(week, addDays(week, 6)).filter((d) => !m.items.some((x) => x.day === d)).length} note="7 хоногоос" />}
      </div>}
      <Err>{error}</Err>
      <div className="actions">
        {m.status === 'draft' && m.items.length > 0 && allow('menu', 'approve') && <Confirm label="Цэс батлах" className="primary" ask={`${m.items.length} хоолны даалгавар үүснэ.`} yes="Батлах" onYes={() => act(approveMenu(week))} />}
        {m.status === 'approved' && allow('menu', 'approve') && <Confirm label="Буцааж нээх" ask="Эхлээгүй даалгаврууд цуцлагдана." yes="Нээх" onYes={() => act(reopenMenu(week))} />}
        {editing && recipes.length > 0 && addDays(week, 6) >= today && <button className={m.items.length ? '' : 'primary'} onClick={() => setSmart(true)}>Цэс санал болгох</button>}
        {editing && !m.items.length && <><button onClick={() => act(copyMenu(week, 1))}>Өмнөх 7 хоногоос хуулах</button><button onClick={() => act(copyMenu(week, 3))}>21 хоногийн өмнөхөөс хуулах</button></>}
      </div>
      {m.status === 'draft' && !allow('menu', 'approve') && m.items.length > 0 && <p className="muted">Цэсийг үйлдвэрлэлийн менежер батална.</p>}
      {editing && !recipes.length && <Empty>Батлагдсан карт алга. Цэсэнд зөвхөн батлагдсан карт орно. <a href="#recipes-drafts">Ноорог картууд</a></Empty>}
      {!editing && !m.items.length ? <Empty>Энэ 7 хоногт цэс алга.</Empty> : <div className="week" style={{ '--meals': shown.length } as CSSProperties}>{dayRange(week, addDays(week, 6)).map((day, i) => (
        <section className={day === today ? 'day now' : 'day'} key={day}>
          <h2>{dayNames[i]}<small>{short(day)}{day === today && ' · өнөөдөр'}</small></h2>
          {shown.map((meal) => (
            <div className="meal" key={meal}>
              <small>{meal}</small>
              {m.items.filter((x) => x.day === day && x.meal === meal).map((item) => {
                const body = <><b>{map.get(item.recipeId)?.name ?? item.recipeId}</b><small>{item.portions} порц{prices && ` · ${money(costOf(item.recipeId))}`}</small></>
                return editing ? <button className="dish-card" key={item.id} onClick={() => setOpen(item)}>{body}</button> : <div className="dish-card" key={item.id}>{body}</div>
              })}
              {editing && recipes.length > 0 && <button className="add" aria-label={`${dayNames[i]}, ${meal}: хоол нэмэх`} onClick={() => setOpen({ id: '', day, meal, recipeId: '', portions: forecast(day, meal).portions })}>+</button>}
            </div>
          ))}
        </section>
      ))}</div>}
      {open && <Modal title={`${dayNames[weekday(open.day)]}, ${open.meal.toLowerCase()}`} onClose={() => setOpen(null)}><DishForm week={week} item={open} costOf={prices ? costOf : null} onClose={() => setOpen(null)} /></Modal>}
      {smart && <Modal title={`Цэсийн санал, ${short(week)}–${short(addDays(week, 6))}`} onClose={() => setSmart(false)}><SmartMenu week={week} onClose={() => setSmart(false)} /></Modal>}
      {req.lines.length > 0 && allow('norms', 'view') && (
        <section><h2>Нийт орцын хэрэгцээ</h2>
          <Table limit={15} head={['Орц', 'Нийт авах', 'Үнэ', 'Дүн']} rows={req.lines.map((l) => ({ key: l.ingredient.id, cells: [l.ingredient.name, <b>{quantity(l.gross, l.ingredient.unit)}</b>, money(l.ingredient.pricePerBase), money(l.cost)] }))} />
          <p className="muted">Орц {money(req.ingredientCost)}, амтлагч ба хаягдалтай {money(req.totalCost)}. Одоогийн үнээр.</p>
        </section>
      )}
    </>
  )
}

const short = (d: string) => d.slice(5).replace('-', '.')

function DishForm({ week, item, costOf, onClose }: { week: string; item: MenuItem; costOf: ((id: string) => number) | null; onClose: () => void }) {
  const { s, today } = useStore()
  const f = item.day >= today ? forecaster(s, today)(item.day, item.meal) : null
  const { error, act } = useRun()
  const [q, setQ] = useState('')
  const [recipeId, setRecipe] = useState(item.recipeId)
  const [portions, setPortions] = useState(String(item.portions))
  const recipes = approvedRecipes(s)
  const picker = useRef<HTMLDivElement>(null)
  // Сонгогдсон хоол жагсаалтын дунд харагдана
  useEffect(() => {
    // Цонх нээгдсэний дараа л хэмжээ нь мэдэгдэнэ
    const id = requestAnimationFrame(() => {
      const box = picker.current, on = box?.querySelector(':checked')?.closest('label')
      if (box && on) box.scrollTop += on.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2
    })
    return () => cancelAnimationFrame(id)
  }, [])
  const found = recipes.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(saveMenuItem(week, { ...item, id: item.id || crypto.randomUUID(), recipeId, portions: num(portions) }), onClose) }}>
      {recipes.length > 8 && <input type="search" className="wide" aria-label="Хоол хайх" placeholder="Хоол хайх" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="picker" ref={picker} role="radiogroup" aria-label="Хоол">
        {[...new Set(found.map((r) => r.category))].map((c) => <div key={c}><small>{c}</small>{found.filter((r) => r.category === c).map((r) => (
          <label key={r.id}><input type="radio" name="recipe" checked={r.id === recipeId} onChange={() => setRecipe(r.id)} /><span>{r.name}</span>{costOf && <small>{money(costOf(r.id))}</small>}</label>))}</div>)}
        {!found.length && <p className="muted">Ийм нэртэй батлагдсан карт алга.</p>}
      </div>
      <Field label="Порц"><Num value={portions} onChange={setPortions} className={isValidPortions(num(portions)) ? '' : 'bad'} /></Field>
      {f && <p className="muted">Санал: {f.portions} порц ({basisText(f)}) {num(portions) !== f.portions && <button type="button" onClick={() => setPortions(String(f.portions))}>{f.portions} болгох</button>}</p>}
      <Err>{error}</Err>
      <div className="actions"><button className="primary" disabled={!recipeId || !isValidPortions(num(portions))}>Хадгалах</button>
        {item.id && <button type="button" className="danger" onClick={() => act(removeMenuItem(week, item.id), onClose)}>Цэснээс хасах</button>}</div>
    </form>
  )
}
