// Preferencias de la cuenta (por usuario, no por navegador): se guardan en el
// servidor (GET/PUT /api/auth/me/preferences) y una copia por usuario en
// localStorage para aplicarlas antes de que conteste y sin conexión. Los
// invitados de un enlace solo las guardan en su navegador.
//
// Hoy: tamaño de letra del editor, aplicado como la variable CSS
// --editor-font-size en <html> (la usa el tema de CodeMirror; en iOS, index.html evita que la página se
// amplíe al enfocar el editor con letra chica), así
// vale al instante para todos los editores abiertos.
import { untrack } from 'svelte'
import { session } from './session.svelte.js'
import { api } from './api.js'

export const FONT_MIN = 8
export const FONT_MAX = 28
export const FONT_DEFAULT = 14

const DEFAULTS = { editorFontSize: FONT_DEFAULT }

export const prefs = $state({ ...DEFAULTS })

let owner = null // clave de la copia local: id de la cuenta o 'guest'
let dirty = false // hay cambios que aún no llegaron al servidor
let timer = null

const keyFor = (o) => `typsteditor.prefs.${o}`
const clamp = (n) => Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(Number(n) || FONT_DEFAULT)))

function apply() {
  const v = `${prefs.editorFontSize}px`
  const root = document.documentElement.style
  if (root.getPropertyValue('--editor-font-size') === v) return
  root.setProperty('--editor-font-size', v)
  window.dispatchEvent(new Event('editorfontsize'))
}

function readLocal(o) {
  try {
    const v = JSON.parse(localStorage.getItem(keyFor(o)) ?? 'null')
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}

function writeLocal() {
  if (!owner) return
  try {
    localStorage.setItem(keyFor(owner), JSON.stringify({ ...prefs, dirty }))
  } catch {}
}

// Servidor (snake_case) → estado.
function fromServer(p) {
  return { editorFontSize: clamp(p?.editor_font_size) }
}

async function push() {
  timer = null
  if (!dirty || owner === 'guest' || !owner) return
  const o = owner
  try {
    const saved = await api.updatePreferences({ editor_font_size: prefs.editorFontSize })
    if (o !== owner) return
    dirty = false
    Object.assign(prefs, fromServer(saved))
    writeLocal()
  } catch {
    // Sin conexión: queda pendiente y se reintenta al volver la red.
  }
}

async function load(o) {
  const local = readLocal(o)
  Object.assign(prefs, DEFAULTS, local ? { editorFontSize: clamp(local.editorFontSize) } : {})
  dirty = !!local?.dirty
  apply()
  if (o === 'guest') return
  if (dirty) return push()
  try {
    const p = await api.preferences()
    if (o !== owner || dirty) return // cambió de cuenta, o se tocó algo mientras tanto
    Object.assign(prefs, fromServer(p))
    apply()
    writeLocal()
  } catch {}
}

// Sigue a la sesión: al entrar con otra cuenta (o como invitado) se cargan sus
// preferencias; al salir vuelven los valores por defecto.
$effect.root(() => {
  $effect(() => {
    const o = session.guest ? 'guest' : (session.user?.id ?? null)
    if (o === owner) return
    owner = o
    clearTimeout(timer)
    timer = null
    untrack(() => {
      if (o == null) {
        Object.assign(prefs, DEFAULTS)
        dirty = false
        apply()
      } else load(o)
    })
  })
})

if (typeof window !== 'undefined') {
  apply()
  window.addEventListener('online', () => dirty && push())
}

export function setEditorFontSize(px) {
  const v = clamp(px)
  if (v === prefs.editorFontSize) return
  prefs.editorFontSize = v
  apply()
  if (owner !== 'guest') dirty = true
  writeLocal()
  clearTimeout(timer)
  timer = setTimeout(push, 500)
}
