import { useEffect, useMemo, useState } from 'react'
import { guideUrl } from '../brand'
import { completeDuty, doTask, skipTask } from '../commands'
import { dayNames, daysBetween, weekday } from '../domain/dates'
import { guideOf } from '../domain/recipes'
import { isDue, isLate, jobsOf, lateMinutes, nowOf, skipReasons, taskGaps, taskJobs, taskList, teamLate, type Job, type Now } from '../domain/tasks'
import { shiftKinds } from '../domain/types'
import { practiceLink, practicePosition } from '../practice'
import { useRun, useStore } from '../store'
import { Chips, Err, Field, Meter, Modal, OpenFile, Tag } from '../ui'
import { Dashboard } from './Home'

export function useNow(): Now {
  const { today } = useStore()
  const [time, setTime] = useState(() => nowOf(new Date().toISOString()).time)
  useEffect(() => { const t = setInterval(() => setTime(nowOf(new Date().toISOString()).time), 20000); return () => clearInterval(t) }, [])
  return { today, time }
}
export const useJobs = (now: Now) => { const { s, userId } = useStore(); return useMemo(() => jobsOf(s, userId, now), [s, userId, now.today, now.time]) }
const startedKey = 'food-production.job'

export const GuideLink = ({ recipeId, primary }: { recipeId: string; primary?: boolean }) => {
  const { s } = useStore(), guide = guideOf(s, recipeId)
  return guide ? <a className={primary ? 'button primary' : 'button'} href={`${guideUrl}#${guide}`} target="_blank" rel="noopener">Жор, заавар нээх ↗</a> : null
}
const lateText = (j: Job, now: Now) => { const m = lateMinutes(j, now); return j.daysLate > 0 ? `${j.daysLate} хоног хоцорсон` : m >= 60 ? `${Math.floor(m / 60)} цаг хоцорсон` : `${m} мин хоцорсон` }

export function NowPage() {
  const { s, today, userId, allow, online } = useStore()
  const now = useNow(), jobs = useJobs(now)
  const [picked, setPicked] = useState<string | null>(null)
  const todo = jobs.filter((j) => j.state === 'todo'), done = jobs.filter((j) => j.state !== 'todo'), finished = done.filter((j) => j.state === 'done').length
  const due = practicePosition ? todo : todo.filter((j) => isDue(j, now))
  const current = todo.find((j) => j.key === picked) ?? due[0]
  const rest = todo.filter((j) => j !== current)
  const mine = s.shifts.filter((x) => x.employeeId === userId && Math.abs(daysBetween(today, x.day)) <= 7), shift = mine.find((x) => x.day === today)
  const phone = s.settings.helpPhone, position = s.employees.find((e) => e.id === userId)?.positionId ?? ''
  const fresh = !practicePosition && !!online && !done.length && !s.dutyLogs.some((x) => x.by === userId) && !s.taskLogs.some((x) => x.by === userId) && !s.tempLogs.some((x) => x.by === userId) && !s.orders.some((x) => x.doneBy === userId) && !s.kitchenMoves.some((x) => x.by === userId)
  return (
    <>
      <h1>{dayNames[weekday(today)]} <small className="inline">{now.time}</small></h1>
      {shift ? <p className="muted">Таны ээлж {shiftKinds[shift.kind].time}</p> : mine.length > 0 && !practicePosition && <p className="note">Өнөөдөр танд ээлж бичигдээгүй. Орлож ажиллаж байгаа бол доорхыг хийнэ.</p>}
      {fresh && <p className="note row"><span><b>Анх удаа ажиллаж байна уу?</b><small>Эхлээд 5 минут дасгал хийгээрэй. Жинхэнэ бүртгэлд нөлөөлөхгүй.</small></span><a className="button" href={practiceLink(position)}>Дасгал хийх</a></p>}
      {jobs.length > 0 && <div className="progress"><Meter percent={(finished / jobs.length) * 100} /><span>{finished} / {jobs.length} болсон</span></div>}
      {current ? <JobCard key={current.key} j={current} now={now} />
        : <div className="panel calm"><h2>{rest.length || !jobs.length ? 'Одоо хийх ажил алга' : '✓ Өнөөдрийн ажил дууслаа'}</h2><p>{rest[0] ? <>Дараагийнх: <b>{rest[0].time}</b>, {rest[0].name.toLowerCase()}.</> : practicePosition ? 'Дасгал дууслаа. Одоо жинхэнэ ажлаа эхлүүлж болно.' : 'Шинэ зүйл гарвал энд харагдана.'}</p></div>}
      {rest.length > 0 && <section><h2>Дараа нь</h2><ul className="list jobs">{rest.map((j) => <li key={j.key}><button type="button" className="row-button" onClick={() => { setPicked(j.key); scrollTo(0, 0) }}><time>{j.time}</time><span><b>{j.name}</b>{j.note && <small>{j.note}</small>}</span>{!practicePosition && isLate(j, now) && <Tag tone="bad">! {lateText(j, now)}</Tag>}</button></li>)}</ul></section>}
      {done.length > 0 && <details className="job"><summary><span className="tick done" aria-hidden="true">✓</span><b>Болсон</b><span className="muted">{done.length}</span></summary><ul className="list jobs">{done.map((j) => <li key={j.key}><div><time>{j.time}</time><span>{j.name}{j.state === 'skipped' && <small>Хийж чадаагүй: {j.note}</small>}</span></div></li>)}</ul></details>}
      {phone && <p><a className="button" href={`tel:${phone}`}>Тусламж авах: {phone}</a></p>}
      {allow('tasks', 'edit') && !practicePosition && <Team now={now} />}
      {allow('reports', 'view') && <Dashboard />}
    </>
  )
}

