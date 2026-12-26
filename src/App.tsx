import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { brand } from './brand'
import { modules, type Module } from './domain/access'
import { alerts, pageOf } from './domain/reports'
import { Icon, type IconName } from './icons'
import { FacilityPages } from './pages/Facility'
import { Dashboard } from './pages/Home'
import { HygienePages } from './pages/Hygiene'
import { KitchenPages } from './pages/Kitchen'
import { OfflinePage, PushButton, QueueBar } from './pages/Offline'
import { MenuPage } from './pages/Menu'
import { BackBar, forgetJob, NowPage } from './pages/Now'
import { ProductionPages } from './pages/Production'
import { RecipePages } from './pages/Recipes'
import { ReportsPage } from './pages/Reports'
import { SetupPage } from './pages/Setup'
import { StaffPages } from './pages/Staff'
import { StockPages } from './pages/Stock'
import { TaskPages } from './pages/Tasks'
import { practiceLink, practicePosition } from './practice'
import { savedEvent, useStore } from './store'
import { Modal, personName } from './ui'

const groups = ['Өдөр тутам', 'Лавлах', 'Удирдлага'] as const
/** Хаяг: `#хэсэг-дэд`. Зөвхөн энгийн үсэг, тоо, зураас. */
type PageKey = Exclude<IconName, 'more' | 'close'>
const pages: Record<PageKey, { name: string; group: (typeof groups)[number]; module?: Module; hide?: Module; show: (sub: string) => ReactNode }> = {
  home: { name: 'Одоо', group: 'Өдөр тутам', show: () => <NowPage /> },
  menu: { name: 'Цэс', group: 'Өдөр тутам', module: 'menu', show: (sub) => <MenuPage key={sub} sub={sub} /> },
  production: { name: 'Үйлдвэрлэл', group: 'Өдөр тутам', module: 'production', show: (sub) => <ProductionPages sub={sub} /> },
  kitchen: { name: 'Гал тогоо', group: 'Өдөр тутам', module: 'production', show: (sub) => <KitchenPages sub={sub} /> },
  stock: { name: 'Агуулах', group: 'Өдөр тутам', module: 'stock', show: (sub) => <StockPages sub={sub} /> },
  hygiene: { name: 'Эрүүл ахуй', group: 'Өдөр тутам', module: 'hygiene', show: (sub) => <HygienePages sub={sub} /> },
  facility: { name: 'Аж ахуй', group: 'Өдөр тутам', module: 'facility', show: (sub) => <FacilityPages sub={sub} /> },
  board: { name: 'Самбар', group: 'Лавлах', hide: 'reports', show: () => <Dashboard alone /> },
  recipes: { name: 'Тех карт', group: 'Лавлах', module: 'recipes', show: (sub) => <RecipePages sub={sub} /> },
  norms: { name: 'Орцын норм', group: 'Лавлах', module: 'norms', show: (sub) => <RecipePages norms sub={sub} /> },
  tasks: { name: 'Ажлын хуваарь', group: 'Удирдлага', module: 'tasks', show: (sub) => <TaskPages sub={sub} /> },
  staff: { name: 'Ажилтан', group: 'Удирдлага', module: 'staff', show: (sub) => <StaffPages sub={sub} /> },
  reports: { name: 'Тайлан', group: 'Удирдлага', module: 'reports', show: () => <ReportsPage /> },
  setup: { name: 'Тохиргоо', group: 'Удирдлага', module: 'staff', show: (sub) => <SetupPage sub={sub} /> },
}
const readRoute = () => {
  const [, page = 'home', sub = ''] = location.hash.match(/^#([a-z]+)(?:-(.+))?$/) ?? []
  return { page: (Object.hasOwn(pages, page) ? page : 'home') as PageKey, sub }
}

export function App() {
  const { s, today, allow, saved, online } = useStore()
  const [{ page, sub }, setRoute] = useState(readRoute)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const onChange = () => { const r = readRoute(); if (r.page === 'home') forgetJob(); setRoute(r); setMore(false); window.scrollTo(0, 0) }
    addEventListener('hashchange', onChange)
    return () => removeEventListener('hashchange', onChange)
  }, [])
  // Утсан дээр сонгосон таб харагдах байрлалд
  useEffect(() => { document.querySelectorAll('.tabs [aria-current]').forEach((e) => e.scrollIntoView({ block: 'nearest', inline: 'center' })) }, [page, sub])

  const limited = !!online?.limited
  const list = (Object.keys(pages) as PageKey[]).filter((k) => (limited ? k === 'hygiene' : true) && (!pages[k].module || allow(pages[k].module, 'view')) && (!pages[k].hide || !allow(pages[k].hide, 'view')))
  /** Хэсэг бүрийн яаралтай зүйлийн тоо, хаягаар нь */
  const urgent = useMemo(() => {
    const n = new Map<string, number>()
    for (const a of alerts(s, today)) if (a.level === 'high' && allow(a.module, 'view')) { const p = pageOf(a.href); n.set(p, (n.get(p) ?? 0) + 1) }
    return n
  }, [s, today, allow])
  const link = (key: PageKey) => {
    const n = key === 'setup' ? undefined : urgent.get(key)
    return <a key={key} href={`#${key}`} aria-current={page === key ? 'page' : undefined}><Icon name={key} /><span>{pages[key].name}</span>{n && <b className="count"><span className="sr">яаралтай </span>{n}</b>}</a>
  }
  const grouped = groups.map((g) => { const keys = list.filter((k) => pages[k].group === g); return keys.length > 0 && <div key={g}><small>{g}</small>{keys.map(link)}</div> })
  // Доод цэсэнд «Одоо», дараа нь өөрөө бүртгэл хийдэг хэсгүүд
  const works = (k: PageKey) => k !== 'home' && !!pages[k].module && pages[k].group === 'Өдөр тутам' && allow(pages[k].module, 'edit')
  const main = [...list.slice(0, 1), ...list.slice(1).filter(works), ...list.slice(1).filter((k) => !works(k))].slice(0, 4), rest = list.filter((k) => !main.includes(k))
  const current = pages[page]
  const allowed = !current.module || allow(current.module, 'view')
  return (
    <div className="app">
      <header>
        <a className="logo" href="#home">{brand.name}</a>
        <nav className="menu" aria-label="Үндсэн цэс">{grouped}</nav>
        <Who />
      </header>
      <main>
        {online?.notice && !limited && <p role="status" className="error">{online.notice}</p>}
        <QueueBar />
        {practicePosition ? <div className="practice"><span><b>Дасгал.</b> Юу ч хадгалагдахгүй.</span><button onClick={() => location.reload()}>Дахин эхлэх</button><a className="button" href="./">Гарах</a></div>
          : !online && <p className="demo">Demo: бүх өгөгдөл зохиомол.{import.meta.env.VITE_SUPABASE_URL && <> <a href="./">Нэвтрэх</a></>}</p>}
        {!saved && <p role="alert" className="error">Хөтчид хадгалж чадсангүй. Хуудсыг хаавал өөрчлөлт алга болно.</p>}
        {page !== 'home' && !limited && <BackBar key={page + sub} />}
        {limited ? <OfflinePage /> : allowed ? current.show(sub)
          : <div className="panel"><h1>Эрхгүй</h1><p>Энэ албан тушаал «{modules[current.module!]}» хэсгийг үзэхгүй.{!online && ' Өөр хүн сонгоно уу.'}</p></div>}
      </main>
      <nav className="bottom" aria-label="Доод цэс">
        {main.map(link)}
        <button type="button" aria-expanded={more} className={rest.includes(page) ? 'on' : ''} onClick={() => setMore(true)}><Icon name="more" /><span>Бусад</span>{rest.some((k) => k !== 'setup' && urgent.get(k)) && <b className="count dot"><span className="sr">яаралтай зүйлтэй</span></b>}</button>
      </nav>
      {more && <Modal title="Бүх хэсэг" onClose={() => setMore(false)}><nav className="menu sheet" aria-label="Бүх хэсэг" onClick={(e) => { if ((e.target as Element).closest('a')) setMore(false) }}>{grouped}</nav><Who /></Modal>}
      <Toast />
    </div>
  )
}

