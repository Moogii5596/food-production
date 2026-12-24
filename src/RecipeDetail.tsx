import { useState } from 'react'
import { costRecipe, defaultRates } from './costing'
import { ingredients } from './data'
import { money, quantity } from './format'
import type { Recipe } from './types'

const percent = (n: number) => `${Math.round(n * 100)}%`

export function RecipeDetail({ recipe }: { recipe: Recipe }) {
  const [input, setInput] = useState('200')
  const portions = Number(input)
  const valid = Number.isInteger(portions) && portions >= 1 && portions <= 10000
  const cost = costRecipe(recipe, ingredients)

  return (
    <>
      <a href="#/">← Бүх карт</a>
      <h1>{recipe.name}</h1>
      <p className="muted">
        {recipe.id} · {recipe.category} · {recipe.version}-р хувилбар · {recipe.status === 'approved' ? 'Батлагдсан' : 'Ноорог'}
      </p>
      <div className="summary">
        <div><small>Нэг порцын өртөг</small><strong>{money(cost.total)}</strong></div>
        <label><small>Порцын тоо</small>
          <input type="number" min={1} max={10000} value={input} onChange={(e) => setInput(e.target.value)} />
        </label>
        <div><small>Нийт өртөг</small><strong>{valid ? money(cost.total * portions) : '–'}</strong></div>
      </div>
      {!valid && <p role="alert" className="error">1–10,000 хооронд бүхэл тоо оруулна уу.</p>}
      <div className="scroll">
        <table>
          <thead><tr><th>Орц</th><th>Нийт авах</th><th>Цэвэр, порц</th><th>Бохир, порц</th><th>Өртөг, порц</th></tr></thead>
          <tbody>
            {cost.lines.map((l) => (
              <tr key={l.ingredient.id}>
                <td>{l.ingredient.name}</td>
                <td><b>{valid ? quantity(l.gross * portions, l.ingredient.unit) : '–'}</b></td>
                <td>{quantity(l.net, l.ingredient.unit)}</td>
                <td>{quantity(l.gross, l.ingredient.unit)}</td>
                <td>{money(l.cost)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={4}>Давс, амтлагч {percent(defaultRates.seasoning)} (жишээ)</td><td>{money(cost.seasoning)}</td></tr>
            <tr><td colSpan={4}>Үйлдвэрлэлийн хаягдал {percent(defaultRates.productionLoss)} (жишээ)</td><td>{money(cost.productionLoss)}</td></tr>
            <tr><td colSpan={4}><b>Нэг порц</b></td><td><b>{money(cost.total)}</b></td></tr>
          </tfoot>
        </table>
      </div>
      <p className="muted">«Нийт авах» хэмжээнд үйлдвэрлэлийн хаягдал ороогүй. Хийх арга, илчлэг, харшлын мэдээлэл хараахан оруулаагүй.</p>
    </>
  )
}
