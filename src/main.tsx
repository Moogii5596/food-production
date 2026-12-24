import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { brand } from './brand'
import './style.css'

document.title = brand.name
document.documentElement.style.setProperty('--brand', brand.color)
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
