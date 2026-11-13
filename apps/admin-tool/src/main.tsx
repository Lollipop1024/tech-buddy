import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppProvider } from './state/store'
import './styles/app.scss'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <AppProvider>
        <App />
      </AppProvider>
    </React.StrictMode>
  )
}
