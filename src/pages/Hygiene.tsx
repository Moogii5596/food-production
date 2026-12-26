import { useState } from 'react'
import { retirePoint, saveDoc, savePoint, saveSelfCheck } from '../commands'
import { addDays, daysBetween } from '../domain/dates'
import { dutyStatus } from '../domain/tasks'
import { pointLimit, pointsOn, sampleRule } from '../domain/hygiene'
import { canVerify } from '../domain/inspection'
import { recipeOf } from '../domain/production'
import { checkQuestions, checkScore, checkSections } from '../domain/selfcheck'
import type { Answer, ContractDoc, TempPoint } from '../domain/types'
import { useRun, useStore } from '../store'
import { seesDishes } from '../sync'
import { Chips, Confirm, Err, Field, Modal, Num, num, personName, Table, Tabs, Tag } from '../ui'
import { HygieneRecords } from './HygieneRecords'
import { DutyList, HygieneToday, SamplesDue, Violations } from './HygieneToday'

export function HygienePages({ sub }: { sub: string }) {
  const { s, userId } = useStore()
  const dishes = seesDishes(s, userId)
  const tabs: [string, string][] = [['hygiene', 'Өнөөдөр'], ['hygiene-violations', 'Зөрчил'], ['hygiene-duties', 'Үүргийн хуанли'], ['hygiene-samples', 'Дээж'], ['hygiene-records', 'Бүртгэл'], ['hygiene-docs', 'Гэрээ, гэрчилгээ'], ['hygiene-check', '50 асуулт']]
  const page = sub === 'samples' && dishes ? <Samples /> : sub === 'duties' ? <Duties /> : sub === 'docs' ? <Docs /> : sub === 'check' ? <SelfCheckPage /> : sub === 'points' && canVerify(s, userId) ? <Points /> : sub === 'violations' ? <Violations /> : sub === 'records' ? <HygieneRecords /> : <HygieneToday />
  return <><h1>Эрүүл ахуй</h1><Tabs current={sub && sub !== 'points' ? `hygiene-${sub}` : 'hygiene'} items={tabs.filter(([k]) => dishes || k !== 'hygiene-samples')} />{page}</>
}

/** Кемп бүр хөргөгч, агуулахын тоо өөр */
function Points() {
  const { s, today } = useStore()
  const { error, act } = useRun()
  const [edit, setEdit] = useState<TempPoint | 'new' | null>(null)
  return (
    <>
      <p><a href="#hygiene">← Өнөөдөр</a></p>
      <div className="head"><h2>Хэмжих цэг</h2><button className="primary" onClick={() => setEdit('new')}>+ Цэг нэмэх</button></div>
      <p className="muted">Хөргөгч, хөлдөөгч, агуулах бүрийг нэмнэ. Хасахад өмнөх бүртгэл үлдэнэ.</p>
      <Err>{error}</Err>
      <ul className="list">{pointsOn(s, today).map((p) => <li key={p.id}><div><span><b>{p.name}</b><small>{pointLimit(p)} · {p.source}</small></span><span className="yesno"><button onClick={() => setEdit(p)} aria-label={`${p.name} засах`}>Засах</button><Confirm label="Хасах" ask="Өнөөдрөөс хэмжихгүй юу?" onYes={() => act(retirePoint(p.id))} /></span></div></li>)}</ul>
      {edit && <Modal title={edit === 'new' ? 'Шинэ цэг' : edit.name} onClose={() => setEdit(null)}><PointForm p={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /></Modal>}
    </>
  )
}
function PointForm({ p, onClose }: { p: TempPoint | null; onClose: () => void }) {
  const { error, act } = useRun()
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n)), read = (t: string) => (t.trim() ? num(t) : null)
  const [f, setF] = useState({ name: p?.name ?? '', min: text(p ? p.min : 0), max: text(p ? p.max : 5), minHumidity: text(p?.minHumidity), maxHumidity: text(p?.maxHumidity) })
  const field = (key: keyof typeof f, label: string) => <Field label={label}><Num value={f[key]} onChange={(v) => setF({ ...f, [key]: v })} /></Field>
  return <form onSubmit={(e) => { e.preventDefault(); act(savePoint(p?.id ?? null, { name: f.name, min: read(f.min), max: num(f.max), minHumidity: read(f.minHumidity), maxHumidity: read(f.maxHumidity) }), onClose) }}>
    <Field label="Нэр"><input value={f.name} maxLength={100} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
    <div className="fields">{field('min', 'Доод хэм, °C (байхгүй бол хоосон)')}{field('max', 'Дээд хэм, °C')}{field('minHumidity', 'Доод чийглэг, % (агуулахад)')}{field('maxHumidity', 'Дээд чийглэг, %')}</div>
    <p className="muted">Хөргөгч 0…5°C, хөлдөөгч −18°C ба доош (А/406, 7.10). Агуулах 15…22°C, 30…60% (4-р бүлгийн 9).</p>
    <Err>{error}</Err><div className="actions"><button className="primary">Хадгалах</button><button type="button" onClick={onClose}>Болих</button></div></form>
}

function Samples() {
  const { s, today } = useStore()
  const kept = s.samples.filter((x) => !x.discardedDay && x.keepUntil >= today)
  const name = (id: string) => { const o = s.orders.find((x) => x.id === id)!; return <>{recipeOf(s, o).name}<small>{o.day}, {o.meal.toLowerCase()}</small></> }
  return (
    <>
      <p className="muted">Хоол бүрээс {sampleRule.grams} г-аас доошгүй, 0–4°C-т {sampleRule.days} хоног. Зөрсөн заалтуудаас хатууг нь авсан.</p>
      <h2>Авах, устгах</h2><SamplesDue />
      <h2>Хадгалж байгаа <small className="inline">{kept.length}</small></h2>
      <Table head={['Хоол', 'Хүртэл', 'Хэмжээ', 'Авсан']} rows={kept.map((x) => ({ key: x.id, cells: [name(x.orderId), x.keepUntil, `${x.grams} г`, personName(s, x.by)] }))} />
      <h2>Устгасан</h2>
      <Table head={['Хоол', 'Авсан', 'Устгасан']} rows={s.samples.filter((x) => x.discardedDay).slice(-20).reverse().map((x) => ({ key: x.id, cells: [name(x.orderId), x.takenDay, x.discardedDay] }))} />
    </>
  )
}

function Duties() {
  const { s, today } = useStore()
  const all = dutyStatus(s, today)
  const [show, setShow] = useState<'due' | 'soon' | 'all'>('due')
  const lists = { due: all.filter((d) => d.daysLeft <= 0), soon: all.filter((d) => d.daysLeft > 0 && d.daysLeft <= 14), all }
  return (
    <>
      <p className="muted">Давтамжийг хууль, дүрмийн заалтаас авсан. Цаг, хариуцагчийг «Ажлын хуваарь»-т тогтооно. Мэргэжлийн байгууллагаар баталгаажуулна.</p>
      <Chips label="Хугацаагаар" value={show} onChange={setShow} items={[['due', 'Одоо хийх', lists.due.length], ['soon', '14 хоногт', lists.soon.length], ['all', 'Бүгд', all.length]]} />
      <DutyList list={lists[show]} />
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
      {!answers && failed.length > 0 && <section><h2>Засах дараалал</h2><p><a href="#hygiene-violations">Зөрчил болгож, хариуцагч оноох</a></p><Table head={['Асуулт', 'Оноо']} rows={failed.map((q) => ({ key: String(q.no), cells: [`${q.no}. ${q.text}`, q.points] }))} /></section>}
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
