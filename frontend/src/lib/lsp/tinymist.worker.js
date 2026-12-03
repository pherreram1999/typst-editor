// Servidor de lenguaje Tinymist (LSP de Typst) en un Web Worker.
//
// Usa el build web oficial de Tinymist (tinymist-web, WebAssembly, typst 0.15
// como la vista previa). El editor habla LSP con él a través de
// @codemirror/lsp-client (lib/lsp/tinymist.js), que le manda el archivo abierto
// (didOpen/didChange). El resto del proyecto lo pide el propio servidor con
// la petición `tinymist/fs/watch`, y se le responde con `tinymist/fsChange`
// (contenido en base64):
//   - al arrancar se le dan de una vez todos los archivos de texto del
//     proyecto (si los pidiera uno a uno recompilaría con cada uno: con
//     cientos de archivos, decenas de segundos);
//   - las imágenes se sustituyen por una de 1×1 del mismo formato: para el
//     análisis (etiquetas, referencias, bibliografía…) no hacen falta y así
//     no se duplica la memoria de las imágenes de la vista previa;
//   - los paquetes (@preview/…) se descargan de /api/typst/packages, igual que
//     en el compilador de la vista previa.
// Los archivos salen del espejo de la vista previa (/preview/file?v=…), que el
// service worker guarda: funciona sin conexión.
//
// Mensajes con la página:
//   ← init {projectId, token, main}   → ready {version} | failed {error}
//   ← lsp {data}                      JSON-RPC del cliente (texto)
//   → lsp {data}                      JSON-RPC del servidor (texto)
//   ← token {token}
//   ← refresh {}                      revisar la lista de archivos (cambios de otros)
//   ← set {path, text}                texto actual de un archivo que se cerró en el editor
//
// La documentación (hover, ayuda de parámetros, completado) se traduce al
// español con el catálogo de i18n.js antes de mandarla a la página.
import initTinymist, { TinymistLanguageServer } from 'tinymist-web'
import wasmURL from 'tinymist-web/pkg/tinymist_bg.wasm?url'
import { translator } from './i18n.js'
// Asset aparte con hash (no se incrusta en el worker; el service worker lo guarda).
import catalogURL from './docs.es.json?url'

const ROOT = 'file:///project/'
const PACKAGES = '/@packages'

let token = ''
let projectId = 0
let server = null
let translate = (method, r) => r
const events = []
const versions = new Map() // ruta → v del espejo ya enviada al servidor
const packages = new Map() // ruta absoluta de archivo de paquete → Uint8Array
const uriOf = (path) => ROOT + path.split('/').map(encodeURIComponent).join('/')

// Sustitutos de 1×1 (typst decide el formato por la extensión).
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const PLACEHOLDER = {
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQAAAAA3bvkkAAAACklEQVQI12NoAAAAggCB3UNq9AAAAABJRU5ErkJggg==',
  jpg: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
  gif: 'R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==',
  webp: 'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAgA0JaQAA3AA/vuUAAA=',
  pdf: 'JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgMSAxXT4+ZW5kb2JqCnRyYWlsZXI8PC9Sb290IDEgMCBSPj4KJSVFT0YK',
  svg: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'),
}
PLACEHOLDER.jpeg = PLACEHOLDER.jpg
const ext = (p) => /\.([a-z0-9]+)$/i.exec(p)?.[1]?.toLowerCase() ?? ''
const isImage = (p) => ext(p) in PLACEHOLDER
// Archivos que se dan al arrancar (los demás, si el documento los usa, los pide el servidor).
const PRELOAD = new Set(['typ', 'bib', 'yml', 'yaml', 'json', 'toml', 'csv', 'tsv', 'txt', 'xml', 'md', 'csl', 'cbor'])

const auth = () => ({ Authorization: `Bearer ${token}` })

function toBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const ok = (uri, bytes) => ({ uri, content: { type: 'ok', content: typeof bytes === 'string' ? bytes : toBase64(bytes) } })
const missing = (uri, error = 'no existe') => ({ uri, content: { type: 'err', error } })

// ---------- puente con el servidor WASM ----------

// Los eventos internos del servidor se procesan después de cada llamada (como
// en la extensión web de VS Code). Nunca se llama al servidor desde dentro de
// un callback suyo (sería reentrante): de ahí queueMicrotask.
function drain(r) {
  while (events.length) for (const e of events.splice(0)) server.on_event(e)
  return r
}

