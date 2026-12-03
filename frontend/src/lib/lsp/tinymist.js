// Asistente de Typst: Tinymist (servidor de lenguaje) en el navegador.
//
// Un cliente por proyecto (Workspace.svelte), con el servidor en un Web
// Worker (tinymist.worker.js). Da al editor:
//   - autocompletado del servidor (funciones, parámetros, etiquetas y
//     entradas de la bibliografía tras «@», rutas…);
//   - documentación al pasar el ratón (hover) y ayuda de parámetros;
//   - ir a la definición (F12 o Ctrl+clic, también en otros archivos) y
//     formatear (Mayús+Alt+F, typstyle).
// Los diagnósticos no se usan: la app muestra los del compilador de la vista
// previa, que sí tiene las imágenes y fuentes reales. Tampoco «referencias» ni
// «renombrar»: en el navegador Tinymist no puede recorrer las carpetas del
// proyecto y solo devuelve la declaración (renombrar dejaría el documento roto).
//
// Funciona sin conexión: el WASM (~32 MB) lo guarda el service worker y los
// archivos salen del espejo de la vista previa, también guardado.
import { LSPClient, LSPPlugin, Workspace, serverCompletion, hoverTooltips, signatureHelp, formatDocument } from '@codemirror/lsp-client'
import { EditorView, keymap } from '@codemirror/view'
import { Prec } from '@codemirror/state'
import { typstLanguage } from '../editor/typst-lang.js'
import { session } from '../session.svelte.js'

const ROOT = 'file:///project/'
export const uriOf = (path) => ROOT + path.split('/').map(encodeURIComponent).join('/')
export const pathOf = (uri) => (uri?.startsWith(ROOT) ? decodeURIComponent(uri.slice(ROOT.length)) : null)

// Preferencia por navegador: activado salvo en pantallas táctiles pequeñas
// (en el celular la vista previa ya compila en el servidor para ahorrar memoria).
const KEY = 'typsteditor.lsp'
export function lspEnabled() {
  try {
    const v = localStorage.getItem(KEY)
    if (v === '1') return true
    if (v === '0') return false
  } catch {}
  return !(matchMedia('(pointer: coarse)').matches && !matchMedia('(min-width: 64rem)').matches)
}
export function saveLspEnabled(on) {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {}
}

// ---------- HTML de la documentación ----------

// La documentación del hover sale del código del proyecto (comentarios ///
// que escribió cualquier colaborador): se limpia el HTML generado.
const ALLOWED = new Set(['P', 'PRE', 'CODE', 'EM', 'STRONG', 'B', 'I', 'A', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'BR', 'SPAN', 'DIV', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'DEL', 'SUB', 'SUP'])
export function sanitizeHTML(html) {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const clean = (el) => {
    for (const child of [...el.children]) {
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(...(child.tagName === 'SCRIPT' || child.tagName === 'STYLE' ? [] : child.childNodes))
        continue
      }
      for (const a of [...child.attributes]) {
        const keep = a.name === 'class' || (child.tagName === 'A' && a.name === 'href' && /^https?:\/\//i.test(a.value))
        if (!keep) child.removeAttribute(a.name)
      }
      if (child.tagName === 'A') {
        child.setAttribute('target', '_blank')
        child.setAttribute('rel', 'noopener noreferrer')
      }
      clean(child)
    }
  }
  const root = doc.body.firstElementChild
  // Primero se aplanan las etiquetas no permitidas (pueden traer otras dentro).
  for (let i = 0; i < 3; i++) clean(root)
  return root.innerHTML
}

// ---------- workspace ----------

// Como el workspace por defecto de @codemirror/lsp-client (un editor por
// archivo), más: al cerrar un archivo el servidor recibe su texto final (vuelve
// a leerlo «del disco», que es nuestro espejo y puede ir atrasado), e ir a una
// definición en otro archivo lo abre en el editor.
class ProjectWorkspace extends Workspace {
  constructor(client, host) {
    super(client)
    this.host = host
    this.files = []
    this.versions = Object.create(null)
  }

