// Estado de la red (reactivo) para la interfaz.
export const network = $state({ online: navigator.onLine })

window.addEventListener('online', () => (network.online = true))
window.addEventListener('offline', () => (network.online = false))
