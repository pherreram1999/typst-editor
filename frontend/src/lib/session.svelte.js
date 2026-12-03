// Estado global de sesión (Svelte 5 runes). El token se guarda en localStorage
// y se valida contra /api/auth/me al cargar la aplicación.
import { clearOfflineCache } from './offline/pwa.svelte.js'
import { clearSyncedDrafts } from './offline/drafts.js'

const TOKEN_KEY = 'typsteditor.token'
// Última cuenta validada: permite abrir la app sin conexión.
const USER_KEY = 'typsteditor.user'

function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export const session = $state({
  token: readToken(),
  user: null,
  // Cuenta propia validada (también mientras se está dentro como invitado,
  // cuando user es el usuario sintético del enlace).
  account: null,
  ready: false,
  // Sesión de invitado (enlace #/i/…): token y usuario solo en memoria, sin
  // tocar el token guardado de quien tenga cuenta en este navegador.
  guest: false,
})

export function setSession(token, user) {
  session.token = token
  session.user = user
  session.account = user
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {}
  rememberUser(user)
}

// Guarda la cuenta validada para entrar sin conexión con el token guardado.
export function rememberUser(user) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {}
}

export function rememberedUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null')
  } catch {
    return null
  }
}

export function clearSession() {
  session.token = null
  session.user = null
  session.account = null
  try {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  } catch {}
  // Datos de la cuenta guardados para trabajar sin conexión (los borradores
  // con cambios sin enviar se conservan hasta volver a entrar).
  clearOfflineCache()
  clearSyncedDrafts()
}

// Token guardado de la cuenta propia (independiente de una sesión de invitado).
export const storedToken = readToken

// La cuenta guardada ya no es válida: se olvida sin tocar una sesión de invitado abierta.
export function forgetAccount() {
  if (!session.guest) return clearSession()
  session.account = null
  try {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  } catch {}
}

// Entrar como invitado: el token del enlace sustituye al de la sesión solo en
// memoria (api.js, el WebSocket y el compilador del navegador lo usan igual).
export function enterGuest(token, user) {
  session.guest = true
  session.token = token
  session.user = user
}

// Salir del modo invitado: vuelve el token guardado (si lo hay) para validarlo de nuevo.
export function leaveGuest() {
  session.guest = false
  session.token = readToken()
  session.user = session.account
}
