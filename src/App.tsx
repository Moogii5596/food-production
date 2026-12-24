import { useEffect, useState } from 'react'
import { brand } from './brand'
import { recipes } from './data'
import { RecipeDetail } from './RecipeDetail'
import { RecipeList } from './RecipeList'

const readId = () => location.hash.match(/^#\/recipes\/(.+)$/)?.[1]

export function App() {
  const [id, setId] = useState(readId)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')

  useEffect(() => {
    const onChange = () => { setId(readId()); window.scrollTo(0, 0) }
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])

  const recipe = recipes.find((r) => r.id === id)
  return (
    <>
      <header><a href="#/"><b>{brand.name}</b> <span>{brand.tagline}</span></a></header>
      <p className="demo">Demo: жор, үнэ бүгд жишээ. Бодит гал тогоонд бүү хэрэглэ.</p>
      <main>
        {recipe ? <RecipeDetail key={recipe.id} recipe={recipe} />
          : id ? <p>«{id}» карт олдсонгүй. <a href="#/">Жагсаалт руу буцах</a></p>
          : <RecipeList {...{ query, setQuery, category, setCategory }} />}
      </main>
    </>
  )
}
