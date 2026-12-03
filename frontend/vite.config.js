import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { readFileSync, statSync } from 'node:fs'
import { ensureSpellDict } from './scripts/spell-dict.mjs'

// Diccionario del corrector ortográfico (src/lib/spell/es-MX.words.txt, no se
// versiona): se genera antes de compilar o de arrancar el servidor de desarrollo.
const spellDict = () => ({
  name: 'spell-dict',
  async buildStart() {
    const n = await ensureSpellDict()
    if (n) this.info?.(`diccionario es-MX generado (${n} palabras)`)
  },
})

// Service worker (src/sw/sw.js → /sw.js): al compilar se le inyecta la lista
// de todos los assets para que la app entera funcione sin conexión. Los
// grandes (> 3 MB: el compilador WASM) se descargan en segundo plano tras
// instalar, para no bloquear la instalación en conexiones malas.
const BIG_BYTES = 3 * 1024 * 1024
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const precache = []
    const big = []
    const sizes = {}
    for (const [name, f] of Object.entries(bundle)) {
      if (name.endsWith('.html') || name.endsWith('.map')) continue
      const size = f.type === 'chunk' ? Buffer.byteLength(f.code) : f.source.length
      ;(size > BIG_BYTES ? big : precache).push('/' + name)
      sizes['/' + name] = size
    }
    for (const n of ['icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png']) {
      precache.push('/' + n)
      sizes['/' + n] = statSync(new URL('./public/' + n, import.meta.url)).size
    }
    const version = Date.now().toString(36)
    const src = readFileSync(new URL('./src/sw/sw.js', import.meta.url), 'utf8')
      .replace('__VERSION__', JSON.stringify(version))
      .replace('__PRECACHE__', JSON.stringify(precache.sort()))
      .replace('__BIG__', JSON.stringify(big.sort()))
      .replace('__SIZES__', JSON.stringify(sizes))
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: src })
  },
})

export default defineConfig({
  plugins: [spellDict(), svelte(), serviceWorker()],
  preview: {
    proxy: {
      '/api': { target: process.env.API_TARGET ?? 'http://localhost:8080', ws: true },
    },
  },
  server: {
    port: 5173,
    proxy: {
      // ws: true reenvía también el WebSocket de edición colaborativa.
      // API_TARGET permite apuntar a otro backend (por defecto el local en :8080).
      '/api': { target: process.env.API_TARGET ?? 'http://localhost:8080', ws: true },
    },
  },
})
