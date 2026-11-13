import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const API = `http://127.0.0.1:${process.env.PROMETHEE_PORT ?? '4317'}`

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@shared': path.resolve(import.meta.dirname, 'shared'),
    },
  },
  // En développement, l'interface (5173) relaie /api vers le serveur local (4317).
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': { target: API, changeOrigin: false } } },
  // Les polices restent des fichiers : la politique de sécurité du serveur refuse les polices en « data: ».
  // Cible CSS : Chrome, Edge et Firefox des douze derniers mois pour la console, plus Safari (macOS et iOS) pour la présentation publiée seule.
  // Le minificateur ajoute préfixes et replis pour ces navigateurs. Safari 18 couvre ses deux dernières versions majeures.
  build: { outDir: 'dist', sourcemap: false, target: 'es2023', cssTarget: ['chrome142', 'edge142', 'firefox145', 'safari18', 'ios18'], assetsInlineLimit: 0 },
})
