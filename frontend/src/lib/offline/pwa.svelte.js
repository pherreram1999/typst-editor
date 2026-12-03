// App instalable (PWA): registro del service worker y aviso de instalación.
//
// Chrome/Edge disparan «beforeinstallprompt» cuando la app cumple los
// requisitos (manifiesto, service worker, HTTPS o localhost); se guarda el
// evento para ofrecer «Instalar app» con un botón propio. En Safari (iOS)
// no existe: se explica cómo añadirla a la pantalla de inicio.

const DISMISS_KEY = 'typsteditor.install.dismissed'
// Versión de la app que ya quedó guardada entera en este equipo.
const READY_KEY = 'typsteditor.offline.ready'
const SKIP_KEY = 'typsteditor.offline.skip' // «Continuar sin esperar» (solo esta sesión)

const readKey = (store, k) => {
  try {
    return store.getItem(k)
  } catch {
    return null
  }
}

// Enlaces públicos (revisión, invitado, cuenta, unirse): no se instala el
// service worker (quien abre un enlace de revisión no debería descargar
// ~35 MB); se instala al pasar a la app normal.
const PUBLIC = /^#\/(r|i|cuenta|unirse)\//

const standalone = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

export const pwa = $state({
  // Se puede instalar con un clic (evento guardado).
  canInstall: false,
  // Ya se ejecuta como app instalada.
  installed: standalone(),
  // iOS/iPadOS Safari: instalación manual (Compartir › Añadir a inicio).
  iosHint: false,
  // El usuario cerró la sugerencia (no se vuelve a mostrar la tarjeta, solo el botón del menú).
  dismissed: (() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })(),
  // Hay una versión nueva de la app lista (se aplica al recargar).
  updated: false,
  // Avance del guardado de la app para usarla sin conexión (del service worker):
  // bytes guardados / total, archivos, y si ya está todo.
  offline: { done: 0, total: 0, files: 0, filesTotal: 0, ready: false, version: '' },
  // Primera vez en este equipo: se muestra la pantalla «Preparando la app»
  // hasta que todo quede guardado (o el usuario continúe sin esperar).
  firstRun:
    import.meta.env.PROD && 'serviceWorker' in navigator && 'caches' in window &&
    !readKey(localStorage, READY_KEY) && !readKey(sessionStorage, SKIP_KEY),
  // No hay service worker (falló el registro): no hay nada que esperar.
  unsupported: false,
})

let deferred = null

export function setupPWA() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e
    pwa.canInstall = true
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    pwa.canInstall = false
    pwa.installed = true
  })
  matchMedia('(display-mode: standalone)').addEventListener('change', () => (pwa.installed = standalone()))
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1)
  pwa.iosHint = ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua) && !pwa.installed

  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'offline-status') return
    const { done, total, files, filesTotal, ready, version } = e.data
    pwa.offline = { done, total, files, filesTotal, ready, version }
    if (ready) {
      try {
        localStorage.setItem(READY_KEY, version)
      } catch {}
    }
  })
  // Los mensajes a una página que el service worker aún no controla (primera
  // visita) quedan en cola hasta llamar a startMessages.
  navigator.serviceWorker.startMessages()

  const start = async () => {
    try {
      const hadController = !!navigator.serviceWorker.controller
      const reg = await navigator.serviceWorker.register('/sw.js')
      // Pedir que complete lo que falte al abrir y cada vez que vuelve la red
      // (conexiones inestables); también responde con el avance actual.
      const fill = () => navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ type: 'fill' })).catch(() => {})
      fill()
      window.addEventListener('online', fill)
      // Una versión nueva toma el control: avisar (la página sigue con la anterior hasta recargar).
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController) pwa.updated = true
      })
      // Buscar actualizaciones de vez en cuando (pestañas que quedan abiertas días).
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    } catch {
      // Sin service worker la app funciona igual, pero no sin conexión.
      pwa.unsupported = true
      pwa.firstRun = false
    }
  }
  const whenLoaded = () => (document.readyState === 'complete' ? start() : window.addEventListener('load', start, { once: true }))
  if (!PUBLIC.test(location.hash)) whenLoaded()
  else {
    pwa.firstRun = false
    const onHash = () => {
      if (PUBLIC.test(location.hash)) return
      window.removeEventListener('hashchange', onHash)
      whenLoaded()
    }
    window.addEventListener('hashchange', onHash)
  }
}

// Cerrar la pantalla de primera carga: el guardado sigue en segundo plano.
export function skipFirstRun() {
  pwa.firstRun = false
  try {
    sessionStorage.setItem(SKIP_KEY, '1')
  } catch {}
}

export async function install() {
  if (!deferred) return false
  deferred.prompt()
  const { outcome } = await deferred.userChoice
  deferred = null
  pwa.canInstall = false
  return outcome === 'accepted'
}

export function dismissInstall() {
  pwa.dismissed = true
  try {
    localStorage.setItem(DISMISS_KEY, '1')
  } catch {}
}

// Al cerrar sesión: el service worker olvida las respuestas guardadas de la API.
export function clearOfflineCache() {
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear-api' })
  globalThis.caches?.delete('api-v1').catch(() => {})
}
