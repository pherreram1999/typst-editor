// Copia local de los documentos (IndexedDB) para editar sin conexión.
//
// Cada borrador guarda, por usuario + proyecto + archivo:
//   confirmed  último texto confirmado por el servidor
//   epoch, version  posición en la secuencia del servidor (reanudar)
//   clientID   el de @codemirror/collab: el servidor reconoce como propios
//              los cambios que ya aceptó aunque la confirmación no llegara
//   pending    cambios locales sin confirmar ([ChangeSet JSON], en orden)
// Al recargar sin red, el editor arranca desde aquí; al volver la red se
// reanuda o, si no se puede, se fusiona (merge.js).

const DB = 'typsteditor-offline'
const STORE = 'drafts'

let dbp = null
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore(STORE, { keyPath: 'key' })
      s.createIndex('project', ['user', 'project'])
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  dbp.catch(() => (dbp = null))
  return dbp
}

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

export const draftKey = (user, project, path) => `${user}:${project}:${path}`

export async function getDraft(user, project, path) {
  try {
    const d = await db()
    return (await wrap(d.transaction(STORE).objectStore(STORE).get(draftKey(user, project, path)))) ?? null
  } catch {
    return null
  }
}

export async function putDraft(draft) {
  try {
    const d = await db()
    const tx = d.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ ...draft, key: draftKey(draft.user, draft.project, draft.path), savedAt: Date.now() })
    await done(tx)
  } catch {
    /* sin almacenamiento: se sigue trabajando en memoria */
  }
}

// Guarda una copia descargada sin abrir el archivo, solo si no hay un
// borrador con cambios pendientes (nunca se pisan cambios del usuario).
export async function cacheText(user, project, path, text) {
  try {
    const d = await db()
    const tx = d.transaction(STORE, 'readwrite')
    const s = tx.objectStore(STORE)
    const key = draftKey(user, project, path)
    const cur = await wrap(s.get(key))
    if (!cur?.pending?.length) {
      s.put({ key, user, project, path, confirmed: text, epoch: null, version: 0, clientID: null, pending: [], savedAt: Date.now() })
    }
    await done(tx)
  } catch {
    /* ignorar */
  }
}

// Borradores del proyecto (para saber qué falta descargar y qué tiene cambios sin enviar).
export async function projectDrafts(user, project) {
  try {
    const d = await db()
    const idx = d.transaction(STORE).objectStore(STORE).index('project')
    return await wrap(idx.getAll(IDBKeyRange.only([user, project])))
  } catch {
    return []
  }
}

export async function deleteDraft(user, project, path) {
  try {
    const d = await db()
    const tx = d.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(draftKey(user, project, path))
    await done(tx)
  } catch {
    /* ignorar */
  }
}

// Al cerrar sesión: se borran las copias, salvo las que tienen cambios sin
// enviar (se recuperan al volver a entrar con la misma cuenta).
export async function clearSyncedDrafts() {
  try {
    const d = await db()
    const tx = d.transaction(STORE, 'readwrite')
    const s = tx.objectStore(STORE)
    const all = await wrap(s.getAll())
    for (const r of all) if (!r.pending?.length) s.delete(r.key)
    await done(tx)
  } catch {
    /* ignorar */
  }
}
