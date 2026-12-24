import { useState } from 'react'
import { approveMenu, copyMenu, removeMenuItem, reopenMenu, saveMenuItem } from '../commands'
import { costRecipe } from '../domain/costing'
import { addDays, dayNames, dayRange, isDay, weekStart } from '../domain/dates'
import { menuOf } from '../domain/menu'
import { approvedRecipe, approvedRecipes, ingredientMap, rates } from '../domain/recipes'
import { isValidPortions, menuRequirements } from '../domain/requirements'
import { meals, type MenuItem } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { Confirm, Err, Num, num, personName, Table, Tag } from '../ui'

export function MenuPage({ sub }: { sub: string }) {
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
  const categories = [...new Set(recipes.map((r) => r.category))]
  return (
    <>
      <div className="head">
        <h1>Цэс {week.slice(5).replace('-', '.')}–{addDays(week, 6).slice(5).replace('-', '.')}</h1>
        <div className="actions"><a className="button" href={`#menu-${addDays(week, -7)}`}>← Өмнөх</a><a className="button" href={`#menu-${addDays(week, 7)}`}>Дараах →</a></div>
      </div>
      <div className="kpis three">
        <div><small>Төлөв</small><strong>{m.status === 'approved' ? 'Батлагдсан' : 'Ноорог'}</strong><small>{m.approvedBy ? personName(s, m.approvedBy) : 'даалгавар үүсээгүй'}</small></div>
        <div><small>Нийт</small><strong>{req.portions.toLocaleString('en-US')} порц</strong><small>{m.items.length} хоол</small></div>
        {prices && <div><small>Порцын дундаж</small><strong>{money(per)}</strong><small>төсөв {money(budget)} {per > budget ? <Tag tone="bad">! хэтэрсэн</Tag> : <Tag tone="good">✓ багтсан</Tag>}</small></div>}
      </div>
      <Err>{error}</Err>
      <div className="actions">
        {m.status === 'draft' && m.items.length > 0 && allow('menu', 'approve') && <Confirm label="Цэс батлах" className="primary" ask={`${m.items.length} хоолны даалгавар үүснэ.`} yes="Батлах" onYes={() => act(approveMenu(week))} />}
        {m.status === 'approved' && allow('menu', 'approve') && <Confirm label="Буцааж нээх" ask="Эхлээгүй даалгаврууд цуцлагдана." yes="Нээх" onYes={() => act(reopenMenu(week))} />}
        {editing && !m.items.length && <><button onClick={() => act(copyMenu(week, 1))}>Өмнөх 7 хоногоос хуулах</button><button onClick={() => act(copyMenu(week, 3))}>21 хоногийн өмнөхөөс хуулах</button></>}
      </div>
      {m.status === 'draft' && !allow('menu', 'approve') && m.items.length > 0 && <p className="muted">Цэсийг үйлдвэрлэлийн менежер батална.</p>}
      {dayRange(week, addDays(week, 6)).map((day, i) => (
        <section className="day" key={day}>
          <h2>{dayNames[i]} <small className="inline">{day.slice(5).replace('-', '.')}{day === today && ', өнөөдөр'}</small></h2>
          {meals.map((meal) => {
            const items = m.items.filter((x) => x.day === day && x.meal === meal)
            if (!editing && !items.length) return null
            return (
              <div className="meal" key={meal}>
                <span>{meal}</span>
                <div>
                  {items.map((item) => editing
                    ? <div className="dish" key={item.id}>
                        <select aria-label={`${dayNames[i]} ${meal}: хоол`} value={item.recipeId} onChange={(e) => act(saveMenuItem(week, { ...item, recipeId: e.target.value }))}>
                          {categories.map((c) => <optgroup key={c} label={c}>{recipes.filter((r) => r.category === c).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>)}
                        </select>
                        <Portions item={item} onSave={(portions) => act(saveMenuItem(week, { ...item, portions }))} />
                        <button aria-label={`${approvedRecipe(s, item.recipeId)?.name ?? 'Хоол'} хасах`} onClick={() => act(removeMenuItem(week, item.id))}>×</button>
                      </div>
                    : <p className="line" key={item.id}><span>{map.get(item.recipeId)?.name ?? item.recipeId}</span><span>{item.portions} порц{prices && ` · ${money(costOf(item.recipeId))}`}</span></p>)}
                  {editing && recipes[0] && <button className="add" onClick={() => act(saveMenuItem(week, { id: crypto.randomUUID(), day, meal, recipeId: recipes[0]!.id, portions: s.settings.headcount }))}>+ {meal}</button>}
                </div>
              </div>
            )
          })}
          {!editing && !m.items.some((x) => x.day === day) && <p className="muted">Хоол алга.</p>}
        </section>
      ))}
      {req.lines.length > 0 && allow('norms', 'view') && (
        <section><h2>Нийт орцын хэрэгцээ</h2>
          <Table head={['Орц', 'Нийт авах', 'Үнэ', 'Дүн']} rows={req.lines.map((l) => ({ key: l.ingredient.id, cells: [l.ingredient.name, <b>{quantity(l.gross, l.ingredient.unit)}</b>, money(l.ingredient.pricePerBase), money(l.cost)] }))} />
          <p className="muted">Орц {money(req.ingredientCost)}, амтлагч ба хаягдалтай {money(req.totalCost)}. Одоогийн үнээр.</p>
        </section>
      )}
    </>
  )
}

function Portions({ item, onSave }: { item: MenuItem; onSave: (n: number) => void }) {
  const [text, setText] = useState(String(item.portions))
  const change = (v: string) => { setText(v); if (isValidPortions(num(v))) onSave(num(v)) }
  return <Num label="Порц" value={text} onChange={change} className={isValidPortions(num(text)) ? '' : 'bad'} />
}
