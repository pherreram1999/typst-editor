// Descarga en segundo plano los archivos de texto del proyecto a la copia
// local (IndexedDB) para poder abrirlos sin conexión. Nunca pisa un borrador
// con cambios pendientes y solo vuelve a descargar lo que cambió de tamaño.
import { api } from '../api.js'
import { projectDrafts, cacheText } from './drafts.js'

const MAX_BYTES = 2 * 1024 * 1024
const running = new Set()
const utf8Size = (s) => new Blob([s]).size

export async function cacheProjectTexts(user, project, files, openPath) {
  const k = `${user}:${project}`
  if (running.has(k)) return
  running.add(k)
  try {
    const drafts = new Map((await projectDrafts(user, project)).map((d) => [d.path, d]))
    for (const f of files) {
      if (!f.editable || f.size > MAX_BYTES || f.path === openPath) continue
      const d = drafts.get(f.path)
      if (d && (d.pending?.length || utf8Size(d.confirmed ?? '') === f.size)) continue
      if (!navigator.onLine) return
      try {
        const text = await api.textFile(project, f.path)
        await cacheText(user, project, f.path, text)
      } catch {
        return // sin red o sin acceso: se reintentará la próxima vez
      }
    }
  } finally {
    running.delete(k)
  }
}
