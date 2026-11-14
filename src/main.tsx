import '@fontsource-variable/bricolage-grotesque/opsz.css'
import '@fontsource-variable/geist/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import './styles/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { poserLaCellule } from './lib/pixels.ts'

// La cellule des motifs tombe sur des pixels d'écran entiers dès la première image (lib/pixels.ts).
poserLaCellule()

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}