  nextVersion(uri) {
    return (this.versions[uri] = (this.versions[uri] ?? -1) + 1)
  }

  syncFiles() {
    const out = []
    for (const file of this.files) {
      const plugin = LSPPlugin.get(file.view)
      if (!plugin || plugin.unsyncedChanges.empty) continue
      out.push({ changes: plugin.unsyncedChanges, file, prevDoc: file.doc })
      file.doc = file.view.state.doc
      file.version = this.nextVersion(file.uri)
      plugin.clear()
    }
    return out
  }

  openFile(uri, languageId, view) {
    const old = this.getFile(uri)
    if (old) this.closeFile(uri, old.view)
    const file = { uri, languageId, version: this.nextVersion(uri), doc: view.state.doc, view, getView: () => file.view }
    this.files.push(file)
    this.client.didOpen(file)
  }

  closeFile(uri, view) {
    const file = this.getFile(uri)
    if (!file || (view && file.view !== view)) return
    this.files = this.files.filter((f) => f !== file)
    this.client.didClose(uri)
    const path = pathOf(uri)
    if (path) this.host.closed(path, (view ?? file.view).state.doc.toString())
  }

  displayFile(uri) {
    const file = this.getFile(uri)
    if (file) return Promise.resolve(file.view)
    const path = pathOf(uri)
    return path ? this.host.display(path) : Promise.resolve(null)
  }
}

// ---------- cliente ----------

