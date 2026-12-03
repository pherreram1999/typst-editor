// Catálogo de la ayuda de Tinymist en español (src/lib/lsp/docs.es.json).
//
// Arranca el mismo tinymist-web que usa el editor, le pide el hover y el
// completado de parámetros de cada símbolo, parte la documentación en párrafos
// con lib/lsp/i18n.js (igual que en el navegador) y escribe los que aún no
// están en el catálogo, para traducirlos:
//
//   node scripts/lsp-docs-es.mjs                  # símbolos de PRIORIDAD
//   node scripts/lsp-docs-es.mjs figure table     # solo esos
//   node scripts/lsp-docs-es.mjs --all            # toda la biblioteca estándar
//   … --out pendientes.json                       # (por defecto lsp-docs.pendientes.json)
//
// pendientes.json es {inglés: ""}: se rellenan los valores y se fusionan en el
// catálogo con  node scripts/lsp-docs-es.mjs --merge pendientes.json
// En la traducción: los nombres de funciones, parámetros y valores (lo que va
// entre `…`) y los enlaces se dejan igual.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { proseOf, normalize } from '../src/lib/lsp/i18n.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const CATALOG = path.join(here, '../src/lib/lsp/docs.es.json')

// Lo más usado al escribir un documento (primera etapa de la traducción).
export const PRIORIDAD = [
  'text', 'par', 'page', 'document', 'heading', 'figure', 'figure.caption', 'image', 'table', 'table.cell',
  'table.header', 'table.footer', 'table.hline', 'table.vline', 'grid', 'cite', 'bibliography', 'ref', 'link',
  'label', 'footnote', 'outline', 'list', 'enum', 'terms', 'emph', 'strong', 'underline', 'highlight',
  'smallcaps', 'super', 'sub', 'strike', 'quote', 'align', 'block', 'box', 'v', 'h', 'pagebreak', 'colbreak',
  'columns', 'pad', 'place', 'stack', 'rect', 'line', 'lorem', 'numbering', 'counter', 'raw', 'math.equation',
  'linebreak', 'parbreak', 'datetime.today', 'rgb', 'luma', 'measure', 'query', 'state',
]

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  if (i < 0) return null
  const v = args[i + 1]
  args.splice(i, 2)
  return v
}

