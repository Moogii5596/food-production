import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { brand } from './brand'
import { OnlineApp } from './login'
import { StoreProvider } from './store'
import './style.css'

if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch((e) => console.error(e))

document.title = brand.name
document.documentElement.style.setProperty('--brand', brand.color)
// Датабаазын хаяг тохируулаагүй, эсвэл ?demo бол demo горим
const online = Boolean(import.meta.env.VITE_SUPABASE_URL) && !new URLSearchParams(location.search).has('demo')
createRoot(document.getElementById('root')!).render(<StrictMode>{online ? <OnlineApp><App /></OnlineApp> : <StoreProvider><App /></StoreProvider>}</StrictMode>)
