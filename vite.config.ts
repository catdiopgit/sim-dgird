import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // CSP sans 'unsafe-inline' sur style-src : les fenêtres modales (Radix →
      // react-remove-scroll) passent par une feuille de style construite au
      // lieu d'une balise <style> (voir src/lib/csp/styleSingleton.ts).
      'react-style-singleton': fileURLToPath(new URL('./src/lib/csp/styleSingleton.ts', import.meta.url)),
    },
  },
})
