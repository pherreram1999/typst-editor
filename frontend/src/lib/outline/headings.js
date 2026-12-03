// Índice del documento: títulos (headings) de un .typ y de los archivos que
// incluye con #include, en el orden en que el documento los recorre.
//
// El análisis es de una sola pasada por líneas y deliberadamente simple (no es
// un parser de Typst): salta bloques «raw» (```), comentarios (// y /* */),
// matemáticas ($…$, también en varias líneas) y bloques de código ({ … } tras
// un #), donde un «=» al inicio de línea no es un título. Los bloques de
// contenido [ … ] son marcado, así que lo que hay dentro cuenta. La resolución
// de rutas de #include y el criterio de comentarios siguen a
// backend/internal/typst/sync.go (`includes`, `lineComment`).

// Igual que includeRe de sync.go.
const INCLUDE_RE = /(?:^|[^\w-])include\s*\(?\s*"([^"]+)"/g
const LABEL_RE = /\s*<[\p{L}\p{N}_][\p{L}\p{N}_:.-]*>\s*$/u
const HEADING_RE = /^\s*(=+)\s+(.*)$/

/** Limpia el texto de un título: etiqueta final, formato y llamadas de Typst. */
export function cleanTitle(raw) {
  let s = raw.replace(LABEL_RE, '')
  // #func(...)[x] -> x (varias veces por si están anidados); luego, el resto de #f(...) y #ident.
  for (let i = 0; i < 4; i++) {
    const t = s.replace(/#[\w.-]+(?:\([^()]*\))?\[([^[\]]*)\]/g, '$1')
    if (t === s) break
    s = t
  }
  s = s.replace(/#[\p{L}_][\w.-]*(?:\([^()]*\))?/gu, '')
  s = s.replace(/[*`]/g, '')
  s = s.replace(/(^|[\s(])_+|_+(?=$|[\s).,:;!?])/g, '$1')
  s = s.replace(/\\(.)/g, '$1')
  s = s.replace(/\s+/g, ' ').trim()
  if (s.length > 120) s = s.slice(0, 119).trimEnd() + '…'
  return s || '(sin título)'
}

// Posición del paréntesis/corchete que cierra al de `open` (en s[open]), o -1.
function closing(s, open) {
  const o = s[open]
  const c = o === '(' ? ')' : o === '[' ? ']' : '}'
  let depth = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === '\\') i++
    else if (s[i] === o) depth++
    else if (s[i] === c && --depth === 0) return i
  }
  return -1
}

// Título explícito: #heading(level: 2)[Texto] o #heading[Texto], en una línea.
function explicitHeading(line, at) {
  let i = at + '#heading'.length
  let args = ''
  if (line[i] === '(') {
    const e = closing(line, i)
    if (e < 0) return null
    args = line.slice(i + 1, e)
    i = e + 1
  }
  while (line[i] === ' ' || line[i] === '\t') i++
  let body = ''
  if (line[i] === '[') {
    const e = closing(line, i)
    body = line.slice(i + 1, e < 0 ? line.length : e)
  } else if (!args) return null
  if (/\boutlined\s*:\s*false\b/.test(args)) return null
  const m = args.match(/\b(?:level|depth)\s*:\s*(\d+)/)
  return { level: m ? Math.max(1, +m[1]) : 1, title: cleanTitle(body) }
}

/**
 * Recorre el texto una vez. Devuelve los títulos y los #include con su línea
 * (desde 1), en el orden en que aparecen.
 * @returns {{heads: {line:number, level:number, title:string}[], incs: {line:number, path:string}[]}}
 */
export function parseHeadings(text) {
  const heads = []
  const incs = []
  const lines = text.split(/\r?\n/)

  let fence = 0 // longitud de la valla ``` abierta (0: ninguna)
  let block = false // dentro de /* … */
  let math = false // dentro de $ … $
  let depth = 0 // llaves abiertas en código
  let inStr = false // cadena de código que sigue en la línea siguiente

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n]

    // Dentro de una valla raw: solo importa la que la cierra.
    if (fence) {
      const m = line.match(/^\s*(`{3,})\s*$/)
      if (m && m[1].length >= fence) fence = 0
      continue
    }

    const clean = !block && !math && depth === 0 && !inStr // estado al empezar la línea
    if (!block && !inStr && line.trim() === '') math = false // salto de párrafo

    const mathStart = math
    let masked = '' // la línea con comentarios y raw en blanco
    let cut = line.length // dónde empieza un comentario
    let hash = false // ya hubo un # (código embebido) en esta línea
    const hs = [] // posiciones de #heading en marcado
    let i = 0
    let ended = false
    while (i < line.length && !ended) {
      const c = line[i]
      if (block) {
        const e = line.indexOf('*/', i)
        if (e < 0) {
          masked += ' '.repeat(line.length - i)
          i = line.length
        } else {
          masked += ' '.repeat(e + 2 - i)
          i = e + 2
          block = false
        }
        continue
      }
      if (inStr) {
        // Cadena de código abierta en una línea anterior.
        let j = i
        while (j < line.length && line[j] !== '"') j += line[j] === '\\' ? 2 : 1
        masked += line.slice(i, Math.min(j + 1, line.length))
        if (j < line.length) inStr = false
        i = Math.min(j + 1, line.length)
        continue
      }
      if (c === '\\') {
        masked += line.slice(i, i + 2)
        i += 2
        continue
      }
      if (c === '/' && line[i + 1] === '*') {
        cut = Math.min(cut, i)
        block = true
        masked += '  '
        i += 2
        continue
      }
      if (c === '/' && line[i + 1] === '/' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
        cut = Math.min(cut, i)
        masked += ' '.repeat(line.length - i)
        ended = true
        continue
      }
      if (c === '`') {
        let k = i
        while (line[k] === '`') k++
        const len = k - i
        // ¿cierra en la misma línea? (raw en línea o de una línea)
        const re = new RegExp('`{' + len + ',}')
        const m = re.exec(line.slice(k))
        if (m) {
          const end = k + m.index + m[0].length
          masked += ' '.repeat(end - i)
          i = end
        } else if (len >= 3) {
          fence = len
          masked += ' '.repeat(line.length - i)
          ended = true
        } else {
          masked += line.slice(i, k)
          i = k
        }
        continue
      }
      if (c === '"' && (depth > 0 || hash)) {
        let j = i + 1
        while (j < line.length && line[j] !== '"') j += line[j] === '\\' ? 2 : 1
        if (j < line.length) {
          masked += line.slice(i, j + 1)
          i = j + 1
        } else if (depth > 0) {
          inStr = true
          masked += line.slice(i)
          i = line.length
        } else {
          masked += c
          i++
        }
        continue
      }
      if (c === '$') {
        math = !math
      } else if (c === '#') {
        hash = true
        if (!math && depth === 0 && line.startsWith('#heading', i) && !/[\w-]/.test(line[i + 8] ?? '')) hs.push(i)
      } else if (c === '{' && !math && (depth > 0 || hash)) {
        depth++
      } else if (c === '}' && !math && depth > 0) {
        depth--
      }
      masked += c
      i++
    }

    const code = line.slice(0, cut)
    if (clean) {
      const m = HEADING_RE.exec(code)
      if (m) heads.push({ line: n + 1, level: m[1].length, title: cleanTitle(m[2]) })
      else {
        for (const at of hs) {
          const h = explicitHeading(code, at)
          if (h) heads.push({ line: n + 1, ...h })
        }
      }
    }
    if (!mathStart) {
      INCLUDE_RE.lastIndex = 0
      for (const m of masked.matchAll(INCLUDE_RE)) incs.push({ line: n + 1, path: m[1] })
    }
  }
  return { heads, incs }
}

// ---------- caché por archivo ----------
// Si el texto no cambió se reutiliza el análisis (el índice se recalcula con
// cada edición y casi todos los archivos son iguales).
const parsed = new Map() // ruta -> { text, result }

export function parseCached(path, text) {
  const hit = parsed.get(path)
  if (hit && hit.text === text) return hit.result
  const result = parseHeadings(text)
  parsed.set(path, { text, result })
  if (parsed.size > 300) parsed.delete(parsed.keys().next().value)
  return result
}

// ---------- rutas ----------

// Normaliza «.» y «..» sin salir de la raíz del proyecto.
function normalize(p) {
  const out = []
  for (const part of p.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')

/** Ruta de un #include: «/x» parte de la raíz del proyecto; si no, de la carpeta del archivo. */
export function resolveInclude(from, inc) {
  return normalize(inc.startsWith('/') ? inc : `${dirOf(from)}/${inc}`)
}

/**
 * Títulos del documento en el orden en que se recorre: el archivo principal
 * y, en profundidad, cada #include donde aparece.
 * @param {{mainFile: string, files: ({path: string}|string)[], getText: (path: string) => Promise<string>}} o
 * @returns {Promise<{items: {file:string, line:number, level:number, title:string, idx:number}[], missing: string[], reached: Set<string>}>}
 */
export async function buildOutline({ mainFile, files, getText }) {
  const typ = new Set()
  for (const f of files ?? []) {
    const p = typeof f === 'string' ? f : f.path
    if (/\.typ$/i.test(p)) typ.add(p)
  }
  const items = []
  const missing = []
  const reached = new Set()
  const main = normalize(mainFile ?? '')
  if (!typ.has(main)) return { items, missing, reached }

  const visit = async (file) => {
    if (reached.has(file)) return
    reached.add(file)
    let res
    try {
      res = parseCached(file, await getText(file))
    } catch {
      missing.push(file)
      return
    }
    // Títulos e includes por línea; en la misma línea, primero los títulos.
    const events = [
      ...res.heads.map((h) => ({ ...h, head: true })),
      ...res.incs.map((x) => ({ ...x, head: false })),
    ].sort((a, b) => a.line - b.line || (a.head === b.head ? 0 : a.head ? -1 : 1))
    for (const e of events) {
      if (e.head) items.push({ file, line: e.line, level: e.level, title: e.title, idx: items.length })
      else {
        const target = resolveInclude(file, e.path)
        if (typ.has(target)) await visit(target)
      }
    }
  }
  await visit(main)
  return { items, missing, reached }
}

/** Árbol de títulos por nivel: cada uno cuelga del anterior de nivel menor. */
export function nest(items) {
  const root = []
  const stack = []
  for (const it of items) {
    const node = { ...it, children: [] }
    while (stack.length && stack[stack.length - 1].level >= node.level) stack.pop()
    ;(stack.length ? stack[stack.length - 1].children : root).push(node)
    stack.push(node)
  }
  return root
}
