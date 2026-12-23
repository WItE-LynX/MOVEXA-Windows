import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app.css'
import './styles/player.css'
import { App } from './App'

// The onboarding route renders without the app shell; keep its own scroll reset.
window.addEventListener('hashchange', () => {
  const onboarding = document.querySelector('.onboarding-panel-body')
  if (onboarding) onboarding.scrollTop = 0
})

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>
)
