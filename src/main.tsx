import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { brand } from './brand'
import { StoreProvider } from './store'
import './style.css'

document.title = brand.name
document.documentElement.style.setProperty('--brand', brand.color)
createRoot(document.getElementById('root')!).render(<StrictMode><StoreProvider><App /></StoreProvider></StrictMode>)