function JobCard({ j, now }: { j: Job; now: Now }) {
  const { error, act } = useRun()
  const [evidence, setEvidence] = useState('')
  const [skip, setSkip] = useState(false)
  const t = j.task, base = t?.base, early = !practicePosition && !isDue(j, now)
  const finish = () => act(base ? completeDuty(t!.id, evidence) : doTask(t!.id, j.time), () => scrollTo(0, 0))
  return (
    <article className="panel now-card">
      <div className="head"><time>{j.time}</time>{!practicePosition && isLate(j, now) && <Tag tone="bad">! {lateText(j, now)}</Tag>}{early && <Tag>цаг нь болоогүй</Tag>}</div>
      <h2>{j.name}</h2>
      {j.note && <p className="now-note">{j.note}</p>}
      {j.steps.length > 0 && <ol className="guide">{j.steps.map((x) => <li key={x}>{x}</li>)}</ol>}
      {!!t?.photoIds.length && <p className="actions">{t.photoIds.map((id, i) => <OpenFile key={id} id={id} label={`Зураг ${i + 1}`} name={j.name} />)}</p>}
      {base?.evidence && <Field label="Акт, баримтын дугаар"><input value={evidence} maxLength={200} onChange={(e) => setEvidence(e.target.value)} /></Field>}
      <Err>{error}</Err>
      <div className="now-actions">
        {j.href ? <a className="button primary" href={j.href} onClick={() => { try { sessionStorage.setItem(startedKey, j.key) } catch { /* зөвхөн буцах мөр харагдахгүй */ } }}>Эхлэх</a>
          : <button className="primary" disabled={early} onClick={finish}>Хийлээ</button>}
        {j.recipeId && <GuideLink recipeId={j.recipeId} />}
        {t && base?.kind !== 'event' && !early && <button onClick={() => setSkip(true)}>Хийж чадсангүй</button>}
      </div>
      {base?.source && <p className="muted small">Хуулиар заавал: {base.source}</p>}
      {skip && <Modal title="Яагаад хийж чадсангүй вэ?" onClose={() => setSkip(false)}><Skip j={j} onClose={() => setSkip(false)} /></Modal>}
    </article>
  )
}
function Skip({ j, onClose }: { j: Job; onClose: () => void }) {
  const { error, act } = useRun()
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(skipTask(j.task!.id, j.time, [reason, note.trim()].filter(Boolean).join('. ')), onClose) }}>
      <Chips label="Шалтгаан" value={reason} onChange={setReason} items={skipReasons.map((x) => [x, x])} />
      <Field label="Нэмж хэлэх зүйл (заавал биш)"><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
      <p className="muted">Менежерт очно.{j.task!.base?.source && ' Хуулиар заавал тул хийгдтэл биелээгүй гэж харагдана.'}</p>
      <Err>{error}</Err>
      <div className="actions"><button className="primary" disabled={!reason && !note.trim()}>Менежерт илгээх</button><button type="button" onClick={onClose}>Болих</button></div>
    </form>
  )
}

/** Менежерт: хэдэн ажил болсон, юу гацсан */
export function teamCounts(s: Parameters<typeof taskList>[0], now: Now) {
  const all = taskList(s).flatMap((t) => taskJobs(s, t, now.today))
  return { all: all.length, done: all.filter((j) => j.state === 'done').length, late: teamLate(s, now), gaps: taskGaps(s, now.today) }
}
function Team({ now }: { now: Now }) {
  const { s } = useStore()
  const x = useMemo(() => teamCounts(s, now), [s, now.today, now.time])
  return (
    <section><h2>Бүх ажилтны өнөөдөр</h2>
      <ul className="list"><li><a href="#tasks"><span><b>{x.done} / {x.all} ажил болсон</b><small>{x.late.length ? `${x.late.length} хоцорсон, хийгдээгүй` : 'хоцорсон ажил алга'}{x.gaps.length > 0 && ` · ${x.gaps.length} ажилд хүн дутуу`}</small></span>{x.late.length + x.gaps.length > 0 ? <Tag tone={x.late.length || x.gaps.some((g) => g.level === 'high') ? 'bad' : 'warn'}>! Харах</Tag> : <Tag tone="good">✓ Хэвийн</Tag>}</a></li></ul>
    </section>
  )
}

/** Бүртгэлийн хуудсан дээр: ажил дуусмагц дараагийнх руу хөтөлнө */
export function BackBar() {
  const now = useNow(), jobs = useJobs(now)
  let key: string | null = null
  try { key = sessionStorage.getItem(startedKey) } catch { /* байхгүй */ }
  if (!key) return null
  const open = jobs.some((j) => j.key === key && j.state === 'todo')
  const next = jobs.find((j) => j.state === 'todo' && (practicePosition || isDue(j, now)))
  return open ? <a className="back" href="#home">← Одоо хийх ажил</a>
    : <a className="back done" href="#home">✓ Болсон. {next ? `Дараагийнх: ${next.name}` : 'Одоо хийх ажил руу буцах'} →</a>
}
export const forgetJob = () => { try { sessionStorage.removeItem(startedKey) } catch { /* байхгүй */ } }
