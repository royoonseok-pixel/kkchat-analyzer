import fs from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'workspace-sample-csv',
      configureServer(server) {
        server.middlewares.use('/api/sample-csv', (_req, res) => {
          const parentDir = path.resolve(__dirname, '..')
          const files = fs
            .readdirSync(parentDir)
            .filter((f) => f.toLowerCase().endsWith('.csv'))
          if (files.length === 0) {
            res.statusCode = 404
            res.end('No sample CSV found in workspace')
            return
          }
          const csvName = files[0]
          const fullPath = path.join(parentDir, csvName)
          res.setHeader('Content-Type', 'text/csv; charset=utf-8')
          res.setHeader(
            'X-Sample-Filename',
            encodeURIComponent(csvName),
          )
          fs.createReadStream(fullPath).pipe(res)
        })
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
