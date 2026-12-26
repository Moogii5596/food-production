import { useState } from 'react'
import { guideUrl } from '../brand'
import { approveRecipe, saveIngredient, saveRecipeDraft, saveRecipeGuide } from '../commands'
import { guideNames } from '../data/guides'
import { costRecipe, grossQty } from '../domain/costing'
import { serveLimits } from '../domain/production'
import { allergensOf, draftRecipe, guideOf, ingredientMap, missingFields, rates, recipeHeads, versionsOf } from '../domain/recipes'
import { serveKinds, type Ingredient, type Recipe, type RecipeFields, type ServeKind, type Unit } from '../domain/types'
import { money, quantity } from '../format'
import { useRun, useStore } from '../store'
import { GuideLink } from './Now'
import { bigUnit, Chips, Confirm, Empty, Err, Field, Modal, Num, num, personName, Table, Tag } from '../ui'

export function RecipePages({ sub, norms }: { sub: string; norms?: boolean }) {
  const { s, allow } = useStore()
  if (norms) return <Norms />
  if (sub === 'new' && allow('recipes', 'edit')) return <Editor id={null} onClose={(id) => { location.hash = id ? `#recipes-${id}` : '#recipes' }} />
  if (versionsOf(s, sub).length) return <RecipePage key={sub} id={sub} />
  return <RecipeList key={sub} drafts={sub === 'drafts'} />
}
const tag = (r: Recipe) => r.status === 'approved' ? <Tag tone="good">✓ Батлагдсан</Tag> : r.status === 'draft' ? <Tag tone="warn">Ноорог</Tag> : <Tag>Архив</Tag>

function RecipeList({ drafts }: { drafts: boolean }) {
  const { s, allow } = useStore()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState<'all' | 'approved' | 'draft'>(drafts ? 'draft' : 'all')
  const map = ingredientMap(s)
  const heads = recipeHeads(s)
  const waiting = (r: Recipe) => r.status === 'draft' || !!draftRecipe(s, r.id)
  const shown = heads.filter((r) => (status === 'all' || (status === 'draft' ? waiting(r) : r.status === 'approved')) && (!category || r.category === category) && `${r.id} ${r.name}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <div className="head"><h1>Технологийн карт</h1>{allow('recipes', 'edit') && <a className="button primary" href="#recipes-new">+ Шинэ карт</a>}</div>
      <div className="filters">
        <input type="search" aria-label="Хайх" placeholder="Нэр, дугаараар хайх" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Төрөл" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Бүх төрөл</option>{[...new Set(heads.map((r) => r.category))].map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <Chips label="Төлвөөр" value={status} onChange={setStatus} items={[['all', 'Бүгд', heads.length], ['approved', 'Батлагдсан', heads.filter((r) => r.status === 'approved').length], ['draft', 'Батлуулах', heads.filter(waiting).length]]} />
      {shown.length === 0 && <Empty>Тохирох карт алга.</Empty>}
      {[...new Set(shown.map((r) => r.category))].map((c) => <section key={c}><h2>{c} <small className="inline">{shown.filter((r) => r.category === c).length}</small></h2><ul className="list cards">{shown.filter((r) => r.category === c).map((r) => (
        <li key={r.id}><a href={`#recipes-${r.id}`}><span><b>{r.name}</b><small>{r.id}{allow('norms', 'view') && ` · ${money(costRecipe(r, map, rates(s.settings)).total)}`}</small></span>
          {r.status === 'approved' && draftRecipe(s, r.id) ? <Tag tone="warn">Шинэ хувилбар</Tag> : tag(r)}</a></li>
      ))}</ul></section>)}
    </>
  )
}

