import { useState } from 'react'
import { completeDuty, discardSample, logTemp, saveDoc, saveSelfCheck, takeSample } from '../commands'
import { addDays, daysBetween, timeUb } from '../domain/dates'
import { dutyStatus, pointLimit, pointOk, sampleRule, tempChecksPerDay } from '../domain/hygiene'
import { recipeOf } from '../domain/production'
import { sortOrders } from '../domain/reports'
import { checkQuestions, checkScore, checkSections } from '../domain/selfcheck'
import type { Answer, ContractDoc, TempPoint } from '../domain/types'
import { useRun, useStore } from '../store'
import { seesDishes } from '../sync'
import { Chips, Confirm, Empty, Err, Field, Modal, Num, num, personName, Table, Tabs, Tag } from '../ui'

export function HygienePages({ sub }: { sub: string }) {
  const { s, userId } = useStore()
  const dishes = seesDishes(s, userId)
  const tabs: [string, string][] = [['hygiene', 'Хэм'], ['hygiene-samples', 'Дээж'], ['hygiene-duties', 'Үүргийн хуанли'], ['hygiene-docs', 'Гэрээ, гэрчилгээ'], ['hygiene-check', '50 асуулт']]
  const page = sub === 'samples' && dishes ? <Samples /> : sub === 'duties' ? <Duties /> : sub === 'docs' ? <Docs /> : sub === 'check' ? <SelfCheckPage /> : <Temps />
  return <><h1>Эрүүл ахуй</h1><Tabs current={sub ? `hygiene-${sub}` : 'hygiene'} items={tabs.filter(([k]) => dishes || k !== 'hygiene-samples')} />{page}</>
}

function Temps() {
  const { s, today, allow } = useStore()
  const recent = [...s.tempLogs].reverse().slice(0, 40)
  return (
    <>
      <p className="muted">Өдөрт {tempChecksPerDay} удаа хэмжинэ.</p>
      <div className="grid">{s.tempPoints.map((p) => <TempCard key={p.id} p={p} logs={s.tempLogs.filter((l) => l.day === today && l.pointId === p.id)} edit={allow('hygiene', 'edit')} />)}</div>
      <h2>Сүүлийн хэмжилт</h2>
      <Table limit={12} head={['Цэг', 'Хэм', 'Хэзээ', 'Хэн']} rows={recent.map((l) => ({ key: l.id, cells: [<>{s.tempPoints.find((p) => p.id === l.pointId)?.name}{l.action && <small>{l.action}</small>}</>, <>{l.temp}°C {l.ok ? '' : <Tag tone="bad">! нормоос гадуур</Tag>}</>, timeUb(l.at), personName(s, l.by)] }))} />
    </>
  )
}
function TempCard({ p, logs, edit }: { p: TempPoint; logs: { temp: number; ok: boolean }[]; edit: boolean }) {
  const { error, act } = useRun()
  const [t, setT] = useState('')
  const [action, setAction] = useState('')
  const bad = Number.isFinite(num(t)) && !pointOk(p, num(t))
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); act(logTemp(p.id, num(t), action), () => { setT(''); setAction('') }) }}>
      <div className="head"><h2>{p.name}</h2><Tag tone={logs.length >= tempChecksPerDay ? 'good' : 'warn'}>{logs.length} / {tempChecksPerDay}</Tag></div>
      <p>Норм <b>{pointLimit(p)}</b><small>{p.source}</small></p>
      <p>Өнөөдөр: {logs.length ? logs.map((l) => `${l.temp}°C${l.ok ? '' : ' !'}`).join(', ') : 'хэмжээгүй'}</p>
      {edit && <>
        <div className="filters"><Num label={`${p.name}: хэм`} placeholder="°C" value={t} onChange={setT} className={bad ? 'bad' : ''} /><button className="primary">Бүртгэх</button></div>
        {bad && <Field label="Нормоос гадуур. Юу хийв?"><input value={action} maxLength={300} onChange={(e) => setAction(e.target.value)} /></Field>}
        <Err>{error}</Err></>}
    </form>
  )
}

