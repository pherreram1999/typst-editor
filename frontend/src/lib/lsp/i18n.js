// Ayuda de Tinymist en español.
//
// La documentación de la biblioteca estándar viene de typst, en inglés, dentro
// del WASM. Aquí se traducen las respuestas antes de que lleguen al editor:
//   - los títulos fijos que arma Tinymist (parámetros, valores de muestra…);
//   - cada párrafo de prosa, buscándolo en un catálogo inglés → español
//     (`docs.es.json`). La clave es el texto original: si una versión nueva de
//     typst cambia un párrafo, ese párrafo sale en inglés y nada se rompe.
// Los bloques de código (firmas y ejemplos) no se tocan.
//
// El catálogo se completa con `node scripts/lsp-docs-es.mjs` (lista lo que
// falta por traducir). Este módulo no usa nada de Vite: el script lo importa
// desde Node para partir los párrafos exactamente igual.

// Los parámetros de la ayuda de firmas escriben los valores como `{true}`; el
// hover, como `true`. Se usa la forma del hover para las claves.
export const normalize = (s) => s.replace(/`\{([^`]*)\}`/g, '`$1`').trim()

/**
 * Parte un markdown en bloques separados por líneas en blanco, sin partir los
 * bloques de código. Cada bloque: {code, text} (text sin el salto final).
 * @param {string} md
 */
export function blocks(md) {
  const out = []
  let buf = []
  let fence = null
  const flush = (code = false) => {
    if (buf.length) out.push({ code, text: buf.join('\n') })
    buf = []
  }
  for (const line of md.split('\n')) {
    if (fence) {
      buf.push(line)
      if (line.startsWith(fence)) {
        fence = null
        flush(true)
      }
      continue
    }
    const open = /^(`{3,}|~{3,})/.exec(line)
    if (open) {
      flush()
      fence = open[1]
      buf.push(line)
      continue
    }
    if (line.trim() === '') {
      flush()
      out.push({ code: false, text: '' })
      continue
    }
    buf.push(line)
  }
  flush(!!fence)
  return out
}

// Prosa de un markdown (lo que va al catálogo): párrafos y títulos.
export function proseOf(md) {
  const out = []
  for (const b of blocks(md)) {
    if (b.code || !b.text || b.text === '---') continue
    const h = /^(#{1,6}) (.*)$/.exec(b.text)
    if (h) {
      if (!heading(h[2])) out.push(normalize(h[2]))
    } else if (!/^\[Open docs\]\(/.test(b.text)) out.push(normalize(b.text))
  }
  return out
}

const HEADINGS = {
  'Positional Parameters': 'Parámetros posicionales',
  'Named Parameters': 'Parámetros con nombre',
  'Rest Parameters': 'Argumentos variables',
  'Sampled Values': 'Valores de muestra',
  Example: 'Ejemplo',
  Examples: 'Ejemplos',
  Parameters: 'Parámetros',
}

// Títulos fijos; los de los parámetros llevan el nombre (que no se traduce).
function heading(text) {
  if (HEADINGS[text]) return HEADINGS[text]
  const p = /^(\S+) \((named|positional)\)$/.exec(text)
  if (p) return `${p[1]} (${p[2] === 'named' ? 'con nombre' : 'posicional'})`
  if (/^[a-z][\w.-]*$/.test(text)) return text // nombre de un parámetro (los títulos de sección empiezan en mayúscula)
  return null
}

/** @param {Record<string, string>} catalog */
export function translator(catalog) {
  const lookup = (s) => catalog[normalize(s)] || null

  /** @param {string} md */
  function markdown(md) {
    if (!md) return md
    return blocks(md)
      .map((b) => {
        if (b.code) return b.text.replace(/^(```typc\n)type: /, '$1tipo: ')
        if (!b.text) return ''
        const h = /^(#{1,6}) (.*)$/.exec(b.text)
        if (h) return `${h[1]} ${heading(h[2]) ?? lookup(h[2]) ?? h[2]}`
        const docs = /^\[Open docs\]\((.*)\)$/.exec(b.text)
        if (docs) return `[Documentación oficial (en inglés)](${docs[1]})`
        return lookup(b.text) ?? b.text
      })
      .join('\n')
  }

  const doc = (d) => {
    if (!d) return d
    if (typeof d === 'string') return markdown(d)
    if (typeof d.value === 'string') return { ...d, value: markdown(d.value) }
    return d
  }

  // Contenido de un hover: MarkupContent, MarkedString o una lista de ellos.
  const hoverContents = (c) => (Array.isArray(c) ? c.map(doc) : doc(c))

  /**
   * Traduce la respuesta de un método LSP (la devuelve igual si no aplica).
   * @param {string} method
   * @param {any} r
   */
  return function translate(method, r) {
    if (!r) return r
    try {
      if (method === 'textDocument/hover') return { ...r, contents: hoverContents(r.contents) }
      if (method === 'textDocument/signatureHelp') {
        return {
          ...r,
          signatures: r.signatures?.map((s) => ({
            ...s,
            documentation: doc(s.documentation),
            parameters: s.parameters?.map((p) => ({ ...p, documentation: doc(p.documentation) })),
          })),
        }
      }
      if (method === 'textDocument/completion' || method === 'completionItem/resolve') {
        const item = (it) => {
          // El `detail` de un parámetro es su documentación (a veces entera, con ejemplos).
          const detail = it.detail && !it.detail.startsWith('(') ? markdown(it.detail) : it.detail
          return detail !== it.detail || it.documentation ? { ...it, detail, documentation: doc(it.documentation) } : it
        }
        if (Array.isArray(r)) return r.map(item)
        if (r.items) return { ...r, items: r.items.map(item) }
        return item(r)
      }
    } catch (e) {
      console.error('[tinymist] traducción', e)
    }
    return r
  }
}
