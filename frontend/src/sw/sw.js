// Service worker de nullpointer writer: hace la aplicación instalable y le
// permite abrirse sin conexión. vite.config.js (plugin «service-worker»)
// inyecta la versión y las listas de assets al compilar y lo publica como /sw.js.
//
// Toda la app (JS, CSS, workers, el compilador WASM de typst, el diccionario,
// iconos) se guarda para funcionar sin conexión. Pensado para conexiones
// inestables: lo pequeño se descarga al instalar con reintentos; lo grande
// (> 3 MB, p. ej. el compilador de ~11 MB comprimido) se completa en segundo
// plano y se reintenta cuando vuelve la red (la página envía «fill»), sin
// bloquear la instalación ni volver a descargar lo que ya está guardado.
//
// Estrategias:
//   - navegación (index.html): red primero con plazo corto; si no responde, la copia guardada.
//   - /assets/* (nombres con hash, inmutables): caché primero.
//   - API de lectura: red primero y, sin red (o si tarda y hay copia), la última respuesta guardada
//     (proyectos, archivos, fuentes y paquetes del compilador del navegador…).
//     Lo direccionado por contenido (fuentes, paquetes, páginas por hash,
//     archivos de la vista previa con versión) se sirve de la caché directamente.
//   - Lo demás (WebSocket, escrituras, PDF, .zip, enlaces públicos) no se toca.
//
// El texto de los documentos no vive aquí sino en IndexedDB (lib/offline/).

const VERSION = __VERSION__
const PRECACHE = __PRECACHE__
// Assets grandes: se descargan en segundo plano tras activar.
const BIG = __BIG__
const ALL = [...PRECACHE, ...BIG]
// Tamaño (bytes, sin comprimir) de cada asset: avance de la primera carga.
const SIZES = __SIZES__
const SHELL = `shell-${VERSION}`
const ASSETS = 'assets-v1'
const API = 'api-v1'
const FONTS = 'fonts-v1'
const MAX_API_ENTRIES = 1500
// Plazos antes de usar la copia guardada (conexiones lentas o que se cuelgan).
const NAV_TIMEOUT = 3000
const API_TIMEOUT = 6000

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL)
      for (const url of ['/', '/manifest.webmanifest']) await store(shell, url).catch(() => {})
      // Lo pequeño ahora (con reintentos y avisando del avance); si algo
      // falla, la instalación sigue y fill() lo completa más tarde.
      await fillList(PRECACHE)
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL, ASSETS, API, FONTS])
      for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k)
      // Assets de compilaciones anteriores que ya no se usan.
      const current = new Set(ALL.map((u) => new URL(u, self.location.origin).href))
      const assets = await caches.open(ASSETS)
      for (const req of await assets.keys()) {
        if (!current.has(req.url)) await assets.delete(req)
      }
      await self.clients.claim()
    })(),
  )
  // Completar en segundo plano lo que falte (el compilador WASM, sobre todo).
  event.waitUntil(fill())
})

self.addEventListener('message', (event) => {
  // Al cerrar sesión: olvidar las respuestas de la API (datos de esa cuenta).
  if (event.data?.type === 'clear-api') event.waitUntil(caches.delete(API))
  // La página abrió o volvió la red: completar lo que falte y avisar del estado.
  if (event.data?.type === 'fill') event.waitUntil(fill())
})

// Lee el cuerpo entero (avisando de los bytes leídos) y devuelve una
// respuesta nueva. Chrome no guarda en Cache Storage respuestas grandes en
// streaming ni leídas con blob() (el compilador WASM de ~30 MB falla con
// «Cache.put() encountered a network error»); leídas por trozos o con
// arrayBuffer, sí. El cuerpo ya viene descomprimido: sin Content-Encoding.
async function buffered(res, onProgress) {
  let body
  if (onProgress && res.body) {
    const reader = res.body.getReader()
    const chunks = []
    let n = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      n += value.byteLength
      onProgress(n)
    }
    body = new Uint8Array(n)
    let off = 0
    for (const c of chunks) body.set(c, off), (off += c.byteLength)
  } else {
    body = await res.arrayBuffer()
  }
  const headers = new Headers(res.headers)
  headers.delete('Content-Encoding')
  headers.delete('Content-Length')
  headers.delete('Transfer-Encoding')
  return new Response(body, { status: res.status, statusText: res.statusText, headers })
}

async function missing(cache, url) {
  return !(await cache.match(url))
}

// Descarga y guarda una URL con reintentos (1 s, 3 s, 9 s).
async function store(cache, url, onProgress) {
  let last
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000 * 3 ** (i - 1)))
    try {
      const res = await fetch(url, { cache: 'no-cache' })
      if (res.ok) return await cache.put(url, await buffered(res, onProgress))
      last = new Error(`HTTP ${res.status}`)
      if (res.status === 404) break // de otra compilación: no insistir
    } catch (e) {
      last = e
    }
    onProgress?.(0)
  }
  throw last
}

// ---- avance del guardado (bytes), para la pantalla de primera carga ----
const TOTAL = ALL.reduce((n, u) => n + (SIZES[u] ?? 0), 0)
let cachedBytes = 0 // de los assets ya guardados
let missingCount = ALL.length
const inflight = new Map() // url -> bytes leídos de la descarga en curso
let lastReport = 0

async function report(force = false) {
  const now = Date.now()
  if (!force && now - lastReport < 200) return
  lastReport = now
  let done = cachedBytes
  for (const n of inflight.values()) done += n
  const msg = {
    type: 'offline-status',
    done: Math.min(done, TOTAL),
    total: TOTAL,
    files: ALL.length - missingCount,
    filesTotal: ALL.length,
    ready: missingCount === 0,
    version: VERSION,
  }
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage(msg)
}