const post = (msg) => self.postMessage({ type: 'lsp', data: JSON.stringify(msg) })

// lsp_err de Tinymist devuelve el error como un objeto {code, message[, data]}.
const isError = (r) =>
  r && typeof r === 'object' && typeof r.code === 'number' && typeof r.message === 'string' && Object.keys(r).every((k) => k === 'code' || k === 'message' || k === 'data')

async function request(method, params) {
  let r = drain(server.on_request(method, params))
  if (r && typeof r.then === 'function') r = await r
  drain()
  return r
}

const open = new Set() // rutas abiertas en el editor (su texto llega por didOpen/didChange)
const pathOfURI = (uri) => (uri?.startsWith(ROOT) ? decodeURIComponent(uri.slice(ROOT.length)) : null)

async function fromClient(msg) {
  if (msg.method === 'textDocument/didOpen') open.add(pathOfURI(msg.params.textDocument.uri))
  if (msg.method === 'textDocument/didClose') open.delete(pathOfURI(msg.params.textDocument.uri))
  if (msg.method && msg.id != null) {
    let r
    try {
      r = await request(msg.method, msg.params ?? null)
    } catch (e) {
      post({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(e?.message ?? e) } })
      return
    }
    post(isError(r) ? { jsonrpc: '2.0', id: msg.id, error: r } : { jsonrpc: '2.0', id: msg.id, result: translate(msg.method, r) ?? null })
  } else if (msg.method) {
    drain(server.on_notification(msg.method, msg.params ?? null))
  } else if (msg.id != null) {
    drain(server.on_response(msg)) // respuesta a una petición del servidor
  }
}

function fromServerRequest({ id, method, params }) {
  if (method === 'tinymist/fs/watch') {
    queueMicrotask(() => {
      drain(server.on_response({ id, result: null }))
      if (params?.inserts?.length) provide(params.inserts)
    })
    return
  }
  post({ jsonrpc: '2.0', id, method, params })
}

// Diagnósticos y registros no se muestran (la app usa los del compilador de
// la vista previa): no se envían a la página.
const QUIET = new Set(['textDocument/publishDiagnostics', 'window/logMessage', 'tmLog', 'tinymist/compileStatus', '$/progress'])

function fromServerNotification({ method, params }) {
  if (method === 'window/logMessage' && params?.type === 1) console.error('[tinymist]', params.message)
  if (QUIET.has(method)) return
  post({ jsonrpc: '2.0', method, params })
}

// ---------- archivos ----------

async function listFiles() {
  const res = await fetch(`/api/projects/${projectId}/preview/files`, { headers: auth() })
  if (!res.ok) throw new Error(`Error ${res.status}`)
  return (await res.json()).files ?? []
}

