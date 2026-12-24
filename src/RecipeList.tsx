import { costRecipe } from './costing'
import { ingredients, recipes } from './data'
import { money } from './format'

const rows = recipes.map((recipe) => ({ recipe, cost: costRecipe(recipe, ingredients).total }))
const categories = [...new Set(recipes.map((r) => r.category))]

interface Props {
  query: string
  setQuery: (v: string) => void
  category: string
  setCategory: (v: string) => void
}

export function RecipeList({ query, setQuery, category, setCategory }: Props) {
  const q = query.trim().toLowerCase()
  const shown = rows.filter(({ recipe: r }) =>
    (!category || r.category === category) && `${r.id} ${r.name}`.toLowerCase().includes(q))

  return (
    <>
      <h1>Тех карт</h1>
      <div className="filters">
        <input type="search" aria-label="Хайх" placeholder="Нэр, кодоор хайх" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Төрөл" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Бүх төрөл</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <p className="muted">{shown.length} карт</p>
      <ul className="cards">
        {shown.map(({ recipe: r, cost }) => (
          <li key={r.id}>
            <a href={`#/recipes/${r.id}`}>
              <span><b>{r.name}</b><small>{r.id} · {r.category}</small></span>
              <strong>{money(cost)}</strong>
            </a>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p>Тохирох карт алга.</p>}
    </>
  )
}
