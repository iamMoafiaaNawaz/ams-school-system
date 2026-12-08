import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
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