async function fileBytes(path, v) {
  const q = `path=${encodeURIComponent(path)}${v ? `&v=${encodeURIComponent(v)}` : ''}`
  const res = await fetch(`/api/projects/${projectId}/preview/file?${q}`, { headers: auth() })
  if (!res.ok) throw new Error(`Error ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}

let known = new Map() // ruta → v según la última lista del espejo

// Contenido para el servidor de un archivo del proyecto (o de un paquete).
async function entryFor(uri) {
  if (uri.startsWith('file://' + PACKAGES + '/')) {
    const data = packages.get(decodeURIComponent(uri.slice('file://'.length)))
    return data ? ok(uri, data) : missing(uri)
  }
  if (!uri.startsWith(ROOT)) return missing(uri)
  const path = decodeURIComponent(uri.slice(ROOT.length))
  if (isImage(path)) return known.has(path) ? ok(uri, PLACEHOLDER[ext(path)]) : missing(uri)
  if (!known.has(path)) return missing(uri)
  try {
    const v = known.get(path)
    const data = await fileBytes(path, v)
    versions.set(path, v)
    return ok(uri, data)
  } catch (e) {
    return missing(uri, String(e?.message ?? e))
  }
}

async function provide(uris) {
  const inserts = []
  // De 6 en 6.
  const queue = [...uris]
  await Promise.all(
    Array.from({ length: Math.min(6, queue.length) }, async () => {
      for (let u; (u = queue.shift()); ) inserts.push(await entryFor(u))
    }),
  )
  if (inserts.length) fsChange(inserts, [])
}

function fsChange(inserts, removes, isSync = false) {
  drain(server.on_request('tinymist/fsChange', { inserts, removes, isSync }))
}

// Todos los archivos de texto (y sustitutos de las imágenes) de una vez.
async function preload() {
  const list = await listFiles()
  known = new Map(list.map((f) => [f.path, f.v]))
  const uris = list.filter((f) => isImage(f.path) || PRELOAD.has(ext(f.path))).map((f) => uriOf(f.path))
  const inserts = []
  const queue = [...uris]
  await Promise.all(
    Array.from({ length: Math.min(6, queue.length) }, async () => {
      for (let u; (u = queue.shift()); ) inserts.push(await entryFor(u))
    }),
  )
  if (inserts.length) fsChange(inserts, [], true)
}

// Cambios de otros (subidas, git, otros editores): se reenvían los archivos
// cuya versión cambió y se quitan los borrados.
let refreshing = null
async function refresh() {
  if (refreshing) return refreshing
  refreshing = (async () => {
    try {
      const list = await listFiles()
      const next = new Map(list.map((f) => [f.path, f.v]))
      const changed = []
      for (const [path, v] of next) {
        if (versions.has(path) && versions.get(path) !== v && !isImage(path) && !open.has(path)) changed.push(uriOf(path))
        else if (!known.has(path) && (isImage(path) || PRELOAD.has(ext(path)))) changed.push(uriOf(path))
      }
      const gone = [...known.keys()].filter((p) => !next.has(p))
      const removes = gone.map(uriOf)
      known = next
      for (const p of gone) versions.delete(p)
      if (removes.length) fsChange([], removes)
      if (changed.length) await provide(changed)
    } catch {
      /* sin red: se reintentará con el próximo aviso */
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

// ---------- paquetes ----------

// El servidor pide un paquete en mitad de una compilación y espera la ruta:
// descarga síncrona (permitida en workers), como el compilador de la vista previa.
function resolvePackage(spec) {
  const dir = `${PACKAGES}/${spec.namespace}/${spec.name}/${spec.version}`
  if (packages.has(`${dir}/typst.toml`)) return dir
  const xhr = new XMLHttpRequest()
  xhr.open('GET', `/api/typst/packages/${spec.namespace}/${spec.name}/${spec.version}`, false)
  xhr.responseType = 'arraybuffer'
  xhr.setRequestHeader('Authorization', `Bearer ${token}`)
  try {
    xhr.send()
  } catch {
    return undefined
  }
  if (xhr.status !== 200) return undefined
  this.untar(new Uint8Array(xhr.response), (path, content) => packages.set(`${dir}/${path}`, content))
  return dir
}

// ---------- mensajes de la página ----------

let ready = null
self.onmessage = async (e) => {
  const msg = e.data
  if (msg.type === 'init') {
    token = msg.token
    projectId = msg.projectId
    ready = (async () => {
      // Sin catálogo (sin red ni copia guardada) la ayuda sale en inglés.
      const catalog = fetch(catalogURL)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Error ${r.status}`))))
        .then(
          (c) => (translate = translator(c)),
          (e) => console.error('[tinymist] catálogo en español', e),
        )
      await initTinymist({ module_or_path: wasmURL })
      await catalog
      server = new TinymistLanguageServer({
        sendEvent: (ev) => void events.push(ev),
        sendRequest: fromServerRequest,
        sendNotification: fromServerNotification,
        resolveFn: resolvePackage,
      })
    })()
    try {
      await ready
      self.postMessage({ type: 'ready', version: TinymistLanguageServer.version() })
    } catch (err) {
      self.postMessage({ type: 'failed', error: String(err?.message ?? err) })
    }
    return
  }
  await ready
  if (!server) return
  switch (msg.type) {
    case 'lsp': {
      const data = JSON.parse(msg.data)
      // Tras initialize se dan los archivos del proyecto, antes de fijar el
      // archivo principal (la página lo hace al recibir la respuesta).
      await fromClient(data)
      if (data.method === 'initialize') {
        try {
          await preload()
        } catch {
          /* sin red ni copia guardada: el servidor pedirá lo que necesite */
        }
        self.postMessage({ type: 'preloaded' })
      }
      break
    }
    case 'token':
      token = msg.token
      break
    case 'refresh':
      refresh()
      break
    case 'set': {
      fsChange([ok(uriOf(msg.path), new TextEncoder().encode(msg.text))], [])
      break
    }
  }
}
