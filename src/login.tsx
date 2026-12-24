import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { brand } from './brand'
import { api, ApiError, auth, OnlineProvider, signIn, type Loaded } from './online'
import { Err } from './ui'

/** Нэвтэрсэн эсэхээс хамаарч: нэвтрэх дэлгэц эсвэл апп */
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

  if (userId === null) return <Gate title="Нэвтрэх"><SignIn notice={blocked?.code === 'signed_out' ? blocked.message : null} /></Gate>
  if (userId && data) return <OnlineProvider key={userId} first={data} onBlocked={onBlocked}>{children}</OnlineProvider>
  if (blocked) return <Gate title="Нэвтэрч чадсангүй"><Err>{blocked.message}</Err><div className="actions"><button className="primary" onClick={load}>Дахин оролдох</button><button onClick={() => auth.signOut({ scope: 'local' })}>Өөр хаягаар нэвтрэх</button></div></Gate>
  return <Gate title={brand.name}><p role="status">Уншиж байна…</p></Gate>
}

const Gate = ({ title, children }: { title: string; children: ReactNode }) =>
  <main className="gate"><b className="gate-name">{brand.name}</b><div className="panel"><h1>{title}</h1>{children}</div><p><a href="?demo">Demo үзэх</a></p></main>

function SignIn({ notice }: { notice: string | null }) {
  // Google-ээс буцахдаа алдаатай ирсэн бол
  const [error, setError] = useState(() => (new URLSearchParams(location.search).has('error') ? 'Google нэвтрэлт дуусаагүй. Дахин оролдоно уу.' : notice))
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true); setError(null)
    const { error: x } = await signIn()
    if (x) { setBusy(false); setError('Сервертэй холбогдсонгүй. Дахин оролдоно уу.') }
  }
  return (
    <>
      <p>Менежерт бүртгүүлсэн Gmail хаягаараа орно.</p>
      <Err>{error}</Err>
      <button className="primary" disabled={busy} onClick={go}>{busy ? 'Google руу шилжиж байна…' : 'Google-ээр нэвтрэх'}</button>
    </>
  )
}
