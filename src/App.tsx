import { useEffect, useState, type ReactNode } from 'react'
import { brand } from './brand'
import { modules, type Module } from './domain/access'
import { HomePage } from './pages/Home'
import { HygienePages } from './pages/Hygiene'
import { MenuPage } from './pages/Menu'
import { ProductionPages } from './pages/Production'
import { RecipePages } from './pages/Recipes'
import { ReportsPage } from './pages/Reports'
import { SetupPage } from './pages/Setup'
import { StaffPages } from './pages/Staff'
import { StockPages } from './pages/Stock'
import { useStore } from './store'
import { personName } from './ui'

/** Хаяг: `#хэсэг-дэд`. Зөвхөн энгийн үсэг, тоо, зураас. */
const pages: Record<string, { name: string; module?: Module; show: (sub: string) => ReactNode }> = {
  home: { name: 'Самбар', show: () => <HomePage /> },
  menu: { name: 'Цэс', module: 'menu', show: (sub) => <MenuPage key={sub} sub={sub} /> },
  production: { name: 'Үйлдвэрлэл', module: 'production', show: (sub) => <ProductionPages sub={sub} /> },
  stock: { name: 'Агуулах', module: 'stock', show: (sub) => <StockPages sub={sub} /> },
  recipes: { name: 'Тех карт', module: 'recipes', show: (sub) => <RecipePages sub={sub} /> },
  norms: { name: 'Орцын норм', module: 'norms', show: (sub) => <RecipePages norms sub={sub} /> },
  hygiene: { name: 'Эрүүл ахуй', module: 'hygiene', show: (sub) => <HygienePages sub={sub} /> },
  staff: { name: 'Ажилтан', module: 'staff', show: (sub) => <StaffPages sub={sub} /> },
  reports: { name: 'Тайлан', module: 'reports', show: () => <ReportsPage /> },
  setup: { name: 'Тохиргоо', module: 'staff', show: () => <SetupPage /> },
}
const readRoute = () => {
  const [, page = 'home', sub = ''] = location.hash.match(/^#([a-z]+)(?:-(.+))?$/) ?? []
  return { page: page in pages ? page : 'home', sub }
}

export function App() {
  const { s, userId, setUser, allow, saved, online } = useStore()
  const [{ page, sub }, setRoute] = useState(readRoute)
  useEffect(() => {
    const onChange = () => { setRoute(readRoute()); window.scrollTo(0, 0) }
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])
  // Утсан дээр сонгосон цэс харагдах байрлалд
  useEffect(() => { document.querySelectorAll('.menu [aria-current], .tabs [aria-current]').forEach((e) => e.scrollIntoView({ block: 'nearest', inline: 'center' })) }, [page, sub])

  const current = pages[page]!
  const allowed = !current.module || allow(current.module, 'view')
  const people = s.employees.filter((e) => e.status === 'ACTIVE')
  return (
    <div className="app">
      <header>
        <a className="logo" href="#home"><b>{brand.name}</b></a>
        {online ? <div className="who"><small>{s.positions.find((p) => p.id === s.employees.find((e) => e.id === userId)?.positionId)?.name}</small>
          <b>{personName(s, userId)}</b> <button onClick={online.signOut}>Гарах</button></div>
        : <label className="who"><small>Хэн болж үзэх</small>
          <select id="who" value={userId} onChange={(e) => setUser(e.target.value)}>
            {s.positions.map((p) => {
              const list = people.filter((e) => e.positionId === p.id)
              return list.length > 0 && <optgroup key={p.id} label={p.name}>{list.map((e) => <option key={e.id} value={e.id}>{e.firstName}</option>)}</optgroup>
            })}
          </select>
        </label>}
        <nav className="menu" aria-label="Үндсэн цэс">
          {Object.entries(pages).filter(([, p]) => !p.module || allow(p.module, 'view'))
            .map(([key, p]) => <a key={key} href={`#${key}`} aria-current={page === key ? 'page' : undefined}>{p.name}</a>)}
        </nav>
      </header>
      <main>
        {online?.notice && <p role="status" className="error">{online.notice}</p>}
        {!online && <p className="demo">Demo: жор, үнэ, ажилтан, бүртгэл бүгд зохиомол. Бодит гал тогоонд бүү хэрэглэ.{import.meta.env.VITE_SUPABASE_URL && <> <a href="./">Нэвтрэх</a></>}</p>}
        {!saved && <p role="alert" className="error">Хөтчид хадгалж чадсангүй. Хуудсыг хаавал өөрчлөлт алга болно.</p>}
        {allowed ? current.show(sub)
          : <div className="panel"><h1>Эрхгүй</h1><p>Энэ албан тушаал «{modules[current.module!]}» хэсгийг үзэхгүй.{!online && ' Дээрээс өөр хүн сонгоно уу.'}</p></div>}
      </main>
    </div>
  )
}
