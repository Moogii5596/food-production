import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { brand } from './brand'
import { api, ApiError, auth, changePassword, emailOf, OnlineProvider, type Loaded } from './online'
import { Err, Field } from './ui'

/** Нэвтэрсэн эсэхээс хамаарч: нэвтрэх, нууц үг солих, эсвэл апп */
export function OnlineApp({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined)
  const [data, setData] = useState<Loaded | null>(null)
  const [blocked, setBlocked] = useState<ApiError | null>(null)

  useEffect(() => {
    const { data: { subscription } } = auth.onAuthStateChange((_, session) => setUserId(session?.user.id ?? null))
    return () => subscription.unsubscribe()
  }, [])
  const load = useCallback(async () => {
    try { setBlocked(null); setData(await api<Loaded>({ action: 'load' })) } catch (e) {
      if (!(e instanceof ApiError)) throw e
      setData(null); setBlocked(e)
      if (e.code === 'signed_out') void auth.signOut({ scope: 'local' })
    }
  }, [])
  const onBlocked = useCallback((e: ApiError) => {
    setData(null); setBlocked(e)
    if (e.code === 'signed_out') void auth.signOut({ scope: 'local' })
  }, [])
  // Хүн солигдоход өмнөх хүний өгөгдөл дэлгэцэд үлдэхгүй
  useEffect(() => { setData(null); if (userId) void load() }, [userId, load])

  if (userId === null) return <Gate title="Нэвтрэх"><LoginForm notice={blocked?.code === 'signed_out' ? blocked.message : null} /></Gate>
  if (userId && data) return <OnlineProvider key={userId} first={data} onBlocked={onBlocked}>{children}</OnlineProvider>
  if (blocked?.code === 'must_change') return <Gate title="Шинэ нууц үг"><p>Түр нууц үгээ солиод эхэлнэ.</p><PasswordForm onDone={load} /></Gate>
  if (blocked) return <Gate title="Нэвтэрч чадсангүй"><Err>{blocked.message}</Err><div className="actions"><button className="primary" onClick={load}>Дахин оролдох</button><button onClick={() => auth.signOut({ scope: 'local' })}>Гарах</button></div></Gate>
  return <Gate title={brand.name}><p role="status">Уншиж байна…</p></Gate>
}

const Gate = ({ title, children }: { title: string; children: ReactNode }) =>
  <main className="gate"><b className="gate-name">{brand.name}</b><div className="panel"><h1>{title}</h1>{children}</div><p><a href="?demo">Demo үзэх</a></p></main>

function LoginForm({ notice }: { notice: string | null }) {
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(notice)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error: x } = await auth.signInWithPassword({ email: emailOf(name), password })
    setBusy(false)
    if (x) setError(x.code === 'invalid_credentials' || x.code === 'validation_failed' ? 'Нэр эсвэл нууц үг буруу байна' : x.status === 429 ? 'Олон удаа оролдлоо. Түр хүлээгээд дахин оролдоно уу' : 'Сервертэй холбогдсонгүй. Дахин оролдоно уу')
  }
  return (
    <form onSubmit={submit}>
      <Field label="Нэвтрэх нэр"><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
      <Field label="Нууц үг"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></Field>
      <Err>{error}</Err>
      <button className="primary" disabled={busy}>{busy ? 'Түр хүлээнэ үү…' : 'Нэвтрэх'}</button>
      <p className="muted">Нэр нь ажилтны код (жишээ нь z0002). Нууц үгээ мартвал менежерээсээ шинээр авна.</p>
    </form>
  )
}

export function PasswordForm({ onDone }: { onDone?: () => void }) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setDone(false)
    if (a.length < 10) return setError('Хамгийн багадаа 10 тэмдэгт')
    if (a !== b) return setError('Хоёр нууц үг таарахгүй байна')
    setBusy(true); setError(null)
    try { await changePassword(a); setA(''); setB(''); setDone(true); onDone?.() } catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  return (
    <form onSubmit={submit}>
      <div className="fields">
        <Field label="Шинэ нууц үг (10+ тэмдэгт)"><input type="password" value={a} onChange={(e) => setA(e.target.value)} autoComplete="new-password" maxLength={72} required /></Field>
        <Field label="Дахин бичих"><input type="password" value={b} onChange={(e) => setB(e.target.value)} autoComplete="new-password" maxLength={72} required /></Field>
      </div>
      <Err>{error}</Err>
      <button className="primary" disabled={busy}>Солих</button> {done && <span role="status">✓ Солигдлоо</span>}
    </form>
  )
}
