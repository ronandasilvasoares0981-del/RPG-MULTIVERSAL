import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')).render(
  <>
    <div className="bg-layer" aria-hidden="true" />
    <App />
  </>
)
