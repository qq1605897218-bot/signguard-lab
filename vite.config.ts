import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const workerPath = fileURLToPath(new URL('./wrangler.jsonc', import.meta.url))
const { config, error } = ts.readConfigFile(workerPath, ts.sys.readFile)
if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))

export default defineConfig({
  base: './',
  plugins: [react()],
  define: { 'import.meta.env.SIGNGUARD_PUBLIC_URL': JSON.stringify(config.vars.APP_PUBLIC_URL) },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          pdfjs: ['pdfjs-dist'],
          mammoth: ['mammoth'],
        },
      },
    },
  },
})