const readCatalog = () => (fs.existsSync(CATALOG) ? JSON.parse(fs.readFileSync(CATALOG, 'utf8')) : {})
const writeCatalog = (cat) => {
  const sorted = Object.fromEntries(Object.entries(cat).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  fs.writeFileSync(CATALOG, JSON.stringify(sorted, null, 1) + '\n')
}

const merge = flag('--merge')
if (merge) {
  const cat = readCatalog()
  let n = 0
  for (const [en, es] of Object.entries(JSON.parse(fs.readFileSync(merge, 'utf8')))) {
    if (typeof es === 'string' && es.trim()) {
      cat[normalize(en)] = es.trim()
      n++
    }
  }
  writeCatalog(cat)
  console.error(`${n} traducciones añadidas; el catálogo tiene ${Object.keys(cat).length}`)
  process.exit(0)
}

const out = flag('--out') ?? 'lsp-docs.pendientes.json'
const all = args.includes('--all')
const wanted = all ? null : args.length ? args : PRIORIDAD

// ---------- Tinymist en Node ----------

const require = createRequire(import.meta.url)
const pkg = path.dirname(require.resolve('tinymist-web/package.json'))
const { initSync, TinymistLanguageServer } = await import(path.join(pkg, 'pkg/tinymist.js'))
initSync({ module: fs.readFileSync(path.join(pkg, 'pkg/tinymist_bg.wasm')) })

const events = []
let server
const drain = (r) => {
  while (events.length) for (const e of events.splice(0)) server.on_event(e)
  return r
}
server = new TinymistLanguageServer({
  sendEvent: (e) => void events.push(e),
  sendRequest: ({ id, method }) => {
    if (method === 'tinymist/fs/watch') queueMicrotask(() => drain(server.on_response({ id, result: null })))
  },
  sendNotification: () => {},
  resolveFn: () => undefined,
})
const request = async (m, p) => {
  let r = drain(server.on_request(m, p))
  if (r?.then) r = await r
  drain()
  return r
}
await request('initialize', {
  rootUri: 'file:///project',
  capabilities: { textDocument: { hover: { contentFormat: ['markdown'] }, completion: { completionItem: { documentationFormat: ['markdown'], snippetSupport: true } } } },
  initializationOptions: {},
})
drain(server.on_notification('initialized', {}))

const uri = 'file:///project/main.typ'
let version = 0
async function setText(text) {
  version++
  if (version === 1) drain(server.on_notification('textDocument/didOpen', { textDocument: { uri, languageId: 'typst', version, text } }))
  else drain(server.on_notification('textDocument/didChange', { textDocument: { uri, version }, contentChanges: [{ text }] }))
  await new Promise((r) => setTimeout(r, 20))
  drain()
}
async function complete(text) {
  await setText(text)
  const r = await request('textDocument/completion', { textDocument: { uri }, position: { line: 0, character: text.length } })
  return Array.isArray(r) ? r : (r?.items ?? [])
}
async function hover(name) {
  await setText('#' + name)
  const h = await request('textDocument/hover', { textDocument: { uri }, position: { line: 0, character: name.length } })
  const c = h?.contents
  return typeof c === 'string' ? c : (c?.value ?? '')
}

// ---------- recolección ----------

let symbols = wanted
if (!symbols) {
  const names = new Set()
  for (const prefix of ['#', '$', '#calc.', '#math.', '#sys.', '#str.', '#array.', '#dictionary.', '#datetime.', '#color.', '#content.', '#counter.', '#state.', '#pdf.', '#html.']) {
    for (const it of await complete(prefix)) {
      if (it.kind !== 15 && /^[a-z][\w.-]*$/i.test(it.label) && !it.label.includes('.bracket') && !it.label.includes('.paren')) {
        names.add((prefix.length > 1 ? prefix.slice(1) : '') + it.label)
      }
    }
  }
  symbols = [...names]
}

const texts = new Map() // inglés → símbolos donde aparece
// El `detail` del completado de un valor es su código (`rgb("#7fdbff")`, `type`…), no prosa.
const isCode = (t) => /^[\w.-]+(\(.*\))?$/.test(t)
const add = (t, from) => {
  if (!t) return
  if (!texts.has(t)) texts.set(t, new Set())
  texts.get(t).add(from)
}

for (const name of symbols) {
  const md = await hover(name)
  if (!md) console.error(`sin documentación: ${name}`)
  for (const p of proseOf(md)) add(p, name)
  // Completado de parámetros: su `detail` es la primera frase de la documentación.
  for (const it of await complete(`#${name}(`)) {
    if (it.detail && !it.detail.startsWith('(') && /^[a-z][\w-]*$/.test(it.label) && it.kind !== 3) for (const t of proseOf(it.detail)) if (!isCode(t)) add(t, name)
  }
}
// Fragmentos del completado de palabras clave (#set, #show, if…).
for (const text of ['#', '#{ }', '$']) for (const it of await complete(text === '#{ }' ? '#{ ' : text)) if (it.kind === 15 && it.detail) for (const t of proseOf(it.detail)) add(t, '(palabras clave)')

const cat = readCatalog()
const pending = {}
let words = 0
for (const [t, from] of texts) {
  if (cat[t]) continue
  pending[t] = ''
  words += t.split(/\s+/).length
  void from
}
fs.writeFileSync(out, JSON.stringify(pending, null, 1) + '\n')
const done = texts.size - Object.keys(pending).length
console.error(`${symbols.length} símbolos · ${texts.size} textos · ${done} traducidos · ${Object.keys(pending).length} pendientes (${words} palabras) → ${out}`)
