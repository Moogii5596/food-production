import { useState } from 'react'
import { discardExpired } from '../commands'
import { expiryRows, places, type Place } from '../domain/expiry'
import { quantity } from '../format'
import { useRun, useStore } from '../store'
import { Chips, Confirm, Err, Table, Tag } from '../ui'

export const leftTag = (left: number | null) => left === null ? <Tag>огноогүй</Tag> : <Tag tone={left < 0 ? 'bad' : left <= 7 ? 'warn' : 'good'}>{left < 0 ? `! ${-left} хоног хэтэрсэн` : left === 0 ? 'өнөөдөр дуусна' : `${left} хоног`}</Tag>

function Discard({ place, id }: { place: Place; id: string }) {
  const { allow } = useStore()
  const { error, act } = useRun()
  if (!allow(place === 'stock' ? 'stock' : 'production', 'edit')) return null
  return <><Confirm label="Актлах" ask="Хугацаа дууссан бүх хэсгийг хасна." onYes={() => act(discardExpired(place, id))} /><Err>{error}</Err></>
}
/** Хугацаа дууссан барааг нэг товшилтоор актална */
export function ExpiredList({ place }: { place: Place }) {
  const { s, today } = useStore()
  const rows = expiryRows(s, today).filter((r) => r.place === place && r.left !== null && r.left < 0)
  if (!rows.length) return null
  const seen = new Set<string>()
  return <section className="panel"><h2>Хугацаа дууссан</h2><p className="muted">Хэрэглэхгүй. Актлаагүй байхад энэ орцтой хоол эхлэхгүй.</p><ul className="list">{rows.map((r) => { const first = !seen.has(r.ingredient.id); seen.add(r.ingredient.id); return (
    <li key={r.key}><div><span><b>{r.ingredient.name}</b> {quantity(r.qty, r.ingredient.unit)}<small>{r.expiry}-нд дууссан</small></span>{first && <Discard place={place} id={r.ingredient.id} />}</div></li>) })}</ul></section>
}

type Show = 'bad' | 'week' | 'month' | 'none' | 'all'
/** Агуулах, гал тогооны бүх багц, хугацаагаар нь */
export function ExpiryPage() {
  const { s, today } = useStore()
  const [show, setShow] = useState<Show>('all')
  const all = expiryRows(s, today)
  const lists: Record<Show, typeof all> = {
    all, bad: all.filter((r) => r.left !== null && r.left < 0), week: all.filter((r) => r.left !== null && r.left >= 0 && r.left <= 7),
    month: all.filter((r) => r.left !== null && r.left > 7 && r.left <= 30), none: all.filter((r) => r.left === null),
  }
  const names: [Show, string][] = [['all', 'Бүгд'], ['bad', 'Дууссан'], ['week', '7 хоногт'], ['month', '30 хоногт'], ['none', 'Огноогүй']]
  return (
    <>
      <p className="muted">Хугацаа ойр нь түрүүлж гарна. Дууссаныг олгохгүй. Огноогүй барааг сануулж чадахгүй.</p>
      <Chips label="Хугацаа" value={show} onChange={setShow} items={names.map(([k, name]) => [k, name, lists[k].length])} />
      <Table limit={50} empty="Ийм бараа алга." head={['Бараа', 'Үлдсэн', 'Хэмжээ', 'Хаана', 'Үйлдвэрлэсэн', 'Дуусах', '']} rows={lists[show].map((r) => ({
        key: r.key, cells: [r.ingredient.name, leftTag(r.left), quantity(r.qty, r.ingredient.unit), places[r.place], r.madeDay ?? '–', r.expiry ?? '–', r.left !== null && r.left < 0 ? <Discard place={r.place} id={r.ingredient.id} /> : null],
      }))} />
    </>
  )
}
