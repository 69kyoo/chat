// Runs the local backend and the site together: npm run dev:local
import { spawn } from 'node:child_process'
const backend = spawn(process.execPath, ['local/server.mjs'], { stdio: 'inherit' })
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit',
  env: { ...process.env, VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: 'local' } })
const stop = () => { backend.kill(); vite.kill(); process.exit() }
for (const p of [backend, vite]) p.on('exit', stop)
process.on('SIGINT', stop); process.on('SIGTERM', stop)
