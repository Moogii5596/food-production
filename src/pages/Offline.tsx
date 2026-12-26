import { useEffect, useState } from 'react'
import { timeUb } from '../domain/dates'
import { dutyStatus, isOwner, taskJobs, taskList } from '../domain/tasks'
import type { Queued } from '../offline'
import { doTask } from '../commands'
import { pushState, turnOff, turnOn, type PushState } from '../push'
import { useRun, useStore } from '../store'
import { Confirm, Err } from '../ui'
import { DutyList, SamplesDue, TempForm } from './HygieneToday'

/** Сүлжээгүй нээсэн апп: зөвхөн утсанд хадгалж болох бүртгэл */
export function OfflinePage() {
  const { s, today, userId, allow } = useStore()
  const { error, act } = useRun()
  const edit = allow('hygiene', 'edit')
  const duties = dutyStatus(s, today).filter((d) => d.daysLeft <= 0 && (edit || isOwner(s, userId, taskList(s).find((t) => t.id === d.duty.id)!)))
  const own = taskList(s).filter((t) => !t.base && isOwner(s, userId, t)).flatMap((t) => taskJobs(s, t, today)).filter((j) => j.state === 'todo')
  return (
    <>
      <h1>Сүлжээгүй горим</h1>
      <p className="note">{edit ? 'Хэм, дээж, цэвэрлэгээ' : 'Цэвэрлэгээ'}, дотоод ажлаа бүртгэж болно. Утсанд хадгалагдаад сүлжээ ормогц өөрөө илгээгдэнэ. Бусад хэсэг сүлжээтэй үед нээгдэнэ.</p>
      {own.length > 0 && <section><h2>Миний ажил</h2><Err>{error}</Err><ul className="list jobs">{own.map((j) => <li key={j.key}><div><time>{j.time}</time><span><b>{j.name}</b></span><button onClick={() => act(doTask(j.task!.id, j.time))}>Хийлээ</button></div></li>)}</ul></section>}
      {edit && <><section><h2>Хэм, чийглэг</h2><TempForm /></section>
      <section><h2>Хоолны дээж</h2><SamplesDue /></section></>}
      <section><h2>Үүрэг, цэвэрлэгээ</h2><DutyList list={duties} /></section>
    </>
  )
}

const what: Record<string, string> = { logTemps: 'Хэм бүртгэл', takeSample: 'Хоолны дээж', completeDuty: 'Үүрэг, цэвэрлэгээ', doTask: 'Хийсэн ажил', skipTask: 'Хийж чадаагүй ажил' }
const Row = ({ x }: { x: Queued }) => <><b>{what[x.call.name]}</b>, {timeUb(x.at)}</>
/** Илгээгээгүй бүртгэл. Алга болгохгүй: серверт таараагүйг хүн шийднэ. */
export function QueueBar() {
  const { online } = useStore()
  if (!online?.queue.length) return null
  const bad = online.queue.filter((x) => x.error), wait = online.queue.length - bad.length
  return (
    <div className="stack">
      {wait > 0 && <p className="note" role="status">{wait} бүртгэл энэ утсанд хадгалагдсан, сүлжээ ормогц илгээгдэнэ.</p>}
      {bad.map((x) => <div className="error" role="alert" key={x.key}><p><Row x={x} />: сервер хүлээж авсангүй. {x.error}</p><div className="actions"><button onClick={online.retry}>Дахин илгээх</button><Confirm label="Устгах" ask="Энэ бүртгэл алга болно." yes="Устгах" onYes={() => online.discard(x.key)} /></div></div>)}
    </div>
  )
}

export function PushButton() {
  const [state, setState] = useState<PushState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { pushState().then(setState, () => setState('unsupported')) }, [])
  const go = (f: () => Promise<PushState>) => { setError(null); f().then(setState, (e) => setError(e instanceof Error ? e.message : 'Болсонгүй')) }
  if (!state) return null
  if (state === 'denied') return <small>Мэдэгдлийг хөтчийн тохиргоонд хаасан байна</small>
  if (state === 'unsupported') return /iPhone|iPad/.test(navigator.userAgent) ? <small>Мэдэгдэл авах бол апп-ыг «Нүүр дэлгэцэд нэмэх»</small> : null
  return <>{state === 'on' ? <button onClick={() => go(turnOff)}>Мэдэгдэл унтраах</button> : <button onClick={() => go(turnOn)}>Яаралтай мэдэгдэл авах</button>}<Err>{error}</Err></>
}
