import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const alias = {
  '@': path.resolve(import.meta.dirname, 'src'),
  '@shared': path.resolve(import.meta.dirname, 'shared'),
}

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: 'serveur', environment: 'node', include: ['tests/server/**/*.test.ts'], testTimeout: 30_000 } },
      {
        plugins: [react()],
        resolve: { alias },
        test: { name: 'interface', environment: 'jsdom', include: ['tests/ui/**/*.test.tsx'], setupFiles: ['tests/ui/setup.ts'] },
      },
    ],
  },
})
