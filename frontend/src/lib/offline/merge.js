// Fusión de los cambios hechos sin conexión con la versión del servidor.
//
// Cuando el servidor ya no puede reanudar la secuencia de versiones (se
// reinició, el historial se quedó corto o el archivo cambió en disco), el
// cliente recibe el documento completo. Sus cambios pendientes son un
// ChangeSet sobre `confirmed` (el último texto que confirmó el servidor);
// los del servidor se obtienen como diff confirmed → actual. Transformar los
// locales sobre los del servidor (OT, ChangeSet.map) da el texto fusionado:
// las ediciones en zonas distintas se conservan todas.
import { ChangeSet } from '@codemirror/state'
import { diff } from '@codemirror/merge'

// ChangeSet que convierte a en b, con el diff por caracteres de
// @codemirror/merge (Myers con límite de tiempo: en textos enormes y muy
// distintos cae a un diff más grueso, nunca incorrecto).
export function diffChanges(a, b) {
  if (a === b) return ChangeSet.empty(a.length)
  const specs = diff(a, b, { timeout: 2000 }).map((c) => ({ from: c.fromA, to: c.toA, insert: b.slice(c.fromB, c.toB) }))
  return ChangeSet.of(specs, a.length)
}

// Rebase de los cambios locales (ChangeSet sobre `confirmed`) sobre el texto
// actual del servidor. Devuelve un ChangeSet aplicable a `server`.
export function rebaseLocal(confirmed, local, server) {
  return local.map(diffChanges(confirmed, server))
}