function RecipePage({ id }: { id: string }) {
  const { s, allow } = useStore()
  const { error, act } = useRun()
  const versions = versionsOf(s, id)
  const [picked, setPicked] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [linking, setLinking] = useState(false)
  const [portions, setPortions] = useState(String(s.settings.headcount))
  const r = versions.find((v) => v.version === picked) ?? versions[0]!
  if (editing) return <Editor id={id} onClose={() => { setPicked(null); setEditing(false) }} />
  const cost = costRecipe(r, ingredientMap(s), rates(s.settings))
  const prices = allow('norms', 'view')
  const n = num(portions) > 0 ? num(portions) : 1
  const missing = missingFields(r)
  const allergens = allergensOf(s, r)
  const current = versions.find((v) => v.status === 'approved')
  return (
    <>
      <a href="#recipes">← Картууд</a>
      <div className="head"><h1>{r.name}</h1>{tag(r)}</div>
      <p className="muted">{r.id} · {r.version}-р хувилбар · {r.category} · {serveKinds[r.serve].toLowerCase()}{r.approvedBy && ` · баталсан ${personName(s, r.approvedBy)}, ${r.approvedAt}`}</p>
      {versions.length > 1 && <div className="tabs">{versions.map((v) => <button key={v.version} aria-pressed={v === r} onClick={() => setPicked(v.version)}>{v.version}-р · {v.status === 'approved' ? 'батлагдсан' : v.status === 'draft' ? 'ноорог' : 'архив'}</button>)}</div>}
      {r.status === 'draft' && current && prices && <p>Өртөг: {money(costRecipe(current, ingredientMap(s), rates(s.settings)).total)} → <b>{money(cost.total)}</b></p>}
      <Err>{error}</Err>
      <div className="actions">
        {r.status === 'draft' && allow('recipes', 'approve') && <Confirm className="primary" label="Батлах" ask="Дараагийн цэс энэ хувилбараар явна." yes="Батлах" onYes={() => act(approveRecipe(id), () => setPicked(null))} />}
        {allow('recipes', 'edit') && <button onClick={() => setEditing(true)}>{draftRecipe(s, id) ? 'Ноорог засах' : 'Шинэ хувилбар үүсгэх'}</button>}
        <GuideLink recipeId={id} />
        {(allow('recipes', 'edit') || allow('tasks', 'edit')) && <button onClick={() => setLinking(true)}>{guideOf(s, id) ? 'Зааврыг солих' : 'Жорын заавар холбох'}</button>}
        <button onClick={() => window.print()}>Хэвлэх</button>
      </div>
      {linking && <Modal title="Жорын алхамт заавар" onClose={() => setLinking(false)}><GuideForm id={id} onClose={() => setLinking(false)} /></Modal>}
      {missing.length > 0 && <p className="note">Дутуу: {missing.join(', ')}. Албан шаардлагаар картад эдгээр бүрэн байна (А/166, 14-р асуулт).</p>}
      <div className="kpis three">
        {prices && <div><small>Порцын өртөг</small><strong>{money(cost.total)}</strong><small>амтлагч, хаягдалтай</small></div>}
        <div><small>Олгох хэм</small><strong>{serveLimits[r.serve].min === undefined ? `≤ ${serveLimits[r.serve].max}` : `≥ ${serveLimits[r.serve].min}`}°C</strong><small>{serveKinds[r.serve].toLowerCase()}</small></div>
        <div><small>Порцын тоо</small><Num label="Порцын тоо" value={portions} onChange={setPortions} /><small>орцыг дахин бодно</small></div>
      </div>
      <Table head={['Орц', 'Бохир, 1 порц', 'Цэвэр', `Нийт, ${n} порц`, ...(prices ? ['Дүн, 1 порц'] : [])]} rows={cost.lines.map((l, k) => ({
        key: l.ingredient.id, cells: [l.ingredient.name, quantity(l.gross, l.ingredient.unit), quantity(r.items[k]!.netQty, l.ingredient.unit), <b>{quantity(l.gross * n, l.ingredient.unit)}</b>, ...(prices ? [money(l.cost)] : [])],
      }))} />
      <p>Харшил: {allergens.length ? <b>{allergens.join(', ')}</b> : 'орцоос илрээгүй'} <small className="inline">(орцын жишээ тэмдэглэгээнээс; шошгоор шалгана)</small></p>
      <section><h2>Хийх дараалал{r.minutes && ` · ${r.minutes} минут`}</h2><div className="panel"><p className="pre">{r.method || 'Бичээгүй байна.'}</p></div></section>
    </>
  )
}

