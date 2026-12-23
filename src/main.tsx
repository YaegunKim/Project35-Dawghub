import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Amplify } from 'aws-amplify'
import '@aws-amplify/ui-react/styles.css'
import { App } from './app/App'
import { ThemeProvider } from './app/ThemeContext'
import { GlobalStyles } from './design-system/GlobalStyles'
import { ToastProvider } from './design-system/Toast/Toast'
import { queryClient } from './lib/queryClient'
import outputs from '../amplify_outputs.json'
import './i18n'

Amplify.configure(outputs)

// vite-plugin-pwa's autoUpdate activates a new service worker as soon as it installs, but the
// page that's open keeps running the old precached build — so an installed app showed a deploy
// only on the launch after next. Reload into the new build once it takes over (not on the very
// first install, when there was no old build), and check again whenever the app comes back to
// the foreground, to catch deploys made while it sat in the background.
if ('serviceWorker' in navigator) {
  let controlled = navigator.serviceWorker.controller != null
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controlled) window.location.reload()
    controlled = true
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <GlobalStyles />
          <ToastProvider>
            <App />
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </StrictMode>,
)