export class Tinymist {
  /**
   * @param {object} o
   * @param {number} o.projectId
   * @param {string} o.mainFile
   * @param {(msg: string, kind?: string) => void} [o.toast]
   */
  constructor(o) {
    Object.assign(this, o)
    this.ready = false
    this.failed = ''
    this.handlers = new Set()
    this.displayFile = null // (path) => Promise<EditorView|null>: abre un archivo del proyecto (Workspace)
    this.worker = new Worker(new URL('./tinymist.worker.js', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e) => this.onWorker(e.data)
    this.worker.onerror = (e) => this.fail(e.message || 'error en el worker')
    const transport = {
      send: (data) => this.worker.postMessage({ type: 'lsp', data }),
      subscribe: (h) => this.handlers.add(h),
      unsubscribe: (h) => this.handlers.delete(h),
    }
    this.transport = transport
    this.client = new LSPClient({
      rootUri: 'file:///project',
      timeout: 10000,
      // typstyle con el ancho de la guía de margen habitual.
      initializationOptions: { formatterMode: 'typstyle', formatterPrintWidth: 100, completion: { triggerOnSnippetPlaceholders: true } },
      workspace: (client) => new ProjectWorkspace(client, this),
      sanitizeHTML,
      highlightLanguage: (name) => (/^typ/i.test(name) ? typstLanguage : null),
    })
    this.worker.postMessage({ type: 'init', projectId: this.projectId, token: session.token ?? '', main: this.mainFile })
  }

  onWorker(msg) {
    switch (msg.type) {
      case 'ready':
        this.ready = true
        this.client.connect(this.transport)
        break
      case 'preloaded':
        this.pin()
        break
      case 'failed':
        this.fail(msg.error)
        break
      case 'lsp':
        for (const h of this.handlers) h(msg.data)
        break
    }
  }

  fail(error) {
    if (this.failed) return
    this.failed = error
    console.error('[tinymist]', error)
    this.toast?.('El asistente de Typst (Tinymist) no pudo iniciarse en este navegador', 'error')
  }

  // Archivo principal: las referencias, etiquetas y la bibliografía se
  // resuelven desde él aunque se edite un capítulo incluido.
  pin(main = this.mainFile) {
    this.mainFile = main
    if (!this.ready || !main) return
    this.client.request('workspace/executeCommand', { command: 'tinymist.pinMain', arguments: ['/project/' + main] }).catch(() => {})
  }

  // Cambios en otros archivos (otros usuarios, subidas, git).
  refresh() {
    this.worker.postMessage({ type: 'refresh' })
  }

  setToken(token) {
    this.worker.postMessage({ type: 'token', token })
  }

  closed(path, text) {
    this.worker.postMessage({ type: 'set', path, text })
  }

  display(path) {
    return this.displayFile ? this.displayFile(path) : Promise.resolve(null)
  }

  // Extensiones del editor para un archivo .typ.
  extension(path) {
    return [
      this.client.plugin(uriOf(path), 'typst'),
      serverCompletion(),
      hoverTooltips({ hoverTime: 350 }),
      signatureHelp(),
      Prec.high(
        keymap.of([
          { key: 'F12', run: (view) => this.definition(view), preventDefault: true },
          { key: 'Shift-Alt-f', run: formatDocument, preventDefault: true },
        ]),
      ),
      // Ctrl/Cmd+clic: ir a la definición.
      EditorView.domEventHandlers({
        mousedown: (e, view) => {
          if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return false
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
          if (pos == null) return false
          e.preventDefault()
          view.dispatch({ selection: { anchor: pos } })
          this.definition(view)
          return true
        },
      }),
      tinymistTheme,
    ]
  }

  format(view) {
    return formatDocument(view)
  }

  // Ir a la definición. Tinymist responde con LocationLink (targetUri…), que
  // jumpToDefinition de @codemirror/lsp-client no entiende (espera Location).
  definition(view) {
    const plugin = LSPPlugin.get(view)
    if (!plugin) return false
    const client = this.client
    client.sync()
    const uri = plugin.uri
    client
      .request('textDocument/definition', { textDocument: { uri }, position: plugin.toPosition(view.state.selection.main.head) })
      .then(async (res) => {
        const loc = Array.isArray(res) ? res[0] : res
        if (!loc) return this.toast?.('No se encontró la definición')
        const target = loc.targetUri ?? loc.uri
        const range = loc.targetSelectionRange ?? loc.range
        const tv = target === uri ? view : await client.workspace.displayFile(target)
        if (!tv) return this.toast?.('La definición está fuera del proyecto (en typst o en un paquete)')
        const pos = offsetIn(tv.state.doc.toString(), range.start)
        tv.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }), userEvent: 'select.definition' })
        tv.focus()
      })
      .catch((err) => this.toast?.(`No se pudo ir a la definición: ${err?.message ?? err}`, 'error'))
    return true
  }

  destroy() {
    try {
      this.client.disconnect()
    } catch {}
    this.worker.terminate()
    this.handlers.clear()
  }
}

// Posición LSP (línea, carácter en UTF-16) → desplazamiento en un texto.
function offsetIn(text, { line, character }) {
  let pos = 0
  for (let l = 0; l < line; l++) {
    const i = text.indexOf('\n', pos)
    if (i < 0) return text.length
    pos = i + 1
  }
  return Math.min(pos + character, text.length)
}

const tinymistTheme = EditorView.theme({
  '.cm-lsp-documentation': { fontSize: '13px', lineHeight: '1.5', maxWidth: '36rem' },
  '.cm-lsp-documentation pre': { whiteSpace: 'pre-wrap', fontSize: '12px' },
  '.cm-lsp-documentation code': { fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: '12px' },
  '.cm-lsp-documentation h1, .cm-lsp-documentation h2, .cm-lsp-documentation h3': { fontSize: '13px', fontWeight: '600', margin: '6px 0 2px' },
  '.cm-lsp-hover-tooltip': { maxHeight: '22rem', overflowY: 'auto' },
  '.cm-lsp-signature-tooltip': { backgroundColor: 'var(--color-surface)', color: 'var(--color-slate-900)' },
})