/** Жор, зураг, алхам нь өөр төсөлд байдаг: энд зөвхөн аль хоолных болохыг холбоно */
function GuideForm({ id, onClose }: { id: string; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [guide, setGuide] = useState(guideOf(s, id) ?? '')
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(saveRecipeGuide(id, guide), onClose) }}>
      <div className="fields one">
        <Field label="Жагсаалтаас"><select value={Object.hasOwn(guideNames, guide) ? guide : ''} onChange={(e) => setGuide(e.target.value)}><option value="">Холбоогүй</option>{Object.entries(guideNames).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
        <Field label="Эсвэл хоолны холбоос"><input value={guide} maxLength={300} placeholder={`${guideUrl}#…`} onChange={(e) => setGuide(e.target.value)} /></Field>
      </div>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

function Editor({ id, onClose }: { id: string | null; onClose: (id?: string) => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const base = id ? versionsOf(s, id)[0]! : null
  const [f, setF] = useState({ name: base?.name ?? '', category: base?.category ?? '', serve: base?.serve ?? 'hot' as ServeKind, method: base?.method ?? '', minutes: String(base?.minutes ?? ''), kcal: String(base?.kcal ?? '') })
  const [items, setItems] = useState(() => base?.items.map((i) => ({ ...i, netQty: String(i.netQty) })) ?? [{ ingredientId: '', netQty: '' }])
  const map = ingredientMap(s)
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  const fields: RecipeFields = {
    ...f, minutes: f.minutes.trim() ? num(f.minutes) : null, kcal: f.kcal.trim() ? num(f.kcal) : null,
    items: items.filter((i) => i.ingredientId || i.netQty.trim()).map((i) => ({ ingredientId: i.ingredientId, netQty: num(i.netQty) })),
  }
  const ready = fields.items.length > 0 && fields.items.every((i) => map.has(i.ingredientId) && i.netQty > 0)
  const groups = [...new Set(s.ingredients.map((i) => i.group))]
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(saveRecipeDraft(id, fields), () => onClose(id ?? undefined)) }}>
      <h1>{id ? `${id}: шинэ хувилбар` : 'Шинэ карт'}</h1>
      <p className="muted">Ноорог болж хадгалагдана. Ахлах тогооч баталсны дараа цэсэнд орно.{id && ' Одоогийн батлагдсан хувилбар хэвээр.'}</p>
      <div className="panel">
        <div className="fields">
          <Field label="Хоолны нэр"><input value={f.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Төрөл"><select value={f.category} onChange={(e) => set({ category: e.target.value })}><option value="">Сонгох</option>{[...new Set(s.recipes.map((r) => r.category))].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Олгох хэлбэр"><select value={f.serve} onChange={(e) => set({ serve: e.target.value as ServeKind })}>{Object.entries(serveKinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Хугацаа, минут"><Num value={f.minutes} onChange={(v) => set({ minutes: v })} /></Field>
          <Field label="Илчлэг, ккал/порц"><Num value={f.kcal} onChange={(v) => set({ kcal: v })} /></Field>
        </div>
        <h2>Орц, 1 порцод цэвэр хэмжээ</h2>
        {items.map((it, k) => {
          const i = map.get(it.ingredientId)
          const upd = (p: Partial<typeof it>) => setItems(items.map((x, j) => (j === k ? { ...x, ...p } : x)))
          return (
            <div className="dish" key={k}>
              <select aria-label="Орц" value={it.ingredientId} onChange={(e) => upd({ ingredientId: e.target.value })}><option value="">Орц сонгох</option>{groups.map((g) => <optgroup key={g} label={g}>{s.ingredients.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</select>
              <span className="qty"><Num label="Цэвэр хэмжээ" value={it.netQty} onChange={(v) => upd({ netQty: v })} /> {i?.unit ?? ''}</span>
              <button type="button" aria-label="Орц хасах" onClick={() => setItems(items.filter((_, j) => j !== k))}>×</button>
            </div>
          )
        })}
        <button type="button" className="add" onClick={() => setItems([...items, { ingredientId: '', netQty: '' }])}>+ Орц</button>
        {ready && <p>Порцын өртөг: <b>{money(costRecipe(fields, map, rates(s.settings)).total)}</b></p>}
        <Field label="Хийх дараалал: алхам, хэм, хугацаа"><textarea rows={7} value={f.method} onChange={(e) => set({ method: e.target.value })} /></Field>
      </div>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Ноорог хадгалах</button><button type="button" onClick={() => onClose(id ?? undefined)}>Болих</button></div>
    </form>
  )
}

function Norms() {
  const { s, allow } = useStore()
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState<Ingredient | 'new' | null>(null)
  const [group, setGroup] = useState('')
  const groups = [...new Set(s.ingredients.map((i) => i.group))]
  const shown = s.ingredients.filter((i) => (!group || i.group === group) && `${i.name} ${i.group}`.toLowerCase().includes(q.trim().toLowerCase()))
  const canEdit = allow('norms', 'edit')
  return (
    <>
      <div className="head"><h1>Орцын норм, үнэ</h1>{canEdit && <button className="primary" onClick={() => setEdit('new')}>+ Орц</button>}</div>
      <p className="muted">Бохир = цэвэр ÷ цэвэр гарц. Үнэ солигдоход баталсан цэсийн өртөг өөрчлөгдөхгүй.</p>
      {edit && <Modal title={edit === 'new' ? 'Шинэ орц' : edit.name} onClose={() => setEdit(null)}><IngredientForm i={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /></Modal>}
      <div className="filters"><input type="search" aria-label="Хайх" placeholder="Орц хайх" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Chips label="Бүлгээр" value={group} onChange={setGroup} items={[['', 'Бүгд', s.ingredients.length], ...groups.map((g): [string, string, number] => [g, g, s.ingredients.filter((i) => i.group === g).length])]} />
      <Table limit={25} empty="Ийм орц алга." head={['Орц', 'Үнэ', 'Цэвэр гарц', '100 цэвэрт бохир', 'Өөрчлөлт', 'Доод үлдэгдэл', '']} rows={shown.map((i) => {
        const prev = i.prices.at(-2)?.price
        const diff = prev ? ((i.pricePerBase - prev) / prev) * 100 : 0
        return { key: i.id, cells: [<>{i.name}<small>{i.group}{i.allergens.length > 0 && ` · харшил: ${i.allergens.join(', ')}`}</small></>, `${money(i.pricePerBase)}/${bigUnit(i.unit)}`, `${Math.round(i.yieldRate * 100)}%`, quantity(grossQty(100, i.yieldRate), i.unit),
          Math.abs(diff) >= 0.05 ? `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1)}%` : null, i.minStock ? quantity(i.minStock, i.unit) : null,
          canEdit ? <button onClick={() => setEdit(i)} aria-label={`${i.name} засах`}>Засах</button> : null] }
      })} />
    </>
  )
}

function IngredientForm({ i, onClose }: { i: Ingredient | null; onClose: () => void }) {
  const { s } = useStore()
  const { error, act } = useRun()
  const [f, setF] = useState({ name: i?.name ?? '', group: i?.group ?? '', unit: i?.unit ?? 'г' as Unit, y: i ? String(Math.round(i.yieldRate * 1000) / 10) : '100', price: String(i?.pricePerBase ?? ''), allergens: i?.allergens.join(', ') ?? '', supplierId: i?.supplierId ?? '' })
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  return (
    <form onSubmit={(e) => {
      e.preventDefault()
      act(saveIngredient(i?.id ?? null, { name: f.name, group: f.group, unit: f.unit, yieldRate: num(f.y) / 100, pricePerBase: num(f.price), allergens: f.allergens.split(',').map((x) => x.trim()).filter(Boolean), supplierId: f.supplierId || null }), onClose)
    }}>
      <div className="fields">
        <Field label="Нэр"><input value={f.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Бүлэг"><input list="groups" value={f.group} maxLength={50} onChange={(e) => set({ group: e.target.value })} /></Field>
        <datalist id="groups">{[...new Set(s.ingredients.map((x) => x.group))].map((g) => <option key={g} value={g} />)}</datalist>
        <Field label="Нэгж"><select value={f.unit} disabled={!!i} onChange={(e) => set({ unit: e.target.value as Unit })}><option value="г">кг / г</option><option value="мл">л / мл</option><option value="ш">ширхэг</option></select></Field>
        <Field label="Цэвэр гарц, %"><Num value={f.y} onChange={(v) => set({ y: v })} /></Field>
        <Field label={`Үнэ, ₮ / ${bigUnit(f.unit)}`}><Num value={f.price} onChange={(v) => set({ price: v })} /></Field>
        <Field label="Харшил үүсгэгч (таслалаар)"><input value={f.allergens} onChange={(e) => set({ allergens: e.target.value })} /></Field>
        <Field label="Нийлүүлэгч"><select value={f.supplierId} onChange={(e) => set({ supplierId: e.target.value })}><option value="">–</option>{s.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      </div>
      <Err>{error}</Err>
      <div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}