// Guarda lo que falte de `list` (de dos en dos para no saturar una red mala;
// lo pequeño primero) avisando del avance sobre el total de la versión.
async function fillList(list) {
  const assets = await caches.open(ASSETS)
  const pending = []
  cachedBytes = 0
  missingCount = 0
  for (const url of ALL) {
    if (await missing(assets, url)) {
      missingCount++
      if (list.includes(url)) pending.push(url)
    } else cachedBytes += SIZES[url] ?? 0
  }
  await report(true)
  pending.sort((a, b) => (SIZES[a] ?? 0) - (SIZES[b] ?? 0))
  const worker = async () => {
    for (let url; (url = pending.shift()); ) {
      try {
        await store(assets, url, (n) => {
          inflight.set(url, n)
          report()
        })
        cachedBytes += SIZES[url] ?? 0
        missingCount--
      } catch {
        /* se reintenta con el próximo «fill» (p. ej. al volver la red) */
      }
      inflight.delete(url)
      await report(true)
    }
  }
  await Promise.all([worker(), worker()])
}

let filling = null
function fill() {
  if (filling) {
    report(true) // una página nueva quiere saber cómo va
    return filling
  }
  filling = fillList(ALL).finally(() => (filling = null))
  return filling
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Tipografía de la interfaz (Inter, de Google Fonts): también sin conexión.
  if (url.origin === 'https://fonts.gstatic.com') {
    event.respondWith(cacheFirst(FONTS, req))
    return
  }
  if (url.origin === 'https://fonts.googleapis.com') {
    event.respondWith(networkFirst(FONTS, req))
    return
  }
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    event.respondWith(navigate(req))
    return
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(ASSETS, req))
    return
  }
  if (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(networkFirst(SHELL, req))
    return
  }
  if (url.pathname.startsWith('/api/')) {
    if (!cacheableAPI(url)) return
    event.respondWith(immutableAPI(url) ? cacheFirst(API, req) : networkFirst(API, req, true))
  }
})

// Rutas de la API que no se guardan: tiempo real, escrituras, descargas
// puntuales, enlaces públicos y OAuth/MCP.
function cacheableAPI(url) {
  const p = url.pathname
  if (/\/(ws|pdf|export\.zip)$/.test(p)) return false
  if (/^\/api\/(review|invite|join|mcp|oauth|health|auth\/(config|account))(\/|$)/.test(p)) return false
  if (/\/git\//.test(p) || /\/preview\/sync$/.test(p)) return false
  // Vista previa del servidor: solo las páginas por hash (inmutables).
  if (/\/preview$/.test(p)) return false
  return true
}

function immutableAPI(url) {
  const p = url.pathname
  return (
    /^\/api\/typst\/fonts\/[^/]+$/.test(p) && p !== '/api/typst/fonts/meta'
  ) || /^\/api\/typst\/packages\//.test(p) || /\/preview\/pages\/[^/]+$/.test(p) || (/\/preview\/file$/.test(p) && url.searchParams.has('v'))
}

const OFFLINE_JSON = () =>
  new Response(JSON.stringify({ error: 'Sin conexión: esto no está disponible sin red' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'X-Offline': '1' },
  })

async function navigate(req) {
  try {
    const res = await withTimeout(fetch(req), NAV_TIMEOUT)
    if (res.ok) {
      const shell = await caches.open(SHELL)
      await shell.put('/', res.clone())
    }
    return res
  } catch {
    return (await caches.match('/', { cacheName: SHELL })) ?? (await caches.match('/')) ?? Response.error()
  }
}

async function cacheFirst(name, req) {
  const cache = await caches.open(name)
  const hit = await cache.match(req, { ignoreVary: true })
  if (hit) return hit
  try {
    const res = await fetch(req)
    if (res.ok && res.status === 200) {
      // Se guarda una copia leída entera (ver buffered) y se responde con otra.
      const copy = await buffered(res)
      await cache.put(req, copy.clone())
      if (name === API) trim(cache)
      return copy
    }
    if (name === FONTS && res.type === 'opaque') await cache.put(req, res.clone())
    return res
  } catch {
    return name === API ? OFFLINE_JSON() : Response.error()
  }
}

async function networkFirst(name, req, api = false) {
  const cache = await caches.open(name)
  const net = fetch(req).then(async (res) => {
    if (res.ok && res.status === 200) {
      const copy = await buffered(res)
      await cache.put(req, copy.clone())
      if (api) trim(cache)
      return copy
    }
    if (name === FONTS && res.type === 'opaque') await cache.put(req, res.clone())
    return res
  })
  net.catch(() => {}) // si gana la copia, el fallo posterior de la red no importa
  const hit = await cache.match(req, { ignoreVary: true })
  try {
    // Con copia guardada no se espera indefinidamente a una red que se cuelga
    // (la respuesta, si llega, actualiza la copia igualmente).
    return hit ? await withTimeout(net, api ? API_TIMEOUT : NAV_TIMEOUT) : await net
  } catch {
    if (hit) return hit
    return api ? OFFLINE_JSON() : Response.error()
  }
}

let trimming = false
async function trim(cache) {
  if (trimming) return
  trimming = true
  try {
    const keys = await cache.keys()
    for (let i = 0; i < keys.length - MAX_API_ENTRIES; i++) await cache.delete(keys[i])
  } finally {
    trimming = false
  }
}

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    )
  })
}