function Samples() {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const sampled = new Set(s.samples.map((x) => x.orderId))
  const need = sortOrders(s.orders.filter((o) => (o.status === 'done' || o.status === 'started') && o.day >= addDays(today, -1) && !sampled.has(o.id)))
  const edit = allow('hygiene', 'edit')
  const kept = s.samples.filter((x) => !x.discardedDay)
  const name = (id: string) => { const o = s.orders.find((x) => x.id === id)!; return <>{recipeOf(s, o).name}<small>{o.day}, {o.meal.toLowerCase()}</small></> }
  return (
    <>
      <p className="muted">Хоол бүрээс {sampleRule.grams} г-аас доошгүй, 0–4°C-т {sampleRule.days} хоног. Зөрсөн заалтуудаас хатууг нь авсан.</p>
      <Err>{error}</Err>
      {need.length > 0 && <><h2>Дээж авах</h2><ul className="list">{need.map((o) => <li key={o.id}><div><span><b>{recipeOf(s, o).name}</b><small>{o.day}, {o.meal.toLowerCase()}</small></span>{edit && <button className="primary" onClick={() => act(takeSample(o.id, sampleRule.grams))}>{sampleRule.grams} г авсан</button>}</div></li>)}</ul></>}
      <h2>Хадгалж байгаа <small className="inline">{kept.length}</small></h2>
      <Table head={['Хоол', 'Хүртэл', 'Хэмжээ', 'Авсан', '']} rows={kept.map((x) => ({ key: x.id, cells: [name(x.orderId), x.keepUntil < today ? <Tag tone="warn">хугацаа болсон</Tag> : x.keepUntil, `${x.grams} г`, personName(s, x.by), edit && x.keepUntil < today ? <button onClick={() => act(discardSample(x.id))}>Устгасан</button> : null] }))} />
      <h2>Устгасан</h2>
      <Table head={['Хоол', 'Авсан', 'Устгасан']} rows={s.samples.filter((x) => x.discardedDay).slice(-20).reverse().map((x) => ({ key: x.id, cells: [name(x.orderId), x.takenDay, x.discardedDay] }))} />
    </>
  )
}

function Duties() {
  const { s, today, allow } = useStore()
  const { error, act } = useRun()
  const [evidence, setEvidence] = useState<Record<string, string>>({})
  const all = dutyStatus(s, today)
  const [show, setShow] = useState<'due' | 'soon' | 'all'>('due')
  const lists = { due: all.filter((d) => d.daysLeft <= 0), soon: all.filter((d) => d.daysLeft > 0 && d.daysLeft <= 14), all }
  const list = lists[show]
  return (
    <>
      <p className="muted">Давтамжийг хууль, дүрмийн заалтаас авсан. Хариуцагч нь санал. Мэргэжлийн байгууллагаар баталгаажуулна.</p>
      <Chips label="Хугацаагаар" value={show} onChange={setShow} items={[['due', 'Одоо хийх', lists.due.length], ['soon', '14 хоногт', lists.soon.length], ['all', 'Бүгд', all.length]]} />
      <Err>{error}</Err>
      {list.length === 0 && <Empty>Энэ хугацаанд хийх ажил алга.</Empty>}
      <ul className="list">{list.map(({ duty: d, last, next, daysLeft, doneToday }) => (
        <li key={d.id}><div>
          <span><b>{d.name}</b><small>{d.owner} · {d.source} · сүүлд {last ?? 'бүртгэлгүй'} · дараагийн {next}{d.perDay > 1 && ` · өнөөдөр ${doneToday}/${d.perDay}`}</small>
            {allow('hygiene', 'edit') && daysLeft <= 14 && <span className="filters">
              {d.evidence && <input aria-label={`${d.name}: баримт`} placeholder="Акт, баримтын дугаар" value={evidence[d.id] ?? ''} onChange={(e) => setEvidence({ ...evidence, [d.id]: e.target.value })} />}
              <button onClick={() => act(completeDuty(d.id, evidence[d.id] ?? ''), () => setEvidence({ ...evidence, [d.id]: '' }))}>Хийсэн</button></span>}
          </span>
          {daysLeft < 0 ? <Tag tone="bad">! {-daysLeft} хоног хоцорсон</Tag> : daysLeft === 0 ? <Tag tone="warn">Өнөөдөр</Tag> : <Tag tone={daysLeft <= 14 && d.everyDays > 7 ? 'warn' : 'good'}>{daysLeft} хоног</Tag>}
        </div></li>
      ))}</ul>
    </>
  )
}

