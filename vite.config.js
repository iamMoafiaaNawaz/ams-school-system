import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/xlsx/')) return 'spreadsheet'
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{js,jsx}'],
    environmentMatchGlobs: [
      ['**/*.smoke.test.{js,jsx}', 'jsdom'],
      ['**/MonthPicker.test.{js,jsx}', 'jsdom'],
    ],
  },
})
