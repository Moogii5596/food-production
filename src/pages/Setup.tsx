import { useState } from 'react'
import { saveSettings } from '../commands'
import { timeUb } from '../domain/dates'
import { useRun, useStore } from '../store'
import { Confirm, Err, Field, Num, num, personName, Table, Tabs } from '../ui'

export function SetupPage({ sub }: { sub: string }) {
  return <><h1>Тохиргоо</h1><Tabs current={sub === 'log' ? 'setup-log' : 'setup'} items={[['setup', 'Үндсэн'], ['setup-log', 'Өөрчлөлтийн түүх']]} />{sub === 'log' ? <Log /> : <Basics />}</>
}

function Log() {
  const { s } = useStore()
  return <Table limit={50} className="wrap" head={['Юу', 'Хэн', 'Хэзээ']} rows={[...s.audit].reverse().map((a, i, all) => ({ key: `${all.length - i}`, cells: [a.text, personName(s, a.by), timeUb(a.at)] }))} />
}

function Basics() {
  const { s, allow, reset, online } = useStore()
  const { error, act } = useRun()
  const x = s.settings
  const [f, setF] = useState({ headcount: String(x.headcount), budget: String(x.budgetPerPortion), seasoning: String(x.seasoning * 100), loss: String(x.productionLoss * 100), gasStove: x.gasStove, centralWater: x.centralWater })
  const [msg, setMsg] = useState('')
  const edit = allow('staff', 'edit')
  return (
    <>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); setMsg(''); act(saveSettings({ headcount: num(f.headcount), budgetPerPortion: num(f.budget), seasoning: num(f.seasoning) / 100, productionLoss: num(f.loss) / 100, gasStove: f.gasStove, centralWater: f.centralWater }), () => setMsg('✓ Хадгалагдлаа')) }}>
        <fieldset disabled={!edit}>
          <div className="fields">
            <Field label="Хооллох хүний тоо"><Num value={f.headcount} onChange={(v) => setF({ ...f, headcount: v })} /></Field>
            <Field label="Нэг порцын төсөв, ₮"><Num value={f.budget} onChange={(v) => setF({ ...f, budget: v })} /></Field>
            <Field label="Давс, амтлагч, %"><Num value={f.seasoning} onChange={(v) => setF({ ...f, seasoning: v })} /></Field>
            <Field label="Үйлдвэрлэлийн хаягдал, %"><Num value={f.loss} onChange={(v) => setF({ ...f, loss: v })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={f.gasStove} onChange={(e) => setF({ ...f, gasStove: e.target.checked })} /> Хийн зуухтай</label>
          <label className="check"><input type="checkbox" checked={f.centralWater} onChange={(e) => setF({ ...f, centralWater: e.target.checked })} /> Төвлөрсөн устай</label>
          <p className="muted">Зуух, усны сонголтоор үүргийн хуанли өөрчлөгдөнө.</p>
          <Err>{error}</Err>
          {edit && <button className="primary">Хадгалах</button>} <span role="status">{msg}</span>
        </fieldset>
      </form>
      {!online && <div className="panel"><h2>Demo өгөгдөл</h2><p className="muted">Өөрчлөлт зөвхөн энэ хөтчид хадгалагдана. Demo горимд нэвтрэлт байхгүй: хэн ч дээд сонголтоос өөр хүн болж чадна.</p>
          <Confirm className="danger" label="Demo-г шинээр эхлүүлэх" ask="Таны бүх өөрчлөлт устана." yes="Устгаад эхлүүлэх" onYes={reset} /></div>}
    </>
  )
}
