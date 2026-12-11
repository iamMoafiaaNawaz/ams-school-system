import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { ErrorBoundary } from './components/ui/index.js'
import './styles.css'

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary pageName="AMS Application">
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      const hadController = Boolean(navigator.serviceWorker.controller)
      let reloaded = false
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded) return
        try {
          if (sessionStorage.getItem('ams-sw-reloaded') === '1') return
          sessionStorage.setItem('ams-sw-reloaded', '1')
        } catch {}
        reloaded = true
        window.location.reload()
      })
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((registration) => {
        try { registration.update() } catch {}
      }).catch((error) => {
        console.error('AMS offline support could not be started.', error)
      })
    })
  } else if (import.meta.env.DEV) {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        registration.unregister()
      }
    })
  }
}