function Who() {
  const { s, userId, setUser, online } = useStore()
  if (online) return <div className="who"><b>{personName(s, userId)}</b><small>{s.positions.find((p) => p.id === s.employees.find((e) => e.id === userId)?.positionId)?.name}</small><PushButton /><a className="button" href={practiceLink(s.employees.find((e) => e.id === userId)?.positionId ?? 'cook')}>Дасгал хийх</a><button onClick={online.signOut}>Гарах</button></div>
  if (practicePosition) return <div className="who"><b>{personName(s, userId)}</b><small>Дасгал</small></div>
  const people = s.employees.filter((e) => e.status === 'ACTIVE')
  return (
    <div className="who"><label><small>Хэн болж үзэх</small>
      <select value={userId} onChange={(e) => setUser(e.target.value)}>
        {s.positions.map((p) => {
          const mine = people.filter((e) => e.positionId === p.id)
          return mine.length > 0 && <optgroup key={p.id} label={p.name}>{mine.map((e) => <option key={e.id} value={e.id}>{e.firstName}</option>)}</optgroup>
        })}
      </select>
    </label><a className="button wide" href={practiceLink(people.find((e) => e.id === userId)?.positionId ?? 'cook')}>Дасгал хийх</a></div>
  )
}

function Toast() {
  const { online } = useStore()
  const [n, setN] = useState(0)
  useEffect(() => {
    const show = () => setN((x) => x + 1)
    addEventListener(savedEvent, show)
    return () => removeEventListener(savedEvent, show)
  }, [])
  useEffect(() => { if (!n) return; const t = setTimeout(() => setN(0), 2200); return () => clearTimeout(t) }, [n])
  return <div className="toast" role="status">{n > 0 && <span key={n}>✓ {online?.queue.some((x) => !x.error) ? 'Утсанд хадгаллаа' : 'Хадгаллаа'}</span>}</div>
}
