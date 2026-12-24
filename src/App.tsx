import { useEffect, useState } from 'react'
import { brand } from './brand'
import { recipeById } from './data'
import { MenuPlan } from './MenuPlan'
import { RecipeDetail } from './RecipeDetail'
import { RecipeList } from './RecipeList'
import { StaffPages } from './staff/StaffPages'

const readRoute = () => ({
  menu: location.hash === '#/menu',
  staff: location.hash.match(/^#\/staff(?:\/(.+))?$/),
  id: location.hash.match(/^#\/recipes\/(.+)$/)?.[1],
})

export function App() {
  const [{ menu, staff, id }, setRoute] = useState(readRoute)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')

  useEffect(() => {
    const onChange = () => { setRoute(readRoute()); window.scrollTo(0, 0) }
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])

  const recipe = id ? recipeById.get(id) : undefined
  return (
    <>
      <header>
        <a href="#/"><b>{brand.name}</b> <span>{brand.tagline}</span></a>
        <nav>
          <a href="#/" aria-current={menu || staff ? undefined : 'page'}>Тех карт</a>
          <a href="#/menu" aria-current={menu ? 'page' : undefined}>Цэс</a>
          <a href="#/staff" aria-current={staff ? 'page' : undefined}>Ажилтан</a>
        </nav>
      </header>
      <p className="demo">Demo: жор, үнэ, ажилтан бүгд жишээ. Бодит гал тогоонд бүү хэрэглэ.</p>
      <main>
        {menu ? <MenuPlan />
          : staff ? <StaffPages path={staff[1] ?? ''} />
          : recipe ? <RecipeDetail key={recipe.id} recipe={recipe} />
          : id ? <p>«{id}» карт олдсонгүй. <a href="#/">Жагсаалт руу буцах</a></p>
          : <RecipeList {...{ query, setQuery, category, setCategory }} />}
      </main>
    </>
  )
}
