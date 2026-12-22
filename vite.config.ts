import { copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/** Adds a strict Content-Security-Policy to the built page: no inline or foreign scripts, connections to Supabase only. */
function csp(supabaseUrl: string): Plugin {
  const http = supabaseUrl ? new URL(supabaseUrl).origin : 'https://*.supabase.co'
  const policy = [
    `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `font-src 'self'`,
    `img-src 'self' data: blob: ${http}`, `connect-src 'self' ${http} ${http.replace(/^http/, 'ws')}`,
    `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`,
  ].join('; ')
  return {
    name: 'csp', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  }
}

/** GitHub Pages serves 404.html for unknown paths; making it the app lets links like /c/general open directly. */
const pages: Plugin = {
  name: 'github-pages', apply: 'build',
  closeBundle() { copyFileSync('dist/index.html', 'dist/404.html'); copyFileSync('CNAME', 'dist/CNAME') },
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    plugins: [react(), tailwindcss(), csp(env.VITE_SUPABASE_URL ?? ''), pages],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    build: { rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'supabase', test: /node_modules[\\/]@supabase/ }, { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ }] } } } },
    server: { host: '127.0.0.1', port: 5173, strictPort: true },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  }
})