function Docs() {
  const { s, today, allow } = useStore()
  const [edit, setEdit] = useState<ContractDoc | 'new' | null>(null)
  const canEdit = allow('hygiene', 'approve')
  return (
    <>
      <p className="muted">30 ба 7 хоногийн өмнө самбарт сануулна.</p>
      {canEdit && <p><button className="primary" onClick={() => setEdit('new')}>+ Гэрээ, гэрчилгээ</button></p>}
      {edit && <Modal title={edit === 'new' ? 'Шинэ гэрээ, гэрчилгээ' : edit.name} onClose={() => setEdit(null)}><DocForm d={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /></Modal>}
      <Table head={['Нэр', 'Үлдсэн', 'Дуусах', '']} rows={[...s.docs].sort((a, b) => a.to.localeCompare(b.to)).map((d) => {
        const left = daysBetween(today, d.to)
        return { key: d.id, cells: [<>{d.name}<small>{d.party}</small></>, <Tag tone={left <= 7 ? 'bad' : left <= 30 ? 'warn' : 'good'}>{left < 0 ? '! дууссан' : `${left} хоног`}</Tag>, d.to, canEdit ? <button onClick={() => setEdit(d)} aria-label={`${d.name} засах`}>Засах</button> : null] }
      })} />
    </>
  )
}
function DocForm({ d, onClose }: { d: ContractDoc | null; onClose: () => void }) {
  const { today } = useStore()
  const { error, act } = useRun()
  const [f, setF] = useState({ name: d?.name ?? '', party: d?.party ?? '', from: d?.from ?? today, to: d?.to ?? addDays(today, 365) })
  return <form onSubmit={(e) => { e.preventDefault(); act(saveDoc(d?.id ?? null, f), onClose) }}><div className="fields">
    <Field label="Нэр"><input value={f.name} maxLength={150} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <Field label="Байгууллага"><input value={f.party} maxLength={150} onChange={(e) => setF({ ...f, party: e.target.value })} /></Field>
    <Field label="Эхлэх"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
    <Field label="Дуусах"><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
  </div><Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div></form>
}

const answerNames: Record<Answer, string> = { yes: 'Тийм', no: 'Үгүй', na: 'Хамаарахгүй' }
function SelfCheckPage() {
  const { s, allow } = useStore()
  const { error, act } = useRun()
  const last = s.selfChecks.at(-1)
  const [answers, setAnswers] = useState<Record<number, Answer> | null>(null)
  const show = answers ?? last?.answers ?? {}
  const score = checkScore(show)
  const failed = checkQuestions.filter((q) => show[q.no] === 'no').sort((a, b) => b.points - a.points)
  return (
    <>
      <p className="muted">Байцаагч ирэхээс өмнө өөрийгөө шалгана. Эх: ХХААХҮ-ийн сайдын А/166 (2025), хуудас 8.10.1. Асуултыг товчилсон.</p>
      <div className="kpis three">
        <div><small>{answers ? 'Одоогийн' : last ? last.day : 'Шалгалт хийгээгүй'}</small><strong>{score.answered ? `${score.percent.toFixed(0)}%` : '–'}</strong><small>{score.answered ? score.level : ''}</small></div>
        <div><small>Хангаагүй оноо</small><strong>{score.failed} / {score.applicable}</strong><small>30%-аас дээш дунд, 50%-аас дээш их</small></div>
        <div><small>Хариулсан</small><strong>{score.answered} / 50</strong><small>{personName(s, last?.by ?? null)}</small></div>
      </div>
      {!answers && failed.length > 0 && <section><h2>Засах дараалал</h2><Table head={['Асуулт', 'Оноо']} rows={failed.map((q) => ({ key: String(q.no), cells: [`${q.no}. ${q.text}`, q.points] }))} /></section>}
      {!answers && allow('hygiene', 'approve') && <div className="actions"><button className="primary" onClick={() => setAnswers({})}>Шинэ шалгалт эхлэх</button>{last && <button onClick={() => setAnswers(last.answers)}>Өмнөхөөс үргэлжлүүлэх</button>}</div>}
      {answers && <>
        {checkSections.map((sec) => <section key={sec.from}><h2>{sec.name}</h2>{checkQuestions.filter((q) => q.no >= sec.from && q.no <= sec.to).map((q) => (
          <fieldset className="question" key={q.no}><legend>{q.no}. {q.text} <small className="inline">{q.points} оноо</small></legend>
            {(Object.keys(answerNames) as Answer[]).map((a) => <label key={a}><input type="radio" name={`q${q.no}`} checked={answers[q.no] === a} onChange={() => setAnswers({ ...answers, [q.no]: a })} /> {answerNames[a]}</label>)}
          </fieldset>))}</section>)}
        <Err>{error}</Err>
        <div className="actions sticky"><button className="primary" onClick={() => act(saveSelfCheck(answers), () => { setAnswers(null); window.scrollTo(0, 0) })}>Хадгалах ({score.answered}/50)</button><Confirm label="Болих" ask="Хариулт устана." onYes={() => setAnswers(null)} /></div>
      </>}
    </>
  )
}
