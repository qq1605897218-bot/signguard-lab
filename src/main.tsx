import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { initLiquidGlassFX } from './iosGlass'
import './styles.css'

initLiquidGlassFX()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
