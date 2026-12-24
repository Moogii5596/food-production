import { Fragment, useEffect, useState } from 'react'
import { demoMenu, ingredients, recipeById, recipes } from './data'
import { money, quantity } from './format'
import { isValidPortions, menuRequirements } from './requirements'
import { meals, type Meal, type MenuPlanItem } from './types'

const days = ['Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба', 'Ням']
const storageKey = 'food-production.menu'

function load(): MenuPlanItem[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (Array.isArray(saved)) {
      return saved.filter((i): i is MenuPlanItem =>
        typeof i?.id === 'string' && i.day in days && meals.includes(i.meal) && recipeById.has(i.recipeId) && typeof i.portions === 'number')
    }
  } catch { /* эвдэрсэн хадгалалт: demo цэсээр эхэлнэ */ }
  return demoMenu
}

export function MenuPlan() {
  const [items, setItems] = useState(load)
  const [day, setDay] = useState('')

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(items)) } catch { /* хадгалах боломжгүй хөтөч */ }
  }, [items])

  const change = (id: string, patch: Partial<MenuPlanItem>) =>
    setItems((all) => all.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  const add = (d: number, meal: Meal) =>
    setItems((all) => [...all, { id: crypto.randomUUID(), day: d, meal, recipeId: recipes[0]!.id, portions: 200 }])

  const selected = items.filter((i) => day === '' || i.day === Number(day))
  const valid = selected.every((i) => isValidPortions(i.portions))
  const needs = valid ? menuRequirements(selected, recipeById, ingredients) : null

  return (
    <>
      <div className="head">
        <h1>7 хоногийн цэс</h1>
        <button onClick={() => { if (confirm('Таны өөрчлөлт устаж, demo цэс буцаж ирнэ. Үргэлжлүүлэх үү?')) setItems(demoMenu) }}>
          Demo цэс рүү буцаах
        </button>
      </div>
      <p className="muted">Жишээ: зохиомол 200 хүний кемп. Өөрчлөлт зөвхөн энэ хөтчид хадгалагдана.</p>

      {days.map((name, d) => (
        <section className="day" key={name}>
          <h2>{name}</h2>
          {meals.map((meal) => (
            <div className="meal" key={meal}>
              <span>{meal}</span>
              <div>
                {items.filter((i) => i.day === d && i.meal === meal).map((i) => (
                  <div className="dish" key={i.id}>
                    <select aria-label={`${name}, ${meal}: хоол`} value={i.recipeId} onChange={(e) => change(i.id, { recipeId: e.target.value })}>
                      {recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                    <input type="number" min={1} max={10000} aria-label={`${name}, ${meal}: порц`} aria-invalid={!isValidPortions(i.portions)}
                      value={i.portions || ''} onChange={(e) => change(i.id, { portions: Number(e.target.value) })} />
                    <button aria-label={`${name}, ${meal}: хоол хасах`} onClick={() => setItems((all) => all.filter((x) => x.id !== i.id))}>✕</button>
                  </div>
                ))}
                <button aria-label={`${name}, ${meal}: хоол нэмэх`} onClick={() => add(d, meal)}>+ Хоол</button>
              </div>
            </div>
          ))}
        </section>
      ))}

      <div className="head needs">
        <h1>Орцын хэрэгцээ</h1>
        <select aria-label="Өдөр" value={day} onChange={(e) => setDay(e.target.value)}>
          <option value="">Бүтэн 7 хоног</option>
          {days.map((n, d) => <option key={n} value={d}>{n}</option>)}
        </select>
      </div>
      {!needs && <p role="alert" className="error">Порцын тоо буруу мөр байна. 1–10,000 хооронд бүхэл тоо оруулна уу.</p>}
      {needs && needs.lines.length === 0 && <p>Энэ хугацаанд хоол алга.</p>}
      {needs && needs.lines.length > 0 && (
        <>
          <div className="summary">
            <div><small>Нийт порц</small><strong>{needs.portions.toLocaleString('en-US')}</strong></div>
            <div><small>Нийт өртөг</small><strong>{money(needs.totalCost)}</strong></div>
            <div><small>Порцын дундаж</small><strong>{money(needs.totalCost / needs.portions)}</strong></div>
          </div>
          <div className="scroll">
            <table>
              <thead><tr><th>Орц</th><th>Нийт авах</th><th>Өртөг</th></tr></thead>
              <tbody>
                {needs.lines.map((l, n) => (
                  <Fragment key={l.ingredient.id}>
                    {l.ingredient.group !== needs.lines[n - 1]?.ingredient.group && <tr className="group"><td colSpan={3}>{l.ingredient.group}</td></tr>}
                    <tr><td>{l.ingredient.name}</td><td><b>{quantity(l.gross, l.ingredient.unit)}</b></td><td>{money(l.cost)}</td></tr>
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={2}>Давс, амтлагч, үйлдвэрлэлийн хаягдал (жишээ хувь)</td><td>{money(needs.totalCost - needs.ingredientCost)}</td></tr>
                <tr><td colSpan={2}><b>Нийт</b></td><td><b>{money(needs.totalCost)}</b></td></tr>
              </tfoot>
            </table>
          </div>
          <p className="muted">«Нийт авах» хэмжээнд үйлдвэрлэлийн хаягдал, агуулахын үлдэгдэл тооцоогүй.</p>
        </>
      )}
    </>
  )
}
